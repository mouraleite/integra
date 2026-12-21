/* Orçamento › Acompanhamento por área: abas novas (15/12/2026, plano aprovado pelo Marcelo em 14/12/2026).
   Pedido: menos filtros, para o usuário não errar a combinação. Em cima só o ano e a área; cada assunto numa aba:
   Resumo (sem filtro, no modelo do Custo da obra), Por área, Empresas e obras, Centros e planos, Mês a mês, Forecast
   e Análise livre (a tela de antes, com todos os filtros, só Controladoria e administrador).
   Os números vêm do mesmo cálculo da tela (montar, valPer, desviosResumo), sempre com: FY, Visão Individual, R$ mil,
   realizado até o corte da tela (último mês completo, com o pago dos meses não fechados) e orçado × forecast lado a lado. */
(function () {
  const A = window.OrionAnaliseAreaApp;
  if (!A) return;
  const NOME = "OrionAnaliseAreaApp";
  const ABAS = [["resumo", "Resumo"], ["area", "Por área"], ["centros", "Centros e planos"], ["mes", "Acompanhamento mensal"], ["forecast", "Forecast"], ["relatorio", "Relatório"], ["livre", "Análise livre"]];
  const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
  const ehObra = (nome) => /\bobras?\b/i.test(String(nome || ""));

  Object.assign(A, {
    abaN: "resumo", mesQuebra: "empresa", fcQuebra: "empresa", areaAb: {}, areasSel: [], areasAberto: false, areasBusca: "", prodSel: [], prodAberto: false, prodBusca: "", mesSemPg: false, ordCentros: "desvio", ordTab: {}, fcSel: "", fcComp: "orcado", areaAberta: "", empAbertas: {}, ctAbertos: {},

    /* ---------------- regras da tela nova ---------------- */
    podeLivre() {
      if (this.ehAdmin()) return true;
      const perm = this.deptsPermitidos();
      if (!perm) return true;
      return ((this.cadDep && this.cadDep.departamentos) || []).some((d) => perm.indexOf(String(d.id)) >= 0 && norm(d.nome) === "controladoria");
    },
    /** As abas novas valem sempre com o mesmo jeito de ver (o que a Análise livre mudar volta ao padrão). true = recalcula. */
    fixarPadrao() {
      const recalc = !!((this.diretorias || []).length || this.diretoria || this.versaoA);
      this.per = "fy"; this.meses = []; this.comAnt = false; this.modoA = "orcado"; // a unidade (Mil | Milhões) vale para todas as abas
      this.empresas = []; this.ccs = []; this.cc = ""; this.planos = []; this.grupos = []; this.grupo = "";
      this.soAcima = false; this.so3m = false; this.soNovo = false; this.ordVar = false;
      if (this.visao !== "individual") this.aplicarVisao("individual");
      // a área escolhida na tela de antes vira a seleção das abas; o ano é lido com todas as áreas (15/12/2026)
      if (this.dept && this.dept !== "TODOS") { this.areasSel = [String(this.dept)]; this.dept = "TODOS"; this.calcular(); return true; }
      if (recalc) { this.diretorias = []; this.diretoria = ""; this.versaoA = ""; this.calcular(); }
      return recalc;
    },
    setAbaN(k, alvo) {
      if (!ABAS.some((a) => a[0] === k) || (k === "livre" && !this.podeLivre())) k = "resumo";
      const de = this.abaN;
      this.abaN = k;
      if (k === "area" && alvo != null) this.areaAb = Object.assign({}, this.areaAb, { [String(alvo)]: true });
      if (k !== "livre" && de === "livre" && this.fixarPadrao()) return;
      this.render();
      const r = this.root(); if (r) r.scrollIntoView({ block: "start", behavior: "smooth" });
    },
    comModo(m, fn) { const k = this.modoA; this.modoA = m === "forecast" ? "forecast" : "orcado"; try { return fn(); } finally { this.modoA = k; } },
    comDados(dd, fn) { const k = this.dados; this.dados = dd; try { return fn(); } finally { this.dados = k; } },

    /** Árvores do cálculo da tela nos dois jeitos (Orçado e Forecast), uma vez por leitura. */
    baseAbas() {
      const d = this.dados;
      if (!d) return null;
      if (d._ab && d._ab.antL === d.antL && d._ab.d === d) return d._ab; // um cálculo por leitura (e por recorte de áreas)
      const o = this.comModo("orcado", () => { const a = this.montar(); return { a, D: this.desviosResumo(a) }; });
      const f = this.temForecast() ? this.comModo("forecast", () => { const a = this.montar(); return { a, D: this.desviosResumo(a) }; }) : null;
      const idx = {};
      const anda = (l) => (l || []).forEach((x) => { if (x && x.id != null) idx[x.id] = x; anda(x && x.filhos); });
      if (f) { anda(f.a.empresas); anda(f.a.produtos); anda(f.a.centros); }
      d._ab = this._base = { d, o, f, idxF: idx, antL: d.antL };
      return d._ab;
    },
    /** Números de um nó: orçado do ano, orçado e pago até o corte da tela, variação, fechamento estimado, forecast, saldo. */
    nums(xo, xf) {
      if (!xo) return null;
      const fy = this.comModo("orcado", () => this.valPer(xo, "fy", false)), ytd = this.comModo("orcado", () => this.valPer(xo, "ytd", false)), ytg = this.comModo("orcado", () => this.valPer(xo, "ytg", false));
      const fc = xf ? this.comModo("forecast", () => this.valPer(xf, "fy", false)).n : null;
      const pago = this.dados && this.dados.incompleto ? NaN : (ytd.n || 0); // leitura incompleta (16/12/2026): "–" no realizado, na var. e no %
      return { orcAno: fy.ref || 0, orcAte: ytd.ref || 0, pagoAte: pago, v: pago - (ytd.ref || 0), orcFalta: ytg.ref || 0, fech: pago + (ytg.ref || 0), fc, saldo: (fy.ref || 0) - pago, ant: fy.ant || 0, vAnt: (fy.ref || 0) - (fy.ant || 0) };
    },

    /* ---------------- leitura de todas as áreas (uma vez) ---------------- */
    async carregarAreas() {
      const d = this.dados;
      if (!d || !d.brutos || d.areas || d._areasLendo) return;
      d._areasLendo = true;
      try {
        const R = this.R(), lista = ((this.cadDep && this.cadDep.departamentos) || []).filter((x) => x.ativo !== false);
        const perm = this.deptsPermitidos();
        const ids = (d.depts || perm || lista.map((x) => String(x.id))).map(String);
        const ano = Number(d.ano), corte = Number(d.corte) || 0;
        const RG = this.regrasDivisao(ids);
        const deptDe = this.deptDoRealizado(), memo = new Map();
        const dDo = (a) => { const k = a.dep ? a.dep.id + "|" + a.dep.nome : ""; if (!memo.has(k)) memo.set(k, deptDe(a.dep)); return memo.get(k); };
        let al = [];
        if (corte >= 1 && d.empresas.length && typeof R.buscarRapidoDept === "function") {
          const r = await R.buscarRapidoDept(ano, corte, d.empresas);
          al = r.alocacoes || [];
          if (RG.r26 && ano === 2026) this.pesosRateio(al, RG.r26, dDo, RG.pesos);
        }
        const pg = d.pagoL ? (d.pagoPorDept || (await this.lerRealizadoAno(ano, d.empresas, ids, d.tipo, true)).porDept || {}) : null;
        if (this.dadosOrig() !== d) return;
        const porD = {};
        al.forEach((a) => { const k = dDo(a); (porD[k] = porD[k] || []).push(a); });
        const doDept = (id) => (x) => String(x.c.departamento ? x.c.departamento.id : "") === id;
        const areas = [];
        for (const id of ids) {
          const nfc = [], refL = [];
          const fcs = RG.porLinha(ano) ? d.brutos.fc : d.brutos.fc.filter(doDept(id));
          const refs = RG.porLinha(d.anoRef) ? d.brutos.ref : d.brutos.ref.filter(doDept(id));
          fcs.forEach((x) => nfc.push(...RG.filtra(ano, x.c, x.ls, [id])));
          refs.forEach((x) => refL.push(...RG.filtra(d.anoRef, x.c, x.ls, [id])));
          const dd = Object.assign({}, d, { nfc, refL, real: Object.assign({}, d.real, { alocacoes: porD[id] || [] }), realDept: true, pagoL: pg ? (pg[id] || []) : null, antL: null, fcV: null, areas: null });
          const t = this.comDados(dd, () => ({
            o: this.comModo("orcado", () => this.montar().total),
            f: this.temForecast() ? this.comModo("forecast", () => this.montar().total) : null
          }));
          const cad = lista.find((x) => String(x.id) === id) || {};
          areas.push({ id, nome: cad.nome || ("Departamento " + id), dd, o: t.o, f: t.f, n: this.nums(t.o, t.f) });
          await new Promise((ok) => setTimeout(ok, 0)); // deixa a tela responder entre uma área e outra
          if (this.dadosOrig() !== d) return;
        }
        d.areasTodas = areas;
        d.areas = areas.filter((x) => x.n && (x.n.orcAno || x.n.pagoAte || x.n.fc));
        d.areasRG = RG;
      } catch (e) { d.areasErro = e.message || String(e); }
      d._areasLendo = false;
      if (this.dadosOrig() === d && (this.abaN !== "livre" || (this.areasSel || []).length)) this.render();
    },
    /* ---------- "Comparar com o ano anterior" no ano sem mês pago (pedido do Marcelo, plano aprovado em 15/12/2026) ----------
       Base decidida pelo Marcelo: o ano anterior "real + o último forecast" = pago até o corte daquele ano + a última versão
       do forecast nos meses depois. Entra como antL (o mesmo campo do "Comparar com" da tela de antes): montar() põe ant em
       cada nó e valPer, sem mês fechado, dá a variação orçado − ano anterior (orcXant). */
    podeCmp() { return !!(this.dados && !this.carregando && this.corteTela() === 0 && this.abaN !== "livre"); },
    cmp() { const d = this.dados; return !!(this.comAnt && d && d.antFech && d.antL === d.antFech.total && this.orcXant()); },
    colAnt() { const a = Number(this.ano) - 1, d = this.dados; return d && d.antFech && d.antFech.corte < 12 ? `${a} real+FCST` : `Real ${a}`; },
    setCmpAnt(v) {
      const d = this.dados;
      if (!d) return;
      this.comAnt = !!v; this._base = null; this._nomesPl = null;
      if (!v) { d.antL = null; return this.render(); }
      if (d.antFech) { d.antL = d.antFech.total; return this.render(); }
      this.carregarAntFech();
    },
    /** Chave do que foi lido: ano + departamentos + tipo (o recorte da tela; as empresas são as que cada ano tem). */
    chaveLida(ano, depts, tipo) { return [ano, (depts || []).map(String).sort().join(","), tipo].join("|"); },
    /** "Atualizar" das abas: lê tudo de novo, sem reaproveitar o ano anterior guardado (15/12/2026). */
    atualizarTudo() { this._anosLidos = null; this._antCache = {}; this.calcular(); },
    async carregarAntFech() {
      const d = this.dados;
      if (!d || d._antLendo) return;
      const ano = Number(d.ano) - 1, chave = this.chaveLida(ano, d.depts, d.tipo, d.empresas);
      const pronto = (this._antCache || {})[chave];
      if (pronto) { d.antFech = pronto; d.antL = this.comAnt ? pronto.total : null; d.antReuso = pronto.reuso || "guardado"; this._base = null; this._nomesPl = null; return this.render(); }
      // ano anterior já aberto nesta sessão, com o mesmo recorte: reaproveita o pago, o forecast e o rateio (pedido do Marcelo, 15/12/2026)
      const lidos = this._anosLidos || {}, prev = lidos[chave] || null;
      d._antLendo = true; d.antErro = ""; d._antIni = Date.now(); d._antN = 1; d._antPasso = prev ? "" : `pago de ${ano} por área no Sienge`;
      this.render(); this.relogioAnt();
      try {
        const C = this.C(), R = this.R(), hoje = new Date(), y = hoje.getFullYear();
        const corte = ano < y ? 12 : ano > y ? 0 : hoje.getMonth(); // meses pagos do ano anterior: a mesma regra do corte da tela
        const lista = ((this.cadDep && this.cadDep.departamentos) || []).filter((x) => x.ativo !== false), perm = this.deptsPermitidos();
        const ids = (d.depts || perm || lista.map((x) => String(x.id))).map(String);
        const v = C.versoesForecast(this.cabs.forecasts || [], ano, [d.tipo])[0];
        // 1) pago do ano anterior por departamento
        let pgD;
        if (corte < 1) pgD = {};
        else if (prev && prev.pagoL && prev.pagoL.porDept) pgD = prev.pagoL.porDept;
        else pgD = (await this.lerRealizadoAno(ano, d.empresas, ids, d.tipo, true)).porDept || {};
        if (this.dadosOrig() !== d) return;
        // 2) regras e pesos do rateio das contas comuns (2026: realizado dos meses fechados, como a tela de 2026)
        let RG = null, bruto = [];
        if (corte < 12 && v) {
          if (prev && prev.areasRG) RG = prev.areasRG;
          else {
            d._antN = 2; d._antPasso = "rateio das contas comuns"; this.render();
            RG = this.regrasDivisao(ids);
            const cF = C.corteForecast(this.fechamento || [], ano);
            if (RG.r26 && ano === 2026 && cF >= 1 && typeof R.buscarRapidoDept === "function") {
              const r = await R.buscarRapidoDept(ano, cF, d.empresas), deptDe = this.deptDoRealizado(), memo = new Map();
              const dDo = (a) => { const k = a.dep ? a.dep.id + "|" + a.dep.nome : ""; if (!memo.has(k)) memo.set(k, deptDe(a.dep)); return memo.get(k); };
              this.pesosRateio(r.alocacoes || [], RG.r26, dDo, RG.pesos);
            }
          }
          if (this.dadosOrig() !== d) return;
          // 3) última versão do forecast do ano anterior
          if (prev && prev.brutos && prev.brutos.fc && String(prev.versao || "") === String(v.descricao)) bruto = prev.brutos.fc;
          else {
            const mv = String(v.descricao).match(/(\d+)\s*\+\s*(\d+)/);
            d._antN = 3; d._antPasso = `forecast ${mv ? mv[1] + "+" + mv[2] : v.descricao}`; this.render();
            const doDept = (c) => ids.indexOf(String(c.departamento ? c.departamento.id : "")) >= 0;
            const docs = C.documentosVigentes((this.cabs.forecasts || []).filter(RG.porLinha(ano) ? () => true : doDept), { ano, base: "forecast", versao: v.descricao, tipos: [d.tipo] });
            for (const c of docs.docs) bruto.push({ c, ls: await this.lerLinhas("forecasts", c) });
          }
        }
        if (this.dadosOrig() !== d) return;
        const corta = (ls, de, ate) => (ls || []).map((l) => Object.assign({}, l, { m: (l.m || []).map((x, i) => (i >= de && i < ate ? Number(x) || 0 : 0)) }));
        const fcDe = (id) => {
          if (!RG) return [];
          const out = [];
          bruto.forEach((x) => {
            const dc = String(x.c.departamento ? x.c.departamento.id : "");
            if (id != null && !RG.porLinha(ano) && dc !== id) return;
            out.push(...RG.filtra(ano, x.c, x.ls, id != null ? [id] : ids));
          });
          return corta(out, corte, 12);
        };
        const porDept = {}, pagoTot = [];
        ids.forEach((id) => { const pl = corta(pgD[id], 0, corte); pl.forEach((l) => pagoTot.push(l)); porDept[id] = pl.concat(fcDe(id)); });
        const total = pagoTot.concat(fcDe(null)); // total = soma das áreas (mesmas linhas)
        const m = v ? String(v.descricao).match(/(\d+)\s*\+\s*(\d+)/) : null;
        const reuso = prev ? `${ano} aproveitado da tela já aberta` : "";
        d.antFech = { total, porDept, corte, versao: m ? `${m[1]}+${m[2]}` : (v ? v.descricao : ""), reuso };
        d.antReuso = reuso;
        (this._antCache = this._antCache || {})[chave] = d.antFech;
        d.antL = this.comAnt ? total : null;
      } catch (e) { d.antErro = e.message || String(e); console.error(e); }
      d._antLendo = false; this._base = null; this._nomesPl = null; this.passo = "";
      if (this.dadosOrig() === d) this.render();
    },
    /** Tempo decorrido da leitura do ano anterior: atualiza só o texto da faixa, a cada segundo. */
    relogioAnt() {
      clearInterval(this._antRel);
      this._antRel = setInterval(() => {
        const d = this.dados, el = document.getElementById("oab-ant-t");
        if (!d || !d._antLendo) { clearInterval(this._antRel); return; }
        if (el) el.textContent = this.tempoAnt(d);
      }, 1000);
    },
    tempoAnt(d) { const s = Math.max(0, Math.round((Date.now() - (d._antIni || Date.now())) / 1000)); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; },
    /** Faixa embaixo das abas enquanto o ano anterior é lido (ou se deu erro). */
    faixaAnt() {
      const d = this.dados, a = Number(this.ano) - 1;
      if (!d || !this.comAnt) return "";
      if (d.antErro) return `<div class="oab-fx err"><b>Não consegui ler ${a} para comparar.</b> ${this.esc(d.antErro)} <button type="button" class="oab-btn" onclick="${NOME}.dados.antErro='';${NOME}.carregarAntFech()">Tentar de novo</button></div>`;
      if (!d._antLendo) return "";
      const n = d._antN || 1;
      return `<div class="oab-fx"><div class="oab-fx-l"><b>Lendo ${a} para comparar</b> · passo ${n} de 3: ${this.esc(d._antPasso || "")} · <span id="oab-ant-t">${this.tempoAnt(d)}</span></div>
        <div class="oab-fx-b"><i style="width:${Math.round(((n - 0.5) / 3) * 100)}%"></i></div>
        <div class="oab-mini">Na primeira vez pode levar alguns minutos. Pode usar a tela; os números de ${a} entram sozinhos quando terminar.</div></div>`;
    },
    /** Áreas com o ano anterior (fechamento) em cada uma; inclui as que só existiram no ano anterior. */
    areasN() {
      const d = this.dados;
      if (!this.cmp() || !d.areas) return d.areas;
      if (d._areasCmp && d._areasCmp.f === d.antFech) return d._areasCmp.l;
      const l = (d.areasTodas || d.areas).map((ar) => {
        const la = d.antFech.porDept[ar.id] || [];
        const dd = Object.assign({}, ar.dd, { antL: la, antFech: { total: la, corte: d.antFech.corte } });
        const o = this.comDados(dd, () => this.comModo("orcado", () => this.montar().total));
        return Object.assign({}, ar, { dd, o, f: null, n: this.comDados(dd, () => this.nums(o, null)), _D: null });
      }).filter((x) => Math.abs(this.kR(x.n.orcAno)) >= 0.5 || Math.abs(this.kR(x.n.ant)) >= 0.5);
      d._areasCmp = { f: d.antFech, l };
      return l;
    },
    /** Rodapé dos cartões quando a comparação está ligada: de onde vem o ano anterior. */
    origemAnt() {
      const f = this.dados && this.dados.antFech, a = Number(this.ano) - 1;
      if (!f) return "";
      if (f.corte >= 12) return `realizado de jan a dez/${String(a).slice(2)}`;
      return `realizado até ${MES[f.corte - 1]}/${String(a).slice(2)} + forecast ${f.versao} em ${f.corte === 11 ? "dez" : MES[f.corte] + " a dez"}`;
    },
    /** Planos de uma área (aba Por área, ao clicar), guardado por área. */
    planosArea(ar) {
      if (!ar._D) ar._D = this.comDados(ar.dd, () => this.comModo("orcado", () => this.desviosResumo(this.montar())));
      return ar._D;
    },

    /* ---------- Área com seleção múltipla, sem ler de novo (reunião com o Vitor, 15/12/2026) ----------
       O ano é lido uma vez com todas as áreas permitidas (carregarAreas guarda cada área em d.areas[].dd). Escolher uma
       ou várias áreas junta as linhas dessas áreas num recorte (mesmo formato de this.dados): Todas = o total lido. */
    areasLista() {
      const d = this.dados && this.dados._orig || this.dados; // dentro de um recorte, a lista continua com todas as áreas
      if (!d || !d.areasTodas) return null;
      const k = (n) => Math.abs(this.kR(n || 0)) >= 0.5;
      const ant = d.antFech && d.antFech.porDept;
      return d.areasTodas.filter((ar) => ar.n && (k(ar.n.orcAno) || k(ar.n.pagoAte) || k(ar.n.fc) || (ant && (ant[ar.id] || []).length))).slice().sort((x, y) => x.nome.localeCompare(y.nome, "pt-BR"));
    },
    /** Recorte das abas: as áreas escolhidas e, por cima, os produtos escolhidos (filtro Produto, 21/12/2026). */
    dadosSel() { return this.recorteProd(this.dadosSelAreas()); },
    dadosSelAreas() {
      const d = this.dados && this.dados._orig || this.dados, sel = (this.areasSel || []).map(String);
      if (!d || !d.areasTodas || !sel.length) return d;
      const nenhuma = sel[0] === "__nenhum__";
      const l = nenhuma ? [] : d.areasTodas.filter((ar) => sel.indexOf(ar.id) >= 0);
      if (!nenhuma && !l.length) return d;
      const chave = sel.join(",") + "|" + (d.antL ? "a" : "");
      if (d._sel && d._sel.k === chave && d._sel.antL === d.antL) return d._sel.dd;
      const cat = (f) => [].concat(...l.map(f));
      const base = Object.assign({}, d, { nfc: cat((ar) => ar.dd.nfc), refL: cat((ar) => ar.dd.refL), real: Object.assign({}, d.real, { alocacoes: cat((ar) => ar.dd.real.alocacoes) }), realDept: true, pagoL: d.pagoL ? cat((ar) => ar.dd.pagoL || []) : null, fcV: null, areas: l, areasTodas: l, _ab: null, _sel: null, _areasCmp: null, _orig: d });
      base._recorte = l.map((ar) => String(ar.id)); base._orig = d;
      if (d.antL && d.antFech) { const la = cat((ar) => d.antFech.porDept[ar.id] || []); base.antL = la; base.antFech = Object.assign({}, d.antFech, { total: la }); }
      else if (d.antL && d.antL.porDept) base.antL = cat((ar) => d.antL.porDept[ar.id] || []); // "Comparar com" da Análise livre (16/12/2026)
      else base.antL = null;
      const dd = Object.assign({}, base);
      // versões do forecast do recorte: as linhas das áreas escolhidas em cada versão (lidas uma vez, no total)
      Object.defineProperty(dd, "versoes", { configurable: true, get: () => {
        if (!d.versoes) return undefined;
        if (base._vs && base._vs.src === d.versoes) return base._vs.l;
        const out = d.versoes.map((v, i) => {
          const pa = this.comDados(d, () => this.versaoPorArea(v));
          if (!pa) return v;
          const nfc = [].concat(...pa.filter((x) => sel.indexOf(x.id) >= 0).map((x) => x.dd.nfc));
          const dv = Object.assign({}, base, { nfc, fcV: i === 0 ? null : { versao: v.desc, corte: v.kReal, nfc } });
          const av = this.comDados(dv, () => this.comModo("forecast", () => this.montar()));
          return Object.assign({}, v, { dd: dv, a: av, tot: this.comDados(dv, () => this.comModo("forecast", () => this.valPer(av.total, "fy", false))).n || 0, _pl: null, _areas: null });
        });
        base._vs = { src: d.versoes, l: out };
        return out;
      } });
      d._sel = { k: chave, antL: d.antL, dd };
      return dd;
    },
    /* ---------- filtro Produto (pedido da Vanessa, plano aprovado pelo Marcelo em 21/12/2026) ----------
       Produto = centro de custo do tipo Loteamento ou Incorporação (ehProduto). A lista traz cada centro-produto com valor
       nas áreas escolhidas (orçado, realizado, forecast ou o ano anterior ao comparar); nada é agrupado pelo nome.
       Vale nas abas, menos na Análise livre (que tem o filtro Empreendimento), e só de 2027 em diante: o orçado de 2026
       foi dividido a partir do Corporativo, sem produto. Não lê nada de novo: filtra as linhas já lidas pelo centro. */
    prodOk() { return Number(this.ano) >= 2027; },
    prodAtivo() { return this.prodOk() && this.abaN !== "livre" && (this.prodSel || []).length > 0; },
    prodLista() {
      const s = this.dadosSelAreas();
      if (!s || this.carregando) return null;
      if (s._prodL && s._prodL.antL === s.antL) return s._prodL.l;
      const b = this.comDados(s, () => this.baseAbas());
      if (!b) return null;
      const cmp = this.comAnt && !!s.antL;
      const k = (v) => Math.abs(this.kR(v || 0)) >= 0.5;
      const l = (b.o.a.produtos || []).map((x) => {
        const n = this.comDados(s, () => this.nums(x, b.idxF[x.id]));
        const id = String(x.codigo || String(x.id).split("|")[1] || "");
        return { id, nome: String(x.nome || id), tem: !!n && (k(n.orcAno) || k(n.pagoAte) || k(n.fc) || (cmp && k(n.ant))) };
      }).filter((x) => x.id && x.tem).sort((x, y) => x.nome.localeCompare(y.nome, "pt-BR"));
      s._prodL = { antL: s.antL, l };
      return l;
    },
    nomeProd(id) { const x = (this.prodLista() || []).find((y) => y.id === String(id)); return x ? x.nome : (this.nomeCc(id) || String(id)); },
    /** "Produto: X" / "Produtos: X e Y" / "N produtos" para títulos; "" sem filtro. */
    rotProd(curto) {
      if (!this.prodAtivo()) return "";
      const s = (this.prodSel || []).filter((x) => x !== "__nenhum__");
      if (!s.length) return "Nenhum produto";
      if (s.length === 1) return "Produto: " + this.nomeProd(s[0]);
      if (s.length === 2 && !curto) return `Produtos: ${this.nomeProd(s[0])} e ${this.nomeProd(s[1])}`;
      return `${s.length} produtos`;
    },
    recorteProd(s) {
      if (!s || !this.prodAtivo()) return s;
      const sel = (this.prodSel || []).map(String), K = new Set(sel.filter((x) => x !== "__nenhum__"));
      const chave = sel.join(",") + "|" + (s.antL ? "a" : "");
      if (s._prod && s._prod.k === chave && s._prod.antL === s.antL) return s._prod.dd;
      const okc = (x) => K.has(String(x && x.cc != null ? x.cc : "").replace(/\D/g, ""));
      const fl = (l) => (Array.isArray(l) ? l.filter(okc) : l);
      const porD = (m) => { if (!m) return m; const o = {}; Object.keys(m).forEach((k) => { o[k] = fl(m[k]); }); return o; };
      const filtra = (dd) => Object.assign({}, dd, {
        nfc: fl(dd.nfc), refL: fl(dd.refL), real: Object.assign({}, dd.real, { alocacoes: fl((dd.real || {}).alocacoes || []) }),
        pagoL: fl(dd.pagoL), antL: fl(dd.antL), fcV: dd.fcV ? Object.assign({}, dd.fcV, { nfc: fl(dd.fcV.nfc) }) : dd.fcV,
        antFech: dd.antFech ? Object.assign({}, dd.antFech, { total: fl(dd.antFech.total), porDept: porD(dd.antFech.porDept) }) : dd.antFech,
        _ab: null, _sel: null, _prod: null, _prodL: null, _areasCmp: null, _okCc: okc
      });
      const orig = s._orig || s;
      const base = filtra(s);
      base._orig = orig;
      // áreas do recorte com os números só dos produtos (Por área e quadro Áreas batem com o total)
      const areas = (s.areasTodas || s.areas) ? (s.areasTodas || s.areas).map((ar) => {
        const dd = filtra(ar.dd);
        const t = this.comDados(dd, () => ({ o: this.comModo("orcado", () => this.montar().total), f: this.temForecast() ? this.comModo("forecast", () => this.montar().total) : null }));
        return Object.assign({}, ar, { dd, o: t.o, f: t.f, n: this.nums(t.o, t.f) });
      }) : null;
      if (areas) { base.areasTodas = areas; base.areas = areas.filter((x) => x.n && (x.n.orcAno || x.n.pagoAte || x.n.fc)); }
      const dd = Object.assign({}, base);
      // versões do forecast: as linhas dos produtos em cada versão
      Object.defineProperty(dd, "versoes", { configurable: true, get: () => {
        const vs = s.versoes;
        if (!vs) return undefined;
        if (base._vs && base._vs.src === vs) return base._vs.l;
        const out = vs.map((v) => {
          if (!v.dd) return v;
          const dv = Object.assign(filtra(v.dd), { areas: base.areas, areasTodas: base.areasTodas, _orig: orig });
          const av = this.comDados(dv, () => this.comModo("forecast", () => this.montar()));
          return Object.assign({}, v, { dd: dv, a: av, tot: this.comDados(dv, () => this.comModo("forecast", () => this.valPer(av.total, "fy", false))).n || 0, _pl: null, _areas: null });
        });
        base._vs = { src: vs, l: out };
        return out;
      } });
      s._prod = { k: chave, antL: s.antL, dd };
      return dd;
    },
    htmlProdSel() {
      if (this.abaN === "livre") return "";
      if (!this.prodOk()) return `<span class="oab-mini">Produto</span><span class="oab-fake" title="O orçado de ${this.esc(this.ano)} não é por produto: foi dividido a partir do Corporativo. O filtro Produto vale de 2027 em diante.">Todos os produtos</span>`;
      const l = this.prodLista();
      if (!l || !window.MlEmpresaFilter) return `<span class="oab-mini">Produto</span><span class="oab-fake">Todos os produtos</span>`;
      if (!l.length) return `<span class="oab-mini">Produto</span><span class="oab-fake" title="Nenhum produto com valor nas áreas escolhidas">Sem produtos</span>`;
      const sel = (this.prodSel || []).filter((x) => x !== "__nenhum__");
      const html = window.MlEmpresaFilter.html({ id: NOME + "-prod", label: "Produto", items: l.map((x) => ({ id: x.id, label: x.nome })), keepOrder: true, selectedIds: this.prodSel.length ? this.prodSel : l.map((x) => x.id), open: !!this.prodAberto, query: this.prodBusca || "", emptyMeansAll: true, nouns: { singular: "produto", plural: "produtos", noMatch: "Nenhum produto com esse nome." } });
      const txt = !this.prodSel.length ? "Todos os produtos" : this.prodSel[0] === "__nenhum__" ? "Nenhum produto" : sel.length === 1 ? this.nomeProd(sel[0]) : `${sel.length} produtos`;
      return `<span class="oab-areas oab-prod" title="Filtra as abas pelos centros dos produtos escolhidos (loteamentos e incorporações)">${this.rotuloFiltro(html, txt)}</span>`;
    },
    ligarProdSel() {
      const id = NOME + "-prod";
      if (!window.MlEmpresaFilter || !document.getElementById(id)) return;
      const todos = (this.prodLista() || []).map((x) => x.id);
      const atuais = () => (this.prodSel.length ? this.prodSel.filter((x) => x !== "__nenhum__") : todos.slice());
      const fixa = (l) => { this.prodSel = l.length >= todos.length ? [] : l; this.areaAb = {}; this.render(); };
      window.MlEmpresaFilter.bind(id, {
        toggleOpen: () => { this.prodAberto = !this.prodAberto; this.render(); },
        close: () => { this.prodAberto = false; setTimeout(() => this.render(), 0); },
        setQuery: (q) => { this.prodBusca = q; this.render(); if (this.focarBusca) this.focarBusca(id); },
        toggleId: (x, on) => { const l = atuais().filter((y) => y !== String(x)); if (on) l.push(String(x)); fixa(l.length ? l : ["__nenhum__"]); },
        selectAll: () => fixa(todos.slice()),
        selectNone: () => fixa(["__nenhum__"])
      });
    },
    limparProd() { this.prodSel = []; this.prodBusca = ""; this.render(); },
    faixaProd() {
      if (!this.prodAtivo()) return "";
      const s = (this.prodSel || []).filter((x) => x !== "__nenhum__");
      const nomes = s.length ? s.map((id) => this.esc(this.nomeProd(id))).join(" · ") : "nenhum produto marcado";
      return `<div class="oab-fx"><b>Filtrado por produto:</b> ${nomes}. Os centros gerais da área (TIME, Corporativo…) ficam fora destes números. <a href="#" style="color:#1e3a8a;font-weight:600;margin-left:6px" onclick="${NOME}.limparProd();return false">Limpar filtro</a></div>`;
    },
    /** Janela rápida aberta de fora do desenho (clique): com áreas escolhidas, roda no recorte. */
    noRecorte(fn) {
      const s = this._escopo ? null : this.dadosSel();
      if (!s || s === this.dados) return fn();
      this.abrirEscopo(s, this.modoA, fn);
    },
    /* Análise livre (16/12/2026): o campo Área é o mesmo seletor de várias áreas das abas, e a tela usa o mesmo recorte
       do que já foi lido (não lê de novo ao trocar de área). */
    htmlAreaLivre() { return this.abaN === "livre" ? this.htmlAreasSel() : null; },
    ligarAreaLivre() { if (this.abaN === "livre") this.ligarAreasSel(); },
    /** Nome das áreas escolhidas para os títulos (janela rápida e Análise livre); null = o de antes. */
    nomeAreasTela() { return (this.areasSel || []).length || this.prodAtivo() ? this.nomeAreaRel() : null; },
    htmlAreasSel() {
      const perm = this.deptsPermitidos(), l = this.areasLista();
      const cad = ((this.cadDep && this.cadDep.departamentos) || []).filter((x) => x.ativo !== false && (!perm || perm.indexOf(String(x.id)) >= 0));
      if (cad.length <= 1) return cad[0] ? `<span class="oab-mini">Área</span><b>${this.esc(cad[0].nome)}</b>` : "";
      if (!l || !window.MlEmpresaFilter) return `<span class="oab-mini">Área</span><span class="oab-fake" title="Disponível quando terminar de separar por área">${perm ? "Todas as minhas áreas" : "Todas as áreas"}${this.dados && !this.carregando ? " · separando…" : ""}</span>`;
      const sel = (this.areasSel || []).filter((x) => x !== "__nenhum__");
      const html = window.MlEmpresaFilter.html({ id: NOME + "-areas", label: "Área", items: l.map((x) => ({ id: x.id, label: x.nome })), keepOrder: true, selectedIds: this.areasSel.length ? this.areasSel : l.map((x) => x.id), open: !!this.areasAberto, query: this.areasBusca || "", emptyMeansAll: true, nouns: { singular: "área", plural: "áreas", noMatch: "Nenhuma área com esse nome." } });
      const txt = !this.areasSel.length ? (perm ? "Todas as minhas áreas" : "Todas as áreas") : this.areasSel[0] === "__nenhum__" ? "Nenhuma área" : sel.length === 1 ? ((l.find((x) => x.id === sel[0]) || { nome: sel[0] }).nome) : `${sel.length} áreas`;
      return `<span class="oab-areas">${this.rotuloFiltro(html, txt)}</span>`;
    },
    ligarAreasSel() {
      const id = NOME + "-areas";
      if (!window.MlEmpresaFilter || !document.getElementById(id)) return;
      const todos = (this.areasLista() || []).map((x) => x.id);
      const atuais = () => (this.areasSel.length ? this.areasSel.slice() : todos.slice());
      const fixa = (l) => { this.areasSel = l.length >= todos.length ? [] : l; this.areaAb = {}; this.render(); };
      window.MlEmpresaFilter.bind(id, {
        toggleOpen: () => { this.areasAberto = !this.areasAberto; this.render(); },
        close: () => { this.areasAberto = false; setTimeout(() => this.render(), 0); },
        setQuery: (q) => { this.areasBusca = q; this.render(); if (this.focarBusca) this.focarBusca(id); },
        toggleId: (x, on) => { const l = atuais().filter((y) => y !== "__nenhum__" && y !== String(x)); if (on) l.push(String(x)); fixa(l.length ? l : ["__nenhum__"]); },
        selectAll: () => fixa(todos.slice()),
        selectNone: () => fixa(["__nenhum__"])
      });
    },

    /* ---------------- versões do forecast (uma vez, ao abrir a aba) ---------------- */
    versoesLista() {
      return this.C().versoesForecast(this.cabs.forecasts || [], Number(this.ano), [this.tipo]).map((v) => {
        const m = String(v.descricao).match(/(\d+)\s*\+\s*(\d+)/);
        return { desc: v.descricao, rot: m ? `${m[1]}+${m[2]}` : v.descricao, k: m ? Number(m[1]) : Math.max(0, (Number(v.corte) || 1) - 1) };
      });
    },
    async carregarVersoes() {
      const d = this.dados;
      if (!d || !d.brutos || d.versoes || d._versLendo) return;
      d._versLendo = true;
      try {
        const C = this.C(), ano = Number(d.ano), RG = d.regras, depts = d.depts;
        const doDept = (c) => !depts || depts.indexOf(String(c.departamento ? c.departamento.id : "")) >= 0;
        const out = [];
        const vs = this.versoesLista();
        for (let i = 0; i < vs.length; i++) {
          const v = vs[i];
          this._versPasso = `Lendo o forecast ${v.rot} (${i + 1} de ${vs.length})…`;
          if (this.abaN === "forecast") this.render();
          const docs = C.documentosVigentes((this.cabs.forecasts || []).filter(RG.porLinha(ano) ? () => true : doDept), { ano, base: "forecast", versao: v.desc, tipos: [d.tipo] });
          const bruto = [];
          for (const c of docs.docs) bruto.push({ c, ls: await this.lerLinhas("forecasts", c) });
          if (this.dadosOrig() !== d) return;
          const nfc = [];
          bruto.forEach((x) => nfc.push(...RG.filtra(ano, x.c, x.ls)));
          const k = Math.min(v.k, Number(d.corte) || 0);
          const dd = Object.assign({}, d, { fcV: i === 0 ? null : { versao: v.desc, corte: k, nfc } });
          const a = this.comDados(dd, () => this.comModo("forecast", () => this.montar()));
          out.push(Object.assign({}, v, { kReal: k, bruto, nfc, dd, a, tot: this.comModo("forecast", () => this.valPer(a.total, "fy", false)).n || 0 }));
          await new Promise((ok) => setTimeout(ok, 0));
        }
        d.versoes = out;
      } catch (e) { d.versoesErro = e.message || String(e); }
      d._versLendo = false; this._versPasso = "";
      if (this.dadosOrig() === d && (this.abaN === "forecast" || this.abaN === "relatorio")) this.render();
    },
    /** Forecast de uma versão por área (precisa das áreas lidas), guardado na versão. */
    versaoPorArea(v) {
      const d = this.dados;
      if (!d || !d.areas || !d.areasRG) return null;
      if (v._areas) return v._areas;
      const ano = Number(d.ano), RG = d.areasRG;
      v._areas = d.areas.map((ar) => {
        const doDept = (x) => String(x.c.departamento ? x.c.departamento.id : "") === ar.id;
        const nfc = [];
        (RG.porLinha(ano) ? v.bruto : v.bruto.filter(doDept)).forEach((x) => nfc.push(...RG.filtra(ano, x.c, x.ls, [ar.id])));
        if (d._okCc) { const f = nfc.filter(d._okCc); nfc.length = 0; nfc.push(...f); } // filtro Produto (21/12/2026)
        const dd = Object.assign({}, ar.dd, { nfc, fcV: v === d.versoes[0] ? null : { versao: v.desc, corte: v.kReal, nfc } });
        if (v === d.versoes[0]) dd.nfc = ar.dd.nfc;
        const t = this.comDados(dd, () => this.comModo("forecast", () => this.montar().total));
        return { id: ar.id, nome: ar.nome, dd, orc: ar.n.orcAno, fc: this.comModo("forecast", () => this.valPer(t, "fy", false)).n || 0 };
      });
      return v._areas;
    },
    /** Planos de uma versão: { codigo: { nome, fc, orc } }. */
    planosVersao(v) {
      if (v._pl) return v._pl;
      const D = this.comDados(v.dd, () => this.comModo("forecast", () => this.desviosResumo(v.a)));
      const m = {};
      (D.dims.plano.todos || []).forEach((x) => { m[x.codigo || x.nome] = { nome: x.nome, fc: x.n || 0, orc: x.ref || 0 }; });
      v._pl = m;
      return m;
    },

    /* ---------------- formatação ---------------- */
    kR(c) { return this.C().reais(c || 0) / 1000; },
    fM(c) {
      if (this.unid === "mi") { const t = this.fmU(c); return t == null ? "–" : t; } // Mil | Milhões (15/12/2026)
      const v = Math.round(this.kR(c)); return v === 0 && Math.abs(this.kR(c)) < 0.5 ? "–" : v.toLocaleString("pt-BR");
    },
    /** Valor das caixas e da frase do Resumo: segue o seletor Mil | Milhões, como o resto da tela (16/12/2026). */
    fMi(c) {
      if (Number.isNaN(c)) return "–";
      if (this.unid !== "mi") return "R$ " + Math.round(this.kR(c)).toLocaleString("pt-BR") + " mil";
      return "R$ " + (this.C().reais(c || 0) / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " mi";
    },
    fV(c) {
      if (Number.isNaN(c)) return "–";
      const v = Math.round(this.kR(c));
      if (!v) return `<span class="oab-z">0</span>`;
      const ruim = this.tipo === "RECEITAS" ? v < 0 : v > 0;
      const t = this.unid === "mi" ? (this.fmU(Math.abs(c)) || "0,000") : Math.abs(v).toLocaleString("pt-BR");
      return `<span class="${ruim ? "oab-ng" : "oab-ps"}">${v > 0 ? "▲ +" : "▼ "}${t}</span>`;
    },
    fP(v, b) { if (Number.isNaN(v)) return "–"; if (!b || Math.abs(this.C().reais(b)) < 500) return v ? "novo" : "–"; const p = (v / Math.abs(b)) * 100; return (p > 0 ? "+" : "") + p.toLocaleString("pt-BR", { maximumFractionDigits: Math.abs(p) < 10 ? 1 : 0 }) + "%"; },
    /** Ordenar pelo título da coluna (16/12/2026): 1º clique maior → menor (nome: A → Z), 2º o contrário, 3º volta ao padrão. */
    ordenarTab(id, col) {
      const o = Object.assign({}, this.ordTab), st = o[id], ini = col === 0 ? 1 : -1;
      if (!st || st.col !== col) o[id] = { col, dir: ini };
      else if (st.dir === ini) o[id] = { col, dir: -ini };
      else delete o[id];
      this.ordTab = o;
      this.render();
    },
    /** Lista ordenada pela escolha da tabela; chaves[i](x) = valor da coluna i (null = não ordena); padrao = ordem de hoje. */
    ordPor(id, l, chaves, padrao) {
      const st = (this.ordTab || {})[id], k = st && chaves[st.col];
      if (!k) return l.slice().sort(padrao);
      const txt = (v) => String(v == null ? "" : v).replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").trim();
      return l.slice().sort((x, y) => {
        const a = k(x), b = k(y);
        if (st.col === 0) return st.dir * txt(a).localeCompare(txt(b), "pt-BR");
        return st.dir * ((a == null ? -Infinity : a) - (b == null ? -Infinity : b)) || padrao(x, y);
      });
    },
    /** Título clicável; ordId = id da tabela; cols = colunas que ordenam (padrão: todas com título). */
    thOrd(ordId, i, c, cls, extra) {
      const st = (this.ordTab || {})[ordId], on = st && st.col === i;
      return `<th class="ord${on ? " on" : ""}${cls ? " " + cls : ""}"${extra || ""} title="Clique para ordenar" onclick="event.stopPropagation();${NOME}.ordenarTab('${ordId}', ${i})">${c}${on ? `<span class="oab-so">${st.dir < 0 ? "▼" : "▲"}</span>` : ""}</th>`;
    },
    tab(cab, rows, cls, ordId, cols) {
      const th = (c, i) => (ordId && c !== "" && (!cols || cols[i]) ? this.thOrd(ordId, i, c) : `<th>${c}</th>`);
      return `<table class="oab-t ${cls || ""}"><thead><tr>${cab.map(th).join("")}</tr></thead><tbody>${rows.map((r) => `<tr${r.cls ? ` class="${r.cls}"` : ""}${r.on ? ` onclick="${r.on}"` : ""}${r.tit ? ` title="${this.esc(r.tit)}"` : ""}>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    },
    card(tit, corpo, sub, cls) { return `<div class="oab-c ${cls || ""}"><div class="oab-h">${tit}${sub ? ` <small>${sub}</small>` : ""}</div>${corpo}</div>`; },
    big(r, v, s, cls) { return `<div class="oab-big ${cls || ""}"><span>${r}</span><strong>${v}</strong><small>${s || "&nbsp;"}</small></div>`; },
    nomeCurto(s) { return String(s || "").replace(/\s+(LTDA|S\/?A|EIRELI)\.?\s*$/i, "").replace(/ +/g, " ").trim(); },
    tags(x) { return (x.m3 ? ' <span class="oab-tag">3m</span>' : "") + (x.rb != null && Math.abs(this.C().reais(x.rb || 0)) < 500 && x.n ? ' <span class="oab-tag oab-tn">sem orçado</span>' : ""); },
    rotAte() { const c = this.corteTela(); return c ? (c === 1 ? "jan" : `jan a ${MES[c - 1]}`) : "nenhum mês"; },
    mesAte() { const c = this.corteTela(); return c ? MES[c - 1] : ""; },
    /** Janela dos outros centros de um produto ("PRODUTO - OBRAS", "PRODUTO - MARKETING"…), da Possível classificação (16/12/2026). */
    abrirSubprodutos(nome) {
      return this.noRecorte(() => this.comModo("orcado", () => {
        const D = this.desviosResumo(this.montar()), fs = ((D.dims.produto || {}).todos || []).filter((x) => String(x.nome).indexOf(nome + " - ") === 0);
        if (!fs.length || !window.MlDetalhe) { if (window.showToast) window.showToast(`Sem valores nos outros centros de "${nome}" neste período.`, "info"); return; }
        const soma = (k) => (fs.some((x) => x[k] != null) ? fs.reduce((s, x) => s + (x[k] || 0), 0) : null);
        const x = { nome: `${nome} · outros centros do produto`, codigo: "", n: soma("n"), ref: soma("ref"), rb: soma("rb"), c: soma("c"), v: soma("v"), ant: soma("ant"), no: { tipo: "empresa", filhos: fs.map((f) => f.no) } };
        MlDetalhe.abrir(this.nivelItemRapido(D, "empresa", x, (x.v || 0) < 0 ? "abaixo" : "acima"), { centro: true });
      }));
    },
    /** Abre a janela rápida de um item (plano, centro, produto, empresa) pelo nome. */
    abrirItem(qual, nome) {
      const b = this.baseAbas();
      if (!b) return;
      const dm = b.o.D.dims[qual];
      if (!dm) return;
      for (const lado of ["acima", "abaixo"]) {
        const i = (dm[lado] || []).findIndex((x) => String(x.nome) === String(nome));
        if (i >= 0) return this.comModo("orcado", () => this.abrirRapida(qual, lado, i));
      }
      // fora das listas Top (ex.: um subproduto PARCERIA): abre só aquele item, não a lista inteira (15/12/2026)
      // ano sem mês realizado (21/12/2026): sem variação o item não está em "todos", mas está em "itens" (tem orçado)
      const igual = (x) => String(x.nome) === String(nome);
      if (!(dm.itens || dm.todos || []).some(igual)) { if (window.showToast) window.showToast(`Sem valores em "${nome}" neste período.`, "info"); return; }
      this.comModo("orcado", () => {
        const D = this.desviosResumo(this.montar()), dq = D.dims[qual] || {}, x = (dq.itens || dq.todos || []).find(igual);
        if (x && window.MlDetalhe) MlDetalhe.abrir(this.nivelItemRapido(D, qual, x, (x.v || 0) < 0 ? "abaixo" : "acima"), { centro: true });
      });
    },

    /* ---------------- tela ---------------- */
    estilosAbas() {
      if (document.getElementById("oab-css")) return;
      const s = document.createElement("style"); s.id = "oab-css";
      s.textContent = `.oab{font-size:14px;color:#1e293b}.oab *{box-sizing:border-box}
.oab-top{display:flex;gap:10px;align-items:center;flex-wrap:wrap;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:12px 16px;margin-bottom:12px}.oab-top select{padding:7px 10px;border:1px solid #cbd5e1;border-radius:8px;font-size:14px;background:#fff;max-width:280px}.oab-top .r{margin-left:auto;font-size:12px;color:#64748b;text-align:right}
.oab-ab{display:flex;gap:2px;border-bottom:1px solid #e2e8f0;margin-bottom:12px;flex-wrap:wrap}.oab-ab button{border:none;background:none;padding:9px 14px;font-size:14px;color:#64748b;border-radius:8px 8px 0 0;cursor:pointer;border-bottom:2px solid transparent}.oab-ab button.on{background:#e8f5ee;color:#105436;font-weight:600;border-bottom-color:#1b8253}.oab-ab button:hover{color:#105436}
.oab-hero{display:flex;gap:22px;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:16px 20px;margin-bottom:12px;align-items:center;flex-wrap:wrap}.oab-ring{display:flex;align-items:center;gap:12px;min-width:250px}.oab-ring strong{font-size:32px;color:#105436;display:block;line-height:1.1}.oab-ring span{font-size:12px;color:#64748b}.oab-hi{flex:1;min-width:320px}.oab-fr{font-size:15px;line-height:1.5;margin:0 0 10px}
.oab-tempo{margin-bottom:10px}.oab-tr,.oab-tl{display:flex;justify-content:space-between;font-size:11px;color:#64748b}.oab-tl{justify-content:flex-start;gap:16px}.oab-tl i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}.oab-tb{position:relative;height:14px;background:#f1f5f9;border-radius:7px;margin:3px 0}.oab-tb div{position:absolute;left:0;top:0;height:14px;border-radius:7px}
.oab-bigs{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px}.oab-big{background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:9px 12px}.oab-big span{display:block;font-size:12px;color:#64748b}.oab-big strong{display:block;font-size:20px;color:#0f172a}.oab-big small{font-size:11px;color:#64748b}.oab-big.bom small{color:#15803d;font-weight:600}.oab-big.ruim small{color:#b91c1c;font-weight:600}
.oab-sec{font-weight:700;font-size:15px;margin:6px 0 8px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}.oab-sec small,.oab-h small{font-weight:400;color:#64748b;font-size:12px}
.oab-g4{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px;margin-bottom:12px}.oab-onde{grid-template-columns:repeat(auto-fit,minmax(440px,1fr))}.oab-g2{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:12px}
.oab-c{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:12px 14px;margin-bottom:12px;min-width:0}.oab-h{font-weight:700;margin-bottom:8px}.oab-lk{float:right;font-weight:500;font-size:12px;color:#1b8253;cursor:pointer;background:none;border:none}
.oab-t{width:100%;border-collapse:collapse;font-size:12.5px}.oab-t th.ord{cursor:pointer;user-select:none}.oab-t th.ord:hover{color:#0f172a;text-decoration:underline dotted}.oab-t th.ord.on{color:#0f172a;background:#f1f5f9}.oab-so{font-size:10px;margin-left:3px;color:#1b8253}.oab-t th{text-align:right;color:#64748b;font-weight:600;padding:5px 6px;border-bottom:1px solid #e2e8f0;white-space:nowrap}.oab-t td{text-align:right;padding:5px 6px;border-bottom:1px solid #f1f5f9;white-space:nowrap}.oab-t th:first-child,.oab-t td:first-child{text-align:left;white-space:normal}.oab-t tr[onclick]{cursor:pointer}.oab-t tr[onclick]:hover td{background:#f0fdf4}
.oab-t tr.g td{background:#f8fafc;font-weight:600}.oab-t tr.tot td{background:#105436;color:#fff;font-weight:700}.oab-t tr.tot td span{color:#fff!important}.oab-t tr.sub td:first-child{padding-left:22px}.oab-t tr.sub2 td:first-child{padding-left:40px}
.oab-ng{color:#b91c1c;font-weight:600}.oab-ps{color:#15803d;font-weight:600}.oab-z{color:#94a3b8}.oab-tag{font-size:10px;padding:1px 5px;border-radius:4px;background:#fee2e2;color:#991b1b;font-weight:700;white-space:nowrap}.oab-tn{background:#fef3c7;color:#92400e}
.oab-nota{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:9px 14px;margin-bottom:12px;font-size:13px;color:#475569}.oab-btn{display:inline-block;padding:4px 10px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;margin-right:4px;background:#fff;cursor:pointer}.oab-btn.on{background:#105436;color:#fff;border-color:#105436}
.oab-btn:disabled{opacity:.45;cursor:default}
.oab-gr{display:flex;gap:10px;align-items:stretch;padding-top:30px}.oab-col{flex:1;display:flex;flex-direction:column;min-width:0}.oab-bars{flex:1;display:flex;gap:3px;align-items:flex-end}.oab-bo,.oab-bn{flex:1;position:relative;border-radius:3px 3px 0 0;min-height:1px}.oab-bo{background:#cfccc4}.oab-bn{background:#1b8253}.oab-bars em{position:absolute;top:-15px;left:50%;transform:translateX(-50%);font-size:10px;font-style:normal;color:#475569;white-space:nowrap}.oab-bn em{top:-28px;color:#105436;font-weight:700}.oab-m{text-align:center;font-size:12px;color:#64748b;padding:3px 0;border-radius:4px}.oab-nf{background:#fef3c7;color:#92400e}.oab-and{background:#f1f5f9;font-style:italic}.oab-leg{font-size:11px;color:#64748b;margin-top:6px}.oab-leg i{display:inline-block;width:10px;height:10px;border-radius:2px;margin:0 4px 0 12px;vertical-align:-1px}
.oab-mat td,.oab-mat th{font-size:11px;padding:3px 4px}.oab-mc{line-height:1.15}.oab-mc small{color:#94a3b8}.oab-cr{background:#fee2e2}.oab-cg{background:#dcfce7}.oab-cn{background:#fef3c7}.oab-c0{background:#f1f5f9}.oab-mc.f{color:#94a3b8;font-style:italic}.oab-nfh{background:#fef3c7;color:#92400e!important}.oab-spark{display:flex;gap:1px;align-items:flex-end;height:24px;width:66px}.oab-spark i{flex:1;display:block;min-height:1px}
.oab-chips{display:flex;gap:6px;flex-wrap:wrap}.oab-chip{padding:7px 14px;border:1px solid #cbd5e1;border-radius:20px;font-size:13px;background:#fff;cursor:pointer}.oab-chip.on{background:#105436;color:#fff;border-color:#105436;font-weight:600}.oab-ev{display:flex;gap:8px;align-items:flex-end;height:200px;padding-top:20px}.oab-evc{flex:1;display:flex;flex-direction:column;justify-content:flex-end;height:100%;text-align:center;cursor:pointer}.oab-evb{position:relative;border-radius:4px 4px 0 0;background:#94a3b8;min-height:1px}.oab-evb.on{background:#1b8253}.oab-evb.cp{background:#64748b}.oab-evb em{position:absolute;top:-16px;left:50%;transform:translateX(-50%);font-size:11px;font-style:normal;color:#334155;white-space:nowrap}.oab-evc span{font-size:11px;color:#64748b;margin-top:3px}
.oab-fx{background:#eff6ff;border:1px solid #bfdbfe;color:#1e3a8a;border-radius:10px;padding:10px 14px;margin:0 0 12px;font-size:13px}.oab-fx.err{background:#fef2f2;border-color:#fecaca;color:#991b1b}.oab-fx-b{height:6px;background:#dbeafe;border-radius:4px;margin:8px 0 6px;overflow:hidden}.oab-fx-b i{display:block;height:100%;background:#3b82f6;border-radius:4px;transition:width .4s}.oab-seta{display:inline-block;width:18px;text-align:center;border-radius:4px;color:#105436}.oab-seta:hover{background:#dcfce7}.oab-g3{display:flex;flex-wrap:wrap;gap:0 12px;margin-bottom:12px}.oab-g3>.oab-c{flex:1 1 420px}.oab-scr{max-height:330px;overflow:auto}.oab-scr thead th{position:sticky;top:0;background:#fff;z-index:1}.oab-fix{table-layout:fixed}.oab-fix td:first-child{overflow:hidden;text-overflow:ellipsis}.oab-t tr.sub3 td:first-child{padding-left:58px}.oab-casc tr.g td{background:#f0fdf4}.oab-fake{padding:7px 10px;border:1px solid #e2e8f0;border-radius:8px;background:#f8fafc;color:#64748b;font-size:13px}.oab-areas .ml-emp-filter-label{display:none}
.oab-mesw{overflow:auto;max-height:72vh;border:1px solid #e2e8f0;border-radius:8px}.oab-mes2{border-collapse:separate;border-spacing:0}.oab-mes2 th,.oab-mes2 td{font-size:11px;padding:3px 6px}.oab-mes2 thead th{position:sticky;top:0;background:#f8fafc;z-index:2;text-align:center}.oab-mes2 thead tr.h2 th{top:23px;text-align:right}.oab-mes2 .stk{position:sticky;left:0;background:#fff;z-index:1;min-width:210px;max-width:260px;white-space:normal;border-right:1px solid #e2e8f0}.oab-mes2 thead .stk{z-index:3;background:#f8fafc;text-align:left}.oab-mes2 .a{background:#f8fafc}.oab-mes2 thead .a{background:#eef2f6}.oab-mes2 .k{background:#ecfdf5}.oab-mes2 thead .k{background:#d1fae5}.oab-mes2 .ini{border-left:1px solid #e2e8f0}.oab-mes2 tr.tot td{position:sticky;bottom:0}.oab-mes2 tr.tot td.stk{background:#105436;z-index:2}
.oab-car{padding:24px;text-align:center;color:#475569;background:#fff;border:1px solid #e2e8f0;border-radius:12px}.oab-mini{font-size:12px;color:#64748b}`;
      document.head.appendChild(s);
    },
    barraAbas() {
      const b = (k, t) => (k === "livre" && !this.podeLivre()) ? "" : `<button type="button" class="${this.abaN === k ? "on" : ""}" onclick="${NOME}.setAbaN('${k}')">${t}</button>`;
      return `<div class="oab-ab">${ABAS.map(([k, t]) => b(k, t)).join("")}</div>`;
    },
    topoAbas() {
      const d = this.dados, perm = this.deptsPermitidos();
      const lista = ((this.cadDep && this.cadDep.departamentos) || []).filter((x) => x.ativo !== false && (!perm || perm.indexOf(String(x.id)) >= 0)).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
      const op = (v, t, sel) => `<option value="${this.esc(v)}" ${String(v) === String(sel) ? "selected" : ""}>${this.esc(t)}</option>`;
      const areaSel = this.htmlAreasSel();
      const c = d ? this.corteTela() : 0, cOf = d ? Number(d.corte) || 0 : 0, aa = String(this.ano).slice(2);
      const info = d && !this.carregando ? (c ? `Realizado até ${MES[c - 1]}/${aa}${c > cOf ? ` (Sienge) · fechado até ${cOf ? MES[cOf - 1] + "/" + aa : "–"}` : ""}` : "Ano sem mês realizado") + ` · ${this.uTxt()}${this.calcEm ? " · atualizado às " + this.calcEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : ""}` : "";
      if (this.abaN === "livre") return `<div class="oab-top"><b style="font-size:15px">Acompanhamento por área</b><span class="r">Análise livre: a tela com todos os filtros. As outras abas voltam sempre ao padrão (ano e área).</span></div>`;
      const ia = window.OrionAnaliseIA && d ? window.OrionAnaliseIA.botao() : "";
      const aA = Number(this.ano) - 1, lendoA = d && d._antLendo;
      const dicaA = d && d.antReuso && this.comAnt ? `${d.antReuso}. ` : "";
      const cmpSw = this.podeCmp() ? `<label class="moura-switch oaf-ant" style="margin-left:6px" title="${this.esc(dicaA)}Compara o orçado de ${this.esc(this.ano)} com ${aA}: pago até o último mês de ${aA} + o último forecast de ${aA} nos meses que faltam"><input type="checkbox" ${this.comAnt ? "checked" : ""} ${lendoA ? "disabled" : ""} onchange="${NOME}.setCmpAnt(this.checked)"><span class="moura-switch-track" aria-hidden="true"></span><span class="moura-switch-text">Comparar com ${aA}${lendoA ? ` · lendo ${d._antN || 1} de 3` : ""}</span></label>` : "";
      return `<div class="oab-top"><b style="font-size:15px">Acompanhamento por área</b><span class="oab-mini">Ano</span><select onchange="${NOME}.setAno(this.value)">${this.anosLista().map((a) => op(a, a, this.ano)).join("")}</select>${areaSel}${this.htmlProdSel()}${cmpSw}<span class="oan-seg oaf-seg" style="margin-left:6px" title="Só muda a exibição dos valores, em todas as abas"><button type="button" class="${this.unid !== "mi" ? "on" : ""}" onclick="${NOME}.setUnid('mil')">Mil</button><button type="button" class="${this.unid === "mi" ? "on" : ""}" onclick="${NOME}.setUnid('mi')">Milhões</button></span>
        ${d && !this.carregando && !d.incompleto && this.fotoAno(this.ano) ? `<span style="display:inline-block;padding:1px 8px;border-radius:9px;background:#dcfce7;color:#166534;font-size:11px;font-weight:700;white-space:nowrap" title="A divisão do orçado e do forecast por área é a da foto aprovada em Central da Controladoria › Divisão 2026 e 2027">orçado: foto de ${this.fotoAno(this.ano).data}</span>` : ""}${d && !this.carregando && d.incompleto ? `<span class="r" style="color:#b91c1c;font-weight:600" title="Os números de realizado desta leitura estão faltando: Realizado, Var. e % aparecem como –">Realizado incompleto: ${this.esc(d.incompleto)} · <a href="#" style="color:#b91c1c" onclick="${NOME}.atualizarTudo();return false">Tentar de novo</a></span>` : `<span class="r">${this.esc(info)}</span>`}${ia}<button type="button" class="btn btn-secondary" ${this.carregando ? "disabled" : ""} onclick="${NOME}.atualizarTudo()" title="Ler de novo">${this.carregando ? "Atualizando…" : "Atualizar"}</button></div>`;
    },
    /** Desenha as abas novas; false = Análise livre (a tela de antes desenha). */
    renderAbas(root) {
      if (this._escopo) { this._renderPend = true; return true; } // janela de uma área/versão aberta: redesenha ao fechar
      if (this.abaN === "livre" && this.podeLivre()) return false;
      if (this.abaN === "livre") this.abaN = "resumo";
      this.estilosAbas();
      if (!this._padraoOk) { this._padraoOk = true; if (this.fixarPadrao()) return true; }
      if (this.comAnt && this.dados && !this.carregando && !this.podeCmp()) { this.comAnt = false; this.dados.antL = null; this._base = null; }
      if (this.comAnt && this.dados && !this.carregando && !this.dados.antFech && !this.dados._antLendo && !this.dados.antErro) setTimeout(() => this.carregarAntFech(), 50);
      let corpo = "";
      if (this.erro) corpo = `<div class="oab-car" style="color:#991b1b">${this.esc(this.erro)}</div>`;
      else if (this.carregando || !this.dados) corpo = `<div class="oab-car">${this.esc(this.passo || "Calculando…")}</div>`;
      else {
        try {
          const f = { resumo: "abaResumo", area: "abaArea", centros: "abaCentros", mes: "abaMes", forecast: "abaForecast", relatorio: "abaRelatorio" }[this.abaN] || "abaResumo";
          corpo = this.comDados(this.dadosSel(), () => this[f]()); // áreas escolhidas: o recorte, sem ler de novo
        } catch (e) { corpo = `<div class="oab-car" style="color:#991b1b">Não consegui montar esta aba: ${this.esc(e.message || String(e))}</div>`; console.error(e); }
      }
      root.innerHTML = `<div class="oab">${this.topoAbas()}${this.barraAbas()}${this.faixaProd()}${this.faixaAnt()}${corpo}</div>`;
      if (window.lucide && lucide.createIcons) try { lucide.createIcons(); } catch (e) { /* ícones */ }
      this.ligarAreasSel(); this.ligarProdSel();
      if (this.dados && !this.carregando) {
        if (!this.dados.areas && !this.dados._areasLendo && !this.dados.areasErro) setTimeout(() => this.carregarAreas(), 50);
        if (this.abaN === "forecast" && !this.dados.versoes && !this.dados._versLendo && !this.dados.versoesErro) setTimeout(() => this.carregarVersoes(), 50);
      }
      return true;
    },

    /* ---------------- Resumo (reunião com o Vitor, 15/12/2026) ---------------- */
    abaResumo() {
      const b = this.baseAbas(), d = this.dados, t = this.nums(b.o.a.total, null), D = b.o.D;
      const c = this.corteTela(), ano = Number(this.ano), hoje = new Date(), m = this.mesAte();
      const restante = c < 12 ? (c === 11 ? "dez" : `${MES[c]} a dez`) : "";
      const sentido = t.fech <= t.orcAno ? "abaixo" : "acima";
      const pctReal = t.orcAte && !Number.isNaN(t.pagoAte) ? Math.round((t.pagoAte / t.orcAte) * 100) : 0;
      let frase;
      const cmp = this.cmp(), cA = this.colAnt();
      if (!c && cmp) frase = `${ano} ainda não tem mês realizado. O orçado do ano é <b>${this.fMi(t.orcAno)}</b>, ${this.fMi(Math.abs(t.vAnt))} ${t.vAnt > 0 ? "acima" : "abaixo"} de ${this.esc(cA)} (${this.fMi(t.ant)}; ${this.fP(t.vAnt, t.ant)}).`;
      else if (!c) frase = `${ano} ainda não tem mês realizado. O orçado do ano é <b>${this.fMi(t.orcAno)}</b>.${this.comAnt && d._antLendo ? ` Lendo ${ano - 1}…` : d.antErro ? ` Não consegui ler ${ano - 1}: ${this.esc(d.antErro)}` : ""}`;
      else if (d.incompleto) frase = `O realizado de ${ano} não carregou inteiro (${this.esc(d.incompleto)}). O orçado do ano é <b>${this.fMi(t.orcAno)}</b>; clique em <b>Tentar de novo</b> no topo.`;
      else frase = `Em ${ano} foram realizados <b>${this.fMi(t.pagoAte)}</b> de ${this.fMi(t.orcAte)} orçados até ${MES[c - 1]} (${pctReal}%).`
        + (restante ? ` Faltam ${this.fMi(t.orcFalta)} orçados em ${restante}; se ${c === 11 ? "sair" : "saírem"} como orçado, o ano fecha em <b>${this.fMi(t.fech)}</b>, ${this.fMi(Math.abs(t.orcAno - t.fech))} ${sentido} do orçado.` : ` O ano fechou ${this.fMi(Math.abs(t.v))} ${t.v <= 0 ? "abaixo" : "acima"} do orçado.`);
      const corrido = ano < hoje.getFullYear() ? 100 : ano > hoje.getFullYear() ? 0 : Math.min(100, ((hoje - new Date(ano, 0, 1)) / (new Date(ano + 1, 0, 1) - new Date(ano, 0, 1))) * 100);
      const pAno = t.orcAno && !Number.isNaN(t.pagoAte) ? Math.max(0, Math.min(100, (t.pagoAte / t.orcAno) * 100)) : 0;
      const semMes = "ainda não há mês realizado";
      const bigs = cmp
        ? this.big("Orçado até –", "–", semMes) + this.big("Orçado do ano", this.fMi(t.orcAno), "jan a dez") + this.big(this.esc(cA), this.fMi(t.ant), this.esc(this.origemAnt())) + this.big(`Orçado ${ano} × ${ano - 1}`, `${t.vAnt > 0 ? "▲" : t.vAnt < 0 ? "▼" : ""} ${this.fMi(Math.abs(t.vAnt))}`, this.fP(t.vAnt, t.ant), t.vAnt > 0 ? "ruim" : "bom")
        : (c ? this.big(`Orçado até ${m}`, this.fMi(t.orcAte), this.rotAte()) : this.big("Orçado até –", "–", semMes))
          + this.big("Orçado do ano", this.fMi(t.orcAno), "jan a dez")
          + (c ? this.big(`Realizado até ${m}`, this.fMi(t.pagoAte), `${pctReal}% do orçado até ${m}`) : this.big("Realizado", "–", semMes))
          + this.big("Fechamento estimado", this.fMi(t.fech), c ? `realizado + orçado de ${restante || "–"} · ${sentido} ${this.fMi(Math.abs(t.orcAno - t.fech))}` : "igual ao orçado (sem mês realizado)", c ? (sentido === "abaixo" ? "bom" : "ruim") : "");
      const hero = `<div class="oab-hero"><div class="oab-ring"><svg viewBox="0 0 120 120" width="120" height="120"><circle cx="60" cy="60" r="50" fill="none" stroke="#e5e7eb" stroke-width="14"/><circle cx="60" cy="60" r="50" fill="none" stroke="#1b8253" stroke-width="14" stroke-dasharray="${(pAno / 100) * 314} 314" transform="rotate(-90 60 60)"/></svg><div><strong>${Math.round(pAno)}%</strong><span>do orçado do ano<br>já realizado</span></div></div>
        <div class="oab-hi"><p class="oab-fr">${frase}</p>
        <div class="oab-tempo"><div class="oab-tr"><span>01/01/${ano}</span><span>31/12/${ano}</span></div><div class="oab-tb"><div style="width:${corrido.toFixed(1)}%;background:#cbd5e1"></div><div style="width:${pAno.toFixed(1)}%;background:#1b8253;height:8px;top:3px"></div></div><div class="oab-tl"><span><i style="background:#cbd5e1"></i>Ano corrido ${Math.round(corrido)}%</span><span><i style="background:#1b8253"></i>Orçado do ano já realizado ${Math.round(pAno)}%</span></div></div>
        <div class="oab-bigs">${bigs}</div></div></div>`;
      // Aberturas: cada quadro com todos os itens e o Total igual às caixas
      const aa = String(ano).slice(2);
      const cab = (t1) => [t1].concat(cmp ? [`Orç. ${aa}`, this.esc(this.rotAnt(true)), "Var."] : ["Orç. ano", c ? `Orç. até ${m}` : "Orç. até", "Realizado", "Var."]);
      const vals = (n) => cmp ? [this.fM(n.orcAno), this.fM(n.ant), this.fV(n.vAnt)] : [this.fM(n.orcAno), this.fM(n.orcAte), this.fM(n.pagoAte), this.fV(n.v)];
      const pequeno = (n) => ["orcAno", "orcAte", "pagoAte", "ant"].every((k) => Math.abs(this.kR(n[k])) < 1);
      const somaN = (l) => l.reduce((s, n) => { Object.keys(n).forEach((k) => { if (typeof n[k] === "number") s[k] = (s[k] || 0) + n[k]; }); return s; }, {});
      const padrao = (x, y) => (y.n.orcAno - x.n.orcAno) || (y.n.pagoAte - x.n.pagoAte) || (y.n.ant - x.n.ant);
      const chaves = [(x) => x.nome].concat((cmp ? ["orcAno", "ant", "vAnt"] : ["orcAno", "orcAte", "pagoAte", "v"]).map((k) => (x) => x.n[k]));
      const linhas = (itens, cls, id) => {
        const vis = this.ordPor(id, itens.filter((x) => !pequeno(x.n)), chaves, padrao), dem = itens.filter((x) => pequeno(x.n));
        const rows = vis.map((x) => Object.assign([x.nome].concat(vals(x.n)), { on: x.on, cls, tit: "Abrir a análise rápida" }));
        if (dem.length) rows.push(Object.assign([`Demais ${dem.length} <small class="oab-mini">(menos de R$ 1 mil)</small>`].concat(vals(somaN(dem.map((x) => x.n)))), { cls }));
        return rows;
      };
      const totRow = Object.assign(["<b>Total</b>"].concat(vals(t)), { cls: "tot" });
      // a lista rola dentro do quadro; o Total fica fixo embaixo (outra tabela com as mesmas colunas)
      const cg = `<colgroup><col>${cab("").slice(1).map(() => `<col style="width:${cmp ? 18 : 15}%">`).join("")}</colgroup>`;
      const quadro = (tit, sub, rows, cls, id) => this.card(tit, `<div class="oab-scr">${this.tab(cab(""), rows, "oab-fix", id).replace("<thead>", cg + "<thead>")}</div>${this.tab([], [totRow], "oab-fix").replace("<thead><tr></tr></thead>", cg)}`, sub, cls);
      const it = (x, qual, nome) => ({ nome: this.esc(nome || x.nome), n: this.nums(x, null), on: `${NOME}.abrirItem('${qual}', ${this.esc(JSON.stringify(String(x.nome)))})` });
      let qAreas;
      const areas = d.areas ? (cmp ? this.areasN() : d.areas) : null;
      if (areas) qAreas = quadro("Áreas", `${areas.length} área${areas.length > 1 ? "s" : ""}`, linhas(areas.map((ar) => ({ nome: this.esc(ar.nome), n: ar.n, on: `${NOME}.setAbaN('area', '${ar.id}')` })), "", "resA"), "", "resA");
      else qAreas = this.card("Áreas", `<div class="oab-mini">${d.areasErro ? "Não consegui separar por área: " + this.esc(d.areasErro) : "Separando por área… (só este quadro; o resto da tela já está pronto)"}</div>`);
      const emps = (b.o.a.empresas || []).map((e) => it(e, "empresa", this.nomeCurto(e.nome)));
      const prods = (b.o.a.produtos || []).map((x) => it(x, "produto")), ccs = (b.o.a.centros || []).map((x) => it(x, "centro"));
      const sub = (rot, l) => Object.assign([`<b>${rot}</b> <small class="oab-mini">(${l.length})</small>`].concat(vals(somaN(l.map((x) => x.n)))), { cls: "g" });
      const qPc = quadro("Produtos e centros de custo", "produto = loteamento ou incorporação; os demais são centros de custo", [sub("Produtos", prods)].concat(linhas(prods, "sub", "resP"), [sub("Centros de custo", ccs)], linhas(ccs, "sub", "resP")), "oab-larga", "resP");
      const aberturas = `<div class="oab-sec">Aberturas <small>${cmp ? `orçado ${ano} × ${this.esc(cA)}` : c ? `realizado × orçado de ${this.rotAte()}` : "orçado do ano"} · ${this.uTxt()} · o Total de cada quadro é igual às caixas · clique para abrir</small></div>
        <div class="oab-g3">${qAreas}${quadro("Empresas", `${emps.length} empresas`, linhas(emps, "", "resE"), "", "resE")}${qPc}</div>`;
      return hero + aberturas + this.htmlAtencao(D, (x) => this.ondePlano(x)) + `<div style="margin-top:14px">${this.cardClassificacao(b)}</div>`; // Possível classificação no fim do Resumo (16/12/2026)
    },
    /** Empresa e produto/centro onde está a maior parte da variação de um plano (Pede atenção). */
    ondePlano(x) {
      const b = this.baseAbas(), F = window.OrionFiltros, mapa = F ? F.mapaCcEmpresa() : {};
      if (!b._idxCc) { const m = {}; (b.o.a.centros || []).concat(b.o.a.produtos || []).forEach((y) => { m[String(y.id).split("|")[1]] = y.nome; }); const e = {}; (b.o.a.empresas || []).forEach((y) => { e[String(y.id)] = y.nome; }); b._idxCc = { m, e }; }
      const fs = (x.no && x.no.folhas) || [];
      let best = null;
      fs.forEach((f) => { const n = this.nums(f, null), v = this.cmp() ? n.vAnt : n.v; if (!best || Math.abs(v) > Math.abs(best.v)) best = { f, v }; });
      if (!best) return "";
      const cc = String(best.f.id).split("|")[1], emp = b._idxCc.e[String(mapa[cc] || "")];
      return [emp ? this.nomeCurto(emp) : "", b._idxCc.m[cc] || cc].filter(Boolean).join(" · ") + (fs.length > 1 ? ` e mais ${fs.length - 1} lugar${fs.length > 2 ? "es" : ""}` : "");
    },
    /** Possível classificação: orçado num lugar e pago noutro (produto principal × subprodutos; mesmo plano em centros diferentes). */
    cardClassificacao(b) {
      const LIM = 50000 * 100, C = this.C(), it = [];
      const abre = (r, qual, nome, cls) => Object.assign(r, { on: `${NOME}.abrirItem('${qual}', ${this.esc(JSON.stringify(String(nome)))})`, tit: "Abrir a análise rápida (centros, meses e títulos)", cls: cls || "" });
      const prods = (b.o.a.produtos || []).map((x) => ({ x, n: this.nums(x, null), nome: String(x.nome || "") }));
      prods.forEach((p) => {
        if (!(p.n.orcAte > LIM) || p.n.pagoAte > p.n.orcAte * 0.3) return;
        const filhos = prods.filter((q) => q !== p && q.nome.indexOf(p.nome + " - ") === 0 && q.n.pagoAte > 0 && q.n.orcAte < LIM / 10);
        const pg = filhos.reduce((s, q) => s + q.n.pagoAte, 0);
        // clique (16/12/2026): o principal abre a janela do produto; a linha ↳ abre os outros centros do produto, para ver os títulos
        const sub = [...new Set(filhos.map((q) => q.nome.slice(p.nome.length + 3)))];
        const pedP = { chave: `prod|${p.nome}`, de: `${p.nome} (principal): orçado sem realizado até ${this.mesAte()}; realizado em ${sub.join(", ")}`, para: `Orçado e realizado no mesmo centro do ${p.nome}`, obs: "Da Possível classificação (Acompanhamento por área)" };
        if (filhos.length && pg > LIM / 5) it.push({ ped: pedP, peso: p.n.orcAte, l: [abre([`${this.esc(p.nome)} <small>(principal)</small>${this.seloRec(pedP)}`, this.fM(p.n.orcAte), this.fM(p.n.pagoAte)], "produto", p.nome),
          Object.assign([`&nbsp;↳ ${[...new Set(filhos.map((q) => q.nome.slice(p.nome.length + 3)))].map((x) => this.esc(x)).join(", ")}`, this.fM(filhos.reduce((s, q) => s + q.n.orcAte, 0)), this.fM(pg)], { cls: "sub", tit: "Abrir os outros centros do produto (planos e títulos)", on: `${NOME}.abrirSubprodutos(${this.esc(JSON.stringify(String(p.nome)))})` })] });
      });
      // mesmo plano: orçado em centros sem pagamento × pago em centros sem orçado
      const porPl = {};
      (b.o.a.centros || []).forEach((cx) => {
        const anda = (l) => (l || []).forEach((y) => {
          if (y.tipo === "plano") { const n = this.nums(y, null), k = y.codigo || y.nome; (porPl[k] = porPl[k] || { nome: "", l: [] }).l.push({ cc: cx.nome, n }); return; }
          anda(y.filhos);
        });
        anda(cx.filhos);
      });
      const nomePl = {};
      (b.o.D.dims.plano.todos || []).forEach((x) => { nomePl[x.codigo] = x.nome; });
      Object.keys(porPl).forEach((k) => {
        const l = porPl[k].l, semPg = l.filter((z) => z.n.orcAte > LIM && z.n.pagoAte < z.n.orcAte * 0.1), semOrc = l.filter((z) => z.n.pagoAte > LIM && z.n.orcAte < LIM / 10);
        if (!semPg.length || !semOrc.length) return;
        const o = semPg.reduce((s, z) => s + z.n.orcAte, 0), pg = semOrc.reduce((s, z) => s + z.n.pagoAte, 0);
        const ccO = [...new Set(semPg.map((z) => this.nomeCurto(z.cc)))], ccR = [...new Set(semOrc.map((z) => this.nomeCurto(z.cc)))];
        const pedL = { chave: `plano|${k}|${ccO.slice().sort().join(",")}`, de: `${nomePl[k] || k}: orçado em ${ccO.join(", ")}; realizado em ${ccR.join(", ")} (até ${this.mesAte()})`, para: `${nomePl[k] || k} no mesmo centro para orçado e realizado`, obs: "Da Possível classificação (Acompanhamento por área)" };
        it.push({ ped: pedL, peso: Math.min(o, pg), l: [abre([`${this.esc(nomePl[k] || k)}: orçado em ${ccO.map((x) => this.esc(x)).join(", ")}${this.seloRec(pedL)}`, this.fM(o), this.fM(semPg.reduce((s, z) => s + z.n.pagoAte, 0))], "plano", nomePl[k] || k), abre([`&nbsp;↳ realizado em ${[...new Set(semOrc.map((z) => this.nomeCurto(z.cc)))].map((x) => this.esc(x)).join(", ")}`, this.fM(semOrc.reduce((s, z) => s + z.n.orcAte, 0)), this.fM(pg)], "plano", nomePl[k] || k, "sub")] });
      });
      // "Está certo" respondido pela área não volta como novo: fica no fim, com o selo (16/12/2026, item 4)
      const certo = (x) => { const r = this.recDe(x.ped); return r && r.resposta === "certo" ? 1 : 0; };
      it.sort((x, y) => certo(x) - certo(y) || y.peso - x.peso);
      if (this._recs === undefined) this.lerRecs();
      const rows = [];
      it.slice(0, 4).forEach((x) => x.l.forEach((r) => rows.push(r)));
      return this.card("Possível classificação", rows.length ? this.tab(["", "Orçado", "Realizado"], rows) : `<div class="oab-mini">Nada que pareça orçado num lugar e pago noutro.</div>`, `orçado num lugar, realizado em outro · até ${this.mesAte()} · clique para ver os títulos e confirmar com a área`);
    },
    /* ---------- Possível classificação ligada às Reclassificações da Central (16/12/2026, item 4 aprovado pelo Marcelo) ---------- */
    lerRecs() {
      const NC = window.OrionNovoCentral;
      if (!NC || this._recsLendo) return;
      this._recsLendo = true;
      NC.lerReclassificacoes().then((l) => { this._recs = l || []; }, () => { this._recs = []; }).then(() => { this._recsLendo = false; if (this.abaN === "resumo" && this.dados && !this._escopo) this.render(); });
    },
    /** Reclassificação mais recente registrada a partir deste item (mesma chave e ano). */
    recDe(ped) {
      if (!ped || !this._recs) return null;
      return this._recs.filter((r) => r.origem && r.origem.tela === "possivel_classificacao" && r.origem.chave === ped.chave && Number(r.origem.ano) === Number(this.ano))
        .sort((a, b) => String(b.em).localeCompare(String(a.em)))[0] || null;
    },
    seloRec(ped) {
      const r = this.recDe(ped), st = "display:inline-block;margin-left:6px;padding:0 7px;border-radius:9px;font-size:10px;font-weight:700;vertical-align:1px;white-space:nowrap";
      if (r) {
        const quem = r.respondido_em ? ` · ${new Date(r.respondido_em).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}` : "";
        const dica = `${r.departamento}${r.comentario ? ": " + r.comentario : ""}`;
        if (r.resposta === "certo") return `<span style="${st};background:#dcfce7;color:#166534" title="${this.esc(dica)}">Está certo · ${this.esc(r.departamento)}${quem}</span>`;
        if (r.resposta === "reclassificar") return `<span style="${st};background:#fee2e2;color:#991b1b" title="${this.esc(dica)}">Reclassificar · ${this.esc(r.departamento)}${quem}</span>`;
        return `<span style="${st};background:#fef3c7;color:#92400e" title="Registrado em Central › Reclassificações; a área responde pela Minha área">Esperando a área · ${this.esc(r.departamento)}</span>`;
      }
      const NC = window.OrionNovoCentral;
      if (!NC || !NC.podeRegistrar || !NC.podeRegistrar()) return "";
      (this._peds = this._peds || {})[ped.chave] = ped;
      return `<a href="#" style="margin-left:6px;font-size:11px;color:#1b8253;white-space:nowrap" title="Registra em Central › Reclassificações; o departamento responde se está certo" onclick="event.stopPropagation();${NOME}.pedirRec(${this.esc(JSON.stringify(ped.chave))});return false">Pedir resposta da área</a>`;
    },
    pedirRec(chave) {
      const ped = (this._peds || {})[chave], NC = window.OrionNovoCentral;
      if (!ped || !NC) return;
      const s = (this.areasSel || []).filter((x) => x !== "__nenhum__"), dep = s.length === 1 ? s[0] : (this.dept && this.dept !== "TODOS" ? this.dept : "");
      const c = this.corteTela(), mes = c ? `${this.ano}-${String(c).padStart(2, "0")}` : "";
      NC.registrarDe(Object.assign({}, ped, { ano: Number(this.ano), depId: dep, mes }), () => { this._recs = undefined; this.lerRecs(); });
    },
    pautaReuniao() {
      const IA = window.OrionAnaliseIA;
      if (!IA) return;
      IA.abrir();
      IA.enviar("Monte a pauta da reunião de resultado: os 3 itens que mais precisam de explicação, com os números e a justificativa provável de cada um, e gere o relatório em PDF.");
    },

    /* ---------------- Por área: Área › Empresa › Grupo do DFC › Plano (15/12/2026) ---------------- */
    abaArea() {
      const d = this.dados;
      if (!d.areas) return `<div class="oab-car">${d.areasErro ? "Não consegui separar por área: " + this.esc(d.areasErro) : "Separando por área… Na primeira vez do dia pode levar alguns minutos (lê o departamento de cada título no Sienge)."}</div>`;
      const b = this.baseAbas(), t = this.nums(b.o.a.total, null), cmp = this.cmp(), m = this.mesAte();
      const cab = cmp ? ["Área › empresa › grupo › plano", `Orçado ${this.ano}`, this.esc(this.colAnt()), "Var.", "%"] : ["Área › empresa › grupo › plano", "Orçado do ano", m ? `Orç. até ${m}` : "Orç. até", m ? `Realizado até ${m}` : "Realizado", "Var.", "%"];
      const lin = cmp ? (nome, n) => [nome, this.fM(n.orcAno), this.fM(n.ant), this.fV(n.vAnt), this.fP(n.vAnt, n.ant)]
        : (nome, n) => [nome, this.fM(n.orcAno), this.fM(n.orcAte), this.fM(n.pagoAte), this.fV(n.v), this.fP(n.v, n.orcAte)];
      const pequeno = (n) => ["orcAno", "orcAte", "pagoAte", "ant"].every((k) => Math.abs(this.kR(n[k])) < 1);
      // ordem pelo título (16/12/2026): vale em todos os níveis, dentro de cada um
      const pc = (v, b) => (b && Math.abs(this.C().reais(b)) >= 500 ? v / Math.abs(b) : null);
      const chaves = [(z) => (z.ar || z.e || z.g || z).nome].concat(cmp ? [(z) => z.n.orcAno, (z) => z.n.ant, (z) => z.n.vAnt, (z) => pc(z.n.vAnt, z.n.ant)]
        : [(z) => z.n.orcAno, (z) => z.n.orcAte, (z) => z.n.pagoAte, (z) => z.n.v, (z) => pc(z.n.v, z.n.orcAte)]);
      const ordN = (l) => this.ordPor("area", l.filter((z) => !pequeno(z.n)), chaves, (x, y) => (y.n.orcAno - x.n.orcAno) || (y.n.pagoAte - x.n.pagoAte) || (y.n.ant - x.n.ant));
      const seta = (ab) => `<span class="oab-seta">${ab ? "▾" : "▸"}</span> `;
      const rows = [], areas = this.areasN();
      ordN(areas.map((ar) => ({ ar, n: ar.n }))).forEach(({ ar }) => {
        const kA = ar.id, abA = !!this.areaAb[kA];
        rows.push(Object.assign(lin(seta(abA) + `<b>${this.esc(ar.nome)}</b>`, ar.n), { on: `${NOME}.abrirNivelArea('${kA}')`, cls: abA ? "g" : "", tit: "Abrir as empresas da área" }));
        if (!abA) return;
        const a = this.arvoreArea(ar);
        ordN((a.empresas || []).map((e) => ({ e, n: this.comDados(ar.dd, () => this.nums(e, null)) }))).forEach(({ e, n }) => {
          const kE = kA + "|" + e.id, abE = !!this.areaAb[kE];
          rows.push(Object.assign(lin(seta(abE) + this.esc(this.nomeCurto(e.nome)), n), { cls: "sub", on: `${NOME}.abrirNivelArea(${this.esc(JSON.stringify(kE))})`, tit: "Abrir os grupos do DFC" }));
          if (!abE) return;
          ordN((e.filhos || []).filter((g) => g.tipo === "grupo").map((g) => ({ g, n: this.comDados(ar.dd, () => this.nums(g, null)) }))).forEach(({ g, n: ng }) => {
            const kG = kE + "|" + g.id, abG = !!this.areaAb[kG];
            rows.push(Object.assign(lin(seta(abG) + this.esc(g.nome), ng), { cls: "sub2", on: `${NOME}.abrirNivelArea(${this.esc(JSON.stringify(kG))})`, tit: "Abrir os planos do grupo" }));
            if (!abG) return;
            this.ordPor("area", this.comDados(ar.dd, () => this.planosDoNoN(g)), chaves, () => 0).forEach((p) => rows.push(Object.assign(lin(this.esc(p.nome), p.n), { cls: "sub3", on: `${NOME}.janelaArea('${ar.id}', ${this.esc(JSON.stringify(String(p.nome)))})`, tit: "Centros, meses e títulos deste plano na área" })));
          });
        });
      });
      const soma = areas.reduce((s, ar) => { Object.keys(ar.n).forEach((k) => { s[k] = (s[k] || 0) + (ar.n[k] || 0); }); return s; }, {});
      rows.push(Object.assign(lin("<b>Total</b>", t), { cls: "tot" }));
      const k2 = cmp ? "ant" : "pagoAte", r2 = cmp ? this.colAnt() : "realizado";
      const dif = Math.abs(this.kR(soma.orcAno - t.orcAno)) + Math.abs(this.kR(soma[k2] - t[k2]));
      const fora = (this.dados.empFora || []).length ? `<p class="oab-mini" style="color:#b45309;margin-top:2px">Empresa${this.dados.empFora.length > 1 ? "s" : ""} com centro de custo fora de todos os departamentos: ${this.dados.empFora.map((e) => this.esc(e.id + " " + this.nomeCurto(e.nome))).join(", ")}. O realizado ${this.dados.empFora.length > 1 ? "delas" : "dela"} entra pelo departamento do título; o orçado fica sem área.</p>` : "";
      const fa = this.fotoAno(this.ano);
      const fotoMud = fa && fa.mudou ? `<p class="oab-mini" style="color:#b45309;margin-top:2px">O cadastro de Departamentos${Number(this.ano) === 2027 ? " (ou a compilação de 2027)" : ""} mudou depois da foto de ${fa.data}: a divisão do orçado continua a da foto. Para valer a mudança, grave uma foto nova em Central da Controladoria › Divisão 2026 e 2027.</p>` : "";
      const conf = dif >= 1 ? `<p class="oab-mini" style="color:#b45309">Atenção: a soma das áreas difere do total em R$ ${Math.round(dif).toLocaleString("pt-BR")} mil (orçado ${this.fM(soma.orcAno)} × ${this.fM(t.orcAno)}; ${this.esc(r2)} ${this.fM(soma[k2])} × ${this.fM(t[k2])}).</p>` : `<p class="oab-mini">Soma das áreas = total ✓</p>`;
      const nv = this.niveisArea(), podeAbrir = nv.some((l) => l.some((k) => !this.areaAb[k])), podeFechar = nv.some((l) => l.some((k) => this.areaAb[k]));
      return `<div class="oab-nota">Clique na linha para abrir o nível seguinte: área › empresa › grupo do DFC › plano financeiro. No plano, abre a análise rápida (centros, meses e títulos) só da área.${cmp ? ` Orçado de ${this.esc(this.ano)} × ${this.esc(this.colAnt())} (${this.esc(this.origemAnt())}).` : ""}
        <span style="float:right;display:flex;gap:6px"><button type="button" class="oab-btn" onclick="${NOME}.nivelArea(1)" ${podeAbrir ? "" : "disabled"} title="Abre o próximo nível de todas as linhas: área › empresa › grupo › plano">+ Abrir um nível</button><button type="button" class="oab-btn" onclick="${NOME}.nivelArea(-1)" ${podeFechar ? "" : "disabled"} title="Fecha o último nível aberto">− Fechar um nível</button></span></div>`
        + this.card("Por área", this.tab(cab, rows, "oab-casc", "area") + conf + fotoMud + fora, this.uTxt());
    },
    /** Árvore (empresa › grupo › centro › plano) de uma área, montada uma vez. */
    arvoreArea(ar) {
      if (!ar._a) ar._a = this.comDados(ar.dd, () => this.comModo("orcado", () => this.montar()));
      return ar._a;
    },
    /** Planos de um nó somados pelo código (os centros do meio somem), com os números do Resumo. */
    planosDoNoN(no) {
      const out = {};
      const anda = (l) => (l || []).forEach((y) => {
        if (y.tipo === "plano") { const n = this.nums(y, null), k = y.codigo || y.nome; const o = out[k] = out[k] || { nome: this.nomePlanoAbas(k), n: {} }; Object.keys(n).forEach((q) => { if (typeof n[q] === "number") o.n[q] = (o.n[q] || 0) + n[q]; }); return; }
        anda(y.filhos);
      });
      anda(no && no.filhos);
      const peq = (n) => ["orcAno", "orcAte", "pagoAte", "ant"].every((k) => Math.abs(this.kR(n[k])) < 1);
      return Object.values(out).filter((p) => !peq(p.n)).sort((x, y) => (y.n.orcAno - x.n.orcAno) || (y.n.pagoAte - x.n.pagoAte));
    },
    /** Chaves das linhas que podem abrir, por nível, só as visíveis: [áreas, empresas das áreas abertas, grupos das empresas abertas]. */
    niveisArea() {
      const ab = this.areaAb, n1 = [], n2 = [], n3 = [];
      (this.areasN() || []).forEach((ar) => {
        n1.push(String(ar.id));
        if (!ab[ar.id]) return;
        (this.arvoreArea(ar).empresas || []).forEach((e) => {
          const kE = ar.id + "|" + e.id; n2.push(kE);
          if (!ab[kE]) return;
          (e.filhos || []).filter((g) => g.tipo === "grupo").forEach((g) => n3.push(kE + "|" + g.id));
        });
      });
      return [n1, n2, n3];
    },
    /** Abre ou fecha um nível de cada vez (16/12/2026, no lugar de "Recolher tudo"). */
    nivelArea(dir) {
      const nv = this.niveisArea(), ab = Object.assign({}, this.areaAb);
      if (dir > 0) { const l = nv.find((x) => x.some((k) => !ab[k])); if (l) l.forEach((k) => { ab[k] = true; }); }
      else { const l = nv.slice().reverse().find((x) => x.some((k) => ab[k])); if (l) l.forEach((k) => { delete ab[k]; }); }
      this.areaAb = ab;
      this.renderParado();
    },
    abrirNivelArea(k) {
      if (k === "*") { const l = this.areasN() || [], todas = l.every((ar) => this.areaAb[ar.id]); this.areaAb = {}; if (!todas) l.forEach((ar) => { this.areaAb[ar.id] = true; }); }
      else this.areaAb = Object.assign({}, this.areaAb, { [k]: !this.areaAb[k] });
      this.renderParado();
    },
    /** Redesenha sem a tela pular (guarda e devolve a rolagem da página e das tabelas). */
    renderParado() {
      const r = this.root(), y = window.scrollY, sc = r ? [...r.querySelectorAll(".oab-scr,.oab-mesw,.cc-scroll")].map((e) => [e.scrollTop, e.scrollLeft]) : [];
      this.render();
      const r2 = this.root();
      if (r2) [...r2.querySelectorAll(".oab-scr,.oab-mesw,.cc-scroll")].forEach((e, i) => { if (sc[i]) { e.scrollTop = sc[i][0]; e.scrollLeft = sc[i][1]; } });
      window.scrollTo(0, y);
    },
    /* ---------- janela rápida num recorte (área ou versão do forecast), 15/12/2026 ----------
       A janela monta os níveis seguintes no clique, lendo this.dados/modoA: enquanto ela está aberta, a tela usa os números
       do recorte e volta ao normal quando ela fecha (MlDetalhe aoFechar). */
    dadosOrig() { return this._escopo ? this._escopo.dados : this.dados; },
    abrirEscopo(dd, modo, fn, deptId) {
      if (!window.MlDetalhe || !dd) return;
      if (this._escopo) this.fecharEscopo();
      this._escopo = { dados: this.dados, modoA: this.modoA, dept: this.dept };
      this.dados = dd; this.modoA = modo === "forecast" ? "forecast" : "orcado";
      if (deptId != null) this.dept = String(deptId); // cabeçalho e títulos da janela com o nome da área
      try { fn(); } catch (e) { console.error(e); }
      if (document.getElementById("ml-det")) MlDetalhe._aoFechar = () => this.fecharEscopo();
      else this.fecharEscopo();
    },
    fecharEscopo() {
      const k = this._escopo; if (!k) return;
      this._escopo = null; this.dados = k.dados; this.modoA = k.modoA; this.dept = k.dept;
      if (this._renderPend) { this._renderPend = false; this.render(); }
    },
    /** Abre a janela num item pelo nome (no modo e nos números atuais); sem o item, abre a lista do lado indicado. */
    abrirNoD(qual, nome, ladoPadrao) {
      const D = this.desviosResumo(this.montar()), dm = D.dims[qual];
      if (!dm) return;
      if (nome != null) for (const lado of ["acima", "abaixo"]) {
        const i = (dm[lado] || []).findIndex((x) => String(x.nome) === String(nome));
        if (i >= 0) return this.abrirRapida(qual, lado, i);
      }
      // fora dos maiores desvios (ou ano sem mês realizado, 21/12/2026): abre o próprio item
      const x = nome != null ? (dm.itens || []).find((y) => String(y.nome) === String(nome)) : null;
      if (x && window.MlDetalhe) return MlDetalhe.abrir(this.nivelItemRapido(D, qual, x, (x.v || 0) < 0 ? "abaixo" : "acima"), { centro: true });
      this.abrirRapida(qual, ladoPadrao || (D.totalV > 0 ? "acima" : "abaixo"));
    },
    janelaArea(id, plano) {
      const ar = (this.areasN() || []).find((x) => x.id === String(id));
      if (!ar) return;
      const v = this.cmp() ? ar.n.vAnt : ar.n.v;
      this.abrirEscopo(ar.dd, "orcado", () => this.abrirNoD("plano", plano == null ? null : plano, v > 0 ? "acima" : "abaixo"), ar.id);
    },
    janelaCentroPlano(centro, plano) {
      this.comModo("orcado", () => this.abrirItem("centro", centro));
      const top = window.MlDetalhe && MlDetalhe.pilha && MlDetalhe.pilha[MlDetalhe.pilha.length - 1];
      const ls = top && top.conteudo && top.conteudo.linhas;
      const l = (ls || []).find((z) => z.abrir && String((z.cels || [])[0] || "").replace(/<[^>]+>/g, "").indexOf(plano) >= 0);
      if (l) l.abrir();
    },
    janelaForecast(plano, areaId) {
      const d = this.dados, vs = d.versoes || [], sel = vs.find((v) => v.desc === this.fcSel) || vs[0];
      if (!sel) return;
      if (areaId != null) {
        const pa = this.versaoPorArea(sel), x = (pa || []).find((z) => z.id === String(areaId));
        if (x) this.abrirEscopo(x.dd, "forecast", () => this.abrirNoD("plano", null, x.fc > x.orc ? "acima" : "abaixo"), x.id);
        return;
      }
      this.abrirEscopo(sel.dd, "forecast", () => this.abrirNoD("plano", plano));
    },
    abrirArea(id) { this.areaAberta = this.areaAberta === String(id) ? "" : String(id); this.render(); },

    /* ---------------- Centros e planos ---------------- */
    abaCentros() {
      const b = this.baseAbas(), D = b.o.D, gasto = this.ordCentros === "gasto", cmp = this.cmp();
      const pc = (v, b) => (b && Math.abs(this.C().reais(b)) >= 500 ? v / Math.abs(b) : null);
      const chaves = [(x) => x.nome, (x) => (cmp ? x.ref : x.rb), (x) => (cmp ? x.rb : x.n), (x) => x.v, (x) => pc(x.v, x.rb)];
      const ord = (l, id) => this.ordPor(id, l, chaves, (x, y) => gasto ? ((cmp ? y.ref : y.n) || 0) - ((cmp ? x.ref : x.n) || 0) : Math.abs(y.v) - Math.abs(x.v));
      const cab = (t) => cmp ? [t, `Orç. ${String(this.ano).slice(2)}`, this.esc(this.rotAnt(true)), "Var.", "%"] : [t, `Orç. até ${this.mesAte()}`, `Realizado até ${this.mesAte()}`, "Var.", "%"];
      const vals = (x) => cmp ? [this.fM(x.ref), this.fM(x.rb)] : [this.fM(x.rb), this.fM(x.n)];
      const rowsC = [];
      ord(D.dims.centro.todos || [], "ctC").slice(0, 40).forEach((x) => {
        const ab = !!this.ctAbertos[x.nome];
        rowsC.push(Object.assign([`<span class="oab-seta" title="Ver os planos na tabela" onclick="event.stopPropagation();${NOME}.abrirCt(${this.esc(JSON.stringify(String(x.nome)))})">${ab ? "▾" : "▸"}</span> ${this.esc(this.nomeCurto(x.nome))}${this.tags(x)}`].concat(vals(x)).concat([this.fV(x.v), this.fP(x.v, x.rb)]), { on: `${NOME}.abrirItem('centro', ${this.esc(JSON.stringify(String(x.nome)))})`, tit: "Abrir a análise rápida do centro", cls: ab ? "g" : "" }));
        if (ab) this.planosDoNo(x.no).slice(0, 10).forEach((p) => rowsC.push(Object.assign([this.esc(p.nome)].concat(cmp ? [this.fM(p.n), this.fM(p.o)] : [this.fM(p.o), this.fM(p.n)]).concat([this.fV(p.n - p.o), this.fP(p.n - p.o, p.o)]), { cls: "sub", on: `${NOME}.janelaCentroPlano(${this.esc(JSON.stringify(String(x.nome)))}, ${this.esc(JSON.stringify(String(p.nome)))})`, tit: "Meses e títulos deste plano no centro" })));
      });
      const rowsP = ord(D.dims.plano.todos || [], "ctP").slice(0, 40).map((x) => Object.assign([this.esc(x.nome) + this.tags(x)].concat(vals(x)).concat([this.fV(x.v), this.fP(x.v, x.rb)]), { on: `${NOME}.abrirItem('plano', ${this.esc(JSON.stringify(String(x.nome)))})`, tit: "Centros e títulos deste plano" }));
      const bt = (k, t) => `<button type="button" class="oab-btn ${this.ordCentros === k ? "on" : ""}" onclick="${NOME}.ordCentros='${k}';${NOME}.ordTab=Object.assign({}, ${NOME}.ordTab, { ctC: null, ctP: null });${NOME}.render()">${t}</button>`;
      return `<div class="oab-nota">${bt("desvio", "Maior desvio")}${bt("gasto", "Maior gasto")} &nbsp; Clique no centro ou no plano para abrir a análise rápida (até os títulos pagos); a seta ▸ mostra os planos do centro aqui na tabela.</div>`
        + `<div class="oab-g2">${this.card("Centros de custo", this.tab(cab("Centro"), rowsC, "", "ctC"), `${(D.dims.centro.todos || []).length} centros · os 40 primeiros`)}${this.card("Planos financeiros", this.tab(cab("Plano"), rowsP, "", "ctP"), `${(D.dims.plano.todos || []).length} planos · os 40 primeiros`)}</div>`;
    },
    abrirCt(nome) { this.ctAbertos = Object.assign({}, this.ctAbertos, { [nome]: !this.ctAbertos[nome] }); this.render(); },
    /** Planos de um nó (centro › grupo › plano), com orçado e pago até o corte da tela. */
    planosDoNo(no) {
      const out = {};
      const anda = (l) => (l || []).forEach((y) => {
        if (y.tipo === "plano") { const n = this.nums(y, null), k = y.codigo || y.nome, cmp = this.cmp(); const o = out[k] = out[k] || { nome: this.nomePlanoAbas(k), o: 0, n: 0 }; o.o += cmp ? n.ant : n.orcAte; o.n += cmp ? n.orcAno : n.pagoAte; return; }
        anda(y.filhos);
      });
      anda(no && no.filhos ? no.filhos : []);
      return Object.values(out).sort((x, y) => Math.abs(y.n - y.o) - Math.abs(x.n - x.o));
    },
    nomePlanoAbas(cod) {
      // nomes vindos das linhas lidas (orçado, forecast e realizado); cada leitura ou recorte é olhado uma vez só
      const N = this._nomesPl = this._nomesPl && this._nomesPl.vistos ? this._nomesPl : { m: {}, vistos: new WeakSet() };
      if (!N.m[cod] && this.dados && !N.vistos.has(this.dados)) {
        N.vistos.add(this.dados);
        (this.planosDaTela() || []).forEach((z) => { const n = String(z.label || "").replace(/^\d+\s*-\s*/, "").trim(); if (n && !N.m[z.id]) N.m[z.id] = n; });
      }
      return N.m[cod] || cod;
    },

    /* ---------------- Acompanhamento mensal (reunião com o Vitor, 15/12/2026) ----------------
       Demonstrativo sem gráfico nem cores: uma linha por item da quebra; por mês duas colunas e a variação; no fim o YTD e
       o total do ano. Serve ao realizado × orçado, ao orçado × ano anterior (Comparar) e ao forecast × orçado. */
    /** Linhas { nome, x[12], y[12], on } de uma quebra numa árvore; x = 1ª coluna (null = sem valor no mês), y = 2ª. */
    linhasQuebra(qual, a, kx, ky, corteX, areas) {
      const arr = (no, k) => (no && Array.isArray(no[k]) ? no[k] : new Array(12).fill(0));
      const mk = (nome, no, on) => ({ nome, x: arr(no, kx).map((v, i) => (corteX == null || i < corteX ? v || 0 : null)), y: arr(no, ky).map((v) => v || 0), on });
      const ab = (q, nome) => `${NOME}.abrirItem('${q}', ${this.esc(JSON.stringify(String(nome)))})`;
      if (qual === "area") return (areas || []).map((z) => mk(z.nome, z.no, z.on));
      if (qual === "empresa") return (a.empresas || []).map((e) => mk(this.nomeCurto(e.nome), e, ab("empresa", e.nome)));
      if (qual === "produto") return (a.produtos || []).map((x) => mk(x.nome, x, ab("produto", x.nome)));
      if (qual === "centro") return (a.centros || []).map((x) => mk(x.nome, x, ab("centro", x.nome)));
      if (qual === "grupo") { // Grupo do DFC (16/12/2026, no lugar de Área): soma o primeiro nível de grupo de cada centro e produto
        const g = {};
        const vai = (l) => (l || []).forEach((y) => {
          if (y.tipo === "grupo") { const k = y.nome, o = g[k] = g[k] || { [kx]: new Array(12).fill(0), [ky]: new Array(12).fill(0) }; arr(y, kx).forEach((v, i) => { o[kx][i] += v || 0; }); arr(y, ky).forEach((v, i) => { o[ky][i] += v || 0; }); return; }
          if (y.tipo !== "plano") vai(y.filhos);
        });
        vai((a.centros || []).concat(a.produtos || []));
        return Object.keys(g).sort().map((k) => mk(k, g[k], ab("grupo", k)));
      }
      // plano: soma as folhas pelo código (centros e produtos)
      const out = {};
      const anda = (l) => (l || []).forEach((y) => {
        if (y.tipo === "plano") { const k = y.codigo || y.nome, o = out[k] = out[k] || { k, x: new Array(12).fill(0), y: new Array(12).fill(0) }; arr(y, kx).forEach((v, i) => { o.x[i] += v || 0; }); arr(y, ky).forEach((v, i) => { o.y[i] += v || 0; }); return; }
        anda(y.filhos);
      });
      anda((a.centros || []).concat(a.produtos || []));
      return Object.values(out).map((o) => { const nome = this.nomePlanoAbas(o.k); return { nome, x: o.x.map((v, i) => (corteX == null || i < corteX ? v : null)), y: o.y, on: ab("plano", nome) }; });
    },
    /** Tabela do demonstrativo. op: { linhas, total, r1, r2, corte (YTD; 0 = sem), inv (var = 2ª − 1ª), rotT1, rotT2 }. */
    tabelaMes(op) {
      const s = (l, i0, i1, k) => l[k].slice(i0, i1).reduce((t, v) => t + (v || 0), 0);
      const fim = (l) => l.x.reduce((t, v, i) => t + (v == null ? l.y[i] || 0 : v), 0); // mês sem a 1ª coluna entra pela 2ª (fechamento estimado)
      const vv = (x, y) => (op.inv ? y - x : x - y);
      const c = op.corte || 0;
      const peq = (l) => l.x.every((v) => Math.abs(this.kR(v || 0)) < 0.5) && l.y.every((v) => Math.abs(this.kR(v || 0)) < 0.5);
      // ordem pelo título (16/12/2026): nome, YTD e Total do ano (os meses não ordenam)
      const oid = op.ordId, chaves = [(l) => l.nome, (l) => s(l, 0, c, "x"), (l) => s(l, 0, c, "y"), (l) => vv(s(l, 0, c, "x"), s(l, 0, c, "y")), (l) => fim(l), (l) => s(l, 0, 12, "y"), (l) => vv(fim(l), s(l, 0, 12, "y"))];
      const padrao = (p, q) => (s(q, 0, 12, "y") + fim(q)) - (s(p, 0, 12, "y") + fim(p));
      const ls = oid ? this.ordPor(oid, op.linhas.filter((l) => !peq(l)), chaves, padrao) : op.linhas.filter((l) => !peq(l)).sort(padrao);
      const th = (i, txt, cls, extra) => (oid ? this.thOrd(oid, i, txt, cls, extra) : `<th class="${cls}"${extra || ""}>${txt}</th>`);
      const subK = (i0) => th(i0, op.r1, "ini k") + th(i0 + 1, op.r2, "k") + th(i0 + 2, "Var.", "k");
      const cel = (x, y, alt) => x == null ? `<td class="ini${alt}">–</td><td class="${alt}">${this.fM(y)}</td><td class="${alt}">–</td>` : `<td class="ini${alt}">${this.fM(x)}</td><td class="${alt}">${this.fM(y)}</td><td class="${alt}">${this.fV(vv(x, y))}</td>`;
      const linha = (l, cls) => `<tr${cls ? ` class="${cls}"` : ""}${l.on ? ` onclick="${l.on}" title="Abrir a análise rápida"` : ""}><td class="stk">${cls === "tot" ? "<b>Total</b>" : this.esc(l.nome)}</td>${l.x.map((x, i) => cel(x, l.y[i], i % 2 ? " a" : "")).join("")}${c ? cel(s(l, 0, c, "x"), s(l, 0, c, "y"), " k") : ""}${cel(fim(l), s(l, 0, 12, "y"), " k")}</tr>`;
      const sub = `<th class="ini">${op.r1}</th><th>${op.r2}</th><th>Var.</th>`;
      const subA = (cl) => sub.replace(/<th( class="ini")?>/g, (m0, ini) => `<th class="${ini ? "ini " : ""}${cl}">`);
      return `<div class="oab-mesw"><table class="oab-t oab-mes2"><thead><tr>${th(0, op.rotQ, "stk", ' rowspan="2"')}${MES.map((mm, i) => `<th colspan="3" class="ini${i % 2 ? " a" : ""}">${mm}</th>`).join("")}${c ? `<th colspan="3" class="ini k">YTD <small>jan a ${MES[c - 1]}</small></th>` : ""}<th colspan="3" class="ini k">Total do ano</th></tr>
        <tr class="h2">${MES.map((mm, i) => subA(i % 2 ? "a" : "")).join("")}${c ? subK(1) : ""}${th(4, op.rotT1 || op.r1, "ini k")}${th(5, op.rotT2 || op.r2, "k")}${th(6, "Var.", "k")}</tr></thead>
        <tbody>${ls.map((l) => linha(l)).join("") || `<tr><td colspan="99" style="text-align:center;padding:16px">Sem valores.</td></tr>`}${linha(op.total, "tot")}</tbody></table></div>`;
    },
    botoesQuebra(campo) {
      const qb = (k, t) => `<button type="button" class="oab-btn ${this[campo] === k ? "on" : ""}" onclick="${NOME}.${campo}='${k}';${NOME}.render()">${t}</button>`;
      return `<span class="oab-mini" style="margin-right:6px">Ver por</span>${qb("empresa", "Empresa")}${qb("grupo", "Grupo do DFC")}${qb("produto", "Produto")}${qb("centro", "Centro de custo")}${qb("plano", "Plano financeiro")}`;
    },
    rotQuebra(k) { return { empresa: "Empresa", area: "Área", grupo: "Grupo do DFC", produto: "Produto", centro: "Centro de custo", plano: "Plano financeiro" }[k] || "Item"; },
    /** Gráfico Evolução mensal e a tabela Orçado / Realizado / Var. do total (em cima do demonstrativo; pedido do Marcelo, 15/12/2026). */
    graficoMes() {
      const b = this.baseAbas(), tot = b.o.a.total, c = this.corteTela(), cOf = Number(this.dados.corte) || 0, mA = this.mesAndamento();
      const O = (tot.ref || []).slice(), N = (tot.n || []).map((v, i) => (i < c ? v : null));
      if (this.cmp()) return this.graficoMesCmp(O, (tot.ant || []).slice());
      const mx = Math.max(1, ...O, ...N.filter((v) => v != null));
      const graf = `<div class="oab-gr" style="height:260px">${O.map((v, i) => `<div class="oab-col"><div class="oab-bars"><div class="oab-bo" style="height:${(v / mx) * 100}%" title="Orçado ${this.fM(v)}"><em>${this.fM(v)}</em></div><div class="oab-bn" style="height:${((N[i] || 0) / mx) * 100}%" title="Realizado ${N[i] == null ? "–" : this.fM(N[i])}">${N[i] ? `<em>${this.fM(N[i])}</em>` : ""}</div></div><div class="oab-m">${MES[i]}</div></div>`).join("")}</div>
        <div class="oab-leg"><i style="background:#cfccc4"></i>Orçado <i style="background:#1b8253"></i>Realizado</div>`;
      const soma = (a, i0, i1) => a.slice(i0, i1).reduce((s, v) => s + (v || 0), 0);
      const tabT = this.tab([""].concat(MES).concat(["Total"]), [
        ["Orçado"].concat(O.map((v) => this.fM(v))).concat([this.fM(soma(O, 0, 12))]),
        ["Realizado"].concat(N.map((v) => (v == null ? "–" : this.fM(v)))).concat([this.fM(soma(N, 0, 12))]),
        ["Var."].concat(O.map((v, i) => (N[i] == null ? (i === mA ? "em and." : "–") : this.fV(N[i] - v)))).concat([this.fV(soma(N, 0, c) - soma(O, 0, c))])
      ], "oab-mat");
      return this.card("Evolução mensal", graf, `${this.uTxt()} · ${this.ano}`)
        + this.card("Mês a mês", `<div style="overflow-x:auto">${tabT}</div>`, c ? `Var. do Total = até ${MES[c - 1]}` : "");
    },
    /** O mesmo com o Comparar ligado: orçado do ano × ano anterior (realizado até o corte dele + forecast depois). */
    graficoMesCmp(O, A) {
      const f = this.dados.antFech, cA = f.corte, ano = Number(this.ano), aa = String(ano - 1).slice(2);
      const mx = Math.max(1, ...O, ...A);
      const corA = (i) => (i < cA ? "#1b8253" : "#a7d7bd"); // realizado em verde, como no resto da tela (16/12/2026)
      const graf = `<div class="oab-gr" style="height:260px">${O.map((v, i) => `<div class="oab-col"><div class="oab-bars"><div class="oab-bo" style="height:${(v / mx) * 100}%" title="Orçado ${ano}: ${this.fM(v)}"><em>${this.fM(v)}</em></div><div class="oab-bn" style="height:${((A[i] || 0) / mx) * 100}%;background:${corA(i)}" title="${ano - 1} (${i < cA ? "realizado" : "forecast " + this.esc(f.versao)}): ${this.fM(A[i])}">${A[i] ? `<em>${this.fM(A[i])}</em>` : ""}</div></div><div class="oab-m">${MES[i]}</div></div>`).join("")}</div>
        <div class="oab-leg"><i style="background:#cfccc4"></i>Orçado ${ano} <i style="background:#1b8253"></i>${ano - 1} realizado${cA < 12 ? ` <i style="background:#a7d7bd"></i>${ano - 1} forecast ${this.esc(f.versao)} (${cA === 11 ? "dez" : MES[cA] + " a dez"})` : ""}</div>`;
      const soma = (a) => a.reduce((s, v) => s + (v || 0), 0);
      const tabT = this.tab([""].concat(MES).concat(["Total"]), [
        [`Orçado ${ano}`].concat(O.map((v) => this.fM(v))).concat([this.fM(soma(O))]),
        [this.esc(this.colAnt())].concat(A.map((v) => this.fM(v))).concat([this.fM(soma(A))]),
        ["Var."].concat(O.map((v, i) => this.fV(v - (A[i] || 0)))).concat([this.fV(soma(O) - soma(A))]),
        ["%"].concat(O.map((v, i) => this.fP(v - (A[i] || 0), A[i]))).concat([this.fP(soma(O) - soma(A), soma(A))])
      ], "oab-mat");
      return this.card(`Evolução mensal <small>${this.uTxt()} · orçado ${ano} × ${this.esc(this.colAnt())}</small>`, graf)
        + this.card("Mês a mês", `<div style="overflow-x:auto">${tabT}</div>`, `${aa}: ${this.esc(this.origemAnt())}`);
    },
    abaMes() {
      const b = this.baseAbas(), a = b.o.a, d = this.dados, c = this.corteTela(), cmp = this.cmp(), q = this.mesQuebra;
      const aa = String(this.ano).slice(2);
      const areas = d.areas ? (cmp ? this.areasN() : d.areas).map((ar) => ({ nome: ar.nome, no: ar.o, on: `${NOME}.janelaArea('${ar.id}')` })) : null;
      const op = cmp
        ? { kx: "ref", ky: "ant", corteX: null, r1: `Orç. ${aa}`, r2: this.esc(this.rotAnt(true)), corte: 0 }
        : { kx: "n", ky: "ref", corteX: c, r1: "Real", r2: "Orç.", corte: c, rotT1: "Fech. est.", rotT2: "Orç. ano" };
      const linhas = q === "area" && !areas ? [] : this.linhasQuebra(q, a, op.kx, op.ky, op.corteX, areas);
      const total = this.linhasQuebra("area", a, op.kx, op.ky, op.corteX, [{ nome: "Total", no: a.total }])[0];
      const tabela = this.tabelaMes(Object.assign({ linhas, total, rotQ: this.rotQuebra(q), ordId: "mes" }, op));
      const nota = cmp ? `Orçado de ${this.esc(this.ano)} × ${this.esc(this.colAnt())} (${this.esc(this.origemAnt())}), mês a mês.`
        : c ? `Realizado × orçado, mês a mês. Mês sem realizado mostra só o orçado. <b>YTD</b> = jan a ${MES[c - 1]}; <b>Fech. est.</b> = realizado até ${MES[c - 1]} + orçado dos meses seguintes.` : `${this.esc(this.ano)} ainda não tem mês realizado: aparece só o orçado. Ligue “Comparar com ${Number(this.ano) - 1}” para ver o ano anterior.`;
      return this.graficoMes() + this.card(`Acompanhamento mensal por quebra <small>${this.uTxt()} · clique na linha para a análise rápida</small><span style="float:right;font-weight:400">${this.botoesQuebra("mesQuebra")}</span>`,
        `<p class="oab-mini" style="margin:0 0 8px">${nota}</p>${q === "area" && !areas ? `<div class="oab-mini">Separando por área…</div>` : ""}${tabela}`);
    },

    /* ---------------- Forecast ---------------- */
    abaForecast() {
      const d = this.dados, b = this.baseAbas();
      if (!b.f) return `<div class="oab-car">Não há forecast de ${this.esc(this.ano)}.</div>`;
      if (!d.versoes) return `<div class="oab-car">${d.versoesErro ? "Não consegui ler as versões: " + this.esc(d.versoesErro) : this.esc(this._versPasso || "Lendo as versões do forecast…")}</div>`;
      const vs = d.versoes;
      const sel = vs.find((v) => v.desc === this.fcSel) || vs[0];
      const iSel = vs.indexOf(sel), ant = vs[iSel + 1] || null;
      const comp = this.fcComp === "anterior" && ant ? ant : null;
      const t = this.nums(b.o.a.total, null), orcAno = t.orcAno;
      const chips = vs.map((v, i) => `<button type="button" class="oab-chip ${v === sel ? "on" : ""}" onclick="${NOME}.fcSel=${this.esc(JSON.stringify(v.desc))};${NOME}.render()">${this.esc(v.rot)}${i === 0 ? " <small>atual</small>" : ""}</button>`).join("");
      const cb = (k, txt, ok) => `<button type="button" class="oab-btn ${this.fcComp === k ? "on" : ""}" ${ok ? "" : "disabled"} onclick="${NOME}.fcComp='${k}';${NOME}.render()">${txt}</button>`;
      const refT = comp ? comp.tot : orcAno, refRot = comp ? `forecast ${comp.rot}` : `orçado ${this.ano}`;
      const cards = `<div class="oab-bigs" style="margin-bottom:12px">${this.big("Orçado do ano", this.fMi(orcAno), "jan a dez")}${this.big(`Forecast ${this.esc(sel.rot)}`, this.fMi(sel.tot), `realizado até ${sel.kReal ? MES[sel.kReal - 1] : "–"} + previsão depois`)}${this.big("Revisão contra o orçado", this.fMi(sel.tot - orcAno).replace("R$ -", "− R$ "), this.fP(sel.tot - orcAno, orcAno), sel.tot <= orcAno ? "bom" : "ruim")}${ant ? this.big(`Contra o forecast ${this.esc(ant.rot)}`, this.fMi(sel.tot - ant.tot).replace("R$ -", "− R$ "), "quanto mudou de uma versão para a outra", sel.tot <= ant.tot ? "bom" : "ruim") : ""}</div>`;
      const mx = Math.max(1, orcAno, ...vs.map((v) => v.tot));
      const ev = `<div class="oab-ev">${[{ rot: "Orçado", tot: orcAno, orc: true }].concat(vs.slice().reverse()).map((v) => `<div class="oab-evc" ${v.orc ? "" : `onclick="${NOME}.fcSel=${this.esc(JSON.stringify(v.desc))};${NOME}.render()"`} title="${this.esc(v.rot)}: ${this.fM(v.tot)}"><div class="oab-evb ${v === sel ? "on" : v === comp ? "cp" : ""}" style="height:${(v.tot / mx) * 100}%;${v.orc ? "background:#cfccc4" : ""}"><em>${this.fM(v.tot)}</em></div><span>${this.esc(v.rot)}</span></div>`).join("")}</div><div class="oab-leg">${this.uTxt()} · forecast do ano em cada versão, no mesmo recorte da tela · clique numa barra para escolher</div>`;
      // revisões por plano: versão escolhida × orçado ou × forecast anterior
      const ps = this.planosVersao(sel), pc = comp ? this.planosVersao(comp) : null;
      const rev = Object.keys(Object.assign({}, ps, pc || {})).map((k) => { const a = ps[k] || { nome: (pc[k] || {}).nome, fc: 0, orc: 0 }, r = pc ? ((pc[k] || {}).fc || 0) : a.orc; return { nome: a.nome || (pc && pc[k] && pc[k].nome) || k, r, fc: a.fc, v: a.fc - r }; })
        .filter((x) => Math.abs(this.kR(x.v)) >= 0.5).sort((x, y) => Math.abs(y.v) - Math.abs(x.v)).slice(0, 12);
      const pcF = (v, b) => (b && Math.abs(this.C().reais(b)) >= 500 ? v / Math.abs(b) : null);
      const revO = this.ordPor("fcP", rev, [(x) => x.nome, (x) => x.r, (x) => x.fc, (x) => x.v], () => 0); // as 12 maiores, na ordem do título (16/12/2026)
      const revT = !rev.length ? `<div class="oab-mini">Nenhum plano mudou entre as duas versões.</div>` : this.tab(["Plano", comp ? `Forecast ${this.esc(comp.rot)}` : "Orçado do ano", `Forecast ${this.esc(sel.rot)}`, "Revisão"], revO.map((x) => Object.assign([this.esc(x.nome), this.fM(x.r), this.fM(x.fc), this.fV(x.v)], { on: `${NOME}.janelaForecast(${this.esc(JSON.stringify(String(x.nome)))})`, tit: `Centros e meses deste plano no forecast ${sel.rot}` })), "", "fcP");
      // por área
      const pa = this.versaoPorArea(sel), pac = comp && pa ? this.versaoPorArea(comp) : null;
      let areaT;
      if (!pa) areaT = `<div class="oab-mini">Separando por área…</div>`;
      else {
        const zs = pa.map((x, i) => ({ x, r: pac ? pac[i].fc : x.orc })).filter((z) => Math.abs(this.kR(z.r)) >= 0.5 || Math.abs(this.kR(z.x.fc)) >= 0.5);
        const rows = this.ordPor("fcA", zs, [(z) => z.x.nome, (z) => z.r, (z) => z.x.fc, (z) => z.x.fc - z.r, (z) => pcF(z.x.fc - z.r, z.r)], (p, q) => Math.abs(q.x.fc - q.r) - Math.abs(p.x.fc - p.r))
          .map(({ x, r }) => Object.assign([this.esc(x.nome), this.fM(r), this.fM(x.fc), this.fV(x.fc - r), this.fP(x.fc - r, r)], { on: `${NOME}.janelaForecast(null, '${x.id}')`, tit: `Planos desta área no forecast ${sel.rot}` }));
        const sr = pa.reduce((s, x, i) => s + (pac ? pac[i].fc : x.orc), 0), sf = pa.reduce((s, x) => s + x.fc, 0);
        rows.push(Object.assign(["<b>Total</b>", this.fM(sr), this.fM(sf), this.fV(sf - sr), this.fP(sf - sr, sr)], { cls: "tot" }));
        areaT = this.tab(["Área", comp ? `Forecast ${this.esc(comp.rot)}` : "Orçado do ano", `Forecast ${this.esc(sel.rot)}`, "Revisão", "%"], rows, "", "fcA");
      }
      return this.card("Qual forecast ver?", `<div class="oab-chips">${chips}</div><div style="margin-top:10px;font-size:13px;color:#475569">Comparar com: ${cb("orcado", `Orçado ${this.esc(this.ano)}`, true)}${cb("anterior", ant ? `Forecast anterior (${this.esc(ant.rot)})` : "Forecast anterior", !!ant)}</div>`)
        + cards + `<div class="oab-g2">${this.card("Como o forecast do ano mudou", ev, "uma barra por versão")}${this.card(`Maiores revisões por plano <small>forecast ${this.esc(sel.rot)} × ${this.esc(refRot)}</small>`, revT, this.uTxt())}</div>`
        + this.card(`Forecast ${this.esc(sel.rot)} por área <small>× ${this.esc(refRot)}</small>`, areaT, this.uTxt())
        + this.mesForecast(sel);
    },
    /** Acompanhamento mensal Forecast (reunião com o Vitor, 15/12/2026): orçado × forecast da versão escolhida, mês a mês. */
    mesForecast(sel) {
      const q = this.fcQuebra, a = sel.a;
      let areas = null;
      if (q === "area") {
        const pa = this.versaoPorArea(sel);
        if (pa) areas = pa.map((x) => { if (!x._t) x._t = this.comDados(x.dd, () => this.comModo("forecast", () => this.montar().total)); return { nome: x.nome, no: x._t, on: `${NOME}.janelaForecast(null, '${x.id}')` }; });
      }
      const linhas = q === "area" && !areas ? [] : this.linhasQuebra(q, a, "ref", "n", null, areas);
      const total = this.linhasQuebra("area", a, "ref", "n", null, [{ nome: "Total", no: a.total }])[0];
      const tabela = this.tabelaMes({ linhas, total, rotQ: this.rotQuebra(q), r1: "Orçado", r2: `Forecast`, inv: true, corte: 0, ordId: "mesFc" });
      return this.card(`Acompanhamento mensal Forecast <small>orçado ${this.esc(this.ano)} × forecast ${this.esc(sel.rot)} · ${this.uTxt()}</small><span style="float:right;font-weight:400">${this.botoesQuebra("fcQuebra")}</span>`,
        `<p class="oab-mini" style="margin:0 0 8px">Forecast ${this.esc(sel.rot)} = realizado até ${sel.kReal ? MES[sel.kReal - 1] : "–"} + previsão da área nos meses seguintes. <b>Var.</b> = forecast − orçado (▲ vermelho: vai gastar mais que o orçado).</p>${q === "area" && !areas ? `<div class="oab-mini">Separando por área…</div>` : ""}${tabela}`);
    }
  });

  /* ---------------- Relatório para a diretoria (15/12/2026, plano aprovado pelo Marcelo) ----------------
     Documento de 2 páginas (no máximo 3 com o que o usuário acrescentar): números e tabelas montados aqui, frases do
     IntegrA (/api/pergunte, acao "relatorio-diretoria", o mesmo assistente da tela). O texto se edita na folha; tabelas e
     números ficam travados. Rascunho só neste navegador (localStorage), nada no banco. PDF = cada folha como imagem A4. */
  const REL_CSS = `.rd-bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:10px 14px;margin-bottom:12px}.rd-bar .info{font-size:12px;color:#64748b;margin-left:auto;text-align:right}.rd-b{padding:7px 14px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;font-size:13px;cursor:pointer}.rd-b:disabled{opacity:.5;cursor:default}.rd-b.p{background:#105436;color:#fff;border-color:#105436;font-weight:600}.rd-b.o{background:#f97316;color:#fff;border-color:#f97316;font-weight:600}.rd-b.on{background:#e8f5ee;border-color:#1b8253;color:#105436;font-weight:600}
.rd-aviso{background:#fef3c7;border:1px solid #f59e0b;color:#92400e;border-radius:10px;padding:8px 12px;margin-bottom:12px;font-size:13px}
.rd-doc{background:#e5e7eb;padding:24px;border-radius:12px;display:flex;flex-direction:column;align-items:center;gap:20px;overflow-x:auto}.rd-pg{width:794px;min-width:794px;height:1123px;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.15);padding:46px 52px 40px;position:relative;font-family:Inter,Arial,sans-serif;color:#1e293b;font-size:12.5px;line-height:1.5;overflow:hidden}.rd-pg.cheia{outline:3px solid #f59e0b}
.rd-cab{display:flex;justify-content:space-between;align-items:flex-start;background:#105436;color:#fff;margin:-46px -52px 16px;padding:16px 52px 14px}.rd-cab h1{font-size:21px;margin:1px 0 3px;color:#fff}.rd-mini{font-size:10px;letter-spacing:.08em;color:#bbf7d0;font-weight:700}.rd-sub{font-size:11px;color:#dcfce7}.rd-data{font-size:11px;color:#dcfce7;white-space:nowrap;padding-top:2px}
.rd-ks{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:12px}.rd-k{border:1px solid #e2e8f0;border-left:4px solid #94a3b8;border-radius:6px;padding:8px 10px;background:#fff}.rd-k.bom{border-left-color:#1b8253;background:#ecf7f1}.rd-k.ruim{border-left-color:#dc2626}.rd-k span{display:block;font-size:10.5px;color:#64748b}.rd-k b{display:block;font-size:18px;color:#0f172a}.rd-k small{font-size:10px;color:#64748b}.rd-k.bom small{color:#15803d;font-weight:600}.rd-k.ruim small{color:#b91c1c;font-weight:600}
.rd-sec{margin-bottom:12px;position:relative}.rd-sec h2{font-size:14.5px;color:#105436;margin:0 0 6px;border-bottom:1px solid #e2e8f0;padding-bottom:3px;display:flex;justify-content:space-between;align-items:center}.rd-sec p{margin:0 0 8px}.rd-ul,.rd-ol{margin:0;padding-left:18px}.rd-ul li,.rd-ol li{margin-bottom:6px}
.rd-t{width:100%;border-collapse:collapse;font-size:11px;margin-bottom:6px}.rd-t th{background:#f1f5f9;color:#475569;text-align:right;padding:4px 6px;font-weight:600;white-space:nowrap}.rd-t td{text-align:right;padding:3.5px 6px;border-bottom:1px solid #f1f5f9;white-space:nowrap}.rd-t th:first-child,.rd-t td:first-child{text-align:left;white-space:normal}.rd-t tr.tot td{background:#105436;color:#fff;font-weight:700}.rd-t tr.tot td span{color:#fff!important}.rd-td td.rd-ct{text-align:left;white-space:normal;color:#334155}.rd-td th:last-child{text-align:left}
.rd-gr{display:flex;gap:6px;height:90px;align-items:stretch}.rd-gc{flex:1;display:flex;flex-direction:column}.rd-gb{flex:1;display:flex;gap:2px;align-items:flex-end}.rd-gb i{flex:1;display:block;border-radius:2px 2px 0 0}.rd-gc span{text-align:center;font-size:10px;color:#64748b}.rd-leg{font-size:10px;color:#64748b;margin-top:4px}.rd-leg i{display:inline-block;width:9px;height:9px;margin:0 3px 0 8px;vertical-align:-1px}
.rd-2{display:grid;grid-template-columns:1.1fr 1fr;gap:16px;align-items:end}.rd-ev{display:flex;gap:4px;height:110px;align-items:flex-end;padding-top:14px}.rd-evc{flex:1;height:100%;display:flex;flex-direction:column;justify-content:flex-end;text-align:center}.rd-evc div{position:relative;border-radius:3px 3px 0 0}.rd-evc em{position:absolute;top:-13px;left:50%;transform:translateX(-50%);font-size:8.5px;font-style:normal;color:#334155;white-space:nowrap}.rd-evc span{font-size:8.5px;color:#64748b}
.rd-rod{position:absolute;left:52px;right:52px;bottom:22px;display:flex;justify-content:space-between;gap:12px;font-size:9.5px;color:#94a3b8;border-top:1px solid #e2e8f0;padding-top:6px}
.rd-x,.rd-sx,.rd-add{display:none}.rd-edit .rd-pg{height:auto;min-height:1123px;padding-bottom:70px}.rd-edit .rd-ed{outline:1px dashed #93c5fd;border-radius:3px;padding:1px 22px 1px 3px;position:relative;background:#f8fbff}.rd-edit .rd-ed:focus{outline:2px solid #2563eb;background:#fff}.rd-edit .rd-x{display:block;position:absolute;right:3px;top:0;color:#dc2626;cursor:pointer;font-weight:700;user-select:none}.rd-edit .rd-sx{display:inline;font-size:10.5px;color:#dc2626;font-weight:500;cursor:pointer;user-select:none}.rd-edit .rd-add{display:inline-block;font-size:11px;color:#1d4ed8;border:1px dashed #93c5fd;border-radius:4px;padding:1px 8px;margin-top:4px;cursor:pointer;user-select:none}
.rd-tb{display:inline-flex;gap:4px;align-items:center;font-size:12px;color:#475569;padding-left:8px;border-left:1px solid #e2e8f0}.rd-tb button{border:1px solid #cbd5e1;border-radius:4px;padding:2px 8px;background:#fff;cursor:pointer;font-size:12px}.rd-lock{font-size:11px;color:#64748b}
.rd-ini{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:28px;text-align:center;color:#475569}.rd-ini h3{margin:0 0 6px;color:#105436}.rd-ini ul{display:inline-block;text-align:left;margin:10px 0 16px;font-size:13px}`;
  const H_PG = 1123, TOPO = 46, LIM_PG = H_PG - 76; // altura útil da folha (sem o rodapé)
  const escB = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/&lt;(\/?)b&gt;/g, "<$1b>");

  Object.assign(A, {
    relChave() { const s = (this.areasSel || []).filter((x) => x !== "__nenhum__"); return `orc-relatorio|${this.ano}|${s.length ? s.slice().sort().join(",") : this.dept || "TODOS"}`; },
    relLer() { try { return JSON.parse(localStorage.getItem(this.relChave()) || "null"); } catch (e) { return null; } },
    relGravar(r) { try { localStorage.setItem(this.relChave(), JSON.stringify(r)); } catch (e) { /* navegador sem espaço: segue sem rascunho */ } },
    nomeAreaRel() { const p = this.rotProd(true); return this.nomeAreaRelSo() + (p ? " · " + p : ""); },
    nomeAreaRelSo() {
      // áreas escolhidas no seletor das abas (15/12/2026): o relatório lê só elas
      const s = (this.areasSel || []).filter((x) => x !== "__nenhum__"), nomeDe = (id) => ((this.cadDep && this.cadDep.departamentos || []).find((y) => String(y.id) === String(id)) || {}).nome || "Área";
      if (s.length === 1) return nomeDe(s[0]);
      if (s.length === 2) return `${nomeDe(s[0])} e ${nomeDe(s[1])}`;
      if (s.length > 2) return `${s.length} áreas`;
      if (this.dept && this.dept !== "TODOS") return ((this.cadDep && this.cadDep.departamentos || []).find((y) => String(y.id) === String(this.dept)) || {}).nome || "Área";
      return this.deptsPermitidos() ? "Todas as minhas áreas" : "Todas as áreas";
    },
    /** Justificativa mais recente da área para cada um dos 5 planos do Relatório: { <código>: { ...justificativa, nomePlano } }.
     * Vale a do ano da tela, até o mês do corte, dos departamentos do recorte (todos quando a tela está em Todos). */
    async justRel() {
      const J = window.OrionNovoJustificativas, out = {};
      if (!J || !J.lista) return out;
      let l = [];
      try { l = await J.lista(); } catch (e) { return out; }
      const s = (this.areasSel || []).filter((x) => x !== "__nenhum__");
      const deps = s.length ? s : (this.dept && this.dept !== "TODOS" ? [String(this.dept)] : this.deptsPermitidos());
      const c = this.corteTela(), ate = `${this.ano}-${String(c || 12).padStart(2, "0")}`, dig = (x) => String(x || "").replace(/\D/g, "");
      this.planosRel().forEach((x) => {
        const cod = dig(x.codigo);
        if (!cod) return;
        const j = l.filter((y) => dig(y.plano) === cod && String(y.mes).slice(0, 4) === String(this.ano) && String(y.mes) <= ate && (!deps || deps.map(String).indexOf(String(y.departamentoId)) >= 0))
          .sort((a, b) => String(b.mes).localeCompare(String(a.mes)) || String(b.alterado_em || b.em).localeCompare(String(a.alterado_em || a.em)))[0];
        if (j) out[cod] = Object.assign({}, j, { nomePlano: x.nome });
      });
      return out;
    },
    /** Os 5 planos com maior desvio até o corte (a tabela do documento e a lista que vai para o IntegrA). */
    planosRel() { const b = this.baseAbas(); return (b.o.D.dims.plano.todos || []).slice().sort((x, y) => Math.abs(y.v) - Math.abs(x.v)).slice(0, 5); },

    async gerarRelatorio() {
      const r0 = this.relLer();
      if (r0 && r0.editado && !confirm("Gerar de novo apaga as suas edições deste relatório. Continuar?")) return;
      if (this.dados && this.dados.incompleto) { this._relErro = `O realizado não carregou inteiro (${this.dados.incompleto}). Clique em Tentar de novo no topo e gere depois.`; return this.render(); }
      const IA = window.OrionAnaliseIA, ctx = IA && IA.contexto();
      if (!ctx) return;
      this._relGerando = true; this._relErro = ""; this.render();
      try {
        const planos = this.planosRel().map((x) => x.nome);
        // justificativas das áreas para os 5 planos (16/12/2026, item 5 aprovado): o IntegrA resume a explicação da área
        const just = await this.justRel();
        ctx.justificativas_da_area = Object.keys(just).map((k) => ({ plano: just[k].nomePlano, departamento: just[k].departamento, mes: just[k].mes, causa: just[k].causa, explicacao: just[k].texto }));
        // números grandes do documento já calculados (teste de 15/12/2026: somando de cabeça, o IntegrA errou o fechamento por R$ 0,1 mi)
        const b = this.baseAbas(), t = this.nums(b.o.a.total, b.f && b.f.a.total), mil = (c) => Math.round(this.C().reais(c || 0) / 1000); // inteiro, como na tabela do documento
        ctx.numeros_do_documento = { unidade: "R$ mil", ate: this.mesAte() || "nenhum mês", orcado_do_ano: mil(t.orcAno), orcado_ate_o_corte: mil(t.orcAte), pago_ate_o_corte: mil(t.pagoAte),
          variacao_ate_o_corte: mil(t.v), variacao_pct: t.orcAte ? Math.round(t.v / Math.abs(t.orcAte) * 1000) / 10 : null, orcado_que_falta_no_ano: mil(t.orcFalta),
          fechamento_estimado: mil(t.fech), fechamento_menos_orcado_do_ano: mil(t.fech - t.orcAno), forecast_atual: t.fc == null ? null : mil(t.fc), forecast_menos_orcado_do_ano: t.fc == null ? null : mil(t.fc - t.orcAno), saldo_do_ano: mil(t.saldo),
          tabela_da_secao_2: this.dados.areas && this.dados.areas.length > 1 ? "por área (departamento)" : "por empresa (a tela está numa área só)" };
        const resp = await fetch("/api/pergunte", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "relatorio-diretoria", contexto: ctx, planos }) });
        const j = await resp.json().catch(() => ({}));
        if (!resp.ok || !j.texto) throw new Error(j.erro || "Não consegui escrever o relatório agora.");
        j.texto.just = just; // vai junto no rascunho: a tabela da seção 3 mostra a explicação da área
        const html = this.montarRelatorio(j.texto);
        this.relGravar({ texto: j.texto, html, original: html, geradoEm: new Date().toISOString(), corte: this.corteTela(), editado: false, info: j.custo_usd != null ? `${j.segundos} s · US$ ${String(j.custo_usd).replace(".", ",")}` : "" });
        this._relHist = [];
      } catch (e) { this._relErro = e.message || String(e); }
      this._relGerando = false;
      if (this.abaN === "relatorio") this.render();
    },
    /** Monta as páginas (a paginação fina é feita depois, na tela, por paginarRel). */
    montarRelatorio(tx) {
      const b = this.baseAbas(), d = this.dados, C = this.C(), t = this.nums(b.o.a.total, b.f && b.f.a.total), fM = (c) => this.fM(c), fV = (c) => this.fV(c);
      const mi = (c) => (C.reais(c || 0) / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      const c = this.corteTela(), cOf = Number(d.corte) || 0, aa = String(this.ano).slice(2);
      const ed = (h) => `<div class="rd-ed">${escB(h)}<span class="rd-x" contenteditable="false" title="Tirar este trecho">×</span></div>`;
      const sec = (k, tit, corpo, lista) => `<section class="rd-sec" data-k="${k}"><h2>${tit}<span class="rd-sx" contenteditable="false" title="Tirar a seção inteira">× tirar seção</span></h2>${corpo}<span class="rd-add" contenteditable="false" data-lista="${lista ? 1 : 0}">+ parágrafo</span></section>`;
      const li = (l, tag) => `<${tag} class="rd-${tag}">${(l || []).map((x) => `<li>${ed(x)}</li>`).join("")}</${tag}>`;
      const kpi = (r, v, s, cl) => `<div class="rd-k ${cl || ""}"><span>${r}</span><b>${v}</b><small>${s}</small></div>`;
      const nf = c > cOf ? ` (${MES[cOf]}–${MES[c - 1]} ainda não fechados)` : "";
      const cab = `<div class="rd-cab"><div><div class="rd-mini">MOURA LEITE · CONTROLADORIA</div><h1>Situação do orçamento ${this.esc(this.ano)}</h1><div class="rd-sub">${this.esc(this.nomeAreaRel())} · realizado até ${c ? MES[c - 1] + "/" + aa : "–"}${nf} · ${this.unid === "mi" ? "R$ milhões" : "R$ mil"} quando não indicado</div></div><div class="rd-data">${new Date().toLocaleDateString("pt-BR")}</div></div>`;
      const ks = `<div class="rd-ks">${kpi("Orçado do ano", this.fMi(t.orcAno), "jan a dez")}${kpi(`Realizado até ${this.mesAte() || "–"}`, this.fMi(t.pagoAte), `de ${this.fMi(t.orcAte)} orçados (${t.orcAte ? Math.round(t.pagoAte / t.orcAte * 100) : 0}%)`)}${t.fc != null ? kpi(`Forecast ${this.esc(this.rotForecast())}`, this.fMi(t.fc), `${this.fP(t.fc - t.orcAno, t.orcAno)} contra o orçado`) : ""}${kpi("Fechamento estimado", this.fMi(t.fech), `${this.fMi(Math.abs(t.orcAno - t.fech))} ${t.fech <= t.orcAno ? "abaixo" : "acima"} do orçado`, t.fech <= t.orcAno ? "bom" : "ruim")}</div>`;
      const O = b.o.a.total.ref || [], N = b.o.a.total.n || [], mx = Math.max(1, ...O, ...N.slice(0, c));
      const graf = `<div class="rd-gr">${O.map((o, i) => `<div class="rd-gc"><div class="rd-gb"><i style="height:${(o / mx * 100).toFixed(1)}%;background:#cfccc4"></i><i style="height:${i < c ? (N[i] / mx * 100).toFixed(1) : 0}%;background:#1b8253"></i></div><span>${MES[i]}</span></div>`).join("")}</div><div class="rd-leg"><i style="background:#cfccc4"></i>Orçado <i style="background:#1b8253"></i>Realizado (R$ mil por mês${nf ? "; " + nf.replace(/[()]/g, "").trim() : ""})</div>`;
      // por área (ou por empresa, quando o recorte é uma área só)
      let tabA;
      const linhaN = (nome, n) => `<tr><td>${this.esc(nome)}</td><td>${fM(n.orcAno)}</td>${t.fc != null ? `<td>${fM(n.fc)}</td>` : ""}<td>${fM(n.orcAte)}</td><td>${fM(n.pagoAte)}</td><td>${fV(n.v)}</td><td>${this.fP(n.v, n.orcAte)}</td></tr>`;
      const porArea = d.areas && d.areas.length > 1;
      const itens = porArea ? d.areas.map((x) => ({ nome: x.nome, n: x.n })) : (b.o.a.empresas || []).map((e) => ({ nome: this.nomeCurto(e.nome), n: this.nums(e, b.idxF[e.id]) }));
      const lst = itens.filter((x) => Math.abs(C.reais(x.n.orcAte)) >= 500 || Math.abs(C.reais(x.n.pagoAte)) >= 500 || Math.abs(C.reais(x.n.orcAno)) >= 500).sort((x, y) => Math.abs(y.n.v) - Math.abs(x.n.v)).slice(0, 15);
      tabA = `<table class="rd-t"><thead><tr><th>${porArea ? "Área" : "Empresa"}</th><th>Orçado do ano</th>${t.fc != null ? `<th>Forecast</th>` : ""}<th>Orç. até ${this.mesAte()}</th><th>Realizado até ${this.mesAte()}</th><th>Var.</th><th>%</th></tr></thead><tbody>${lst.map((x) => linhaN(x.nome, x.n)).join("")}<tr class="tot">${linhaN("Total", t).slice(4, -5)}</tr></tbody></table>`;
      const pls = this.planosRel(), causas = tx.desvios || [];
      const causa = (x, i) => { const k = causas.find((z) => norm(z.plano) === norm(x.nome)) || causas[i] || {}; return k.causa || ""; };
      // Explicação (16/12/2026, item 5): a da área quando ela justificou o plano; senão a do IntegrA, com selo
      const just = tx.just || {}, jDe = (x) => just[String(x.codigo || "").replace(/\D/g, "")];
      const dm = (iso) => { const z = iso ? new Date(iso) : null; return z && !isNaN(z) ? z.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : ""; };
      const selo = (t, area) => `<span class="rd-selo" contenteditable="false" style="display:inline-block;margin-top:2px;padding:0 6px;border-radius:8px;font-size:9px;font-weight:700;${area ? "background:#dcfce7;color:#166534" : "background:#f1f5f9;color:#64748b"}">${t}</span>`;
      const expl = (x, i) => { const j = jDe(x); return j ? ed(this.esc(j.texto || j.causa || "")) + selo(`Área · ${this.esc(j.departamento || "")} · ${dm(j.alterado_em || j.em)}`, true) : ed(causa(x, i)) + selo("IA · sem justificativa da área", false); };
      const nJ = pls.filter((x) => jDe(x)).length;
      const tabD = `<table class="rd-t rd-td"><thead><tr><th>Plano</th><th>Var. até ${this.mesAte()}</th><th>%</th><th>Explicação</th></tr></thead><tbody>${pls.map((x, i) => `<tr><td><b>${this.esc(x.nome)}</b></td><td>${fV(x.v)}</td><td>${this.fP(x.v, x.rb)}</td><td class="rd-ct">${expl(x, i)}</td></tr>`).join("")}</tbody></table>`;
      // forecast
      let fc = "";
      if (t.fc != null) {
        const vs = d.versoes || [];
        let tabF = "", evo = "";
        if (vs.length > 1) {
          const v0 = vs[0], v1 = vs[1], p0 = this.planosVersao(v0), p1 = this.planosVersao(v1);
          const rev = Object.keys(Object.assign({}, p0, p1)).map((k) => ({ n: (p0[k] || p1[k]).nome, a: (p1[k] || {}).fc || 0, f: (p0[k] || {}).fc || 0 })).map((x) => Object.assign(x, { v: x.f - x.a })).filter((x) => Math.abs(this.kR(x.v)) >= 0.5).sort((x, y) => Math.abs(y.v) - Math.abs(x.v)).slice(0, 3);
          if (rev.length) tabF = `<table class="rd-t"><thead><tr><th>Plano</th><th>Forecast ${this.esc(v1.rot)}</th><th>Forecast ${this.esc(v0.rot)}</th><th>Revisão</th></tr></thead><tbody>${rev.map((x) => `<tr><td>${this.esc(x.n)}</td><td>${fM(x.a)}</td><td>${fM(x.f)}</td><td>${fV(x.v)}</td></tr>`).join("")}</tbody></table>`;
          const mxv = Math.max(t.orcAno, ...vs.map((v) => v.tot));
          evo = `<div><div class="rd-ev">${[{ rot: "Orçado", tot: t.orcAno, o: 1 }].concat(vs.slice().reverse()).map((v) => `<div class="rd-evc"><div style="height:${(v.tot / mxv * 100).toFixed(1)}%;background:${v.o ? "#cfccc4" : v === v0 ? "#1b8253" : "#94a3b8"}"><em>${fM(v.tot)}</em></div><span>${this.esc(v.rot)}</span></div>`).join("")}</div><div class="rd-leg">Forecast do ano em cada versão (R$ mi)</div></div>`;
        }
        fc = sec("forecast", "4. Forecast", ed(tx.forecast_frase) + (tabF || evo ? `<div class="rd-2">${tabF || "<div></div>"}${evo}</div>` : ""));
      }
      const rod = `<div class="rd-rod"><span>Integra · Acompanhamento por área · números de ${this.calcEm ? this.calcEm.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : new Date().toLocaleDateString("pt-BR")} · texto com o IntegrA</span><span class="rd-np"></span></div>`;
      const corpo = cab + ks
        + sec("resumo", "1. Resumo executivo", li(tx.resumo, "ul"), true)
        + `<section class="rd-sec" data-k="grafico"><h2>Orçado × realizado por mês<span class="rd-sx" contenteditable="false">× tirar seção</span></h2>${graf}</section>`
        + sec("area", `2. Onde está o desvio (por ${porArea ? "área" : "empresa"})`, ed(tx.area_frase) + tabA)
        + sec("desvios", `3. Os ${pls.length} maiores desvios por plano <span contenteditable="false" style="font-size:10px;font-weight:600;color:${nJ ? "#166534" : "#64748b"};margin-left:8px">${nJ} de ${pls.length} desvios explicados pela área</span>`, tabD)
        + fc
        + sec("riscos", (fc ? "5" : "4") + ". Riscos", li(tx.riscos, "ul"), true)
        + sec("proximos", (fc ? "6" : "5") + ". Próximos passos e pedidos à diretoria", li(tx.proximos, "ol"), true);
      return `<div class="rd-pg">${corpo}${rod}</div>`;
    },
    /** Redistribui cabeçalho e seções pelas folhas (até 3); marca a última se passar. */
    paginarRel(doc) {
      if (!doc) return 0;
      // mede no jeito do PDF (sem os botões e contornos da edição); na edição a folha cresce para caber os botões
      const edit = doc.classList.contains("rd-edit");
      doc.classList.remove("rd-edit");
      const blocos = [];
      doc.querySelectorAll(".rd-pg").forEach((p) => [...p.children].forEach((c) => { if (!c.classList.contains("rd-rod")) blocos.push(c); }));
      const rodHtml = (doc.querySelector(".rd-rod") || {}).outerHTML || "";
      doc.innerHTML = "";
      const nova = () => { const p = document.createElement("div"); p.className = "rd-pg"; p.innerHTML = rodHtml; doc.appendChild(p); return p; };
      let pg = nova();
      blocos.forEach((bk) => {
        pg.insertBefore(bk, pg.querySelector(".rd-rod"));
        if (bk.offsetTop + bk.offsetHeight > LIM_PG && bk.offsetTop > TOPO + 5) { pg = nova(); pg.insertBefore(bk, pg.querySelector(".rd-rod")); }
      });
      const pgs = [...doc.querySelectorAll(".rd-pg")];
      pgs.forEach((p, i) => { const s = p.querySelector(".rd-np"); if (s) s.textContent = `${i + 1} / ${pgs.length}`; const ult = [...p.children].filter((c) => !c.classList.contains("rd-rod")).pop(); p.classList.toggle("cheia", !!ult && ult.offsetTop + ult.offsetHeight > LIM_PG); });
      if (edit) doc.classList.add("rd-edit");
      return pgs.length;
    },
    abaRelatorio() {
      if (!document.getElementById("rd-css")) { const s = document.createElement("style"); s.id = "rd-css"; s.textContent = REL_CSS; document.head.appendChild(s); }
      const d = this.dados, b = this.baseAbas(), r = this.relLer();
      const faltam = [!d.areas && !d.areasErro ? "a separação por área" : "", b.f && !d.versoes && !d.versoesErro ? "as versões do forecast" : ""].filter(Boolean);
      if (b.f && !d.versoes && !d._versLendo && !d.versoesErro) setTimeout(() => this.carregarVersoes(), 50);
      const prep = faltam.length ? `Preparando ${faltam.join(" e ")}…` : "";
      const btGerar = `<button type="button" class="rd-b o" ${this._relGerando || prep ? "disabled" : ""} onclick="${NOME}.gerarRelatorio()">${this._relGerando ? "Escrevendo… (até 30 s)" : r ? "✦ Gerar de novo" : "✦ Gerar relatório"}</button>`;
      const erro = this._relErro ? `<div class="rd-aviso" style="background:#fee2e2;border-color:#fca5a5;color:#991b1b">${this.esc(this._relErro)}</div>` : "";
      if (!r) return erro + `<div class="rd-ini"><h3>Relatório para a diretoria</h3><div>O IntegrA escreve, com os números desta tela, um documento de 2 páginas:</div><ul><li>resumo executivo e os 4 números do ano</li><li>onde está o desvio (por área) e os 5 maiores desvios com a causa provável</li><li>forecast, riscos e próximos passos</li></ul><div style="margin-bottom:12px">Depois você edita o texto, tira ou acrescenta trechos e baixa em PDF.</div>${btGerar}<div class="oab-mini" style="margin-top:8px">${prep || "Conta como 1 pergunta ao IntegrA."}</div></div>`;
      const ed = !!this._relEditando, hist = (this._relHist || []).length;
      const mudou = r.corte !== this.corteTela();
      const quando = new Date(r.geradoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      const tb = ed ? `<span class="rd-tb"><button type="button" onmousedown="event.preventDefault();document.execCommand('bold')"><b>B</b></button><button type="button" onmousedown="event.preventDefault();document.execCommand('italic')"><i>I</i></button><span class="rd-lock">🔒 tabelas e números vêm da tela</span></span>` : "";
      setTimeout(() => this.ligarRel(), 0);
      return erro + (mudou ? `<div class="rd-aviso">Os números da tela mudaram desde este relatório (gerado em ${quando}). Gere de novo para atualizar as tabelas e o texto.</div>` : "")
        + `<div class="rd-bar">${btGerar}<button type="button" class="rd-b ${ed ? "on" : ""}" onclick="${NOME}.editarRel()">${ed ? "✓ Concluir edição" : "✎ Editar"}</button>${tb}<button type="button" class="rd-b" ${hist ? "" : "disabled"} onclick="${NOME}.desfazerRel()">↶ Desfazer</button><button type="button" class="rd-b" ${r.editado ? "" : "disabled"} onclick="${NOME}.originalRel()">Voltar ao texto gerado</button><button type="button" class="rd-b p" onclick="${NOME}.pdfRelatorio()">${this._relPdf ? "Gerando PDF…" : "⬇ Baixar PDF"}</button>
          <span class="info">Texto do IntegrA de ${quando}${r.info && this.ehAdmin() ? " · " + this.esc(r.info) : ""} · <span id="rd-npag"></span> · rascunho salvo neste navegador</span></div>
          <div class="rd-doc ${ed ? "rd-edit" : ""}" id="rd-doc">${r.html}</div>`;
    },
    /** Liga edição, paginação e gravação do rascunho na folha desenhada. */
    ligarRel() {
      const doc = document.getElementById("rd-doc");
      if (!doc || doc._lig) return;
      doc._lig = true;
      const ed = !!this._relEditando;
      doc.querySelectorAll(".rd-ed").forEach((e) => { e.contentEditable = ed ? "true" : "false"; });
      const np = this.paginarRel(doc), info = document.getElementById("rd-npag");
      if (info) info.innerHTML = np > 3 ? `<b style="color:#b45309">${np} páginas: passou de 3, tire algum trecho</b>` : `${np} de no máximo 3 páginas`;
      if (!ed) return;
      let tm = null;
      const salvar = (estrutura) => {
        const r = this.relLer(); if (!r) return;
        if (estrutura) { (this._relHist = this._relHist || []).push(r.html); if (this._relHist.length > 30) this._relHist.shift(); }
        doc.querySelectorAll(".rd-ed").forEach((e) => e.removeAttribute("contenteditable"));
        r.html = doc.innerHTML; r.editado = r.html !== r.original;
        doc.querySelectorAll(".rd-ed").forEach((e) => { e.contentEditable = "true"; });
        this.relGravar(r);
      };
      doc.addEventListener("focusin", (ev) => { if (ev.target.classList && ev.target.classList.contains("rd-ed")) { const r = this.relLer(); if (r) { (this._relHist = this._relHist || []).push(r.html); } } });
      doc.addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(() => { salvar(false); const n = this.paginarRel(doc); if (info) info.innerHTML = n > 3 ? `<b style="color:#b45309">${n} páginas: passou de 3, tire algum trecho</b>` : `${n} de no máximo 3 páginas`; }, 700); });
      doc.addEventListener("click", (ev) => {
        const el = ev.target;
        if (el.classList.contains("rd-x")) { const blk = el.closest("li") || el.closest(".rd-ed"); salvar(true); if (el.closest("td")) el.closest(".rd-ed").innerHTML = '<span class="rd-x" contenteditable="false">×</span>'; else blk.remove(); salvar(false); this.render(); }
        else if (el.classList.contains("rd-sx")) { salvar(true); el.closest(".rd-sec").remove(); salvar(false); this.render(); }
        else if (el.classList.contains("rd-add")) {
          salvar(true);
          const sec = el.closest(".rd-sec"), lista = sec.querySelector(".rd-ul,.rd-ol"), novo = '<div class="rd-ed">Escreva aqui<span class="rd-x" contenteditable="false">×</span></div>';
          if (lista) lista.insertAdjacentHTML("beforeend", `<li>${novo}</li>`); else el.insertAdjacentHTML("beforebegin", novo);
          salvar(false); this.render();
          setTimeout(() => { const e = [...document.querySelectorAll("#rd-doc .rd-ed")].filter((x) => x.textContent.startsWith("Escreva aqui")).pop(); if (e) { e.focus(); const s = window.getSelection(), rg = document.createRange(); rg.selectNodeContents(e.firstChild); s.removeAllRanges(); s.addRange(rg); } }, 30);
        }
      });
    },
    editarRel() { this._relEditando = !this._relEditando; this.render(); },
    desfazerRel() { const r = this.relLer(), h = this._relHist || []; if (!r || !h.length) return; r.html = h.pop(); r.editado = r.html !== r.original; this.relGravar(r); this.render(); },
    originalRel() { const r = this.relLer(); if (!r || !confirm("Voltar ao texto que o IntegrA escreveu? As suas edições serão perdidas.")) return; (this._relHist = this._relHist || []).push(r.html); r.html = r.original; r.editado = false; this.relGravar(r); this.render(); },
    async pdfRelatorio() {
      const doc = document.getElementById("rd-doc");
      if (!doc || this._relPdf) return;
      this._relPdf = true;
      const estava = doc.classList.contains("rd-edit");
      try {
        if (!window.html2canvas) throw new Error("O gerador de PDF não carregou. Recarregue a página.");
        if (!window.jspdf || !window.jspdf.jsPDF) throw new Error("O gerador de PDF não carregou. Recarregue a página.");
        doc.classList.remove("rd-edit");
        const pdf = new window.jspdf.jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
        const pgs = [...doc.querySelectorAll(".rd-pg")];
        for (let i = 0; i < pgs.length; i++) {
          pgs[i].classList.remove("cheia");
          const cv = await window.html2canvas(pgs[i], { scale: 2, backgroundColor: "#ffffff", useCORS: true, logging: false });
          if (i) pdf.addPage();
          pdf.addImage(cv.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, 210, 297);
        }
        const area = this.nomeAreaRel().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
        pdf.save(`Orcamento-${this.ano}-${area}-${new Date().toISOString().slice(0, 10)}.pdf`);
      } catch (e) { alert(e.message || String(e)); }
      if (estava) doc.classList.add("rd-edit");
      this._relPdf = false;
      this.paginarRel(doc);
    }
  });

  // na Análise livre, a barra das abas novas fica em cima da tela de antes
  if (A._abasOk) return; // carregado uma vez só (não embrulhar duas vezes)
  A._abasOk = true;
  const htmlAbasAreaVelho = A.htmlAbasArea;
  A.htmlAbasArea = function () {
    this.estilosAbas();
    // Análise livre só com o Detalhamento (pedido do Marcelo, 15/12/2026): o Resumo das abas já faz esse papel
    if (this.abaN === "livre") this.aba = "detalhe";
    let h = htmlAbasAreaVelho.call(this);
    if (this.abaN === "livre") h = h.replace(/<button[^>]*setAba\('resumo'\)[^>]*>Resumo<\/button>/, "");
    return `<div class="oab">${this.topoAbas()}${this.barraAbas()}</div>` + h;
  };
  // Atualizar ou trocar de ano nas abas desliga o "Comparar com" (a comparação das abas é lida à parte, carregarAntFech)
  const calcularVelho = A.calcular;
  A.calcular = function () {
    if (this.abaN !== "livre") this.comAnt = false;
    // guarda o ano que sai (só o último), para a comparação do ano seguinte reaproveitar (15/12/2026)
    const d = this.dados;
    if (d && !this.carregando && d.pagoL && d.brutos && this._anosLidos !== null) this._anosLidos = { [this.chaveLida(Number(d.ano), d.depts, d.tipo, d.empresas)]: d };
    else if (this._anosLidos === null) this._anosLidos = {};
    return calcularVelho.apply(this, arguments);
  };
  // Análise livre (16/12/2026): desenha no recorte das áreas escolhidas, como as outras abas (sem ler de novo)
  const renderVelho = A.render;
  A.render = function () {
    if (this.abaN === "livre" && !this._escopo && this.dados) {
      const d = this.dados;
      if (!this.carregando && d.brutos && !d.areas && !d._areasLendo && !d.areasErro) setTimeout(() => this.carregarAreas(), 50);
      const s = this.dadosSel();
      if (s && s !== d) return this.comDados(s, () => renderVelho.apply(this, arguments));
    }
    return renderVelho.apply(this, arguments);
  };
  // os títulos da janela, abertos da Análise livre, saem só das áreas escolhidas (o recorte guarda quais são em _recorte)
  const titulosVelho = A.titulosDoPlano;
  A.titulosDoPlano = function () {
    const s = this.abaN === "livre" && !this._escopo ? this.dadosSel() : null;
    return s && s !== this.dados ? this.comDados(s, () => titulosVelho.apply(this, arguments)) : titulosVelho.apply(this, arguments);
  };
  // fora da Análise livre, "abrir no Detalhamento" vira a análise rápida
  const irDetalheVelho = A.irDetalhe;
  // com áreas escolhidas, a janela rápida aberta pelo clique usa o recorte (15/12/2026)
  const abrirItemVelho = A.abrirItem;
  A.abrirItem = function (qual, nome) { return this.noRecorte(() => abrirItemVelho.call(this, qual, nome)); };
  const janelaFcVelha = A.janelaForecast;
  A.janelaForecast = function (plano, areaId) { return this.noRecorte(() => janelaFcVelha.call(this, plano, areaId)); };
  A.irDetalhe = function (qual, termo) { if (this.abaN === "livre") return irDetalheVelho.call(this, qual, termo); return this.abrirItem(qual === "plano" ? "plano" : qual, termo); };
})();
