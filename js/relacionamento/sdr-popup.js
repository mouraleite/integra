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
    return `<div style="font-size:.74rem;margin-top:2px"><span style="background:${cor};color:#fff;border-radius:6px;padding:1px 6px">${esc(a.titulo || "")}</span> <span style="color:#475569">score ${esc(a.score)} · ${esc(a.faixa || "")}</span>${a.nivel === "cautela" && a.motivos.filter((m) => !/^score /.test(m)).length ? ` <span style="color:#b45309">· ${esc(a.motivos.filter((m) => !/^score /.test(m)).join("; "))}</span>` : ""}</div>`;
  };
  const usuario = () => { const u = (window.AppState && AppState.currentUser) || {}; return u.name || u.nome || u.email || ""; };

  const App = {
    itens: [],
    ocultos: [],
    // 11/12/2026: só quem quitou o lote, e só se passar pela mesma regra da Black list (score, sub judice, atraso, black list).
    async buscar() {
      const r = await window.sb.from("sdr_oportunidades").select("id, data, unidade, empreendimento, cliente_id, cliente_nome, evento, detalhe")
        .eq("status", "pendente").eq("evento", "quitacao").order("data", { ascending: false }).limit(300);
      if (r.error) throw r.error;
      const L = r.data || [];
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
      const rbs = Array.isArray(bills) ? bills : (bills && bills.results) || [];
      const deb = ((fin && fin.results) || []).flatMap((x) => x.billsReceivable || []);
      const contratos = SC.contratosDoSienge(deb, rbs);
      const jur = await SC.juridicoDoCliente(id, { contratos });
      const res = SC.calcular(contratos, null, { juridico: jur.status });
      const naLista = bl.find((x) => String(x.customerId) === String(id)) || null;
      const ver = SC.vereditoVenda(res, { juridico: jur.status, processosContra: jur.processosContra, blackList: naLista, contratos });
      return { nivel: ver.nivel, titulo: ver.titulo, motivos: ver.motivos || [], score: res.score, faixa: res.faixa };
    },
    async analisar(L) {
      const bl = await this.blackList();
      const cache = {};
      const fila = L.filter((x) => x.cliente_id);
      let i = 0;
      const trabalhador = async () => {
        while (i < fila.length) {
          const x = fila[i++];
          const id = String(x.cliente_id);
          if (!cache[id]) cache[id] = this.analisarCliente(id, bl).catch((e) => ({ nivel: "?", erro: (e && e.message) || String(e) }));
          x.analise = await cache[id];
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
      const m = document.createElement("div");
      m.id = "sdr-popup";
      m.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:10050;display:flex;align-items:center;justify-content:center;padding:16px";
      m.innerHTML = `<div style="background:#fff;border-radius:14px;max-width:760px;width:100%;max-height:88vh;display:flex;flex-direction:column;box-shadow:0 20px 50px rgba(0,0,0,.3)">
        <div style="padding:16px 20px;border-bottom:1px solid #e2e8f0;display:flex;align-items:center;gap:10px">
          <div style="flex:1"><h3 style="margin:0;font-size:1.1rem;color:#0f172a">Oportunidades para o SDR: clientes que quitaram o lote</h3>
          <div style="font-size:.8rem;color:#64748b">${nCli} cliente(s) aprovado(s) pela regra do score e da black list, esperando a sua análise</div></div>
          <button type="button" data-sdrx style="border:0;background:#f1f5f9;border-radius:8px;width:32px;height:32px;cursor:pointer;font-size:1.1rem">×</button>
        </div>
        <div style="overflow:auto;padding:12px 20px;flex:1">
          ${grupos.map((g) => `<div style="margin-bottom:14px">
            <div style="font-weight:700;color:${EVENTOS[g.k].cor};margin-bottom:6px">${EVENTOS[g.k].i} ${esc(EVENTOS[g.k].t)} <span style="color:#64748b;font-weight:500">(${g.itens.length})</span></div>
            ${g.itens.map((c) => { const x = c.x; const ids = esc(c.ids.join(",")); return `<div data-sdrlinha="${esc(x.id)}" style="display:flex;align-items:center;gap:8px;border:1px solid #e2e8f0;border-radius:10px;padding:8px 10px;margin-bottom:6px;font-size:.86rem">
              <div style="flex:1;min-width:0"><b>${esc(x.cliente_nome || "Cliente " + (x.cliente_id || ""))}</b>${c.qtd > 1 ? ` <span style="background:#ecfdf5;color:#166534;border-radius:999px;padding:1px 8px;font-size:.72rem;font-weight:700">${c.qtd} lotes quitados</span>` : ""}
                <div style="color:#64748b;font-size:.78rem">${esc(c.onde)} · ${esc(dataBr(c.data))}</div>${selo(x.analise)}</div>
              ${x.cliente_id ? `<button type="button" data-sdrficha="${esc(x.id)}" style="border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:5px 9px;cursor:pointer;font-size:.78rem">Abrir ficha</button>` : ""}
              <button type="button" data-sdrok="${ids}" style="border:1px solid #16a34a;color:#166534;background:#f0fdf4;border-radius:8px;padding:5px 9px;cursor:pointer;font-size:.78rem">Visto</button>
              <button type="button" data-sdrdesc="${ids}" style="border:1px solid #e2e8f0;color:#b91c1c;background:#fff;border-radius:8px;padding:5px 9px;cursor:pointer;font-size:.78rem">Descartar</button>
            </div>`; }).join("")}
          </div>`).join("")}
        </div>
        <div style="padding:12px 20px;border-top:1px solid #e2e8f0;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <div style="flex:1;font-size:.78rem;color:#b45309">🔒 Nada foi enviado ao SDR. O envio será ligado depois da sua aprovação.${nOc ? `<br><span style="color:#64748b">${nOc} cliente(s) ocultado(s) (black list, sub judice, atraso ou score baixo). <a href="#" data-sdrocultos style="color:#2563eb">Ver ocultados</a></span>` : ""}</div>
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
      const oc = m.querySelector("[data-sdrocultos]");
      if (oc) oc.onclick = (e) => { e.preventDefault(); alert("Ocultados (venda não recomendada):\n\n" + this.ocultos.map((x) => "• " + (x.cliente_nome || x.cliente_id) + ": " + (x.analise.motivos || []).join("; ")).join("\n")); };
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
    async verificar() {
      if (!ehAdmin() || !window.sb) return false;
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
    if (pronto) { await App.verificar(); return; }
    if (tentativas < 60) esperar();
  }, 5000);
  if (typeof window !== "undefined") esperar();
})();
