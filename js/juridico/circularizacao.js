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
    filtro: { origem: "", busca: "", encerrados: false },

    init() {
      this.render();
      this.carregar();
    },

    root() { return document.getElementById("circularizacao-root"); },

    async carregar() {
      if (this.carregando) return;
      this.carregando = true; this.erro = ""; this.pintar();
      try {
        const [rel, cob] = await Promise.all([this.doRelacionamento(), this.daCobranca()]);
        this.linhas = rel.concat(cob);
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
        const cnj = infoCnj(item.processo);
        return {
          origem: "Relacionamento", id: "pc-" + item.id, encerrado: fim,
          autor: lados.autor, reu: lados.reu, uf: cnj.uf, processo: formatarCnj(item.processo),
          assunto: (PC.nomeMotivoItem ? PC.nomeMotivoItem(item) : item.motivo) || "", fase, natureza: cnj.natureza,
          valor: num(item.valorCausa), unidade: tits.map((x) => x.u).filter(Boolean).join(", "), titulo: tits.map((x) => x.t).filter(Boolean).join(", ")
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
        out.push({
          origem: "Cobrança", id: "cb-" + chave, encerrado: false,
          autor: emp, reu: c.customerName || (rec && rec.customerName) || ("Cliente " + cid), uf: cnj.uf, processo: formatarCnj(numero),
          assunto: (c.distratado || (rec && rec.distratado)) ? "Cobrança de contrato distratado" : "Cobrança de parcelas em atraso",
          fase: faseDe(cid), natureza: cnj.natureza || "Cível", valor: num(c.overdueValue),
          unidade: c.unitName || c.unitLabel || (rec && rec.unitName) || "", titulo: sid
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
      return out;
    },

    filtradas() {
      const f = this.filtro, b = fold(f.busca);
      return this.linhas.filter((l) => (!f.origem || l.origem === f.origem) && (f.encerrados || !l.encerrado)
        && (!b || fold([l.autor, l.reu, l.processo, l.assunto, l.unidade, l.titulo].join(" ")).indexOf(b) >= 0));
    },

    render() {
      const root = this.root();
      if (!root) return;
      const f = this.filtro;
      root.innerHTML = `<div class="crm-card circ-topo">
          <div>
            <h3 class="circ-tit">Circularização para auditoria</h3>
            <p class="circ-sub">Processos da Cobrança (sub judice) e do Relacionamento (Jurídico › Processos), numa planilha para o advogado informar a probabilidade de perda.</p>
          </div>
          <div class="circ-filtros">
            <select class="form-control" id="circ-origem"><option value="">Todas as origens</option><option value="Cobrança"${f.origem === "Cobrança" ? " selected" : ""}>Cobrança</option><option value="Relacionamento"${f.origem === "Relacionamento" ? " selected" : ""}>Relacionamento</option></select>
            <input type="search" class="form-control" id="circ-busca" placeholder="Buscar autor, réu, processo, unidade…" value="${esc(f.busca)}">
            <label class="circ-chk"><input type="checkbox" id="circ-enc"${f.encerrados ? " checked" : ""}> Incluir encerrados</label>
            <button type="button" class="btn btn-outline" id="circ-recarregar" title="Ler de novo"><i data-lucide="refresh-cw" style="width:14px;"></i></button>
            <button type="button" class="btn btn-primary" id="circ-excel"><i data-lucide="file-spreadsheet" style="width:15px;"></i> Gerar Excel para o advogado</button>
          </div>
        </div>
        <div id="circ-lista"></div>`;
      const on = (id, ev, fn) => { const el = root.querySelector("#" + id); if (el) el.addEventListener(ev, fn); };
      on("circ-origem", "change", (e) => { this.filtro.origem = e.target.value; this.pintar(); });
      on("circ-busca", "input", (e) => { this.filtro.busca = e.target.value; this.pintar(); });
      on("circ-enc", "change", (e) => { this.filtro.encerrados = e.target.checked; this.pintar(); });
      on("circ-recarregar", "click", () => this.carregar());
      on("circ-excel", "click", () => this.gerarExcel());
      this.pintar();
      if (window.lucide) lucide.createIcons();
    },

    pintar() {
      const box = document.getElementById("circ-lista");
      if (!box) return;
      if (this.carregando) { box.innerHTML = `<div class="crm-card" style="padding:24px;color:#64748b;"><span class="loading-spinner" style="width:16px;height:16px;display:inline-block;vertical-align:middle;margin-right:8px;"></span>Lendo processos e sub judice…</div>`; return; }
      if (this.erro) { box.innerHTML = `<div class="crm-card" style="padding:20px;color:#b91c1c;">Não consegui ler: ${esc(this.erro)}</div>`; return; }
      const L = this.filtradas();
      const nCob = L.filter((l) => l.origem === "Cobrança").length, nRel = L.length - nCob;
      const total = L.reduce((s, l) => s + l.valor, 0);
      box.innerHTML = `<div class="circ-resumo">
          <span><b>${L.length}</b> processos</span><span>Cobrança <b>${nCob}</b></span><span>Relacionamento <b>${nRel}</b></span><span>Valor envolvido <b>${esc(brl(total))}</b></span>
          ${this.semCarteira ? `<span class="circ-aviso">A carteira da Cobrança não está carregada: entram só os marcados sub judice no Integra. Abra a Cobrança para incluir os sub judice do Sienge.</span>` : ""}
        </div>
        <div class="crm-card" style="padding:0;overflow:auto;"><table class="cc-table circ-tab">
          <thead><tr><th>#</th><th>Origem</th><th>Autor</th><th>Réu</th><th>UF</th><th>Processo</th><th>Assunto</th><th>Fase</th><th>Unidade</th><th class="is-right">Valor envolvido</th></tr></thead>
          <tbody>${L.map((l, i) => `<tr${l.encerrado ? ' class="circ-enc"' : ""}>
            <td>${i + 1}</td><td><span class="circ-org ${l.origem === "Cobrança" ? "is-cob" : "is-rel"}">${esc(l.origem)}</span></td>
            <td>${esc(l.autor)}</td><td>${esc(l.reu)}</td><td>${esc(l.uf || "—")}</td>
            <td class="circ-num">${l.processo ? esc(l.processo) : `<span class="circ-falta">sem número</span>`}</td>
            <td>${esc(l.assunto)}</td><td>${esc(l.fase || "—")}</td><td>${esc(l.unidade || "—")}</td><td class="is-right">${esc(brl(l.valor))}</td>
          </tr>`).join("") || `<tr><td colspan="10" style="color:#64748b;">Nenhum processo com estes filtros.</td></tr>`}</tbody>
        </table></div>`;
    },

    async gerarExcel() {
      const L = this.filtradas();
      if (!L.length) { alert("Nenhum processo para gerar."); return; }
      if (!window.ExcelJS) { alert("O gerador de Excel não carregou. Atualize a página e tente de novo."); return; }
      const buf = await this.montarExcel(L, window.ExcelJS);
      const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "circularizacao-processos-" + new Date().toISOString().slice(0, 10) + ".xlsx";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    },

    /** Monta o .xlsx no modelo "Planilha dos processos contingentes". Devolve o buffer. */
    async montarExcel(L, ExcelJS) {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Processos", { views: [{ state: "frozen", ySplit: 5, showGridLines: false }] });
      const cols = [["Item", 6], ["Autor", 30], ["Réu", 30], ["UF", 6], ["Processo", 28], ["Assunto", 32], ["Fase do processo", 28], ["Natureza", 14],
        ["Valor envolvido", 16], ["Valor estimado", 16], ["Depósito judicial", 16], ["Valor de Success fee/Sucumbência em caso de ganho", 20], ["Probabilidade Perda", 18],
        ["Origem", 15], ["Unidade", 22], ["Título", 14], ["Observação do advogado", 36]];
      cols.forEach(([, w], i) => { ws.getColumn(i + 1).width = w; });
      const ult = cols.length;
      const borda = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } };
      ws.getCell("A2").value = "PLANILHA DOS PROCESSOS CONTINGENTES";
      ws.getCell("A2").font = { bold: true, italic: true, size: 12 };
      ws.getCell("A3").value = "Gerada pelo Integra em " + new Date().toLocaleDateString("pt-BR") + ". Preencha as colunas em amarelo.";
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
        const v = [i + 1, l.autor, l.reu, l.uf, l.processo, l.assunto, l.fase, l.natureza, l.valor, null, null, null, null, l.origem, l.unidade, l.titulo, null];
        v.forEach((x, k) => {
          const c = r.getCell(k + 1);
          c.value = x === "" ? null : x;
          c.border = borda;
          c.alignment = { vertical: "middle", wrapText: k === 5 || k === 6 || k === 16, horizontal: k === 0 || k === 3 ? "center" : undefined };
          if (k >= 8 && k <= 11) c.numFmt = moeda;
          if (k >= 9 && k <= 12 || k === 16) c.fill = amarelo;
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
