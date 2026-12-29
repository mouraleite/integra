/* SDR › Oportunidades de revenda (15/12/2026).
   Clientes que quitaram o lote (sdr_oportunidades, gravado pelo batimento do estoque) e que passam pela mesma regra da
   Black list (score, sub judice, atraso, black list): antes era um pop-up só do administrador; agora é a tela do SDR.
   - Um cliente por linha (todos os lotes quitados dele juntos).
   - Registrar contato: houve contato?, canal, situação, o que foi falado e a data do próximo contato (cadência por data
     livre). Cada registro vira uma nota em sdr_notas e atualiza a situação e o próximo contato da oportunidade.
   - Follow-up vencido: um e-mail por dia (api/_lib/sdr-followup.js) para os endereços de settings/sdr_followup.
   Quem vê: administrador ou quem tem a permissão sub_sdr_geral_revenda_acessar (RLS no banco). */
(function () {
  const ROOT = "sdr-revenda-root";
  const CFG = "sdr_followup";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (x) => String(x || "").toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
  const dataBr = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; };
  const hojeIso = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const somaDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const usuario = () => { const u = (window.AppState && AppState.currentUser) || {}; return { nome: u.name || u.nome || u.email || "", email: String(u.email || "").toLowerCase() }; };
  const ehAdmin = () => { try { return typeof window.isCrmSuperAdmin === "function" && !!window.isCrmSuperAdmin(); } catch (e) { return false; } };
  const toast = (t, tipo) => (typeof window.showToast === "function" ? window.showToast(t, tipo || "info") : alert(t));

  const SITUACOES = [
    ["sem_contato", "Sem contato", "#64748b"],
    ["contatado", "Contatado", "#2563eb"],
    ["sem_sucesso", "Tentativa sem sucesso", "#b45309"],
    ["interessado", "Interessado", "#15803d"],
    ["sem_interesse", "Sem interesse", "#9f1239"],
    ["vendido", "Vendido", "#166534"]
  ];
  const ENCERRA = ["sem_interesse", "vendido"];
  const CANAIS = [["ligacao", "Ligação"], ["whatsapp", "WhatsApp"], ["email", "E-mail"], ["presencial", "Presencial"]];
  const sitInfo = (k) => SITUACOES.find((s) => s[0] === k) || SITUACOES[0];
  const canalNome = (k) => (CANAIS.find((c) => c[0] === k) || [k, k || ""])[1];

  const CSS = `
#${ROOT} { display: flex; flex-direction: column; gap: 14px; }
#${ROOT} .or-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px 18px; box-shadow: 0 1px 3px rgba(15,23,42,.05); }
#${ROOT} .or-topo { display: flex; gap: 12px; align-items: flex-start; }
#${ROOT} .or-topo > div:first-child { flex: 1; min-width: 0; }
#${ROOT} .or-topo h3 { margin: 0; font-size: 1rem; color: #105436; }
#${ROOT} .or-sub { color: #64748b; font-size: .82rem; margin: 2px 0 0; }
#${ROOT} .or-acoes { display: flex; gap: 8px; align-items: center; flex: 0 0 auto; }
#${ROOT} .or-kpis { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; margin-top: 14px; }
#${ROOT} .or-kpi { border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; background: #f8fafc; text-align: left; cursor: pointer; font: inherit; }
#${ROOT} .or-kpi span { display: block; font-size: .74rem; color: #64748b; text-transform: uppercase; letter-spacing: .03em; }
#${ROOT} .or-kpi strong { display: block; font-size: 1.45rem; color: #0f172a; margin-top: 2px; }
#${ROOT} .or-kpi.is-alerta strong { color: #b91c1c; }
#${ROOT} .or-kpi.is-zero strong { color: #94a3b8; }
#${ROOT} .or-kpi.on { border-color: #105436; background: #f0fdf4; box-shadow: inset 0 0 0 1px #105436; }
#${ROOT} .or-filtros { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: 14px; }
#${ROOT} .or-filtros label { font-size: .78rem; color: #475569; display: flex; align-items: center; gap: 6px; }
#${ROOT} .or-filtros select, #${ROOT} .or-filtros input { padding: 6px 8px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: .84rem; }
#${ROOT} .or-filtros input { min-width: 240px; }
#${ROOT} .or-tab-wrap { overflow-x: auto; }
#${ROOT} table.cc-table { min-width: 1120px; font-size: .78rem; }
#${ROOT} table.cc-table th { white-space: nowrap; }
#${ROOT} table.cc-table td { vertical-align: middle; padding: 7px 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#${ROOT} table.cc-table td.or-w { white-space: nowrap; }
#${ROOT} .or-nome-a { color: inherit; text-decoration: none; } #${ROOT} .or-nome-a:hover { text-decoration: underline; }
#${ROOT} td .or-mini { display: inline; margin-left: 6px; }
#${ROOT} table.cc-table td.or-a { overflow: visible; }
#${ROOT} .or-nome { font-weight: 700; color: #0f172a; }
#${ROOT} .or-mini { font-size: .76rem; color: #64748b; }
#${ROOT} .or-chip { display: inline-block; border-radius: 999px; padding: 2px 9px; font-size: .74rem; font-weight: 700; color: #fff; white-space: nowrap; }
#${ROOT} .or-qtd { background: #ecfdf5; color: #166534; border-radius: 999px; padding: 1px 8px; font-size: .72rem; font-weight: 700; margin-left: 4px; }
#${ROOT} .or-venc { color: #b91c1c; font-weight: 700; }
#${ROOT} .or-hoje { color: #b45309; font-weight: 700; }
#${ROOT} .or-btns { display: flex; gap: 6px; justify-content: flex-end; white-space: nowrap; }
#${ROOT} .or-btns button { border: 1px solid #cbd5e1; background: #fff; border-radius: 8px; padding: 4px 9px; cursor: pointer; font-size: .78rem; }
#${ROOT} .or-btns .is-reg { border-color: #105436; background: #105436; color: #fff; }
#${ROOT} .or-btns .is-desc { color: #b91c1c; border-color: #e2e8f0; }
#${ROOT} .or-rodape { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: 10px; font-size: .78rem; color: #64748b; }
#${ROOT} .or-vazio { color: #64748b; font-size: .86rem; padding: 18px 0; text-align: center; }
.or-pop-ov { position: fixed; inset: 0; background: rgba(15,23,42,.55); z-index: 10050; display: flex; align-items: center; justify-content: center; padding: 16px; }
.or-pop { background: #fff; border-radius: 14px; width: min(720px, 100%); max-height: 90vh; display: flex; flex-direction: column; box-shadow: 0 20px 50px rgba(0,0,0,.3); }
.or-pop-cab { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 14px 18px; border-bottom: 1px solid #e2e8f0; }
.or-pop-cab strong { color: #105436; font-size: 1.02rem; }
.or-pop-corpo { overflow: auto; padding: 14px 18px; }
.or-pop-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.or-pop label { font-size: .78rem; color: #475569; display: flex; flex-direction: column; gap: 3px; }
.or-time { display: flex; flex-direction: column; gap: 4px; max-height: 240px; overflow: auto; border: 1px solid #e2e8f0; border-radius: 8px; padding: 6px; }
.or-time-l { display: flex !important; flex-direction: row !important; align-items: center; gap: 8px; padding: 5px 6px; border-radius: 6px; cursor: pointer; }
.or-time-l:hover { background: #f1f5f9; }
.or-time-l span { display: flex; flex-direction: column; line-height: 1.2; }
.or-time-l small { font-size: .72rem; color: #64748b; }
.or-score-btn { display: inline-block; margin-left: 6px; padding: 2px 8px; border: 1px solid #1e7d52; border-radius: 6px; background: #fff; color: #105436; font-size: .7rem; font-weight: 700; cursor: pointer; font-family: inherit; }
.or-score-btn:hover { background: #effaf4; }
.or-pop select, .or-pop input, .or-pop textarea { border: 1px solid #cbd5e1; border-radius: 8px; padding: 7px 9px; font-size: .86rem; font-family: inherit; }
.or-pop .or-sn { display: flex; gap: 6px; }
.or-pop .or-sn button { flex: 1; border: 1px solid #cbd5e1; background: #fff; border-radius: 8px; padding: 7px; cursor: pointer; font-weight: 600; }
.or-pop .or-sn button.on { background: #105436; color: #fff; border-color: #105436; }
.or-pop .or-ajuda { font-size: .78rem; color: #b91c1c; min-height: 1em; margin: 8px 0 0; }
.or-pop-pe { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 18px; border-top: 1px solid #e2e8f0; }
.or-hist { margin-top: 16px; border-top: 1px dashed #cbd5e1; padding-top: 10px; }
.or-hist h4 { margin: 0 0 8px; font-size: .78rem; text-transform: uppercase; letter-spacing: .03em; color: #105436; }
.or-nota { border-left: 3px solid #105436; background: #f8fafc; border-radius: 6px; padding: 7px 10px; margin-bottom: 6px; font-size: .82rem; }
.or-nota.is-nao { border-left-color: #b45309; }
.or-nota .q { font-size: .72rem; color: #64748b; margin-bottom: 2px; }
.or-nota .t { white-space: pre-wrap; color: #0f172a; }
@media (max-width: 900px) { #${ROOT} .or-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } .or-pop-grid { grid-template-columns: 1fr; } }`;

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
    linhas: null, // oportunidades (lotes) lidas do banco
    notas: {},    // cliente -> notas (mais recente primeiro)
    analise: {},  // cliente_id -> análise do score (SdrPopup.analisarCliente)
    analisando: false,
    erro: "",
    f: { kpi: "", sit: "abertos", fu: "", q: "" },
    raiz() { return document.getElementById(ROOT); },
    chave(x) { return x.cliente_id ? "id:" + x.cliente_id : "nome:" + String(x.cliente_nome || x.id); },

    async carregar() {
      this.erro = "";
      const r = await window.sb.from("sdr_oportunidades")
        .select("id, data, unidade, empreendimento, cliente_id, cliente_nome, evento, detalhe, status, contato, proximo_contato, responsavel, atualizado_em")
        .eq("evento", "quitacao").neq("status", "descartado").order("data", { ascending: false }).limit(1000);
      if (r.error) throw r.error;
      this.linhas = await filtrarIncorporacao(r.data || []);
      const ids = [...new Set(this.linhas.map((x) => String(x.cliente_id || "")).filter(Boolean))];
      const notas = {};
      for (let i = 0; i < ids.length; i += 200) {
        const n = await window.sb.from("sdr_notas").select("id, oportunidade_id, cliente_id, houve_contato, canal, situacao, texto, proximo_contato, autor, criado_em")
          .in("cliente_id", ids.slice(i, i + 200)).order("criado_em", { ascending: false }).limit(3000);
        if (n.error) throw n.error;
        (n.data || []).forEach((x) => { const k = "id:" + x.cliente_id; (notas[k] = notas[k] || []).push(x); });
      }
      this.notas = notas;
    },

    // Score e veredito (mesma regra da Black list), em segundo plano: a lista aparece antes.
    async analisar() {
      const P = window.SdrPopup;
      if (!P || typeof P.analisar !== "function" || this.analisando) return;
      const falta = (this.linhas || []).filter((x) => x.cliente_id && !this.analise[String(x.cliente_id)]);
      if (!falta.length) return;
      this.analisando = true;
      this.render();
      try {
        await P.analisar(falta);
        falta.forEach((x) => { if (x.analise) this.analise[String(x.cliente_id)] = x.analise; });
      } catch (e) { console.warn("[SDR revenda] análise", e); }
      this.analisando = false;
      this.render();
    },

    grupos() {
      const m = new Map();
      (this.linhas || []).forEach((x) => { const k = this.chave(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); });
      const hoje = hojeIso();
      return [...m.entries()].map(([k, xs]) => {
        const ref = xs.slice().sort((a, b) => String(b.atualizado_em || "").localeCompare(String(a.atualizado_em || "")))[0];
        const lotes = xs.map((x) => [x.empreendimento, x.detalhe && x.detalhe.lote].filter(Boolean).join(" · ")).filter(Boolean);
        const datas = xs.map((x) => x.data).filter(Boolean).sort();
        const notas = this.notas[k] || [];
        const prox = ref.proximo_contato || "";
        const contato = ref.contato || "sem_contato";
        const aberto = ENCERRA.indexOf(contato) < 0;
        const an = this.analise[String(ref.cliente_id || "")] || null;
        return {
          k, ids: xs.map((x) => x.id), x: ref, nome: ref.cliente_nome || ("Cliente " + (ref.cliente_id || "")), clienteId: ref.cliente_id || "",
          lotes, qtd: xs.length, quitouEm: datas[datas.length - 1] || "", contato, prox, aberto, responsavel: ref.responsavel || "",
          ultima: notas[0] || null, notas, analise: an, oculto: !!(an && an.nivel === "nao"),
          fu: !aberto ? "encerrado" : !prox ? "semdata" : prox < hoje ? "vencido" : prox === hoje ? "hoje" : "futuro",
          novo: contato === "sem_contato" && !notas.length
        };
      });
    },

    filtrar(G) {
      const f = this.f, q = norm(f.q);
      return G.filter((g) => {
        if (g.oculto) return false;
        if (f.kpi === "novos" && !g.novo) return false;
        if (f.kpi === "hoje" && g.fu !== "hoje") return false;
        if (f.kpi === "vencidos" && g.fu !== "vencido") return false;
        if (f.kpi === "interessados" && g.contato !== "interessado") return false;
        if (f.kpi === "vendidos" && g.contato !== "vendido") return false;
        if (f.sit === "abertos" && !g.aberto && !f.kpi) return false;
        if (f.sit && f.sit !== "abertos" && f.sit !== "todos" && g.contato !== f.sit) return false;
        if (f.fu && g.fu !== f.fu) return false;
        if (q && !norm(g.nome + " " + g.lotes.join(" ") + " " + g.responsavel).includes(q)) return false;
        return true;
      }).sort((a, b) => {
        const ordem = { vencido: 0, hoje: 1, semdata: 2, futuro: 3, encerrado: 4 };
        return (ordem[a.fu] - ordem[b.fu]) || String(a.prox || "9").localeCompare(String(b.prox || "9")) || String(b.quitouEm).localeCompare(String(a.quitouEm));
      });
    },

    selo(a) {
      if (!a) return this.analisando ? `<span class="or-mini">analisando…</span>` : `<span class="or-mini">—</span>`;
      if (a.nivel === "?") return `<span class="or-mini" title="${esc(a.erro || "")}">sem score</span>`;
      const cor = a.nivel === "sim" ? "#15803d" : a.nivel === "cautela" ? "#b45309" : "#475569";
      return `<span class="or-chip" style="background:${cor}">${esc(a.titulo || "")}</span><span class="or-mini">${a.score == null ? "sem histórico" : esc(a.score) + " · " + esc(a.faixa || "")}</span>`;
    },

    render() {
      const r = this.raiz();
      if (!r) return;
      if (!document.getElementById("or-css")) { const st = document.createElement("style"); st.id = "or-css"; st.textContent = CSS; document.head.appendChild(st); }
      if (this.linhas === null) {
        r.innerHTML = `<div class="or-card"><div class="or-topo"><div><h3>Oportunidades de revenda</h3><p class="or-sub">${this.erro ? `<span style="color:#b91c1c">${esc(this.erro)}</span>` : "Carregando os clientes que quitaram o lote…"}</p></div></div></div>`;
        return;
      }
      const G = this.grupos();
      const vis = G.filter((g) => !g.oculto);
      const L = this.filtrar(G);
      const nOc = G.filter((g) => g.oculto).length;
      const cont = {
        novos: vis.filter((g) => g.novo).length,
        hoje: vis.filter((g) => g.fu === "hoje").length,
        vencidos: vis.filter((g) => g.fu === "vencido").length,
        interessados: vis.filter((g) => g.contato === "interessado").length,
        vendidos: vis.filter((g) => g.contato === "vendido").length
      };
      const kpi = (k, rot, alerta) => `<button type="button" class="or-kpi${this.f.kpi === k ? " on" : ""}${!cont[k] ? " is-zero" : alerta ? " is-alerta" : ""}" data-orkpi="${k}"><span>${rot}</span><strong>${cont[k]}</strong></button>`;
      const hoje = hojeIso();
      const linha = (g) => {
        const s = sitInfo(g.contato);
        const prox = g.prox ? `<span class="${g.fu === "vencido" ? "or-venc" : g.fu === "hoje" ? "or-hoje" : ""}">${esc(dataBr(g.prox))}</span>${g.fu === "vencido" ? `<span class="or-mini or-venc">${Math.round((new Date(hoje + "T12:00:00") - new Date(g.prox + "T12:00:00")) / 864e5)}d atraso</span>` : g.fu === "hoje" ? `<span class="or-mini">hoje</span>` : ""}` : `<span class="or-mini">${g.aberto ? "—" : "encerrado"}</span>`;
        const ult = g.ultima ? `${esc(dataBr(String(g.ultima.criado_em).slice(0, 10)))}<span class="or-mini">${g.ultima.houve_contato ? "falou" : "não falou"}${g.ultima.canal ? " · " + esc(canalNome(g.ultima.canal)) : ""}</span>` : `<span class="or-mini">nenhum</span>`;
        return `<tr${g.clienteId && window.BlackListApp ? ` class="is-clicavel" data-orlinha="${esc(g.k)}" title="Abrir o diagnóstico do cliente"` : ""}>
          <td class="or-w" title="${esc(g.nome + (g.clienteId ? " · código " + g.clienteId : "") + (g.qtd > 1 ? " · " + g.qtd + " lotes quitados" : ""))}"><span class="or-nome">${esc(g.nome)}</span>${g.qtd > 1 ? `<span class="or-qtd">${g.qtd}</span>` : ""}${g.clienteId ? `<span class="or-mini">${esc(g.clienteId)}</span>` : ""}</td>
          <td class="or-w" title="${esc(g.lotes.join("\n"))}">${g.lotes.length ? esc(g.lotes[0]) + (g.lotes.length > 1 ? ` <span class="or-qtd">+${g.lotes.length - 1}</span>` : "") : "—"}</td>
          <td>${esc(dataBr(g.quitouEm))}</td>
          <td class="or-w">${this.selo(g.analise)}${g.clienteId && window.BlackListApp ? `<button type="button" class="or-score-btn" data-orscore="${esc(g.k)}" title="Abre a avaliação do cliente (score, atraso, sub judice, black list)">Ver score</button>` : ""}</td>
          <td><span class="or-chip" style="background:${s[2]}">${esc(s[1])}</span></td>
          <td class="or-w">${ult}</td>
          <td class="or-w">${prox}</td>
          <td>${esc(g.responsavel || "—")}</td>
          <td class="or-a"><div class="or-btns"><button type="button" class="is-reg" data-orreg="${esc(g.k)}">Registrar contato</button><button type="button" class="is-desc" data-ordesc="${esc(g.k)}" title="Tira o cliente da lista">Descartar</button></div></td>
        </tr>`;
      };
      const opt = (v, t, cur) => `<option value="${v}"${cur === v ? " selected" : ""}>${t}</option>`;
      r.innerHTML = `<div class="or-card">
          <div class="or-topo"><div><h3>Oportunidades de revenda</h3>
            <p class="or-sub">Clientes que quitaram o lote e passaram pela regra do score e da black list. Registre cada contato e marque a data do próximo.</p></div>
            <div class="or-acoes">${ehAdmin() ? `<button type="button" class="btn btn-outline" data-orcfg title="Para quem vai o e-mail dos follow-ups vencidos">⚙️ E-mail de follow-up</button>` : ""}
              <button type="button" class="btn btn-primary" data-orrecarregar>Atualizar</button></div></div>
          <div class="or-kpis">${kpi("novos", "Novos (sem contato)")}${kpi("hoje", "Contatar hoje", true)}${kpi("vencidos", "Follow-up vencido", true)}${kpi("interessados", "Interessados")}${kpi("vendidos", "Vendidos")}</div>
          <div class="or-filtros">
            <label>Situação <select data-orf="sit">${opt("abertos", "Em aberto", this.f.sit)}${opt("todos", "Todas", this.f.sit)}${SITUACOES.map((s) => opt(s[0], s[1], this.f.sit)).join("")}</select></label>
            <label>Próximo contato <select data-orf="fu">${opt("", "Todos", this.f.fu)}${opt("vencido", "Vencido", this.f.fu)}${opt("hoje", "Hoje", this.f.fu)}${opt("futuro", "Futuro", this.f.fu)}${opt("semdata", "Sem data", this.f.fu)}</select></label>
            <input type="search" data-orf="q" placeholder="Buscar cliente, empreendimento ou responsável" value="${esc(this.f.q)}">
            ${this.f.kpi || this.f.fu || this.f.q || this.f.sit !== "abertos" ? `<button type="button" class="btn btn-outline" data-orlimpar>Limpar filtros</button>` : ""}
          </div>
        </div>
        <div class="or-card">
          ${L.length ? `<div class="or-tab-wrap"><table class="cc-table"><colgroup><col style="width:17%"><col style="width:15%"><col style="width:7%"><col style="width:11%"><col style="width:10%"><col style="width:9%"><col style="width:9%"><col style="width:8%"><col style="width:200px"></colgroup><thead><tr><th>Cliente</th><th>Empreendimento · lote</th><th>Quitou em</th><th>Score</th><th>Situação</th><th>Último contato</th><th>Próximo contato</th><th>Responsável</th><th></th></tr></thead>
            <tbody>${L.map(linha).join("")}</tbody></table></div>` : `<div class="or-vazio">${vis.length ? "Nenhum cliente com esses filtros." : "Nenhuma oportunidade de revenda no momento."}</div>`}
          <div class="or-rodape"><span>${L.length} de ${vis.length} cliente(s)${this.analisando ? " · conferindo o score no Sienge…" : ""}</span>
            ${nOc ? `<span>· ${nOc} ocultado(s) pela regra (black list, sub judice, atraso ou score baixo) <a href="#" data-orocultos>ver</a></span>` : ""}
            <span style="flex:1"></span>${window.SdrPopup && vis.length ? `<button type="button" class="btn btn-outline" data-ordiag>📄 Rodar diagnóstico</button>` : ""}</div>
        </div>`;
      const on = (sel, fn) => r.querySelectorAll(sel).forEach((el) => fn(el));
      on("[data-orkpi]", (b) => { b.onclick = () => { const k = b.dataset.orkpi; this.f.kpi = this.f.kpi === k ? "" : k; this.render(); }; });
      on("select[data-orf]", (s) => { s.onchange = () => { this.f[s.dataset.orf] = s.value; this.render(); }; });
      on("input[data-orf]", (i) => { i.oninput = () => { this.f.q = i.value; clearTimeout(this._t); this._t = setTimeout(() => { this.render(); const n = this.raiz().querySelector("input[data-orf]"); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 250); }; });
      on("[data-orlimpar]", (b) => { b.onclick = () => { this.f = { kpi: "", sit: "abertos", fu: "", q: "" }; this.render(); }; });
      on("[data-orrecarregar]", (b) => { b.onclick = () => this.init(true); });
      on("[data-orcfg]", (b) => { b.onclick = () => this.abrirConfig(); });
      on("[data-orreg]", (b) => { b.onclick = () => this.abrirRegistro(b.dataset.orreg); });
      on("[data-ordesc]", (b) => { b.onclick = () => this.descartar(b.dataset.ordesc); });
      on("[data-orscore]", (b) => { b.onclick = () => {
        const g = this.grupos().find((x) => x.k === b.dataset.orscore);
        if (g && window.BlackListApp && typeof window.BlackListApp.abrirPopup === "function") window.BlackListApp.abrirPopup({ id: g.clienteId, name: g.nome });
      }; });
      // 17/12/2026: clicar na linha abre o mesmo pop-up da Reativação da carteira (diagnóstico do cliente).
      on("[data-orlinha]", (tr) => { tr.onclick = (e) => {
        if (e.target.closest("button, a, input, select")) return;
        const g = this.grupos().find((x) => x.k === tr.dataset.orlinha);
        if (g && window.BlackListApp && typeof window.BlackListApp.abrirPopup === "function") window.BlackListApp.abrirPopup({ id: g.clienteId, name: g.nome });
      }; });
      on("[data-orocultos]", (a) => { a.onclick = (e) => { e.preventDefault(); alert("Ocultados (venda não recomendada):\n\n" + G.filter((g) => g.oculto).map((g) => "• " + g.nome + ": " + ((g.analise && g.analise.motivos) || []).join("; ")).join("\n")); }; });
      on("[data-ordiag]", (b) => { b.onclick = () => this.diagnostico(); });
    },

    diagnostico() {
      const P = window.SdrPopup;
      if (!P) return;
      const L = (this.linhas || []).map((x) => Object.assign({}, x, { analise: this.analise[String(x.cliente_id || "")] || x.analise }));
      P.itens = L.filter((x) => !x.analise || x.analise.nivel !== "nao");
      P.ocultos = L.filter((x) => x.analise && x.analise.nivel === "nao");
      P.diagnostico();
    },

    async descartar(k) {
      const g = this.grupos().find((x) => x.k === k);
      if (!g || !confirm("Descartar " + g.nome + " das oportunidades de revenda?")) return;
      const u = usuario();
      const r = await window.sb.from("sdr_oportunidades").update({ status: "descartado", visto_por: u.nome, visto_em: new Date().toISOString(), atualizado_em: new Date().toISOString() }).in("id", g.ids);
      if (r.error) return alert("Não foi possível descartar: " + r.error.message);
      this.linhas = this.linhas.filter((x) => g.ids.indexOf(x.id) < 0);
      this.render();
    },

    abrirRegistro(k) {
      const g = this.grupos().find((x) => x.k === k);
      if (!g) return;
      const fechar = () => { const o = document.getElementById("or-pop"); if (o) o.remove(); };
      fechar();
      const ov = document.createElement("div");
      ov.id = "or-pop"; ov.className = "or-pop-ov";
      const st = { houve: true };
      const notasHtml = g.notas.length ? g.notas.map((n) => `<div class="or-nota${n.houve_contato ? "" : " is-nao"}">
          <div class="q">${esc(new Date(n.criado_em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }))} · ${esc(n.autor || "")} · ${n.houve_contato ? "falou com o cliente" : "não conseguiu falar"}${n.canal ? " · " + esc(canalNome(n.canal)) : ""} · ${esc(sitInfo(n.situacao)[1])}${n.proximo_contato ? " · próximo: " + esc(dataBr(n.proximo_contato)) : ""}</div>
          <div class="t">${esc(n.texto || "(sem texto)")}</div></div>`).join("") : `<p class="or-mini" style="margin:0">Nenhum contato registrado ainda.</p>`;
      ov.innerHTML = `<div class="or-pop" role="dialog" aria-modal="true">
        <div class="or-pop-cab"><div><strong>Registrar contato</strong><div class="or-mini">${esc(g.nome)} · ${esc(g.lotes.join("; "))}</div></div>
          <button type="button" class="btn btn-fechar" data-orx>Fechar</button></div>
        <div class="or-pop-corpo">
          <div class="or-pop-grid">
            <label>Houve contato?<div class="or-sn"><button type="button" data-sn="1" class="on">Sim</button><button type="button" data-sn="0">Não</button></div></label>
            <label>Canal<select data-orcanal>${CANAIS.map((c) => `<option value="${c[0]}">${c[1]}</option>`).join("")}</select></label>
            <label>Situação<select data-orsit>${SITUACOES.filter((s) => s[0] !== "sem_contato").map((s) => `<option value="${s[0]}"${(g.contato === s[0]) ? " selected" : ""}>${s[1]}</option>`).join("")}</select></label>
            <label>Próximo contato<input type="date" data-orprox min="${hojeIso()}" value="${esc(g.prox && g.prox >= hojeIso() ? g.prox : somaDias(3))}"></label>
          </div>
          <label style="margin-top:10px">O que foi falado<textarea rows="4" data-ortexto placeholder="Ex.: cliente gostou do Reserva dos Ramos, quer ver a tabela com entrada menor; ligar de novo na sexta."></textarea></label>
          <p class="or-ajuda" data-orajuda></p>
          <div class="or-hist"><h4>Histórico de contatos</h4>${notasHtml}</div>
        </div>
        <div class="or-pop-pe"><button type="button" class="btn btn-primary" data-orsalvar>Gravar contato</button></div></div>`;
      document.body.appendChild(ov);
      const $ = (s) => ov.querySelector(s);
      ov.querySelectorAll("[data-orx]").forEach((b) => { b.onclick = fechar; });
      ov.onclick = (e) => { if (e.target === ov) fechar(); };
      const sit = $("[data-orsit]"), prox = $("[data-orprox]"), ajuda = $("[data-orajuda]");
      if (g.contato === "sem_contato") sit.value = "contatado";
      const ajustar = () => { const enc = ENCERRA.indexOf(sit.value) >= 0; prox.disabled = enc; if (enc) prox.value = ""; else if (!prox.value) prox.value = somaDias(3); };
      ov.querySelectorAll("[data-sn]").forEach((b) => { b.onclick = () => {
        st.houve = b.dataset.sn === "1";
        ov.querySelectorAll("[data-sn]").forEach((x) => x.classList.toggle("on", x === b));
        if (!st.houve && (sit.value === "contatado" || sit.value === "interessado")) sit.value = "sem_sucesso";
        if (st.houve && sit.value === "sem_sucesso") sit.value = "contatado";
        ajustar();
      }; });
      sit.onchange = ajustar;
      ajustar();
      $("[data-orsalvar]").onclick = async (ev) => {
        const texto = String($("[data-ortexto]").value || "").trim();
        const enc = ENCERRA.indexOf(sit.value) >= 0;
        if (texto.length < 3) { ajuda.textContent = "Escreva o que foi falado (ou por que não falou)."; return; }
        if (!enc && !prox.value) { ajuda.textContent = "Marque a data do próximo contato."; return; }
        if (!enc && prox.value < hojeIso()) { ajuda.textContent = "O próximo contato não pode ser no passado."; return; }
        ev.target.disabled = true;
        const u = usuario();
        const agora = new Date().toISOString();
        try {
          const nota = { oportunidade_id: g.x.id, cliente_id: g.clienteId || null, houve_contato: st.houve, canal: $("[data-orcanal]").value, situacao: sit.value, texto,
            proximo_contato: enc ? null : prox.value, autor: u.nome, autor_email: u.email };
          const n = await window.sb.from("sdr_notas").insert(nota).select().single();
          if (n.error) throw n.error;
          const upd = { contato: sit.value, proximo_contato: enc ? null : prox.value, responsavel: u.nome, atualizado_em: agora, status: "ok", visto_por: u.nome, visto_em: agora };
          const o = await window.sb.from("sdr_oportunidades").update(upd).in("id", g.ids);
          if (o.error) throw o.error;
          this.linhas.forEach((x) => { if (g.ids.indexOf(x.id) >= 0) Object.assign(x, upd); });
          (this.notas[g.k] = this.notas[g.k] || []).unshift(n.data || Object.assign({ criado_em: agora }, nota));
          fechar();
          this.render();
          toast("Contato registrado.", "success");
        } catch (e) {
          ev.target.disabled = false;
          ajuda.textContent = "Não foi possível gravar: " + ((e && e.message) || e);
        }
      };
      setTimeout(() => $("[data-ortexto]").focus(), 50);
    },

    async abrirConfig() {
      let cfg = {};
      try { const s = window.DadosNucleo && await window.DadosNucleo.lerSetting(CFG); cfg = (s && s.exists && s.exists() && s.data()) || {}; } catch (e) {}
      const ov = document.createElement("div");
      ov.id = "or-pop"; ov.className = "or-pop-ov";
      ov.innerHTML = `<div class="or-pop" role="dialog" aria-modal="true" style="width:min(560px,100%)">
        <div class="or-pop-cab"><div><strong>E-mail de follow-up vencido</strong><div class="or-mini">Um e-mail por dia, de manhã, com os clientes cujo próximo contato venceu ou vence hoje.</div></div>
          <button type="button" class="btn btn-fechar" data-orx>Fechar</button></div>
        <div class="or-pop-corpo">
          <label style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" data-orlig ${cfg.ligado ? "checked" : ""}> Enviar o e-mail</label>
          <div style="margin-top:10px"><div class="or-mini" style="font-weight:700;margin-bottom:6px">Quem recebe (time de SDR)</div><div class="or-time" data-ortime><span class="or-mini">Carregando o time de SDR…</span></div></div>
          <p class="or-mini" style="margin:8px 0 0">${cfg.ultimoEnvio ? "Último envio: " + esc(new Date(cfg.ultimoEnvio).toLocaleString("pt-BR")) : "Ainda não enviou."} O e-mail traz o cliente, o empreendimento, a situação, a data prevista e o resumo do último contato.</p>
          <p class="or-ajuda" data-orajuda></p>
        </div>
        <div class="or-pop-pe"><button type="button" class="btn btn-primary" data-orsalvar>Salvar</button></div></div>`;
      document.body.appendChild(ov);
      // 15/12/2026: os destinatários são as pessoas do time de SDR (perfil com acesso ao menu SDR)
      (async () => {
        const box = ov.querySelector("[data-ortime]");
        const salvos = (cfg.emails || []).map((x) => String(x).toLowerCase());
        let time = [];
        try {
          const [rp, ru] = await Promise.all([
            window.sb.from("perfis").select("nome, permissoes"),
            window.sb.from("usuarios").select("nome, email, perfil, status").order("nome")
          ]);
          const sdr = new Set((rp.data || []).filter((p) => {
            const pm = p.permissoes && typeof p.permissoes === "object" ? p.permissoes : {};
            return /SDR/i.test(p.nome || "") || Object.keys(pm).some((k) => (k === "mod_sdr" || /^sub_sdr_/.test(k)) && pm[k] === true);
          }).map((p) => String(p.nome || "").toUpperCase()));
          time = (ru.data || []).filter((u) => u.email && String(u.status || "").toUpperCase() !== "INATIVO" && sdr.has(String(u.perfil || "").toUpperCase()))
            .map((u) => ({ nome: u.nome || u.email, email: String(u.email).toLowerCase(), perfil: u.perfil || "" }));
        } catch (e) { time = []; }
        salvos.forEach((m) => { if (!time.some((t) => t.email === m)) time.push({ nome: m, email: m, perfil: "fora do time de SDR" }); });
        box.innerHTML = time.length ? time.map((t) => `<label class="or-time-l"><input type="checkbox" data-oremail value="${esc(t.email)}" ${salvos.includes(t.email) ? "checked" : ""}><span><b>${esc(t.nome)}</b><small>${esc(t.email)}${t.perfil ? " · " + esc(t.perfil) : ""}</small></span></label>`).join("")
          : `<span class="or-mini">Nenhuma pessoa com perfil de SDR em Configurações › Usuários.</span>`;
      })();
      const fechar = () => ov.remove();
      ov.querySelectorAll("[data-orx]").forEach((b) => { b.onclick = fechar; });
      ov.onclick = (e) => { if (e.target === ov) fechar(); };
      ov.querySelector("[data-orsalvar]").onclick = async () => {
        const emails = [...new Set([...ov.querySelectorAll("[data-oremail]:checked")].map((x) => String(x.value).toLowerCase()))];
        const ruim = emails.filter((x) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
        const aj = ov.querySelector("[data-orajuda]");
        if (ruim.length) { aj.textContent = "E-mail inválido: " + ruim.join(", "); return; }
        const ligado = ov.querySelector("[data-orlig]").checked;
        if (ligado && !emails.length) { aj.textContent = "Marque pelo menos uma pessoa do time de SDR."; return; }
        try {
          await window.DadosNucleo.gravarSetting(CFG, { ligado, emails, atualizadoPor: usuario().nome, atualizadoEm: new Date().toISOString() }, { merge: true });
          fechar();
          toast("E-mail de follow-up salvo.", "success");
        } catch (e) { aj.textContent = "Não foi possível salvar: " + ((e && e.message) || e); }
      };
    },

    async init(forcar) {
      if (!this.raiz() || !window.sb) return;
      if (this.linhas && !forcar) { this.render(); this.analisar(); return; }
      if (forcar) this.linhas = null;
      this.render();
      try { await this.carregar(); }
      catch (e) { this.linhas = null; this.erro = "Não consegui ler as oportunidades: " + ((e && e.message) || e); this.render(); return; }
      this.render();
      this.analisar();
    }
  };

  window.SdrRevendaApp = App;
  document.addEventListener("tabChanged", (e) => { if (e.detail === "sdr-revenda") App.init(); });
})();
