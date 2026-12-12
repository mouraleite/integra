/* Regra do app de vistoria no Integra (11/12/2026). Usa js/engenharia/vistoria-regra.js (window.VistoriaRegra).
   - Engenharia › Vistoria: botão "Regra do app de vistoria" (administrador) com a chave e os parâmetros. Ao salvar,
     grava junto o gatilho (régua), a recorrência e o mapa centro de custo -> cidade/empreendimento para a rotina.
   - atribuicao(): dados do app com prazo em dias úteis; avisar(ids): push ao vistoriador (/api/vistoria-app).
   - Pedido pela ficha com a regra ligada: vai direto ao app do vistoriador da cidade (construcao.js).
   - Pop-up "Vistoria finalizada": botão Visualizar abre a ficha do cliente na aba Construção. */
(function () {
  "use strict";
  const R = () => window.VistoriaRegra;
  let cache = null, cacheEm = 0;

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const usuarioAtual = () => (window.AppState && AppState.currentUser) || {};
  const ehAdmin = () => /ADMINISTRADOR/.test(String(usuarioAtual().profile_name || "").toUpperCase());

  async function ler(fresco) {
    if (!R()) return null;
    if (cache && !fresco && Date.now() - cacheEm < 60000) return cache;
    try {
      const snap = await window.DadosNucleo.lerConfig(R().DOC, R().COLECAO, { fresco: true });
      cache = R().lerRegra(snap && snap.exists && snap.exists() ? snap.data() : null);
    } catch (e) {
      cache = R().lerRegra(null);
    }
    cacheEm = Date.now();
    return cache;
  }

  function atribuicao(vistoriador, regra, por) {
    const agora = new Date();
    return {
      responsavelEmail: vistoriador.email, responsavelNome: vistoriador.nome,
      atribuidoEm: agora.toISOString(), atribuidoPor: por || "",
      prazo: R().prazoDe(R().dataIso(agora), regra), origemAuto: false, avisos: []
    };
  }

  function usuariosCrm() {
    try {
      if (typeof window.getCrmUsersCached === "function") return window.getCrmUsersCached() || [];
      return JSON.parse(localStorage.getItem("crm_users") || "[]") || [];
    } catch (e) { return []; }
  }

  async function vistoriadorDaCidade(cidade) {
    const carga = {};
    try {
      const abertas = await window.DadosEngenharia.tabela("vistorias").listar({ filtros: [["status", "eq", "aguardando_fotos"]] });
      (abertas || []).forEach((v) => { const e = v.app && v.app.responsavelEmail; if (e) carga[e] = (carga[e] || 0) + 1; });
    } catch (e) {}
    return R().escolherVistoriador(cidade, usuariosCrm(), carga);
  }

  async function avisar(ids) {
    const lista = (ids || []).filter(Boolean);
    if (!lista.length) return null;
    try {
      const r = await fetch("/api/vistoria-app", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "avisar", ids: lista }) });
      return r.ok ? await r.json() : null;
    } catch (e) { return null; }
  }

  /* ---------- Cartão da regra ---------- */
  function mapaCcs() {
    const out = {};
    const lista = (window.AppState && Array.isArray(AppState.cachedCostCenters)) ? AppState.cachedCostCenters : [];
    lista.forEach((cc) => {
      const id = String(cc.id || "");
      const nome = String(cc.name || "").trim();
      if (!id || !nome) return;
      let cidade = nome.includes("-") ? nome.split("-")[0].trim().toUpperCase() : nome.toUpperCase();
      if (id === "14201" || nome.toUpperCase().includes("ARAÇARI")) cidade = "ARAÇARIGUAMA";
      out[id] = { cidade, empreendimento: nome.includes("-") ? nome.slice(nome.indexOf("-") + 1).trim() : nome };
    });
    return out;
  }

  async function abrir() {
    const r = await ler(true);
    if (!r) return alert("Regra do app de vistoria indisponível.");
    let modal = document.getElementById("modal-vistoria-app-regra");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "modal-vistoria-app-regra";
      modal.className = "var-modal-fundo";
      modal.style.cssText = "position:fixed; inset:0; background:rgba(15,23,42,0.55); z-index:100000; display:flex; align-items:flex-start; justify-content:center; overflow:auto; padding:28px 16px;";
      document.body.appendChild(modal);
    }
    const admin = ehAdmin();
    const dis = admin ? "" : " disabled";
    const campo = (id, rotulo, valor, ajuda) => `<label class="var-campo"><span>${rotulo}</span><input type="number" id="var-${id}" value="${esc(valor)}" min="0"${dis}><small>${ajuda}</small></label>`;
    modal.innerHTML = `
      <div class="var-card">
        <div class="var-topo">
          <div><h2>Regra do app de vistoria</h2>
            <p>${r.atualizadoEm ? "Última alteração: " + esc(new Date(r.atualizadoEm).toLocaleString("pt-BR")) + (r.atualizadoPor ? " por " + esc(r.atualizadoPor) : "") : "Ainda não salva."}</p></div>
          <button type="button" class="btn btn-fechar" onclick="document.getElementById('modal-vistoria-app-regra').remove()">Fechar</button>
        </div>
        <label class="moura-switch var-chave">
          <input type="checkbox" id="var-ligada"${r.ligada ? " checked" : ""}${dis}>
          <span class="moura-switch-track" aria-hidden="true"></span>
          <span class="moura-switch-text">${r.ligada ? "Ligada: o sistema gera as vistorias e o envio ao Sienge é automático" : "Desligada: link e OK do back-office como hoje"}</span>
        </label>
        <div class="var-grade">
          ${campo("prazo", "Prazo do vistoriador (dias úteis)", r.prazoDiasUteis, "Contado da atribuição, sem feriados.")}
          <label class="var-campo"><span>Avisos (dias úteis restantes)</span><input type="text" id="var-avisos" value="${esc(r.avisosDiasUteis.join(", "))}"${dis}><small>Push no celular quando faltar isso.</small></label>
          ${campo("lote", "Lote mínimo para disparar", r.loteMinimo, "Lotes no gatilho para gerar as vistorias.")}
          ${campo("espera", "Espera máxima (dias úteis)", r.esperaMaxDiasUteis, "Dispara mesmo sem o lote mínimo.")}
          ${campo("janela", "Janela de antecipação (dias)", r.janelaDias, "Inclui quem chega ao gatilho nesse prazo…")}
          ${campo("pmp", "PMP mínimo (dias)", r.pmpMinimo, "…e costuma pagar com esse atraso médio (3 meses).")}
        </div>
        <div class="var-regras">
          <strong>Como funciona com a chave ligada</strong>
          <ul>
            <li>Gatilho e recorrência são os da Vistoria (atraso ≥ ${esc(window._vcGetThresholdPublico ? window._vcGetThresholdPublico() : r.gatilhoDias)} dias; vistoriado há menos de ${esc(window._vcGetRecurrencePublico ? window._vcGetRecurrencePublico() : r.recorrenciaDias)} dias fica fora). Lote com construção constatada sai do ciclo.</li>
            <li>Nos dias úteis o sistema junta os lotes no gatilho e, ao atingir o lote mínimo (ou a espera máxima), manda para o vistoriador da cidade, junto com os que chegam ao gatilho na janela e têm PMP alto.</li>
            <li>Cada vistoria tem prazo de ${esc(r.prazoDiasUteis)} dias úteis, com aviso no celular quando faltam ${esc(r.avisosDiasUteis.join(" e "))}.</li>
            <li>Vistoria automática de cliente que pagou tudo é dispensada. A pedida por alguém fica, com a etiqueta "cliente já pagou tudo".</li>
            <li>O pedido pela ficha vai direto ao app, sem passar pelo back-office.</li>
            <li>Respondida a vistoria, as fotos vão sozinhas ao Sienge, sem o OK do back-office. Só quem pediu manualmente recebe o aviso.</li>
          </ul>
        </div>
        ${admin ? `<div class="var-acoes"><button type="button" class="btn btn-primary" id="var-salvar">Salvar</button></div>` : `<p class="var-obs">Só o administrador altera a regra.</p>`}
        <div id="var-ck" class="var-ck"><p class="var-obs">Carregando o check list de lotes do estoque…</p></div>
      </div>`;
    const sw = modal.querySelector("#var-ligada");
    if (sw) sw.addEventListener("change", () => {
      modal.querySelector(".var-chave .moura-switch-text").textContent = sw.checked
        ? "Ligada: o sistema gera as vistorias e o envio ao Sienge é automático" : "Desligada: link e OK do back-office como hoje";
    });
    const btn = modal.querySelector("#var-salvar");
    if (btn) btn.addEventListener("click", () => salvar(modal, r));
    checklist(modal.querySelector("#var-ck"), admin);
  }

  /* 13/12/2026: configuração do Check list de lotes do estoque (saiu do app do celular, fica só aqui no Integra).
     Mesma rota do app: /api/checklist-estoque (GET → { cfg }, POST { acao: "config" | "rodar" }, só administrador). */
  async function apiChecklist(metodo, corpo) {
    const r = await fetch("/api/checklist-estoque", { method: metodo, headers: corpo ? { "Content-Type": "application/json" } : {}, body: corpo ? JSON.stringify(corpo) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Falha " + r.status);
    return j;
  }
  async function checklist(el, admin, msg) {
    if (!el) return;
    let d;
    try { d = await apiChecklist("GET"); } catch (e) { el.innerHTML = `<p class="var-obs">Check list de lotes do estoque indisponível: ${esc(e.message)}</p>`; return; }
    const c = d.cfg || {}, dis = admin ? "" : " disabled";
    const txt = (on) => on ? "Ligado: cria as vistorias de rotina dos lotes do estoque" : "Desligado: nenhuma vistoria de rotina é criada";
    const campo = (id, rotulo, valor, ajuda, extra) => `<label class="var-campo"><span>${rotulo}</span><input type="number" id="vck-${id}" value="${esc(valor)}" ${extra || ""}${dis}><small>${ajuda}</small></label>`;
    el.innerHTML = `
      <h3 class="var-ck-tit">Check list de lotes do estoque</h3>
      <label class="moura-switch var-chave">
        <input type="checkbox" id="vck-ligado"${c.ligado ? " checked" : ""}${dis}>
        <span class="moura-switch-track" aria-hidden="true"></span>
        <span class="moura-switch-text">${txt(c.ligado)}</span>
      </label>
      <div class="var-grade">
        ${campo("rec", "Repetir a cada (dias)", c.recorrenciaDias, "Nova vistoria do lote depois desse prazo.", 'min="15" max="365"')}
        ${campo("prazo", "Prazo para fotografar (dias úteis)", c.prazoDiasUteis, "Contado da criação da vistoria.", 'min="1" max="60"')}
        ${campo("max", "Lotes novos por dia (no máximo)", c.maxPorDia, "Para não criar tudo de uma vez.", 'min="1" max="300"')}
        <label class="var-campo"><span>Responsável</span><input type="text" id="vck-resp" value="${esc(c.responsavel || "ADM")}" placeholder="ADM ou e-mail"${dis}><small>ADM = os administradores recebem o aviso no celular.</small></label>
      </div>
      <p class="var-obs">Lotes disponíveis e de reserva técnica de empreendimentos sem obra em andamento. As fotos são tiradas no app (Estoque › Check list de lotes) e vão aos anexos da unidade no Sienge.</p>
      ${msg ? `<p class="var-obs"><b>${esc(msg)}</b></p>` : ""}
      ${admin ? `<div class="var-acoes">${c.ligado ? `<button type="button" class="btn btn-outline" id="vck-rodar">Gerar as vistorias agora</button>` : ""}<button type="button" class="btn btn-primary" id="vck-salvar">Salvar check list</button></div>` : ""}`;
    const sw = el.querySelector("#vck-ligado");
    if (sw) sw.addEventListener("change", () => { el.querySelector(".moura-switch-text").textContent = txt(sw.checked); });
    const v = (id) => el.querySelector("#vck-" + id).value;
    const sv = el.querySelector("#vck-salvar");
    if (sv) sv.addEventListener("click", async () => {
      sv.disabled = true; sv.textContent = "Salvando…";
      const cfg = { ligado: sw.checked, recorrenciaDias: Number(v("rec")), prazoDiasUteis: Number(v("prazo")), maxPorDia: Number(v("max")), responsavel: String(v("resp")).trim() || "ADM" };
      let m = "Check list salvo.";
      try { await apiChecklist("POST", { acao: "config", cfg }); } catch (e) { m = e.message; }
      checklist(el, admin, m);
    });
    const rd = el.querySelector("#vck-rodar");
    if (rd) rd.addEventListener("click", async () => {
      rd.disabled = true; rd.textContent = "Gerando…";
      let m;
      try { const o = await apiChecklist("POST", { acao: "rodar" }); m = o.nada || ("Criadas " + (o.criadas || 0) + " vistorias (" + (o.devidos || 0) + " lotes devidos)."); } catch (e) { m = e.message; }
      checklist(el, admin, m);
    });
  }

  async function salvar(modal, anterior) {
    const v = (id) => modal.querySelector("#var-" + id).value;
    const ligada = modal.querySelector("#var-ligada").checked;
    if (ligada && !anterior.ligada && !confirm("Ligar a regra do app de vistoria?\n\nO sistema passa a gerar as vistorias, o pedido da ficha vai direto ao app e o envio ao Sienge fica automático, sem o OK do back-office.")) return;
    const u = usuarioAtual();
    const dados = R().lerRegra({
      ligada, prazoDiasUteis: v("prazo"), avisosDiasUteis: String(v("avisos")).split(/[,;\s]+/).filter(Boolean),
      loteMinimo: v("lote"), esperaMaxDiasUteis: v("espera"), janelaDias: v("janela"), pmpMinimo: v("pmp"),
      gatilhoDias: typeof window._vcGetThresholdPublico === "function" ? window._vcGetThresholdPublico() : anterior.gatilhoDias,
      recorrenciaDias: typeof window._vcGetRecurrencePublico === "function" ? window._vcGetRecurrencePublico() : anterior.recorrenciaDias,
      ccs: Object.assign({}, anterior.ccs, mapaCcs())
    });
    dados.atualizadoEm = new Date().toISOString();
    dados.atualizadoPor = String(u.name || u.email || "");
    try {
      await window.DadosNucleo.gravarConfig(R().DOC, dados, {}, R().COLECAO);
      cache = dados; cacheEm = Date.now();
      modal.remove();
      alert(ligada ? "Regra do app de vistoria LIGADA." : "Regra salva. A chave continua desligada.");
    } catch (e) {
      alert("Não foi possível salvar a regra: " + (e.message || e));
    }
  }

  /** Sem o gatilho/recorrência atualizados na regra, a rotina usaria os padrões: mantém em dia quando o admin abre a tela. */
  async function sincronizarParametros() {
    const r = await ler(true);
    if (!r || !ehAdmin()) return;
    const g = typeof window._vcGetThresholdPublico === "function" ? window._vcGetThresholdPublico() : r.gatilhoDias;
    const rec = typeof window._vcGetRecurrencePublico === "function" ? window._vcGetRecurrencePublico() : r.recorrenciaDias;
    const ccs = mapaCcs();
    const mudouCc = Object.keys(ccs).some((k) => !r.ccs[k] || r.ccs[k].cidade !== ccs[k].cidade);
    if (g === r.gatilhoDias && rec === r.recorrenciaDias && !mudouCc) return;
    try {
      await window.DadosNucleo.gravarConfig(R().DOC, { gatilhoDias: g, recorrenciaDias: rec, ccs: Object.assign({}, r.ccs, ccs) }, { merge: true }, R().COLECAO);
      cache = null;
    } catch (e) {}
  }

  /** Avisos para o back-office: regra ligada, vistoria sem vistoriador na cidade e fotos pendentes de envio ao Sienge. */
  async function mostrarAvisos(el) {
    if (!el) return;
    el.innerHTML = "";
    const r = await ler();
    if (!r || !r.ligada) return;
    const T = window.DadosEngenharia.tabela("vistorias");
    let sem = [], pend = [];
    try {
      sem = ((await T.listar({ filtros: [["status", "eq", "solicitada"]] })) || []).filter((v) => v.semVistoriador);
      pend = ((await T.listar({ filtros: [["closed_by", "eq", "automatico"]] })) || []).filter((v) => v.siengePendente);
    } catch (e) { return; }
    const cidades = [...new Set(sem.map((v) => v.cidade || "?"))];
    const partes = [`<span class="vc-regra-chip vc-regra-ligada">Regra do app ligada</span>`];
    if (sem.length) partes.push(`<span class="vc-regra-chip vc-regra-alerta">${sem.length} sem vistoriador no app para ${esc(cidades.join(", "))}</span>`);
    if (pend.length) partes.push(`<span class="vc-regra-chip vc-regra-alerta">${pend.length} com fotos pendentes de envio ao Sienge</span>`);
    el.innerHTML = partes.join("");
  }

  /* ---------- Visualizar (pop-up de vistoria finalizada) ---------- */
  async function visualizar(vistoriaId) {
    try {
      const v = await window.DadosEngenharia.tabela("vistorias").obter(String(vistoriaId));
      if (!v || !v.customerId) return alert("Não encontrei o cliente desta vistoria.");
      if (typeof window.fecharAvisoVistoriaSolicitante === "function") await window.fecharAvisoVistoriaSolicitante();
      window.openCustomerFromRelacionamento(v.customerId, v.contractId, v.titulo || v.tituloKey);
      let tentativas = 0;
      const ir = () => {
        const aba = document.querySelector("[onclick*=\"tab-construcao\"]");
        if (aba && typeof window.switchCustomerTab === "function") return window.switchCustomerTab("tab-construcao");
        if (++tentativas < 20) setTimeout(ir, 500);
      };
      setTimeout(ir, 800);
    } catch (e) {
      alert("Não foi possível abrir a ficha: " + (e.message || e));
    }
  }

  window.VistoriaAppRegra = { ler, atribuicao, vistoriadorDaCidade, avisar, abrir, sincronizarParametros, mostrarAvisos, visualizar, ehAdmin };
})();
