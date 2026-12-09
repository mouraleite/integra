/* Órion (transição) › DFC › Aportes e lucros entre empresas do grupo (02/12/2026).
 * Usa a lista do Integra (Orçamento › Caixa da empresa 1, OrcamentoCaixaApp.linhas(): aportes em empreendimentos 2.06.01.04,
 * lucros recebidos 1.04.01.08 e distribuição de lucro - aporte 2.07.02, com a empresa da outra ponta na observação) e confere
 * cada um com o lado da outra empresa no orçamento que o DFC leu: o aporte que a empresa 1 manda tem de aparecer como entrada de
 * aporte na SPE, e o lucro que a empresa 1 recebe tem de aparecer como saída (distribuição/dividendo) na SPE. Mostra, por
 * contraparte, o total da empresa 1, o total na outra empresa e a diferença; e o total de cada mês. Só mostra. */
(function () {
  const A = window.OrionDfcVisaoApp;
  if (!A) return;
  const MES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  const z = () => new Array(12).fill(0);
  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  Object.assign(A, {
    entreAberto: false,
    htmlEntreEmpresas(M) {
      const CX = typeof OrcamentoCaixaApp !== "undefined" ? OrcamentoCaixaApp : window.OrcamentoCaixaApp;
      if (!CX || typeof CX.linhas !== "function" || Number(this.ano) !== 2027) return "";
      let ls = [];
      try { ls = CX.linhas() || []; } catch (e) { ls = []; }
      if (!ls.length) return "";
      const N = this.N, fol = M.fol || [];
      // lado da outra empresa no orçamento: entradas de aporte e saídas de lucro/dividendo, por empresa (centavos → reais)
      const ladoSpe = {};
      fol.forEach((x) => {
        const t = norm(x.nome), ap = /APORTE/.test(t) && x.entrada, lu = !x.entrada && /DIVIDEND|DISTRIBUI|LUCRO/.test(t);
        if (!ap && !lu) return;
        const k = x.emp + "|" + (ap ? "aporte" : "lucro"), o = (ladoSpe[k] = ladoSpe[k] || z());
        for (let i = 0; i < 12; i++) o[i] += Math.abs(x.orc[i] || 0) / 100;
      });
      const grupos = new Map(), mesAp = z(), mesLu = z();
      ls.forEach((l) => {
        const tipo = l.tipo === "aporte" ? "aporte" : "lucro";
        const d = CX.destino(l.obs), k = (d.id || d.nome) + "|" + tipo;
        if (!grupos.has(k)) grupos.set(k, { id: d.id, nome: d.nome, tipo, m: z() });
        const g = grupos.get(k);
        (l.m || []).forEach((v, i) => { if (i < 12) { g.m[i] += Math.abs(Number(v) || 0); (tipo === "aporte" ? mesAp : mesLu)[i] += Math.abs(Number(v) || 0); } });
      });
      const tot = (a) => a.reduce((s, v) => s + v, 0);
      const rs = (v) => this.rs(Math.round(v * 100));
      const linhas = [...grupos.values()].sort((a, b) => a.tipo.localeCompare(b.tipo) || tot(b.m) - tot(a.m)).map((g) => {
        const outro = g.id ? ladoSpe[g.id + "|" + g.tipo] : null, to = outro ? tot(outro) : null, dif = to == null ? null : to - tot(g.m);
        const cor = dif == null ? "#94a3b8" : Math.abs(dif) < 1 ? "#166534" : "#b45309";
        return `<tr><td class="odv-nome">${g.tipo === "aporte" ? "Aporte enviado a" : "Lucro recebido de"} ${this.esc(g.id ? g.id + " — " : "")}${this.esc(g.nome)}</td>
          <td class="is-right">${rs(tot(g.m))}</td><td class="is-right">${to == null ? `<span style="color:#94a3b8">empresa fora do cálculo</span>` : rs(to)}</td>
          <td class="is-right" style="color:${cor};font-weight:700">${dif == null ? "—" : Math.abs(dif) < 1 ? "bate" : rs(dif)}</td></tr>`;
      }).join("");
      const mensal = `<tr><td class="odv-nome">Aportes enviados pela empresa 1</td>${mesAp.map((v) => `<td class="is-right">${rs(-v)}</td>`).join("")}<td class="is-right" style="font-weight:700">${rs(-tot(mesAp))}</td></tr>
        <tr><td class="odv-nome">Lucros recebidos pela empresa 1</td>${mesLu.map((v) => `<td class="is-right">${rs(v)}</td>`).join("")}<td class="is-right" style="font-weight:700">${rs(tot(mesLu))}</td></tr>`;
      return `<div class="odv-card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px"><div style="font-weight:800;color:#1c2e24">Aportes e lucros entre empresas do grupo <span class="odv-lbl" style="margin-left:6px">orçado ${this.esc(this.ano)}</span></div>
        <button type="button" class="odv-link" onclick="${N}.entreAberto=!${N}.entreAberto;${N}.render()">${this.entreAberto ? "Esconder" : "Ver"} por empresa</button></div>
        <div class="cc-scroll"><table class="cc-table odv-tab" style="min-width:${320 + 13 * 110}px"><colgroup><col style="width:320px">${MES.map(() => `<col style="width:110px">`).join("")}<col style="width:120px"></colgroup>
        <thead><tr><th class="odv-nome">Empresa 1 (Moura Leite)</th>${MES.map((m) => `<th class="is-right">${m}</th>`).join("")}<th class="is-right">Total</th></tr></thead><tbody>${mensal}</tbody></table></div>
        ${this.entreAberto ? `<div class="cc-scroll" style="margin-top:8px"><table class="cc-table odv-tab"><thead><tr><th class="odv-nome">Contraparte</th><th class="is-right">Na empresa 1</th><th class="is-right">Na outra empresa (orçado)</th><th class="is-right">Diferença</th></tr></thead><tbody>${linhas}</tbody></table></div>` : ""}
        <div style="font-size:0.7rem;color:#94a3b8;margin-top:6px">Lista do Integra (Orçamento › Caixa da empresa 1: aportes 2.06.01.04, lucros recebidos 1.04.01.08 e distribuição de lucro - aporte 2.07.02). A outra ponta é procurada no orçamento lido por esta tela (entrada de aporte na empresa que recebe; saída de distribuição/dividendo na empresa que paga). "Empresa fora do cálculo": a empresa não está no filtro ou não tem orçamento lido aqui. Só mostra.</div></div>`;
    }
  });
  const renderOrig = A.render;
  A.render = function () {
    renderOrig.apply(this, arguments);
    const root = this.root();
    if (!root || !this.calc || this.carregando || !this.grupos().gs.length) return;
    try { const h = this.htmlEntreEmpresas(this.montar()); if (h) root.insertAdjacentHTML("beforeend", h); } catch (e) { console.warn("[Entre empresas]", e); }
  };
})();
