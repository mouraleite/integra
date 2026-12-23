/* Relacionamento › Pedidos do app (12/12/2026, Z39).
   Pedidos que os clientes enviam pela Área do cliente (tabela cliente_pedidos): matrícula do lote quitado, atendimento,
   transferência de titularidade, renegociação e antecipação. Lê e atualiza direto pelo Supabase (a regra da tabela
   deixa usuário ativo ler e atualizar). "Confirmar registro" grava detalhe.registroOk: o app do cliente passa a
   mostrar "Registro ok" no lote quitado. "Pedir de novo" volta o pedido para o cliente reenviar a matrícula. */
(function () {
  const TIPOS = { registro: "📄 Matrícula", atendimento: "💬 Atendimento", cessao: "🔁 Cessão", renegociacao: "🤝 Renegociação", antecipacao: "⏩ Antecipação", documento: "🤖 Documento", vencimento: "📅 Troca de vencimento" };
  const ST = { novo: "Novo", em_atendimento: "Em atendimento", concluido: "Concluído", recusado: "Não aprovado", refazer: "Aguardando o cliente" };
  const ABERTOS = ["novo", "em_atendimento"];
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const dataHora = (v) => { const d = new Date(v); return isNaN(d) ? "—" : d.toLocaleDateString("pt-BR") + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); };
  const quem = () => { const u = (window.AppState && AppState.currentUser) || {}; return String(u.email || u.name || u.nome || "").toLowerCase(); };
  // 14/12/2026 (Z14): troca de vencimento pelo app, com etapas (/api/solicitacoes-app, lib/vencimento-fluxo-core.js).
  const V_ABERTAS = ["assinatura", "validar", "sienge", "finalizar"];
  const V_COLS = [["assinatura", "Aguardando assinatura"], ["validar", "Validar"], ["sienge", "Lançar no Sienge"], ["finalizar", "Pronto para finalizar"], ["concluido", "Concluídos (7 dias)"]];
  const V_NOME = { assinatura: "Aguardando assinatura", validar: "Validar", sienge: "Lançar no Sienge", finalizar: "Pronto para finalizar", concluido: "Concluído", recusado: "Recusado", expirado: "Assinatura expirada" };
  const brD = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; };
  const seloPrazo = (v) => !v.prazo || V_ABERTAS.indexOf(v.etapa) < 0 ? "" : `<span class="pa-prazo ${v.sit}">${v.sit === "atrasado" ? "Atrasado · " : v.sit === "hoje" ? "Vence hoje · " : "até "}${brD(v.prazo)}</span>`;
  async function apiSol(corpo) {
    const r = await fetch("/api/solicitacoes-app", corpo ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) } : {});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || ("Erro " + r.status));
    return j;
  }
  // 16/12/2026: troca de endereço, telefone e e-mail pelo assistente (detalhe.fluxo, api/_lib/cliente-cadastro-bot.js).
  const FLUXO_NOME = { endereco: "🏠 Troca de endereço", telefone: "📱 Troca de telefone", email: "✉️ Troca de e-mail" };
  const tipoNome = (p) => ((p.detalhe && FLUXO_NOME[p.detalhe.fluxo]) || TIPOS[p.tipo] || p.tipo) + (p.detalhe && p.detalhe.cpfDeTeste ? " · TESTE (sem Sienge)" : "");
  const ETAPA_NOME = { pedido: "Pedido", comprovante: "Comprovante", canais: "Canais confirmados", codigo: "Código confirmado", teste: "E-mail de teste confirmado", ciencia: "Autorização no e-mail atual",
    assinatura: "Termo enviado", assinado: "Assinado", sienge: "Gravado no Sienge", concluido: "Concluído", cancelado: "Cancelado", expirado: "Prazo vencido", recusado: "Não aprovado" };
  const dadoTxt = (bloco, v) => {
    if (!v) return "—";
    if (bloco === "email") return v.email || "—";
    if (bloco === "telefones") return (v.telefones || []).map((t) => "(" + (t.ddd || "") + ") " + (t.numero || "") + (t.principal ? " ★" : "")).join(", ") || "—";
    const a = v.endereco || {}; return [a.rua && a.rua + (a.numero ? ", " + a.numero : ""), a.complemento, a.bairro, [a.cidade, a.uf].filter(Boolean).join("/"), a.cep && "CEP " + a.cep].filter(Boolean).join(" · ") || "—";
  };
  function htmlFluxo(d) {
    const arqs = [d.comprovante && d.comprovante.caminho && { caminho: d.comprovante.caminho, nome: "Comprovante" }, d.termo && { caminho: d.termo, nome: "Termo enviado" }, d.termoAssinado && { caminho: d.termoAssinado, nome: "Termo assinado" }].filter(Boolean);
    return `<div class="pa-dica"><b>De:</b> ${esc(dadoTxt(d.bloco, d.antes))}<br><b>Para:</b> ${esc(dadoTxt(d.bloco, d.depois))}
        ${d.comprovante ? `<br>Comprovante de ${esc(brD(d.comprovante.emissao))} em nome de ${esc(d.comprovante.titular || "?")}${d.comprovante.parentesco ? " (" + esc(d.comprovante.parentesco) + " do cliente)" : ""}` : ""}
        ${d.erroSienge ? `<br><b style="color:#b91c1c">Sienge recusou: ${esc(d.erroSienge)}</b>` : ""}${d.erroEnvio ? `<br><b style="color:#b91c1c">Clicksign: ${esc(d.erroEnvio)}</b>` : ""}
        ${(d.anexosSienge || []).length ? `<br>Anexos no Sienge: ${esc(d.anexosSienge.join(" · "))}` : ""}</div>
      <table class="cc-table"><thead><tr><th>Quando</th><th>Etapa</th><th>Observação</th></tr></thead><tbody>${(d.hist || []).map((h) => `<tr><td>${esc(dataHora(h.em))}</td><td>${esc(ETAPA_NOME[h.etapa] || h.etapa)}</td><td>${esc(h.obs || "")}</td></tr>`).join("")}</tbody></table>
      ${arqs.length ? `<div class="pa-arqs">${arqs.map((a) => `<a class="pa-pdf" href="${esc(linkArq(a))}" target="_blank" rel="noopener">📄 ${esc(a.nome)}</a>`).join("")}</div>` : ""}`;
  }
  const linkArq = (a) => a && a.caminho ? "/arquivo?p=" + encodeURIComponent(a.caminho) : (a && a.url) || "";

  const PedidosAppApp = {
    lista: [], venc: [], vencErro: "", tipo: "todos", status: "abertos", busca: "", carregando: false, erro: "",
    raiz() { return document.getElementById("relacionamento-pedidos-app-root"); },
    async init() {
      if (!this.raiz()) return;
      await this.carregar();
    },
    async carregar() {
      this.carregando = true; this.erro = ""; this.pintar();
      try {
        if (!window.sb) throw new Error("Sem conexão com o banco.");
        const pv = apiSol().then((j) => { this.venc = (j.itens || []).filter((x) => x.fonte === "venc"); this.vencErro = ""; }).catch((e) => { this.venc = []; this.vencErro = e.message || String(e); });
        const r = await window.sb.from("cliente_pedidos").select("id, tipo, cpf, customer_id, cliente, titulo, empreendimento, unidade, detalhe, mensagem, status, atendido_por, resposta, respondido_em, criado_em")
          .order("criado_em", { ascending: false }).limit(500);
        if (r.error) throw r.error;
        this.lista = r.data || [];
        await pv;
      } catch (e) { this.erro = e.message || String(e); }
      this.carregando = false; this.pintar();
    },
    linhasVenc() {
      return this.venc.map((v) => ({ id: "v:" + v.id, _v: v, tipo: "vencimento", cliente: v.cliente, titulo: v.titulo, unidade: v.unidade, criado_em: v.criado,
        status: V_ABERTAS.indexOf(v.etapa) >= 0 ? (v.etapa === "assinatura" ? "em_atendimento" : "novo") : "concluido", detalhe: {} }));
    },
    filtrados() {
      const b = this.busca.trim().toLowerCase();
      return this.lista.concat(this.linhasVenc()).filter((p) => (this.tipo === "todos" || p.tipo === this.tipo)
        && (this.status === "todos" || (this.status === "abertos" ? ABERTOS.includes(p.status || "novo") : !ABERTOS.includes(p.status || "novo")))
        && (!b || [p.cliente, p.titulo, p.unidade, p.empreendimento].some((x) => String(x || "").toLowerCase().includes(b))));
    },
    pintar() {
      const r = this.raiz(); if (!r) return;
      const abertos = (t) => this.lista.concat(this.linhasVenc()).filter((p) => (t === "todos" || p.tipo === t) && ABERTOS.includes(p.status || "novo")).length;
      const chipsTipo = ["todos"].concat(Object.keys(TIPOS)).map((t) => `<button type="button" class="pa-chip${this.tipo === t ? " on" : ""}" data-pa-tipo="${t}">${t === "todos" ? "Todos" : TIPOS[t]}${abertos(t) ? ` <b>${abertos(t)}</b>` : ""}</button>`).join("");
      const chipsSt = [["abertos", "Em aberto"], ["fechados", "Respondidos"], ["todos", "Todos"]].map(([k, t]) => `<button type="button" class="pa-chip${this.status === k ? " on" : ""}" data-pa-st="${k}">${t}</button>`).join("");
      const L = this.filtrados();
      const linhas = L.map((p) => {
        const st = p.status || "novo";
        const qtd = ((p.detalhe && (p.detalhe.arquivos || p.detalhe.documentos || (p.detalhe.arquivo ? [p.detalhe.arquivo] : null))) || []).length;
        return `<tr class="is-clicavel${st === "novo" ? " is-alerta" : ""}" tabindex="0" role="button" data-pa-id="${esc(p.id)}">
          <td>${esc(dataHora(p.criado_em))}</td><td>${esc(tipoNome(p))}</td>
          <td title="${esc(p.cliente)}">${esc(p.cliente || "—")}</td><td>${esc(p.titulo || "—")}</td>
          <td title="${esc(p.empreendimento)}">${esc([p.empreendimento, p.unidade].filter(Boolean).join(" · ") || "—")}</td>
          <td class="is-center">${qtd || "—"}</td><td>${p._v ? esc(V_NOME[p._v.etapa] || p._v.etapa) + " " + seloPrazo(p._v) : st === "novo" ? '<span class="cc-selo-alerta">NOVO</span>' : esc(ST[st] || st)}</td></tr>`;
      }).join("");
      r.innerHTML = `<div class="pa-wrap">
        <div class="pa-topo"><div><h2>Pedidos do app</h2><p>Pedidos enviados pelos clientes na Área do cliente. Clique na linha para ver os arquivos e responder.</p></div>
          <button type="button" class="btn btn-outline" data-pa-recarregar>↻ Atualizar</button></div>
        <div class="pa-filtros"><div class="pa-chips">${chipsTipo}</div><div class="pa-chips">${chipsSt}<input type="search" class="form-control pa-busca" placeholder="Buscar cliente, título ou unidade" value="${esc(this.busca)}"></div></div>
        ${this.erro ? `<div class="pa-erro">Erro ao ler os pedidos: ${esc(this.erro)}</div>` : ""}
        ${this.vencErro && this.tipo === "vencimento" ? `<div class="pa-erro">Troca de vencimento: ${esc(this.vencErro)}</div>` : ""}
        ${!this.carregando && this.tipo === "vencimento" ? this.painelVenc() : this.carregando ? `<div class="ml-load"><div class="loading-spinner"></div><div>Carregando pedidos…</div></div>` : `<div class="cc-scroll"><table class="cc-table is-confortavel pa-table">
          <colgroup><col style="width:130px"><col style="width:140px"><col><col style="width:80px"><col><col style="width:80px"><col style="width:150px"></colgroup>
          <thead><tr><th>Recebido</th><th>Tipo</th><th>Cliente</th><th>Título</th><th>Empreendimento · unidade</th><th class="is-center">Arquivos</th><th>Situação</th></tr></thead>
          <tbody>${linhas || '<tr><td colspan="7" style="text-align:center;padding:30px;white-space:normal;">Nenhum pedido para exibir.</td></tr>'}</tbody></table></div>`}
      </div>`;
      r.querySelectorAll("[data-pa-tipo]").forEach((b) => { b.onclick = () => { this.tipo = b.getAttribute("data-pa-tipo"); this.pintar(); }; });
      r.querySelectorAll("[data-pa-st]").forEach((b) => { b.onclick = () => { this.status = b.getAttribute("data-pa-st"); this.pintar(); }; });
      const bu = r.querySelector(".pa-busca"); if (bu) bu.oninput = () => { this.busca = bu.value; clearTimeout(this._t); this._t = setTimeout(() => { this.pintar(); const n = this.raiz().querySelector(".pa-busca"); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 250); };
      r.querySelector("[data-pa-recarregar]").onclick = () => this.carregar();
      r.querySelectorAll("[data-pa-id]").forEach((tr) => {
        const abrir = () => { const id = tr.getAttribute("data-pa-id"); if (id.indexOf("v:") === 0) this.abrirVenc(id.slice(2)); else this.abrir(id); };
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
      const acoes = d.fluxo
        ? ((d.erroEnvio && ["assinatura", "assinado", "sienge", "cancelado", "expirado", "concluido"].indexOf(d.etapa) < 0 ? `<button type="button" class="btn btn-outline" data-pa-acao="cadastro-reenviar">Reenviar termo</button>` : "")
          + (["cancelado", "expirado", "concluido", "sienge"].indexOf(d.etapa) < 0 && st !== "recusado" && st !== "concluido" ? `<button type="button" class="btn btn-outline" data-pa-acao="cadastro-cancelar">Cancelar pedido</button>` : "")
          + (d.etapa === "assinado" ? `<button type="button" class="btn btn-primary" data-pa-acao="cadastro-gravar">💾 Gravar no Sienge</button>` : ""))
        : p.tipo === "documento" && !d.envelopeId
        ? `<button type="button" class="btn btn-outline" data-pa-acao="em_atendimento">Em atendimento</button><button type="button" class="btn btn-outline" data-pa-acao="concluido">Concluir com resposta</button><button type="button" class="btn btn-primary" data-pa-acao="liberar">${d.modo === "assinatura" ? "✍️ Validar e enviar para assinatura" : "✅ Liberar ao cliente"}</button>`
        : p.tipo === "registro"
        ? `<button type="button" class="btn btn-outline" data-pa-acao="em_atendimento">Em atendimento</button><button type="button" class="btn btn-outline" data-pa-acao="refazer">Pedir de novo</button><button type="button" class="btn btn-primary" data-pa-acao="confirmar">✅ Confirmar registro</button>`
        : `<button type="button" class="btn btn-outline" data-pa-acao="em_atendimento">Em atendimento</button><button type="button" class="btn btn-primary" data-pa-acao="concluido">Concluir com resposta</button>`;
      const m = document.createElement("div");
      m.className = "pa-modal-fundo"; m.id = "pa-modal";
      m.innerHTML = `<div class="pa-modal" role="dialog" aria-modal="true">
        <div class="pa-modal-cab"><div><b>${esc(tipoNome(p))} · ${esc(p.cliente || "")}</b><small>título ${esc(p.titulo || "—")}${p.unidade ? " · " + esc(p.unidade) : ""}${p.empreendimento ? " · " + esc(p.empreendimento) : ""} · ${esc(dataHora(p.criado_em))}</small></div>
          <button type="button" class="btn btn-fechar" data-pa-fechar>Fechar</button></div>
        <div class="pa-modal-corpo">
          <p class="pa-st">Situação: <b>${esc(ST[st] || st)}</b>${p.atendido_por ? " · por " + esc(p.atendido_por) : ""}${p.respondido_em ? " em " + esc(dataHora(p.respondido_em)) : ""}</p>
          ${p.tipo === "registro" ? `<p class="pa-dica">O cliente informou que o lote quitado já tem escritura e registro. Confira a matrícula: ao confirmar, o app do cliente passa a mostrar "Registro ok" e não pede mais o registro. Lembre de atualizar Relacionamento › Registro.</p>` : ""}
          ${p.tipo === "documento" ? `<p class="pa-dica">${esc(d.nome || "Documento")} gerado pelo assistente do app${d.modo === "assinatura" ? " (fluxo com assinatura digital)" : ""}.
            ${d.envelopeId ? "Enviado ao cliente pela Clicksign: acompanhe em Documentos em assinatura." : d.erroClicksign ? "A Clicksign não recebeu o envio: gere e mande para assinatura pelo Integra." : d.semEmail ? "O cliente não tem e-mail no cadastro para a assinatura." : (d.faltam || []).length ? "Faltou no modelo: " + esc(d.faltam.join(", ")) + ". Não libere este arquivo: gere o documento pelo Integra e responda com Concluir." : "Confira o PDF: ao liberar, o cliente baixa em Meus pedidos e recebe o aviso."}
            ${d.terceiro ? "<br>Pessoa autorizada: " + esc(d.terceiro.nome) + " · CPF " + esc(d.terceiro.cpf) + " · " + esc(d.terceiro.telefone) : ""}</p>` : ""}
          ${d.fluxo ? htmlFluxo(d) : ""}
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
    painelVenc() {
      const b = this.busca.trim().toLowerCase();
      const L = this.venc.filter((v) => !b || [v.cliente, v.titulo, v.unidade].some((x) => String(x || "").toLowerCase().includes(b)));
      const abertas = L.filter((v) => V_ABERTAS.indexOf(v.etapa) >= 0);
      const mes = new Date().toISOString().slice(0, 7);
      const kpi = (t, n, cls) => `<div class="pa-kpi ${cls || ""}"><b>${n}</b><span>${t}</span></div>`;
      const seteDias = Date.now() - 7 * 864e5;
      const cartao = (v) => `<button type="button" class="pa-card ${v.sit || ""}" data-pa-id="v:${esc(v.id)}">
          <b title="${esc(v.cliente)}">${esc(v.cliente || "—")}</b><small>título ${esc(v.titulo)}${v.unidade ? " · " + esc(v.unidade) : ""}</small>
          <span class="pa-de-para">dia ${esc(String(v.original || "").slice(8, 10) || "?")} → <b>${esc(v.dia)}</b></span>${seloPrazo(v)}</button>`;
      const cols = V_COLS.map(([k, t]) => {
        const itens = L.filter((v) => v.etapa === k && (k !== "concluido" || Date.parse(v.concluido || v.criado) >= seteDias));
        return `<div class="pa-col"><h4>${t} <span>${itens.length}</span></h4>${itens.map(cartao).join("") || '<p class="pa-vazio">—</p>'}</div>`;
      }).join("");
      return `<div class="pa-kpis">${kpi("em aberto", abertas.length)}${kpi("vencem hoje", abertas.filter((v) => v.sit === "hoje").length, "hoje")}${kpi("atrasados", abertas.filter((v) => v.sit === "atrasado").length, "atrasado")}${kpi("concluídos no mês", L.filter((v) => v.etapa === "concluido" && String(v.concluido || "").slice(0, 7) === mes).length, "ok")}</div>
        <div class="pa-kanban">${cols}</div>`;
    },
    abrirVenc(id) {
      const v = this.venc.find((x) => String(x.id) === String(id)); if (!v) return;
      this.fechar();
      const bts = {
        assinatura: (v.assinatura === "clicksign" ? "" : '<button type="button" class="btn btn-outline" data-pv="assinado">Termo assinado (fora da Clicksign)</button>') + '<button type="button" class="btn btn-outline" data-pv="conferir">Conferir assinatura</button>',
        validar: '<button type="button" class="btn btn-primary" data-pv="validar">✅ Validar</button>',
        sienge: '<button type="button" class="btn btn-primary" data-pv="conferir">Conferir no Sienge</button>',
        finalizar: '<button type="button" class="btn btn-primary" data-pv="finalizar">Finalizar e enviar ao Sienge</button>'
      }[v.etapa] || "";
      const recusar = V_ABERTAS.indexOf(v.etapa) >= 0 ? '<button type="button" class="btn btn-outline" data-pv="recusar">Recusar</button>' : "";
      const dica = { assinatura: "Aguardando o cliente assinar o termo" + (v.assinatura === "clicksign" ? " pela Clicksign." : ": envie o termo e marque quando estiver assinado."),
        validar: "Termo assinado. Confira o pedido e valide.", sienge: "Lance o novo dia de vencimento no Sienge; o Integra percebe a troca sozinho (ou clique em Conferir no Sienge).",
        finalizar: "A troca já aparece no Sienge. Finalizar guarda o termo assinado nos anexos da unidade e avisa o cliente (e-mail e celular)." }[v.etapa] || "";
      const hist = (v.hist || []).slice().reverse().map((h) => `<li><b>${esc(V_NOME[h.etapa] || h.etapa)}</b> · ${esc(dataHora(h.em))} · ${esc(h.por || "")}${h.obs ? "<br><small>" + esc(h.obs) + "</small>" : ""}</li>`).join("");
      const m = document.createElement("div");
      m.className = "pa-modal-fundo"; m.id = "pa-modal";
      m.innerHTML = `<div class="pa-modal" role="dialog" aria-modal="true">
        <div class="pa-modal-cab"><div><b>📅 Troca de vencimento · ${esc(v.cliente || "")}</b><small>título ${esc(v.titulo)}${v.unidade ? " · " + esc(v.unidade) : ""} · ${esc(dataHora(v.criado))}</small></div>
          <button type="button" class="btn btn-fechar" data-pa-fechar>Fechar</button></div>
        <div class="pa-modal-corpo">
          <p class="pa-st">Etapa: <b>${esc(V_NOME[v.etapa] || v.etapa)}</b> ${seloPrazo(v)}</p>
          <div class="pa-vc"><div><small>Parcela de</small><b>${brD(v.original)}</b></div><i>→</i><div class="novo"><small>Passa para (dia ${esc(v.dia)})</small><b>${brD(v.novo)}</b></div></div>
          ${dica ? `<p class="pa-dica">${esc(dica)}</p>` : ""}
          ${v.erroClicksign ? `<p class="pa-erro">A Clicksign não recebeu o termo: ${esc(v.erroClicksign)}</p>` : ""}
          ${v.motivo ? `<div class="pa-msg"><small>Motivo</small>${esc(v.motivo)}</div>` : ""}
          ${v.pdf ? `<p><a class="pa-pdf" href="${esc(v.pdf)}" target="_blank" rel="noopener">📄 Termo enviado ao cliente</a>${v.assinadoEm && v.envelope ? ' · <a href="#" data-pv-assinado>📄 Termo assinado</a>' : ""}</p>` : ""}
          ${hist ? `<ol class="pa-hist">${hist}</ol>` : ""}
          ${recusar ? `<label class="pa-rot" for="pa-motivo">Motivo (para recusar; o cliente recebe)</label><textarea id="pa-motivo" class="form-control" rows="2" maxlength="300"></textarea>` : ""}
          <div class="pa-erro" id="pa-merro" hidden></div>
        </div>
        <div class="pa-modal-rod">${recusar}${bts}</div></div>`;
      document.body.appendChild(m);
      m.onclick = (e) => { if (e.target === m) this.fechar(); };
      m.querySelector("[data-pa-fechar]").onclick = () => this.fechar();
      const la = m.querySelector("[data-pv-assinado]");
      if (la) la.onclick = async (e) => { e.preventDefault(); try { const j = await apiSol({ acao: "termo-assinado", id: v.id }); if (j.url) window.open(j.url, "_blank"); } catch (er) { alert(er.message); } };
      m.querySelectorAll("[data-pv]").forEach((b) => { b.onclick = () => this.agirVenc(v, b.getAttribute("data-pv"), m, b); });
    },
    async agirVenc(v, acao, m, bt) {
      const er = m.querySelector("#pa-merro");
      const falha = (t) => { er.hidden = false; er.textContent = t; };
      const corpo = { acao, id: v.id };
      if (acao === "recusar") {
        corpo.motivo = (m.querySelector("#pa-motivo") || {}).value || "";
        if (corpo.motivo.trim().length < 5) return falha("Escreva o motivo para o cliente.");
      }
      if (acao === "finalizar" && !(typeof window.mouraConfirm === "function" ? await window.mouraConfirm("Finalizar a troca? O termo assinado vai para os anexos da unidade no Sienge e o cliente é avisado.") : confirm("Finalizar a troca?"))) return;
      bt.disabled = true;
      try {
        const j = await apiSol(corpo);
        if (j.item) { const i = this.venc.findIndex((x) => x.id === v.id); if (i >= 0) this.venc[i] = Object.assign({ fonte: "venc" }, j.item); }
        if (j.aviso) { bt.disabled = false; return falha(j.aviso); }
        this.fechar(); this.pintar();
      } catch (e) { bt.disabled = false; falha(e.message || String(e)); }
    },
    fechar() { const m = document.getElementById("pa-modal"); if (m) m.remove(); },
    async agir(p, acao, m, bt) {
      const txt = m.querySelector("#pa-resp").value.trim();
      const er = m.querySelector("#pa-merro");
      const falha = (t) => { er.hidden = false; er.textContent = t; };
      const agora = new Date().toISOString();
      let upd;
      if (acao === "cadastro-cancelar" || acao === "cadastro-reenviar") {
        if (acao === "cadastro-cancelar" && txt.length < 5) return falha("Escreva no campo de resposta o motivo para o cliente (ex.: comprovante ilegível).");
        const pergunta = acao === "cadastro-cancelar" ? "Encerrar este pedido? O cliente recebe o motivo no app." : "Reenviar o termo pela Clicksign para o e-mail que o cliente confirmou?";
        const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(pergunta) : confirm(pergunta);
        if (!ok) return;
        const rot = bt.textContent; bt.disabled = true; bt.textContent = "Aguarde…";
        try {
          const j = await apiSol(acao === "cadastro-cancelar" ? { acao, id: p.id, motivo: txt } : { acao, id: p.id });
          if (j.pedido) Object.assign(p, j.pedido);
          if (j.ok === false) { bt.disabled = false; bt.textContent = rot; return falha("A Clicksign recusou: " + (j.erro || "erro") + ". Envie à mão."); }
          this.fechar(); this.pintar();
        } catch (e) { bt.disabled = false; bt.textContent = rot; falha(e.message || String(e)); }
        return;
      }
      if (acao === "cadastro-gravar") {
        bt.disabled = true; bt.textContent = "Gravando…";
        try {
          const j = await apiSol({ acao: "cadastro-gravar", id: p.id });
          if (j.pedido) Object.assign(p, j.pedido);
          if (!j.ok) { bt.disabled = false; bt.textContent = "💾 Gravar no Sienge"; return falha("O Sienge recusou: " + (j.erro || "erro") + ". Os anexos já foram feitos; lance à mão ou tente de novo."); }
          this.fechar(); this.pintar();
        } catch (e) { bt.disabled = false; bt.textContent = "💾 Gravar no Sienge"; falha(e.message || String(e)); }
        return;
      }
      if (acao === "em_atendimento") upd = { status: "em_atendimento", atendido_por: quem() };
      else if (acao === "refazer") {
        if (txt.length < 5) return falha("Escreva o motivo para o cliente enviar de novo (ex.: a foto da página 2 ficou ilegível).");
        upd = { status: "refazer", resposta: txt, atendido_por: quem(), respondido_em: agora };
      } else if (acao === "confirmar") {
        upd = { status: "concluido", resposta: txt || "Registro do lote confirmado pelo Relacionamento. Obrigado!", atendido_por: quem(), respondido_em: agora,
          detalhe: Object.assign({}, p.detalhe || {}, { registroOk: true, confirmadoPor: quem(), confirmadoEm: agora }) };
      } else if (acao === "liberar") {
        if (((p.detalhe || {}).faltam || []).length) return falha("Faltou dado neste documento: gere pelo Integra e use Concluir com resposta.");
        // Z126: documento que vai pela Clicksign (etapa do fluxo ou Documentos padrões): o servidor envia e registra.
        if ((p.detalhe || {}).modo === "assinatura") {
          bt.disabled = true;
          try { const j = await apiSol({ acao: "doc-assinar", id: p.id }); Object.assign(p, { status: j.status, resposta: j.resposta, detalhe: j.detalhe }); this.fechar(); this.pintar(); }
          catch (e) { bt.disabled = false; falha(e.message || String(e)); }
          return;
        }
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
