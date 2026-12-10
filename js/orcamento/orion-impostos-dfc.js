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
        if (x.gid === "g_02_01" || x.gid === "g_02_02") { const o = (noOrc[x.emp] = noOrc[x.emp] || z()); const arr = serie === "fc" && x.fcLancado ? x.fcLancado : x[serie]; for (let i = 0; i < 12; i++) o[i] += -(arr[i] || 0); return; } // forecast recalculado: compara com o imposto que estava lançado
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
      Object.keys(Object.assign({}, bases, noOrc)).forEach((emp) => { out[emp] = { regra: z(), pc: z(), ic: z(), orcamento: noOrc[emp] || z() }; });
      Object.entries(imp).forEach(([cc, x]) => {
        const emp = cc.split(":")[0], o = out[emp];
        [["pc", x.pc], ["ic", x.ic]].forEach(([q, mapa]) => Object.entries(mapa || {}).forEach(([k, v]) => { const [a, m] = k.split("-").map(Number); if (a === ano && m >= 1 && m <= 12) { o.regra[m - 1] += v * 100; o[q][m - 1] += v * 100; } }));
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
        ${this.series.fc && Object.keys(this._fcImpRecalc || {}).length ? `<div style="font-size:0.75rem;color:#105436;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:6px 10px;margin-top:8px">Forecast recalculado sozinho, como na tela Forecast do Integra: nas empresas ${Object.keys(this._fcImpRecalc).map((e) => this.esc(e)).join(", ")} a receita do forecast mudou em relação ao orçado, então as linhas de impostos do forecast (02.01 e 02.02) do DFC passaram a ser o cálculo pela regra${this._fcImpIni ? ` a partir de ${MES[this._fcImpIni]} (os meses anteriores do forecast já são realizado e ficam como estão)` : ""}. Nas outras empresas fica o imposto lançado. Nada é gravado no documento do forecast.</div>` : ""}
        <div style="font-size:0.7rem;color:#94a3b8;margin-top:6px">Impostos recalculados a partir das receitas desta tela pela regra da tela Estimativas do Integra (alíquotas da tela Fiscal): PIS 0,65% e COFINS 3% no mês seguinte; IRPJ 15% + adicional de 10% acima de R$ 60 mil no trimestre (por empresa) e CSLL 9% sobre a base presumida (vendas 8%/12%, serviços 32%, financeiras 100%), no mês seguinte ao fim do trimestre. Janeiro a abril usam o realizado do ano anterior. Centro de parceiro ou com "imposto pago pela empresa" desmarcado fica fora. Só mostra: não grava no orçamento. Os repasses a parceiros seguem na tela Estimativas do Integra.</div></div>`;
    }
  });
  /* Forecast que recalcula sozinho, como a tela Forecast do Integra (orcamento-forecast.js): quando a receita que entra no
   * imposto no forecast é diferente da do orçado na empresa, as linhas de impostos do forecast dessa empresa passam a ser o
   * cálculo pela regra (PIS/COFINS em 02.01, IRPJ/CSLL em 02.02), repartidas entre as linhas de imposto que a empresa já tem
   * (no peso do orçado). Sem mudança na receita, o imposto lançado permanece. Só na tela: nada é gravado. */
  const baseImposto = function (fol, serie) {
    const out = {};
    fol.forEach((x) => {
      let b = BUCKET[x.gid] || null;
      const nome = String(x.nome || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
      if (!b && x.gid === "g_01_03" && /JUROS|RENDIMENTO|APLICAC/.test(nome)) b = "financeiras";
      if (!b || /LUCRO RECEB|DIVIDEND|APORTE/.test(nome)) return;
      if (!A.entraImposto(x.cc, x.ccNome, x.emp)) return;
      const o = (out[x.emp] = out[x.emp] || z());
      for (let i = 0; i < 12; i++) o[i] += x[serie][i] || 0;
    });
    return out;
  };
  const folhasOrig = A.folhas;
  A.folhas = function (comFc) {
    const fol = folhasOrig.apply(this, arguments);
    this._fcImpRecalc = {}; this._fcImpIni = 0;
    if (!comFc) return fol;
    try {
      const bo = baseImposto(fol, "orc"), bf = baseImposto(fol, "fc");
      // forecast "N+M": os N primeiros meses já são realizado (imposto pago fica); só os meses projetados são recalculados
      const mv = String(this.versaoAtual() || "").match(/(\d+)\s*\+\s*(\d+)/), ini = mv && Number(mv[1]) + Number(mv[2]) === 12 ? Number(mv[1]) : 0;
      // só empresa que tem forecast lido (alguma linha com valor no forecast); sem forecast não há o que recalcular
      const comFcEmp = new Set(fol.filter((x) => x.fc.some((v) => v)).map((x) => x.emp));
      const mudou = Object.keys(Object.assign({}, bo, bf)).filter((emp) => { if (!comFcEmp.has(emp)) return false; const a = bo[emp] || z(), b = bf[emp] || z(); return a.some((v, i) => i >= ini && Math.abs(v - b[i]) >= 100); });
      if (!mudou.length) return fol;
      const por = this.impostosPelaRegra(fol, "fc");
      const planoDe = {};
      fol.forEach((x) => { if ((x.gid === "g_02_01" || x.gid === "g_02_02") && !planoDe[x.gid]) planoDe[x.gid] = { plano: x.plano, nome: x.nome }; });
      mudou.forEach((emp) => {
        const r = por[emp];
        if (!r) return;
        [["g_02_01", r.pc], ["g_02_02", r.ic]].forEach(([gid, serie]) => {
          let alvo = fol.filter((x) => x.emp === emp && x.gid === gid);
          if (!alvo.length) {
            if (!serie.some((v) => v) || !planoDe[gid]) return;
            const ref = fol.find((x) => x.emp === emp) || {};
            const nova = { emp, cc: ref.cc || "", gid, plano: planoDe[gid].plano, nome: planoDe[gid].nome, ccNome: ref.ccNome || "", entrada: false, real: z(), n1: z(), orc: z(), fc: z() };
            fol.push(nova); alvo = [nova];
          }
          const pesos = alvo.map((x) => Math.abs(x.orc.reduce((s, v) => s + v, 0)) || Math.abs(x.fc.reduce((s, v) => s + v, 0)));
          const totP = pesos.reduce((s, v) => s + v, 0);
          alvo.forEach((x, j) => { const f = totP > 0 ? pesos[j] / totP : 1 / alvo.length; x.fcLancado = x.fc.slice(); for (let i = ini; i < 12; i++) x.fc[i] = -Math.round(serie[i] * f); });
        });
        this._fcImpRecalc[emp] = true; this._fcImpIni = ini;
      });
    } catch (e) { console.warn("[Impostos DFC] recálculo do forecast", e); }
    return fol;
  };
  const renderOrig = A.render;
  A.render = function () {
    renderOrig.apply(this, arguments);
    const root = this.root();
    if (!root || !this.calc || this.carregando || !this.grupos().gs.length) return;
    try { root.insertAdjacentHTML("beforeend", this.htmlImpostosDfc(this.montar())); } catch (e) { console.warn("[Impostos DFC]", e); }
    try { const av = window.OrionBaseIntegra && OrionBaseIntegra.avisoHtml ? OrionBaseIntegra.avisoHtml() : ""; if (av) root.insertAdjacentHTML("afterbegin", av); } catch (e) { /* sem aviso */ }
  };
})();
