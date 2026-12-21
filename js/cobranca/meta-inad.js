/**
 * 20/12/2026: Meta de inadimplência 2026 (Cobrança). Regras puras, sem nome nem CPF; servem ao servidor
 * (snapshot diário, api/_lib/morning-warmup.js) e ao app (vistoria-app/cobranca.js). Arquivo em js/ para o app carregar (a pasta lib/ não é servida).
 *
 * Dois indicadores, sempre sem a empresa 3 (Terra do Araçari), nem no numerador nem no denominador:
 *   Contratos = títulos com 31 dias ou mais de atraso ÷ contratos ativos (em dia + em atraso).
 *   Valor     = valor em atraso dos títulos com 31 dias ou mais ÷ base.
 *               base = recebido dos contratos ativos + recebido dos que quitaram no mês da apuração
 *                      + recebido dos distratados no mês da apuração + o próprio valor em atraso 31+
 *               (o que tinha que receber e o que foi recebido; distratos contam como carteira até o mês do distrato).
 * Numerador: aging do snapshot do Dashboard de inadimplência (data_json.companies[].aging, faixas de 31 dias ou mais).
 * Denominador: batimento diário do estoque (estoque_comercial), por centro de custo; os centros da empresa 3 saem.
 *
 * Linhas de meta (e-mail "Resultado inadimplência"): Meta 100% = média da transição (set/2025 a mai/2026) − 10%;
 * Curva 80% = − 5%; Curva 120% = − 15%. Quanto menor o índice, melhor.
 * Jun a nov/2026 são os números oficiais do e-mail; de dez/2026 em diante o Integra calcula (fechamento no 2º dia útil).
 * A configuração `cobranca/meta_2026` (configuracoes), se existir, substitui os padrões abaixo.
 */
