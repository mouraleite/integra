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
      const root = document.getElementById(this.rootId || "engenharia-custo-obra-root");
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

    // Planta do loteamento (vista de cima): quadras com lotes que ficam verdes conforme o % medido.
    loteSvg: function(pctObra) {
      const quadras = [[20, 20], [130, 20], [240, 20], [20, 120], [130, 120], [240, 120]];
      const porQuadra = 12, total = quadras.length * porQuadra;
      const prontos = Math.round(total * Math.max(0, Math.min(100, num(pctObra))) / 100);
      let s = '<svg class="cob-lote" viewBox="0 0 350 220" role="img" aria-label="Loteamento ' + pct(pctObra) + ' medido">';
      s += '<rect x="0" y="0" width="350" height="220" rx="12" fill="#e7efe9"/>';
      // ruas
      s += '<g fill="#cfd6dc"><rect x="0" y="100" width="350" height="16"/><rect x="110" y="0" width="16" height="220"/><rect x="220" y="0" width="16" height="220"/></g>';
      s += '<g stroke="#fff" stroke-width="1.5" stroke-dasharray="6 6"><line x1="0" y1="108" x2="350" y2="108"/><line x1="118" y1="0" x2="118" y2="220"/><line x1="228" y1="0" x2="228" y2="220"/></g>';
      let n = 0;
      quadras.forEach(function(q) {
        for (let r = 0; r < 2; r++) {
          for (let c = 0; c < 6; c++) {
            const pronto = n < prontos;
            const x = q[0] + c * 15, y = q[1] + r * 36;
            s += '<rect class="cob-lt' + (pronto ? " ok" : "") + '" style="animation-delay:' + (n * 0.012).toFixed(3) + 's" x="' + x + '" y="' + y + '" width="13" height="33" rx="2" fill="' + (pronto ? "#105436" : "#fff") + '" stroke="' + (pronto ? "#0b3d27" : "#b8c4bd") + '" stroke-width="1"/>';
            n++;
          }
        }
      });
      // praça/sistema de lazer
      s += '<circle cx="300" cy="200" r="0" fill="none"/>';
      s += "</svg>";
      return s;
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

    // Etapas da infraestrutura do loteamento: o primeiro grupo do IDD com cada nome (comprometido acumulado ÷ orçado).
    ETAPAS: [
      ["TERRAPLENAGEM", "Terraplenagem", "mountain"], ["DEMARCA", "Demarcação dos lotes", "map-pin"],
      ["GALERIA PLUVIAL", "Drenagem (galeria pluvial)", "cloud-rain"], ["REDE DE ESGOTO", "Rede de esgoto", "waves"],
      ["REDE DE ÁGUA", "Rede de água", "droplets"], ["GUIAS E SARJETAS", "Guias e sarjetas", "minus"],
      ["SISTEMA VIÁRIO", "Pavimentação e sistema viário", "route"], ["REDE ELÉTRICA", "Rede elétrica e iluminação", "zap"],
      ["AMBIENTAL", "Ambiental e paisagismo", "trees"], ["INFRAESTRUTURA COMPLEMENTAR", "Lazer e complementares", "tent-tree"]
    ],
    etapas: function() {
      const i = this.indiceMes();
      const itens = [];
      (this.dados().unidades || []).forEach(function(u) { (u.itens || []).forEach(function(it) { if (it.grupo) itens.push(it); }); });
      return this.ETAPAS.map(function(e) {
        const it = itens.find(function(x) { return String(x.desc || "").toUpperCase().indexOf(e[0]) === 0; });
        if (!it || !(num(it.total) > 0)) return null;
        const c = somaAte(it.c, i);
        return { nome: e[1], icone: e[2], orcado: num(it.total), comprometido: c, pct: c / num(it.total) * 100 };
      }).filter(Boolean);
    },

    htmlResumo: function() {
      const d = this.dados();
      const i = this.indiceMes();
      const mes = this.nomeMes();
      const total = (d.idt.linhas || []).find((l) => l.unidade === "Obra") || {};
      const orc = num(total.orcado);
      const refData = dataBr(d.idt && d.idt.referencia);
      const ref = refData === "—" ? "—" : (["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][Number(refData.slice(3, 5)) - 1] + "/" + refData.slice(8));
      const per = this.periodo();
      const medido = num(total.medidoPct);
      const semTend = total.tendencia == null;
      const saldo = orc - num(total.tendencia);
      const frase = "A obra está com " + pct(medido, 1) + " medido"
        + (per ? " e " + pct(per.decorrido, 0) + " do prazo corrido" : "")
        + (semTend ? "." : ". A tendência fecha " + brl(Math.abs(saldo)) + (saldo >= 0 ? " abaixo" : " acima") + " do orçado.");
      const big = function(rot, val, sub, cls) {
        return '<div class="cob-big' + (cls ? " " + cls : "") + '"><span>' + rot + "</span><strong>" + val + "</strong>" + (sub ? "<small>" + sub + "</small>" : "") + "</div>";
      };
      const etapas = this.etapas().map(function(e) {
        const p = Math.min(100, e.pct);
        const cls = e.pct >= 99.5 ? "ok" : (e.pct >= 50 ? "meio" : "inicio");
        return '<div class="cob-etapa ' + cls + '"><i data-lucide="' + e.icone + '"></i><div class="cob-etapa-txt"><div class="cob-etapa-top"><b>' + esc(e.nome) + "</b><span>" + pct(e.pct, 0) + "</span></div>"
          + '<div class="cob-etapa-barra"><div style="width:' + p.toFixed(1) + '%"></div></div>'
          + "<small>" + brl(e.comprometido) + " de " + brl(e.orcado) + "</small></div></div>";
      }).join("");
      // Tabelas (detalhe, recolhido)
      const raizes = (d.unidades || []).map((u) => {
        const item = (u.itens || [])[0];
        return { unidade: u.id, nome: u.nome, linha: item ? this.linhaIdd(item, i) : null };
      }).filter((x) => x.linha);
      let pMes = 0, cMes = 0, pAc = 0, cAc = 0;
      raizes.forEach((x) => { pMes += x.linha.pMes; cMes += x.linha.cMes; pAc += x.linha.pAc; cAc += x.linha.cAc; });
      const iddAc = indice(pAc, cAc);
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
      return ''
        + '<div class="cob-hero">'
        + '<div class="cob-hero-obra">' + this.loteSvg(medido)
        + '<div class="cob-hero-num"><strong>' + pct(medido, 1) + "</strong><span>da obra medida até " + esc(ref) + "</span></div></div>"
        + '<div class="cob-hero-info">'
        + '<h2 class="cob-hero-tit">' + esc(d.obra) + " · " + esc(d.nome) + "</h2>"
        + '<p class="cob-frase">' + esc(frase) + "</p>"
        + (per ? '<div class="cob-tempo"><div class="cob-tempo-rot"><span>' + per.ini.toLocaleDateString("pt-BR") + "</span><span>" + per.fim.toLocaleDateString("pt-BR") + "</span></div>"
          + '<div class="cob-tempo-barra"><div class="cob-tempo-prazo" style="width:' + per.decorrido.toFixed(1) + '%"></div><div class="cob-tempo-fisico" style="width:' + Math.min(100, medido).toFixed(1) + '%"></div></div>'
          + '<div class="cob-tempo-leg"><span><i class="l1"></i>Prazo corrido ' + pct(per.decorrido, 0) + '</span><span><i class="l2"></i>Medido ' + pct(medido, 1) + "</span></div></div>" : "")
        + '<div class="cob-bigs">'
        + big("Orçado", brl(orc), "")
        + (semTend ? big("Tendência", "—", "só no relatório (sem API)")
          : big("Tendência", brl(total.tendencia), (saldo >= 0 ? "economia de " : "estouro de ") + brl(Math.abs(saldo)), saldo >= 0 ? "bom" : "ruim"))
        + big("Verba disponível", brl(total.verba), "orçado menos o já contratado")
        + "</div></div></div>"
        + '<section class="cob-card"><h3 class="cob-sec">Etapas da infraestrutura <small>contratado até ' + esc(mes) + " ÷ orçado</small></h3>"
        + '<div class="cob-etapas">' + etapas + "</div></section>"
        + '<section class="cob-card"><h3 class="cob-sec">Gasto acumulado: planejado x contratado</h3><div class="cob-canvas"><canvas id="' + (this.canvasId || "cob-graf-desemb") + '"></canvas></div></section>'
        + (this.semRao ? "" : '<div id="cob-rao-box"></div>')
        + '<details class="cob-detalhes"><summary>Ver detalhes (IDT e IDD por unidade)</summary>'
        + '<section class="cob-sub"><h3 class="cob-sec">Custo e tendência · IDT até ' + esc(refData) + "</h3>"
        + '<p class="cob-nota cob-nota-p">Tendência é o realizado acumulado mais o custo reprogramado. Verba disponível é o orçado menos o comprometido. O desvio é o valor medido menos o realizado.</p>'
        + '<div class="cob-table-wrap"><table class="cob-table"><thead><tr><th>Unidade</th><th>Nome</th><th class="cob-num">% medido</th><th class="cob-num">Orçado</th><th class="cob-num">Valor medido</th><th class="cob-num">Realizado</th><th class="cob-num">Desvio</th><th class="cob-num">Comprometido</th><th class="cob-num">Verba</th><th class="cob-num">Reprogramado</th><th class="cob-num">Tendência</th></tr></thead><tbody>'
        + idt + "</tbody></table></div></section>"
        + '<section class="cob-sub"><h3 class="cob-sec">Desembolso · IDD em ' + esc(mes) + " · IDD acumulado " + textoIndice(iddAc) + "</h3>"
        + '<p class="cob-nota cob-nota-p">IDD = planejado acumulado ÷ comprometido acumulado, desde janeiro/2023 até o mês. Acima de 1, o comprometido ficou abaixo do planejado.</p>'
        + '<div class="cob-table-wrap"><table class="cob-table"><thead><tr><th>Unidade</th><th>Nome</th><th class="cob-num">Planejado no mês</th><th class="cob-num">Comprometido no mês</th><th class="cob-num">Planejado acum.</th><th class="cob-num">Comprometido acum.</th><th class="cob-num">IDD</th></tr></thead><tbody>'
        + idd
        + "<tr class=\"cob-grupo\"><td></td><td>UC2 + UC4</td><td class=\"cob-num\">" + brl(pMes) + "</td><td class=\"cob-num\">" + brl(cMes) + "</td><td class=\"cob-num\">" + brl(pAc) + "</td><td class=\"cob-num\">" + brl(cAc) + "</td><td class=\"cob-num\"><span class=\"" + (iddAc != null && iddAc < 1 ? "cob-idd is-baixo" : "cob-idd") + "\">" + textoIndice(iddAc) + "</span></td></tr>"
        + "</tbody></table></div></section></details>";
    },

    desenharGraficos: function() {
      (this._charts || []).forEach(function(c) { try { c.destroy(); } catch (e) {} });
      this._charts = [];
      if (this.aba !== "resumo" || typeof Chart === "undefined") return;
      const d = this.dados();
      const el1 = document.getElementById(this.canvasId || "cob-graf-desemb");
      if (!el1) return;
      const rot = (d.meses || []).map(function(m) {
        const p = String(m).split("/");
        return (p[0] || "").slice(0, 3).toLowerCase() + "/" + String(p[1] || "").slice(2);
      });
      const idxMes = this.indiceMes();
      const sTudo = this.seriesDesembolso();
      // Só o trecho com valores (do primeiro mês com planejado/comprometido até o último planejado).
      let i0 = sTudo.p.findIndex(function(v, i) { return v || sTudo.c[i]; });
      // Fim: 2 meses depois de o planejado acumulado chegar a 99,5% do total (sem a cauda reta até o fim da obra).
      const totalP = sTudo.p.reduce(function(t, v) { return t + v; }, 0);
      let i1 = sTudo.p.length - 1, acum = 0;
      for (let k = 0; k < sTudo.p.length; k++) { acum += sTudo.p[k]; if (totalP > 0 && acum >= totalP * 0.995) { i1 = k + 2; break; } }
      if (i0 < 0) i0 = 0;
      i0 = Math.max(0, Math.min(i0, idxMes) - 1);
      i1 = Math.min(sTudo.p.length - 1, Math.max(i1, idxMes) + 1);
      let a = 0, b = 0;
      const ap = [], ac = [];
      for (let k = 0; k <= i1; k++) {
        a += sTudo.p[k]; b += sTudo.c[k];
        if (k >= i0) { ap.push(a); ac.push(k <= idxMes ? b : null); }
      }
      const mi = function(v) { return (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mi"; };
      this._charts.push(new Chart(el1.getContext("2d"), {
        type: "line",
        data: {
          labels: rot.slice(i0, i1 + 1),
          datasets: [
            { label: "Planejado", data: ap, borderColor: "#94a3b8", borderDash: [6, 4], borderWidth: 2, pointRadius: 0, tension: 0.25 },
            { label: "Contratado", data: ac, borderColor: "#105436", backgroundColor: "rgba(16,84,54,.10)", fill: true, borderWidth: 3, pointRadius: 0, tension: 0.25 }
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
          plugins: { legend: { position: "top", align: "end", labels: { boxWidth: 14 } }, tooltip: { callbacks: { label: function(c) { return c.dataset.label + ": " + brl(c.parsed.y); } } } },
          scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 10 } }, y: { ticks: { callback: mi } } }
        }
      }));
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
          alvo.innerHTML = "";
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
          + '<p class="cob-nota cob-nota-p">O RAO traz a obra toda; o IDT desta tela, só as unidades UC2 e UC4. Diferença grande costuma ser escopo, não erro.</p>'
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
