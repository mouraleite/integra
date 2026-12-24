/* 15/12/2026: Jurídico › Circularização auditoria.
   Junta numa lista só os processos para a carta de circularização da auditoria:
   - Cobrança: clientes sub judice (Sienge "S" ou marcados sub judice no Integra), em que a empresa cobra o cliente;
   - Relacionamento: processos da tela Jurídico › Processos (tabela processos_contra).
   Gera o Excel "Planilha dos processos contingentes" para o advogado preencher a probabilidade de perda
   (Provável / Possível / Remota, padrão CPC 25), o valor estimado, o depósito judicial e o success fee. */
(function () {
  const UF_TJ = { "01": "AC", "02": "AL", "03": "AP", "04": "AM", "05": "BA", "06": "CE", "07": "DF", "08": "ES", "09": "GO", "10": "MA", "11": "MT", "12": "MS", "13": "MG", "14": "PA",
    "15": "PB", "16": "PR", "17": "PE", "18": "PI", "19": "RJ", "20": "RN", "21": "RS", "22": "RO", "23": "RR", "24": "SC", "25": "SE", "26": "SP", "27": "TO" };
  const UF_TRT = { "01": "RJ", "02": "SP", "03": "MG", "04": "RS", "05": "BA", "06": "PE", "07": "CE", "08": "PA", "09": "PR", "10": "DF", "11": "AM", "12": "SC", "13": "PB", "14": "RO",
    "15": "SP", "16": "MA", "17": "ES", "18": "GO", "19": "AL", "20": "SE", "21": "RN", "22": "PI", "23": "MT", "24": "MS" };
  const NATUREZA_J = { "1": "STF", "2": "CNJ", "3": "STJ", "4": "Cível federal", "5": "Trabalhista", "6": "Eleitoral", "7": "Militar", "8": "Cível", "9": "Militar estadual" };

  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fold = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const brl = (v) => num(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  /** UF e natureza pelo número CNJ (NNNNNNN-DD.AAAA.J.TR.OOOO). */
  /** Nome do empreendimento: nome já vindo do Sienge, ou pelo código do centro de custo. */
  function nomeEmp(nome, cc) {
    let n = String(nome || "").trim();
    if (!n && cc != null && cc !== "" && typeof window.getCostCenterName === "function") { try { n = String(window.getCostCenterName(cc) || ""); } catch (e) {} }
    n = n.replace(/^(?:C\.C\.\s*)?(?:\d+\s*-\s*)+/i, "").trim();
    const cod = String(cc == null ? "" : cc).replace(/\D/g, "");
    return n ? (cod ? cod + " - " : "") + n.toUpperCase() : "";
  }
  /* 15/12/2026: coluna Unidade = centro de custo + unidade ("13200 - 01-01"). */
  // 15/12/2026: empresa do grupo ("1 - MOURA LEITE …") aparece só com o ID; nome completo no título da célula.
  const idEmpresa = (t) => { const m = /^(\d+)\s*-\s*\S/.exec(String(t || "").trim()); return m ? m[1] : t; };
  const ccDe = (l) => String(l.cc || (String(l.emp || "").match(/^\d+/) || [""])[0] || "");
  // 15/12/2026: ID da nossa empresa no processo (Cobrança: autor; Relacionamento: o lado que tem o código da empresa).
  const empresaId = (l) => { if (l.autorId) return l.autorId; const r = idEmpresa(l.reu), a = idEmpresa(l.autor); return /^\d+$/.test(r) ? r : /^\d+$/.test(a) ? a : ""; };
  const CFG_EXCL = "circularizacao_excluidos";
  const unidadeTxt = (l) => { const cc = ccDe(l), u = String(l.unidade || "").trim(); return cc && u ? cc + " - " + u : u || cc; };
  function infoCnj(numero) {
    const d = String(numero || "").replace(/\D/g, "");
    if (d.length !== 20) return { uf: "", natureza: "" };
    const j = d.charAt(13), tr = d.substr(14, 2);
    const uf = j === "8" ? (UF_TJ[tr] || "") : j === "5" ? (UF_TRT[tr] || "") : "";
    return { uf, natureza: NATUREZA_J[j] || "" };
  }
  function formatarCnj(numero) {
    const d = String(numero || "").replace(/\D/g, "");
    if (d.length !== 20) return String(numero || "");
    return `${d.substr(0, 7)}-${d.substr(7, 2)}.${d.substr(9, 4)}.${d.charAt(13)}.${d.substr(14, 2)}.${d.substr(16, 4)}`;
  }

  const App = {
    linhas: [],
    carregando: false,
    erro: "",
    filtro: { origem: "", busca: "", encerrados: false, kpi: "", verExcl: false },
    excl: {},
    // 15/12/2026: data de referência da posição (padrão: último dia do ano corrente).
    ref: new Date().getFullYear() + "-12-31",
    ordem: { k: "valor", desc: true },
    etapa: "",

    init() {
      this.render();
      this.carregar();
    },

    root() { return document.getElementById("circularizacao-root"); },

    /** Empreendimento a partir do título (contrato de venda no Sienge), para as linhas que vieram sem ele. Guarda no navegador. */
    async completarEmps() {
      // 15/12/2026: unidade e centro de custo pelo título: estoque (em lote) e, faltando, contrato de venda no Sienge.
      const K = "circ_unid_por_titulo";
      let cache = {};
      try { cache = JSON.parse(localStorage.getItem(K) || "{}") || {}; } catch (e) { cache = {}; }
      const tit = (l) => String(l.titulo || "").split(/[,\s]+/)[0];
      const falta = (l) => tit(l) && (!ccDe(l) || !l.unidade);
      const aplica = (l, x) => { if (!x) return; if (!l.cc && x.cc) l.cc = String(x.cc); if (!l.unidade && x.unidade) l.unidade = x.unidade; if (!l.emp && x.emp) l.emp = x.emp; };
      (this.linhas || []).filter(falta).forEach((l) => aplica(l, cache[tit(l)]));
      this.render();
      const pend = [...new Set((this.linhas || []).filter(falta).map(tit).filter((t) => /^\d+$/.test(t)))];
      if (window.sb && pend.length) {
        for (let k = 0; k < pend.length; k += 200) {
          try {
            const r = await window.sb.from("estoque_comercial").select("receivable_bill_id, name, enterprise_id, enterprise_name").in("receivable_bill_id", pend.slice(k, k + 200));
            (r.data || []).forEach((x) => {
              const t = String(x.receivable_bill_id);
              const v = { cc: String(x.enterprise_id || ""), unidade: String(x.name || "").trim(), emp: nomeEmp(x.enterprise_name, x.enterprise_id) };
              cache[t] = v;
              (this.linhas || []).forEach((l) => { if (tit(l) === t) aplica(l, v); });
            });
          } catch (e) { /* sem o estoque: tenta o Sienge */ }
        }
        this.render();
      }
      const get = window.siengeFetchWithRetry;
      if (typeof get === "function") {
        const faltam = [...new Set((this.linhas || []).filter((l) => tit(l) && !ccDe(l)).map(tit).filter((t) => /^\d+$/.test(t)))].slice(0, 150);
        let n = 0;
        for (const t of faltam) {
          try {
            const sc = await get("/sales-contracts/" + encodeURIComponent(t), 1);
            const cc = String((sc && (sc.enterpriseId || sc.costCenterId)) || "");
            const unid = sc && Array.isArray(sc.salesContractUnits) && sc.salesContractUnits[0] ? String(sc.salesContractUnits[0].name || "") : "";
            if (cc) { const v = { cc, unidade: unid, emp: nomeEmp(sc.enterpriseName || sc.costCenterName, cc) }; cache[t] = v; (this.linhas || []).forEach((l) => { if (tit(l) === t) aplica(l, v); }); n++; }
          } catch (e) { /* sem acesso ao contrato: fica em branco */ }
          if (n && n % 10 === 0) this.render();
        }
      }
      try { localStorage.setItem(K, JSON.stringify(cache)); } catch (e) {}
      this._empsFeito = true;
      this.render();
    },

    async carregar() {
      if (this.carregando) return;
      this.carregando = true; this.erro = ""; this.etapa = "Lendo os processos e a carteira da Cobrança…"; this.pintar();
      try {
        try { const st = window.DadosNucleo && await window.DadosNucleo.lerSetting(CFG_EXCL); const d = (st && st.exists && st.exists() && st.data()) || {}; this.excl = d.ids || {}; } catch (e) { this.excl = {}; }
        // 15/12/2026: carrega a carteira da Cobrança (fila pronta do dia) quando ela ainda não está na memória.
        if (!(Array.isArray(window.rawClientList) && window.rawClientList.length) && typeof window.carregarFilaProntaDoDia === "function") {
          this.etapa = "Lendo a carteira da Cobrança…"; this.pintar();
          try { const rows = await window.carregarFilaProntaDoDia(); if (Array.isArray(rows) && rows.length) window.rawClientList = rows; } catch (e) { console.warn("[Circularização] fila", e); }
        }
        this.etapa = "Lendo os processos e os sub judice…"; this.pintar();
        const [rel, cob] = await Promise.all([this.doRelacionamento(), this.daCobranca()]);
        this.linhas = rel.concat(cob);
        this.completarEmps();
      } catch (e) {
        this.erro = (e && e.message) || String(e);
      }
      this.carregando = false;
      this.render();
    },

    /** Processos da tela Jurídico › Processos (vindos do Relacionamento). */
    async doRelacionamento() {
      const PC = window.ProcessoContraApp;
      const D = window.DadosCobranca;
      if (!PC || !D) return [];
      if (!PC.motivos || !PC.motivos.length) { try { PC.motivos = PC.motivosDoCadastro(); } catch (e) {} }
      try { await PC.carregarMotivosFluxos(); } catch (e) {}
      const itens = Array.isArray(PC.itens) && PC.itens.length ? PC.itens : await D.tabela("processos_contra").listar();
      return (itens || []).map((item) => {
        const lados = PC.nomesPartes(item);
        const fim = PC.encerrado(item);
        let fase = "";
        if (fim) fase = "Encerrado";
        else { try { const info = PC.etapaInfo(item); fase = info && info.etapa ? info.etapa.nome || "" : ""; } catch (e) {} }
        let tits = [];
        try { tits = PC.tituloLista(item) || []; } catch (e) {}
        // 15/12/2026: só o título do processo (o primeiro da lista) e a unidade dele, cada um na sua coluna.
        const t0 = tits[0] || null;
        const cnj = infoCnj(item.processo);
        return {
          origem: "Relacionamento", id: "pc-" + item.id, encerrado: fim,
          desde: String(item.createdAt || "").slice(0, 10), fimEm: fim ? String(item.encerradoEm || "").slice(0, 10) : "", faseAtual: fase,
          autor: lados.autor, reu: lados.reu, uf: cnj.uf, processo: formatarCnj(item.processo),
          assunto: (PC.nomeMotivoItem ? PC.nomeMotivoItem(item) : item.motivo) || "", fase, natureza: cnj.natureza,
          valor: num(item.valorCausa), unidade: t0 ? t0.u || "" : "", titulo: t0 ? t0.t || "" : "", cc: ""
        };
      });
    },

    /** Clientes sub judice da Cobrança (Sienge "S" e sub judice do Integra). */
    async daCobranca() {
      if (typeof window.loadSubjudiceIntegra === "function") { try { await window.loadSubjudiceIntegra(); } catch (e) {} }
      const numeros = Object.assign({}, (window.AppState && AppState.judicialProcessNumbers) || {});
      const D = window.DadosCobranca;
      if (D) {
        try { (await D.tabela("processos_judiciais").listar() || []).forEach((r) => { const c = String(r.customerId || r.id || ""); if (c && r.numero) numeros[c] = r.numero; }); } catch (e) {}
      }
      const notas = (window.AppState && AppState.judNotes) || {};
      const faseDe = (cid) => {
        const arr = (Array.isArray(notas[cid]) ? notas[cid] : []).filter((n) => n && n.type === "Judicial" && n.fase && n.fase !== "Nota Interna" && n.status !== "Cancelada");
        arr.sort((a, b) => new Date(b.date) - new Date(a.date));
        return arr.length ? String(arr[0].fase) : "";
      };
      const empresaNome = (id) => {
        if (!id) return "";
        try { if (typeof window.getCompanyName === "function") return String(window.getCompanyName(id) || ""); } catch (e) {}
        const c = ((window.AppState && AppState.companies) || []).find((x) => String(x.id) === String(id));
        return c ? String(c.name || c.nome || "") : "";
      };
      const vistos = new Set();
      const out = [];
      const add = (c, rec) => {
        const cid = String(c.customerId || "");
        const sid = String(c.saleId || "").replace(/^B-/i, "").split("-")[0];
        const chave = cid + "|" + sid;
        if (!cid || vistos.has(chave)) return;
        vistos.add(chave);
        const numero = numeros[cid] || "";
        const cnj = infoCnj(numero);
        const empId = c.companyId || (rec && rec.companyId) || "";
        const emp = [empId, empresaNome(empId)].filter(Boolean).join(" - ") || "Empresa";
        const ccId = String(c.costCenterId || c.enterpriseId || (rec && (rec.costCenterId || rec.enterpriseId)) || "").replace(/\D/g, "");
        out.push({
          origem: "Cobrança", id: "cb-" + chave, encerrado: false, cid, cc: ccId, autorId: String(empId || ""),
          autor: emp, reu: c.customerName || (rec && rec.customerName) || ("Cliente " + cid), uf: cnj.uf, processo: formatarCnj(numero),
          assunto: (c.distratado || (rec && rec.distratado)) ? "Cobrança de contrato distratado" : "Cobrança de parcelas em atraso",
          fase: faseDe(cid), natureza: cnj.natureza || "Cível", valor: num(c.overdueValue),
          unidade: c.unitName || c.unitLabel || (rec && rec.unitName) || "", titulo: sid,
          emp: nomeEmp(c.enterpriseName || c.costCenterName || (rec && rec.enterpriseName) || "", c.costCenterId || c.enterpriseId || (rec && (rec.costCenterId || rec.enterpriseId)))
        });
      };
      const lista = window.rawClientList || [];
      const ehSub = (c) => (typeof window.clientIsSubjudice === "function" ? window.clientIsSubjudice(c) : c.subjudice === "S")
        || (typeof window.clientIsSubjudiceIntegra === "function" && window.clientIsSubjudiceIntegra(c));
      lista.filter(ehSub).forEach((c) => add(c, null));
      // Marcados sub judice no Integra que a carteira carregada não trouxe.
      const bag = (window.subjudiceIntegraData && window.subjudiceIntegraData.clients) || {};
      Object.keys(bag).forEach((k) => {
        const rec = bag[k];
        if (!rec || rec.on === false) return;
        add({ customerId: rec.customerId || String(k).split("-")[0], saleId: rec.saleId || String(k).split("-").slice(1).join("-"), customerName: rec.customerName, unitName: rec.unitName, companyId: rec.companyId, distratado: rec.distratado }, rec);
      });
      this.semCarteira = !lista.length;
      // Entrada e saída do sub judice no Sienge (para a posição na data de referência).
      const ids = [...new Set(out.map((o) => o.cid))];
      if (window.sb && ids.length) {
        for (let i = 0; i < ids.length; i += 300) {
          try {
            const r = await window.sb.from("sienge_customers").select("id, subjudice_entry_date, subjudice_exit_date").in("id", ids.slice(i, i + 300));
            (r.data || []).forEach((c) => out.filter((o) => o.cid === String(c.id)).forEach((o) => {
              o.desde = String(c.subjudice_entry_date || "").slice(0, 10);
              const saida = String(c.subjudice_exit_date || "").slice(0, 10);
              if (saida && (!o.desde || saida >= o.desde)) { o.fimEm = saida; }
            }));
          } catch (e) { /* sem as datas: entra na posição */ }
        }
      }
      // 15/12/2026: fase pelas ocorrências do Jurídico da ficha do cliente (tabela jud_notes), não só pelo que está no navegador.
      if (window.sb && ids.length) {
        const porCli = {};
        for (let i = 0; i < ids.length; i += 200) {
          try {
            const r = await window.sb.from("jud_notes").select("customer_id, date, fase, type").in("customer_id", ids.slice(i, i + 200)).limit(5000);
            (r.data || []).forEach((n) => { if (!n.fase || n.fase === "Nota Interna" || (n.type && n.type !== "Judicial")) return; (porCli[String(n.customer_id)] = porCli[String(n.customer_id)] || []).push({ data: String(n.date || "").slice(0, 10), fase: String(n.fase) }); });
          } catch (e) { /* sem acesso: fica a fase local */ }
        }
        out.forEach((o) => {
          const loc = ((notas[o.cid] || []).filter((n) => n && n.type === "Judicial" && n.fase && n.fase !== "Nota Interna" && n.status !== "Cancelada").map((n) => ({ data: String(n.date || "").slice(0, 10), fase: String(n.fase) })));
          const L = (porCli[o.cid] || []).concat(loc).filter((n) => n.data);
          L.sort((a, b) => b.data.localeCompare(a.data));
          o.fases = L;
          if (L.length) o.fase = L[0].fase;
        });
      }
      out.forEach((o) => { o.faseAtual = o.fase; if (o.fimEm) o.encerrado = true; });
      return out;
    },

    /** Situação do processo na data de referência: fora (ainda não existia), ativo ou encerrado até a data. */
    naData(l) {
      const ref = this.ref;
      if (l.desde && l.desde > ref) return null;
      const enc = !!(l.fimEm && l.fimEm <= ref);
      // Cobrança: a última ocorrência do Jurídico registrada até a data de referência.
      if (l.origem === "Cobrança" && Array.isArray(l.fases) && l.fases.length && !enc) {
        const f = l.fases.find((n) => n.data <= ref);
        return Object.assign({}, l, { encerrado: false, fase: f ? f.fase : "Sem ocorrência até a data" });
      }
      return Object.assign({}, l, { encerrado: enc, fase: enc ? (l.origem === "Cobrança" ? "Saiu do sub judice" : "Encerrado") : (l.fimEm ? (l.origem === "Cobrança" ? "Sub judice na data" : "Em andamento na data") : l.faseAtual) });
    },

    base() {
      const f = this.filtro, b = fold(f.busca);
      return this.linhas.map((l) => this.naData(l)).filter(Boolean).filter((l) => (f.encerrados || !l.encerrado) && (!this.excl[l.id]) === !f.verExcl
        && (!b || fold([l.autor, l.reu, l.processo, l.assunto, unidadeTxt(l), l.titulo, l.emp].join(" ")).indexOf(b) >= 0));
    },

    filtradas() {
      const f = this.filtro;
      const L = this.base().filter((l) => (!f.origem || l.origem === f.origem) && (f.kpi !== "semnum" || !l.processo));
      const { k, desc } = this.ordem;
      const val = (l) => (k === "empresa" ? Number(empresaId(l)) || 0 : k === "valor" ? l.valor : k === "desde" ? (l.desde || "") : k === "unidade" ? fold(unidadeTxt(l)) : fold(l[k] || ""));
      return L.sort((a, b2) => { const x = val(a), y = val(b2); const c = typeof x === "number" ? x - y : String(x).localeCompare(String(y), "pt"); return desc ? -c : c; });
    },

    refBr() { return String(this.ref || "").split("-").reverse().join("/"); },

    render() {
      const root = this.root();
      if (!root) return;
      const f = this.filtro;
      root.innerHTML = `<div class="crm-card circ-topo">
          <div class="circ-cab">
            <div style="min-width:0">
              <h3 class="circ-tit">Circularização para auditoria</h3>
              <p class="circ-sub">Processos da Cobrança (sub judice) e do Relacionamento (Jurídico › Processos) na posição da data escolhida, numa planilha para o advogado informar a probabilidade de perda.</p>
            </div>
            <div class="circ-acoes">
              <label class="circ-ref" title="A auditoria usa a posição numa data, em geral o último dia do ano">Posição em<input type="date" id="circ-ref" value="${esc(this.ref)}"></label>
              <button type="button" class="btn btn-outline" id="circ-recarregar" title="Ler de novo"><i data-lucide="refresh-cw" style="width:14px;"></i> Atualizar</button>
              <button type="button" class="btn btn-primary circ-excel" id="circ-excel"><i data-lucide="file-spreadsheet" style="width:15px;"></i> Gerar Excel para o advogado</button>
            </div>
          </div>
          <div class="circ-filtros">
            <input type="search" class="form-control" id="circ-busca" placeholder="Buscar autor, réu, processo, unidade…" value="${esc(f.busca)}">
            <label class="circ-chk"><input type="checkbox" id="circ-enc"${f.encerrados ? " checked" : ""}> Incluir encerrados até a data</label>
          </div>
        </div>
        <div id="circ-lista"></div>`;
      const on = (id, ev, fn) => { const el = root.querySelector("#" + id); if (el) el.addEventListener(ev, fn); };
      on("circ-busca", "input", (e) => { this.filtro.busca = e.target.value; this.pintar(); });
      on("circ-enc", "change", (e) => { this.filtro.encerrados = e.target.checked; this.pintar(); });
      on("circ-ref", "change", (e) => { if (e.target.value) { this.ref = e.target.value; this.pintar(); } });
      on("circ-recarregar", "click", () => this.carregar());
      on("circ-excel", "click", () => this.gerarExcel());
      this.pintar();
      if (window.lucide) lucide.createIcons();
    },

    pintar() {
      const box = document.getElementById("circ-lista");
      if (!box) return;
      if (this.carregando) { box.innerHTML = `<div class="crm-card circ-load"><span class="loading-spinner" style="width:16px;height:16px;display:inline-block;vertical-align:middle;margin-right:8px;"></span>${esc(this.etapa || "Carregando…")}</div>`; return; }
      if (this.erro) { box.innerHTML = `<div class="crm-card" style="padding:20px;color:#b91c1c;">Não consegui ler: ${esc(this.erro)}</div>`; return; }
      const B = this.base();
      const L = this.filtradas();
      const soma = (arr) => arr.reduce((t, l) => t + l.valor, 0);
      const cob = B.filter((l) => l.origem === "Cobrança"), rel = B.filter((l) => l.origem === "Relacionamento"), sem = B.filter((l) => !l.processo);
      const f = this.filtro;
      const nExcl = Object.keys(this.excl || {}).length;
      const kpi = (k, rot, n, v, cls) => `<button type="button" class="circ-kpi${cls ? " " + cls : ""}${(k === "cob" && f.origem === "Cobrança") || (k === "rel" && f.origem === "Relacionamento") || (k === f.kpi && k) || (k === "tot" && !f.origem && !f.kpi) ? " on" : ""}" data-circkpi="${k}"><span>${rot}</span><strong>${n}</strong>${v != null ? `<small>${esc(brl(v))}</small>` : ""}</button>`;
      const th = (k, t, cls) => `<th class="${cls || ""}${k ? " circ-ord" : ""}"${k ? ` data-circord="${k}"` : ""}>${t}${k && this.ordem.k === k ? (this.ordem.desc ? " ▼" : " ▲") : ""}</th>`;
      const dt = (d) => (d ? String(d).split("-").reverse().join("/") : "—");
      box.innerHTML = `<div class="circ-kpis">
          ${kpi("tot", "Processos na posição", B.length, soma(B))}
          ${kpi("cob", "Cobrança (sub judice)", cob.length, soma(cob))}
          ${kpi("rel", "Relacionamento", rel.length, soma(rel))}
          ${kpi("semnum", "Sem número de processo", sem.length, null, sem.length ? "is-alerta" : "")}
        </div>
        <div class="circ-linha">Posição em <b>${esc(this.refBr())}</b> · ${L.length} processo(s) ${f.verExcl ? "excluídos" : "na tabela"}${nExcl || f.verExcl ? ` · <button type="button" class="circ-link" data-circverexcl>${f.verExcl ? "Voltar para a lista" : "Ver excluídos (" + nExcl + ")"}</button>` : ""}${this.semCarteira ? ` · <span class="circ-falta">a carteira da Cobrança não carregou hoje; entram só os sub judice marcados no Integra</span>` : ""}</div>
        <div class="cc-scroll circ-scroll"><table class="cc-table circ-tab">
          <colgroup><col style="width:64px"><col style="width:130px"><col style="width:112px"><col style="width:15%"><col style="width:17%"><col style="width:44px"><col style="width:186px"><col style="width:15%"><col style="width:13%"><col style="width:72px"><col style="width:84px"><col style="width:116px"><col style="width:36px"></colgroup>
          <thead><tr>${th("empresa", "Empresa")}${th("unidade", "Unidade")}${th("", "Origem")}${th("autor", "Autor")}${th("reu", "Réu")}<th>UF</th><th>Processo</th>${th("assunto", "Assunto")}<th>Fase na data</th>${th("titulo", "Título")}${th("desde", "Desde")}${th("valor", "Valor envolvido", "is-right")}</tr></thead>
          <tbody>${L.map((l, i) => {
            return `<tr${l.encerrado ? ' class="circ-enc"' : ""}>
            <td><b>${esc(empresaId(l) || "—")}</b></td><td title="${esc(l.emp || "")}">${esc(unidadeTxt(l) || (l.titulo && !this._empsFeito ? "…" : "—"))}</td>
            <td><span class="circ-org ${l.origem === "Cobrança" ? "is-cob" : "is-rel"}">${esc(l.origem)}</span></td>
            <td title="${esc(l.autor)}">${esc(l.autor)}</td><td title="${esc(l.reu)}">${esc(l.reu)}</td><td>${esc(l.uf || "—")}</td>
            <td class="circ-num" title="${esc(l.processo)}">${l.processo ? esc(l.processo) : `<span class="circ-falta">sem número</span>`}</td>
            <td title="${esc(l.assunto)}">${esc(l.assunto)}</td><td title="${esc(l.fase || "")}">${esc(l.fase || "—")}</td><td title="${esc(l.titulo || "")}">${esc(l.titulo || "—")}</td>
            <td>${esc(dt(l.desde))}</td><td class="is-right">${esc(brl(l.valor))}</td>
            <td class="circ-x">${f.verExcl ? `<button type="button" data-circvolta="${esc(l.id)}" title="Voltar para a circularização">↺</button>` : `<button type="button" data-circexcl="${esc(l.id)}" title="Excluir da circularização"><span class="ico-lixeira" aria-hidden="true"></span></button>`}</td>
          </tr>`; }).join("") || `<tr><td colspan="13" style="color:#64748b;text-align:center;padding:20px;">Nenhum processo com estes filtros na posição de ${esc(this.refBr())}.</td></tr>`}</tbody>
          ${L.length ? `<tfoot><tr><td colspan="11"><b>Total · ${L.length} processo(s)</b></td><td class="is-right"><b>${esc(brl(soma(L)))}</b></td><td></td></tr></tfoot>` : ""}
        </table></div>`;
      box.querySelectorAll("[data-circkpi]").forEach((b) => b.addEventListener("click", () => {
        const k = b.dataset.circkpi;
        if (k === "tot") Object.assign(this.filtro, { origem: "", kpi: "" });
        else if (k === "cob") Object.assign(this.filtro, { origem: this.filtro.origem === "Cobrança" ? "" : "Cobrança", kpi: "" });
        else if (k === "rel") Object.assign(this.filtro, { origem: this.filtro.origem === "Relacionamento" ? "" : "Relacionamento", kpi: "" });
        else Object.assign(this.filtro, { kpi: this.filtro.kpi === k ? "" : k });
        this.render();
      }));
      box.querySelectorAll("[data-circexcl],[data-circvolta]").forEach((b) => b.addEventListener("click", () => this.excluir(b.dataset.circexcl || b.dataset.circvolta, !!b.dataset.circexcl)));
      const ve = box.querySelector("[data-circverexcl]");
      if (ve) ve.addEventListener("click", () => { this.filtro.verExcl = !this.filtro.verExcl; this.pintar(); });
      box.querySelectorAll("[data-circord]").forEach((h) => h.addEventListener("click", () => {
        const k = h.dataset.circord;
        this.ordem = this.ordem.k === k ? { k, desc: !this.ordem.desc } : { k, desc: k === "valor" || k === "desde" };
        this.pintar();
      }));
    },

    /** 15/12/2026: tira (ou devolve) o processo da circularização; fica gravado para todos. */
    async excluir(id, sai) {
      if (!id) return;
      const l = this.linhas.find((x) => x.id === id);
      if (sai && !confirm("Excluir da circularização o processo de " + ((l && (l.origem === "Cobrança" ? l.reu : l.autor)) || id) + "?")) return;
      const ant = Object.assign({}, this.excl);
      if (sai) this.excl[id] = { em: new Date().toISOString(), por: (window.currentUser && (window.currentUser.nome || window.currentUser.email)) || "" };
      else delete this.excl[id];
      if (!sai && !Object.keys(this.excl).length) this.filtro.verExcl = false;
      this.pintar();
      try { await window.DadosNucleo.gravarSetting(CFG_EXCL, { ids: this.excl, atualizadoEm: new Date().toISOString() }); }
      catch (e) { this.excl = ant; this.pintar(); alert("Não foi possível gravar: " + ((e && e.message) || e)); }
    },

    async gerarExcel() {
      if (this.filtro.verExcl) { this.filtro.verExcl = false; this.pintar(); }
      const L = this.filtradas();
      if (!L.length) { alert("Nenhum processo para gerar."); return; }
      if (!window.ExcelJS) { alert("O gerador de Excel não carregou. Atualize a página e tente de novo."); return; }
      const buf = await this.montarExcel(L, window.ExcelJS);
      const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "circularizacao-processos-posicao-" + this.ref + ".xlsx";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    },

    /** Monta o .xlsx no modelo "Planilha dos processos contingentes". Devolve o buffer. */
    async montarExcel(L, ExcelJS) {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Processos", { views: [{ state: "frozen", ySplit: 5, showGridLines: false }] });
      const cols = [["Item", 6], ["Autor", 30], ["Réu", 30], ["UF", 6], ["Processo", 28], ["Assunto", 32], ["Fase do processo", 28], ["Natureza", 14],
        ["Valor envolvido", 16], ["Valor estimado", 16], ["Depósito judicial", 16], ["Valor de Success fee/Sucumbência em caso de ganho", 20], ["Probabilidade Perda", 18],
        ["Origem", 15], ["Unidade", 22], ["Título", 14], ["Desde", 12], ["Observação do advogado", 36]];
      cols.forEach(([, w], i) => { ws.getColumn(i + 1).width = w; });
      const ult = cols.length;
      const borda = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } };
            ws.getCell("A2").font = { bold: true, italic: true, size: 12 };
      ws.getCell("A2").value = "PLANILHA DOS PROCESSOS CONTINGENTES · POSIÇÃO EM " + this.refBr();
      ws.getCell("A3").value = "Posição em " + this.refBr() + " · gerada pelo Integra em " + new Date().toLocaleDateString("pt-BR") + ". Preencha as colunas em amarelo.";
      ws.getCell("A3").font = { italic: true, size: 9, color: { argb: "FF64748B" } };
      ws.mergeCells(4, 1, 4, 13);
      const ban = ws.getCell(4, 1);
      ban.value = "Advogado"; ban.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
      ban.alignment = { horizontal: "center", vertical: "middle" };
      ban.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0B2A66" } };
      ws.mergeCells(4, 14, 4, ult);
      const ban2 = ws.getCell(4, 14);
      ban2.value = "Conferência Integra"; ban2.font = { bold: true, color: { argb: "FFFFFFFF" } };
      ban2.alignment = { horizontal: "center", vertical: "middle" };
      ban2.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF475569" } };
      const cab = ws.getRow(5);
      cols.forEach(([t], i) => {
        const c = cab.getCell(i + 1);
        c.value = t; c.font = { bold: true }; c.border = borda;
        c.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFBFBFBF" } };
      });
      cab.height = 46;
      const R0 = 6;
      const moeda = '"R$" #,##0.00';
      const amarelo = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF9DB" } };
      L.forEach((l, i) => {
        const r = ws.getRow(R0 + i);
        const v = [i + 1, l.autor, l.reu, l.uf, l.processo, l.assunto, l.fase, l.natureza, l.valor, null, null, null, null, l.origem, unidadeTxt(l), l.titulo, l.desde ? l.desde.split("-").reverse().join("/") : "", null];
        v.forEach((x, k) => {
          const c = r.getCell(k + 1);
          c.value = x === "" ? null : x;
          c.border = borda;
          c.alignment = { vertical: "middle", wrapText: k === 5 || k === 6 || k === 17, horizontal: k === 0 || k === 3 ? "center" : undefined };
          if (k >= 8 && k <= 11) c.numFmt = moeda;
          if (k >= 9 && k <= 12 || k === 17) c.fill = amarelo;
        });
        r.getCell(13).dataValidation = { type: "list", allowBlank: true, formulae: ['"Remota,Possível,Provável"'], showErrorMessage: true, errorTitle: "Probabilidade", error: "Escolha Remota, Possível ou Provável." };
      });
      const R1 = R0 + L.length - 1, RT = R1 + 1;
      const tot = ws.getRow(RT);
      tot.getCell(1).value = "TOTAL";
      ["I", "J", "K", "L"].forEach((col) => {
        const c = ws.getCell(col + RT);
        c.value = { formula: `SUM(${col}${R0}:${col}${R1})` }; c.numFmt = moeda;
      });
      ws.getCell("M" + RT).value = "TOTAL";
      for (let k = 1; k <= 13; k++) { const c = tot.getCell(k); c.font = { bold: true }; c.border = { top: { style: "thin" }, bottom: { style: "double" } }; }
      ["Provável", "Possível", "Remota"].forEach((p, i) => {
        const rr = RT + 1 + i;
        const c = ws.getCell("J" + rr);
        c.value = { formula: `SUMIF($M$${R0}:$M$${R1},"${p}",$J$${R0}:$J$${R1})` }; c.numFmt = moeda; c.font = { bold: true };
        const t = ws.getCell("M" + rr); t.value = p; t.font = { bold: true };
      });
      ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
      return wb.xlsx.writeBuffer();
    }
  };

  App._infoCnj = infoCnj;
  window.CircularizacaoApp = App;
  document.addEventListener("tabChanged", function (e) {
    if (e && e.detail === "circularizacao-juridica" && window.CircularizacaoApp) CircularizacaoApp.init();
  });
})();
