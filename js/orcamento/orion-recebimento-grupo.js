/* Órion (transição) › Dashboard de orçamento › Recebimento por Grupo (03/12/2026).
 * Mesma regra do BI (Power Query sobre o relatório 4929 "Contas Recebidas por Centro de Custo", Valor Líquido), com os
 * recebimentos lidos do Sienge pelo Integra (bulk-data de receitas, data de pagamento):
 *   dias da emissão do contrato até a baixa ≤ 30            → Sinal
 *   senão, valor líquido ≥ R$ 10.000                         → Antecipação
 *   senão, baixa 31 dias ou mais antes do vencimento         → Antecipação
 *   senão                                                    → Prestamista
 * Só documento CT (contrato) e operação "Recebimento"; o valor é o líquido rateado pelo % de cada centro de custo.
 * Grupo = empresa; produto = centro de custo. Não grava nada: lê o Sienge (pelo proxy) e guarda em memória. */
const OrionRecebGrupoApp = {
  ativo: false,
  EMPRESAS: [
    { id: "1", nome: "MLDU" }, { id: "2", nome: "CHÁCARA MOURA LEITE" }, { id: "3", nome: "TERRA DO ARAÇARI" },
    { id: "4", nome: "TERRAS DE ITU" }, { id: "6", nome: "ARAÇARI SPE" }, { id: "13", nome: "VERCELLINO" },
    { id: "28", nome: "RESERVA RAMOS" }, { id: "32", nome: "NOVO HORIZONTE ITATINGA" }, { id: "36", nome: "TAGUAÍ IPÊS III" }
  ],
  CLASSES: [["ant", "Antecipação", "#105436"], ["pre", "Prestamista", "#22a06b"], ["sin", "Sinal", "#f59e0b"]],
  ano: String(new Date().getFullYear()),
  ate: new Date().getMonth() + 1,
  empIds: null, empAberto: false, empBusca: "",
  dados: null, carregando: false, passo: "", erro: "", abertos: {}, _memo: {}, _promessa: null,

  root() { return document.getElementById("orion-analitico-root"); },
  esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); },
  fmt(c) { return (Math.round(c || 0) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 0 }); },
  mi(c) { const v = (c || 0) / 100, a = Math.abs(v); return a >= 1e6 ? (v / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " mi" : a >= 1e3 ? Math.round(v / 1e3).toLocaleString("pt-BR") + " mil" : Math.round(v).toLocaleString("pt-BR"); },
  ids() { return this.empIds ? this.empIds : this.EMPRESAS.map((e) => e.id); },
  chave() { return [this.ano, this.ate, this.ids().slice().sort().join(",")].join("|"); },
  dias(a, b) { return Math.round((Date.parse(a) - Date.parse(b)) / 86400000); },

  /** Classe do recebimento pela regra do BI. v em centavos. */
  classe(pagto, emissao, venc, v) {
    if (emissao && this.dias(pagto, emissao) <= 30) return "sin";
    if (v >= 1000000) return "ant";
    if (venc && this.dias(pagto, venc) <= -31) return "ant";
    return "pre";
  },

  /** Lê uma empresa no Sienge e soma por centro de custo × mês × classe. */
  async lerEmpresa(emp, ini, fim, acc) {
    const res = await window.siengeFetchWithRetry(`/bulk-data/v1/income?startDate=${ini}&endDate=${fim}&selectionType=P&companyId=${emp.id}`);
    const linhas = (res && res.data) || [];
    let n = 0;
    linhas.forEach((x) => {
      if (String(x.documentIdentificationId || "").trim() !== "CT") return;
      const cats = (x.receiptsCategories || []).filter((c) => c && c.costCenterId != null);
      (x.receipts || []).forEach((r) => {
        if (r.operationTypeName !== "Recebimento" || !r.paymentDate) return;
        const pg = String(r.paymentDate).slice(0, 10);
        if (pg < ini || pg > fim) return;
        const mes = Number(pg.slice(5, 7));
        const partes = cats.length ? cats : [{ costCenterId: "—", costCenterName: "Sem centro de custo", financialCategoryRate: 100 }];
        partes.forEach((c) => {
          const v = Math.round(Number(r.netAmount || 0) * Number(c.financialCategoryRate == null ? 100 : c.financialCategoryRate));
          if (!v) return;
          const cl = this.classe(pg, x.issueDate, x.dueDate, v);
          const k = emp.id + "|" + c.costCenterId;
          if (!acc.has(k)) acc.set(k, { emp: emp.id, grupo: emp.nome, cc: String(c.costCenterId), cc_nome: c.costCenterName || "", m: Array.from({ length: 12 }, () => ({ ant: 0, pre: 0, sin: 0 })) });
          acc.get(k).m[mes - 1][cl] += v;
          n++;
        });
      });
    });
    return n;
  },

  async calcular() {
    this.erro = "";
    const chave = this.chave();
    if (this._memo[chave]) { this.dados = this._memo[chave]; this.render(); return; }
    if (!this.ids().length) { this.erro = "Marque pelo menos uma empresa."; this.render(); return; }
    if (typeof window.siengeFetchWithRetry !== "function") { this.erro = "Conexão com o Sienge ainda não carregou. Recarregue a página."; this.render(); return; }
    this.carregando = true; this.erro = ""; this.dados = null; this.render();
    const ini = `${this.ano}-01-01`, fim = `${this.ano}-${String(this.ate).padStart(2, "0")}-${String(new Date(Number(this.ano), this.ate, 0).getDate()).padStart(2, "0")}`;
    const emps = this.EMPRESAS.filter((e) => this.ids().indexOf(e.id) >= 0);
    const acc = new Map(), falhas = [];
    let feitas = 0, movs = 0;
    try {
      const fila = emps.slice();
      const trabalhador = async () => {
        while (fila.length) {
          const e = fila.shift();
          try { movs += await this.lerEmpresa(e, ini, fim, acc); } catch (err) { console.warn("[Recebimento por Grupo]", e.id, err); falhas.push(e.nome); }
          feitas++; this.passo = `Lendo os recebimentos no Sienge: ${feitas} de ${emps.length} empresas…`; if (this.ativo) this.render();
        }
      };
      await Promise.all([trabalhador(), trabalhador(), trabalhador()]);
      this.dados = { itens: [...acc.values()], ini, fim, falhas, movs, chave };
      if (!falhas.length) this._memo[chave] = this.dados;
    } catch (e) { this.erro = "Não foi possível ler os recebimentos: " + (e && e.message ? e.message : e); }
    this.carregando = false;
    if (this.ativo) this.render();
  },
  /** Chamado pelo "Calcular" das outras abas do Dashboard: deixa esta pronta em segundo plano. */
  async preCarregar() { if (this.dados || this.carregando) return; await this.calcular(); },

  setAno(v) { this.ano = String(v); this.dados = this._memo[this.chave()] || null; this.render(); },
  setAte(v) { this.ate = Number(v); this.dados = this._memo[this.chave()] || null; this.render(); },
  alternar(k) { this.abertos[k] = !this.abertos[k]; this.render(); },

  /** Barras empilhadas por mês (Antecipação, Prestamista, Sinal) com o valor de cada parte e o total em cima. */
  grafico(meses) {
    const n = meses.length, W = Math.max(640, n * 80), H = 300, padT = 24, padB = 26, gw = (W - 16) / n, bw = Math.min(46, gw - 16);
    const max = Math.max(1, ...meses.map((m) => m.tot));
    const y = (v) => (v / max) * (H - padT - padB);
    let svg = "";
    meses.forEach((m, i) => {
      const x = 8 + i * gw + (gw - bw) / 2;
      let topo = H - padB;
      this.CLASSES.forEach(([k, , cor]) => {
        const h = y(m[k]);
        if (h <= 0) return;
        topo -= h;
        svg += `<rect x="${x}" y="${topo}" width="${bw}" height="${h}" fill="${cor}"/>`;
        if (h >= 13) svg += `<text x="${x + bw / 2}" y="${topo + h / 2 + 3.5}" text-anchor="middle" font-size="9" font-weight="700" fill="#fff">${this.mi(m[k])}</text>`;
      });
      if (m.tot) svg += `<text x="${x + bw / 2}" y="${topo - 5}" text-anchor="middle" font-size="10" font-weight="800" fill="#0f172a">${this.mi(m.tot)}</text>`;
      svg += `<text x="${x + bw / 2}" y="${H - 8}" text-anchor="middle" font-size="11" fill="#475569">${m.rot}</text>`;
    });
    const leg = this.CLASSES.map(([, t, cor]) => `<span style="display:inline-flex;align-items:center;gap:4px;margin-right:14px"><span style="width:10px;height:10px;border-radius:2px;background:${cor}"></span>${t}</span>`).join("");
    return `<div class="cc-scroll"><svg viewBox="0 0 ${W} ${H}" width="100%" style="min-width:${Math.min(W, 640)}px;display:block">${svg}</svg></div><div style="font-size:0.72rem;color:#475569;margin-top:4px">${leg}</div>`;
  },

  htmlResultado() {
    const d = this.dados, MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    const soma = (ms) => ms.reduce((a, x) => ({ ant: a.ant + x.ant, pre: a.pre + x.pre, sin: a.sin + x.sin }), { ant: 0, pre: 0, sin: 0 });
    // consolidado (topo do Dashboard): só a parte da Moura Leite, pelo mesmo fator das outras abas
    const X = window.OrionDashExtras, cons = X && X.consolidado();
    const base = cons ? d.itens.map((it) => { const f = X.fatorCc(it.cc); return Object.assign({}, it, { m: it.m.map((q) => ({ ant: Math.round(q.ant * f), pre: Math.round(q.pre * f), sin: Math.round(q.sin * f) })) }); }) : d.itens;
    const itens = base.map((it) => Object.assign({}, it, soma(it.m))).map((it) => Object.assign(it, { tot: it.ant + it.pre + it.sin })).filter((it) => it.tot);
    const tot = soma(itens), T = tot.ant + tot.pre + tot.sin;
    const meses = []; for (let i = 0; i < this.ate; i++) { const s = soma(itens.map((it) => it.m[i])); meses.push(Object.assign(s, { rot: MES[i], tot: s.ant + s.pre + s.sin })); }
    const grupos = new Map();
    itens.forEach((it) => { if (!grupos.has(it.emp)) grupos.set(it.emp, { emp: it.emp, grupo: it.grupo, itens: [], ant: 0, pre: 0, sin: 0, tot: 0 }); const g = grupos.get(it.emp); g.itens.push(it); ["ant", "pre", "sin", "tot"].forEach((c) => { g[c] += it[c]; }); });
    const lista = [...grupos.values()].sort((a, b) => b.tot - a.tot);
    const pct = (v, t) => (t ? ((v / t) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%" : "—");
    const cel = (x) => `<td class="is-right">${this.fmt(x.ant)}</td><td class="is-right">${this.fmt(x.pre)}</td><td class="is-right">${this.fmt(x.sin)}</td><td class="is-right"><b>${this.fmt(x.tot)}</b></td><td class="is-right">${pct(x.tot, T)}</td>`;
    let corpo = "";
    lista.forEach((g, i) => {
      const k = "g|" + g.emp, ab = !!this.abertos[k];
      corpo += `<tr style="cursor:pointer;font-weight:700;${i % 2 ? "background:#f8fafc" : ""}" onclick="OrionRecebGrupoApp.alternar('${k}')"><td style="color:#105436">${ab ? "▾" : "▸"} ${this.esc(g.grupo)} <span style="font-weight:500;font-size:0.66rem;background:#e2e8f0;color:#475569;border-radius:99px;padding:1px 7px">${g.itens.length} produto${g.itens.length > 1 ? "s" : ""}</span></td>${cel(g)}</tr>`;
      if (ab) g.itens.sort((a, b) => b.tot - a.tot).forEach((it) => { corpo += `<tr><td style="padding-left:30px">${this.esc(it.cc)} ${this.esc(it.cc_nome)}</td>${cel(it)}</tr>`; });
    });
    const card = (t, v, cor) => `<div style="flex:1;min-width:170px;background:#fff;border:1px solid #e2e8f0;border-top:4px solid ${cor};border-radius:12px;padding:12px 14px"><div style="font-size:0.7rem;font-weight:700;color:#64748b;text-transform:uppercase">${t}</div><div style="font-size:1.4rem;font-weight:800;color:${cor}">R$ ${this.mi(v)}</div><div style="font-size:0.72rem;color:#64748b">${pct(v, T)} do total</div></div>`;
    return `<div style="font-size:0.72rem;color:#64748b;margin-bottom:8px">Recebimentos de ${d.ini.split("-").reverse().join("/")} a ${d.fim.split("-").reverse().join("/")} lidos do Sienge (contratos, operação Recebimento, valor líquido rateado pelo centro de custo) · ${d.movs.toLocaleString("pt-BR")} parcelas.</div>
      ${d.falhas.length ? `<div style="padding:8px 12px;border:1px solid #fde68a;background:#fffbeb;color:#92400e;border-radius:8px;margin-bottom:10px">Não foi possível ler: ${this.esc(d.falhas.join(", "))}. Clique em Calcular de novo.</div>` : ""}
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">${this.CLASSES.map(([k, t, cor]) => card(t, tot[k], cor)).join("")}${card("Total recebido", T, "#0f172a")}</div>
      <div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:12px 14px;margin-bottom:12px"><div style="font-weight:800;color:#105436;font-size:0.9rem;margin-bottom:6px">Recebimento por mês</div>${this.grafico(meses)}</div>
      <div class="or-sec" style="font-weight:800;color:#105436;margin:6px 0">Grupo › produto <span style="font-weight:400;color:#64748b;font-size:0.72rem">(clique no grupo para ver os centros de custo)</span></div>
      <div class="cc-scroll" style="max-height:70vh"><table class="cc-table" style="min-width:860px"><colgroup><col><col span="4" style="width:140px"><col style="width:80px"></colgroup>
        <thead><tr><th>Grupo / produto</th><th class="is-right">Antecipação</th><th class="is-right">Prestamista</th><th class="is-right">Sinal</th><th class="is-right">Total</th><th class="is-right">%</th></tr></thead>
        <tbody>${corpo || `<tr><td colspan="6" style="text-align:center;padding:20px">Nenhum recebimento no período.</td></tr>`}<tr class="or-total" style="font-weight:800;background:#e7f6ee"><td>Total</td>${cel(Object.assign({ tot: T }, tot))}</tr></tbody></table></div>
      <div style="font-size:0.7rem;color:#64748b;margin-top:6px;line-height:1.5">Regra: Sinal = baixa até 30 dias depois da emissão do contrato; Antecipação = valor líquido de R$ 10 mil ou mais, ou baixa 31 dias ou mais antes do vencimento; Prestamista = o restante.
        Os recebimentos são lidos direto no Sienge.</div>`;
  },

  render() {
    const root = this.root();
    if (!root) return;
    const anoAtual = new Date().getFullYear(), MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    const anos = [anoAtual, anoAtual - 1, anoAtual - 2];
    const F = window.MlEmpresaFilter;
    const empHtml = F ? F.html({ id: "orgr-emp", label: "Empresas (grupos)", items: this.EMPRESAS.map((e) => ({ id: e.id, label: e.id + " - " + e.nome })), selectedIds: this.ids(), open: this.empAberto, query: this.empBusca, emptyMeansAll: false }) : "";
    const lab = (t, h) => `<div><label class="ml-emp-filter-label" style="display:block;font-size:0.7rem;font-weight:700;color:#64748b;text-transform:uppercase;margin-bottom:4px">${t}</label>${h}</div>`;
    root.innerHTML = (window.OrionDashOrcamento ? (OrionDashOrcamento.estilos(), OrionDashOrcamento.barra("analitico")) : "") +
      `<div style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;margin-bottom:12px">
        ${lab("Ano", `<select class="idx-select" style="height:40px;min-width:100px" onchange="OrionRecebGrupoApp.setAno(this.value)">${anos.map((a) => `<option ${String(a) === this.ano ? "selected" : ""}>${a}</option>`).join("")}</select>`)}
        ${lab("Até o mês", `<select class="idx-select" style="height:40px;min-width:90px" onchange="OrionRecebGrupoApp.setAte(this.value)">${MES.map((m, i) => `<option value="${i + 1}" ${i + 1 === this.ate ? "selected" : ""}>${m}</option>`).join("")}</select>`)}
        ${empHtml}
        <button type="button" class="btn btn-primary" style="height:40px;padding:0 18px" ${this.carregando ? "disabled" : ""} onclick="OrionRecebGrupoApp.calcular()">Calcular</button></div>
      ${this.erro ? `<div style="padding:10px 14px;border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:8px;margin-bottom:12px">${this.esc(this.erro)}</div>` : ""}
      ${this.carregando ? `<div style="text-align:center;padding:30px;color:#64748b;"><div class="spinner" style="margin:0 auto 15px;"></div><p>${this.esc(this.passo || "Lendo os recebimentos no Sienge…")}</p></div>` : ""}
      ${this.dados && !this.carregando ? this.htmlResultado() : this.carregando ? "" : `<div style="font-size:0.8rem;color:#64748b">Escolha o ano, o mês final e as empresas e clique em Calcular. Os recebimentos são lidos do Sienge na hora (leva alguns segundos).</div>`}`;
    if (F) F.bind("orgr-emp", {
      toggleOpen: () => { this.empAberto = !this.empAberto; this.render(); },
      setQuery: (q) => { this.empBusca = q; this.render(); },
      toggleId: (id, on) => { const s = new Set(this.ids()); if (on) s.add(String(id)); else s.delete(String(id)); this.empIds = [...s]; this.dados = this._memo[this.chave()] || null; this.render(); },
      selectAll: () => { this.empIds = null; this.dados = this._memo[this.chave()] || null; this.render(); },
      selectNone: () => { this.empIds = []; this.dados = null; this.render(); }
    });
  }
};
window.OrionRecebGrupoApp = OrionRecebGrupoApp;

// A aba "Recebimento por Grupo" usa a área da tela Analítico: enquanto ela está ativa, o desenho é desta tela.
(function () {
  const ligar = () => {
    const A = window.OrionAnaliticoApp;
    if (!A || A._recebLigado) return !!A;
    const orig = A.render;
    A.render = function () {
      if (this === A && OrionRecebGrupoApp.ativo) return OrionRecebGrupoApp.render();
      return orig.apply(this, arguments);
    };
    A._recebLigado = true;
    return true;
  };
  if (!ligar()) document.addEventListener("DOMContentLoaded", ligar);
})();
