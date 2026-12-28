/* Órion (transição) › Orçamento de vendas › aba "Receita das vendas" (02/12/2026).
 * Transforma as vendas orçadas (unidades × ticket por plano) em receita de caixa, pela regra do Orçamento de empreendimento
 * do Integra (orcamento-modulo.js · vendasNoMes): a entrada entra no mês da venda e o saldo (ticket − entrada) é pago em
 * parcelas pela tabela Price a partir do mês seguinte; cada distrato orçado tira uma parcela média dos meses seguintes.
 * As condições de cada plano (entrada, parcelas e juros) vêm, nesta ordem:
 *   1. Tabela vigente do Integra (Comercial › Tabelas vigentes) do empreendimento, no mesmo prazo;
 *   2. contratos de venda do Sienge dos últimos 12 meses do empreendimento, no prazo mais próximo (entrada e juros médios);
 *   3. viabilidade aprovada ligada ao centro de custo (juros do plano; entrada 0);
 *   4. nada encontrado: aviso na tela (calcula sem entrada e sem juros).
 * O número de parcelas sai do nome do plano do Órion ("120x", "36x"; "À vista" = pagamento no mês da venda).
 * Compara com o orçamento de receitas 2027 do Integra (base RECEITAS: origem "Novas vendas").
 * Só mostra: não grava nada. Funções de cálculo puras em window.OrionReceitaVendas (e no node, para os testes). */
