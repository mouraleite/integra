/* Contas a Receber › Honorários externos (08/12/2026).
   A R Cordeiro (cobrança externa) manda todo mês o fechamento em Excel com os boletos pagos e os honorários.
   Regra: só há honorário em parcela paga com 31 dias ou mais de atraso (baixa − vencimento, no Sienge) e o teto
   é 10% do valor corrigido (valor pago no Sienge ÷ 1,10). Pode cobrar menos (desconto), nunca mais.
   A tela lê o arquivo (formato novo "Prestação de contas" ou o antigo de outubro), busca no Sienge as parcelas
   pagas no período (bulk-data income por data de pagamento), cruza por título e parcela e mostra o que passou do
   teto. A apuração do mês fica guardada em honorarios_externos_apuracoes/<id>. */
(function () {
  "use strict";

  const DIAS_MIN = 31;
  const PCT = 0.10;
  const TOL = 0.10;
  const COLECAO = "honorarios_externos_apuracoes";

  const SITUACOES = {
    a_mais: { rot: "Cobrou a mais", cor: "#b91c1c", fundo: "#fef2f2" },
    nao_aplica: { rot: "Não aplica (menos de 31 dias)", cor: "#b91c1c", fundo: "#fef2f2" },
    nao_achado: { rot: "Não achado no Sienge", cor: "#92400e", fundo: "#fffbeb" },
    desconto: { rot: "Desconto dado", cor: "#1d4ed8", fundo: "#eff6ff" },
    ok: { rot: "OK", cor: "#166534", fundo: "#f0fdf4" }
  };

  // ---------- funções puras (testáveis no Node) ----------
  const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
  const norm = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

  function num(v) {
    if (v == null || v === "") return 0;
    if (typeof v === "number") return v;
    let s = String(v).replace(/[R$\sP]/g, "");
    if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
    const n = Number(s);
    return isFinite(n) ? n : 0;
  }

  function isoDe(v) {
    if (v == null || v === "") return "";
    if (v instanceof Date && !isNaN(v)) {
      return v.getFullYear() + "-" + String(v.getMonth() + 1).padStart(2, "0") + "-" + String(v.getDate()).padStart(2, "0");
    }
    if (typeof v === "number" && v > 20000 && v < 80000) { // serial do Excel
      const d = new Date(Math.round((v - 25569) * 86400000));
      return d.toISOString().slice(0, 10);
    }
    const s = String(v).trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + "-" + m[2] + "-" + m[3];
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/+(\d{4})/);
    if (m) return m[3] + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0");
    return "";
  }

  function datasDoTexto(v) {
    if (v instanceof Date || typeof v === "number") { const d = isoDe(v); return d ? [d] : []; }
    return (String(v || "").match(/\d{1,2}\/\d{1,2}\/+\d{4}/g) || []).map(isoDe).filter((d) => d && !isNaN(Date.parse(d + "T12:00:00Z")));
  }

  /** "132 - 133 - 134 - 25/08/2026 - ..." → ["132","133","134"]; 131 → ["131"]. */
  function parcelasDoTexto(v) {
    if (typeof v === "number") return [String(Math.round(v))];
    const txt = String(v || "");
    const semDatas = txt.replace(/\d{1,2}\/\d{1,2}\/+\d{4}/g, " ");
    const lista = (semDatas.match(/\d+/g) || []).map((x) => String(Number(x)));
    if (lista.length) return lista;
    // "48/10/2026": faltou o " - 20" entre a parcela e a data; usa o primeiro número como parcela.
    const m = txt.match(/^\s*(\d{1,4})\s*\//);
    return m && Number(m[1]) > 31 ? [String(Number(m[1]))] : [];
  }

  function diasEntre(a, b) {
    if (!a || !b) return null;
    return Math.round((Date.parse(a + "T12:00:00Z") - Date.parse(b + "T12:00:00Z")) / 86400000);
  }

  /** Acha a linha de cabeçalho e devolve { formato, idx, linha }. */
  function acharCabecalho(aoa) {
    for (let i = 0; i < Math.min(aoa.length, 30); i++) {
      const cab = (aoa[i] || []).map(norm);
      const col = (nome) => cab.indexOf(norm(nome));
      if (col("Empreendimento") >= 0 && col("Contrato") >= 0 && col("Honorarios") >= 0) {
        return { formato: "novo", linha: i, idx: {
          emp: col("Empreendimento"), cliente: col("Cliente"), titulo: col("Contrato"), parcelas: col("Parcelas negociadas"),
          vencBoleto: col("Vencimento do boleto"), pagamento: col("Data do pagamento"), boleto: col("Valor do boleto"),
          repasse: col("Valor de repasse"), ho: col("Honorarios"), totalPago: col("Valor total pago")
        } };
      }
      if (col("TITULO") >= 0 && col("VALOR HO") >= 0) {
        return { formato: "antigo", linha: i, idx: {
          emp: col("EMPREENDIMENTO"), cliente: col("CLIENTE"), titulo: col("TITULO"), parcelas: col("N PARCELA") >= 0 ? col("N PARCELA") : col("Nº PARCELA"),
          vencParcelas: col("DATA VCTO."), pagamento: col("DATA"), boleto: col("VALOR DO BOLETO"),
          corrigido: col("VALOR CORRIGIDO"), ho: col("VALOR HO")
        } };
      }
    }
    return null;
  }

  /** Lê as abas (cada uma como matriz de células) e devolve { formato, linhas, pctImposto }. */
  function lerAbas(abas) {
    for (const aba of abas) {
      const aoa = aba.aoa || [];
      const cab = acharCabecalho(aoa);
      if (!cab) continue;
      let pctImposto = null;
      for (let i = 0; i < cab.linha; i++) {
        const m = String((aoa[i] || []).join(" ")).match(/(\d+(?:[.,]\d+)?)\s*%\s*sobre os honor/i);
        if (m) pctImposto = Number(m[1].replace(",", "."));
      }
      const I = cab.idx;
      const pega = (row, k) => (I[k] != null && I[k] >= 0 ? row[I[k]] : null);
      const linhas = [];
      for (let i = cab.linha + 1; i < aoa.length; i++) {
        const row = aoa[i] || [];
        const tituloBruto = pega(row, "titulo");
        const cliente = String(pega(row, "cliente") || "").trim();
        const ho = num(pega(row, "ho"));
        if (!String(tituloBruto == null ? "" : tituloBruto).trim() && !cliente) continue;
        if (/^TOTAL/.test(norm(row.join(" ")))) continue;
        const parcTxt = pega(row, "parcelas");
        const l = {
          n: linhas.length + 1,
          linhaArquivo: i + 1,
          empreendimento: String(pega(row, "emp") || "").replace(/\s+/g, " ").trim(),
          cliente,
          titulo: String(tituloBruto == null ? "" : tituloBruto).replace(/\D/g, ""),
          parcelasTexto: parcTxt instanceof Date ? isoDe(parcTxt) : String(parcTxt == null ? "" : parcTxt),
          parcelas: parcelasDoTexto(parcTxt),
          vencimentos: cab.formato === "novo" ? datasDoTexto(parcTxt) : datasDoTexto(pega(row, "vencParcelas")),
          vencBoleto: isoDe(pega(row, "vencBoleto")),
          pagamento: isoDe(pega(row, "pagamento")),
          boleto: r2(num(pega(row, "boleto"))),
          repasse: cab.formato === "novo" ? r2(num(pega(row, "repasse"))) : null,
          corrigido: cab.formato === "antigo" ? r2(num(pega(row, "corrigido"))) : null,
          cobrado: r2(ho)
        };
        linhas.push(l);
      }
      return { formato: cab.formato, aba: aba.nome, linhas, pctImposto: pctImposto != null ? pctImposto : (cab.formato === "antigo" ? 6.73 : 6) };
    }
    return null;
  }

  /** Período de busca no Sienge: da menor à maior data de pagamento, com 5 dias de folga. */
  function periodoDe(linhas) {
    const datas = linhas.map((l) => l.pagamento).filter(Boolean).sort();
    if (!datas.length) return null;
    const mais = (iso, d) => { const x = new Date(iso + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };
    return { de: mais(datas[0], -5), ate: mais(datas[datas.length - 1], 5) };
  }

  /** Linhas do income (selectionType=P) → mapa "titulo|parcela" → { venc, baixa, pago, cliente, empresa }. */
  function mapaDoIncome(rows, de, ate) {
    const mapa = new Map();
    (rows || []).forEach((r) => {
      if (!r) return;
      const titulo = String(r.billId != null ? r.billId : (r.receivableBillId || "")).trim();
      const parcela = String(r.installmentId != null ? r.installmentId : (r.installmentNumber != null ? r.installmentNumber : "")).trim();
      if (!titulo || !parcela) return;
      const recs = (Array.isArray(r.receipts) ? r.receipts : []).filter((x) => {
        const d = String((x && (x.paymentDate || x.receiptDate || x.calculationDate)) || "").slice(0, 10);
        return d && (!de || d >= de) && (!ate || d <= ate);
      });
      if (!recs.length) return;
      const chave = titulo + "|" + String(Number(parcela));
      const atual = mapa.get(chave) || { venc: String(r.dueDate || "").slice(0, 10), baixa: "", pago: 0, cliente: r.clientName || "", empresa: r.companyName || "", ids: new Set() };
      recs.forEach((x) => {
        const id = JSON.stringify([x.paymentDate, x.netAmount, x.grossAmount, x.operationTypeId]);
        if (atual.ids.has(id)) return;
        atual.ids.add(id);
        const d = String(x.paymentDate || x.receiptDate || x.calculationDate || "").slice(0, 10);
        if (d > atual.baixa) atual.baixa = d;
        atual.pago += Number(x.netAmount != null ? x.netAmount : (x.netReceiptValue != null ? x.netReceiptValue : x.grossAmount)) || 0;
      });
      mapa.set(chave, atual);
    });
    mapa.forEach((v) => { v.pago = r2(v.pago); delete v.ids; });
    return mapa;
  }

  /** Contrato digitado errado (ex.: 1626 em vez de 11626): procura a mesma parcela com o mesmo cliente ou número parecido. */
  function sugerirTitulo(l, faltam, mapa) {
    if (!faltam.length || !mapa || !mapa.size) return "";
    const nome = norm(l.cliente).split(" ").slice(0, 2).join(" ");
    const achados = new Set();
    mapa.forEach((v, k) => {
      const [tit, parc] = k.split("|");
      if (faltam.indexOf(parc) < 0 || tit === l.titulo) return;
      const mesmoNome = nome && norm(v.cliente).indexOf(nome) === 0;
      const parecido = l.titulo && (tit.indexOf(l.titulo) >= 0 || l.titulo.indexOf(tit) >= 0);
      if (mesmoNome) achados.add(tit);
      else if (parecido && nome && norm(v.cliente).split(" ")[0] === nome.split(" ")[0]) achados.add(tit);
    });
    return Array.from(achados).slice(0, 3).join(" ou ");
  }

  /** Cruza o arquivo com o Sienge e devolve as linhas com teto e situação, mais os totais. */
  function apurar(linhas, mapa, pctImposto) {
    const saida = linhas.map((l) => {
      const parcelas = l.parcelas.map((p) => {
        const s = mapa.get(l.titulo + "|" + p);
        if (!s) return { parcela: p, achada: false };
        const dias = diasEntre(s.baixa, s.venc);
        const aplica = dias != null && dias >= DIAS_MIN;
        return { parcela: p, achada: true, venc: s.venc, baixa: s.baixa, dias, pago: s.pago, aplica, teto: aplica ? r2(s.pago / (1 + PCT) * PCT) : 0 };
      });
      const achadas = parcelas.filter((p) => p.achada);
      const teto = r2(achadas.reduce((t, p) => t + p.teto, 0));
      const pagoSienge = r2(achadas.reduce((t, p) => t + p.pago, 0));
      const tol = TOL * Math.max(1, parcelas.length);
      const avisos = [];
      if (!l.titulo) avisos.push("Contrato sem número.");
      if (!parcelas.length) avisos.push("Parcela não informada.");
      let situacao;
      let excesso = 0;
      if (!parcelas.length || achadas.length < parcelas.length) {
        situacao = "nao_achado";
        const faltam = parcelas.filter((p) => !p.achada).map((p) => p.parcela);
        if (faltam.length) avisos.push("Título " + (l.titulo || "?") + " parcela(s) " + faltam.join(", ") + " sem pagamento no Sienge no período.");
        const sug = sugerirTitulo(l, faltam, mapa);
        if (sug) avisos.push("Talvez seja o título " + sug + " (mesmo cliente e parcela no Sienge).");
      } else if (teto <= 0 && l.cobrado > TOL) {
        situacao = "nao_aplica";
        excesso = l.cobrado;
      } else if (l.cobrado > teto + tol) {
        situacao = "a_mais";
        excesso = r2(l.cobrado - teto);
      } else if (l.cobrado < teto - tol) {
        situacao = "desconto";
      } else {
        situacao = "ok";
      }
      const curtas = achadas.filter((p) => !p.aplica);
      if (curtas.length && achadas.length > curtas.length) {
        avisos.push(curtas.length + " parcela(s) com menos de " + DIAS_MIN + " dias (" + curtas.map((p) => p.parcela + ": " + p.dias + " dias").join("; ") + "): sem honorário.");
      }
      if (achadas.length === parcelas.length && parcelas.length && Math.abs(pagoSienge - l.boleto) > 1) {
        avisos.push("Valor do boleto (" + l.boleto.toFixed(2) + ") diferente do pago no Sienge (" + pagoSienge.toFixed(2) + ").");
      }
      if (l.parcelas.length && /^\s*\d{2,4}\/\d{1,2}\/\d{4}\s*$/.test(l.parcelasTexto)) {
        avisos.push("Parcelas digitadas como \"" + l.parcelasTexto + "\": usei a parcela " + l.parcelas[0] + ".");
      }
      // Diferença de centavos entre honorários e boleto − repasse é comum no arquivo (tarifa/arredondamento): só avisa acima de R$ 1,00.
      if (l.repasse != null && l.boleto && Math.abs(r2(l.boleto - l.repasse) - l.cobrado) > 1) {
        avisos.push("Honorários (" + l.cobrado.toFixed(2) + ") diferente de boleto − repasse (" + r2(l.boleto - l.repasse).toFixed(2) + ").");
      }
      const refData = l.pagamento || (achadas[0] && achadas[0].baixa) || "";
      if (l.vencBoleto && refData && Math.abs(diasEntre(l.vencBoleto, refData)) > 60) {
        avisos.push("Vencimento do boleto " + l.vencBoleto.split("-").reverse().join("/") + " muito longe do pagamento (" + refData.split("-").reverse().join("/") + "): conferir a digitação.");
      }
      return Object.assign({}, l, { parcelasSienge: parcelas, teto, pagoSienge, situacao, excesso: r2(excesso), avisos });
    });
    const tot = { cobrado: 0, teto: 0, excesso: 0, desconto: 0, linhas: saida.length, porSituacao: {} };
    const porEmp = {};
    saida.forEach((l) => {
      tot.cobrado += l.cobrado;
      tot.teto += l.teto;
      tot.excesso += l.excesso;
      if (l.situacao === "desconto") tot.desconto += r2(l.teto - l.cobrado);
      tot.porSituacao[l.situacao] = (tot.porSituacao[l.situacao] || 0) + 1;
      const k = l.empreendimento || "(sem empreendimento)";
      const e = porEmp[k] || (porEmp[k] = { empreendimento: k, linhas: 0, cobrado: 0, teto: 0, excesso: 0 });
      e.linhas += 1; e.cobrado += l.cobrado; e.teto += l.teto; e.excesso += l.excesso;
    });
    const pct = (Number(pctImposto) || 0) / 100;
    const empreendimentos = Object.values(porEmp).map((e) => {
      const cobrado = r2(e.cobrado);
      const retencao = r2(cobrado * pct);
      return { empreendimento: e.empreendimento, linhas: e.linhas, cobrado, teto: r2(e.teto), variacao: r2(cobrado - e.teto), excesso: r2(e.excesso), retencao, nota: r2(cobrado - retencao) };
    }).sort((a, b) => a.empreendimento.localeCompare(b.empreendimento, "pt-BR"));
    ["cobrado", "teto", "excesso", "desconto"].forEach((k) => { tot[k] = r2(tot[k]); });
    tot.retencao = r2(tot.cobrado * pct);
    tot.nota = r2(tot.cobrado - tot.retencao);
    tot.notaCorrigida = r2(tot.nota - r2(tot.excesso * (1 - pct)));
    return { linhas: saida, empreendimentos, total: tot };
  }

  const Puro = { num, isoDe, parcelasDoTexto, datasDoTexto, acharCabecalho, lerAbas, periodoDe, mapaDoIncome, apurar, diasEntre };
  if (typeof module !== "undefined" && module.exports) module.exports = Puro;
  if (typeof window === "undefined") return;

  // ---------- tela ----------
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dataBr = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");

  const App = {
    Puro,
    state: { arquivo: "", leitura: null, resultado: null, periodo: null, filtro: "problemas", carregando: "", erro: "", pctImposto: 6, competencia: "", historico: null, salvoEm: "" },

    root() { return document.getElementById("honorarios-externos-root"); },
    podeEditar() {
      if (typeof window.isCrmSuperAdmin === "function" && window.isCrmSuperAdmin()) return true;
      return typeof window.hasCrmPerm !== "function" || window.hasCrmPerm("sub_fin_cr_honorarios_externos_editar") || window.hasCrmPerm("sub_fin_cr_honorarios_externos_acessar");
    },

    init() {
      if (typeof window.hasCrmPerm === "function" && !(typeof window.isCrmSuperAdmin === "function" && window.isCrmSuperAdmin())
        && !window.hasCrmPerm("sub_fin_cr_honorarios_externos_acessar")) {
        const el = this.root();
        if (el) el.innerHTML = '<div class="card" style="padding:18px;">Seu perfil não tem acesso a Honorários externos.</div>';
        return;
      }
      this.render();
      if (!this.state.historico) this.carregarHistorico();
    },

    usuario() {
      try {
        const u = (window.MouraAuth && MouraAuth.getCurrentUser && MouraAuth.getCurrentUser()) || (window.AppState && AppState.currentUser);
        return String((u && (u.email || u.name)) || "").toLowerCase();
      } catch (e) { return ""; }
    },

    async lerArquivo(file) {
      if (!file) return;
      const s = this.state;
      s.erro = ""; s.resultado = null; s.leitura = null; s.salvoEm = "";
      s.arquivo = file.name;
      s.carregando = "Lendo o arquivo…";
      this.render();
      try {
        if (typeof XLSX === "undefined") throw new Error("O leitor de Excel não carregou. Recarregue a página.");
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: "array", cellDates: true });
        const abas = wb.SheetNames.map((nome) => ({ nome, aoa: XLSX.utils.sheet_to_json(wb.Sheets[nome], { header: 1, raw: true, defval: null }) }));
        const leitura = lerAbas(abas);
        if (!leitura || !leitura.linhas.length) throw new Error("Não achei a tabela de recebimentos no arquivo (cabeçalho com Empreendimento, Contrato e Honorários, ou TITULO e VALOR HO).");
        s.leitura = leitura;
        s.pctImposto = leitura.pctImposto;
        s.periodo = periodoDe(leitura.linhas);
        if (!s.periodo) throw new Error("O arquivo não tem datas de pagamento.");
        const meio = s.periodo.ate.slice(0, 7);
        const cont = {};
        leitura.linhas.forEach((l) => { const m = (l.pagamento || "").slice(0, 7); if (m) cont[m] = (cont[m] || 0) + 1; });
        s.competencia = Object.keys(cont).sort((a, b) => cont[b] - cont[a])[0] || meio;
        await this.buscarSienge();
      } catch (e) {
        s.erro = (e && e.message) || String(e);
        s.carregando = "";
        this.render();
      }
    },

    async bulk(path) {
      const f = window.siengeFetchWithRetry;
      if (typeof f !== "function") throw new Error("A consulta ao Sienge não está disponível.");
      const p = await f(path, 4);
      if (!p) return [];
      if (Array.isArray(p)) return p;
      return Array.isArray(p.data) ? p.data : (Array.isArray(p.results) ? p.results : []);
    },

    async bulkPeriodo(de, ate, prof) {
      const path = "/bulk-data/v1/income?startDate=" + de + "&endDate=" + ate + "&selectionType=P";
      try {
        return await this.bulk(path);
      } catch (err) {
        if (Number(err && err.status) !== 507 || de >= ate || (prof || 0) > 6) throw err;
        const a = Date.parse(de + "T12:00:00Z");
        const b = Date.parse(ate + "T12:00:00Z");
        const m = new Date(a + Math.floor((b - a) / 2 / 86400000) * 86400000);
        const mid = m.toISOString().slice(0, 10);
        m.setUTCDate(m.getUTCDate() + 1);
        const esq = await this.bulkPeriodo(de, mid, (prof || 0) + 1);
        const dir = await this.bulkPeriodo(m.toISOString().slice(0, 10), ate, (prof || 0) + 1);
        return esq.concat(dir);
      }
    },

    async buscarSienge() {
      const s = this.state;
      if (!s.leitura) return;
      s.carregando = "Buscando no Sienge as parcelas pagas de " + dataBr(s.periodo.de) + " a " + dataBr(s.periodo.ate) + "…";
      s.erro = "";
      this.render();
      try {
        const rows = await this.bulkPeriodo(s.periodo.de, s.periodo.ate, 0);
        const mapa = mapaDoIncome(rows, s.periodo.de, s.periodo.ate);
        s.resultado = apurar(s.leitura.linhas, mapa, s.pctImposto);
        s.resultado.buscadoEm = new Date().toISOString();
        s.resultado.parcelasSienge = mapa.size;
      } catch (e) {
        s.erro = "Não consegui ler o Sienge: " + ((e && e.message) || e);
      }
      s.carregando = "";
      this.render();
    },

    trocarImposto(v) {
      const s = this.state;
      s.pctImposto = Number(String(v).replace(",", ".")) || 0;
      if (s.leitura && s.resultado) {
        const linhas = s.resultado.linhas;
        const mapa = new Map();
        linhas.forEach((l) => (l.parcelasSienge || []).forEach((p) => { if (p.achada) mapa.set(l.titulo + "|" + p.parcela, { venc: p.venc, baixa: p.baixa, pago: p.pago }); }));
        const novo = apurar(s.leitura.linhas, mapa, s.pctImposto);
        novo.buscadoEm = s.resultado.buscadoEm;
        novo.parcelasSienge = s.resultado.parcelasSienge;
        s.resultado = novo;
      }
      this.render();
    },

    filtrar(f) { this.state.filtro = f; this.render(); },

    idApuracao() { return "rcordeiro_" + (this.state.competencia || "sem-mes"); },

    async salvar() {
      const s = this.state;
      if (!s.resultado || !window.DadosNucleo) return;
      try {
        const doc = {
          id: this.idApuracao(), escritorio: "R Cordeiro", competencia: s.competencia, arquivo: s.arquivo, formato: s.leitura.formato,
          periodo: s.periodo, pctImposto: s.pctImposto, total: s.resultado.total, empreendimentos: s.resultado.empreendimentos,
          linhas: s.resultado.linhas.map((l) => ({
            n: l.n, empreendimento: l.empreendimento, cliente: l.cliente, titulo: l.titulo, parcelasTexto: l.parcelasTexto, pagamento: l.pagamento,
            boleto: l.boleto, cobrado: l.cobrado, teto: l.teto, excesso: l.excesso, situacao: l.situacao, avisos: l.avisos,
            parcelasSienge: l.parcelasSienge
          })),
          salvoPor: this.usuario(), salvoEm: new Date().toISOString()
        };
        await window.DadosNucleo.gravarConfig(doc.id, doc, null, COLECAO);
        s.salvoEm = doc.salvoEm;
        s.historico = null;
        await this.carregarHistorico();
        this.render();
      } catch (e) {
        alert("Não consegui guardar a apuração: " + ((e && e.message) || e));
      }
    },

    async carregarHistorico() {
      if (!window.DadosNucleo || typeof window.DadosNucleo.listarDocs !== "function") return;
      try {
        const snap = await window.DadosNucleo.listarDocs(COLECAO);
        const lista = [];
        snap.forEach((d) => { const v = d.data() || {}; lista.push({ id: d.id, competencia: v.competencia, total: v.total || {}, salvoEm: v.salvoEm, salvoPor: v.salvoPor, arquivo: v.arquivo }); });
        lista.sort((a, b) => String(b.competencia || "").localeCompare(String(a.competencia || "")));
        this.state.historico = lista;
      } catch (e) {
        this.state.historico = [];
      }
      this.render();
    },

    async abrirApuracao(id) {
      try {
        const snap = await window.DadosNucleo.lerConfig(id, COLECAO, { fresco: true });
        const v = snap && snap.exists() ? snap.data() : null;
        if (!v) return;
        const s = this.state;
        s.arquivo = v.arquivo; s.competencia = v.competencia; s.periodo = v.periodo; s.pctImposto = v.pctImposto;
        s.leitura = { formato: v.formato, linhas: (v.linhas || []).map((l) => Object.assign({ parcelas: (l.parcelasSienge || []).map((p) => p.parcela), vencimentos: [] }, l)) };
        s.resultado = { linhas: v.linhas || [], empreendimentos: v.empreendimentos || [], total: v.total || {}, buscadoEm: v.salvoEm };
        s.salvoEm = v.salvoEm;
        s.erro = "";
        this.render();
      } catch (e) {
        alert("Não consegui abrir: " + ((e && e.message) || e));
      }
    },

    exportar() {
      const s = this.state;
      if (!s.resultado || typeof XLSX === "undefined") return;
      const t = s.resultado.total;
      const wb = XLSX.utils.book_new();
      const resumo = [
        ["Honorários externos · R Cordeiro · " + (s.competencia || "")],
        ["Arquivo", s.arquivo],
        ["Regra", "Honorário só em parcela paga com 31 dias ou mais de atraso; teto de 10% do valor corrigido (pago no Sienge ÷ 1,10)."],
        [],
        ["Honorários cobrados", t.cobrado], ["Teto pelo Sienge", t.teto], ["Cobrado a mais (glosar)", t.excesso], ["Descontos dados", t.desconto],
        ["Retenção de impostos (" + s.pctImposto + "%)", t.retencao], ["Valor da nota (como veio)", t.nota], ["Valor da nota sem o cobrado a mais", t.notaCorrigida]
      ];
      Object.keys(SITUACOES).forEach((k) => resumo.push([SITUACOES[k].rot, (t.porSituacao || {})[k] || 0]));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resumo), "Resumo");
      const emp = [["Empreendimento", "Linhas", "Honorários R Cordeiro", "Teto Sienge", "Variação", "Cobrado a mais", "Retenção (" + s.pctImposto + "%)", "Valor da nota"]]
        .concat(s.resultado.empreendimentos.map((e) => [e.empreendimento, e.linhas, e.cobrado, e.teto, e.variacao, e.excesso, e.retencao, e.nota]))
        .concat([["Total geral", t.linhas, t.cobrado, t.teto, r2(t.cobrado - t.teto), t.excesso, t.retencao, t.nota]]);
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(emp), "Por empreendimento");
      const det = [["Empreendimento", "Cliente", "Título", "Parcelas", "Pagamento", "Valor do boleto", "Pago no Sienge", "Dias de atraso", "Honorários cobrados", "Teto", "Cobrado a mais", "Situação", "Observações"]]
        .concat(s.resultado.linhas.map((l) => [
          l.empreendimento, l.cliente, l.titulo, l.parcelasTexto, dataBr(l.pagamento), l.boleto, l.pagoSienge != null ? l.pagoSienge : "",
          (l.parcelasSienge || []).filter((p) => p.achada).map((p) => p.parcela + ": " + p.dias).join(" | "),
          l.cobrado, l.teto, l.excesso, (SITUACOES[l.situacao] || {}).rot || l.situacao, (l.avisos || []).join(" ")
        ]));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(det), "Detalhe");
      XLSX.writeFile(wb, "Honorarios R Cordeiro - apuracao " + (s.competencia || "") + ".xlsx");
    },

    linhasVisiveis() {
      const s = this.state;
      const todas = (s.resultado && s.resultado.linhas) || [];
      if (s.filtro === "todas") return todas;
      if (s.filtro === "problemas") return todas.filter((l) => ["a_mais", "nao_aplica", "nao_achado"].indexOf(l.situacao) >= 0 || (l.avisos || []).length);
      return todas.filter((l) => l.situacao === s.filtro);
    },

    render() {
      const el = this.root();
      if (!el) return;
      const s = this.state;
      const r = s.resultado;
      const t = r ? r.total : null;
      const card = (rot, val, cor, sub) => `<div style="background:#fff;border:1px solid #e2e8f0;border-top:3px solid ${cor};border-radius:8px;padding:10px 12px;min-width:170px;flex:1;">
          <div style="font-size:.72rem;color:#64748b;font-weight:700;text-transform:uppercase;">${rot}</div>
          <div style="font-size:1.2rem;font-weight:800;color:${cor};font-variant-numeric:tabular-nums;">${val}</div>${sub ? `<div style="font-size:.72rem;color:#64748b;">${sub}</div>` : ""}</div>`;
      const chip = (k, rot, n) => `<button type="button" class="btn btn-sm ${s.filtro === k ? "btn-primary" : "btn-outline"}" onclick="HonorariosExternosApp.filtrar('${k}')">${esc(rot)}${n != null ? " (" + n + ")" : ""}</button>`;
      const hist = (s.historico || []).map((h) => `<button type="button" class="btn btn-outline btn-sm" onclick="HonorariosExternosApp.abrirApuracao('${esc(h.id)}')" title="${esc((h.arquivo || "") + " · " + (h.salvoPor || ""))}">${esc(h.competencia || h.id)} · a mais R$ ${brl(h.total && h.total.excesso)}</button>`).join(" ");
      let corpo = "";
      if (r) {
        const ps = t.porSituacao || {};
        const problemas = r.linhas.filter((l) => ["a_mais", "nao_aplica", "nao_achado"].indexOf(l.situacao) >= 0 || (l.avisos || []).length).length;
        const empRows = r.empreendimentos.map((e) => `<tr><td>${esc(e.empreendimento)}</td><td class="is-right">${e.linhas}</td><td class="is-right">${brl(e.cobrado)}</td><td class="is-right">${brl(e.teto)}</td>
            <td class="is-right" style="color:${e.variacao > TOL ? "#b91c1c" : "#166534"};font-weight:700;">${brl(e.variacao)}</td><td class="is-right" style="color:${e.excesso > 0 ? "#b91c1c" : "#94a3b8"};">${brl(e.excesso)}</td>
            <td class="is-right">${brl(e.retencao)}</td><td class="is-right">${brl(e.nota)}</td></tr>`).join("");
        const det = this.linhasVisiveis().map((l) => {
          const st = SITUACOES[l.situacao] || { rot: l.situacao, cor: "#334155", fundo: "#fff" };
          const dias = (l.parcelasSienge || []).map((p) => p.achada
            ? `<span title="Vencimento ${dataBr(p.venc)} · baixa ${dataBr(p.baixa)} · pago R$ ${brl(p.pago)}" style="white-space:nowrap;">${esc(p.parcela)}: <strong style="color:${p.aplica ? "#166534" : "#b91c1c"}">${p.dias} d</strong></span>`
            : `<span style="color:#92400e;white-space:nowrap;">${esc(p.parcela)}: não achada</span>`).join("<br>");
          return `<tr>
            <td>${esc(l.empreendimento)}</td><td>${esc(l.cliente)}</td><td>${esc(l.titulo)}</td><td style="max-width:180px;">${esc(l.parcelasTexto)}</td>
            <td>${dataBr(l.pagamento)}</td><td class="is-right">${brl(l.boleto)}</td><td class="is-right">${l.pagoSienge ? brl(l.pagoSienge) : "—"}</td><td>${dias || "—"}</td>
            <td class="is-right"><strong>${brl(l.cobrado)}</strong></td><td class="is-right">${brl(l.teto)}</td>
            <td class="is-right" style="color:${l.excesso > 0 ? "#b91c1c" : "#94a3b8"};font-weight:700;">${l.excesso > 0 ? brl(l.excesso) : "—"}</td>
            <td><span style="display:inline-block;padding:2px 8px;border-radius:99px;font-size:.72rem;font-weight:700;color:${st.cor};background:${st.fundo};">${esc(st.rot)}</span>
              ${(l.avisos || []).map((a) => `<div style="font-size:.72rem;color:#92400e;margin-top:3px;">⚠ ${esc(a)}</div>`).join("")}</td>
          </tr>`;
        }).join("");
        corpo = `
          <div style="display:flex;gap:10px;flex-wrap:wrap;margin:12px 0;">
            ${card("Honorários cobrados", "R$ " + brl(t.cobrado), "#0f172a", t.linhas + " boleto(s)")}
            ${card("Teto pelo Sienge", "R$ " + brl(t.teto), "#105436", "10% do corrigido, só com 31+ dias")}
            ${card("Cobrado a mais", "R$ " + brl(t.excesso), t.excesso > 0 ? "#b91c1c" : "#166534", ((ps.a_mais || 0) + (ps.nao_aplica || 0)) + " linha(s) a glosar")}
            ${card("Descontos dados", "R$ " + brl(t.desconto), "#1d4ed8", (ps.desconto || 0) + " linha(s) abaixo do teto")}
            ${card("Valor da nota", "R$ " + brl(t.notaCorrigida), "#105436", "sem o cobrado a mais · como veio: R$ " + brl(t.nota))}
          </div>
          <div class="card" style="padding:12px 14px;margin-bottom:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
              <strong style="color:#105436;">Por empreendimento</strong>
              <label style="font-size:.8rem;color:#475569;">Retenção de impostos (%) <input type="number" step="0.01" value="${esc(s.pctImposto)}" style="width:80px;height:30px;margin-left:4px;" onchange="HonorariosExternosApp.trocarImposto(this.value)"></label>
            </div>
            <div style="overflow:auto;"><table class="data-table" style="width:100%;font-size:.82rem;">
              <thead><tr><th>Empreendimento</th><th class="is-right">Linhas</th><th class="is-right">Honorários R Cordeiro</th><th class="is-right">Teto Sienge</th><th class="is-right">Variação</th><th class="is-right">Cobrado a mais</th><th class="is-right">Retenção (${esc(s.pctImposto)}%)</th><th class="is-right">Valor da nota</th></tr></thead>
              <tbody>${empRows}</tbody>
              <tfoot><tr style="font-weight:800;"><td>Total geral</td><td class="is-right">${t.linhas}</td><td class="is-right">${brl(t.cobrado)}</td><td class="is-right">${brl(t.teto)}</td><td class="is-right">${brl(r2(t.cobrado - t.teto))}</td><td class="is-right">${brl(t.excesso)}</td><td class="is-right">${brl(t.retencao)}</td><td class="is-right">${brl(t.nota)}</td></tr></tfoot>
            </table></div>
          </div>
          <div class="card" style="padding:12px 14px;">
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
              ${chip("problemas", "Para conferir", problemas)}${chip("a_mais", SITUACOES.a_mais.rot, ps.a_mais || 0)}${chip("nao_aplica", SITUACOES.nao_aplica.rot, ps.nao_aplica || 0)}
              ${chip("nao_achado", SITUACOES.nao_achado.rot, ps.nao_achado || 0)}${chip("desconto", SITUACOES.desconto.rot, ps.desconto || 0)}${chip("ok", "OK", ps.ok || 0)}${chip("todas", "Todas", t.linhas)}
            </div>
            <div style="overflow:auto;max-height:70vh;"><table class="data-table" style="width:100%;font-size:.78rem;">
              <thead><tr><th>Empreendimento</th><th>Cliente</th><th>Título</th><th>Parcelas</th><th>Pagamento</th><th class="is-right">Boleto</th><th class="is-right">Pago no Sienge</th><th>Atraso (dias)</th><th class="is-right">Cobrado</th><th class="is-right">Teto</th><th class="is-right">A mais</th><th>Situação</th></tr></thead>
              <tbody>${det || '<tr><td colspan="12" style="text-align:center;color:#64748b;padding:16px;">Nenhuma linha neste filtro.</td></tr>'}</tbody>
            </table></div>
          </div>`;
      }
      el.innerHTML = `
        <div class="card" style="padding:14px 16px;margin-bottom:12px;">
          <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:flex-start;">
            <div>
              <h2 style="margin:0 0 4px;font-size:1.05rem;color:#105436;">Honorários externos · R Cordeiro</h2>
              <div style="font-size:.8rem;color:#475569;max-width:760px;">Suba o fechamento mensal da R Cordeiro (Excel). O Integra busca no Sienge cada parcela paga e confere: honorário só em parcela paga com <strong>31 dias ou mais</strong> de atraso, até <strong>10% do valor corrigido</strong> (valor pago ÷ 1,10). Desconto pode; cobrar a mais, não.</div>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
              <label class="btn btn-primary" style="cursor:pointer;margin:0;"><i data-lucide="upload"></i> Subir arquivo da R Cordeiro
                <input type="file" accept=".xlsx,.xls" style="display:none;" onchange="HonorariosExternosApp.lerArquivo(this.files[0]);this.value='';"></label>
              ${r ? `<button type="button" class="btn btn-outline" onclick="HonorariosExternosApp.buscarSienge()" ${s.leitura && s.leitura.linhas && s.leitura.linhas[0] && s.leitura.linhas[0].parcelas ? "" : "disabled"}><i data-lucide="refresh-cw"></i> Buscar de novo no Sienge</button>
                <button type="button" class="btn btn-outline" onclick="HonorariosExternosApp.exportar()"><i data-lucide="download"></i> Excel</button>
                ${this.podeEditar() ? `<button type="button" class="btn btn-primary" onclick="HonorariosExternosApp.salvar()"><i data-lucide="save"></i> Guardar apuração ${esc(s.competencia || "")}</button>` : ""}` : ""}
            </div>
          </div>
          ${s.arquivo ? `<div style="font-size:.78rem;color:#334155;margin-top:8px;">Arquivo: <strong>${esc(s.arquivo)}</strong>${s.leitura ? " · " + s.leitura.linhas.length + " boleto(s) · formato " + esc(s.leitura.formato) : ""}${s.periodo ? " · pagamentos de " + dataBr(s.periodo.de) + " a " + dataBr(s.periodo.ate) : ""}${r && r.parcelasSienge != null ? " · " + r.parcelasSienge + " parcela(s) pagas no Sienge no período" : ""}${s.salvoEm ? " · guardada em " + new Date(s.salvoEm).toLocaleString("pt-BR") : ""}</div>` : ""}
          ${hist ? `<div style="margin-top:10px;font-size:.78rem;color:#475569;display:flex;gap:6px;flex-wrap:wrap;align-items:center;">Apurações anteriores: ${hist}</div>` : ""}
          ${s.carregando ? `<div style="margin-top:10px;color:#105436;font-weight:600;">${esc(s.carregando)}</div>` : ""}
          ${s.erro ? `<div style="margin-top:10px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;border-radius:8px;padding:8px 10px;">${esc(s.erro)}</div>` : ""}
        </div>
        ${corpo}`;
      if (window.lucide && typeof lucide.createIcons === "function") lucide.createIcons();
    }
  };

  window.HonorariosExternosApp = App;
  document.addEventListener("tabChanged", function (e) {
    if (e.detail === "honorarios-externos") App.init();
  });
})();
