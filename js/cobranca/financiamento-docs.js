/* Documentos do interveniente quitante no financiamento.
   Etapa 1: termo de simulação do saldo devedor.
   Etapa 4: declaração de saldo devedor.
   Etapa 10: termo de quitação por financiamento.
   Os textos ficam em Configurações gerais → Documentos padrões.
   Ao gerar, abre a janela de visualização (mesma da NEX). "Imprimir / Salvar PDF" grava o PDF na etapa
   e envia à unidade no Sienge com o nome e a tag no padrão do Assistente de Anexos. */
(function () {
  const CFG = {
    simiq: {
      titleId: "doc-simiq-title",
      corpoId: "doc-simiq-corpo",
      storage: "crm_docpadrao_simiq",
      defaultTitle: "TERMO DE SIMULAÇÃO DO SALDO DEVEDOR PARA EFEITOS DE INTERVENIENTE QUITANTE",
      janela: "Termo de simulação do saldo devedor",
      tipoTermo: "simulacao-saldo-devedor",
      tag: "TERMO DE SIMULAÇÃO DO SALDO DEVEDOR (IQ)"
    },
    deciq: {
      titleId: "doc-deciq-title",
      corpoId: "doc-deciq-corpo",
      storage: "crm_docpadrao_deciq",
      defaultTitle: "DECLARAÇÃO DE SALDO DEVEDOR PARA EFEITOS DE INTERVENIENTE QUITANTE",
      janela: "Declaração de saldo devedor",
      tipoTermo: "declaracao-saldo-devedor",
      tag: "DECLARAÇÃO DE SALDO DEVEDOR (IQ)"
    },
    quifin: {
      titleId: "doc-quifin-title",
      corpoId: "doc-quifin-corpo",
      storage: "crm_docpadrao_quifin",
      defaultTitle: "TERMO DE QUITAÇÃO POR FINANCIAMENTO",
      janela: "Termo de quitação por financiamento",
      tipoTermo: "quitacao-financiamento",
      tag: "TERMO DE QUITAÇÃO POR FINANCIAMENTO"
    }
  };

  const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

  function dinheiro(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return "R$ 0,00";
    return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }

  function extenso(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return "";
    return typeof valorPorExtensoBRL === "function" ? valorPorExtensoBRL(v) : "";
  }

  function dataBr(raw) {
    const s = String(raw || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
      const p = s.split("-");
      return p[2] + "/" + p[1] + "/" + p[0];
    }
    return s || "—";
  }

  function dataExtensoDeIso(iso) {
    const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return "";
    return Number(m[3]) + " de " + MESES[Number(m[2]) - 1] + " de " + m[1];
  }

  function hojeIso() {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function numero(row, campo) {
    if (!row || row[campo] == null || row[campo] === "") return NaN;
    return Number(row[campo]);
  }

  function linhasSaldo(res) {
    if (!res) return [];
    if (Array.isArray(res)) return res;
    if (Array.isArray(res.data)) return res.data;
    if (Array.isArray(res.results)) return res.results;
    return [];
  }

  function emAberto(row) {
    const atual = numero(row, "currentBalance");
    const saldo = Number.isFinite(atual) ? atual : numero(row, "balance");
    const vp = numero(row, "presentValue");
    return (Number.isFinite(saldo) && saldo > 0.009) || (Number.isFinite(vp) && vp > 0.009);
  }

  function modelo(kind) {
    const cfg = CFG[kind];
    let salvo = {};
    try { salvo = JSON.parse(localStorage.getItem(cfg.storage) || "{}"); } catch (e) { salvo = {}; }
    const titleEl = document.getElementById(cfg.titleId);
    const corpoEl = document.getElementById(cfg.corpoId);
    const titulo = (titleEl && titleEl.value) || salvo[cfg.titleId] || cfg.defaultTitle;
    let corpo = (corpoEl && String(corpoEl.value || "").trim()) || salvo[cfg.corpoId] || (corpoEl && corpoEl.defaultValue) || "";
    // Modelo salvo antes do padrão Word (sem as variáveis novas): volta ao texto de fábrica.
    if ((kind === "simiq" || kind === "deciq") && corpoEl && !/\{\{\s*SALDO_DEVEDOR_PRESENTE\s*\}\}/.test(corpo)) {
      corpo = String(corpoEl.defaultValue || corpo);
    }
    return { cfg: cfg, titulo: titulo, corpo: String(corpo || "") };
  }

  const api = {
    numeroEtapa(etapa, indiceFolha) {
      const label = String((etapa && etapa.label) || "");
      const m = label.match(/^(\d+)\.\s+(\S)/);
      if (m && !/^\d/.test(m[2])) return parseInt(m[1], 10);
      return indiceFolha + 1;
    },

    docDaEtapa(etapa, indiceFolha) {
      if (indiceFolha < 0 || !etapa) return "";
      const n = this.numeroEtapa(etapa, indiceFolha);
      if (n === 1) return "simiq";
      if (n === 4) return "deciq";
      if (n === 10) return "quifin";
      return "";
    },

    ehEtapaQuitacao(stageId, index) {
      const folhas = this.folhasEtapa(this.catalogoEtapas());
      const idx = Number.isInteger(index) ? index : folhas.findIndex((f) => String(f.id) === String(stageId));
      if (idx < 0 || !folhas[idx]) return false;
      return this.docDaEtapa(folhas[idx], idx) === "quifin";
    },

    /* Tag da etapa: usa a tag cadastrada no Assistente de Anexos quando existir com esse nome; senão o nome padrão. */
    tagDaEtapa(kind) {
      const cfg = CFG[kind];
      if (!cfg) return "";
      const fold = typeof anexosFoldTag === "function"
        ? anexosFoldTag
        : (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
      const alvo = fold(cfg.tag);
      const achada = (this._tagsUnidade || []).find((t) => fold(t && t.name) === alvo);
      return achada && achada.name ? String(achada.name) : cfg.tag;
    },

    nomeArquivoPadrao(cc, unitName, tag, dateIso) {
      const m = String(dateIso || hojeIso()).match(/^(\d{4})-(\d{2})-(\d{2})/);
      const sufixo = m ? (" " + m[3] + "." + m[2] + "." + m[1]) : "";
      const unidade = String(unitName || "").replace(/^Quadra-Lote:\s*/i, "").replace(/-/g, " ").trim();
      const bruto = String(cc || "").trim() + " " + unidade + " - " + String(tag || "").replace(/[\\/]+/g, " ").trim() + sufixo + ".pdf";
      return typeof anexosSafeFileName === "function"
        ? anexosSafeFileName(bruto)
        : bruto.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim();
    },

    /* Variáveis do termo de simulação (etapa 1) e da declaração (etapa 4), a partir dos dados do contrato. */
    variaveisTermoSaldo(kind, proc, dados) {
      const holders = Array.isArray(dados.titulares) ? dados.titulares : [];
      if (!holders.length) throw new Error("Não encontrei titulares para preencher o documento.");
      const titularesTexto = holders.length === 1
        ? (holders[0].nome + " – CPF/CNPJ: " + holders[0].documento)
        : holders.map((p, idx) => (idx + 1) + "º TITULAR: " + p.nome + " – CPF/CNPJ: " + p.documento).join("\n");
      const dataExtenso = dataExtensoDeIso(dados.emissao);
      if (!dataExtenso) throw new Error("A data de emissão do documento é inválida.");
      const periodo = dados.periodoCongelamento || {};
      const saldoFmt = this.fmtMoney(dados.saldoPresente);
      const saldoExt = extenso(dados.saldoPresente);
      const comercialFmt = this.fmtMoney(dados.valorComercial);
      const comercialExt = extenso(dados.valorComercial);
      const validade = kind === "simiq" && dados.validadeExtenso
        ? (dados.validadeExtenso + " - " + (dados.validadeNumerica || dataBr(dados.validade)))
        : (dataExtensoDeIso(dados.validade) + " - " + dataBr(dados.validade));
      const numContrato = String(proc.contractNumber || proc.contractId || "—");
      return {
        PREAMBULO: String(dados.preambulo || "").trim(),
        EMPREENDIMENTO: String(dados.empreendimento || proc.emp || "—"),
        UNIDADE_NOME: String(dados.unidade || proc.unit || "—"),
        TITULARES_CONTRATO: titularesTexto,
        NOME_CLIENTE: holders[0].nome,
        CPF_CNPJ: holders[0].documento,
        VALOR_COMERCIAL: String(dados.valorComercialTexto || (comercialFmt.replace(/^R\$\s*/, "") + (comercialExt ? " (" + comercialExt + ")" : ""))),
        VALOR_COMERCIAL_FORMATADO: comercialFmt,
        VALOR_COMERCIAL_EXTENSO: comercialExt,
        SALDO_DEVEDOR_PRESENTE: String(dados.saldoPresenteTexto || (saldoFmt.replace(/^R\$\s*/, "") + (saldoExt ? " (" + saldoExt + ")" : ""))),
        SALDO_DEVEDOR: saldoFmt,
        SALDO_DEVEDOR_EXTENSO: saldoExt,
        SALDO_CORRIGIDO: saldoFmt,
        SALDO_CORRIGIDO_EXTENSO: saldoExt,
        PERIODO_CONGELAMENTO_INICIO: periodo.inicio ? dataBr(periodo.inicio) : "—",
        PERIODO_CONGELAMENTO_FIM: periodo.fim ? dataBr(periodo.fim) : "—",
        QTD_PARCELAS_CONGELADAS: String(periodo.quantidade || 0),
        VALIDADE: validade,
        DATA_EMISSAO_EXTENSO: dataExtenso,
        DATA_HOJE_EXTENSO: dataExtenso,
        DATA_ATUAL_EXTENSO: dataExtenso,
        DATA_BASE_SALDO: dataBr(dados.emissao),
        CIDADE_ATUAL: "Botucatu",
        TITULO: String(proc.titulo || proc.receivableBillId || "—"),
        NUM_CONTRATO: numContrato,
        NUMERO_CONTRATO: numContrato,
        EMPRESA_NOME: "MOURA LEITE LOTEAMENTOS"
      };
    },

    /* Preenche o modelo de Documentos padrões e devolve o que a janela e o PDF precisam. */
    montarDocumento(kind, map, info) {
      const doc = modelo(kind);
      if (!doc.corpo.trim()) {
        throw new Error("O modelo não está preenchido. Abra Configurações gerais → Documentos padrões e salve o texto.");
      }
      let corpo = doc.corpo;
      if (typeof applyDistratoConditionals === "function") {
        corpo = applyDistratoConditionals(corpo, { hasConjuge: !!map._HAS_CONJUGE });
      }
      const markup = typeof window.formatDocPadraoMarkup === "function" ? window.formatDocPadraoMarkup(corpo) : corpo;
      const rel = window.RelacionamentoApp;
      const preencher = rel && typeof rel._fillDocVars === "function"
        ? rel._fillDocVars(markup, map)
        : (typeof window.applyDistratoTemplateVars === "function" ? window.applyDistratoTemplateVars(markup, map) : markup);
      let filled = String(preencher || "");
      if (typeof window.centerSimpleDocSignature === "function") filled = window.centerSimpleDocSignature(filled);
      // Canais de Atendimento à esquerda, para não esticar o texto (justificado) nem afastar o telefone do rótulo.
      filled = filled.replace(/(<strong>\s*Canais de Atendimento\s*<\/strong>[\s\S]*?)(?=\n[ \t]*\n|$)/i, (m) => '<div style="text-align:left;white-space:pre-wrap;">' + m + "</div>");
      const topo = `<div style="font-family:'Times New Roman',serif;font-size:11pt;color:#111;margin:0 0 28px;">Título: ${this.esc(info.tituloNum || "—")} | Unidade: ${this.esc(info.unidadeRotulo || "—")}</div>
      <h2 style="text-align:center;color:#111;font-size:13pt;font-weight:bold;letter-spacing:0.02em;margin:0 0 22px;">${this.esc(doc.titulo)}</h2>`;
      const corpoCss = "font-family:'Times New Roman',serif;font-size:11pt;line-height:1.5;text-align:justify;white-space:pre-wrap;color:#111;";
      const visivel = (s) => String(s || "").replace(/<[^>]+>/g, "").trim();
      const blocos = [];
      filled.split(/\n[ \t]*\n/).map((b) => b.replace(/^\n+|\s+$/g, "")).filter((b) => visivel(b) || /<table/i.test(b)).forEach((b) => {
        const txt = visivel(b);
        if (blocos.length && /^_{5,}/.test(txt)) blocos[blocos.length - 1] += "\n\n" + b;
        else blocos.push(b);
      });
      return {
        titulo: doc.titulo,
        topo: topo,
        corpoCss: corpoCss,
        blocos: blocos.length ? blocos : [filled],
        filled: filled
      };
    },

    previaHtml(doc) {
      return doc.topo + `<div style="${doc.corpoCss}">${doc.filled}</div>`;
    },

    /* Etapas 1 e 4: monta o documento e abre a janela de visualização. */
    prepararPreviaTermoSaldo(kind, stageId, proc, dados, opcoes) {
      const map = this.variaveisTermoSaldo(kind, proc, dados);
      const codEmp = String(proc.costCenterId || proc.empId || "").trim();
      const unidadeRotulo = [codEmp, dados.unidade].filter(Boolean).join(" - ") || dados.unidade || "—";
      const doc = this.montarDocumento(kind, map, {
        tituloNum: String(proc.titulo || proc.receivableBillId || "—"),
        unidadeRotulo: unidadeRotulo
      });
      this.abrirPreviaDocumento(stageId, kind, { doc: doc, dados: dados, opcoes: opcoes || {} });
      return true;
    },

    abrirPreviaDocumento(stageId, kind, ctx) {
      const cfg = CFG[kind];
      const overlay = document.getElementById("pdf-view-overlay");
      const conteudo = document.getElementById("pdf-document-content");
      const titulo = document.getElementById("pdf-modal-title");
      const rel = window.RelacionamentoApp;
      if (!cfg) throw new Error("Documento da etapa não reconhecido.");
      if (!overlay || !conteudo) throw new Error("A janela de visualização do documento não está disponível. Atualize a página.");
      if (!rel || typeof rel._paginarDoc !== "function" || typeof rel._baixarPaginasPdf !== "function") {
        throw new Error("Gerador de PDF padrão (Documentos Padrões) não está disponível. Atualize a página e tente novamente.");
      }
      const tag = this.tagDaEtapa(kind);
      this._previa = Object.assign({ stageId: String(stageId), kind: kind, tag: tag, salvando: false }, ctx);
      if (titulo) titulo.textContent = cfg.janela;
      conteudo.innerHTML = this.previaHtml(ctx.doc);
      conteudo.scrollTop = 0;
      const aviso = document.getElementById("pdf-overlay-status");
      if (aviso) {
        aviso.textContent = this.ambienteDeTeste()
          ? "Ambiente de teste: ao salvar, o PDF fica só na etapa e não vai para o Sienge."
          : "Ao salvar, o PDF fica na etapa e vai para a unidade no Sienge com a tag “" + tag + "”.";
      }
      const botao = document.getElementById("pdf-overlay-imprimir");
      if (botao) botao.disabled = false;
      window._pdfOverlayBloqueado = false;
      window._pdfOverlayAcao = () => this.salvarPreviaDocumento();
      overlay.classList.remove("no-print-logo");
      overlay.classList.add("active");
      if (window.lucide) lucide.createIcons();
    },

    aoFecharPrevia() {
      if (this._previa && !this._previa.salvando) this._previa = null;
    },

    async salvarPreviaDocumento() {
      const previa = this._previa;
      const proc = FinanciamentoState.process;
      if (!previa || previa.salvando || !proc) return false;
      const cfg = CFG[previa.kind];
      const botao = document.getElementById("pdf-overlay-imprimir");
      const aviso = document.getElementById("pdf-overlay-status");
      const dizer = (texto) => { if (aviso) aviso.textContent = texto; };
      previa.salvando = true;
      window._pdfOverlayBloqueado = true;
      if (botao) botao.disabled = true;
      let erroSienge = "";
      let jaEstava = false;
      let soTeste = false;
      try {
        const rel = window.RelacionamentoApp;
        const unit = (previa.dados && previa.dados.unit) || {};
        const nome = this.nomeArquivoPadrao(unit.costCenterId || proc.costCenterId || proc.empId, unit.name || proc.unitName || proc.unit, previa.tag, previa.dados.emissao);
        dizer("Gerando o PDF…");
        const paginas = rel._paginarDoc(previa.doc.topo, previa.doc.blocos, previa.doc.corpoCss);
        const pdf = await rel._baixarPaginasPdf(paginas, nome, { retornar: true });
        const blob = pdf && typeof pdf.output === "function" ? pdf.output("blob") : null;
        if (!blob || !blob.size) throw new Error("O PDF ficou vazio.");
        dizer("Salvando o documento nesta etapa…");
        const termo = await this.guardarTermoSaldo(proc, previa.stageId, blob, previa.dados, Object.assign({}, previa.opcoes, {
          tipo: cfg.tipoTermo,
          fileName: nome,
          siengeTag: previa.tag
        }));
        if (this.ambienteDeTeste()) {
          // Teste: o documento fica só no Integra; o envio ao Sienge vale apenas em produção.
          soTeste = true;
        } else {
          dizer("Enviando para a unidade no Sienge…");
          this._erroEnvioTermo = "";
          const enviado = await this.enviarTermoSienge(previa.stageId, termo.id, { blob: blob, semRender: true });
          if (!enviado) erroSienge = this._erroEnvioTermo || "Não foi possível enviar ao Sienge.";
          jaEstava = !!(termo && termo.siengeJaExistia);
        }
        try {
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = nome;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
        } catch (eDownload) {
          console.warn("[Financiamento] cópia do PDF", eDownload);
        }
        // 19/12/2026: com a assinatura digital ligada no modelo (Documentos padrões), abre o envio para a Clicksign
        // (cliente, cônjuge e demais compradores; representante na ordem do modelo). Desligado: nada muda.
        try {
          if (window.DocAssinaturaEnvio && typeof DocAssinaturaEnvio.disponivel === "function" && DocAssinaturaEnvio.disponivel(previa.kind)) {
            const bytes = await blob.arrayBuffer();
            let cli = null;
            try { cli = await this.clienteDoProc(proc); } catch (eCli) { cli = null; }
            cli = cli || { id: proc.customerId, name: proc.customerName || "" };
            DocAssinaturaEnvio.abrir({
              tipo: previa.kind, bytes, nomeArquivo: nome, nome: (previa.doc && previa.doc.titulo) || cfg.janela || "Documento",
              cliente: cli.name || proc.customerName || "", titulo: String(proc.titulo || proc.receivableBillId || ""),
              unidade: unit.name || proc.unitName || proc.unit || "", centroId: String(unit.costCenterId || proc.costCenterId || proc.empId || ""),
              titularId: String(cli.id || proc.customerId || ""),
              pessoas: typeof window.legalDocAssinantes === "function" ? window.legalDocAssinantes(cli) : []
            });
          }
        } catch (eCs) { console.warn("[Financiamento] envio Clicksign", eCs); }
      } catch (e) {
        console.error("[Financiamento] salvar documento", e);
        dizer((e && e.message) || "Não foi possível salvar o documento.");
        previa.salvando = false;
        window._pdfOverlayBloqueado = false;
        if (botao) botao.disabled = false;
        return false;
      }
      const stageId = previa.stageId;
      previa.salvando = false;
      window._pdfOverlayBloqueado = false;
      if (typeof window.closePdfModal === "function") window.closePdfModal();
      this._previa = null;
      this.render();
      const st = document.getElementById("fin-termo-st-" + stageId);
      if (st) {
        st.textContent = soTeste
          ? "Documento salvo na etapa e baixado. Ambiente de teste: não foi enviado ao Sienge."
          : erroSienge
          ? ("Documento salvo na etapa e baixado, mas não foi para o Sienge: " + erroSienge + " Use “Enviar para o Sienge” no bloco de documentos.")
          : (jaEstava
            ? "Documento salvo na etapa. O arquivo já estava na unidade."
            : "Documento salvo na etapa, enviado à unidade no Sienge e baixado.");
      }
      return true;
    },

    async contratoDoProc(proc) {
      const sel = FinanciamentoState.selected;
      if (sel && sel.contract && String(sel.contractId) === String(proc.contractId)) return sel.contract;
      const lista = FinanciamentoState.contracts || [];
      const local = lista.find((c) => String(c.id || c.contractId) === String(proc.contractId));
      if (local) return local;
      const svc = window.SiengeApiService;
      if (svc && typeof svc.getSales === "function" && proc.customerId) {
        try {
          const sales = await svc.getSales(proc.customerId);
          if (Array.isArray(sales)) {
            return sales.find((c) => String(c.id || c.contractId) === String(proc.contractId))
              || sales.find((c) => String(c.receivableBillId || c.billReceivableId) === String(proc.titulo))
              || null;
          }
        } catch (e) {
          console.warn("[Financiamento] contrato", e);
        }
      }
      return {
        id: proc.contractId,
        contractNumber: proc.contractNumber,
        receivableBillId: proc.titulo,
        customerId: proc.customerId,
        costCenterId: proc.costCenterId,
        enterpriseId: proc.empId,
        companyId: proc.companyId,
        unitName: proc.unitName || proc.unit,
        unitId: proc.unitId || ""
      };
    },

    async clienteDoProc(proc) {
      const sel = FinanciamentoState.selected;
      let c = (sel && String(sel.customerId) === String(proc.customerId) && sel.customer) || null;
      if (!c && FinanciamentoState.customer && String(FinanciamentoState.customer.id) === String(proc.customerId)) {
        c = FinanciamentoState.customer;
      }
      const svc = window.SiengeApiService;
      if ((!c || !c.name) && svc && typeof svc.getCustomer === "function") {
        try { c = await svc.getCustomer(proc.customerId); } catch (e) { c = c || null; }
      }
      if (!c) c = { id: proc.customerId, name: proc.customerName || "" };
      if (typeof window.enrichCustomerForLegalDocs === "function") {
        try { c = await window.enrichCustomerForLegalDocs(c); } catch (e) {}
      }
      if (!c.cpfCnpj) c.cpfCnpj = c.cpf || c.cnpj || "";
      return c;
    },

    async saldoDoTitulo(proc, sale, customer) {
      const svc = window.SiengeApiService;
      const billId = String(proc.titulo || sale.receivableBillId || sale.billReceivableId || "").trim();
      let linhas = [];
      if (svc && typeof svc.getCustomerDebtBalance === "function" && billId && billId !== "—") {
        try {
          const res = await svc.getCustomerDebtBalance(billId, { companyId: proc.companyId || sale.companyId });
          linhas = linhasSaldo(res).filter((row) => !row.billReceivableId || String(row.billReceivableId) === billId);
        } catch (e) {
          console.warn("[Financiamento] saldo", e);
        }
      }
      linhas = linhas.filter(emAberto);
      linhas.sort((a, b) => String(a.dueDate || "").localeCompare(String(b.dueDate || "")));
      let presente = 0;
      let corrigido = 0;
      linhas.forEach((row) => {
        const vp = numero(row, "presentValue");
        const atual = numero(row, "currentBalance");
        const saldo = Number.isFinite(atual) ? atual : numero(row, "balance");
        if (Number.isFinite(vp)) presente += vp;
        if (Number.isFinite(saldo)) corrigido += saldo;
        else if (Number.isFinite(vp)) corrigido += vp;
      });
      if (!(presente > 0) && !(corrigido > 0) && svc && typeof svc.getTotalCurrentDebitBalance === "function") {
        const doc = String((customer && (customer.cpfCnpj || customer.cpf || customer.cnpj)) || "").replace(/\D/g, "");
        if (doc.length >= 11) {
          try {
            const tot = await svc.getTotalCurrentDebitBalance(doc, billId);
            presente = Number(tot && tot.presentValue) || 0;
            corrigido = Number(tot && (tot.totalBalance != null ? tot.totalBalance : tot.currentBalance)) || presente;
          } catch (e) {}
        }
      }
      return {
        linhas: linhas,
        presente: Math.round(presente * 100) / 100,
        corrigido: Math.round(corrigido * 100) / 100,
        billId: billId
      };
    },

    async valorPago(customer, sale) {
      const rel = window.RelacionamentoApp;
      if (!rel || typeof rel._valorPagoTitulo !== "function") return 0;
      try {
        const pago = await rel._valorPagoTitulo({ sale: sale, customer: customer, bill: null, adimplencia: null });
        return Number(pago) || 0;
      } catch (e) {
        return 0;
      }
    },

    async unidadeDoContrato(proc, sale) {
      const svc = window.SiengeApiService;
      const emp = proc.costCenterId || proc.empId || sale.enterpriseId || sale.costCenterId || "";
      const nome = String(sale.unitName || sale.unityName || proc.unitName || proc.unit || "").trim();
      let block = "";
      let lot = "";
      let area = "";
      let matricula = "";
      let unitId = sale.unitId || "";
      if (svc && unitId && typeof svc.getUnit === "function") {
        try {
          const u = await svc.getUnit(unitId);
          if (u) {
            if (u.block && u.block !== "N/D") block = u.block;
            if (u.lot && u.lot !== "N/D") lot = u.lot;
            area = u.privateArea || u.area || area;
          }
        } catch (e) {}
      }
      if (svc && typeof svc.getUnitDetails === "function" && emp && nome) {
        try {
          const det = await svc.getUnitDetails(emp, nome);
          const u = det && det.results && det.results[0];
          if (u) {
            matricula = u.legalRegistrationNumber || u.legalregistrationnumber || matricula;
            area = u.privateArea || u.Privatearea || area;
            unitId = unitId || u.id || "";
          }
        } catch (e) {}
      }
      if (!block || !lot) {
        const partes = nome.split("-").map((p) => p.trim()).filter(Boolean);
        if (partes.length >= 2) {
          block = block || partes[0];
          lot = lot || partes.slice(1).join("-");
        }
      }
      let areaLabel = "";
      if (area !== "" && area != null) {
        const n = Number(area);
        areaLabel = Number.isFinite(n) && !String(area).match(/m/)
          ? (n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " m²")
          : String(area);
      }
      return { emp: emp, nome: nome, block: block, lot: lot, area: area, areaLabel: areaLabel || "____", matricula: String(matricula || "").trim() || "____", unitId: unitId };
    },

    /* Etapa 10: termo de quitação por financiamento. Abre a janela de visualização. */
    async gerarTermoQuitacao(stageId) {
      const proc = FinanciamentoState.process;
      const btn = document.getElementById("fin-termo-gerar-" + stageId);
      const st = document.getElementById("fin-termo-st-" + stageId);
      if (!proc || String(proc.currentStageId || "") !== String(stageId) || !this.ehEtapaQuitacao(stageId)) return false;
      if (this._docBusy || this._previa) return false;
      this._docBusy = true;
      if (btn) { btn.disabled = true; btn.textContent = "Carregando…"; }
      const dizer = (texto) => { if (st) st.textContent = texto; };
      dizer("Consultando o título no Sienge…");
      try {
        const customer = await this.clienteDoProc(proc);
        const sale = await this.contratoDoProc(proc) || {};
        const saldo = await this.saldoDoTitulo(proc, sale, customer);
        const pago = await this.valorPago(customer, sale);
        const saldoUsado = saldo.presente > 0 ? saldo.presente : saldo.corrigido;
        let valorQuitacao = Number(proc.saldoDevedorDeclarado) > 0 ? Number(proc.saldoDevedorDeclarado) : saldoUsado;
        if (!(valorQuitacao > 0) && proc.saldoIq && Number(proc.saldoIq.valor) > 0) valorQuitacao = Number(proc.saldoIq.valor);
        if (!(valorQuitacao > 0)) valorQuitacao = pago;
        if (!(valorQuitacao > 0)) {
          dizer("Sem valor de quitação para este título. Gere antes a declaração na etapa 4 ou confira o título no Sienge.");
          return false;
        }
        const un = await this.unidadeDoContrato(proc, sale);
        const unit = {
          id: un.unitId,
          costCenterId: un.emp,
          block: un.block,
          lot: un.lot,
          area: un.area,
          name: un.nome
        };
        const saleDoc = Object.assign({}, sale, {
          id: sale.id || proc.contractId,
          customerId: proc.customerId,
          receivableBillId: saldo.billId || proc.titulo,
          costCenterId: un.emp,
          companyId: proc.companyId || sale.companyId,
          contractNumber: sale.contractNumber || proc.contractNumber,
          unitName: un.nome,
          block: un.block,
          lot: un.lot
        });
        let preamble = "";
        if (typeof window.getPreambleForContract === "function") {
          try { preamble = window.getPreambleForContract(unit, saleDoc) || ""; } catch (e) { preamble = ""; }
        }
        if (!preamble || /NÃO CADASTRADO/i.test(String(preamble))) {
          dizer("Falta o preâmbulo deste centro de custo. Cadastre-o antes de gerar o documento.");
          return false;
        }
        const valorContrato = Number(sale.totalSellingValue || sale.value || sale.contractValue || sale.updatedContractValue || 0);
        const emissao = hojeIso();
        const extras = {
          SALDO_DEVEDOR: dinheiro(saldoUsado),
          SALDO_DEVEDOR_EXTENSO: extenso(saldoUsado),
          SALDO_CORRIGIDO: dinheiro(saldo.corrigido || saldoUsado),
          SALDO_CORRIGIDO_EXTENSO: extenso(saldo.corrigido || saldoUsado),
          VALOR_QUITACAO: dinheiro(valorQuitacao),
          VALOR_QUITACAO_EXTENSO: extenso(valorQuitacao),
          VALOR_PAGO: dinheiro(pago),
          VALOR_PAGO_EXTENSO: extenso(pago),
          VALOR_CONTRATO: valorContrato > 0 ? dinheiro(valorContrato) : "____",
          VALOR_CONTRATO_EXTENSO: valorContrato > 0 ? extenso(valorContrato) : "",
          QTD_PARCELAS_ABERTAS: String(saldo.linhas.length || 0),
          DATA_BASE_SALDO: dataBr(emissao),
          MATRICULA: un.matricula,
          AREA_LOTE: un.areaLabel,
          NUM_CONTRATO: String(saleDoc.contractNumber || proc.contractNumber || "____"),
          NUMERO_CONTRATO: String(saleDoc.contractNumber || proc.contractNumber || "____")
        };
        const map = window.buildLegalDocVarMap
          ? window.buildLegalDocVarMap(customer, saleDoc, unit, { preambleText: preamble, map: extras, titulo: saldo.billId || proc.titulo })
          : Object.assign({ PREAMBULO: preamble, NOME_CLIENTE: customer.name || "" }, extras);
        Object.keys(extras).forEach((k) => { map[k] = extras[k]; });
        const codEmp = map.CODIGO_EMPREENDIMENTO && map.CODIGO_EMPREENDIMENTO !== "____" ? map.CODIGO_EMPREENDIMENTO : (un.emp || "");
        const quadraLote = [un.block, un.lot].filter(Boolean).join(" - ");
        const unidadeRotulo = [codEmp, quadraLote || un.nome].filter(Boolean).join(" - ");
        const doc = this.montarDocumento("quifin", map, {
          tituloNum: saldo.billId || proc.titulo || "—",
          unidadeRotulo: unidadeRotulo
        });
        const dados = {
          emissao: emissao,
          validade: "",
          unit: { id: un.unitId, name: un.nome, unitName: un.nome, costCenterId: un.emp, enterpriseId: un.emp, companyId: proc.companyId || sale.companyId || "" },
          saldoPresente: valorQuitacao
        };
        this.abrirPreviaDocumento(stageId, "quifin", { doc: doc, dados: dados, opcoes: {} });
        dizer("Confira o termo na janela aberta e use Imprimir / Salvar PDF.");
        return true;
      } catch (err) {
        console.error("[Financiamento] termo de quitação", err);
        dizer((err && err.message) || "Não foi possível gerar o termo de quitação. Confira o modelo em Documentos padrões.");
        return false;
      } finally {
        this._docBusy = false;
        const atual = document.getElementById("fin-termo-gerar-" + stageId);
        if (atual) { atual.disabled = false; atual.textContent = "Gerar termo de quitação"; }
      }
    }
  };

  Object.keys(api).forEach((nome) => {
    FinanciamentoApp[nome] = api[nome];
  });
})();
