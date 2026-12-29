/*
 * Integra no celular › Cobrança (reorganizada em 10/12/2026).
 * Total em atraso, aging e % de atraso, a partir de estoque_comercial (batimento diário com o Sienge, o mesmo total
 * do Dashboard de inadimplência). Um contrato conta uma vez (título, nº ou id do contrato).
 *   atraso    = soma de kpi_vencidas dos contratos inadimplentes (com encargos);
 *   recebido  = soma de received_amount (recebido líquido, posição do batimento diário do estoque) da carteira:
 *               contratos adimplentes e inadimplentes, mais o recebido dos contratos DISTRATADOS NO MÊS (só no mês
 *               do distrato: virou o mês, sai do denominador) e, se marcado, também os quitados;
 *   % atraso  = atraso ÷ (recebido + atraso). Ex.: recebeu 100 e tem 10 em atraso → 10 ÷ 110 = 9,1%.
 * Aging pelos dias da parcela vencida mais antiga (open_parcelas). Filtro de aging (10/12/2026): "31+ dias" é o corte
 * do resultado operacional (valores e contratos com 31 dias de atraso ou mais); vale para totais, %, lista e gráfico.
 * Histórico por fechamento (2º dia útil): atraso dos snapshots do Dashboard de inadimplência (inadimplencia_snapshots,
 * is_month_close); contratos ativos da carteira gravada no snapshot (extra.carteira, desde 10/12/2026) ou, nos
 * fechamentos antigos, estimados: ativos de hoje − vendas depois do fechamento + distratos depois + quitações depois.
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
  const CHAVE_AGING = "integra-celular-cobranca-aging";
  // Filtro de aging: "" todos, "31" = 31 dias ou mais (resultado operacional), ou uma faixa.
  const FILTROS_AGING = [{ id: "", nome: "Todos" }, { id: "31", nome: "31+ dias" }].concat(FAIXAS.map((f) => ({ id: f.id, nome: f.nome.replace(" dias", "d").replace("Mais de ", ">") })));
  const est = { raiz: null, carregando: false, erro: "", dados: null, quitados: false,
    nivel: { emp: "", faixa: "", clientes: false }, aging: "", hist: null, lendoHist: false, grafico: null,
    // 10/12/2026: carteira ("" todas, "i" cobrança interna, "s" sub judice) e ficha do cliente (NEX, construção,
    // extrato, pedidos de informação ao operador).
    carteira: "", ficha: {}, topico: "", consulta: null, pedindo: "", enviando: false, meusPedidos: null, pedAberto: "", ordemEmp: "pct", ordemCli: "valor", busca: "", cliAberto: "", mostrar: 20, mostrarEmp: 15 };
  // 19/12/2026: "Ver por" (empreendimento ou tempo de atraso) lembrado no aparelho; ficha do cliente em página própria.
  const CHAVE_VER = "integra-celular-cobranca-ver";
  est.ver = "emp"; est.fichaK = "";
  try { est.quitados = localStorage.getItem(CHAVE_QUIT) === "1"; est.aging = localStorage.getItem(CHAVE_AGING) || ""; est.ver = localStorage.getItem(CHAVE_VER) === "faixa" ? "faixa" : "emp"; } catch (e) {}
  if (!FILTROS_AGING.some((f) => f.id === est.aging)) est.aging = "";
  const nomeSj = (n) => String(n || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
  const CARTEIRAS = [{ id: "", nome: "Todas" }, { id: "i", nome: "Cobrança interna" }, { id: "s", nome: "Sub judice" }];
  const passaCarteira = (c) => !est.carteira || (est.carteira === "s" ? c.sj : !c.sj);
  const passaAging = (faixa) => !est.aging || (est.aging === "31" ? (faixa !== "f1" && faixa !== "sd") : faixa === est.aging);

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
  const corPct = (p) => (p >= 5 ? "ruim" : p >= 2 ? "atencao" : "");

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
      est.dados = await lerDados();
      est.hist = null; est.meta = null; est.metaErro = "";
    } catch (e) {
      est.erro = (e && e.message) || String(e);
    }
    est.carregando = false;
    pintar();
  }

  // 10/12/2026: leitura separada da tela para a home usar a mesma conta (resumoHome).
  let lendoDados = null;
  function lerDados() {
    if (!lendoDados) lendoDados = lerDadosAgora().finally(() => { lendoDados = null; });
    return lendoDados;
  }
  async function lerDadosAgora() {
    {
      const sb = await supa();
      const [ativos, quit, inad, distr] = await Promise.all([
        todas(() => sb.from("estoque_comercial").select("id, enterprise_id, enterprise_name, rel_fin, received_amount, kpi_vencidas, receivable_bill_id, contract_number, contract_id, atualizado_em").in("rel_fin", ["adimplente", "inadimplente"]).order("id")),
        todas(() => sb.from("estoque_comercial").select("id, enterprise_id, enterprise_name, received_amount, receivable_bill_id, contract_number, contract_id, quitacao_date").eq("rel_fin", "quitado").order("id")),
        todas(() => sb.from("estoque_comercial").select("id, name, enterprise_id, enterprise_name, customer_id, customer_name, receivable_bill_id, contract_number, contract_id, kpi_vencidas, open_parcelas, rel_fin, contract_value, received_amount, kpi_a_vencer, outstanding_balance").eq("rel_fin", "inadimplente").order("id")),
        todas(() => sb.from("estoque_comercial").select("id, enterprise_id, enterprise_name, received_amount, receivable_bill_id, contract_number, contract_id, distrato_data").eq("rel_fin", "distratado").order("id"))
      ]);
      // Sub judice: clientes do último snapshot do Dashboard de inadimplência (Sienge, títulos sub judice) e os
      // marcados à mão no Integra (settings/subjudice_integra). O resto é cobrança interna.
      const [snapR, sjiR] = await Promise.all([
        sb.from("inadimplencia_snapshots").select("date, subjudice_detail").order("date", { ascending: false }).limit(1),
        sb.from("configuracoes").select("valor").eq("chave", "settings/subjudice_integra").maybeSingle()
      ].map((p) => Promise.resolve(p).catch(() => ({ data: null }))));
      const sjClientes = new Set();
      const snap = snapR && Array.isArray(snapR.data) ? snapR.data[0] : null;
      // 15/12/2026: também pelo nome. Em ~30 clientes o código do cliente no estoque não é o mesmo do título sub judice
      // no Sienge (cadastro duplicado); só pelo código o app mostrava R$ 0,6 mi do sub judice como cobrança interna.
      const sjNomes = new Set();
      ((snap && snap.subjudice_detail && snap.subjudice_detail.clients) || []).forEach((x) => { if (x && x.id != null) sjClientes.add(String(x.id)); if (x && x.name) sjNomes.add(nomeSj(x.name)); });
      let sji = sjiR && sjiR.data && sjiR.data.valor;
      if (typeof sji === "string") { try { sji = JSON.parse(sji); } catch (e) { sji = null; } }
      const sjTitulos = new Set();
      Object.keys((sji && sji.clients) || {}).forEach((k) => { if (sji.clients[k] && sji.clients[k].on) sjTitulos.add(k); });
      const hoje = hojeIso();
      const emp = {};
      const E = (id, nome) => {
        const e = emp[id] || (emp[id] = { id, nome: "", contratos: 0, inad: 0, recebido: 0, recebidoQuit: 0, recebidoQuitMes: 0, recebidoDist: 0, distratosMes: 0, atraso: 0, faixas: {} });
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
      const vq = new Set(), quitDatas = [];
      quit.forEach((r) => {
        const k = chaveContrato(r);
        if (!k || vq.has(k) || vistos.has(k)) return;
        vq.add(k);
        const eq = E(String(r.enterprise_id), r.enterprise_name);
        eq.recebidoQuit += num(r.received_amount);
        // 20/12/2026 (Meta 2026): quitados no mês atual entram na base do valor só neste mês.
        if (String(r.quitacao_date || "").slice(0, 7) === hoje.slice(0, 7)) eq.recebidoQuitMes += num(r.received_amount);
        if (r.quitacao_date) quitDatas.push(String(r.quitacao_date).slice(0, 10));
      });
      // Distratados no mês corrente: o recebido deles entra no denominador só neste mês.
      const mesAtual = hoje.slice(0, 7), vd = new Set();
      distr.forEach((r) => {
        const k = chaveContrato(r);
        if (!k || vd.has(k) || vistos.has(k) || vq.has(k)) return;
        vd.add(k);
        if (String(r.distrato_data || "").slice(0, 7) !== mesAtual) return;
        const e = E(String(r.enterprise_id), r.enterprise_name);
        e.recebidoDist += num(r.received_amount); e.distratosMes++;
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
        const cid = String(r.customer_id || "");
        cli[k] = { k, cid, sj: sjClientes.has(cid) || sjNomes.has(nomeSj(r.customer_name)) || sjTitulos.has(cid + "-" + String(r.receivable_bill_id || "")), empNome: String(r.enterprise_name || "").trim(), emp: String(r.enterprise_id), cliente: String(r.customer_name || "Cliente " + (r.customer_id || "")).trim(), unidades: r.name ? [r.name] : [],
          titulo: String(r.receivable_bill_id || ""), contrato: String(r.contract_number || ""), valor: num(r.kpi_vencidas), dias, faixa: f ? f.id : "sd", parcelas, res: resumoDe(r, hoje) };
        E(String(r.enterprise_id), r.enterprise_name);
      });
      const clientes = Object.keys(cli).map((k) => cli[k]);
      clientes.forEach((c) => {
        const e = emp[c.emp], g = e.fx || (e.fx = { i: {}, s: {} }), b = g[c.sj ? "s" : "i"];
        const o = b[c.faixa] || (b[c.faixa] = { n: 0, v: 0 }); o.n++; o.v += c.valor;
      });
      const lista = Object.keys(emp).map((k) => emp[k]).filter((e) => e.contratos || e.recebidoQuit || e.recebidoDist);
      lista.forEach((e) => { if (!e.nome) e.nome = "Empreendimento " + e.id; });
      lista.forEach((e) => { if (!e.fx) e.fx = { i: {}, s: {} }; });
      return { lidoEm: Date.now(), em, emp: lista, clientes, quitDatas, hoje, sjData: snap ? String(snap.date || "").slice(0, 10) : "", sjClientes, sjTitulos, sjNomes };
    }
  }

  /* 10/12/2026: macro números para a home: contratos ativos, em atraso, valor em atraso e % da carteira
     (mesma conta da tela, sem filtros: recebido dos ativos + distratos do mês; quitados fora) e a divisão
     cobrança interna × sub judice. */
  async function resumoHome() {
    if (!est.dados || Date.now() - est.dados.lidoEm > 30 * 60000) est.dados = await lerDados();
    const D = est.dados;
    const t = { contratos: 0, inad: 0, atraso: 0, recebido: 0 };
    D.emp.forEach((e) => { t.contratos += e.contratos; t.inad += e.inad; t.atraso += e.atraso; t.recebido += e.recebido + e.recebidoDist; });
    t.pct = t.recebido + t.atraso > 0 ? t.atraso / (t.recebido + t.atraso) * 100 : null;
    t.sj = { n: 0, v: 0 }; t.int = { n: 0, v: 0 };
    D.clientes.forEach((c) => { const o = c.sj ? t.sj : t.int; o.n++; o.v += c.valor; });
    t.em = D.em || "";
    try {
      const M = await lerMeta();
      const u = M && M.pts.filter((p) => p.valor != null || p.contratos != null).slice(-1)[0];
      if (u) t.meta = { mes: u.mes, parcial: u.parcial, valor: u.valor, contratos: u.contratos, fv: u.fv, fc: u.fc };
    } catch (e) { /* a home segue sem a meta */ }
    return t;
  }

  /* 20/12/2026: Meta de inadimplência 2026 (regra em js/cobranca/meta-inad.js). Jun a nov/2026 = números oficiais do
     e-mail "Resultado inadimplência"; meses fechados depois = snapshot do fechamento (extra.meta2026, gravado pelo
     servidor no 2º dia útil); mês atual = até hoje, com o último snapshot (aging 31+) e a carteira desta tela. */
  const MES_ABR = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const rotMes = (m) => MES_ABR[Number(m.slice(5, 7)) - 1] + "/" + m.slice(2, 4);
  let lendoMeta = null;
  function lerMeta() {
    if (est.meta && est.dados && est.meta.lidoEm >= est.dados.lidoEm) return Promise.resolve(est.meta);
    if (!lendoMeta) lendoMeta = lerMetaAgora().then((m) => { est.meta = m; return m; }).finally(() => { lendoMeta = null; });
    return lendoMeta;
  }
  async function lerMetaAgora() {
    const MI = window.IntegraMetaInad;
    if (!MI) throw new Error("regra da meta não carregada");
    const sb = await supa();
    if (!est.dados) est.dados = await lerDados();
    const D = est.dados;
    const [cfgR, fechR, ultR] = await Promise.all([
      sb.from("configuracoes").select("valor").eq("chave", "cobranca/meta_2026").maybeSingle(),
      sb.from("inadimplencia_snapshots").select("date, extra").eq("is_month_close", true).gte("date", "2026-07-01").order("date", { ascending: true }),
      sb.from("inadimplencia_snapshots").select("date, data_json, extra").order("date", { ascending: false }).limit(1)
    ].map((p) => Promise.resolve(p).catch(() => ({ data: null }))));
    let cfgBruta = cfgR && cfgR.data && cfgR.data.valor;
    if (typeof cfgBruta === "string") { try { cfgBruta = JSON.parse(cfgBruta); } catch (e) { cfgBruta = null; } }
    const cfg = MI.config(cfgBruta);
    const fech = {};
    ((fechR && fechR.data) || []).forEach((s) => { const m = s.extra && s.extra.meta2026; if (m && m.fechamento && m.mes) fech[m.mes] = m; });
    const ult = ultR && Array.isArray(ultR.data) ? ultR.data[0] : null;
    let dj = ult && ult.data_json;
    if (typeof dj === "string") { try { dj = JSON.parse(dj); } catch (e) { dj = null; } }
    const mesAtual = D.hoje.slice(0, 7);
    const agora = dj ? MI.calcular({ companies: dj.companies, cfg: cfgBruta,
      emp: D.emp.map((e) => ({ id: e.id, ativos: e.contratos, recebido: e.recebido, recebidoQuitMes: e.recebidoQuitMes, recebidoDistMes: e.recebidoDist })) }) : null;
    const pts = MI.meses(cfg.inicio, mesAtual).map((m) => {
      const of = cfg.oficial[m], f = fech[m];
      let p;
      if (of) p = { mes: m, valor: num(of.valor), contratos: num(of.contratos), fonte: "oficial" };
      else if (f) p = { mes: m, valor: f.valor.pct, contratos: f.contratos.pct, fonte: "fechamento", det: f };
      else if (m === mesAtual && agora) p = { mes: m, valor: agora.valor.pct, contratos: agora.contratos.pct, fonte: "hoje", parcial: true, det: agora, snap: String(ult.date || "").slice(0, 10) };
      else p = { mes: m, valor: null, contratos: null, fonte: "sem" };
      p.fv = MI.faixa(p.valor, cfg.linhas.valor);
      p.fc = MI.faixa(p.contratos, cfg.linhas.contratos);
      return p;
    });
    // 21/12/2026: projeção do próximo fechamento (extra.projecao, calculada pelo servidor todo dia às 7h).
    const pr = ult && ult.extra && ult.extra.projecao;
    let proj = null;
    if (pr && pr.cenarios && pr.cenarios.base && pr.fech >= D.hoje) {
      const B = pr.cenarios.base, O = pr.cenarios.otimista || B, P = pr.cenarios.pessimista || B;
      const lohi = (k) => [Math.min(O[k].pct, P[k].pct), Math.max(O[k].pct, P[k].pct)];
      proj = { mes: "proj", fonte: "projecao", valor: B.valor.pct, contratos: B.contratos.pct, fxV: lohi("valor"), fxC: lohi("contratos"), pr };
      proj.fv = MI.faixa(proj.valor, cfg.linhas.valor);
      proj.fc = MI.faixa(proj.contratos, cfg.linhas.contratos);
      // 29/12/2026: uma coluna por cenário (otimista, base, pessimista).
      proj.cen = { otimista: O, base: B, pessimista: P };
    }
    // 29/12/2026: histórico das prévias (a das 7h de cada dia; senão a atualizada).
    let hist = [];
    try {
      const fs = ((fechR && fechR.data) || []).map((x) => String(x.date).slice(0, 10)).filter((d) => d < D.hoje);
      const desde = fs.length ? fs[fs.length - 1] : "2026-12-01";
      const h = await sb.from("inadimplencia_snapshots").select("date, r7:extra->projecao7h->resumo, rm:extra->projecao->resumo").gt("date", desde).order("date", { ascending: false }).limit(31);
      hist = ((h && h.data) || []).map((x) => ({ date: String(x.date).slice(0, 10), r: x.r7 && x.r7.base ? x.r7 : x.rm, h7: !!(x.r7 && x.r7.base) })).filter((x) => x.r && x.r.base);
    } catch (e) { hist = []; }
    return { lidoEm: Date.now(), cfg, pts, proj, hist };
  }
  const COR_FAIXA = { "120": "#1b8253", "100": "#1b8253", "80": "#f59e0b", fora: "#dc2626", "": "#94a3b8" };
  const pct2 = (v) => (v == null ? "—" : num(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%");
  function htmlMeta() {
    const MI = window.IntegraMetaInad, G = window.IntegraCelularGraf;
    if (!MI || !G || !G.barrasMeta) return "";
    if (!est.meta) {
      if (!lendoMeta && !est.metaErro) setTimeout(() => lerMeta().then(pintar, (e) => { est.metaErro = (e && e.message) || String(e); pintar(); }), 0);
      return `<div class="card"><div class="vd-tit">🎯 Meta de inadimplência 2026</div><p class="m2-sub">${est.metaErro ? esc("Meta indisponível: " + est.metaErro) : "Calculando…"}</p></div>`;
    }
    const M = est.meta, L = M.cfg.linhas;
    const linhas = (k) => [
      { v: L[k].c80, cor: "#f59e0b", rot: "80%", traco: true },
      { v: L[k].m100, cor: "#1b8253", rot: "100%" },
      { v: L[k].c120, cor: "#111827", rot: "120%", traco: true }
    ];
    const Pj = M.proj;
    const graf = (k, campo, fx, titulo) => G.barrasMeta(M.pts.map((p) => ({ id: p.mes, rot: rotMes(p.mes).slice(0, 3), v: p[campo], cor: COR_FAIXA[p[fx]], parcial: p.parcial, sel: est.metaMes === p.mes }))
      .concat(Pj ? [["otimista", "Otim."], ["base", "Base"], ["pessimista", "Pess."]].map(([c, rot]) => {
        const r = Pj.cen[c], v = r && r[campo] ? r[campo].pct : null;
        return { id: "proj-" + c, rot, v, cor: COR_FAIXA[MI.faixa(v, L[k])], parcial: true, nota: "prév. " + dataBr(Pj.pr.fech).slice(0, 5), sel: String(est.metaMes || "").indexOf("proj") === 0 };
      }) : []), linhas(k), { alvo: "meta-mes", titulo });
    const u = M.pts.filter((p) => p.valor != null).slice(-1)[0];
    const chip = (v, f) => `<b style="color:${COR_FAIXA[f]}">${pct2(v)}</b> <small>${esc(MI.NOME_FAIXA[f] || "")}</small>`;
    const ehProj = String(est.metaMes || "").indexOf("proj") === 0;
    const sel = est.metaMes && !ehProj && M.pts.find((p) => p.mes === est.metaMes);
    let det = "";
    let projTxt = "";
    if (Pj) {
      const B = Pj.pr.cenarios.base, O = Pj.pr.cenarios.otimista, Ps = Pj.pr.cenarios.pessimista;
      const falta = B.gap || {};
      projTxt = `<div class="mt-proj">
        <b>Projeção do fechamento ${esc(dataBr(Pj.pr.fech))}</b> <small>(apura ${esc(rotMes(Pj.pr.mes))}, cenário base)</small><br>
        Valor ${chip(Pj.valor, Pj.fv)} <small>${pct2(Pj.fxV[0])} a ${pct2(Pj.fxV[1])}</small> · Contratos ${chip(Pj.contratos, Pj.fc)} <small>${pct2(Pj.fxC[0])} a ${pct2(Pj.fxC[1])}</small><br>
        ${(falta.contratos || falta.valor) ? `<span class="mt-falta">Para a meta 100% faltam sair do 31+ até lá: <b>${int(falta.contratos || 0)} contratos</b> e <b>${curto(falta.valor || 0)}</b></span>` : `<span class="mt-ok">No cenário base a meta 100% é atingida.</span>`}
        <br><small>Toque na barra ${esc(dataBr(Pj.pr.fech).slice(0, 5))} para ver a conta e a lista de cobrança.</small></div>`;
      if (ehProj) {
        const p31 = B.ponte31, pa = B.ponteAtivos, rc = B.recebimentos;
        const nomeCc = (cc) => { const e = (est.dados && est.dados.emp || []).find((x) => String(x.id) === String(cc)); return e ? (e.nome || e.sigla || cc) : cc; };
        const alav = (Pj.pr.alavancas || []).filter((x) => x.vira31).slice(0, 15);
        const cen = (r) => `<tr><td>${esc(r.nome)}</td><td>${pct2(r.contratos.pct)}</td><td>${int(r.contratos.atraso31)}</td><td>${pct2(r.valor.pct)}</td><td>${curto(r.valor.atraso31)}</td></tr>`;
        det = `<div class="mt-det">
          <table class="c2-hist-tab"><thead><tr><th>Cenário</th><th>Contr.</th><th>31+</th><th>Valor</th><th>R$ 31+</th></tr></thead><tbody>${[O, B, Ps].map(cen).join("")}</tbody></table>
          <b>Contratos ativos</b>: hoje ${int(pa.hoje)} + reservas do CV ${int(pa.reservas)} − cancelamentos ${int(pa.cancelam)}${pa.suspensoes != null ? ` <small>(${int(pa.suspensoes)} por suspensão)</small>` : ""} − quitações ${int(pa.quitam)}${pa.quitamUltima != null ? ` − última parcela ${int(pa.quitamUltima)} <small>(${int(pa.contratosUltima)} terminam até o fechamento)</small>` : ""} = <b>${int(pa.fech)}</b><br>
          ${B.previstos ? `<b>Pagamentos previstos até ${esc(dataBr(Pj.pr.fech))}</b> (promessas e sinais de acordo): ${int(B.previstos.titulos)} títulos no 31+, ${curto(B.previstos.valor)}; tiram ${int(B.previstos.saem31)} do 31+ no cenário base<br>` : ""}
          <b>Contratos 31+</b>: hoje ${int(p31.hoje)} − pagam ${int(p31.curam)} + viram 31+ ${int(p31.viram)} − cancelam ${int(p31.cancelam)} = <b>${int(p31.fech)}</b><br>
          <b>Recebimentos esperados até ${esc(dataBr(Pj.pr.fech))}</b>: ${curto(rc.total)} <small>(parcelas a vencer ${curto(rc.janela)} de ${curto(rc.janelaTotal)}; atraso até 15 dias ${curto(rc.atraso1a15)} de ${curto(rc.atraso1a15Total)}; atraso 16+ que deve ser pago ${curto(rc.curados31)})</small><br>
          <small>Chance de pagar pelo histórico de cada título (prazo médio de pagamento) ${Pj.pr.historico && Pj.pr.historico.taxas ? "dos últimos " + int(Pj.pr.historico.dias) + " dias" : "(histórico indisponível: taxas padrão)"}. Sub judice fica no 31+. Calculado em ${esc(dataBr(Pj.pr.hoje))}.</small>
          ${(M.hist || []).length ? `<div class="mt-gt" style="margin-top:8px">Prévia base dia a dia</div>
          <table class="c2-hist-tab"><thead><tr><th>Dia</th><th>Contratos</th><th>Valor</th></tr></thead><tbody>
          ${M.hist.slice(0, 15).map((x) => `<tr><td>${esc(dataBr(x.date).slice(0, 5))}${x.h7 ? "" : " <small>(atual.)</small>"}</td><td style="color:${COR_FAIXA[MI.faixa(x.r.base.contratos, L.contratos)]}">${pct2(x.r.base.contratos)}</td><td style="color:${COR_FAIXA[MI.faixa(x.r.base.valor, L.valor)]}">${pct2(x.r.base.valor)}</td></tr>`).join("")}
          </tbody></table>` : ""}
          ${alav.length ? `<div class="mt-gt" style="margin-top:8px">Cobrar primeiro: viram 31+ até ${esc(dataBr(Pj.pr.fech))}</div>
          <table class="c2-hist-tab"><thead><tr><th>Título</th><th>Empreend.</th><th>Vira 31+</th><th>Valor</th><th>Chance de ficar</th></tr></thead><tbody>
          ${alav.map((x) => `<tr><td>${esc(x.bill)}</td><td>${esc(nomeCc(x.cc))}</td><td>${esc(dataBr(x.vira31).slice(0, 5))}</td><td>${curto(num(x.valor) + num(x.janela))}</td><td>${Math.round(num(x.P) * 100)}%</td></tr>`).join("")}
          </tbody></table>` : ""}</div>`;
      }
    }
    if (sel) {
      const fonte = sel.fonte === "oficial" ? "número oficial do e-mail Resultado inadimplência"
        : sel.fonte === "fechamento" ? "fechamento do Integra (2º dia útil)"
        : sel.fonte === "hoje" ? "até hoje: aging do snapshot de " + dataBr(sel.snap) + " e a carteira desta tela" : "sem apuração";
      det = `<div class="mt-det"><b>${esc(rotMes(sel.mes))}</b> · ${esc(fonte)}<br>
        Valor ${chip(sel.valor, sel.fv)} · Contratos ${chip(sel.contratos, sel.fc)}
        ${sel.det ? `<br>Atraso 31+ <b>${brl(sel.det.valor.atraso31)}</b> ÷ base <b>${brl(sel.det.valor.base)}</b>
          <small>(recebido dos ativos ${curto(sel.det.valor.recebido)} + quitados no mês ${curto(sel.det.valor.quitMes)} + distratos no mês ${curto(sel.det.valor.distMes)} + atraso 31+)</small>
          <br>Títulos 31+ <b>${int(sel.det.contratos.atraso31)}</b> ÷ contratos ativos <b>${int(sel.det.contratos.ativos)}</b>` : ""}</div>`;
    }
    return `<div class="card mt-card">
      <div class="vd-tit">🎯 Meta de inadimplência 2026</div>
      ${u ? `<p class="m2-sub">${esc(rotMes(u.mes))}${u.parcial ? " (até hoje)" : ""}: valor ${chip(u.valor, u.fv)} · contratos ${chip(u.contratos, u.fc)}</p>` : ""}
      ${projTxt}
      <div class="mt-graf"><div class="mt-gt">Valor em atraso 31+ ÷ carteira (%)</div>${graf("valor", "valor", "fv", "Inadimplência por valor")}</div>
      <div class="mt-graf"><div class="mt-gt">Contratos com 31+ dias ÷ contratos ativos (%)</div>${graf("contratos", "contratos", "fc", "Inadimplência por contratos")}</div>
      <p class="mt-leg"><span style="color:#f59e0b">┅ Curva 80% (reduzir 5%)</span> <span style="color:#1b8253">━ Meta 100% (reduzir 10%)</span> <span style="color:#111827">┅ Curva 120% (reduzir 15%)</span></p>
      <p class="m2-sub">Meta 100%: reduzir 10% a média da transição (${esc(M.cfg.transicao)}). Sem a empresa 3 (Terra do Araçari). Toque num mês para ver a conta.</p>
      ${det}
    </div>`;
  }

  const recebidoDe = (e) => e.recebido + e.recebidoDist + (est.quitados ? e.recebidoQuit : 0);
  // Atraso e contratos em atraso do empreendimento dentro do filtro de aging (pelas faixas de cada cliente).
  // Faixas do empreendimento na carteira escolhida (interna, sub judice ou as duas).
  function faixasDe(e) {
    const out = {};
    ["i", "s"].forEach((g) => {
      if (est.carteira && est.carteira !== g) return;
      const b = (e.fx && e.fx[g]) || {};
      Object.keys(b).forEach((k) => { const o = out[k] || (out[k] = { n: 0, v: 0 }); o.n += b[k].n; o.v += b[k].v; });
    });
    return out;
  }
  function atrasoDe(e) {
    if (!est.aging && !est.carteira) return { v: e.atraso, n: e.inad };
    const f = faixasDe(e);
    let v = 0, n = 0;
    Object.keys(f).forEach((k) => { if (passaAging(k)) { v += f[k].v; n += f[k].n; } });
    return { v, n };
  }
  const pctDe = (e) => { const a = atrasoDe(e).v, base = recebidoDe(e) + a; return base > 0 ? a / base * 100 : null; };
  function somar(L) {
    const t = { atraso: 0, recebido: 0, recebidoDist: 0, distratosMes: 0, contratos: 0, inad: 0, faixas: {} };
    L.forEach((e) => {
      const a = atrasoDe(e);
      t.atraso += a.v; t.recebido += recebidoDe(e); t.recebidoDist += e.recebidoDist; t.distratosMes += e.distratosMes; t.contratos += e.contratos; t.inad += a.n;
      const f = faixasDe(e);
      Object.keys(f).forEach((k) => { const o = t.faixas[k] || (t.faixas[k] = { n: 0, v: 0 }); o.n += f[k].n; o.v += f[k].v; });
    });
    t.pct = t.recebido + t.atraso > 0 ? t.atraso / (t.recebido + t.atraso) * 100 : null;
    return t;
  }

  // ---------- histórico por fechamento (2º dia útil) ----------
  const mesBr = (iso) => ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][Number(iso.slice(5, 7)) - 1] + "/" + iso.slice(2, 4);
  function pearson(xs, ys) {
    const n = xs.length;
    if (n < 3) return null;
    const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
    return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
  }
  // Vendas e distratos de um mês (para estimar os ativos dos fechamentos antigos): batimento do banco ou Sienge.
  async function mesesVendas(meses) {
    const sb = await supa();
    const out = {};
    const r = await sb.from("comercial_batimento").select("id, vendas, distratos").in("id", meses);
    if (r.error) throw new Error(r.error.message);
    (r.data || []).forEach((l) => { out[l.id] = { vendas: Array.isArray(l.vendas) ? l.vendas : [], distratos: Array.isArray(l.distratos) ? l.distratos : [] }; });
    const A = window.ComercialApp;
    const faltam = meses.filter((m) => !out[m]);
    if (faltam.length && !(A && A.paginasSienge)) throw new Error("sem vendas de " + faltam.join(", "));
    for (const m of faltam) {
      const [y, mm] = m.split("-").map(Number);
      const ini = m + "-01", fim = m + "-" + String(new Date(y, mm, 0).getDate()).padStart(2, "0");
      const [a, c, q, d] = await Promise.all([2, 3, 4].map((st) => A.paginasSienge(`/sales-contracts?situation=${st}&initialIssueDate=${ini}&finalIssueDate=${fim}`))
        .concat([A.paginasSienge(`/sales-contracts?situation=3&initialCancelDate=${ini}&finalCancelDate=${fim}`)]));
      out[m] = { vendas: a.concat(c, q), distratos: d };
    }
    return out;
  }
  async function carregarHist() {
    if (est.lendoHist || !est.dados) return;
    est.lendoHist = true;
    const D = est.dados;
    try {
      const sb = await supa();
      const r = await sb.from("inadimplencia_snapshots").select("date, total_value, total_count, subjudice_value, subjudice_count, data_json, extra").eq("is_month_close", true).order("date", { ascending: true });
      if (r.error) throw new Error(r.error.message);
      const vistosMes = {};
      const pts = (r.data || []).filter((s) => num(s.total_value) > 1000).map((s) => {
        let dj = s.data_json;
        if (typeof dj === "string") { try { dj = JSON.parse(dj); } catch (e) { dj = {}; } }
        let v31 = 0, n31 = 0;
        ((dj && dj.companies) || []).forEach((c) => Object.keys(c.aging || {}).forEach((k) => { if (k !== "d0_30") { v31 += num(c.aging[k].value); n31 += num(c.aging[k].count); } }));
        const cart = s.extra && s.extra.carteira;
        return { data: String(s.date).slice(0, 10), v: num(s.total_value), n: num(s.total_count), v31, n31, vsj: s.subjudice_value == null ? null : num(s.subjudice_value), nsj: num(s.subjudice_count), ativos: cart && cart.ativos ? num(cart.ativos) : null, estimado: false };
      }).filter((p) => { const m = p.data.slice(0, 7); if (vistosMes[m]) return false; vistosMes[m] = true; return true; }).slice(-12);
      let aviso = "";
      const sem = pts.filter((p) => p.ativos == null);
      if (sem.length) {
        const hojeMes = D.hoje.slice(0, 7), meses = [];
        for (let m = sem[0].data.slice(0, 7); m <= hojeMes;) {
          meses.push(m);
          const [y, mm] = m.split("-").map(Number);
          m = mm === 12 ? (y + 1) + "-01" : y + "-" + String(mm + 1).padStart(2, "0");
        }
        try {
          const mv = await mesesVendas(meses);
          const vendas = new Map(), distr = new Map();
          Object.keys(mv).forEach((k) => {
            mv[k].vendas.forEach((c) => { const id = String(c && c.id != null ? c.id : ""); if (id) vendas.set(id, String(c.contractDate || c.issueDate || "").slice(0, 10)); });
            mv[k].distratos.forEach((c) => { const id = String(c && c.id != null ? c.id : ""); if (id) distr.set(id, String(c.cancellationDate || c.cancelDate || "").slice(0, 10)); });
          });
          const ativosHoje = D.emp.reduce((t, e) => t + e.contratos, 0);
          sem.forEach((p) => {
            let v = 0, d = 0, q = 0;
            vendas.forEach((dt) => { if (dt > p.data) v++; });
            distr.forEach((dt) => { if (dt > p.data) d++; });
            D.quitDatas.forEach((dt) => { if (dt > p.data) q++; });
            p.ativos = Math.max(0, ativosHoje - v + d + q);
            p.estimado = true;
          });
        } catch (e) { aviso = "Contratos ativos dos fechamentos antigos não puderam ser estimados (" + ((e && e.message) || e) + ")."; }
      }
      est.hist = { pts, aviso };
    } catch (e) {
      est.hist = { pts: [], aviso: "Histórico indisponível: " + ((e && e.message) || e) };
    }
    est.lendoHist = false;
    pintar();
  }
  function serieHist() {
    const h = est.hist;
    const op = est.aging === "31";
    if (est.carteira === "s") return h.pts.filter((p) => p.vsj != null).map((p) => ({ data: p.data, ativos: p.ativos, estimado: p.estimado, v: p.vsj, n: p.nsj }));
    return h.pts.map((p) => ({ data: p.data, ativos: p.ativos, estimado: p.estimado, v: op ? p.v31 : p.v, n: op ? p.n31 : p.n }));
  }
  function htmlHist() {
    if (!est.hist) {
      if (!est.lendoHist) setTimeout(carregarHist, 0);
      return `<div class="card"><div class="vd-tit">Contratos ativos × valor em atraso</div><p class="m2-sub">Lendo os fechamentos…</p></div>`;
    }
    const L = serieHist();
    if (!L.length) return `<div class="card"><div class="vd-tit">Contratos ativos × valor em atraso</div><p class="m2-sub">${esc(est.hist.aviso || "Sem fechamentos gravados.")}</p></div>`;
    const ok = L.filter((p) => p.ativos != null);
    const r = pearson(ok.map((p) => p.ativos), ok.map((p) => p.v));
    const forca = r == null ? "" : Math.abs(r) >= 0.7 ? "forte" : Math.abs(r) >= 0.4 ? "moderada" : "fraca";
    const txtR = r == null ? "Poucos fechamentos para medir a correlação (precisa de 3)." : Math.abs(r) < 0.2 ? `Sem correlação (r = ${r.toLocaleString("pt-BR", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}): o atraso varia por outros motivos, não pelo tamanho da carteira.` :
      `Correlação ${forca} ${r >= 0 ? "positiva" : "negativa"} (r = ${r.toLocaleString("pt-BR", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}): ${r >= 0.4 ? "o atraso acompanha o tamanho da carteira" : r <= -0.4 ? "o atraso anda ao contrário do tamanho da carteira" : "o atraso varia por outros motivos, não pelo tamanho da carteira"}.`;
    const opcional = est.carteira === "s" ? `<small class="ob-nota">Sub judice: valor sub judice gravado em cada fechamento (todas as faixas).</small>`
      : (est.carteira === "i" ? `<small class="ob-nota">O histórico de cobrança interna usa o total do Dashboard de inadimplência de cada fechamento.</small>` : "")
      + (est.carteira !== "s" && est.aging && est.aging !== "31" ? `<small class="ob-nota">O histórico tem só Todos e 31+ dias; com uma faixa escolhida, mostra Todos.</small>` : "");
    return `<div class="card c2-hist"><div class="vd-tit">Contratos ativos × valor em atraso</div>
      <small class="ob-nota">Fechamento do 2º dia útil de cada mês · ${est.carteira === "s" ? "sub judice" : "atraso " + (est.aging === "31" ? "31+ dias" : "total")}</small>${opcional}
      <div class="c2-hist-graf"><canvas id="cb-hist"></canvas></div>
      <p class="c2-r ${r == null ? "" : Math.abs(r) >= 0.7 ? "forte" : ""}">${esc(txtR)}</p>
      <table class="c2-hist-tab"><thead><tr><th>Fech.</th><th>Ativos</th><th>Atraso</th><th>R$/ativo</th></tr></thead><tbody>
        ${L.slice().reverse().map((p) => `<tr><td>${dataBr(p.data)}</td><td>${p.ativos == null ? "—" : int(p.ativos) + (p.estimado ? "*" : "")}</td><td>${curto(p.v)}</td><td>${p.ativos ? curto(p.v / p.ativos) : "—"}</td></tr>`).join("")}
      </tbody></table>
      ${L.some((p) => p.estimado) ? `<small class="ob-nota">* estimado: ativos de hoje − vendas depois do fechamento + distratos depois + quitações depois.</small>` : ""}
      ${est.hist.aviso ? `<small class="ob-nota">${esc(est.hist.aviso)}</small>` : ""}
    </div>`;
  }
  function desenharHist() {
    if (est.grafico) { try { est.grafico.destroy(); } catch (e) {} est.grafico = null; }
    const cv = est.raiz && est.raiz.querySelector("#cb-hist");
    if (!cv || !window.Chart || !est.hist) return;
    const L = serieHist();
    est.grafico = new window.Chart(cv, {
      data: {
        labels: L.map((p) => mesBr(p.data)),
        datasets: [
          { type: "bar", label: "Contratos ativos", data: L.map((p) => p.ativos), yAxisID: "y", backgroundColor: L.map((p) => p.estimado ? "rgba(16,84,54,.35)" : "rgba(16,84,54,.75)"), borderRadius: 4, order: 2 },
          { type: "line", label: "Valor em atraso", data: L.map((p) => p.v), yAxisID: "y1", borderColor: "#dc2626", backgroundColor: "#dc2626", tension: 0.25, pointRadius: 3, order: 1 }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        interaction: { mode: "index", intersect: false },
        plugins: { legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 } } },
          tooltip: { callbacks: { label: (c) => c.dataset.yAxisID === "y1" ? "Atraso: " + curto(c.raw) : "Ativos: " + (c.raw == null ? "—" : int(c.raw)) + (L[c.dataIndex].estimado ? " (estimado)" : "") } } },
        scales: {
          y: { position: "left", beginAtZero: true, ticks: { font: { size: 10 }, precision: 0, callback: (v) => int(v) }, grid: { color: "#eef2f0" } },
          y1: { position: "right", beginAtZero: true, ticks: { font: { size: 10 }, callback: (v) => curto(v).replace("R$ ", "") }, grid: { display: false } },
          x: { ticks: { font: { size: 10 } }, grid: { display: false } }
        }
      }
    });
  }

  // ---------- ficha do cliente: NEX, construção, operador, extrato e pedidos de informação ----------
  const dobraUp = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();
  const rotuloUsuario = (u) => u.sienge_user ? String(u.sienge_user).toUpperCase().replace(/\./g, " ").trim() : String(u.nome || "").toUpperCase().trim();
  const NAO_OP = ["NAO ATRIBUIDO", "SEM CARTEIRA INADIMPLENTE", "NAO COBRAR", "OUTROS"];
  function tipoOperador(u) {
    if (!u) return "interno";
    const p = dobraUp(u.perfil), x = (u.extra && typeof u.extra === "object") ? u.extra : {};
    if (p.includes("ADVOGADO") || x.cobranca_papel === "advogado") return "advogado";
    if (p.includes("TERCEIRIZ")) return "externo";
    if (p.includes("BACK OFFICE") || p.includes("BACKOFFICE") || x.operator_type === "apoio_juridico") return "apoio_juridico";
    return x.operator_type || "interno";
  }
  // Regras de cidade (crm_moura_rules) e usuários: lidos uma vez por abertura do módulo.
  async function baseOperadores() {
    if (est.opsBase) return est.opsBase;
    const sb = await supa();
    const [rR, uR] = await Promise.all([
      sb.from("configuracoes").select("valor").eq("chave", "crm_moura_rules").maybeSingle(),
      sb.from("usuarios").select("nome, email, sienge_user, perfil, status, extra").eq("status", "ATIVO")
    ]);
    let regras = rR && rR.data && rR.data.valor;
    if (typeof regras === "string") { try { regras = JSON.parse(regras); } catch (e) { regras = {}; } }
    const usuarios = (uR && uR.data) || [];
    const achar = (rot) => { const n = dobraUp(rot); return usuarios.find((u) => dobraUp(rotuloUsuario(u)) === n || dobraUp(u.nome) === n) || null; };
    // Lista para escolher: operadores de cobrança ativos (sem advogados) + quem está nas regras de cidade.
    const nomes = new Set();
    usuarios.forEach((u) => { const p = dobraUp(u.perfil); if (p.includes("OPERADOR COBRAN") && tipoOperador(u) !== "advogado") nomes.add(rotuloUsuario(u)); });
    Object.keys(regras || {}).forEach((k) => [].concat((regras[k] && regras[k].operator) || []).forEach((o) => { if (o && NAO_OP.indexOf(dobraUp(o)) < 0) nomes.add(String(o).toUpperCase().trim()); }));
    est.opsBase = { regras: regras || {}, achar, lista: [...nomes].filter(Boolean).sort((a, b) => a.localeCompare(b, "pt-BR")) };
    return est.opsBase;
  }
  // Operador interno da cidade do empreendimento (mesma regra de cidade e mesmo sorteio fixo por cliente da fila).
  function operadorSugerido(base, c) {
    const cidade = dobraUp(String(c.empNome || "").split(" - ")[0]).replace(/\s+/g, "_");
    if (!cidade) return "";
    const regras = base.regras;
    const k = regras["CID_" + cidade] ? "CID_" + cidade : Object.keys(regras).find((x) => dobraUp(x) === "CID_" + cidade);
    const ops = [].concat((k && regras[k] && regras[k].operator) || []).filter((o) => o && NAO_OP.indexOf(dobraUp(o)) < 0);
    if (!ops.length) return "";
    const internos = ops.filter((o) => tipoOperador(base.achar(o)) === "interno");
    const L = internos.length ? internos : ops;
    let h = 0;
    const s = String(c.cid || "");
    for (let i = 0; i < s.length; i++) h = Math.imul(31, h) + s.charCodeAt(i) | 0;
    return String(L[Math.abs(h) % L.length]).toUpperCase().trim();
  }
  const tituloBase = (t) => String(t || "").replace(/^B-/, "").split("-")[0];
  const semEspaco = (t) => dobraUp(t).replace(/[^A-Z0-9]/g, "");
  const perdeuNex = (l) => !!(l.lost_pay_iso && String(l.lost_pay_iso) > String(l.date || ""));
  const pesoNex = (l) => (perdeuNex(l) ? 0 : 4) + (/ENTREGUE/i.test(String(l.status || "")) && l.delivered_at ? 2 : 0) + (l.ar_digital ? 1 : 0);
  function lerNex(c, linhas) {
    const minhas = (linhas || []).filter((l) => tituloBase(l.titulo) === c.titulo || (l.unit_label && c.unidades.some((u) => semEspaco(l.unit_label).indexOf(semEspaco(u)) >= 0)))
      .sort((a, b) => String(b.date || "").slice(0, 10).localeCompare(String(a.date || "").slice(0, 10)) || pesoNex(b) - pesoNex(a));
    if (!minhas.length) return { tem: false, texto: "Nenhuma NEX enviada para este título." };
    // 18/12/2026: com mais de uma carta, vale a mais recente que ainda não perdeu a validade.
    const valida = minhas.find((x) => !perdeuNex(x));
    const l = valida || minhas[0], d = String(l.date || "").slice(0, 10);
    if (perdeuNex(l)) return { tem: false, texto: `NEX de ${dataBr(d)} perdeu a validade: o cliente pagou depois do envio.` };
    const entregue = /ENTREGUE/i.test(String(l.status || "")) && l.delivered_at;
    if (entregue) {
      const de = String(l.delivered_at).slice(0, 10);
      const cumprida = !!l.ar_digital && new Date(de + "T12:00:00").getTime() + 30 * 864e5 <= Date.now();
      return { tem: true, texto: `NEX entregue em ${dataBr(de)}${cumprida ? " · prazo de 30 dias cumprido" : " · prazo de 30 dias correndo"}.` };
    }
    return { tem: true, texto: `NEX enviada em ${dataBr(d)}${l.status ? " · " + String(l.status).toLowerCase() : ""}.` };
  }
  function lerConstrucao(c, checks, vists) {
    const meu = (x) => !x.unidade || c.unidades.some((u) => semEspaco(x.unidade).indexOf(semEspaco(u)) >= 0) || tituloBase(x.titulo_key || x.titulo) === c.titulo;
    const regs = [];
    (checks || []).filter(meu).forEach((x) => regs.push({ data: String(x.date || x.criado_em || "").slice(0, 10), estagio: String(x.stage || "").trim(), foto: !!x.file_path }));
    let pendente = null;
    (vists || []).filter(meu).forEach((x) => {
      if (String(x.status || "") !== "concluida") { pendente = x; return; }
      regs.push({ data: String(x.closed_at || x.criado_em || "").slice(0, 10), estagio: String(x.estagio || "").trim(), foto: true });
    });
    regs.sort((a, b) => b.data.localeCompare(a.data));
    const r = regs.find((x) => x.estagio) || regs[0];
    if (r && r.estagio && !/^(SEM CONSTRU|TERRAPLANAGEM)/i.test(dobraUp(r.estagio))) return { tem: true, texto: `Lote com construção · ${r.estagio}${r.data ? " · " + dataBr(r.data) : ""}.` };
    if (r && r.estagio) return { tem: false, texto: `Lote sem construção · ${r.estagio.toLowerCase()}${r.data ? " · " + dataBr(r.data) : ""}.` };
    if (pendente) return { tem: false, incerta: true, texto: `Vistoria em andamento${pendente.requested_at ? " (pedida em " + dataBr(String(pendente.requested_at).slice(0, 10)) + ")" : ""}.` };
    return { tem: false, incerta: true, texto: "Não há registro de construção neste lote." };
  }
  async function carregarFicha(c, forcar) {
    if (est.ficha[c.k] && !forcar && !est.ficha[c.k].erro) return;
    est.ficha[c.k] = { carregando: true };
    pintar();
    try {
      const sb = await supa();
      const q = (p) => Promise.resolve(p).then((r) => { if (r.error) throw new Error(r.error.message); return r.data || []; });
      // 18/12/2026: a NEX, a vistoria e a construção podem estar gravadas com outro código de cliente
      // (cessão, co-titular). Busca pelo cliente OU pelo título; o filtro fino fica no lerNex/lerConstrucao.
      const limpo = (v) => String(v || "").replace(/[^0-9A-Za-z-]/g, "");
      const cid = limpo(c.cid), tit = limpo(c.titulo);
      const ou = (col) => tit ? `customer_id.eq.${cid},${col}.eq.${tit},${col}.like.${tit}-*,${col}.like.B-${tit}*` : `customer_id.eq.${cid}`;
      const [nex, checks, vists, peds, base] = await Promise.all([
        q(sb.from("nex_letters").select("titulo, unit_label, date, status, delivered_at, lost_pay_iso, ar_digital").or(ou("titulo"))),
        q(sb.from("construction_checks").select("stage, date, criado_em, unidade, titulo_key, file_path").or(ou("titulo_key"))),
        q(sb.from("vistorias").select("status, estagio:respostas_formulario->>estagioObra, unidade, titulo, titulo_key, closed_at, requested_at, criado_em").or(ou("titulo"))),
        q(sb.from("followup_gestor").select("id, titulo, operador, pedido_por, mensagem, status, pedido_em, resposta, respondido_em, respondido_por").eq("customer_id", c.cid).order("pedido_em", { ascending: false })),
        baseOperadores()
      ]);
      est.ficha[c.k] = {
        nex: lerNex(c, nex), obra: lerConstrucao(c, checks, vists),
        pedidos: peds.filter((p) => !p.titulo || tituloBase(p.titulo) === c.titulo),
        sugerido: operadorSugerido(base, c), ops: base.lista
      };
    } catch (e) {
      est.ficha[c.k] = { erro: (e && e.message) || String(e) };
    }
    pintar();
  }
  // 10/12/2026: extrato com plano B. O título do estoque pode ter sido reparcelado/renegociado ou estar em nome de
  // outro cliente, e aí o Sienge responde 422. Tenta o mesmo título com renegociações e, depois, os títulos do
  // cliente que batem com a unidade/contrato/empreendimento (mesma regra do acharTituloCliente do computador).
  const urlExtrato = (cid, t, reneg) => `/customer-financial-statements/pdf?customerId=${encodeURIComponent(cid)}&billReceivableId=${encodeURIComponent(t)}&includeSubJudice=true&includeRemadeInstallments=${reneg ? "S" : "N"}&includeRenegotiation=${reneg ? "S" : "N"}`;
  /* 22/12/2026: titular do título no Sienge. O extrato em PDF só sai com o titular: para o co-comprador o Sienge
     responde 422 "No report generated" (como já faz o Integra no computador, getCustomerFinancialStatementsPdf). */
  async function titularDoTitulo(t) {
    try {
      const bill = await window.siengeFetchWithRetry(`/accounts-receivable/receivable-bills/${encodeURIComponent(t)}`, 2);
      const b = (bill && bill.results && bill.results[0]) || bill || {};
      const id = b.customerId || (b.customer && b.customer.id) || (Array.isArray(b.customers) && b.customers[0] && (b.customers[0].id || b.customers[0].customerId));
      return id ? String(id) : "";
    } catch (e) { return ""; }
  }
  const MSG_SEM_EXTRATO = "O Sienge não gerou o extrato deste título. Abra pelo Integra no computador ou peça ao operador.";
  async function pdfDoExtrato(cid, t, reneg) {
    const r = await window.siengeFetchWithRetry(urlExtrato(cid, t, reneg), 3);
    const x = (r && r.results && r.results[0]) || (Array.isArray(r) ? r[0] : r) || {};
    return x.urlReport || x.value || "";
  }
  async function titulosAlternativos(c) {
    const r = await window.siengeFetchWithRetry(`/accounts-receivable/receivable-bills?customerId=${encodeURIComponent(c.cid)}&limit=100&offset=0`, 2);
    const L = (r && (r.results || r)) || [];
    const arr = (Array.isArray(L) ? L : []).map((b) => ({ b, id: String(b.receivableBillId || b.id || "") })).filter((x) => x.id && x.id !== c.titulo);
    const docNum = (b) => String(b.documentNumber || "").toUpperCase().replace(/^(CTCV|CT|CV)\s*/, "").trim();
    const unid = c.unidades.map((u) => String(u).trim().toUpperCase());
    const pontos = (b) => (c.contrato && docNum(b) === String(c.contrato).trim() ? 4 : 0)
      + (unid.indexOf(String(b.unit || b.unitName || "").trim().toUpperCase()) >= 0 ? 2 : 0)
      + (String(b.costCenterId || b.enterpriseId || "") === c.emp ? 1 : 0);
    const bons = arr.map((x) => ({ id: x.id, p: pontos(x.b) })).filter((x) => x.p > 0).sort((a, b) => b.p - a.p).map((x) => x.id);
    return bons.length ? bons : arr.length === 1 ? [arr[0].id] : [];
  }
  /* 10/12/2026: abre a Área do cliente como este cliente vê (sessão de visualização: sem boleto novo e sem pedido). */
  async function verComoCliente(c, btn) {
    const txt = btn.textContent; btn.disabled = true; btn.textContent = "Abrindo…";
    try {
      const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
      const r = await fetch("/api/cliente", { method: "POST", headers: { "Content-Type": "application/json", "X-Integra-Token": token || "" }, body: JSON.stringify({ acao: "previa", customerId: c.cid }) });
      let j = {};
      try { j = await r.json(); } catch (e) {}
      if (!r.ok || !j.token) throw new Error(j.erro || "Não foi possível abrir agora.");
      localStorage.setItem("integra-cliente-sessao-v1", JSON.stringify({ token: j.token, nome: j.nome || "", previa: true, ate: Date.now() + ((j.minutos || 30) - 1) * 60000 }));
      location.href = "/cliente";
    } catch (e) {
      alert((e && e.message) || String(e));
      btn.disabled = false; btn.textContent = txt;
    }
  }
  async function baixarExtrato(c, btn) {
    const txt = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "Gerando extrato…"; }
    try {
      if (typeof window.siengeFetchWithRetry !== "function") throw new Error("Sienge indisponível no app.");
      let url = "", titulo = c.titulo, primeiro = null;
      const recusa = (e) => e && (e.status === 422 || e.status === 400 || e.status === 404);
      const tenta = async (t, reneg, cli) => {
        try { url = await pdfDoExtrato(cli || c.cid, t, reneg); if (url) titulo = t; }
        catch (e) { if (!recusa(e)) throw e; if (!primeiro) primeiro = e; }
        return !!url;
      };
      if (!(await tenta(c.titulo, false)) && !(await tenta(c.titulo, true))) {
        // Ficha de co-comprador: o extrato sai pelo titular do título.
        const tit = await titularDoTitulo(c.titulo);
        if (tit && tit !== String(c.cid)) { if (!(await tenta(c.titulo, false, tit))) await tenta(c.titulo, true, tit); }
      }
      if (!url) {
        if (btn) btn.textContent = "Procurando o título no Sienge…";
        let alt = [];
        try { alt = await titulosAlternativos(c); } catch (e) {}
        for (const t of alt) { if (await tenta(t, false) || await tenta(t, true)) break; }
      }
      if (!url) {
        if (primeiro) console.warn("[extrato] " + primeiro.message + " · título " + c.titulo + " · cliente " + c.cid);
        throw new Error(`${MSG_SEM_EXTRATO} (título ${c.titulo})`);
      }
      const nome = `Extrato ${c.emp} ${c.unidades.join(" ")} ｜ Título ${titulo} ｜ ${c.cliente}.pdf`.replace(/\s+/g, " ");
      const a = document.createElement("a");
      a.href = "/api/proxy-download?url=" + encodeURIComponent(url) + "&filename=" + encodeURIComponent(nome);
      a.download = nome;
      document.body.appendChild(a); a.click(); a.remove();
    } catch (e) {
      if (btn) { btn.disabled = false; btn.textContent = txt; }
      alert("Não foi possível baixar o extrato. " + ((e && e.message) || e));
    }
    if (btn) { btn.disabled = false; btn.textContent = txt; }
  }
  const novoId = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : "app-" + Date.now() + "-" + Math.random().toString(36).slice(2);
  // Pedido de informação: entra no Follow-up de cobrança (followup_gestor) e aparece no pop-up do operador no
  // computador, que responde ali; a resposta volta para cá.
  async function enviarPedido(c) {
    const f = est.ficha[c.k] || {};
    const raiz = est.raiz;
    const op = String((raiz.querySelector("#cb-ped-op") || {}).value || "").trim();
    const msg = String((raiz.querySelector("#cb-ped-msg") || {}).value || "").trim().slice(0, 2000);
    if (!op) { alert("Escolha o operador."); return; }
    if (!msg) { alert("Escreva o que você quer saber."); return; }
    est.enviando = true; pintar();
    try {
      const sb = await supa();
      const eu = (window.IntegraCelular && window.IntegraCelular.usuario && window.IntegraCelular.usuario()) || {};
      const autor = String(eu.nome || eu.name || eu.email || "App").trim();
      const agora = new Date().toISOString(), id = novoId();
      const nota = { id: novoId(), date: agora, author: autor, saleId: c.titulo, receivableBillId: c.titulo, contractId: null, unitId: null,
        text: ("PEDIDO DE INFORMAÇÃO PELO APP PARA " + op + ": " + msg).toUpperCase().replace(/[<>]/g, ""), promiseDate: null, promiseStatus: null,
        reminder: null, canal: "Follow up do Gestor", iniciativa: null, promisedInstallments: [], pinned: false, followupGestorId: id, replies: [],
        origem: "followup-gestor", updatedAt: agora, attachments: [] };
      const resumo = { geradoEm: agora, valores: null, pctPago: null, pmp: null, renegociacoes: null, pctEmDia: null, perfil: "",
        diasAtraso: c.dias || 0, acordoQuebrado: false, construcao: f.obra ? { tem: !!f.obra.tem, incerta: !!f.obra.incerta, texto: f.obra.texto } : null,
        lote: null, nex: f.nex ? { tem: !!f.nex.tem, texto: f.nex.texto } : null, ultimoContato: null,
        carteira: c.sj ? "sub judice" : "cobrança interna", vencidoApp: c.valor };
      const r = await sb.from("followup_gestor").insert({
        id, customer_id: c.cid, sale_id: c.titulo, titulo: c.titulo, cliente: c.cliente, unidade: c.unidades.join(", "), empreendimento: c.empNome,
        operador: op, pedido_por: autor, pedido_por_email: String(eu.email || "").toLowerCase(), mensagem: msg, status: "aguardando",
        pedido_em: agora, nota_id: nota.id, extra: { resumo, nota, origem: "app" }
      });
      if (r.error) throw new Error(r.error.message);
      est.pedindo = "";
      est.meusPedidos = null;
      await carregarFicha(c, true);
      alert("Pedido enviado para " + op + ". A resposta aparece aqui na ficha e em Meus pedidos.");
    } catch (e) {
      alert("Não foi possível enviar: " + ((e && e.message) || e));
    }
    est.enviando = false; pintar();
  }
  async function carregarMeusPedidos() {
    if (est.meusPedidos || est.lendoPedidos) return;
    est.lendoPedidos = true;
    try {
      const sb = await supa();
      const eu = (window.IntegraCelular && window.IntegraCelular.usuario && window.IntegraCelular.usuario()) || {};
      const email = String(eu.email || "").toLowerCase();
      const r = email ? await sb.from("followup_gestor").select("id, customer_id, titulo, cliente, unidade, empreendimento, operador, mensagem, status, pedido_em, resposta, respondido_em, respondido_por").eq("pedido_por_email", email).order("pedido_em", { ascending: false }).limit(30) : { data: [] };
      est.meusPedidos = (r && r.data) || [];
    } catch (e) { est.meusPedidos = []; }
    est.lendoPedidos = false;
    pintar();
  }
  const dataHora = (s) => s ? new Date(s).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  function htmlPedido(p, aberto) {
    const ok = p.status === "respondido";
    return `<div class="c3-ped${ok ? " ok" : ""}">
      <div class="c3-ped-top"><b>${ok ? "✓ Respondido" : "⏳ Aguardando"}</b><span>${esc(p.operador || "")} · ${dataHora(p.pedido_em)}</span></div>
      ${aberto !== false ? `<div class="c3-ped-msg">${esc(p.mensagem || "")}</div>` : ""}
      ${ok ? `<div class="c3-ped-resp"><small>${esc(p.respondido_por || p.operador || "")} · ${dataHora(p.respondido_em)}</small>${esc(p.resposta || "")}</div>` : ""}
    </div>`;
  }
  /* 10/12/2026: pedidos da Área do cliente (antecipação e renegociação simuladas pelo próprio cliente). */
  async function carregarPedidosCliente() {
    if (est.pedCli || est.lendoPedCli) return;
    est.lendoPedCli = true;
    try {
      const sb = await supa();
      const r = await sb.from("cliente_pedidos").select("id, tipo, cliente, customer_id, titulo, empreendimento, unidade, detalhe, mensagem, status, atendido_por, resposta, criado_em").in("status", ["novo", "em_atendimento"]).order("criado_em", { ascending: true }).limit(50);
      est.pedCli = (r && r.data) || [];
    } catch (e) { est.pedCli = []; }
    est.lendoPedCli = false;
    pintar();
  }
  function resumoPedidoCliente(p) {
    const d = p.detalhe || {};
    if (p.tipo === "atendimento" && d.financiamento) { const f = d.financiamento; return "🏡 Financiamento da casa própria" + (f.simulacao ? " · simulação: " + f.simulacao : "") + (f.projeto_prefeitura ? " · projeto: " + f.projeto_prefeitura : ""); }
    if (p.tipo === "atendimento") return "Atendimento · " + (d.assunto || "assunto não informado");
    if (p.tipo === "cessao") { const c = d.cessionario || {}; return "Transferência para " + (c.nome || "novo titular") + (c.email ? " · " + c.email : "") + (c.celular ? " · " + c.celular : "") + (d.taxa ? " · taxa " + brl(d.taxa.valor) + " (" + d.taxa.ano + ")" : ""); }
    if (p.tipo === "antecipacao") return `${(d.parcelas || []).length} parcela(s) · ${brl(d.final != null ? d.final : d.original)} até ${dataBr(d.vencimento)}`;
    if (d.modalidade === "transferencia") { const D = d.destino || {}, O = d.origem || {}; return `🔄 Transferência de saldo: devolve ${O.unidade || "título " + (O.titulo || "")} (pago ${brl(O.pago)}; ${d.pct || 90}% = ${brl(d.devolucao)}, antes das despesas) e abate no título ${D.titulo || ""}${D.unidade ? " (" + D.unidade + ")" : ""}: ${(d.abatidasTotal || (d.abatidas || []).length)} parcela(s), ${d.vencidasQuitadas || 0} vencida(s). Conferir IPTU, taxa associativa e outras despesas e fazer o Distrato com permuta.`; }
    if (d.modalidade === "cartao") return `Cartão ${d.bandeira === "eloAmex" ? "Elo/Amex" : "Master/Visa"} · ${d.parcelas}x de ${brl(d.valorParcela)} · total ${brl(d.valorCobrado || d.total)}${d.taxaRepassada ? " (taxa " + d.taxaCartaoPct + "% repassada)" : ""}`;
    return `Atraso ${brl(d.total)} · entrada ${d.entradaPct || 0}% (${brl(d.entrada)})${d.parcelas ? ` + ${d.parcelas}x de ${brl(d.valorParcela)}` : " à vista"}`;
  }
  function htmlPedidosCliente() {
    if (!est.pedCli) { setTimeout(carregarPedidosCliente, 0); return ""; }
    const L = est.pedCli;
    if (!L.length) return "";
    const novos = L.filter((p) => p.status === "novo").length;
    return `<div class="card m2-lista"><div class="m2-lista-tit"><b>📲 Pedidos da Área do cliente</b><span>${novos} novo${novos === 1 ? "" : "s"} · ${L.length - novos} em atendimento</span></div>
      ${L.map((p) => `<button type="button" class="c3-mp" data-pc="${esc(p.id)}"><span><b>${p.tipo === "antecipacao" ? "⏩" : p.tipo === "atendimento" ? (p.detalhe && p.detalhe.financiamento ? "🏡" : "💬") : p.tipo === "cessao" ? "🔁" : "🤝"} ${esc(p.cliente || "Cliente")}</b><small>${esc([p.unidade, p.empreendimento, p.titulo ? "título " + p.titulo : ""].filter(Boolean).join(" · "))}</small></span><i class="${p.status === "novo" ? "" : "ok"}">${p.status === "novo" ? "Novo" : "Em atendimento"}</i></button>
        ${est.pcAberto === p.id ? `<div class="c3-ped"><div class="c3-ped-top"><b>${p.tipo === "antecipacao" ? "Antecipação" : p.tipo === "atendimento" ? "Atendimento" : p.tipo === "cessao" ? "Transferência de titularidade" : "Renegociação"}</b><span>${dataHora(p.criado_em)}${p.atendido_por ? " · " + esc(p.atendido_por) : ""}</span></div>
          <div class="c3-ped-msg">${esc(resumoPedidoCliente(p))}${p.mensagem ? `<br><i style="white-space:pre-wrap">“${esc(p.mensagem)}”</i>` : ""}${p.tipo === "cessao" && p.detalhe && Array.isArray(p.detalhe.documentos) ? `<br>Documentos para a análise de crédito: ${p.detalhe.documentos.filter((x) => /^https:\/\//.test(x.url || "")).map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.nome)}</a>`).join(" · ")}` : ""}</div>
          <div class="c3-form">${p.status === "novo" ? `<button type="button" class="vd-link" data-pc-atender="${esc(p.id)}">Assumir atendimento</button>` : ""}
            <textarea id="pc-resp-${esc(p.id)}" rows="2" placeholder="Resposta para o cliente (aparece em Meus pedidos)"></textarea>
            <div style="display:flex;gap:8px;margin-top:6px"><button type="button" class="btn" data-pc-fim="${esc(p.id)}" data-st="concluido">Responder e concluir</button><button type="button" class="vd-link" data-pc-fim="${esc(p.id)}" data-st="recusado">Recusar</button></div></div></div>` : ""}`).join("")}
    </div>`;
  }
  async function atualizarPedidoCliente(id, campos) {
    try {
      const sb = await supa();
      const r = await sb.from("cliente_pedidos").update(campos).eq("id", id);
      if (r.error) throw new Error(r.error.message);
      est.pedCli = null; est.pcAberto = "";
      carregarPedidosCliente();
    } catch (e) { alert("Não foi possível salvar: " + ((e && e.message) || e)); }
  }
  function htmlMeusPedidos() {
    if (!est.meusPedidos) { setTimeout(carregarMeusPedidos, 0); return ""; }
    const L = est.meusPedidos;
    if (!L.length) return "";
    const resp = L.filter((p) => p.status === "respondido").length;
    return `<div class="card m2-lista"><div class="m2-lista-tit"><b>Meus pedidos</b><span>${resp} respondido${resp === 1 ? "" : "s"} · ${L.length - resp} aguardando</span></div>
      ${L.slice(0, 10).map((p) => `<button type="button" class="c3-mp" data-mp="${esc(p.id)}"><span><b>${esc(p.cliente || "Cliente")}</b><small>${esc([p.unidade, p.empreendimento].filter(Boolean).join(" · "))}</small></span><i class="${p.status === "respondido" ? "ok" : ""}">${p.status === "respondido" ? "Respondido" : "Aguardando"}</i></button>
        ${est.pedAberto === p.id ? htmlPedido(p) : ""}`).join("")}
    </div>`;
  }
  function htmlFicha(c) {
    const f = est.ficha[c.k];
    if (!f || f.carregando) return `<div class="c3-ficha"><p class="m2-sub">Lendo NEX, construção e pedidos…</p></div>`;
    if (f.erro) return `<div class="c3-ficha"><p class="cp-erro">Não foi possível ler a ficha: ${esc(f.erro)} <button type="button" class="vd-link" data-ficha-de-novo="${esc(c.k)}">Tentar de novo</button></p></div>`;
    const aguardando = (f.pedidos || []).find((p) => p.status === "aguardando");
    const opcoes = f.ops.slice();
    if (f.sugerido && opcoes.indexOf(f.sugerido) < 0) opcoes.unshift(f.sugerido);
    const form = est.pedindo === c.k ? `<div class="c3-form">
        <label>Operador<select id="cb-ped-op">${!f.sugerido ? `<option value="">Escolha…</option>` : ""}${opcoes.map((o) => `<option value="${esc(o)}" ${o === f.sugerido ? "selected" : ""}>${esc(o)}${o === f.sugerido ? " (operador da cidade)" : ""}</option>`).join("")}</select></label>
        <label>O que você quer saber<textarea id="cb-ped-msg" rows="3" maxlength="2000" placeholder="Ex.: como está a negociação deste título? Há promessa de pagamento?"></textarea></label>
        ${aguardando ? `<small class="ob-nota">Já há um pedido aguardando ${esc(aguardando.operador)}. Enviar cria outro.</small>` : ""}
        <div class="c3-form-bt"><button type="button" class="vd-link" data-ped-cancelar="1">Cancelar</button><button type="button" class="c3-bt on" data-ped-enviar="${esc(c.k)}" ${est.enviando ? "disabled" : ""}>${est.enviando ? "Enviando…" : "Enviar ao operador"}</button></div>
      </div>` : "";
    return `<div class="c3-ficha">
      ${f.sugerido ? `<div class="c3-tags"><span class="c3-tag op">Operador: ${esc(f.sugerido)}</span></div>` : ""}
      <div class="c3-info"><b class="${f.nex.tem ? "sim" : ""}">NEX</b><span>${esc(f.nex.texto)}</span></div>
      <div class="c3-info"><b class="${f.obra.tem ? "sim" : ""}">Construção</b><span>${esc(f.obra.texto)}</span></div>
      <div class="c3-bts">
        <button type="button" class="c3-bt" data-extrato="${esc(c.k)}">📄 Baixar extrato</button>
        <button type="button" class="c3-bt on" data-pedir="${esc(c.k)}">💬 Pedir informação</button>
        ${c.cid ? `<button type="button" class="c3-bt" data-ver-cliente="${esc(c.k)}">👁 Ver como cliente</button>` : ""}
        ${c.titulo ? `<button type="button" class="c3-bt${est.sim && est.sim.k === c.k ? " on" : ""}" data-sim="${esc(c.k)}">🤝 Simular renegociação</button>` : ""}
      </div>
      ${form}
      ${(f.pedidos || []).length ? `<div class="m2-sub">Pedidos de informação deste título</div>${f.pedidos.slice(0, 5).map((p) => htmlPedido(p)).join("")}` : ""}
    </div>`;
  }
  function htmlCarteira(D) {
    // Divisão interna × sub judice com o filtro de aging (sem o da carteira).
    const soma = (sj) => D.clientes.filter((c) => c.sj === sj && passaAging(c.faixa)).reduce((t, c) => { t.v += c.valor; t.n++; return t; }, { v: 0, n: 0 });
    const i = soma(false), s = soma(true), tot = i.v + s.v || 1;
    return `<div class="c3-cart">
      <button type="button" class="${est.carteira === "i" ? "on" : ""}" data-carteira="i"><small>Cobrança interna</small><b>${curto(i.v)}</b><span>${int(i.n)} cliente${i.n === 1 ? "" : "s"} · ${pct(i.v / tot * 100)}</span></button>
      <button type="button" class="sj ${est.carteira === "s" ? "on" : ""}" data-carteira="s"><small>⚖ Sub judice</small><b>${curto(s.v)}</b><span>${int(s.n)} cliente${s.n === 1 ? "" : "s"} · ${pct(s.v / tot * 100)}</span></button>
      <div class="c3-cart-barra"><i style="width:${(i.v / tot * 100).toFixed(1)}%"></i></div>
    </div>`;
  }

  // ---------- pedaços ----------
  // 10/12/2026: KPIs em destaque (cartão verde-escuro): atraso, % da carteira, recebido e contratos.
  function htmlTotal(t, titulo) {
    const pctC = t.contratos ? t.inad / t.contratos * 100 : 0;
    return window.IntegraUI.hero({ rotulo: titulo, valor: curto(t.atraso), lado: { v: pct(t.pct), r: "da carteira", cls: corPct(t.pct) },
      kpis: [{ v: curto(t.recebido), r: "recebido" }, { v: int(t.inad), r: "contratos em atraso", cls: t.inad ? "atencao" : "ok" }, { v: pct(pctC), r: "dos " + int(t.contratos) + " contratos" }],
      nota: t.recebidoDist > 0 ? `Recebido inclui ${curto(t.recebidoDist)} de ${int(t.distratosMes)} distrato${t.distratosMes === 1 ? "" : "s"} deste mês.` : "" });
  }
  // Faixas de atraso; cada uma abre o nível seguinte (clientes daquela faixa).
  function htmlAging(faixas, total, titulo) {
    const linhas = FAIXAS.filter((f) => passaAging(f.id)).map((f) => ({ f, o: faixas[f.id] || { n: 0, v: 0 } }));
    if (!est.aging && faixas.sd && faixas.sd.n) linhas.push({ f: SEM_DATA, o: faixas.sd });
    const maior = Math.max(1, ...linhas.map((x) => x.o.v));
    return `<div class="card"><div class="vd-tit">${esc(titulo)}</div><small class="ob-nota">${est.nivel.emp || est.ver !== "faixa" ? "Toque numa faixa para ver os clientes." : "Toque numa faixa para ver os empreendimentos e os clientes."}</small>
      <div class="cb-aging">${linhas.map((x) => `<button type="button" class="cb-ag c2-ag" data-faixa="${x.f.id}" ${x.o.n ? "" : "disabled"}>
        <span class="cb-ag-nome">${esc(x.f.nome)}</span>
        <span class="cb-ag-barra"><i style="width:${(x.o.v / maior * 100).toFixed(1)}%;background:${x.f.cor}"></i></span>
        <span class="cb-ag-val"><b>${curto(x.o.v)}</b><small>${x.o.n} cliente${x.o.n === 1 ? "" : "s"} · ${pct(total > 0 ? x.o.v / total * 100 : 0)}</small></span>
        <span class="c2-seta">${x.o.n ? "›" : ""}</span>
      </button>`).join("")}</div></div>`;
  }
  const nomeAging = () => est.aging === "31" ? "31 dias ou mais" : est.aging ? faixaPorId(est.aging).nome : "Todos";
  // 10/12/2026: filtros discretos: uma linha com o resumo; tocar abre carteira, aging e quitados.
  function htmlFiltroAging() {
    const n = (est.carteira ? 1 : 0) + (est.aging ? 1 : 0) + (est.quitados ? 1 : 0);
    const res = [est.carteira ? CARTEIRAS.find((c) => c.id === est.carteira).nome : "", est.aging ? nomeAging() : "", est.quitados ? "com quitados" : ""].filter(Boolean);
    return `<div class="c4-fbar"><button type="button" class="c4-fbtn${n ? " on" : ""}" id="cb-fbtn">Filtros${n ? ` <i>${n}</i>` : ""} <span>${est.fAberto ? "▴" : "▾"}</span></button>
        <span class="c4-fres">${res.length ? res.map(esc).join(" · ") : "Toda a carteira · todos os atrasos"}</span>
        ${n ? `<button type="button" class="c4-flimpa" id="cb-flimpa">Limpar</button>` : ""}</div>
      ${est.fAberto ? `<div class="c4-fpainel">
        <div class="c2-agf"><span>Carteira</span>${CARTEIRAS.map((c) => `<button type="button" class="f2-chip${est.carteira === c.id ? " on" : ""}" data-carteira="${c.id}">${esc(c.nome)}</button>`).join("")}</div>
        <div class="c2-agf"><span>Aging</span>${FILTROS_AGING.map((f) => `<button type="button" class="f2-chip${est.aging === f.id ? " on" : ""}" data-aging="${f.id}">${esc(f.nome)}</button>`).join("")}</div>
        ${est.aging === "31" ? `<small class="ob-nota">31+ dias: corte do resultado operacional.</small>` : ""}
        <label class="cb-quit"><input type="checkbox" id="cb-quit" ${est.quitados ? "checked" : ""}> Somar os contratos quitados no recebido</label>
      </div>` : ""}`;
  }
  const clientesFiltro = (D, emp) => D.clientes.filter((c) => (!emp || c.emp === emp) && passaAging(c.faixa) && passaCarteira(c));

  /* 19/12/2026: trilha clicável dos níveis. Ver por empreendimento: Cobrança › Empreendimento › Faixa › Cliente.
     Ver por tempo de atraso: Cobrança › Faixa › Empreendimento › Cliente. */
  function trilha() {
    const n = est.nivel, D = est.dados;
    const e = n.emp && D.emp.find((x) => x.id === n.emp);
    const f = n.faixa ? faixaPorId(n.faixa) : null;
    const P = [{ t: "Cobrança", attr: 'data-ir="geral"' }];
    if (est.ver === "faixa") {
      if (f) P.push({ t: f.nome, attr: 'data-ir="faixa"' });
      if (n.clientes) P.push({ t: e ? e.nome : f ? "Todos os empreendimentos" : "Clientes em atraso", attr: 'data-ir="clientes"' });
    } else {
      if (e) P.push({ t: e.nome, attr: 'data-ir="emp"' });
      if (n.clientes) P.push({ t: f ? f.nome : e ? "Todos os atrasos" : "Clientes em atraso", attr: 'data-ir="clientes"' });
    }
    const c = est.fichaK && cliPorK(est.fichaK);
    if (c) P.push({ t: c.cliente });
    return window.IntegraUI.trilha(P, 'data-ir="voltar"');
  }
  const cliPorK = (k) => (est.dados && est.dados.clientes.find((x) => x.k === k)) || ((est.consulta && est.consulta.lista) || []).find((x) => x.k === k) || null;

  /* 12/12/2026: Cobrança resumida no padrão do app: filtros numa linha, destaque, consulta de cliente (por nome ou
     título, em toda a carteira) e tópicos. Os níveis Empreendimento e Clientes continuam abaixo dos tópicos. */
  function htmlListaEmp(D) {
    const ord = D.emp.filter((e) => e.atraso > 0 || e.contratos > 0).slice().sort((a, b) => est.ordemEmp === "valor" ? atrasoDe(b).v - atrasoDe(a).v : est.ordemEmp === "nome" ? a.nome.localeCompare(b.nome, "pt-BR") : (pctDe(b) || 0) - (pctDe(a) || 0));
    const ordBtn = (k, txt) => `<button type="button" class="${est.ordemEmp === k ? "on" : ""}" data-ordem-emp="${k}">${txt}</button>`;
    return `<div class="u-chips">${ordBtn("pct", "Maior % de atraso")}${ordBtn("valor", "Maior valor")}${ordBtn("nome", "Nome")}</div>`
      + window.IntegraUI.secao("", window.IntegraUI.barras(ord.slice(0, est.mostrarEmp).map((e) => { const p = pctDe(e), a = atrasoDe(e); return {
          nome: e.nome, v: est.ordemEmp === "valor" ? a.v : (p || 0), cor: p >= 5 ? "#dc2626" : p >= 2 ? "#f59e0b" : "#16a34a",
          txt: `${pct(p)} <small>${curto(a.v)}</small>`, sub: `${a.n} de ${e.contratos} contrato${e.contratos === 1 ? "" : "s"} em atraso · recebido ${curto(recebidoDe(e))}`, attr: `data-emp="${esc(e.id)}"` }; }), { vazioToca: true })
        + window.IntegraUI.mais("cb-mais-emp", ord.length - est.mostrarEmp));
  }
  function topicosCob(D, t) {
    const sj = D.clientes.filter((c) => c.sj && passaAging(c.faixa)).reduce((x, c) => x + c.valor, 0);
    if (!est.pedCli) setTimeout(carregarPedidosCliente, 0);
    if (!est.meusPedidos) setTimeout(carregarMeusPedidos, 0);
    const pc = est.pedCli || [], mp = est.meusPedidos || [];
    const novos = pc.filter((p) => p.status === "novo").length, resp = mp.filter((p) => p.status === "respondido").length;
    return [
      { grupo: "Mais", id: "cart", ic: "⚖️", tit: "Cobrança interna × sub judice", resumo: `Interna <b>${curto(t.atraso - sj > 0 ? t.atraso - sj : 0)}</b> · sub judice <b>${curto(sj)}</b>` },
      { grupo: "Mais", id: "ped", ic: "📲", tit: "Pedidos", alerta: !!novos,
        resumo: (est.pedCli && est.meusPedidos) ? `<b class="${novos ? "ruim" : ""}">${novos}</b> pedido${novos === 1 ? "" : "s"} novo${novos === 1 ? "" : "s"} de clientes · ${resp} resposta${resp === 1 ? "" : "s"} aos seus pedidos` : "Lendo os pedidos…" },
      { grupo: "Mais", id: "hist", ic: "📈", tit: "Histórico por fechamento", resumo: "Contratos ativos × valor em atraso, mês a mês" }
    ];
  }
  function htmlGeral(D) {
    const t = somar(D.emp);
    const UI = window.IntegraUI;
    if (est.topico) {
      const tp = topicosCob(D, t).find((x) => x.id === est.topico);
      if (tp) {
        let corpo = "";
        if (tp.id === "cart") corpo = htmlCarteira(D) + `<button type="button" class="u-mais" data-ir="clientes">Ver os clientes ${est.carteira === "s" ? "sub judice" : est.carteira === "i" ? "da cobrança interna" : ""} ›</button>`;
        else if (tp.id === "ped") { const a = htmlPedidosCliente(), b = htmlMeusPedidos(); corpo = a + b || UI.vazio(est.pedCli && est.meusPedidos ? "Nenhum pedido em aberto." : "Lendo os pedidos…"); }
        else if (tp.id === "hist") { est.histAberto = true; corpo = htmlHist(); }
        return UI.pagina(tp.tit, tp.resumo) + htmlFiltroAging() + corpo;
      }
      est.topico = "";
    }
    // 19/12/2026: primeiro nível já na tela, pela forma escolhida em "Ver por"; tocar abre o nível seguinte.
    const nCli = clientesFiltro(D).length;
    const lista = est.ver === "faixa"
      ? (t.atraso > 0 ? htmlAging(t.faixas, t.atraso, "Valor em atraso por tempo de atraso") : UI.secao("", `<p class="m2-sub ok">Nenhum contrato em atraso.</p>`))
      : htmlListaEmp(D);
    return `${htmlMeta()}
      ${htmlFiltroAging()}
      ${htmlTotal(t, est.carteira === "s" ? "Sub judice em atraso" : est.carteira === "i" ? "Cobrança interna em atraso" : "Total em atraso")}
      ${htmlConsulta()}
      ${UI.segmento("Ver por", [{ id: "emp", t: "🏘️ Empreendimento" }, { id: "faixa", t: "⏳ Tempo de atraso" }], est.ver, "ver")}
      ${lista}
      <button type="button" class="c2-todos" data-ir="todos">👥 Ver todos os ${int(nCli)} clientes em atraso <span>›</span></button>
      ${UI.topicos(topicosCob(D, t))}`;
  }

  /* 12/12/2026: consulta de qualquer cliente da carteira (em dia, em atraso, quitado ou distratado) por nome ou
     número do título/contrato, com o resumo do título e a ficha (extrato, pedido ao operador, ver como cliente). */
  const SIT_TIT = { adimplente: ["Em dia", "ok"], inadimplente: ["Em atraso", "ruim"], quitado: ["Quitado", "ok"], distratado: ["Distratado", ""] };
  function resumoDe(r, hoje) {
    const ab = (Array.isArray(r.open_parcelas) ? r.open_parcelas : []).map((o) => ({ due: String(o && o.due || "").slice(0, 10), val: num(o && o.val), venc: !!(o && (o.overdue === true || (o.due && String(o.due).slice(0, 10) < hoje))) }))
      .filter((o) => o.due).sort((a, b) => a.due.localeCompare(b.due));
    const venc = ab.filter((o) => o.venc), prox = ab.find((o) => !o.venc);
    const pago = num(r.received_amount), saldo = num(r.outstanding_balance) || (num(r.kpi_a_vencer) + num(r.kpi_vencidas));
    // 12/12/2026: sem o valor do contrato no estoque (alguns títulos do Sienge), usa recebido + saldo a receber.
    const cv = num(r.contract_value), contratoEst = !cv && pago + saldo > 0;
    return { rel: String(r.rel_fin || ""), contrato: cv || (contratoEst ? pago + saldo : 0), contratoEst, pago, saldo, vencido: num(r.kpi_vencidas), aVencer: num(r.kpi_a_vencer),
      vencidas: venc.length, maisAntiga: venc[0] ? venc[0].due : "", prox: prox || null, quitacao: r.quitacao_date || "", distrato: r.distrato_data || "" };
  }
  function htmlResumoTitulo(c) {
    const r = c.res;
    if (!r) return "";
    const sit = SIT_TIT[r.rel] || [r.rel || "—", ""];
    const tot = r.pago + r.saldo, pPago = tot > 0 ? r.pago / tot * 100 : 0;
    const diasAtr = r.maisAntiga ? Math.round((new Date(hojeIso() + "T12:00:00") - new Date(r.maisAntiga + "T12:00:00")) / 864e5) : 0;
    return `<div class="u-resumo-tit"><div class="u-resumo-top"><span class="u-sit ${sit[1]}">${esc(sit[0])}</span><span>Título <b>${esc(c.titulo || "—")}</b>${c.contrato ? ` · contrato ${esc(c.contrato)}` : ""}</span></div>
      <div class="u-pago"><span><i style="width:${pPago.toFixed(1)}%"></i></span><small>${pct(pPago)} pago</small></div>`
      + window.IntegraUI.grade([
        [r.contratoEst ? "Valor do contrato (pago + saldo)" : "Valor do contrato", r.contrato ? brl(r.contrato) : "—"],
        ["Já pago", brl(r.pago), "ok"],
        ["Saldo a receber", brl(r.saldo)],
        ["Em atraso", r.vencido ? brl(r.vencido) : "nada", r.vencido ? "ruim" : "ok"],
        r.vencidas ? ["Parcelas vencidas", `${r.vencidas} · a mais antiga há ${diasAtr} dias`, "lg ruim"] : null,
        r.prox ? ["Próxima parcela", `${dataBr(r.prox.due)} · ${brl(r.prox.val)}`, "lg"] : null,
        r.quitacao ? ["Quitado em", dataBr(String(r.quitacao)), "lg ok"] : null,
        r.distrato ? ["Distratado em", dataBr(String(r.distrato)), "lg"] : null
      ]) + `</div>`;
  }
  async function consultar(q) {
    q = String(q || "").trim();
    est.consulta = { q, lista: null, erro: "" };
    if (!q) { est.consulta = null; pintar(); return; }
    if (q.length < 3 && !/^\d+$/.test(q)) { est.consulta.lista = []; pintar(); focarConsulta(); return; }
    pintar(); focarConsulta();
    try {
      const sb = await supa();
      const campos = "id, name, enterprise_id, enterprise_name, customer_id, customer_name, receivable_bill_id, contract_number, contract_id, rel_fin, contract_value, received_amount, kpi_a_vencer, kpi_vencidas, outstanding_balance, open_parcelas, quitacao_date, distrato_data";
      const so = q.replace(/[^0-9]/g, "");
      let r;
      if (so && so.length === q.replace(/\s/g, "").length) r = await sb.from("estoque_comercial").select(campos).or(`receivable_bill_id.eq.${so},contract_number.eq.${so}`).limit(30);
      else r = await sb.from("estoque_comercial").select(campos).ilike("customer_name", "%" + q.replace(/[%_,()*]/g, " ").trim() + "%").order("customer_name").limit(60);
      if (r.error) throw new Error(r.error.message);
      if (est.consulta.q !== q) return;
      const hoje = hojeIso(), D = est.dados || {}, por = {};
      const sjC = D.sjClientes || new Set(), sjT = D.sjTitulos || new Set(), sjN = D.sjNomes || new Set();
      (r.data || []).forEach((x) => {
        const k = chaveContrato(x);
        if (!k) return;
        if (por[k]) { if (x.name && por[k].unidades.indexOf(x.name) < 0) por[k].unidades.push(x.name); return; }
        const res = resumoDe(x, hoje);
        const cid = String(x.customer_id || "");
        por[k] = { k: "q" + k, cid, sj: sjC.has(cid) || sjN.has(nomeSj(x.customer_name)) || sjT.has(cid + "-" + String(x.receivable_bill_id || "")), emp: String(x.enterprise_id || ""), empNome: String(x.enterprise_name || "").trim(),
          cliente: String(x.customer_name || "Cliente " + cid).trim(), unidades: x.name ? [x.name] : [], titulo: String(x.receivable_bill_id || ""), contrato: String(x.contract_number || ""),
          valor: res.vencido, dias: 0, faixa: "sd", parcelas: [], res };
      });
      const ordem = { inadimplente: 0, adimplente: 1, quitado: 2, distratado: 3 };
      est.consulta.lista = Object.keys(por).map((k) => por[k]).sort((a, b) => (ordem[a.res.rel] == null ? 9 : ordem[a.res.rel]) - (ordem[b.res.rel] == null ? 9 : ordem[b.res.rel]) || a.cliente.localeCompare(b.cliente, "pt-BR"));
    } catch (e) {
      est.consulta.erro = (e && e.message) || String(e); est.consulta.lista = [];
    }
    pintar();
    focarConsulta();
  }
  function focarConsulta() {
    const n = document.getElementById("cb-consulta");
    if (n && est.consulta && est.consulta.q) { n.focus(); const k = n.value.length; try { n.setSelectionRange(k, k); } catch (e) {} }
  }
  function htmlConsulta() {
    const UI = window.IntegraUI, C = est.consulta || { q: "" };
    let corpo = "";
    if (C.q && C.q.length < 3 && !/^\d+$/.test(C.q)) corpo = UI.vazio("Digite pelo menos 3 letras do nome ou o número do título.");
    else if (C.q && C.lista === null) corpo = `<div class="carregando"><div class="giro"></div>Procurando…</div>`;
    else if (C.q && C.erro) corpo = `<p class="cp-erro">${esc(C.erro)}</p>`;
    else if (C.q) corpo = C.lista.length ? C.lista.slice(0, 25).map((c) => {
      const sit = SIT_TIT[c.res.rel] || ["", ""];
      return UI.linha({ sinal: sit[1] || "", tit: c.cliente, sub: esc([c.unidades.join(", "), c.empNome].filter(Boolean).join(" · ")) + ` · título ${esc(c.titulo)}`,
        dir: esc(sit[0]) + (c.res.vencido ? `<small>${curto(c.res.vencido)}</small>` : ""), dirCls: sit[1], attr: `data-ficha="${esc(c.k)}"` }).replace('class="u-lin-seta">▾', 'class="u-lin-seta">›');
    }).join("") + (C.lista.length > 25 ? UI.vazio("Mostrando 25 de " + C.lista.length + ". Refine a busca.") : "") : UI.vazio("Nenhum título encontrado.");
    return `<section class="card u-sec u-consulta"><div class="u-sec-tit"><b>🔎 Consultar cliente</b>${C.q ? `<button type="button" class="u-sec-acao" id="cb-cq-limpa">Limpar ✕</button>` : ""}</div>
      ${UI.busca("cb-consulta", "Nome do cliente ou nº do título", C.q)}${corpo}</section>`;
  }
  // Nível 1: um empreendimento
  function htmlEmp(D, e) {
    const t = somar([e]);
    const n = clientesFiltro(D, e.id).length;
    return `${trilha()}
      ${htmlFiltroAging()}
      ${htmlTotal(t, "Em atraso em " + e.nome)}
      <button type="button" class="c2-todos" data-ir="clientes">👥 Ver os ${int(n)} clientes em atraso <span>›</span></button>
      ${t.atraso > 0 ? htmlAging(faixasDe(e), t.atraso, "Aging do atraso") : `<div class="card"><p class="m2-sub ok">Nenhum contrato em atraso.</p></div>`}`;
  }
  // 19/12/2026: nível de uma faixa de atraso (Ver por tempo de atraso): empreendimentos com clientes nessa faixa.
  function htmlFaixa(D, f) {
    const UI = window.IntegraUI;
    const cl = D.clientes.filter((c) => c.faixa === f.id && passaCarteira(c));
    const tot = cl.reduce((x, c) => x + c.valor, 0);
    const geral = somar(D.emp).atraso;
    const por = {};
    cl.forEach((c) => { const o = por[c.emp] || (por[c.emp] = { id: c.emp, n: 0, v: 0 }); o.n++; o.v += c.valor; });
    const nomeEmp = {}; D.emp.forEach((e) => { nomeEmp[e.id] = e.nome; });
    const L = Object.keys(por).map((k) => por[k]).sort((a, b) => b.v - a.v);
    return `${trilha()}
      ${htmlFiltroAging()}
      ${UI.hero({ rotulo: f.id === "sd" ? "Em atraso sem data da parcela" : "Em atraso há " + f.nome.toLowerCase(), valor: curto(tot), lado: { v: pct(geral > 0 ? tot / geral * 100 : 0), r: "do atraso" },
        kpis: [{ v: int(cl.length), r: "clientes" }, { v: int(L.length), r: "empreendimentos" }] })}
      <button type="button" class="c2-todos" data-ir="clientes">👥 Ver os ${int(cl.length)} clientes desta faixa <span>›</span></button>
      ${L.length ? UI.secao("Por empreendimento", `<small class="ob-nota">Toque num empreendimento para ver os clientes.</small>` + UI.barras(L.map((x) => ({
        nome: nomeEmp[x.id] || "Empreendimento " + x.id, v: x.v, cor: f.cor, txt: `${curto(x.v)}`, sub: `${x.n} cliente${x.n === 1 ? "" : "s"} · ${pct(tot > 0 ? x.v / tot * 100 : 0)} da faixa`, attr: `data-emp-fx="${esc(x.id)}"` })))) : UI.secao("", UI.vazio("Nenhum cliente nesta faixa."))}`;
  }
  // 19/12/2026: ficha do cliente em página própria: atraso, contrato, parcelas vencidas, situação (NEX, obra) e ações.
  function htmlFichaPag(c) {
    const UI = window.IntegraUI;
    const f = faixaPorId(c.faixa), r = c.res || {};
    const venc = c.valor || r.vencido || 0;
    const dias = c.dias || (r.maisAntiga ? Math.round((new Date(hojeIso() + "T12:00:00") - new Date(r.maisAntiga + "T12:00:00")) / 864e5) : 0);
    const tags = [c.sj ? `<span class="sj">⚖ Sub judice</span>` : `<span>Cobrança interna</span>`, venc ? `<span class="ruim">${dias ? dias + " dias de atraso" : "em atraso"}</span>` : "", c.faixa && c.faixa !== "sd" ? `<span>${esc(f.nome)}</span>` : ""].join("");
    return `${trilha()}
      ${UI.secao("", `<div class="u-pag" style="margin:0 0 6px"><div><b>${esc(c.cliente)}</b><small>${esc([c.empNome, c.unidades.join(", ")].filter(Boolean).join(" · "))}</small></div></div>
        <div class="cb-ficha-top">${tags}</div>
        ${UI.grade([["Em atraso", venc ? brl(venc) : "nada", venc ? "ruim" : "ok"], ["Parcelas vencidas", String(c.parcelas.length || r.vencidas || 0)]])}`)}
      ${UI.secao("Contrato", htmlResumoTitulo(c))}
      ${c.parcelas.length ? UI.secao("Parcelas vencidas", c.parcelas.map((o) => `<div class="cb-parc"><span>${dataBr(o.due)}</span><b>${brl(o.val)}</b></div>`).join("") + `<small class="ob-nota">Valor em atraso com encargos: ${brl(c.valor)}.</small>`, { dir: c.parcelas.length + " parcela" + (c.parcelas.length === 1 ? "" : "s") }) : ""}
      ${UI.secao("Situação e ações", htmlFicha(c))}
      ${est.sim && est.sim.k === c.k ? `<div id="cb-sim">${UI.secao("Simulador de renegociação", htmlSim(c))}</div>` : ""}`;
  }
  /* 24/12/2026: simulador de renegociação (as regras do Integra e da Área do cliente, servidor: equipe-reneg). A equipe
     vê todas as modalidades, inclusive as bloqueadas, com o motivo. Só simula: nada vai para o Sienge nem ao cliente. */
  const SIM_NOMES = { somar: ["➕", "Somar às próximas"], diluir: ["🧩", "Diluir no que falta"], deslocar: ["📆", "Acordo separado"], cartao: ["💳", "Cartão de crédito"] };
  async function abrirSim(c, forcar) {
    if (est.sim && est.sim.k === c.k && !forcar) { est.sim = null; pintar(); return; }
    est.sim = { k: c.k, carregando: true };
    pintar();
    try {
      const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
      const r = await fetch("/api/cliente", { method: "POST", headers: { "Content-Type": "application/json", "X-Integra-Token": token || "" }, body: JSON.stringify({ acao: "equipe-reneg", titulo: c.titulo }) });
      let j = {};
      try { j = await r.json(); } catch (e) {}
      if (!r.ok) throw new Error(j.erro || "Não foi possível simular agora.");
      if (!est.sim || est.sim.k !== c.k) return;
      const mods = ((j.equipe && j.equipe.modalidades) || []).filter((m) => !m.indisponivel);
      const pri = mods.find((m) => m.liberada) || mods[0] || null;
      est.sim = { k: c.k, R: j, mod: pri ? pri.mod : "", st: {} };
    } catch (e) { if (est.sim && est.sim.k === c.k) est.sim = { k: c.k, erro: (e && e.message) || String(e) }; }
    pintar();
    const box = est.raiz && est.raiz.querySelector("#cb-sim"); if (box && box.scrollIntoView) box.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function simAtual() {
    const S = est.sim, R = S && S.R;
    if (!R || !R.equipe || !window.RenegSimulador) return null;
    const p = R.equipe.modalidades.find((m) => m.mod === S.mod);
    if (!p || p.indisponivel) return null;
    const st = S.st[S.mod] || (S.st[S.mod] = {});
    return { R, p, st, r: window.RenegSimulador.calcular(R, p, st) };
  }
  function simResultado(x) {
    const { R, p, r } = x, atual = R.parcelaFutura || R.parcelaAtual || 0;
    const linhas = p.mod === "cartao"
      ? [["No cartão", `${r.n}x de ${brl(r.parcela)}`], ["Total no cartão", brl(r.cartao.cobrado) + (r.cartao.repassa && r.cartao.taxa > 0 ? ` (taxa ${String(r.cartao.taxa).replace(".", ",")}%)` : " (sem acréscimo)")]]
      : [["Entrada", `${brl(r.sinal)} (${String(r.pct).replace(".", ",")}%)`],
        p.mod === "somar" ? ["Depois", `${r.n} parcela${r.n === 1 ? "" : "s"} de ${brl(atual + r.parcela)}${atual ? " (eram " + brl(atual) + ")" : ""}`]
        : p.mod === "diluir" ? ["Depois", `${r.n} parcelas de ${brl(atual + r.parcela)}${atual ? " (eram " + brl(atual) + ")" : ""}`]
        : ["Acordo", `${r.n}x de ${brl(r.parcela)}, depois voltam as de ${brl(atual)}`],
        ["Saldo renegociado", brl(r.saldo)]];
    return `<div class="sim-res">${linhas.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join("")}</div>`;
  }
  function simTexto(c, x) {
    const { R, p, r } = x, atual = R.parcelaFutura || R.parcelaAtual || 0;
    const L = [`Proposta de renegociação · ${[c.empNome, c.unidades.join(", ")].filter(Boolean).join(" · ")}`, `Em atraso: ${brl(R.total)} (${R.qtdVencidas} parcela${R.qtdVencidas === 1 ? "" : "s"} + multa e juros)`, `Opção: ${SIM_NOMES[p.mod][1]}`];
    if (p.mod === "cartao") L.push(`${r.n}x de ${brl(r.parcela)} no cartão (${r.cartao.bandeira === "eloAmex" ? "Elo / Amex" : "Master / Visa"}), total ${brl(r.cartao.cobrado)}`);
    else {
      L.push(`Entrada: ${brl(r.sinal)}`);
      L.push(p.mod === "somar" ? `Depois: ${r.n} parcela${r.n === 1 ? "" : "s"} de ${brl(atual + r.parcela)}, e voltam as de ${brl(atual)}`
        : p.mod === "diluir" ? `Depois: as ${r.n} parcelas que faltam ficam em ${brl(atual + r.parcela)}`
        : `Depois: acordo de ${r.n}x de ${brl(r.parcela)}; em seguida voltam as parcelas de ${brl(atual)}`);
    }
    L.push("Simulação de hoje, sujeita à confirmação da Cobrança.");
    return L.join("\n");
  }
  function htmlSim(c) {
    const S = est.sim;
    if (S.carregando) return `<p class="m2-sub">Lendo o título no Sienge e as regras de renegociação…</p>`;
    if (S.erro) return `<p class="cp-erro">${esc(S.erro)} <button type="button" class="vd-link" data-sim-de-novo="${esc(c.k)}">Tentar de novo</button></p>`;
    const R = S.R;
    if (R.semAtraso) return `<p class="ob-nota">Este título está em dia no Sienge: não há parcelas vencidas para renegociar.</p>`;
    const E = R.equipe || { modalidades: [] };
    const x = simAtual();
    const meses = R.mesesContrato == null ? "—" : R.mesesContrato + (R.mesesContrato === 1 ? " mês" : " meses");
    const UI = window.IntegraUI;
    const p = x && x.p, r = x && x.r;
    return `${UI.grade([["Em atraso", brl(R.total), "ruim"], ["Vencidas", `${R.qtdVencidas} · ${brl(R.totalVencido)}`], ["Multa e juros", brl(R.encargos)], ["% pago", pct(R.pctPago)],
        ["Prazo médio de pagamento", (R.pmp > 0 ? "+" : "") + R.pmp + " dias"], ["Acordos anteriores", String(R.acordos)], ["Parcelas pagas", String(R.qtdPagas)], ["Tempo de contrato", meses]])}
      <small class="ob-nota">Taxa ${R.taxaDoContrato ? "do contrato" : "padrão"}: ${(R.taxa * 100).toLocaleString("pt-BR", { maximumFractionDigits: 4 })}% ao mês.</small>
      ${E.geral ? `<div class="sim-aviso">🔒 ${esc(E.geral)}</div>` : ""}
      <div class="sim-mods">${E.modalidades.map((m) => `<button type="button" data-sim-mod="${m.mod}" class="${m.mod === S.mod ? "on" : ""}${m.liberada ? "" : " fora"}" ${m.indisponivel ? "disabled" : ""}>
        <span>${SIM_NOMES[m.mod][0]}</span><b>${SIM_NOMES[m.mod][1]}</b><small>${m.indisponivel ? "não se aplica" : m.liberada ? "✓ liberada" : "🔒 fora da regra"}</small></button>`).join("")}</div>
      ${p && !p.liberada ? `<div class="sim-aviso">${esc(p.motivo || E.geral || "Fora da regra.")} A simulação serve de referência: para fechar, precisa de liberação.</div>` : ""}
      ${E.modalidades.filter((m) => m.indisponivel).map((m) => `<small class="ob-nota">${SIM_NOMES[m.mod][1]}: ${esc(m.motivo)}</small>`).join("")}
      ${x ? `<div class="c3-form sim-form">
        ${p.mod !== "cartao" ? `<label>Entrada<span class="sim-ent">R$ <input type="text" inputmode="decimal" id="sim-val" value="${r.sinal.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}"><i id="sim-pct">${String(r.pct).replace(".", ",")}%</i></span></label>
          ${(p.sinalMax || 100) > p.sinalMin ? `<input type="range" id="sim-ent" min="${p.sinalMin}" max="${p.sinalMax || 100}" step="1" value="${Math.round(r.pct)}" aria-label="Entrada em %">` : ""}
          <small class="ob-nota" id="sim-min">Mínima ${brl(r.vMin)} (${String(p.sinalMin).replace(".", ",")}%).</small>`
        : `<label>Bandeira</label><div class="sim-chips">${[["masterVisa", "Master / Visa"], ["eloAmex", "Elo / Amex"]].map(([k, t]) => `<button type="button" data-sim-band="${k}" class="${(x.st.bandeira || "masterVisa") === k ? "on" : ""}">${t}</button>`).join("")}</div>`}
        ${r.nMax > r.nMin ? `<label>Parcelas <b id="sim-nx">${r.n}x</b></label><input type="range" id="sim-n" min="${r.nMin}" max="${r.nMax}" step="1" value="${r.n}" aria-label="Parcelas">` : ""}
        <div id="sim-din">${simResultado(x)}</div>
        <div class="c3-form-bt"><button type="button" class="vd-link" data-sim-fechar="1">Fechar</button><button type="button" class="c3-bt on" data-sim-copiar="${esc(c.k)}">📋 Copiar proposta</button></div>
      </div>` : ""}`;
  }
  function ligarSim(raiz) {
    raiz.querySelectorAll("[data-sim]").forEach((b) => { b.onclick = () => { const c = cliPorK(b.getAttribute("data-sim")); if (c) abrirSim(c); }; });
    raiz.querySelectorAll("[data-sim-de-novo]").forEach((b) => { b.onclick = () => { const c = cliPorK(b.getAttribute("data-sim-de-novo")); if (c) abrirSim(c, true); }; });
    raiz.querySelectorAll("[data-sim-fechar]").forEach((b) => { b.onclick = () => { est.sim = null; pintar(); }; });
    raiz.querySelectorAll("[data-sim-mod]").forEach((b) => { b.onclick = () => { est.sim.mod = b.getAttribute("data-sim-mod"); pintar(); }; });
    raiz.querySelectorAll("[data-sim-band]").forEach((b) => { b.onclick = () => { const x = simAtual(); if (x) { x.st.bandeira = b.getAttribute("data-sim-band"); pintar(); } }; });
    raiz.querySelectorAll("[data-sim-copiar]").forEach((b) => { b.onclick = async () => {
      const c = cliPorK(b.getAttribute("data-sim-copiar")), x = simAtual(); if (!c || !x) return;
      const t = simTexto(c, x);
      try { await navigator.clipboard.writeText(t); b.textContent = "Copiada ✓"; setTimeout(() => { b.textContent = "📋 Copiar proposta"; }, 2000); }
      catch (e) { window.prompt("Copie a proposta:", t); }
    }; });
    // Só os números mudam (o campo e a barrinha não perdem o foco no meio da digitação ou do arrasto).
    const atualiza = (deOnde) => {
      const x = simAtual(); if (!x) return;
      const r = x.r, q = (s) => raiz.querySelector(s);
      q("#sim-din").innerHTML = simResultado(x);
      if (q("#sim-pct")) q("#sim-pct").textContent = String(r.pct).replace(".", ",") + "%";
      if (q("#sim-ent") && deOnde !== "range") q("#sim-ent").value = Math.round(r.pct);
      if (q("#sim-val") && deOnde !== "valor") q("#sim-val").value = r.sinal.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const rn = q("#sim-n");
      if (rn && (Number(rn.min) !== r.nMin || Number(rn.max) !== r.nMax)) { rn.min = r.nMin; rn.max = r.nMax; rn.value = r.n; }
      if (q("#sim-nx")) q("#sim-nx").textContent = r.n + "x";
    };
    const ent = raiz.querySelector("#sim-ent");
    if (ent) ent.oninput = () => { const x = simAtual(); if (!x) return; x.st.pct = Number(ent.value); x.st.valor = null; atualiza("range"); };
    const val = raiz.querySelector("#sim-val");
    if (val) {
      val.oninput = () => { const v = Number(String(val.value).replace(/\./g, "").replace(",", ".").replace(/[^\d.]/g, "")); const x = simAtual(); if (!x || !Number.isFinite(v)) return; x.st.valor = v; atualiza("valor"); };
      val.onblur = () => atualiza();
    }
    const n = raiz.querySelector("#sim-n");
    if (n) n.oninput = () => { const x = simAtual(); if (!x) return; x.st.n = Number(n.value); atualiza(); };
  }
  // Nível 2: clientes (do empreendimento e/ou da faixa)
  function htmlClientes(D) {
    const n = est.nivel, b = dobra(est.busca).trim();
    const nomeEmp = {};
    D.emp.forEach((e) => { nomeEmp[e.id] = e.nome; });
    const l = D.clientes.filter((c) => (!n.emp || c.emp === n.emp) && passaAging(c.faixa) && passaCarteira(c) && (!n.faixa || c.faixa === n.faixa) &&
      (!b || dobra([c.cliente, c.unidades.join(" "), nomeEmp[c.emp], c.titulo, c.contrato].join(" ")).indexOf(b) >= 0))
      .sort((x, y) => est.ordemCli === "dias" ? y.dias - x.dias || y.valor - x.valor : est.ordemCli === "nome" ? x.cliente.localeCompare(y.cliente, "pt-BR") : y.valor - x.valor);
    const total = l.reduce((t, c) => t + c.valor, 0);
    const ordBtn = (k, txt) => `<button type="button" class="${est.ordemCli === k ? "on" : ""}" data-ordem-cli="${k}">${txt}</button>`;
    // Faixas como atalhos dentro do nível de clientes.
    const fx = [{ id: "", nome: "Todas" }].concat(FAIXAS.filter((f) => passaAging(f.id))).map((f) => {
      const q = D.clientes.filter((c) => (!n.emp || c.emp === n.emp) && passaAging(c.faixa) && passaCarteira(c) && (!f.id || c.faixa === f.id)).length;
      return q || !f.id ? `<button type="button" class="f2-chip${n.faixa === f.id ? " on" : ""}" data-fx="${f.id}">${esc(f.id ? f.nome.replace(" dias", "d").replace("Mais de ", ">") : f.nome)} <i>${q}</i></button>` : "";
    }).join("");
    return `${trilha()}
      ${htmlFiltroAging()}
      <div class="f2-busca"><input type="search" id="cb-busca" placeholder="Buscar cliente, unidade ou título" value="${esc(est.busca)}" autocomplete="off"></div>
      <div class="f2-chips">${fx}</div>
      <div class="card m2-lista">
        <div class="m2-lista-tit"><b>${int(l.length)} cliente${l.length === 1 ? "" : "s"} · ${curto(total)}</b></div>
        <div class="cb-ordem">Ordenar: ${ordBtn("valor", "Valor")}${ordBtn("dias", "Dias")}${ordBtn("nome", "Nome")}</div>
        ${l.slice(0, est.mostrar).map((c) => {
          const f = faixaPorId(c.faixa);
          return `<button type="button" class="m2-lin cb-cli" data-ficha="${esc(c.k)}">
            <span class="m2-sinal" style="background:${f.cor}"></span>
            <span class="m2-tx"><span class="f2-lin-top"><b>${esc(c.cliente)}</b><b class="c2-val">${brl(c.valor)}</b></span>
              <small>${c.sj ? `<i class="c3-sj">⚖ sub judice</i> ` : ""}${esc([c.unidades.join(", "), n.emp ? "" : nomeEmp[c.emp]].filter(Boolean).join(" · "))}</small>
              <span class="c2-dias">${c.dias ? `${c.dias} dias de atraso` : "sem data da parcela"} · ${c.parcelas.length} parcela${c.parcelas.length === 1 ? "" : "s"} vencida${c.parcelas.length === 1 ? "" : "s"}</span></span>
            <span class="c2-seta">›</span>
          </button>`;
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
    const fichaC = est.fichaK && cliPorK(est.fichaK);
    if (est.fichaK && !fichaC) est.fichaK = "";
    const corpo = fichaC ? htmlFichaPag(fichaC)
      : n.clientes ? htmlClientes(D)
      : est.ver === "faixa" && n.faixa && !n.emp ? htmlFaixa(D, faixaPorId(n.faixa))
      : e ? htmlEmp(D, e) : htmlGeral(D);
    raiz.innerHTML = `<div class="vd-barra"><span>Sienge lido ${D.em ? new Date(D.em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—"}</span><button type="button" id="cb-atu">${est.carregando ? "Somando…" : "Atualizar"}</button></div>
      ${est.erro ? `<p class="cp-erro">${esc(est.erro)}</p>` : ""}
      ${corpo}
      <details class="rk-regra"><summary>Como a conta é feita</summary>
        Atraso: valor vencido dos contratos inadimplentes, com encargos (mesmo total do Dashboard de inadimplência). Recebido: posição do batimento diário do estoque, o que os clientes da carteira já pagaram (contratos em dia e em atraso${est.quitados ? ", mais os quitados" : ""}), somado ao recebido dos contratos distratados no mês atual. Esse recebido dos distratos só entra no mês do distrato: virou o mês, sai do denominador. % de atraso = atraso ÷ (recebido + atraso). Ex.: recebeu 100 e tem 10 em atraso → 10 ÷ 110 = 9,1%. Aging: dias da parcela vencida mais antiga de cada contrato; com o filtro 31+ dias, entram só os contratos com 31 dias de atraso ou mais (corte do resultado operacional), no atraso, no % e na lista.<br><br>Histórico: um ponto por fechamento (2º dia útil do mês). Valor em atraso do snapshot de fechamento do Dashboard de inadimplência (31+ = faixas de 31 dias ou mais). Contratos ativos: gravados com o snapshot a partir de 10/12/2026; nos fechamentos anteriores, estimados pelos ativos de hoje − vendas feitas depois do fechamento + distratos depois + quitações depois (marcados com *). Correlação: coeficiente de Pearson entre as duas séries.<br><br>Meta 2026 (sem a empresa 3, Terra do Araçari): valor = atraso dos títulos com 31 dias ou mais ÷ (recebido dos contratos ativos + recebido dos que quitaram no mês + recebido dos distratados no mês + o próprio atraso 31+); contratos = títulos com 31 dias ou mais ÷ contratos ativos. Jun a nov/2026 são os números oficiais do e-mail; depois, o fechamento do 2º dia útil; o mês atual é parcial (até hoje). Barra verde: dentro da meta 100%; laranja: entre a meta 100% e a curva 80%; vermelha: acima da curva 80%.<br><br>Carteira: sub judice são os clientes com títulos sub judice no Sienge (último snapshot do Dashboard de inadimplência, ${esc(D.sjData ? dataBr(D.sjData) : "—")}) e os títulos marcados como sub judice no Integra; o resto é cobrança interna. Pedir informação cria um Follow up do Gestor para o operador, que responde pelo computador; a resposta aparece na ficha do cliente.
      </details>`;
    ligar(raiz);
    desenharHist();
  }
  const naHome = () => !est.fichaK && !est.nivel.emp && !est.nivel.faixa && !est.nivel.clientes;
  // 19/12/2026: entrar num nível guarda um passo no histórico: o Voltar do celular sobe um nível por vez.
  function marcarHistorico(estavaNaHome) {
    if (estavaNaHome && !est.topico && !naHome()) { try { history.pushState({ cbNiv: 1 }, ""); } catch (e) {} }
  }
  function ir(nivel, semHistorico) {
    const antes = naHome() && !est.topico;
    est.nivel = Object.assign({ emp: "", faixa: "", clientes: false }, nivel);
    est.fichaK = ""; est.topico = "";
    est.cliAberto = ""; est.mostrar = 20;
    if (!est.nivel.clientes) est.busca = "";
    if (!semHistorico) marcarHistorico(antes);
    pintar();
    window.scrollTo(0, 0);
  }
  function abrirFicha(k) {
    const c = cliPorK(k);
    if (!c) return;
    const antes = naHome() && !est.topico;
    est.fichaK = k; est.pedindo = ""; est.sim = null;
    marcarHistorico(antes);
    pintar();
    window.scrollTo(0, 0);
    carregarFicha(c);
  }
  // Um nível acima de onde está.
  function nivelAcima() {
    const n = est.nivel;
    if (est.fichaK) return { ficha: true };
    if (n.clientes) return est.ver === "faixa" ? (n.faixa ? { faixa: n.faixa } : {}) : (n.emp ? { emp: n.emp } : {});
    return {};
  }
  function subir() {
    const a = nivelAcima();
    if (a.ficha) { est.fichaK = ""; est.pedindo = ""; pintar(); window.scrollTo(0, 0); return; }
    ir(a, true);
  }
  function voltar() {
    const a = nivelAcima();
    const vaiPraHome = !a.ficha && !a.emp && !a.faixa;
    if (vaiPraHome && history.state && history.state.cbNiv) history.back();
    else subir();
  }
  window.addEventListener("popstate", () => {
    if (!est.raiz || !document.body.contains(est.raiz) || naHome()) { est._paraHome = false; return; }
    if (est._paraHome) { est._paraHome = false; ir({}, true); return; }
    subir();
    if (!naHome()) { try { history.pushState({ cbNiv: 1 }, ""); } catch (e) {} }
  });
  function ligar(raiz) {
    const n = est.nivel;
    const cliDe = (k) => est.dados.clientes.find((x) => x.k === k) || ((est.consulta && est.consulta.lista) || []).find((x) => x.k === k);
    raiz.querySelector("#cb-atu").onclick = () => carregar(true);
    window.IntegraUI.ligar(raiz, est, pintar, () => { est.mostrarEmp = 15; });
    raiz.querySelectorAll("[data-ver]").forEach((b) => { b.onclick = () => {
      est.ver = b.getAttribute("data-ver") === "faixa" ? "faixa" : "emp";
      try { localStorage.setItem(CHAVE_VER, est.ver); } catch (e) {}
      pintar();
    }; });
    raiz.querySelectorAll("[data-ficha]").forEach((b) => { b.onclick = () => abrirFicha(b.getAttribute("data-ficha")); });
    raiz.querySelectorAll("[data-emp-fx]").forEach((b) => { b.onclick = () => ir({ emp: b.getAttribute("data-emp-fx"), faixa: n.faixa, clientes: true }); });
    window.IntegraUI.ligarBusca(raiz, "cb-consulta", (v) => consultar(v), 450);
    const cql = raiz.querySelector("#cb-cq-limpa"); if (cql) cql.onclick = () => { est.consulta = null; est.cliAberto = ""; pintar(); };
    raiz.querySelectorAll("[data-cq]").forEach((b) => { b.onclick = () => {
      const k = b.getAttribute("data-cq");
      est.cliAberto = est.cliAberto === k ? "" : k; est.pedindo = "";
      pintar();
      const c = est.cliAberto && cliDe(k);
      if (c) carregarFicha(c);
    }; });
    const q = raiz.querySelector("#cb-quit");
    if (q) q.onchange = (ev) => { est.quitados = ev.target.checked; try { localStorage.setItem(CHAVE_QUIT, est.quitados ? "1" : "0"); } catch (e) {} pintar(); };
    const fb = raiz.querySelector("#cb-fbtn"); if (fb) fb.onclick = () => { est.fAberto = !est.fAberto; pintar(); };
    const fl = raiz.querySelector("#cb-flimpa"); if (fl) fl.onclick = () => { est.carteira = ""; est.aging = ""; est.quitados = false; try { localStorage.setItem(CHAVE_AGING, ""); localStorage.setItem(CHAVE_QUIT, "0"); } catch (e) {} est.nivel.faixa = ""; pintar(); };
    raiz.querySelectorAll("[data-meta-mes]").forEach((b) => { b.onclick = () => { const m = b.getAttribute("data-meta-mes"); est.metaMes = est.metaMes === m ? "" : m; pintar(); }; });
    const ha = raiz.querySelector("#cb-hist-abrir"); if (ha) ha.onclick = () => { est.histAberto = true; pintar(); };
    raiz.querySelectorAll("[data-aging]").forEach((b) => { b.onclick = () => {
      est.aging = b.getAttribute("data-aging");
      try { localStorage.setItem(CHAVE_AGING, est.aging); } catch (e) {}
      if (est.nivel.faixa && !passaAging(est.nivel.faixa)) est.nivel.faixa = "";
      est.mostrar = 20; est.cliAberto = ""; pintar();
    }; });
    raiz.querySelectorAll("[data-emp]").forEach((b) => { b.onclick = () => ir({ emp: b.getAttribute("data-emp") }); });
    raiz.querySelectorAll("[data-faixa]").forEach((b) => { b.onclick = () => {
      const fx = b.getAttribute("data-faixa");
      if (!n.emp && est.ver === "faixa") ir({ faixa: fx }); else ir({ emp: n.emp, faixa: fx, clientes: true });
    }; });
    raiz.querySelectorAll("[data-fx]").forEach((b) => { b.onclick = () => { est.nivel.faixa = b.getAttribute("data-fx"); est.mostrar = 20; est.cliAberto = ""; pintar(); }; });
    raiz.querySelectorAll("[data-ir]").forEach((b) => { b.onclick = () => {
      const k = b.getAttribute("data-ir");
      if (k === "geral") { if (history.state && history.state.cbNiv) { est._paraHome = true; history.back(); } else ir({}, true); }
      else if (k === "emp") ir({ emp: n.emp }, true);
      else if (k === "faixa") ir({ faixa: n.faixa }, true);
      else if (k === "clientes") ir(est.fichaK ? Object.assign({}, n) : est.topico ? { clientes: true } : { emp: n.emp, faixa: n.faixa, clientes: true }, !!est.fichaK);
      else if (k === "todos") ir({ clientes: true });
      else if (k === "voltar") voltar();
    }; });
    raiz.querySelectorAll("[data-ordem-emp]").forEach((b) => { b.onclick = () => { est.ordemEmp = b.getAttribute("data-ordem-emp"); pintar(); }; });
    raiz.querySelectorAll("[data-ordem-cli]").forEach((b) => { b.onclick = () => { est.ordemCli = b.getAttribute("data-ordem-cli"); pintar(); }; });
    raiz.querySelectorAll("[data-cli]").forEach((b) => { b.onclick = () => {
      const k = b.getAttribute("data-cli");
      est.cliAberto = est.cliAberto === k ? "" : k; est.pedindo = "";
      pintar();
      const c = est.cliAberto && est.dados.clientes.find((x) => x.k === k);
      if (c) carregarFicha(c);
    }; });
    raiz.querySelectorAll("[data-carteira]").forEach((b) => { b.onclick = () => {
      const v = b.getAttribute("data-carteira");
      est.carteira = est.carteira === v && b.classList.contains("on") && !b.classList.contains("f2-chip") ? "" : v;
      est.mostrar = 20; est.cliAberto = ""; pintar();
    }; });
    raiz.querySelectorAll("[data-ficha-de-novo]").forEach((b) => { b.onclick = () => { const c = cliDe(b.getAttribute("data-ficha-de-novo")); if (c) carregarFicha(c, true); }; });
    raiz.querySelectorAll("[data-ver-cliente]").forEach((b) => { b.onclick = () => { const c = cliDe(b.getAttribute("data-ver-cliente")); if (c) verComoCliente(c, b); }; });
    ligarSim(raiz);
    raiz.querySelectorAll("[data-extrato]").forEach((b) => { b.onclick = () => { const c = cliDe(b.getAttribute("data-extrato")); if (c) baixarExtrato(c, b); }; });
    raiz.querySelectorAll("[data-pedir]").forEach((b) => { b.onclick = () => {
      est.pedindo = est.pedindo === b.getAttribute("data-pedir") ? "" : b.getAttribute("data-pedir"); pintar();
      const t = est.raiz.querySelector("#cb-ped-msg"); if (t) t.focus();
    }; });
    raiz.querySelectorAll("[data-ped-cancelar]").forEach((b) => { b.onclick = () => { est.pedindo = ""; pintar(); }; });
    raiz.querySelectorAll("[data-ped-enviar]").forEach((b) => { b.onclick = () => { const c = cliDe(b.getAttribute("data-ped-enviar")); if (c && !est.enviando) enviarPedido(c); }; });
    raiz.querySelectorAll("[data-pc]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-pc"); est.pcAberto = est.pcAberto === k ? "" : k; pintar(); }; });
    const eu = () => { const u = (window.IntegraCelular && window.IntegraCelular.usuario && window.IntegraCelular.usuario()) || {}; return u.nome || u.email || ""; };
    raiz.querySelectorAll("[data-pc-atender]").forEach((b) => { b.onclick = () => atualizarPedidoCliente(b.getAttribute("data-pc-atender"), { status: "em_atendimento", atendido_por: eu() }); });
    raiz.querySelectorAll("[data-pc-fim]").forEach((b) => {
      b.onclick = () => {
        const id = b.getAttribute("data-pc-fim"), st = b.getAttribute("data-st");
        const t = raiz.querySelector("#pc-resp-" + id);
        const resp = String((t && t.value) || "").trim();
        if (!resp) { alert("Escreva a resposta para o cliente."); return; }
        atualizarPedidoCliente(id, { status: st, resposta: resp, respondido_em: new Date().toISOString(), atendido_por: eu() });
      };
    });
    raiz.querySelectorAll("[data-mp]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-mp"); est.pedAberto = est.pedAberto === k ? "" : k; pintar(); }; });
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

  window.IntegraCelularCobranca = { abrir, resumoHome, _est: est, _faixaDe: faixaDe };
})();
