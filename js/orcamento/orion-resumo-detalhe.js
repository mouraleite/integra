/* Órion (transição) › Dashboard de orçamento › Resumo Geral › tabela "Detalhe por empreendimento" (03/12/2026).
 * Substitui a antiga lista "produto › plano › mês" (mais de 100 linhas só com o nome, em ordem de código) por:
 *  - uma linha por empreendimento já com Receitas, Despesas e Resultado (orçado × realizado), desvio e semáforo; os centros
 *    do mesmo empreendimento (principal, parceria, MLDU…) ficam juntos (mesmo prefixo de 3 dígitos e mesmo nome de produto);
 *  - ordenação pelo maior desvio (ou código, nome, valor), busca, "Só com desvio" e Todos / Receitas / Despesas;
 *  - ao abrir: os planos, receitas e depois despesas, cada grupo com subtotal; ao abrir o plano, os meses numa linha só;
 *  - fundo vermelho claro onde o desvio é desfavorável e material, verde claro onde é favorável; total no rodapé.
 * Os números são os mesmos que a tela já calcula (C.resumoGeral): só muda a forma de mostrar. Não grava nada. */
(function () {
  const A = window.OrionResumoApp;
  if (!A) return;
  const MARCA = '<div class="or-sec">Detalhe: produto › plano › mês';

  Object.assign(A, {
    rdOrdem: "desvio", rdBusca: "", rdSoDesvio: false, rdTipo: "todos", rdAbertos: {},
    rdSet(campo, v) { this[campo] = v; this.render(); if (campo === "rdBusca") { const i = document.getElementById("or-rd-busca"); if (i) { i.focus(); i.setSelectionRange(String(v).length, String(v).length); } } },
    rdAlternar(k) { this.rdAbertos[k] = !this.rdAbertos[k]; this.render(); },
    /** Empreendimentos (centros agrupados) com os planos e os totais por tipo. */
    rdEmpreendimentos(r, nomesCc) {
      const AC = window.OrionAcompanhamentoCalc;
      const produto = (nome) => { try { return AC && AC.nomeProjeto ? AC.nomeProjeto(nome).produto : String(nome || ""); } catch (e) { return String(nome || ""); } };
      const mapa = new Map();
      r.grupos.forEach((g) => (g.planos || []).forEach((x) => {
        const nomeCc = g.cc_nome || x.cc_nome || (nomesCc || {})[g.cc] || "";
        const pre = String(g.cc).slice(0, 3), prod = produto(nomeCc) || nomeCc;
        let chave = null;
        const mesma = (a, b) => a === b || (AC && AC.mesmaObra ? AC.mesmaObra(a, b) || AC.mesmaObra(b, a) : false);
        for (const [k, e] of mapa) if (e.pre === pre && mesma(e.prod, prod)) { chave = k; break; }
        if (!chave) { chave = pre + "|" + prod; mapa.set(chave, { chave, pre, prod, ccs: new Map(), planos: [] }); }
        const e = mapa.get(chave);
        if (!e.ccs.has(g.cc)) e.ccs.set(g.cc, nomeCc);
        e.planos.push(Object.assign({ cc: g.cc, cc_nome: nomeCc }, x));
      }));
      return [...mapa.values()].map((e) => {
        const soma = (t, c) => e.planos.filter((x) => x.tipo === t).reduce((s, x) => s + (x[c] || 0), 0);
        const rO = soma("RECEITAS", "orcado"), rR = soma("RECEITAS", "realizado"), dO = soma("DESPESAS", "orcado"), dR = soma("DESPESAS", "realizado");
        const ccs = [...e.ccs.keys()].sort((a, b) => String(a).localeCompare(String(b), "pt-BR", { numeric: true }));
        const principal = ccs[0], nomeP = e.ccs.get(principal) || e.prod;
        // vários centros: mostra o nome do empreendimento sem o sufixo do centro principal (MLDU, PARCERIA…)
        let nome = nomeP;
        if (ccs.length > 1 && AC && AC.nomeProjeto) { const np = AC.nomeProjeto(nomeP); nome = np.cidade && np.cidade !== "Centro de Custo" ? np.cidade + " - " + np.produto : np.produto; }
        return Object.assign(e, { ccsLista: ccs, principal, nome, rO, rR, dO, dR, resO: rO - dO, resR: rR - dR });
      });
    },
    htmlDetalheEmp(r, ms, ref, nomesCc) {
      const C = this.C(), N = "OrionResumoApp";
      const f = (c) => (c ? C.fmtReais(c, true) : "—");
      const pct = (v) => (v == null || !isFinite(v) ? "—" : (v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%");
      const tipoOk = (t) => this.rdTipo === "todos" || (this.rdTipo === "receitas" ? t === "RECEITAS" : t === "DESPESAS");
      let emps = this.rdEmpreendimentos(r, nomesCc).map((e) => {
        const o = this.rdTipo === "receitas" ? e.rO : this.rdTipo === "despesas" ? e.dO : e.resO;
        const re = this.rdTipo === "receitas" ? e.rR : this.rdTipo === "despesas" ? e.dR : e.resR;
        const tipoSem = this.rdTipo === "receitas" ? "RECEITAS" : this.rdTipo === "despesas" ? "DESPESAS" : "RESULTADO";
        const dif = this.rdTipo === "despesas" ? o - re : re - o; // positivo = favorável
        return Object.assign(e, { refO: o, refR: re, dif, perc: o ? dif / Math.abs(o) : null, sem: C.semaforo(re, o, tipoSem) });
      });
      const q = String(this.rdBusca || "").trim().toLowerCase();
      if (q) emps = emps.filter((e) => `${e.nome} ${e.ccsLista.join(" ")} ${e.planos.map((x) => x.plano + " " + x.plano_nome).join(" ")}`.toLowerCase().indexOf(q) >= 0);
      if (this.rdTipo !== "todos") emps = emps.filter((e) => e.planos.some((x) => tipoOk(x.tipo)));
      if (this.rdSoDesvio) emps = emps.filter((e) => e.sem && ["vermelho", "amarelo"].indexOf(e.sem.cor) >= 0);
      const ord = {
        desvio: (a, b) => Math.abs(b.dif) - Math.abs(a.dif),
        codigo: (a, b) => String(a.principal).localeCompare(String(b.principal), "pt-BR", { numeric: true }),
        nome: (a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR"),
        valor: (a, b) => Math.abs(b.refR) - Math.abs(a.refR)
      };
      emps.sort(ord[this.rdOrdem] || ord.desvio);
      const fundo = (dif, sem, ref0) => { if (!sem) return ""; if (["vermelho", "amarelo"].indexOf(sem.cor) >= 0) return "background:#fef2f2"; if (sem.titulo === "Favorável" && dif > 0 && ref0 && Math.abs(dif / ref0) >= 0.1) return "background:#f0fdf4"; return ""; };
      const corDif = (v) => (v < 0 ? "#b91c1c" : v > 0 ? "#047857" : "#475569");
      const linhaNum = (o1, r1, o2, r2, o3, r3) => `<td class="is-right">${f(o1)}</td><td class="is-right"><b>${f(r1)}</b></td><td class="is-right">${f(o2)}</td><td class="is-right"><b>${f(r2)}</b></td><td class="is-right">${f(o3)}</td><td class="is-right"><b>${f(r3)}</b></td>`;
      const MES = C.MESES;
      let corpo = "";
      emps.forEach((e, i) => {
        const k = "e|" + e.chave, ab = !!this.rdAbertos[k];
        corpo += `<tr style="cursor:pointer;${fundo(e.dif, e.sem, e.refO) || (i % 2 ? "background:#f8fafc" : "")}" onclick="${N}.rdAlternar('${this.esc(k)}')">
          <td style="font-weight:700;color:#105436">${ab ? "▾" : "▸"} ${this.esc(e.principal)} ${this.esc(e.nome)}${e.ccsLista.length > 1 ? ` <span style="font-weight:500;font-size:0.66rem;background:#e2e8f0;color:#475569;border-radius:99px;padding:1px 7px">${e.ccsLista.length} centros</span>` : ""}</td>
          ${linhaNum(e.rO, e.rR, e.dO, e.dR, e.resO, e.resR)}
          <td class="is-right" style="font-weight:800;color:${corDif(e.dif)}">${f(e.dif)}</td><td class="is-right" style="color:${corDif(e.dif)}">${pct(e.perc)}</td><td>${this.farol(e.sem)}</td></tr>`;
        if (!ab) return;
        if (e.ccsLista.length > 1) corpo += `<tr><td colspan="10" style="padding-left:28px;font-size:0.72rem;color:#64748b">Centros: ${e.ccsLista.map((c) => `${this.esc(c)} ${this.esc(e.ccs.get(c) || "")}`).join(" · ")}</td></tr>`;
        ["RECEITAS", "DESPESAS"].filter(tipoOk).forEach((t) => {
          const pls = e.planos.filter((x) => x.tipo === t).sort((a, b) => Math.abs(b.dif || 0) - Math.abs(a.dif || 0));
          if (!pls.length) return;
          const so = pls.reduce((s, x) => s + (x.orcado || 0), 0), sr = pls.reduce((s, x) => s + (x.realizado || 0), 0), sd = t === "DESPESAS" ? so - sr : sr - so;
          corpo += `<tr style="background:#f1f5f9"><td style="padding-left:28px;font-weight:700;color:${t === "RECEITAS" ? "#15803d" : "#b91c1c"}">${t === "RECEITAS" ? "Receitas" : "Despesas"}</td>
            ${t === "RECEITAS" ? `<td class="is-right">${f(so)}</td><td class="is-right"><b>${f(sr)}</b></td><td></td><td></td>` : `<td></td><td></td><td class="is-right">${f(so)}</td><td class="is-right"><b>${f(sr)}</b></td>`}<td></td><td></td>
            <td class="is-right" style="font-weight:700;color:${corDif(sd)}">${f(sd)}</td><td class="is-right" style="color:${corDif(sd)}">${pct(so ? sd / Math.abs(so) : null)}</td><td></td></tr>`;
          pls.forEach((x) => {
            const kp = "p|" + e.chave + "|" + x.cc + "|" + x.tipo + "|" + x.plano, abp = !!this.rdAbertos[kp];
            const d = t === "DESPESAS" ? (x.orcado || 0) - (x.realizado || 0) : (x.realizado || 0) - (x.orcado || 0);
            corpo += `<tr style="cursor:pointer;${fundo(d, x.semaforo, x.orcado)}" class="${x.fora ? "or-fora" : ""}" onclick="${N}.rdAlternar('${this.esc(kp)}')">
              <td style="padding-left:44px">${abp ? "▾" : "▸"} ${this.esc(x.plano)} ${this.esc(x.plano_nome)}${x.fora ? " (sem orçado)" : ""}${e.ccsLista.length > 1 ? ` <span style="font-size:0.66rem;color:#64748b">· ${this.esc(x.cc)}</span>` : ""}</td>
              ${t === "RECEITAS" ? `<td class="is-right">${f(x.orcado)}</td><td class="is-right">${f(x.realizado)}</td><td></td><td></td>` : `<td></td><td></td><td class="is-right">${f(x.orcado)}</td><td class="is-right">${f(x.realizado)}</td>`}<td></td><td></td>
              <td class="is-right" style="color:${corDif(d)}">${f(d)}</td><td class="is-right" style="color:${corDif(d)}">${pct(x.orcado ? d / Math.abs(x.orcado) : null)}</td><td>${this.farol(x.semaforo)}</td></tr>`;
            if (abp) {
              const cel = (arr) => ms.map((m) => `<td class="is-right">${arr[m - 1] ? C.fmtReais(arr[m - 1], true) : "—"}</td>`).join("");
              corpo += `<tr><td colspan="10" style="padding:6px 10px 10px 60px;background:#fff"><div class="cc-scroll"><table class="cc-table" style="font-size:0.72rem;min-width:${160 + ms.length * 95}px">
                <thead><tr><th></th>${ms.map((m) => `<th class="is-right">${MES[m - 1]}</th>`).join("")}<th class="is-right">Total</th></tr></thead>
                <tbody><tr><td>${ref}</td>${cel(x.o)}<td class="is-right"><b>${f(x.orcado)}</b></td></tr><tr><td>Realizado</td>${cel(x.r)}<td class="is-right"><b>${f(x.realizado)}</b></td></tr></tbody></table></div></td></tr>`;
            }
          });
        });
      });
      // total (empreendimentos que passaram nos filtros)
      const T = (c) => emps.reduce((s, e) => s + (e[c] || 0), 0);
      const tDif = emps.reduce((s, e) => s + e.dif, 0), tRef = emps.reduce((s, e) => s + (e.refO || 0), 0);
      const total = emps.length ? `<tr class="or-total"><td>Total (${emps.length} empreendimento${emps.length > 1 ? "s" : ""})</td>${linhaNum(T("rO"), T("rR"), T("dO"), T("dR"), T("resO"), T("resR"))}<td class="is-right">${f(tDif)}</td><td class="is-right">${pct(tRef ? tDif / Math.abs(tRef) : null)}</td><td></td></tr>` : "";
      const botao = (campo, v, rot) => `<button type="button" class="btn ${this[campo] === v ? "btn-primary" : "btn-secondary"}" style="height:40px;padding:0 12px;font-size:0.78rem" onclick="${N}.rdSet('${campo}', '${v}')">${rot}</button>`;
      const barra = `<div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;margin-bottom:8px">
          <div><label class="ml-emp-filter-label">Buscar</label><input id="or-rd-busca" class="idx-select" style="height:40px;width:260px;box-sizing:border-box" value="${this.esc(this.rdBusca)}" placeholder="empreendimento, centro ou plano" oninput="${N}.rdSet('rdBusca', this.value)"></div>
          <div><label class="ml-emp-filter-label">Ordenar por</label><select class="idx-select" style="height:40px;min-width:170px" onchange="${N}.rdSet('rdOrdem', this.value)">${[["desvio", "Maior desvio (R$)"], ["valor", "Maior valor realizado"], ["codigo", "Código"], ["nome", "Nome"]].map(([v, t]) => `<option value="${v}" ${this.rdOrdem === v ? "selected" : ""}>${t}</option>`).join("")}</select></div>
          <div style="display:flex;gap:4px">${botao("rdTipo", "todos", "Todos")}${botao("rdTipo", "receitas", "Só receitas")}${botao("rdTipo", "despesas", "Só despesas")}</div>
          <button type="button" class="btn ${this.rdSoDesvio ? "btn-primary" : "btn-secondary"}" style="height:40px;padding:0 12px;font-size:0.78rem" onclick="${N}.rdSoDesvio=!${N}.rdSoDesvio;${N}.render()">Só com desvio (atenção ou acima do limite)</button></div>`;
      const rotDif = this.rdTipo === "receitas" ? "receitas" : this.rdTipo === "despesas" ? "despesas" : "resultado";
      return `<div class="or-sec">Detalhe por empreendimento <span style="font-weight:400;color:#64748b;font-size:0.72rem">(clique no empreendimento para ver os planos; clique no plano para ver os meses)</span></div>${barra}
        <style>#or-rd-tab td:first-child{white-space:normal;overflow:visible;text-overflow:clip;max-width:none}</style><div class="cc-scroll" style="max-height:72vh"><table id="or-rd-tab" class="cc-table" style="min-width:1240px">
        <colgroup><col style="min-width:320px"><col span="6" style="width:118px"><col style="width:118px"><col style="width:70px"><col style="width:140px"></colgroup>
        <thead><tr><th rowspan="2">Empreendimento / plano</th><th colspan="2" class="is-center">Receitas</th><th colspan="2" class="is-center">Despesas</th><th colspan="2" class="is-center">Resultado</th><th colspan="2" class="is-center">Desvio (${rotDif})</th><th rowspan="2">Semáforo</th></tr>
        <tr><th class="is-right">${ref}</th><th class="is-right">Realizado</th><th class="is-right">${ref}</th><th class="is-right">Realizado</th><th class="is-right">${ref}</th><th class="is-right">Realizado</th><th class="is-right">R$</th><th class="is-right">%</th></tr></thead>
        <tbody>${corpo || `<tr><td colspan="10" style="text-align:center;padding:20px">Nenhum empreendimento neste filtro.</td></tr>`}${total}</tbody></table></div>
        <div style="font-size:0.7rem;color:#64748b;margin-top:4px">Desvio positivo = favorável (receita acima ou despesa abaixo do ${ref.toLowerCase()}). Fundo vermelho: desvio desfavorável em atenção ou acima do limite; verde: favorável acima de 10%. Centros do mesmo empreendimento (principal, parceria, MLDU) ficam juntos.</div>`;
    }
  });

  const orig = A.htmlResultado;
  A.htmlResultado = function () {
    const h = orig.apply(this, arguments);
    if (this !== A) return h; // o Orçado × Realizado herda do Resumo
    const i = h.indexOf(MARCA);
    if (i < 0) return h;
    try {
      const C = this.C(), F = window.OrionFiltros, d = this.resultado;
      const ms = F.mesesAtivos(this, d.ate);
      const fd = F.filtrarEmpresas(this, d.desp, d.real.alocacoes), fr = F.filtrarEmpresas(this, d.rec, d.real.alocacoes);
      const r = C.resumoGeral(fd.linhas, fr.linhas, fd.alocacoes, ms);
      const ref = this.base === "forecast" ? "Forecast" : "Orçado";
      // a tabela antiga é a última parte da tela: troca do marcador até o fim
      const nomesCc = {};
      d.desp.concat(d.rec).forEach((l) => { if (l.cc_nome && !nomesCc[l.cc]) nomesCc[l.cc] = l.cc_nome; });
      return h.slice(0, i) + this.htmlDetalheEmp(r, ms, ref, nomesCc);
    } catch (e) { console.warn("[Resumo] detalhe", e); return h; }
  };
})();
