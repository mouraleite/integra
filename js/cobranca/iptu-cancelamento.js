/**
 * 21/12/2026: Cancelamento pela NEX, sem restituição, com CPD (certidão positiva de IPTU): a empresa assume o IPTU.
 * Junto com o cancelamento o Integra cria o título a pagar no Sienge e anexa os documentos:
 *   - documento IPTU; observação "IPTU - <centro> - <unidade>" (ex.: IPTU - 13200 - 01-01);
 *   - credor: prefeitura da cidade do empreendimento (confirmada na tela); valor e vencimento lidos do boleto;
 *   - plano financeiro ativo com "IPTU" no nome; rateio da parametrização de parceiros (como os títulos de
 *     reembolso, PagarReembolsoApp.rateio, com o plano do IPTU); departamento Tesouraria; unidade apropriada;
 *   - anexos: CPD, boleto, extrato da dívida, cálculo da restituição com o IPTU, NEX enviada e AR digital.
 * Boleto, extrato e cálculo também sobem na unidade. O título fica no Follow-up CND (tituloPagar).
 * Nada roda sozinho: só no botão de cancelar o contrato, pelo operador.
 */
(function (raiz) {
  "use strict";

  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const r2 = (v) => Math.round(num(v) * 100) / 100;
  const semAcento = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  const brl = (v) => num(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const dataBr = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(String(iso || "")) ? String(iso).slice(0, 10).split("-").reverse().join("/") : "");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const somaDiasIso = (iso, n) => new Date(Date.parse(iso + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);

  /** Valor em reais escrito no boleto ("1.234,56"). */
  function valorBr(s) {
    const m = String(s || "").match(/(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})/);
    return m ? num(m[1].replace(/\./g, "") + "." + m[2]) : 0;
  }

  /**
   * Lê valor e vencimento do texto do boleto. Tenta a linha digitável (boleto bancário de 47 dígitos: fator de
   * vencimento e valor; arrecadação de 48 dígitos, começando com 8: só o valor) e os rótulos "Vencimento" e
   * "Valor do documento"/"Valor a pagar"/"Total". Devolve { valor, vencimento, fonte } (zeros quando não achou).
   */
  function lerBoletoTexto(texto) {
    const t = String(texto || "");
    const out = { valor: 0, vencimento: "", fonte: "" };
    const digitos = [];
    t.replace(/\r/g, "").split("\n").forEach((ln) => {
      (ln.match(/[\d. -]{44,70}/g) || []).forEach((x) => { const d = x.replace(/\D/g, ""); if (d.length === 47 || d.length === 48) digitos.push(d); });
    });
    for (const d of digitos) {
      if (d.length === 47) {
        const fator = num(d.slice(33, 37));
        const valor = num(d.slice(37)) / 100;
        if (fator >= 1000) {
          let venc = somaDiasIso("1997-10-07", fator);
          // Fator reiniciou em 1000 em 22/02/2025.
          if (venc < "2020-01-01") venc = somaDiasIso("2025-02-22", fator - 1000);
          if (venc >= "2025-02-22" || fator > 9000) out.vencimento = venc;
        }
        if (valor > 0) { out.valor = r2(valor); out.fonte = "linha digitável"; }
        if (out.valor) break;
      } else if (d.charAt(0) === "8") {
        const dados = d.slice(0, 11) + d.slice(12, 23) + d.slice(24, 35) + d.slice(36, 47);
        const ident = dados.charAt(2);
        const valor = num(dados.slice(4, 15)) / 100;
        if ((ident === "6" || ident === "8") && valor > 0) { out.valor = r2(valor); out.fonte = "código de barras"; break; }
      }
    }
    const linhas = t.replace(/\r/g, "").split("\n");
    const achaData = (re) => {
      for (let i = 0; i < linhas.length; i++) {
        if (!re.test(semAcento(linhas[i]))) continue;
        const bloco = linhas.slice(i, i + 3).join(" ");
        const m = bloco.match(/(\d{2})\/(\d{2})\/(\d{4})/);
        if (m) return m[3] + "-" + m[2] + "-" + m[1];
      }
      return "";
    };
    const achaValor = (re) => {
      for (let i = 0; i < linhas.length; i++) {
        if (!re.test(semAcento(linhas[i]))) continue;
        const v = valorBr(linhas.slice(i, i + 3).join(" ").replace(/\d{2}\/\d{2}\/\d{4}/g, ""));
        if (v > 0) return v;
      }
      return 0;
    };
    if (!out.vencimento) out.vencimento = achaData(/VENCIMENTO|PAGAVEL ATE|PAGAR ATE|DATA LIMITE/);
    if (!out.valor) {
      const v = achaValor(/VALOR DO DOCUMENTO|VALOR A PAGAR|VALOR COBRADO|TOTAL A PAGAR|VALOR TOTAL|\(=\) VALOR/);
      if (v) { out.valor = r2(v); out.fonte = "texto do boleto"; }
    } else if (out.fonte && !out.vencimento) {
      out.vencimento = achaData(/VENCIMENTO/);
    }
    return out;
  }

  /** Descrição do título: "IPTU - 13200 - 01-01" (unidade sem o centro na frente). */
  function descricao(cc, unidade) {
    const c = String(cc || "").replace(/\D/g, "");
    const u = String(unidade || "").replace(new RegExp("^\\s*" + c + "\\s*[-–]\\s*"), "").trim();
    return ["IPTU", c, u].filter(Boolean).join(" - ");
  }

  /** HTML do cálculo da restituição com o IPTU (vira PDF com window.nexHtmlToPdfFile). */
  function htmlCalculo(d) {
    const pago = num(d.pago), multa = num(d.multa), iptu = num(d.iptu), contrato = num(d.contrato);
    const antes = pago - multa;
    const final = antes - iptu;
    const linha = (rot, val, forte) => `<tr><td style="padding:6px 8px;border-bottom:1px solid #ccc;${forte ? "font-weight:bold;" : ""}">${esc(rot)}</td><td style="padding:6px 8px;border-bottom:1px solid #ccc;text-align:right;${forte ? "font-weight:bold;" : ""}">${esc(val)}</td></tr>`;
    return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:11pt;color:#000;">
      <h2 style="margin:0 0 4px;font-size:14pt;">Cálculo da simulação da restituição com o IPTU</h2>
      <p style="margin:0 0 12px;">${esc(d.cliente || "")} · título ${esc(d.titulo || "")} · ${esc(d.empreendimento || "")} · unidade ${esc(d.unidade || "")}</p>
      <table style="width:100%;border-collapse:collapse;font-size:10.5pt;">
        ${linha("Valor do contrato", brl(contrato))}
        ${linha("Valor pago pelo cliente", brl(pago))}
        ${linha("(−) Multa de 10% do contrato", brl(multa))}
        ${linha("(=) Saldo antes do IPTU", brl(antes))}
        ${linha("(−) IPTU em aberto da unidade (CPD da prefeitura)", brl(iptu))}
        ${linha("(=) Valor a restituir ao cliente", brl(Math.max(0, final)), true)}
        ${linha("IPTU que a empresa vai pagar", brl(iptu), true)}
      </table>
      <p style="margin:14px 0 0;line-height:1.5;">O contrato foi cancelado pelo rito da notificação extrajudicial (NEX entregue${d.nexEntrega ? " em " + esc(dataBr(d.nexEntrega)) : ""}, sem pagamento no prazo de 30 dias). O valor pago não cobre a multa contratual de 10% do contrato${iptu > 0 ? " nem o IPTU em aberto" : ""}: o cliente não tem valores a restituir${final < -0.009 ? " (faltariam " + esc(brl(-final)) + ")" : ""}. A certidão da prefeitura é positiva: o IPTU de ${esc(brl(iptu))} será pago pela empresa${d.vencimento ? ", com vencimento em " + esc(dataBr(d.vencimento)) : ""}.</p>
      <p style="margin:10px 0 0;font-size:9pt;color:#444;">Gerado pelo Integra em ${esc(dataBr(new Date().toISOString()))}${d.operador ? " por " + esc(d.operador) : ""}.</p>
    </div>`;
  }

  // ---------- Sienge (pelo proxy, com as funções do PagarReembolsoApp) ----------
  const PR = () => {
    const p = raiz.PagarReembolsoApp;
    if (!p || typeof p.siengeJson !== "function") throw new Error("Módulo de títulos a pagar indisponível. Recarregue a página.");
    return p;
  };

  let planosCache = null;
  /** Planos financeiros ativos com "IPTU" no nome. */
  async function planosIptu() {
    if (planosCache) return planosCache;
    let lista = [];
    if (raiz.SiengeApiService && typeof raiz.SiengeApiService.getPaymentCategories === "function") lista = await raiz.SiengeApiService.getPaymentCategories();
    planosCache = (lista || [])
      .filter((c) => /IPTU/.test(semAcento(c.name || c.description)) && String(c.flAtiva || "S").toUpperCase() !== "N")
      .map((c) => ({ id: String(c.id), nome: String(c.name || c.description || "").trim(), tp: String(c.tpConta || "").toUpperCase() }))
      .sort((a, b) => (a.tp === "R" ? 0 : 1) - (b.tp === "R" ? 0 : 1) || a.id.localeCompare(b.id, "pt-BR", { numeric: true }));
    return planosCache;
  }

  /** Credores prefeitura: os da cidade primeiro. */
  async function credoresPrefeitura(cidade) {
    const DF = raiz.DadosFinanceiro;
    let lista = [];
    if (DF && typeof DF.tabela === "function") {
      try { lista = await DF.tabela("sienge_creditors").listar({ colunas: "id, name, trade_name", filtros: [["name", "ilike", "%PREFEITURA%"]] }); } catch (e) { lista = []; }
      if (!lista || !lista.length) {
        try { lista = await DF.tabela("sienge_creditors").listar({ colunas: "id, name, trade_name", filtros: [["name", "ilike", "%MUNICIPIO%"]] }); } catch (e) { lista = lista || []; }
      }
    }
    const c = semAcento(cidade).replace(/[^A-Z ]/g, " ").replace(/\s+/g, " ").trim();
    const itens = (lista || []).map((x) => ({ id: String(x.id), nome: String(x.name || x.trade_name || x.tradeName || "").trim() })).filter((x) => x.id && x.nome);
    const daCidade = (x) => c && semAcento(x.nome).replace(/[^A-Z ]/g, " ").replace(/\s+/g, " ").indexOf(c) >= 0;
    itens.sort((a, b) => (daCidade(b) ? 1 : 0) - (daCidade(a) ? 1 : 0) || a.nome.localeCompare(b.nome, "pt-BR"));
    return { itens, sugerido: itens.find(daCidade) || null };
  }

  /** Rateio da parametrização de parceiros com o plano do IPTU (mesma regra dos títulos de reembolso). */
  async function rateio(cc, empresa, planoId) {
    const p = PR();
    const comPlano = Object.create(p);
    comPlano.CONTA = String(planoId);
    return p.rateio.call(comPlano, cc, empresa);
  }

  async function anexarArquivo(billId, file, descricaoAnexo) {
    const p = PR();
    const nome = String(descricaoAnexo || file.name || "anexo").slice(0, 80);
    const form = new FormData();
    const ext = (String(file.name || "").match(/\.[a-z0-9]{2,5}$/i) || [".pdf"])[0];
    form.append("file", file, nome.replace(/[\\/:*?"<>|]+/g, " ") + (new RegExp("\\" + ext + "$", "i").test(nome) ? "" : ext));
    const up = await fetch(p.siengeUrl("/bills/" + encodeURIComponent(billId) + "/attachments?description=" + encodeURIComponent(nome)), {
      method: "POST", headers: { Authorization: p.siengeAuth() }, body: form
    });
    if (!up.ok) {
      let msg = "";
      try { msg = await up.text(); } catch (e) {}
      throw new Error(msg.slice(0, 180) || ("Sienge " + up.status));
    }
  }

  const dataUrlParaArquivo = (dataUrl, nome) => {
    const m = String(dataUrl || "").match(/^data:([^;,]+)?(;base64)?,(.*)$/);
    if (!m) return null;
    const bin = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], nome, { type: m[1] || "application/octet-stream" });
  };

  /** NEX entregue (a que valeu para o cancelamento) com o PDF da carta e o AR digital/laudo. */
  async function documentosNex(customerId, saleId) {
    const out = { item: null, nex: null, ar: null, erros: [] };
    if (typeof raiz.loadNexHistory !== "function") { out.erros.push("histórico da NEX indisponível"); return out; }
    const hist = (await raiz.loadNexHistory(String(customerId), String(saleId))) || [];
    const item = (typeof raiz.nexCecReadyItem === "function" && raiz.nexCecReadyItem(hist)) || hist.find((x) => x && x.deliveredAt) || null;
    out.item = item;
    if (!item) { out.erros.push("NEX entregue não encontrada no histórico"); return out; }
    const nomeNex = "NEX enviada titulo " + saleId + ".pdf";
    try {
      const CE = raiz.CentralEmailApp;
      if (item.centralEmailEnvioId && CE && typeof CE.chamarApi === "function") {
        const r = await CE.chamarApi({ nexEnvio: String(item.centralEmailEnvioId) });
        if (r.ok && r.body && r.body.base64) out.nex = dataUrlParaArquivo("data:application/pdf;base64," + r.body.base64, nomeNex);
      }
      if (!out.nex && item.html && typeof raiz.nexHtmlToPdfFile === "function") out.nex = await raiz.nexHtmlToPdfFile(item.html, nomeNex);
    } catch (e) { out.erros.push("NEX: " + ((e && e.message) || e)); }
    if (!out.nex) out.erros.push("PDF da NEX não encontrado");
    try {
      const ar = item.arDigital;
      if (ar && ar.dataUrl) out.ar = dataUrlParaArquivo(ar.dataUrl, ar.fileName || ("AR digital titulo " + saleId + ".pdf"));
      if (!out.ar && item.centralEmailEnvioId && typeof raiz.nexLaudoWesendArquivo === "function") out.ar = await raiz.nexLaudoWesendArquivo(item.centralEmailEnvioId, saleId);
    } catch (e) { out.erros.push("AR digital: " + ((e && e.message) || e)); }
    if (!out.ar) out.erros.push("AR digital não encontrado");
    return out;
  }

  /**
   * Cria o título a pagar de IPTU e anexa os documentos. Pode ser chamado de novo (Tentar de novo): se o título já
   * foi criado (estado.billId), só refaz os anexos que faltaram.
   * dados: { client, contract, data, iptu: { boleto, extrato, cpd, valor, vencimento, credorId, credorNome, planoId },
   *          resumo: { contrato, pago, multa }, estado }
   */
  async function executar(dados, aviso) {
    const d = dados || {};
    const c = d.client || {};
    const ip = d.iptu || {};
    const st = d.estado || (d.estado = { billId: "", anexos: {}, unidade: {}, avisos: [] });
    const diz = (t) => { if (typeof aviso === "function") aviso(t); };
    const p = PR();
    const cc = String(Array.isArray(c.costCenterId) ? c.costCenterId[0] : c.costCenterId || "").split(",")[0].replace(/\D/g, "");
    const FC = raiz.FollowupCndApp;
    const ccObj = FC && typeof FC.ccDe === "function" ? FC.ccDe(cc) : null;
    const empresa = String(c.companyId || (FC && ccObj ? FC.empresaDe(ccObj).id : "") || "").replace(/\D/g, "");
    if (!empresa) throw new Error("Não achei a empresa do centro de custo " + cc + ".");
    const unidade = String(c.unitName || "").replace(new RegExp("^\\s*" + cc + "\\s*[-–]\\s*"), "").trim();
    const desc = descricao(cc, unidade);
    const valor = r2(ip.valor);
    if (!(valor > 0)) throw new Error("Informe o valor do IPTU.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ip.vencimento || ""))) throw new Error("Informe o vencimento do IPTU.");
    if (!ip.credorId) throw new Error("Escolha o credor (prefeitura).");
    if (!ip.planoId) throw new Error("Não achei o plano financeiro ativo de IPTU.");

    const op = (raiz.AppState && raiz.AppState.currentUser) || {};
    const nexDocs = await documentosNex(c.customerId, c.saleId);
    const calculo = typeof raiz.nexHtmlToPdfFile === "function"
      ? await raiz.nexHtmlToPdfFile(htmlCalculo({
        contrato: (d.resumo || {}).contrato, pago: (d.resumo || {}).pago, multa: (d.resumo || {}).multa, iptu: valor,
        vencimento: ip.vencimento, cliente: c.customerName, titulo: c.saleId, unidade, empreendimento: (ccObj && ccObj.name) || cc,
        nexEntrega: nexDocs.item && nexDocs.item.deliveredAt, operador: op.name || op.nome || op.email || ""
      }), "Calculo restituicao com IPTU titulo " + c.saleId + ".pdf")
      : null;

    // 23/12/2026: antes de (re)criar, procura o título desta venda no Sienge (mesma empresa, credor e número do
    // documento, cadastrado no dia da 1ª tentativa). Evita título duplicado quando o Sienge criou e não respondeu.
    if (!st.billId && st.tentouEm) {
      diz("Conferindo se o título de IPTU já existe no Sienge…");
      const ja = await acharIptu(p, empresa, ip.credorId, ("IPTU " + c.saleId).slice(0, 20), st.tentouEm);
      if (ja) { st.billId = String(ja); st.avisos.push("O título " + ja + " já estava no Sienge (tentativa anterior): foi aproveitado."); }
    }
    if (!st.billId) {
      diz("Criando o título a pagar de IPTU no Sienge…");
      const dep = await p.departamentoTesouraria();
      await p.garantirCentros();
      const rat = await rateio(cc, empresa, ip.planoId);
      const hoje = st.tentouEm || p.hoje();
      const docNum = ("IPTU " + c.saleId).slice(0, 20);
      const catalogo = unidade ? await p.unidade(cc, unidade) : null;
      const candidatos = [unidade];
      if (catalogo && catalogo.id != null && String(catalogo.id) !== unidade) candidatos.push(String(catalogo.id));
      const payload = {
        debtorId: parseInt(empresa, 10),
        creditorId: parseInt(String(ip.credorId).replace(/\D/g, ""), 10),
        documentIdentificationId: "IPTU",
        documentNumber: docNum,
        issueDate: hoje, installmentsNumber: 1, indexId: 0, baseDate: hoje, billDate: hoje,
        dueDate: ip.vencimento,
        totalInvoiceAmount: valor,
        notes: desc,
        discount: 0,
        budgetCategories: rat.map((r) => ({ costCenterId: r.costCenterId, paymentCategoriesId: String(ip.planoId), percentage: r.percentage })),
        departmentsCost: [{ departmentId: dep, percentage: 100 }],
        buildingsCost: [], taxes: [],
        units: []
      };
      const post = () => p.siengeJson("/bills", {
        method: "POST",
        headers: { Authorization: p.siengeAuth(), Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const criar = async () => {
        if (!unidade) return post();
        let ultimo = null;
        for (let i = 0; i < candidatos.length; i++) {
          payload.units = [{ unitId: String(candidatos[i]), costCenterId: parseInt(cc, 10), percentage: 100, principal: "S" }];
          try { return await post(); } catch (e) {
            ultimo = e;
            if (!/n[aã]o est[aá] cadastrad/i.test((e && e.message) || "") || i === candidatos.length - 1) throw e;
          }
        }
        throw ultimo;
      };
      let created = null;
      st.tentouEm = hoje;
      if (typeof d.aoMudar === "function") { try { await d.aoMudar(d); } catch (e) {} }
      try {
        created = await criar();
      } catch (e) {
        const msg = (e && e.message) || "";
        const doRateio = /par[aâ]metro 665|n[aã]o est[aá] autorizado|vinculados a empresa|percentage|percentual/i.test(msg);
        if (!doRateio || (payload.budgetCategories.length === 1 && String(payload.budgetCategories[0].costCenterId) === cc)) throw e;
        const tentado = payload.budgetCategories.map((b) => b.costCenterId + " " + b.percentage + "%").join(" · ");
        payload.budgetCategories = [{ costCenterId: parseInt(cc, 10), paymentCategoriesId: String(ip.planoId), percentage: 100 }];
        created = await criar();
        st.avisos.push("Rateio " + tentado + " recusado pelo Sienge (" + msg + "): lançado 100% no centro " + cc + ".");
      }
      let billId = created && created.body && (created.body.id || created.body.billId);
      if (!billId && created && created.res) {
        const loc = created.res.headers.get("Location") || created.res.headers.get("location") || "";
        const last = loc.split("/").filter(Boolean).pop();
        if (last && !isNaN(parseInt(last, 10))) billId = last;
      }
      if (!billId) billId = await acharIptu(p, empresa, ip.credorId, docNum, hoje);
      if (!billId) throw new Error("O Sienge criou o título de IPTU, mas não devolveu o número. Confira no Contas a pagar antes de tentar de novo.");
      st.billId = String(billId);
      st.rateio = payload.budgetCategories.map((b) => ({ cc: b.costCenterId, pct: b.percentage }));
    }

    const anexos = [
      ["cpd", ip.cpd, "CPD IPTU"],
      ["boleto", ip.boleto, "BOLETO IPTU"],
      ["extrato", ip.extrato, "EXTRATO DIVIDA IPTU"],
      ["calculo", calculo, "CALCULO RESTITUICAO COM IPTU"],
      ["nex", nexDocs.nex, "NEX ENVIADA"],
      ["ar", nexDocs.ar, "AR DIGITAL"]
    ];
    const faltas = [];
    for (const [k, file, nome] of anexos) {
      if (st.anexos[k]) continue;
      if (!file) { faltas.push(nome + " (arquivo não encontrado)"); continue; }
      diz("Anexando " + nome + " no título " + st.billId + "…");
      try { await anexarArquivo(st.billId, file, nome + " " + c.saleId); st.anexos[k] = true; }
      catch (e) { faltas.push(nome + ": " + ((e && e.message) || e)); }
    }
    // Boleto, extrato e cálculo também na unidade.
    if (typeof raiz.nexUploadToSiengeUnit === "function") {
      const naUnidade = [["boleto", ip.boleto, ["=BOLETO IPTU"]], ["extrato", ip.extrato, ["=EXTRATO IPTU"]], ["calculo", calculo, ["CALCULO DE DISTRATO", "CÁLCULO DE DISTRATO"]]];
      for (const [k, file, tags] of naUnidade) {
        if (st.unidade[k] || !file) continue;
        diz("Enviando " + tags[0].replace("=", "") + " para a unidade…");
        try { await raiz.nexUploadToSiengeUnit(c.customerId, c.saleId, file, tags, null, "cancelamento-iptu-" + k); st.unidade[k] = true; }
        catch (e) { faltas.push("Unidade " + tags[0].replace("=", "") + ": " + ((e && e.message) || e)); }
      }
    }
    // Follow-up CND: o título passa a ser acompanhado (baixa = IPTU pago).
    if (FC && Array.isArray(FC.itens) && !st.followup) {
      try {
        if (typeof FC.carregar === "function") await FC.carregar();
        const sid = String(c.saleId || "").replace(/^B-/i, "").split("-")[0];
        const it = FC.itens.find((x) => x && String(x.saleId) === sid && !x.cndEntregue);
        if (it) {
          Object.assign(it, { tituloPagar: st.billId, tituloDoc: "IPTU " + sid, tituloOrigem: "cancelamento", tituloInformadoEm: new Date().toISOString() });
          await FC.persistir();
          st.followup = true;
        } else {
          // 23/12/2026: antes sumia sem aviso. Não trava o fim: fica o aviso para incluir à mão.
          st.followup = "faltou";
          const t = "Follow-up CND: faltou. O título " + sid + " não está no acompanhamento (ou a CND já foi entregue); inclua o título a pagar " + st.billId + " à mão.";
          if (st.avisos.indexOf(t) < 0) st.avisos.push(t);
        }
      } catch (e) { faltas.push("Follow-up CND: " + ((e && e.message) || e)); }
    }
    st.faltas = faltas;
    (nexDocs.erros || []).forEach((x) => { if (!/não encontrad/.test(x) && st.avisos.indexOf(x) < 0) st.avisos.push(x); });
    return st;
  }

  /** Título a pagar de IPTU já criado: empresa, credor (prefeitura), número do documento e data de cadastro. */
  async function acharIptu(p, empresa, credorId, docNum, dia) {
    try {
      const cred = String(credorId || "").replace(/\D/g, "");
      const busca = await p.get("/bills?startDate=" + encodeURIComponent(dia) + "&endDate=" + encodeURIComponent(dia) + "&debtorId=" + encodeURIComponent(empresa) + (cred ? "&creditorId=" + encodeURIComponent(cred) : ""));
      const achou = ((busca && busca.results) || []).find((b) => String(b.documentNumber || "") === String(docNum));
      return (achou && (achou.id || achou.billId)) || "";
    } catch (e) { return ""; }
  }

  /* 23/12/2026: trabalho guardado. O título de IPTU do cancelamento deixa de existir só na memória da página:
     fica em configuracoes "iptu_pendentes/<título>" até terminar, com o que já foi feito (título criado, anexos,
     unidade, follow-up). Os arquivos não são guardados: ao retomar, o operador escolhe de novo só os que faltaram. */
  const PEND = "iptu_pendentes/";
  const sbOk = () => raiz.sb && typeof raiz.sb.from === "function";
  const ARQS = [["cpd", "CPD IPTU"], ["boleto", "BOLETO IPTU"], ["extrato", "EXTRATO DIVIDA IPTU"]];
  function paraGuardar(job) {
    const c = job.client || {}, ip = job.iptu || {}, st = job.estado || {};
    const op = (raiz.AppState && raiz.AppState.currentUser) || {};
    return {
      client: { saleId: c.saleId, customerId: c.customerId, customerName: c.customerName, costCenterId: c.costCenterId, unitName: c.unitName, companyId: c.companyId },
      iptu: { valor: ip.valor, vencimento: ip.vencimento, credorId: ip.credorId, credorNome: ip.credorNome || "", planoId: ip.planoId },
      resumo: job.resumo || {},
      estado: { billId: st.billId || "", tentouEm: st.tentouEm || "", anexos: st.anexos || {}, unidade: st.unidade || {}, followup: st.followup || false, avisos: st.avisos || [], faltas: st.faltas || [], rateio: st.rateio || null },
      atualizadoEm: new Date().toISOString(), por: op.email || ""
    };
  }
  async function guardarPendente(job) {
    if (!sbOk() || !job || !job.client || !job.client.saleId) return false;
    const r = await raiz.sb.from("configuracoes").upsert({ chave: PEND + String(job.client.saleId), valor: paraGuardar(job), atualizado_em: new Date().toISOString() }, { onConflict: "chave" });
    return !(r && r.error);
  }
  async function removerPendente(saleId) {
    if (!sbOk() || !saleId) return false;
    const r = await raiz.sb.from("configuracoes").delete().eq("chave", PEND + String(saleId));
    return !(r && r.error);
  }
  async function listarPendentes() {
    if (!sbOk()) return [];
    const r = await raiz.sb.from("configuracoes").select("chave, valor").like("chave", PEND + "%");
    if (r && r.error) throw new Error(r.error.message || String(r.error));
    return ((r && r.data) || []).map((x) => x.valor).filter((v) => v && v.client && v.client.saleId)
      .sort((a, b) => String(b.atualizadoEm || "").localeCompare(String(a.atualizadoEm || "")));
  }
  /** O que ainda falta no trabalho guardado: título, arquivos do operador (cpd/boleto/extrato) e etapas. */
  function faltandoDe(g) {
    const st = (g && g.estado) || {};
    return {
      titulo: !st.billId,
      // Boleto e extrato vão também para a unidade: faltando lá, o arquivo é pedido de novo.
      arquivos: ARQS.filter(([k]) => !(st.anexos || {})[k] || (k !== "cpd" && !(st.unidade || {})[k])).map(([k, nome]) => ({ k, nome })),
      outros: (st.faltas || []).filter((f) => !ARQS.some(([, nome]) => String(f).indexOf(nome) === 0))
    };
  }
  /** Job de volta a partir do guardado (sem arquivos: entram os que o operador escolher). */
  function jobDe(g, arquivos) {
    const st = JSON.parse(JSON.stringify((g && g.estado) || {}));
    st.anexos = st.anexos || {}; st.unidade = st.unidade || {}; st.avisos = st.avisos || [];
    return { client: Object.assign({}, g.client), iptu: Object.assign({}, g.iptu, arquivos || {}), resumo: g.resumo || {}, estado: st, contract: null, data: null };
  }

  /**
   * 23/12/2026: prévia do título antes de cancelar (só leitura: nada é criado nem anexado). Mostra empresa, descrição,
   * rateio que vai para o Sienge e se a NEX e o AR digital foram achados no histórico.
   * Devolve { empresa, cc, unidade, descricao, rateio: [{ cc, nome, pct }], nex, ar, erros: [] }.
   */
  async function previa(client, planoId) {
    const c = client || {};
    const out = { empresa: "", cc: "", unidade: "", descricao: "", rateio: [], nex: false, ar: false, erros: [] };
    const FC = raiz.FollowupCndApp;
    out.cc = String(Array.isArray(c.costCenterId) ? c.costCenterId[0] : c.costCenterId || "").split(",")[0].replace(/\D/g, "");
    const ccObj = FC && typeof FC.ccDe === "function" ? FC.ccDe(out.cc) : null;
    out.empresa = String(c.companyId || (FC && ccObj ? FC.empresaDe(ccObj).id : "") || "").replace(/\D/g, "");
    out.unidade = String(c.unitName || "").replace(new RegExp("^\\s*" + out.cc + "\\s*[-–]\\s*"), "").trim();
    out.descricao = descricao(out.cc, out.unidade);
    if (!out.empresa) out.erros.push("Empresa do centro de custo " + out.cc + " não encontrada.");
    if (planoId && out.empresa) {
      try {
        const p = PR();
        if (typeof p.garantirCentros === "function") await p.garantirCentros();
        const rat = await rateio(out.cc, out.empresa, planoId);
        const nomeCc = (id) => { const o = FC && typeof FC.ccDe === "function" ? FC.ccDe(String(id)) : null; return (o && o.name) || ""; };
        out.rateio = (rat || []).map((r) => ({ cc: String(r.costCenterId), nome: nomeCc(r.costCenterId), pct: num(r.percentage) }));
      } catch (e) { out.erros.push("Rateio: " + ((e && e.message) || e)); }
    }
    try {
      const hist = typeof raiz.loadNexHistory === "function" ? ((await raiz.loadNexHistory(String(c.customerId), String(c.saleId))) || []) : [];
      const item = (typeof raiz.nexCecReadyItem === "function" && raiz.nexCecReadyItem(hist)) || hist.find((x) => x && x.deliveredAt) || null;
      if (item) {
        out.nex = !!(item.centralEmailEnvioId || item.html);
        out.ar = !!((item.arDigital && item.arDigital.dataUrl) || item.centralEmailEnvioId);
      } else out.erros.push("NEX entregue não encontrada no histórico.");
    } catch (e) { out.erros.push("Histórico da NEX: " + ((e && e.message) || e)); }
    return out;
  }

  const API = { lerBoletoTexto, descricao, htmlCalculo, planosIptu, credoresPrefeitura, rateio, documentosNex, executar, valorBr, previa,
    acharIptu, guardarPendente, removerPendente, listarPendentes, faltandoDe, jobDe, paraGuardar };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  if (raiz && typeof raiz === "object" && raiz.window === raiz) raiz.IptuCancelamento = API;
})(typeof window !== "undefined" ? window : this);
