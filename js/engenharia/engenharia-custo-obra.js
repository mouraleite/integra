/* Custo obra 13900 — leitura dos relatórios enviados, sem consulta ao Sienge.
   IDD de outubro/2026: planejado x comprometido por item (UC2 e UC4).
   IDT de setembro/2026: custo orçado, medido, realizado, verba e tendência.
   Caução de out-nov-dez/2026. */
(function() {
  function num(v) {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function brl(v) {
    return num(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }

  function pct(v, casas) {
    return num(v).toLocaleString("pt-BR", { minimumFractionDigits: casas == null ? 1 : casas, maximumFractionDigits: casas == null ? 1 : casas }) + "%";
  }

  function dataBr(iso) {
    const t = String(iso || "");
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(t)) return t;
    const m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? (m[3] + "/" + m[2] + "/" + m[1]) : "—";
  }

  function somaAte(lista, indice) {
    let s = 0;
    const ate = Math.min(indice, (lista || []).length - 1);
    for (let i = 0; i <= ate; i++) s += num(lista[i]);
    return Math.round(s * 100) / 100;
  }

  function indice(planejado, comprometido) {
    if (!(comprometido > 0.009)) return null;
    return planejado / comprometido;
  }

  function textoIndice(valor) {
    if (valor == null) return "—";
    return valor.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  const App = {
    aba: "resumo",
    unidade: "UC2",
    mes: "",
    doc: "todos",
    cc: "todos",
    busca: { idd: "", ppc: "" },
    ordem: {
      idd: { campo: "id", dir: 1 },
      ppc: { campo: "vencimento", dir: 1 }
    },
    _foco: "",

    dados: function() {
      return window.CustoObraDados || { meses: [], unidades: [], idt: { linhas: [] }, compromissos: [] };
    },

    indiceMes: function() {
      const meses = this.dados().meses || [];
      const alvo = this.mes || this.dados().mesPadrao || meses[meses.length - 1];
      const i = meses.indexOf(alvo);
      return i >= 0 ? i : Math.max(0, meses.length - 1);
    },

    nomeMes: function() {
      return (this.dados().meses || [])[this.indiceMes()] || "";
    },

    unidadeAtual: function() {
      const lista = this.dados().unidades || [];
      return lista.find((u) => u.id === this.unidade) || lista[0] || { id: "", nome: "", itens: [] };
    },

    init: function() {
      if (!this.mes) this.mes = this.dados().mesPadrao || "";
      this.render();
    },

    setAba: function(id) {
      this.aba = id;
      this._foco = "";
      this.render();
    },

    setUnidade: function(id) {
      this.unidade = id;
      this.render();
    },

    setMes: function(valor) {
      this.mes = valor;
      this.render();
    },

    setDoc: function(valor) {
      this.doc = valor;
      this.render();
    },

    setCc: function(valor) {
      this.cc = valor;
      this.render();
    },

    filtrar: function(qual, valor) {
      this.busca[qual] = String(valor || "");
      this._foco = qual;
      this.render();
    },

    ordenar: function(tabela, campo) {
      const atual = this.ordem[tabela] || { campo: campo, dir: 1 };
      this.ordem[tabela] = { campo: campo, dir: atual.campo === campo ? -atual.dir : 1 };
      this.render();
    },

    comparar: function(a, b, campo) {
      const va = a && a[campo];
      const vb = b && b[campo];
      const na = Number(va);
      const nb = Number(vb);
      if (va != null && vb != null && Number.isFinite(na) && Number.isFinite(nb) && typeof va !== "string") return na - nb;
      return String(va || "").localeCompare(String(vb || ""), "pt-BR", { numeric: true });
    },

    ordenarLista: function(lista, tabela) {
      const ord = this.ordem[tabela] || { campo: "", dir: 1 };
      const self = this;
      return lista.slice().sort(function(a, b) { return self.comparar(a, b, ord.campo) * (ord.dir || 1); });
    },

    th: function(tabela, campo, rotulo, direita) {
      return '<th class="' + (direita ? "cob-num" : "") + '" onclick="CustoObraApp.ordenar(\'' + tabela + '\',\'' + campo + '\')">'
        + esc(rotulo) + ' <i data-lucide="chevrons-up-down" style="width:11px;vertical-align:middle;"></i></th>';
    },

    linhaIdd: function(item, idx) {
      const pMes = num(item.p && item.p[idx]);
      const cMes = num(item.c && item.c[idx]);
      const pAc = somaAte(item.p, idx);
      const cAc = somaAte(item.c, idx);
      return {
        id: Number(item.id) || 0,
        desc: item.desc,
        grupo: !!item.grupo,
        total: num(item.total),
        pMes: pMes,
        cMes: cMes,
        pAc: pAc,
        cAc: cAc,
        idd: indice(pAc, cAc)
      };
    },

    abasHtml: function() {
      const tabs = [
        { id: "resumo", label: "Resumo", icon: "layout-dashboard" },
        { id: "idd", label: "Desembolso", icon: "wallet" },
        { id: "ppc", label: "Caução", icon: "file-text", count: (this.dados().compromissos || []).filter(function(c) { return c.doc !== "PPC" && c.doc !== "PCT"; }).length }
      ];
      const atual = this.aba;
      return '<div class="ml-tabs cob-tabs" role="tablist">' + tabs.map(function(t) {
        const ativo = atual === t.id;
        const count = t.count != null ? '<span class="ml-tab-count">' + t.count + "</span>" : "";
        return '<button type="button" role="tab" aria-selected="' + ativo + '" class="ml-tab' + (ativo ? " is-active" : "") + '" onclick="CustoObraApp.setAba(\'' + t.id + '\')"><i data-lucide="' + t.icon + '"></i> ' + t.label + count + "</button>";
      }).join("") + "</div>";
    },

    render: function() {
      const root = document.getElementById("engenharia-custo-obra-root");
      if (!root) return;
      const d = this.dados();
      const corpo = !d.meses ? '<p class="cob-erro">Os relatórios da obra não carregaram.</p>'
        : (this.aba === "idd" ? this.htmlIdd() : (this.aba === "ppc" ? this.htmlPpc() : this.htmlResumo()));
      root.innerHTML = ''
        + '<div class="cob-page">'
        + '<p class="cob-nota cob-nota-p">Os números vêm do IDD de outubro/2026 e do IDT de setembro/2026, unidades UC2 e UC4. Período da obra: ' + esc(d.periodoObra) + ".</p>"
        + this.abasHtml()
        + '<div class="cob-corpo">' + corpo + "</div>"
        + "</div>";
      const foco = this._foco;
      if (foco) {
        const el = document.getElementById(foco === "idd" ? "cob-busca-idd" : "cob-busca-ppc");
        if (el) {
          el.focus();
          const p = el.value.length;
          if (typeof el.setSelectionRange === "function") el.setSelectionRange(p, p);
        }
      }
      try { if (window.lucide) window.lucide.createIcons({ root: root }); } catch (e) {}
      this.desenharGraficos();
      if (this.aba === "resumo") this.conferirRao();
    },

    kpi: function(rotulo, valor) {
      return '<div class="cob-kpi"><span>' + esc(rotulo) + "</span><strong>" + esc(valor) + "</strong></div>";
    },

    // Desenho da obra: andares preenchidos conforme o % medido (o último andar fica parcial), com guindaste no topo.
    predioSvg: function(pctObra) {
      const andares = 12, w = 150, h = 15, x0 = 45, base = 262;
      const cheio = Math.max(0, Math.min(andares, andares * num(pctObra) / 100));
      let s = '<svg class="cob-predio" viewBox="0 0 240 280" role="img" aria-label="Obra ' + pct(pctObra) + ' medida">';
      s += '<rect x="0" y="' + (base + 2) + '" width="240" height="16" rx="3" fill="#d6c7a8"/>';
      for (let i = 0; i < andares; i++) {
        const y = base - (i + 1) * (h + 3);
        const frac = Math.max(0, Math.min(1, cheio - i));
        s += '<rect x="' + x0 + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="2" fill="none" stroke="#cbd5e1" stroke-dasharray="3 3"/>';
        if (frac > 0) {
          s += '<rect class="cob-andar" style="animation-delay:' + (i * 0.07).toFixed(2) + 's" x="' + x0 + '" y="' + y + '" width="' + (w * frac).toFixed(1) + '" height="' + h + '" rx="2" fill="' + (frac < 1 ? "#ea7a2a" : "#105436") + '"/>';
          for (let j = 0; j < 6; j++) {
            const wx = x0 + 10 + j * 24;
            if (wx + 12 <= x0 + w * frac) s += '<rect x="' + wx + '" y="' + (y + 4) + '" width="12" height="7" rx="1" fill="#e8f3ed" opacity=".85"/>';
          }
        }
      }
      const topo = base - Math.ceil(Math.max(cheio, 1)) * (h + 3);
      // guindaste
      s += '<g stroke="#f2a33a" stroke-width="3" fill="none"><line x1="212" y1="' + (base + 2) + '" x2="212" y2="' + (topo - 26) + '"/>'
        + '<line x1="120" y1="' + (topo - 22) + '" x2="232" y2="' + (topo - 22) + '"/><line x1="212" y1="' + (topo - 36) + '" x2="140" y2="' + (topo - 22) + '"/></g>'
        + '<line x1="140" y1="' + (topo - 22) + '" x2="140" y2="' + (topo - 6) + '" stroke="#475569" stroke-width="1.5"/>'
        + '<rect x="133" y="' + (topo - 6) + '" width="14" height="6" fill="#475569"/>';
      s += "</svg>";
      return s;
    },

    anel: function(valor, rotulo, cor, detalhe) {
      const v = Math.max(0, Math.min(100, num(valor)));
      const r = 34, c = 2 * Math.PI * r;
      return '<div class="cob-anel"><svg viewBox="0 0 84 84"><circle cx="42" cy="42" r="' + r + '" fill="none" stroke="#e2e8f0" stroke-width="9"/>'
        + '<circle cx="42" cy="42" r="' + r + '" fill="none" stroke="' + cor + '" stroke-width="9" stroke-linecap="round" stroke-dasharray="' + (c * v / 100).toFixed(1) + " " + c.toFixed(1) + '" transform="rotate(-90 42 42)"/>'
        + '<text x="42" y="47" text-anchor="middle">' + Math.round(v) + "%</text></svg>"
        + "<b>" + esc(rotulo) + "</b><small>" + esc(detalhe || "") + "</small></div>";
    },

    periodo: function() {
      const m = String(this.dados().periodoObra || "").match(/(\d{2})\/(\d{2})\/(\d{4}).*?(\d{2})\/(\d{2})\/(\d{4})/);
      if (!m) return null;
      const ini = new Date(+m[3], +m[2] - 1, +m[1]), fim = new Date(+m[6], +m[5] - 1, +m[4]);
      const hoje = new Date();
      const decorrido = Math.max(0, Math.min(100, (hoje - ini) / (fim - ini) * 100));
      const meses = Math.max(0, Math.round((fim - hoje) / (30.44 * 86400000)));
      return { ini: ini, fim: fim, decorrido: decorrido, mesesFaltam: meses };
    },

    seriesDesembolso: function() {
      const d = this.dados();
      const n = (d.meses || []).length;
      const p = new Array(n).fill(0), c = new Array(n).fill(0);
      (d.unidades || []).forEach(function(u) {
        const raiz = (u.itens || [])[0];
        if (!raiz) return;
        for (let i = 0; i < n; i++) { p[i] += num(raiz.p && raiz.p[i]); c[i] += num(raiz.c && raiz.c[i]); }
      });
      return { p: p, c: c };
    },

    htmlResumo: function() {
      const d = this.dados();
      const i = this.indiceMes();
      const mes = this.nomeMes();
      const raizes = (d.unidades || []).map((u) => {
        const item = (u.itens || [])[0];
        const linha = item ? this.linhaIdd(item, i) : null;
        return { unidade: u.id, nome: u.nome, linha: linha };
      }).filter((x) => x.linha);
      let pMes = 0, cMes = 0, pAc = 0, cAc = 0;
      raizes.forEach((x) => { pMes += x.linha.pMes; cMes += x.linha.cMes; pAc += x.linha.pAc; cAc += x.linha.cAc; });
      const idt = ((d.idt && d.idt.linhas) || []).map((l) => "<tr" + (l.unidade === "Obra" ? ' class="cob-grupo"' : "") + ">"
        + "<td>" + esc(l.unidade) + "</td><td>" + esc(l.nome) + "</td><td class=\"cob-num\">" + pct(l.medidoPct, 2) + "</td>"
        + "<td class=\"cob-num\">" + brl(l.orcado) + "</td><td class=\"cob-num\">" + brl(l.valorMedido) + "</td><td class=\"cob-num\">" + brl(l.realizado) + "</td>"
        + "<td class=\"cob-num\">" + brl(l.desvio) + "</td><td class=\"cob-num\">" + brl(l.comprometido) + "</td><td class=\"cob-num\">" + brl(l.verba) + "</td>"
        + "<td class=\"cob-num\">" + brl(l.reprogramado) + "</td><td class=\"cob-num\">" + brl(l.tendencia) + "</td></tr>").join("");
      const idd = raizes.map((x) => {
        const cls = x.linha.idd != null && x.linha.idd < 1 ? "cob-idd is-baixo" : "cob-idd";
        return "<tr><td>" + esc(x.unidade) + "</td><td>" + esc(x.nome) + "</td>"
          + "<td class=\"cob-num\">" + brl(x.linha.pMes) + "</td><td class=\"cob-num\">" + brl(x.linha.cMes) + "</td>"
          + "<td class=\"cob-num\">" + brl(x.linha.pAc) + "</td><td class=\"cob-num\">" + brl(x.linha.cAc) + "</td>"
          + '<td class="cob-num"><span class="' + cls + '">' + textoIndice(x.linha.idd) + "</span></td></tr>";
      }).join("");
      const total = (d.idt.linhas || []).find((l) => l.unidade === "Obra") || {};
      const orc = num(total.orcado) || 1;
      const refData = dataBr(d.idt && d.idt.referencia);
      const ref = refData === "—" ? "—" : (["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][Number(refData.slice(3, 5)) - 1] + "/" + refData.slice(8));
      const per = this.periodo();
      const iddAc = indice(pAc, cAc);
      const linhaTempo = per ? '<div class="cob-tempo">'
        + '<div class="cob-tempo-rot"><span>Início ' + per.ini.toLocaleDateString("pt-BR") + "</span><b>Prazo decorrido: " + pct(per.decorrido, 0) + "</b><span>Término " + per.fim.toLocaleDateString("pt-BR") + "</span></div>"
        + '<div class="cob-tempo-barra"><div class="cob-tempo-prazo" style="width:' + per.decorrido.toFixed(1) + '%"></div>'
        + '<div class="cob-tempo-fisico" style="width:' + Math.min(100, num(total.medidoPct)).toFixed(1) + '%"></div>'
        + '<i class="cob-tempo-hoje" style="left:' + per.decorrido.toFixed(1) + '%" title="Hoje"></i></div>'
        + '<div class="cob-tempo-leg"><span><i class="l1"></i>Prazo decorrido</span><span><i class="l2"></i>Medido (' + pct(total.medidoPct, 1) + ")</span><span>Faltam cerca de " + per.mesesFaltam + " meses</span></div>"
        + "</div>" : "";
      const situacao = num(total.medidoPct) >= (per ? per.decorrido : 0)
        ? '<span class="cob-sit ok">Medição à frente do prazo</span>' : '<span class="cob-sit atencao">Medição atrás do prazo</span>';
      return ''
        + '<div class="cob-hero">'
        + '<div class="cob-hero-obra">' + this.predioSvg(total.medidoPct)
        + '<div class="cob-hero-num"><strong>' + pct(total.medidoPct, 1) + '</strong><span>medido até ' + esc(ref) + "</span>" + situacao + "</div></div>"
        + '<div class="cob-hero-info">'
        + '<h2 class="cob-hero-tit">' + esc(d.obra) + " · " + esc(d.nome) + "</h2>"
        + linhaTempo
        + '<div class="cob-aneis">'
        + this.anel(num(total.valorMedido) / orc * 100, "Medido", "#105436", brl(total.valorMedido))
        + this.anel(num(total.realizado) / orc * 100, "Realizado", "#1b8253", brl(total.realizado))
        + this.anel(num(total.comprometido) / orc * 100, "Comprometido", "#ea7a2a", brl(total.comprometido))
        + this.anel(num(total.tendencia) / orc * 100, "Tendência", num(total.tendencia) > orc ? "#b91c1c" : "#64748b", brl(total.tendencia))
        + "</div></div></div>"
        + '<div class="cob-kpis">'
        + this.kpi("Orçado", brl(total.orcado))
        + this.kpi("Medido até " + ref, brl(total.valorMedido))
        + this.kpi("Realizado até " + ref, brl(total.realizado))
        + this.kpi("Tendência", brl(total.tendencia))
        + this.kpi("Verba disponível", brl(total.verba))
        + this.kpi("IDD acum. " + mes, textoIndice(iddAc))
        + "</div>"
        + '<div class="cob-graf-grid">'
        + '<section class="cob-sub cob-graf"><h3 class="cob-sec">Desembolso acumulado · planejado x comprometido</h3><div class="cob-canvas"><canvas id="cob-graf-desemb"></canvas></div>'
        + '<p class="cob-nota cob-nota-p">Barras: valores do mês. Linhas: acumulados desde janeiro/2023. A linha vertical marca ' + esc(mes) + ".</p></section>"
        + '<section class="cob-sub cob-graf"><h3 class="cob-sec">Custo por unidade · IDT até ' + esc(ref) + '</h3><div class="cob-canvas"><canvas id="cob-graf-unid"></canvas></div></section>'
        + "</div>"
        + '<div id="cob-rao-box"></div>'
        + '<section class="cob-sub"><h3 class="cob-sec">Custo e tendência · IDT até ' + esc(dataBr(d.idt && d.idt.referencia)) + "</h3>"
        + '<p class="cob-nota">Tendência é o realizado acumulado mais o custo reprogramado. Verba disponível é o orçado menos o comprometido. O desvio é o valor medido menos o realizado.</p>'
        + '<div class="cob-table-wrap"><table class="cob-table"><thead><tr><th>Unidade</th><th>Nome</th><th class="cob-num">% medido</th><th class="cob-num">Orçado</th><th class="cob-num">Valor medido</th><th class="cob-num">Realizado</th><th class="cob-num">Desvio</th><th class="cob-num">Comprometido</th><th class="cob-num">Verba</th><th class="cob-num">Reprogramado</th><th class="cob-num">Tendência</th></tr></thead><tbody>'
        + idt + "</tbody></table></div></section>"
        + '<section class="cob-sub"><h3 class="cob-sec">Desembolso · IDD em ' + esc(mes) + "</h3>"
        + '<p class="cob-nota">IDD = planejado acumulado ÷ comprometido acumulado, desde janeiro/2023 até o mês. Acima de 1, o comprometido ficou abaixo do planejado.</p>'
        + '<div class="cob-table-wrap"><table class="cob-table"><thead><tr><th>Unidade</th><th>Nome</th><th class="cob-num">Planejado no mês</th><th class="cob-num">Comprometido no mês</th><th class="cob-num">Planejado acum.</th><th class="cob-num">Comprometido acum.</th><th class="cob-num">IDD</th></tr></thead><tbody>'
        + idd
        + "<tr class=\"cob-grupo\"><td></td><td>UC2 + UC4</td><td class=\"cob-num\">" + brl(pMes) + "</td><td class=\"cob-num\">" + brl(cMes) + "</td><td class=\"cob-num\">" + brl(pAc) + "</td><td class=\"cob-num\">" + brl(cAc) + "</td><td class=\"cob-num\"><span class=\"" + (iddAc != null && iddAc < 1 ? "cob-idd is-baixo" : "cob-idd") + "\">" + textoIndice(iddAc) + "</span></td></tr>"
        + "</tbody></table></div></section>";
    },

    desenharGraficos: function() {
      (this._charts || []).forEach(function(c) { try { c.destroy(); } catch (e) {} });
      this._charts = [];
      if (this.aba !== "resumo" || typeof Chart === "undefined") return;
      const d = this.dados();
      const el1 = document.getElementById("cob-graf-desemb");
      const el2 = document.getElementById("cob-graf-unid");
      const mil = function(v) { return (num(v) / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 0 }) + " mil"; };
      const rot = (d.meses || []).map(function(m) {
        const p = String(m).split("/");
        return (p[0] || "").slice(0, 3).toLowerCase() + "/" + String(p[1] || "").slice(2);
      });
      const idxMes = this.indiceMes();
      if (el1) {
        const sTudo = this.seriesDesembolso();
        // Só o trecho com valores (do primeiro mês com planejado/comprometido até o último planejado).
        let i0 = sTudo.p.findIndex(function(v, i) { return v || sTudo.c[i]; });
        let i1 = sTudo.p.length - 1;
        while (i1 > 0 && !sTudo.p[i1] && !sTudo.c[i1]) i1--;
        if (i0 < 0) i0 = 0;
        i0 = Math.max(0, Math.min(i0, idxMes) - 1);
        i1 = Math.min(sTudo.p.length - 1, Math.max(i1, idxMes) + 1);
        const pre = { p: sTudo.p.slice(0, i0).reduce(function(t, v) { return t + v; }, 0), c: sTudo.c.slice(0, i0).reduce(function(t, v) { return t + v; }, 0) };
        const s = { p: sTudo.p.slice(i0, i1 + 1), c: sTudo.c.slice(i0, i1 + 1) };
        const idx = idxMes - i0;
        const rotJ = rot.slice(i0, i1 + 1);
        let a = pre.p, b = pre.c;
        const ap = s.p.map(function(v) { return (a += v); });
        const ac = s.c.map(function(v, i) { return i <= idx ? (b += v) : null; });
        const marca = {
          id: "cobMarca",
          afterDatasetsDraw: function(chart) {
            const x = chart.scales.x.getPixelForValue(idx);
            const ctx = chart.ctx, area = chart.chartArea;
            ctx.save(); ctx.strokeStyle = "#0f172a"; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(x, area.top); ctx.lineTo(x, area.bottom); ctx.stroke(); ctx.restore();
          }
        };
        this._charts.push(new Chart(el1.getContext("2d"), {
          data: {
            labels: rotJ,
            datasets: [
              { type: "bar", label: "Planejado no mês", data: s.p, backgroundColor: "#cbd5e1", yAxisID: "y", order: 3 },
              { type: "bar", label: "Comprometido no mês", data: s.c.map(function(v, i) { return i <= idx ? v : null; }), backgroundColor: "#f6b27a", yAxisID: "y", order: 3 },
              { type: "line", label: "Planejado acumulado", data: ap, borderColor: "#475569", borderDash: [5, 4], pointRadius: 0, tension: 0.25, yAxisID: "y2", order: 1 },
              { type: "line", label: "Comprometido acumulado", data: ac, borderColor: "#105436", backgroundColor: "rgba(16,84,54,.08)", fill: true, pointRadius: 0, tension: 0.25, yAxisID: "y2", order: 1 }
            ]
          },
          options: {
            responsive: true, maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
            plugins: { legend: { position: "bottom", labels: { boxWidth: 12 } }, tooltip: { callbacks: { label: function(c) { return c.dataset.label + ": " + brl(c.parsed.y); } } } },
            scales: {
              x: { ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 14 } },
              y: { position: "left", ticks: { callback: mil } },
              y2: { position: "right", grid: { drawOnChartArea: false }, ticks: { callback: function(v) { return (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mi"; } } }
            }
          },
          plugins: [marca]
        }));
      }
      if (el2) {
        const linhas = ((d.idt && d.idt.linhas) || []).filter(function(l) { return l.unidade !== "Obra"; });
        const ds = [
          ["Orçado", "orcado", "#cbd5e1"], ["Medido", "valorMedido", "#105436"], ["Realizado", "realizado", "#1b8253"],
          ["Comprometido", "comprometido", "#ea7a2a"], ["Tendência", "tendencia", "#64748b"]
        ].map(function(x) { return { label: x[0], data: linhas.map(function(l) { return num(l[x[1]]); }), backgroundColor: x[2], borderRadius: 4 }; });
        this._charts.push(new Chart(el2.getContext("2d"), {
          type: "bar",
          data: { labels: linhas.map(function(l) { return l.unidade + " · " + l.nome; }), datasets: ds },
          options: {
            indexAxis: "y", responsive: true, maintainAspectRatio: false,
            plugins: { legend: { position: "bottom", labels: { boxWidth: 12 } }, tooltip: { callbacks: { label: function(c) { return c.dataset.label + ": " + brl(c.parsed.x); } } } },
            scales: { x: { ticks: { callback: function(v) { return (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mi"; } } } }
          }
        }));
      }
    },

    // Conferência com o RAO da mesma obra (Engenharia › RAO da obra), quando houver um enviado.
    conferirRao: async function() {
      const box = document.getElementById("cob-rao-box");
      if (!box || !window.sb) return;
      const d = this.dados();
      try {
        const r = await window.sb.from("engenharia_rao").select("obra_cc, ref_mes, aba, dados").eq("obra_cc", String(d.obra)).order("ref_mes", { ascending: false }).limit(1);
        const reg = r && !r.error && r.data && r.data[0];
        const alvo = document.getElementById("cob-rao-box");
        if (!alvo) return;
        if (!reg) {
          alvo.innerHTML = '<section class="cob-sub cob-rao vazio"><h3 class="cob-sec">Conferência com o RAO</h3><p class="cob-nota">Ainda não há RAO da obra ' + esc(d.obra) + ' em Engenharia › RAO da obra. Quando for enviado, os totais aparecem aqui ao lado dos do IDT.</p></section>';
          return;
        }
        const e = (reg.dados && reg.dados.economico) || {};
        const tot = e.total || {};
        const somaAteRef = function(lista) {
          let s = num(e.anterior && e.anterior.realizado);
          (reg.dados.meses || []).forEach(function(k, i) { if (k <= reg.ref_mes) s += num(lista && lista[i]); });
          return s;
        };
        const raoReal = somaAteRef(e.realizado);
        const idtTot = ((d.idt && d.idt.linhas) || []).find(function(l) { return l.unidade === "Obra"; }) || {};
        const linha = function(rot, a, b) {
          const df = num(a) - num(b);
          return "<tr><td>" + rot + '</td><td class="cob-num">' + brl(a) + '</td><td class="cob-num">' + brl(b) + '</td><td class="cob-num ' + (Math.abs(df) < 1 ? "" : "cob-dif") + '">' + brl(df) + "</td></tr>";
        };
        alvo.innerHTML = '<section class="cob-sub cob-rao"><h3 class="cob-sec">Conferência com o RAO · aba ' + esc(reg.aba || reg.ref_mes) + "</h3>"
          + '<p class="cob-nota">O RAO traz a obra toda; o IDT desta tela, só as unidades UC2 e UC4. Diferença grande costuma ser escopo, não erro.</p>'
          + '<div class="cob-table-wrap"><table class="cob-table"><thead><tr><th></th><th class="cob-num">RAO (econômico)</th><th class="cob-num">IDT</th><th class="cob-num">Diferença</th></tr></thead><tbody>'
          + linha("Orçado / Sienge total", tot.sienge, idtTot.orcado)
          + linha("Realizado até o mês do RAO", raoReal, idtTot.realizado)
          + linha("Tendência (realizado + projetado)", num(tot.realizado) + num(tot.projetado), idtTot.tendencia)
          + "</tbody></table></div></section>";
      } catch (err) { /* sem RAO: fica só o IDT */ }
    },

    htmlIdd: function() {
      const self = this;
      const u = this.unidadeAtual();
      const i = this.indiceMes();
      const q = this.busca.idd.trim().toLowerCase();
      const meses = this.dados().meses || [];
      const lista = this.ordenarLista((u.itens || []).map(function(item) { return self.linhaIdd(item, i); }).filter(function(item) {
        if (!q) return true;
        return (item.desc || "").toLowerCase().indexOf(q) >= 0;
      }), "idd");
      const linhas = lista.map(function(item) {
        const cls = item.idd != null && item.idd < 1 ? "cob-idd is-baixo" : "cob-idd";
        return '<tr class="' + (item.grupo ? "cob-grupo" : "") + '"><td>' + item.id + "</td><td>" + esc(item.desc) + "</td>"
          + '<td class="cob-num">' + brl(item.total) + "</td>"
          + '<td class="cob-num">' + brl(item.pMes) + "</td><td class=\"cob-num\">" + brl(item.cMes) + "</td>"
          + '<td class="cob-num">' + brl(item.pAc) + "</td><td class=\"cob-num\">" + brl(item.cAc) + "</td>"
          + '<td class="cob-num"><span class="' + cls + '">' + textoIndice(item.idd) + "</span></td></tr>";
      }).join("");
      const unidades = (this.dados().unidades || []).map(function(un) {
        const on = un.id === u.id;
        return '<button type="button" class="cob-pill' + (on ? " is-ok" : "") + '" onclick="CustoObraApp.setUnidade(\'' + un.id + '\')">' + esc(un.id) + " · " + esc(un.nome) + "</button>";
      }).join("");
      const opcoes = meses.map(function(nome) {
        return '<option value="' + esc(nome) + '"' + (nome === self.nomeMes() ? " selected" : "") + ">" + esc(nome) + "</option>";
      }).join("");
      return '<div class="cob-toolbar">'
        + unidades
        + '<label class="cob-field">Mês<select id="cob-mes" onchange="CustoObraApp.setMes(this.value)">' + opcoes + "</select></label>"
        + '<input id="cob-busca-idd" class="cob-busca" placeholder="Buscar item" value="' + esc(this.busca.idd) + '" oninput="CustoObraApp.filtrar(\'idd\', this.value)">'
        + "</div>"
        + '<p class="cob-nota">Cada linha do relatório tem o planejado (P) e o comprometido (C). O acumulado soma de janeiro/2023 até ' + esc(this.nomeMes()) + ". Grupo em negrito.</p>"
        + '<div class="cob-table-wrap cob-scroll"><table class="cob-table"><thead><tr>'
        + this.th("idd", "id", "ID")
        + this.th("idd", "desc", "Item")
        + this.th("idd", "total", "Planejado total", true)
        + this.th("idd", "pMes", "Planejado no mês", true)
        + this.th("idd", "cMes", "Comprometido no mês", true)
        + this.th("idd", "pAc", "Planejado acum.", true)
        + this.th("idd", "cAc", "Comprometido acum.", true)
        + this.th("idd", "idd", "IDD", true)
        + "</tr></thead><tbody>" + (linhas || '<tr><td colspan="8" class="cob-vazio">Nenhum item.</td></tr>') + "</tbody></table></div>";
    },

    htmlPpc: function() {
      const self = this;
      const q = this.busca.ppc.trim().toLowerCase();
      const ccs = ["todos"].concat([...new Set((this.dados().compromissos || []).filter(function(c) { return c.doc !== "PPC" && c.doc !== "PCT"; }).map(function(c) { return c.ccId; }).filter(Boolean))]);
      const lista = this.ordenarLista((this.dados().compromissos || []).filter(function(c) {
        if (c.doc === "PPC" || c.doc === "PCT") return false;
        if (self.cc !== "todos" && c.ccId !== self.cc) return false;
        if (!q) return true;
        return (c.credor + " " + c.titulo + " " + c.numero + " " + c.nota).toLowerCase().indexOf(q) >= 0;
      }), "ppc");
      let total = 0;
      const linhas = lista.map(function(c) {
        total += num(c.valor);
        return "<tr><td>" + esc(c.ccId) + "</td><td>" + dataBr(c.vencimento) + "</td><td>" + esc(c.titulo) + " / " + esc(c.parcela) + "</td><td>" + esc(c.credor) + "</td><td>" + esc(c.doc) + " " + esc(c.numero) + "</td><td class=\"cob-num\">" + brl(c.valor) + "</td><td>" + esc(c.nota || "—") + "</td></tr>";
      }).join("");
      const botoes = function(atual, lista, fn) {
        return lista.map(function(id) {
          const on = atual === id;
          return '<button type="button" class="cob-pill' + (on ? " is-ok" : "") + '" onclick="CustoObraApp.' + fn + '(\'' + id + '\')">' + esc(id === "todos" ? "Todos" : id) + "</button>";
        }).join("");
      };
      return '<div class="cob-toolbar">' + botoes(this.cc, ccs, "setCc")
        + '<input id="cob-busca-ppc" class="cob-busca" placeholder="Buscar credor ou título" value="' + esc(this.busca.ppc) + '" oninput="CustoObraApp.filtrar(\'ppc\', this.value)">'
        + "</div>"
        + '<p class="cob-nota">Títulos de caução de outubro a dezembro de 2026, da planilha do IDD. O total desta seleção é ' + brl(total) + ".</p>"
        + '<div class="cob-table-wrap cob-scroll"><table class="cob-table"><thead><tr>'
        + this.th("ppc", "ccId", "Centro")
        + this.th("ppc", "vencimento", "Vencimento")
        + this.th("ppc", "titulo", "Título")
        + this.th("ppc", "credor", "Credor")
        + this.th("ppc", "doc", "Documento")
        + this.th("ppc", "valor", "Valor", true)
        + "<th>Nota</th>"
        + "</tr></thead><tbody>" + (linhas || '<tr><td colspan="7" class="cob-vazio">Nenhum título neste filtro.</td></tr>') + "</tbody></table></div>";
    }
  };

  window.CustoObraApp = App;

  document.addEventListener("tabChanged", function(e) {
    if (e && e.detail === "engenharia-custo-obra") App.init();
  });
})();
