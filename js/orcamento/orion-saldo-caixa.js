/* Órion (transição) › DFC › Saldo de caixa (02/12/2026).
 * O DFC do Órion mostrava só entradas, saídas e o líquido. Aqui entra o saldo, como no DFC 2027 do Integra (orcamento-dfc.js):
 *  - saldo de caixa do Sienge (saldo das contas correntes, /accounts-balances) no fim do dia, por empresa, com a mesma
 *    escolha de contas do DFC 2027 (OrcamentoDfcApp.ehContaAnalise: conta corrente entra, investimento/aplicação, PAR,
 *    REAPROPFIN, 1-6, 1-1 e Terracotta ficam fora);
 *  - saldo inicial = 31/12 do ano anterior (ano que ainda não chegou ao fim do anterior: o último fim de mês fechado,
 *    avisando que o fluxo até o início do ano não está somado);
 *  - saldo projetado de cada mês = saldo inicial + fluxo líquido do DFC acumulado (realizado nos meses fechados, orçado ou
 *    forecast nos seguintes); nos meses fechados aparece também o saldo real do Sienge e a diferença (o DFC só tem os centros
 *    e planos do orçamento: a diferença mostra o que entrou ou saiu fora dele).
 * Cada saldo lido de um dia que já passou fica gravado em orion_saldo_caixa/e<empresa>_<data> para todos verem o mesmo número
 * (o botão "Ler de novo" relê no Sienge). Só lê o Sienge; grava apenas esses documentos novos. */
