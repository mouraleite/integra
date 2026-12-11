/* 10/12/2026: Relacionamento > Base de conhecimento.
   - Avaliações: estrelas que o cliente dá às respostas do assistente da Área do cliente (cliente_ia_avaliacoes).
     1 a 3 estrelas = detrator, em destaque no topo, com "o que faltou". Daqui sai uma orientação para o assistente.
   - Roteiro do assistente: o que ele segue para falar com o cliente (api/_lib/cliente-ia.js, ROTEIRO, lido pela rota
     /api/ia-base) e, em cada seção, as dicas, orientações e correções da equipe (settings/ia_orientacoes). O assistente
     lê as orientações ativas em até 5 minutos.
   - Assuntos do chat (11/12/2026): a equipe cria um assunto (vira botão no chat da Área do cliente), escreve o contexto
     como se treinasse uma pessoa e desenha um fluxo simples (início, perguntar ao cliente, decisão, documento que o
     cliente envia, documento gerado, passo, fim). Fica em settings/ia_assuntos e o assistente segue em até 5 minutos.
   - Monitor do Conecta: conversas do dia no Dommus sem resposta ou com cliente irritado
     (conecta_monitor, preenchida pela rotina a cada 2 horas no horário comercial ou pelo botão "Rodar agora").
     11/12/2026: lido pela rota /api/conecta-monitor (acao listar). O administrador vê tudo; o supervisor, a sua área
     (cobrança ou relacionamento, pelo perfil do atendente no cadastro). Nota do atendimento (IA), nota do cliente
     (pesquisa) e rascunho de resposta da IA que o operador revisa e envia pelo Conecta. */
