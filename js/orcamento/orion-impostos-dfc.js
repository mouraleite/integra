/* Órion (transição) › DFC › Impostos: orçamento × regra do Integra (02/12/2026).
 * Recalcula os impostos do Lucro Presumido a partir das RECEITAS que o próprio DFC mostra (orçado e, com a série ligada,
 * forecast), pela regra da tela Estimativas do Integra (OrcamentoImpostosApp.calcular), e compara com as linhas de impostos
 * que estão no orçamento/forecast (Visão DFC: 02.01 Impostos sobre vendas = PIS/COFINS; 02.02 Impostos trimestrais = IRPJ/CSLL).
 *  - base por empresa e mês: vendas (01.01, com os cancelamentos 01.04 abatendo), serviços (01.02), financeiras (09.01 e juros
 *    ou rendimentos em 01.03); lucro recebido, dividendo e aporte não entram; centro de parceiro ou com "imposto pago pela
 *    empresa" desmarcado fica fora (mesma regra do Fiscal);
 *  - PIS 0,65% e COFINS 3% pagos no mês seguinte; IRPJ 15% + adicional 10% acima de R$ 60 mil no trimestre (por empresa) e
 *    CSLL 9% sobre a base presumida, pagos no mês seguinte ao fim do trimestre (alíquotas da tela Fiscal);
 *  - janeiro paga o PIS/COFINS de dezembro e abril… o IRPJ/CSLL do 4º trimestre do ano anterior: vêm do realizado do ano
 *    anterior (LY) que o DFC já leu.
 * Só mostra: não grava nada no orçamento (cada departamento tem o seu documento; o quadro aponta onde a linha de impostos
 * não bate com a receita orçada). Os repasses a parceiros seguem na tela Estimativas do Integra. */
