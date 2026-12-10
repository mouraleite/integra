/* Órion (transição) › Orçado × Realizado › Receitas › Receita por origem (02/12/2026).
 * Abre a receita em: Carteira, Antecipação, Novas vendas, Serviço, Lucros recebidos, Aporte recebido e Outras receitas.
 *  - Orçado/forecast: a origem da base de receitas 2027 do Integra (ORCAMENTO_ORIGEM_2027, por empresa × centro × conta,
 *    com o valor mensal de cada origem); linha sem origem na base: pela conta (serviço, lucros, aportes) ou "Venda de imóveis
 *    (sem origem)".
 *  - Realizado, pela regra do Integra: antecipação = parcela que está na tela Financeiro › Antecipações (antecipacoes_mes,
 *    pago antes do vencimento, só contrato "CT"); demais recebimentos de contrato: título emitido no próprio ano = Novas
 *    vendas, emitido antes = Carteira; serviço, lucros e aportes pela conta. Os anos fechados (resumo gravado) não têm o
 *    detalhe do título: aparecem como "Venda de imóveis (sem detalhe)".
 * Só mostra. */
(function () {
  const A = window.OrionOxRApp;
  if (!A) return;
  const MES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  const z = () => new Array(12).fill(0);
  const ORIG = [["cart", "Carteira", "cm"], ["ant", "Antecipação", "am"], ["vend", "Novas vendas", "vm"], ["serv", "Serviço", "sm"], ["lucro", "Lucros recebidos", null], ["aporte", "Aporte recebido", null], ["semorigem", "Venda de imóveis (sem origem)", null], ["semdet", "Venda de imóveis (sem detalhe)", null], ["outras", "Outras receitas", null]];
  const OBS = { "Carteira": "cart", "Antecipação": "ant", "Vendas": "vend", "Serviço": "serv", "Lucros Recebidos": "lucro", "Aporte recebido": "aporte" };
  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  const pelaConta = (gid, nome) => {
    const t = norm(nome);
    if (/LUCRO|DIVIDEND/.test(t)) return "lucro";
    if (/APORTE/.test(t)) return "aporte";
    if (gid === "g_01_02") return "serv";
    if (gid === "g_01_01") return null;
    return "outras";
  };

  Object.assign(A, {
    origemAberta: true,
    _antecipacoes: null,
    /** Parcelas antecipadas do ano (tela Antecipações): Set "título|parcela|AAAA-MM". Vazio se a tabela não tiver dados. */
    async carregarAntecipacoes() {
      if (this._antecipacoes && this._antecipacoes.ano === this.ano) return;
      const set = new Set();
      let meses = 0;
      try {
        if (window.DadosFinanceiro && typeof DadosFinanceiro.lerMesAntecipacoes === "function") {
          for (let m = 1; m <= 12; m++) {
            const ym = `${this.ano}-${String(m).padStart(2, "0")}`;
            const r = await DadosFinanceiro.lerMesAntecipacoes(ym);
            const ev = (r && Array.isArray(r.eventos) ? r.eventos : []).filter((x) => /^CT\b/i.test(String(x.doc || "").trim()));
            if (ev.length) meses++;
            ev.forEach((x) => set.add(`${x.tit || x.titulo || x.billId || ""}|${x.parcela || x.parc || x.installmentId || ""}|${ym}`));
          }
        }
      } catch (e) { /* sem antecipações */ }
      this._antecipacoes = { ano: this.ano, set, meses };
      if (this.aba === "receitas") this.render();
    },
    /** { orc|forecast|realizado: { origem: [12] } } em centavos, para as linhas que passam no filtro. */
    receitaPorOrigem(versao) {
      const C = this.C(), R = window.OrionRealizado, ano = Number(this.ano);
      const base = ano === 2027 && window.ORCAMENTO_ORIGEM_2027 ? window.ORCAMENTO_ORIGEM_2027 : null;
      const idx = {};
      if (base) Object.entries(base).forEach(([k, v]) => { const p = k.split("|"); idx[p[1] + "|" + String(p[2] || "").replace(/\D/g, "")] = v; });
      const out = { orcado: {}, forecast: {}, realizado: {} };
      const soma = (serie, o, i, v) => { const s = (out[serie][o] = out[serie][o] || z()); s[i] += v; };
      const planejado = (lista, serie) => (lista || []).forEach((l) => {
        if (!this.passa(l.cc, l.cc_nome, this.rotPlano(l.plano, l.plano_nome))) return;
        const gid = R && R.grupoDe ? R.grupoDe(l.plano) : null;
        const e = idx[String(l.cc) + "|" + String(l.plano).replace(/\D/g, "")];
        (l.m || []).forEach((v, i) => {
          v = Number(v) || 0; if (!v || i > 11) return;
          if (e) {
            const partes = ORIG.filter(([, , arr]) => arr && Array.isArray(e[arr])).map(([k, , arr]) => [k, Math.max(0, Number(e[arr][i]) || 0)]);
            const tot = partes.reduce((s, p) => s + p[1], 0);
            if (tot > 0) { partes.forEach(([k, x]) => { if (x) soma(serie, k, i, (v * x) / tot); }); return; }
            const o = OBS[e.obs]; if (o) { soma(serie, o, i, v); return; }
          }
          soma(serie, pelaConta(gid, l.plano_nome) || "semorigem", i, v);
        });
      });
      planejado(this.calc.orc.rec, "orcado");
      planejado((this.fcLinhas[versao] || {}).rec, "forecast");
      const real = this.calc.real || {}, lista = real.lista || null, ant = this._antecipacoes ? this._antecipacoes.set : new Set();
      const ccsOk = new Set(), plOk = new Set();
      this.calc.orc.rec.concat((this.fcLinhas[versao] || {}).rec || []).forEach((l) => { ccsOk.add(String(l.cc)); plOk.add(String(l.plano)); });
      (real.alocacoes || []).forEach((a) => {
        const cc = String(a.cc || ""), pl = String(a.plano || ""), mes = Number(a.mes);
        if (!ccsOk.has(cc) || !plOk.has(pl) || !(mes >= 1 && mes <= 12) || !(Number(a.valor) > 0 || Number(a.valor) < 0)) return;
        if (String(pl).charAt(0) !== "1") return;
        const v = C.centavos(Number(a.valor));
        let o = pelaConta(a.gid, a.nome);
        if (!o) {
          const mov = lista && a.i != null ? lista[a.i] : null;
          if (!mov) o = "semdet";
          else if (!/^CT\b/i.test(String(mov.documentIdentificationId || "").trim())) o = "cart";
          else {
            const ym = String(mov.bankMovementDate || "").slice(0, 7);
            if (ant.has(`${mov.billId}|${mov.installmentId}|${ym}`)) o = "ant";
            else o = String(mov.billDate || "").slice(0, 4) === String(ano) ? "vend" : "cart";
          }
        }
        soma("realizado", o, mes - 1, v);
      });
      return out;
    },
    async lerDetalheOrigem() {
      const real = this.calc && this.calc.real;
      if (!real || typeof real.carregarDetalhe !== "function" || this._lendoDetalhe) return;
      this._lendoDetalhe = true; this.render();
      try { await real.carregarDetalhe(); this.memo = {}; } catch (e) { console.warn("[Receita por origem]", e); }
      this._lendoDetalhe = false; this.render();
    },
    htmlReceitaOrigem() {
      if (!this.calc) return "";
      if (!this._antecipacoes || this._antecipacoes.ano !== this.ano) setTimeout(() => this.carregarAntecipacoes(), 0);
      const N = "OrionOxRApp", t = this.tabs.receitas, ref = t.modo === "orcado" ? "orcado" : "forecast", ms = this.ms(), cols = ms.concat(["T"]);
      const P = this.receitaPorOrigem(this.versaoAba("receitas"));
      const val = (arr, c) => (!arr ? 0 : c === "T" ? ms.reduce((s, i) => s + arr[i], 0) : arr[c] || 0);
      const usados = ORIG.filter(([k]) => P[ref][k] || P.realizado[k]);
      const cab = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin:4px 0 8px"><div style="font-weight:800;color:#1c2e24">Receita por origem</div><button type="button" class="odv-link" style="background:none;border:none;color:#105436;font-weight:700;cursor:pointer" onclick="${N}.origemAberta=!${N}.origemAberta;${N}.render()">${this.origemAberta ? "Esconder" : "Mostrar"}</button></div>`;
      if (!this.origemAberta) return `<div class="oxr-card" style="margin-bottom:10px">${cab}</div>`;
      const rot = ref === "orcado" ? "Orç." : "Fcst.";
      const linhas = usados.map(([k, nome]) => {
        const r = P[ref][k], re = P.realizado[k];
        return `<tr><td rowspan="2" class="oxr-sticky" style="font-weight:700;background:#fff">${nome}</td><td style="color:#64748b">${rot}</td>${cols.map((c) => `<td class="is-right" style="${c === "T" ? "font-weight:700;border-left:1px solid #e2e8f0" : ""}">${this.rs(val(r, c))}</td>`).join("")}</tr>
          <tr><td style="color:#64748b">Real.</td>${cols.map((c) => `<td class="is-right" style="${c === "T" ? "font-weight:700;border-left:1px solid #e2e8f0" : ""}">${this.rs(val(re, c))}</td>`).join("")}</tr>`;
      }).join("");
      const A2 = this._antecipacoes, real = this.calc.real || {};
      const det = real.parcial && typeof real.carregarDetalhe === "function"
        ? `<div style="font-size:0.75rem;color:#92400e;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:6px 10px;margin-bottom:6px">Os meses já gravados do realizado não têm o título de cada recebimento, então aparecem como "sem detalhe". <button type="button" class="btn btn-secondary" style="height:28px;padding:0 10px;font-size:0.72rem;margin-left:6px" ${this._lendoDetalhe ? "disabled" : ""} onclick="${N}.lerDetalheOrigem()">${this._lendoDetalhe ? "Lendo o Sienge…" : "Ler o detalhe no Sienge"}</button></div>` : "";
      const nota = `Orçado e forecast: origem da base de receitas ${this.esc(this.ano)} do Integra${Number(this.ano) === 2027 ? "" : " (só existe para 2027; nos outros anos a origem sai da conta)"}. Realizado pela regra do Integra: antecipação = parcela da tela Antecipações${A2 && !A2.meses ? " (a tabela está sem dados neste ano: nenhuma antecipação marcada)" : ""}; recebimento de contrato com título emitido no próprio ano = novas vendas, antes = carteira; serviço, lucros e aportes pela conta.`;
      return `<div class="oxr-card" style="margin-bottom:10px">${cab}${det}<div class="cc-scroll"><table class="cc-table oxr-mat" style="min-width:${300 + cols.length * 110}px"><colgroup><col style="width:220px"><col style="width:80px">${cols.map(() => `<col style="width:110px">`).join("")}</colgroup>
        <thead><tr><th class="oxr-sticky">Origem</th><th>Métrica</th>${cols.map((c) => `<th class="is-right">${c === "T" ? "Total" : MES[c]}</th>`).join("")}</tr></thead><tbody>${linhas || `<tr><td colspan="99" style="text-align:center;color:#94a3b8;padding:14px">Sem receitas neste filtro.</td></tr>`}</tbody></table></div>
        <div style="font-size:0.7rem;color:#94a3b8;margin-top:6px">${nota}</div></div>`;
    }
  });
  const htmlDROrig = A.htmlDR;
  A.htmlDR = function (aba) {
    const h = htmlDROrig.apply(this, arguments);
    if (aba !== "receitas" || !this.calc) return h;
    try { return this.htmlReceitaOrigem() + h; } catch (e) { console.warn("[Receita por origem]", e); return h; }
  };
})();