(function () {
  const A = window.OrionDfcVisaoApp;
  if (!A) return;
  const MES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const fimDoMes = (a, m) => iso(new Date(a, m + 1, 0)); // m 0..11
  const br = (s) => { const p = String(s || "").split("-"); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s; };

  Object.assign(A, {
    saldo: null, saldoLendo: false, saldoErro: "",
    /** A conta entra no saldo? Mesma regra do DFC 2027 (contas correntes do Sienge). */
    contaDeCaixa(numero, nome) {
      const D = window.OrcamentoDfcApp;
      const c = { analitica: true, origem: "contas", numero: String(numero || ""), nome: String(nome || ""), chave: String(numero || "") };
      if (D && typeof D.ehContaAnalise === "function") { try { return D.ehContaAnalise(c); } catch (e) { /* regra abaixo */ } }
      const n = String(numero || "").toUpperCase().replace(/\s+/g, "");
      if (["PAR", "REAPROPFIN", "1-6", "1-1"].indexOf(n) >= 0) return false;
      const t = String(nome || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
      return !/INVEST|APLIC|TERRACOTTA/.test(t);
    },
    /** Saldo de caixa de uma empresa no fim de um dia (centavos), do banco (dia passado já lido) ou do Sienge. */
    async saldoEmpresa(emp, data, forcar) {
      const B = window.OrionBanco, id = `e${String(emp).replace(/\D/g, "")}_${data}`, passado = data < iso(new Date());
      if (!forcar && passado && B && B.db) {
        try { const s = await B.getDoc(B.doc(B.db, "orion_saldo_caixa", id)); if (s && s.exists()) return s.data(); } catch (e) { /* lê do Sienge */ }
      }
      const api = window.SiengeApiService;
      if (!api || typeof api.getAccountBalances !== "function") throw new Error("A consulta do saldo das contas do Sienge não está disponível nesta página.");
      const lista = await api.getAccountBalances(data, { showLast: true, rethrow: true, companyId: String(emp) });
      // nome de cada conta pelo cadastro de contas correntes (o saldo vem só com o número), como o DFC 2027 faz antes de escolher
      this._nomesContas = this._nomesContas || {};
      if (!this._nomesContas[emp] && typeof api.getCheckingAccounts === "function") {
        const mapa = {};
        try { const r = await api.getCheckingAccounts(String(emp), { allStatuses: true }); ((r && r.results) || []).forEach((x) => { const n = String(x.accountNumber || x.number || "").trim(); if (n) mapa[n] = String(x.accountName || x.name || x.description || "").trim(); }); } catch (e) { /* sem nomes */ }
        this._nomesContas[emp] = mapa;
      }
      const nomes = this._nomesContas[emp] || {};
      const D = window.OrcamentoDfcApp, contas = [];
      (lista || []).forEach((b) => {
        const l = D && typeof D.linhaConta === "function" ? D.linhaConta(b) : { codigo: String(b.accountNumber || b.number || ""), nome: String(b.accountName || b.name || ""), valor: Number(b.amount != null ? b.amount : b.balance), empresa: String(b.companyId || "") };
        if (l.empresa && String(l.empresa) !== String(emp)) return;
        if (!l.codigo || l.valor == null || !isFinite(l.valor)) return;
        const nome = (l.nome && l.nome !== l.codigo ? l.nome : "") || nomes[l.codigo] || "";
        if (!this.contaDeCaixa(l.codigo, nome)) return;
        contas.push({ numero: l.codigo, nome, valor: Math.round(Number(l.valor) * 100) });
      });
      const doc = { empresa: String(emp), data, valor: contas.reduce((s, c) => s + c.valor, 0), contas, em: new Date().toISOString(), por: (window.OrionStore && OrionStore.usuario && OrionStore.usuario()) || "" };
      if (passado && B && B.db) { try { await B.setDoc(B.doc(B.db, "orion_saldo_caixa", id), doc); } catch (e) { console.warn("[Saldo de caixa] não gravei", id, e); } }
      return doc;
    },
    /** Lê o saldo inicial e os saldos reais dos fins de mês já passados do ano, das empresas do cálculo. */
    async lerSaldoCaixa(forcar) {
      if (!this.calc || this.saldoLendo) return;
      const ano = Number(this.ano), hoje = iso(new Date());
      const empresas = (this.calc.empresas || []).filter((e) => this.empOk(e));
      if (!empresas.length) { this.saldoErro = "Nenhuma empresa no cálculo."; return this.render(); }
      let ini = fimDoMes(ano - 1, 11), aviso = "";
      if (ini >= hoje) {
        const d = new Date(); ini = iso(new Date(d.getFullYear(), d.getMonth(), 0));
        aviso = `O ano ${ano} ainda não começou: o saldo inicial é o de ${br(ini)} (último fim de mês fechado) e o fluxo entre essa data e 31/12/${ano - 1} não está somado.`;
      }
      const datas = [ini]; for (let m = 0; m < 12; m++) { const f = fimDoMes(ano, m); if (f < hoje) datas.push(f); }
      this.saldoLendo = true; this.saldoErro = ""; this.render();
      try {
        const porData = {}, falhas = [];
        let feitos = 0;
        for (const dt of datas) {
          porData[dt] = { valor: 0, empresas: 0 };
          for (const e of empresas) {
            this.passo = `Saldo de caixa: ${br(dt)} · empresa ${e} (${++feitos} de ${datas.length * empresas.length})…`; this.render();
            try { const s = await this.saldoEmpresa(e, dt, forcar); porData[dt].valor += Number(s.valor) || 0; porData[dt].empresas++; }
            catch (err) { falhas.push(`${e} em ${br(dt)}`); }
          }
        }
        this.saldo = { ini, datas, porData, empresas, aviso, falhas, chave: this.saldoChave() };
      } catch (err) { this.saldoErro = err.message || String(err); }
      this.saldoLendo = false; this.passo = "";
      this.render();
    },
    saldoChave() { return [this.ano, (this.calc && this.calc.empresas || []).filter((e) => this.empOk(e)).join(",")].join("|"); },
    /** Quadro do saldo de caixa (abaixo da tabela). */
    htmlSaldoCaixa(M) {
      const N = this.N, S = this.saldo && this.saldo.chave === this.saldoChave() ? this.saldo : null;
      const cab = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px"><div style="font-weight:800;color:#1c2e24">Saldo de caixa <span class="odv-lbl" style="margin-left:6px">contas correntes do Sienge</span></div>
        <div style="display:flex;gap:6px">${S ? `<button type="button" class="odv-link" ${this.saldoLendo ? "disabled" : ""} onclick="${N}.lerSaldoCaixa(true)">Ler de novo no Sienge</button>` : ""}
        <button type="button" class="btn btn-secondary" style="height:32px" ${this.saldoLendo ? "disabled" : ""} onclick="${N}.lerSaldoCaixa(false)">${this.saldoLendo ? "Lendo…" : S ? "Atualizar saldo" : "Ler saldo de caixa"}</button></div></div>`;
      if (!S) return `<div class="odv-card">${cab}${this.saldoErro ? `<div style="color:#991b1b;font-size:0.8rem">${this.esc(this.saldoErro)}</div>` : `<div style="font-size:0.8rem;color:#6b8474">Clique em <b>Ler saldo de caixa</b> para trazer o saldo inicial (31/12/${Number(this.ano) - 1}) e os saldos reais dos meses já fechados das empresas deste cálculo, e projetar o saldo mês a mês com o fluxo do DFC.</div>`}</div>`;
      const corte = this.C().corteForecast(this.fechamento, this.ano), usaFc = !!this.series.fc;
      const liq = new Array(12).fill(0);
      (M.fol || []).forEach((x) => { for (let i = 0; i < 12; i++) liq[i] += i < corte ? x.real[i] : (usaFc && x.fc ? x.fc[i] : x.orc[i]); });
      const s0 = S.porData[S.ini] ? S.porData[S.ini].valor : 0;
      let acc = s0;
      const proj = liq.map((v) => (acc += v));
      const real = new Array(12).fill(null);
      for (let m = 0; m < 12; m++) { const f = fimDoMes(Number(this.ano), m); if (S.porData[f]) real[m] = S.porData[f].valor; }
      const td = (v, st) => `<td class="is-right" style="${st || ""}">${v == null ? `<span style="color:#cbd5e1">—</span>` : this.num(v)}</td>`;
      const linha = (rot, arr, st) => `<tr><td class="odv-nome" style="${st || ""}">${rot}</td>${arr.map((v) => td(v, st)).join("")}</tr>`;
      const tab = `<div class="cc-scroll"><table class="cc-table odv-tab" style="min-width:${320 + 12 * 120}px"><colgroup><col style="width:320px">${MES.map(() => `<col style="width:120px">`).join("")}</colgroup>
        <thead><tr><th class="odv-nome">Saldo inicial em ${br(S.ini)}: ${this.rs(s0)}</th>${MES.map((m, i) => `<th class="is-right">${m}${i < corte ? " (real)" : usaFc ? " (fcst)" : " (orç)"}</th>`).join("")}</tr></thead><tbody>
        ${linha("Fluxo líquido do DFC", liq)}
        ${linha("Saldo projetado (inicial + fluxo acumulado)", proj, "font-weight:700")}
        ${linha("Saldo real no Sienge (fim do mês)", real, "color:#0284c7")}
        ${linha("Diferença (real − projetado)", real.map((v, i) => (v == null ? null : v - proj[i])), "color:#64748b")}</tbody></table></div>`;
      const notas = [S.aviso, S.falhas.length ? `Não consegui ler o saldo de: ${S.falhas.join(", ")}.` : "", `Empresas: ${S.empresas.join(", ")}. A diferença mostra o que entrou ou saiu do caixa fora dos centros e planos do orçamento (e transferências fora da Visão DFC).`].filter(Boolean);
      return `<div class="odv-card">${cab}${tab}<div style="font-size:0.7rem;color:#94a3b8;margin-top:6px">${notas.map((x) => this.esc(x)).join(" ")}</div></div>`;
    }
  });
  const renderOrig = A.render;
  A.render = function () {
    renderOrig.apply(this, arguments);
    const root = this.root();
    if (!root || !this.calc || this.carregando || !this.grupos().gs.length) return;
    try { root.insertAdjacentHTML("beforeend", this.htmlSaldoCaixa(this.montar())); } catch (e) { console.warn("[Saldo de caixa]", e); }
  };
})();
