/* 11/12/2026: Comercial > Black list.
   A pessoa busca o cliente pelo CPF/CNPJ ou pelo nome (sienge_customers) e vê o diagnóstico completo, com o veredito
   "vale a pena vender?":
   - score de 0 a 1000 (js/nucleo/score-cliente.js, a mesma conta da ficha): parcelas pagas em dia/atrasadas,
     lotes quitados/em dia/em atraso, distratos e o jurídico (sub judice hoje −180, já passou −150);
   - contratos (estoque_comercial + Sienge), comportamento de pagamento, jurídico e processos contra a empresa;
   - black list manual: quem tem a permissão de editar inclui o cliente com o motivo (settings/black_list).
     Cliente na lista = venda não recomendada.
   Permissão: sub_com_geral_black_list (acessar / editar). */
(function () {
  const CHAVE = "black_list";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const so = (v) => String(v || "").replace(/\D/g, "");
  const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const dataBr = (v) => { if (!v) return ""; const s = String(v).slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split("-").reverse().join("/") : ""; };
  const doc = (c) => { const d = so(c.cpf) || so(c.cnpj); return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") : ""; };
  const usuario = () => { const u = (window.AppState && AppState.currentUser) || {}; return u.name || u.nome || u.email || ""; };
  const toast = (t, tipo) => { if (typeof window.showToast === "function") window.showToast(t, tipo || "success"); else alert(t); };
  const podeEditar = () => {
    try { if (typeof window.isCrmSuperAdmin === "function" && window.isCrmSuperAdmin()) return true; } catch (e) {}
    return typeof window.hasCrmPerm === "function" && window.hasCrmPerm("sub_com_geral_black_list_editar");
  };
  const SIT = { quitado: ["Quitado", "#15803d"], adimplente: ["Em dia", "#0d9488"], inadimplente: ["Em atraso", "#dc2626"], distratado: ["Distrato", "#64748b"], acessorio: ["Título acessório", "#94a3b8"] };
  const COR = { sim: ["#15803d", "#f0fdf4", "✅"], cautela: ["#b45309", "#fffbeb", "⚠️"], nao: ["#b91c1c", "#fef2f2", "⛔"], novo: ["#1d4ed8", "#eff6ff", "🆕"] };

  const CSS = `
  #bl-root { max-width: none; width: 100%; }
  #bl-root .bl-topo { display: grid; grid-template-columns: 1fr; gap: 0 12px; }
  @media (min-width: 1300px) { #bl-root .bl-topo { grid-template-columns: 1fr 1fr; } }
  #bl-root .bl-swrap { position: relative; flex: 1; display: flex; }
  #bl-root .bl-sl-it { display: flex; width: 100%; justify-content: space-between; align-items: center; gap: 10px; padding: 7px 10px; border: 0; background: none; border-radius: 8px; font: inherit; font-size: .9rem; color: #0f172a; cursor: pointer; text-align: left; }
  #bl-root .bl-sl-it:hover, #bl-root .bl-sl-it.on { background: #f0fdf4; }
  #bl-root .bl-pend { margin-top: 8px; padding: 8px 10px; border-radius: 9px; background: #fff7ed; border: 1px solid #fdba74; color: #9a3412; font-size: .86rem; }
  #bl-root tr.bl-rl { cursor: pointer; }
  #bl-root tr.bl-rl:hover td { background: #f8fafc; }
  #bl-root .bl-sc { display: inline-block; min-width: 40px; text-align: center; color: #fff; font-weight: 700; font-size: .8rem; border-radius: 999px; padding: 2px 8px; }
  #bl-root .bl-vd { display: inline-block; font-weight: 700; font-size: .8rem; border-radius: 999px; padding: 2px 10px; white-space: nowrap; }
  #bl-root .bl-lotes { display: flex; flex-wrap: wrap; gap: 4px; }
  #bl-root .bl-lote { font-size: .75rem; font-weight: 600; border: 1px solid; border-radius: 999px; padding: 1px 8px; white-space: nowrap; background: #fff; }
  #bl-root .bl-acess { margin-top: 8px; font-size: .8rem; color: #64748b; }
  #bl-root .bl-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; margin-bottom: 12px; }
  #bl-root .bl-busca { display: flex; gap: 8px; }
  #bl-root .bl-cwrap { position: relative; flex: 1; display: flex; }
  #bl-root .bl-clista { position: absolute; z-index: 30; top: calc(100% + 4px); left: 0; right: 0; max-height: 340px; overflow: auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; box-shadow: 0 12px 28px rgba(15,23,42,.14); padding: 4px; }
  #bl-root .bl-cl-cab { display: flex; justify-content: space-between; padding: 6px 10px 4px; font-size: .7rem; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: #94a3b8; }
  #bl-root .bl-cl-it { display: flex; width: 100%; justify-content: space-between; align-items: center; gap: 10px; padding: 7px 10px; border: 0; background: none; border-radius: 8px; font: inherit; font-size: .9rem; color: #0f172a; cursor: pointer; text-align: left; }
  #bl-root .bl-cl-it b { font-size: .78rem; font-weight: 700; color: #105436; background: #ecfdf5; border-radius: 999px; padding: 1px 9px; }
  #bl-root .bl-cl-it:hover, #bl-root .bl-cl-it.on { background: #f0fdf4; }
  #bl-root .bl-cl-vazio { padding: 10px; color: #94a3b8; font-size: .85rem; }
  #bl-root .bl-ctop { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; font-size: .78rem; color: #64748b; }
  #bl-root .bl-cchip { border: 1px solid #e2e8f0; background: #fff; border-radius: 999px; padding: 3px 10px; font: inherit; font-size: .78rem; color: #334155; cursor: pointer; }
  #bl-root .bl-cchip b { color: #105436; margin-left: 2px; }
  #bl-root .bl-cchip:hover, #bl-root .bl-cchip.on { border-color: #105436; background: #f0fdf4; }
  #bl-root .bl-busca input { flex: 1; font: inherit; font-size: .9rem; height: 40px; padding: 0 12px; border: 1.5px solid #94a3b8; border-radius: 8px; background: #fff; color: #0f172a; outline: none; box-sizing: border-box; }
  #bl-root .bl-busca input:focus { border-color: #105436; box-shadow: 0 0 0 3px rgba(16,84,54,.12); }
  #bl-root .bl-busca .bl-bt { height: 40px; }
  #bl-root .bl-clista { top: calc(100% + 2px); max-height: 260px; border: 1px solid #ccc; border-radius: 4px; box-shadow: 0 4px 6px rgba(0,0,0,.1); padding: 0; }
  #bl-root .bl-sl-it, #bl-root .bl-cl-it { border-radius: 0; padding: 8px 12px; font-size: .85rem; color: #333; border-bottom: 1px solid #f3f4f6; }
  #bl-root .bl-sl-it:hover, #bl-root .bl-sl-it.on, #bl-root .bl-cl-it:hover, #bl-root .bl-cl-it.on { background: #f3f4f6; }
  #bl-root .bl-cl-it b { color: #475569; background: #f1f5f9; }
  #bl-root .bl-abas { display: flex; gap: 4px; border-bottom: 2px solid #e2e8f0; margin-bottom: 12px; }
  #bl-root .bl-aba { border: 0; background: none; font: inherit; font-weight: 700; font-size: .92rem; color: #64748b; padding: 10px 16px; cursor: pointer; border-bottom: 3px solid transparent; margin-bottom: -2px; }
  #bl-root .bl-aba.on { color: #105436; border-bottom-color: #105436; }
  #bl-root .bl-aba span { font-weight: 600; font-size: .75rem; color: #94a3b8; margin-left: 4px; }
  #bl-root .bl-linha3 { display: grid; grid-template-columns: 240px minmax(0, 1fr) 300px; gap: 12px; align-items: stretch; margin-bottom: 12px; }
  @media (max-width: 1250px) { #bl-root .bl-linha3 { grid-template-columns: 220px minmax(0, 1fr); } #bl-root .bl-linha3 > .bl-jur { grid-column: 1 / -1; } }
  @media (max-width: 800px) { #bl-root .bl-linha3 { grid-template-columns: 1fr; } }
  #bl-root .bl-linha3 > .bl-card { margin-bottom: 0; }
  #bl-root .bl-score { display: flex; flex-direction: column; justify-content: center; }
  #bl-root .bl-comp-cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 4px 24px; }
  #bl-root details.bl-card > summary { cursor: pointer; font-weight: 700; color: #105436; list-style: none; }
  #bl-root details.bl-card > summary::before { content: "▸ "; } #bl-root details.bl-card[open] > summary::before { content: "▾ "; }
  #bl-root td .bl-meta { display: block; }
  #bl-root td.n, #bl-root th.n { text-align: right; white-space: nowrap; }
  #bl-root .bl-bt { border: 1px solid #cbd5e1; background: #fff; border-radius: 9px; padding: 8px 12px; font-weight: 600; cursor: pointer; font-size: .85rem; }
  #bl-root .bl-bt.pri { background: #105436; border-color: #105436; color: #fff; }
  #bl-root .bl-bt.rem { color: #b91c1c; border-color: #fecaca; }
  #bl-root .bl-res { margin-top: 10px; display: grid; gap: 6px; }
  #bl-root .bl-item { display: flex; justify-content: space-between; gap: 10px; align-items: center; text-align: left; border: 1px solid #e2e8f0; border-radius: 9px; padding: 8px 12px; background: #fff; cursor: pointer; font: inherit; }
  #bl-root .bl-item:hover { background: #f8fafc; }
  #bl-root .bl-meta { font-size: .78rem; color: #64748b; }
  #bl-root .bl-tag { font-size: .7rem; font-weight: 700; padding: 2px 8px; border-radius: 99px; color: #fff; white-space: nowrap; }
  #bl-root .bl-kpis { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  @media (max-width: 1100px) { #bl-root .bl-kpis { grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); } }
  #bl-root .bl-score { border-radius: 12px; color: #fff; padding: 16px; text-align: center; }
  #bl-root .bl-score b { font-size: 3rem; line-height: 1; display: block; }
  #bl-root .bl-ver { border-radius: 12px; padding: 14px 16px; border: 2px solid; margin-bottom: 12px; }
  #bl-root .bl-ver h3 { margin: 0 0 4px; font-size: 1.25rem; }
  #bl-root .bl-ver ul { margin: 8px 0 0 18px; padding: 0; font-size: .88rem; }
  #bl-root .bl-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; }
  #bl-root .bl-kpi { background: #f8fafc; border-radius: 9px; padding: 8px 10px; }
  #bl-root .bl-kpi b { display: block; font-size: 1.15rem; color: #0f172a; }
  #bl-root .bl-kpi span { font-size: .72rem; color: #64748b; }
  #bl-root table { width: 100%; border-collapse: collapse; font-size: .84rem; }
  #bl-root th { text-align: left; font-size: .72rem; color: #64748b; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; padding: 6px; }
  #bl-root td { border-bottom: 1px solid #f1f5f9; padding: 6px; }
  #bl-root .bl-comp li { font-size: .84rem; margin: 2px 0; }
  #bl-root .bl-pos { color: #15803d; font-weight: 700; } #bl-root .bl-neg { color: #b91c1c; font-weight: 700; }
  #bl-root h4 { margin: 0 0 8px; color: #105436; }
  #bl-root .bl-vazio { color: #64748b; padding: 14px; text-align: center; background: #f8fafc; border-radius: 10px; }
  #bl-root .bl-barra { display: flex; height: 10px; border-radius: 99px; overflow: hidden; background: #e2e8f0; margin: 6px 0 4px; }`;

  const App = {
    lista: { itens: [] },
    resultados: null,
    atual: null,
    carregando: false,
    busca: "",

    raiz() { return document.getElementById("black-list-root"); },
    naLista(id) { return (this.lista.itens || []).find((x) => String(x.customerId) === String(id)) || null; },

    async carregarLista() {
      try {
        const snap = await DadosNucleo.lerSetting(CHAVE);
        this.lista = Object.assign({ itens: [] }, (snap && snap.exists && snap.exists() && snap.data()) || {});
        if (!Array.isArray(this.lista.itens)) this.lista.itens = [];
      } catch (e) { console.warn("[Black list]", e); }
    },

    async buscar(txt) {
      const t = String(txt || "").trim();
      this.busca = t;
      const d = so(t);
      if (d.length < 11 && t.replace(/\s+/g, "").length < 3) return toast("Digite o CPF/CNPJ completo ou pelo menos 3 letras do nome.", "warning");
      this.resultados = "carregando"; this.render();
      // 11/12/2026: mesma busca do Relacionamento › Buscar Cliente (base de clientes do Sienge no navegador):
      // nome sem acento e em qualquer ordem, CPF/CNPJ, código, telefone ou e-mail. Só se não achar, consulta o banco.
      try {
        const achados = await this.buscarNaBase(t);
        if (achados.length) {
          this.resultados = achados.slice(0, 30);
          if (this.resultados.length === 1) return this.abrir(this.resultados[0]);
          return this.render();
        }
      } catch (e) { console.warn("[Black list] base de clientes", e); }
      try {
        let q = window.sb.from("sienge_customers").select("id, name, cpf, cnpj, is_subjudice");
        if (d.length === 11 || d.length === 14) q = q.or(`cpf.eq.${d},cnpj.eq.${d}`);
        else q = q.ilike("name", "%" + t.replace(/[%_,()]/g, " ").trim().replace(/\s+/g, "%") + "%").order("name").limit(30);
        const r = await q;
        if (r.error) throw r.error;
        this.resultados = r.data || [];
        if (this.resultados.length === 1) return this.abrir(this.resultados[0]);
      } catch (e) { this.resultados = []; toast("Não foi possível buscar: " + (e.message || e), "error"); }
      this.render();
    },

    async buscarNaBase(t) {
      const G = window.GlobalCustomerCache;
      if ((!G || !Array.isArray(G.data) || !G.data.length) && typeof window.startCustomerBackgroundSync === "function") {
        try { await window.startCustomerBackgroundSync(false, true); } catch (e) {}
      }
      const base = (window.GlobalCustomerCache && Array.isArray(window.GlobalCustomerCache.data)) ? window.GlobalCustomerCache.data : [];
      const norm = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const d = so(t), q = norm(t).trim();
      const termos = q.split(/\s+/).filter(Boolean);
      const L = base.filter((c) => {
        if (!c) return false;
        const docC = so(c.cpf) || so(c.cnpj) || so(c.cpfCnpj);
        if (d && d === String(c.id)) return true;
        if (d.length >= 6 && docC && docC.indexOf(d) >= 0) return true;
        if (d.length >= 8 && (c.phones || []).some((p) => so(String(p.areaCode || "") + String(p.number || "")).indexOf(d) >= 0)) return true;
        if (q.indexOf("@") > 0) return norm(c.email).indexOf(q) >= 0;
        if (!termos.length || /^\d+$/.test(q)) return false;
        const n = norm(c.name);
        return termos.every((x) => n.indexOf(x) >= 0);
      }).sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
      return L.map((c) => ({ id: String(c.id), name: c.name, cpf: c.cpf || (so(c.cpfCnpj).length === 11 ? c.cpfCnpj : ""), cnpj: c.cnpj || (so(c.cpfCnpj).length === 14 ? c.cpfCnpj : "") }));
    },

    async abrir(cli) {
      this.aba = "cliente"; this.busca = cli.name || this.busca; this.resultados = null;
      this.atual = { cli, carregando: true };
      this.render();
      const id = String(cli.id);
      const S = typeof SiengeApiService !== "undefined" ? SiengeApiService : null;
      try {
        const [bills, fin] = await Promise.all([
          S ? S.getReceivableBills(id).catch(() => ({ results: [] })) : { results: [] },
          S ? S.getCustomerFinancialStatements(id).catch(() => ({ results: [] })) : { results: [] }
        ]);
        const rbs = Array.isArray(bills) ? bills : (bills && bills.results) || [];
        const deb = ((fin && fin.results) || []).flatMap((x) => x.billsReceivable || []);
        const contratos = ScoreCliente.contratosDoSienge(deb, rbs);
        // 11/12/2026: contratos vêm dos títulos do Sienge do próprio cliente (como no Buscar Cliente). O estoque só completa
        // empreendimento, lote e valores pelo título: a linha atual do estoque pode ser de outro comprador (lote revendido).
        const titulos = [...new Set(contratos.map((c) => c.titulo).concat(rbs.map((r) => String(r.receivableBillId || ""))).filter(Boolean))];
        let est = { data: [] };
        if (titulos.length) {
          try { est = await window.sb.from("estoque_comercial").select("receivable_bill_id, customer_id, enterprise_name, name, contract_value, received_amount, kpi_vencidas, quitacao_date, distrato_data").in("receivable_bill_id", titulos.map(Number).filter(Number.isFinite)).limit(200); } catch (e) { est = { data: [] }; }
        }
        contratos.forEach((c) => { const r = rbs.find((x) => String(x.receivableBillId) === c.titulo); c.rb = r || null; });
        const jur = await ScoreCliente.juridicoDoCliente(id, { contratos });
        if (ScoreCliente.carregarIpca) await ScoreCliente.carregarIpca();
        if (ScoreCliente.marcarFinanciamento) await ScoreCliente.marcarFinanciamento(contratos, id);
        const res = ScoreCliente.calcular(contratos, null, { juridico: jur.status });
        const ver = ScoreCliente.vereditoVenda(res, { juridico: jur.status, juridicoData: jur.ultimaData, processosContra: jur.processosContra, blackList: this.naLista(id), contratos });
        if (this.atual && String(this.atual.cli.id) === id) this.atual = { cli, contratos, jur, res, ver, estoque: (est && est.data) || [], semSienge: !S || (!rbs.length && !deb.length) };
      } catch (e) {
        console.warn("[Black list] diagnóstico", e);
        if (this.atual && String(this.atual.cli.id) === id) this.atual = { cli, erro: e.message || String(e) };
      }
      this.render();
    },

    /* 11/12/2026: relatório por cidade de residência (sienge_customers.addresses[0].city). Só entram clientes que têm
       algum lote no estoque; cada um passa pelo mesmo diagnóstico (Sienge: score e veredito), 3 consultas por vez. */
    cid: { cidades: null, cidade: "", rel: null, filtro: "", rodando: false, cancelar: false, feitos: 0, total: 0, cache: {} },
    // 12/12/2026: "CERQUEIRA CESAR" → "Cerqueira Cesar" (lista de cidades mais legível).
    nomeCidade(c) { return String(c || "").toLowerCase().split(" ").map((w, i) => (i && /^(de|do|da|dos|das|e|d')$/.test(w)) ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(" "); },
    // Lista própria no lugar do datalist do navegador: busca sem acento, mais clientes primeiro, nome e quantidade na mesma linha.
    // 12/12/2026: busca ao digitar (como o Relacionamento › Buscar cliente): a lista abre embaixo do campo e o clique
    // (ou Enter) já abre o diagnóstico.
    ligarBusca(r) {
      const inp = r.querySelector("#bl-txt"), box = r.querySelector("#bl-slista");
      if (!inp || !box) return;
      let sel = -1, vis = [], timer = null, seq = 0;
      const pintar = () => {
        box.innerHTML = vis.length ? vis.map((c, i) => `<button type="button" class="bl-sl-it${i === sel ? " on" : ""}" data-i="${i}"><span>${esc(c.id)} - ${esc(c.name)}${doc(c) ? " - " + esc(doc(c)) : ""}</span>${this.naLista(c.id) ? `<span class="bl-tag" style="background:#111827">Black list</span>` : ""}</button>`).join("") : `<div class="bl-cl-vazio">Nenhum cliente com esse nome. Use Diagnosticar para buscar no banco.</div>`;
        box.hidden = false;
        box.querySelectorAll(".bl-sl-it").forEach((b) => { b.onmousedown = (e) => { e.preventDefault(); escolher(vis[Number(b.dataset.i)]); }; });
        const on = box.querySelector(".bl-sl-it.on"); if (on) on.scrollIntoView({ block: "nearest" });
      };
      const escolher = (c) => { if (!c) return; box.hidden = true; inp.value = c.name; this.busca = c.name; this.resultados = null; this.abrir(c); };
      const procurar = async () => {
        const t = inp.value.trim(), d = so(t);
        if (t.replace(/\s+/g, "").length < 3 && d.length < 6) { box.hidden = true; vis = []; return; }
        const meu = ++seq;
        const G = window.GlobalCustomerCache;
        if (!G || !Array.isArray(G.data) || !G.data.length) { box.innerHTML = `<div class="bl-cl-vazio">Carregando clientes…</div>`; box.hidden = false; }
        let L = [];
        try { L = await this.buscarNaBase(t); } catch (e) { L = []; }
        if (meu !== seq || document.activeElement !== inp) return;
        vis = L.slice(0, 12); sel = vis.length ? 0 : -1; pintar();
      };
      inp.oninput = () => { clearTimeout(timer); timer = setTimeout(procurar, 250); };
      inp.onfocus = () => { if (vis.length) pintar(); };
      inp.onblur = () => setTimeout(() => { box.hidden = true; }, 150);
      inp.onkeydown = (e) => {
        if (box.hidden || !vis.length) return;
        if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(vis.length - 1, sel + 1); pintar(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); pintar(); }
        else if (e.key === "Enter" && sel >= 0 && vis[sel]) { e.preventDefault(); escolher(vis[sel]); }
        else if (e.key === "Escape") box.hidden = true;
      };
    },
    ligarCidades(r) {
      const inp = r.querySelector("#bl-cidade"), box = r.querySelector("#bl-clista");
      if (!inp || !box) return;
      const lista = Array.isArray(this.cid.cidades) ? this.cid.cidades : [];
      let sel = -1, vis = [];
      const pintar = () => {
        const q = this.normCidade(inp.value);
        vis = lista.filter((x) => !q || x.c.includes(q)).sort((a, b) => (q ? (b.c.startsWith(q) - a.c.startsWith(q)) : 0) || b.n - a.n || a.c.localeCompare(b.c)).slice(0, 60);
        sel = Math.min(sel, vis.length - 1);
        box.innerHTML = vis.length ? vis.map((x, i) => `<button type="button" class="bl-cl-it${i === sel ? " on" : ""}" data-i="${i}"><span>${esc(this.nomeCidade(x.c))}</span><b>${x.n.toLocaleString("pt-BR")}</b></button>`).join("") : `<div class="bl-cl-vazio">Nenhuma cidade com esse nome.</div>`;
        box.hidden = false;
        box.querySelectorAll(".bl-cl-it").forEach((b) => { b.onmousedown = (e) => { e.preventDefault(); escolher(vis[Number(b.dataset.i)]); }; });
        const on = box.querySelector(".bl-cl-it.on"); if (on) on.scrollIntoView({ block: "nearest" });
      };
      const escolher = (x) => { if (!x) return; inp.value = this.nomeCidade(x.c); box.hidden = true; this.gerarCidade(x.c); };
      inp.onfocus = () => { sel = -1; pintar(); };
      inp.oninput = () => { sel = -1; pintar(); };
      inp.onblur = () => setTimeout(() => { box.hidden = true; }, 120);
      inp.onkeydown = (e) => {
        if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(vis.length - 1, sel + 1); pintar(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); pintar(); }
        else if (e.key === "Enter" && sel >= 0 && vis[sel]) { e.preventDefault(); escolher(vis[sel]); }
        else if (e.key === "Escape") box.hidden = true;
      };
      r.querySelectorAll("[data-blcid]").forEach((b) => { b.onclick = () => this.gerarCidade(b.getAttribute("data-blcid")); });
    },
    normCidade(x) { return String(x || "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim(); },
    async carregarCidades() {
      if (this.cid.cidades) return;
      this.cid.cidades = "carregando"; this.render();
      try {
        const cont = {};
        for (let de = 0; de < 60000; de += 1000) {
          const r = await window.sb.from("sienge_customers").select("cidade:addresses->0->>city").range(de, de + 999);
          if (r.error) throw r.error;
          (r.data || []).forEach((x) => { const c = this.normCidade(x.cidade); if (c) cont[c] = (cont[c] || 0) + 1; });
          if (!r.data || r.data.length < 1000) break;
        }
        this.cid.cidades = Object.keys(cont).sort().map((c) => ({ c, n: cont[c] }));
      } catch (e) { this.cid.cidades = null; toast("Não consegui ler as cidades: " + (e.message || e), "error"); }
      this.render();
    },
    async diagnosticoRapido(id) {
      const S = typeof SiengeApiService !== "undefined" ? SiengeApiService : null;
      if (!S) throw new Error("Sienge indisponível");
      const [bills, fin] = await Promise.all([S.getReceivableBills(id), S.getCustomerFinancialStatements(id)]);
      const rbs = Array.isArray(bills) ? bills : (bills && bills.results) || [];
      const deb = ((fin && fin.results) || []).flatMap((x) => x.billsReceivable || []);
      const contratos = ScoreCliente.contratosDoSienge(deb, rbs);
      const jur = await ScoreCliente.juridicoDoCliente(id, { contratos });
      if (ScoreCliente.carregarIpca) await ScoreCliente.carregarIpca();
      if (ScoreCliente.marcarFinanciamento) await ScoreCliente.marcarFinanciamento(contratos, id);
      const res = ScoreCliente.calcular(contratos, null, { juridico: jur.status });
      const ver = ScoreCliente.vereditoVenda(res, { juridico: jur.status, juridicoData: jur.ultimaData, processosContra: jur.processosContra, blackList: this.naLista(id), contratos });
      const n = res.contagem;
      return { score: res.score, faixa: res.faixa, nivel: ver.nivel, veredito: ver.titulo, motivos: ver.motivos.concat(ver.obs || []), principais: ver.motivos || [], pendencias: ver.pendencias || [],
        quitados: n.quitado, emDia: n.adimplente, atraso: n.inadimplente, distratos: (n.distrato || 0) + (n.distratoEmDia || 0),
        vencidas: contratos.reduce((t, x) => t + ((x.situacao === "inadimplente" || x.situacao === "acessorio") ? x.vencidasHoje : 0), 0),
        juridico: jur.status, blackList: !!this.naLista(id) };
    },
    async gerarCidade(cidade) {
      const C = this.cid;
      if (!cidade || C.rodando) return;
      C.cidade = cidade; C.filtro = "";
      if (C.cache[cidade]) { C.rel = C.cache[cidade]; return this.render(); }
      C.rodando = true; C.cancelar = false; C.feitos = 0; C.total = 0; C.rel = []; this.render();
      try {
        // Clientes da cidade (o nome no cadastro pode ter acento: compara sem acento).
        const clientes = [];
        for (let de = 0; de < 60000; de += 1000) {
          const r = await window.sb.from("sienge_customers").select("id, name, cpf, cnpj, cidade:addresses->0->>city, bairro:addresses->0->>neighborhood").range(de, de + 999);
          if (r.error) throw r.error;
          (r.data || []).forEach((x) => { if (this.normCidade(x.cidade) === cidade) clientes.push(x); });
          if (!r.data || r.data.length < 1000) break;
        }
        // Só quem tem lote no estoque (comprou alguma vez).
        const comLote = new Set();
        const ids = clientes.map((x) => String(x.id));
        for (let i = 0; i < ids.length; i += 300) {
          const r = await window.sb.from("estoque_comercial").select("customer_id").in("customer_id", ids.slice(i, i + 300)).limit(5000);
          (r.data || []).forEach((x) => comLote.add(String(x.customer_id)));
        }
        const fila = clientes.filter((x) => comLote.has(String(x.id))).sort((a, b) => String(a.name).localeCompare(String(b.name)));
        C.total = fila.length; this.render();
        let i = 0;
        const trab = async () => {
          while (i < fila.length && !C.cancelar) {
            const x = fila[i++];
            let d;
            try { d = await this.diagnosticoRapido(String(x.id)); } catch (e) { d = { nivel: "?", veredito: "Não deu para consultar", motivos: [String(e.message || e)] }; }
            C.rel.push(Object.assign({ id: String(x.id), name: x.name, cpf: x.cpf, cnpj: x.cnpj, bairro: x.bairro || "" }, d));
            C.feitos++;
            if (C.feitos % 5 === 0 || C.feitos === fila.length) this.render();
          }
        };
        await Promise.all([trab(), trab(), trab()]);
        C.rel.sort((a, b) => String(a.name).localeCompare(String(b.name)));
        if (!C.cancelar) C.cache[cidade] = C.rel;
      } catch (e) { toast("Não consegui gerar o relatório: " + (e.message || e), "error"); }
      C.rodando = false;
      this.render();
    },
    baixarCidade() {
      const C = this.cid;
      if (!C.rel || !C.rel.length) return;
      if (typeof XLSX === "undefined") return toast("Planilha indisponível nesta tela.", "error");
      const linhas = C.rel.map((x) => ({ Cliente: x.name, "Código": x.id, Bairro: x.bairro, Score: x.score, Faixa: x.faixa, Veredito: x.veredito,
        "Lotes quitados": x.quitados, "Lotes em dia": x.emDia, "Em atraso": x.atraso, Distratos: x.distratos, "Parcelas vencidas hoje": x.vencidas,
        "Jurídico": x.juridico === "sub_judice" ? "Sub judice hoje" : x.juridico === "passou" ? "Já passou" : "", "Black list": x.blackList ? "Sim" : "", Motivos: (x.motivos || []).join("; ") }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(linhas), "Clientes");
      XLSX.writeFile(wb, "Black-list-" + C.cidade.replace(/[^A-Z0-9]+/g, "-") + ".xlsx");
    },
    htmlCidade() {
      const C = this.cid;
      const lista = Array.isArray(C.cidades) ? C.cidades : [];
      const rel = Array.isArray(C.rel) ? C.rel : [];
      const cont = { nao: 0, cautela: 0, sim: 0, novo: 0, "?": 0 };
      rel.forEach((x) => { cont[x.nivel] = (cont[x.nivel] || 0) + 1; });
      const vis = C.filtro ? rel.filter((x) => x.nivel === C.filtro) : rel;
      const chip = (k, t) => `<button type="button" class="bl-bt" data-blcf="${k}" style="${C.filtro === k ? "background:#105436;color:#fff;border-color:#105436" : ""}">${t} (${k ? cont[k] || 0 : rel.length})</button>`;
      return `<div class="bl-card">
        ${C.cidades === "carregando" ? `<div class="bl-vazio">Lendo as cidades dos clientes…</div>` : !Array.isArray(C.cidades) ? `<div class="bl-vazio">Carregando as cidades…</div>` : `
        <form class="bl-busca" id="bl-cform"><div class="bl-cwrap"><input id="bl-cidade" placeholder="Digite a cidade onde o cliente mora" value="${esc(C.cidade ? this.nomeCidade(C.cidade) : "")}" autocomplete="off"><div class="bl-clista" id="bl-clista" hidden></div></div>
          <button class="bl-bt pri" type="submit" ${C.rodando ? "disabled" : ""}>Gerar</button>${C.cidade || C.rodando ? `<button type="button" class="bl-bt" data-bllimpar>✕ Limpar</button>` : ""}</form>
        <div class="bl-ctop"><span>Mais clientes:</span>${lista.slice().sort((a, b) => b.n - a.n).slice(0, 8).map((x) => `<button type="button" class="bl-cchip${C.cidade === x.c ? " on" : ""}" data-blcid="${esc(x.c)}">${esc(this.nomeCidade(x.c))} <b>${x.n.toLocaleString("pt-BR")}</b></button>`).join("")}</div>`}
        ${C.rodando ? `<div class="bl-meta" style="margin-top:8px">Consultando o Sienge: ${C.feitos} de ${C.total || "…"} cliente(s) com lote em ${esc(C.cidade)}… <button type="button" class="bl-bt" data-blccancel>Cancelar</button></div>` : ""}
        ${rel.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin:10px 0">${chip("", "Todos")}${chip("nao", "⛔ Não recomendada")}${chip("cautela", "⚠️ Cautela")}${chip("sim", "✅ Pode vender")}${cont["?"] ? chip("?", "Sem consulta") : ""}
          <span style="flex:1"></span>${!C.rodando ? `<button type="button" class="bl-bt" data-blcxls>Baixar Excel</button>` : ""}</div>
          <div style="overflow-x:auto"><table><thead><tr><th>Cliente</th><th>Bairro</th><th>Score</th><th>Veredito</th><th>Lotes</th><th>Vencidas hoje</th>${vis.some((x) => x.juridico) ? "<th>Jurídico</th>" : ""}</tr></thead><tbody>
          ${vis.slice().sort((a, b) => ({ nao: 0, cautela: 1, novo: 2, sim: 3 }[a.nivel] ?? 4) - ({ nao: 0, cautela: 1, novo: 2, sim: 3 }[b.nivel] ?? 4) || (a.score ?? 9999) - (b.score ?? 9999)).map((x) => {
            const [cor, fundo, ic] = COR[x.nivel] || ["#64748b", "#f1f5f9", "❔"];
            const fx = (ScoreCliente.FAIXAS || []).find((f) => f.nome === x.faixa);
            const lotes = [[x.emDia, "em dia", "#0d9488"], [x.atraso, "em atraso", "#dc2626"], [x.quitados, "quitado(s)", "#15803d"], [x.distratos, "distrato(s)", "#64748b"]]
              .filter((k) => k[0]).map((k) => `<span class="bl-lote" style="color:${k[2]};border-color:${k[2]}33">${k[0]} ${k[1]}</span>`).join("") || `<span class="bl-meta">nenhum</span>`;
            const mot = (x.principais || []).slice(0, 2);
            return `<tr class="bl-rl" data-blcabrir="${esc(x.id)}"><td><b>${esc(x.name)}</b><div class="bl-meta">código ${esc(x.id)}${x.blackList ? " · ⛔ black list" : ""}</div></td><td>${esc(x.bairro)}</td>
            <td>${x.score != null ? `<span class="bl-sc" style="background:${fx ? fx.cor : "#64748b"}">${esc(x.score)}</span> <span class="bl-meta">${esc(x.faixa || "")}</span>` : "—"}</td>
            <td><span class="bl-vd" style="color:${cor};background:${fundo}">${ic} ${esc(x.veredito || "")}</span>${mot.length ? `<div class="bl-meta" style="margin-top:3px">${esc(mot.join("; "))}</div>` : ""}${(x.pendencias || []).length ? `<div class="bl-meta" style="color:#9a3412">📌 ${esc(x.pendencias.join("; "))}</div>` : ""}</td>
            <td><div class="bl-lotes">${lotes}</div></td><td>${x.vencidas ? `<span class="bl-neg">${x.vencidas}</span>` : "—"}</td>${vis.some((y) => y.juridico) ? `<td>${x.juridico === "sub_judice" ? "Sub judice" : x.juridico === "passou" ? "Já passou" : ""}</td>` : ""}</tr>`; }).join("")}
          </tbody></table></div>` : (!C.rodando && C.cidade && Array.isArray(C.rel) ? `<div class="bl-vazio" style="margin-top:8px">Nenhum cliente com lote mora em ${esc(C.cidade)}.</div>` : "")}
      </div>`;
    },

    htmlDiagnostico() {
      const A = this.atual;
      if (!A) return "";
      const c = A.cli;
      const cab = `<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
        <div><h3 style="margin:0">${esc(c.name)}</h3><div class="bl-meta">${esc(doc(c))} · código ${esc(c.id)}</div></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${typeof window.viewCustomerCard === "function" ? `<button class="bl-bt" data-blficha="${esc(c.id)}">Abrir ficha completa</button>` : ""}
          ${podeEditar() ? (this.naLista(c.id) ? `<button class="bl-bt rem" data-blsair="${esc(c.id)}">Retirar da black list</button>` : `<button class="bl-bt rem" data-blentrar="${esc(c.id)}">⛔ Incluir na black list</button>`) : ""}
        </div></div>`;
      if (A.carregando) return `<div class="bl-card">${cab}<div class="bl-vazio">Montando o diagnóstico (contratos e parcelas no Sienge, jurídico e estoque)…</div></div>`;
      if (A.erro) return `<div class="bl-card">${cab}<div class="bl-vazio">Não foi possível montar o diagnóstico: ${esc(A.erro)}</div></div>`;
      const { res, ver, jur, contratos } = A;
      const [cor, fundo, ic] = COR[ver.nivel];
      const n = res.contagem;
      const pagas = n.emDia + (n.tolerancia || 0) + n.atraso7 + n.atraso30 + n.atraso90 + n.atrasoMais;
      const todasP = contratos.filter((x) => x.situacao !== "distratado").flatMap((x) => x.parcelas).map((x) => (x && typeof x === "object" ? Number(x.dias) || 0 : Number(x) || 0));
      const pmp = todasP.length ? Math.round(todasP.reduce((t, d) => t + Math.max(0, d), 0) / todasP.length) : 0;
      const maior = todasP.reduce((m, d) => Math.max(m, d), 0);
      const vencidasHoje = contratos.reduce((t, x) => t + ((x.situacao === "inadimplente" || x.situacao === "acessorio") ? x.vencidasHoje : 0), 0);
      const maiorHoje = contratos.reduce((m, x) => Math.max(m, (x.situacao === "inadimplente" || x.situacao === "acessorio") ? x.maiorAtrasoHoje : 0), 0);
      const barra = pagas ? [["emDia", "#16a34a"], ["tolerancia", "#86efac"], ["atraso7", "#a3e635"], ["atraso30", "#facc15"], ["atraso90", "#f97316"], ["atrasoMais", "#dc2626"]]
        .map(([k, cc]) => n[k] ? `<span title="${n[k]}" style="width:${(n[k] / pagas * 100).toFixed(2)}%;background:${cc}"></span>` : "").join("") : "";
      // Contratos: estoque_comercial (empreendimento, lote, valores) com a situação do Sienge.
      const porTitulo = {}; contratos.forEach((x) => { porTitulo[x.titulo] = x; });
      // Uma linha por título do Sienge do cliente; o estoque completa pelo número do título.
      const porEst = {}; (A.estoque || []).forEach((e) => { porEst[String(e.receivable_bill_id)] = e; });
      const ordem = { inadimplente: 0, acessorio: 1, adimplente: 2, quitado: 3, distratado: 4 };
      // 12/12/2026: o quadro mostra só os contratos de lote (CT); os títulos acessórios ficam numa linha de rodapé.
      const acess = contratos.filter((x) => x.situacao === "acessorio");
      const acessVenc = acess.filter((x) => x.vencidasHoje);
      const acessTxt = acess.length ? `<div class="bl-acess">Fora da lista: ${acess.length} título(s) acessório(s) (${esc([...new Set(acess.map((x) => x.documento || "sem tipo"))].join(", "))})${acessVenc.length ? `, <span class="bl-neg">${acessVenc.map((x) => "título " + esc(x.titulo) + (x.documento ? " (" + esc(x.documento) + ")" : "") + ": " + x.vencidasHoje + " parcela(s)" + (x.valorVencidoHoje ? " · " + brl(x.valorVencidoHoje) : "") + " vencida(s) há " + x.maiorAtrasoHoje + " dias").join("; ")}</span>` : ""}.</div>` : "";
      const linhas = contratos.filter((x) => x.situacao !== "acessorio").slice().sort((a, b) => (ordem[a.situacao] ?? 9) - (ordem[b.situacao] ?? 9)).map((s) => {
        const e = porEst[s.titulo] || {};
        const rb = s.rb || {};
        const [nome, cc] = SIT[s.situacao] || [s.situacao || "—", "#64748b"];
        const emp = e.enterprise_name || rb.enterpriseName || "";
        const lote = e.name || s.unidade || rb.unityName || "";
        const quitData = s.situacao === "quitado" ? (rb.payOffDate || e.quitacao_date) : "";
        const antiga = s.situacao === "quitado" && String(quitData || "").slice(0, 10) <= "2016-12-31";
        const fimM = { financiamento: "financiamento", antecipacao: "antecipação (recursos próprios)", ultima: "última parcela", avista: "à vista", renegociacao: "após renegociação" }[(s.fim && s.fim.modo) || ""];
        const dataQD = s.situacao === "quitado" ? (antiga ? "até 2016 (carga inicial)" : dataBr(quitData) + (fimM ? ` <span class="bl-meta">· ${fimM}${s.fim.nAntecipadas ? " (" + s.fim.nAntecipadas + " parc.)" : ""}</span>` : ""))
          : s.situacao === "distratado" ? (dataBr(s.distratoData || e.distrato_data) + (s.distratoEmDia === true ? " · estava em dia" : s.distratoEmDia === false ? ` · ${s.distratoVencidas} vencida(s) na data` : "")) : "";
        const venc = s.vencidasHoje && s.situacao !== "distratado" && s.situacao !== "quitado" ? `<span class="bl-neg">${s.vencidasHoje} parc. · ${s.maiorAtrasoHoje} dias</span>` : "—";
        // 12/12/2026: valor pago sempre preenchido. Antes de 2017 (carga inicial) o Sienge não tem as parcelas: usa o
        // recebido do estoque; sem ele, o valor do contrato quitado.
        const vContrato = Number(e.contract_value) || Number(s.valorContrato) || 0;
        const somaParc = (s.parcelas || []).reduce((t, x) => t + (x && typeof x === "object" ? Number(x.valor) || 0 : 0), 0);
        const vPago = Number(e.received_amount) || somaParc || (s.situacao === "quitado" ? vContrato : 0);
        const pct = vContrato && vPago ? Math.min(100, Math.round(vPago / vContrato * 100)) : null;
        const f = ScoreCliente.fatorIpca ? ScoreCliente.fatorIpca(s.emissao || s.quitadoEm) : 1;
        const hoje = f > 1.15 && vContrato ? `<span class="bl-meta" title="Corrigido pelo IPCA">${brl(vContrato * f)} hoje</span>` : "";
        const nParc = s.situacao === "distratado" ? "—" : (antiga && !s.parcelas.length ? `<span class="bl-meta">antes de 2017</span>` : s.parcelas.length);
        const docTipo = s.situacao === "acessorio" && s.documento ? ` <span class="bl-meta">(${esc(s.documento)})</span>` : "";
        const revendido = e.customer_id && String(e.customer_id) !== String(c.id) ? `<span class="bl-meta" title="Hoje o lote é de outro comprador">lote revendido</span>` : "";
        return `<tr><td>${esc(emp)}</td><td>${esc(lote)}</td><td>${esc(s.titulo)}${docTipo}</td>
          <td><span class="bl-tag" style="background:${cc}">${esc(nome)}</span>${s.subJudice ? ` <span class="bl-tag" style="background:#7c2d12">Sub judice</span>` : ""}${revendido}</td>
          <td class="n">${vContrato ? brl(vContrato) + hoje : "—"}</td>
          <td class="n">${s.situacao === "distratado" ? "—" : vPago ? brl(vPago) + (pct != null ? `<span class="bl-meta">${pct}% do contrato</span>` : "") : "—"}</td>
          <td class="n">${nParc}</td><td>${venc}</td><td>${dataQD}</td></tr>`;
      }).join("");
      const JUR = { sub_judice: ["🚨 No sub judice hoje", "#b91c1c"], passou: ["⚠️ Já passou pelo jurídico", "#b45309"], "": ["Sem registro no jurídico", "#15803d"] };
      const [jt, jc] = JUR[jur.status] || JUR[""];
      const comp = ScoreCliente.composicaoHtml(res);
      return `<div class="bl-card">${cab}
        <div class="bl-ver" style="border-color:${cor};background:${fundo}">
          <h3 style="color:${cor}">${ic} ${esc(ver.titulo)}</h3><div>${esc(ver.texto)}</div>
          ${ver.motivos.length ? `<ul>${ver.motivos.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : ""}
          ${ver.pendencias && ver.pendencias.length ? ver.pendencias.map((t) => `<div class="bl-pend">📌 Pendência: ${esc(t)}</div>`).join("") : ""}
          ${ver.obs && ver.obs.length ? `<div class="bl-meta" style="margin-top:6px">Observação: ${esc(ver.obs.join(" · "))}</div>` : ""}
          ${ver.bons.length ? `<div class="bl-meta" style="margin-top:6px">A favor: ${esc(ver.bons.join(" · "))}</div>` : ""}
        </div>
        <div class="bl-linha3">
          <div class="bl-score" style="background:${res.gradiente}"><small>Score do cliente</small><b>${res.score}</b><span>${esc(res.faixa)} · de 0 a 1000</span></div>
          <div class="bl-card"><h4>Comportamento de pagamento</h4>
            <div class="bl-kpis">
              <div class="bl-kpi"><b>${pagas}</b><span>Parcelas pagas</span></div>
              <div class="bl-kpi"><b>${pagas ? Math.round((n.emDia + (n.tolerancia || 0)) / pagas * 100) + "%" : "—"}</b><span>Pagas em dia (até ${res.pesos.toleranciaDias} dias)</span></div>
              <div class="bl-kpi"><b>${pagas ? pmp + " dias" : "—"}</b><span>Atraso médio (PMP)</span></div>
              <div class="bl-kpi"><b>${pagas ? maior + " dias" : "—"}</b><span>Maior atraso já pago</span></div>
              <div class="bl-kpi"><b class="${vencidasHoje ? "bl-neg" : ""}">${vencidasHoje}</b><span>Vencidas hoje${maiorHoje ? " (até " + maiorHoje + " dias)" : ""}</span></div>
            </div>
            ${pagas ? `<div class="bl-barra">${barra}</div><div class="bl-meta">Em dia ${n.emDia} · até ${res.pesos.toleranciaDias} dias ${n.tolerancia || 0} · ${res.pesos.toleranciaDias + 1}–7 dias ${n.atraso7} · 8–30 ${n.atraso30} · 31–90 ${n.atraso90} · +90 ${n.atrasoMais}</div>` : ""}
            ${A.semSienge ? `<div class="bl-meta" style="margin-top:6px">Sem contratos no Sienge para este cliente.</div>` : ""}
          </div>
          <div class="bl-card bl-jur"><h4>Jurídico</h4>
            <div style="font-weight:700;color:${jc}">${jt}</div>
            ${jur.motivos.length ? `<ul style="margin:6px 0 0 18px;padding:0;font-size:.86rem">${jur.motivos.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : ""}
            ${jur.processosContra ? `<div style="margin-top:6px;color:#b91c1c;font-size:.86rem">⚖️ ${jur.processosContra} processo(s) do cliente contra a empresa.</div>` : ""}
            ${this.naLista(c.id) ? `<div style="margin-top:6px;color:#b91c1c;font-size:.86rem">⛔ Na black list: ${esc(this.naLista(c.id).motivo || "")} <span class="bl-meta">(${esc(this.naLista(c.id).por || "")}, ${esc(dataBr(this.naLista(c.id).em))})</span></div>` : ""}
          </div>
        </div>
        <div class="bl-card"><h4>Contratos</h4>
          ${linhas ? `<div style="overflow-x:auto"><table><thead><tr><th>Empreendimento</th><th>Lote</th><th>Título</th><th>Situação</th><th class="n">Valor do contrato</th><th class="n">Valor pago</th><th class="n">Parcelas pagas</th><th>Vencido hoje</th><th>Quitação / distrato</th></tr></thead><tbody>${linhas}</tbody></table></div>` : `<div class="bl-vazio">Nenhum contrato de lote encontrado.</div>`}
          ${acessTxt}
        </div>
        <details class="bl-card"><summary>Como chegou em ${res.score}</summary><div class="bl-comp-cols" style="margin-top:8px">${comp}</div></details>
        <div class="bl-meta">Score e veredito pela regra de Contas a receber › Configurações › Score do cliente. Confira a ficha completa antes de decidir.</div>
      </div>`;
    },

    render() {
      const raiz = this.raiz(); if (!raiz) return;
      if (!document.getElementById("bl-css")) { const st = document.createElement("style"); st.id = "bl-css"; st.textContent = CSS; document.head.appendChild(st); }
      const R = this.resultados;
      const L = this.lista.itens || [];
      const aba = this.aba || "cliente";
      const cli = `<div class="bl-card">
          <form class="bl-busca" id="bl-form"><div class="bl-swrap"><input id="bl-txt" placeholder="Digite o nome, CPF/CNPJ, código, telefone ou e-mail do cliente" value="${esc(this.busca)}" autocomplete="off" style="flex:1"><div class="bl-clista" id="bl-slista" hidden></div></div><button class="bl-bt pri" type="submit">Diagnosticar</button>${this.atual || this.busca || R ? `<button type="button" class="bl-bt" data-bllimpar>✕ Limpar</button>` : ""}</form>
          ${R === "carregando" ? `<div class="bl-vazio" style="margin-top:10px">Buscando…</div>` : Array.isArray(R) ? (R.length ? `<div class="bl-res">${R.map((c) => `<button type="button" class="bl-item" data-blabrir="${esc(c.id)}"><span><b>${esc(c.name)}</b><br><span class="bl-meta">${esc(doc(c))} · código ${esc(c.id)}</span></span>${this.naLista(c.id) ? `<span class="bl-tag" style="background:#111827">Black list</span>` : c.is_subjudice ? `<span class="bl-tag" style="background:#b91c1c">Sub judice</span>` : ""}</button>`).join("")}</div>` : `<div class="bl-vazio" style="margin-top:10px">Nenhum cliente encontrado.</div>`) : ""}
        </div>
        ${this.htmlDiagnostico()}
        ${this.atual ? "" : `<div class="bl-card">
          <h4>Clientes na black list (${L.length})</h4>
          ${L.length ? `<table><thead><tr><th>Cliente</th><th>Motivo</th><th>Incluído por</th><th></th></tr></thead><tbody>${L.map((x) => `<tr><td><b>${esc(x.nome)}</b><div class="bl-meta">código ${esc(x.customerId)}</div></td><td>${esc(x.motivo || "")}</td><td>${esc(x.por || "")}<div class="bl-meta">${esc(dataBr(x.em))}</div></td><td><button class="bl-bt" data-blver="${esc(x.customerId)}">Ver diagnóstico</button></td></tr>`).join("")}</tbody></table>` : `<div class="bl-vazio">Ninguém na black list. ${podeEditar() ? "Consulte um cliente e use \"Incluir na black list\"." : ""}</div>`}
        </div>`}`;
      raiz.innerHTML = `<div id="bl-root">
        <div class="bl-abas"><button type="button" class="bl-aba${aba === "cliente" ? " on" : ""}" data-blaba="cliente">Consultar cliente</button><button type="button" class="bl-aba${aba === "cidade" ? " on" : ""}" data-blaba="cidade">Relatório por cidade${Array.isArray(this.cid.rel) && this.cid.cidade ? `<span>${esc(this.nomeCidade(this.cid.cidade))}</span>` : ""}</button></div>
        ${aba === "cidade" ? this.htmlCidade() : cli}
      </div>`;
      this.ligar();
    },

    ligar() {
      const r = this.raiz(); if (!r) return;
      const on = (sel, fn) => r.querySelectorAll(sel).forEach((b) => { b.onclick = (e) => { e.preventDefault(); fn(b); }; });
      const form = r.querySelector("#bl-form");
      if (form) form.onsubmit = (e) => { e.preventDefault(); this.buscar(r.querySelector("#bl-txt").value); };
      on("[data-blabrir]", (b) => { const c = (Array.isArray(this.resultados) ? this.resultados : []).find((x) => String(x.id) === b.getAttribute("data-blabrir")); if (c) this.abrir(c); });
      on("[data-blver]", (b) => { const x = this.naLista(b.getAttribute("data-blver")); if (x) { this.abrir({ id: x.customerId, name: x.nome, cpf: x.doc || "" }); window.scrollTo({ top: 0, behavior: "smooth" }); } });
      on("[data-blficha]", (b) => window.viewCustomerCard(b.getAttribute("data-blficha")));
      on("[data-blentrar]", () => this.incluir());
      on("[data-blcload]", () => this.carregarCidades());
      on("[data-blccancel]", () => { this.cid.cancelar = true; });
      on("[data-blcxls]", () => this.baixarCidade());
      on("[data-blcf]", (b) => { this.cid.filtro = b.getAttribute("data-blcf"); this.render(); });
      on("[data-blcabrir]", (b) => { const x = (this.cid.rel || []).find((y) => y.id === b.getAttribute("data-blcabrir")); if (x) { this.aba = "cliente"; this.abrir({ id: x.id, name: x.name, cpf: x.cpf, cnpj: x.cnpj }); window.scrollTo({ top: 0, behavior: "smooth" }); } });
      const cf = r.querySelector("#bl-cform");
      if (cf) cf.onsubmit = (e) => { e.preventDefault(); this.gerarCidade(this.normCidade(r.querySelector("#bl-cidade").value)); };
      this.ligarCidades(r);
      this.ligarBusca(r);
      on("[data-blsair]", () => this.retirar());
      on("[data-bllimpar]", () => this.limpar());
      on("[data-blaba]", (b) => { this.aba = b.getAttribute("data-blaba"); if (this.aba === "cidade" && !this.cid.cidades) this.carregarCidades(); else this.render(); const vazio = this.aba === "cidade" ? !Array.isArray(this.cid.rel) : !this.atual; const t = this.raiz().querySelector(this.aba === "cidade" ? "#bl-cidade" : "#bl-txt"); if (t && vazio) t.focus(); });
    },

    limpar() {
      if (this.aba === "cidade") { const C = this.cid; if (C.rodando) C.cancelar = true; C.cidade = ""; C.rel = null; C.filtro = ""; }
      else { this.atual = null; this.busca = ""; this.resultados = null; }
      this.render();
      const t = this.raiz() && this.raiz().querySelector(this.aba === "cidade" ? "#bl-cidade" : "#bl-txt"); if (t) t.focus();
    },
    async gravar(itens) {
      const novo = { itens, por: usuario(), em: new Date().toISOString() };
      await DadosNucleo.gravarSetting(CHAVE, novo);
      this.lista = novo;
    },
    async incluir() {
      const c = this.atual && this.atual.cli; if (!c || !podeEditar()) return;
      const motivo = (prompt("Motivo para incluir " + c.name + " na black list:") || "").trim();
      if (motivo.length < 5) return toast("Escreva o motivo (pelo menos 5 letras).", "warning");
      try {
        await this.carregarLista();
        await this.gravar((this.lista.itens || []).filter((x) => String(x.customerId) !== String(c.id)).concat({ customerId: String(c.id), nome: c.name, doc: so(c.cpf) || so(c.cnpj), motivo: motivo.slice(0, 300), por: usuario(), em: new Date().toISOString() }));
        toast("Cliente incluído na black list.");
        this.abrir(c);
      } catch (e) { toast("Não foi possível salvar: " + (e.message || e), "error"); }
    },
    async retirar() {
      const c = this.atual && this.atual.cli; if (!c || !podeEditar()) return;
      if (!confirm("Retirar " + c.name + " da black list?")) return;
      try {
        await this.carregarLista();
        await this.gravar((this.lista.itens || []).filter((x) => String(x.customerId) !== String(c.id)));
        toast("Cliente retirado da black list.");
        this.abrir(c);
      } catch (e) { toast("Não foi possível salvar: " + (e.message || e), "error"); }
    },

    async init() {
      const r = this.raiz(); if (!r) return;
      if (!this.lista.em) await this.carregarLista();
      this.render();
      const t = r.querySelector("#bl-txt"); if (t && !this.atual) t.focus();
    }
  };

  window.BlackListApp = App;
  document.addEventListener("tabChanged", (e) => { if (e.detail === "comercial-black-list") App.init(); });
})();
