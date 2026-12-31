/* 10/12/2026: Contas a receber > Configurações > Score do cliente.
   Pesos do score de 0 a 1000 da ficha do cliente (js/nucleo/score-cliente.js), em settings/score_cliente
   ({ pesos: { base, pontualidade, parcelasMinimas, tetoCompras, pesoAtraso*, mesesAtrasoCautela, pctAtrasoCautela, mesesJuridicoCautela, emDia (antigo), atraso7, atraso30, atraso90, atrasoMais, quitado, adimplente, inadimplente, distrato, subJudice, passouJuridico,
   toleranciaDias, valorReferencia, fatorMin, fatorMax, multAVista }, por, em }).
   11/12/2026: parcela pesa pelo valor (fator = raiz(valor/valorReferencia), entre fatorMin e fatorMax):
   em dia ganha emDia × fator; atraso perde o peso ÷ fator. Compra à vista multiplica os pontos por multAVista.
   Campo vazio = vale o padrão. Editar exige hasFinCrAction("regras_cobranca", "editar"). */
(function () {
  const CHAVE = "score_cliente";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const CAMPOS = [
    ["base", "Ponto de partida de todo cliente"],
    ["pontualidade", "Pontualidade: pontos máximos × % do valor pago em dia (à vista conta 100%)"],
    ["parcelasMinimas", "Parcelas pagas para valer a pontualidade cheia (com menos, proporcional)"],
    ["toleranciaDias", "Dias de atraso tolerados sem perder pontos (compensação bancária)"],
    ["atraso7", "Cada parcela paga com até 7 dias de atraso (depois da tolerância)"],
    ["atraso30", "Cada parcela paga com 8 a 30 dias de atraso"],
    ["atraso90", "Cada parcela paga com 31 a 90 dias de atraso"],
    ["atrasoMais", "Cada parcela paga com mais de 90 dias de atraso"],
    ["pesoAtrasoRecente", "Peso do atraso pago nos últimos 12 meses (×)"],
    ["pesoAtraso3anos", "Peso do atraso pago entre 1 e 3 anos atrás (×)"],
    ["pesoAtrasoAntigo", "Peso do atraso pago há mais de 3 anos (×)"],
    ["quitado", "Cada lote comprado e quitado"],
    ["tetoCompras", "Máximo de pontos somados pelos lotes (quitados e em dia)"],
    ["multAVista", "Multiplicador dos pontos de compra e pagamento quando o lote foi comprado à vista"],
    ["valorReferencia", "Valor de parcela (R$) que vale o peso normal; parcela maior ganha mais e perde menos"],
    ["fatorMin", "Peso mínimo de uma parcela pelo valor (ex.: 0,5)"],
    ["fatorMax", "Peso máximo de uma parcela pelo valor (ex.: 4)"],
    ["valorLoteReferencia", "Valor do lote (R$) a partir do qual o lote quitado ganha bônus"],
    ["fatorLoteMax", "Bônus máximo pelo valor do lote quitado (×, ex.: 2)"],
    ["adimplente", "Cada lote comprado e em dia"],
    ["inadimplente", "Cada contrato em atraso hoje"],
    ["distrato", "Cada distrato"],
    ["subJudice", "Cliente no sub judice hoje"],
    ["passouJuridico", "Cliente que já passou pelo jurídico (vale um dos dois)"],
    ["mesesAtrasoCautela", "Venda com cautela: atraso de mais de 30 dias pago nos últimos N meses"],
    ["pctAtrasoCautela", "Venda com cautela: % das parcelas pagas com mais de 30 dias de atraso acima de"],
    ["pctAtrasoBom", "Com score 650 ou mais: cautela só se o % de parcelas com mais de 30 dias de atraso passar de"],
    ["qtdAtrasoRecente", "Com score 650 ou mais: cautela só com N ou mais parcelas atrasadas (+30 dias) nos últimos meses"],
    ["mesesJuridicoCautela", "Venda com cautela: passou pelo jurídico nos últimos N meses"],
    ["pctDistratoCautela", "Venda com cautela: lotes devolvidos (distrato) a partir de % dos lotes comprados"],
    ["mesesDistratoCautela", "Venda com cautela: distrato com parcela vencida nos últimos N meses"],
    ["acessorioValorCautela", "Venda com cautela: título acessório (não é lote) vencido a partir de R$ (abaixo disso, ou com score 800+, vira pendência)"],
    ["scoreDistratoObs", "Distrato recente vira só observação a partir deste score (quando os devolvidos são menos que o % de cautela)"]
  ];

  const DEC = ["fatorMin", "fatorMax", "multAVista", "fatorLoteMax", "pesoAtrasoRecente", "pesoAtraso3anos", "pesoAtrasoAntigo", "pctAtrasoCautela", "pctAtrasoBom"];
  // Só pontos ganham sinal e cor no "Padrão"; prazos, percentuais e valores ficam neutros.
  const PONTOS = ["pontualidade", "atraso7", "atraso30", "atraso90", "atrasoMais", "quitado", "adimplente", "tetoCompras", "inadimplente", "distrato", "subJudice", "passouJuridico"];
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
      // 31/12/2026 (Israel): pesos em blocos por assunto, com mais contraste; campo alterado fica destacado.
      const porK = {}; CAMPOS.forEach(([k, t]) => { porK[k] = t; });
      const usados = new Set();
      const linha = (k) => {
        usados.add(k);
        const pad = P[k], alt = cad[k] != null && cad[k] !== "";
        const pts = PONTOS.includes(k);
        const cls = !pts ? "" : pad > 0 ? " is-pos" : pad < 0 ? " is-neg" : "";
        return `<div class="sc-linha"><span class="sc-linha-t">${esc(porK[k])}</span>
          <span class="sc-linha-p${cls}">${pts && pad > 0 ? "+" : ""}${pad}</span>
          <input type="number" step="${DEC.includes(k) ? "0.1" : "1"}" data-peso="${k}" value="${alt ? esc(cad[k]) : ""}" placeholder="${pad}" class="${alt ? "is-alterado" : ""}" ${ed ? "" : "disabled"} aria-label="${esc(porK[k])}"></div>`;
      };
      const grupo = (ic, tit, ks) => {
        const lista = ks.filter((k) => porK[k] != null);
        if (!lista.length) return "";
        return `<section class="rg-card sc-grupo"><div class="rg-card-h"><h4 class="rg-card-t"><i data-lucide="${ic}"></i> ${tit}</h4></div>
          <div class="sc-cab"><span>O que conta</span><span>Padrão</span><span>Usado</span></div>${lista.map(linha).join("")}</section>`;
      };
      const blocos = [
        grupo("flag", "Ponto de partida e pontualidade", ["base", "pontualidade", "parcelasMinimas", "toleranciaDias"]),
        grupo("clock-alert", "Atrasos pagos", ["atraso7", "atraso30", "atraso90", "atrasoMais", "pesoAtrasoRecente", "pesoAtraso3anos", "pesoAtrasoAntigo"]),
        grupo("house", "Lotes", ["quitado", "adimplente", "tetoCompras", "multAVista", "valorLoteReferencia", "fatorLoteMax"]),
        grupo("scale", "Peso pelo valor da parcela", ["valorReferencia", "fatorMin", "fatorMax"]),
        grupo("triangle-alert", "Situação atual", ["inadimplente", "distrato", "subJudice", "passouJuridico"]),
        grupo("shield-alert", "Venda com cautela", ["mesesAtrasoCautela", "pctAtrasoCautela", "pctAtrasoBom", "qtdAtrasoRecente", "mesesJuridicoCautela", "pctDistratoCautela", "mesesDistratoCautela", "acessorioValorCautela", "scoreDistratoObs"])
      ];
      const resto = CAMPOS.map(([k]) => k).filter((k) => !usados.has(k));
      if (resto.length) blocos.push(grupo("list", "Outros", resto));
      const nAlt = Object.keys(cad).filter((k) => cad[k] != null && cad[k] !== "").length;
      const st = this.cfg.em ? "Salvo" + (this.cfg.por ? " por <b>" + esc(this.cfg.por) + "</b>" : "") + " em " + new Date(this.cfg.em).toLocaleString("pt-BR") + (nAlt ? " · " + nAlt + " peso(s) diferente(s) do padrão" : "") + "." : "Usando os pesos padrão.";
      box.innerHTML = `
        <div class="rg-head"><div><h3 class="rg-titulo"><i data-lucide="gauge"></i> Score do cliente</h3>
          <p class="rg-desc">Pontos do score da ficha (0 a 1000). Deixe vazio para usar o padrão.</p></div></div>
        <div class="rg-faixas"><span class="is-exc">800+ Excelente</span><span class="is-bom">650 a 799 Bom</span><span class="is-reg">450 a 649 Regular</span><span class="is-ate">300 a 449 Atenção</span><span class="is-ris">abaixo de 300 Risco alto</span></div>
        <details class="rg-dica"><summary><i data-lucide="info"></i> Como o score é calculado</summary><div>Todo cliente começa no ponto de partida e ganha pontos pelos lotes (com teto) e pela pontualidade (percentual do valor pago em dia) e perde pelos atrasos, que pesam menos quanto mais antigos. Compra à vista dobra os pontos do lote e conta 100% de pontualidade.</div></details>
        <div class="sc-barra"><span id="score-config-status" class="sc-barra-st">${st}</span>${ed ? `<button type="button" class="btn btn-primary btn-sm" id="score-config-salvar"><i data-lucide="save"></i> Salvar</button>` : ""}</div>
        <div class="sc-grupos">${blocos.join("")}</div>`;
      if (window.lucide && window.lucide.createIcons) { try { window.lucide.createIcons(); } catch (e) {} }
      box.querySelectorAll("input[data-peso]").forEach((i) => { i.oninput = () => i.classList.toggle("is-alterado", String(i.value).trim() !== ""); });
      const b = document.getElementById("score-config-salvar");
      if (b) b.onclick = () => this.salvar();
    },
    async salvar() {
      const pesos = {};
      document.querySelectorAll("#score-config-box input[data-peso]").forEach((i) => {
        const v = String(i.value).trim();
        if (v !== "" && Number.isFinite(Number(v))) pesos[i.getAttribute("data-peso")] = DEC.includes(i.getAttribute("data-peso")) ? Math.round(Number(v) * 100) / 100 : Math.round(Number(v));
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
