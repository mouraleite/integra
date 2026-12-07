/* Engenharia › Custo obra API-TESTE (07/12/2026).
   O mesmo Resumo do Custo obra, montado pelas APIs do Sienge (sem relatório), para validar o que a API entrega:
   - orçamento: /building-cost-estimations/{obra}/sheets e .../sheets/{unidade}/items  -> orçado por etapa;
   - planejamento: /building-projects/{obra}/sheets/{unidade}/tasks                    -> planejado por mês e % físico;
   - títulos: /bulk-data/v1/outcome (apropriação buildingsCosts da obra)                 -> contratado e realizado por mês;
   - diagnóstico de cada chamada (status, registros, campos) e comparação com o relatório (IDT/IDD) da 13900.
   Nada de token/senha passa por aqui: tudo vai pelo /api/sienge-proxy com o login de quem abre. */
(function () {
  "use strict";
  if (!window.CustoObraApp) { console.warn("[CustoObraAPI] CustoObraApp não carregou"); return; }

  const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const brl = (v) => num(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const lista = (r) => (Array.isArray(r) ? r : (r && (r.results || r.data || r.items || r.content)) || []);
  const pega = (o, chaves) => { for (const k of chaves) { if (o && o[k] != null && o[k] !== "") return o[k]; } return null; };
  const ym = (d) => { const m = String(d || "").match(/^(\d{4})-(\d{2})/); return m ? m[1] + "-" + m[2] : ""; };
  const nomeMes = (k) => MESES[Number(k.slice(5, 7)) - 1] + "/" + k.slice(0, 4);
  const hojeIso = () => new Date().toISOString().slice(0, 10);

  const App = Object.assign(Object.create(window.CustoObraApp), {
    nome: "CustoObraApiApp",
    rootId: "engenharia-custo-obra-api-root",
    canvasId: "coa-graf-desemb",
    semRao: true,
    aba: "resumo",
    obra: "13900",
    _api: null,
    _diag: [],
    _rodando: false,
    _status: "",

    dados() { return this._api || { meses: [], unidades: [], idt: { linhas: [] }, compromissos: [] }; },
    chaveCache() { return "crm_custo_obra_api_" + this.obra; },

    init() {
      if (!this._api) {
        try {
          const c = JSON.parse(localStorage.getItem(this.chaveCache()) || "null");
          if (c && c.api) { this._api = c.api; this._diag = c.diag || []; this._quando = c.quando; this.mes = c.api.mesPadrao; }
        } catch (e) {}
      }
      this.render();
      // Primeira vez (sem nada guardado): já começa a ler do Sienge.
      if (!this._api && !this._rodando && !this._autoFeito) { this._autoFeito = true; this.atualizar(); }
    },

    setObra(v) {
      const o = String(v || "").replace(/\D/g, "");
      if (!o || o === this.obra) return;
      this.obra = o; this._api = null; this._diag = []; this._quando = null; this.mes = ""; this._autoFeito = false;
      this.init();
    },

    /* ---------- chamadas com diagnóstico ---------- */
    async chamar(rotulo, path, tentativas) {
      const t0 = Date.now();
      const d = { rotulo, path, status: "", n: 0, ms: 0, campos: "" };
      this._diag.push(d);
      try {
        const r = await window.siengeFetchWithRetry(path, tentativas || 2);
        const l = lista(r);
        d.status = "ok";
        d.n = Array.isArray(r) || (r && (r.results || r.data)) ? l.length : (r ? 1 : 0);
        const amostra = l[0] || (r && !Array.isArray(r) ? r : null);
        d.campos = amostra && typeof amostra === "object" ? Object.keys(amostra).slice(0, 40).join(", ") : "";
        if (r && r.resultSetMetadata) d.total = r.resultSetMetadata.count;
        d.ms = Date.now() - t0;
        return r;
      } catch (e) {
        d.status = String((e && e.status) || "") || "erro";
        d.erro = String((e && e.message) || e).slice(0, 160);
        d.ms = Date.now() - t0;
        return null;
      }
    },

    async todasPaginas(rotulo, base) {
      const out = [];
      const sep = base.indexOf("?") >= 0 ? "&" : "?";
      for (let off = 0; off < 5000; off += 200) {
        const r = await this.chamar(rotulo + (off ? " (offset " + off + ")" : ""), base + sep + "limit=200&offset=" + off);
        const l = lista(r);
        out.push(...l);
        const tot = r && r.resultSetMetadata && r.resultSetMetadata.count;
        if (!l.length || l.length < 200 || (tot && out.length >= tot)) break;
      }
      return out;
    },

    progresso(txt) {
      this._status = txt;
      const el = document.getElementById("coa-status");
      if (el) el.textContent = txt;
    },

    /* ---------- montagem ---------- */
    async atualizar() {
      if (this._rodando) return;
      if (typeof window.siengeFetchWithRetry !== "function") { alert("A conexão com o Sienge não carregou. Recarregue a página."); return; }
      this._rodando = true; this._diag = []; this._t0 = Date.now();
      this.render();
      this._relogio = setInterval(() => {
        const b = document.getElementById("coa-load-bar"), t = document.getElementById("coa-load-tempo");
        const seg = (Date.now() - this._t0) / 1000;
        if (b) b.style.width = (4 + 88 * (1 - Math.exp(-seg / 40))).toFixed(1) + "%";
        if (t) t.textContent = "Tempo: " + Math.round(seg) + "s";
      }, 500);
      const obra = this.obra;
      try {
        // 1) Obra
        this.progresso("Lendo a obra…");
        const ob = await this.chamar("Obra (empreendimento)", "/enterprises/" + obra);
        // 2) Orçamento
        this.progresso("Lendo o orçamento…");
        const sheetsR = await this.chamar("Orçamento: unidades construtivas", "/building-cost-estimations/" + obra + "/sheets");
        const sheets = lista(sheetsR);
        const unidades = [];
        for (const sh of sheets) {
          const uid = pega(sh, ["buildingUnitId", "id", "sheetId", "costEstimationSheetId"]);
          if (uid == null) continue;
          const nome = pega(sh, ["name", "description", "buildingUnitName", "buildingUnitDescription"]) || ("Unidade " + uid);
          this.progresso("Lendo os itens do orçamento (" + nome + ")…");
          const itens = await this.todasPaginas("Orçamento: itens da unidade " + uid, "/building-cost-estimations/" + obra + "/sheets/" + uid + "/items");
          this.progresso("Lendo o planejamento (" + nome + ")…");
          const tarefas = await this.todasPaginas("Planejamento: tarefas da unidade " + uid, "/building-projects/" + obra + "/sheets/" + uid + "/tasks");
          unidades.push({ uid: String(uid), nome: String(nome), itens, tarefas });
        }
        // 3) Títulos com apropriação na obra (por ano, para não estourar o bulk-data), só da empresa da obra.
        let empresa = ob && pega(ob, ["companyId", "idCompany"]);
        if (!empresa && window.SiengeApiService && SiengeApiService.getCostCenters) {
          try { const cc = (await SiengeApiService.getCostCenters()).find((x) => String(x.id) === obra); empresa = cc && (cc.companyId || cc.idCompany); } catch (e) {}
        }
        const titulos = [];
        const anoIni = 2023, anoFim = new Date().getFullYear() + 1;
        for (let a = anoIni; a <= anoFim; a++) {
          this.progresso("Lendo os títulos da obra (" + a + ")…");
          const r = await this.chamar("Títulos (bulk-data outcome) " + a,
            "/bulk-data/v1/outcome?startDate=" + a + "-01-01&endDate=" + a + "-12-31&selectionType=I&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false"
            + (empresa ? "&companyId=" + encodeURIComponent(empresa) : ""), 3);
          lista(r).forEach((b) => {
            const blds = (b && b.buildingsCosts) || [];
            const daObra = blds.filter((x) => String(pega(x, ["buildingId", "idObra"])) === obra);
            if (daObra.length) titulos.push({ b, blds: daObra });
          });
        }
        const diagT = this._diag.filter((d) => /^Títulos/.test(d.rotulo));
        if (diagT.length) diagT[diagT.length - 1].extra = titulos.length + " título(s) com apropriação na obra " + obra;
        if (titulos[0]) this._diag.push({ rotulo: "Campos do rateio por obra (buildingsCosts)", path: "—", status: "ok", n: titulos.length, campos: Object.keys(titulos[0].blds[0] || {}).join(", ") });
        // 4) Contratos de suprimento da obra (diagnóstico do medido)
        this.progresso("Lendo os contratos da obra…");
        await this.chamar("Contratos de suprimento da obra", "/supply-contracts/all?buildingId=" + obra + "&limit=200");

        this._api = this.montar({ obra, ob, unidades, titulos });
        this.mes = this._api.mesPadrao;
        this._quando = new Date().toISOString();
        try { localStorage.setItem(this.chaveCache(), JSON.stringify({ api: this._api, diag: this._diag, quando: this._quando })); } catch (e) {}
      } catch (e) {
        this._erro = (e && e.message) || String(e);
      } finally {
        clearInterval(this._relogio);
        this._rodando = false;
        this.render();
      }
    },

    // Converte o que veio do Sienge no mesmo formato dos dados do relatório (CustoObraDados).
    montar({ obra, ob, unidades, titulos }) {
      const hoje = hojeIso();
      // Meses: do primeiro mês com dado até o último planejado (mínimo: jan/2023 até hoje).
      const mesesSet = new Set();
      const addMes = (k) => { if (/^\d{4}-\d{2}$/.test(k)) mesesSet.add(k); };
      // Planejado por tarefa, espalhado igualmente entre os meses de início e fim.
      const planejado = {}; // "uid|mes" -> valor
      let fisicoPeso = 0, fisicoSoma = 0;
      const distribuir = (uid, ini, fim, valor) => {
        if (!ini || !(valor > 0)) return;
        const a = ym(ini), b = ym(fim) || a;
        const ks = [];
        let [y, m] = a.split("-").map(Number);
        const [yb, mb] = b.split("-").map(Number);
        for (let guard = 0; guard < 240 && (y < yb || (y === yb && m <= mb)); guard++) { ks.push(y + "-" + String(m).padStart(2, "0")); m++; if (m > 12) { m = 1; y++; } }
        if (!ks.length) ks.push(a);
        ks.forEach((k) => { addMes(k); planejado[uid + "|" + k] = (planejado[uid + "|" + k] || 0) + valor / ks.length; });
      };
      unidades.forEach((u) => {
        u.tarefas.forEach((t) => {
          const custo = num(pega(t, ["totalCost", "cost", "plannedCost", "value", "totalValue", "price", "budgetValue"]));
          const ini = pega(t, ["plannedStartDate", "startDate", "baselineStartDate", "start"]);
          const fim = pega(t, ["plannedEndDate", "endDate", "baselineEndDate", "end", "finishDate"]);
          // Só folhas (tarefas sem filhas), para não somar o mesmo custo duas vezes.
          const temFilhas = t && (t.children && t.children.length || t.hasChildren === true || t.summary === true);
          if (!temFilhas) distribuir(u.uid, ini, fim, custo);
          const pct = num(pega(t, ["percentageCompleted", "percentComplete", "completedPercentage", "progress", "physicalProgress", "percentage"]));
          if (!temFilhas && custo > 0) { fisicoPeso += custo; fisicoSoma += custo * Math.min(100, pct); }
        });
      });
      // Contratado (emissão) e realizado (pagamento) por mês, com o rateio da obra.
      const contratado = {}, realizado = {}, porItem = {};
      let totContratado = 0, totRealizado = 0;
      titulos.forEach(({ b, blds }) => {
        const valor = num(b.originalAmount);
        blds.forEach((x) => {
          const rate = num(pega(x, ["rate", "percentage", "buildingRate", "percentual"]) || 100) / 100;
          const v = valor * (rate || 1);
          const uid = String(pega(x, ["buildingUnitId", "unitId"]) || "");
          const kE = ym(b.issueDate || b.dueDate);
          if (kE) { addMes(kE); contratado[uid + "|" + kE] = (contratado[uid + "|" + kE] || 0) + v; contratado["*|" + kE] = (contratado["*|" + kE] || 0) + v; }
          totContratado += v;
          const pago = (b.payments || []).find((p) => p && (p.paymentDate || p.date));
          const kP = pago ? ym(pago.paymentDate || pago.date) : "";
          if (kP && kP <= ym(hoje)) { realizado[kP] = (realizado[kP] || 0) + v; totRealizado += v; }
          const item = String(pega(x, ["costEstimationSheetId", "costEstimationSheetItemId", "sheetItemId", "wbsCode"]) || "");
          if (item) porItem[uid + "|" + item] = (porItem[uid + "|" + item] || 0) + v;
        });
      });
      const ini = "2023-01";
      const meses = [...mesesSet].filter((k) => k >= ini).sort();
      if (!meses.length) meses.push(ym(hoje));
      // completa os buracos
      const todos = [];
      let [y, m] = meses[0].split("-").map(Number);
      const ult = meses[meses.length - 1];
      while ((y + "-" + String(m).padStart(2, "0")) <= ult && todos.length < 240) { todos.push(y + "-" + String(m).padStart(2, "0")); m++; if (m > 12) { m = 1; y++; } }
      const mesRef = ym(hoje);
      const idxRef = Math.max(0, todos.indexOf(mesRef) >= 0 ? todos.indexOf(mesRef) : todos.length - 1);

      // Itens do orçamento -> formato do IDD (grupos com total e p/c por mês). O grupo-raiz de cada unidade soma tudo.
      let orcadoObra = 0;
      const unidadesOut = unidades.map((u) => {
        const its = u.itens.map((it) => ({
          code: String(pega(it, ["wbsCode", "code", "itemCode", "id"]) || ""),
          desc: String(pega(it, ["description", "name", "serviceDescription", "resourceDescription"]) || ""),
          total: num(pega(it, ["totalPrice", "total", "totalValue", "price", "value", "amount"])) || (num(it.quantity) * num(pega(it, ["unitPrice", "unitaryPrice"])))
        }));
        // Total do grupo: se não vier, soma dos descendentes pelo código (1.2 -> 1.2.x).
        const ehPai = (a, b) => b.code !== a.code && b.code.indexOf(a.code + ".") === 0;
        its.forEach((a) => {
          a.filhos = its.filter((b) => a.code && ehPai(a, b));
          a.grupo = a.filhos.length > 0;
        });
        its.forEach((a) => { if (a.grupo && !(a.total > 0)) a.total = a.filhos.filter((f) => !f.grupo).reduce((t, f) => t + f.total, 0); });
        const folhas = its.filter((a) => !a.grupo);
        const totalU = folhas.reduce((t, a) => t + a.total, 0);
        orcadoObra += totalU;
        const p = todos.map((k) => num(planejado[u.uid + "|" + k]));
        const c = todos.map((k) => num(contratado[u.uid + "|" + k]));
        const raiz = { id: "0", desc: u.nome, grupo: true, total: totalU, p, c };
        const grupos = its.filter((a) => a.grupo).map((a) => {
          const contr = [a.code].concat(a.filhos.map((f) => f.code)).reduce((t, cd) => t + num(porItem[u.uid + "|" + cd]), 0);
          const cc = todos.map(() => 0); cc[idxRef] = contr; // por etapa só o acumulado (sem mês) quando vier pelo item
          return { id: a.code, desc: a.desc, grupo: true, total: a.total, p: todos.map(() => 0), c: cc };
        });
        return { id: u.uid, nome: u.uid + " - " + u.nome, itens: [raiz].concat(grupos) };
      });
      // Se os títulos vieram sem unidade construtiva, o contratado fica na primeira unidade (só para o total).
      const somaUnid = unidadesOut.reduce((t, u) => t + u.itens[0].c.reduce((a, b) => a + b, 0), 0);
      if (!(somaUnid > 0) && unidadesOut[0]) unidadesOut[0].itens[0].c = todos.map((k) => num(contratado["*|" + k]));
      if (!unidadesOut.length) unidadesOut.push({ id: "OBRA", nome: "Obra", itens: [{ id: "0", desc: "Obra", grupo: true, total: 0, p: todos.map(() => 0), c: todos.map((k) => num(contratado["*|" + k])) }] });

      const medidoPct = fisicoPeso > 0 ? fisicoSoma / fisicoPeso : 0;
      const nomeObra = (ob && pega(ob, ["name", "description", "commercialName"])) || ("Obra " + obra);
      const pIni = pega(ob || {}, ["startDate", "constructionStartDate"]);
      const pFim = pega(ob || {}, ["endDate", "deliveryDate", "constructionEndDate", "expectedEndDate"]);
      const br = (d) => { const mm = String(d || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return mm ? mm[3] + "/" + mm[2] + "/" + mm[1] : ""; };
      const periodoObra = pIni && pFim ? br(pIni) + " até " + br(pFim)
        : (todos.length ? "01/" + todos[0].slice(5) + "/" + todos[0].slice(0, 4) + " até 28/" + todos[todos.length - 1].slice(5) + "/" + todos[todos.length - 1].slice(0, 4) : "");
      const linhaObra = {
        unidade: "Obra", nome: "Total da obra", medidoPct,
        orcado: orcadoObra, valorMedido: orcadoObra * medidoPct / 100, realizado: totRealizado,
        desvio: null, comprometido: totContratado, verba: orcadoObra - totContratado,
        reprogramado: null, tendencia: null
      };
      return {
        obra, nome: String(nomeObra).replace(/^\d{5}\s*-\s*/, ""), periodoObra,
        meses: todos.map(nomeMes), mesPadrao: nomeMes(todos[idxRef]),
        idt: { referencia: hoje, linhas: [linhaObra] },
        unidades: unidadesOut, compromissos: []
      };
    },

    /* ---------- tela ---------- */
    render() {
      const root = document.getElementById(this.rootId);
      if (!root) return;
      const quando = this._quando ? new Date(this._quando).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
      const topo = '<div class="coa-topo"><div><b>Tela de teste</b> · números montados pelas APIs do Sienge, sem relatório'
        + (quando ? " · lidos em " + esc(quando) : "") + '.</div>'
        + '<label class="coa-obra">Obra <input class="form-control" value="' + esc(this.obra) + '" onchange="CustoObraApiApp.setObra(this.value)" ' + (this._rodando ? "disabled" : "") + "></label>"
        + '<button class="btn btn-primary" onclick="CustoObraApiApp.atualizar()" ' + (this._rodando ? "disabled" : "") + '><i data-lucide="refresh-cw"></i> Atualizar do Sienge</button></div>';
      let corpo = "";
      if (this._rodando) {
        corpo = '<div class="ml-load coa-load"><div class="loading-spinner" aria-hidden="true"></div>'
          + '<span class="loading-status-text" id="coa-status">' + esc(this._status || "Conectando ao Sienge…") + "</span>"
          + '<div class="ml-load-track"><div class="loading-progress-bar" id="coa-load-bar" style="width:4%"></div></div>'
          + '<span class="loading-time-text" id="coa-load-tempo">Tempo: 0s</span></div>';
      } else if (!this._api) {
        corpo = '<div class="coa-vazio">Clique em <b>Atualizar do Sienge</b> para montar o painel da obra ' + esc(this.obra) + " pelas APIs.</div>";
      } else {
        corpo = this.htmlResumo() + this.htmlComparacao();
      }
      root.innerHTML = '<div class="cob-page">' + topo + (this._erro ? '<p class="coa-erro">' + esc(this._erro) + "</p>" : "") + corpo + this.htmlDiagnostico() + "</div>";
      try { if (window.lucide) window.lucide.createIcons(); } catch (e) {}
      if (this._api && !this._rodando) this.desenharGraficos();
    },

    // API x relatório (dados fixos do IDT/IDD da 13900).
    htmlComparacao() {
      const rel = window.CustoObraDados;
      if (!rel || String(rel.obra) !== String(this.obra) || !this._api) return "";
      const relObra = (rel.idt.linhas || []).find((l) => l.unidade === "Obra") || {};
      const api = this._api.idt.linhas[0] || {};
      const relEtapas = window.CustoObraApp.etapas.call(window.CustoObraApp);
      const apiEtapas = this.etapas();
      const linha = (rot, a, r, fmt) => {
        const f = fmt || brl;
        if (a == null || (typeof a === "number" && !Number.isFinite(a))) return "<tr><td>" + rot + '</td><td class="cob-num coa-sem">sem API</td><td class="cob-num">' + f(r) + '</td><td class="cob-num">—</td></tr>';
        const dif = num(a) - num(r);
        const ruim = num(r) ? Math.abs(dif / num(r)) > 0.02 : Math.abs(dif) > 0.5;
        return "<tr><td>" + rot + '</td><td class="cob-num">' + f(a) + '</td><td class="cob-num">' + f(r) + '</td><td class="cob-num' + (ruim ? " coa-dif" : " coa-ok") + '">' + (fmt ? (dif >= 0 ? "+" : "") + dif.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : brl(dif)) + "</td></tr>";
      };
      const pctF = (v) => num(v).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";
      let corpo = linha("Orçado", api.orcado, relObra.orcado)
        + linha("% medido (físico)", api.medidoPct, relObra.medidoPct, pctF)
        + linha("Contratado/comprometido", api.comprometido, relObra.comprometido)
        + linha("Realizado (pago)", api.realizado, relObra.realizado)
        + linha("Tendência", api.tendencia, relObra.tendencia);
      relEtapas.forEach((e) => {
        const a = apiEtapas.find((x) => x.nome === e.nome);
        corpo += linha("Orçado · " + e.nome, a ? a.orcado : null, e.orcado);
      });
      return '<section class="cob-card"><h3 class="cob-sec">API x relatório <small>diferença acima de 2% em laranja</small></h3>'
        + '<div class="cob-table-wrap"><table class="cob-table"><thead><tr><th></th><th class="cob-num">API do Sienge</th><th class="cob-num">Relatório (IDT/IDD)</th><th class="cob-num">Diferença</th></tr></thead><tbody>'
        + corpo + "</tbody></table></div></section>";
    },

    htmlDiagnostico() {
      if (!this._diag.length) return "";
      const st = (d) => d.status === "ok" ? '<span class="coa-tag ok">ok</span>'
        : (/^40[13]$/.test(d.status) ? '<span class="coa-tag sem">' + esc(d.status) + " sem permissão</span>"
          : '<span class="coa-tag erro">' + esc(d.status || "erro") + "</span>");
      return '<details class="cob-detalhes coa-diag"' + (this._api ? "" : " open") + "><summary>Diagnóstico das APIs (" + this._diag.length + " chamadas)</summary>"
        + '<div class="cob-table-wrap"><table class="cob-table"><thead><tr><th>Chamada</th><th>Status</th><th class="cob-num">Registros</th><th class="cob-num">Tempo</th><th>Campos do primeiro registro / erro</th></tr></thead><tbody>'
        + this._diag.map((d) => "<tr><td><b>" + esc(d.rotulo) + '</b><br><small class="coa-path">' + esc(d.path) + "</small></td><td>" + st(d) + '</td><td class="cob-num">' + d.n + (d.total != null ? " de " + d.total : "") + (d.extra ? "<br><small>" + esc(d.extra) + "</small>" : "") + '</td><td class="cob-num">' + (d.ms ? (d.ms / 1000).toFixed(1) + "s" : "") + '</td><td class="coa-campos">' + esc(d.erro || d.campos || "") + "</td></tr>").join("")
        + "</tbody></table></div></details>";
    }
  });

  window.CustoObraApiApp = App;
  document.addEventListener("tabChanged", (e) => { if (e && e.detail === "engenharia-custo-obra-api") App.init(); });
})();
