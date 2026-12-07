/* Órion (transição) › Dashboard de orçamento — recursos comuns a todas as abas (03/12/2026):
 *  1) Tipo de análise Individual / Consolidado (no topo, vale para todas as abas): Individual = valores de cada empresa, inteiros;
 *     Consolidado = só a parte da Moura Leite: valores × % de consolidação da empresa (cadastro de Empresas, o mesmo % do DFC
 *     gerencial) e centros de PARCERIA zerados (a parte do parceiro). Aplicado no filtro de empresas (OrionFiltros.filtrarEmpresas)
 *     das telas do Dashboard, então todos os quadros da aba mudam juntos. O Acompanhamento por Área já mostra Cheio e MLDU lado a lado.
 *  2) Tabela "Resultado por empresa" (orçado, realizado, diferença, %) nas abas (a Receita Bruta já abre por empresa); na Geração de Caixa, por empresa e por produto.
 *  3) Última atualização (quando a aba foi calculada) no topo.
 * Os números são os mesmos de cada aba; nada é gravado. */
const OrionDashExtras = {
  tipo: "individual",
  _fat: null,
  consolidado() { return this.tipo === "consolidado"; },
  setTipo(v) {
    this.tipo = v === "consolidado" ? "consolidado" : "individual";
    this._fat = null;
    [window.OrionResumoApp, window.OrionAnaliticoApp].forEach((app) => {
      try { const r = app && typeof app.root === "function" ? app.root() : null; if (r && r.offsetParent !== null && typeof app.render === "function") app.render(); } catch (e) { /* tela */ }
    });
  },
  ehDash(app) { return !!app && (app === window.OrionResumoApp || app === window.OrionAnaliticoApp || app === window.OrionRecebGrupoApp); },
  esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); },

  /** % de consolidação da Moura Leite na empresa (0..1): o mesmo do DFC gerencial (cadastro de Empresas). */
  fatorEmpresa(emp) {
    const fx = window.FluxoCaixaApp;
    const lista = fx && typeof fx.allCompanies === "function" ? fx.allCompanies() : [];
    const c = lista.find((x) => String(x.id) === String(emp));
    if (c) return c.consolidacao ? Math.max(0, Math.min(100, Number(c.pct) || 0)) / 100 : 0;
    const cf = (window.EmpresasState && EmpresasState.customFields) || {};
    const n = Number(String((cf[String(emp)] || {}).percentual_mldu || "").replace(",", "."));
    return isFinite(n) && n > 0 ? Math.min(100, n) / 100 : 0;
  },
  /** Fator de um centro de custo no consolidado: 0 na parceria; senão o % da empresa do centro. */
  fatorCc(cc) {
    const k = String(cc || "").replace(/\D/g, "");
    if (!this._fat) {
      this._fat = new Map();
      const cat = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || [];
      this._nomes = new Map(cat.map((c) => [String(c.id).replace(/\D/g, ""), String(c.name || c.nome || "")]));
      this._emp = window.OrionFiltros ? OrionFiltros.mapaCcEmpresa() : {};
    }
    if (this._fat.has(k)) return this._fat.get(k);
    const f = /PARCERIA/i.test(this._nomes.get(k) || "") ? 0 : this.fatorEmpresa(this._emp[k] || "");
    this._fat.set(k, f);
    return f;
  },
  /** Aplica o consolidado em linhas do orçamento ({cc, m[12]}) e alocações do realizado ({cc, valor}). */
  aplicar(linhas, alocacoes) {
    const L = (linhas || []).map((l) => { const f = this.fatorCc(l.cc); return f === 1 ? l : Object.assign({}, l, { m: (l.m || []).map((v) => Math.round((Number(v) || 0) * f)) }); });
    const A = (alocacoes || []).map((a) => { const f = this.fatorCc(a.cc); return f === 1 ? a : Object.assign({}, a, { valor: (Number(a.valor) || 0) * f }); });
    return { linhas: L, alocacoes: A };
  },

  /** Botões do tipo de análise + última atualização (vai no topo do Dashboard). */
  htmlTopo(tela) {
    const T = window.OrionDashOrcamento && OrionDashOrcamento.TELAS[tela];
    const app = T && T.app ? T.app() : null;
    const receb = tela === "analitico" && window.OrionRecebGrupoApp && OrionRecebGrupoApp.ativo;
    const em = receb ? OrionRecebGrupoApp._calcEm : app && app._calcEm;
    const quando = em ? new Date(em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
    const btn = (v, t) => `<button type="button" class="btn ${this.tipo === v ? "btn-primary" : "btn-secondary"}" style="height:32px;padding:0 12px;font-size:0.75rem" onclick="OrionDashExtras.setTipo('${v}')">${t}</button>`;
    const tipo = tela === "area" ? `<span style="font-size:0.72rem;color:#64748b">Esta aba já mostra Cheio e MLDU lado a lado.</span>`
      : `<span style="font-size:0.7rem;font-weight:700;color:#64748b;text-transform:uppercase">Tipo de análise</span><div style="display:flex;gap:4px">${btn("individual", "Individual")}${btn("consolidado", "Consolidado")}</div>
         <span style="font-size:0.7rem;color:#64748b">${this.consolidado() ? "Só a parte da Moura Leite (% de consolidação da empresa no cadastro de Empresas; centros de parceria ficam fora)." : "Valores de cada empresa, inteiros."}</span>`;
    return `<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:10px">${tipo}
      <span style="margin-left:auto;font-size:0.72rem;color:#64748b">${quando ? `Última atualização: <b>${quando}</b>` : "Ainda não calculado"}</span></div>`;
  },

  /** Tabela por empresa. itens: [{cc, tipo, o[12], r[12]}]; colunas: "resultado" (receitas, despesas, resultado) ou "simples". */
  htmlEmpresas(itens, ms, ref, modo, titulo) {
    const F = window.OrionFiltros, mapa = F.mapaCcEmpresa();
    const soma = (arr) => ms.reduce((s, m) => s + (Number(arr[m - 1]) || 0), 0);
    const g = new Map();
    itens.forEach((x) => {
      const e = mapa[String(x.cc)] || "—";
      if (!g.has(e)) g.set(e, { e, nome: F.nomeEmpresa(e) || (e === "—" ? "Sem empresa no cadastro" : "Empresa " + e), rO: 0, rR: 0, dO: 0, dR: 0, o: 0, r: 0 });
      const y = g.get(e), o = soma(x.o || []), r = soma(x.r || []);
      if (x.tipo === "RECEITAS") { y.rO += o; y.rR += r; } else { y.dO += o; y.dR += r; }
      y.o += o; y.r += r;
    });
    const lista = [...g.values()].filter((y) => y.o || y.r || y.rO || y.dO || y.rR || y.dR);
    const C = window.OrionOrcamentoCalc, f = (c) => (c ? C.fmtReais(c, true) : "—");
    const pct = (a, b) => (b > 0 ? ((a / b) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%" : "—");
    const cor = (v) => (v < 0 ? "#b91c1c" : v > 0 ? "#047857" : "#475569");
    let cab, linha, tot;
    if (modo === "resultado") {
      lista.forEach((y) => { y.sO = y.rO - y.dO; y.sR = y.rR - y.dR; });
      lista.sort((a, b) => Math.abs(b.sR) - Math.abs(a.sR));
      const T = lista.reduce((t, y) => { ["rO", "rR", "dO", "dR", "sO", "sR"].forEach((c) => { t[c] += y[c]; }); return t; }, { rO: 0, rR: 0, dO: 0, dR: 0, sO: 0, sR: 0 });
      cab = `<tr><th rowspan="2">Empresa</th><th colspan="2" class="is-center">Entradas</th><th colspan="2" class="is-center">Saídas</th><th colspan="2" class="is-center">Geração de caixa</th><th rowspan="2" class="is-right">Diferença</th><th rowspan="2" class="is-right">% realizado</th></tr>
        <tr><th class="is-right">${ref}</th><th class="is-right">Realizado</th><th class="is-right">${ref}</th><th class="is-right">Realizado</th><th class="is-right">${ref}</th><th class="is-right">Realizado</th></tr>`;
      linha = (y, b) => `<td class="is-right">${f(y.rO)}</td><td class="is-right">${b ? "<b>" : ""}${f(y.rR)}${b ? "</b>" : ""}</td><td class="is-right">${f(y.dO)}</td><td class="is-right">${f(y.dR)}</td><td class="is-right">${f(y.sO)}</td><td class="is-right"><b>${f(y.sR)}</b></td><td class="is-right" style="color:${cor(y.sR - y.sO)};font-weight:700">${f(y.sR - y.sO)}</td><td class="is-right">${pct(y.sR, y.sO)}</td>`;
      tot = T;
    } else {
      lista.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
      const T = lista.reduce((t, y) => { t.o += y.o; t.r += y.r; return t; }, { o: 0, r: 0 });
      const desp = itens.length && itens[0].tipo !== "RECEITAS";
      cab = `<tr><th>Empresa</th><th class="is-right">${ref}</th><th class="is-right">Realizado</th><th class="is-right">Diferença (realizado − ${ref.toLowerCase()})</th><th class="is-right">% realizado</th></tr>`;
      linha = (y) => { const d = y.r - y.o, c = desp ? -d : d; return `<td class="is-right">${f(y.o)}</td><td class="is-right"><b>${f(y.r)}</b></td><td class="is-right" style="color:${cor(c)};font-weight:700">${f(d)}</td><td class="is-right">${pct(y.r, y.o)}</td>`; };
      tot = T;
    }
    const corpo = lista.map((y, i) => `<tr style="${i % 2 ? "background:#f8fafc" : ""}"><td>${this.esc(y.e)} - ${this.esc(y.nome)}</td>${linha(y)}</tr>`).join("");
    return `<div class="or-sec" style="font-weight:800;color:#105436;margin:10px 0 6px">${titulo || "Resultado por empresa"}</div>
      <div class="cc-scroll" style="margin-bottom:12px"><table class="cc-table" style="min-width:${modo === "resultado" ? 1000 : 700}px"><thead>${cab}</thead>
      <tbody>${corpo || `<tr><td colspan="9" style="text-align:center;padding:14px">Sem valores.</td></tr>`}<tr class="or-total oa-total" style="font-weight:800;background:#e7f6ee"><td>Total</td>${linha(tot, true)}</tr></tbody></table></div>`;
  },

  /** Geração de caixa por produto (empreendimento), com os centros do mesmo empreendimento juntos. */
  htmlProdutos(r, ms, ref, nomesCc) {
    const A = window.OrionResumoApp;
    if (!A || typeof A.rdEmpreendimentos !== "function") return "";
    const C = window.OrionOrcamentoCalc, f = (c) => (c ? C.fmtReais(c, true) : "—");
    const cor = (v) => (v < 0 ? "#b91c1c" : v > 0 ? "#047857" : "#475569");
    const emps = A.rdEmpreendimentos(r, nomesCc).filter((e) => e.rO || e.rR || e.dO || e.dR).sort((a, b) => Math.abs(b.resR) - Math.abs(a.resR));
    const T = emps.reduce((t, e) => { ["rO", "rR", "dO", "dR", "resO", "resR"].forEach((c) => { t[c] += e[c]; }); return t; }, { rO: 0, rR: 0, dO: 0, dR: 0, resO: 0, resR: 0 });
    const lin = (e, nome, i) => `<tr style="${i % 2 ? "background:#f8fafc" : ""}"><td style="white-space:normal">${nome}</td><td class="is-right">${f(e.rO)}</td><td class="is-right">${f(e.rR)}</td><td class="is-right">${f(e.dO)}</td><td class="is-right">${f(e.dR)}</td><td class="is-right">${f(e.resO)}</td><td class="is-right"><b>${f(e.resR)}</b></td><td class="is-right" style="color:${cor(e.resR - e.resO)};font-weight:700">${f(e.resR - e.resO)}</td></tr>`;
    return `<div class="or-sec" style="font-weight:800;color:#105436;margin:10px 0 6px">Geração de caixa por produto</div>
      <div class="cc-scroll" style="max-height:60vh;margin-bottom:12px"><table class="cc-table" style="min-width:1000px">
      <thead><tr><th rowspan="2">Produto (empreendimento)</th><th colspan="2" class="is-center">Entradas</th><th colspan="2" class="is-center">Saídas</th><th colspan="2" class="is-center">Geração de caixa</th><th rowspan="2" class="is-right">Diferença</th></tr>
      <tr><th class="is-right">${ref}</th><th class="is-right">Realizado</th><th class="is-right">${ref}</th><th class="is-right">Realizado</th><th class="is-right">${ref}</th><th class="is-right">Realizado</th></tr></thead>
      <tbody>${emps.map((e, i) => lin(e, `${this.esc(e.principal)} ${this.esc(e.nome)}${e.ccsLista.length > 1 ? ` <span style="font-size:0.64rem;background:#e2e8f0;color:#475569;border-radius:99px;padding:0 6px">${e.ccsLista.length} centros</span>` : ""}`, i)).join("")}
      <tr style="font-weight:800;background:#e7f6ee">${lin(T, "Total", 0).replace(/^<tr[^>]*>/, "")}</tbody></table></div>`;
  }
};
window.OrionDashExtras = OrionDashExtras;

(function () {
  const X = OrionDashExtras;
  // 1) consolidado no filtro de empresas das telas do Dashboard
  const F = window.OrionFiltros;
  if (F && !F._consLigado) {
    const orig = F.filtrarEmpresas;
    F.filtrarEmpresas = function (app, linhas, alocacoes) {
      const r = orig.call(this, app, linhas, alocacoes);
      if (!X.consolidado() || !X.ehDash(app)) return r;
      return X.aplicar(r.linhas, r.alocacoes);
    };
    F._consLigado = true;
  }
  // 3) topo: tipo de análise e última atualização
  const D = window.OrionDashOrcamento;
  if (D && !D._extrasLigado) {
    const origB = D.barra;
    D.barra = function (tela) {
      const h = origB.apply(this, arguments);
      const i = h.lastIndexOf("</div>");
      return i < 0 ? h : h.slice(0, i) + X.htmlTopo(tela) + h.slice(i);
    };
    // hora do cálculo de cada tela
    const marcar = (app) => {
      if (!app || app._emLigado || typeof app.calcular !== "function") return;
      const oc = app.calcular;
      app.calcular = async function () { const r = await oc.apply(this, arguments); if ((this.dados || this.resultado) && !this.erro) this._calcEm = Date.now(); return r; };
      app._emLigado = true;
    };
    [window.OrionResumoApp, window.OrionAnaliticoApp, window.OrionRecebGrupoApp].forEach(marcar);
    // a pré-carga calcula o Analítico numa cópia e depois entrega os dados: marca a hora também
    const origPre = D.preCarregar;
    D.preCarregar = async function () { const r = await origPre.apply(this, arguments); const A = window.OrionAnaliticoApp; if (A && A.dados && !A._calcEm) A._calcEm = Date.now(); return r; };
    D._extrasLigado = true;
  }

  // 2) Resultado por empresa — Resumo Geral e Geração de Caixa
  const R = window.OrionResumoApp;
  if (R && !R._empLigado) {
    const orig = R.htmlResultado;
    R.htmlResultado = function () {
      const h = orig.apply(this, arguments);
      if (this !== R || !this.resultado || (this.modoDash && ["resumo", "geracao"].indexOf(this.modoDash) < 0)) return h;
      try {
        const C = this.C(), F2 = window.OrionFiltros, d = this.resultado;
        const ms = F2.mesesAtivos(this, d.ate);
        const fd = F2.filtrarEmpresas(this, d.desp, d.real.alocacoes), fr = F2.filtrarEmpresas(this, d.rec, d.real.alocacoes);
        const r = C.resumoGeral(fd.linhas, fr.linhas, fd.alocacoes, ms);
        const ref = this.base === "forecast" ? "Forecast" : "Orçado";
        const itens = [];
        r.grupos.forEach((g) => g.planos.forEach((x) => itens.push(x)));
        if (this.modoDash === "geracao") {
          const nomesCc = {};
          d.desp.concat(d.rec).forEach((l) => { if (l.cc_nome && !nomesCc[l.cc]) nomesCc[l.cc] = l.cc_nome; });
          const extra = X.htmlEmpresas(itens, ms, ref, "resultado", "Geração de caixa por empresa") + X.htmlProdutos(r, ms, ref, nomesCc);
          const k = h.indexOf('<div class="or-sec">Mês a mês</div>');
          return k < 0 ? h + extra : h.slice(0, k) + extra + h.slice(k);
        }
        const k = h.indexOf('<div class="or-sec">Geração de caixa (receitas');
        const extra = X.htmlEmpresas(itens, ms, ref, "resultado", "Resultado por empresa");
        return k < 0 ? h + extra : h.slice(0, k) + extra + h.slice(k);
      } catch (e) { console.warn("[Dashboard] por empresa", e); return h; }
    };
    R._empLigado = true;
  }
  // Resultado por empresa — abas do Analítico (Analíticos I e II, Realizado CP, Investimentos)
  const A = window.OrionAnaliticoApp;
  if (A && !A._empLigado) {
    const orig = A.htmlResultado;
    A.htmlResultado = function () {
      const h = orig.apply(this, arguments);
      if (this !== A || !this.dados || this.visao === "bi" || this.visao === "pagamentos" || this.visao === "bruta" || this.visao === "empresa") return h;
      try {
        const C = this.C(), F2 = window.OrionFiltros, d = this.dados;
        const ms = F2.mesesAtivos(this, d.ate);
        const f = F2.filtrarEmpresas(this, C.filtrarRecorte(d.desp, this.conteudo), d.real.alocacoes);
        const a = C.analiticoGastos(f.linhas, f.alocacoes, ms, "cc", d.tipo);
        const itens = a.linhas.map((x) => Object.assign({}, x, { tipo: d.tipo }));
        const ref = this.base === "forecast" ? "Forecast" : "Orçado";
        const k = h.indexOf("</div>");
        const extra = X.htmlEmpresas(itens, ms, ref, "simples", "Resultado por empresa");
        return k < 0 ? extra + h : h.slice(0, k + 6) + extra + h.slice(k + 6);
      } catch (e) { console.warn("[Dashboard] por empresa", e); return h; }
    };
    A._empLigado = true;
  }
})();
