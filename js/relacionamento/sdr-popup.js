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
      // 11/12/2026: o diagnóstico em PDF usa os contratos, a composição do score e o veredito completo.
      const emissao = {};
      rbs.forEach((rb) => { if (rb && rb.receivableBillId != null) emissao[String(rb.receivableBillId)] = String(rb.issueDate || rb.emissionDate || rb.documentDate || rb.creationDate || "").slice(0, 10); });
      return { nivel: ver.nivel, titulo: ver.titulo, texto: ver.texto || "", motivos: ver.motivos || [], bons: ver.bons || [], obs: ver.obs || [],
        score: res.score, faixa: res.faixa, res, contratos, emissao, juridico: jur.status || "", blackList: naLista };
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
          <button type="button" data-sdrdiag style="border:1px solid #166534;color:#166534;background:#fff;border-radius:8px;padding:8px 12px;cursor:pointer">📄 Rodar diagnóstico</button>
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
    },

    /* ---------- Diagnóstico em PDF (11/12/2026): dados do cliente, como foi a compra e a classificação ---------- */
    htmlDiagnostico() {
      const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
      const todos = this.itens.concat(this.ocultos);
      const porCli = new Map();
      todos.forEach((x) => { const k = x.cliente_id ? "id:" + x.cliente_id : "n:" + (x.cliente_nome || x.id); if (!porCli.has(k)) porCli.set(k, []); porCli.get(k).push(x); });
      const clientes = [...porCli.values()].map((xs) => ({ x: xs[0], xs, a: xs[0].analise || { nivel: "?" } }));
      const ordem = { sim: 0, cautela: 1, novo: 2, nao: 3, "?": 4 };
      clientes.sort((p, q) => (ordem[p.a.nivel] ?? 5) - (ordem[q.a.nivel] ?? 5) || String(p.x.cliente_nome || "").localeCompare(String(q.x.cliente_nome || ""), "pt"));
      const cont = { sim: 0, cautela: 0, novo: 0, nao: 0, "?": 0 };
      clientes.forEach((c) => { cont[c.a.nivel] = (cont[c.a.nivel] || 0) + 1; });
      const COR = { sim: "#15803d", cautela: "#b45309", novo: "#475569", nao: "#b91c1c", "?": "#64748b" };
      const ROT = { sim: "Pode vender", cautela: "Vender com cautela", novo: "Sem histórico", nao: "Venda não recomendada", "?": "Não deu para conferir" };
      const hoje = new Date().toLocaleDateString("pt-BR");
      const kpi = (k) => `<div class="k" style="border-top:4px solid ${COR[k]}"><b style="color:${COR[k]}">${cont[k] || 0}</b><span>${ROT[k]}</span></div>`;
      const vaiSdr = (cont.sim || 0) + (cont.cautela || 0) + (cont.novo || 0);
      const capa = `<section class="pg">
        <div class="hd"><div><h1>Diagnóstico SDR · clientes que quitaram o lote</h1><p>Classificação para aprovar antes de ligar o envio ao SDR</p></div><div class="dt">Posição de<br><b>${hoje}</b></div></div>
        <div class="ks">${kpi("sim")}${kpi("cautela")}${kpi("nao")}${kpi("?")}</div>
        <div class="box"><h3>O que iria para o SDR</h3><p><b>${vaiSdr}</b> de ${clientes.length} cliente(s): os que <b>podem vender</b> e os de <b>venda com cautela</b> (o SDR vê o aviso de cautela). Os de <b>venda não recomendada</b> ficam fora.</p></div>
        <div class="box"><h3>Regra usada (a mesma da Black list e da ficha do cliente)</h3><ul>
          <li><b>Não recomendada:</b> está na black list do Comercial, está no sub judice hoje, tem contrato com parcela em atraso hoje, ou score abaixo de 450.</li>
          <li><b>Cautela:</b> já passou pelo jurídico, distratos que são a maior parte do histórico, processo contra a empresa, parcelas pagas com mais de 30 dias de atraso, título acessório vencido há mais de 90 dias, ou score de 450 a 649 sem nenhum lote quitado.</li>
          <li><b>Pode vender:</b> nenhum dos pontos acima.</li>
          <li>Score de 0 a 1000: lotes quitados (à vista vale em dobro), lotes em dia e parcelas pagas em dia somam; atrasos, distratos e jurídico tiram pontos.</li>
        </ul></div>
        <table class="t"><thead><tr><th>Cliente</th><th>Empreendimento · lote</th><th>Score</th><th>Classificação</th></tr></thead><tbody>
        ${clientes.map((c) => `<tr><td>${esc(c.x.cliente_nome || "Cliente " + (c.x.cliente_id || ""))}</td><td>${esc([c.x.empreendimento, (c.xs.map((y) => y.detalhe && y.detalhe.lote).filter(Boolean)).join(", ")].filter(Boolean).join(" · "))}</td><td>${c.a.score != null ? esc(c.a.score) : "—"}</td><td><span class="sl" style="background:${COR[c.a.nivel]}">${esc(ROT[c.a.nivel] || c.a.titulo || "")}</span></td></tr>`).join("")}
        </tbody></table>
      </section>`;
      const SIT = { quitado: "Quitado", adimplente: "Em dia", inadimplente: "Em atraso", distratado: "Distrato", acessorio: "Título acessório" };
      const paginas = clientes.map((c) => {
        const a = c.a;
        const contratos = (a.contratos || []).filter((k) => k && k.situacao !== "acessorio").concat((a.contratos || []).filter((k) => k && k.situacao === "acessorio"));
        const linhas = contratos.map((k) => {
          const ps = k.parcelas || [];
          const emDia = ps.filter((x) => (Number(x.dias) || 0) <= 0).length;
          const atraso = ps.filter((x) => (Number(x.dias) || 0) > 0);
          const maior = atraso.reduce((m, x) => Math.max(m, Number(x.dias) || 0), 0);
          const emi = (a.emissao || {})[String(k.titulo)] || "";
          return `<tr><td>${esc(k.titulo)}${k.documento && k.documento !== "CT" ? ` <small>(${esc(k.documento)})</small>` : ""}</td><td>${esc(k.unidade || "—")}</td><td>${esc(dataBr(emi) || "—")}</td><td class="r">${k.valorContrato ? brl(k.valorContrato) : "—"}</td>
            <td>${k.aVista ? "À vista" : (ps.length ? ps.length + " parcela(s) paga(s)" : "—")}</td><td class="r">${emDia}</td><td class="r">${atraso.length}${maior ? ` <small>(até ${maior} d)</small>` : ""}</td><td>${esc(SIT[k.situacao] || k.situacao || "")}${k.situacao === "inadimplente" ? ` <small>${k.vencidasHoje} venc., ${k.maiorAtrasoHoje} d</small>` : ""}${k.situacao === "distratado" && k.distratoData ? ` <small>${esc(dataBr(k.distratoData))}</small>` : ""}</td></tr>`;
        }).join("");
        const lotes = c.xs.map((y) => [y.empreendimento, y.detalhe && y.detalhe.lote].filter(Boolean).join(" · ") + (y.data ? " (quitou em " + dataBr(y.data) + ")" : "")).join("; ");
        const lista = (t, L, cor) => L && L.length ? `<div class="li"><b style="color:${cor}">${t}</b><ul>${L.map((m) => `<li>${esc(m)}</li>`).join("")}</ul></div>` : "";
        const comp = a.res && window.ScoreCliente && typeof window.ScoreCliente.composicaoHtml === "function" ? window.ScoreCliente.composicaoHtml(a.res) : "";
        return `<section class="pg">
          <div class="hd sm" style="background:${COR[a.nivel]}"><div><h2>${esc(c.x.cliente_nome || "Cliente")}</h2><p>Código Sienge ${esc(c.x.cliente_id || "—")} · ${esc(lotes)}</p></div><div class="dt"><b>${esc(ROT[a.nivel] || "")}</b>${a.score != null ? `<br>score ${esc(a.score)} · ${esc(a.faixa || "")}` : ""}</div></div>
          <h3>Como foi a compra</h3>
          ${linhas ? `<table class="t"><thead><tr><th>Título</th><th>Unidade</th><th>Emissão</th><th class="r">Valor</th><th>Forma</th><th class="r">Pagas em dia</th><th class="r">Com atraso</th><th>Situação</th></tr></thead><tbody>${linhas}</tbody></table>` : `<p class="mu">${a.nivel === "?" ? "Não deu para ler os contratos no Sienge" + (a.erro ? " (" + esc(a.erro) + ")" : "") + "." : "Sem contratos no Sienge."}</p>`}
          <div class="cols">
            <div><h3>Classificação</h3><p class="ver" style="border-color:${COR[a.nivel]}"><b style="color:${COR[a.nivel]}">${esc(a.titulo || ROT[a.nivel] || "")}</b><br>${esc(a.texto || "")}</p>
              ${lista("Por quê", a.motivos, "#b91c1c")}${lista("Pontos bons", a.bons, "#15803d")}${lista("Observações", a.obs, "#475569")}
              ${a.juridico ? `<p class="mu">Jurídico: ${a.juridico === "sub_judice" ? "sub judice hoje" : "já passou pelo jurídico"}</p>` : ""}${a.blackList ? `<p class="mu" style="color:#b91c1c">Na black list${a.blackList.motivo ? ": " + esc(a.blackList.motivo) : ""}</p>` : ""}</div>
            <div><h3>Composição do score</h3>${comp || '<p class="mu">—</p>'}</div>
          </div>
          <div class="ok">Concordo com a classificação? &nbsp; ☐ Sim &nbsp;&nbsp; ☐ Não &nbsp;&nbsp; Observação: ____________________________________________</div>
        </section>`;
      }).join("");
      const css = `*{box-sizing:border-box}body{margin:0;font-family:Segoe UI,Arial,sans-serif;color:#0f172a;background:#e2e8f0}
        .pg{width:210mm;min-height:297mm;background:#fff;margin:0 auto 12px;padding:14mm 13mm;page-break-after:always;font-size:12px}
        .hd{display:flex;justify-content:space-between;gap:12px;background:#166534;color:#fff;border-radius:10px;padding:14px 16px;margin-bottom:14px}.hd.sm{padding:10px 14px}
        .hd h1{margin:0;font-size:19px}.hd h2{margin:0;font-size:16px}.hd p{margin:4px 0 0;font-size:11px;opacity:.9}.dt{text-align:right;font-size:11px}.dt b{font-size:13px}
        .ks{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:12px}.k{background:#f8fafc;border-radius:8px;padding:8px 10px}.k b{display:block;font-size:22px}.k span{font-size:11px;color:#334155}
        .box{border:1px solid #e2e8f0;border-radius:8px;padding:8px 12px;margin-bottom:10px}.box h3,h3{margin:8px 0 6px;font-size:13px}.box ul{margin:0;padding-left:18px}.box li{margin:2px 0}
        .t{width:100%;border-collapse:collapse;font-size:11px;margin-bottom:8px}.t th{background:#f1f5f9;text-align:left;padding:4px 6px}.t td{border-bottom:1px solid #e2e8f0;padding:4px 6px;vertical-align:top}.r{text-align:right}
        .sl{color:#fff;border-radius:999px;padding:1px 8px;font-size:10px;font-weight:700;white-space:nowrap}small{color:#64748b}.mu{color:#64748b}
        .cols{display:grid;grid-template-columns:1.1fr 1fr;gap:14px}.ver{border-left:4px solid;padding:6px 10px;background:#f8fafc;margin:0 0 8px}.li ul{margin:2px 0 6px;padding-left:18px}
        .ok{margin-top:14px;border:1px dashed #94a3b8;border-radius:8px;padding:8px 10px;font-size:11.5px}
        @page{size:A4;margin:0}@media print{body{background:#fff}.pg{margin:0;box-shadow:none}.barra{display:none}}`;
      return { css, corpo: capa + paginas, clientes: clientes.length, cont };
    },

    async diagnostico() {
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
          <button type="button" data-dx style="border:0;background:#334155;color:#fff;border-radius:8px;padding:7px 12px;cursor:pointer">Fechar</button>
        </div>
        <iframe data-dfr style="flex:1;border:0;background:#e2e8f0"></iframe>`;
      document.body.appendChild(ov);
      const fr = ov.querySelector("[data-dfr]");
      const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Diagnóstico SDR</title><style>${d.css}</style></head><body><div style="padding:12px 0">${d.corpo}</div></body></html>`;
      fr.srcdoc = html;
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
      if (!ehAdmin() || !window.sb) return false;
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
    if (pronto) { await App.verificar(); return; }
    if (tentativas < 60) esperar();
  }, 5000);
  if (typeof window !== "undefined") esperar();
})();