(function () {
  const CHAVE_ORI = "ia_orientacoes";
  const CHAVE_ASS = "ia_assuntos";
  // Tipos de etapa do fluxo (o mesmo nome do texto que o assistente lê em api/_lib/cliente-ia.js, TIPO_ETAPA).
  const ETAPAS = {
    inicio: { nome: "Início", ic: "▶", dica: "Ex.: Cliente quer saber como emitir a certidão" },
    campo: { nome: "Perguntar ao cliente", ic: "✎", dica: "Ex.: Qual o loteamento e o número do lote?" },
    decisao: { nome: "Decisão", ic: "◆", dica: "Ex.: O contrato está quitado?" },
    doc_entrada: { nome: "Documento que o cliente envia", ic: "📥", dica: "Ex.: Comprovante de endereço atualizado" },
    doc_gerado: { nome: "Documento gerado", ic: "📄", dica: "Ex.: Termo de quitação, enviado por e-mail em até 5 dias úteis" },
    passo: { nome: "Passo", ic: "▢", dica: "Ex.: Explicar que a análise leva até 2 dias úteis" },
    fim: { nome: "Fim", ic: "■", dica: "Ex.: Abrir atendimento para a central" }
  };
  const novoId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const TIPOS = { dica: "Dica", orientacao: "Orientação", correcao: "Correção" };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const dataHora = (v) => { const d = new Date(v); return isNaN(d) ? "" : d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); };
  const estrelas = (n) => "★".repeat(n) + "☆".repeat(5 - n);
  const hojeIso = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const ehAdmin = () => { try { return typeof window.isCrmSuperAdmin === "function" && !!window.isCrmSuperAdmin(); } catch (e) { return false; } };
  const usuario = () => { const u = (window.AppState && AppState.currentUser) || {}; return u.name || u.nome || u.email || ""; };
  const toast = (t, tipo) => { if (typeof window.showToast === "function") window.showToast(t, tipo || "success"); else alert(t); };

  const CSS = `
  #bc-root { max-width: 1180px; }
  #bc-root .bc-abas { display: flex; gap: 6px; border-bottom: 1px solid #e2e8f0; margin-bottom: 14px; flex-wrap: wrap; }
  #bc-root .bc-aba { background: none; border: 0; padding: 9px 14px; font-weight: 600; color: #64748b; border-bottom: 3px solid transparent; cursor: pointer; }
  #bc-root .bc-aba.on { color: #14532d; border-bottom-color: #16a34a; }
  #bc-root .bc-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 14px; }
  #bc-root .bc-kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; }
  #bc-root .bc-kpi b { display: block; font-size: 1.4rem; color: #0f172a; }
  #bc-root .bc-kpi span { font-size: .78rem; color: #64748b; }
  #bc-root .bc-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; margin-bottom: 10px; }
  #bc-root .bc-card.detrator { border: 2px solid #ef4444; background: #fef2f2; }
  #bc-root .bc-card.tratado { opacity: .65; }
  #bc-root .bc-est { color: #f59e0b; letter-spacing: 1px; font-size: 1.05rem; }
  #bc-root .bc-meta { font-size: .78rem; color: #64748b; }
  #bc-root .bc-q { margin: 6px 0 4px; font-weight: 600; color: #0f172a; }
  #bc-root .bc-r { white-space: pre-wrap; font-size: .9rem; color: #334155; background: #f8fafc; border-radius: 8px; padding: 8px 10px; }
  #bc-root .bc-falta { margin-top: 6px; color: #b91c1c; font-weight: 600; }
  #bc-root .bc-bts { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
  #bc-root .bc-bt { border: 1px solid #cbd5e1; background: #fff; border-radius: 8px; padding: 6px 10px; font-size: .82rem; cursor: pointer; }
  #bc-root .bc-bt.pri { background: #166534; border-color: #166534; color: #fff; }
  #bc-root .bc-bt.rem { color: #b91c1c; }
  #bc-root .bc-sec h4 { margin: 0 0 6px; color: #14532d; }
  #bc-root .bc-texto { font-size: .86rem; color: #334155; white-space: pre-wrap; background: #f8fafc; border-left: 3px solid #86efac; padding: 8px 10px; border-radius: 6px; }
  #bc-root .bc-ori { border: 1px dashed #cbd5e1; border-radius: 8px; padding: 8px 10px; margin-top: 6px; font-size: .86rem; display: flex; gap: 8px; justify-content: space-between; align-items: flex-start; }
  #bc-root .bc-ori.off { opacity: .5; }
  #bc-root .bc-tag { display: inline-block; font-size: .7rem; font-weight: 700; padding: 1px 7px; border-radius: 99px; background: #e0f2fe; color: #075985; margin-right: 6px; }
  #bc-root .bc-tag.correcao { background: #fee2e2; color: #991b1b; }
  #bc-root .bc-tag.dica { background: #dcfce7; color: #166534; }
  #bc-root .bc-form { display: grid; gap: 6px; margin-top: 8px; }
  #bc-root .bc-form textarea, #bc-root .bc-form select { font: inherit; font-size: .86rem; padding: 6px 8px; border: 1px solid #cbd5e1; border-radius: 8px; }
  #bc-root .bc-aviso { font-size: .8rem; color: #64748b; margin: 0 0 10px; }
  #bc-root .bc-filtros { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; align-items: center; }
  #bc-root .bc-filtro { border: 1px solid #cbd5e1; background: #fff; border-radius: 99px; padding: 5px 12px; font-size: .8rem; cursor: pointer; }
  #bc-root .bc-filtro.on { background: #0f172a; color: #fff; border-color: #0f172a; }
  #bc-root .bc-n0 { border-left: 4px solid #cbd5e1; } #bc-root .bc-n1 { border-left: 4px solid #facc15; }
  #bc-root .bc-n2 { border-left: 4px solid #f97316; } #bc-root .bc-n3 { border-left: 4px solid #dc2626; }
  #bc-root .bc-tab { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: .85rem; }
  #bc-root .bc-tab th, #bc-root .bc-tab td { padding: 5px 8px; border-bottom: 1px solid #f1f5f9; text-align: left; white-space: nowrap; }
  #bc-root .bc-tab th { color: #64748b; font-weight: 600; font-size: .78rem; }
  #bc-root .bc-semresp { color: #b91c1c; font-weight: 700; }
  #bc-root .bc-ass-grid { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(280px, 1fr); gap: 14px; align-items: start; }
  @media (max-width: 900px) { #bc-root .bc-ass-grid { grid-template-columns: 1fr; } }
  #bc-root .bc-campo { display: grid; gap: 4px; margin-bottom: 10px; font-size: .82rem; color: #334155; font-weight: 600; }
  #bc-root .bc-campo input, #bc-root .bc-campo textarea, #bc-root .bc-etapa input, #bc-root .bc-etapa select { font: inherit; font-size: .86rem; font-weight: 400; padding: 6px 8px; border: 1px solid #cbd5e1; border-radius: 8px; }
  #bc-root .bc-etapa { display: grid; grid-template-columns: 26px 1fr auto; gap: 6px; align-items: start; border: 1px solid #e2e8f0; border-radius: 8px; padding: 6px; margin-bottom: 6px; background: #fff; }
  #bc-root .bc-etapa .n { font-weight: 700; color: #64748b; text-align: center; padding-top: 6px; }
  #bc-root .bc-etapa .lin { display: flex; gap: 6px; flex-wrap: wrap; }
  #bc-root .bc-etapa .lin > * { flex: 1 1 160px; }
  #bc-root .bc-etapa .mini { border: 1px solid #cbd5e1; background: #fff; border-radius: 6px; padding: 3px 7px; cursor: pointer; font-size: .8rem; }
  #bc-root .bc-paleta { display: flex; gap: 6px; flex-wrap: wrap; margin: 6px 0 10px; }
  #bc-root .bc-fx { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 8px; position: sticky; top: 8px; }
  #bc-root .bc-fx h5 { margin: 0 0 8px; text-align: center; color: #334155; }
  #bc-root .bc-fx-n { margin: 0 auto; max-width: 250px; padding: 8px 12px; text-align: center; font-size: .8rem; color: #0f172a; border: 2px solid #94a3b8; background: #fff; border-radius: 6px; position: relative; }
  #bc-root .bc-fx-n small { display: block; font-size: .66rem; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: .03em; }
  #bc-root .bc-fx-n .num { position: absolute; left: -10px; top: -10px; background: #0f172a; color: #fff; border-radius: 99px; font-size: .65rem; width: 20px; height: 20px; line-height: 20px; }
  #bc-root .bc-fx-n.inicio, #bc-root .bc-fx-n.fim { border-radius: 999px; border-color: #16a34a; background: #f0fdf4; }
  #bc-root .bc-fx-n.fim { border-color: #475569; background: #f1f5f9; }
  #bc-root .bc-fx-n.campo { border-color: #2563eb; background: #eff6ff; }
  #bc-root .bc-fx-n.passo { border-color: #64748b; }
  #bc-root .bc-fx-n.doc_entrada, #bc-root .bc-fx-n.doc_gerado { border-radius: 4px 4px 45% 45% / 4px 4px 14px 14px; padding-bottom: 14px; border-color: #7c3aed; background: #f5f3ff; }
  #bc-root .bc-fx-n.doc_gerado { border-color: #0891b2; background: #ecfeff; }
  #bc-root .bc-fx-dz { margin: 0 auto; width: 210px; height: 110px; position: relative; }
  #bc-root .bc-fx-dz::before { content: ""; position: absolute; inset: 0; background: #f59e0b; clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%); }
  #bc-root .bc-fx-dz::after { content: ""; position: absolute; inset: 3px 5px; background: #fffbeb; clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%); }
  #bc-root .bc-fx-dz div { position: absolute; inset: 22px 40px; z-index: 1; display: flex; align-items: center; justify-content: center; text-align: center; font-size: .74rem; line-height: 1.15; overflow: hidden; }
  #bc-root .bc-fx-dz .num { position: absolute; left: 50px; top: 8px; z-index: 2; background: #0f172a; color: #fff; border-radius: 99px; font-size: .65rem; width: 20px; height: 20px; line-height: 20px; text-align: center; }
  #bc-root .bc-fx-ramos { display: flex; justify-content: center; gap: 10px; font-size: .74rem; margin: 2px 0; }
  #bc-root .bc-fx-ramos span { background: #fff; border: 1px solid #e2e8f0; border-radius: 99px; padding: 1px 8px; }
  #bc-root .bc-fx-ramos .s { color: #166534; } #bc-root .bc-fx-ramos .nn { color: #b91c1c; }
  #bc-root .bc-fx-seta { text-align: center; color: #94a3b8; line-height: 1; margin: 2px 0; font-size: 1rem; }
  #bc-root .bc-ass-card { display: flex; gap: 12px; justify-content: space-between; align-items: flex-start; }
  #bc-root .bc-ass-card.off { opacity: .55; }
  #bc-root .bc-vazio { color: #64748b; padding: 18px; text-align: center; background: #f8fafc; border-radius: 10px; }`;

  const App = {
    aba: "avaliacoes",
    roteiro: [],
    ori: { itens: [] },
    avaliacoes: [],
    monitor: [],
    ultima: null,
    filtroMon: "todos",
    filtroArea: "todas",
    monPapel: null,
    monExtra: {},
    filtroAv: "detratores",
    editando: null,
    rascunho: null,
    ass: { itens: [] },
    assEd: null,

    raiz() { return document.getElementById("base-conhecimento-root"); },

    async carregar() {
      const tarefas = [this.carregarRoteiro(), this.carregarOri(), this.carregarAvaliacoes(), this.carregarAss()];
      tarefas.push(this.carregarMonitor());
      await Promise.all(tarefas);
    },
    async carregarRoteiro() {
      try {
        const r = await fetch("/api/ia-base");
        const j = await r.json().catch(() => ({}));
        this.roteiro = Array.isArray(j.roteiro) ? j.roteiro : [];
      } catch (e) { this.roteiro = []; }
    },
    async carregarOri() {
      try {
        const snap = await DadosNucleo.lerSetting(CHAVE_ORI);
        this.ori = Object.assign({ itens: [] }, (snap && snap.exists && snap.exists() && snap.data()) || {});
        if (!Array.isArray(this.ori.itens)) this.ori.itens = [];
      } catch (e) { console.warn("[Base de conhecimento]", e); }
    },
    async carregarAss() {
      try {
        const snap = await DadosNucleo.lerSetting(CHAVE_ASS);
        this.ass = Object.assign({ itens: [] }, (snap && snap.exists && snap.exists() && snap.data()) || {});
        if (!Array.isArray(this.ass.itens)) this.ass.itens = [];
      } catch (e) { console.warn("[Base de conhecimento] assuntos", e); }
    },
    async carregarAvaliacoes() {
      try {
        const desde = new Date(Date.now() - 30 * 86400000).toISOString();
        const r = await window.sb.from("cliente_ia_avaliacoes").select("id, nota, comentario, pergunta, resposta, ferramentas, tratado, tratado_por, tratado_em, nota_equipe, criado_em")
          .gte("criado_em", desde).order("criado_em", { ascending: false }).limit(500);
        if (r.error) throw r.error;
        this.avaliacoes = r.data || [];
      } catch (e) { console.warn("[Base de conhecimento] avaliações", e); this.avaliacoes = []; }
    },
    async apiMonitor(corpo) {
      const r = await fetch("/api/conecta-monitor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) { const e = new Error(j.error || ("HTTP " + r.status)); e.status = r.status; throw e; }
      return j;
    },
    async carregarMonitor() {
      try {
        const j = await this.apiMonitor({ acao: "listar", data: hojeIso() });
        this.monitor = j.linhas || [];
        this.ultima = j.ultima || null;
        this.monPapel = j.papel || null;
        this.monExtra = { semVinculo: j.semVinculo || [], usuarios: j.usuarios || [], acesso: j.acesso || { cobranca: [], relacionamento: [] } };
        if (this.monPapel && !this.monPapel.admin && this.monPapel.areas.length === 1) this.filtroArea = this.monPapel.areas[0];
      } catch (e) {
        if (e.status !== 403) console.warn("[Base de conhecimento] monitor", e);
        this.monitor = []; this.monPapel = null;
      }
    },

    tituloSecao(id) { const s = this.roteiro.find((x) => x.id === id); return s ? s.titulo : "Geral"; },

    render() {
      const raiz = this.raiz(); if (!raiz) return;
      if (!document.getElementById("bc-css")) { const st = document.createElement("style"); st.id = "bc-css"; st.textContent = CSS; document.head.appendChild(st); }
      const admin = ehAdmin() || !!this.monPapel;
      if (this.aba === "monitor" && !admin) this.aba = "avaliacoes";
      const det = this.avaliacoes.filter((a) => a.nota <= 3 && !a.tratado).length;
      raiz.innerHTML = `<div id="bc-root">
        <div class="bc-abas">
          <button class="bc-aba${this.aba === "avaliacoes" ? " on" : ""}" data-bcaba="avaliacoes">⭐ Avaliações${det ? ` <span style="color:#dc2626">(${det} detrator${det > 1 ? "es" : ""})</span>` : ""}</button>
          <button class="bc-aba${this.aba === "assuntos" ? " on" : ""}" data-bcaba="assuntos">🧩 Assuntos do chat</button>
          <button class="bc-aba${this.aba === "roteiro" ? " on" : ""}" data-bcaba="roteiro">📘 Roteiro do assistente</button>
          ${admin ? `<button class="bc-aba${this.aba === "monitor" ? " on" : ""}" data-bcaba="monitor">💬 Monitor do Conecta</button>` : ""}
        </div>
        <div id="bc-corpo">${this.aba === "assuntos" ? this.htmlAssuntos() : this.aba === "roteiro" ? this.htmlRoteiro() : this.aba === "monitor" ? this.htmlMonitor() : this.htmlAvaliacoes()}</div>
      </div>`;
      this.ligar();
    },

    htmlAvaliacoes() {
      const L = this.avaliacoes;
      const n = L.length, pos = L.filter((a) => a.nota >= 4).length, detr = L.filter((a) => a.nota <= 3);
      const media = n ? (L.reduce((t, a) => t + a.nota, 0) / n).toFixed(1).replace(".", ",") : "—";
      const lista = this.filtroAv === "detratores" ? detr.slice().sort((a, b) => (a.tratado - b.tratado) || String(b.criado_em).localeCompare(String(a.criado_em))) : L;
      return `<p class="bc-aviso">Notas que os clientes deram às respostas do assistente da Área do cliente nos últimos 30 dias. 1 a 3 estrelas = detrator: veja o que faltou e crie uma orientação para o assistente.</p>
        <div class="bc-kpis">
          <div class="bc-kpi"><b>${media}</b><span>Média (1 a 5)</span></div>
          <div class="bc-kpi"><b>${n ? Math.round(pos / n * 100) + "%" : "—"}</b><span>Positivas (4 e 5 estrelas)</span></div>
          <div class="bc-kpi"><b style="color:#dc2626">${detr.length}</b><span>Detratores (1 a 3)</span></div>
          <div class="bc-kpi"><b>${n}</b><span>Avaliações</span></div>
        </div>
        <div class="bc-filtros">
          <button class="bc-filtro${this.filtroAv === "detratores" ? " on" : ""}" data-bcfav="detratores">Detratores</button>
          <button class="bc-filtro${this.filtroAv === "todas" ? " on" : ""}" data-bcfav="todas">Todas</button>
        </div>
        ${lista.length ? lista.map((a) => this.htmlAval(a)).join("") : `<div class="bc-vazio">${this.filtroAv === "detratores" ? "Nenhum detrator nos últimos 30 dias. 🎉" : "Ainda não há avaliações."}</div>`}`;
    },
    htmlAval(a) {
      const detr = a.nota <= 3;
      return `<div class="bc-card${detr ? " detrator" : ""}${a.tratado ? " tratado" : ""}">
        <div><span class="bc-est">${estrelas(a.nota)}</span> <span class="bc-meta">${esc(dataHora(a.criado_em))}${(a.ferramentas || []).length ? " · usou: " + esc(a.ferramentas.join(", ")) : ""}${a.tratado ? " · ✅ tratado por " + esc(a.tratado_por || "") : ""}</span></div>
        ${a.pergunta ? `<div class="bc-q">Cliente: ${esc(a.pergunta)}</div>` : ""}
        ${a.resposta ? `<div class="bc-r">${esc(a.resposta)}</div>` : ""}
        ${a.comentario ? `<div class="bc-falta">O que faltou: ${esc(a.comentario)}</div>` : detr ? `<div class="bc-meta" style="margin-top:6px">O cliente não escreveu o que faltou.</div>` : ""}
        ${a.nota_equipe ? `<div class="bc-meta" style="margin-top:4px">Nota da equipe: ${esc(a.nota_equipe)}</div>` : ""}
        ${detr ? `<div class="bc-bts"><button class="bc-bt pri" data-bcori="${esc(a.id)}">Criar orientação a partir desta</button>${a.tratado ? "" : `<button class="bc-bt" data-bctrat="${esc(a.id)}">Marcar como tratado</button>`}</div>` : ""}
      </div>`;
    },

    htmlRoteiro() {
      if (!this.roteiro.length) return `<div class="bc-vazio">Não foi possível carregar o roteiro do assistente. Recarregue a página.</div>`;
      const itens = this.ori.itens || [];
      const form = (secao, item) => `<div class="bc-form" data-bcform="${esc(secao)}">
          <select data-bcftipo>${Object.entries(TIPOS).map(([k, v]) => `<option value="${k}"${item && item.tipo === k ? " selected" : ""}>${v}</option>`).join("")}</select>
          <textarea rows="3" maxlength="600" data-bcftxt placeholder="Ex.: Quando o cliente perguntar X, explique Y.">${esc(item ? item.texto : (this.rascunho && this.rascunho.secao === secao ? this.rascunho.texto : ""))}</textarea>
          <div class="bc-bts"><button class="bc-bt pri" data-bcsalvar="${esc(secao)}"${item ? ` data-bcid="${esc(item.id)}"` : ""}>Salvar</button><button class="bc-bt" data-bccancelar>Cancelar</button></div>
        </div>`;
      const secoes = this.roteiro.concat([{ id: "geral", titulo: "Geral (vale para qualquer assunto)", texto: "" }]);
      return `<p class="bc-aviso">Este é o roteiro que o assistente segue para falar com o cliente. Deixe dicas, orientações e correções em cada assunto: o assistente passa a seguir as ativas em até 5 minutos. Elas nunca liberam inventar valores, prometer descontos ou pedir documentos pelo chat.</p>
        ${secoes.map((s) => {
          const minhas = itens.filter((x) => (x.secao || "geral") === s.id);
          const abrindo = this.editando && this.editando.secao === s.id;
          return `<div class="bc-card bc-sec" id="bc-sec-${esc(s.id)}">
            <h4>${esc(s.titulo)}</h4>
            ${s.texto ? `<div class="bc-texto">${esc(s.texto)}</div>` : ""}
            ${minhas.map((x) => this.editando && this.editando.id === x.id ? form(s.id, x) : `<div class="bc-ori${x.ativo === false ? " off" : ""}">
              <div><span class="bc-tag ${esc(x.tipo)}">${esc(TIPOS[x.tipo] || "Orientação")}</span>${esc(x.texto)}<div class="bc-meta">${esc(x.por || "")} · ${esc(dataHora(x.em))}${x.ativo === false ? " · desativada" : ""}</div></div>
              <div class="bc-bts" style="margin:0"><button class="bc-bt" data-bceditar="${esc(x.id)}">Editar</button><button class="bc-bt" data-bcativo="${esc(x.id)}">${x.ativo === false ? "Ativar" : "Desativar"}</button><button class="bc-bt rem" data-bcremover="${esc(x.id)}">Remover</button></div>
            </div>`).join("")}
            ${abrindo && !this.editando.id ? form(s.id, null) : `<div class="bc-bts"><button class="bc-bt" data-bcnova="${esc(s.id)}">+ Adicionar dica, orientação ou correção</button></div>`}
          </div>`;
        }).join("")}`;
    },

    // ---------- Assuntos do chat ----------
    htmlFluxo(etapas) {
      const L = (etapas || []).filter((e) => ETAPAS[e.tipo]);
      if (!L.length) return `<div class="bc-meta" style="text-align:center">Adicione etapas para desenhar o fluxo.</div>`;
      const num = {}; L.forEach((e, i) => { num[e.id] = i + 1; });
      const destino = (e, k, i) => num[e[k]] ? "etapa " + num[e[k]] : (i + 2 <= L.length ? "etapa " + (i + 2) : "fim");
      return L.map((e, i) => {
        const t = esc(e.texto || "") || `<span class="bc-meta">(sem texto)</span>`;
        const no = e.tipo === "decisao"
          ? `<div class="bc-fx-dz"><span class="num">${i + 1}</span><div>${t}</div></div><div class="bc-fx-ramos"><span class="s">Sim → ${destino(e, "sim", i)}</span><span class="nn">Não → ${destino(e, "nao", i)}</span></div>`
          : `<div class="bc-fx-n ${e.tipo}"><span class="num">${i + 1}</span><small>${ETAPAS[e.tipo].ic} ${esc(ETAPAS[e.tipo].nome)}</small>${t}</div>`;
        return no + (i < L.length - 1 && e.tipo !== "fim" ? `<div class="bc-fx-seta">↓</div>` : i < L.length - 1 ? `<div class="bc-fx-seta" style="height:10px"></div>` : "");
      }).join("");
    },
    htmlAssuntos() {
      if (this.assEd) return this.htmlAssEditor();
      const L = this.ass.itens || [];
      return `<p class="bc-aviso">Cada assunto ativo vira um botão no chat da Área do cliente. Escreva o contexto como se estivesse treinando uma pessoa nova e desenhe um fluxo simples: o assistente segue o fluxo, uma etapa por vez, em até 5 minutos depois de salvar.</p>
        <div class="bc-bts" style="margin:0 0 10px"><button class="bc-bt pri" data-bcassnovo>+ Novo assunto</button></div>
        ${L.length ? L.map((a) => `<div class="bc-card bc-ass-card${a.ativo === false ? " off" : ""}">
          <div style="min-width:0"><b style="font-size:1rem">${esc((a.icone ? a.icone + " " : "") + a.titulo)}</b>
            <div class="bc-meta">${(a.etapas || []).length} etapa(s) · ${esc(a.por || "")} · ${esc(dataHora(a.em))}${a.ativo === false ? " · desativado (não aparece no chat)" : " · aparece no chat"}</div>
            <div class="bc-texto" style="margin-top:6px;max-height:4.6em;overflow:hidden">${esc(a.contexto || "")}</div></div>
          <div class="bc-bts" style="margin:0;flex-shrink:0"><button class="bc-bt" data-bcasseditar="${esc(a.id)}">Editar</button><button class="bc-bt" data-bcassativo="${esc(a.id)}">${a.ativo === false ? "Ativar" : "Desativar"}</button><button class="bc-bt rem" data-bcassremover="${esc(a.id)}">Remover</button></div>
        </div>`).join("") : `<div class="bc-vazio">Nenhum assunto ainda. Crie o primeiro: ele aparece como botão no chat do cliente.</div>`}`;
    },
    htmlAssEditor() {
      const a = this.assEd, L = a.etapas;
      const opcoes = (e, k) => `<option value="">Próxima etapa</option>` + L.map((x, j) => x.id === e.id ? "" : `<option value="${esc(x.id)}"${e[k] === x.id ? " selected" : ""}>${j + 1}. ${esc(ETAPAS[x.tipo].nome)}${x.texto ? ": " + esc(String(x.texto).slice(0, 30)) : ""}</option>`).join("");
      return `<div class="bc-ass-grid">
        <div>
          <div class="bc-card">
            <div style="display:grid;grid-template-columns:90px 1fr;gap:10px">
              <label class="bc-campo">Ícone<input data-bcassf="icone" maxlength="4" value="${esc(a.icone || "")}" placeholder="📄"></label>
              <label class="bc-campo">Nome do assunto (o botão no chat)<input data-bcassf="titulo" maxlength="60" value="${esc(a.titulo || "")}" placeholder="Ex.: Certidão negativa de débitos"></label>
            </div>
            <label class="bc-campo">Contexto: explique como se estivesse treinando uma pessoa nova<textarea data-bcassf="contexto" rows="7" maxlength="3000" placeholder="O que é este assunto, quando o cliente pede, regras, prazos, o que pode e o que não pode prometer, para onde encaminhar...">${esc(a.contexto || "")}</textarea></label>
          </div>
          <div class="bc-card">
            <h4 style="margin:0 0 4px;color:#14532d">Fluxo (etapas)</h4>
            <div class="bc-meta">Simples: comece no Início, termine no Fim. Na Decisão, escolha para onde vai o Sim e o Não.</div>
            <div class="bc-paleta">${Object.entries(ETAPAS).map(([k, v]) => `<button class="bc-bt" data-bcassadd="${k}">${v.ic} ${esc(v.nome)}</button>`).join("")}</div>
            ${L.map((e, i) => `<div class="bc-etapa" data-bcetapa="${esc(e.id)}">
              <span class="n">${i + 1}</span>
              <div style="display:grid;gap:6px">
                <div class="lin"><select data-bcetf="tipo">${Object.entries(ETAPAS).map(([k, v]) => `<option value="${k}"${e.tipo === k ? " selected" : ""}>${v.ic} ${esc(v.nome)}</option>`).join("")}</select></div>
                <input data-bcetf="texto" maxlength="300" value="${esc(e.texto || "")}" placeholder="${esc(ETAPAS[e.tipo].dica)}">
                ${e.tipo === "decisao" ? `<div class="lin"><label class="bc-meta">Se SIM, vai para<select data-bcetf="sim">${opcoes(e, "sim")}</select></label><label class="bc-meta">Se NÃO, vai para<select data-bcetf="nao">${opcoes(e, "nao")}</select></label></div>` : ""}
              </div>
              <div style="display:grid;gap:4px"><button class="mini" data-bcetmov="-1" title="Subir"${i === 0 ? " disabled" : ""}>↑</button><button class="mini" data-bcetmov="1" title="Descer"${i === L.length - 1 ? " disabled" : ""}>↓</button><button class="mini" data-bcetrem title="Remover" style="color:#b91c1c">✕</button></div>
            </div>`).join("")}
          </div>
          <div class="bc-bts"><button class="bc-bt pri" data-bcasssalvar>Salvar assunto</button><button class="bc-bt" data-bcasscancelar>Cancelar</button>
            <label class="bc-meta" style="display:flex;gap:6px;align-items:center;margin-left:auto"><input type="checkbox" data-bcassf="ativo"${a.ativo === false ? "" : " checked"}> Ativo (aparece no chat)</label></div>
        </div>
        <div class="bc-fx"><h5>Desenho do fluxo</h5><div id="bc-fx-desenho">${this.htmlFluxo(L)}</div></div>
      </div>`;
    },
    redesenharFluxo() { const d = document.getElementById("bc-fx-desenho"); if (d && this.assEd) d.innerHTML = this.htmlFluxo(this.assEd.etapas); },
    ligarAssuntos(r) {
      const on = (sel, fn) => r.querySelectorAll(sel).forEach((b) => { b.onclick = (e) => { e.preventDefault(); fn(b); }; });
      on("[data-bcassnovo]", () => {
        this.assEd = { id: "", titulo: "", icone: "", contexto: "", ativo: true, etapas: [{ id: novoId("e"), tipo: "inicio", texto: "" }, { id: novoId("e"), tipo: "fim", texto: "" }] };
        this.render();
      });
      on("[data-bcasseditar]", (b) => { const a = (this.ass.itens || []).find((x) => x.id === b.getAttribute("data-bcasseditar")); if (a) { this.assEd = JSON.parse(JSON.stringify(a)); if (!Array.isArray(this.assEd.etapas)) this.assEd.etapas = []; this.render(); } });
      on("[data-bcassativo]", (b) => this.alterarAss(b.getAttribute("data-bcassativo"), (x) => { x.ativo = x.ativo === false; }));
      on("[data-bcassremover]", (b) => { if (confirm("Remover este assunto? Ele sai do chat do cliente.")) this.alterarAss(b.getAttribute("data-bcassremover"), null); });
      if (!this.assEd) return;
      const a = this.assEd;
      r.querySelectorAll("[data-bcassf]").forEach((el) => {
        const k = el.getAttribute("data-bcassf");
        el.oninput = el.onchange = () => { a[k] = el.type === "checkbox" ? el.checked : el.value; };
      });
      const etapaDe = (el) => { const box = el.closest("[data-bcetapa]"); return box ? a.etapas.find((x) => x.id === box.getAttribute("data-bcetapa")) : null; };
      r.querySelectorAll("[data-bcetf]").forEach((el) => {
        const k = el.getAttribute("data-bcetf");
        if (k === "texto") el.oninput = () => { const e = etapaDe(el); if (e) { e.texto = el.value; this.redesenharFluxo(); } };
        else el.onchange = () => { const e = etapaDe(el); if (!e) return; e[k] = el.value; if (k === "tipo" && e.tipo !== "decisao") { delete e.sim; delete e.nao; } k === "tipo" ? this.render() : this.redesenharFluxo(); };
      });
      on("[data-bcassadd]", (b) => {
        if (a.etapas.length >= 30) return toast("Use no máximo 30 etapas: o fluxo precisa ser simples.", "warning");
        const tipo = b.getAttribute("data-bcassadd"), nova = { id: novoId("e"), tipo, texto: "" };
        // Entra antes do Fim, se o último for o Fim (e o novo não for outro Fim).
        const ult = a.etapas[a.etapas.length - 1];
        if (ult && ult.tipo === "fim" && tipo !== "fim") a.etapas.splice(a.etapas.length - 1, 0, nova); else a.etapas.push(nova);
        this.render();
        setTimeout(() => { const i = document.querySelector(`[data-bcetapa="${nova.id}"] [data-bcetf="texto"]`); if (i) i.focus(); }, 30);
      });
      on("[data-bcetmov]", (b) => { const e = etapaDe(b), i = a.etapas.indexOf(e), j = i + Number(b.getAttribute("data-bcetmov")); if (i < 0 || j < 0 || j >= a.etapas.length) return; [a.etapas[i], a.etapas[j]] = [a.etapas[j], a.etapas[i]]; this.render(); });
      on("[data-bcetrem]", (b) => { const e = etapaDe(b); if (!e) return; a.etapas = a.etapas.filter((x) => x !== e); a.etapas.forEach((x) => { if (x.sim === e.id) delete x.sim; if (x.nao === e.id) delete x.nao; }); this.render(); });
      on("[data-bcasscancelar]", () => { this.assEd = null; this.render(); });
      on("[data-bcasssalvar]", (b) => this.salvarAss(b));
    },
    async gravarAss(itens) {
      const novo = { itens, por: usuario(), em: new Date().toISOString() };
      await DadosNucleo.gravarSetting(CHAVE_ASS, novo);
      this.ass = novo;
    },
    async salvarAss(b) {
      const a = this.assEd;
      a.titulo = String(a.titulo || "").trim(); a.icone = String(a.icone || "").trim(); a.contexto = String(a.contexto || "").trim();
      a.etapas = a.etapas.map((e) => Object.assign({}, e, { texto: String(e.texto || "").trim() }));
      if (a.titulo.length < 3) return toast("Dê um nome ao assunto (é o botão que aparece no chat).", "warning");
      if (a.contexto.length < 20) return toast("Escreva o contexto: explique o assunto como se treinasse uma pessoa nova.", "warning");
      if (a.etapas.some((e) => e.tipo !== "inicio" && e.tipo !== "fim" && !e.texto)) return toast("Escreva o texto de cada etapa (ou remova as vazias).", "warning");
      const outros = (this.ass.itens || []).filter((x) => x.id !== a.id);
      if (outros.some((x) => String(x.titulo || "").trim().toLowerCase() === a.titulo.toLowerCase())) return toast("Já existe um assunto com esse nome.", "warning");
      if (!a.id && outros.length >= 20) return toast("Use no máximo 20 assuntos.", "warning");
      const item = Object.assign({}, a, { id: a.id || novoId("a"), por: usuario(), em: new Date().toISOString(), ordem: a.ordem != null ? a.ordem : outros.length });
      const itens = a.id ? (this.ass.itens || []).map((x) => (x.id === a.id ? item : x)) : outros.concat(item);
      b.disabled = true;
      try { await this.gravarAss(itens); this.assEd = null; this.render(); toast("Assunto salvo. Aparece no chat e o assistente segue em até 5 minutos."); }
      catch (e) { b.disabled = false; toast("Não foi possível salvar: " + (e.message || e), "error"); }
    },
    async alterarAss(id, fn) {
      let itens = (this.ass.itens || []).map((x) => Object.assign({}, x));
      if (fn) { const x = itens.find((i) => i.id === id); if (!x) return; fn(x); x.por = usuario(); x.em = new Date().toISOString(); }
      else itens = itens.filter((i) => i.id !== id);
      try { await this.gravarAss(itens); this.render(); } catch (e) { toast("Não foi possível salvar: " + (e.message || e), "error"); }
    },

    htmlMonitor() {
      const papel = this.monPapel || { admin: ehAdmin(), areas: [] };
      const AREA = { cobranca: "Cobrança", relacionamento: "Relacionamento", outros: "Outras áreas", sem_area: "Sem área" };
      const areaDe = (x) => x.area || "sem_area";
      const TODAS = this.monitor;
      const L = this.filtroArea === "todas" ? TODAS : TODAS.filter((x) => areaDe(x) === this.filtroArea);
      const semAt = (x) => x.atendimento === "sem_atendimento";
      const irritado = (x) => (x.irritacao || 0) >= 2 || x.sentimento === "irritado";
      const sem = L.filter((x) => (x.sem_resposta || semAt(x)) && !x.tratado), irr = L.filter((x) => irritado(x) && !x.tratado);
      const crit = L.filter((x) => x.auditoria === "critico" && !x.tratado), cont = L.filter((x) => x.sentimento === "contente");
      const F = { sem, irritados: irr, criticos: crit, contentes: cont, notacli: L.filter((x) => x.nota_cliente != null) };
      const peso = (x) => (x.auditoria === "critico" ? 2 : 0) + (semAt(x) ? 1 : 0);
      const lista = (F[this.filtroMon] || L).slice().sort((a, b) =>
        (a.tratado - b.tratado) || (b.irritacao - a.irritacao) || (peso(b) - peso(a)) || (b.sem_resposta - a.sem_resposta) || String(b.ultima_msg_em).localeCompare(String(a.ultima_msg_em)));
      const SENT = { contente: "😊 Contente", neutro: "😐 Neutro", insatisfeito: "😕 Insatisfeito", irritado: "😠 Irritado" };
      const AUD = { saudavel: ["✅ Atendimento saudável", "#15803d"], atencao: ["⚠️ Atenção no atendimento", "#b45309"], critico: ["🚨 Atendimento crítico", "#b91c1c"] };
      const CAT = { financeiro: "Financeiro", boleto: "Boleto", quitacao: "Quitação", contrato: "Contrato", obra: "Obra", escritura: "Escritura", distrato: "Distrato", juridico: "Jurídico", venda: "Venda", outros: "Outros" };
      const u = this.ultima;
      const NIVEL = ["Calmo", "Incomodado", "Irritado", "Muito irritado"];
      const espera = (m) => m >= 60 ? Math.floor(m / 60) + "h" + String(m % 60).padStart(2, "0") : m + " min";
      const num = (v) => v == null ? "—" : Number(v).toFixed(1).replace(".", ",");
      // Nota do cliente em 0 a 10 (escala 1 a 5 vira x2) para a média.
      const nc10 = (x) => x.nota_cliente == null ? null : Number(x.nota_cliente) * ((x.nota_cliente_escala || 5) === 5 ? 2 : 1);
      const media = (arr, f) => { const v = arr.map(f).filter((n) => n != null && Number.isFinite(Number(n))).map(Number); return v.length ? v.reduce((t, n) => t + n, 0) / v.length : null; };
      const corNota = (n) => n == null ? "#64748b" : n >= 7 ? "#15803d" : n >= 5 ? "#b45309" : "#b91c1c";
      const areasVis = papel.admin ? ["cobranca", "relacionamento", "sem_area", "outros"].filter((a) => a !== "outros" || TODAS.some((x) => areaDe(x) === a)) : papel.areas;
      const tabela = (titulo, grupos) => grupos.length ? `<div class="bc-card"><b>${titulo}</b><div style="overflow:auto"><table class="bc-tab"><thead><tr><th></th><th>Conversas</th><th>Sem resposta</th><th>Irritados</th><th>Críticos</th><th>Nota do atendimento (IA)</th><th>Nota do cliente</th></tr></thead><tbody>
          ${grupos.map(([nome, g]) => { const nIa = media(g, (x) => x.nota_atendimento), nCli = media(g, nc10); return `<tr><td>${nome}</td><td>${g.length}</td><td>${g.filter((x) => x.sem_resposta || semAt(x)).length}</td><td>${g.filter(irritado).length}</td><td>${g.filter((x) => x.auditoria === "critico").length}</td><td style="color:${corNota(nIa)};font-weight:700">${num(nIa)}</td><td style="color:${corNota(nCli)};font-weight:700">${num(nCli)}${nCli != null ? ` <span class="bc-meta">(${g.filter((x) => x.nota_cliente != null).length})</span>` : ""}</td></tr>`; }).join("")}
        </tbody></table></div></div>` : "";
      const porArea = papel.admin && this.filtroArea === "todas" ? areasVis.map((a) => [AREA[a], TODAS.filter((x) => areaDe(x) === a)]).filter(([, g]) => g.length) : [];
      const atend = {}; L.forEach((x) => { const k = x.responsavel || "(sem atendente)"; (atend[k] = atend[k] || []).push(x); });
      const porAtend = Object.keys(atend).sort((a, b) => atend[b].length - atend[a].length).map((k) => [esc(k) + (atend[k][0].area && this.filtroArea === "todas" ? ` <span class="bc-meta">${AREA[areaDe(atend[k][0])]}</span>` : ""), atend[k]]);
      const ex = this.monExtra || {};
      const nIaGeral = media(L, (x) => x.nota_atendimento), nCliGeral = media(L, nc10);
      return `<p class="bc-aviso">Conversas de hoje no Dommus Conecta, lidas pela IA (Claude) a cada 2 horas no horário comercial (8h às 18h, segunda a sábado). Sem resposta = a última mensagem é do cliente há mais de 30 minutos; sem atendimento = a empresa ainda não respondeu nada na conversa. A auditoria e a nota do atendimento (0 a 10) avaliam a equipe (pergunta ignorada, informação financeira duvidosa, resposta mecânica, demora), separadas do humor do cliente. A nota do cliente vem da pesquisa de satisfação do Conecta, quando o cliente responde. A área vem do perfil do atendente no cadastro do Integra. ${papel.admin ? "Você vê todas as áreas." : "Você vê a área: " + papel.areas.map((a) => AREA[a]).join(" e ") + "."}
          ${u ? `<br>Última rodada: <b>${esc(dataHora(u.em))}</b> · ${u.conversas || 0} conversas, ${u.analisadas || 0} lidas pela IA${papel.admin && u.custo_usd ? " · custo US$ " + Number(u.custo_usd).toFixed(3) : ""}${u.erros ? " · " + u.erros + " erro(s)" : ""}` : "<br>Ainda não rodou hoje."}</p>
        ${areasVis.length > 1 ? `<div class="bc-filtros">${["todas"].concat(areasVis).map((a) => `<button class="bc-filtro${this.filtroArea === a ? " on" : ""}" data-bcfarea="${a}">${a === "todas" ? "Todas as áreas" : AREA[a]} <span class="bc-meta">(${a === "todas" ? TODAS.length : TODAS.filter((x) => areaDe(x) === a).length})</span></button>`).join("")}</div>` : ""}
        <div class="bc-kpis">
          <div class="bc-kpi"><b>${L.length}</b><span>Conversas hoje</span></div>
          <div class="bc-kpi"><b style="color:#dc2626">${sem.length}</b><span>Sem resposta</span></div>
          <div class="bc-kpi"><b style="color:#ea580c">${irr.length}</b><span>Irritados</span></div>
          <div class="bc-kpi"><b style="color:#b91c1c">${crit.length}</b><span>Atendimento crítico</span></div>
          <div class="bc-kpi"><b style="color:#15803d">${cont.length}</b><span>Contentes</span></div>
          <div class="bc-kpi"><b style="color:${corNota(nIaGeral)}">${num(nIaGeral)}</b><span>Nota do atendimento (IA)</span></div>
          <div class="bc-kpi"><b style="color:${corNota(nCliGeral)}">${num(nCliGeral)}</b><span>Nota do cliente (0 a 10)</span></div>
        </div>
        ${tabela("Por área", porArea)}
        ${tabela("Por atendente", porAtend)}
        ${papel.admin && (ex.semVinculo || []).length ? `<div class="bc-card"><b>Atendentes do Conecta sem cadastro ligado</b><div class="bc-meta" style="margin:4px 0 8px">Escolha o usuário do Integra de cada atendente: a área sai do perfil dele (cobrança ou relacionamento). Também vale para os envios do Integra pelo Conecta em nome do operador.</div>
          ${ex.semVinculo.map((v, i) => `<div style="display:flex;gap:8px;align-items:center;margin-bottom:6px;flex-wrap:wrap"><span style="min-width:200px">${esc(v.nome)} <span class="bc-meta">(${v.conversas})</span></span>
            <select data-bcvinc-sel="${i}"><option value="">— usuário do Integra —</option>${(ex.usuarios || []).map((x) => `<option value="${esc(x.email)}">${esc(x.nome)} · ${AREA[x.area]}</option>`).join("")}</select>
            <button class="bc-bt" data-bcvinc="${i}">Ligar</button></div>`).join("")}</div>` : ""}
        ${papel.admin ? `<details class="bc-card"><summary><b>Supervisores que veem o monitor</b> <span class="bc-meta">(além do perfil Supervisor/Gerente/Coordenador da área)</span></summary>
          <div class="bc-meta" style="margin:6px 0">E-mails separados por vírgula. Cada um vê só a sua área. A pessoa também precisa ter acesso à tela Base de conhecimento no perfil.</div>
          <label class="bc-meta">Cobrança</label><input class="bc-in" data-bcac="cobranca" value="${esc(((ex.acesso || {}).cobranca || []).join(", "))}" style="width:100%;margin-bottom:6px;box-sizing:border-box;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px">
          <label class="bc-meta">Relacionamento</label><input class="bc-in" data-bcac="relacionamento" value="${esc(((ex.acesso || {}).relacionamento || []).join(", "))}" style="width:100%;margin-bottom:6px;box-sizing:border-box;padding:6px 8px;border:1px solid #cbd5e1;border-radius:8px">
          <button class="bc-bt pri" data-bcacsalvar>Salvar</button>
          ${u && (u.camposAtendimento || []).length ? `<div class="bc-meta" style="margin-top:10px">Campos que o Dommus devolve no atendimento (para achar a pesquisa de satisfação): ${esc(u.camposAtendimento.join(", "))}</div>` : ""}
        </details>` : ""}
        <div class="bc-filtros">
          <button class="bc-filtro${this.filtroMon === "todos" ? " on" : ""}" data-bcfmon="todos">Todas</button>
          <button class="bc-filtro${this.filtroMon === "sem" ? " on" : ""}" data-bcfmon="sem">🔴 Sem resposta</button>
          <button class="bc-filtro${this.filtroMon === "irritados" ? " on" : ""}" data-bcfmon="irritados">😠 Irritados</button>
          <button class="bc-filtro${this.filtroMon === "criticos" ? " on" : ""}" data-bcfmon="criticos">🚨 Atendimento crítico</button>
          <button class="bc-filtro${this.filtroMon === "contentes" ? " on" : ""}" data-bcfmon="contentes">😊 Contentes</button>
          <button class="bc-filtro${this.filtroMon === "notacli" ? " on" : ""}" data-bcfmon="notacli">⭐ Com nota do cliente</button>
          ${papel.admin ? `<button class="bc-bt pri" data-bcrodar style="margin-left:auto">Rodar agora</button>` : ""}
        </div>
        ${lista.length ? lista.map((x) => `<div class="bc-card bc-n${x.irritacao || 0}${x.tratado ? " tratado" : ""}">
          <div><b>${esc(x.contato || "Contato")}</b> <span class="bc-meta">${esc(x.telefone || "")}${x.responsavel ? " · com " + esc(x.responsavel) : ""} · ${AREA[areaDe(x)]}${x.situacao ? " · " + esc(x.situacao) : ""} · última mensagem ${esc(dataHora(x.ultima_msg_em))} (${x.ultima_direcao === "cliente" ? "cliente" : "empresa"})</span></div>
          <div style="margin-top:4px">${semAt(x) ? `<span class="bc-semresp">⚪ Sem atendimento${x.minutos_sem_resposta ? " há " + espera(x.minutos_sem_resposta) : ""}</span> · ` : x.sem_resposta ? `<span class="bc-semresp">🔴 Sem resposta há ${espera(x.minutos_sem_resposta || 0)}</span> · ` : x.atendimento === "encerrado" ? "🏁 Encerrado · " : ""}<b>${x.sentimento ? SENT[x.sentimento] || esc(x.sentimento) : NIVEL[x.irritacao || 0]}</b>${x.motivo ? ": " + esc(x.motivo) : ""}</div>
          ${x.prova ? `<div class="bc-meta" style="margin-top:4px;font-style:italic">“${esc(x.prova)}”</div>` : ""}
          ${x.auditoria && AUD[x.auditoria] ? `<div style="margin-top:4px;font-size:.84rem;color:${AUD[x.auditoria][1]}">${AUD[x.auditoria][0]}${x.nota_atendimento != null ? ` · <b>nota ${x.nota_atendimento}/10</b>` : ""}${x.auditoria_motivo ? ": " + esc(x.auditoria_motivo) : ""}</div>` : ""}
          ${x.nota_cliente != null ? `<div style="margin-top:4px;font-size:.84rem">⭐ Nota do cliente: <b style="color:${corNota(nc10(x))}">${num(x.nota_cliente).replace(",0", "")}/${x.nota_cliente_escala || 5}</b>${x.nota_cliente_origem === "ia" ? ` <span class="bc-meta">(lida pela IA na conversa)</span>` : ""}</div>` : ""}
          ${x.resumo ? `<div class="bc-meta" style="margin-top:4px">${x.categoria ? "<b>" + esc(CAT[x.categoria] || x.categoria) + "</b> · " : ""}Assunto: ${esc(x.resumo)}</div>` : ""}
          ${x.sugestao ? `<div style="margin-top:4px;font-size:.86rem">👉 ${esc(x.sugestao)}</div>` : ""}
          ${x.respondido_em ? `<div class="bc-meta" style="margin-top:4px">💬 Respondido pelo monitor em ${esc(dataHora(x.respondido_em))} por ${esc(x.respondido_por || "")}</div>` : ""}
          <div class="bc-bts">${!x.tratado && x.ultima_direcao === "cliente" && x.atendimento !== "encerrado" ? `<button class="bc-bt pri" data-bcrasc="${esc(x.id)}">✍️ Rascunho da IA</button>` : ""}${x.tratado ? `<span class="bc-meta">✅ tratado por ${esc(x.tratado_por || "")}</span>` : `<button class="bc-bt" data-bcmtrat="${esc(x.id)}">Marcar tratado</button>`}</div>
        </div>`).join("") : `<div class="bc-vazio">${L.length ? "Nada neste filtro. 🎉" : "Nenhuma conversa analisada hoje ainda." + (papel.admin ? " Toque em Rodar agora." : "")}</div>`}`;
    },

    ligar() {
      const r = this.raiz(); if (!r) return;
      const on = (sel, fn) => r.querySelectorAll(sel).forEach((b) => { b.onclick = (e) => { e.preventDefault(); fn(b); }; });
      on("[data-bcaba]", (b) => { this.aba = b.getAttribute("data-bcaba"); this.editando = null; this.assEd = null; this.render(); });
      if (this.aba === "assuntos") this.ligarAssuntos(r);
      on("[data-bcfav]", (b) => { this.filtroAv = b.getAttribute("data-bcfav"); this.render(); });
      on("[data-bcfmon]", (b) => { this.filtroMon = b.getAttribute("data-bcfmon"); this.render(); });
      on("[data-bcnova]", (b) => { this.editando = { secao: b.getAttribute("data-bcnova") }; this.render(); this.focar(); });
      on("[data-bceditar]", (b) => { const x = this.ori.itens.find((i) => i.id === b.getAttribute("data-bceditar")); if (x) { this.editando = { secao: x.secao || "geral", id: x.id }; this.render(); this.focar(); } });
      on("[data-bccancelar]", () => { this.editando = null; this.rascunho = null; this.render(); });
      on("[data-bcsalvar]", (b) => this.salvarOri(b));
      on("[data-bcativo]", (b) => this.alterarOri(b.getAttribute("data-bcativo"), (x) => { x.ativo = x.ativo === false; }));
      on("[data-bcremover]", (b) => { if (confirm("Remover esta orientação?")) this.alterarOri(b.getAttribute("data-bcremover"), null); });
      on("[data-bcori]", (b) => this.orientacaoDaAvaliacao(b.getAttribute("data-bcori")));
      on("[data-bctrat]", (b) => this.tratarAvaliacao(b.getAttribute("data-bctrat")));
      on("[data-bcmtrat]", (b) => this.tratarMonitor(b.getAttribute("data-bcmtrat")));
      on("[data-bcrodar]", (b) => this.rodarMonitor(b));
      on("[data-bcfarea]", (b) => { this.filtroArea = b.getAttribute("data-bcfarea"); this.render(); });
      on("[data-bcrasc]", (b) => this.rascunhoMonitor(b));
      on("[data-bcvinc]", (b) => this.vincularAtendente(b));
      on("[data-bcacsalvar]", (b) => this.salvarAcessoMonitor(b));
    },
    focar() { setTimeout(() => { const t = document.querySelector("#bc-root [data-bcftxt]"); if (t) { t.focus(); t.scrollIntoView({ block: "center", behavior: "smooth" }); } }, 50); },

    async gravarOri(itens) {
      const novo = { itens, por: usuario(), em: new Date().toISOString() };
      await DadosNucleo.gravarSetting(CHAVE_ORI, novo);
      this.ori = novo;
    },
    async salvarOri(b) {
      const caixa = b.closest("[data-bcform]");
      const secao = caixa.getAttribute("data-bcform");
      const texto = caixa.querySelector("[data-bcftxt]").value.trim();
      const tipo = caixa.querySelector("[data-bcftipo]").value;
      if (texto.length < 5) return toast("Escreva a orientação (pelo menos 5 letras).", "warning");
      const id = b.getAttribute("data-bcid");
      const itens = (this.ori.itens || []).map((x) => Object.assign({}, x));
      if (id) { const x = itens.find((i) => i.id === id); if (x) Object.assign(x, { texto, tipo, por: usuario(), em: new Date().toISOString() }); }
      else itens.push({ id: "o" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), secao, tipo, texto, ativo: true, por: usuario(), em: new Date().toISOString(), avaliacao: this.rascunho && this.rascunho.avaliacao || null });
      b.disabled = true;
      try {
        await this.gravarOri(itens);
        const av = this.rascunho && this.rascunho.avaliacao;
        this.editando = null; this.rascunho = null;
        if (av) await this.tratarAvaliacao(av, "Virou orientação: " + texto.slice(0, 120), true);
        this.render(); toast("Orientação salva. O assistente passa a seguir em até 5 minutos.");
      } catch (e) { b.disabled = false; toast("Não foi possível salvar: " + (e.message || e), "error"); }
    },
    async alterarOri(id, fn) {
      let itens = (this.ori.itens || []).map((x) => Object.assign({}, x));
      if (fn) { const x = itens.find((i) => i.id === id); if (!x) return; fn(x); x.por = usuario(); x.em = new Date().toISOString(); }
      else itens = itens.filter((i) => i.id !== id);
      try { await this.gravarOri(itens); this.render(); } catch (e) { toast("Não foi possível salvar: " + (e.message || e), "error"); }
    },
    orientacaoDaAvaliacao(id) {
      const a = this.avaliacoes.find((x) => x.id === id); if (!a) return;
      // Seção sugerida pela ferramenta usada na resposta (boleto, extrato, quitação...).
      const mapa = { boleto: "boleto", boletos_vencidos: "boleto", extrato: "extrato", antecipar: "quitacao", vencimento: "vencimento", cessao: "cessao", atendimento: "atendimento", canais: "atendimento" };
      const f = (a.ferramentas || []).map((t) => mapa[t]).find(Boolean);
      const secao = f && this.roteiro.some((s) => s.id === f) ? f : "geral";
      this.rascunho = { secao, avaliacao: id, texto: (a.pergunta ? "Quando o cliente perguntar \"" + a.pergunta.slice(0, 120) + "\", " : "") + (a.comentario ? "lembre de: " + a.comentario.slice(0, 200) : "") };
      this.aba = "roteiro"; this.editando = { secao };
      this.render();
      setTimeout(() => { const s = document.getElementById("bc-sec-" + secao); if (s) s.scrollIntoView({ block: "start", behavior: "smooth" }); this.focar(); }, 60);
    },
    async tratarAvaliacao(id, nota, silencioso) {
      try {
        const campos = { tratado: true, tratado_por: usuario(), tratado_em: new Date().toISOString() };
        if (nota) campos.nota_equipe = nota;
        const r = await window.sb.from("cliente_ia_avaliacoes").update(campos).eq("id", id);
        if (r.error) throw r.error;
        const a = this.avaliacoes.find((x) => x.id === id); if (a) Object.assign(a, campos);
        if (!silencioso) this.render();
      } catch (e) { toast("Não foi possível marcar: " + (e.message || e), "error"); }
    },
    async tratarMonitor(id) {
      try {
        const j = await this.apiMonitor({ acao: "tratar", id });
        const x = this.monitor.find((m) => m.id === id); if (x) Object.assign(x, j.campos || { tratado: true });
        this.render();
      } catch (e) { toast("Não foi possível marcar: " + (e.message || e), "error"); }
    },
    // Rascunho da IA: o operador revisa, troca os [CONFERIR: …] e envia pelo Conecta. Nada sai sem o clique.
    async rascunhoMonitor(b) {
      const id = b.getAttribute("data-bcrasc"), x = this.monitor.find((m) => m.id === id); if (!x) return;
      b.disabled = true; const txt0 = b.textContent; b.textContent = "Escrevendo…";
      let j;
      try { j = await this.apiMonitor({ acao: "rascunho", id }); }
      catch (e) { b.disabled = false; b.textContent = txt0; return toast("Não foi possível escrever o rascunho: " + (e.message || e), "error"); }
      b.disabled = false; b.textContent = txt0;
      const fundo = document.createElement("div");
      fundo.id = "bc-rasc";
      fundo.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px";
      fundo.innerHTML = `<div style="background:#fff;border-radius:12px;max-width:620px;width:100%;padding:18px;box-shadow:0 20px 50px rgba(0,0,0,.25)">
        <div style="font-weight:700;margin-bottom:4px">Resposta para ${esc(x.contato || "o cliente")} pelo Conecta</div>
        <div class="bc-meta" style="margin-bottom:8px;font-size:.8rem;color:#64748b">Rascunho da IA. Revise e troque cada [CONFERIR: …] pela informação conferida no Integra/Sienge. Sai pelo WhatsApp do Conecta${x.responsavel ? " no atendimento de " + esc(x.responsavel) : ""}.</div>
        ${(j.conferir || []).length ? `<div style="background:#fffbeb;border:1px solid #fcd34d;border-radius:8px;padding:8px 10px;font-size:.85rem;margin-bottom:8px">Conferir antes de enviar:<ul style="margin:4px 0 0 18px">${j.conferir.map((c) => "<li>" + esc(c) + "</li>").join("")}</ul></div>` : ""}
        <textarea data-bcrasc-txt rows="8" style="width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:8px;padding:8px;font:inherit">${esc(j.texto || "")}</textarea>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px">
          <button class="bc-bt" data-bcrasc-fechar style="padding:7px 12px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;cursor:pointer">Cancelar</button>
          <button data-bcrasc-enviar style="padding:7px 14px;border:0;border-radius:8px;background:#16a34a;color:#fff;font-weight:700;cursor:pointer">Enviar pelo Conecta</button>
        </div></div>`;
      document.body.appendChild(fundo);
      const fechar = () => fundo.remove();
      fundo.querySelector("[data-bcrasc-fechar]").onclick = fechar;
      fundo.onclick = (e) => { if (e.target === fundo) fechar(); };
      const bt = fundo.querySelector("[data-bcrasc-enviar]");
      bt.onclick = async () => {
        const texto = fundo.querySelector("[data-bcrasc-txt]").value.trim();
        if (/\[CONFERIR/i.test(texto)) return toast("Troque os [CONFERIR: …] pela informação conferida antes de enviar.", "error");
        if (!texto) return toast("Escreva a mensagem.", "error");
        if (!confirm("Enviar esta mensagem ao cliente pelo WhatsApp do Conecta?")) return;
        bt.disabled = true; bt.textContent = "Enviando…";
        try {
          const r = await this.apiMonitor({ acao: "responder", id, texto });
          Object.assign(x, r.campos || {});
          fechar(); this.render(); toast("Mensagem enviada pelo Conecta.");
        } catch (e) { bt.disabled = false; bt.textContent = "Enviar pelo Conecta"; toast("Não foi possível enviar: " + (e.message || e), "error"); }
      };
    },
    async vincularAtendente(b) {
      const i = Number(b.getAttribute("data-bcvinc")), v = (this.monExtra.semVinculo || [])[i]; if (!v) return;
      const sel = this.raiz().querySelector(`[data-bcvinc-sel="${i}"]`), email = sel ? sel.value : "";
      if (!email) return toast("Escolha o usuário do Integra.", "error");
      b.disabled = true;
      try { await this.apiMonitor({ acao: "vincular", atendente: v.nome, email }); await this.carregarMonitor(); this.render(); toast("Atendente ligado ao cadastro."); }
      catch (e) { b.disabled = false; toast("Não foi possível ligar: " + (e.message || e), "error"); }
    },
    async salvarAcessoMonitor(b) {
      const r = this.raiz(), val = (a) => (r.querySelector(`[data-bcac="${a}"]`) || {}).value || "";
      b.disabled = true;
      try { const j = await this.apiMonitor({ acao: "acesso", cobranca: val("cobranca"), relacionamento: val("relacionamento") }); this.monExtra.acesso = j.acesso; b.disabled = false; toast("Supervisores salvos."); }
      catch (e) { b.disabled = false; toast("Não foi possível salvar: " + (e.message || e), "error"); }
    },
    async rodarMonitor(b) {
      b.disabled = true; b.textContent = "Lendo as conversas…";
      try {
        const j = await this.apiMonitor({ acao: "rodar" });
        await this.carregarMonitor(); this.render();
        toast("Monitor atualizado: " + (j.resumo ? j.resumo.conversas + " conversas, " + j.resumo.semResposta + " sem resposta, " + j.resumo.irritados + " irritados." : "ok"));
      } catch (e) { b.disabled = false; b.textContent = "Rodar agora"; toast("Não foi possível rodar: " + (e.message || e), "error"); }
    },

    async init() {
      const r = this.raiz(); if (!r) return;
      r.innerHTML = `<div class="bc-vazio">Carregando a Base de conhecimento…</div>`;
      await this.carregar();
      this.render();
    }
  };

  window.BaseConhecimentoApp = App;
  document.addEventListener("tabChanged", (e) => { if (e.detail === "relacionamento_base_conhecimento") App.init(); });
})();
