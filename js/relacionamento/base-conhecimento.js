/* 10/12/2026: Relacionamento > Base de conhecimento.
   - Avaliações: estrelas que o cliente dá às respostas do assistente da Área do cliente (cliente_ia_avaliacoes).
     1 a 3 estrelas = detrator, em destaque no topo, com "o que faltou". Daqui sai uma orientação para o assistente.
   - Roteiro do assistente: o que ele segue para falar com o cliente (api/_lib/cliente-ia.js, ROTEIRO, lido pela rota
     /api/ia-base) e, em cada seção, as dicas, orientações e correções da equipe (settings/ia_orientacoes). O assistente
     lê as orientações ativas em até 5 minutos.
   - Monitor do Conecta (só administrador): conversas do dia no Dommus sem resposta ou com cliente irritado
     (conecta_monitor, preenchida pela rotina a cada 2 horas no horário comercial ou pelo botão "Rodar agora"). */
(function () {
  const CHAVE_ORI = "ia_orientacoes";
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
  #bc-root .bc-semresp { color: #b91c1c; font-weight: 700; }
  #bc-root .bc-vazio { color: #64748b; padding: 18px; text-align: center; background: #f8fafc; border-radius: 10px; }`;

  const App = {
    aba: "avaliacoes",
    roteiro: [],
    ori: { itens: [] },
    avaliacoes: [],
    monitor: [],
    ultima: null,
    filtroMon: "todos",
    filtroAv: "detratores",
    editando: null,
    rascunho: null,

    raiz() { return document.getElementById("base-conhecimento-root"); },

    async carregar() {
      const tarefas = [this.carregarRoteiro(), this.carregarOri(), this.carregarAvaliacoes()];
      if (ehAdmin()) tarefas.push(this.carregarMonitor());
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
    async carregarAvaliacoes() {
      try {
        const desde = new Date(Date.now() - 30 * 86400000).toISOString();
        const r = await window.sb.from("cliente_ia_avaliacoes").select("id, nota, comentario, pergunta, resposta, ferramentas, tratado, tratado_por, tratado_em, nota_equipe, criado_em")
          .gte("criado_em", desde).order("criado_em", { ascending: false }).limit(500);
        if (r.error) throw r.error;
        this.avaliacoes = r.data || [];
      } catch (e) { console.warn("[Base de conhecimento] avaliações", e); this.avaliacoes = []; }
    },
    async carregarMonitor() {
      try {
        const r = await window.sb.from("conecta_monitor").select("*").eq("data", hojeIso()).order("ultima_msg_em", { ascending: false }).limit(300);
        if (r.error) throw r.error;
        this.monitor = r.data || [];
        const u = await window.sb.from("configuracoes").select("valor").eq("chave", "conecta_monitor_ultima").maybeSingle();
        this.ultima = (u && u.data && u.data.valor) || null;
      } catch (e) { console.warn("[Base de conhecimento] monitor", e); this.monitor = []; }
    },

    tituloSecao(id) { const s = this.roteiro.find((x) => x.id === id); return s ? s.titulo : "Geral"; },

    render() {
      const raiz = this.raiz(); if (!raiz) return;
      if (!document.getElementById("bc-css")) { const st = document.createElement("style"); st.id = "bc-css"; st.textContent = CSS; document.head.appendChild(st); }
      const admin = ehAdmin();
      if (this.aba === "monitor" && !admin) this.aba = "avaliacoes";
      const det = this.avaliacoes.filter((a) => a.nota <= 3 && !a.tratado).length;
      raiz.innerHTML = `<div id="bc-root">
        <div class="bc-abas">
          <button class="bc-aba${this.aba === "avaliacoes" ? " on" : ""}" data-bcaba="avaliacoes">⭐ Avaliações${det ? ` <span style="color:#dc2626">(${det} detrator${det > 1 ? "es" : ""})</span>` : ""}</button>
          <button class="bc-aba${this.aba === "roteiro" ? " on" : ""}" data-bcaba="roteiro">📘 Roteiro do assistente</button>
          ${admin ? `<button class="bc-aba${this.aba === "monitor" ? " on" : ""}" data-bcaba="monitor">💬 Monitor do Conecta</button>` : ""}
        </div>
        <div id="bc-corpo">${this.aba === "roteiro" ? this.htmlRoteiro() : this.aba === "monitor" ? this.htmlMonitor() : this.htmlAvaliacoes()}</div>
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

    htmlMonitor() {
      const L = this.monitor;
      const sem = L.filter((x) => x.sem_resposta && !x.tratado), irr = L.filter((x) => x.irritacao >= 2 && !x.tratado);
      const lista = (this.filtroMon === "sem" ? sem : this.filtroMon === "irritados" ? irr : L).slice().sort((a, b) =>
        (a.tratado - b.tratado) || (b.irritacao - a.irritacao) || (b.sem_resposta - a.sem_resposta) || String(b.ultima_msg_em).localeCompare(String(a.ultima_msg_em)));
      const u = this.ultima;
      const NIVEL = ["Calmo", "Incomodado", "Irritado", "Muito irritado"];
      const espera = (m) => m >= 60 ? Math.floor(m / 60) + "h" + String(m % 60).padStart(2, "0") : m + " min";
      return `<p class="bc-aviso">Conversas de hoje no Dommus Conecta, lidas pela IA (Claude) a cada 2 horas no horário comercial (8h às 18h, segunda a sábado). Sem resposta = a última mensagem é do cliente há mais de 30 minutos. Só o administrador vê esta aba.
          ${u ? `<br>Última rodada: <b>${esc(dataHora(u.em))}</b> · ${u.conversas || 0} conversas, ${u.analisadas || 0} lidas pela IA${u.custo_usd ? " · custo US$ " + Number(u.custo_usd).toFixed(3) : ""}${u.erros ? " · " + u.erros + " erro(s)" : ""}` : "<br>Ainda não rodou hoje."}</p>
        <div class="bc-kpis">
          <div class="bc-kpi"><b>${L.length}</b><span>Conversas hoje</span></div>
          <div class="bc-kpi"><b style="color:#dc2626">${sem.length}</b><span>Sem resposta</span></div>
          <div class="bc-kpi"><b style="color:#ea580c">${irr.length}</b><span>Irritados</span></div>
        </div>
        <div class="bc-filtros">
          <button class="bc-filtro${this.filtroMon === "todos" ? " on" : ""}" data-bcfmon="todos">Todas</button>
          <button class="bc-filtro${this.filtroMon === "sem" ? " on" : ""}" data-bcfmon="sem">🔴 Sem resposta</button>
          <button class="bc-filtro${this.filtroMon === "irritados" ? " on" : ""}" data-bcfmon="irritados">😠 Irritados</button>
          <button class="bc-bt pri" data-bcrodar style="margin-left:auto">Rodar agora</button>
        </div>
        ${lista.length ? lista.map((x) => `<div class="bc-card bc-n${x.irritacao || 0}${x.tratado ? " tratado" : ""}">
          <div><b>${esc(x.contato || "Contato")}</b> <span class="bc-meta">${esc(x.telefone || "")}${x.responsavel ? " · com " + esc(x.responsavel) : ""}${x.situacao ? " · " + esc(x.situacao) : ""} · última mensagem ${esc(dataHora(x.ultima_msg_em))} (${x.ultima_direcao === "cliente" ? "cliente" : "empresa"})</span></div>
          <div style="margin-top:4px">${x.sem_resposta ? `<span class="bc-semresp">🔴 Sem resposta há ${espera(x.minutos_sem_resposta || 0)}</span> · ` : ""}<b>${NIVEL[x.irritacao || 0]}</b>${x.motivo ? ": " + esc(x.motivo) : ""}</div>
          ${x.resumo ? `<div class="bc-meta" style="margin-top:4px">Assunto: ${esc(x.resumo)}</div>` : ""}
          ${x.sugestao ? `<div style="margin-top:4px;font-size:.86rem">👉 ${esc(x.sugestao)}</div>` : ""}
          <div class="bc-bts">${x.tratado ? `<span class="bc-meta">✅ tratado por ${esc(x.tratado_por || "")}</span>` : `<button class="bc-bt" data-bcmtrat="${esc(x.id)}">Marcar tratado</button>`}</div>
        </div>`).join("") : `<div class="bc-vazio">${L.length ? "Nada neste filtro. 🎉" : "Nenhuma conversa analisada hoje ainda. Toque em Rodar agora."}</div>`}`;
    },

    ligar() {
      const r = this.raiz(); if (!r) return;
      const on = (sel, fn) => r.querySelectorAll(sel).forEach((b) => { b.onclick = (e) => { e.preventDefault(); fn(b); }; });
      on("[data-bcaba]", (b) => { this.aba = b.getAttribute("data-bcaba"); this.editando = null; this.render(); });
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
        const campos = { tratado: true, tratado_por: usuario(), tratado_em: new Date().toISOString() };
        const r = await window.sb.from("conecta_monitor").update(campos).eq("id", id);
        if (r.error) throw r.error;
        const x = this.monitor.find((m) => m.id === id); if (x) Object.assign(x, campos);
        this.render();
      } catch (e) { toast("Não foi possível marcar: " + (e.message || e), "error"); }
    },
    async rodarMonitor(b) {
      b.disabled = true; b.textContent = "Lendo as conversas…";
      try {
        const r = await fetch("/api/conecta-monitor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "rodar" }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || j.ok === false) throw new Error(j.error || ("HTTP " + r.status));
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