(function (raiz, fabrica) {
  const api = fabrica();
  if (typeof module === "object" && module.exports) module.exports = api;
  else raiz.OrionReceitaVendas = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const num = (v) => { if (v == null || v === "") return 0; if (typeof v === "number") return isFinite(v) ? v : 0; const n = Number(String(v).replace("%", "").replace(/\s/g, "").replace(/\./g, "").replace(",", ".")); return isFinite(n) ? n : 0; };
  /** Parcelas do plano pelo nome ("120x" → 120; "À vista" → 0). */
  function parcelasDoPlano(nome) { const t = String(nome || ""); if (/vista|[uú]nic/i.test(t)) return 0; const m = /(\d+)/.exec(t); return m ? Number(m[1]) : 0; }
  /** Parcela pela tabela Price (igual a OrcamentoModuloApp.parcelaPlano), em centavos. */
  function pmt(saldo, n, jurosPct) {
    if (!(saldo > 0) || !(n > 0)) return 0;
    const i = (Number(jurosPct) || 0) / 100;
    if (!(i > 0)) return saldo / n;
    const pot = Math.pow(1 + i, n);
    return pot > 1 ? (saldo * i * pot) / (pot - 1) : saldo / n;
  }
  /** Condição da tabela vigente para o prazo (primeira linha do prazo). rows: linhas de tabelas_vigentes. */
  function daTabela(rows, n) {
    const r = (rows || []).find((x) => { const p = String(x.plano || ""); return n === 0 ? /vista|[uú]nic|^\s*1\s*$/i.test(p) : String(p).replace(/\D/g, "") === String(n); });
    if (!r) return null;
    return { entradaPct: num(r.entradaMin), juros: num(r.taxaJuros), fonte: "tabela vigente", detalhe: [r.entradaMin ? "entrada " + r.entradaMin : "sem entrada", r.parcelamentoEntrada ? "entrada em " + r.parcelamentoEntrada : "", r.taxaJuros ? "juros " + r.taxaJuros + " a.m." : "", r.reajuste ? "reajuste " + r.reajuste : ""].filter(Boolean).join(" · ") };
  }
  /** Entrada e juros médios dos contratos (já resumidos: [{ n, entradaPct, juros, valor }]) do prazo mais próximo. */
  function dosContratos(contratos, n) {
    const tol = Math.max(6, n * 0.15);
    const l = (contratos || []).filter((c) => (n === 0 ? c.n <= 1 : Math.abs(c.n - n) <= tol));
    const v = l.reduce((s, c) => s + c.valor, 0);
    if (!l.length || !(v > 0)) return null;
    const ent = l.reduce((s, c) => s + c.entradaPct * c.valor, 0) / v, jur = l.reduce((s, c) => s + c.juros * c.valor, 0) / v;
    return { entradaPct: ent, juros: jur, fonte: "contratos do Sienge", detalhe: `${l.length} contrato(s) dos últimos 12 meses · entrada média ${ent.toFixed(1).replace(".", ",")}% · juros ${jur.toFixed(4).replace(".", ",")}% a.m.` };
  }
  /** Resumo de um contrato de venda do Sienge para a cascata: parcelas mensais, % de entrada e juros ao mês. */
  function resumoContrato(c) {
    const total = Math.abs(Number(c.totalSellingValue != null ? c.totalSellingValue : c.value) || 0);
    if (!(total > 0)) return null;
    const pcs = c.paymentConditions || [];
    const pm = pcs.filter((p) => String(p.conditionTypeId || "").toUpperCase() === "PM");
    const n = pm.reduce((s, p) => Math.max(s, Number(p.installmentsNumber) || 0), 0);
    const ent = pcs.filter((p) => String(p.conditionTypeId || "").toUpperCase() !== "PM" && (Number(p.installmentsNumber) || 0) <= 12).reduce((s, p) => s + (Number(p.totalValue) || 0), 0);
    let j = pm.length ? Number(pm[0].interestPercentage) || 0 : 0;
    if (j > 3) j = (Math.pow(1 + j / 100, 1 / 12) - 1) * 100; // veio ao ano: leva ao mês
    if (j < 0.0001) j = 0;
    return { n, entradaPct: Math.min(100, (ent / total) * 100), juros: j, valor: total, data: String(c.contractDate || c.issueDate || "").slice(0, 7) };
  }
  /**
   * Receita de caixa das vendas orçadas de um empreendimento no ano. linhas: linhas da grade do empreendimento
   * ({ plano_venda, distrato, meses: [{ vendas, ticket (centavos) }] }); cond(n) → { entradaPct, juros, fonte, detalhe } | null.
   * Devolve { ent[12], parc[12], abate[12], total[12], depois (recebido depois de dezembro), planos: [{ plano, n, cond }] } em centavos.
   */
  function receitaDoEmpreendimento(linhas, cond) {
    const z = () => new Array(12).fill(0), ent = z(), parc = z(), abate = z();
    let depois = 0, uPm = 0, vPm = 0;
    const planos = [], dist = z();
    (linhas || []).forEach((l) => {
      if (l.distrato) { l.meses.forEach((m, i) => { dist[i] += Math.abs(Number(m.vendas) || 0); }); return; }
      const n = parcelasDoPlano(l.plano_venda), c = cond(n) || null, eP = c ? c.entradaPct : 0, j = c ? c.juros : 0;
      planos.push({ plano: l.plano_venda || "sem plano", n, cond: c });
      l.meses.forEach((m, i) => {
        const u = Math.max(0, Math.round(Math.abs(Number(m.vendas) || 0))), t = Number(m.ticket) || 0;
        if (!u || !t) return;
        if (n === 0) { ent[i] += u * t; return; }
        const e = Math.min(t, (t * eP) / 100), p = pmt(t - e, n, j);
        ent[i] += u * e; uPm += u; vPm += u * p;
        for (let k = 1; k <= n; k++) { const mm = i + k; if (mm < 12) parc[mm] += u * p; else depois += u * p; }
      });
    });
    const media = uPm ? vPm / uPm : 0;
    let acum = 0;
    for (let i = 0; i < 12; i++) { abate[i] = Math.min(parc[i], acum * media); acum += dist[i]; }
    const total = ent.map((v, i) => v + parc[i] - abate[i]);
    return { ent, parc, abate, total, depois, planos, parcelaMedia: media };
  }
  return { parcelasDoPlano, pmt, daTabela, dosContratos, resumoContrato, receitaDoEmpreendimento };
});

