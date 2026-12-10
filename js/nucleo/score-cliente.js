/* 10/12/2026: score do cliente de 0 a 1000, um só para a ficha (aba Comportamento, cartão do score e banner
   "Perfil Analítico"). Começa em 500 e soma/tira por parcela e por contrato:
   - parcela paga em dia ou antecipada: +2; paga com atraso: 1–7 dias −1, 8–30 −3, 31–90 −6, mais de 90 −10;
   - lote quitado: +60; lote comprado e em dia: +30; contrato em atraso hoje: −40; distrato: −120.
   Faixas: 800+ Excelente, 650–799 Bom, 450–649 Regular, 300–449 Atenção, abaixo de 300 Risco alto.
   Pesos padrão aqui; a equipe pode trocar em Contas a receber > Configurações > Score do cliente (settings/score_cliente).
   Funciona no navegador (window.ScoreCliente) e no node (testes). */
(function (raiz, fabrica) {
  const M = fabrica();
  if (typeof module === "object" && module.exports) module.exports = M;
  if (raiz) raiz.ScoreCliente = M;
})(typeof window !== "undefined" ? window : null, function () {
  const PESOS = {
    base: 500, emDia: 2, atraso7: -1, atraso30: -3, atraso90: -6, atrasoMais: -10,
    quitado: 60, adimplente: 30, inadimplente: -40, distrato: -120
  };
  const FAIXAS = [
    { min: 800, nome: "Excelente", cor: "#15803d", grad: "linear-gradient(135deg, #105436, #1a7a50)", risco: "low" },
    { min: 650, nome: "Bom", cor: "#0d9488", grad: "linear-gradient(135deg, #0f766e, #14b8a6)", risco: "low" },
    { min: 450, nome: "Regular", cor: "#2563eb", grad: "linear-gradient(135deg, #0d6efd, #0dcaf0)", risco: "medium" },
    { min: 300, nome: "Atenção", cor: "#d97706", grad: "linear-gradient(135deg, #fd7e14, #ffc107)", risco: "medium" },
    { min: -Infinity, nome: "Risco alto", cor: "#dc2626", grad: "linear-gradient(135deg, #dc3545, #b02a37)", risco: "high" }
  ];
  let pesosSalvos = null;

  function pesos(extra) {
    const p = Object.assign({}, PESOS);
    [pesosSalvos, extra].forEach((o) => {
      if (!o || typeof o !== "object") return;
      Object.keys(PESOS).forEach((k) => { const v = Number(o[k]); if (o[k] !== "" && o[k] != null && Number.isFinite(v)) p[k] = v; });
    });
    return p;
  }
  const faixaDe = (score) => FAIXAS.find((f) => score >= f.min);

  // contratos: [{ situacao: "quitado"|"distratado"|"adimplente"|"inadimplente", parcelas: [dias, ...] }]
  // dias = data do recebimento − vencimento (≤ 0 = em dia ou antecipada). Distratos não contam parcelas.
  function calcular(contratos, extra) {
    const p = pesos(extra);
    const n = { emDia: 0, atraso7: 0, atraso30: 0, atraso90: 0, atrasoMais: 0, quitado: 0, adimplente: 0, inadimplente: 0, distrato: 0 };
    (contratos || []).forEach((c) => {
      const sit = String((c && c.situacao) || "").toLowerCase();
      if (sit === "distratado" || sit === "distrato") { n.distrato++; return; }
      if (sit === "quitado") n.quitado++;
      else if (sit === "inadimplente") n.inadimplente++;
      else n.adimplente++;
      ((c && c.parcelas) || []).forEach((d) => {
        const v = Number(d);
        if (!Number.isFinite(v)) return;
        if (v <= 0) n.emDia++;
        else if (v <= 7) n.atraso7++;
        else if (v <= 30) n.atraso30++;
        else if (v <= 90) n.atraso90++;
        else n.atrasoMais++;
      });
    });
    const ROT = {
      emDia: "parcela(s) paga(s) em dia ou antecipada(s)", atraso7: "parcela(s) paga(s) com 1 a 7 dias de atraso",
      atraso30: "parcela(s) paga(s) com 8 a 30 dias de atraso", atraso90: "parcela(s) paga(s) com 31 a 90 dias de atraso",
      atrasoMais: "parcela(s) paga(s) com mais de 90 dias de atraso", quitado: "lote(s) quitado(s)",
      adimplente: "lote(s) em dia", inadimplente: "contrato(s) em atraso hoje", distrato: "distrato(s)"
    };
    const composicao = Object.keys(ROT).filter((k) => n[k]).map((k) => ({ chave: k, qtd: n[k], peso: p[k], pontos: n[k] * p[k], texto: n[k] + " " + ROT[k] }));
    const bruto = p.base + composicao.reduce((t, c) => t + c.pontos, 0);
    const score = Math.max(0, Math.min(1000, Math.round(bruto)));
    const f = faixaDe(score);
    return { score, faixa: f.nome, cor: f.cor, gradiente: f.grad, risco: f.risco, composicao, contagem: n, pesos: p };
  }

  // Lê os pesos da equipe uma vez (settings/score_cliente); sem cadastro, ficam os padrões.
  async function carregarPesos() {
    try {
      if (typeof window === "undefined" || !window.DadosNucleo || typeof window.DadosNucleo.lerSetting !== "function") return pesos();
      const snap = await window.DadosNucleo.lerSetting("score_cliente");
      const d = snap && snap.exists && snap.exists() ? snap.data() : null;
      pesosSalvos = d && d.pesos ? d.pesos : null;
    } catch (e) { pesosSalvos = null; }
    return pesos();
  }
  function definirPesos(p) { pesosSalvos = p || null; }

  // No navegador: carrega os pesos da equipe pouco depois de abrir (o banco fica pronto depois do login).
  if (typeof window !== "undefined" && typeof setTimeout === "function") {
    const tentar = (n) => setTimeout(() => {
      if (window.DadosNucleo && typeof window.DadosNucleo.lerSetting === "function") carregarPesos();
      else if (n < 10) tentar(n + 1);
    }, 3000);
    tentar(0);
  }

  return { PESOS, FAIXAS, calcular, pesos, carregarPesos, definirPesos, faixaDe };
});
