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
      // 17/12/2026: empresa e centro de custo (1º rateio), para o e-mail de faturamento por empresa.
      const cats = Array.isArray(r.receiptsCategories) ? r.receiptsCategories : (Array.isArray(r.paymentsCategories) ? r.paymentsCategories : []);
      const cat = cats.find((c) => c && (c.costCenterId != null || c.costCenterName)) || {};
      const atual = mapa.get(chave) || { venc: String(r.dueDate || "").slice(0, 10), baixa: "", pago: 0, cliente: r.clientName || "", clienteId: String(r.clientId != null ? r.clientId : (r.customerId || "")), empresa: r.companyName || "",
        companyId: r.companyId != null ? String(r.companyId) : "", cc: String(cat.costCenterId != null ? cat.costCenterId : (r.costCenterId != null ? r.costCenterId : "")), ccNome: cat.costCenterName || "", ids: new Set() };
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
      const comId = l.parcelas.map((p) => mapa.get(l.titulo + "|" + p)).find((x) => x && x.clienteId);
      const comCc = l.parcelas.map((p) => mapa.get(l.titulo + "|" + p)).find((x) => x && (x.cc || x.companyId));
      return Object.assign({}, l, { parcelasSienge: parcelas, teto, pagoSienge, situacao, excesso: r2(excesso), avisos, clienteId: (comId && comId.clienteId) || l.clienteId || "",
        companyId: (comCc && comCc.companyId) || l.companyId || "", empresaSienge: (comCc && comCc.empresa) || l.empresaSienge || "",
        cc: (comCc && comCc.cc) || l.cc || "", ccNome: (comCc && comCc.ccNome) || l.ccNome || "" });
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

  /* 17/12/2026: e-mail de faturamento. Cada empresa (CNPJ) recebe uma nota; em Avaré são duas no mesmo CNPJ:
     Fase 1 = centros de custo 13700 e 13800, Fase 2 = 13900 e 14000. O valor é o que a R Cordeiro pediu
     (honorários menos a retenção), por centro de custo. Linhas sem centro de custo vão para "conferir".
     17/12/2026 (Israel): no Sienge os centros de custo das parcerias são 13701, 13801, 13901, 14001: vale o começo
     do número (137xx/138xx = Fase 1; 139xx/140xx = Fase 2). */
  const NOTAS_SEPARADAS = [
    { chave: "avare-f1", rotulo: "Avaré · Fase 1", ccs: ["13700", "13800"] },
    { chave: "avare-f2", rotulo: "Avaré · Fase 2", ccs: ["13900", "14000"] }
  ];
  function gruposFaturamento(linhas, pctImposto, infoCc, infoEmpresa, infoConta) {
    const pct = (Number(pctImposto) || 0) / 100;
    const liq = (v) => r2(r2(v) - r2(r2(v) * pct));
    const ccInfo = typeof infoCc === "function" ? infoCc : () => ({});
    const empInfo = typeof infoEmpresa === "function" ? infoEmpresa : () => ({});
    // 18/12/2026: conta corrente de parceria do centro de custo (cc_conta_parceria); sem ela, conta padrão da empresa.
    const contaInfo = typeof infoConta === "function" ? infoConta : () => null;
    const porCc = new Map();
    const semCc = new Map();
    // Boleto sem centro de custo no Sienge: usa o centro de custo de outro boleto do mesmo empreendimento no arquivo, se só houver um.
    const ccPorEmp = new Map();
    (linhas || []).forEach((l) => {
      const cc = String(l.cc || "").replace(/\D/g, "");
      if (!cc || !l.empreendimento) return;
      const set = ccPorEmp.get(l.empreendimento) || new Map();
      if (!set.has(cc)) set.set(cc, l);
      ccPorEmp.set(l.empreendimento, set);
    });
    (linhas || []).forEach((l0) => {
      let l = l0;
      if (!String(l.cc || "").replace(/\D/g, "") && l.empreendimento && ccPorEmp.has(l.empreendimento) && ccPorEmp.get(l.empreendimento).size === 1) {
        const ref = Array.from(ccPorEmp.get(l.empreendimento).values())[0];
        l = Object.assign({}, l, { cc: ref.cc, ccNome: ref.ccNome, companyId: l.companyId || ref.companyId, empresaSienge: l.empresaSienge || ref.empresaSienge });
      }
      const cc = String(l.cc || "").replace(/\D/g, "");
      if (!cc) {
        const k = l.empreendimento || "(sem empreendimento)";
        const e = semCc.get(k) || { empreendimento: k, cobrado: 0, boletos: 0 };
        e.cobrado += Number(l.cobrado) || 0; e.boletos += 1;
        semCc.set(k, e);
        return;
      }
      const c = porCc.get(cc) || { cc, nome: l.ccNome || "", companyId: l.companyId || "", empresaSienge: l.empresaSienge || "", cobrado: 0, boletos: 0, nomesArquivo: new Set() };
      c.cobrado += Number(l.cobrado) || 0; c.boletos += 1;
      if (l.empreendimento) c.nomesArquivo.add(l.empreendimento);
      if (!c.companyId && l.companyId) c.companyId = l.companyId;
      porCc.set(cc, c);
    });
    const empresas = new Map();
    porCc.forEach((c) => {
      const ic = ccInfo(c.cc) || {};
      const companyId = String(c.companyId || ic.companyId || "");
      const ie = empInfo(companyId) || {};
      const chaveEmp = companyId || "sem-empresa";
      const emp = empresas.get(chaveEmp) || { companyId, nome: ie.nome || c.empresaSienge || (companyId ? "Empresa " + companyId : "Empresa não identificada"), cnpj: ie.cnpj || "", notas: new Map() };
      const sep = NOTAS_SEPARADAS.find((n) => n.ccs.some((x) => x.slice(0, 3) === c.cc.slice(0, 3) && c.cc.length === x.length));
      const chaveNota = sep ? sep.chave : "unica";
      const nota = emp.notas.get(chaveNota) || { chave: chaveNota, rotulo: sep ? sep.rotulo : "", ccs: [] };
      nota.ccs.push({ cc: c.cc, nome: ic.nome || c.nome || Array.from(c.nomesArquivo)[0] || "", valor: liq(c.cobrado), boletos: c.boletos, conta: contaInfo(c.cc) || null });
      emp.notas.set(chaveNota, nota);
      empresas.set(chaveEmp, emp);
    });
    const lista = Array.from(empresas.values()).map((e) => {
      const notas = Array.from(e.notas.values()).map((n) => {
        n.ccs.sort((a, b) => a.cc.localeCompare(b.cc));
        return Object.assign(n, { total: r2(n.ccs.reduce((t, x) => t + x.valor, 0)) });
      }).sort((a, b) => String(a.rotulo || "").localeCompare(String(b.rotulo || "")));
      return { companyId: e.companyId, nome: e.nome, cnpj: e.cnpj, notas, total: r2(notas.reduce((t, n) => t + n.total, 0)) };
    }).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    const conferir = Array.from(semCc.values()).map((e) => ({ empreendimento: e.empreendimento, boletos: e.boletos, valor: liq(e.cobrado) }));
    const total = r2(lista.reduce((t, e) => t + e.total, 0) + conferir.reduce((t, e) => t + e.valor, 0));
    return { empresas: lista, conferir, total };
  }

  const escH = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const moeda = (v) => "R$ " + (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtCnpj = (c) => { const d = String(c || "").replace(/\D/g, ""); return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : String(c || ""); };
  const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  function competenciaTexto(c) {
    const m = String(c || "").match(/^(\d{4})-(\d{2})/);
    return m ? MESES[Number(m[2]) - 1] + "/" + m[1] : String(c || "");
  }
  /** 17/12/2026: variáveis da abertura e do pedido final, para o texto ficar padronizado.
   *  {{SAUDACAO}} Bom dia / Boa tarde / Boa noite (hora de Brasília no envio); {{COMPETENCIA}}; {{TOTAL}}; {{PAGAMENTO}}. */
  const VARIAVEIS_EMAIL = [["SAUDACAO", "Bom dia / Boa tarde / Boa noite"], ["COMPETENCIA", "mês do fechamento"], ["TOTAL", "total a faturar"], ["PAGAMENTO", "data de pagamento"]];
  function saudacao(agora) {
    let h = 12;
    try { h = Number(new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(agora || new Date())) % 24; } catch (e) { h = (agora || new Date()).getHours(); }
    return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
  }
  function aplicarVariaveis(t, d, agora) {
    const g = (d && d.grupos) || {};
    const br = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "");
    const v = { SAUDACAO: saudacao(agora), COMPETENCIA: competenciaTexto(d && d.competencia), TOTAL: moeda(g.total || 0), PAGAMENTO: br(d && d.vencimento) };
    return String(t || "").replace(/\{\{\s*([A-Z_]+)\s*\}\}/g, (m, k) => (v[k] != null && v[k] !== "" ? v[k] : m));
  }
  /** Assunto e corpo (HTML) do e-mail de faturamento. d: { competencia, periodo, grupos, arquivo, assinatura }; cfg: { abertura, fechamento }. */
  function emailFaturamento(d, cfg) {
    cfg = cfg || {};
    const g = d.grupos || { empresas: [], conferir: [], total: 0 };
    const br = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "");
    const par = (t) => escH(aplicarVariaveis(t, d, cfg.agora)).replace(/\n/g, "<br>");
    const empHtml = g.empresas.map((e) => `
      <div style="border:1px solid #d1e7dd;border-radius:10px;margin:0 0 14px;overflow:hidden">
        <div style="background:#105436;color:#fff;padding:10px 14px">
          <div style="font-size:15px;font-weight:700">🏢 ${escH(e.nome)}</div>
          <div style="font-size:12px;opacity:.9">${e.cnpj ? "CNPJ " + escH(fmtCnpj(e.cnpj)) + " · " : ""}${e.notas.length > 1 ? e.notas.length + " notas" : "1 nota"} · total ${moeda(e.total)}</div>
        </div>
        ${e.notas.map((n) => `
        <div style="padding:10px 14px;border-top:1px solid #e2e8f0">
          <table role="presentation" style="width:100%;border-collapse:collapse"><tr>
            <td style="font-size:14px;font-weight:700;color:#0f172a">🧾 ${n.rotulo ? "Nota " + escH(n.rotulo) : "Nota"}</td>
            <td style="text-align:right;font-size:15px;font-weight:800;color:#105436">${moeda(n.total)}</td></tr></table>
          <table role="presentation" style="width:100%;border-collapse:collapse;margin-top:4px">
            ${n.ccs.map((c) => `<tr><td style="padding:3px 0 3px 22px;font-size:13px;color:#334155">📍 ${escH(c.cc)}${c.nome ? " - " + escH(c.nome) : ""} <span style="color:#94a3b8">(${c.boletos} boleto${c.boletos === 1 ? "" : "s"})</span></td><td style="text-align:right;font-size:13px;color:#334155">${moeda(c.valor)}</td></tr>`).join("")}
          </table>
        </div>`).join("")}
      </div>`).join("");
    const confHtml = g.conferir.length ? `
      <div style="border:1px solid #fde68a;background:#fffbeb;border-radius:10px;padding:10px 14px;margin:0 0 14px">
        <div style="font-size:14px;font-weight:700;color:#92400e">⚠️ Boletos sem centro de custo no Sienge: conferir antes de faturar</div>
        <div style="font-size:12px;color:#92400e;margin-top:2px">O título desses boletos não tem centro de custo no Sienge, então não dá para saber em qual empresa e nota eles entram. Eles somam no total, mas não estão em nenhuma nota acima.</div>
        ${g.conferir.map((c) => `<div style="font-size:13px;color:#92400e;margin-top:3px">${escH(c.empreendimento)} · ${c.boletos} boleto${c.boletos === 1 ? "" : "s"} · ${moeda(c.valor)}</div>`).join("")}
      </div>` : "";
    const assunto = "Honorários R Cordeiro · " + competenciaTexto(d.competencia) + " · faturamento";
    const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#0f172a;max-width:680px">
      ${cfg.abertura ? `<p style="margin:0 0 14px">${par(cfg.abertura)}</p>` : ""}
      <table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 14px"><tr>
        <td style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:10px 14px">
          <div style="font-size:12px;color:#64748b">📅 Competência</div><div style="font-size:15px;font-weight:700">${escH(competenciaTexto(d.competencia))}</div>
          ${d.periodo ? `<div style="font-size:12px;color:#64748b">pagamentos de ${br(d.periodo.de)} a ${br(d.periodo.ate)}</div>` : ""}</td>
        <td style="width:12px"></td>
        <td style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:10px 14px">
          <div style="font-size:12px;color:#166534">💰 Total a faturar</div><div style="font-size:18px;font-weight:800;color:#105436">${moeda(g.total)}</div>
          <div style="font-size:12px;color:#64748b">${g.empresas.reduce((t, e) => t + e.notas.length, 0)} nota(s) · valor pedido pela R Cordeiro</div></td>
        ${d.vencimento ? `<td style="width:12px"></td>
        <td style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:10px 14px">
          <div style="font-size:12px;color:#1d4ed8">🗓️ Pagamento</div><div style="font-size:15px;font-weight:700;color:#1e3a8a">${br(d.vencimento)}</div>
          <div style="font-size:12px;color:#64748b">${d.prazoPadrao ? "15 dias após a emissão" : "data definida na aprovação"}</div></td>` : ""}
      </tr></table>
      ${empHtml}${confHtml}
      ${d.arquivo ? `<p style="margin:0 0 12px;font-size:13px;color:#334155">📎 Em anexo: ${escH(d.arquivo)} (relatório da R Cordeiro).</p>` : ""}
      ${cfg.fechamento ? `<p style="margin:0 0 14px">${par(cfg.fechamento)}</p>` : ""}
      <p style="margin:0">Atenciosamente,${d.assinatura ? "<br><b>" + escH(d.assinatura) + "</b>" : ""}</p>
    </div>`;
    return { assunto, html };
  }

  const Puro = { gruposFaturamento, emailFaturamento, aplicarVariaveis, saudacao, VARIAVEIS_EMAIL, competenciaTexto, NOTAS_SEPARADAS, num, isoDe, parcelasDoTexto, datasDoTexto, acharCabecalho, lerAbas, periodoDe, mapaDoIncome, apurar, diasEntre };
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
      this.carregarContas();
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
      s.arquivoB64 = ""; s.emailEnviado = null;
      s.carregando = "Lendo o arquivo…";
      this.progresso(1);
      try {
        if (typeof XLSX === "undefined") throw new Error("O leitor de Excel não carregou. Recarregue a página.");
        const buf = await file.arrayBuffer();
        // 17/12/2026: guarda o arquivo como veio, para ir em anexo no e-mail de faturamento.
        s.arquivoB64 = App.base64(buf);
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
        this.progresso(0);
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
        const r = await this.bulk(path);
        this.state.lidas = (this.state.lidas || 0) + r.length;
        this.pintarProgresso();
        return r;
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
      s.lidas = 0;
      this.progresso(2);
      try {
        const rows = await this.bulkPeriodo(s.periodo.de, s.periodo.ate, 0);
        s.carregando = "Conferindo a regra em cada boleto…";
        this.progresso(3);
        await new Promise((ok) => setTimeout(ok, 30));
        const mapa = mapaDoIncome(rows, s.periodo.de, s.periodo.ate);
        s.resultado = apurar(s.leitura.linhas, mapa, s.pctImposto);
        s.resultado.buscadoEm = new Date().toISOString();
        s.resultado.parcelasSienge = mapa.size;
      } catch (e) {
        s.erro = "Não consegui ler o Sienge: " + ((e && e.message) || e);
      }
      s.carregando = "";
      this.progresso(0);
    },

    trocarImposto(v) {
      const s = this.state;
      s.pctImposto = Number(String(v).replace(",", ".")) || 0;
      if (s.leitura && s.resultado) {
        const linhas = s.resultado.linhas;
        const mapa = new Map();
        linhas.forEach((l) => (l.parcelasSienge || []).forEach((p) => { if (p.achada) mapa.set(l.titulo + "|" + p.parcela, { venc: p.venc, baixa: p.baixa, pago: p.pago, companyId: l.companyId, empresa: l.empresaSienge, cc: l.cc, ccNome: l.ccNome, clienteId: l.clienteId }); }));
        const novo = apurar(s.leitura.linhas, mapa, s.pctImposto);
        novo.buscadoEm = s.resultado.buscadoEm;
        novo.parcelasSienge = s.resultado.parcelasSienge;
        s.resultado = novo;
      }
      this.render();
    },

    filtrar(f) { this.state.filtro = f; this.render(); },
    irPara(f) {
      this.filtrar(f);
      const el = document.getElementById("hex-boletos");
      if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "start" });
    },

    /** 11/12/2026: painel de processamento (etapa, tempo e parcelas lidas), redesenhado a cada segundo. */
    progresso(passo) {
      const s = this.state;
      s.passo = passo;
      if (passo && !s.inicio) s.inicio = Date.now();
      if (!passo) s.inicio = 0;
      clearInterval(this._tick);
      if (passo) this._tick = setInterval(() => this.pintarProgresso(), 1000);
      this.render();
    },
    progressoHtml() {
      const s = this.state;
      if (!s.carregando) return "";
      const seg = s.inicio ? Math.round((Date.now() - s.inicio) / 1000) : 0;
      // 12/12/2026: carregando padrão do Integra (círculo + barra verde), com o % real de cada etapa.
      const lidas = s.lidas || 0;
      const pct = s.passo >= 3 ? 95 : (s.passo === 2 ? Math.round(20 + 65 * (1 - Math.exp(-lidas / 800))) : 15);
      return `<div class="ml-load hex-load" role="status" aria-live="polite">
          <div class="loading-spinner"></div>
          <span class="loading-status-text">Processando o relatório… ${esc(s.carregando)}</span>
          <div class="ml-load-track"><div class="loading-progress-bar" style="width:${pct}%"></div></div>
          <span class="loading-time-text">${pct}% · ${seg}s · pode levar até 1 minuto</span>
        </div>`;
    },
    pintarProgresso() {
      const el = document.getElementById("hex-proc-box");
      if (el) el.innerHTML = this.progressoHtml();
      if (!this.state.carregando) clearInterval(this._tick);
    },

    idApuracao() { return "rcordeiro_" + (this.state.competencia || "sem-mes"); },

    async salvar() {
      const s = this.state;
      if (!s.resultado || !window.DadosNucleo) return;
      try {
        const doc = {
          id: this.idApuracao(), escritorio: "R Cordeiro", competencia: s.competencia, arquivo: s.arquivo, formato: s.leitura.formato,
          periodo: s.periodo, pctImposto: s.pctImposto, total: s.resultado.total, empreendimentos: s.resultado.empreendimentos,
          linhas: s.resultado.linhas.map((l) => ({
            n: l.n, empreendimento: l.empreendimento, cliente: l.cliente, clienteId: l.clienteId || "", titulo: l.titulo, parcelasTexto: l.parcelasTexto, pagamento: l.pagamento,
            boleto: l.boleto, cobrado: l.cobrado, teto: l.teto, excesso: l.excesso, situacao: l.situacao, avisos: l.avisos,
            parcelasSienge: l.parcelasSienge, companyId: l.companyId || "", empresaSienge: l.empresaSienge || "", cc: l.cc || "", ccNome: l.ccNome || ""
          })),
          arquivoB64: s.arquivoB64 && s.arquivoB64.length < 2800000 ? s.arquivoB64 : "",
          emailEnviado: s.emailEnviado || null,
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
        s.arquivoB64 = v.arquivoB64 || "";
        s.emailEnviado = v.emailEnviado || null;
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
      try {
        const pc = this.porContaLinhas();
        const aba = [["Empresa", "CNPJ", "Conta corrente", "Centro de custo", "Nota", "Boletos", "Pagar"]];
        pc.empresas.forEach((e) => e.contas.forEach((c) => c.ccs.forEach((x) => aba.push([e.nome, fmtCnpj(e.cnpj), c.texto, x.cc + (x.nome ? " " + x.nome : ""), x.rotulo || "", x.boletos, x.valor]))));
        pc.conferir.forEach((c) => aba.push(["Sem centro de custo (conferir)", "", "", c.empreendimento, "", c.boletos, c.valor]));
        aba.push(["Total", "", "", "", "", "", pc.total]);
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aba), "Por empresa e conta");
      } catch (e) { console.warn("[Honorários] aba por conta", e); }
      const det = [["Empreendimento", "Cliente", "Título", "Parcelas", "Pagamento", "Valor do boleto", "Pago no Sienge", "Dias de atraso", "Honorários cobrados", "Teto", "Cobrado a mais", "Situação", "Observações"]]
        .concat(s.resultado.linhas.map((l) => [
          l.empreendimento, l.cliente, l.titulo, l.parcelasTexto, dataBr(l.pagamento), l.boleto, l.pagoSienge != null ? l.pagoSienge : "",
          (l.parcelasSienge || []).filter((p) => p.achada).map((p) => p.parcela + ": " + p.dias).join(" | "),
          l.cobrado, l.teto, l.excesso, (SITUACOES[l.situacao] || {}).rot || l.situacao, (l.avisos || []).join(" ")
        ]));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(det), "Detalhe");
      XLSX.writeFile(wb, "Honorarios R Cordeiro - apuracao " + (s.competencia || "") + ".xlsx");
    },

    // 11/12/2026: "Para conferir" = só o que muda o valor (cobrou a mais, não aplica, não achado). Avisos que não mudam
    // o valor (boleto diferente do Sienge, parcela digitada em data...) ficam na linha, mas não entram na conta.
    ehProblema(l) { return ["a_mais", "nao_aplica", "nao_achado"].indexOf(l.situacao) >= 0; },
    linhasVisiveis() {
      const s = this.state;
      const todas = (s.resultado && s.resultado.linhas) || [];
      if (s.filtro === "todas") return todas;
      if (s.filtro === "problemas") return todas.filter((l) => this.ehProblema(l));
      return todas.filter((l) => l.situacao === s.filtro);
    },
    alternarDetalhe(i) { const el = document.getElementById("hex-av-" + i); if (el) el.classList.toggle("on"); },

    /** Resumo em linguagem simples para a análise: o que pagar, o que glosar e o que conferir. */
    resumoHtml(r) {
      const t = r.total;
      const ps = t.porSituacao || {};
      const L = r.linhas;
      const soma = (f, k) => r2(L.filter(f).reduce((x, l) => x + (Number(l[k]) || 0), 0));
      const aMais = L.filter((l) => l.situacao === "a_mais");
      const naoAplica = L.filter((l) => l.situacao === "nao_aplica");
      const naoAchado = L.filter((l) => l.situacao === "nao_achado");
      const glosaNota = r2(t.nota - t.notaCorrigida);
      // 12/12/2026: resumo objetivo: a conta da nota numa linha e só o que precisa de atenção, clicável.
      const alerta = (f, cls, txt) => `<button type="button" class="hex-al ${cls}" onclick="HonorariosExternosApp.irPara('${f}')">${txt}</button>`;
      const alertas = [
        aMais.length ? alerta("a_mais", "ruim", `✂️ ${aMais.length} acima de 10% · R$ ${brl(soma((l) => l.situacao === "a_mais", "excesso"))}`) : "",
        naoAplica.length ? alerta("nao_aplica", "ruim", `⏱️ ${naoAplica.length} sem 31 dias · R$ ${brl(soma((l) => l.situacao === "nao_aplica", "excesso"))}`) : "",
        naoAchado.length ? alerta("nao_achado", "atencao", `🔎 ${naoAchado.length} não achados no Sienge`) : ""
      ].filter(Boolean);
      return `<div class="hex-resumo2">
        <div class="card hex-conta">
          <div class="hex-c"><span>R Cordeiro pediu</span><strong>R$ ${brl(t.nota)}</strong><small>${t.linhas} boletos</small></div>
          <div class="hex-op">−</div>
          <div class="hex-c ${glosaNota > 0 ? "ruim" : "zero"}"><span>Glosa</span><strong>R$ ${brl(glosaNota)}</strong><small>${glosaNota > 0 ? "cobrado a mais" : "nada cobrado a mais"}</small></div>
          <div class="hex-op">=</div>
          <div class="hex-c pagar"><span>Pagar na nota</span><strong>R$ ${brl(t.notaCorrigida)}</strong><small>retenção <input type="number" step="0.01" value="${esc(this.state.pctImposto)}" onchange="HonorariosExternosApp.trocarImposto(this.value)" title="Percentual de retenção de impostos">%</small></div>
        </div>
        <div class="hex-als">${alertas.length ? `<span>Conferir:</span>${alertas.join("")}` : `<span class="hex-al ok">✅ Todos os boletos dentro da regra</span>`}</div>
      </div>`;
    },

    base64(buf) {
      const u8 = new Uint8Array(buf);
      let out = "";
      for (let i = 0; i < u8.length; i += 0x8000) out += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
      return btoa(out);
    },

    /* 17/12/2026: e-mail de faturamento: configuração (destinatários e textos) e envio com prévia. */
    CFG_COL: "honorarios_externos_config",
    CFG_ID: "email",
    async lerConfigEmail() {
      try {
        const snap = await window.DadosNucleo.lerConfig(this.CFG_ID, this.CFG_COL, { fresco: true });
        return (snap && snap.exists() ? snap.data() : null) || {};
      } catch (e) { return {}; }
    },
    modal(id, titulo, corpo, rodape, largura) {
      document.getElementById(id)?.remove();
      const el = document.createElement("div");
      el.id = id;
      el.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:10050;display:flex;align-items:center;justify-content:center;padding:16px";
      el.innerHTML = `<div style="background:#fff;border-radius:14px;max-width:${largura || 620}px;width:100%;max-height:90vh;display:flex;flex-direction:column;box-shadow:0 20px 50px rgba(0,0,0,.25)">
          <div style="padding:16px 20px;border-bottom:1px solid #e2e8f0"><h3 style="margin:0;color:#105436;font-size:1.05rem">${titulo}</h3></div>
          <div style="padding:14px 20px;overflow:auto">${corpo}</div>
          <div style="padding:12px 20px;border-top:1px solid #e2e8f0;display:flex;justify-content:flex-end;gap:8px;align-items:center">${rodape}
            <button type="button" class="btn" style="background:#f97316;color:#fff" onclick="document.getElementById('${id}').remove()">Fechar</button></div></div>`;
      document.body.appendChild(el);
      return el;
    },
    async abrirConfigEmail() {
      const c = await this.lerConfigEmail();
      const campo = (k, rot, dica, area) => `<label style="display:block;margin:0 0 12px;font-size:.82rem;font-weight:700;color:#334155">${rot}
          ${area ? `<textarea class="form-control" data-k="${k}" rows="3" style="margin-top:4px;width:100%">${esc(c[k] || "")}</textarea>` : `<input type="text" class="form-control" data-k="${k}" value="${esc(c[k] || "")}" style="margin-top:4px;width:100%">`}
          <small style="display:block;font-weight:400;color:#64748b;margin-top:2px">${dica}</small></label>`;
      const el = this.modal("hex-cfg-email", "⚙️ E-mail de faturamento dos honorários",
        campo("para", "📨 Para", "E-mails separados por vírgula (quem fatura).") +
        campo("cc", "👥 Cópia (Cc)", "Opcional.") +
        campo("remetente", "📤 Caixa de envio", "Caixas liberadas no Integra. Padrão: financeiro@mouraleite.com.br (se não estiver liberada, sai pela caixa padrão do Integra com o financeiro em cópia).") +
        campo("abertura", "👋 Abertura", "Ex.: {{SAUDACAO}}, Janaina. Os honorários de {{COMPETENCIA}} estão corretos. Pode seguir com o faturamento:", true) +
        campo("fechamento", "✅ Pedido final", "Ex.: Naiara, favor gerar os pedidos e anexar o relatório Excel.", true) +
        `<div style="font-size:.78rem;color:#475569;margin:-4px 0 4px"><b>Variáveis</b> (clique para inserir no campo em que o cursor está): ${Puro.VARIAVEIS_EMAIL.map(([k, t]) => `<button type="button" class="hex-var" data-var="${k}" title="${esc(t)}" style="border:1px solid #bbf7d0;background:#f0fdf4;color:#105436;border-radius:999px;padding:2px 10px;margin:2px;font:inherit;font-size:.75rem;font-weight:700;cursor:pointer">{{${k}}}</button>`).join("")}<div style="color:#64748b;margin-top:2px">{{SAUDACAO}} vira "Bom dia", "Boa tarde" ou "Boa noite" pela hora do envio.</div></div>`,
        `<span class="hex-cfg-msg" style="font-size:.82rem;color:#64748b;margin-right:auto"></span><button type="button" class="btn btn-primary" data-f="salvar">Salvar</button>`);
      // 17/12/2026: variáveis entram no último campo de texto (Abertura / Pedido final) em que o cursor esteve.
      let alvo = el.querySelector('textarea[data-k="abertura"]');
      el.querySelectorAll("textarea[data-k]").forEach((t) => { t.addEventListener("focus", () => { alvo = t; }); });
      el.querySelectorAll(".hex-var").forEach((b) => {
        b.onmousedown = (e) => e.preventDefault();
        b.onclick = () => {
          if (!alvo) return;
          const ins = "{{" + b.getAttribute("data-var") + "}}";
          const i = alvo.selectionStart != null ? alvo.selectionStart : alvo.value.length, f = alvo.selectionEnd != null ? alvo.selectionEnd : i;
          alvo.value = alvo.value.slice(0, i) + ins + alvo.value.slice(f);
          alvo.focus(); alvo.selectionStart = alvo.selectionEnd = i + ins.length;
        };
      });
      // 17/12/2026: a caixa de envio vira lista com as caixas já liberadas no Integra (sem digitar).
      try {
        const r = await fetch("/api/honorarios-email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "caixas" }) });
        const j = await r.json().catch(() => ({}));
        const caixas = (j && Array.isArray(j.caixas)) ? j.caixas : [];
        const inp = el.querySelector('input[data-k="remetente"]');
        if (inp && caixas.length) {
          const atual = String(c.remetente || "").trim().toLowerCase();
          const ops = [`<option value="">Padrão (financeiro@mouraleite.com.br)</option>`]
            .concat(caixas.map((x) => `<option value="${esc(x)}"${x === atual ? " selected" : ""}>${esc(x)}</option>`));
          if (atual && caixas.indexOf(atual) < 0) ops.push(`<option value="${esc(atual)}" selected>${esc(atual)} (não liberada no Integra)</option>`);
          const sel = document.createElement("select");
          sel.className = "form-control"; sel.setAttribute("data-k", "remetente"); sel.style.cssText = inp.style.cssText; sel.style.height = "40px";
          sel.innerHTML = ops.join("");
          inp.replaceWith(sel);
        }
      } catch (e) { /* fica o campo de texto */ }
      el.querySelector('[data-f="salvar"]').onclick = async () => {
        const novo = Object.assign({}, c);
        el.querySelectorAll("[data-k]").forEach((i) => { novo[i.getAttribute("data-k")] = String(i.value || "").trim(); });
        const emails = (v) => String(v || "").split(/[,;\s]+/).filter(Boolean);
        const ruim = emails(novo.para).concat(emails(novo.cc), emails(novo.remetente)).find((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
        const msg = el.querySelector(".hex-cfg-msg");
        if (ruim) { msg.style.color = "#b91c1c"; msg.textContent = "E-mail inválido: " + ruim; return; }
        if (!emails(novo.para).length) { msg.style.color = "#b91c1c"; msg.textContent = "Informe ao menos um destinatário."; return; }
        novo.atualizadoPor = this.usuario(); novo.atualizadoEm = new Date().toISOString();
        try {
          await window.DadosNucleo.gravarConfig(this.CFG_ID, novo, null, this.CFG_COL);
          msg.style.color = "#166534"; msg.textContent = "✓ Salvo.";
          setTimeout(() => el.remove(), 900);
        } catch (e) { msg.style.color = "#b91c1c"; msg.textContent = "Não salvou: " + ((e && e.message) || e); }
      };
    },
    grupos() {
      const s = this.state;
      const ccs = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || [];
      const emps = (window.AppState && AppState.companies) || [];
      return Puro.gruposFaturamento(s.resultado.linhas, s.pctImposto,
        (id) => { const c = ccs.find((x) => String(x.id) === String(id)) || {}; return { nome: c.name || c.nome || "", companyId: c.companyId != null ? String(c.companyId) : "" }; },
        (id) => { const e = emps.find((x) => String(x.id) === String(id)) || {}; return { nome: e.name || e.tradeName || "", cnpj: e.cnpj || e.cnpjCpf || "" }; },
        (id) => (this._contas && this._contas[String(id)]) || null);
    },
    /** 18/12/2026: contas correntes de parceria dos centros de custo (Centros de custo › Conta de parceria). */
    async carregarContas() {
      if (this._contas || this._lendoContas || !window.DadosFinanceiro) return;
      this._lendoContas = true;
      try {
        const lista = await window.DadosFinanceiro.tabela("cc_conta_parceria").listar();
        const m = {};
        (lista || []).forEach((d) => { if (d && d.conta) m[String(d.id)] = d.conta; });
        this._contas = m;
        if (this.state.resultado) this.render();
      } catch (e) { console.warn("[Honorários] contas de parceria", e); }
      finally { this._lendoContas = false; }
    },
    contaTexto(c) {
      if (!c) return "Conta padrão da empresa";
      return [c.banco ? "Banco " + c.banco : "", c.agencia ? "Ag. " + c.agencia : "", c.numero ? "C/C " + c.numero : "", c.nome || ""].filter(Boolean).join(" · ") || "Conta de parceria";
    },
    /** Empresa → conta corrente → centros de custo, com o valor pedido pela R Cordeiro (honorários menos a retenção). */
    porContaLinhas() {
      const g = this.grupos();
      const empresas = g.empresas.map((e) => {
        const contas = new Map();
        e.notas.forEach((n) => n.ccs.forEach((c) => {
          const k = c.conta ? (c.conta.id || c.conta.numero || this.contaTexto(c.conta)) : "padrao";
          const ct = contas.get(k) || { texto: this.contaTexto(c.conta), parceria: !!c.conta, ccs: [], valor: 0, boletos: 0 };
          ct.ccs.push(Object.assign({ rotulo: n.rotulo || "" }, c));
          ct.valor = r2(ct.valor + c.valor); ct.boletos += c.boletos;
          contas.set(k, ct);
        }));
        return Object.assign({}, e, { contas: Array.from(contas.values()).sort((a, b) => Number(a.parceria) - Number(b.parceria) || a.texto.localeCompare(b.texto)) });
      });
      // Arredondamento da retenção por centro de custo × no total: a diferença de centavos vai para a maior linha,
      // para o total bater com "R Cordeiro pediu".
      const alvo = r2((this.state.resultado.total || {}).nota);
      const dif = r2(alvo - g.total);
      if (alvo && dif && Math.abs(dif) <= 0.5) {
        let maior = null;
        empresas.forEach((e) => e.contas.forEach((c) => { if (!maior || c.valor > maior.c.valor) maior = { e, c }; }));
        if (maior) {
          maior.c.valor = r2(maior.c.valor + dif); maior.e.total = r2(maior.e.total + dif); maior.c.ajuste = dif;
          const cc = maior.c.ccs.reduce((m, x) => (!m || x.valor > m.valor ? x : m), null);
          if (cc) cc.valor = r2(cc.valor + dif);
        }
        return { empresas, conferir: g.conferir, total: alvo };
      }
      return { empresas, conferir: g.conferir, total: g.total };
    },
    porContaHtml() {
      const d = this.porContaLinhas();
      if (!d.empresas.length && !d.conferir.length) return "";
      const linhas = [];
      d.empresas.forEach((e) => {
        linhas.push(`<tr class="hex-pc-emp"><td colspan="3"><b>${esc(e.nome)}</b>${e.cnpj ? ` <small class="hex-in">${esc(fmtCnpj(e.cnpj))}</small>` : ""}</td><td class="is-right">${e.contas.reduce((t, c) => t + c.boletos, 0)}</td><td class="is-right"><b>${brl(e.total)}</b></td></tr>`);
        e.contas.forEach((c) => {
          const ccs = c.ccs.map((x) => `${esc(x.cc)}${x.nome ? " " + esc(x.nome) : ""}${x.rotulo ? ` <small class="hex-in">(${esc(x.rotulo)})</small>` : ""} <small class="hex-in">R$ ${brl(x.valor)}</small>`).join("<br>");
          linhas.push(`<tr><td style="padding-left:22px">${c.parceria ? "🤝" : "🏢"} ${esc(c.texto)}</td><td colspan="2"><small>${ccs}</small></td><td class="is-right">${c.boletos}</td><td class="is-right"${c.ajuste ? ` title="Inclui ${brl(c.ajuste)} de arredondamento da retenção"` : ""}>${brl(c.valor)}</td></tr>`);
        });
      });
      d.conferir.forEach((c) => linhas.push(`<tr><td colspan="3"><span class="hex-tag ruim">Sem centro de custo no Sienge: conferir</span> ${esc(c.empreendimento)}</td><td class="is-right">${c.boletos}</td><td class="is-right">${brl(c.valor)}</td></tr>`));
      return `<div class="card hex-bloco">
        <div class="hex-bloco-hd"><b>🏦 Por empresa e conta corrente</b><small>valor pedido pela R Cordeiro (honorários menos a retenção), pelos centros de custo e contas de parceria</small></div>
        <div class="cc-scroll"><table class="cc-table hex-tab">
          <thead><tr><th>Empresa · conta corrente</th><th colspan="2">Centros de custo</th><th class="is-right">Boletos</th><th class="is-right">Pagar</th></tr></thead>
          <tbody>${linhas.join("")}</tbody>
          <tfoot><tr><td colspan="3">Total</td><td class="is-right">${this.state.resultado.total.linhas || ""}</td><td class="is-right">${brl(d.total)}</td></tr></tfoot>
        </table></div>
      </div>`;
    },
    async abrirEnvio() {
      const s = this.state;
      if (!s.resultado) return;
      const cfg = await this.lerConfigEmail();
      const u = (window.AppState && AppState.currentUser) || {};
      // 17/12/2026: pagamento da R Cordeiro em 15 dias após a emissão; quem aprova o envio pode mudar a data.
      const mais15 = new Date(Date.now() + 15 * 86400000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      const dados = { competencia: s.competencia, periodo: s.periodo, grupos: this.grupos(), arquivo: s.arquivoB64 ? s.arquivo : "", assinatura: u.name || u.nome || "",
        vencimento: (s.emailEnviado && s.emailEnviado.vencimento) || mais15 };
      dados.prazoPadrao = dados.vencimento === mais15;
      const em = Puro.emailFaturamento(dados, cfg);
      const semPara = !String(cfg.para || "").trim();
      const avisos = [];
      if (semPara) avisos.push("Configure os destinatários no ⚙️ antes de enviar.");
      if (!s.arquivoB64) avisos.push("O arquivo da R Cordeiro não está nesta apuração (guardada antes desta versão): suba o arquivo de novo para ir em anexo.");
      if (s.emailEnviado) avisos.push("Já enviado em " + new Date(s.emailEnviado.em).toLocaleString("pt-BR") + " por " + (s.emailEnviado.por || "—") + ".");
      const el = this.modal("hex-envio", "✉️ Enviar para faturamento",
        `<label style="display:flex;align-items:center;gap:8px;font-size:.84rem;font-weight:700;color:#1e3a8a;background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;padding:8px 10px;margin-bottom:8px">🗓️ Data de pagamento
           <input type="date" class="form-control hex-env-venc" value="${esc(dados.vencimento)}" style="width:auto">
           <small style="font-weight:400;color:#64748b">padrão: 15 dias após a emissão (${dataBr(mais15)})</small></label>
         <div style="font-size:.82rem;color:#334155;margin-bottom:8px"><b>Para:</b> ${esc(cfg.para || "—")}${cfg.cc ? ` · <b>Cc:</b> ${esc(cfg.cc)}` : ""}<br><b>Assunto:</b> ${esc(em.assunto)}</div>
         ${avisos.map((a) => `<div style="font-size:.8rem;color:#92400e;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:6px 10px;margin-bottom:6px">${esc(a)}</div>`).join("")}
         <div class="hex-env-prev" style="border:1px solid #e2e8f0;border-radius:10px;padding:14px;background:#fff">${em.html}</div>`,
        `<span class="hex-env-msg" style="font-size:.82rem;color:#64748b;margin-right:auto"></span><button type="button" class="btn btn-primary" data-f="enviar" ${semPara ? "disabled" : ""}>${s.emailEnviado ? "Enviar de novo" : "Enviar"}</button>`, 760);
      const venc = el.querySelector(".hex-env-venc");
      venc.onchange = () => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(venc.value)) { venc.value = dados.vencimento; return; }
        dados.vencimento = venc.value;
        dados.prazoPadrao = venc.value === mais15;
        el.querySelector(".hex-env-prev").innerHTML = Puro.emailFaturamento(dados, cfg).html;
      };
      const bt = el.querySelector('[data-f="enviar"]');
      bt.onclick = async () => {
        if (s.emailEnviado && !confirm("Este e-mail já foi enviado. Enviar de novo?")) return;
        const msg = el.querySelector(".hex-env-msg");
        bt.disabled = true; bt.textContent = "Enviando…"; msg.style.color = "#64748b"; msg.textContent = "";
        try {
          const r = await fetch("/api/honorarios-email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
            apuracaoId: this.idApuracao(), dados, anexo: s.arquivoB64 ? { nome: s.arquivo, b64: s.arquivoB64 } : null }) });
          const d = await r.json().catch(() => ({}));
          if (!r.ok || !d.ok) throw new Error(d.error || "O e-mail não saiu.");
          s.emailEnviado = d.emailEnviado || { em: new Date().toISOString(), por: this.usuario() };
          msg.style.color = "#166534";
          msg.textContent = "✓ Enviado para " + (d.para || []).join(", ") + (d.remetente ? " (de " + d.remetente + ")" : "") + ".";
          bt.remove();
          this.render();
        } catch (e) {
          bt.disabled = false; bt.textContent = "Tentar de novo";
          msg.style.color = "#b91c1c"; msg.textContent = (e && e.message) || "Falha no envio.";
        }
      };
    },

    render() {
      const el = this.root();
      if (!el) return;
      const s = this.state;
      const r = s.resultado;
      const t = r ? r.total : null;
      const chip = (k, ico, rot, n) => `<button type="button" class="hex-chip${s.filtro === k ? " on" : ""}" onclick="HonorariosExternosApp.filtrar('${k}')">${ico} ${esc(rot)}${n != null ? ` <b>${n}</b>` : ""}</button>`;
      const hist = (s.historico || []);
      let corpo = "";
      if (r) {
        const ps = t.porSituacao || {};
        const problemas = r.linhas.filter((l) => this.ehProblema(l)).length;
        const maxNota = Math.max(1, ...r.empreendimentos.map((e) => e.cobrado));
        const empRows = r.empreendimentos.map((e) => `<tr>
            <td><b>${esc(e.empreendimento)}</b><div class="hex-mini"><i style="width:${(e.cobrado / maxNota) * 100}%"></i></div></td>
            <td class="is-right">${e.linhas}</td><td class="is-right">${brl(e.cobrado)}</td><td class="is-right">${brl(e.teto)}</td>
            <td class="is-right">${e.excesso > 0 ? `<span class="hex-tag ruim">${brl(e.excesso)}</span>` : '<span class="hex-tag ok">—</span>'}</td>
            <td class="is-right"><b>${brl(r2(e.nota - r2(e.excesso * (1 - (Number(s.pctImposto) || 0) / 100))))}</b></td></tr>`).join("");
        const det = this.linhasVisiveis().map((l, i) => {
          const st = SITUACOES[l.situacao] || { rot: l.situacao, cor: "#334155", fundo: "#fff" };
          const dias = (l.parcelasSienge || []).map((p) => p.achada
            ? `<span class="hex-d ${p.aplica ? "ok" : "ruim"}" title="${esc(p.parcela)} · vencimento ${dataBr(p.venc)} · baixa ${dataBr(p.baixa)} · pago R$ ${brl(p.pago)}">${p.dias}d</span>`
            : `<span class="hex-d atencao" title="Parcela ${esc(p.parcela)} não achada">?</span>`).join("");
          const av = l.avisos || [];
          return `<tr>
            <td title="${esc(l.cliente)} · ${esc(l.empreendimento)}"><b class="hex-nm">${esc(l.cliente)}</b> <small class="hex-in">${esc(l.empreendimento)}</small></td>
            <td title="${esc(l.parcelasTexto)}">${esc(l.titulo)} <small class="hex-in">${esc(String(l.parcelasTexto || "").split(" - ").filter((x) => !/\//.test(x)).join(", ") || l.parcelasTexto)} · pago ${dataBr(l.pagamento)}</small></td>
            <td>${dias || "—"}</td>
            <td class="is-right">${brl(l.cobrado)} <small class="hex-in">teto ${brl(l.teto)}</small></td>
            <td class="is-right">${l.excesso > 0 ? `<span class="hex-tag ruim">${brl(l.excesso)}</span>` : "—"}</td>
            <td><span class="hex-pill" style="color:${st.cor};background:${st.fundo};">${esc(st.rot)}</span>
              ${av.length ? `<button type="button" class="hex-av-bt" onclick="HonorariosExternosApp.alternarDetalhe(${i})" title="${esc(av.join(" "))}">ⓘ ${av.length}</button><div class="hex-av" id="hex-av-${i}">${av.map((a) => `<div>• ${esc(a)}</div>`).join("")}</div>` : ""}</td>
            <td class="is-center"><button type="button" class="hex-ext" onclick="HonorariosExternosApp.baixarExtrato(${i}, this)" title="Baixar o extrato do título ${esc(l.titulo)} no Sienge" aria-label="Baixar extrato">📄</button></td>
          </tr>`;
        }).join("");
        corpo = `
          ${this.resumoHtml(r)}
          ${this.porContaHtml()}
          
            <div class="card hex-bloco">
              <div class="hex-bloco-hd"><b>🏘️ Por empreendimento</b><small>valor da nota já sem o cobrado a mais</small></div>
              <div class="cc-scroll"><table class="cc-table hex-tab">
                <thead><tr><th>Empreendimento</th><th class="is-right">Boletos</th><th class="is-right">Cobrado</th><th class="is-right">Teto</th><th class="is-right">Glosar</th><th class="is-right">Pagar</th></tr></thead>
                <tbody>${empRows}</tbody>
                <tfoot><tr><td>Total</td><td class="is-right">${t.linhas}</td><td class="is-right">${brl(t.cobrado)}</td><td class="is-right">${brl(t.teto)}</td><td class="is-right">${brl(t.excesso)}</td><td class="is-right">${brl(t.notaCorrigida)}</td></tr></tfoot>
              </table></div>
            </div>
          <div class="card hex-bloco" id="hex-boletos">
            <div class="hex-bloco-hd"><b>📋 Boletos</b>
              <div class="hex-chips">${chip("problemas", "⚠️", "Para conferir", problemas)}${chip("a_mais", "✂️", "Cobrou a mais", ps.a_mais || 0)}${chip("nao_aplica", "⏱️", "Menos de 31 dias", ps.nao_aplica || 0)}${chip("nao_achado", "🔎", "Não achado", ps.nao_achado || 0)}${chip("desconto", "🏷️", "Desconto", ps.desconto || 0)}${chip("ok", "✅", "OK", ps.ok || 0)}${chip("todas", "📄", "Todos", t.linhas)}</div>
            </div>
            <div class="cc-scroll" style="max-height:65vh;"><table class="cc-table hex-tab hex-bol">
              <colgroup><col style="width:30%"><col style="width:21%"><col style="width:11%"><col style="width:13%"><col style="width:7%"><col><col style="width:54px"></colgroup>
              <thead><tr><th>Cliente</th><th>Título · parcelas</th><th title="Dias de atraso de cada parcela na baixa (verde: 31+ dias)">Atraso</th><th class="is-right">Cobrado</th><th class="is-right">A mais</th><th>Situação</th><th class="is-center">Extrato</th></tr></thead>
              <tbody>${det || `<tr><td colspan="7" class="hex-vazio">${s.filtro === "problemas" ? "✅ Nada para conferir: todos os boletos estão dentro da regra." : "Nenhum boleto neste filtro."}</td></tr>`}</tbody>
            </table></div>
          </div>`;
      }
      el.innerHTML = `
        <div class="card hex-topo hex-topo2">
          <div class="hex-id">
            <span class="hex-ico">⚖️</span>
            <div><h2>Honorários externos <small>R Cordeiro${s.competencia ? ` · ${esc(Puro.competenciaTexto(s.competencia))}` : ""}</small><span class="hex-regra-i" title="Regra: só parcela paga com 31+ dias de atraso · até 10% do valor corrigido · desconto pode, cobrar a mais não">ⓘ</span></h2>
              <div class="hex-arq">${s.arquivo ? `📎 ${esc(s.arquivo)}${s.periodo ? ` · ${dataBr(s.periodo.de)} a ${dataBr(s.periodo.ate)}` : ""}` : `Nenhum arquivo carregado`}</div></div>
          </div>
          <div class="hex-acoes">
            ${hist.length ? `<select class="form-control hex-hist" onchange="if(this.value)HonorariosExternosApp.abrirApuracao(this.value)" title="Apurações anteriores"><option value="">🗂️ Anteriores</option>${hist.map((h) => `<option value="${esc(h.id)}">${esc(h.competencia || h.id)} · glosa R$ ${brl(h.total && h.total.excesso)}</option>`).join("")}</select>` : ""}
            ${r ? `<button type="button" class="btn btn-outline hex-bt hex-bt-ic" onclick="HonorariosExternosApp.buscarSienge()" ${s.leitura && s.leitura.linhas && s.leitura.linhas[0] && s.leitura.linhas[0].parcelas ? "title=\"Buscar no Sienge de novo\"" : "disabled title=\"Suba o arquivo de novo para buscar no Sienge\""}>↻</button>
            <button type="button" class="btn btn-outline hex-bt" onclick="HonorariosExternosApp.exportar()"><i data-lucide="download"></i> Excel</button>
            <button type="button" class="btn btn-outline hex-bt" onclick="HonorariosExternosApp.abrirEnvio()" title="${s.emailEnviado ? "Enviado em " + new Date(s.emailEnviado.em).toLocaleString("pt-BR") + " por " + esc(s.emailEnviado.por || "") : "E-mail ao financeiro com o valor de cada empresa e centro de custo"}">✉️ ${s.emailEnviado ? "Enviado" : "Enviar para faturamento"}</button>` : ""}
            ${this.podeEditar() ? `<button type="button" class="btn btn-outline hex-bt hex-bt-ic" onclick="HonorariosExternosApp.abrirConfigEmail()" title="Destinatários e texto do e-mail de faturamento">⚙️</button>` : ""}
            <label class="btn ${r ? "btn-outline" : "btn-primary"} hex-bt"><i data-lucide="upload"></i> ${r ? "Novo arquivo" : "Subir arquivo da R Cordeiro"}
              <input type="file" accept=".xlsx,.xls" style="display:none;" onchange="HonorariosExternosApp.lerArquivo(this.files[0]);this.value='';"></label>
            ${r && this.podeEditar() ? `<button type="button" class="btn btn-primary hex-bt" onclick="HonorariosExternosApp.salvar()" title="${s.salvoEm ? "Guardada em " + new Date(s.salvoEm).toLocaleString("pt-BR") : "Guardar a apuração"}"><i data-lucide="save"></i> Guardar</button>` : ""}
          </div>
          ${s.erro ? `<div class="hex-erro">${esc(s.erro)}</div>` : ""}
        </div>
        ${s.carregando ? `<div class="card" id="hex-proc-box">${this.progressoHtml()}</div>` : ""}
        ${!r && !s.carregando ? `<div class="card hex-vazio-grande">📤 Suba o fechamento mensal da R Cordeiro (Excel). O Integra busca no Sienge cada parcela paga, confere a regra e mostra o valor certo da nota.</div>` : ""}
        ${s.carregando ? "" : corpo}`;
      if (window.lucide && typeof lucide.createIcons === "function") lucide.createIcons();
    }
  };

  /* 12/12/2026: clicar no cliente abre a ficha dele já no título (extrato). O código do cliente vem do Sienge;
     nas apurações guardadas antes, procura pelo título no estoque comercial. */
  /* 12/12/2026: o nome não abre mais a ficha; o ícone na direita baixa o extrato do título no Sienge. */
  App.idCliente = async function (l) {
    let cid = String(l.clienteId || "").replace(/\D/g, "");
    if (!cid && l.titulo && window.sb) {
      try {
        const r = await window.sb.from("estoque_comercial").select("customer_id").eq("receivable_bill_id", l.titulo).not("customer_id", "is", null).limit(1);
        cid = String((r.data && r.data[0] && r.data[0].customer_id) || "").replace(/\D/g, "");
        if (cid) l.clienteId = cid;
      } catch (e) { /* sem código */ }
    }
    return cid;
  };
  App.baixarExtrato = async function (i, btn) {
    const l = this.linhasVisiveis()[i];
    if (!l) return;
    const aviso = (t) => (typeof window.showToast === "function" ? window.showToast(t, "error") : alert(t));
    if (!window.SiengeApiService || typeof SiengeApiService.getCustomerFinancialStatementsPdf !== "function") return aviso("Extrato indisponível nesta tela.");
    if (btn) { btn.disabled = true; btn.textContent = "⏳"; }
    try {
      const cid = await this.idCliente(l);
      if (!cid) throw new Error("não achei o cliente do título " + (l.titulo || "?"));
      const res = await SiengeApiService.getCustomerFinancialStatementsPdf(cid, l.titulo);
      const r0 = res && res.results && res.results[0];
      const url = r0 && (r0.urlReport || r0.value);
      if (!url) throw new Error("o Sienge não devolveu o extrato do título " + l.titulo);
      const a = document.createElement("a");
      a.href = `/api/proxy-download?url=${encodeURIComponent(url)}&filename=${encodeURIComponent("Extrato-" + l.titulo + ".pdf")}`;
      a.download = "Extrato-" + l.titulo + ".pdf";
      document.body.appendChild(a); a.click(); a.remove();
    } catch (e) { aviso("Não consegui baixar o extrato: " + (e.message || e)); }
    finally { if (btn) { btn.disabled = false; btn.textContent = "📄"; } }
  };

  App.abrirCliente = async function (i) {
    const l = this.linhasVisiveis()[i];
    if (!l) return;
    let cid = String(l.clienteId || "").replace(/\D/g, "");
    if (!cid && l.titulo && window.sb) {
      try {
        const r = await window.sb.from("estoque_comercial").select("customer_id").eq("receivable_bill_id", l.titulo).not("customer_id", "is", null).limit(1);
        cid = String((r.data && r.data[0] && r.data[0].customer_id) || "").replace(/\D/g, "");
        if (cid) l.clienteId = cid;
      } catch (e) { /* segue para o aviso */ }
    }
    if (!cid || typeof window.viewCustomerCard !== "function") {
      alert("Não achei o cadastro deste cliente pelo título " + (l.titulo || "?") + ". Procure em Relacionamento › Buscar Cliente.");
      return;
    }
    const det = document.getElementById("view-customer-details");
    const voltar = document.getElementById("btn-back-to-list");
    const txt = document.getElementById("text-back-to-list");
    if (voltar) {
      const antes = voltar.onclick;
      const rotAntes = txt ? txt.innerText : "";
      if (txt) txt.innerText = "Voltar aos honorários";
      voltar.onclick = function () {
        voltar.onclick = antes;
        if (txt) txt.innerText = rotAntes;
        if (det) det.style.display = "none";
        if (typeof window.switchTab === "function") window.switchTab("honorarios-externos", "Honorários externos");
      };
    }
    window.viewCustomerCard(cid, l.titulo, l.titulo);
  };

  window.HonorariosExternosApp = App;
  document.addEventListener("tabChanged", function (e) {
    if (e.detail === "honorarios-externos") App.init();
  });
})();