/* Tela: a aba "Receita das vendas" na edição do orçamento/forecast de vendas (orion-orcamento-grade.js). */
if (typeof window !== "undefined" && window.OrionOrcamentosApp) Object.assign(window.OrionOrcamentosApp, {
  /** Lê uma vez as tabelas vigentes e, para os empreendimentos que precisarem, os contratos dos últimos 12 meses. */
  async carregarCondicoesVendas() {
    if (this._condCarregando) return;
    const e = this.edicao; if (!e) return;
    this._condCarregando = true;
    const RV = window.OrionReceitaVendas;
    try {
      if (!this._tabelasVig) {
        let l = [];
        try { if (window.DadosEngenharia) l = await window.DadosEngenharia.tabela("tabelas_vigentes").listar(); } catch (err) { l = []; }
        this._tabelasVig = {}; (l || []).forEach((t) => { this._tabelasVig[String(t.enterpriseId)] = t; });
      }
      this._contratosVendas = this._contratosVendas || {};
      const ccs = [...new Set(e.grade.filter((l) => !l.distrato).map((l) => String(l.cc)))];
      const precisa = ccs.filter((cc) => this._contratosVendas[cc] === undefined && e.grade.some((l) => String(l.cc) === cc && !l.distrato && !RV.daTabela((this._tabelasVig[cc] || {}).rows, RV.parcelasDoPlano(l.plano_venda))));
      const d0 = new Date(), limite = `${d0.getFullYear() - 1}-${String(d0.getMonth() + 1).padStart(2, "0")}`;
      const fila = precisa.slice();
      await Promise.all([0, 1, 2].map(async () => {
        while (fila.length) {
          const cc = fila.shift();
          const lista = [];
          try {
            for (const sit of [2, 4]) {
              for (let off = 0; off < 20000; off += 200) {
                const r = await window.siengeFetchWithRetry(`/sales-contracts?enterpriseId=${encodeURIComponent(cc)}&situation=${sit}&limit=200&offset=${off}`);
                const l = (r && r.results) || [];
                l.forEach((c) => { const x = RV.resumoContrato(c); if (x && x.data >= limite) lista.push(x); });
                if (l.length < 200) break;
              }
            }
            this._contratosVendas[cc] = lista;
          } catch (err) { this._contratosVendas[cc] = []; }
        }
      }));
    } finally { this._condCarregando = false; }
    if (this.edicao && this.edicao.abaVendas === "receita") this.render();
  },
  /** Condição de um empreendimento e prazo pela cascata (tabela vigente → contratos → viabilidade → nada). */
  condicaoVenda(cc, n) {
    const RV = window.OrionReceitaVendas;
    const t = RV.daTabela(((this._tabelasVig || {})[String(cc)] || {}).rows, n);
    if (t) return t;
    const c = RV.dosContratos((this._contratosVendas || {})[String(cc)], n);
    if (c) return c;
    const VA = window.OrionViabilidadesApp;
    const v = ((VA && VA.lista) || []).find((d) => !d.excluido && d.status === "Aprovado" && String(d.obra_cc || d.obra_cost_center_id || "") === String(cc));
    if (v) {
      let jaa = 0;
      try { const f = (VA.fasesDe(v) || [])[0] || {}, rev = f.revenue || {}, cp = typeof rev.condicoes_pagamento_json === "string" ? JSON.parse(rev.condicoes_pagamento_json) : rev.condicoes_pagamento_json; const c0 = Array.isArray(cp) && cp[0] ? cp[0] : {}; jaa = Number(c0.taxa_juros_aa || rev.taxa_juros_aa) || 0; } catch (err) { jaa = 0; }
      const jm = jaa ? (Math.pow(1 + jaa / 100, 1 / 12) - 1) * 100 : 0;
      return { entradaPct: 0, juros: jm, fonte: "viabilidade", detalhe: `viabilidade "${v.project_name || ""}" · sem entrada · juros ${jm.toFixed(4).replace(".", ",")}% a.m.` };
    }
    return null;
  },
  /** Corpo da aba "Receita das vendas" (tabela) e o aviso dos planos sem condição. */
  htmlReceitaVendas(casa) {
    const e = this.edicao, C = this.C(), RV = window.OrionReceitaVendas, MES = C.MESES;
    if (!RV) return { corpo: "", aviso: "" };
    // empreendimento que entrou na grade depois da 1ª leitura (Incluir linha, outro documento) também precisa dos contratos (18/12/2026)
    const faltaCtr = !!this._tabelasVig && e.grade.some((l) => !l.distrato && (this._contratosVendas || {})[String(l.cc)] === undefined
      && !RV.daTabela(((this._tabelasVig || {})[String(l.cc)] || {}).rows, RV.parcelasDoPlano(l.plano_venda)));
    if (!this._tabelasVig || this._condCarregando || faltaCtr) { setTimeout(() => this.carregarCondicoesVendas(), 0); }
    const ano = Number(this.aberto && this.aberto.cab && this.aberto.cab.ano);
    const origem = ano === 2027 && window.ORCAMENTO_ORIGEM_2027 ? window.ORCAMENTO_ORIGEM_2027 : null;
    const basePorCc = {};
    if (origem) Object.entries(origem).forEach(([k, v]) => { const cc = String(k.split("|")[1] || ""); if (!v || !Array.isArray(v.vm)) return; const b = (basePorCc[cc] = basePorCc[cc] || new Array(12).fill(0)); v.vm.forEach((x, i) => { b[i] += Math.round((Number(x) || 0) * 100); }); });
    const por = new Map();
    e.grade.forEach((l) => { if (!casa(l)) return; if (!por.has(l.cc)) por.set(l.cc, { cc: l.cc, nome: l.cc_nome, linhas: [] }); por.get(l.cc).linhas.push(l); });
    const f = (v) => (v ? C.fmtReais(Math.round(v), true) : "");
    const td = (v, st) => `<td class="is-right" style="${st || ""}">${f(v)}</td>`;
    const soma = (a) => a.reduce((s, v) => s + v, 0);
    const sem = [];
    let corpo = "", tot = new Array(12).fill(0), totBase = new Array(12).fill(0), totDepois = 0;
    [...por.values()].sort((x, y) => String(x.cc).localeCompare(String(y.cc), "pt-BR", { numeric: true })).forEach((p) => {
      const r = RV.receitaDoEmpreendimento(p.linhas, (n) => this.condicaoVenda(p.cc, n));
      if (!r.planos.length) return;
      r.planos.forEach((pl) => { if (!pl.cond) sem.push(`${p.cc} ${p.nome} · ${pl.plano}`); });
      const fontes = r.planos.map((pl) => `<span style="border:1px solid #e2e8f0;border-radius:10px;padding:1px 8px;background:${pl.cond ? "#f8fafc" : "#fef2f2"}"><b>${this.esc(pl.plano)}</b>: ${pl.cond ? this.esc(pl.cond.fonte + " · " + pl.cond.detalhe) : "sem condição (calculado sem entrada e sem juros)"}</span>`).join(" ");
      const base = basePorCc[String(p.cc)] || null;
      r.total.forEach((v, i) => { tot[i] += v; if (base) totBase[i] += base[i]; });
      totDepois += r.depois;
      corpo += `<tr class="og-grupo"><td>${this.esc(p.cc)} ${this.esc(p.nome)}</td>${r.total.map((v) => td(v, "font-weight:700")).join("")}<td class="is-right" style="font-weight:700">${f(soma(r.total))}</td></tr>
        <tr><td colspan="14" style="padding-left:18px;font-size:0.7rem;color:#475569;white-space:normal"><div style="display:flex;flex-wrap:wrap;gap:4px">${fontes}</div></td></tr>
        <tr><td style="padding-left:18px">Entradas (mês da venda)</td>${r.ent.map((v) => td(v)).join("")}${td(soma(r.ent))}</tr>
        <tr><td style="padding-left:18px">Parcelas (a partir do mês seguinte)</td>${r.parc.map((v) => td(v)).join("")}${td(soma(r.parc))}</tr>
        ${soma(r.abate) ? `<tr><td style="padding-left:18px;color:#b91c1c">(−) Parcelas dos distratos</td>${r.abate.map((v) => td(v ? -v : 0, "color:#b91c1c")).join("")}${td(-soma(r.abate), "color:#b91c1c")}</tr>` : ""}
        ${base ? `<tr><td style="padding-left:18px;color:#0284c7">Orçamento de receitas 2027 — novas vendas</td>${base.map((v) => td(v, "color:#0284c7")).join("")}${td(soma(base), "color:#0284c7")}</tr>
          <tr><td style="padding-left:18px;color:#475569">Diferença (vendas − receitas)</td>${r.total.map((v, i) => td(v - base[i], v - base[i] < 0 ? "color:#b91c1c" : "")).join("")}${td(soma(r.total) - soma(base))}</tr>` : ""}
        ${r.depois ? `<tr><td colspan="14" style="padding-left:18px;font-size:0.7rem;color:#64748b">Parcelas destas vendas depois de dezembro: ${f(r.depois)}</td></tr>` : ""}`;
    });
    if (corpo) corpo += `<tr class="oo-total"><td>Total</td>${tot.map((v) => td(v)).join("")}${td(soma(tot))}</tr>${origem ? `<tr><td style="color:#0284c7">Orçamento de receitas 2027 — novas vendas</td>${totBase.map((v) => td(v, "color:#0284c7")).join("")}${td(soma(totBase), "color:#0284c7")}</tr>` : ""}${totDepois ? `<tr><td colspan="14" style="font-size:0.72rem;color:#64748b">Parcelas das vendas do ano que caem depois de dezembro: ${f(totDepois)}</td></tr>` : ""}`;
    const carregando = !this._tabelasVig || this._condCarregando;
    const aviso = (carregando ? `<div style="padding:8px 12px;border:1px solid #e2e8f0;background:#f8fafc;color:#475569;border-radius:8px;margin-bottom:8px;font-size:0.8rem">Lendo as tabelas vigentes e os contratos do Sienge para as condições dos planos…</div>` : "")
      + (sem.length && !carregando ? `<div style="padding:8px 12px;border:1px solid #fde68a;background:#fffbeb;color:#92400e;border-radius:8px;margin-bottom:8px;font-size:0.8rem"><b>Planos sem condição</b> (sem tabela vigente, sem contrato dos últimos 12 meses e sem viabilidade ligada): ${sem.map((x) => this.esc(x)).join("; ")}. Calculei sem entrada e sem juros.</div>` : "");
    return { corpo, aviso };
  }
});
