/* Órion (transição) › Dashboard de orçamento — duas visões em árvore no Analítico (03/12/2026):
 *  - "bruta" (aba Receita Bruta, conteúdo Receitas): cartões Orçado / Realizado / Diferença / % realizado, barras por mês
 *    orçado × realizado e a árvore Empresa › Produto › Centro de custo › Plano;
 *  - "dfc" (Analítico de Gastos I, conteúdo Despesas): Grupo da visão DFC › Produto › Plano (o mesmo agrupamento das linhas do DFC).
 * Produto = empreendimento (centro principal e parceria juntos, mesmo prefixo e mesmo nome). Os números são os da aba
 * (C.analiticoGastos, com o Consolidado do topo quando ligado). Não grava nada. */
(function () {
  const A = window.OrionAnaliticoApp;
  if (!A) return;

  Object.assign(A, {
    arvAbertos: {},
    arvAlternar(k) { this.arvAbertos[k] = !this.arvAbertos[k]; this.render(); },
    /** Produto (empreendimento) de um centro de custo: nome sem o sufixo de parceria/MLDU, junto com o prefixo de 3 dígitos. */
    arvProduto(cc, nome) {
      const AC = window.OrionAcompanhamentoCalc;
      const limpo = String(nome || "").replace(/\s*-\s*PARCERIA\b.*$/i, "").replace(/\s*-\s*MLDU\b.*$/i, "").trim();
      let np = { cidade: "", produto: limpo };
      try { if (AC && AC.nomeProjeto) np = AC.nomeProjeto(limpo); } catch (e) { /* nome como está */ }
      const rot = np.cidade && np.cidade !== "Centro de Custo" ? np.cidade + " - " + np.produto : np.produto || limpo || String(cc);
      return { chave: String(cc).slice(0, 3) + "|" + String(np.produto || limpo).toUpperCase(), nome: rot };
    },
    /** Árvore genérica: itens com orcado/realizado; niveis = [(x) => ({ chave, nome })]. Linhas abrem e fecham. */
    arvHtml(itens, niveis, ref, ehDesp, rotCol) {
      const C = this.C(), f = (c) => (c ? C.fmtReais(c, true) : "—");
      const pct = (a, b) => (b > 0 ? ((a / b) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%" : "—");
      const cor = (d) => { const c = ehDesp ? -d : d; return c < 0 ? "#b91c1c" : c > 0 ? "#047857" : "#475569"; };
      const montar = (lista, nivel, pai) => {
        if (nivel >= niveis.length) return [];
        const m = new Map();
        lista.forEach((x) => { const n = niveis[nivel](x); const k = pai + "/" + n.chave; if (!m.has(k)) m.set(k, { k, nome: n.nome, o: 0, r: 0, itens: [] }); const g = m.get(k); g.o += x.orcado || 0; g.r += x.realizado || 0; g.itens.push(x); });
        return [...m.values()].filter((g) => g.o || g.r).sort((a, b) => Math.abs(b.r) - Math.abs(a.r) || Math.abs(b.o) - Math.abs(a.o));
      };
      const fundos = ["#e7f6ee", "#f1f5f9", "#ffffff", "#ffffff"];
      let corpo = "";
      const desenhar = (lista, nivel, pai) => {
        montar(lista, nivel, pai).forEach((g) => {
          const folha = nivel === niveis.length - 1, ab = !!this.arvAbertos[g.k], d = g.r - g.o;
          corpo += `<tr style="${folha ? "" : "cursor:pointer;"}background:${fundos[nivel] || "#fff"}" ${folha ? "" : `onclick="OrionAnaliticoApp.arvAlternar('${this.esc(g.k)}')"`}>
            <td style="padding-left:${10 + nivel * 18}px;${nivel === 0 ? "font-weight:800;color:#105436" : nivel === 1 ? "font-weight:700" : ""};white-space:normal">${folha ? "" : ab ? "▾ " : "▸ "}${this.esc(g.nome)}</td>
            <td class="is-right">${f(g.o)}</td><td class="is-right"><b>${f(g.r)}</b></td><td class="is-right" style="color:${cor(d)};font-weight:700">${f(d)}</td><td class="is-right">${pct(g.r, g.o)}</td></tr>`;
          if (!folha && ab) desenhar(g.itens, nivel + 1, g.k);
        });
      };
      desenhar(itens, 0, "");
      const tO = itens.reduce((s, x) => s + (x.orcado || 0), 0), tR = itens.reduce((s, x) => s + (x.realizado || 0), 0);
      return `<div class="cc-scroll" style="max-height:70vh"><table class="cc-table" style="min-width:860px">
        <colgroup><col><col style="width:140px"><col style="width:140px"><col style="width:150px"><col style="width:90px"></colgroup>
        <thead><tr><th>${rotCol}</th><th class="is-right">${ref}</th><th class="is-right">Realizado</th><th class="is-right">Diferença</th><th class="is-right">% realizado</th></tr></thead>
        <tbody>${corpo || `<tr><td colspan="5" style="text-align:center;padding:18px">Sem valores neste filtro.</td></tr>`}
        <tr class="oa-total"><td>Total</td><td class="is-right">${f(tO)}</td><td class="is-right">${f(tR)}</td><td class="is-right">${f(tR - tO)}</td><td class="is-right">${pct(tR, tO)}</td></tr></tbody></table></div>
        <div style="font-size:0.7rem;color:#64748b;margin-top:4px">Clique na linha para abrir. Diferença = realizado − ${ref.toLowerCase()}${ehDesp ? " (negativo = gastou menos)" : " (negativo = recebeu menos)"}.</div>`;
    },
    /** Itens da aba (centro × plano) com orçado e realizado nos meses filtrados. */
    arvItens() {
      const C = this.C(), F = window.OrionFiltros, d = this.dados;
      const ms = F.mesesAtivos(this, d.ate);
      const f = F.filtrarEmpresas(this, C.filtrarRecorte(d.desp, this.conteudo), d.real.alocacoes);
      const a = C.analiticoGastos(f.linhas, f.alocacoes, ms, "cc", d.tipo);
      return { ms, itens: a.linhas, total: a.total };
    },

    htmlReceitaBruta() { return this.htmlEmpresaProduto(false); },
    /** Empresa › produto › centro de custo › plano, com cartões e gráfico do mês (receitas: aba Receita Bruta; despesas: Analítico dos Gastos II, 07/12/2026). */
    htmlEmpresaProduto(ehDesp) {
      const C = this.C(), F = window.OrionFiltros, d = this.dados, ref = this.base === "forecast" ? "Forecast" : "Orçado";
      const { ms, itens, total } = this.arvItens();
      const mapa = F.mapaCcEmpresa();
      const card = (t, v, cor, sub) => `<div style="flex:1;min-width:190px;background:#fff;border:1px solid #e2e8f0;border-top:4px solid ${cor};border-radius:12px;padding:12px 14px"><div style="font-size:0.7rem;font-weight:700;color:#64748b;text-transform:uppercase">${t}</div><div style="font-size:1.35rem;font-weight:800;color:${cor}">${v}</div>${sub ? `<div style="font-size:0.72rem;color:#64748b">${sub}</div>` : ""}</div>`;
      const dif = total.realizado - total.orcado, difBom = ehDesp ? dif <= 0 : dif >= 0;
      const pct = total.orcado > 0 ? ((total.realizado / total.orcado) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%" : "—";
      const R = window.OrionResumoApp;
      const graf = R && typeof R.barrasMes === "function" ? R.barrasMes([{ nome: ref, cor: "#94a3b8", v: total.o }, { nome: "Realizado", cor: "#22a06b", v: total.r }], ms, 1) : "";
      const niveis = [
        (x) => { const e = mapa[String(x.cc)] || "—"; return { chave: e, nome: `${e} - ${F.nomeEmpresa(e) || "Sem empresa no cadastro"}` }; },
        (x) => this.arvProduto(x.cc, x.cc_nome),
        (x) => ({ chave: String(x.cc), nome: `${x.cc} ${x.cc_nome || ""}` }),
        (x) => ({ chave: String(x.plano), nome: `${x.plano} ${x.plano_nome || ""}${x.fora ? " (sem orçado)" : ""}` })
      ];
      return `<div style="font-size:0.72rem;color:#64748b;margin-bottom:8px">${ms.map((m) => C.MESES[m - 1]).join(", ")}/${this.esc(this.ano)} · ${d.docs} documento(s) de ${ehDesp ? "despesas" : "receitas"} · realizado pela regra do Integra (caixa e bancos, visão DFC), só dos centros de custo e planos do orçamento.</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">${card(ref, C.fmtReais(total.orcado, true), "#64748b")}${card("Realizado", C.fmtReais(total.realizado, true), "#105436")}${card("Diferença", C.fmtReais(dif, true), difBom ? "#047857" : "#b91c1c", "realizado − " + ref.toLowerCase() + (ehDesp ? " (negativo = gastou menos)" : ""))}${card("% realizado", pct, "#22a06b")}</div>
        <div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:12px 14px;margin-bottom:12px"><div style="font-weight:800;color:#105436;font-size:0.9rem;margin-bottom:4px">${ref} × Realizado por mês</div>${graf}</div>
        <div class="or-sec" style="font-weight:800;color:#105436;margin:6px 0">Resultado por produto <span style="font-weight:400;color:#64748b;font-size:0.72rem">(empresa › produto › centro de custo › plano)</span></div>
        ${this.arvHtml(itens, niveis, ref, !!ehDesp, "Empresa / produto / centro de custo / plano")}`;
    },

    htmlGrupoDfc() {
      const C = this.C(), R = window.OrionRealizado, ref = this.base === "forecast" ? "Forecast" : "Orçado";
      const { ms, itens } = this.arvItens();
      const gs = {}; ((R && R.grupos && R.grupos()) || []).forEach((g) => { if (g && g.id) gs[g.id] = g; });
      const grupo = (pl) => { let gid = null; try { gid = R.grupoDe(pl); } catch (e) { gid = null; } const g = gid && gs[gid]; return g ? { chave: gid, nome: `${g.code || g.codigo || ""} ${g.name || g.nome || gid}`.trim() } : { chave: "_fora", nome: "Fora da visão DFC" }; };
      const niveis = [(x) => grupo(x.plano), (x) => this.arvProduto(x.cc, x.cc_nome), (x) => ({ chave: String(x.plano) + "|" + x.cc, nome: `${x.plano} ${x.plano_nome || ""}${x.fora ? " (sem orçado)" : ""} · ${x.cc}` })];
      return `<div style="font-size:0.72rem;color:#64748b;margin-bottom:8px">${ms.map((m) => C.MESES[m - 1]).join(", ")}/${this.esc(this.ano)} · despesas agrupadas pela visão DFC do Integra (o mesmo grupo das linhas do DFC) › produto › plano.</div>
        ${this.arvHtml(itens, niveis, ref, true, "Grupo da DFC / produto / plano")}`;
    }
  });

  const orig = A.htmlResultado;
  A.htmlResultado = function () {
    if (this === A && this.dados) {
      if (this.visao === "bruta" && this.tipoAtual() === "RECEITAS") return this.htmlReceitaBruta();
      if (this.visao === "dfc" && this.tipoAtual() === "DESPESAS") return this.htmlGrupoDfc();
      if (this.visao === "empresa") return this.htmlEmpresaProduto(this.tipoAtual() === "DESPESAS");
    }
    return orig.apply(this, arguments);
  };
})();
