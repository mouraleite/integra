/* Órion (transição) › DFC › Repasses a parceiros e distribuição aos sócios pela regra do Integra (02/12/2026).
 * O cálculo é o da própria tela Estimativas › Repasses do Integra (OrcamentoRepassesApp.calcular(): um cartão por parceria ou
 * sociedade da Parametrização de Parceiro, sobre o orçamento 2027 V2 do Integra, com o repasse de cada mês pago no mês
 * seguinte; janeiro paga a variação de dezembro de 2026 e a de dezembro de 2027 cai em jan/2028). Aqui ele só aparece dentro
 * do DFC do Órion, ao lado do que as linhas do orçamento lidas por esta tela trazem:
 *  - parceria/mista: 04.01 Repasses terrenistas (saídas) da empresa;
 *  - sociedade: distribuição de lucros / dividendos (grupo 11, saídas) da empresa.
 * Mesmo número da tela do Integra: nada é recalculado nem gravado aqui. Só para 2027 (a base que o Integra calcula). */
(function () {
  const A = window.OrionDfcVisaoApp;
  if (!A) return;
  const MES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  const z = () => new Array(12).fill(0);
  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  Object.assign(A, {
    repassesAbertos: false,
    cartoesRepasse() {
      const R = typeof OrcamentoRepassesApp !== "undefined" ? OrcamentoRepassesApp : window.OrcamentoRepassesApp;
      if (!R || typeof R.calcular !== "function") return null;
      const PP = window.ParametrizacaoParceiroApp;
      if (PP && (!Array.isArray(PP.items) || !PP.items.length) && typeof PP.loadItems === "function" && !this._ppLendo) {
        // a Parametrização de Parceiro só carrega quando a tela dela abre: lê aqui e redesenha
        this._ppLendo = true;
        Promise.resolve().then(() => PP.loadItems()).catch(() => null).then(() => { if (PP.items && PP.items.length) this.render(); });
        return null;
      }
      const chave = (typeof OrcEst !== "undefined" && OrcEst.marcaLinhas ? OrcEst.marcaLinhas() : "") + "|" + ((window.ParametrizacaoParceiroApp && ParametrizacaoParceiroApp.items) || []).length;
      if (this._repMemo && this._repMemo.chave === chave) return this._repMemo.cards;
      const antes = R.selectedCompanyIds;
      let cards = [];
      try { R.selectedCompanyIds = []; cards = R.calcular() || []; } catch (e) { console.warn("[Repasses DFC]", e); cards = []; } finally { R.selectedCompanyIds = antes; }
      this._repMemo = { chave, cards };
      return cards;
    },
    htmlRepassesDfc(M) {
      if (Number(this.ano) !== 2027) return "";
      const cards = (this.cartoesRepasse() || []).filter((c) => this.empOk(c.companyId) && c.temValor !== false);
      if (!cards.length) return "";
      const N = this.N, fol = M.fol || [];
      const rs = (v) => this.rs(Math.round(v * 100));
      const tot = (a) => a.reduce((s, v) => s + (Number(v) || 0), 0);
      // no orçamento lido pelo DFC: repasses terrenistas (04.01) e distribuição de lucros (grupo 11) por empresa, em reais
      const noOrc = {};
      fol.forEach((x) => {
        if (x.entrada) return;
        const t = norm(x.nome);
        const tipo = x.gid === "g_04_01" ? "repasse" : (String(x.gid || "").indexOf("g_11") === 0 && /DIVIDEND|DISTRIBUI|LUCRO/.test(t)) ? "distribuicao" : "";
        if (!tipo) return;
        const o = ((noOrc[x.emp] = noOrc[x.emp] || {})[tipo] = (noOrc[x.emp] || {})[tipo] || z());
        for (let i = 0; i < 12; i++) o[i] += Math.abs(x.orc[i] || 0) / 100;
      });
      const mesTot = z();
      cards.forEach((c) => (c.variacao || []).forEach((v, i) => { if (i < 12) mesTot[i] += Number(v) || 0; }));
      const linhas = cards.map((c) => {
        const tipo = c.sociedade || c.aracariVisao === "empreendedor" ? "distribuicao" : "repasse";
        return `<tr><td class="odv-nome">${this.esc(c.companyId)} · ${this.esc(c.nome)} <span class="odv-lbl">${c.sociedade ? "sociedade · distribuição" : c.kind === "mista" ? "mista · repasse" : "parceria · repasse"}${c.aracariVisao ? " · " + this.esc(c.aracariVisao) : ""}</span></td>
          ${(c.variacao || z()).slice(0, 12).map((v) => `<td class="is-right">${rs(-(Number(v) || 0))}</td>`).join("")}<td class="is-right" style="font-weight:700">${rs(-tot(c.variacao || []))}</td></tr>`
          + (this.repassesAbertos ? (() => { const o = (noOrc[c.companyId] || {})[tipo]; return `<tr class="odv-pl"><td class="odv-nome" style="padding-left:26px;color:#64748b">no orçamento (${tipo === "repasse" ? "04.01 repasses terrenistas" : "distribuição de lucros"} da empresa ${this.esc(c.companyId)})</td>${(o || z()).map((v) => `<td class="is-right" style="color:#64748b">${o ? rs(-v) : "—"}</td>`).join("")}<td class="is-right" style="color:#64748b">${o ? rs(-tot(o)) : "—"}</td></tr>`; })() : "");
      }).join("");
      return `<div class="odv-card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px"><div style="font-weight:800;color:#1c2e24">Repasses a parceiros e distribuição aos sócios <span class="odv-lbl" style="margin-left:6px">regra do Integra · orçado ${this.esc(this.ano)}</span></div>
        <button type="button" class="odv-link" onclick="${N}.repassesAbertos=!${N}.repassesAbertos;${N}.render()">${this.repassesAbertos ? "Esconder" : "Comparar com"} as linhas do orçamento</button></div>
        <div class="cc-scroll"><table class="cc-table odv-tab" style="min-width:${380 + 13 * 115}px"><colgroup><col style="width:380px">${MES.map(() => `<col style="width:115px">`).join("")}<col style="width:120px"></colgroup>
        <thead><tr><th class="odv-nome">Parceria / sociedade (saída)</th>${MES.map((m) => `<th class="is-right">${m}</th>`).join("")}<th class="is-right">Total</th></tr></thead>
        <tbody>${linhas}<tr class="odv-cat"><td class="odv-nome">Total</td>${mesTot.map((v) => `<td class="is-right">${rs(-v)}</td>`).join("")}<td class="is-right" style="font-weight:700">${rs(-tot(mesTot))}</td></tr></tbody></table></div>
        <div style="font-size:0.7rem;color:#94a3b8;margin-top:6px">Mesmo cálculo da tela Estimativas › Repasses do Integra (Parametrização de Parceiro sobre o orçamento 2027 V2): o resultado de cada mês é pago no mês seguinte; janeiro paga dezembro de 2026. Valor negativo = o resultado do mês ficou negativo (não há repasse; a tela do Integra mostra como variação). Em "Comparar", o que as linhas do orçamento lidas por este DFC trazem para a mesma empresa. Só mostra.</div></div>`;
    }
  });
  const renderOrig = A.render;
  A.render = function () {
    renderOrig.apply(this, arguments);
    const root = this.root();
    if (!root || !this.calc || this.carregando || !this.grupos().gs.length) return;
    try { const h = this.htmlRepassesDfc(this.montar()); if (h) root.insertAdjacentHTML("beforeend", h); } catch (e) { console.warn("[Repasses DFC]", e); }
  };
})();
