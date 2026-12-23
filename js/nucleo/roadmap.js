/* Suporte › Suporte agente (antigo Segurança › Roadmap; 13/12/2026): o Integra pedindo ajuda.
   No topo, as perguntas que o Pergunte ao Integra não soube responder (acao "lacunas"), com Responder (abre a janela de
   js/nucleo/pergunte-lacunas.js) e Descartar; abaixo, a fila de melhorias do Integra.
   Entram aqui as perguntas do Pergunte ao Integra que ainda não têm nada mapeado (enviadas pelo pop-up de quem responde
   as lacunas, padrão israel@), com o funcionário que perguntou, e os itens criados à mão.
   Prioridade (urgente / importante / irrelevante) e situação (novo / em andamento / feito / descartado).
   Lê e grava pelo /api/pergunte (roadmap-listar / roadmap-salvar); "feito" avisa no celular quem perguntou. */
(function () {
  "use strict";
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const data = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }); };
  const PRIO = { urgente: ["Urgente", "rm-urg"], importante: ["Importante", "rm-imp"], irrelevante: ["Irrelevante", "rm-irr"] };
  const ST = { novo: "Novo", em_andamento: "Em andamento", feito: "Feito", descartado: "Descartado" };
  const ORD_P = { urgente: 0, importante: 1, irrelevante: 2 };

  async function api(corpo) {
    const r = await fetch("/api/pergunte", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || "Falha " + r.status);
    return j;
  }

  const App = {
    itens: null, filtroP: "", filtroS: "abertos", busca: "", erro: "", aba: "perguntas",
    raiz() { return document.getElementById("roadmap-root"); },
    lacunas: [], erroLac: "",
    async abrir() {
      const el = this.raiz(); if (!el) return;
      if (!this.itens) el.innerHTML = `<div class="ml-load"><div class="loading-spinner"></div><span>Carregando o Suporte agente…</span></div>`;
      const [rm, lc] = await Promise.allSettled([api({ acao: "roadmap-listar" }), api({ acao: "lacunas" })]);
      if (rm.status === "fulfilled") { this.itens = rm.value.itens || []; this.erro = ""; } else { this.erro = rm.reason.message; this.itens = this.itens || []; }
      if (lc.status === "fulfilled") { this.lacunas = lc.value.abertas || []; this.erroLac = ""; } else { this.lacunas = []; this.erroLac = lc.reason.message; }
      const PL = window.PergunteLacunas;
      if (PL) { PL.badge(this.lacunas.length); PL.aoMudar = () => this.abrir(); }
      this.render();
    },
    htmlLacunas() {
      const L = this.lacunas;
      return `<div class="sa-lac">
        <div class="sa-lac-cab"><h4>🤔 Perguntas que o bot não soube responder <span class="sa-n">${L.length}</span></h4>
          <small>O Pergunte ao Integra não achou a resposta. Ensine onde está no Integra (print, passos ou áudio), descarte, ou mande para a fila de melhorias.</small></div>
        ${this.erroLac ? `<div class="pl-erro">${esc(this.erroLac)}</div>` : ""}
        ${L.length ? `<div class="table-responsive"><table class="cc-table is-confortavel"><thead><tr><th>Pergunta</th><th>Quem perguntou</th><th>Quando</th><th>Vezes</th><th></th></tr></thead><tbody>
          ${L.map((x) => `<tr><td class="rm-tit"><b>“${esc(x.pergunta)}”</b></td><td>${esc(x.nome || x.por || "")}</td><td>${data(x.ultima || x.em)}</td><td>${x.vezes > 1 ? x.vezes + "×" : "1"}</td>
            <td style="white-space:nowrap;text-align:right"><button type="button" class="btn btn-primary btn-sm" data-salresp="${esc(x.id)}">Responder</button> <button type="button" class="btn btn-outline btn-sm" data-saldesc="${esc(x.id)}">Descartar</button></td></tr>`).join("")}
          </tbody></table></div>` : (this.erroLac ? "" : `<div class="sa-vazio">✅ Nenhuma pergunta pendente. Quando o bot não souber responder, ela aparece aqui.</div>`)}
      </div>`;
    },
    filtrados() {
      const b = this.busca.toLowerCase();
      return this.itens.filter((x) => (!this.filtroP || x.prioridade === this.filtroP)
        && (this.filtroS === "todos" || (this.filtroS === "abertos" ? (x.status === "novo" || x.status === "em_andamento") : x.status === this.filtroS))
        && (!b || [x.titulo, x.descricao, x.origem && x.origem.nome, x.origem && x.origem.por].join(" ").toLowerCase().indexOf(b) >= 0))
        .sort((a, c) => (ORD_P[a.prioridade] ?? 3) - (ORD_P[c.prioridade] ?? 3) || String(c.criadoEm).localeCompare(String(a.criadoEm)));
    },
    render() {
      const el = this.raiz(); if (!el) return;
      const ab = this.itens.filter((x) => x.status === "novo" || x.status === "em_andamento");
      const mes = new Date().toISOString().slice(0, 7);
      const kpi = (n, rot, cls) => `<div class="rm-kpi ${cls || ""}"><b>${n}</b><span>${rot}</span></div>`;
      const chip = (grupo, v, rot) => `<button type="button" class="rm-chip${(grupo === "p" ? this.filtroP : this.filtroS) === v ? " on" : ""}" data-rmf="${grupo}:${v}">${rot}</button>`;
      const L = this.filtrados();
      el.innerHTML = `<div class="rm">
        <div class="rm-topo"><div><h3>Suporte agente: o Integra pedindo ajuda</h3><p>O que o assistente (Pergunte ao Integra) não soube responder, para você ensinar, e a fila de melhorias do Integra.</p></div></div>
        <div class="sa-abas" role="tablist">
          <button type="button" role="tab" class="sa-aba${this.aba === "perguntas" ? " on" : ""}" data-saaba="perguntas">🤔 Perguntas sem resposta <span class="sa-n">${this.lacunas.length}</span></button>
          <button type="button" role="tab" class="sa-aba${this.aba === "melhorias" ? " on" : ""}" data-saaba="melhorias">🗺️ Fila de melhorias <span class="sa-n">${ab.length}</span></button>
        </div>
        ${this.aba === "perguntas" ? this.htmlLacunas() : `
        <div class="rm-topo sa-sub"><div><h4>🗺️ Fila de melhorias</h4><p>Perguntas que dependem de algo ainda não mapeado no Integra, e outras melhorias. Quem perguntou é avisado quando o item fica pronto.</p></div>
          <button type="button" class="btn btn-primary" data-rmnovo>＋ Nova melhoria</button></div>
        ${this.erro ? `<div class="pl-erro">${esc(this.erro)}</div>` : ""}
        <div class="rm-kpis">${kpi(ab.length, "em aberto")}${kpi(ab.filter((x) => x.prioridade === "urgente").length, "urgentes", "urg")}${kpi(ab.filter((x) => x.prioridade === "importante").length, "importantes", "imp")}${kpi(this.itens.filter((x) => x.status === "feito" && String(x.feitoEm || "").slice(0, 7) === mes).length, "feitos no mês", "ok")}</div>
        <div class="rm-filtros">
          <div>${chip("s", "abertos", "Em aberto")}${chip("s", "feito", "Feitos")}${chip("s", "descartado", "Descartados")}${chip("s", "todos", "Todos")}</div>
          <div>${chip("p", "", "Todas as prioridades")}${chip("p", "urgente", "🔴 Urgente")}${chip("p", "importante", "🟠 Importante")}${chip("p", "irrelevante", "⚪ Irrelevante")}</div>
          <input type="search" class="form-control" id="rm-busca" placeholder="Buscar…" value="${esc(this.busca)}">
        </div>
        <div class="table-responsive"><table class="cc-table is-confortavel rm-tab"><thead><tr><th>Prioridade</th><th>Melhoria</th><th>Quem pediu</th><th>Vezes</th><th>Criado em</th><th>Previsão</th><th>Situação</th></tr></thead><tbody>
        ${L.length ? L.map((x) => `<tr data-rmid="${esc(x.id)}" class="${x.prioridade === "urgente" && x.status !== "feito" ? "is-alerta" : ""}">
          <td><span class="rm-selo ${(PRIO[x.prioridade] || [])[1] || ""}">${esc((PRIO[x.prioridade] || [x.prioridade])[0])}</span></td>
          <td class="rm-tit"><b>${esc(x.titulo)}</b>${x.origem && x.origem.tipo === "pergunte" ? ` <small class="rm-orig">Pergunte ao Integra</small>` : ""}</td>
          <td>${esc((x.origem && (x.origem.nome || x.origem.por)) || x.criadoPor || "")}</td>
          <td>${x.origem && x.origem.vezes ? x.origem.vezes : ""}</td>
          <td>${data(x.criadoEm)}</td>
          <td>${x.previsao ? esc(x.previsao.split("-").reverse().join("/")) : ""}</td>
          <td><span class="rm-st rm-st-${x.status}">${ST[x.status] || x.status}</span></td></tr>`).join("") : `<tr><td colspan="7" class="rm-vazio">Nenhum item com esses filtros.</td></tr>`}
        </tbody></table></div>`}</div>`;
      el.querySelectorAll("[data-saaba]").forEach((b) => { b.onclick = () => { this.aba = b.getAttribute("data-saaba"); this.render(); }; });
      el.querySelectorAll("[data-rmf]").forEach((b) => { b.onclick = () => { const [g, v] = b.getAttribute("data-rmf").split(":"); if (g === "p") this.filtroP = v; else this.filtroS = v; this.render(); }; });
      const bu = el.querySelector("#rm-busca"); if (bu) bu.oninput = () => { this.busca = bu.value; clearTimeout(this._t); this._t = setTimeout(() => { this.render(); const n = this.raiz().querySelector("#rm-busca"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
      const bn = el.querySelector("[data-rmnovo]"); if (bn) bn.onclick = () => this.modal(null);
      el.querySelectorAll("[data-salresp]").forEach((b) => { b.onclick = () => {
        const x = this.lacunas.find((l) => l.id === b.getAttribute("data-salresp"));
        if (window.PergunteLacunas) window.PergunteLacunas.responder(x);
      }; });
      el.querySelectorAll("[data-saldesc]").forEach((b) => { b.onclick = async () => {
        if (!confirm("Descartar esta pergunta? Ela sai da lista e não ensina o assistente.")) return;
        b.disabled = true;
        try { await window.PergunteLacunas.descartar(b.getAttribute("data-saldesc")); this.abrir(); }
        catch (e) { b.disabled = false; alert(e.message); }
      }; });
      el.querySelectorAll("[data-rmid]").forEach((tr) => { tr.onclick = () => this.modal(this.itens.find((x) => x.id === tr.getAttribute("data-rmid"))); });
    },
    modal(it) {
      const novo = !it;
      it = it || { prioridade: "importante", status: "novo", notas: [] };
      const o = it.origem || {};
      const m = document.createElement("div");
      m.className = "pl-ov"; m.id = "rm-modal";
      m.innerHTML = `<div class="pl-box" role="dialog" aria-modal="true">
        <div class="pl-cab"><div style="flex:1;min-width:0"><h3>${novo ? "Nova melhoria" : "Melhoria do Roadmap"}</h3>${novo ? "" : `<div class="pl-sub">Criado em ${data(it.criadoEm)} por ${esc(it.criadoPor || "")}</div>`}</div>
          <button type="button" class="btn btn-fechar" data-rmx>Fechar</button></div>
        <div class="pl-corpo">
          ${o.tipo === "pergunte" ? `<div class="pl-perg"><b>“${esc(o.pergunta)}”</b><small>Perguntado por ${esc(o.nome || o.por)}${o.vezes > 1 ? ` · ${o.vezes} vezes por ${(o.quem || []).length} pessoa(s)` : ""} · ${data(o.em)}</small></div>` : ""}
          <label class="pl-rot" for="rm-t">Título</label><input id="rm-t" class="form-control" maxlength="200" value="${esc(it.titulo || "")}">
          <label class="pl-rot" for="rm-d">Descrição <span>o que precisa ser feito, de onde vem o dado</span></label><textarea id="rm-d" class="form-control" rows="3" maxlength="2000">${esc(it.descricao || "")}</textarea>
          <label class="pl-rot">Prioridade</label><div class="pl-prios">${Object.keys(PRIO).map((k) => `<button type="button" class="pl-prio${it.prioridade === k ? " on" : ""}" data-rmp="${k}">${PRIO[k][0]}</button>`).join("")}</div>
          <label class="pl-rot" for="rm-pv">Previsão de entrega <span>opcional: o assistente informa a quem perguntar de novo</span></label><input id="rm-pv" type="date" class="form-control" style="max-width:200px" value="${esc(it.previsao || "")}">
          <label class="pl-rot">Situação</label><div class="pl-prios">${Object.keys(ST).map((k) => `<button type="button" class="pl-prio${it.status === k ? " on" : ""}" data-rms="${k}">${ST[k]}</button>`).join("")}</div>
          ${(it.notas || []).length ? `<label class="pl-rot">Histórico</label><ul class="rm-notas">${it.notas.slice().reverse().map((n) => `<li><small>${data(n.em)} · ${esc(String(n.por || "").split("@")[0])}</small>${esc(n.texto)}</li>`).join("")}</ul>` : ""}
          <label class="pl-rot" for="rm-n">${novo ? "Observação" : "Nova anotação"} <span>opcional</span></label><textarea id="rm-n" class="form-control" rows="2" maxlength="1000"></textarea>
          <div id="rm-erro" class="pl-erro" hidden></div>
        </div>
        <div class="pl-rod"><span style="flex:1"></span><button type="button" class="btn btn-primary" data-rmok>Salvar</button></div></div>`;
      document.body.appendChild(m);
      let prio = it.prioridade, st = it.status;
      const $ = (s) => m.querySelector(s);
      m.querySelectorAll("[data-rmp]").forEach((b) => { b.onclick = () => { prio = b.getAttribute("data-rmp"); m.querySelectorAll("[data-rmp]").forEach((y) => y.classList.toggle("on", y === b)); }; });
      m.querySelectorAll("[data-rms]").forEach((b) => { b.onclick = () => { st = b.getAttribute("data-rms"); m.querySelectorAll("[data-rms]").forEach((y) => y.classList.toggle("on", y === b)); }; });
      $("[data-rmx]").onclick = () => m.remove();
      $("[data-rmok]").onclick = async (ev) => {
        const b = ev.target, er = $("#rm-erro");
        b.disabled = true; er.hidden = true;
        try {
          const o2 = await api({ acao: "roadmap-salvar", id: it.id || "", titulo: $("#rm-t").value.trim(), descricao: $("#rm-d").value.trim(), prioridade: prio, status: st, previsao: $("#rm-pv").value || "", nota: $("#rm-n").value.trim() });
          const i = this.itens.findIndex((x) => x.id === o2.item.id);
          if (i >= 0) this.itens[i] = o2.item; else this.itens.unshift(o2.item);
          m.remove(); this.render();
          if (typeof window.showToast === "function") window.showToast(st === "feito" && it.status !== "feito" && o.quem && o.quem.length ? "Salvo. Quem perguntou foi avisado." : "Salvo.", "success");
        } catch (e) { er.hidden = false; er.textContent = e.message; b.disabled = false; }
      };
    }
  };
  window.RoadmapApp = App;
  document.addEventListener("tabChanged", (e) => { if (e.detail === "roadmap") App.abrir(); });
  // Carregado sob demanda depois da troca de aba: abre na hora se a aba já está visível.
  const pane = document.getElementById("tab-roadmap");
  if (pane && pane.style.display !== "none") App.abrir();
})();
