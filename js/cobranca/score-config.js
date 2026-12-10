/* 10/12/2026: Contas a receber > Configurações > Score do cliente.
   Pesos do score de 0 a 1000 da ficha do cliente (js/nucleo/score-cliente.js), em settings/score_cliente
   ({ pesos: { base, emDia, atraso7, atraso30, atraso90, atrasoMais, quitado, adimplente, inadimplente, distrato, subJudice, passouJuridico }, por, em }).
   Campo vazio = vale o padrão. Editar exige hasFinCrAction("regras_cobranca", "editar"). */
(function () {
  const CHAVE = "score_cliente";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const CAMPOS = [
    ["base", "Ponto de partida de todo cliente"],
    ["emDia", "Cada parcela paga em dia ou antecipada"],
    ["atraso7", "Cada parcela paga com 1 a 7 dias de atraso"],
    ["atraso30", "Cada parcela paga com 8 a 30 dias de atraso"],
    ["atraso90", "Cada parcela paga com 31 a 90 dias de atraso"],
    ["atrasoMais", "Cada parcela paga com mais de 90 dias de atraso"],
    ["quitado", "Cada lote comprado e quitado"],
    ["adimplente", "Cada lote comprado e em dia"],
    ["inadimplente", "Cada contrato em atraso hoje"],
    ["distrato", "Cada distrato"],
    ["subJudice", "Cliente no sub judice hoje"],
    ["passouJuridico", "Cliente que já passou pelo jurídico (vale um dos dois)"]
  ];

  const App = {
    cfg: { pesos: {} },
    podeEditar() { return typeof window.hasFinCrAction !== "function" || window.hasFinCrAction("regras_cobranca", "editar"); },
    async carregar() {
      try {
        const snap = await DadosNucleo.lerSetting(CHAVE);
        this.cfg = Object.assign({ pesos: {} }, (snap && snap.exists && snap.exists() && snap.data()) || {});
      } catch (e) { console.warn("[Score do cliente]", e); }
    },
    async render() {
      const box = document.getElementById("score-config-box"); if (!box) return;
      await this.carregar();
      const SC = window.ScoreCliente; if (!SC) { box.textContent = "Recarregue a página."; return; }
      const P = SC.PESOS, ed = this.podeEditar(), cad = this.cfg.pesos || {};
      box.innerHTML = `
        <p class="hon-internos-intro">Score do cliente na ficha (de 0 a 1000): todo cliente começa no ponto de partida e ganha ou perde pontos por parcela paga e por lote. Faixas: 800+ Excelente · 650 a 799 Bom · 450 a 649 Regular · 300 a 449 Atenção · abaixo de 300 Risco alto. Deixe o campo vazio para usar o padrão.</p>
        <section class="alcada-card hon-internos-card">
          <table style="width:100%;border-collapse:collapse;font-size:.9rem">
            <thead><tr style="text-align:left;color:#64748b"><th style="padding:8px">O que conta</th><th style="padding:8px">Padrão</th><th style="padding:8px">Pontos usados</th></tr></thead>
            <tbody>${CAMPOS.map(([k, t]) => `<tr style="border-top:1px solid #e5e7eb">
              <td style="padding:8px">${esc(t)}</td><td style="padding:8px">${P[k] > 0 && k !== "base" ? "+" : ""}${P[k]}</td>
              <td style="padding:8px"><input type="number" step="1" data-peso="${k}" value="${cad[k] != null && cad[k] !== "" ? esc(cad[k]) : ""}" placeholder="${P[k]}" style="width:110px" ${ed ? "" : "disabled"}></td></tr>`).join("")}</tbody>
          </table>
          ${ed ? `<div style="display:flex;justify-content:flex-end;margin-top:12px"><button type="button" class="btn btn-primary btn-sm" id="score-config-salvar">Salvar</button></div>` : ""}
        </section>
        <p id="score-config-status" class="hon-internos-status">${this.cfg.em ? "Salvo" + (this.cfg.por ? " por " + esc(this.cfg.por) : "") + " em " + new Date(this.cfg.em).toLocaleString("pt-BR") + "." : "Usando os pesos padrão."}</p>`;
      const b = document.getElementById("score-config-salvar");
      if (b) b.onclick = () => this.salvar();
    },
    async salvar() {
      const pesos = {};
      document.querySelectorAll("#score-config-box input[data-peso]").forEach((i) => {
        const v = String(i.value).trim();
        if (v !== "" && Number.isFinite(Number(v))) pesos[i.getAttribute("data-peso")] = Math.round(Number(v));
      });
      const u = (window.AppState && AppState.currentUser) || {};
      const novo = { pesos, por: u.name || u.nome || u.email || "", em: new Date().toISOString() };
      const st = document.getElementById("score-config-status");
      try {
        await DadosNucleo.gravarSetting(CHAVE, novo);
        this.cfg = novo;
        if (window.ScoreCliente) window.ScoreCliente.definirPesos(pesos);
        await this.render();
      } catch (e) { if (st) st.textContent = "Não foi possível salvar: " + (e.message || e); }
    }
  };
  window.ScoreConfig = App;
})();
