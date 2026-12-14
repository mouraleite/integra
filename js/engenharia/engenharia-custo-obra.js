/* Engenharia › Custo da obra (07/12/2026: RAO + Custo obra numa tela só).
   Tela 1 (Obras): escolhe a obra e sobe os arquivos — RAO (lido por RaoObraApp, engenharia-rao.js) e relatórios do Sienge
   (IDD, IDT, títulos/caução: guardados em engenharia_sienge_relatorio; a leitura automática entra quando houver modelo).
   Tela 2 (Obra): abas Resumo, Mês a mês, Desembolso e Caução.
   Dados do Sienge já lidos à mão: só a 13900 (engenharia-custo-obra-dados.js — IDD out/2026, IDT set/2026, caução out-dez/2026). */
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

  const TABELA_SIENGE = "engenharia_sienge_relatorio";
  const TIPOS_SIENGE = [
    { id: "idd", nome: "IDD · desembolso" },
    { id: "idt", nome: "IDT · tendência" },
    { id: "titulos", nome: "Títulos a pagar · caução" }
  ];
  const MESES_ABR = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  function rotMes(k) {
    const m = String(k || "").match(/^(\d{4})-(\d{2})/);
    return m ? MESES_ABR[Number(m[2]) - 1] + "/" + m[1].slice(2) : String(k || "");
  }
  function R() { return window.RaoObraApp; }

  const App = {
    tela: "obras",
    obraSel: "",
    buscaObra: "",
    empSel: [], empAberto: false, empBusca: "",
    sienge: { registros: [], carregado: false, erro: "" },
    siengeModal: null,
    aba: "resumo",
    unidade: "UC2",
    mes: "",
    doc: "todos",
    cc: "todos",
    busca: { idd: "", ppc: "" },
    abertos: {}, // 14/12/2026: grupos abertos no IDD por unidade ("UC4|12": true); o 1º nível já vem aberto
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
      const rao = R();
      if (rao && !rao.state.carregado) rao.carregar();
      if (!this.sienge.carregado) this.carregarSienge();
    },

    podeEditar: function() { return !!(R() && R().podeEditar()); },

    async carregarSienge() {
      try {
        if (!window.sb) await new Promise(function(ok) { window.addEventListener("supabase-pronto", ok, { once: true }); });
        const r = await window.sb.from(TABELA_SIENGE).select("id, obra_cc, obra_nome, empresa_id, ref_mes, tipo, arquivo_nome, arquivo_path, enviado_por, atualizado_em").order("ref_mes", { ascending: false });
        if (r.error) throw r.error;
        this.sienge.registros = r.data || [];
        this.sienge.erro = "";
      } catch (e) {
        this.sienge.erro = "Não consegui ler os relatórios do Sienge: " + ((e && e.message) || e);
      }
      this.sienge.carregado = true;
      this.render();
    },

    // Obra com IDD/IDT/caução já lidos (dados estáticos).
    temEstatico: function(cc) {
      const d = window.CustoObraDados;
      return !!(d && d.meses && String(d.obra) === String(cc));
    },

    // Último relatório do Sienge de cada tipo para a obra.
    siengeDaObra: function(cc) {
      const out = {};
      this.sienge.registros.forEach(function(x) {
        if (String(x.obra_cc) !== String(cc)) return;
        if (!out[x.tipo] || x.ref_mes > out[x.tipo].ref_mes) out[x.tipo] = x;
      });
      return out;
    },

    // Todas as obras: com RAO, com relatório do Sienge ou com dados já lidos.
    listaObras: function(semFiltro) {
      const rao = R();
      const m = new Map();
      const pega = function(cc, nome, emp) {
        cc = String(cc || "");
        if (!cc) return null;
        const o = m.get(cc) || { cc: cc, nome: "", empresa: "" };
        if (!o.nome && nome) o.nome = String(nome).replace(/^\d{5}\s*-\s*/, "");
        if (!o.empresa && emp) o.empresa = String(emp);
        m.set(cc, o);
        return o;
      };
      if (rao) rao.ultimoPorObra().forEach(function(reg, cc) { const o = pega(cc, reg.obra_nome, reg.empresa_id); o.rao = reg; });
      this.sienge.registros.forEach(function(x) { pega(x.obra_cc, x.obra_nome, x.empresa_id); });
      const d = window.CustoObraDados;
      if (d && d.obra) pega(d.obra, d.nome, "");
      const self = this;
      m.forEach(function(o) {
        o.sienge = self.siengeDaObra(o.cc);
        o.estatico = self.temEstatico(o.cc);
        if (o.rao) {
          const reg = o.rao, dd = reg.dados || {};
          const i = (dd.meses || []).indexOf(reg.ref_mes);
          const f = dd.fisico || {};
          o.fisico = i >= 0 && f.real ? f.real[i] : null;
          const e = dd.economico || {};
          o.total = num(e.total && e.total.sienge);
          let real = num(e.anterior && e.anterior.realizado);
          (dd.meses || []).forEach(function(k, j) { if (k <= reg.ref_mes) real += num(e.realizado && e.realizado[j]); });
          o.realizado = real;
        }
      });
      if (semFiltro) return [...m.values()].sort(function(a, b) { return a.cc.localeCompare(b.cc); });
      // filtro de empresas (vários; vazio = todas). Dentro da obra não vale.
      const emps = this.tela === "obra" ? [] : this.empresasFiltro();
      const q = this.buscaObra.trim().toLowerCase();
      return [...m.values()].filter(function(o) {
        if (emps.length && emps.indexOf(String(o.empresa || "")) < 0) return false;
        return !q || (o.cc + " " + o.nome).toLowerCase().indexOf(q) >= 0;
      }).sort(function(a, b) { return a.cc.localeCompare(b.cc); });
    },

    empresas: function() {
      const rao = R();
      const m = new Map();
      (rao ? rao.empresasDisponiveis() : []).forEach(function(e) { m.set(e.id, e.nome); });
      this.sienge.registros.forEach(function(x) { const id = x.empresa_id || ""; if (!m.has(id) && rao) m.set(id, rao.empresaNome(id)); });
      return [...m.entries()].map(function(e) { return { id: e[0], nome: e[1] }; }).sort(function(a, b) { return a.nome.localeCompare(b.nome, "pt-BR"); });
    },

    /** Empresas marcadas no filtro; sem marcação, a empresa única do RaoObraApp (se houver). */
    empresasFiltro: function() {
      if (this.empSel.length) return this.empSel.map(String);
      const rao = R();
      return rao && rao.state.empresa ? [String(rao.state.empresa)] : [];
    },
    setEmpresa: function(v) { this.setEmpresas(v ? [String(v)] : []); },
    /** Vários: rao.state.empresa fica com a empresa só quando há exatamente uma (comportamento antigo). */
    setEmpresas: function(lista) {
      const todos = this.empresas().map(function(e) { return String(e.id); });
      this.empSel = (lista || []).length >= todos.length ? [] : (lista || []).map(String);
      const rao = R();
      if (rao) { rao.state.empresa = this.empSel.length === 1 ? this.empSel[0] : ""; rao.state.obras = []; }
      this.render();
    },
    empFiltroOpts: function() {
      const itens = this.empresas().map(function(e) { return { id: String(e.id), label: e.nome }; });
      return {
        id: "cob-emp-filtro", label: "Empresa", items: itens,
        selectedIds: this.empresasFiltro().length ? this.empresasFiltro() : itens.map(function(i) { return i.id; }),
        open: this.empAberto, query: this.empBusca, emptyMeansAll: true, keepOrder: true
      };
    },
    ligarEmpFiltro: function() {
      if (!window.MlEmpresaFilter || !document.getElementById("cob-emp-filtro")) return;
      const self = this;
      const todos = function() { return self.empresas().map(function(e) { return String(e.id); }); };
      const atuais = function() { const l = self.empresasFiltro(); return l.length ? l.slice() : todos(); };
      MlEmpresaFilter.bind("cob-emp-filtro", {
        toggleOpen: function() { self.empAberto = !self.empAberto; if (!self.empAberto) self.empBusca = ""; self.render(); },
        close: function() { self.empAberto = false; self.empBusca = ""; self.render(); },
        setQuery: function(q) {
          self.empBusca = q || "";
          const list = document.getElementById("cob-emp-filtro-list");
          if (list) list.innerHTML = MlEmpresaFilter.listHtml(self.empFiltroOpts());
        },
        toggleId: function(id, on) {
          const l = atuais().filter(function(x) { return x !== String(id); });
          if (on) l.push(String(id));
          self.setEmpresas(l.length ? l : todos());
        },
        selectAll: function() { self.setEmpresas([]); },
        selectNone: function() { self.setEmpresas([]); }
      });
    },
    setVisao: function(v) { const rao = R(); if (rao) rao.state.visao = v; this.render(); },
    setRef: function(v) { const rao = R(); if (rao) rao.state.ref = v; this.render(); },
    buscarObra: function(v) { this.buscaObra = String(v || ""); this._foco = "obra"; this.render(); },

    abrirObra: function(cc) {
      this.tela = "obra";
      this.obraSel = String(cc);
      this.aba = "resumo";
      const rao = R();
      // Dentro da obra o filtro de empresa não vale (volta ao sair).
      if (rao) { this._empresaAntes = rao.state.empresa; rao.state.empresa = ""; rao.state.obras = [this.obraSel]; rao.state.ref = ""; rao.state.anosAbertos = {}; }
      this.render();
      try { window.scrollTo({ top: 0, behavior: "smooth" }); } catch (e) {}
    },

    voltar: function() {
      this.tela = "obras";
      const rao = R();
      if (rao) { rao.state.obras = []; rao.state.ref = ""; rao.state.empresa = this._empresaAntes || ""; }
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

    // 14/12/2026: níveis do documento. Os dados não trazem o nível; ele sai dos totais: cada grupo soma os itens
    // logo abaixo dele (o grupo fecha quando os filhos completam o total).
    niveisDe: function(itens) {
      // Grupo com total zerado não tem como ser medido: um grupo logo depois de itens vira irmão dele, e os
      // "LOTEAMENTO ..." ficam no mesmo nível do primeiro (dentro da INFRAESTRUTURA COMPLEMENTAR).
      let pilha = [], antItem = false, lot = null;
      const out = [];
      (itens || []).forEach(function(it) {
        const t = num(it.total);
        const topo = function() { return pilha[pilha.length - 1]; };
        // item zerado (ex.: RCP) fica no grupo de cima, mesmo que ele já tenha fechado o total
        if (t > 0.05 || it.grupo) while (pilha.length && !topo().zero && topo().resta <= 0.05) pilha.pop();
        while (pilha.length && t > 0.05 && (topo().zero || t > topo().resta + 0.05)) pilha.pop();
        const ehLot = it.grupo && /^LOTEAMENTO\b/i.test(it.desc || "");
        if (it.grupo && pilha.length && topo().zero) {
          if (ehLot && lot) pilha = lot.slice();
          else if (antItem) pilha.pop();
        }
        if (ehLot) { if (lot && !pilha.length) pilha = lot.slice(); lot = pilha.slice(); }
        out.push({ nivel: pilha.length, pais: pilha.map(function(p) { return p.id; }) });
        if (pilha.length && !topo().zero) topo().resta -= t;
        if (it.grupo) pilha.push({ id: String(it.id), resta: t, zero: t <= 0.05 });
        antItem = !it.grupo;
      });
      return out;
    },
    grupoAberto: function(uid, id, nivel) {
      const k = uid + "|" + id;
      return k in this.abertos ? !!this.abertos[k] : nivel === 0;
    },
    alternarGrupo: function(id) {
      const u = this.unidadeAtual();
      const niv = this.niveisDe(u.itens);
      const i = (u.itens || []).findIndex(function(x) { return String(x.id) === String(id); });
      this.abertos[u.id + "|" + id] = !this.grupoAberto(u.id, String(id), i >= 0 ? niv[i].nivel : 1);
      this.render();
    },
    abrirTodos: function(abrir) {
      const u = this.unidadeAtual(), self = this;
      (u.itens || []).forEach(function(x) { if (x.grupo) self.abertos[u.id + "|" + x.id] = !!abrir; });
      this.render();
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
      const est = this.temEstatico(this.obraSel);
      const self0 = this;
      const tabs = [
        { id: "resumo", label: "Resumo", icon: "layout-dashboard" },
        { id: "mes", label: "Mês a mês", icon: "table" },
        { id: "idd", label: "Desembolso", icon: "wallet" },
        { id: "ppc", label: "Caução", icon: "file-text", count: est ? (this.dados().compromissos || []).filter(function(c) { return c.doc !== "PPC" && c.doc !== "PCT" && (!self0.obraSel || String(c.ccId || "") === String(self0.obraSel)); }).length : null }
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
      const rao = R();
      if (rao && rao.chart) { try { rao.chart.destroy(); } catch (e) {} rao.chart = null; }
      let pc = null;
      if (this.tela === "obra" && this.obraSel) {
        const r = this.htmlObra();
        root.innerHTML = r.html;
        pc = r.pc;
      } else {
        const r = this.htmlObras();
        root.innerHTML = r.html;
        pc = r.pc;
      }
      if (this.tela !== "obra") this.ligarEmpFiltro();
      const foco = this._foco;
      if (foco) {
        const el = document.getElementById(foco === "idd" ? "cob-busca-idd" : (foco === "obra" ? "cob-busca-obra" : "cob-busca-ppc"));
        if (el) {
          el.focus();
          const p = el.value.length;
          if (typeof el.setSelectionRange === "function") el.setSelectionRange(p, p);
        }
      }
      try { if (window.lucide) window.lucide.createIcons({ root: root }); } catch (e) {}
      if (pc && !pc.vazio && rao && document.getElementById("rao-canvas")) rao.desenharGrafico(pc.c);
    },

    /* ---------------- Tela 1: obras ---------------- */
    htmlObras: function() {
      const rao = R();
      const edit = this.podeEditar();
      const st = rao ? rao.state : { empresa: "", visao: "economico" };
      const barra = '<div class="rao-toolbar">'
        + (window.MlEmpresaFilter
          ? '<div class="rao-filtro">' + MlEmpresaFilter.html(this.empFiltroOpts()) + "</div>"
          : '<div class="rao-filtro"><label>Empresa</label><select class="form-control" onchange="CustoObraApp.setEmpresa(this.value)"><option value="">Todas as empresas</option>'
            + this.empresas().map(function(e) { return '<option value="' + esc(e.id) + '"' + (e.id === st.empresa ? " selected" : "") + ">" + esc(e.nome) + "</option>"; }).join("")
            + "</select></div>")
        + '<div class="rao-filtro"><label>Buscar obra</label><input id="cob-busca-obra" class="form-control" placeholder="Código ou nome" value="' + esc(this.buscaObra) + '" oninput="CustoObraApp.buscarObra(this.value)"></div>'
        + '<div class="rao-acoes">'
        + (edit ? '<button class="btn btn-outline" onclick="CustoObraApp.abrirSienge()"><i data-lucide="file-up"></i> Subir relatórios do Sienge</button>'
          + '<button class="btn btn-primary" onclick="RaoObraApp.escolherArquivo()"><i data-lucide="upload"></i> Subir RAO</button>'
          + '<input type="file" id="rao-arquivo" accept=".xlsx,.xlsm,.xls" multiple style="display:none" onchange="RaoObraApp.aoArquivo(this)">' : "")
        + "</div></div>";
      const carregando = (rao && !rao.state.carregado) || !this.sienge.carregado;
      const erros = [rao && rao.state.erro, this.sienge.erro].filter(Boolean);
      const obras = this.listaObras();
      const self = this;
      const selo = function(on, rot, tit) { return '<span class="cob-selo' + (on ? " on" : "") + '" title="' + esc(tit) + '">' + rot + "</span>"; };
      const cards = obras.map(function(o) {
        const s = o.sienge || {};
        const tem = function(t) { return !!s[t] || o.estatico; };
        const rotS = function(t) { return s[t] ? "enviado " + rotMes(s[t].ref_mes) : (o.estatico ? "dados já carregados" : "não enviado"); };
        const pctReal = o.total ? o.realizado / o.total * 100 : null;
        return '<button type="button" class="cob-obra-card" onclick="CustoObraApp.abrirObra(\'' + esc(o.cc) + '\')">'
          + '<div class="cob-obra-top"><b>' + esc(o.cc) + "</b>" + (o.rao ? '<span class="cob-obra-rao">RAO ' + esc(rotMes(o.rao.ref_mes)) + "</span>" : '<span class="cob-obra-rao sem">sem RAO</span>') + "</div>"
          + '<div class="cob-obra-nome">' + esc(o.nome || "Obra " + o.cc) + "</div>"
          + '<div class="cob-obra-emp">' + esc(o.empresa ? (rao ? rao.empresaNome(o.empresa) : o.empresa) : "") + "</div>"
          + (o.rao ? '<div class="cob-obra-num"><span>Realizado</span><strong>R$ ' + (rao ? rao.money(o.realizado) : o.realizado) + "</strong><small>" + (pctReal != null ? pct(pctReal, 1) + " de R$ " + (rao ? rao.money(o.total) : o.total) : "") + "</small></div>"
            + '<div class="cob-obra-barra"><div style="width:' + Math.min(100, num(o.fisico)).toFixed(1) + '%"></div></div><small class="cob-obra-fis">' + (o.fisico != null ? "Avanço físico " + num(o.fisico).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%" : "Avanço físico —") + "</small>"
            : '<div class="cob-obra-num"><small>Suba o RAO para ver previsto x realizado.</small></div>')
          + '<div class="cob-selos">' + selo(tem("idd"), "IDD", "Desembolso: " + rotS("idd")) + selo(tem("idt"), "IDT", "Tendência: " + rotS("idt")) + selo(tem("titulos"), "Caução", "Títulos: " + rotS("titulos")) + "</div>"
          + "</button>";
      }).join("");
      let pc = null, geral = "";
      if (rao && rao.state.carregado && rao.state.registros.length) {
        rao.state.obras = obras.filter(function(o) { return o.rao; }).map(function(o) { return o.cc; });
        if (rao.state.obras.length) {
          pc = rao.pecas();
          if (!pc.vazio) {
            geral = '<div class="cob-geral-cab"><div class="rao-seg">'
              + '<button class="' + (st.visao === "economico" ? "on" : "") + '" onclick="CustoObraApp.setVisao(\'economico\')">Econômico</button>'
              + '<button class="' + (st.visao === "financeiro" ? "on" : "") + '" onclick="CustoObraApp.setVisao(\'financeiro\')">Financeiro</button></div>'
              + '<button class="btn btn-outline" onclick="RaoObraApp.exportar()"><i data-lucide="download"></i> Exportar em Excel</button></div>'
              + pc.porObra;
            pc = { vazio: true };
          }
        }
      }
      const corpo = carregando && !obras.length ? '<div class="rao-vazio">Carregando as obras…</div>'
        : (!obras.length ? '<div class="rao-vazio">Nenhuma obra ' + (this.buscaObra || this.empresasFiltro().length ? "neste filtro" : "com arquivos ainda") + "." + (edit ? " Use <b>Subir RAO</b> ou <b>Subir relatórios do Sienge</b>." : "") + "</div>"
          : '<p class="cob-nota cob-nota-p">Escolha a obra para ver o resumo, o mês a mês, o desembolso e a caução.</p><div class="cob-obras">' + cards + "</div>");
      return {
        html: '<div class="rao-page cob-page">' + barra
          + erros.map(function(e) { return '<div class="rao-vazio rao-erro">' + esc(e) + "</div>"; }).join("")
          + corpo + geral + "</div>",
        pc: pc
      };
    },

    /* ---------------- Tela 2: obra ---------------- */
    htmlObra: function() {
      const rao = R();
      const cc = this.obraSel;
      const o = this.listaObras().find(function(x) { return x.cc === cc; })
        || { cc: cc, nome: "", empresa: "", sienge: this.siengeDaObra(cc), estatico: this.temEstatico(cc) };
      const st = rao ? rao.state : { visao: "economico", ref: "" };
      const regs = rao ? rao.regsDaObra(cc) : [];
      if (rao) rao.state.obras = [cc];
      const est = this.temEstatico(cc);
      let pc = null;
      if (regs.length && rao) pc = rao.pecas(est ? this.apoioIdt() : "");
      const reg = pc && !pc.vazio ? pc.c.regs[0] : null;
      const cab = '<div class="cob-obra-cab">'
        + '<button class="btn btn-outline cob-voltar" onclick="CustoObraApp.voltar()"><i data-lucide="arrow-left"></i> Obras</button>'
        + '<div class="cob-obra-tit"><h2>' + esc(cc) + (o.nome ? " · " + esc(o.nome) : "") + "</h2><small>"
        + esc(o.empresa && rao ? rao.empresaNome(o.empresa) : "")
        + (reg ? (o.empresa ? " · " : "") + "RAO de " + esc(rotMes(reg.ref_mes)) + " (aba " + esc(reg.aba || "") + ")"
          + (reg.arquivo_path ? ' · <button class="rao-link" onclick="RaoObraApp.baixarOriginal(\'' + esc(reg.arquivo_path) + '\')">baixar o RAO</button>' : "") : "")
        + "</small></div>"
        + '<div class="rao-acoes">'
        + (window.TvoEntregue ? window.TvoEntregue.botaoHtml(cc) : "")
        + (regs.length > 1 ? '<div class="rao-filtro"><label>Mês do RAO</label><select class="form-control" onchange="CustoObraApp.setRef(this.value)"><option value="">Mais recente</option>'
          + regs.map(function(r) { return '<option value="' + esc(r.ref_mes) + '"' + (r.ref_mes === st.ref ? " selected" : "") + ">" + esc(rotMes(r.ref_mes)) + "</option>"; }).join("") + "</select></div>" : "")
        + (regs.length ? '<div class="rao-seg">'
          + '<button class="' + (st.visao === "economico" ? "on" : "") + '" onclick="CustoObraApp.setVisao(\'economico\')">Econômico</button>'
          + '<button class="' + (st.visao === "financeiro" ? "on" : "") + '" onclick="CustoObraApp.setVisao(\'financeiro\')">Financeiro</button></div>' : "")
        + "</div></div>";
      const semRao = '<div class="rao-vazio">Esta obra ainda não tem RAO.' + (this.podeEditar() ? " Volte em <b>Obras</b> e use <b>Subir RAO</b>." : "") + "</div>";
      let corpo = "";
      if (this.aba === "mes") {
        corpo = pc && !pc.vazio ? pc.tabela : semRao;
      } else if (this.aba === "idd" || this.aba === "ppc") {
        const tipo = this.aba === "idd" ? "idd" : "titulos";
        if (est) corpo = (this.aba === "idd" ? this.htmlIdd() : this.htmlPpc());
        else corpo = this.avisoSienge(o.sienge && o.sienge[tipo], tipo);
      } else {
        corpo = this.htmlResumo(pc, est);
      }
      const nota = est && (this.aba === "idd" || this.aba === "ppc" || this.aba === "resumo")
        ? '<p class="cob-nota cob-nota-p">IDD de outubro/2026 e IDT de setembro/2026, unidades UC2 e UC4. Período da obra: ' + esc(this.dados().periodoObra) + ".</p>" : "";
      // 13/12/2026: clima dos próximos 15 dias na cidade do empreendimento (js/engenharia/clima-obra.js), no Resumo.
      const clima = this.aba === "resumo" && window.ClimaObra ? '<div class="clo" id="cob-clima"><p class="clo-mu">Buscando a previsão do tempo da cidade da obra…</p></div>' : "";
      if (clima) { setTimeout(function() { window.ClimaObra.carregar("cob-clima", cc, o.nome || ""); }, 0); }
      return { html: '<div class="rao-page cob-page">' + cab + this.abasHtml() + nota + clima + '<div class="cob-corpo">' + corpo + "</div></div>", pc: this.aba === "resumo" ? pc : null };
    },

    avisoSienge: function(x, tipo) {
      const nome = (TIPOS_SIENGE.find(function(t) { return t.id === tipo; }) || {}).nome || tipo;
      if (!x) return '<div class="rao-vazio">Ainda não há relatório ' + esc(nome) + " do Sienge para esta obra." + (this.podeEditar() ? " Volte em <b>Obras</b> e use <b>Subir relatórios do Sienge</b>." : "") + "</div>";
      return '<div class="rao-vazio">Relatório ' + esc(nome) + " de " + esc(rotMes(x.ref_mes)) + " recebido (" + esc(x.arquivo_nome || "arquivo") + ")."
        + (x.arquivo_path ? ' <button class="rao-link" onclick="RaoObraApp.baixarOriginal(\'' + esc(x.arquivo_path) + '\')">baixar</button>' : "")
        + "<br><small>A leitura automática deste relatório entra em breve; por enquanto o arquivo fica guardado aqui.</small></div>";
    },

    // Orçado e tendência do IDT, como apoio no cartão "Valor total" do RAO.
    apoioIdt: function() {
      const d = this.dados();
      const t = ((d.idt && d.idt.linhas) || []).find(function(l) { return l.unidade === "Obra"; });
      if (!t) return "";
      return "IDT " + esc(dataBr(d.idt.referencia)) + " (UC2+UC4): orçado " + brl(t.orcado) + (t.tendencia != null ? " · tendência " + brl(t.tendencia) : "");
    },

    /* ---------------- Relatórios do Sienge (upload) ---------------- */
    abrirSienge: async function() {
      const hoje = new Date();
      const ref = hoje.getFullYear() + "-" + String(hoje.getMonth() + 1).padStart(2, "0");
      this.siengeModal = { obra: this.tela === "obra" ? this.obraSel : "", tipo: "idd", ref: ref, gravando: false, msg: "" };
      this.renderSienge();
      if (R()) { await R().centrosDeCusto(); this.renderSienge(); }
    },
    fecharSienge: function() { this.siengeModal = null; const el = document.getElementById("cob-sienge"); if (el) el.remove(); },
    campoSienge: function(k, v) { if (this.siengeModal) this.siengeModal[k] = v; },
    renderSienge: function() {
      const el0 = document.getElementById("cob-sienge");
      if (el0) el0.remove();
      const m = this.siengeModal;
      if (!m) return;
      const ccs = (R() && R().state.ccs) || [];
      const conhecidas = this.listaObras(!!window.MlSelectUnico).map(function(o) { return '<option value="' + esc(o.cc) + '">' + esc(o.cc + " - " + (o.nome || "")) + "</option>"; }).join("");
      const lista = ccs.filter(function(c) { return /^\d{5}$/.test(String(c.id)); }).slice(0, 800).map(function(c) { return '<option value="' + esc(c.id) + '">' + esc(c.id + " - " + (c.name || "")) + "</option>"; }).join("");
      const ov = document.createElement("div");
      ov.id = "cob-sienge";
      ov.className = "rao-ov";
      ov.innerHTML = '<div class="rao-modal"><div class="rao-modal-h"><b>Subir relatórios do Sienge</b><small>O arquivo fica guardado na obra. A leitura automática de cada relatório entra em breve.</small></div>'
        + '<div class="rao-modal-b cob-sienge-form">'
        + (window.MlSelectUnico
          ? MlSelectUnico.html({ id: "cob-sienge-obra", label: "Obra (centro de custo)", items: this.itensObraSienge(ccs, m.obra), selectedId: m.obra, placeholder: "Ex.: 13900 ou nome da obra" })
          : '<label>Obra (centro de custo)<input class="form-control" list="cob-sienge-ccs" value="' + esc(m.obra) + '" placeholder="Ex.: 13900" onchange="CustoObraApp.campoSienge(\'obra\', this.value.replace(/\\D/g, \'\').slice(0, 5))"><datalist id="cob-sienge-ccs">' + conhecidas + lista + "</datalist></label>")
        + '<label>Relatório<select class="form-control" onchange="CustoObraApp.campoSienge(\'tipo\', this.value)">'
        + TIPOS_SIENGE.map(function(t) { return '<option value="' + t.id + '"' + (t.id === m.tipo ? " selected" : "") + ">" + esc(t.nome) + "</option>"; }).join("") + "</select></label>"
        + '<label>Mês de referência<input type="month" class="form-control" value="' + esc(m.ref) + '" onchange="CustoObraApp.campoSienge(\'ref\', this.value)"></label>'
        + '<label>Arquivo<input type="file" id="cob-sienge-arq" class="form-control" accept=".xlsx,.xlsm,.xls,.csv,.pdf"></label>'
        + (m.msg ? '<p class="' + (m.erro ? "rao-erro" : "rao-mut") + '">' + esc(m.msg) + "</p>" : "")
        + "</div>"
        + '<div class="rao-modal-f"><button class="btn btn-cancel" onclick="CustoObraApp.fecharSienge()"' + (m.gravando ? " disabled" : "") + '>Fechar</button>'
        + '<button class="btn btn-primary" onclick="CustoObraApp.gravarSienge()"' + (m.gravando ? " disabled" : "") + ">" + (m.gravando ? '<span class="btn-spin"></span> Gravando…' : "Gravar") + "</button></div></div>";
      document.body.appendChild(ov);
      const self = this;
      if (window.MlSelectUnico) {
        try { if (window.lucide) window.lucide.createIcons({ root: ov }); } catch (e) {}
        MlSelectUnico.bind("cob-sienge-obra", { onSelect: function(id) { self.campoSienge("obra", String(id || "").replace(/\D/g, "").slice(0, 5)); } });
      }
      ov.addEventListener("click", function(ev) { if (ev.target === ov && !(self.siengeModal && self.siengeModal.gravando)) self.fecharSienge(); });
    },
    /** Obras do modal do Sienge: as já conhecidas na tela + os centros de custo de 5 dígitos (sem repetir). */
    itensObraSienge: function(ccs, atual) {
      const m = new Map();
      this.listaObras(true).forEach(function(o) { if (o.cc) m.set(String(o.cc), o.nome || ""); });
      (ccs || []).forEach(function(c) { const id = String(c.id); if (/^\d{5}$/.test(id) && !m.get(id)) m.set(id, c.name || ""); });
      if (atual && !m.has(String(atual))) m.set(String(atual), "");
      return [...m.entries()].sort(function(a, b) { return a[0].localeCompare(b[0]); }).map(function(e) { return { id: e[0], label: e[1] || "(sem nome)" }; });
    },
    gravarSienge: async function() {
      const m = this.siengeModal;
      if (!m) return;
      const inp = document.getElementById("cob-sienge-arq");
      const arq = inp && inp.files && inp.files[0];
      if (!/^\d{5}$/.test(m.obra || "")) { alert("Informe o código da obra (5 dígitos)."); return; }
      if (!/^\d{4}-\d{2}$/.test(m.ref || "")) { alert("Informe o mês de referência."); return; }
      if (!arq) { alert("Escolha o arquivo do relatório."); return; }
      m.gravando = true; m.msg = ""; m.erro = false;
      this.renderSienge();
      try {
        const rao = R();
        const ccs = rao ? await rao.centrosDeCusto() : [];
        const cc = ccs.find(function(x) { return String(x.id) === m.obra; });
        const ext = (String(arq.name).match(/\.([a-z0-9]+)$/i) || [, "xlsx"])[1].toLowerCase();
        const caminho = "engenharia/sienge/" + m.obra + "/" + m.ref + "/" + m.tipo + "." + ext;
        const fs = window.firebaseStorage, fx = window.firebaseCollections;
        if (!fs || !fx || !fx.ref || !fx.uploadBytes) throw new Error("armazenamento de arquivos indisponível");
        const buf = await arq.arrayBuffer();
        const tipoMime = arq.type || "application/octet-stream";
        await fx.uploadBytes(fx.ref(fs, caminho), new Blob([buf], { type: tipoMime }), { contentType: tipoMime });
        const obraNome = (cc && cc.name) || ((this.listaObras().find(function(o) { return o.cc === m.obra; }) || {}).nome) || m.obra;
        const linha = {
          id: m.obra + "|" + m.ref + "|" + m.tipo, obra_cc: m.obra, obra_nome: obraNome,
          empresa_id: (rao && cc ? rao.empresaDoCc(cc) : "") || null, ref_mes: m.ref, tipo: m.tipo,
          arquivo_nome: arq.name, arquivo_path: caminho, enviado_por: (rao && rao.usuario()) || null
        };
        const r = await window.sb.from(TABELA_SIENGE).upsert(linha, { onConflict: "id" });
        if (r.error) throw r.error;
        m.msg = "Arquivo guardado: " + arq.name + ". Pode enviar outro.";
        if (inp) inp.value = "";
      } catch (e) {
        m.erro = true;
        m.msg = "Não consegui gravar: " + ((e && e.message) || e);
      }
      m.gravando = false;
      this.renderSienge();
      await this.carregarSienge();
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

    // Resumo: cartões, gráfico e conferência do RAO; mapa do lote, prazo, etapas e IDT quando a obra tem os dados do Sienge lidos.
    htmlResumo: function(pc, est) {
      const temRao = !!(pc && !pc.vazio);
      const semRao = '<div class="rao-vazio">Esta obra ainda não tem RAO.' + (this.podeEditar() ? " Volte em <b>Obras</b> e use <b>Subir RAO</b>." : "") + "</div>";
      if (!est) {
        return temRao ? pc.cards + pc.grafico : semRao;
      }
      const d = this.dados();
      const i = this.indiceMes();
      const mes = this.nomeMes();
      const total = (d.idt.linhas || []).find((l) => l.unidade === "Obra") || {};
      const orc = num(total.orcado);
      const refData = dataBr(d.idt && d.idt.referencia);
      const ref = refData === "—" ? "—" : (MESES_ABR[Number(refData.slice(3, 5)) - 1] + "/" + refData.slice(8));
      const per = this.periodo();
      const medido = num(total.medidoPct);
      const semTend = total.tendencia == null;
      const saldo = orc - num(total.tendencia);
      const frase = "A obra está com " + pct(medido, 1) + " medido"
        + (per ? " e " + pct(per.decorrido, 0) + " do prazo corrido" : "")
        + (semTend ? "." : ". A tendência do IDT fecha " + brl(Math.abs(saldo)) + (saldo >= 0 ? " abaixo" : " acima") + " do orçado.");
      const big = function(rot, val, sub, cls) {
        return '<div class="cob-big' + (cls ? " " + cls : "") + '"><span>' + rot + "</span><strong>" + val + "</strong>" + (sub ? "<small>" + sub + "</small>" : "") + "</div>";
      };
      // Com RAO, orçado e tendência já estão no 1º cartão (linha do IDT): aqui fica só a verba.
      const bigs = (temRao ? "" : big("Orçado", brl(orc), "")
          + (semTend ? big("Tendência", "—", "") : big("Tendência", brl(total.tendencia), (saldo >= 0 ? "economia de " : "estouro de ") + brl(Math.abs(saldo)), saldo >= 0 ? "bom" : "ruim")))
        + big("Verba disponível", brl(total.verba), "orçado menos o já contratado");
      const etapas = this.etapas().map(function(e) {
        const p = Math.min(100, e.pct);
        const cls = e.pct >= 99.5 ? "ok" : (e.pct >= 50 ? "meio" : "inicio");
        return '<div class="cob-etapa ' + cls + '"><i data-lucide="' + e.icone + '"></i><div class="cob-etapa-txt"><div class="cob-etapa-top"><b>' + esc(e.nome) + "</b><span>" + pct(e.pct, 0) + "</span></div>"
          + '<div class="cob-etapa-barra"><div style="width:' + p.toFixed(1) + '%"></div></div>'
          + "<small>" + brl(e.comprometido) + " de " + brl(e.orcado) + "</small></div></div>";
      }).join("");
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
        + '<p class="cob-frase">' + esc(frase) + "</p>"
        + (per ? '<div class="cob-tempo"><div class="cob-tempo-rot"><span>' + per.ini.toLocaleDateString("pt-BR") + "</span><span>" + per.fim.toLocaleDateString("pt-BR") + "</span></div>"
          + '<div class="cob-tempo-barra"><div class="cob-tempo-prazo" style="width:' + per.decorrido.toFixed(1) + '%"></div><div class="cob-tempo-fisico" style="width:' + Math.min(100, medido).toFixed(1) + '%"></div></div>'
          + '<div class="cob-tempo-leg"><span><i class="l1"></i>Prazo corrido ' + pct(per.decorrido, 0) + '</span><span><i class="l2"></i>Medido ' + pct(medido, 1) + "</span></div></div>" : "")
        + '<div class="cob-bigs">' + bigs + "</div></div></div>"
        + (temRao ? pc.cards : semRao)
        + '<section class="cob-card"><h3 class="cob-sec">Etapas da infraestrutura <small>contratado até ' + esc(mes) + " ÷ orçado</small></h3>"
        + '<div class="cob-etapas">' + etapas + "</div></section>"
        + (temRao ? pc.grafico + this.htmlConferencia(pc.c.regs[0]) : "")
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

    // RAO x IDT da mesma obra: quadro pequeno com as diferenças (o RAO traz a obra toda; o IDT, só UC2 e UC4).
    htmlConferencia: function(reg) {
      if (!reg) return "";
      const d = this.dados();
      const e = (reg.dados && reg.dados.economico) || {};
      const tot = e.total || {};
      let raoReal = num(e.anterior && e.anterior.realizado);
      ((reg.dados && reg.dados.meses) || []).forEach(function(k, i) { if (k <= reg.ref_mes) raoReal += num(e.realizado && e.realizado[i]); });
      const idtTot = ((d.idt && d.idt.linhas) || []).find(function(l) { return l.unidade === "Obra"; }) || {};
      const linha = function(rot, a, b) {
        const df = num(a) - num(b);
        return "<tr><td>" + rot + '</td><td class="cob-num">' + brl(a) + '</td><td class="cob-num">' + brl(b) + '</td><td class="cob-num ' + (Math.abs(df) < 1 ? "" : "cob-dif") + '">' + brl(df) + "</td></tr>";
      };
      return '<section class="cob-sub cob-rao"><h3 class="cob-sec">RAO x Sienge (IDT) <small>RAO de ' + esc(rotMes(reg.ref_mes)) + ", econômico · o RAO traz a obra toda; o IDT, só UC2 e UC4</small></h3>"
        + '<div class="cob-table-wrap"><table class="cob-table"><thead><tr><th></th><th class="cob-num">RAO</th><th class="cob-num">IDT</th><th class="cob-num">Diferença</th></tr></thead><tbody>'
        + linha("Orçado / Sienge total", tot.sienge, idtTot.orcado)
        + linha("Realizado até o mês do RAO", raoReal, idtTot.realizado)
        + linha("Tendência (realizado + projetado)", num(tot.realizado) + num(tot.projetado), idtTot.tendencia)
        + "</tbody></table></div></section>";
    },

    htmlIdd: function() {
      const self = this;
      const u = this.unidadeAtual();
      const i = this.indiceMes();
      const q = this.busca.idd.trim().toLowerCase();
      const meses = this.dados().meses || [];
      const niv = this.niveisDe(u.itens);
      const ordIdd = this.ordem.idd || {};
      // Em árvore (abre e fecha) na ordem do documento; com busca ou outra ordenação, lista simples.
      const arvore = !q && ordIdd.campo === "id" && (ordIdd.dir || 1) === 1;
      const lista = this.ordenarLista((u.itens || []).map(function(item, k) { return Object.assign(self.linhaIdd(item, i), niv[k]); }).filter(function(item) {
        if (arvore) return item.pais.every(function(p, n) { return self.grupoAberto(u.id, p, n); });
        if (!q) return true;
        return (item.desc || "").toLowerCase().indexOf(q) >= 0;
      }), "idd");
      const linhas = lista.map(function(item) {
        const cls = item.idd != null && item.idd < 1 ? "cob-idd is-baixo" : "cob-idd";
        const aberto = item.grupo && self.grupoAberto(u.id, String(item.id), item.nivel);
        const seta = arvore && item.grupo ? '<span class="cob-seta">' + (aberto ? "▾" : "▸") + "</span>" : (arvore ? '<span class="cob-seta"></span>' : "");
        const recuo = arvore ? ' style="padding-left:' + (8 + item.nivel * 18) + 'px"' : "";
        const clique = arvore && item.grupo ? ' onclick="CustoObraApp.alternarGrupo(\'' + esc(String(item.id)) + '\')"' : "";
        return '<tr class="' + (item.grupo ? "cob-grupo cob-n" + Math.min(item.nivel, 3) + (arvore ? " cob-clicavel" : "") : "") + '"' + clique + "><td>" + item.id + "</td><td" + recuo + ">" + seta + esc(item.desc) + "</td>"
          + '<td class="cob-num">' + brl(item.total) + "</td>"
          + '<td class="cob-num">' + brl(item.pMes) + "</td><td class=\"cob-num\">" + brl(item.cMes) + "</td>"
          + '<td class="cob-num">' + brl(item.pAc) + "</td><td class=\"cob-num\">" + brl(item.cAc) + "</td>"
          + '<td class="cob-num"><span class="' + cls + '">' + textoIndice(item.idd) + "</span></td></tr>";
      }).join("");
      const unidades = (this.dados().unidades || []).map(function(un) {
        const on = un.id === u.id;
        return '<button type="button" class="' + (on ? "on" : "") + '" title="' + esc(un.nome) + '" onclick="CustoObraApp.setUnidade(\'' + un.id + '\')">' + esc(un.id) + " · " + esc(un.nome) + "</button>";
      }).join("");
      const opcoes = meses.map(function(nome) {
        return '<option value="' + esc(nome) + '"' + (nome === self.nomeMes() ? " selected" : "") + ">" + esc(nome) + "</option>";
      }).join("");
      return '<div class="rao-toolbar cob-filtros">'
        + '<div class="rao-filtro"><label>Unidade de custo</label><div class="rao-seg">' + unidades + "</div></div>"
        + '<div class="rao-filtro"><label>Mês</label><select id="cob-mes" class="form-control" onchange="CustoObraApp.setMes(this.value)">' + opcoes + "</select></div>"
        + '<div class="rao-filtro"><label>Buscar item</label><input id="cob-busca-idd" class="form-control" placeholder="Código ou nome do item" value="' + esc(this.busca.idd) + '" oninput="CustoObraApp.filtrar(\'idd\', this.value)"></div>'
        + "</div>"
        + '<p class="cob-nota cob-nota-p">P = planejado, C = comprometido. O acumulado soma de janeiro/2023 até ' + esc(this.nomeMes()) + ". Toque num grupo para abrir ou fechar os itens. "
          + '<button type="button" class="cob-lnk" onclick="CustoObraApp.abrirTodos(true)">Abrir tudo</button> · <button type="button" class="cob-lnk" onclick="CustoObraApp.abrirTodos(false)">Fechar tudo</button></p>'
        + '<div class="cc-scroll cob-scroll"><table class="cc-table cob-cc"><colgroup><col style="width:60px"><col><col style="width:12%"><col style="width:11%"><col style="width:11%"><col style="width:11%"><col style="width:11%"><col style="width:70px"></colgroup><thead><tr>'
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
      // 14/12/2026: só a caução da obra aberta (a planilha do IDD traz outros centros de custo junto).
      const obra = String(this.obraSel || "");
      const daObra = function(c) { return !obra || String(c.ccId || "") === obra; };
      const lista = this.ordenarLista((this.dados().compromissos || []).filter(function(c) {
        if (c.doc === "PPC" || c.doc === "PCT") return false;
        if (!daObra(c)) return false;
        if (!q) return true;
        return (c.credor + " " + c.titulo + " " + c.numero + " " + c.nota).toLowerCase().indexOf(q) >= 0;
      }), "ppc");
      let total = 0;
      const linhas = lista.map(function(c) {
        total += num(c.valor);
        return "<tr><td>" + esc(c.ccId) + "</td><td>" + dataBr(c.vencimento) + "</td><td>" + esc(c.titulo) + " / " + esc(c.parcela) + "</td><td>" + esc(c.credor) + "</td><td>" + esc(c.doc) + " " + esc(c.numero) + "</td><td class=\"cob-num\">" + brl(c.valor) + "</td><td>" + esc(c.nota || "—") + "</td></tr>";
      }).join("");
      return '<div class="rao-toolbar cob-filtros">'
        + '<div class="rao-filtro"><label>Buscar</label><input id="cob-busca-ppc" class="form-control" placeholder="Credor ou título" value="' + esc(this.busca.ppc) + '" oninput="CustoObraApp.filtrar(\'ppc\', this.value)"></div>'
        + '<div class="cob-filtros-tot"><span>Total da caução</span><b>' + brl(total) + "</b></div>"
        + "</div>"
        + '<p class="cob-nota cob-nota-p">Títulos de caução da obra ' + esc(obra) + ', de outubro a dezembro de 2026 (planilha do IDD).</p>'
        + '<div class="cc-scroll cob-scroll"><table class="cc-table cob-cc"><colgroup><col style="width:80px"><col style="width:100px"><col style="width:110px"><col><col style="width:110px"><col style="width:120px"><col style="width:90px"></colgroup><thead><tr>'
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