(function () {
  const A = window.OrionDfcVisaoApp;
  if (!A) return;
  const MES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  const z = () => new Array(12).fill(0);
  const BUCKET = { g_01_01: "vendas", g_01_04: "vendas", g_01_02: "servicos", g_09_01: "financeiras" };

  Object.assign(A, {
    impostosAbertos: false,
    entraImposto(cc, nome, emp) {
      const O = window.OrionObrasApp;
      if (O && typeof O.entraNoImposto === "function") return O.entraNoImposto(cc, nome, emp);
      return true;
    },
    /** Impostos pela regra para uma série ("orc" ou "fc"): { emp: { regra[12], orcamento[12] } } em centavos. */
    impostosPelaRegra(fol, serie) {
      const C = window.OrionAcompanhamentoCalc, O = window.OrionObrasApp;
      const ali = O && typeof O.aliquotasFiscal === "function" ? O.aliquotasFiscal() : {};
      const ano = Number(this.ano), bases = {}, noOrc = {};
      const somar = (emp, cc, mes, b, v) => {
        const e = (bases[emp] = bases[emp] || {}), c = (e[cc] = e[cc] || { pis: {}, tri: {} });
        const k = `${mes.a}-${String(mes.m).padStart(2, "0")}`;
        [c.pis, c.tri].forEach((alvo) => { const x = (alvo[k] = alvo[k] || { vendas: 0, servicos: 0, financeiras: 0 }); x[b] += v / 100; }); // a regra trabalha em reais (limite do adicional)
      };
      fol.forEach((x) => {
        if (x.gid === "g_02_01" || x.gid === "g_02_02") { const o = (noOrc[x.emp] = noOrc[x.emp] || z()); for (let i = 0; i < 12; i++) o[i] += -(x[serie][i] || 0); return; }
        let b = BUCKET[x.gid] || null;
        const nome = String(x.nome || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
        if (!b && x.gid === "g_01_03" && /JUROS|RENDIMENTO|APLICAC/.test(nome)) b = "financeiras";
        if (!b || /LUCRO RECEB|DIVIDEND|APORTE/.test(nome)) return;
        if (!this.entraImposto(x.cc, x.ccNome, x.emp)) return;
        const cc = x.emp + ":" + x.cc;
        for (let i = 0; i < 12; i++) if (x[serie][i]) somar(x.emp, cc, { a: ano, m: i + 1 }, b, x[serie][i]);
        // dezembro e 4º trimestre do ano anterior (pagos em janeiro do ano): do realizado LY
        for (let i = 9; i < 12; i++) if (x.n1[i]) {
          const e = (bases[x.emp] = bases[x.emp] || {}), c = (e[cc] = e[cc] || { pis: {}, tri: {} }), k = `${ano - 1}-${String(i + 1).padStart(2, "0")}`;
          const alvo = i === 11 ? [c.pis, c.tri] : [c.tri];
          alvo.forEach((t) => { const y = (t[k] = t[k] || { vendas: 0, servicos: 0, financeiras: 0 }); y[b] += x.n1[i] / 100; });
        }
      });
      const imp = C ? C.impostosPresumido(bases, ali) : {};
      const out = {};
      Object.keys(Object.assign({}, bases, noOrc)).forEach((emp) => { out[emp] = { regra: z(), orcamento: noOrc[emp] || z() }; });
      Object.entries(imp).forEach(([cc, x]) => {
        const emp = cc.split(":")[0], r = out[emp].regra;
        [x.pc, x.ic].forEach((mapa) => Object.entries(mapa).forEach(([k, v]) => { const [a, m] = k.split("-").map(Number); if (a === ano && m >= 1 && m <= 12) r[m - 1] += v * 100; }));
      });
      return out;
    },
    htmlImpostosDfc(M) {
      const N = this.N, series = [["orc", "Orçado"]].concat(this.series.fc ? [["fc", "Forecast"]] : []);
      const td = (v, st) => `<td class="is-right" style="${st || ""}">${this.num(Math.round(v))}</td>`;
      let corpo = "";
      series.forEach(([k, rot]) => {
        const por = this.impostosPelaRegra(M.fol || [], k), reg = z(), orc = z();
        Object.values(por).forEach((x) => { for (let i = 0; i < 12; i++) { reg[i] += x.regra[i]; orc[i] += x.orcamento[i]; } });
        const tot = (a) => a.reduce((s, v) => s + v, 0);
        corpo += `<tr class="odv-cat"><td class="odv-nome">${rot}: impostos pela regra do Integra</td>${reg.map((v) => td(-v)).join("")}${td(-tot(reg), "font-weight:700")}</tr>
          <tr><td class="odv-nome">${rot}: impostos nas linhas do ${k === "fc" ? "forecast" : "orçamento"} (02.01 e 02.02)</td>${orc.map((v) => td(-v)).join("")}${td(-tot(orc), "font-weight:700")}</tr>
          <tr><td class="odv-nome" style="color:#64748b">Diferença (linhas − regra)</td>${orc.map((v, i) => td(-(v - reg[i]), "color:#64748b")).join("")}${td(-(tot(orc) - tot(reg)), "color:#64748b;font-weight:700")}</tr>`;
        if (this.impostosAbertos) {
          Object.entries(por).sort((a, b) => Math.abs(tot(b[1].orcamento) - tot(b[1].regra)) - Math.abs(tot(a[1].orcamento) - tot(a[1].regra))).forEach(([emp, x]) => {
            if (!tot(x.regra) && !tot(x.orcamento)) return;
            corpo += `<tr class="odv-pl"><td class="odv-nome" style="padding-left:26px">${this.esc(emp)} ${this.esc(this.nomeEmpresa ? this.nomeEmpresa(emp) : "")} · regra ${this.rs(-tot(x.regra))} · linhas ${this.rs(-tot(x.orcamento))}</td>${x.orcamento.map((v, i) => td(-(v - x.regra[i]), "color:#64748b")).join("")}${td(-(tot(x.orcamento) - tot(x.regra)), "color:#64748b")}</tr>`;
          });
        }
      });
      const tab = `<div class="cc-scroll"><table class="cc-table odv-tab" style="min-width:${380 + 13 * 115}px"><colgroup><col style="width:380px">${MES.map(() => `<col style="width:115px">`).join("")}<col style="width:120px"></colgroup>
        <thead><tr><th class="odv-nome">Impostos (saída)</th>${MES.map((m) => `<th class="is-right">${m}</th>`).join("")}<th class="is-right">Total</th></tr></thead><tbody>${corpo}</tbody></table></div>`;
      return `<div class="odv-card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px"><div style="font-weight:800;color:#1c2e24">Impostos: orçamento × regra do Integra <span class="odv-lbl" style="margin-left:6px">Lucro Presumido</span></div>
        <button type="button" class="odv-link" onclick="${N}.impostosAbertos=!${N}.impostosAbertos;${N}.render()">${this.impostosAbertos ? "Esconder" : "Ver"} por empresa (diferença)</button></div>${tab}
        <div style="font-size:0.7rem;color:#94a3b8;margin-top:6px">Impostos recalculados a partir das receitas desta tela pela regra da tela Estimativas do Integra (alíquotas da tela Fiscal): PIS 0,65% e COFINS 3% no mês seguinte; IRPJ 15% + adicional de 10% acima de R$ 60 mil no trimestre (por empresa) e CSLL 9% sobre a base presumida (vendas 8%/12%, serviços 32%, financeiras 100%), no mês seguinte ao fim do trimestre. Janeiro a abril usam o realizado do ano anterior. Centro de parceiro ou com "imposto pago pela empresa" desmarcado fica fora. Só mostra: não grava no orçamento. Os repasses a parceiros seguem na tela Estimativas do Integra.</div></div>`;
    }
  });
  const renderOrig = A.render;
  A.render = function () {
    renderOrig.apply(this, arguments);
    const root = this.root();
    if (!root || !this.calc || this.carregando || !this.grupos().gs.length) return;
    try { root.insertAdjacentHTML("beforeend", this.htmlImpostosDfc(this.montar())); } catch (e) { console.warn("[Impostos DFC]", e); }
    try { const av = window.OrionBaseIntegra && OrionBaseIntegra.avisoHtml ? OrionBaseIntegra.avisoHtml() : ""; if (av) root.insertAdjacentHTML("afterbegin", av); } catch (e) { /* sem aviso */ }
  };
})();
