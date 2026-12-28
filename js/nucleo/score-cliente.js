/* 10/12/2026: score do cliente de 0 a 1000, um só para a ficha (aba Comportamento, cartão do score e banner
   "Perfil Analítico"). Começa em 500 e soma/tira por parcela e por contrato:
   - parcela paga em dia ou antecipada: +2 × f; paga com atraso: até 7 dias −1 ÷ f, 8–30 −3 ÷ f, 31–90 −6 ÷ f, mais de 90 −10 ÷ f,
     onde f = raiz(valor da parcela ÷ R$ 1.000), entre 0,5 e 4 (11/12/2026): parcela maior ganha mais e perde menos.
     Atraso de até 3 dias (compensação bancária) não pesa.
   - lote quitado: +60; lote comprado e em dia: +30; contrato em atraso hoje: −40; distrato: −120 (−60 se estava em dia).
   - compra à vista (11/12/2026): pontos do lote quitado e das parcelas desse contrato em dobro.
   - lote quitado de valor alto (11/12/2026): × raiz(valor do contrato ÷ R$ 100.000), entre 1 e 2 (nunca reduz).
   - composição em grupos: Compras, Pagamentos, Ocorrências, Jurídico (res.grupos, composicaoHtml).
   - jurídico (11/12/2026): sub judice hoje −180; já passou pelo jurídico (e saiu) −150. Vale só um dos dois.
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
    quitado: 60, adimplente: 30, inadimplente: -40, distrato: -120,
    // 11/12/2026: distrato de quem estava em dia na data do distrato perde metade (calculado a partir de "distrato").
    subJudice: -180, passouJuridico: -150,
    // 11/12/2026: peso pelo valor da parcela (f = raiz(valor ÷ referência), entre fatorMin e fatorMax): em dia ganha
    // pontos × f; em atraso perde pontos ÷ f (quem paga mais perde menos). Atraso até toleranciaDias não pesa
    // (compensação bancária). Compra à vista multiplica os pontos do lote quitado e das parcelas por multAVista.
    toleranciaDias: 3, valorReferencia: 1000, fatorMin: 0.5, fatorMax: 4, multAVista: 2,
    // 11/12/2026: lote quitado de valor alto ganha bônus: fator = raiz(valor do contrato ÷ valorLoteReferencia), entre 1
    // e fatorLoteMax. Nunca abaixo de 1: só sobe o score de quem quitou lote acima da referência.
    valorLoteReferencia: 100000, fatorLoteMax: 2,
    // 12/12/2026 (revisão do score): pontualidade por percentual e não por soma de parcelas. Ganha até "pontualidade"
    // pontos × % do valor pago em dia (até toleranciaDias); compra à vista conta 100%. Com menos de parcelasMinimas
    // parcelas (e sem à vista) a pontuação é proporcional. Compras (lotes quitados e em dia) somam no máximo tetoCompras.
    pontualidade: 250, parcelasMinimas: 12, tetoCompras: 250,
    // Atraso pesa pela idade (data do pagamento): até 12 meses × pesoAtrasoRecente; de 1 a 3 anos × pesoAtraso3anos;
    // mais antigo × pesoAtrasoAntigo.
    pesoAtrasoRecente: 1, pesoAtraso3anos: 0.5, pesoAtrasoAntigo: 0.25,
    // Veredito de venda: atraso de mais de 30 dias pede cautela se foi nos últimos mesesAtrasoCautela meses ou se passa de
    // pctAtrasoCautela % das parcelas pagas; "passou pelo jurídico" pede cautela só nos últimos mesesJuridicoCautela meses.
    mesesAtrasoCautela: 12, pctAtrasoCautela: 5, mesesJuridicoCautela: 36,
    // 12/12/2026 (score bom com poucos atrasos): com score 650+ o atraso só pede cautela a partir de pctAtrasoBom % das
    // parcelas pagas, e o atraso recente só a partir de qtdAtrasoRecente parcelas nos últimos mesesAtrasoCautela meses.
    pctAtrasoBom: 20, qtdAtrasoRecente: 3,
    // 12/12/2026 (veredito mais fino): distrato pede cautela se os devolvidos forem pctDistratoCautela % ou mais dos lotes
    // comprados, ou se houver distrato com parcela vencida nos últimos mesesDistratoCautela meses. Título acessório (não é
    // lote) vencido pede cautela só com acessorioValorCautela reais ou mais vencidos (corrigido) ou score abaixo de 800;
    // senão vira "pendência a regularizar". Distrato também perde peso com a idade, como o atraso.
    pctDistratoCautela: 34, mesesDistratoCautela: 24, acessorioValorCautela: 1000,
    // 14/12/2026: com score scoreDistratoObs+ e distrato minoritário (abaixo de pctDistratoCautela %), o distrato recente
    // vira observação: cliente Excelente com 1 lote devolvido em vários comprados não pede cautela.
    scoreDistratoObs: 800
  };
  const FAIXAS = [
    { min: 800, nome: "Excelente", cor: "#15803d", grad: "linear-gradient(135deg, #105436, #1a7a50)", risco: "low" },
    { min: 650, nome: "Bom", cor: "#0d9488", grad: "linear-gradient(135deg, #0f766e, #14b8a6)", risco: "low" },
    { min: 450, nome: "Regular", cor: "#2563eb", grad: "linear-gradient(135deg, #0d6efd, #0dcaf0)", risco: "medium" },
    { min: 300, nome: "Atenção", cor: "#d97706", grad: "linear-gradient(135deg, #fd7e14, #ffc107)", risco: "medium" },
    { min: -Infinity, nome: "Risco alto", cor: "#dc2626", grad: "linear-gradient(135deg, #dc3545, #b02a37)", risco: "high" }
  ];
  let pesosSalvos = null;
  // 12/12/2026: correção pelo IPCA (série 433 do Banco Central). fatores["AAAA-MM"] = quanto R$ 1 daquele mês vale hoje.
  let ipca = null; // { fatores, primeiro, ate }
  function definirIpca(serie) {
    const L = (serie || []).map((x) => { const d = String(x.data || ""); const m = d.length >= 10 ? d.slice(6, 10) + "-" + d.slice(3, 5) : ""; return [m, Number(String(x.valor).replace(",", "."))]; })
      .filter((x) => x[0] && Number.isFinite(x[1])).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    if (!L.length) { ipca = null; return null; }
    const fatores = {}; let acc = 1;
    for (let i = L.length - 1; i >= 0; i--) { fatores[L[i][0]] = acc; acc *= 1 + L[i][1] / 100; }
    ipca = { fatores, primeiro: L[0][0], ate: L[L.length - 1][0] };
    return ipca;
  }
  function fatorIpca(ymd) {
    if (!ipca) return 1;
    const m = String(ymd || "").slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(m)) return 1;
    if (ipca.fatores[m]) return ipca.fatores[m];
    if (m < ipca.primeiro) return ipca.fatores[ipca.primeiro];
    return 1;
  }
  async function carregarIpca() {
    if (ipca) return ipca;
    if (typeof window === "undefined" || typeof fetch !== "function") return null;
    const CH = "score_ipca_v1";
    try { const c = JSON.parse(localStorage.getItem(CH) || "null"); if (c && Date.now() - c.em < 7 * 86400000 && Array.isArray(c.serie) && c.serie.length > 100) return definirIpca(c.serie); } catch (e) {}
    try {
      const ano = new Date().getFullYear();
      const faixas = [["01/01/2000", "31/12/2009"], ["01/01/2010", "31/12/2019"], ["01/01/2020", "31/12/" + ano]];
      const partes = await Promise.all(faixas.map(([a, b]) => fetch("/api/bcb-sgs?code=433&dataInicial=" + encodeURIComponent(a) + "&dataFinal=" + encodeURIComponent(b)).then((r) => (r.ok ? r.json() : [])).catch(() => [])));
      const serie = [].concat(...partes.map((x) => (Array.isArray(x) ? x : [])));
      if (serie.length < 100) return null;
      try { localStorage.setItem(CH, JSON.stringify({ em: Date.now(), serie })); } catch (e) {}
      return definirIpca(serie);
    } catch (e) { return null; }
  }

  function pesos(extra) {
    const p = Object.assign({}, PESOS);
    [pesosSalvos, extra].forEach((o) => {
      if (!o || typeof o !== "object") return;
      Object.keys(PESOS).forEach((k) => { const v = Number(o[k]); if (o[k] !== "" && o[k] != null && Number.isFinite(v)) p[k] = v; });
    });
    p.distratoEmDia = Math.round(p.distrato / 2);
    if (!(p.fatorMin > 0)) p.fatorMin = PESOS.fatorMin;
    if (!(p.fatorMax >= p.fatorMin)) p.fatorMax = Math.max(p.fatorMin, PESOS.fatorMax);
    if (!(p.toleranciaDias >= 0)) p.toleranciaDias = PESOS.toleranciaDias;
    if (!(p.fatorLoteMax >= 1)) p.fatorLoteMax = 1;
    return p;
  }
  const faixaDe = (score) => FAIXAS.find((f) => score >= f.min);

  // contratos: [{ situacao: "quitado"|"distratado"|"adimplente"|"inadimplente"|"acessorio", aVista, distratoEmDia,
  //   parcelas: [dias | { dias, valor }, ...] }]. dias = recebimento − vencimento (≤ 0 = em dia ou antecipada).
  // info.juridico: "sub_judice" (está no sub judice hoje) | "passou" (já passou pelo jurídico) | vazio.
  const GRUPOS = ["Compras", "Pagamentos", "Ocorrências", "Jurídico"];
  function calcular(contratos, extra, info) {
    const p = pesos(extra);
    const hoje = info && info.hoje ? new Date(info.hoje) : new Date();
    const n = { pagas: 0, valorPagas: 0, valorEmDia: 0, atrasoGrave: 0, atrasoGraveRecente: 0, ultimoAtrasoGrave: "", emDia: 0, atraso7: 0, atraso30: 0, atraso90: 0, atrasoMais: 0, quitado: 0, aVista: 0, adimplente: 0, inadimplente: 0, distrato: 0, distratoEmDia: 0, tolerancia: 0 };
    const pts = {}; const val = {};
    const usaIpca = !!ipca && !(info && info.semIpca);
    if (usaIpca) n.ipcaAte = ipca.ate;
    const soma = (k, v, valor) => { pts[k] = (pts[k] || 0) + v; if (valor) val[k] = (val[k] || 0) + valor; };
    const fator = (valor) => {
      const v = Number(valor);
      if (!(v > 0) || !(p.valorReferencia > 0)) return 1;
      return Math.max(p.fatorMin, Math.min(p.fatorMax, Math.sqrt(v / p.valorReferencia)));
    };
    (contratos || []).forEach((c) => {
      const sit = String((c && c.situacao) || "").toLowerCase();
      if (sit === "distratado" || sit === "distrato") {
        const dd = String((c && c.distratoData) || "").slice(0, 10);
        const md = dd ? (hoje - new Date(dd + "T12:00:00")) / (86400000 * 30.44) : 0;
        const idD = !dd || md <= 12 ? p.pesoAtrasoRecente : md <= 36 ? p.pesoAtraso3anos : p.pesoAtrasoAntigo;
        const kD = Number(idD) >= 0 ? Number(idD) : 1;
        if (dd && md > 12) n.distratoAntigo = (n.distratoAntigo || 0) + 1;
        if (c && c.distratoEmDia === true) { n.distratoEmDia++; soma("distratoEmDia", p.distratoEmDia * kD); }
        else {
          n.distrato++; soma("distrato", p.distrato * kD);
          if (!dd || md <= (Number(p.mesesDistratoCautela) || 24)) n.distratoRecente = (n.distratoRecente || 0) + 1;
        }
        if (dd && dd > (n.ultimoDistrato || "")) n.ultimoDistrato = dd;
        return;
      }
      const mult = c && c.aVista ? (Number(p.multAVista) || 1) : 1;
      if (c && c.aVista) n.temAVista = true;
      if (sit === "acessorio") { /* título acessório: não é lote, só a pontualidade conta */ }
      else if (sit === "quitado") {
        n.quitado++; if (c.aVista) n.aVista++;
        if (c.fim && c.fim.modo) { n.fins = n.fins || {}; n.fins[c.fim.modo] = (n.fins[c.fim.modo] || 0) + 1; }
        const vc = (Number(c.valorContrato) || 0) * (usaIpca ? fatorIpca(c.emissao || c.quitadoEm) : 1);
        const fL = vc > 0 && p.valorLoteReferencia > 0 ? Math.max(1, Math.min(p.fatorLoteMax, Math.sqrt(vc / p.valorLoteReferencia))) : 1;
        if (fL > 1.005) { n.loteAlto = (n.loteAlto || 0) + 1; n.fatorLoteMaior = Math.max(n.fatorLoteMaior || 1, fL); }
        soma("quitado", p.quitado * mult * fL);
      }
      else if (sit === "inadimplente") { n.inadimplente++; soma("inadimplente", p.inadimplente); }
      else { n.adimplente++; soma("adimplente", p.adimplente); }
      ((c && c.parcelas) || []).forEach((x) => {
        const d = typeof x === "object" && x ? Number(x.dias) : Number(x);
        const valor = (typeof x === "object" && x ? Number(x.valor) || 0 : 0) * (usaIpca && typeof x === "object" && x ? fatorIpca(x.pagoEm || x.venc) : 1);
        if (!Number.isFinite(d)) return;
        const f = fator(valor);
        // Peso do valor na pontualidade: valor da parcela (sem valor, vale 1 parcela de referência).
        const pv = valor > 0 ? valor : (Number(p.valorReferencia) || 1);
        n.pagas++; n.valorPagas += pv;
        if (d <= p.toleranciaDias) n.valorEmDia += pv;
        if (d <= 0) { n.emDia++; soma("emDia", 0, valor); return; }
        if (d <= p.toleranciaDias) { n.tolerancia++; soma("tolerancia", 0, valor); return; }
        const k = d <= 7 ? "atraso7" : d <= 30 ? "atraso30" : d <= 90 ? "atraso90" : "atrasoMais";
        const pagoEm = typeof x === "object" && x ? String(x.pagoEm || "").slice(0, 10) : "";
        const meses = pagoEm ? (hoje - new Date(pagoEm + "T12:00:00")) / (86400000 * 30.44) : 0;
        const idade = !pagoEm || meses <= 12 ? p.pesoAtrasoRecente : meses <= 36 ? p.pesoAtraso3anos : p.pesoAtrasoAntigo;
        if (pagoEm && meses > 12) n.atrasoAntigo = (n.atrasoAntigo || 0) + 1;
        const naQ = typeof x === "object" && x && x.naQuitacao;
        if (d > 30) {
          n.atrasoGrave++;
          if (!pagoEm || meses <= (Number(p.mesesAtrasoCautela) || 12)) {
            n.atrasoGraveRecente++;
            if (naQ) n.atrasoGraveRecenteQuitado = (n.atrasoGraveRecenteQuitado || 0) + 1;
            else if (sit !== "quitado") n.atrasoGraveRecenteAberto = (n.atrasoGraveRecenteAberto || 0) + 1;
          }
          if (pagoEm && pagoEm > n.ultimoAtrasoGrave) { n.ultimoAtrasoGrave = pagoEm; n.ultimoAtrasoGraveDias = d; }
        }
        n[k]++; soma(k, (p[k] / f) * (Number(idade) >= 0 ? Number(idade) : 1) * (naQ ? 0.5 : 1), valor);
      });
    });
    // Pontualidade: % do valor pago em dia × pontos; à vista conta 100%; poucas parcelas, proporcional.
    if (n.pagas) {
      n.pctEmDia = n.valorPagas > 0 ? n.valorEmDia / n.valorPagas : 0;
      const conf = n.temAVista ? 1 : Math.min(1, n.pagas / Math.max(1, Number(p.parcelasMinimas) || 1));
      n.confianca = conf;
      pts.emDia = p.pontualidade * n.pctEmDia * conf;
    }
    // Teto de Compras: lotes quitados e em dia somam no máximo tetoCompras.
    const compras = (pts.quitado || 0) + (pts.adimplente || 0);
    if (p.tetoCompras > 0 && compras > p.tetoCompras) {
      const k = p.tetoCompras / compras; n.tetoCompras = true;
      if (pts.quitado) pts.quitado *= k; if (pts.adimplente) pts.adimplente *= k;
    }
    const pctTxt = (v) => String(Math.round(v * 1000) / 10).replace(".", ",") + "%";
    const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
    const ITENS = [
      ["quitado", "Compras", (q) => q + " lote(s) quitado(s)" + (n.aVista || n.loteAlto || n.tetoCompras ? " (" + [n.aVista ? n.aVista + " à vista, pontos em dobro" : "", n.loteAlto ? "valor alto do lote: até ×" + String(Math.round(n.fatorLoteMaior * 100) / 100).replace(".", ",") : "", n.tetoCompras ? "compras limitadas a +" + p.tetoCompras : ""].filter(Boolean).join("; ") + ")" : "")],
      ["adimplente", "Compras", (q) => q + " lote(s) em dia"],
      ["emDia", "Pagamentos", () => "Pontualidade: " + pctTxt(n.pctEmDia || 0) + " do valor pago em dia (" + ((n.emDia || 0) + (n.tolerancia || 0)) + " de " + n.pagas + " parcelas" + (n.temAVista ? ", à vista conta 100%" : n.confianca < 1 ? ", poucas parcelas: " + pctTxt(n.confianca) + " dos pontos" : "") + ")"],
      ["tolerancia", "Pagamentos", (q) => q + " parcela(s) paga(s) com até " + p.toleranciaDias + " dia(s) de atraso (compensação, não pesa)"],
      ["atraso7", "Pagamentos", (q) => q + " parcela(s) paga(s) com " + (p.toleranciaDias + 1) + " a 7 dias de atraso"],
      ["atraso30", "Pagamentos", (q) => q + " parcela(s) paga(s) com 8 a 30 dias de atraso"],
      ["atraso90", "Pagamentos", (q) => q + " parcela(s) paga(s) com 31 a 90 dias de atraso"],
      ["atrasoMais", "Pagamentos", (q) => q + " parcela(s) paga(s) com mais de 90 dias de atraso"],
      ["inadimplente", "Ocorrências", (q) => q + " contrato(s) em atraso hoje"],
      ["distrato", "Ocorrências", (q) => q + " distrato(s) com parcela vencida na data do distrato" + (n.distratoAntigo ? " (antigo pesa menos)" : "")],
      ["distratoEmDia", "Ocorrências", (q) => q + " distrato(s) com o cliente em dia na data do distrato (metade dos pontos" + (n.distratoAntigo ? "; antigo pesa menos" : "") + ")"],
      ["subJudice", "Jurídico", () => "Cliente no sub judice hoje"],
      ["passouJuridico", "Jurídico", () => "Cliente já passou pelo jurídico"]
    ];
    const jur = String((info && info.juridico) || "");
    if (jur === "sub_judice") { n.subJudice = 1; soma("subJudice", p.subJudice); } else if (jur === "passou") { n.passouJuridico = 1; soma("passouJuridico", p.passouJuridico); }
    if (n.pagas) n.emDia = n.emDia || 0;
    const composicao = ITENS.filter(([k]) => k === "emDia" ? n.pagas : n[k]).map(([k, g, t]) => {
      const pontos = Math.round(pts[k] || 0);
      const extraTxt = val[k] && g === "Pagamentos" && k !== "emDia" ? " · " + brl(val[k]) + (k === "tolerancia" ? "" : ", ponderado pelo valor e pela data") : "";
      return { chave: k, grupo: g, qtd: n[k], peso: p[k], pontos, valor: val[k] || 0, texto: t(n[k]) + extraTxt };
    });
    const grupos = GRUPOS.map((g) => { const itens = composicao.filter((c) => c.grupo === g); return { nome: g, pontos: itens.reduce((t, c) => t + c.pontos, 0), itens }; }).filter((g) => g.itens.length);
    const bruto = p.base + composicao.reduce((t, c) => t + c.pontos, 0);
    const score = Math.max(0, Math.min(1000, Math.round(bruto)));
    const f = faixaDe(score);
    // 12/12/2026: sem nenhuma compra, parcela paga ou registro no jurídico não há o que pontuar: as telas mostram
    // "Sem score" em vez dos 500 do ponto de partida.
    const semHistorico = !n.quitado && !n.adimplente && !n.inadimplente && !n.distrato && !n.distratoEmDia && !n.pagas && !n.subJudice && !n.passouJuridico;
    if (semHistorico) return { score, semHistorico: true, faixa: "Sem histórico", cor: "#64748b", gradiente: "linear-gradient(135deg, #94a3b8, #64748b)", risco: "", composicao, grupos, contagem: n, pesos: p };
    return { score, faixa: f.nome, cor: f.cor, gradiente: f.grad, risco: f.risco, composicao, grupos, contagem: n, pesos: p };
  }
  // HTML da composição em grupos (ficha e Black list): "Começa em 500", depois Compras/Pagamentos/Ocorrências/Jurídico.
  function composicaoHtml(res) {
    const e = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const sinal = (v) => (v > 0 ? "+" : "") + v;
    const cor = (v) => (v > 0 ? "#15803d" : v < 0 ? "#b91c1c" : "#64748b");
    return `<div style="font-size:.84rem">Começa em <b>${res.pesos.base}</b></div>` + (res.grupos || []).map((g) => `
      <div style="margin-top:8px"><div style="display:flex;justify-content:space-between;font-weight:700;font-size:.82rem;color:#0f172a;border-bottom:1px solid #e2e8f0;padding-bottom:2px"><span>${e(g.nome)}</span><span style="color:${cor(g.pontos)}">${sinal(g.pontos)}</span></div>
      <ul style="margin:4px 0 0 16px;padding:0;font-size:.8rem">${g.itens.map((c) => `<li>${e(c.texto)}: <b style="color:${cor(c.pontos)}">${sinal(c.pontos)}</b></li>`).join("")}</ul></div>`).join("") +
      `<div style="margin-top:8px;font-weight:700;font-size:.86rem">Total: ${res.score} (${e(res.faixa)})</div>` +
      (res.contagem && res.contagem.ipcaAte ? `<div style="margin-top:4px;font-size:.74rem;color:#64748b">Valores corrigidos pelo IPCA até ${res.contagem.ipcaAte.slice(5, 7)}/${res.contagem.ipcaAte.slice(0, 4)}. Distrato e atraso antigos pesam menos.</div>` : "");
  }

  // 12/12/2026: aba Score da ficha ("Entenda o Score"): todas as regras com os pesos em uso, quantas vezes cada uma
  // aconteceu com o cliente e os pontos que fez em cada categoria. Regra sem ocorrência aparece com 0 (apagada).
  function regrasHtml(res) {
    const e = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const p = (res && res.pesos) || pesos();
    const n = (res && res.contagem) || {};
    const comp = {}; ((res && res.composicao) || []).forEach((c) => { comp[c.chave] = c; });
    const num = (v) => String(Math.round(v * 100) / 100).replace(".", ",");
    const sinal = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + num(Math.abs(v));
    const cls = (v) => (v > 0 ? "pos" : v < 0 ? "neg" : "zero");
    const tol = p.toleranciaDias;
    const GR = [
      { nome: "Compras", nota: "Lote comprado à vista: pontos em dobro (×" + num(p.multAVista) + "). Lote quitado acima de R$ " + Number(p.valorLoteReferencia).toLocaleString("pt-BR") + ": até ×" + num(p.fatorLoteMax) + ". Compras somam no máximo +" + p.tetoCompras + ".", itens: [
        ["quitado", "Lote quitado", p.quitado], ["adimplente", "Lote comprado e em dia", p.adimplente]] },
      { nome: "Pagamentos", nota: "Atraso pesa pelo valor da parcela (raiz(valor ÷ R$ " + Number(p.valorReferencia).toLocaleString("pt-BR") + "), parcela maior perde menos) e pela data do pagamento: últimos 12 meses ×" + num(p.pesoAtrasoRecente) + ", de 1 a 3 anos ×" + num(p.pesoAtraso3anos) + ", mais antigo ×" + num(p.pesoAtrasoAntigo) + ".", itens: [
        ["emDia", "Pontualidade: % do valor pago em dia (à vista = 100%; com menos de " + p.parcelasMinimas + " parcelas, proporcional)", p.pontualidade, "até "],
        ["tolerancia", "Parcela paga com até " + tol + " dia(s) de atraso (compensação bancária)", 0],
        ["atraso7", "Parcela paga com " + (tol + 1) + " a 7 dias de atraso", p.atraso7],
        ["atraso30", "Parcela paga com 8 a 30 dias de atraso", p.atraso30],
        ["atraso90", "Parcela paga com 31 a 90 dias de atraso", p.atraso90],
        ["atrasoMais", "Parcela paga com mais de 90 dias de atraso", p.atrasoMais]] },
      { nome: "Ocorrências", nota: "", itens: [
        ["inadimplente", "Contrato em atraso hoje", p.inadimplente],
        ["distrato", "Distrato com parcela vencida na data", p.distrato],
        ["distratoEmDia", "Distrato com o cliente em dia na data", p.distratoEmDia]] },
      { nome: "Jurídico", nota: "Vale só um dos dois.", itens: [
        ["subJudice", "No sub judice hoje", p.subJudice], ["passouJuridico", "Já passou pelo jurídico", p.passouJuridico]] }
    ];
    let soma = 0;
    const linhas = GR.map((g) => {
      const sub = g.itens.reduce((t, [k]) => t + ((comp[k] && comp[k].pontos) || 0), 0);
      soma += sub;
      return `<tr class="sc-rg-grupo"><td colspan="3">${e(g.nome)}</td><td class="sc-rg-pts ${cls(sub)}">${sinal(sub)}</td></tr>` +
        g.itens.map(([k, txt, peso, pre]) => {
          const q = k === "emDia" ? ((n.emDia || 0) + (n.tolerancia || 0)) : (n[k] || 0), pts = (comp[k] && comp[k].pontos) || 0;
          return `<tr class="sc-rg-item${q ? "" : " vazio"}"><td class="sc-rg-regra">${e(txt)}</td><td class="sc-rg-peso ${cls(peso)}" data-l="Pontos cada">${pre || ""}${sinal(peso)}</td><td class="sc-rg-qtd" data-l="Cliente">${q}</td><td class="sc-rg-pts ${cls(pts)}" data-l="Pontos">${sinal(pts)}</td></tr>`;
        }).join("") + (g.nota ? `<tr class="sc-rg-nota"><td colspan="4">${e(g.nota)}</td></tr>` : "");
    }).join("");
    const bruto = p.base + soma;
    const score = res ? res.score : bruto;
    const F = FAIXAS.slice().reverse(); // da menor para a maior
    const lim = (f, i) => [Math.max(0, f.min), i < F.length - 1 ? F[i + 1].min : 1000];
    const barra = F.map((f, i) => { const [a, b] = lim(f, i); return `<div class="sc-rg-fx${f.nome === (res && res.faixa) ? " atual" : ""}" style="flex:${b - a};background:${f.cor}"><span>${e(f.nome)}</span><small>${a}${i < F.length - 1 ? "–" + (b - 1) : "+"}</small></div>`; }).join("");
    const prox = FAIXAS.slice().reverse().find((f) => f.min > score);
    return `<p class="sc-rg-intro">O score vai de <b>0 a 1000</b>. Todo cliente começa em <b>${p.base}</b> e ganha ou perde pontos pelos lotes, pela pontualidade (percentual pago em dia), pelos atrasos e pelas ocorrências.</p>
      <div class="sc-rg-wrap"><table class="sc-rg">
        <thead><tr><th>Regra</th><th>Pontos cada</th><th>Cliente</th><th>Pontos do cliente</th></tr></thead>
        <tbody><tr class="sc-rg-grupo"><td colspan="3">Ponto de partida</td><td class="sc-rg-pts">${p.base}</td></tr>${linhas}</tbody>
        <tfoot><tr><td colspan="3">Total${Math.round(bruto) !== score ? ` <small>(${Math.round(bruto)}, limitado a 0–1000)</small>` : ""}</td><td class="sc-rg-pts">${score}</td></tr></tfoot>
      </table></div>
      <div class="sc-rg-faixas"><div class="sc-rg-tit">Classificação</div>
        <div class="sc-rg-barra">${barra}<i class="sc-rg-marca" style="left:${Math.max(0, Math.min(100, score / 10))}%"></i></div>
        <div class="sc-rg-pos"><b>${score}</b> · ${e((res && res.faixa) || "")}${prox ? ` · faltam ${prox.min - score} pontos para ${e(prox.nome)}` : " · faixa máxima"}</div></div>`;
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
      if (window.DadosNucleo && typeof window.DadosNucleo.lerSetting === "function") { carregarPesos(); carregarIpca(); }
      else if (n < 10) tentar(n + 1);
    }, 3000);
    tentar(0);
  }

  /* Contratos para o score a partir do Sienge (a mesma regra da ficha do cliente): customer-financial-statements
     (billsReceivable com parcelas e recebimentos) e receivable-bills (ativo, quitação, sub judice).
     Distrato: baixa por distrato/cancelamento (ou título inativo) sem saldo e sem quitação. Atraso de parcela paga:
     só recebimento genuíno; ignora baixas até 31/12/2016; até 31/12/2025 desconta 1 dia (compensação bancária). */
  const diaSeguro = (ds) => (!ds ? new Date() : (String(ds).indexOf("T") >= 0 ? new Date(ds) : new Date(ds + "T12:00:00")));
  function contratosDoSienge(debitBalance, receivableBills, agora) {
    const hoje = agora ? new Date(agora) : new Date();
    const W = typeof window !== "undefined" ? window : {};
    const ehBaixa = (rec) => (typeof W.isWriteOffReceipt === "function" ? W.isWriteOffReceipt(rec) : false);
    const saldo = (L) => (typeof W.installmentsOpenBalance === "function" ? W.installmentsOpenBalance(L) : L.reduce((t, i) => t + (Number(i && i.currentBalance) || 0), 0));
    const out = (debitBalance || []).map((contract) => {
      const cId = contract.billReceivableId || contract.receivableBillId;
      const rb = (receivableBills || []).find((x) => String(x.receivableBillId) === String(cId));
      const inst = contract.installments || [];
      const due = contract.dueInstallments || inst.filter((i) => !i.receipts || i.receipts.length === 0);
      const paid = contract.paidInstallments || inst.filter((i) => i.receipts && i.receipts.length > 0);
      const todas = due.concat(paid);
      let vReceb = 0, nGen = 0, temCancel = false;
      const valRec = (r) => Number(r.netReceipt != null ? r.netReceipt : r.receiptValue != null ? r.receiptValue : r.value) || 0;
      todas.forEach((i) => {
        const rs = Array.isArray(i.receipts) ? i.receipts : [];
        rs.forEach((r) => { if (ehBaixa(r)) temCancel = true; else vReceb += valRec(r); });
        if (rs.some((r) => !ehBaixa(r))) nGen++;
      });
      let situacao = "adimplente", maiorAtrasoHoje = 0, vencidasHoje = 0, valorVencidoHoje = 0;
      due.forEach((i) => { if (!i.dueDate) return; const d = Math.round((hoje - new Date(i.dueDate + "T12:00:00")) / 86400000); if (d > 0) { vencidasHoje++; valorVencidoHoje += Number(i.currentBalance != null ? i.currentBalance : (i.correctedValue || i.originalValue || i.value)) || 0; if (d > maiorAtrasoHoje) maiorAtrasoHoje = d; } });
      valorVencidoHoje = Math.round(valorVencidoHoje * 100) / 100;
      // 11/12/2026: só o título de contrato (CT) conta como lote. Sinal, taxa, renegociação etc. com baixa não são "lote quitado".
      const principal = !rb || !String(rb.documentId || "").trim() || String(rb.documentId).trim() === "CT";
      // 11/12/2026: distrato é só a baixa tipo 7 (ou descrita como distrato). Cancelamento (tipo 3) pode ser resíduo
      // ou título substituído por renegociação: não conta como distrato.
      let baixaDistrato = false;
      todas.forEach((i) => (Array.isArray(i.receipts) ? i.receipts : []).forEach((r) => {
        const t = (String(r.type || r.receiptType || r.receiptTypeId || r.typeId || "") + " " + String(r.typeName || r.receiptTypeName || r.description || "")).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        if (t.trim().split(" ")[0] === "7" || t.indexOf("distrato") >= 0) baixaDistrato = true;
      }));
      if (!principal) situacao = "acessorio";
      else if (baixaDistrato && saldo(todas) <= 0.009 && !(rb && rb.payOffDate)) situacao = "distratado";
      else if ((rb && rb.payOffDate) || (saldo(todas) <= 0.009 && due.length === 0 && nGen > 0)) situacao = "quitado";
      else if (vencidasHoje) situacao = "inadimplente";
      // 11/12/2026: no distrato, o cliente estava em dia? Data do distrato = baixa por distrato mais recente. Parcela vencida
      // naquela data = vencimento antes dela sem recebimento genuíno (que não seja a baixa) até a data.
      let distratoData = "", distratoEmDia = null, distratoVencidas = 0;
      if (situacao === "distratado") {
        todas.forEach((i) => (i.receipts || []).forEach((r) => { const d = String(r.receiptDate || r.date || r.paymentDate || "").slice(0, 10); if (ehBaixa(r) && d > distratoData) distratoData = d; }));
        if (distratoData) {
          todas.forEach((i) => {
            const v = String(i.dueDate || "").slice(0, 10);
            if (!v || v >= distratoData) return;
            const pago = (i.receipts || []).some((r) => { const d = String(r.receiptDate || r.date || r.paymentDate || "").slice(0, 10); return !ehBaixa(r) && d && d <= distratoData; });
            if (!pago) distratoVencidas++;
          });
          distratoEmDia = distratoVencidas === 0;
        }
      }
      const parcelas = [];
      if (situacao !== "distratado") paid.forEach((i) => {
        if (!i.dueDate) return;
        let data = i.dueDate, recebimento = false, achou = false;
        const recs = i.receipts || [];
        if (recs.length) {
          recs.forEach((r) => {
            const t = String(r.type || r.receiptType || r.receiptTypeId || r.typeId || r.receiptId || "").toLowerCase();
            if (t === "2" || t.indexOf("recebimento") >= 0) recebimento = true;
            const d = r.receiptDate || r.date || r.paymentDate;
            if (d && (!achou || d > data)) { data = d; achou = true; }
          });
        } else {
          const t = String(i.receiptId || i.receiptType || "").toLowerCase();
          if (t === "2" || t.indexOf("recebimento") >= 0) recebimento = true;
          if (i.payOffDate) data = i.payOffDate; else if (i.receiptDate) data = i.receiptDate;
        }
        if (!recebimento) return;
        const rec = diaSeguro(data);
        let dias = Math.round((rec - diaSeguro(i.dueDate)) / 86400000);
        if (rec <= new Date("2016-12-31T23:59:59")) return;
        if (rec <= new Date("2025-12-31T23:59:59") && dias > 0) dias -= 1;
        // 11/12/2026: valor recebido da parcela (sem a baixa por distrato), para o peso pelo valor.
        let valor = 0;
        recs.forEach((r) => { if (!ehBaixa(r)) valor += Number(r.netReceipt != null ? r.netReceipt : r.receiptValue != null ? r.receiptValue : r.value) || 0; });
        if (!(valor > 0)) valor = Number(i.correctedValue || i.originalValue || i.value || i.receiptValue) || 0;
        if (dias >= -3000 && dias <= 3000) parcelas.push({ dias, valor, pagoEm: String(data || "").slice(0, 10), venc: String(i.dueDate || "").slice(0, 10) });
      });
      // Compra à vista: contrato quitado com 1 parcela só, ou com todas pagas no mesmo dia até 30 dias depois do 1º vencimento.
      let aVista = false;
      if (situacao === "quitado" && todas.length) {
        if (todas.length === 1) aVista = true;
        else if (parcelas.length === todas.length) {
          const dts = [...new Set(parcelas.map((x) => x.pagoEm))];
          const v1 = parcelas.map((x) => x.venc).sort()[0];
          aVista = dts.length === 1 && !!v1 && (diaSeguro(dts[0]) - diaSeguro(v1)) / 86400000 <= 30;
        }
      }
      // 12/12/2026: na compra à vista a parcela vence na data do contrato e o pagamento costuma compensar alguns dias
      // depois. Pago dentro da janela que define "à vista" (30 dias do 1º vencimento) conta como em dia.
      if (aVista) {
        const v1 = parcelas.map((x) => x.venc).filter(Boolean).sort()[0];
        parcelas.forEach((x) => { if (x.dias > 0 && (!v1 || (diaSeguro(x.pagoEm) - diaSeguro(v1)) / 86400000 <= 30)) x.dias = 0; });
      }
      // 11/12/2026: valor do contrato (soma das parcelas do título, sem a baixa por distrato) para o bônus do lote quitado.
      // 12/12/2026: como o contrato terminou (quitado): à vista, antecipação (recursos próprios; financiamento é marcado
      // depois por marcarFinanciamento), última parcela no prazo ou carga inicial. Parcela atrasada paga na data da
      // quitação fica marcada (naQuitacao): atraso regularizado ao quitar.
      let fim = null;
      if (situacao === "quitado") {
        const qd = String((rb && rb.payOffDate) || parcelas.map((x) => x.pagoEm).sort().pop() || "").slice(0, 10);
        const perto = (d) => d && qd && Math.abs((diaSeguro(d) - diaSeguro(qd)) / 86400000) <= 5;
        const ant = parcelas.filter((x) => perto(x.pagoEm) && x.venc && (diaSeguro(x.venc) - diaSeguro(x.pagoEm)) / 86400000 > 30);
        parcelas.forEach((x) => { if (x.dias > 30 && perto(x.pagoEm)) x.naQuitacao = true; });
        if (aVista) fim = { modo: "avista", data: qd };
        else if (ant.length >= 2) fim = { modo: "antecipacao", data: qd, nAntecipadas: ant.length, valorAntecipado: Math.round(ant.reduce((t, x) => t + (Number(x.valor) || 0), 0)) };
        else if (!parcelas.length && qd && qd <= "2016-12-31") fim = { modo: "carga", data: qd };
        else if (!parcelas.length) fim = { modo: "carga", data: qd };
        else fim = { modo: "ultima", data: qd };
      }
      const valorContrato = Math.round(todas.reduce((t, i) => t + (Number(i.originalValue || i.correctedValue || i.value) || 0), 0) * 100) / 100;
      return { titulo: String(cId || ""), situacao, parcelas, valorContrato, subJudice: !!(rb && rb.subjudice), vencidasHoje, maiorAtrasoHoje, valorVencidoHoje, unidade: (rb && rb.unityName) || "",
        documento: String((rb && rb.documentId) || "").trim(), emissao: String((rb && (rb.issueDate || rb.emissionDate || rb.documentDate)) || "").slice(0, 10), nParcelas: todas.length, distratoData, distratoEmDia, distratoVencidas, aVista,
        fim,
        quitadoEm: situacao === "quitado" ? String((rb && rb.payOffDate) || parcelas.map((x) => x.pagoEm).sort().pop() || "").slice(0, 10) : "",
        baixaDistrato, _rb: rb, _saldo: saldo(todas), _due: due.length, _vencidas: vencidasHoje, _receb: vReceb, _cancel: temCancel, _nGen: nGen };
    });
    // 11/12/2026: contrato (CT) cancelado (tipo 3) sem recebimento e com outro título da mesma unidade (renegociação,
    // substituição): vale a situação do título que o substituiu (quitado, em dia ou em atraso), com as parcelas dele.
    out.forEach((k) => {
      if (k.situacao === "acessorio" || k.situacao === "distratado" || k.baixaDistrato || !k._cancel || k._nGen > 0 || !k.unidade) return;
      const subs = out.filter((o) => o !== k && o.unidade === k.unidade && o.situacao !== "distratado");
      if (!subs.length) return;
      const quit = subs.filter((o) => (o._rb && o._rb.payOffDate) || (o._saldo <= 0.009 && o._due === 0 && o._receb > 0));
      const atraso = subs.some((o) => o._vencidas > 0);
      k.situacao = atraso ? "inadimplente" : quit.length === subs.length ? "quitado" : "adimplente";
      k.substituido = true;
      if (k.situacao === "quitado") k.fim = { modo: "renegociacao", data: "" };
      k.distratoData = ""; k.distratoEmDia = null; k.distratoVencidas = 0;
      k.parcelas = subs.reduce((L, o) => L.concat(o.parcelas || []), []);
      if (k.situacao === "quitado") k.fim = Object.assign({ modo: "renegociacao" }, { data: quit.map((o) => String((o._rb && o._rb.payOffDate) || "").slice(0, 10)).sort().pop() || "" });
      if (k.situacao === "quitado") k.quitadoEm = quit.map((o) => String((o._rb && o._rb.payOffDate) || (o.parcelas || []).map((x) => x.pagoEm).sort().pop() || "").slice(0, 10)).sort().pop() || "";
    });
    out.forEach((k) => { delete k._rb; delete k._saldo; delete k._due; delete k._vencidas; delete k._receb; delete k._cancel; delete k._nGen; });
    return out;
  }

  /* Jurídico do cliente (11/12/2026), lido do banco (window.sb):
     - sub judice hoje: cadastro do cliente (sienge_customers.is_subjudice), última foto da inadimplência (sub judice
       do Sienge), marcação do Integra (settings/subjudice_integra ligada) ou título do Sienge com sub judice;
     - já passou: entrou ou saiu do sub judice no cadastro, apareceu em alguma foto antiga, marcação desligada
       ou nota jurídica (jud_notes).
     Processo do cliente contra a empresa (processos_contra) volta à parte, como alerta (não tira ponto). */
  async function juridicoDoCliente(customerId, opts) {
    const sb = (opts && opts.sb) || (typeof window !== "undefined" ? window.sb : null);
    const id = String(customerId || "");
    const r = { status: "", motivos: [], entrada: null, saida: null, notas: 0, processosContra: 0, ultimaData: "", erro: "" };
    if (!sb || !id) return r;
    const pega = (p) => Promise.resolve(p).then((x) => x, () => ({ data: null }));
    const [cad, ult, hist, histUlt, marc, notas, proc] = await Promise.all([
      pega(sb.from("sienge_customers").select("is_subjudice, subjudice_entry_date, subjudice_exit_date").eq("id", id).maybeSingle()),
      pega(sb.from("inadimplencia_snapshots").select("date, subjudice_detail").order("date", { ascending: false }).limit(1)),
      pega(sb.from("inadimplencia_snapshots").select("date").contains("subjudice_detail", { clients: [{ id }] }).order("date", { ascending: true }).limit(1)),
      // 12/12/2026: última foto com o cliente no sub judice (data mais recente do jurídico, para a regra dos 3 anos).
      pega(sb.from("inadimplencia_snapshots").select("date").contains("subjudice_detail", { clients: [{ id }] }).order("date", { ascending: false }).limit(1)),
      pega(sb.from("configuracoes").select("valor").eq("chave", "settings/subjudice_integra").maybeSingle()),
      pega(sb.from("jud_notes").select("id, date").eq("customer_id", id).limit(200)),
      pega(sb.from("processos_contra").select("id").eq("customer_id", id).limit(50))
    ]);
    const c = cad && cad.data;
    const fotoHoje = ult && Array.isArray(ult.data) && ult.data[0];
    const naFotoHoje = !!(fotoHoje && fotoHoje.subjudice_detail && Array.isArray(fotoHoje.subjudice_detail.clients) && fotoHoje.subjudice_detail.clients.some((x) => x && String(x.id) === id));
    let m = marc && marc.data ? marc.data.valor : null;
    if (typeof m === "string") { try { m = JSON.parse(m); } catch (e) { m = null; } }
    const marcas = Object.values((m && m.clients) || {}).filter((x) => x && String(x.customerId) === id);
    const tituloSienge = ((opts && opts.contratos) || []).some((x) => x && x.subJudice);
    r.notas = notas && Array.isArray(notas.data) ? notas.data.length : 0;
    r.processosContra = proc && Array.isArray(proc.data) ? proc.data.length : 0;
    r.entrada = (c && c.subjudice_entry_date) || null; r.saida = (c && c.subjudice_exit_date) || null;
    const agora = [];
    if (c && c.is_subjudice) agora.push("marcado como sub judice no cadastro do Sienge");
    if (naFotoHoje) agora.push("está no sub judice da inadimplência de " + String(fotoHoje.date).split("-").reverse().join("/"));
    if (marcas.some((x) => x.on)) agora.push("marcado como sub judice no Integra");
    if (tituloSienge) agora.push("título com sub judice no Sienge");
    if (agora.length) { r.status = "sub_judice"; r.motivos = agora; return r; }
    const antes = [];
    if (r.entrada || r.saida) antes.push("entrou no sub judice" + (r.entrada ? " em " + String(r.entrada).slice(0, 10).split("-").reverse().join("/") : "") + (r.saida ? " e saiu em " + String(r.saida).slice(0, 10).split("-").reverse().join("/") : ""));
    const h = hist && Array.isArray(hist.data) && hist.data[0];
    if (h) antes.push("apareceu no sub judice da inadimplência em " + String(h.date).split("-").reverse().join("/"));
    if (marcas.length) antes.push("já foi marcado como sub judice no Integra");
    if (r.notas) antes.push(r.notas + " nota(s) jurídica(s) na ficha");
    if (antes.length) {
      r.status = "passou"; r.motivos = antes;
      const hu = histUlt && Array.isArray(histUlt.data) && histUlt.data[0];
      const datas = [r.saida, r.entrada, hu && hu.date, h && h.date].concat(((notas && notas.data) || []).map((x) => x && x.date))
        .map((x) => String(x || "").slice(0, 10)).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort();
      r.ultimaData = datas.pop() || "";
    }
    return r;
  }

  /* Vale a pena vender? (Black list do Comercial). nivel: "sim" | "cautela" | "nao" | "novo". */
  function vereditoVenda(res, d) {
    d = d || {};
    const n = (res && res.contagem) || {};
    const nao = [], cautela = [], bons = [];
    const distratos = (n.distrato || 0) + (n.distratoEmDia || 0);
    const semHistorico = !n.quitado && !n.adimplente && !n.inadimplente && !distratos;
    const obs = [];
    if (d.blackList) nao.push("está na black list do Comercial" + (d.blackList.motivo ? ": " + d.blackList.motivo : ""));
    if (d.juridico === "sub_judice") nao.push("está no sub judice (cobrança judicial) hoje");
    if (n.inadimplente) nao.push(n.inadimplente + " contrato(s) com parcela em atraso hoje");
    if (res && !semHistorico && res.score < 450 && !n.inadimplente && d.juridico !== "sub_judice") nao.push("score " + res.score + " (" + res.faixa + ")");
    const hojeV = d.hoje ? new Date(d.hoje) : new Date();
    const mesesDe = (ds) => (hojeV - new Date(String(ds).slice(0, 10) + "T12:00:00")) / (86400000 * 30.44);
    const mesAno = (ds) => String(ds).slice(5, 7) + "/" + String(ds).slice(0, 4);
    const P = (res && res.pesos) || pesos();
    // 12/12/2026: passou pelo jurídico pede cautela só se a última data jurídica for nos últimos 3 anos (sem data, pede).
    if (d.juridico === "passou") {
      const jd = String(d.juridicoData || "");
      if (!jd || mesesDe(jd) <= (Number(P.mesesJuridicoCautela) || 36)) cautela.push("passou pelo jurídico" + (jd ? " (último registro em " + mesAno(jd) + ")" : ""));
      else obs.push("passou pelo jurídico há mais de " + Math.round((Number(P.mesesJuridicoCautela) || 36) / 12) + " anos (último registro em " + mesAno(jd) + ")");
    }
    // 11/12/2026: distrato só pesa no veredito se for a maior parte do histórico; senão vira observação.
    // 12/12/2026: distrato pesado contra os lotes comprados: cautela se os devolvidos forem pctDistratoCautela % ou mais
    // das compras, ou se houver distrato com parcela vencida nos últimos mesesDistratoCautela meses.
    const pendencias = [];
    if (distratos) {
      const comprados = (n.quitado || 0) + (n.adimplente || 0) + (n.inadimplente || 0) + distratos;
      const taxa = comprados ? distratos / comprados * 100 : 100;
      const taxaTxt = Math.round(taxa) + "%";
      const quando = n.ultimoDistrato ? ", o último em " + mesAno(n.ultimoDistrato) : "";
      const emDiaTxt = n.distratoEmDia ? (n.distratoEmDia === distratos ? ", estava em dia" : ", " + n.distratoEmDia + " com o cliente em dia") : "";
      const txt = distratos + " de " + comprados + " lote(s) devolvido(s) (" + taxaTxt + ")" + quando + emDiaTxt;
      if (taxa >= (Number(P.pctDistratoCautela) || 34)) cautela.push(txt);
      else if (n.distratoRecente && res && res.score >= (Number(P.scoreDistratoObs) || 800)) obs.push(n.distratoRecente + " distrato(s) com parcela vencida nos últimos " + (Number(P.mesesDistratoCautela) || 24) + " meses (" + txt + "): score alto e distrato minoritário, não pede cautela");
      else if (n.distratoRecente) cautela.push(n.distratoRecente + " distrato(s) com parcela vencida nos últimos " + (Number(P.mesesDistratoCautela) || 24) + " meses (" + txt + ")");
      else obs.push(txt);
    }
    // Título acessório (sinal, taxa, renegociação) com parcela vencida há mais de 90 dias.
    (d.contratos || []).forEach((c) => {
      if (!c || c.situacao !== "acessorio" || !c.vencidasHoje) return;
      const vv = Number(c.valorVencidoHoje) || 0;
      const vTxt = vv > 0 ? " de " + vv.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "";
      const t = "título " + c.titulo + (c.documento ? " (" + c.documento + ", não é lote)" : " (não é lote)") + ": " + c.vencidasHoje + " parcela(s)" + vTxt + " vencida(s) há " + (c.vencidasHoje > 1 ? "até " : "") + c.maiorAtrasoHoje + " dias";
      // 12/12/2026: pede cautela só com valor relevante (acessorioValorCautela) ou score abaixo de 800; senão é pendência.
      const relevante = vv >= (Number(P.acessorioValorCautela) || 1000) || !(vv > 0);
      if (c.maiorAtrasoHoje > 90 && (relevante || !res || res.score < 800)) cautela.push(t);
      else pendencias.push(t + ": regularizar antes de fechar");
    });
    if (d.processosContra) cautela.push(d.processosContra + " processo(s) do cliente contra a empresa");
    // 12/12/2026: atraso de mais de 30 dias pede cautela só se recente (12 meses) ou frequente (mais de 5% das parcelas);
    // antigo e isolado vira observação, com a data.
    const graves = n.atrasoGrave != null ? n.atrasoGrave : (n.atraso90 || 0) + (n.atrasoMais || 0);
    if (graves) {
      const pct = n.pagas ? graves / n.pagas * 100 : 100;
      const pctTxt = String(Math.round(pct * 10) / 10).replace(".", ",") + "%";
      // 12/12/2026 (Z21): atraso recente isolado e já resolvido não derruba score Excelente. Pede cautela só se for mais
      // de 1 parcela, se o contrato ainda está em aberto ou se o score está abaixo de 800.
      const recTxt = n.atrasoGraveRecente + " parcela(s) paga(s) com mais de 30 dias de atraso nos últimos " + (Number(P.mesesAtrasoCautela) || 12) + " meses";
      const isolado = n.atrasoGraveRecente === 1 && !n.atrasoGraveRecenteAberto && res && res.score >= 800;
      // 12/12/2026: com score bom (650+) poucos atrasos não pedem cautela: viram observação. O score já desconta cada atraso.
      const bom = res && res.score >= 650;
      const qtdRec = Number(P.qtdAtrasoRecente) || 3;
      const limPct = bom ? Math.max(Number(P.pctAtrasoCautela) || 5, Number(P.pctAtrasoBom) || 20) : (Number(P.pctAtrasoCautela) || 5);
      const freqTxt = graves + " parcela(s) paga(s) com mais de 30 dias de atraso (" + pctTxt + " das parcelas)";
      if (n.atrasoGraveRecente && !isolado && (!bom || n.atrasoGraveRecente >= qtdRec)) cautela.push(recTxt);
      else if (pct > limPct) cautela.push(freqTxt);
      else if (n.atrasoGraveRecente) obs.push(recTxt);
      else if (pct > (Number(P.pctAtrasoCautela) || 5)) obs.push(freqTxt);
    }
    // 12/12/2026: o selo segue o score: de 450 a 649 pede cautela.
    if (res && !semHistorico && res.score >= 450 && res.score < 650) cautela.push("score " + res.score + " (" + res.faixa + ")");
    if (n.quitado) {
      const F = n.fins || {};
      const partes = [F.financiamento ? F.financiamento + " com financiamento" : "", F.antecipacao ? F.antecipacao + " antecipando com recursos próprios" : "", F.ultima ? F.ultima + " pagando a última parcela" : "", F.avista ? F.avista + " à vista" : "", F.renegociacao ? F.renegociacao + " após renegociação" : ""].filter(Boolean);
      bons.push(n.quitado + " lote(s) quitado(s)" + (partes.length ? " (" + partes.join(", ") + ")" : ""));
    }
    if (n.aVista) bons.push(n.aVista + " lote(s) comprado(s) à vista");
    if (n.pagas) bons.push(String(Math.round((n.pctEmDia || 0) * 1000) / 10).replace(".", ",") + "% do valor pago em dia (" + ((n.emDia || 0) + (n.tolerancia || 0)) + " de " + n.pagas + " parcelas)");
    if (n.adimplente) bons.push(n.adimplente + " lote(s) em dia");
    if (nao.length) return { nivel: "nao", titulo: "Venda não recomendada", texto: "Só vender à vista ou depois de regularizar. Converse com o gestor antes de fechar.", motivos: nao.concat(cautela), bons, obs, pendencias, principal: nao[0] };
    if (semHistorico && !cautela.length) return { nivel: "novo", titulo: "Cliente sem histórico de compra", texto: "Sem contratos na Moura Leite: siga a análise de crédito padrão.", motivos: [], bons, obs, pendencias };
    if (cautela.length) return { nivel: "cautela", titulo: "Vender com cautela", texto: "Pode vender com garantias: entrada maior, prazo menor ou análise de crédito reforçada, com aprovação do gestor.", motivos: cautela, bons, obs, pendencias, principal: cautela[0] };
    return { nivel: "sim", titulo: "Pode vender", texto: "Bom pagador na Moura Leite. Venda liberada nas condições normais.", motivos: [], bons, obs, pendencias, principal: res ? "Score " + res.score + " · " + res.faixa : "" };
  }

  // 12/12/2026 (Z21): texto curto de como o contrato terminou.
  function fimTexto(c) {
    const f = c && c.fim; if (!f) return "";
    const d = f.data ? String(f.data).slice(8, 10) + "/" + String(f.data).slice(5, 7) + "/" + String(f.data).slice(0, 4) : "";
    const n = f.nAntecipadas ? "antecipou " + f.nAntecipadas + " parcela(s)" : "antecipou";
    if (f.modo === "financiamento") return "🏦 " + n.charAt(0).toUpperCase() + n.slice(1) + " com financiamento" + (d ? " em " + d : "");
    if (f.modo === "antecipacao") return "💰 " + n.charAt(0).toUpperCase() + n.slice(1) + " com recursos próprios" + (d ? " em " + d : "");
    if (f.modo === "ultima") return "✅ Pagou a última parcela" + (d ? " em " + d : "");
    if (f.modo === "avista") return "💵 À vista" + (d ? " (" + d + ")" : "");
    if (f.modo === "renegociacao") return "🔁 Quitado após renegociação" + (d ? " em " + d : "");
    if (f.modo === "carga") return "Quitado antes de 2017";
    return "";
  }
  // Processos do módulo Financiamento (configuração crm_moura_financiamentos_proc), lidos no máximo a cada 10 min.
  let finCache = null, finEm = 0;
  async function marcarFinanciamento(contratos, customerId) {
    try {
      if (typeof window === "undefined" || !window.DadosNucleo || typeof window.DadosNucleo.lerConfiguracao !== "function") return contratos;
      if (!finCache || Date.now() - finEm > 600000) {
        const raw = await window.DadosNucleo.lerConfiguracao("crm_moura_financiamentos_proc");
        let m = {}; try { m = typeof raw === "string" ? JSON.parse(raw || "{}") : (raw || {}); } catch (e) { m = {}; }
        const L = Array.isArray(m) ? m : Object.values(m || {});
        finCache = L.filter((x) => x && typeof x === "object"); finEm = Date.now();
      }
      const cid = String(customerId || "");
      const meus = finCache.filter((x) => String(x.customerId || "") === cid);
      (contratos || []).forEach((c) => {
        if (!c || c.situacao !== "quitado") return;
        const pr = meus.find((x) => [x.titulo, x.contractId, x.receivableBillId].some((v) => v != null && String(v) === String(c.titulo)));
        if (!pr) return;
        const concluido = !!(pr.finishedAt || pr.status === "concluido" || pr.status === "finalizado");
        if (!concluido && !(c.fim && c.fim.modo === "antecipacao")) return;
        c.fim = Object.assign({}, c.fim || {}, { modo: "financiamento", data: (c.fim && c.fim.data) || String(pr.finishedAt || "").slice(0, 10) });
      });
    } catch (e) { /* sem financiamento, segue */ }
    return contratos;
  }

  return { PESOS, FAIXAS, calcular, fimTexto, marcarFinanciamento, composicaoHtml, regrasHtml, pesos, carregarPesos, carregarIpca, definirIpca, fatorIpca, definirPesos, faixaDe, contratosDoSienge, juridicoDoCliente, vereditoVenda };
});
