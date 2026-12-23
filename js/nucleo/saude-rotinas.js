/* Segurança › Saúde das rotinas (16/12/2026).
   Lista cada rotina automática (cron da Vercel) com a última execução, a duração e a situação.
   Dados da rota /api/rotinas-saude (só administrador); a regra fica em lib/rotinas-saude.js. */
(function () {
  "use strict";
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const ROTULO = { estourou: ["Estourou o tempo", "#b42318", "#fde8e6"], erro: ["Erro", "#b42318", "#fde8e6"], atrasada: ["Não rodou", "#b54708", "#fef0dc"],
    rodando: ["Rodando", "#175cd3", "#e6effc"], aguardando: ["Aguardando 1ª execução", "#475467", "#eef0f3"], ok: ["Ok", "#067647", "#e3f5ea"] };
  const dh = (iso) => { if (!iso) return "—"; const d = new Date(iso); return d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); };
  const ha = (iso) => {
    if (!iso) return "";
    const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (m < 1) return "agora"; if (m < 60) return "há " + m + " min"; const h = Math.round(m / 60); if (h < 48) return "há " + h + " h"; return "há " + Math.round(h / 24) + " dias";
  };
  const dur = (ms) => (ms == null ? "—" : ms < 1000 ? ms + " ms" : (ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " s");

  const App = {
    dados: null, erro: "", carregando: false,
    async init() {
      this.carregando = true; this.pintar();
      try {
        const r = await fetch("/api/rotinas-saude", { headers: { Accept: "application/json" } });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erro || "Falha " + r.status);
        this.dados = j; this.erro = "";
      } catch (e) { this.dados = null; this.erro = e.message; }
      this.carregando = false; this.pintar();
    },
    async silenciar(chave, ligado, bt) {
      if (bt) bt.disabled = true;
      try {
        const r = await fetch("/api/rotinas-saude", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "silenciar", chave, ligado }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erro || "Falha " + r.status);
        if (this.dados) this.dados.silenciadas = j.silenciadas || {};
      } catch (e) { this.erro = "Não consegui silenciar: " + e.message; }
      this.pintar();
    },
    pintar() {
      const root = document.getElementById("saude-rotinas-root"); if (!root) return;
      const L = (this.dados && this.dados.lista) || [];
      const cont = (k) => L.filter((x) => k.indexOf(x.estado) >= 0).length;
      const prob = cont(["estourou", "erro", "atrasada"]);
      const kpi = (rot, n, cor) => `<div style="flex:1;min-width:150px;border:1px solid #e4e7ec;border-radius:10px;padding:10px 14px;background:#fff"><small style="color:#667085">${rot}</small><div style="font-size:22px;font-weight:700;color:${cor}">${n}</div></div>`;
      const pill = (e) => { const r = ROTULO[e] || [e, "#475467", "#eef0f3"]; return `<span style="display:inline-block;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:600;color:${r[1]};background:${r[2]};white-space:nowrap">${r[0]}</span>`; };
      const sil = (this.dados && this.dados.silenciadas) || {};
      const histHtml = (h) => (Array.isArray(h) && h.length ? h.map((e) => { const ok = Number(e.status) > 0 && Number(e.status) < 400;
        return `<span title="${esc(dh(e.fim) + " · " + dur(e.ms) + " · HTTP " + (e.status || "?"))}" style="display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:3px;background:${ok ? "#12b76a" : "#f04438"}"></span>`; }).join("") : `<span style="color:#98a2b3;font-size:12px">—</span>`);
      const silBtn = (x) => sil[x.chave]
        ? `<button type="button" class="btn btn-secondary btn-sm" data-sil="${esc(x.chave)}" data-lig="0" title="Volta a avisar hoje">Silenciada hoje · reativar</button>`
        : `<button type="button" class="btn btn-secondary btn-sm" data-sil="${esc(x.chave)}" data-lig="1" title="Não manda aviso no celular desta rotina até o fim do dia">Silenciar hoje</button>`;
      const linhas = L.map((x) => `<tr>
        <td><b>${esc(x.nome)}</b><div style="color:#667085;font-size:12px">${esc(x.chave)}</div></td>
        <td>${pill(x.estado)}${x.estado !== "ok" && x.motivo ? `<div style="color:#667085;font-size:12px;margin-top:2px">${esc(x.motivo)}</div>` : ""}</td>
        <td>${dh(x.inicio)}<div style="color:#667085;font-size:12px">${ha(x.inicio)}</div></td>
        <td class="is-right">${dur(x.ms)}</td>
        <td>${dh(x.ultimaOk)}</td>
        <td>${dh(x.proximo)}</td>
        <td>${histHtml(x.hist)}</td>
        <td>${silBtn(x)}</td></tr>`).join("");
      root.innerHTML = `<p style="color:#475467;margin:0 0 12px">Cada linha é uma rotina automática do Integra. Quando uma rotina estoura o tempo, dá erro ou não roda no horário, o ADMINISTRADOR PRINCIPAL recebe um aviso no celular (uma vez por dia para cada problema).</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">${kpi("Rotinas", L.length, "#101828")}${kpi("Com problema", prob, prob ? "#b42318" : "#067647")}${kpi("Ok", cont(["ok"]), "#067647")}${kpi("Rodando ou aguardando", cont(["rodando", "aguardando"]), "#475467")}
          <div style="display:flex;align-items:center"><button type="button" class="btn btn-secondary" id="sr-atualizar"${this.carregando ? " disabled" : ""}>${this.carregando ? "Lendo…" : "Atualizar"}</button></div></div>
        ${this.erro ? `<div class="acfg-aviso" style="color:#b42318;margin-bottom:10px">${esc(this.erro)}</div>` : ""}
        <div class="cc-scroll"><table class="cc-table"><thead><tr><th>Rotina</th><th>Situação</th><th>Última execução</th><th class="is-right">Duração</th><th>Último sucesso</th><th>Próxima prevista</th><th>Últimas 5</th><th>Aviso</th></tr></thead>
        <tbody>${linhas || `<tr><td colspan="8" class="rm-vazio">${this.carregando ? "Lendo as rotinas…" : "Nenhuma rotina registrada ainda."}</td></tr>`}</tbody></table></div>
        <p style="color:#667085;font-size:12px;margin-top:8px">Horários de Brasília. A Vercel interrompe uma rotina que passa de 60 segundos; nesse caso a linha fica como "Estourou o tempo".</p>`;
      const b = root.querySelector("#sr-atualizar"); if (b) b.onclick = () => this.init();
      root.querySelectorAll("[data-sil]").forEach((bt) => { bt.onclick = () => this.silenciar(bt.getAttribute("data-sil"), bt.getAttribute("data-lig") === "1", bt); });
    }
  };
  window.SaudeRotinasApp = App;
})();