(function (raiz) {
  "use strict";

  const PADRAO = {
    inicio: "2026-06",
    excluir_empresas: [3],
    excluir_cc: [14900],
    dias_min: 31,
    transicao: "set/2025 a mai/2026",
    linhas: {
      valor: { c80: 1.10, m100: 1.04, c120: 0.98 },
      contratos: { c80: 11.21, m100: 10.62, c120: 10.03 }
    },
    oficial: {
      "2026-06": { valor: 1.28, contratos: 12.59 },
      "2026-07": { valor: 1.22, contratos: 11.03 },
      "2026-08": { valor: 1.15, contratos: 10.24 },
      "2026-09": { valor: 1.10, contratos: 9.78 },
      "2026-10": { valor: 1.10, contratos: 11.12 },
      "2026-11": { valor: 1.13, contratos: 11.88 }
    }
  };

  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const r2 = (v) => Math.round(num(v) * 100) / 100;

  function config(c) {
    const o = c && typeof c === "object" ? c : {};
    const L = o.linhas || {};
    return {
      inicio: o.inicio || PADRAO.inicio,
      excluir_empresas: (Array.isArray(o.excluir_empresas) ? o.excluir_empresas : PADRAO.excluir_empresas).map(String),
      excluir_cc: (Array.isArray(o.excluir_cc) ? o.excluir_cc : PADRAO.excluir_cc).map(String),
      dias_min: num(o.dias_min) || PADRAO.dias_min,
      transicao: o.transicao || PADRAO.transicao,
      linhas: {
        valor: Object.assign({}, PADRAO.linhas.valor, L.valor || {}),
        contratos: Object.assign({}, PADRAO.linhas.contratos, L.contratos || {})
      },
      oficial: Object.assign({}, PADRAO.oficial, o.oficial || {})
    };
  }

  // Faixas do aging do snapshot que entram com o corte de dias (31 → todas menos d0_30).
  const FAIXAS_AGING = [["d0_30", 0], ["d31_60", 31], ["d61_90", 61], ["d91_120", 91], ["d120p", 121]];
  function entraAging(chave, diasMin) {
    const f = FAIXAS_AGING.find((x) => x[0] === chave);
    return !!f && f[1] >= diasMin;
  }

  /**
   * Numerador e centros excluídos a partir das empresas do snapshot (data_json.companies).
   * Devolve { valor, titulos, ccExcluidos:Set }.
   */
  function numerador(companies, cfg) {
    const C = config(cfg);
    const ex = new Set(C.excluir_empresas);
    const cc = new Set(C.excluir_cc);
    let valor = 0, titulos = 0;
    (Array.isArray(companies) ? companies : []).forEach((c) => {
      if (!c) return;
      if (ex.has(String(c.company_id))) {
        (c.cost_centers || []).forEach((x) => { if (x && x.id != null) cc.add(String(x.id)); });
        return;
      }
      const ag = c.aging || {};
      Object.keys(ag).forEach((k) => {
        if (!entraAging(k, C.dias_min)) return;
        valor += num(ag[k] && ag[k].value);
        titulos += num(ag[k] && ag[k].count);
      });
    });
    return { valor: r2(valor), titulos, ccExcluidos: cc };
  }

  /**
   * calcular({ companies, emp, cfg })
   *   companies: data_json.companies do snapshot (aging por empresa, com os centros de custo)
   *   emp: [{ id (centro de custo), ativos, recebido, recebidoQuitMes, recebidoDistMes }]
   * Devolve { contratos:{atraso31,ativos,pct}, valor:{atraso31,recebido,quitMes,distMes,base,pct} }.
   */
  function calcular(entrada) {
    const e = entrada || {};
    const N = numerador(e.companies, e.cfg);
    let ativos = 0, recebido = 0, quitMes = 0, distMes = 0;
    (Array.isArray(e.emp) ? e.emp : []).forEach((x) => {
      if (!x || N.ccExcluidos.has(String(x.id))) return;
      ativos += num(x.ativos);
      recebido += num(x.recebido);
      quitMes += num(x.recebidoQuitMes);
      distMes += num(x.recebidoDistMes);
    });
    const base = baseValor({ recebido, quitMes, distMes, atraso: N.valor });
    return {
      contratos: { atraso31: N.titulos, ativos, pct: ativos > 0 ? Math.round(N.titulos / ativos * 10000) / 100 : null },
      valor: { atraso31: N.valor, recebido: r2(recebido), quitMes: r2(quitMes), distMes: r2(distMes), base: r2(base), pct: base > 0 ? Math.round(N.valor / base * 10000) / 100 : null },
      excluidos: Array.from(N.ccExcluidos)
    };
  }

  // Base do valor num lugar só: o que foi recebido (ativos + quitados e distratos do mês) + o que tinha que receber.
  function baseValor(p) {
    return num(p.recebido) + num(p.quitMes) + num(p.distMes) + num(p.atraso);
  }

  /** Faixa do índice contra as linhas: "120" (melhor que a curva 120%), "100" (bateu a meta), "80" (só a curva 80%), "fora". */
  function faixa(pct, linhas) {
    if (pct == null || !linhas) return "";
    const v = num(pct);
    if (v <= num(linhas.c120)) return "120";
    if (v <= num(linhas.m100)) return "100";
    if (v <= num(linhas.c80)) return "80";
    return "fora";
  }
  const NOME_FAIXA = { "120": "Curva 120%", "100": "Meta 100%", "80": "Curva 80%", fora: "Fora da meta", "": "—" };

  /** Meses de inicio até ate (YYYY-MM), inclusive. */
  function meses(inicio, ate) {
    const out = [];
    let m = inicio;
    for (let i = 0; i < 60 && m <= ate; i++) {
      out.push(m);
      const [y, mm] = m.split("-").map(Number);
      m = mm === 12 ? (y + 1) + "-01" : y + "-" + String(mm + 1).padStart(2, "0");
    }
    return out;
  }
  const mesAnterior = (m) => { const [y, mm] = m.split("-").map(Number); return mm === 1 ? (y - 1) + "-12" : y + "-" + String(mm - 1).padStart(2, "0"); };

  const API = { PADRAO, config, numerador, calcular, baseValor, faixa, NOME_FAIXA, meses, mesAnterior };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  if (raiz && typeof raiz === "object" && raiz.window === raiz) raiz.IntegraMetaInad = API;
})(typeof window !== "undefined" ? window : this);
