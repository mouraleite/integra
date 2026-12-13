/* Relacionamento › Pedidos do app (12/12/2026, Z39).
   Pedidos que os clientes enviam pela Área do cliente (tabela cliente_pedidos): matrícula do lote quitado, atendimento,
   transferência de titularidade, renegociação e antecipação. Lê e atualiza direto pelo Supabase (a regra da tabela
   deixa usuário ativo ler e atualizar). "Confirmar registro" grava detalhe.registroOk: o app do cliente passa a
   mostrar "Registro ok" no lote quitado. "Pedir de novo" volta o pedido para o cliente reenviar a matrícula. */
(function () {
  const TIPOS = { registro: "📄 Matrícula", atendimento: "💬 Atendimento", cessao: "🔁 Cessão", renegociacao: "🤝 Renegociação", antecipacao: "⏩ Antecipação", documento: "🤖 Documento" };
  const ST = { novo: "Novo", em_atendimento: "Em atendimento", concluido: "Concluído", recusado: "Não aprovado", refazer: "Aguardando o cliente" };
  const ABERTOS = ["novo", "em_atendimento"];
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const dataHora = (v) => { const d = new Date(v); return isNaN(d) ? "—" : d.toLocaleDateString("pt-BR") + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); };
  const quem = () => { const u = (window.AppState && AppState.currentUser) || {}; return String(u.email || u.name || u.nome || "").toLowerCase(); };
  const linkArq = (a) => a && a.caminho ? "/arquivo?p=" + encodeURIComponent(a.caminho) : (a && a.url) || "";

  const PedidosAppApp = {
    lista: [], tipo: "todos", status: "abertos", busca: "", carregando: false, erro: "",
    raiz() { return document.getElementById("relacionamento-pedidos-app-root"); },
    async init() {
      if (!this.raiz()) return;
      await this.carregar();
    },
    async carregar() {
      this.carregando = true; this.erro = ""; this.pintar();
      try {
        if (!window.sb) throw new Error("Sem conexão com o banco.");
        const r = await window.sb.from("cliente_pedidos").select("id, tipo, cpf, customer_id, cliente, titulo, empreendimento, unidade, detalhe, mensagem, status, atendido_por, resposta, respondido_em, criado_em")
          .order("criado_em", { ascending: false }).limit(500);
        if (r.error) throw r.error;
        this.lista = r.data || [];
      } catch (e) { this.erro = e.message || String(e); }
      this.carregando = false; this.pintar();
    },
    filtrados() {
      const b = this.busca.trim().toLowerCase();
      return this.lista.filter((p) => (this.tipo === "todos" || p.tipo === this.tipo)
        && (this.status === "todos" || (this.status === "abertos" ? ABERTOS.includes(p.status || "novo") : !ABERTOS.includes(p.status || "novo")))
        && (!b || [p.cliente, p.titulo, p.unidade, p.empreendimento].some((x) => String(x || "").toLowerCase().includes(b))));
    },
    pintar() {
      const r = this.raiz(); if (!r) return;
      const abertos = (t) => this.lista.filter((p) => (t === "todos" || p.tipo === t) && ABERTOS.includes(p.status || "novo")).length;
      const chipsTipo = ["todos"].concat(Object.keys(TIPOS)).map((t) => `<button type="button" class="pa-chip${this.tipo === t ? " on" : ""}" data-pa-tipo="${t}">${t === "todos" ? "Todos" : TIPOS[t]}${abertos(t) ? ` <b>${abertos(t)}</b>` : ""}</button>`).join("");
      const chipsSt = [["abertos", "Em aberto"], ["fechados", "Respondidos"], ["todos", "Todos"]].map(([k, t]) => `<button type="button" class="pa-chip${this.status === k ? " on" : ""}" data-pa-st="${k}">${t}</button>`).join("");
      const L = this.filtrados();
      const linhas = L.map((p) => {
        const st = p.status || "novo";
        const qtd = ((p.detalhe && (p.detalhe.arquivos || p.detalhe.documentos || (p.detalhe.arquivo ? [p.detalhe.arquivo] : null))) || []).length;
        return `<tr class="is-clicavel${st === "novo" ? " is-alerta" : ""}" tabindex="0" role="button" data-pa-id="${esc(p.id)}">
          <td>${esc(dataHora(p.criado_em))}</td><td>${esc(TIPOS[p.tipo] || p.tipo)}</td>
          <td title="${esc(p.cliente)}">${esc(p.cliente || "—")}</td><td>${esc(p.titulo || "—")}</td>
          <td title="${esc(p.empreendimento)}">${esc([p.empreendimento, p.unidade].filter(Boolean).join(" · ") || "—")}</td>
          <td class="is-center">${qtd || "—"}</td><td>${st === "novo" ? '<span class="cc-selo-alerta">NOVO</span>' : esc(ST[st] || st)}</td></tr>`;
      }).join("");
      r.innerHTML = `<div class="pa-wrap">
        <div class="pa-topo"><div><h2>Pedidos do app</h2><p>Pedidos enviados pelos clientes na Área do cliente. Clique na linha para ver os arquivos e responder.</p></div>
          <button type="button" class="btn btn-outline" data-pa-recarregar>↻ Atualizar</button></div>
        <div class="pa-filtros"><div class="pa-chips">${chipsTipo}</div><div class="pa-chips">${chipsSt}<input type="search" class="form-control pa-busca" placeholder="Buscar cliente, título ou unidade" value="${esc(this.busca)}"></div></div>
        ${this.erro ? `<div class="pa-erro">Erro ao ler os pedidos: ${esc(this.erro)}</div>` : ""}
        ${this.carregando ? `<div class="ml-load"><div class="loading-spinner"></div><div>Carregando pedidos…</div></div>` : `<div class="cc-scroll"><table class="cc-table is-confortavel pa-table">
          <colgroup><col style="width:130px"><col style="width:140px"><col><col style="width:80px"><col><col style="width:80px"><col style="width:150px"></colgroup>
          <thead><tr><th>Recebido</th><th>Tipo</th><th>Cliente</th><th>Título</th><th>Empreendimento · unidade</th><th class="is-center">Arquivos</th><th>Situação</th></tr></thead>
          <tbody>${linhas || '<tr><td colspan="7" style="text-align:center;padding:30px;white-space:normal;">Nenhum pedido para exibir.</td></tr>'}</tbody></table></div>`}
      </div>`;
      r.querySelectorAll("[data-pa-tipo]").forEach((b) => { b.onclick = () => { this.tipo = b.getAttribute("data-pa-tipo"); this.pintar(); }; });
      r.querySelectorAll("[data-pa-st]").forEach((b) => { b.onclick = () => { this.status = b.getAttribute("data-pa-st"); this.pintar(); }; });
      const bu = r.querySelector(".pa-busca"); if (bu) bu.oninput = () => { this.busca = bu.value; clearTimeout(this._t); this._t = setTimeout(() => { this.pintar(); const n = this.raiz().querySelector(".pa-busca"); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 250); };
      r.querySelector("[data-pa-recarregar]").onclick = () => this.carregar();
      r.querySelectorAll("[data-pa-id]").forEach((tr) => {
        const abrir = () => this.abrir(tr.getAttribute("data-pa-id"));
        tr.onclick = abrir; tr.onkeydown = (e) => { if (e.key === "Enter") abrir(); };
      });
    },
    abrir(id) {
      const p = this.lista.find((x) => String(x.id) === String(id)); if (!p) return;
      this.fechar();
      const d = p.detalhe || {};
      const arqs = d.arquivos || d.documentos || (d.arquivo ? [d.arquivo] : []);
      const img = (a) => /\.(jpe?g|png)$/i.test(a.caminho || "") ? `<a href="${esc(linkArq(a))}" target="_blank" rel="noopener"><img src="${esc(linkArq(a))}" alt="${esc(a.nome)}" loading="lazy"></a>` : `<a class="pa-pdf" href="${esc(linkArq(a))}" target="_blank" rel="noopener">📄 ${esc(a.nome || "Arquivo")}</a>`;
      const st = p.status || "novo";
      const acoes = p.tipo === "documento" && !d.envelopeId
        ? `<button type="button" class="btn btn-outline" data-pa-acao="em_atendimento">Em atendimento</button><button type="button" class="btn btn-outline" data-pa-acao="concluido">Concluir com resposta</button><button type="button" class="btn btn-primary" data-pa-acao="liberar">✅ Liberar ao cliente</button>`
        : p.tipo === "registro"
        ? `<button type="button" class="btn btn-outline" data-pa-acao="em_atendimento">Em atendimento</button><button type="button" class="btn btn-outline" data-pa-acao="refazer">Pedir de novo</button><button type="button" class="btn btn-primary" data-pa-acao="confirmar">✅ Confirmar registro</button>`
        : `<button type="button" class="btn btn-outline" data-pa-acao="em_atendimento">Em atendimento</button><button type="button" class="btn btn-primary" data-pa-acao="concluido">Concluir com resposta</button>`;
      const m = document.createElement("div");
      m.className = "pa-modal-fundo"; m.id = "pa-modal";
      m.innerHTML = `<div class="pa-modal" role="dialog" aria-modal="true">
        <div class="pa-modal-cab"><div><b>${esc(TIPOS[p.tipo] || p.tipo)} · ${esc(p.cliente || "")}</b><small>título ${esc(p.titulo || "—")}${p.unidade ? " · " + esc(p.unidade) : ""}${p.empreendimento ? " · " + esc(p.empreendimento) : ""} · ${esc(dataHora(p.criado_em))}</small></div>
          <button type="button" class="btn btn-fechar" data-pa-fechar>Fechar</button></div>
        <div class="pa-modal-corpo">
          <p class="pa-st">Situação: <b>${esc(ST[st] || st)}</b>${p.atendido_por ? " · por " + esc(p.atendido_por) : ""}${p.respondido_em ? " em " + esc(dataHora(p.respondido_em)) : ""}</p>
          ${p.tipo === "registro" ? `<p class="pa-dica">O cliente informou que o lote quitado já tem escritura e registro. Confira a matrícula: ao confirmar, o app do cliente passa a mostrar "Registro ok" e não pede mais o registro. Lembre de atualizar Relacionamento › Registro.</p>` : ""}
          ${p.tipo === "documento" ? `<p class="pa-dica">${esc(d.nome || "Documento")} gerado pelo assistente do app${d.modo === "assinatura" ? " (fluxo com assinatura digital)" : ""}.
            ${d.envelopeId ? "Enviado ao cliente pela Clicksign: acompanhe em Documentos em assinatura." : d.erroClicksign ? "A Clicksign não recebeu o envio: gere e mande para assinatura pelo Integra." : d.semEmail ? "O cliente não tem e-mail no cadastro para a assinatura." : (d.faltam || []).length ? "Faltou no modelo: " + esc(d.faltam.join(", ")) + ". Não libere este arquivo: gere o documento pelo Integra e responda com Concluir." : "Confira o PDF: ao liberar, o cliente baixa em Meus pedidos e recebe o aviso."}
            ${d.terceiro ? "<br>Pessoa autorizada: " + esc(d.terceiro.nome) + " · CPF " + esc(d.terceiro.cpf) + " · " + esc(d.terceiro.telefone) : ""}</p>` : ""}
          ${p.mensagem ? `<div class="pa-msg"><small>Recado do cliente</small>${esc(p.mensagem)}</div>` : ""}
          ${arqs.length ? `<div class="pa-arqs">${arqs.map(img).join("")}</div>` : ""}
          ${p.resposta ? `<div class="pa-msg"><small>Resposta enviada</small>${esc(p.resposta)}</div>` : ""}
          <label class="pa-rot" for="pa-resp">${p.tipo === "registro" ? "Motivo (para Pedir de novo) ou observação" : "Resposta ao cliente (aparece em Meus pedidos)"}</label>
          <textarea id="pa-resp" class="form-control" rows="3" maxlength="1000"></textarea>
          <div class="pa-erro" id="pa-merro" hidden></div>
        </div>
        <div class="pa-modal-rod">${acoes}</div></div>`;
      document.body.appendChild(m);
      m.onclick = (e) => { if (e.target === m) this.fechar(); };
      m.querySelector("[data-pa-fechar]").onclick = () => this.fechar();
      m.querySelectorAll("[data-pa-acao]").forEach((b) => { b.onclick = () => this.agir(p, b.getAttribute("data-pa-acao"), m, b); });
    },
    fechar() { const m = document.getElementById("pa-modal"); if (m) m.remove(); },
    async agir(p, acao, m, bt) {
      const txt = m.querySelector("#pa-resp").value.trim();
      const er = m.querySelector("#pa-merro");
      const falha = (t) => { er.hidden = false; er.textContent = t; };
      const agora = new Date().toISOString();
      let upd;
      if (acao === "em_atendimento") upd = { status: "em_atendimento", atendido_por: quem() };
      else if (acao === "refazer") {
        if (txt.length < 5) return falha("Escreva o motivo para o cliente enviar de novo (ex.: a foto da página 2 ficou ilegível).");
        upd = { status: "refazer", resposta: txt, atendido_por: quem(), respondido_em: agora };
      } else if (acao === "confirmar") {
        upd = { status: "concluido", resposta: txt || "Registro do lote confirmado pelo Relacionamento. Obrigado!", atendido_por: quem(), respondido_em: agora,
          detalhe: Object.assign({}, p.detalhe || {}, { registroOk: true, confirmadoPor: quem(), confirmadoEm: agora }) };
      } else if (acao === "liberar") {
        if (((p.detalhe || {}).faltam || []).length) return falha("Faltou dado neste documento: gere pelo Integra e use Concluir com resposta.");
        upd = { status: "concluido", resposta: txt || "Seu documento está pronto: toque em Baixar.", atendido_por: quem(), respondido_em: agora,
          detalhe: Object.assign({}, p.detalhe || {}, { liberado: true, liberadoPor: quem(), liberadoEm: agora }) };
      } else {
        if (txt.length < 5) return falha("Escreva a resposta ao cliente.");
        upd = { status: "concluido", resposta: txt, atendido_por: quem(), respondido_em: agora };
      }
      bt.disabled = true;
      try {
        const r = await window.sb.from("cliente_pedidos").update(Object.assign(upd, { atualizado_em: agora })).eq("id", p.id).select("id");
        if (r.error) throw r.error;
        if (!r.data || !r.data.length) throw new Error("Sem permissão para alterar este pedido.");
        Object.assign(p, upd);
        this.fechar(); this.pintar();
      } catch (e) { bt.disabled = false; falha("Não foi possível salvar: " + (e.message || e)); }
    }
  };

  window.PedidosAppApp = PedidosAppApp;
  document.addEventListener("tabChanged", (e) => {
    if (e.detail === "relacionamento_pedidos_app") PedidosAppApp.init();
  });
})();
