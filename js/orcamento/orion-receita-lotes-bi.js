/* Órion (transição) › Dashboard de orçamento › Receita de Lotes — visão "Por empresa (como no BI)" (03/12/2026).
 * Mesmo formato do BI (Receita de Lotes): dois quadros Orçado × Realizado lado a lado,
 *  - esquerda: "Período analisado" = os meses marcados nos botões de mês;
 *  - direita: "janeiro até <mês>" = acumulado de janeiro até o "Até o mês";
 * linhas agrupadas por empresa (com subtotal, abre e fecha) e, dentro, uma linha por empreendimento (centro principal e
 * parceria somados), com Orçado, Realizado, Peso (realizado ÷ realizado total), % Realiz. (realizado ÷ orçado) e Variação
 * (realizado − orçado) com seta. Esquerda ordenada pelo peso; direita pela variação (como no BI). Total no rodapé.
 * Tipo de análise: Individual = valores de cada empresa; Consolidado = só a parte da Moura Leite: valores × % Moura Leite
 * da empresa (cadastro de Empresas do Integra, campo "% MLDU") e centros de PARCERIA zerados (a parte do parceiro).
 * Os números são os que a aba já calcula (C.analiticoGastos); nada é gravado. */
(function () {
  const A = window.OrionAnaliticoApp;
  if (!A) return;

  Object.assign(A, {
    lbTipo: "individual", lbAbertos: {},
    lbSetTipo(v) { this.lbTipo = v; this.render(); },
    lbAlternar(k) { this.lbAbertos[k] = !this.lbAbertos[k]; this.render(); },
    /** % Moura Leite da empresa (0..1) pelo cadastro de Empresas; null = não informado. */
    lbPctEmpresa(emp) {
      const cf = (window.EmpresasState && EmpresasState.customFields) || {};
      const c = cf[String(emp)];
      if (!c || c.percentual_mldu === "" || c.percentual_mldu == null) return null;
      const n = Number(String(c.percentual_mldu).replace(",", "."));
      return isFinite(n) ? Math.max(0, Math.min(100, n)) / 100 : null;
    },

    /** Empresas › empreendimentos com orçado e realizado por mês (centavos), já com o fator do consolidado. */
    lbArvore(itens) {
      const F = window.OrionFiltros, AC = window.OrionAcompanhamentoCalc;
      const mapa = F.mapaCcEmpresa();
      // parceria com nome do parceiro ("... - PARCERIA ALEXANDRE", "... - PARCERIA TADEU") também é o mesmo empreendimento
      const limpa = (nome) => String(nome || "").replace(/\s*-\s*PARCERIA\b.*$/i, "").replace(/\s*-\s*MLDU\b.*$/i, "").trim();
      const produto = (nome) => { try { return AC && AC.nomeProjeto ? AC.nomeProjeto(limpa(nome)) : { cidade: "", produto: limpa(nome) }; } catch (e) { return { cidade: "", produto: limpa(nome) }; } };
      const mesma = (a, b) => a === b || (AC && AC.mesmaObra ? AC.mesmaObra(a, b) || AC.mesmaObra(b, a) : false);
      const cons = this.lbTipo === "consolidado", semPct = new Set();
      const emps = new Map();
      itens.forEach((x) => {
        const emp = mapa[String(x.cc)] || "—";
        const parceria = /PARCERIA/i.test(String(x.cc_nome || ""));
        let fat = 1;
        if (cons) {
          if (parceria) fat = 0;
          else { const p = this.lbPctEmpresa(emp); if (p == null) { semPct.add(emp); fat = 0; } else fat = p; }
        }
        if (!emps.has(emp)) emps.set(emp, { emp, nome: F.nomeEmpresa(emp) || "Empresa " + emp, fat: cons ? this.lbPctEmpresa(emp) : 1, prods: [] });
        const E = emps.get(emp);
        const np = produto(x.cc_nome), pre = String(x.cc).slice(0, 3);
        let P = E.prods.find((p) => p.pre === pre && mesma(p.prod, np.produto));
        if (!P) { P = { pre, prod: np.produto, ccs: new Map(), o: new Array(12).fill(0), r: new Array(12).fill(0) }; E.prods.push(P); }
        if (!P.ccs.has(x.cc)) P.ccs.set(x.cc, x.cc_nome || "");
        for (let i = 0; i < 12; i++) { P.o[i] += Math.round((x.o[i] || 0) * fat); P.r[i] += Math.round((x.r[i] || 0) * fat); }
      });
      emps.forEach((E) => E.prods.forEach((P) => {
        const ccs = [...P.ccs.keys()].sort((a, b) => String(a).localeCompare(String(b), "pt-BR", { numeric: true }));
        const nome = P.ccs.get(ccs[0]) || P.prod;
        // vários centros (principal + parceria): nome do Integra sem o sufixo do centro (PARCERIA, MLDU…)
        P.nome = ccs.length > 1 ? (produto(nome).cidade && produto(nome).cidade !== "Centro de Custo" ? produto(nome).cidade + " - " + produto(nome).produto : produto(nome).produto) : nome;
        P.ccsLista = ccs;
      }));
      return { emps: [...emps.values()], semPct: [...semPct].filter((e) => e !== "—") };
    },

    lbQuadro(arv, meses, titulo, subtitulo, ordem, lado) {
      const C = this.C();
      const soma = (arr) => meses.reduce((s, m) => s + (arr[m - 1] || 0), 0);
      const grupos = arv.emps.map((E) => {
        const prods = E.prods.map((P) => ({ P, o: soma(P.o), r: soma(P.r) })).filter((x) => x.o || x.r);
        return { E, prods, o: prods.reduce((s, x) => s + x.o, 0), r: prods.reduce((s, x) => s + x.r, 0) };
      }).filter((g) => g.prods.length);
      const T = { o: grupos.reduce((s, g) => s + g.o, 0), r: grupos.reduce((s, g) => s + g.r, 0) };
      const crit = ordem === "variacao" ? (x) => x.r - x.o : (x) => x.r;
      grupos.sort((a, b) => crit(b) - crit(a));
      grupos.forEach((g) => g.prods.sort((a, b) => crit(b) - crit(a)));
      const mi = (c) => ((c || 0) / 1e8).toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + " Mi";
      const pct = (v) => (v == null || !isFinite(v) ? "—" : (v * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%");
      const seta = (v) => (Math.abs(v) < 50 ? `<span style="color:#f97316;font-weight:800">→</span>` : v > 0 ? `<span style="color:#16a34a;font-weight:800">↑</span>` : `<span style="color:#dc2626;font-weight:800">↓</span>`);
      const cels = (x, forte) => { const v = x.r - x.o, b = forte ? "font-weight:800;" : ""; return `<td class="is-right" style="${b}">${mi(x.o)}</td><td class="is-right" style="${b}">${mi(x.r)}</td><td class="is-right" style="${b}">${pct(T.r ? x.r / T.r : null)}</td><td class="is-right" style="${b}">${pct(x.o ? x.r / x.o : null)}</td><td class="is-right" style="${b}color:${v < 0 ? "#b91c1c" : "#0f172a"};white-space:nowrap">${forte ? "" : seta(v) + " "}${mi(v)}</td>`; };
      let corpo = "";
      grupos.forEach((g) => {
        const k = lado + "|" + g.E.emp, fechado = !!this.lbAbertos[k];
        corpo += `<tr style="cursor:pointer;background:#e7f6ee" onclick="OrionAnaliticoApp.lbAlternar('${this.esc(k)}')"><td style="font-weight:800;color:#105436">${fechado ? "▸" : "▾"} ${this.esc(g.E.nome)}${this.lbTipo === "consolidado" && g.E.fat != null && g.E.fat < 1 ? ` <span style="font-weight:600;font-size:0.66rem;color:#475569">(${(g.E.fat * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}% ML)</span>` : ""}</td>${cels(g, true)}</tr>`;
        if (!fechado) g.prods.forEach((x, i) => {
          corpo += `<tr style="${i % 2 ? "background:#f8fafc" : ""}"><td style="padding-left:24px" title="${this.esc(x.P.ccsLista.join(", "))}">${this.esc(x.P.nome)}${x.P.ccsLista.length > 1 ? ` <span style="font-size:0.64rem;background:#e2e8f0;color:#475569;border-radius:99px;padding:0 6px">${x.P.ccsLista.length} centros</span>` : ""}</td>${cels(x, false)}</tr>`;
        });
      });
      return `<div style="flex:1;min-width:520px;background:#fff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
        <div style="text-align:center;padding:10px 8px 6px"><div style="font-weight:800;color:#105436;font-size:1rem">${titulo}</div><div style="font-size:0.78rem;color:#64748b">${subtitulo}</div></div>
        <div class="cc-scroll" style="max-height:68vh"><table class="cc-table lb-tab" style="width:100%">
          <colgroup><col><col style="width:96px"><col style="width:96px"><col style="width:72px"><col style="width:76px"><col style="width:104px"></colgroup>
          <thead><tr><th>Empresa / empreendimento</th><th class="is-right">${C && this.base === "forecast" ? "Forecast" : "Orçado"}</th><th class="is-right">Realizado</th><th class="is-right">Peso${ordem === "peso" ? " ▾" : ""}</th><th class="is-right">% Realiz.</th><th class="is-right">Variação${ordem === "variacao" ? " ▾" : ""}</th></tr></thead>
          <tbody>${corpo || `<tr><td colspan="6" style="text-align:center;padding:18px">Sem valores neste período.</td></tr>`}
          <tr class="oa-total"><td>Total</td>${cels(T, true).replace(/color:#b91c1c;|color:#0f172a;/g, "")}</tr></tbody></table></div></div>`;
    },

    htmlLotesBI() {
      const C = this.C(), F = window.OrionFiltros, d = this.dados;
      const ms = F.mesesAtivos(this, d.ate);
      const todos = Array.from({ length: d.ate }, (_, i) => i + 1);
      const f = F.filtrarEmpresas(this, C.filtrarRecorte(d.desp, this.conteudo), d.real.alocacoes);
      const a = C.analiticoGastos(f.linhas, f.alocacoes, Array.from({ length: 12 }, (_, i) => i + 1), "cc", d.tipo);
      const arv = this.lbArvore(a.linhas);
      const MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
      const per = ms.length === todos.length ? `janeiro até ${MES[d.ate - 1]}` : ms.map((m) => C.MESES[m - 1]).join(", ");
      const btn = (v, t) => `<button type="button" class="btn ${this.lbTipo === v ? "btn-primary" : "btn-secondary"}" style="height:40px;padding:0 14px" onclick="OrionAnaliticoApp.lbSetTipo('${v}')">${t}</button>`;
      const aviso = this.lbTipo === "consolidado" && arv.semPct.length ? `<div style="padding:8px 12px;border:1px solid #fde68a;background:#fffbeb;color:#92400e;border-radius:8px;margin-bottom:10px;font-size:0.78rem">Sem "% MLDU" no cadastro de Empresas, ficaram zeradas no consolidado: ${arv.semPct.map((e) => this.esc(e + " - " + (F.nomeEmpresa(e) || ""))).join("; ")}.</div>` : "";
      return `<style>.lb-tab td,.lb-tab th{font-size:0.74rem}.lb-tab td:first-child{white-space:normal}</style>
        <div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;margin-bottom:10px">
          <div><div style="font-size:0.7rem;font-weight:700;color:#64748b;text-transform:uppercase;margin-bottom:4px">Tipo de análise</div><div style="display:flex;gap:4px">${btn("individual", "Individual")}${btn("consolidado", "Consolidado")}</div></div>
          <div style="font-size:0.72rem;color:#64748b;max-width:720px;padding-bottom:4px">${this.lbTipo === "consolidado" ? `Consolidado: só a parte da Moura Leite (valores × % Moura Leite da empresa, pelo cadastro de Empresas; centros de PARCERIA ficam fora).` : `Individual: valores de cada empresa, inteiros.`} Realizado pela regra do Integra (caixa e bancos, visão DFC), só planos de receita de lotes e só dos centros de custo do orçamento. Peso = realizado ÷ realizado total do quadro.</div></div>
        ${aviso}
        <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-start">
          ${this.lbQuadro(arv, ms, "Orçado × Realizado", "Período analisado: " + per + "/" + this.esc(this.ano), "peso", "e")}
          ${this.lbQuadro(arv, todos, "Orçado × Realizado", `janeiro até ${MES[d.ate - 1]}/${this.esc(this.ano)}`, "variacao", "d")}
        </div>`;
    }
  });
})();
