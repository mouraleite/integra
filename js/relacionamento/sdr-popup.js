/* 10/12/2026: pop-up "Oportunidades para o SDR" (só administrador).
   O batimento da posição do estoque grava em sdr_oportunidades o que mudou no dia: quitação, nova compra, cliente que
   saiu do atraso e cliente que entrou em atraso. Por enquanto NADA é enviado ao SDR: o administrador vê aqui, abre a
   ficha (score de 0 a 1000) e marca como visto ou descarta. O envio ao SDR será ligado depois da aprovação dele. */
(function () {
  const EVENTOS = {
    quitacao: { t: "Quitou o lote", i: "🏁", cor: "#15803d" },
    nova_compra: { t: "Comprou um lote", i: "🛒", cor: "#2563eb" },
    saiu_atraso: { t: "Pagou o atraso (voltou a ficar em dia)", i: "✅", cor: "#0d9488" },
    entrou_atraso: { t: "Entrou em atraso", i: "⚠️", cor: "#dc2626" }
  };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const dataBr = (iso) => { const p = String(iso || "").slice(0, 10).split("-"); return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : ""; };
  const ehAdmin = () => { try { return typeof window.isCrmSuperAdmin === "function" && !!window.isCrmSuperAdmin(); } catch (e) { return false; } };
  const selo = (a) => {
    if (!a) return "";
    if (a.nivel === "?") return `<div style="font-size:.74rem;color:#b45309;margin-top:2px">Não deu para conferir o score${a.erro ? " (" + esc(a.erro) + ")" : ""}</div>`;
    const cor = a.nivel === "sim" ? "#15803d" : a.nivel === "cautela" ? "#b45309" : "#475569";
    return `<div style="font-size:.74rem;margin-top:2px"><span style="background:${cor};color:#fff;border-radius:6px;padding:1px 6px">${esc(a.titulo || "")}</span> <span style="color:#475569">${a.score == null ? "sem score (sem histórico)" : "score " + esc(a.score) + " · " + esc(a.faixa || "")}</span>${a.nivel === "cautela" && a.motivos.filter((m) => !/^score /.test(m)).length ? ` <span style="color:#b45309">· ${esc(a.motivos.filter((m) => !/^score /.test(m)).join("; "))}</span>` : ""}</div>`;
  };
  // 15/12/2026: o pop-up ao entrar vale para o ADMINISTRADOR PRINCIPAL e para o time de SDR (Oportunidades de revenda).
  const ehPrincipal = () => { try { return typeof window.crmAdminPrincipal === "function" ? !!window.crmAdminPrincipal() : ehAdmin(); } catch (e) { return false; } };
  const ehSdr = () => { const p = (window.AppState && AppState.currentUser && AppState.currentUser.permissions) || []; return Array.isArray(p) ? p.includes("sub_sdr_geral_revenda_acessar") : !!(p && p.sub_sdr_geral_revenda_acessar); };
  const usuario = () => { const u = (window.AppState && AppState.currentUser) || {}; return u.name || u.nome || u.email || ""; };


  // 29/12/2026 (pedido do Israel): lote de incorporação não entra na revenda; só os lotes próprios marcados no centro de
  // custo (Incorporação › lotes fora da incorporação) continuam.
  async function filtrarIncorporacao(L) {
    let ccs = [];
    try { const r = await window.sb.from("centros_custo").select("id, tipo_cc, incorporacao_lotes_proprios, incorporacao_lotes_excecao").ilike("tipo_cc", "incorpora%"); ccs = (r && r.data) || []; } catch (e) { return L; }
    if (!ccs.length) return L;
    const mapa = new Map(ccs.map((c) => [String(c.id), c.incorporacao_lotes_proprios ? new Set((c.incorporacao_lotes_excecao || []).flatMap((e) => [String(e.id || ""), String(e.name || "").toUpperCase()]).filter(Boolean)) : new Set()]));
    return (L || []).filter((x) => {
      const d = x.detalhe || {}, proprios = mapa.get(String(d.enterpriseId || ""));
      return !proprios || proprios.has(String(x.unidade || "")) || proprios.has(String(d.lote || "").toUpperCase());
    });
  }
  const App = {
    itens: [],
    ocultos: [],
    // 11/12/2026: só quem quitou o lote, e só se passar pela mesma regra da Black list (score, sub judice, atraso, black list).
    async buscar() {
      const r = await window.sb.from("sdr_oportunidades").select("id, data, unidade, empreendimento, cliente_id, cliente_nome, evento, detalhe")
        .eq("status", "pendente").eq("evento", "quitacao").order("data", { ascending: false }).limit(300);
      if (r.error) throw r.error;
      const L = await filtrarIncorporacao(r.data || []);
      await this.analisar(L);
      this.itens = L.filter((x) => !x.analise || x.analise.nivel !== "nao");
      this.ocultos = L.filter((x) => x.analise && x.analise.nivel === "nao");
      return this.itens;
    },
    async blackList() {
      try {
        const snap = window.DadosNucleo && await window.DadosNucleo.lerSetting("black_list");
        const d = (snap && snap.exists && snap.exists() && snap.data()) || {};
        return Array.isArray(d.itens) ? d.itens : [];
      } catch (e) { return []; }
    },
    async analisarCliente(id, bl) {
      const SC = window.ScoreCliente;
      const S = typeof window.SiengeApiService !== "undefined" ? window.SiengeApiService : null;
      if (!SC || !S) return { nivel: "?", erro: "score indisponível" };
      const [bills, fin] = await Promise.all([S.getReceivableBills(id), S.getCustomerFinancialStatements(id)]);
      // 24/12/2026: o Sienge não respondeu: sem score (em vez de um score montado com contratos vazios).
      if ((bills && bills.falhou) || (fin && fin.falhou)) return { nivel: "?", erro: "o Sienge não respondeu a tempo; abra de novo para tentar", semCache: true };
      const rbs = Array.isArray(bills) ? bills : (bills && bills.results) || [];
      const deb = ((fin && fin.results) || []).flatMap((x) => x.billsReceivable || []);
      const contratos = SC.contratosDoSienge(deb, rbs);
      const jur = await SC.juridicoDoCliente(id, { contratos });
      if (SC.carregarIpca) await SC.carregarIpca();
      if (SC.marcarFinanciamento) await SC.marcarFinanciamento(contratos, id);
      const res = SC.calcular(contratos, null, { juridico: jur.status });
      const naLista = bl.find((x) => String(x.customerId) === String(id)) || null;
      const ver = SC.vereditoVenda(res, { juridico: jur.status, juridicoData: jur.ultimaData, processosContra: jur.processosContra, blackList: naLista, contratos });
      // 11/12/2026: o diagnóstico em PDF usa os contratos, a composição do score e o veredito completo.
      const emissao = {};
      rbs.forEach((rb) => { if (rb && rb.receivableBillId != null) emissao[String(rb.receivableBillId)] = String(rb.issueDate || rb.emissionDate || rb.documentDate || rb.creationDate || "").slice(0, 10); });
      return { nivel: ver.nivel, titulo: ver.titulo, texto: ver.texto || "", motivos: ver.motivos || [], bons: ver.bons || [], obs: ver.obs || [], pendencias: ver.pendencias || [], principal: ver.principal || "",
        score: res.semHistorico ? null : res.score, faixa: res.faixa, res, contratos, emissao, juridico: jur.status || "", blackList: naLista };
    },
    /* 11/12/2026: a oportunidade pode ter guardado outro cadastro do cliente (ex.: cadastro duplicado com o mesmo nome).
       O dono de verdade é o cliente do título quitado no Sienge: a análise usa esse cliente. */
    async clienteDoTitulo(L) {
      const f = window.siengeFetchWithRetry;
      if (typeof f !== "function") return;
      const vistos = {};
      await Promise.all(L.map(async (x) => {
        const t = String((x.detalhe && x.detalhe.titulo) || "").replace(/\D/g, "");
        if (!t) return;
        if (!vistos[t]) vistos[t] = f("/accounts-receivable/receivable-bills/" + encodeURIComponent(t), 1).catch(() => null);
        const bill = await vistos[t];
        const dono = String((bill && (bill.customerId || bill.clientId || (bill.customer && bill.customer.id))) || "").replace(/\D/g, "");
        if (!dono || dono === String(x.cliente_id || "")) return;
        x.cliente_id_antigo = x.cliente_id;
        x.cliente_id = dono;
        const nome = bill.customerName || bill.clientName || (bill.customer && bill.customer.name) || "";
        if (nome) x.cliente_nome = nome;
        try { if (window.sb && x.id) await window.sb.from("sdr_oportunidades").update({ cliente_id: dono, cliente_nome: x.cliente_nome }).eq("id", x.id); } catch (e) {}
      }));
    },
    async analisar(L) {
      await this.clienteDoTitulo(L).catch(() => {});
      const bl = await this.blackList();
      const cache = {};
      const fila = L.filter((x) => x.cliente_id);
      let i = 0;
      const trabalhador = async () => {
        while (i < fila.length) {
          const x = fila[i++];
          const id = String(x.cliente_id);
          if (!cache[id]) cache[id] = this.analisarCliente(id, bl).catch((e) => ({ nivel: "?", erro: (e && e.message) || String(e), semCache: true }));
          x.analise = await cache[id];
          if (x.analise && x.analise.semCache) delete cache[id]; // falha não fica guardada: a próxima abertura tenta de novo
        }
      };
      await Promise.all([trabalhador(), trabalhador(), trabalhador()]);
    },
    fechar() { const m = document.getElementById("sdr-popup"); if (m) m.remove(); },
    abrir() {
      this.fechar();
      const L = this.itens;
      if (!L.length) return;
      // 11/12/2026: um cartão (um comunicado) por cliente, com todos os lotes dele.
      const porCliente = (itens) => {
        const m = new Map();
        itens.forEach((x) => { const k = x.cliente_id ? "id:" + x.cliente_id : "nome:" + String(x.cliente_nome || x.id); if (!m.has(k)) m.set(k, []); m.get(k).push(x); });
        return [...m.values()].map((xs) => {
          const emp = new Map();
          xs.forEach((x) => { const e = x.empreendimento || ""; if (!emp.has(e)) emp.set(e, []); const l = x.detalhe && x.detalhe.lote; if (l && emp.get(e).indexOf(l) < 0) emp.get(e).push(l); });
          const datas = xs.map((x) => x.data).filter(Boolean).sort();
          return { ids: xs.map((x) => x.id), x: xs[0], qtd: xs.length, onde: [...emp.entries()].map(([e, ls]) => [e, ls.join(", ")].filter(Boolean).join(" · ")).join("; "), data: datas[datas.length - 1] };
        });
      };
      const grupos = Object.keys(EVENTOS).map((k) => ({ k, itens: porCliente(L.filter((x) => x.evento === k)) })).filter((g) => g.itens.length);
      const nCli = grupos.reduce((t, g) => t + g.itens.length, 0);
      const nOc = new Set(this.ocultos.map((x) => x.cliente_id || x.cliente_nome || x.id)).size;
      const adm = ehAdmin();
      const m = document.createElement("div");
      m.id = "sdr-popup";
      m.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:10050;display:flex;align-items:center;justify-content:center;padding:16px";
      m.innerHTML = `<div style="background:#fff;border-radius:14px;max-width:760px;width:100%;max-height:88vh;display:flex;flex-direction:column;box-shadow:0 20px 50px rgba(0,0,0,.3)">
        <div style="padding:16px 20px;border-bottom:1px solid #e2e8f0;display:flex;align-items:center;gap:10px">
          <div style="flex:1"><h3 style="margin:0;font-size:1.1rem;color:#0f172a">Oportunidades para o SDR: clientes que quitaram o lote</h3>
          <div style="font-size:.8rem;color:#64748b">${nCli} cliente(s) aprovado(s) pela regra do score e da black list${adm ? ", esperando a sua análise" : ": ofereça um novo lote"}</div></div>
          <button type="button" class="btn btn-fechar" data-sdrx>Fechar</button>
        </div>
        <div style="overflow:auto;padding:12px 20px;flex:1">
          ${grupos.map((g) => `<div style="margin-bottom:14px">
            <div style="font-weight:700;color:${EVENTOS[g.k].cor};margin-bottom:6px">${EVENTOS[g.k].i} ${esc(EVENTOS[g.k].t)} <span style="color:#64748b;font-weight:500">(${g.itens.length})</span></div>
            ${g.itens.map((c) => { const x = c.x; const ids = esc(c.ids.join(",")); return `<div data-sdrlinha="${esc(x.id)}" style="display:flex;align-items:center;gap:8px;border:1px solid #e2e8f0;border-radius:10px;padding:8px 10px;margin-bottom:6px;font-size:.86rem">
              <div style="flex:1;min-width:0"><b>${esc(x.cliente_nome || "Cliente " + (x.cliente_id || ""))}</b>${c.qtd > 1 ? ` <span style="background:#ecfdf5;color:#166534;border-radius:999px;padding:1px 8px;font-size:.72rem;font-weight:700">${c.qtd} lotes quitados</span>` : ""}
                <div style="color:#64748b;font-size:.78rem">${esc(c.onde)} · ${esc(dataBr(c.data))}</div>${selo(x.analise)}</div>
              ${x.cliente_id ? (adm ? `<button type="button" data-sdrficha="${esc(x.id)}" style="border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:5px 9px;cursor:pointer;font-size:.78rem">Abrir ficha</button>`
                : `<button type="button" data-sdrscore="${esc(x.id)}" style="border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:5px 9px;cursor:pointer;font-size:.78rem">Ver score</button>`) : ""}
              <button type="button" data-sdrok="${ids}" style="border:1px solid #16a34a;color:#166534;background:#f0fdf4;border-radius:8px;padding:5px 9px;cursor:pointer;font-size:.78rem">Visto</button>
              <button type="button" data-sdrdesc="${ids}" style="border:1px solid #e2e8f0;color:#b91c1c;background:#fff;border-radius:8px;padding:5px 9px;cursor:pointer;font-size:.78rem">Descartar</button>
            </div>`; }).join("")}
          </div>`).join("")}
        </div>
        <div style="padding:12px 20px;border-top:1px solid #e2e8f0;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          ${!adm ? `<div style="flex:1;font-size:.78rem;color:#475569">Clientes que quitaram o lote e passaram na regra da Black list.</div>
          <button type="button" data-sdrtela style="border:1px solid #166534;color:#166534;background:#fff;border-radius:8px;padding:8px 12px;cursor:pointer">Abrir Oportunidades de revenda</button>` : `<div style="flex:1;font-size:.78rem;color:#b45309">🔒 Nada foi enviado ao SDR. O envio será ligado depois da sua aprovação.${nOc ? `<br><span style="color:#64748b">${nOc} cliente(s) ocultado(s) (black list, sub judice, atraso ou score baixo). <a href="#" data-sdrocultos style="color:#2563eb">Ver ocultados</a></span>` : ""}</div>
          <button type="button" data-sdrdiag style="border:1px solid #166534;color:#166534;background:#fff;border-radius:8px;padding:8px 12px;cursor:pointer">📄 Rodar diagnóstico</button>`}
          <button type="button" data-sdrtodos="ok" style="border:0;background:#166534;color:#fff;border-radius:8px;padding:8px 12px;cursor:pointer">Marcar todos como vistos</button>
          <button type="button" data-sdrx style="border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:8px 12px;cursor:pointer">Ver depois</button>
        </div>
      </div>`;
      document.body.appendChild(m);
      m.querySelectorAll("[data-sdrx]").forEach((b) => { b.onclick = () => this.fechar(); });
      m.onclick = (e) => { if (e.target === m) this.fechar(); };
      m.querySelectorAll("[data-sdrok]").forEach((b) => { b.onclick = () => this.marcar(b.getAttribute("data-sdrok").split(","), "ok"); });
      m.querySelectorAll("[data-sdrdesc]").forEach((b) => { b.onclick = () => this.marcar(b.getAttribute("data-sdrdesc").split(","), "descartado"); });
      m.querySelectorAll("[data-sdrficha]").forEach((b) => { b.onclick = () => {
        const x = L.find((i) => i.id === b.getAttribute("data-sdrficha")); if (!x) return;
        this.fechar();
        if (typeof window.viewCustomerCard === "function") window.viewCustomerCard(x.cliente_id, (x.detalhe && x.detalhe.titulo) || null);
      }; });
      m.querySelectorAll("[data-sdrscore]").forEach((b) => { b.onclick = () => {
        const x = L.find((i) => i.id === b.getAttribute("data-sdrscore")); if (!x) return;
        if (window.BlackListApp && typeof window.BlackListApp.abrirPopup === "function") window.BlackListApp.abrirPopup({ id: x.cliente_id, name: x.cliente_nome || "" });
      }; });
      const tela = m.querySelector("[data-sdrtela]");
      if (tela) tela.onclick = () => { this.fechar(); if (typeof window.switchTab === "function") window.switchTab("sdr-revenda", "Oportunidades de revenda"); };
      const oc = m.querySelector("[data-sdrocultos]");
      if (oc) oc.onclick = (e) => { e.preventDefault(); alert("Ocultados (venda não recomendada):\n\n" + this.ocultos.map((x) => "• " + (x.cliente_nome || x.cliente_id) + ": " + (x.analise.motivos || []).join("; ")).join("\n")); };
      const dg = m.querySelector("[data-sdrdiag]");
      if (dg) dg.onclick = () => this.diagnostico();
      if (this.regra && this.regra.aprovadoEm) {
        const rod = m.querySelector("[data-sdrdiag]");
        if (rod) rod.insertAdjacentHTML("beforebegin", `<span style="font-size:.74rem;color:#166534">✔ Classificação aprovada em ${esc(dataBr(this.regra.aprovadoEm))} por ${esc(this.regra.aprovadoPor || "")}</span>`);
      }
      const todos = m.querySelector("[data-sdrtodos]");
      if (todos) todos.onclick = () => this.marcar(L.map((x) => x.id), "ok");
    },
    async marcar(ids, status) {
      try {
        const r = await window.sb.from("sdr_oportunidades").update({ status, visto_por: usuario(), visto_em: new Date().toISOString() }).in("id", ids);
        if (r.error) throw r.error;
        this.itens = this.itens.filter((x) => ids.indexOf(x.id) < 0);
        if (this.itens.length) this.abrir(); else this.fechar();
      } catch (e) { alert("Não foi possível marcar: " + (e.message || e)); }
    },
    async lerRegra() {
      try {
        const snap = window.DadosNucleo && await window.DadosNucleo.lerConfig("sdr_regra");
        this.regra = (snap && snap.exists && snap.exists() && snap.data()) || null;
      } catch (e) { this.regra = null; }
      try {
        const sv = window.DadosNucleo && await window.DadosNucleo.lerConfig("sdr_votos");
        this.votos = (sv && sv.exists && sv.exists() && sv.data()) || {};
      } catch (e) { this.votos = this.votos || {}; }
    },

    /* 11/12/2026: aprovação cliente a cliente ("Concorda com a classificação? Sim / Não"), gravada na nuvem. */
    async votar(k, voto, nome, nivel) {
      this.votos = this.votos || {};
      const atual = this.votos[k];
      let reg = null;
      if (!(atual && atual.voto === voto)) {
        let motivo = "";
        if (voto === "nao") {
          motivo = prompt("Por que não concorda com a classificação de " + (nome || "este cliente") + "? (opcional)", "");
          if (motivo === null) return false;
        }
        reg = { voto, nome: nome || "", nivel: nivel || "", motivo: String(motivo || "").trim().slice(0, 300), por: usuario(), em: new Date().toISOString() };
      }
      if (!window.DadosNucleo || typeof window.DadosNucleo.gravarConfig !== "function") { alert("Banco indisponível."); return false; }
      const novo = Object.assign({}, this.votos);
      if (reg) novo[k] = reg; else delete novo[k];
      try {
        await window.DadosNucleo.gravarConfig("sdr_votos", novo);
        this.votos = novo;
        return true;
      } catch (e) { alert("Não foi possível gravar: " + (e.message || e)); return false; }
    },

    /* ---------- Diagnóstico em PDF (11/12/2026): dados do cliente, como foi a compra e a classificação ---------- */
    /* 11/12/2026 (refeito): diagnóstico visual, com pouco texto. Capa com os números e a regra em 3 linhas; um
       cartão por cliente com o selo, o score, "por que vender de novo" (ou não) e a compra em barras. */
    htmlDiagnostico() {
      const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
      const todos = this.itens.concat(this.ocultos);
      const porCli = new Map();
      todos.forEach((x) => { const k = x.cliente_id ? "id:" + x.cliente_id : "n:" + (x.cliente_nome || x.id); if (!porCli.has(k)) porCli.set(k, []); porCli.get(k).push(x); });
      // 28/12/2026 (pedido do Israel): o diagnóstico mostra só quem tem score de 650 para cima.
      const todosCli = [...porCli.values()].map((xs) => ({ x: xs[0], xs, a: xs[0].analise || { nivel: "?" } }));
      const clientes = todosCli.filter((c) => c.a.score != null && Number(c.a.score) >= 650);
      const foraScore = todosCli.length - clientes.length;
      const votos = (this.votos && typeof this.votos === "object") ? this.votos : {};
      const ordem = { sim: 0, cautela: 1, novo: 2, nao: 3, "?": 4 };
      clientes.sort((p, q) => (ordem[p.a.nivel] ?? 5) - (ordem[q.a.nivel] ?? 5) || (Number(q.a.score) || 0) - (Number(p.a.score) || 0));
      const cont = { sim: 0, cautela: 0, novo: 0, nao: 0, "?": 0 };
      clientes.forEach((c) => { cont[c.a.nivel] = (cont[c.a.nivel] || 0) + 1; });
      const COR = { sim: "#15803d", cautela: "#d97706", novo: "#475569", nao: "#dc2626", "?": "#64748b" };
      const FUNDO = { sim: "#ecfdf3", cautela: "#fffbeb", novo: "#f1f5f9", nao: "#fef2f2", "?": "#f1f5f9" };
      const SELO = { sim: "PODE VENDER", cautela: "VENDER COM CAUTELA", novo: "SEM HISTÓRICO", nao: "NÃO VENDER", "?": "NÃO DEU PARA CONFERIR" };
      const ICO = { sim: "🟢", cautela: "🟡", novo: "⚪", nao: "🔴", "?": "⚪" };
      const hoje = new Date().toLocaleDateString("pt-BR");
      const lotesDe = (c) => c.xs.map((y) => y.detalhe && (y.detalhe.lote ? y.detalhe.lote + (y.detalhe.titulo ? " (título " + y.detalhe.titulo + ")" : "") : "")).filter(Boolean).join(", ");
      // Mini velocímetro do score (0 a 1000): vermelho até 450, amarelo até 650, verde depois.
      const gauge = (score, w) => {
        if (score == null || isNaN(Number(score))) return `<div class="g-sem">sem score</div>`;
        const v = Math.max(0, Math.min(1000, Number(score)));
        const P = (t) => { const ang = Math.PI * (1 - t); return [50 + 40 * Math.cos(ang), 50 - 40 * Math.sin(ang)]; };
        const arco = (t0, t1, cor) => { const [x0, y0] = P(t0), [x1, y1] = P(t1); return `<path d="M${x0.toFixed(1)} ${y0.toFixed(1)} A40 40 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}" stroke="${cor}" stroke-width="10" fill="none"/>`; };
        const [px, py] = P(v / 1000);
        const cor = v < 450 ? "#dc2626" : v < 650 ? "#d97706" : "#15803d";
        return `<svg viewBox="0 0 100 74" width="${w || 110}">${arco(0, 0.45, "#fecaca")}${arco(0.45, 0.65, "#fde68a")}${arco(0.65, 1, "#bbf7d0")}
          <line x1="50" y1="50" x2="${px.toFixed(1)}" y2="${py.toFixed(1)}" stroke="#0f172a" stroke-width="3" stroke-linecap="round"/><circle cx="50" cy="50" r="4" fill="#0f172a"/>
          <text x="50" y="71" text-anchor="middle" font-size="15" font-weight="800" fill="${cor}">${Math.round(v)}</text></svg>`;
      };
      // Números da compra a partir dos contratos (parcelas pagas: em dia, até 30 dias, mais de 30).
      const TOL = (window.ScoreCliente && window.ScoreCliente.PESOS && Number(window.ScoreCliente.PESOS.toleranciaDias) >= 0) ? Number(window.ScoreCliente.PESOS.toleranciaDias) : 3;
      const resumo = (a) => {
        const ks = (a.contratos || []).filter((k) => k && k.situacao !== "acessorio");
        // 12/12/2026: em dia com a mesma tolerância de compensação do score; compra à vista fica fora da contagem.
        let pagas = 0, emDia = 0, ate30 = 0, mais30 = 0, somaDV = 0, somaV = 0;
        ks.filter((k) => !k.aVista).forEach((k) => (k.parcelas || []).forEach((x) => { pagas++; const d = Number(x.dias) || 0; if (d <= TOL) emDia++; else if (d <= 30) ate30++; else mais30++;
          // PMP: dias entre o vencimento e o pagamento, ponderado pelo valor (antecipadas contam negativo).
          if (!x.naQuitacao) { const v = Number(x.valor) || 1; somaDV += d * v; somaV += v; } }));
        const pmp = somaV ? Math.round(somaDV / somaV) : null;
        return { ks, pagas, emDia, ate30, mais30, pmp, quitados: ks.filter((k) => k.situacao === "quitado").length, aVista: ks.filter((k) => k.aVista).length,
          distratos: ks.filter((k) => k.situacao === "distratado").length, atrasoHoje: ks.filter((k) => k.situacao === "inadimplente").length };
      };
      // "Por que": frases curtas, com ícone, montadas dos números e do veredito.
      // 12/12/2026: ⚠️ só nos itens que puxaram o selo (motivos do veredito); o resto que não muda o selo fica com ℹ️.
      const porque = (c) => {
        const a = c.a, r = resumo(a), L = [];
        const ok = (t) => L.push(["✅", t]), at = (t) => L.push(["⚠️", t]), no = (t) => L.push(["❌", t]), inf = (t) => L.push(["ℹ️", t]);
        if (a.nivel === "?") { at("Não deu para ler os contratos no Sienge" + (a.erro ? " (" + a.erro + ")" : "")); return L; }
        const n = (a.res && a.res.contagem) || {};
        (a.nivel === "nao" ? a.motivos || [] : []).slice(0, 3).forEach(no);
        (a.nivel === "cautela" ? a.motivos || [] : []).slice(0, 3).forEach(at);
        if (r.quitados) ok(`Quitou ${r.quitados} lote${r.quitados > 1 ? "s" : ""}${r.aVista ? `, ${r.aVista} à vista` : ""}`);
        if (r.pagas && n.pagas) {
          const pct = Math.round((n.pctEmDia || 0) * 100);
          (pct >= 90 ? ok : inf)(`${r.emDia} de ${r.pagas} parcelas pagas em dia (${pct}% do valor)`);
          // 12/12/2026: prazo médio de pagamento (PMP) no lugar dos avisos de atraso isolado.
          if (r.pmp != null) (r.pmp <= 5 ? ok : r.pmp <= 15 ? inf : at)(`Prazo médio de pagamento: ${r.pmp > 0 ? r.pmp + " dia" + (r.pmp > 1 ? "s" : "") + " após o vencimento" : r.pmp < 0 ? Math.abs(r.pmp) + " dia" + (r.pmp < -1 ? "s" : "") + " antes do vencimento" : "no dia do vencimento"}`);
        }
        if (a.nivel !== "nao") {
          if (!a.juridico) ok("Nunca passou pelo jurídico");
          if (!r.atrasoHoje) ok("Nenhuma parcela em atraso hoje");
        }
        (a.pendencias || []).forEach((t) => L.push(["📌", "Pendência: " + t]));
        (a.obs || []).slice(0, 2).forEach(inf);
        return L.slice(0, 6);
      };
      const tituloPorque = { sim: "Por que vender de novo", cautela: "Pode vender, mas atenção", novo: "Sem histórico de pagamento", nao: "Por que não vender agora", "?": "O que aconteceu" };
      const barra = (k) => {
        const ps = k.parcelas || [];
        if (k.aVista && ps.length <= 1) return `<div class="bar"><i style="width:100%;background:#15803d"></i></div><small class="bar-leg">pago à vista${k.quitadoEm ? " · quitado em " + esc(dataBr(k.quitadoEm)) : ""}</small>`;
        if (!ps.length) return `<div class="bar vazia"></div><small class="bar-leg">sem parcelas pagas</small>`;
        const n = ps.length, e = ps.filter((x) => (Number(x.dias) || 0) <= TOL).length, m = ps.filter((x) => (Number(x.dias) || 0) > 30).length, t = n - e - m;
        const seg = (q, cor) => q ? `<i style="width:${(q / n * 100).toFixed(1)}%;background:${cor}"></i>` : "";
        return `<div class="bar">${seg(e, "#22c55e")}${seg(t, "#fbbf24")}${seg(m, "#ef4444")}</div><small class="bar-leg">${n} pagas · <b style="color:#15803d">${e} em dia</b>${t ? ` · <b style="color:#b45309">${t} até 30 d</b>` : ""}${m ? ` · <b style="color:#b91c1c">${m} +30 d</b>` : ""}</small>`;
      };
      const SIT = { quitado: ["Quitado", "#15803d"], adimplente: ["Em dia", "#2563eb"], inadimplente: ["Atraso hoje", "#dc2626"], distratado: ["Distrato", "#64748b"], acessorio: ["Acessório", "#64748b"] };
      const cartao = (c) => {
        const a = c.a, r = resumo(a);
        // Data real da quitação (Sienge), não a data em que entrou na lista de oportunidades.
        const quitou = ((c.a && c.a.contratos) || []).map((k) => k && k.quitadoEm).filter(Boolean).sort().pop() || "";
        // 12/12/2026: a unidade e o título já estão no cabeçalho; aqui só o que é da compra.
        const noTopo = lotesDe(c);
        const compras = r.ks.map((k) => {
          const st = SIT[k.situacao] || [k.situacao || "", "#64748b"];
          const jaNoTopo = (k.unidade && noTopo.indexOf(k.unidade) >= 0) || (k.titulo && noTopo.indexOf("título " + k.titulo) >= 0);
          // 12/12/2026: sem repetir. À esquerda só data e valor da compra (e o plano, quando parcelado);
          // "à vista" e a data da quitação ficam na legenda da barra; o "como terminou" só quando diz algo novo.
          const em = k.emissao || (a.emissao || {})[k.titulo];
          const plano = k.aVista ? "" : k.nParcelas > 1 ? k.nParcelas + "x" : (k.parcelas || []).length ? "parcelado" : "";
          const nome = jaNoTopo ? "" : `<b>${esc(k.unidade || "Título " + k.titulo)}</b>`;
          const fimT = k.situacao === "quitado" && !k.aVista && k.fim && k.fim.modo !== "avista" && window.ScoreCliente && ScoreCliente.fimTexto ? ScoreCliente.fimTexto(k) : "";
          return `<div class="compra"><div class="cp-tx">${nome}${em ? `<span class="cp-dt">${esc(dataBr(em))}</span>` : ""}<small>${[k.valorContrato ? brl(k.valorContrato) : "", plano].filter(Boolean).join(" · ")}</small></div>
            <div class="cp-bar">${barra(k)}${fimT ? `<small class="cp-fim">${esc(fimT)}</small>` : ""}</div><span class="sit" style="color:${st[1]};border-color:${st[1]}">${esc(st[0])}</span></div>`;
        }).join("");
        return `<article class="cli" style="border-color:${COR[a.nivel]}">
          <header style="background:${FUNDO[a.nivel]}">
            <div class="cli-id"><h3>${esc(c.x.cliente_nome || "Cliente")}</h3><p>${esc(c.x.empreendimento || "")}${lotesDe(c) ? " · " + esc(lotesDe(c)) : ""}${quitou ? " · quitou em " + esc(dataBr(quitou)) : ""}</p></div>
            <div class="cli-score">${gauge(a.score, 92)}<small>score</small></div>
            <div class="selo-box"><div class="selo" style="background:${COR[a.nivel]}">${SELO[a.nivel]}</div>${a.principal ? `<small class="selo-mot">${esc(a.principal)}</small>` : ""}</div>
          </header>
          <div class="cli-corpo">
            <div class="pq"><h4>${tituloPorque[a.nivel] || ""}</h4><ul>${porque(c).map(([i, t]) => `<li><span>${i}</span>${esc(t)}</li>`).join("")}</ul></div>
            <div class="cps"><h4>Como foi a compra</h4>${compras || `<p class="mu">Sem contratos no Sienge.</p>`}</div>
          </div>
          ${(() => {
            const k = c.x.cliente_id ? "id:" + c.x.cliente_id : "n:" + (c.x.cliente_nome || c.x.id);
            const v = votos[k] || null;
            const marca = (q, rot) => `<button type="button" class="vt${v && v.voto === q ? " on " + q : ""}" data-vt="${q}" data-k="${esc(k)}" data-nome="${esc(c.x.cliente_nome || "")}" data-nivel="${esc(a.nivel)}">${v && v.voto === q ? "☑" : "☐"} ${rot}</button>`;
            return `<footer>Concorda com a classificação? ${marca("sim", "Sim")}${marca("nao", "Não")}<span class="vt-quem">${v ? esc("por " + (v.por || "") + " em " + dataBr(v.em) + (v.motivo ? " · " + v.motivo : "")) : ""}</span></footer>`;
          })()}
        </article>`;
      };
      const vaiSdr = (cont.sim || 0) + (cont.cautela || 0) + (cont.novo || 0);
      const kpi = (k, rot) => `<div class="k" style="background:${FUNDO[k]};border-color:${COR[k]}"><b style="color:${COR[k]}">${cont[k] || 0}</b><span>${ICO[k]} ${rot}</span></div>`;
      const capa = `<section class="capa">
        <div class="hd"><div><h1>Clientes para vender de novo</h1><p>Quem quitou o lote · diagnóstico para o SDR · só score 650 ou mais${foraScore ? ` (${foraScore} abaixo de 650 fora da lista)` : ""}</p></div><div class="dt">${hoje}</div></div>
        <div class="ks">${kpi("sim", "Pode vender")}${kpi("cautela", "Com cautela")}${kpi("nao", "Não vender")}${cont["?"] ? kpi("?", "Não conferido") : ""}</div>
        <div class="vai"><div class="vai-t"><span><b>${vaiSdr}</b> de ${clientes.length} cliente${clientes.length === 1 ? "" : "s"} vão para o SDR</span><em>${clientes.length ? Math.round(vaiSdr / clientes.length * 100) : 0}%</em></div>
          <div class="vai-b"><i style="width:${clientes.length ? (cont.sim || 0) / clientes.length * 100 : 0}%;background:${COR.sim}"></i><i style="width:${clientes.length ? ((cont.cautela || 0) + (cont.novo || 0)) / clientes.length * 100 : 0}%;background:${COR.cautela}"></i><i style="width:${clientes.length ? (cont.nao || 0) / clientes.length * 100 : 0}%;background:${COR.nao}"></i></div></div>
        <div class="regra-t">Como cada cliente é classificado</div>
        <div class="regra">
          <div style="border-top-color:${COR.sim}"><b style="color:${COR.sim}">🟢 Pode vender</b><ul><li>Score 650 ou mais</li><li>Nenhuma parcela em atraso hoje</li><li>Sem pendência no jurídico</li></ul></div>
          <div style="border-top-color:${COR.cautela}"><b style="color:${COR.cautela}">🟡 Com cautela</b><ul><li>Score de 450 a 649</li><li>Jurídico nos últimos 3 anos</li><li>Atrasos de +30 dias frequentes</li><li>Devolveu lotes (distrato)</li></ul></div>
          <div style="border-top-color:${COR.nao}"><b style="color:${COR.nao}">🔴 Não vender</b><ul><li>Score abaixo de 450</li><li>Parcela em atraso hoje</li><li>Jurídico ativo (sub judice)</li><li>Black list</li></ul></div>
        </div>
        <table class="lista"><thead><tr><th class="n">#</th><th>Cliente</th><th>Títulos</th><th class="sc">Score</th><th class="cl">Classificação</th></tr></thead><tbody>${clientes.map((c, i) => {
          const tits = [...new Set(c.xs.map((y) => y.detalhe && y.detalhe.titulo).filter(Boolean).map(String))];
          return `<tr><td class="n">${i + 1}</td><td><span class="pt" style="background:${COR[c.a.nivel]}"></span>${esc(c.x.cliente_nome || "Cliente")}</td><td class="tt">${tits.length ? tits.map(esc).join("<br>") : "—"}</td><td class="sc"><b>${c.a.score != null ? esc(c.a.score) : "—"}</b><div class="scb"><i style="width:${Math.min(100, (Number(c.a.score) || 0) / 10)}%;background:${COR[c.a.nivel]}"></i></div></td><td class="cl"><span class="sl" style="background:${COR[c.a.nivel]}">${SELO[c.a.nivel]}</span></td></tr>`;
        }).join("")}</tbody></table>
      </section>`;
      const css = `*{box-sizing:border-box}body{margin:0;font-family:Segoe UI,Arial,sans-serif;color:#0f172a;background:#e2e8f0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
        .folha{width:210mm;margin:12px auto;background:#fff;padding:12mm}
        .capa{margin-bottom:14px}
        .hd{display:flex;justify-content:space-between;align-items:center;background:#105436;color:#fff;border-radius:14px;padding:16px 20px;margin-bottom:14px}
        .hd h1{margin:0;font-size:22px}.hd p{margin:3px 0 0;font-size:12px;opacity:.85}.dt{font-size:14px;font-weight:700}
        .ks{display:grid;grid-template-columns:repeat(auto-fit,minmax(0,1fr));gap:10px;margin-bottom:10px}
        .k{border:2px solid;border-radius:14px;padding:12px;text-align:center}.k b{display:block;font-size:38px;line-height:1}.k span{font-size:13px;font-weight:700;color:#334155}
        .vai{font-size:15px;margin:6px 0 14px;color:#334155}.vai b{font-size:20px;color:#105436}
        .regra-t{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.05em;color:#64748b;margin:0 0 6px}
        .regra{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:14px}.regra>div{background:#f8fafc;border:1px solid #e2e8f0;border-top:4px solid;border-radius:10px;padding:9px 12px}
        .regra b{display:block;font-size:13px;margin-bottom:4px}.regra ul{margin:0;padding-left:16px}.regra li{font-size:11.5px;color:#475569;line-height:1.45}
        .vai-t{display:flex;justify-content:space-between;align-items:baseline;font-size:14px;color:#334155}.vai-t em{font-style:normal;font-weight:800;color:#105436}
        .vai-b{display:flex;height:10px;border-radius:9px;overflow:hidden;background:#e2e8f0;margin-top:5px}.vai-b i{display:block;height:100%}
        .lista{width:100%;border-collapse:collapse;font-size:12px;margin-top:6px}.lista td{padding:7px 8px;border-bottom:1px solid #eef2f7;vertical-align:middle}
        .lista th{text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:.05em;color:#64748b;background:#f1f5f9;padding:7px 8px;border-bottom:1px solid #e2e8f0}
        .lista tbody tr:nth-child(even) td{background:#fafbfc}.lista .n{width:28px;color:#94a3b8;text-align:right}
        .lista .tt{width:90px;font-variant-numeric:tabular-nums;color:#334155}.lista .cl{width:150px;text-align:center}
        .lista td.sc b{display:inline-block;width:34px;text-align:right;margin-right:8px;font-variant-numeric:tabular-nums}
        .pt{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:7px}
        .sc{width:160px}.scb{display:inline-block;width:90px;height:7px;background:#e2e8f0;border-radius:9px;overflow:hidden;vertical-align:middle;margin-right:6px}.scb i{display:block;height:100%}
        .sl{color:#fff;border-radius:999px;padding:2px 9px;font-size:9.5px;font-weight:800;white-space:nowrap}
        .cli{border:2px solid;border-radius:14px;overflow:hidden;margin:0 0 12px;page-break-inside:avoid;break-inside:avoid}
        .cli header{display:grid;grid-template-columns:1fr auto auto;gap:12px;align-items:center;padding:10px 14px}
        .cli h3{margin:0;font-size:16px}.cli header p{margin:2px 0 0;font-size:11.5px;color:#475569}
        .cli-score{text-align:center}.cli-score small{display:block;font-size:9.5px;color:#64748b;margin-top:-2px}
        .selo-box{max-width:170px;text-align:center}.selo-mot{display:block;font-size:10.5px;color:#475569;margin-top:5px;line-height:1.3}
        .selo{color:#fff;font-weight:900;font-size:13px;letter-spacing:.03em;border-radius:10px;padding:10px 14px;text-align:center;max-width:150px}
        .cli-corpo{display:grid;grid-template-columns:1fr 1.15fr;gap:14px;padding:10px 14px}
        h4{margin:0 0 6px;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#475569}
        .pq ul{list-style:none;margin:0;padding:0}.pq li{display:flex;gap:7px;font-size:13px;padding:3px 0;line-height:1.3}.pq li span{flex:none}
        .compra{display:grid;grid-template-columns:118px 1fr auto;gap:8px;align-items:center;padding:4px 0;border-bottom:1px dashed #e2e8f0}.compra:last-child{border-bottom:0}
        .cp-tx b{display:block;font-size:12.5px}.cp-tx small{font-size:10.5px;color:#64748b}.cp-tx small{display:block;white-space:nowrap}.cp-dt{display:block;font-size:12px;font-weight:700;color:#334155;white-space:nowrap}.cp-bar small.cp-fim{display:block;margin-top:1px;font-size:10px;color:#105436;font-weight:600}
        .bar{display:flex;height:11px;border-radius:9px;overflow:hidden;background:#e2e8f0}.bar i{display:block;height:100%}.bar.vazia{opacity:.5}
        .bar-leg{display:block;font-size:10px;color:#64748b;margin-top:2px}
        .sit{font-size:10px;font-weight:800;border:1.5px solid;border-radius:999px;padding:1px 8px;white-space:nowrap}
        .cli footer{border-top:1px solid #eef2f7;padding:7px 14px;font-size:11.5px;color:#475569;display:flex;gap:12px;align-items:center;flex-wrap:wrap}
        .cli footer .vt{font:inherit;font-weight:600;color:#475569;background:#fff;border:1px solid #cbd5e1;border-radius:999px;padding:3px 12px;cursor:pointer}
        .cli footer .vt:hover{border-color:#0f172a;color:#0f172a}
        .cli footer .vt.on.sim{background:#dcfce7;border-color:#16a34a;color:#15803d}
        .cli footer .vt.on.nao{background:#fee2e2;border-color:#dc2626;color:#b91c1c}
        .cli footer .vt-quem{margin-left:auto;font-size:10.5px;color:#94a3b8}
        @media print{.cli footer .vt{border:0;padding:0;background:none!important}}
        .mu,.g-sem{color:#94a3b8;font-size:11px}
        @page{size:A4;margin:10mm}@media print{body{background:#fff}.folha{width:auto;margin:0;padding:0}}`;
      return { css, corpo: `<div class="folha">${capa}${clientes.map(cartao).join("")}</div>`, clientes: clientes.length, cont };
    },

    async diagnostico() {
      await this.lerRegra();
      const d = this.htmlDiagnostico();
      this._diag = d;
      const ov = document.createElement("div");
      ov.id = "sdr-diag";
      ov.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,.65);z-index:10060;display:flex;flex-direction:column";
      ov.innerHTML = `<div class="barra" style="background:#0f172a;color:#fff;display:flex;align-items:center;gap:8px;padding:10px 16px">
          <b style="flex:1">Diagnóstico SDR · ${d.clientes} cliente(s)</b>
          ${this.regra && this.regra.aprovadoEm ? `<span style="font-size:.78rem;color:#86efac">Aprovada em ${esc(dataBr(this.regra.aprovadoEm))} por ${esc(this.regra.aprovadoPor || "")}</span>` : ""}
          <button type="button" data-dpdf style="border:0;background:#fff;color:#0f172a;border-radius:8px;padding:7px 12px;cursor:pointer;font-weight:600">⬇️ Baixar PDF</button>
          <button type="button" data-dapr style="border:0;background:#16a34a;color:#fff;border-radius:8px;padding:7px 12px;cursor:pointer;font-weight:600">✔ Aprovar classificação</button>
          <button type="button" class="btn btn-fechar" data-dx>Fechar</button>
        </div>
        <iframe data-dfr style="flex:1;border:0;background:#e2e8f0"></iframe>`;
      document.body.appendChild(ov);
      const fr = ov.querySelector("[data-dfr]");
      const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Diagnóstico SDR</title><style>${d.css}</style></head><body>${d.corpo}</body></html>`;
      fr.srcdoc = html;
      fr.addEventListener("load", () => {
        const doc = fr.contentDocument;
        if (!doc) return;
        doc.addEventListener("click", async (ev) => {
          const b = ev.target.closest && ev.target.closest("[data-vt]");
          if (!b) return;
          const k = b.getAttribute("data-k"), voto = b.getAttribute("data-vt");
          b.disabled = true;
          const ok = await this.votar(k, voto, b.getAttribute("data-nome"), b.getAttribute("data-nivel"));
          b.disabled = false;
          if (!ok) return;
          const v = (this.votos || {})[k];
          const ft = b.closest("footer");
          ft.querySelectorAll("[data-vt]").forEach((x) => {
            const q = x.getAttribute("data-vt"), on = !!(v && v.voto === q);
            x.className = "vt" + (on ? " on " + q : "");
            x.textContent = (on ? "☑ " : "☐ ") + (q === "sim" ? "Sim" : "Não");
          });
          const quem = ft.querySelector(".vt-quem");
          if (quem) quem.textContent = v ? "por " + (v.por || "") + " em " + dataBr(v.em) + (v.motivo ? " · " + v.motivo : "") : "";
        });
      });
      ov.querySelector("[data-dx]").onclick = () => ov.remove();
      ov.querySelector("[data-dpdf]").onclick = () => { try { fr.contentWindow.focus(); fr.contentWindow.print(); } catch (e) { alert("Não foi possível abrir a impressão: " + (e.message || e)); } };
      ov.querySelector("[data-dapr]").onclick = async () => {
        if (!confirm("Aprovar a classificação do SDR como está? O envio ao SDR continua desligado; isto só registra a sua aprovação.")) return;
        const reg = { aprovadoEm: new Date().toISOString(), aprovadoPor: usuario(), versaoRegra: "2026-12-11", resumo: d.cont, clientes: d.clientes };
        try {
          if (!window.DadosNucleo || typeof window.DadosNucleo.gravarConfig !== "function") throw new Error("banco indisponível");
          await window.DadosNucleo.gravarConfig("sdr_regra", reg, { merge: true });
          this.regra = reg;
          ov.remove();
          if (typeof window.showToast === "function") window.showToast("Classificação aprovada. O envio ao SDR continua desligado.", "success");
          if (document.getElementById("sdr-popup")) this.abrir();
        } catch (e) { alert("Não foi possível gravar a aprovação: " + (e.message || e)); }
      };
    },

    async verificar() {
      // 13/12/2026: o pop-up ao entrar vai só para o ADMINISTRADOR PRINCIPAL (a tela continua para todo administrador).
      if (!(ehPrincipal() || (ehSdr() && !ehAdmin())) || !window.sb) return false;
      await this.lerRegra();
      try { await this.buscar(); } catch (e) { console.warn("[SDR]", e); return true; }
      if (this.itens.length) this.abrir();
      return true;
    }
  };
  window.SdrPopup = App;

  // Espera o login e o perfil (administrador) e mostra uma vez ao abrir o Integra.
  let tentativas = 0;
  const esperar = () => setTimeout(async () => {
    tentativas++;
    const pronto = window.sb && window.AppState && AppState.currentUser && typeof window.isCrmSuperAdmin === "function";
    // 15/12/2026: abre uma vez ao entrar, para o ADMINISTRADOR PRINCIPAL e para o time de SDR.
    if (pronto) { try { await App.verificar(); } catch (e) { console.warn("[SDR]", e); } return; }
    if (tentativas < 60) esperar();
  }, 5000);
  if (typeof window !== "undefined") esperar();
})();
