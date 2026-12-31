/* Central de e-mail da cobrança.
   O operador grava o texto com variáveis, escolhe a tag da fila e quantos dias depois do vencimento o cliente entra na fila do dia. */
const CentralEmailApp = {
  state: { templates: [], pronto: false, aba: "reguas" },

  VARIAVEIS: [
    { token: "{{saudacao}}", label: "Bom dia / Boa tarde", grupo: "Saudação" },
    { token: "{{primeiro_nome}}", label: "Primeiro nome", grupo: "Cliente" },
    { token: "{{nome}}", label: "Nome completo", grupo: "Cliente" },
    { token: "{{unidade}}", label: "Unidade", grupo: "Imóvel" },
    { token: "{{empreendimento}}", label: "Empreendimento", grupo: "Imóvel" },
    { token: "{{cidade}}", label: "Cidade", grupo: "Imóvel" },
    { token: "{{titulo}}", label: "Título", grupo: "Imóvel" },
    { token: "{{vencimento}}", label: "Vencimento", grupo: "Parcelas" },
    { token: "{{texto_abertas}}", label: "Parcelas em aberto", grupo: "Parcelas" },
    { token: "{{ordinal_proxima}}", label: "Próxima parcela", grupo: "Parcelas" },
    { token: "{{vencimento_proxima}}", label: "Vencimento da próxima", grupo: "Parcelas" },
    { token: "{{ultimo_pagamento}}", label: "Data do último pagamento", grupo: "Parcelas" },
    { token: "{{quadro_parcelas}}", label: "Quadro de parcelas vencidas", grupo: "Parcelas" },
    { token: "{{extrato}}", label: "Extrato em anexo (PDF)", grupo: "Anexo" },
    { token: "{{boleto}}", label: "Boleto em anexo (vencimento e linha)", grupo: "Anexo" },
    { token: "{{botao_whatsapp}}", label: "Botão Fale com a Moura Leite", grupo: "Fale com a Moura Leite" },
    { token: "{{qr_code}}", label: "QR Code da Central (WhatsApp)", grupo: "Fale com a Moura Leite" },
    { token: "{{data_compra}}", label: "Data da compra (contrato)", grupo: "Eventos" },
    { token: "{{data_quitacao}}", label: "Data da quitação", grupo: "Eventos" },
    // 28/12/2026: datas da CEC (atraso, notificação recebida, fim do prazo de 30 dias e data do cancelamento).
    { token: "{{dias_atraso}}", label: "Dias em atraso", grupo: "CEC" },
    { token: "{{data_entrega_nex}}", label: "Notificação recebida em", grupo: "CEC" },
    { token: "{{data_fim_prazo}}", label: "Fim do prazo de 30 dias", grupo: "CEC" },
    { token: "{{data_cancelamento}}", label: "Data do cancelamento (CEC)", grupo: "CEC" },
    { token: "{{prazo_dias}}", label: "Prazo da cláusula suspensiva (dias)", grupo: "Suspensão" },
    { token: "{{vencimento_sinal}}", label: "Vencimento do sinal", grupo: "Suspensão" }
  ],

  TEXTO_EXTRATO: "Segue em anexo o extrato financeiro atualizado.",
  PARCELAS_EXEMPLO: [
    { numero: 3, tipo: "E2", vencimento: "2026-10-10", dias: 39, semJuros: 340.2, corrigido: 356.87 },
    { numero: 4, tipo: "E2", vencimento: "2026-11-10", dias: 8, semJuros: 340.2, corrigido: 342.1 }
  ],

  EXEMPLO: {
    primeiro_nome: "Nonata",
    nome: "NONATA NAYARA DE ARAÚJO MESQUITA",
    unidade: "Q 12 L 08",
    empreendimento: "Terras de Itu",
    cidade: "Itu",
    vencimento: "10/10/2026",
    texto_abertas: "01 parcela em aberto",
    ordinal_proxima: "2ª",
    vencimento_proxima: "10/11",
    ultimo_pagamento: "03/11/2026",
    titulo: "16752",
    dias_atraso: "109",
    data_entrega_nex: "10/11/2026",
    data_fim_prazo: "10/12/2026",
    data_cancelamento: "28/12/2026",
    prazo_dias: "(prazo do cadastro do centro de custo)",
    vencimento_sinal: "(vencimento do sinal)",
    boleto: "Segue em anexo o boleto com vencimento em 10/12/2026. Linha digitável: 34191.09008 01234.567890 12345.678901 1 12340000035687"
  },

  /** Data do último pagamento do título, pela mesma conta da coluna "Últ. Pagto" da Fila (dias desde o pagamento,
      na janela de pagamentos recentes). Fora dela a Fila mostra "Sem Pagto"; aqui sai "sem pagamento recente". */
  ultimoPagamentoDe(client) {
    const d = typeof window.clientLastPaymentDays === "function" ? window.clientLastPaymentDays(client) : Infinity;
    if (Number.isFinite(d) && d >= 0) return this.dataMais(-Math.round(d));
    // 03/12/2026: a Fila só olha os últimos 30 dias. Fora disso vale a data buscada nas parcelas do título no Sienge.
    const doTitulo = client && this._ultPag && this._ultPag[String(client.saleId || "").replace(/\D/g, "")];
    return doTitulo || "sem pagamento recente";
  },

  /** Último pagamento de verdade (qualquer data) para quem não pagou nos últimos 30 dias: lê as parcelas do título
      no Sienge e pega a data mais recente de recebimento (distrato e cancelamento não contam). Guarda por título. */
  /* 28/12/2026: datas da NEX para a CEC (mesma regra da CEC em app.js: item pronto da NEX, entrega + 30 dias). */
  datasNexDe(client) {
    const k = String((client && client.customerId) || "") + "|" + String((client && client.saleId) || "");
    return (this._nexDatas || {})[k] || null;
  },

  async garantirDatasNex(client) {
    if (!client || typeof window.loadNexHistory !== "function" || typeof window.nexCecReadyItem !== "function") return null;
    this._nexDatas = this._nexDatas || {};
    const k = String(client.customerId || "") + "|" + String(client.saleId || "");
    if (this._nexDatas[k]) return this._nexDatas[k];
    try {
      const hist = await window.loadNexHistory(client.customerId, client.saleId);
      const ready = typeof window.nexCecDatesItem === "function" ? window.nexCecDatesItem(hist) : window.nexCecReadyItem(hist);
      const fmt = typeof window.nexFmtBr === "function" ? window.nexFmtBr : (d) => this.dataBr(d);
      const d = ready && ready.deliveredAt
        ? { entrega: fmt(ready.deliveredAt), fim: typeof window.nexAddDays === "function" ? fmt(window.nexAddDays(ready.deliveredAt, 30)) : "" }
        : { entrega: "", fim: "" };
      this._nexDatas[k] = d;
      return d;
    } catch (e) {
      return null;
    }
  },

  async garantirUltimoPagamento(clientes) {
    const api = window.SiengeApiService;
    if (!api || typeof api.getBillInstallments !== "function") return;
    this._ultPag = this._ultPag || {};
    const faltam = [];
    const vistos = {};
    (clientes || []).forEach((c) => {
      const id = String((c && c.saleId) || "").replace(/\D/g, "");
      if (!id || vistos[id] || this._ultPag[id]) return;
      const d = typeof window.clientLastPaymentDays === "function" ? window.clientLastPaymentDays(c) : Infinity;
      if (Number.isFinite(d) && d >= 0) return;
      vistos[id] = true;
      faltam.push({ id: id, customerId: String((c && c.customerId) || "").replace(/\D/g, "") });
    });
    // Recebimento de verdade: tira baixa por acordo/write-off, distrato, cancelamento, substituição e estorno.
    const ignorar = (r) => {
      if (!r) return true;
      if (typeof window.isWriteOffReceipt === "function" && window.isWriteOffReceipt(r)) return true;
      const nome = String(r.operationTypeName || r.operationName || r.typeName || r.receiptTypeName || "")
        .normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
      if (/DISTRAT|CANCEL|SUBSTITUI|ESTORN/.test(nome)) return true;
      const valor = Number(r.receiptValue != null ? r.receiptValue : (r.netAmount != null ? r.netAmount : (r.grossAmount != null ? r.grossAmount : (r.value != null ? r.value : 1))));
      return !(valor > 0);
    };
    const dataDe = (r) => {
      const v = String((r && (r.paymentDate || r.receiptDate || r.date)) || "");
      if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
      const m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
      return m ? m[3] + "-" + m[2] + "-" + m[1] : "";
    };
    const maisRecente = (parcelas) => {
      let ultima = "";
      (Array.isArray(parcelas) ? parcelas : []).forEach((p) => {
        const recibos = [].concat((p && p.receipts) || []);
        ((p && p.receiptsCategories) || []).forEach((cat) => (cat.receipts || []).forEach((r) => recibos.push(r)));
        recibos.forEach((r) => {
          if (ignorar(r)) return;
          const dt = dataDe(r);
          if (dt && dt > ultima) ultima = dt;
        });
      });
      return ultima;
    };
    // 03/12/2026: as parcelas do título (/installments) não trazem os recebimentos, então a data saía sempre
    // "nenhum pagamento registrado". A fonte certa é o extrato do cliente (o mesmo do "Ver extrato"), um por cliente.
    const extratos = {};
    const extratoDo = (customerId) => {
      if (!extratos[customerId]) {
        extratos[customerId] = typeof api.getCustomerFinancialStatements === "function"
          ? api.getCustomerFinancialStatements(customerId)
          : Promise.reject(new Error("sem extrato"));
      }
      return extratos[customerId];
    };
    let i = 0;
    const trabalhar = async () => {
      while (i < faltam.length) {
        const item = faltam[i++];
        const id = item.id;
        try {
          let ultima = "";
          let leu = false;
          if (item.customerId) {
            const fs = await extratoDo(item.customerId);
            const bills = ((fs && fs.results) || []).flatMap((it) => it.billsReceivable || it.billReceivable || it.bills || []);
            const bill = bills.find((b) => String(b.billReceivableId || b.receivableBillId || b.id || "").replace(/^B-/, "").split("-")[0] === id);
            if (bill) {
              leu = true;
              const lista = Array.isArray(bill.installments) && bill.installments.length
                ? bill.installments
                : [].concat(bill.paidInstallments || [], bill.dueInstallments || []);
              ultima = maisRecente(lista);
            }
          }
          if (!leu) ultima = maisRecente(await api.getBillInstallments(id));
          this._ultPag[id] = ultima ? ultima.split("-").reverse().join("/") : "nenhum pagamento registrado";
        } catch (e) {
          // Sienge fora: fica o texto de antes ("sem pagamento recente") e tenta de novo na próxima vez.
        }
      }
    };
    await Promise.all([trabalhar(), trabalhar(), trabalhar(), trabalhar()]);
  },

  esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  },

  podeEditar() {
    if (typeof window.hasCrmPerm !== "function") return true;
    return !!window.hasCrmPerm("sub_fin_cr_central_email_editar");
  },

  eu() {
    const u = (typeof window.crmUsuarioAcesso === "function" && window.crmUsuarioAcesso())
      || (window.AppState && window.AppState.currentUser)
      || {};
    return {
      email: String(u.email || "").trim().toLowerCase(),
      nome: String(u.name || "").replace(/ no usuário .+$/i, "").trim()
    };
  },

  souAdmin() {
    const u = (window.AppState && window.AppState.currentUser) || null;
    return typeof window.isCrmAdministrator === "function" && window.isCrmAdministrator(u);
  },

  /* 14/12/2026: operador de cobrança back office (perfil com BACK OFFICE) pode mandar o TESTE de um template para um
     cliente só (botão da prévia). Envio em massa, Forçar envio e Disparar agora continuam só do administrador.
     O servidor confere o perfil de novo e marca o envio como teste. */
  souBackOffice() {
    const u = (window.AppState && window.AppState.currentUser) || null;
    if (!u || this.souAdmin()) return false;
    const rec = typeof window.findCrmRegisteredUser === "function" ? window.findCrmRegisteredUser(u) : null;
    const p = String((rec && rec.profile_name) || u.profile_name || "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return p.includes("BACK OFFICE") || p.includes("BACKOFFICE");
  },

  podeTestar() { return this.souAdmin() || this.souBackOffice(); },

  /* Caixas de onde o e-mail pode sair. Vazio = caixa padrão do Integra (GRAPH_MAILBOX na Vercel).
     Cada caixa extra também precisa estar em GRAPH_MAILBOXES_EXTRAS na Vercel; sem isso o servidor recusa o envio. */
  CAIXAS_ENVIO: [
    { valor: "", rotulo: "Caixa padrão do Integra" },
    { valor: "recebimentos@mouraleite.com.br", rotulo: "recebimentos@mouraleite.com.br" },
    { valor: "controladoria@mouraleite.com.br", rotulo: "controladoria@mouraleite.com.br" },
    { valor: "financeiro@mouraleite.com.br", rotulo: "financeiro@mouraleite.com.br" }
  ],

  caixaValida(v) {
    const alvo = String(v || "").trim().toLowerCase();
    return this.CAIXAS_ENVIO.some((c) => c.valor === alvo) ? alvo : "";
  },

  rotuloCaixa(v) {
    const c = this.CAIXAS_ENVIO.find((x) => x.valor === this.caixaValida(v));
    return c ? c.rotulo : this.CAIXAS_ENVIO[0].rotulo;
  },

  assinatura(t) {
    return [t && t.nome, t && t.assunto, t && t.corpo, t && t.tag, t && t.diasVencido,
      (t && t.destino) || "contrato", (t && t.para) || "", (t && t.cc) || "", (t && t.remetente) || "", (t && t.layout) || "", JSON.stringify((t && t.layoutTextos) || {}), Number(t && t.diasPagamento) || 0,
      JSON.stringify(this.coresValidas(t && t.layoutCores)),
      !!(t && t.wesend), !!(t && t.wesend && t.anexarNex),
      // Público, gatilho e frequência também pedem nova aprovação quando mudam.
      JSON.stringify(this.publicoDe(t)), this.gatilhoDe(t), this.frequenciaDe(t), this.intervaloDe(t),
      !!(t && t.anexarBoletoValido), !!(t && t.gerarBoleto), this.boletoDiasDe(t),
      !!(t && t.wesendWhats), (t && t.wesendWhatsTemplate) || "", JSON.stringify((t && t.wesendWhatsVars) || {}),
      !!(t && t.dommus), (t && t.dommusTemplate) || "", JSON.stringify((t && t.dommusVars) || {}), !!(t && t.dommusAnexo),
      // 18/12/2026: HTML livre (criado com IA) e dias depois do evento também pedem nova aprovação.
      String((t && t.htmlLivre) || ""), this.diasEventoDe(t)].join("\u0001");
  },

  // Lista de e-mails válidos, sem repetição, a partir de texto separado por vírgula, ponto e vírgula ou espaço.
  listaEmails(texto) {
    const vistos = new Set();
    return String(texto || "").split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter((e) => {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || vistos.has(e)) return false;
      vistos.add(e);
      return true;
    });
  },

  emailsInvalidos(texto) {
    return String(texto || "").split(/[\s,;]+/).map((e) => e.trim()).filter((e) => e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
  },

  // Para quem vai o e-mail daquele cliente: e-mails do contrato ou o e-mail escolhido no template.
  destinatarios(t, client) {
    const para = t && t.destino === "fixo" ? this.listaEmails(t.para) : this.listaEmails(this.emailDe(client));
    return { para, cc: this.listaEmails(t && t.cc) };
  },

  iso(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },

  dataBr(iso) {
    const p = String(iso || "").slice(0, 10).split("-");
    return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : "";
  },

  dataDeMs(ms) {
    if (!ms) return "";
    const d = new Date(Number(ms));
    if (isNaN(d.getTime())) return "";
    // 30/12/2026: vencimento do Sienge vem como meia-noite UTC; no horário de Brasília virava o dia anterior (19/11 em vez de 20/11).
    if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0) return this.dataBr(d.toISOString().slice(0, 10));
    return this.dataBr(this.iso(d));
  },

  dataMais(dias) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + (Number(dias) || 0));
    return this.dataBr(this.iso(d));
  },

  titulo(texto) {
    return String(texto || "").toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase());
  },

  ordinal(n) {
    return Math.max(1, Number(n) || 1) + "ª";
  },

  tags(semExtras) {
    const G = window.FILA_QUEUE_GROUPS || {};
    const vistos = {};
    return Object.keys(G).map((k) => {
      const id = Number(G[k]);
      if (vistos[id]) return null;
      vistos[id] = true;
      const meta = typeof window.getFilaQueueGroupMeta === "function" ? window.getFilaQueueGroupMeta(id) : null;
      return { id, label: (meta && meta.label) || k };
    }).filter(Boolean).concat(semExtras ? [] : [{ id: this.TAG_ENVIAR_NEX, label: "Enviar Nex (0% pago e entrada Webro)" }])
      .sort((a, b) => a.label.localeCompare(b.label, "pt"));
  },

  /* O que cada tag da fila quer dizer (09/12/2026): aparece ao passar o mouse e embaixo do campo Tag. */
  DICA_TAG: {
    todas: "Todas as tags da fila de cobrança, menos as que você marcar abaixo para tirar.",
    suspensao: "Não é uma tag da fila: o e-mail sai quando alguém clica em \"Efetivar suspensão\" no contrato, pela WeSend, com a carta de suspensão em PDF anexa.",
    cec: "Não é uma tag da fila: o e-mail (e o WhatsApp, se marcado) sai quando alguém clica em \"Gerar CEC\" na ficha do cliente ou cancela o contrato no Sienge pelo Avaliar cancelamento (NEX cumprida, sem construção, até 10% pago), pela WeSend, com a Comunicação de Efetivação de Cancelamento em PDF anexa.",
    "-3": "Proposta aceita que já pode virar termo de confissão de dívida.",
    "-2": "Proposta de acordo feita, esperando o cliente pagar o sinal.",
    "-1": "Cliente já recebeu a NEX e o prazo dela terminou.",
    "0": "Acordo feito internamente (não judicial) com parcela vencida.",
    "1": "Não pagou nenhuma parcela do contrato, nem a entrada.",
    "2": "Pagou só a entrada pela Webro e nenhuma parcela depois.",
    "2.25": "Clientes de 0% Pago e de Pagamento de entrada Webro que ainda não receberam a NEX (etiqueta amarela \"N dias - Enviar Nex\" na fila).",
    "3": "Contrato marcado como sub judice no Sienge.",
    "4": "Marcado como sub judice só no Integra (o Sienge ainda não está).",
    "5": "Parcela de acordo judicial vencida há até 30 dias (fica com o Apoio Jurídico).",
    "6": "Acordo quebrado que deve ser executado pelo jurídico.",
    "7": "Cliente que voltou do jurídico recentemente.",
    "8": "Atraso alto: em análise interna antes de ir para o jurídico.",
    "8.5": "Acordo judicial quebrado há 31 dias ou mais: volta para o jurídico.",
    "8.75": "E-mail ao jurídico já enviado, mas o Sienge ainda não está sub judice.",
    "9": "Atraso acima do limite do jurídico: enviar para o jurídico.",
    "10": "Inadimplente sem pagamento nos últimos 30 dias (sem outra tag).",
    "11": "Inadimplente que pagou algo nos últimos 30 dias (sem outra tag)."
  },

  dicaTag(v) {
    return this.DICA_TAG[String(v)] || "";
  },

  pintarDicaTag() {
    const el = document.getElementById("cem-tag-dica");
    const sel = document.getElementById("cem-tag");
    if (!el || !sel) return;
    const d = this.dicaTag(sel.value);
    el.textContent = d;
    el.hidden = !d;
  },

  /* Tag "Enviar Nex" (07/12/2026): não é um grupo da fila, é a etiqueta amarela "N dias - Enviar Nex" que a Fila mostra
     em clientes de 0% pago e de pagamento de entrada Webro elegíveis à NEX (sem NEX gerada). Número fora dos grupos. */
  TAG_ENVIAR_NEX: 2.25,

  clienteEnviarNex(c) {
    if (!c || typeof window.getFilaQueueGroup !== "function") return false;
    // 08/12/2026: sem o histórico de NEX carregado todo mundo parece "sem NEX" e a tag pegaria quem já recebeu.
    // Até carregar, ninguém entra na tag; quando carrega, a tela é redesenhada.
    if (!window._nexBagHydrated) {
      if (!this._esperandoNex && typeof window.hydrateNexHistoryBag === "function") {
        this._esperandoNex = true;
        Promise.resolve(window.hydrateNexHistoryBag()).catch(() => {}).then(() => {
          this._esperandoNex = false;
          if (window._nexBagHydrated) { try { this.render(); } catch (e) {} }
        });
      }
      return false;
    }
    const G = window.FILA_QUEUE_GROUPS || {};
    const g = Number(window.getFilaQueueGroup(c));
    let html = "";
    try {
      if (g === Number(G.ENTRADA_WEBRO) && typeof window.nexEntradaWebroTagHtml === "function") html = window.nexEntradaWebroTagHtml(c);
      else if (g === Number(G.ZERO_PAGO) && typeof window.nexAgingSpecialHtml === "function") html = window.nexAgingSpecialHtml(c);
    } catch (e) { return false; }
    return /Enviar Nex/.test(String(html || ""));
  },

  // Cliente está na tag do template? Grupo da fila, ou a etiqueta "Enviar Nex".
  clienteNaTag(c, tag) {
    const n = Number(tag);
    if (n === this.TAG_ENVIAR_NEX) return this.clienteEnviarNex(c);
    return typeof window.getFilaQueueGroup === "function" && Number(window.getFilaQueueGroup(c)) === n;
  },

  rotuloTag(id) {
    if (id === "todas") return "Todas as tags";
    if (id === "" || id == null) return "—";
    const n = Number(id);
    const achou = this.tags().find((t) => t.id === n);
    return achou ? achou.label : "Tag";
  },

  diasAtraso(client, tag) {
    const G = window.FILA_QUEUE_GROUPS || {};
    const n = Number(tag);
    if (n === G.ACORDO_JURIDICO || n === G.REENVIAR_JURIDICO || n === G.ACORDO_INTERNO_QUEBRADO) {
      const acordo = Number(client && client.agreementDaysDelay);
      if (acordo > 0) return acordo;
    }
    return Number(client && client.maxDaysDelay) || 0;
  },

  contextoCliente(client) {
    const nome = String((client && client.customerName) || "").trim();
    const primeiro = (nome.split(/\s+/)[0] || "");
    let cidade = "";
    let empreendimento = "";
    if (client && typeof window.resolveCityRuleId === "function") {
      const r = window.resolveCityRuleId(client.costCenterId) || {};
      cidade = this.titulo(r.city || "");
    }
    if (client && typeof window.findCachedCostCenter === "function") {
      const cc = window.findCachedCostCenter(client.costCenterId);
      empreendimento = String((cc && (cc.name || cc.enterpriseName)) || "").trim();
    }
    const qtd = Math.max(0, Number(client && client.billCount) || 0);
    const texto = qtd === 1 ? "01 parcela em aberto" : String(qtd).padStart(2, "0") + " parcelas em aberto";
    return {
      primeiro_nome: this.titulo(primeiro) || "—",
      nome: nome || "—",
      unidade: String((client && client.unitName) || "").trim() || "—",
      empreendimento: empreendimento || "—",
      cidade: cidade || "—",
      vencimento: this.dataDeMs(client && client.oldestDueDateMs) || "—",
      texto_abertas: texto,
      ordinal_proxima: this.ordinal(qtd + 1),
      vencimento_proxima: "—",
      ultimo_pagamento: this.ultimoPagamentoDe(client),
      titulo: String((client && client.saleId) || "").trim() || "—",
      contrato: String((client && (client.contractNumber || client.contractId)) || "").trim() || "—",
      dias_atraso: Number(client && client.maxDaysDelay) > 0 ? String(Math.round(Number(client.maxDaysDelay))) : "—",
      data_entrega_nex: (this.datasNexDe(client) || {}).entrega || "—",
      data_fim_prazo: (this.datasNexDe(client) || {}).fim || "—",
      data_cancelamento: this.dataBr(this.hojeIso()) || "—",
      prazo_dias: (typeof window.suspensivaPrazoDias === "function" && window.suspensivaPrazoDias(client)) || "—",
      vencimento_sinal: (typeof window.clientSinalVencimentoBr === "function" && window.clientSinalVencimentoBr(client)) || "—",
      // O boleto (válido ou gerado) só existe no envio: na prévia aparece o aviso.
      boleto: "Segue em anexo o boleto (anexado no envio, com vencimento e linha digitável)."
    };
  },

  /** Parcelas vencidas do título com o valor sem juros e o corrigido (base do Sienge carregada na fila). */
  parcelasDe(client) {
    const lista = typeof window.listInstallmentsForSiCheck === "function" ? window.listInstallmentsForSiCheck(client) : [];
    return (lista || []).map((i) => {
      const sem = Number(i.correctedValueWithoutAdditions != null ? i.correctedValueWithoutAdditions : (i.currentBalance || i.originalValue));
      // Condição gerada pela Webro não tem juros nem multa: o valor corrigido é o próprio valor sem juros.
      const webro = typeof window.installmentIsParcelaWebro === "function" && window.installmentIsParcelaWebro(i);
      const cor = webro ? sem : Number(i.correctedValueWithAdditions != null ? i.correctedValueWithAdditions : sem);
      return {
        numero: String(i.installmentNumber || i.number || i.installmentId || ""),
        tipo: String(i.conditionType || ""),
        vencimento: String(i.dueDate || i.due || "").slice(0, 10),
        dias: Number(i.daysOfDelay) || 0,
        semJuros: Number.isFinite(sem) ? Math.round(sem * 100) / 100 : 0,
        corrigido: Number.isFinite(cor) ? Math.round(cor * 100) / 100 : 0
      };
    }).filter((x) => x.dias > 0 && x.semJuros > 0)
      .sort((a, b) => String(a.vencimento).localeCompare(String(b.vencimento)));
  },

  money(n) {
    return "R$ " + (Number(n) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  },

  /** Quadro igual ao que o servidor coloca no e-mail. */
  quadroHtml(parcelas) {
    const lista = (parcelas || []).slice(0, 60);
    if (!lista.length) return `<em style="color:#64748b;">(sem parcelas vencidas carregadas)</em>`;
    const td = "padding:6px 10px;border:1px solid #d1d5db;font-size:13px;";
    const th = td + "background:#105436;color:#ffffff;text-align:left;";
    let tSem = 0;
    let tCor = 0;
    const linhas = lista.map((p) => {
      tSem += Number(p.semJuros) || 0;
      tCor += Number(p.corrigido) || 0;
      return `<tr><td style="${td}">${this.esc(this.dataBr(p.vencimento))}</td><td style="${td}text-align:right;">${this.esc(p.dias)}</td><td style="${td}text-align:right;">${this.esc(this.money(p.semJuros))}</td><td style="${td}text-align:right;">${this.esc(this.money(p.corrigido))}</td></tr>`;
    }).join("");
    return `<table style="border-collapse:collapse;margin:8px 0;"><thead><tr><th style="${th}">Vencimento</th><th style="${th}">Dias em atraso</th><th style="${th}">Valor sem juros</th><th style="${th}">Valor corrigido</th></tr></thead><tbody>${linhas}<tr><td colspan="2" style="${td}font-weight:bold;">Total</td><td style="${td}text-align:right;font-weight:bold;">${this.esc(this.money(tSem))}</td><td style="${td}text-align:right;font-weight:bold;">${this.esc(this.money(tCor))}</td></tr></tbody></table>`;
  },

  /** Texto do e-mail em HTML (o mesmo que o servidor monta): escapa o texto e coloca quadro e extrato. */
  htmlEmail(texto, ctx, parcelas) {
    let t = this.aplicar(String(texto || "").split("{{quadro_parcelas}}").join("\u0000Q\u0000").split("{{extrato}}").join("\u0000E\u0000")
      .split("{{botao_whatsapp}}").join("\u0000W\u0000").split("{{qr_code}}").join("\u0000R\u0000"), ctx)
      .split("\u0000W\u0000").join("{{botao_whatsapp}}").split("\u0000R\u0000").join("{{qr_code}}");
    t = this.negrito(this.esc(t)).replace(/\r?\n/g, "<br>");
    t = t.split("\u0000Q\u0000").join(this.quadroHtml(parcelas)).split("\u0000E\u0000").join(this.esc(this.TEXTO_EXTRATO));
    // Botão "Fale com a Moura Leite" e QR Code (mesmos blocos que o servidor coloca no envio).
    const m = this.modelos();
    return m && typeof m.blocosContato === "function" ? m.blocosContato(t) : t;
  },

  /** Trecho entre **asteriscos** sai em negrito (o servidor faz o mesmo no envio). Recebe o texto já escapado. */
  negrito(html) {
    return String(html || "").replace(/\*\*([^*\r\n]+?)\*\*/g, "<strong>$1</strong>");
  },

  /** No título do e-mail não há negrito: os asteriscos saem. */
  semNegrito(texto) {
    return String(texto || "").replace(/\*\*([^*\r\n]+?)\*\*/g, "$1");
  },

  temExtrato(t) {
    return /\{\{extrato\}\}/.test(String((t && t.corpo) || "") + String((t && t.assunto) || ""));
  },

  // Bom dia até 11h59, boa tarde até 17h59, boa noite depois, pela hora em que o e-mail é montado.
  saudacao(agora) {
    const h = (agora || new Date()).getHours();
    return h < 12 ? "Bom dia" : (h < 18 ? "Boa tarde" : "Boa noite");
  },

  aplicar(texto, ctx) {
    let s = String(texto || "");
    if (ctx === "assunto") ctx = null;
    s = s.split("{{saudacao}}").join(this.saudacao());
    // No título não cabem o botão e o QR Code (no corpo, htmlEmail troca antes; aqui só sobram no título).
    s = s.split("{{botao_whatsapp}}").join("").split("{{qr_code}}").join("");
    s = s.replace(/\{\{retorno:(\d+)\}\}/g, (_, n) => this.dataMais(Number(n)));
    const dados = ctx || this.EXEMPLO;
    Object.keys(dados).forEach((k) => {
      s = s.split("{{" + k + "}}").join(dados[k] == null || dados[k] === "" ? "—" : String(dados[k]));
    });
    return s;
  },

  emailDe(client) {
    const id = client && client.customerId;
    const c = window.AppState && window.AppState.customers && window.AppState.customers[id];
    const email = String((c && c.email) || "").trim();
    if (!email || email === "N/D") return "";
    return email;
  },

  tagReenviar() {
    return Number((window.FILA_QUEUE_GROUPS || {}).REENVIAR_JURIDICO);
  },

  // Em 23/11/2026 a régua de reenvio também leva quem está com 41 dias.
  // Nos outros dias vale só o dia gravado no template (31).
  excecao41Hoje() {
    return this.hojeIso() === "2026-11-23";
  },

  // aPartir: true = atraso igual ou maior que o do template (Forçar envio); padrão = exatamente os dias do template.
  clientesDoTemplate(t, aPartir) {
    // Adimplentes, quitados e ativos vêm da Posição de Estoque (servidor), não da fila de cobrança.
    const pub = this.publicoDe(t);
    if (pub.situacao !== "inadimplentes") return [];
    const lista = window.rawClientList || [];
    const todas = t.tag === "todas";
    const tag = Number(t.tag);
    const alvo = Number(t.diasVencido);
    if ((!todas && !Number.isFinite(tag)) || !Number.isFinite(alvo)) return [];
    if (todas) {
      // "Todas as tags, menos as marcadas": cada cliente conta o atraso pela própria tag.
      if (typeof window.getFilaQueueGroup !== "function") return [];
      const fora = new Set(pub.tagsExcluidas.map(Number));
      const J0 = window.CentralEmailJanela;
      const folga0 = J0 ? J0.folgaHoje(t) : 0;
      return lista.filter((c) => {
        const g = Number(window.getFilaQueueGroup(c));
        if (!Number.isFinite(g) || fora.has(g)) return false;
        const dias = this.diasAtraso(c, g);
        if (aPartir ? !(dias >= alvo) : !(dias >= alvo && dias <= alvo + folga0)) return false;
        if (t.semTerceirizada && this.clienteNaTerceirizada(c)) return false;
        return this.clienteNoPublico(pub, c);
      });
    }
    const reenviar = this.tagReenviar();
    const hoje41 = tag === reenviar && this.excecao41Hoje();
    // Prazo que caiu em sábado, domingo ou feriado vai no próximo dia útil (segunda pega N, N+1 e N+2).
    const J = window.CentralEmailJanela;
    const folga = J ? J.folgaHoje(t) : 0;
    // 30/12/2026 (Israel): na tag "Enviar Nex" (início de contrato: 0% pago e entrada Webro) vale "a partir de N dias".
    // A própria tag some quando a NEX é gerada, então não repete; e quem passou do dia sem receber (dia sem envio,
    // template ligado depois) entra no próximo disparo em vez de ficar para trás com a etiqueta "Enviar Nex".
    const aPartirTag = aPartir || tag === this.TAG_ENVIAR_NEX;
    return lista.filter((c) => {
      if (!this.clienteNaTag(c, tag)) return false;
      const dias = this.diasAtraso(c, tag);
      if (aPartirTag ? !(dias >= alvo) : !((dias >= alvo && dias <= alvo + folga) || (hoje41 && dias === 41))) return false;
      // Tag "com pagamento": só depois de N dias do último pagamento (03/12/2026).
      const espera = Number(t.diasPagamento);
      if (espera > 0 && this.ehTagComPagto(tag)) {
        const desde = typeof window.clientLastPaymentDays === "function" ? Number(window.clientLastPaymentDays(c)) : NaN;
        if (!Number.isFinite(desde) || desde < espera) return false;
      }
      // 02/12/2026: template com "Não enviar para a terceirizada" pula os clientes da carteira dela.
      if (t.semTerceirizada && this.clienteNaTerceirizada(c)) return false;
      return this.clienteNoPublico(pub, c);
    });
  },

  /** Cliente da fila cujo operador é um usuário com perfil OPERADOR COBRANÇA TERCEIRIZADO. */
  clienteNaTerceirizada(c) {
    const op = String((c && c.assignedOperator) || "").trim();
    if (!op) return false;
    const lista = typeof window.getCrmUsersList === "function" ? window.getCrmUsersList() : [];
    const ehTerc = (u) => typeof window.isOperadorCobrancaTerceirizadoProfile === "function"
      && window.isOperadorCobrancaTerceirizadoProfile(u && u.profile_name);
    const tercs = (lista || []).filter((u) => u && ehTerc(u));
    if (!tercs.length) return false;
    const ops = op.split(/\s*[\/,;]\s*/).filter(Boolean);
    return ops.some((o) => tercs.some((u) => {
      if (typeof window.crmOperadorDaReguaEhUsuario === "function") {
        try { if (window.crmOperadorDaReguaEhUsuario(o, u)) return true; } catch (e) {}
      }
      return this.norm(o) === this.norm(u.name || u.nome) || this.norm(o) === this.norm(u.email);
    }));
  },

  normalizar(lista) {
    const tags = new Set(this.tags().map((t) => t.id));
    return (Array.isArray(lista) ? lista : []).map((t) => {
      const tinha = t && (t.status === "pendente" || t.status === "aprovado");
      const status = tinha ? t.status : (t && t.ativo === false ? "pendente" : "aprovado");
      const ativo = status === "aprovado" && (tinha ? !!(t && t.ativo) : t.ativo !== false);
      return {
        id: String((t && t.id) || ""),
        nome: String((t && t.nome) || "").trim(),
        assunto: String((t && t.assunto) || "").trim(),
        corpo: String((t && t.corpo) || ""),
        tag: t && t.tag === "todas" ? "todas" : (t && t.tag !== "" && t.tag != null && tags.has(Number(t.tag)) ? Number(t.tag) : ""),
        diasVencido: Math.max(0, Math.round(Number(t && t.diasVencido) || 0)),
        // Dias até o retorno: a ocorrência do envio tira o título da fila nova da Agenda até essa data.
        diasRetorno: t && t.diasRetorno != null && t.diasRetorno !== "" && Number.isFinite(Number(t.diasRetorno))
          ? Math.min(90, Math.max(0, Math.round(Number(t.diasRetorno)))) : this.retornoDoTexto(t),
        destino: t && t.destino === "fixo" ? "fixo" : "contrato",
        para: this.listaEmails(t && t.para).join(", "),
        cc: this.listaEmails(t && t.cc).join(", "),
        remetente: this.caixaValida(t && t.remetente),
        status: status,
        ativo: status === "pendente" ? false : ativo,
        criadoPorEmail: String((t && t.criadoPorEmail) || "").trim().toLowerCase(),
        criadoPorNome: String((t && t.criadoPorNome) || "").trim(),
        // 28/12/2026: última alteração salva (quem e quando), mostrada abaixo do "Criado por".
        alteradoPorEmail: String((t && t.alteradoPorEmail) || "").trim().toLowerCase(),
        alteradoPorNome: String((t && t.alteradoPorNome) || "").trim(),
        alteradoEm: String((t && t.alteradoEm) || ""),
        aprovadoEm: String((t && t.aprovadoEm) || ""),
        avisoCriador: !!(t && t.avisoCriador),
        semTerceirizada: !!(t && t.semTerceirizada),
        // Modelo HTML escolhido, textos trocados no "Editar textos" e dias após o pagamento (tag 11):
        // ficam no "extra" do banco e precisam voltar ao recarregar a página.
        layout: String((t && t.layout) || "").trim(),
        layoutTextos: this.textosValidos(t && t.layoutTextos),
        layoutCores: this.coresValidas(t && t.layoutCores),
        diasPagamento: Math.min(30, Math.max(0, Math.round(Number(t && t.diasPagamento) || 0))),
        // Janela de envio (dias úteis e horário) e canal WeSend com a NEX anexa: também no "extra".
        janela: window.CentralEmailJanela ? CentralEmailJanela.janelaDe(t) : { ativa: true, de: "08:00", ate: "18:00" },
        wesend: !!(t && t.wesend) && this.publicoDe(t).situacao === "inadimplentes",
        anexarNex: !!(t && t.wesend && t.anexarNex) && this.publicoDe(t).situacao === "inadimplentes",
        // Público (empresa, empreendimento, cidade, situação e tags fora), gatilho e frequência: no "extra".
        publico: this.publicoDe(t),
        // Boleto (só inadimplentes): 2ª via ainda válida e/ou gerar o da parcela mais antiga em N dias úteis.
        anexarBoletoValido: !!(t && t.anexarBoletoValido) && this.publicoDe(t).situacao === "inadimplentes",
        gerarBoleto: !!(t && t.gerarBoleto) && this.publicoDe(t).situacao === "inadimplentes",
        boletoDiasUteis: this.boletoDiasDe(t),
        // 29/12/2026: cartas (CEC e suspensão) vão com a própria carta anexa, sem a NEX: o WhatsApp vale também nelas.
        wesendWhats: !!(t && t.wesend && (t.anexarNex || this.ehGatilhoCarta(t.gatilho)) && t.wesendWhats) && this.publicoDe(t).situacao === "inadimplentes",
        wesendWhatsTemplate: String((t && t.wesendWhatsTemplate) || ""),
        wesendWhatsTemplateNome: String((t && t.wesendWhatsTemplateNome) || ""),
        wesendWhatsVars: (t && t.wesendWhatsVars && typeof t.wesendWhatsVars === "object") ? t.wesendWhatsVars : {},
        // WhatsApp oficial pelo Conecta Dommus (qualquer público).
        dommus: !!(t && t.dommus && t.dommusTemplate),
        dommusTemplate: String((t && t.dommusTemplate) || ""),
        dommusTemplateNome: String((t && t.dommusTemplateNome) || ""),
        dommusVars: (t && t.dommusVars && typeof t.dommusVars === "object") ? t.dommusVars : {},
        dommusAnexo: !!(t && t.dommusAnexo),
        gatilho: this.gatilhoDe(t),
        frequencia: this.ehEvento(t) ? "unico" : this.frequenciaDe(t),
        intervaloDias: this.intervaloDe(t),
        // 18/12/2026: eventos Compra e Quitação (dias depois do evento), HTML livre (IA) e quando a régua foi ligada.
        diasEvento: this.diasEventoDe(t),
        htmlLivre: typeof (t && t.htmlLivre) === "string" ? t.htmlLivre.slice(0, 120000) : "",
        ligadoEm: String((t && t.ligadoEm) || ""),
        // 30/12/2026 (Israel): dia (AAAA-MM-DD) do disparo inicial pela régua automática, com a seleção do Forçar envio.
        disparoInicial: /^\d{4}-\d{2}-\d{2}$/.test(String((t && t.disparoInicial) || "")) ? String(t.disparoInicial) : ""
      };
    }).filter((t) => t.id && t.nome);
  },

  /* ---------- Público, gatilho e frequência (05/12/2026) ----------
     publico.situacao: inadimplentes (fila de cobrança) | adimplentes | quitados | ativos (Posição de Estoque).
     empresas/empreendimentos/cidades vazios = todos. tagsExcluidas só vale para inadimplentes com tag "todas".
     Adimplentes, quitados e ativos: só disparo manual e só e-mail comum (nada de WeSend, NEX ou boleto). */
  SITUACOES_PUBLICO: [
    { id: "inadimplentes", rotulo: "Inadimplentes", dica: "Clientes da fila de cobrança (com parcela vencida)." },
    { id: "adimplentes", rotulo: "Ativos adimplentes", dica: "Em dia, pela Posição de Estoque do Comercial. Só disparo manual." },
    { id: "quitados", rotulo: "Quitados", dica: "Contratos quitados, pela Posição de Estoque do Comercial. Só disparo manual." },
    { id: "ativos", rotulo: "Todos os ativos", dica: "Adimplentes e inadimplentes, pela Posição de Estoque do Comercial. Só disparo manual." }
  ],

  publicoDe(t) {
    const p = (t && t.publico && typeof t.publico === "object") ? t.publico : {};
    const lista = (v) => (Array.isArray(v) ? v : []).map((x) => String(x).trim()).filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).slice(0, 500);
    const situacao = this.SITUACOES_PUBLICO.some((s) => s.id === p.situacao) ? p.situacao : "inadimplentes";
    return {
      situacao,
      empresas: lista(p.empresas),
      empreendimentos: lista(p.empreendimentos),
      cidades: lista(p.cidades).map((c) => c.toUpperCase()),
      tagsExcluidas: situacao === "inadimplentes" ? lista(p.tagsExcluidas) : []
    };
  },

  boletoDiasDe(t) {
    const n = Math.round(Number(t && t.boletoDiasUteis));
    return Number.isFinite(n) && n >= 1 ? Math.min(7, n) : 3;
  },

  temBoleto(t) {
    return !!(t && (t.anexarBoletoValido || t.gerarBoleto));
  },

  soManual(t) {
    return this.publicoDe(t).situacao !== "inadimplentes";
  },

  // 18/12/2026: eventos automáticos fora da fila de cobrança (Compra = emissão do contrato; Quitação = última parcela paga).
  EVENTOS: ["compra", "quitacao"],

  ehEvento(t) {
    return !!(t && this.EVENTOS.indexOf(t.gatilho) >= 0);
  },

  diasEventoDe(t) {
    const n = Math.round(Number(t && t.diasEvento));
    return Number.isFinite(n) && n >= 0 ? Math.min(365, n) : 0;
  },

  // Período dos eventos que o template pega hoje (igual ao servidor): até "hoje - dias", 7 dias para trás,
  // nunca antes do dia em que a régua foi ligada (não manda para a base antiga).
  janelaEvento(t) {
    const hoje = this.hojeIso();
    const d = this.diasEventoDe(t);
    const menos = (n) => new Date(Date.parse(hoje + "T12:00:00Z") - n * 86400000).toISOString().slice(0, 10);
    const ate = menos(d);
    let de = menos(d + 7);
    const apr = String((t && (t.ligadoEm || t.aprovadoEm)) || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(apr) && apr > de) de = apr;
    return { de, ate };
  },

  rotuloEvento(g) {
    return g === "compra" ? "Na compra" : g === "quitacao" ? "Na quitação" : "";
  },

  gatilhoDe(t) {
    if (this.ehEvento(t)) return t.gatilho;
    if (this.soManual(t)) return "manual";
    if (t && this.ehGatilhoCarta(t.gatilho)) return t.gatilho;
    return t && t.gatilho === "manual" ? "manual" : "dias_vencido";
  },

  // 21/12/2026: gatilhos de carta (saem por um ato no contrato, com o PDF anexo, pela WeSend): suspensão e CEC.
  ehGatilhoCarta(g) {
    return g === "suspensao" || g === "cec";
  },

  // Template da CEC (sai ao clicar em Gerar CEC, com a CEC anexa, pela WeSend; WhatsApp opcional).
  ehCec(t) {
    return this.gatilhoDe(t) === "cec";
  },

  // Template da suspensão (sai ao efetivar a suspensão do contrato, com a carta anexa, pela WeSend).
  ehSuspensao(t) {
    return this.gatilhoDe(t) === "suspensao";
  },

  // Templates antigos (sem o campo) seguem como antes: recorrentes, sem repetir no dia seguinte.
  frequenciaDe(t) {
    return t && t.frequencia === "unico" ? "unico" : "recorrente";
  },

  intervaloDe(t) {
    const n = Math.round(Number(t && t.intervaloDias));
    return Number.isFinite(n) && n >= 1 ? Math.min(365, n) : 1;
  },

  rotuloSituacao(id) {
    const s = this.SITUACOES_PUBLICO.find((x) => x.id === id);
    return s ? s.rotulo : "Inadimplentes";
  },

  /* Opções das listas: empresas e empreendimentos do cadastro de centros de custo; cidades das regras de cidade. */
  centrosCusto() {
    const A = window.AppState || {};
    return (A.cachedCostCenters || A.costCenters || []).filter((cc) => cc && cc.id != null);
  },

  empresaDoCc(ccId) {
    const cc = typeof window.findCachedCostCenter === "function" ? window.findCachedCostCenter(ccId) : null;
    const v = cc && (cc.companyId != null ? cc.companyId : cc.company_id);
    return v == null ? "" : String(v);
  },

  cidadeDoCc(ccId) {
    if (typeof window.resolveCityRuleId !== "function") return "";
    try { return String((window.resolveCityRuleId(ccId) || {}).city || "").toUpperCase(); } catch (e) { return ""; }
  },

  opcoesEmpresas() {
    const A = window.AppState || {};
    const usadas = new Set(this.centrosCusto().map((cc) => String(cc.companyId != null ? cc.companyId : (cc.company_id != null ? cc.company_id : ""))).filter(Boolean));
    const comp = (A.companies || []).filter((c) => c && c.id != null && (!usadas.size || usadas.has(String(c.id))));
    return comp.map((c) => ({ id: String(c.id), label: c.id + " - " + String(c.name || c.tradeName || "").toUpperCase() }));
  },

  opcoesEmpreendimentos(empresas) {
    const filtro = new Set((empresas || []).map(String));
    return this.centrosCusto()
      .filter((cc) => !filtro.size || filtro.has(String(cc.companyId != null ? cc.companyId : cc.company_id)))
      .map((cc) => ({ id: String(cc.id), label: cc.id + " - " + String(cc.name || "").toUpperCase() }));
  },

  opcoesCidades() {
    const vistas = new Set();
    this.centrosCusto().forEach((cc) => { const c = this.cidadeDoCc(cc.id); if (c) vistas.add(c); });
    return [...vistas].sort((a, b) => a.localeCompare(b, "pt-BR")).map((c) => ({ id: c, label: this.titulo(c) }));
  },

  // Centro de custo dentro do recorte de empresa, empreendimento e cidade do público.
  ccNoPublico(pub, ccId) {
    if (!pub) return true;
    const id = String(ccId == null ? "" : ccId);
    if (pub.empreendimentos.length && !pub.empreendimentos.includes(id)) return false;
    if (pub.empresas.length && !pub.empresas.includes(this.empresaDoCc(id))) return false;
    if (pub.cidades.length && !pub.cidades.includes(this.cidadeDoCc(id))) return false;
    return true;
  },

  clienteNoPublico(pub, c) {
    if (!pub || (!pub.empresas.length && !pub.empreendimentos.length && !pub.cidades.length)) return true;
    return this.ccNoPublico(pub, c && c.costCenterId);
  },

  // Empreendimentos que o servidor deve ler na Posição de Estoque (empresa e cidade viram empreendimentos aqui).
  empreendimentosDoPublico(pub) {
    if (!pub.empresas.length && !pub.empreendimentos.length && !pub.cidades.length) return [];
    const ids = this.centrosCusto().map((cc) => String(cc.id)).filter((id) => this.ccNoPublico(pub, id));
    return ids.length ? ids : ["0"];
  },

  resumoPublico(t) {
    const p = this.publicoDe(t);
    const partes = [this.rotuloSituacao(p.situacao)];
    if (p.empresas.length) partes.push(p.empresas.length === 1 ? "1 empresa" : p.empresas.length + " empresas");
    if (p.empreendimentos.length) partes.push(p.empreendimentos.length === 1 ? "1 empreendimento" : p.empreendimentos.length + " empreendimentos");
    if (p.cidades.length) partes.push(p.cidades.length === 1 ? this.titulo(p.cidades[0]) : p.cidades.length + " cidades");
    if (p.tagsExcluidas.length) partes.push(p.tagsExcluidas.length + " tag(s) fora");
    return partes.join(" · ");
  },

  /* Público do servidor (Posição de Estoque): adimplentes, quitados ou ativos, só com o batimento de hoje fechado. */
  async publicoDoEstoque(t) {
    const pub = this.publicoDe(t);
    if (this.ehEvento(t)) {
      const jan = this.janelaEvento(t);
      if (jan.de > jan.ate) return { batimento: { fechado: true }, clientes: [], janela: jan };
      const re = await this.chamarRota("/api/central-email-publico", { evento: this.gatilhoDe(t), de: jan.de, ate: jan.ate, empreendimentos: this.empreendimentosDoPublico(pub) });
      if (!re.ok) throw new Error((re.body && re.body.error) || ("HTTP " + re.status));
      const lista = ((re.body && re.body.clientes) || []).filter((c) => this.ccNoPublico(pub, c.enterpriseId));
      return { batimento: { fechado: true }, clientes: lista, janela: jan };
    }
    const r = await this.chamarRota("/api/central-email-publico", { situacao: pub.situacao, empreendimentos: this.empreendimentosDoPublico(pub) });
    if (!r.ok) throw new Error((r.body && r.body.error) || ("HTTP " + r.status));
    // Empresa e cidade conferidas aqui também (o servidor só recebe os empreendimentos).
    const clientes = ((r.body && r.body.clientes) || []).filter((c) => this.ccNoPublico(pub, c.enterpriseId));
    return { batimento: (r.body && r.body.batimento) || {}, clientes };
  },

  async chamarRota(url, corpo) {
    const auth = window.MouraAuth;
    const token = auth && typeof auth.getIntegraToken === "function" ? await auth.getIntegraToken() : "";
    const headers = { "Content-Type": "application/json" };
    if (token) headers["X-Integra-Token"] = token;
    const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(corpo || {}) });
    const body = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, body };
  },

  contextoEstoque(c) {
    const nome = String((c && c.customerName) || "").trim();
    return {
      primeiro_nome: this.titulo(nome.split(/\s+/)[0] || "") || "—",
      nome: nome || "—",
      unidade: String((c && c.unitName) || "").trim() || "—",
      empreendimento: String((c && c.enterpriseName) || "").trim() || "—",
      cidade: this.titulo(this.cidadeDoCc(c && c.enterpriseId)) || "—",
      titulo: String((c && c.titulo) || "").trim() || "—",
      data_compra: this.dataBr(c && c.data_compra) || "—",
      data_quitacao: this.dataBr(c && c.data_quitacao) || "—",
      boleto: ""
    };
  },

  dataBr(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
    return m ? m[3] + "/" + m[2] + "/" + m[1] : "";
  },

  /* ---------- Editor em abas ---------- */
  ABAS_EDITOR: [
    { id: "ident", rotulo: "Identificação e público" },
    { id: "quando", rotulo: "Quando enviar" },
    { id: "dest", rotulo: "Destinatários" },
    { id: "canal", rotulo: "Anexos e canal" },
    { id: "texto", rotulo: "Título e texto" }
  ],

  abaEditor(aba) {
    this.abaEd = this.ABAS_EDITOR.some((a) => a.id === aba) ? aba : "ident";
    document.querySelectorAll("#cem-modal [data-cem-aba]").forEach((el) => { el.hidden = el.getAttribute("data-cem-aba") !== this.abaEd; });
    document.querySelectorAll("#cem-modal .cem3-aba").forEach((b) => {
      const on = b.getAttribute("data-aba") === this.abaEd;
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    // Etapas 1 a 5 ocupam o pop-up inteiro; só a etapa do texto mostra o editor e as variáveis.
    const ed = document.getElementById("cem-editor");
    const noTexto = this.abaEd === "texto";
    if (ed) {
      ed.classList.toggle("etapa-texto", noTexto);
      ed.classList.toggle("etapa-config", !noTexto);
    }
    const i = this.ABAS_EDITOR.findIndex((a) => a.id === this.abaEd);
    const ant = document.getElementById("cem-etapa-ant");
    const prox = document.getElementById("cem-etapa-prox");
    if (ant) ant.hidden = i <= 0;
    if (prox) {
      prox.hidden = i >= this.ABAS_EDITOR.length - 1;
      prox.textContent = "Avançar";
    }
    // Salvar só na última etapa.
    const salvarBtn = document.getElementById("cem-salvar");
    if (salvarBtn) salvarBtn.hidden = i < this.ABAS_EDITOR.length - 1;
    const cont = document.getElementById("cem-etapa-cont");
    if (cont) cont.textContent = `Etapa ${i + 1} de ${this.ABAS_EDITOR.length}`;
    const corpo = document.querySelector("#cem-modal .cem-escrever.cem-config");
    if (corpo) corpo.scrollTop = 0;
    this.pintarPendencias();
    if (noTexto && typeof this.atualizarPreview === "function" && document.getElementById("cem-previa")) this.atualizarPreview();
  },

  // 28/12/2026 (pedido do Israel): para a frente só pelo Avançar. O clique na etapa só abre a atual
  // e as que já ficaram verdes (Pronto), ou a seguinte a uma etapa verde já percorrida.
  podeIrEtapa(aba) {
    const alvo = this.ABAS_EDITOR.findIndex((a) => a.id === aba);
    if (alvo < 0) return false;
    const vis = this.concluidas || {};
    for (let k = 0; k < alvo; k++) if (!vis[this.ABAS_EDITOR[k].id]) return false;
    return true;
  },

  clicarEtapa(aba) {
    if (aba === this.abaEd) return;
    if (!this.podeIrEtapa(aba)) {
      this.aviso("Use o botão Avançar para seguir para a próxima etapa.");
      return;
    }
    this.abaEditor(aba);
  },

  andarEtapa(passo) {
    const i = this.ABAS_EDITOR.findIndex((a) => a.id === this.abaEd);
    // Só fica "Pronto" a etapa de onde a pessoa clicou em Avançar.
    if (passo > 0) {
      if (!this.concluidas) this.concluidas = {};
      this.concluidas[this.abaEd] = true;
    }
    const novo = this.ABAS_EDITOR[Math.min(this.ABAS_EDITOR.length - 1, Math.max(0, i + passo))];
    if (novo) this.abaEditor(novo.id);
  },

  // Ponto vermelho na aba que tem campo obrigatório faltando.
  pendenciasEditor() {
    const val = (id) => String((document.getElementById(id) || {}).value || "").trim();
    const p = {};
    p.ident = !val("cem-nome");
    p.texto = !val("cem-assunto") || !val("cem-corpo");
    const sit = this.situacaoForm();
    const susp = sit === "inadimplentes" && this.ehGatilhoCarta(this.gatilhoForm());
    const manual = sit !== "inadimplentes" || this.gatilhoForm() === "manual" || susp;
    p.ident = p.ident || (sit === "inadimplentes" && !susp && val("cem-tag") === "");
    const dias = Number(val("cem-dias"));
    p.quando = (!manual && (val("cem-dias") === "" || !Number.isFinite(dias) || dias < 0))
      || (this.frequenciaForm() === "recorrente" && !(Number(val("cem-intervalo")) >= 1));
    const dest = document.querySelector('input[name="cem-destino"]:checked');
    p.dest = !!(dest && dest.value === "fixo" && !this.listaEmails(val("cem-para")).length);
    const bd = Number(val("cem-bol-dias"));
    const comWhats = sit === "inadimplentes" && !!(document.getElementById("cem-wesend") || {}).checked && !!(document.getElementById("cem-nex") || {}).checked
      && !!(document.getElementById("cem-whats") || {}).checked;
    p.canal = (sit === "inadimplentes" && !!(document.getElementById("cem-bol-gerar") || {}).checked && !(bd >= 1 && bd <= 7))
      || (comWhats && !(this.whatsEd && this.whatsEd.templateId))
      || (!!(document.getElementById("cem-dommus") || {}).checked && !(this.dommusEd && this.dommusEd.templateId));
    return p;
  },

  pintarPendencias() {
    const p = this.pendenciasEditor();
    const vis = this.concluidas || {};
    document.querySelectorAll("#cem-modal .cem3-aba").forEach((b) => {
      const id = b.getAttribute("data-aba");
      const atual = id === this.abaEd;
      const pend = !!p[id];
      const pronto = !pend && !!vis[id];
      b.classList.toggle("tem-pend", pend);
      b.classList.toggle("is-pronto", pronto);
      b.classList.toggle("is-bloq", !atual && !this.podeIrEtapa(id));
      const est = b.querySelector(".cem3-aba-est");
      if (est) est.textContent = pend ? "Falta preencher" : pronto ? "Pronto" : atual ? "Etapa atual" : "A configurar";
      const n = b.querySelector(".cem3-aba-n");
      if (n) n.textContent = pronto ? "✓" : b.getAttribute("data-n");
    });
  },



  situacaoForm() {
    const m = document.querySelector('input[name="cem-situacao"]:checked');
    return m ? m.value : ((this.pubEd && this.pubEd.situacao) || "inadimplentes");
  },

  gatilhoForm() {
    if (this.situacaoForm() !== "inadimplentes") {
      const ev = document.querySelector('input[name="cem-evento"]:checked');
      return ev && this.EVENTOS.indexOf(ev.value) >= 0 ? ev.value : "manual";
    }
    const m = document.querySelector('input[name="cem-gatilho"]:checked');
    if (m && this.ehGatilhoCarta(m.value)) return m.value;
    return m && m.value === "manual" ? "manual" : "dias_vencido";
  },

  frequenciaForm() {
    const m = document.querySelector('input[name="cem-freq"]:checked');
    return m && m.value === "unico" ? "unico" : "recorrente";
  },

  publicoForm() {
    const e = this.pubEd || {};
    return this.publicoDe({ publico: { situacao: this.situacaoForm(), empresas: e.empresas, empreendimentos: e.empreendimentos, cidades: e.cidades, tagsExcluidas: e.tagsExcluidas } });
  },

  // Cabeçalho dos cartões do editor: ícone, título e para que serve.
  cabCartao(icone, titulo, dica) {
    return `<div class="cem5-cab"><span class="cem5-ico"><i data-lucide="${icone}" style="width:17px;height:17px;"></i></span><div><h5>${titulo}</h5>${dica ? `<p>${dica}</p>` : ""}</div></div>`;
  },

  publicoHtml(atual, pubPreset) {
    const pub = this.publicoDe(atual || (pubPreset ? { publico: pubPreset } : null));
    const radios = this.SITUACOES_PUBLICO.map((s) => `<label class="cem-radio" title="${this.esc(s.dica)}"><input type="radio" name="cem-situacao" value="${s.id}"${pub.situacao === s.id ? " checked" : ""} onchange="CentralEmailApp.trocarSituacao()"> ${this.esc(s.rotulo)}</label>`).join("");
    const cartaAtual = atual && this.ehGatilhoCarta(this.gatilhoDe(atual)) ? this.gatilhoDe(atual) : "";
    const suspAtual = !!cartaAtual;
    const tagsOpc = `<option value="todas" title="${this.esc(this.dicaTag("todas"))}"${!suspAtual && atual && atual.tag === "todas" ? " selected" : ""}>Todas as tags (menos as marcadas abaixo)</option>`
      + `<option value="suspensao" title="${this.esc(this.dicaTag("suspensao"))}"${cartaAtual === "suspensao" ? " selected" : ""}>Suspensão de contrato (carta de suspensão)</option>`
      + `<option value="cec" title="${this.esc(this.dicaTag("cec"))}"${cartaAtual === "cec" ? " selected" : ""}>Cancelamento efetivado (CEC)</option>`
      + this.tags().map((t) => `<option value="${t.id}" title="${this.esc(this.dicaTag(t.id))}"${!suspAtual && atual && atual.tag !== "todas" && atual.tag !== "" && Number(atual.tag) === t.id ? " selected" : ""}>${this.esc(t.label)}</option>`).join("");
    return `<div class="cem4-card">
        ${this.cabCartao("users", "Situação do cliente *", "Quais clientes podem receber este e-mail.")}
        <div class="cem-dest-opcoes cem3-situacoes cem5-seg" role="radiogroup">${radios}</div>
        <p class="cem2-nota" id="cem-pub-estoque" hidden>Adimplentes, quitados e ativos saem da <strong>Posição de Estoque</strong> do Comercial. O disparo só libera quando o batimento de hoje fechou. Vão só por e-mail comum (sem WeSend, NEX ou boleto).</p>
      </div>
      <div class="cem4-card cem4-largo" id="cem-pub-inad">
        ${this.cabCartao("list-filter", "Tag da fila de cobrança *", "Só os títulos com esta tag na fila do dia entram no envio.")}
        <label class="cem4-campo"><span class="cem5-rot">Tag</span><select id="cem-tag" class="cem-campo" onchange="CentralEmailApp.iaTrocouTag()">${atual ? "" : `<option value="" selected disabled>Escolha a tag</option>`}${tagsOpc}</select></label>
        <p class="cem2-nota" id="cem-tag-dica"${atual ? "" : " hidden"}>${atual ? this.esc(this.dicaTag(suspAtual ? cartaAtual : atual.tag)) : ""}</p>
        <div id="cem-pub-tags"></div>
      </div>
      <div class="cem4-card cem4-largo">
        ${this.cabCartao("map-pin", "Onde aplicar", "Recorte por empresa, empreendimento e cidade. Deixe em Todos para não limitar.")}
        <div class="cem3-filtros cem4-filtros" id="cem-pub-filtros"></div>
        <p class="cem2-nota cem5-contagem" id="cem-pub-resumo"></p>
      </div>`;
  },

  pintarFiltrosPublico() {
    const box = document.getElementById("cem-pub-filtros");
    if (!box || !window.MlEmpresaFilter) return;
    const e = this.pubEd;
    const F = window.MlEmpresaFilter;
    const conf = [
      { id: "cem-pub-emp", label: "Empresas", campo: "empresas", items: this.opcoesEmpresas(), nouns: { singular: "empresa", plural: "empresas" } },
      { id: "cem-pub-cc", label: "Empreendimentos", campo: "empreendimentos", items: this.opcoesEmpreendimentos(e.empresas), nouns: { singular: "empreendimento", plural: "empreendimentos" } },
      { id: "cem-pub-cid", label: "Cidades", campo: "cidades", items: this.opcoesCidades(), nouns: { singular: "cidade", plural: "cidades" }, keepOrder: true }
    ];
    box.innerHTML = conf.map((c) => F.html({
      id: c.id, label: c.label, items: c.items, selectedIds: e[c.campo], open: e.aberto === c.id, query: (e.busca || {})[c.id] || "",
      emptyMeansAll: true, nouns: c.nouns, keepOrder: !!c.keepOrder
    })).join("");
    conf.forEach((c) => {
      F.bind(c.id, {
        toggleOpen: () => { e.aberto = e.aberto === c.id ? "" : c.id; this.pintarFiltrosPublico(); },
        close: () => { if (e.aberto === c.id) { e.aberto = ""; this.pintarFiltrosPublico(); } },
        setQuery: (q) => {
          e.busca = Object.assign({}, e.busca, { [c.id]: q });
          const list = document.getElementById(c.id + "-list");
          if (list) list.innerHTML = F.listHtml({ id: c.id, items: c.items, selectedIds: e[c.campo], query: q, nouns: c.nouns, keepOrder: !!c.keepOrder });
        },
        toggleId: (id, on) => {
          const s = new Set(e[c.campo]);
          if (on) s.add(String(id)); else s.delete(String(id));
          e[c.campo] = [...s];
          this.mudouPublico();
        },
        selectAll: () => { e[c.campo] = c.items.map((x) => String(x.id)); this.mudouPublico(); },
        selectNone: () => { e[c.campo] = []; this.mudouPublico(); }
      });
    });
    if (window.lucide && lucide.createIcons) lucide.createIcons({ root: box });
  },

  pintarTagsExcluidas() {
    const box = document.getElementById("cem-pub-tags");
    if (!box) return;
    const todas = String((document.getElementById("cem-tag") || {}).value || "") === "todas";
    if (!todas) { box.innerHTML = ""; return; }
    const fora = new Set((this.pubEd.tagsExcluidas || []).map(String));
    box.innerHTML = `<span class="cem-rotulo">Tags que ficam de fora</span><div class="cem3-tags">${this.tags(true).map((t) => `<label class="cem-radio"><input type="checkbox" value="${t.id}"${fora.has(String(t.id)) ? " checked" : ""} onchange="CentralEmailApp.trocarTagExcluida(this.value, this.checked)"> ${this.esc(t.label)}</label>`).join("")}</div>`;
  },

  trocarTagExcluida(id, on) {
    const s = new Set((this.pubEd.tagsExcluidas || []).map(String));
    if (on) s.add(String(id)); else s.delete(String(id));
    this.pubEd.tagsExcluidas = [...s];
    this.mudouPublico();
  },

  mudouPublico() {
    this.pintarFiltrosPublico();
    this.pintarResumoPublico();
    this.montarClientesPrevia();
    this.atualizarPreview();
    this.pintarPendencias();
  },

  pintarResumoPublico() {
    const el = document.getElementById("cem-pub-resumo");
    if (!el) return;
    const pub = this.publicoForm();
    if (pub.situacao !== "inadimplentes") {
      el.textContent = this.resumoPublico({ publico: pub }) + ". A contagem e o batimento são conferidos no \"Disparar agora\".";
      return;
    }
    const lista = window.rawClientList || [];
    if (!lista.length) { el.textContent = this.resumoPublico({ publico: pub }) + ". A fila de cobrança ainda não carregou nesta sessão."; return; }
    const n = lista.filter((c) => this.clienteNoPublico(pub, c)).length;
    el.textContent = this.resumoPublico({ publico: pub }) + ": " + n + " título(s) da fila de hoje no recorte (antes da tag e dos dias).";
  },

  // Adimplentes/quitados/ativos: esconde tag, dias e gatilho por dias, e as opções WeSend/NEX.
  trocarSituacao() {
    const sit = this.situacaoForm();
    if (this.pubEd) this.pubEd.situacao = sit;
    const inad = sit === "inadimplentes";
    const mostra = (id, on) => { const el = document.getElementById(id); if (el) el.hidden = !on; };
    mostra("cem-pub-inad", inad);
    mostra("cem-pub-estoque", !inad);
    mostra("cem-gatilho-wrap", inad);
    mostra("cem-evento-wrap", !inad);
    mostra("cem-canal-inad", inad);
    mostra("cem-canal-estoque", !inad);
    if (!inad) {
      ["cem-wesend", "cem-nex", "cem-bol-valido", "cem-bol-gerar", "cem-whats"].forEach((id) => { const el = document.getElementById(id); if (el) el.checked = false; });
      const w = document.getElementById("cem-nex-wrap");
      if (w) w.hidden = true;
    }
    this.trocarGatilho();
    this.pintarTagsExcluidas();
    this.mudouPublico();
  },

  trocarGatilho() {
    const cartaG = this.ehGatilhoCarta(this.gatilhoForm()) ? this.gatilhoForm() : "";
    const susp = !!cartaG;
    const manual = this.gatilhoForm() === "manual";
    const inad = this.situacaoForm() === "inadimplentes";
    const evento = !inad && this.EVENTOS.indexOf(this.gatilhoForm()) >= 0 ? this.gatilhoForm() : "";
    const dEv = document.getElementById("cem-dias-evento-wrap");
    if (dEv) dEv.hidden = !evento;
    // Evento: sai uma vez por contrato (disparo único).
    if (evento) {
      const u = document.querySelector('input[name="cem-freq"][value="unico"]');
      if (u && !u.checked) { u.checked = true; if (typeof this.trocarFrequencia === "function") this.trocarFrequencia(); }
    }
    document.querySelectorAll('input[name="cem-freq"]').forEach((r) => { r.disabled = !!evento; });
    // Suspensão: sai sempre pela WeSend (laudo com carimbo do tempo) com a carta de suspensão; sem NEX.
    const ws = document.getElementById("cem-wesend");
    if (ws) {
      if (susp) { ws.checked = true; ws.disabled = true; } else ws.disabled = false;
      const nx = document.getElementById("cem-nex");
      if (nx) { if (susp) nx.checked = false; nx.disabled = susp; }
      // 10/12/2026: na suspensão o anexo é a carta de suspensão, não a NEX: troca a opção mostrada.
      const w = document.getElementById("cem-nex-wrap");
      if (w) w.hidden = susp || !ws.checked;
      const cw = document.getElementById("cem-carta-wrap");
      if (cw) {
        cw.hidden = !susp;
        const txt = cw.querySelector(".cem-carta-txt");
        if (txt) txt.textContent = cartaG === "cec" ? " Anexar a Comunicação de Efetivação de Cancelamento (CEC) em PDF" : " Anexar a carta de suspensão do contrato em PDF";
      }
      const wd = document.getElementById("cem-whats-dica");
      if (wd) {
        if (!wd.dataset.txt) wd.dataset.txt = wd.innerHTML;
        wd.innerHTML = cartaG === "suspensao" ? "Na suspensão a carta vai só por e-mail, pela WeSend." : wd.dataset.txt;
      }
      if (typeof this.trocarWhats === "function") this.trocarWhats();
    }
    const tagW = document.getElementById("cem-tag");
    if (tagW) {
      if (susp) tagW.value = cartaG;
      else if (this.ehGatilhoCarta(tagW.value)) {
        // Saiu da suspensão: volta para "escolha a tag".
        let ph = tagW.querySelector('option[value=""]');
        if (!ph) { ph = document.createElement("option"); ph.value = ""; ph.disabled = true; ph.textContent = "Escolha a tag"; tagW.insertBefore(ph, tagW.firstChild); }
        tagW.value = "";
      }
      tagW.disabled = susp;
      this.pintarDicaTag();
    }
    // 09/12/2026: ao efetivar a suspensão não há prazo de retorno.
    const ret = document.getElementById("cem-retorno-wrap");
    if (ret) ret.hidden = susp;
    const dias = document.getElementById("cem-dias-wrap");
    if (dias) {
      dias.hidden = !inad || susp;
      const rot = dias.querySelector(".cem3-rot-dias");
      if (rot) rot.textContent = manual ? "A partir de quantos dias vencido" : "Dias depois de vencido";
    }
    const dp = document.getElementById("cem-diaspag-wrap");
    if (dp && !inad) dp.style.display = "none";
    // Disparo manual não usa o interruptor da régua do dia.
    const rg = document.getElementById("cem-regua-wrap");
    if (rg) rg.hidden = manual;
    const nota = document.getElementById("cem-gatilho-nota");
    if (nota && evento) {
      nota.textContent = (evento === "compra"
        ? "Na compra: sai para o cliente cujo contrato foi emitido no Sienge (data de emissão), uma vez por contrato."
        : "Na quitação: sai para o cliente que pagou a última parcela (contrato quitado na Posição de Estoque), uma vez por contrato.")
        + " Só valem os eventos a partir do dia em que a régua for ligada; a base antiga não recebe. Use o Disparar agora para mandar aos eventos dos últimos 7 dias.";
      this.pintarPendencias();
      return;
    }
    if (nota) nota.textContent = susp
      ? "Suspensão: sai quando alguém clica em \"Efetivar suspensão\" no contrato, pela WeSend, com a carta de suspensão em PDF anexa. O laudo da WeSend sobe para a unidade no Sienge quando o e-mail for entregue. A régua liga e desliga este envio."
      : manual
      ? "Disparo manual: o administrador clica em \"Disparar agora\" na lista de templates. A régua do dia não envia este template."
      : "Pela régua: entra na fila do dia quando o título completa os dias de atraso.";
    this.pintarPendencias();
  },

  trocarBoleto() {
    const w = document.getElementById("cem-bol-dias-wrap");
    if (w) w.hidden = !(document.getElementById("cem-bol-gerar") || {}).checked;
    this.pintarPendencias();
    this.atualizarPreview();
  },

  trocarFrequencia() {
    const rec = this.frequenciaForm() === "recorrente";
    const w = document.getElementById("cem-intervalo-wrap");
    if (w) w.hidden = !rec;
    this.pintarPendencias();
  },

  /* ---------- editor: lateral de variáveis, janela de envio e WeSend ---------- */
  varsOcultas() {
    try { return localStorage.getItem("crm_cem_vars_off") === "1"; } catch (e) { return false; }
  },

  alternarVars() {
    const ed = document.getElementById("cem-editor");
    if (!ed) return;
    const off = !ed.classList.contains("vars-off");
    ed.classList.toggle("vars-off", off);
    try { localStorage.setItem("crm_cem_vars_off", off ? "1" : "0"); } catch (e) {}
  },

  janelaDoForm() {
    const ativa = !!(document.getElementById("cem-janela") || {}).checked;
    const hora = (id, padrao) => { const v = String((document.getElementById(id) || {}).value || ""); return /^\d{2}:\d{2}$/.test(v) ? v : padrao; };
    return { ativa, de: hora("cem-janela-de", "08:00"), ate: hora("cem-janela-ate", "18:00") };
  },

  trocarJanela() {
    const on = !!(document.getElementById("cem-janela") || {}).checked;
    const h = document.getElementById("cem-janela-horas");
    if (h) h.hidden = !on;
  },

  /* ---------- WhatsApp da WeSend no editor ---------- */
  CAMPOS_WHATS: [
    ["primeiro_nome", "Primeiro nome"], ["nome", "Nome completo"], ["unidade", "Unidade"], ["empreendimento", "Empreendimento"],
    ["cidade", "Cidade"], ["titulo", "Título"], ["contrato", "Contrato"], ["vencimento", "Vencimento"], ["texto_abertas", "Parcelas em aberto"], ["saudacao", "Bom dia / Boa tarde"],
    ["data_entrega_nex", "NEX recebida em"], ["data_fim_prazo", "Fim do prazo de 30 dias"], ["data_cancelamento", "Data do cancelamento"],
    ["prazo_dias", "Prazo da cláusula suspensiva (dias)"], ["vencimento_sinal", "Vencimento do sinal"]
  ],

  trocarWhats() {
    const nex = !!(document.getElementById("cem-wesend") || {}).checked
      && (!!(document.getElementById("cem-nex") || {}).checked || this.ehGatilhoCarta(this.gatilhoForm()));
    const wrap = document.getElementById("cem-whats-wrap");
    if (wrap) wrap.hidden = !nex;
    const dica = document.getElementById("cem-whats-dica");
    if (dica) dica.hidden = nex;
    const on = nex && !!(document.getElementById("cem-whats") || {}).checked;
    const cfg = document.getElementById("cem-whats-cfg");
    if (cfg) cfg.hidden = !on;
    if (on) this.carregarTemplatesWhats();
    this.pintarPendencias();
  },

  async carregarTemplatesWhats() {
    const sel = document.getElementById("cem-whats-tpl");
    if (!sel) return;
    if (!this.whatsEd.templates) {
      try {
        const r = await this.chamarApi({ wesendWhats: "templates" });
        if (!r.ok) throw new Error((r.body && r.body.error) || ("HTTP " + r.status));
        this.whatsEd.templates = (r.body && r.body.templates) || [];
      } catch (e) {
        sel.innerHTML = `<option value="${this.esc(this.whatsEd.templateId || "")}">${this.esc(this.whatsEd.templateNome || "Não consegui ler os templates")}</option>`;
        const box = document.getElementById("cem-whats-vars");
        if (box) box.innerHTML = `<p class="cem2-nota" style="color:#b91c1c;">WeSend WhatsApp: ${this.esc((e && e.message) || e)}</p>`;
        return;
      }
    }
    // 31/12/2026 (Israel): "Notificação extrajudicial inadimplência" fica oculto (vale a "moura leite");
    // continua aparecendo só se já for o escolhido neste template, para não perder a configuração salva.
    const oculto = (t) => /notificacao extrajudicial inadimplencia/.test(this.norm(t.template)) && String(t.templateId) !== String(this.whatsEd.templateId);
    const lista = (this.whatsEd.templates || []).filter((t) => !oculto(t));
    // 29/12/2026: template de suspensão sem WhatsApp escolhido: já vem o da WeSend com "suspens" no nome.
    if (!this.whatsEd.templateId && this.gatilhoForm() === "suspensao") {
      const sug = lista.find((t) => /suspens/.test(this.norm(t.template)));
      if (sug) this.whatsEd.templateId = String(sug.templateId);
    }
    const atualT = lista.find((t) => String(t.templateId) === String(this.whatsEd.templateId));
    if (atualT) this.whatsEd.templateNome = atualT.template;
    sel.innerHTML = `<option value="">Escolha o template</option>` + lista.map((t) => `<option value="${this.esc(t.templateId)}"${String(t.templateId) === String(this.whatsEd.templateId) ? " selected" : ""}>${this.esc(t.template)}${t.temAnexo ? "" : " (sem anexo)"}</option>`).join("");
    this.pintarVarsWhats();
  },

  escolherTemplateWhats(id) {
    this.whatsEd.templateId = String(id || "");
    const t = (this.whatsEd.templates || []).find((x) => String(x.templateId) === this.whatsEd.templateId);
    this.whatsEd.templateNome = t ? t.template : "";
    this.pintarVarsWhats();
    this.pintarPendencias();
  },

  // Cada variável do template da WeSend recebe um dado do Integra (padrão: o de nome parecido).
  /* 30/12/2026: acha o campo do Integra pelo código da variável da WeSend (DIA, LOTE, EMP, CONTRATO, VENCIMENTO...). */
  palpiteWhats(cod, susp) {
    const n = this.norm(cod).replace(/[^a-z]/g, "");
    if (/^dias?$|prazo/.test(n)) return "prazo_dias";
    if (/contrato/.test(n)) return "contrato";
    if (/^emp|loteamento/.test(n)) return "empreendimento";
    if (/lote|unidade/.test(n)) return "unidade";
    if (/venc/.test(n) && !/proxim/.test(n)) return susp ? "vencimento_sinal" : "vencimento";
    const achou = this.CAMPOS_WHATS.find(([k, rot]) => n.indexOf(this.norm(k).replace(/_/g, "")) >= 0 || n === this.norm(rot));
    return achou ? achou[0] : (/nome/.test(n) ? "nome" : "");
  },

  pintarVarsWhats() {
    const box = document.getElementById("cem-whats-vars");
    if (!box) return;
    const t = (this.whatsEd.templates || []).find((x) => String(x.templateId) === String(this.whatsEd.templateId));
    if (!t) { box.innerHTML = ""; return; }
    const semAnexo = t.temAnexo ? "" : `<p class="cem2-nota" style="color:#b45309;">⚠️ Na WeSend este template está sem anexo: a NEX em PDF pode não ir junto no WhatsApp. Confira o cadastro do template na WeSend.</p>`;
    const vars = this.whatsEd.vars;
    const susp = this.gatilhoForm() === "suspensao";
    const palpite = (cod) => this.palpiteWhats(cod, susp);
    (t.variaveis || []).forEach((cod) => { if (!vars[cod]) vars[cod] = palpite(cod); });
    box.innerHTML = semAnexo + (t.layout ? `<pre class="cem3-whats-layout">${this.esc(t.layout)}</pre>` : "")
      + (t.variaveis || []).map((cod) => `<label class="cem3-inline">${this.esc(cod)} ←
        <select class="cem-campo" onchange="CentralEmailApp.whatsEd.vars['${this.esc(cod).replace(/'/g, "")}']=this.value">
          <option value="">(vazio)</option>${this.CAMPOS_WHATS.map(([k, rot]) => `<option value="${k}"${vars[cod] === k ? " selected" : ""}>${this.esc(rot)}</option>`).join("")}
        </select></label>`).join("");
  },

  async testarWhats() {
    const avisar = (msg) => (typeof window.mouraAlert === "function" ? window.mouraAlert(msg) : alert(msg));
    const r = await this.chamarApi({ wesendWhats: "testar" });
    if (!r.ok) return avisar("WeSend WhatsApp: " + ((r.body && r.body.error) || ("HTTP " + r.status)));
    const j = r.body || {};
    const linhas = ["Login: " + (j.login ? "OK" : "falhou"), "Templates aprovados: " + (j.templates || []).length];
    (j.templates || []).forEach((t) => linhas.push("  • " + t.template + (t.temAnexo ? " (com anexo)" : " (sem anexo)") + (t.variaveis && t.variaveis.length ? " · variáveis: " + t.variaveis.join(", ") : "")));
    if (j.ultimo) linhas.push("", "Último WhatsApp: enviado " + (j.ultimo.enviadoEm ? this.dataHora(j.ultimo.enviadoEm) : "—") + " · entregue " + (j.ultimo.entregueEm ? this.dataHora(j.ultimo.entregueEm) : "—")
      + " · lido " + (j.ultimo.lidoEm ? this.dataHora(j.ultimo.lidoEm) : "—") + " · selos " + (j.ultimo.eventos || []).filter((e) => e.carimbo).length);
    if (j.ultimoErro) linhas.push("", "Último WhatsApp: " + j.ultimoErro);
    if (j.falta) linhas.push("", j.falta);
    avisar(linhas.join("\n"));
  },

  /* ---------- WhatsApp oficial (Conecta Dommus) no editor ---------- */
  async chamarDommus(corpo) {
    const r = await this.chamarRota("/api/dommus", corpo);
    if (!r.ok) throw new Error((r.body && r.body.error) || ("HTTP " + r.status));
    return r.body || {};
  },

  trocarDommus() {
    const on = !!(document.getElementById("cem-dommus") || {}).checked;
    const cfg = document.getElementById("cem-dommus-cfg");
    if (cfg) cfg.hidden = !on;
    if (on && !document.querySelector("#cem-dommus-vars .cem3-dommus-var")) this.pintarVarsDommus();
    if (on) this.carregarTemplatesDommus();
    this.pintarPendencias();
  },

  async carregarTemplatesDommus() {
    const sel = document.getElementById("cem-dommus-tpl");
    if (!sel) return;
    if (!this.dommusEd.templates) {
      try {
        this.dommusEd.templates = (await this.chamarDommus({ acao: "templates" })).templates || [];
      } catch (e) {
        sel.innerHTML = `<option value="${this.esc(this.dommusEd.templateId || "")}">${this.esc(this.dommusEd.templateNome || "Não consegui ler os templates")}</option>`;
        const er = document.getElementById("cem-dommus-erro");
        if (er) { er.hidden = false; er.textContent = "Dommus: " + ((e && e.message) || e); }
        return;
      }
    }
    const lista = this.dommusEd.templates;
    sel.innerHTML = `<option value="">Escolha o template</option>` + lista.map((t) => `<option value="${this.esc(t.id)}"${String(t.id) === String(this.dommusEd.templateId) ? " selected" : ""}>${this.esc(t.nome)}</option>`).join("");
  },

  escolherTemplateDommus(id) {
    this.dommusEd.templateId = String(id || "");
    const t = (this.dommusEd.templates || []).find((x) => String(x.id) === this.dommusEd.templateId);
    this.dommusEd.templateNome = t ? t.nome : "";
    this.pintarPendencias();
  },

  // As variáveis do template do Conecta ([nome], [empreendimento]...) não vêm na API: o usuário escreve o nome de cada uma.
  pintarVarsDommus() {
    const box = document.getElementById("cem-dommus-vars");
    if (!box) return;
    const linhas = Object.entries(this.dommusEd.vars);
    const linha = ([tag, v], i) => `<div class="cem3-inline cem3-dommus-var" data-i="${i}">
        [<input class="cem-campo" data-dommus-tag value="${this.esc(tag)}" placeholder="variável" style="width:130px">] ←
        <select class="cem-campo" data-dommus-val><option value="">(vazio)</option>${this.CAMPOS_WHATS.map(([k, rot]) => `<option value="${k}"${v === k ? " selected" : ""}>${this.esc(rot)}</option>`).join("")}</select>
        <button type="button" class="tvig-ico" title="Remover" onclick="this.parentNode.remove()"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button></div>`;
    box.innerHTML = `<p class="cem2-nota">Variáveis do template (como estão entre colchetes no Conecta) e o dado do Integra que vai em cada uma:</p>`
      + linhas.map(linha).join("")
      + `<button type="button" class="btn btn-outline" style="height:28px;font-size:0.74rem;" onclick="CentralEmailApp.dommusEd.vars=CentralEmailApp.varsDommusDaTela();CentralEmailApp.dommusEd.vars['']='';CentralEmailApp.pintarVarsDommus()">+ variável</button>`;
    if (window.lucide) window.lucide.createIcons({ root: box });
  },

  varsDommusDaTela() {
    const out = {};
    document.querySelectorAll("#cem-dommus-vars .cem3-dommus-var").forEach((d) => {
      const tag = String((d.querySelector("[data-dommus-tag]") || {}).value || "").replace(/[\[\]\s]/g, "");
      const val = String((d.querySelector("[data-dommus-val]") || {}).value || "");
      if (tag) out[tag] = val;
    });
    return out;
  },

  async testarDommus() {
    const avisar = (msg) => (typeof window.mouraAlert === "function" ? window.mouraAlert(msg) : alert(msg));
    let j;
    try { j = await this.chamarDommus({ acao: "testar" }); } catch (e) { return avisar("Dommus: " + ((e && e.message) || e)); }
    const l = ["Login no Conecta (cliente " + j.slug + "): " + (j.login || "—")];
    if (j.login === "OK") {
      l.push("Situações: " + (j.situacoes || []).map((x) => x.id + " " + x.nome).join(", "));
      l.push("Tipos de atendimento: " + (j.tipos || []).map((x) => x.id + " " + x.nome).join(", "));
      l.push("Atendimentos nos últimos 7 dias: " + (j.atendimentosSemana || 0));
      if ((j.contatosOrigem || []).length) l.push("Números da empresa (como o Conecta grava): " + j.contatosOrigem.map((c) => c.numero + " (" + c.atendimentos + ")").join(", "));
      l.push("Templates aprovados: " + ((j.templates || []).length ? j.templates.map((t) => t.nome).join(", ") : "nenhum lido (falta um atendimento do número)"));
      const c = j.config || {};
      l.push("", "Configuração: número " + (c.contatoOrigem || "não informado") + " · tipo " + (c.tipoAtendimento || "—") + " · situação " + (c.situacao || "—"));
    }
    if (j.erro) l.push("", j.erro);
    this._dommusTeste = j;
    avisar(l.join("\n"));
  },

  async configurarDommus() {
    let atual = {};
    try { atual = (await this.chamarDommus({ acao: "config" })).config || {}; } catch (e) {}
    const t = this._dommusTeste || {};
    const opc = (lista, sel) => `<option value="">—</option>` + (lista || []).map((x) => `<option value="${this.esc(x.id)}"${String(x.id) === String(sel) ? " selected" : ""}>${this.esc(x.id + " · " + x.nome)}</option>`).join("");
    const campoLista = (id, lista, sel) => (lista && lista.length) ? `<select id="${id}" class="cem-campo">${opc(lista, sel)}</select>` : `<input id="${id}" class="cem-campo" type="number" value="${this.esc(sel || "")}" placeholder="id (rode o Testar conexão para ver a lista)">`;
    const html = `<div class="cem2-grade" style="gap:10px;">
      <label class="cem2-span">Número da empresa no Conecta (como aparece no Testar conexão)<input id="dm-origem" class="cem-campo" value="${this.esc(atual.contatoOrigem || "")}" placeholder="ex.: 4020-2109 com DDD/código, como o Conecta grava"></label>
      <label>Tipo de atendimento${campoLista("dm-tipo", t.tipos, atual.tipoAtendimento)}</label>
      <label>Situação inicial${campoLista("dm-sit", t.situacoes, atual.situacao)}</label>
      <label class="cem2-span">De-para de atendentes (um por linha: e-mail do Integra = e-mail ou id no Conecta)<textarea id="dm-depara" class="cem-campo" rows="3">${this.esc(Object.entries(atual.deParaAtendentes || {}).map(([k, v]) => k + " = " + v).join("\n"))}</textarea></label>
      <label class="cem2-span">COD ATENDIMENTO de um WhatsApp do número da empresa (1ª coluna do Filtro de pesquisa do Conecta; não use o COD PROCESSO). Serve para ler os templates aprovados<input id="dm-ref" class="cem-campo" inputmode="numeric" value="${this.esc(atual.atendimentoRef || "")}" placeholder="COD ATENDIMENTO (ex.: 146547)"></label>
      <label class="cem2-span">Celular de teste (recebe a simulação dos templates; fica só no banco)<input id="dm-celteste" class="cem-campo" inputmode="numeric" value="" placeholder="${this.esc(atual.celularTeste ? "atual: " + atual.celularTeste + " (deixe vazio para manter)" : "DDD + celular, ex.: 15 99999-9999")}"></label>
      <label class="cem-radio cem2-span"><input type="checkbox" id="dm-anotar"${atual.anotarNoConecta ? " checked" : ""}> Anotar no atendimento do Conecta o título de cada envio do Integra</label>
    </div>`;
    const ov = document.createElement("div");
    ov.className = "cxr-overlay";
    ov.innerHTML = `<div class="cxr-modal"><div class="cxr-head"><b>Configurar Dommus Conecta</b></div><div class="cxr-mcorpo">${html}</div>
      <div class="cxr-acoes" style="justify-content:flex-end"><button type="button" class="btn btn-secondary btn-sm" data-x>Cancelar</button><button type="button" class="btn btn-primary btn-sm" data-ok>Salvar</button></div></div>`;
    document.body.appendChild(ov);
    ov.querySelector("[data-x]").onclick = () => ov.remove();
    ov.querySelector("[data-ok]").onclick = async () => {
      const deParaAtendentes = {};
      String(ov.querySelector("#dm-depara").value || "").split(/\n+/).forEach((l) => {
        const [k, v] = l.split("=").map((x) => String(x || "").trim());
        if (k && v) deParaAtendentes[k.toLowerCase()] = v;
      });
      try {
        await this.chamarDommus({ acao: "gravarConfig", config: {
          contatoOrigem: ov.querySelector("#dm-origem").value, tipoAtendimento: ov.querySelector("#dm-tipo").value,
          situacao: ov.querySelector("#dm-sit").value, deParaAtendentes, anotarNoConecta: ov.querySelector("#dm-anotar").checked,
          atendimentoRef: String(ov.querySelector("#dm-ref").value || "").replace(/\D/g, "") || null,
          ...(String(ov.querySelector("#dm-celteste").value || "").replace(/\D/g, "") ? { celularTeste: ov.querySelector("#dm-celteste").value } : {})
        } });
        ov.remove();
        this.aviso("Configuração do Dommus salva.");
      } catch (e) { alert("Não salvei: " + ((e && e.message) || e)); }
    };
  },

  /* 11/12/2026: simulação dos templates do Dommus (administrador). Cada template vai SEM variáveis para o celular de
     teste: o Dommus recusa os que têm variáveis e diz quais faltam; os sem variável chegam no WhatsApp de teste.
     A tabela mostra as variáveis de cada um e deixa marcar quais servem para a cobrança. */
  async simularTemplatesDommus() {
    const ov = document.createElement("div");
    ov.className = "cxr-overlay";
    ov.innerHTML = `<div class="cxr-modal" style="max-width:980px;width:96vw"><div class="cxr-head"><b>Simulação dos templates do Dommus</b>
        <button type="button" class="btn btn-fechar" style="margin-left:auto" data-x>Fechar</button></div>
      <div class="cxr-mcorpo"><p class="cxr-sub" id="dms-info">Carregando a última simulação…</p>
        <div style="display:flex;gap:8px;margin:6px 0 10px"><button type="button" class="btn btn-primary btn-sm" data-rodar>Simular todos agora</button></div>
        <div id="dms-tab" style="max-height:60vh;overflow:auto"></div></div></div>`;
    document.body.appendChild(ov);
    ov.querySelector("[data-x]").onclick = () => ov.remove();
    const info = ov.querySelector("#dms-info");
    const pintar = (j) => {
      const itens = (j.itens || []).filter((x) => x && x.nome).sort((a, b) => String(a.nome).localeCompare(String(b.nome)));
      const vars = (x) => [...new Set([].concat(x.tagsFaltando || [], x.tagsDoTexto || []))];
      const sug = (k) => { const d = window.DommusWhats && window.DommusWhats.valorDaTag ? window.DommusWhats.valorDaTag(k, { primeiro_nome: "(primeiro nome)", nome: "(nome completo)", empreendimento: "(empreendimento)", unidade: "(unidade)", titulo: "(título)", cidade: "(cidade)", vencimento: "(vencimento)" }) : ""; return d || "sem regra: preencher"; };
      ov.querySelector("#dms-tab").innerHTML = itens.length ? `<table class="cc-table" style="width:100%;font-size:0.78rem"><thead><tr><th>Template</th><th>Resultado sem variáveis</th><th>Variáveis</th><th>Usar na cobrança</th></tr></thead><tbody>${itens.map((x) => `<tr>
          <td><b>${this.esc(x.nome)}</b><div class="cxr-sub">id ${this.esc(x.id)}</div>${x.texto ? `<div class="cxr-sub" style="white-space:pre-wrap;max-width:320px">${this.esc(String(x.texto).slice(0, 300))}</div>` : ""}</td>
          <td>${x.ok ? `<span style="color:#15803d">Enviado (não pede variável)</span>` : `<span style="color:#b91c1c">${this.esc(x.erro || "—")}</span>`}</td>
          <td>${vars(x).length ? vars(x).map((k) => `<div><code>[[${this.esc(k)}]]</code> → ${this.esc(sug(k))}</div>`).join("") : "—"}</td>
          <td><select class="cem-campo" data-cob="${this.esc(x.id)}"><option value=""${x.cobranca == null ? " selected" : ""}>a decidir</option><option value="1"${x.cobranca === true ? " selected" : ""}>Sim</option><option value="0"${x.cobranca === false ? " selected" : ""}>Não</option></select></td></tr>`).join("")}</tbody></table>`
        : `<p class="cxr-sub">Nenhuma simulação ainda.</p>`;
      info.textContent = j.em ? ("Última simulação: " + new Date(j.em).toLocaleString("pt-BR") + (j.por ? " por " + j.por : "") + (j.celular ? " · celular de teste " + j.celular : "") + " · " + itens.length + " template(s).") : "Nenhuma simulação ainda. O celular de teste é configurado em Configurar Dommus.";
      ov.querySelectorAll("[data-cob]").forEach((sel) => {
        sel.onchange = async () => {
          try { await this.chamarDommus({ acao: "marcarTemplate", id: sel.dataset.cob, cobranca: sel.value === "" ? null : sel.value === "1" }); }
          catch (e) { alert("Não salvei: " + ((e && e.message) || e)); }
        };
      });
    };
    try { pintar(await this.chamarDommus({ acao: "simulacao" })); } catch (e) { info.textContent = "Não consegui ler: " + ((e && e.message) || e); }
    ov.querySelector("[data-rodar]").onclick = async (ev) => {
      if (!confirm("Cada template vai SEM variáveis para o celular de teste. Os que não pedem variável chegam de verdade no WhatsApp. Continuar?")) return;
      const btn = ev.currentTarget;
      btn.disabled = true;
      let desde = 0, j = null;
      try {
        for (let volta = 0; volta < 10; volta++) {
          info.textContent = "Simulando… " + desde + (j ? " de " + j.total : "") + " template(s)";
          j = await this.chamarDommus({ acao: "simularTemplates", desde, limite: 8 });
          desde = j.proximo;
          if (j.acabou) break;
        }
        pintar(await this.chamarDommus({ acao: "simulacao" }));
      } catch (e) { info.textContent = "A simulação parou: " + ((e && e.message) || e); }
      btn.disabled = false;
    };
  },

  trocarWesend() {
    const on = !!(document.getElementById("cem-wesend") || {}).checked;
    const w = document.getElementById("cem-nex-wrap");
    if (w) w.hidden = !on;
    this.trocarWhats();
    if (on) this.conferirWesend();
    this.atualizarPreview();
  },

  // Mostra no editor se a WeSend está configurada na Vercel (login e códigos), sem expor nada sensível.
  // Caixa recebimentos@: lê a Entrada, as pastas e os Itens Enviados (rota caixa-recebimentos, administrador).
  async testarCaixa() {
    try {
      const r = await this.chamarRota("/api/caixa-recebimentos", { acao: "testar" });
      if (!r.ok) throw new Error((r.body && r.body.error) || ("HTTP " + r.status));
      const j = r.body || {};
      const ico = (v) => (/^OK/.test(String(v || "")) ? "✔ " : "✖ ");
      alert("Caixa " + j.caixa + "\n\n"
        + (j.liberadaNoIntegra ? "✔ Liberada no Integra (GRAPH_MAILBOX / GRAPH_MAILBOXES_EXTRAS)" : "✖ Não liberada no Integra") + "\n"
        + (j.entrada ? ico(j.entrada) + "Caixa de Entrada: " + j.entrada + "\n" : "")
        + (j.pastas ? ico(j.pastas) + "Lista de pastas: " + j.pastas + "\n" : "")
        + (j.enviados ? ico(j.enviados) + "Itens Enviados: " + j.enviados + "\n" : "")
        + (j.envio ? "\n" + j.envio : ""));
    } catch (e) {
      alert("Não consegui testar a caixa: " + ((e && e.message) || e));
    }
  },

  async conferirWesend(mostrarTudo) {
    const el = document.getElementById("cem-wesend-status");
    if (el) el.textContent = "Conferindo a WeSend…";
    let j = null;
    try {
      const r = await this.chamarApi({ wesend: "testar" });
      j = r.body;
      if (!r.ok) throw new Error((j && j.error) || ("HTTP " + r.status));
    } catch (e) {
      if (el) el.innerHTML = `<span style="color:#b91c1c;">WeSend: ${this.esc((e && e.message) || e)}</span>`;
      return null;
    }
    if (el) {
      el.innerHTML = j.pronto
        ? `<span style="color:#15803d;">WeSend conectada${j.remetente ? " · remetente " + this.esc(j.remetente) : ""}.</span>`
        : `<span style="color:#b45309;">${this.esc(j.falta || "WeSend ainda não está pronta.")}</span>`;
    }
    if (mostrarTudo) {
      const linhas = ["Login: " + (j.login ? "OK" : "falhou"), "Código do cliente: " + (j.codigoCliente || "não encontrado"),
        "Código do serviço: " + (j.codigoServico || "não encontrado")];
      // Relatório de entrega com os selos do último envio (consulta à WeSend; não consome cota).
      const u = j.ultimoEnvio;
      if (u) {
        linhas.push("", "Último envio pela WeSend: " + (u.cliente || "cliente") + " · título " + (u.titulo || "—") + " · " + this.dataBr(u.dia),
          "Entregue: " + (u.entregaEm ? this.dataHora(u.entregaEm) : "ainda não") + " · Aberto: " + (u.primeiraAbertura ? this.dataHora(u.primeiraAbertura) : "ainda não")
            + (u.naoEntregueEm ? " · Devolvido: " + this.dataHora(u.naoEntregueEm) : ""),
          "Eventos com carimbo do tempo (selos): " + (u.selos || 0) + (u.wesendEmailId ? " · laudo disponível" : ""));
        (u.eventos || []).slice(-8).forEach((ev) => linhas.push("  • " + (ev.data ? this.dataHora(ev.data) : "") + " " + (ev.descricao || ("evento " + ev.tipo)) + (ev.carimbo ? " (selo)" : "")));
      } else if (j.login) {
        linhas.push("", j.ultimoEnvioErro ? "Não consegui consultar o último envio: " + j.ultimoEnvioErro : "Ainda não há envio pela WeSend para conferir os selos.");
      }
      if (j.cota && j.cota.email) linhas.push("", "Cota do mês: e-mail " + j.cota.email.usados + " de " + j.cota.email.limiteMensal + (j.cota.whatsapp ? " · WhatsApp " + j.cota.whatsapp.usados + " de " + j.cota.whatsapp.limiteMensal : ""));
      if (j.usuario) linhas.push("", "O que a CTD devolveu no login:", JSON.stringify(j.usuario, null, 2).slice(0, 1500));
      if (j.falta) linhas.push("", j.falta);
      const avisar = (msg) => (typeof window.mouraAlert === "function" ? window.mouraAlert(msg) : alert(msg));
      avisar(linhas.join("\n"));
    }
    return j;
  },

  /* ---------- NEX anexa (templates WeSend com "Anexar a notificação extrajudicial") ----------
     Gera a mesma NEX da Central de Notificações (HTML → PDF) e devolve em base64 para ir no item do envio.
     Respeita as travas da NEX: sub judice e NEX válida nos últimos 90 dias ficam de fora. */
  async prepararNex(c) {
    const cid = String(c.customerId || "");
    const sid = String(c.saleId || "");
    try {
      if (typeof window.generateSingleNEXHtml !== "function" || typeof window.nexHtmlToPdfFile !== "function") {
        return { erro: "Gerador da NEX indisponível. Abra a Central de Notificações uma vez e tente de novo." };
      }
      if (typeof window.nexClienteSubJudice === "function" && window.nexClienteSubJudice(cid, sid)) return { erro: "Cliente sub judice: não recebe NEX." };
      const existentes = typeof window.loadNexHistory === "function" ? (await window.loadNexHistory(cid, sid)) || [] : [];
      const bloqueio = typeof window.nexValidInLast90Days === "function" ? window.nexValidInLast90Days(existentes) : null;
      if (bloqueio) return { erro: "Já tem NEX válida nos últimos 90 dias." };
      const html = await window.generateSingleNEXHtml(cid, sid, "nex");
      if (!html) return { erro: "A NEX não foi gerada." };
      const arq = await window.nexHtmlToPdfFile(html, "Notificação extrajudicial " + sid + ".pdf");
      const b64 = await new Promise((ok, falha) => {
        const fr = new FileReader();
        fr.onload = () => ok(String(fr.result || "").split(",")[1] || "");
        fr.onerror = () => falha(fr.error);
        fr.readAsDataURL(arq);
      });
      return { b64, html, existentes };
    } catch (e) {
      return { erro: "NEX não gerada: " + String((e && e.message) || e).slice(0, 160) };
    }
  },

  // Depois do envio pela WeSend: a NEX entra no histórico do cliente (nex_letters) e na ocorrência travada (canal NEX).
  async registrarNex(c, nex, envioId, teste) {
    if (!nex || !nex.html || typeof window.saveNexHistory !== "function") return;
    const cid = String(c.customerId || "");
    const sid = String(c.saleId || "");
    try {
      const agora = new Date();
      const rec = {
        id: "nex_" + Date.now() + "_" + sid,
        date: typeof window.nexParseIso === "function" ? window.nexParseIso(agora.toISOString()) : agora.toISOString().slice(0, 10),
        createdAt: agora.toISOString(),
        author: typeof window.nexCurrentUserName === "function" ? window.nexCurrentUserName() : "Central de e-mail",
        letterType: "Notificação Extrajudicial",
        tracking: "",
        status: "",
        canal: "E-mail WeSend",
        centralEmailEnvioId: String(envioId || ""),
        testeWesend: !!teste,
        html: nex.html,
        titulo: sid,
        customerId: cid,
        zeroPaid: typeof window.nexClientIsZeroPaid === "function" ? window.nexClientIsZeroPaid(cid, sid) : false
      };
      if (typeof window.nexStampLetterMeta === "function") window.nexStampLetterMeta(rec, cid, sid);
      await window.saveNexHistory(cid, sid, (nex.existentes || []).concat(rec));
      if (typeof window.syncNexOccurrenceNote === "function") window.syncNexOccurrenceNote(cid, rec);
    } catch (e) {
      console.warn("[Central e-mail] histórico da NEX", e);
    }
  },

  // Monta os itens de um lote; para template com NEX anexa, gera o PDF de cada cliente (aviso na barra de progresso).
  async itensComNex(pares, aoGerar) {
    const itens = [];
    const nexDe = {};
    for (let i = 0; i < pares.length; i++) {
      const [t, c] = pares[i];
      const ctx = this.contextoCliente(c);
      delete ctx.titulo;
      const it = { templateId: t.id, customerId: String(c.customerId), titulo: String(c.saleId), ctx, parcelas: this.parcelasDe(c), operador: String(c.assignedOperator || ""), costCenterId: String(c.costCenterId || "") };
      if (t.wesend && t.anexarNex) {
        if (aoGerar) aoGerar(i, pares.length);
        const nex = await this.prepararNex(c);
        if (nex.b64) { it.nexPdf = nex.b64; nexDe[t.id + "|" + it.customerId + "|" + it.titulo] = { c, nex }; }
        else it.nexErro = nex.erro;
      }
      itens.push(it);
    }
    return { itens, nexDe };
  },

  // POST autenticado em /api/central-email-enviar. Devolve { ok, status, body }.
  async chamarApi(corpo) {
    const auth = window.MouraAuth;
    const token = auth && typeof auth.getIntegraToken === "function" ? await auth.getIntegraToken() : "";
    const headers = { "Content-Type": "application/json" };
    if (token) headers["X-Integra-Token"] = token;
    const res = await fetch("/api/central-email-enviar", { method: "POST", headers, body: JSON.stringify(corpo) });
    const body = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, body };
  },

  /** Só pares texto original → texto novo (strings), como o "Editar textos" grava. */
  textosValidos(obj) {
    const saida = {};
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return saida;
    Object.keys(obj).forEach((k) => { if (typeof obj[k] === "string") saida[k] = obj[k]; });
    return saida;
  },

  /** Template antigo sem o campo: usa o {{retorno:N}} do texto, como o servidor; sem nenhum, 5 dias. */
  retornoDoTexto(t) {
    const m = /\{\{retorno:(\d+)\}\}/.exec(String((t && t.corpo) || "") + String((t && t.assunto) || ""));
    return m ? Math.min(90, Number(m[1])) : 5;
  },

  lerLocal() {
    try {
      const raw = JSON.parse(localStorage.getItem("crm_central_email") || "null");
      return this.normalizar(raw && raw.templates);
    } catch (e) {
      return [];
    }
  },

  async lerRemoto() {
    // Supabase: config/central_email é montado a partir da tabela central_email_templates.
    if (!window.DadosNucleo) return null;
    try {
      const snap = await window.DadosNucleo.lerConfig("central_email");
      const existe = snap && (typeof snap.exists === "function" ? snap.exists() : snap.exists);
      if (!existe) return null;
      return this.normalizar((snap.data() || {}).templates);
    } catch (e) {
      console.warn("[Central e-mail] leitura", e);
      return null;
    }
  },

  async carregar() {
    const local = this.lerLocal();
    const remoto = await this.lerRemoto();
    this.state.templates = remoto || local;
    this.state.pronto = true;
    this.marcarBase(remoto);
    try { localStorage.setItem("crm_central_email", JSON.stringify({ templates: this.state.templates })); } catch (e) {}
  },

  /* 16/12/2026: foto do que veio do banco. Na gravação, só os templates que esta tela mudou vão por cima do banco;
     os outros ficam como estão lá (aprovação e régua ligada por outra pessoa não voltam para trás). */
  marcarBase(lista) {
    this._base = null;
    if (!Array.isArray(lista)) return;
    this._base = {};
    lista.forEach((t) => { if (t && t.id != null) this._base[String(t.id)] = this.fotoTpl(t); });
  },
  fotoTpl(t) { try { return JSON.stringify(t, (k, v) => (k && k.charAt(0) === "_" ? undefined : v)); } catch (e) { return ""; } },
  /** Junta a lista da tela com a do banco: mudado/criado aqui vale o daqui; apagado aqui sai; o resto, o do banco. */
  juntarComBanco(local, banco, base) {
    const ids = new Set(local.map((t) => String(t.id)));
    const meu = {};
    local.forEach((t) => { const id = String(t.id); if (!base || !(id in base) || base[id] !== this.fotoTpl(t)) meu[id] = t; });
    const out = [];
    const vistos = new Set();
    (banco || []).forEach((t) => {
      const id = String(t.id);
      vistos.add(id);
      if (meu[id]) { out.push(meu[id]); return; }
      if (base && id in base && !ids.has(id)) return; // apagado nesta tela
      out.push(t);
    });
    local.forEach((t) => { const id = String(t.id); if (!vistos.has(id) && meu[id]) out.push(t); });
    return out;
  },

  async gravar() {
    // Devolve "" quando gravou; senão, o motivo (para a tela mostrar ao usuário).
    const banco = await this.lerRemoto();
    if (!banco && this._base) return "não consegui reler os templates do banco antes de gravar; tente de novo";
    if (banco) this.state.templates = this.juntarComBanco(this.state.templates, banco, this._base);
    const dados = { templates: this.state.templates };
    try { localStorage.setItem("crm_central_email", JSON.stringify(dados)); } catch (e) {}
    if (!window.DadosNucleo) return "o banco de dados não carregou (atualize a página com Ctrl+F5)";
    try {
      await window.DadosNucleo.gravarConfig("central_email", dados, { merge: true });
      this.marcarBase(this.state.templates);
      return "";
    } catch (e) {
      console.warn("[Central e-mail] gravação", e);
      return (e && (e.message || e.details)) || String(e);
    }
  },

  async abrir() {
    if (!this.state.pronto) await this.carregar();
    this.render();
    if (this.state.aba === "reguas") this.lerEnviosDoDia().then(() => { if (this.state.aba === "reguas" && document.getElementById("central-email-root")) this.render(); }).catch(() => {});
    // Medidor da cota da WeSend no topo (só aparece quando algum template usa a WeSend ou a cota já tem uso).
    if (!this.state.cota) this.lerCota().then(() => { if (document.getElementById("central-email-root")) this.render(); });
  },

  /** Link da Fila do dia: abre o Acompanhamento só com os envios de hoje deste template. */
  verEnviadosHoje(templateId) {
    const a = this.acomp();
    const hoje = this.hojeIso();
    Object.assign(a, { de: hoje, ate: hoje, template: String(templateId || ""), situacao: "", busca: "" });
    this.setAba("acompanhamento");
  },

  setAba(id) {
    this.state.aba = ["reguas", "fila", "acompanhamento", "wesend", "remessa"].indexOf(id) >= 0 ? id : "templates";
    if (this.state.aba === "remessa" && !this.podeRemessa()) this.state.aba = "templates";
    this.render();
    if (this.state.aba === "reguas") this.lerEnviosDoDia().then(() => { if (this.state.aba === "reguas") this.render(); }).catch(() => {});
    if (this.state.aba === "wesend") {
      this.lerCota().then(() => { if (this.state.aba === "wesend") this.render(); });
    }
    if (this.state.aba === "fila") this.lerEnviosDoDia().then(() => { if (this.state.aba === "fila") this.render(); });
    if (this.state.aba === "acompanhamento") this.abrirAcompanhamento();
  },

  /** 30/12/2026 (Israel): a Remessa avulsa (antes no menu do Financeiro) virou aba da Central; vale a mesma permissão. */
  podeRemessa() {
    if (!window.RemessaAvulsaApp) return false;
    const u = (typeof window.crmUsuarioAcesso === "function" && window.crmUsuarioAcesso()) || (window.AppState && AppState.currentUser);
    if (!u) return false;
    const perfil = typeof window.crmPerfilCadastrado === "function" ? window.crmPerfilCadastrado(u) : (u.profile_name || "");
    if (typeof window.isCrmAdminProfileName === "function" && window.isCrmAdminProfileName(perfil)) return true;
    if (window.crmVerComoAdmin && window.crmVerComoAdmin()) return true;
    if (!perfil || typeof window.readCrmProfilePerms !== "function") return false;
    const perms = window.readCrmProfilePerms(perfil) || {};
    const k = "sub_fin_cr_remessa_avulsa_acessar";
    return typeof window.permCoversMenuKey === "function" ? window.permCoversMenuKey(perms, k) : perms[k] === true;
  },

  abasHtml() {
    const atual = this.state.aba;
    const item = (id, icon, label) => `<button type="button" role="tab" aria-selected="${atual === id}" class="ml-tab ${atual === id ? "is-active" : ""}" onclick="CentralEmailApp.setAba('${id}')"><i data-lucide="${icon}"></i> ${label}</button>`;
    return `<div class="ml-tabs cem-tabs" role="tablist">${window.CentralReguas ? item("reguas", "git-commit-horizontal", "Réguas") : ""}${item("templates", "file-text", "Templates")}${item("fila", "send", "Fila do dia")}${item("acompanhamento", "list-checks", "Acompanhamento")}${this.podeRemessa() ? item("remessa", "file-spreadsheet", "Remessa boleto avulso") : ""}${item("wesend", "stamp", "WeSend")}</div>`;
  },

  /* ---------- Acompanhamento dos e-mails enviados ----------
     Lê central_email_envios por período (campo "dia"), filtra por título/cliente/template/situação e mostra
     entrega, confirmação de leitura (Outlook) e abertura (imagem de rastreio). As confirmações chegam por e-mail
     na caixa de envio e são lidas por /api/central-email-confirmacoes (chamado ao abrir a aba, no máximo a cada
     10 minutos, e pelo botão Atualizar confirmações). */
  acomp() {
    if (!this.state.acomp) {
      const hoje = this.hojeIso();
      const d = new Date(hoje + "T12:00:00");
      d.setDate(d.getDate() - 6);
      this.state.acomp = { de: this.iso(d), ate: hoje, busca: "", template: "", situacao: "", lista: [], carregando: false, msg: "", atualizando: false };
    }
    return this.state.acomp;
  },

  async abrirAcompanhamento() {
    await this.carregarAcompanhamento();
    let ultima = 0;
    try { ultima = Number(sessionStorage.getItem("crm_cem_conf_em") || 0); } catch (e) {}
    if (Date.now() - ultima > 10 * 60 * 1000) this.atualizarConfirmacoes(true);
  },

  async carregarAcompanhamento() {
    const a = this.acomp();
    if (!window.DadosNucleo) { a.msg = "O banco ainda não respondeu. Tente de novo em instantes."; this.render(); return; }
    a.carregando = true;
    this.render();
    try {
      const de = a.de <= a.ate ? a.de : a.ate;
      const ate = a.de <= a.ate ? a.ate : a.de;
      const lista = await window.DadosNucleo.tabela("central_email_envios").listar({ filtros: [["dia", "gte", de], ["dia", "lte", ate]] });
      // "em" vem do banco em milissegundos (mapa "ms").
      const ms = (v) => (typeof v === "number" ? v : Date.parse(v) || 0);
      lista.sort((x, y) => ms(y.em) - ms(x.em));
      a.lista = lista;
      a.msg = "";
      // Laudos da WeSend: NEX (AR no Sienge e Anexos Jurídico) e suspensão (unidade no Sienge).
      setTimeout(() => this.sincronizarLaudosWesend(false), 500);
    } catch (e) {
      console.warn("[Central e-mail] acompanhamento", e);
      a.msg = "Não foi possível carregar os envios.";
    } finally {
      a.carregando = false;
      if (this.state.aba === "acompanhamento" || this.state.aba === "wesend") this.render();
    }
  },

  async atualizarConfirmacoes(silencioso) {
    const a = this.acomp();
    // 30/12/2026: a leitura automática (em segundo plano) já pode estar rodando: o clique passa a mostrar isso
    // e o resultado aparece no fim, em vez de o botão parecer não responder.
    if (a.atualizando) {
      if (!silencioso) { a.pediuVer = true; a.msg = ""; this.render(); }
      return;
    }
    a.atualizando = true;
    if (!silencioso) a.msg = "";
    this.render();
    try {
      const auth = window.MouraAuth;
      const token = auth && typeof auth.getIntegraToken === "function" ? await auth.getIntegraToken() : "";
      const headers = { "Content-Type": "application/json" };
      if (token) headers["X-Integra-Token"] = token;
      const res = await fetch("/api/central-email-confirmacoes", { method: "POST", headers, body: JSON.stringify({ dias: 30 }) });
      const body = await res.json().catch(() => ({}));
      try { sessionStorage.setItem("crm_cem_conf_em", String(Date.now())); } catch (e) {}
      if (!res.ok) {
        a.msg = "Não foi possível ler as confirmações: " + (body.error || ("HTTP " + res.status));
      } else if (body.erros && body.erros.length) {
        a.msg = "Algumas caixas não puderam ser lidas: " + body.erros.join(" | ")
          + (/403|Access/i.test(body.erros.join(" ")) ? " (falta a permissão Application Mail.Read no escopo \"Caixa IntegrA\")" : "");
      } else {
        const r = body.resumo || {};
        const novas = (r.leitura || 0) + (r.entregue || 0) + (r.retransmitido || 0) + (r.nao_entregue || 0) + (r.nao_lida || 0);
        const resp = r.resposta || 0;
        a.msg = (silencioso && !a.pediuVer) ? "" : ((novas || resp)
          ? [novas ? novas + " confirmação(ões) nova(s)" : "", resp ? resp + " resposta(s) de cliente registrada(s) na ficha" : ""].filter(Boolean).join(" e ") + "."
          : "Nenhuma confirmação ou resposta nova.");
      }
      // 30/12/2026: o recarregamento da lista limpava a mensagem e parecia que nada tinha acontecido.
      const resultado = a.msg;
      await this.carregarAcompanhamento();
      if ((!silencioso || a.pediuVer) && resultado) {
        const hora = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
        a.msg = "Atualizado às " + hora + ": " + resultado.charAt(0).toLowerCase() + resultado.slice(1);
        this.render();
      }
      this.sincronizarLaudosWesend(true);
    } catch (e) {
      a.msg = "Não foi possível ler as confirmações agora.";
      this.render();
    } finally {
      a.atualizando = false;
      a.pediuVer = false;
      this.render();
    }
  },

  /** Administrador: apaga o envio (ex.: e-mail de teste) e a ocorrência automática dele, pelo servidor. */
  // 30/12/2026 (Israel): comunicado da WeSend que o cliente não recebeu por nenhum canal em 3 dias úteis.
  faixaSemRecebimento(lista) {
    const C = window.BrCalendar;
    if (!C || typeof C.addBusinessDaysIso !== "function") return "";
    const hoje = C.todayIsoSP(new Date());
    const itens = (lista || []).filter((e) => {
      if (!e || e.teste || !e.titulo || !(e.evento === "suspensao" || e.evento === "cec" || e.nex)) return false;
      const w = e.whats || null;
      if (!(e.canal === "wesend" || w)) return false;
      if (e.entregaEm || e.primeiraAbertura || e.leituraConfirmadaEm || (w && (w.entregueEm || w.lidoEm))) return false;
      const env = e.em || (w && w.enviadoEm);
      return !!env && hoje >= C.addBusinessDaysIso(C.todayIsoSP(new Date(env)), 3);
    });
    if (!itens.length) return "";
    const tit = itens.map((e) => this.esc(String(e.titulo)));
    return `<div class="cem-ac-alerta" role="alert"><i data-lucide="alert-triangle"></i><span><strong>${itens.length === 1 ? "1 comunicado sem recebimento" : itens.length + " comunicados sem recebimento"}</strong> há 3 dias úteis: o cliente não recebeu nem o e-mail nem o WhatsApp. Título${itens.length > 1 ? "s" : ""} ${tit.slice(0, 12).join(", ")}${tit.length > 12 ? " e mais " + (tit.length - 12) : ""}.</span></div>`;
  },

  async excluirEnvio(id) {
    if (!(typeof window.crmAdminPrincipal === "function" && window.crmAdminPrincipal())) return;
    const a = this.acomp();
    const e = (a.lista || []).find((x) => x.id === id);
    if (!e) return;
    const avisar = (msg) => (typeof window.mouraAlert === "function" ? window.mouraAlert(msg) : alert(msg));
    const pergunta = "Excluir o envio de " + this.dataHora(e.em) + " para " + (this.nomeClienteEnvio(e) || "este cliente")
      + (e.titulo ? " (título " + e.titulo + ")" : "") + "?\n\nApaga também a ocorrência automática gravada na ficha do cliente"
      + " (e a data de retorno dela). O e-mail que já saiu não é recolhido da caixa do cliente.";
    const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(pergunta) : confirm(pergunta);
    if (!ok) return;
    try {
      const auth = window.MouraAuth;
      const token = auth && typeof auth.getIntegraToken === "function" ? await auth.getIntegraToken() : "";
      const headers = { "Content-Type": "application/json" };
      if (token) headers["X-Integra-Token"] = token;
      const res = await fetch("/api/central-email-enviar", { method: "POST", headers, body: JSON.stringify({ excluir: id }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return avisar("Não foi possível excluir: " + (body.error || ("HTTP " + res.status)));
      a.lista = (a.lista || []).filter((x) => x.id !== id);
      this.render();
      if (typeof window.showToast === "function") {
        window.showToast("Envio excluído" + (body.ocorrencia ? " com a ocorrência da ficha." : " (não havia ocorrência gravada)."), "success");
      }
      try { await this.lerEnviosDoDia(); } catch (e2) {}
    } catch (err) {
      avisar("Não foi possível excluir agora: " + ((err && err.message) || err));
    }
  },

  filtroAcomp(campo, valor) {
    const a = this.acomp();
    a[campo] = String(valor || "");
    if (campo === "de" || campo === "ate") { this.carregarAcompanhamento(); return; }
    this.render();
    if (campo === "busca") {
      const el = document.getElementById("cem-ac-busca");
      if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    }
  },

  dataHora(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  },

  /* Acompanhamento: o envio saiu pela WeSend (carimbo do tempo)? Mostra o canal e quantos selos já chegaram. */
  chipsWesend(e) {
    if (!e) return "";
    const pills = [];
    if (e.canal === "wesend") {
      const selos = (Array.isArray(e.carimbos) ? e.carimbos : []).filter((x) => x && x.carimbo);
      const dica = e.wesendErro
        ? "WeSend: " + e.wesendErro
        : "E-mail pela WeSend com carimbo do tempo." + (selos.length
          ? " Selos: " + selos.map((x) => (x.descricao || ("evento " + (x.tipo || ""))) + (x.data ? " " + this.dataHora(x.data) : "")).join(" · ") + "."
          : " Os selos (envio, entrega, abertura) chegam ao atualizar as confirmações.")
          + (e.wesendEmailId ? " Laudo disponível." : "");
      pills.push(`<span class="cem-canal email${e.wesendErro ? " erro" : ""}" title="${this.esc(dica)}">E-mail · ${e.wesendErro ? "erro" : selos.length + (selos.length === 1 ? " selo" : " selos")}</span>`);
    }
    const w = e.whats;
    if (w && (w.status === "enviado" || w.status === "erro" || w.enviadoEm)) {
      const n = Number(w.selos) || 0;
      const erro = w.status === "erro";
      pills.push(`<span class="cem-canal whats${erro ? " erro" : ""}" title="${this.esc(erro ? "WhatsApp: " + (w.erro || "erro") : "WhatsApp (WeSend) com carimbo do tempo" + (w.telefone ? " · " + w.telefone : ""))}">WhatsApp · ${erro ? "erro" : n + (n === 1 ? " selo" : " selos")}</span>`);
    }
    if (e.teste) pills.push(`<span class="cem-canal teste" title="Teste do administrador: não conta como envio ao cliente nem como notificação.">Teste</span>`);
    return pills.length ? `<div class="cem-canais">${pills.join("")}</div>` : "";
  },

  // Situação de cada etapa do envio, já com o texto e a cor da etiqueta.
  etapasEnvio(e) {
    const envio = e.status === "enviado"
      ? { cls: "ok", txt: "Enviado " + this.dataHora(e.em) }
      : { cls: "erro", txt: "Erro no envio", dica: e.erro || "" };
    let entrega = { cls: "", txt: e.status === "enviado" ? "Aguardando" : "—" };
    if (e.naoEntregueEm) entrega = { cls: "erro", txt: "Não entregue " + this.dataHora(e.naoEntregueEm), dica: e.naoEntregueMotivo || "" };
    else if (e.entregaEm) entrega = e.entregaTipo === "retransmitido"
      ? { cls: "ok", txt: "Recebido pelo servidor " + this.dataHora(e.entregaEm), dica: "O servidor do cliente recebeu, mas não informa a entrega na caixa." }
      : { cls: "ok", txt: "Entregue " + this.dataHora(e.entregaEm) };
    let leitura = { cls: "", txt: e.status === "enviado" ? "Sem confirmação" : "—" };
    if (e.leituraConfirmadaEm) leitura = { cls: "ok", txt: "Confirmada " + this.dataHora(e.leituraConfirmadaEm) };
    else if (e.naoLidaEm) leitura = { cls: "erro", txt: "Excluído sem ler " + this.dataHora(e.naoLidaEm) };
    let abertura = { cls: "", txt: e.status === "enviado" ? (e.rastreio ? "Não aberto" : "Sem rastreio") : "—" };
    if (e.primeiraAbertura) abertura = { cls: "ok", txt: "Aberto " + (Number(e.aberturas) > 1 ? e.aberturas + "× · " : "") + this.dataHora(e.primeiraAbertura) };
    // Na tabela, cada etiqueta mostra o status numa linha e a data curta embaixo (txt completo fica no PDF e no resumo).
    const curta = (iso) => this.dataHoraCurta(iso);
    envio.rot = e.status === "enviado" ? "Enviado" : "Erro no envio";
    envio.qdo = e.status === "enviado" ? curta(e.em) : "";
    // Cliente respondeu: a Situação mostra a resposta (o texto aparece ao passar o mouse e no Ver e-mail).
    if (e.status === "enviado" && e.respostaEm) {
      Object.assign(envio, { cls: "ok resp", rot: "Respondeu", qdo: curta(e.respostaUltimaEm || e.respostaEm),
        txt: "Respondeu " + this.dataHora(e.respostaUltimaEm || e.respostaEm), dica: String(e.respostaTexto || "").slice(0, 300) });
    }
    if (e.naoEntregueEm) { entrega.rot = "Não entregue"; entrega.qdo = curta(e.naoEntregueEm); }
    else if (e.entregaEm) { entrega.rot = e.entregaTipo === "retransmitido" ? "No servidor" : "Entregue"; entrega.qdo = curta(e.entregaEm); }
    if (e.leituraConfirmadaEm) { leitura.rot = "Confirmada"; leitura.qdo = curta(e.leituraConfirmadaEm); }
    else if (e.naoLidaEm) { leitura.rot = "Excluído sem ler"; leitura.qdo = curta(e.naoLidaEm); }
    else if (e.primeiraAbertura) {
      // Sem recibo do Outlook (o cliente recusou ou o leitor não envia), mas a imagem do e-mail foi carregada: foi lido.
      leitura = { cls: "ok", txt: "Lido (abertura) " + this.dataHora(e.primeiraAbertura), rot: "Lido", qdo: curta(e.primeiraAbertura),
        dica: "Lido: o e-mail foi aberto (imagem de rastreio). O recibo de leitura do Outlook não veio: ele só chega quando o cliente aceita enviar." };
    }
    if (e.primeiraAbertura) { abertura.rot = "Aberto" + (Number(e.aberturas) > 1 ? " " + e.aberturas + "×" : ""); abertura.qdo = curta(e.primeiraAbertura); }
    // Teste só pelo WhatsApp: não houve e-mail; entrega e leitura são as do WhatsApp da WeSend.
    if (e.soWhats || e.canal === "wesend-whats") {
      const w = e.whats || {};
      envio.rot = w.status === "erro" ? "Erro no WhatsApp" : (e.status === "enviado" ? "WhatsApp" : envio.rot);
      if (w.status === "erro") { envio.cls = "erro"; envio.dica = w.erro || ""; }
      envio.txt = "Só WhatsApp (sem e-mail) " + this.dataHora(w.emitidoEm || e.em);
      Object.assign(entrega, w.entregueEm ? { cls: "ok", rot: "Entregue", qdo: curta(w.entregueEm), txt: "WhatsApp entregue " + this.dataHora(w.entregueEm) }
        : { cls: "", rot: "Aguardando", qdo: "", txt: "WhatsApp: aguardando a entrega (chega ao atualizar as confirmações)" });
      Object.assign(leitura, w.lidoEm ? { cls: "ok", rot: "Lido", qdo: curta(w.lidoEm), txt: "WhatsApp lido " + this.dataHora(w.lidoEm) }
        : { cls: "", rot: "Sem leitura", qdo: "", txt: "WhatsApp ainda não lido" });
      Object.assign(abertura, { cls: "", rot: "—", qdo: "", txt: "Sem e-mail" });
    }
    return { envio, entrega, leitura, abertura };
  },

  /** "26/11 08:27" (com o ano só quando não é o ano corrente). */
  dataHoraCurta(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    const opt = { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" };
    const ano = d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", year: "numeric" });
    if (ano !== String(new Date().getFullYear())) opt.year = "2-digit";
    return d.toLocaleString("pt-BR", opt).replace(",", "");
  },

  listaAcompanhamento() {
    const a = this.acomp();
    const termo = this.norm(a.busca);
    const digitos = String(a.busca || "").replace(/\D/g, "");
    return (a.lista || []).filter((e) => {
      if (a.template && e.templateId !== a.template) return false;
      if (termo) {
        const nome = this.norm(this.nomeClienteEnvio(e));
        const okTitulo = digitos && String(e.titulo || "").indexOf(digitos) >= 0;
        if (!okTitulo && nome.indexOf(termo) < 0) return false;
      }
      switch (a.situacao) {
        case "erro": return e.status !== "enviado";
        case "nao_entregue": return !!e.naoEntregueEm;
        case "lido": return !!(e.leituraConfirmadaEm || e.primeiraAbertura);
        case "aberto": return !!e.primeiraAbertura;
        case "resposta": return !!e.respostaEm;
        case "sem_abertura": return e.status === "enviado" && !e.primeiraAbertura && !e.leituraConfirmadaEm;
        case "wesend": return e.canal === "wesend" || e.canal === "wesend-whats" || !!(e.whats && (e.whats.enviadoEm || e.whats.emitidoEm));
        default: return true;
      }
    });
  },

  // Nome do cliente do envio: o gravado no envio ou, nos envios antigos (sem nome), o da carteira carregada.
  nomeClienteEnvio(e) {
    if (e && e.clienteNome) return String(e.clienteNome);
    const id = String((e && e.customerId) || "");
    if (!id) return "";
    if (!this._nomesClientes || this._nomesClientesBase !== window.rawClientList) {
      const m = {};
      (window.rawClientList || []).forEach((c) => { if (c && c.customerId && c.customerName && !m[c.customerId]) m[String(c.customerId)] = String(c.customerName).trim(); });
      this._nomesClientes = m;
      this._nomesClientesBase = window.rawClientList;
    }
    return this._nomesClientes[id] || "Cliente " + id;
  },

  norm(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  },

  acompanhamentoHtml() {
    const a = this.acomp();
    const lista = this.listaAcompanhamento();
    const etq = (x) => `<span class="cem-env cem-env2 ${x.cls}" title="${this.esc(x.txt + (x.dica ? " · " + x.dica : ""))}"><b>${this.esc(x.rot || x.txt)}</b>${x.qdo ? `<small>${this.esc(x.qdo)}</small>` : ""}</span>`;
    const nomeTemplate = (e) => e.templateNome || ((this.achar(e.templateId) || {}).nome) || e.templateId || "—";
    const opcoesTemplate = this.state.templates.map((t) => `<option value="${this.esc(t.id)}"${a.template === t.id ? " selected" : ""}>${this.esc(t.nome)}</option>`).join("");
    const sit = [["", "Todas as situações"], ["resposta", "Com resposta do cliente"], ["lido", "Lidos (recibo ou abertura)"], ["aberto", "Abertos"], ["sem_abertura", "Sem abertura nem leitura"], ["nao_entregue", "Não entregues"], ["erro", "Erro no envio"], ["wesend", "Enviados pela WeSend"]]
      .map(([v, r]) => `<option value="${v}"${a.situacao === v ? " selected" : ""}>${r}</option>`).join("");
    // 30/12/2026 (Israel: "mais organizado e entendível"): uma coluna por canal, cada uma com a situação mais avançada
    // em palavras e a data embaixo; sem "Sem confirmação"/"Sem rastreio" poluindo.
    const curta = (iso) => this.dataHoraCurta(iso);
    const cel = (cls, rot, qdo, dica, extra) => `<div class="cem-ac-cel"><span class="cem-ac-st is-${cls}" title="${this.esc(dica || rot)}">${this.esc(rot)}</span>${qdo || extra ? `<small>${this.esc([qdo, extra].filter(Boolean).join(" · "))}</small>` : ""}</div>`;
    const celEmail = (e) => {
      if (e.status !== "enviado") return cel("erro", "Erro no envio", "", e.erro || "", "");
      const st = this.situacaoEnvio(e);
      const cls = st.cls === "erro" ? "erro" : (st.txt === "Enviado" ? "neutro" : "ok");
      const rot = st.txt === "Lido" && e.primeiraAbertura && Number(e.aberturas) > 1 ? "Lido " + e.aberturas + "×" : st.txt;
      return cel(cls, rot, curta(st.qdo), st.dica || "", "");
    };
    const celWhats = (w) => {
      if (w.status === "erro" || w.erro) return cel("erro", "Erro", "", w.erro || "", "");
      if (w.lidoEm) return cel("ok", "Lido", curta(w.lidoEm), "", "");
      if (w.entregueEm) return cel("ok", "Entregue", curta(w.entregueEm), "", "");
      return cel("neutro", "Enviado", curta(w.enviadoEm || w.emitidoEm), "Aguardando a entrega (chega ao atualizar)", "");
    };
    const selosCel = (n, noSienge) => `<span class="cem-ac-selos${n ? " is-on" : ""}">${n ? n + (n === 1 ? " selo" : " selos") : "—"}</span>${noSienge ? `<small class="cem-ac-sienge" title="Arquivo dos selos gravado na unidade no Sienge">no Sienge</small>` : ""}`;
    const tag = (rot, cls) => `<span class="cem-ac-canal is-${cls}">${rot}</span>`;
    // 30/12/2026 (Israel): e-mail e WhatsApp em linhas separadas, cada uma com data, cliente e ações próprias
    // (conteúdo, laudo e carimbos são distintos).
    const ico = (titulo, onclick, icone, cor) => `<button type="button" class="tvig-ico" title="${titulo}" onclick="${onclick}"><i data-lucide="${icone}" style="width:15px;height:15px;${cor ? "color:" + cor + ";" : ""}"></i></button>`;
    // 30/12/2026 (Israel): só o ADMINISTRADOR PRINCIPAL exclui nesta tela.
    const lixo = (e) => (typeof window.crmAdminPrincipal === "function" && window.crmAdminPrincipal()) ? ico("Excluir este envio (ex.: teste) e a ocorrência automática gravada na ficha do cliente", `CentralEmailApp.excluirEnvio('${this.esc(e.id)}')`, "trash-2", "#b91c1c") : "";
    const linhas = lista.map((e) => {
      const de = e.caixa || (e.de === "padrao" ? "caixa padrão" : e.de) || "—";
      const soW = e.soWhats || e.canal === "wesend-whats";
      const w = e.whats && (e.whats.status === "enviado" || e.whats.status === "erro" || e.whats.enviadoEm || e.whats.emitidoEm) ? e.whats : null;
      const id = this.esc(e.id);
      const inicio = (quando) => `<td class="cem-data">${this.esc(this.dataHoraCurta(quando) || this.dataBr(e.dia) || "—")}</td>
        <td class="cem-ac-cli" title="${this.esc(this.nomeClienteEnvio(e) + " · " + nomeTemplate(e))}"><strong>${this.esc(this.nomeClienteEnvio(e))}</strong><small>Título ${this.esc(e.titulo || "—")} · ${this.esc(nomeTemplate(e))}${e.teste ? " · TESTE" : ""}</small></td>`;
      const out = [];
      if (!soW) {
        const selos = (Array.isArray(e.carimbos) ? e.carimbos : []).filter((x) => x && x.carimbo).length;
        out.push(`<tr class="cem-ac-tr">${inicio(e.em)}
        <td>${tag("E-mail", "email")}</td>
        <td class="cem-ac-cli" title="Para: ${this.esc(e.para || "—")} · De: ${this.esc(de)}"><span>${this.esc(e.para || "—")}</span><small>De: ${this.esc(de)}${e.canal === "wesend" ? " · WeSend" : ""}</small></td>
        <td>${celEmail(e)}</td>
        <td>${e.canal === "wesend" ? selosCel(selos, !!e.laudoSiengeEm) : `<span class="cem-ac-nada">—</span>`}</td>
        <td class="is-right cem-acoes">
          ${ico("Ver o e-mail enviado", `CentralEmailApp.verEnvio('${id}', 'email')`, "eye")}
          ${ico("Baixar PDF com o e-mail e as confirmações", `CentralEmailApp.pdfEnvio('${id}')`, "file-down")}
          ${this.botaoNexEnvio(e)}
          ${e.wesendEmailId ? ico("Baixar o laudo da WeSend do e-mail (carimbos do tempo)", `CentralEmailApp.baixarLaudo('${id}', this)`, "file-badge", "#1d4ed8") : ""}
          ${lixo(e)}
        </td></tr>`);
      }
      if (w) {
        const tel = String(w.telefone || "").replace(/^55(\d{2})(\d{5})(\d{4})$/, "($1) $2-$3");
        out.push(`<tr class="cem-ac-tr">${inicio(w.enviadoEm || w.emitidoEm || e.em)}
        <td>${tag("WhatsApp", "whats")}</td>
        <td class="cem-ac-cli"><span>${this.esc(tel || "—")}</span><small>WeSend</small></td>
        <td>${celWhats(w)}</td>
        <td>${selosCel(Number(w.selos) || 0, !!e.whatsSiengeEm)}</td>
        <td class="is-right cem-acoes">
          ${ico("Ver a mensagem de WhatsApp enviada", `CentralEmailApp.verEnvio('${id}', 'whats')`, "eye")}
          ${Number(w.selos) > 0 ? ico("Baixar os carimbos do WhatsApp (envio, entrega e leitura)", `CentralEmailApp.baixarCarimbosWhats('${id}', this)`, "message-circle", "#c2410c") : ""}
          ${soW ? lixo(e) : ""}
        </td></tr>`);
      }
      if (!out.length) out.push(`<tr class="cem-ac-tr">${inicio(e.em)}<td>${tag("E-mail", "email")}</td><td>—</td><td>${celEmail(e)}</td><td>—</td><td class="is-right cem-acoes">${lixo(e)}</td></tr>`);
      return out.join("");
    }).join("");
    const total = (a.lista || []).length;
    return `<div class="cem-ac-filtros">
        <label>De<input type="date" class="cem-campo" value="${this.esc(a.de)}" onchange="CentralEmailApp.filtroAcomp('de', this.value)"></label>
        <label>Até<input type="date" class="cem-campo" value="${this.esc(a.ate)}" onchange="CentralEmailApp.filtroAcomp('ate', this.value)"></label>
        <label class="cem-ac-busca">Título ou cliente<input type="search" id="cem-ac-busca" class="cem-campo" value="${this.esc(a.busca)}" oninput="CentralEmailApp.filtroAcomp('busca', this.value)"></label>
        <label>Template<select class="cem-campo" onchange="CentralEmailApp.filtroAcomp('template', this.value)"><option value="">Todos</option>${opcoesTemplate}</select></label>
        <label>Situação<select class="cem-campo" onchange="CentralEmailApp.filtroAcomp('situacao', this.value)">${sit}</select></label>
        <button type="button" class="btn btn-primary cc-atualizar cem-atualizar${a.atualizando ? " is-rodando" : ""}" onclick="CentralEmailApp.atualizarConfirmacoes(false)"${a.atualizando ? " disabled" : ""} title="${a.atualizando ? "Atualizando: lendo as confirmações e subindo os selos" : "Ler entregas, leituras e selos agora"}"><i data-lucide="refresh-cw"></i><span class="cem-atualizar-txt"><span${a.atualizando ? ' style="visibility:hidden"' : ""}>Atualizar confirmações</span><span class="cem-atualizar-alt"${a.atualizando ? "" : ' style="visibility:hidden"'}>Atualizando…</span></span></button>
        ${(() => {
          // 30/12/2026 (Israel): o que ficava na aba WeSend (laudos em lote, Excel, testar caixa) agora fica aqui.
          const ws = this.enviosWesend();
          const temLaudo = ws.some((e) => e.wesendEmailId || (e.whats && Number(e.whats.selos) > 0));
          return `<details class="cem-ws-mais"><summary class="btn btn-outline" title="Mais ações"><i data-lucide="more-horizontal"></i></summary><div class="cem-ws-menu">
            <button type="button" onclick="this.closest('details').open=false; CentralEmailApp.laudosEmLote(this)"${temLaudo ? "" : " disabled"}><i data-lucide="archive"></i> Baixar laudos da WeSend</button>
            <button type="button" onclick="this.closest('details').open=false; CentralEmailApp.exportarWesend()"${ws.length ? "" : " disabled"}><i data-lucide="file-spreadsheet"></i> Exportar Excel (WeSend)</button>
            ${this.souAdmin() ? `<button type="button" onclick="this.closest('details').open=false; CentralEmailApp.testarCaixa()" title="Confere se o Integra lê a Entrada, as pastas e os Itens Enviados da caixa recebimentos@"><i data-lucide="inbox"></i> Testar caixa</button>` : ""}
          </div></details>`;
        })()}
      </div>
      ${this.faixaSemRecebimento(a.lista || [])}
      <p class="cem-ac-info">${a.carregando ? "Carregando…" : `${lista.length} de ${total} envio(s) no período.`} <span title="Entrega e leitura chegam por e-mail na caixa de envio e dependem do servidor e do leitor do cliente; a abertura vem da imagem de rastreio e não aparece se o cliente bloquear imagens.">Como funciona?</span>${a.msg ? ` <strong>${this.esc(a.msg)}</strong>` : ""}</p>
      <div class="cc-scroll cem-ac-scroll"><table class="cc-table cem-tabela cem-tabela-ac">
        <colgroup><col style="width:100px"><col style="width:28%"><col style="width:96px"><col style="width:22%"><col style="width:150px"><col style="width:100px"><col style="width:${(this.souAdmin() ? 98 : 70) + (lista.some((e) => e.wesendEmailId) ? 26 : 0) + (lista.some((e) => e.canal === "wesend" && (e.nex || e.carta)) ? 26 : 0)}px"></colgroup>
        <thead><tr><th>Enviado em</th><th>Cliente e template</th><th>Canal</th><th>Para</th><th title="Situação mais avançada: Enviado, Entregue, Lido, Respondeu, Não entregue ou Erro">Situação</th><th title="Carimbos do tempo da WeSend. Com os selos, o arquivo sobe para a unidade no Sienge.">Selos</th><th class="is-right">Ações</th></tr></thead>
        <tbody>${linhas || `<tr><td colspan="7" style="text-align:center;padding:30px;white-space:normal;">${a.carregando ? "Carregando…" : "Nenhum e-mail encontrado com esses filtros."}</td></tr>`}</tbody>
      </table></div>`;
  },

  acharEnvio(id) {
    return ((this.acomp().lista) || []).find((e) => e.id === id) || (this._enviosOcc && this._enviosOcc[id]) || null;
  },

  /* ---------- Situação do e-mail na ocorrência (ficha do cliente) ----------
     A ocorrência gravada pelo envio automático mostra, em vez de Pendente/Cumprido/Quebrado, a situação do e-mail
     (Enviado, Entregue, Lido, Não entregue) e o botão "Ver e-mail". Os dados vêm de central_email_envios. */
  statusOcorrenciaHtml(envioId) {
    const id = String(envioId || "");
    clearTimeout(this._pintarOccTimer);
    this._pintarOccTimer = setTimeout(() => this.pintarStatusOcorrencias(), 30);
    return `<span class="cem-occ-status" data-envio-id="${this.esc(id)}"><span class="cem-occ-chip">Carregando…</span></span>`
      + `<button type="button" class="cem-occ-ver" onclick="event.stopPropagation(); CentralEmailApp.verEnvioPorId('${this.esc(id)}')"><i data-lucide="mail" style="width:12px;height:12px;"></i> Ver e-mail</button>`;
  },

  async buscarEnvio(id) {
    this._enviosOcc = this._enviosOcc || {};
    if (this._enviosOcc[id]) return this._enviosOcc[id];
    const naLista = ((this.acomp().lista) || []).find((e) => e.id === id);
    if (naLista) return naLista;
    if (!window.DadosNucleo) return null;
    try {
      const e = await window.DadosNucleo.tabela("central_email_envios").obter(id);
      if (e) { if (!e.id) e.id = id; this._enviosOcc[id] = e; }
      return e || null;
    } catch (err) {
      console.warn("[Central e-mail] envio da ocorrência", err);
      return null;
    }
  },

  /** Situação curta do e-mail para a ocorrência: a mais avançada que já chegou. */
  situacaoEnvio(e) {
    if (!e) return { cls: "", txt: "E-mail não encontrado", dica: "O registro deste envio foi excluído." };
    if (e.status !== "enviado") return { cls: "erro", txt: "Erro no envio", dica: e.erro || "" };
    if (e.naoEntregueEm) return { cls: "erro", txt: "Não entregue", qdo: e.naoEntregueEm, dica: e.naoEntregueMotivo || "" };
    if (e.respostaEm) return { cls: "ok", txt: "Respondeu", qdo: e.respostaUltimaEm || e.respostaEm, dica: "Resposta do cliente: " + String(e.respostaTexto || "").slice(0, 300) };
    if (e.leituraConfirmadaEm) return { cls: "ok", txt: "Lido", qdo: e.leituraConfirmadaEm, dica: "Recibo de leitura do Outlook." };
    if (e.primeiraAbertura) return { cls: "ok", txt: "Lido", qdo: e.primeiraAbertura, dica: "O cliente abriu o e-mail" + (Number(e.aberturas) > 1 ? " (" + e.aberturas + " vezes)" : "") + "." };
    if (e.naoLidaEm) return { cls: "erro", txt: "Excluído sem ler", qdo: e.naoLidaEm };
    if (e.entregaEm) return { cls: "ok", txt: e.entregaTipo === "retransmitido" ? "Entregue ao servidor" : "Entregue", qdo: e.entregaEm, dica: "Ainda sem abertura registrada." };
    return { cls: "", txt: "Enviado", qdo: e.em, dica: "Aguardando a confirmação de entrega." };
  },

  async pintarStatusOcorrencias() {
    const alvos = Array.from(document.querySelectorAll(".cem-occ-status[data-envio-id]"));
    for (const el of alvos) {
      const id = el.getAttribute("data-envio-id");
      const e = await this.buscarEnvio(id);
      const s = this.situacaoEnvio(e);
      const quando = s.qdo ? this.dataHoraCurta(s.qdo) : "";
      el.innerHTML = `<span class="cem-occ-chip ${s.cls}" title="${this.esc(s.txt + (quando ? " em " + this.dataHora(s.qdo) : "") + (s.dica ? " · " + s.dica : ""))}">${this.esc(s.txt)}${quando ? ` <small>${this.esc(quando)}</small>` : ""}</span>`;
      el.removeAttribute("data-envio-id");
      if (!e) { const b = el.nextElementSibling; if (b && b.classList.contains("cem-occ-ver")) b.remove(); }
    }
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  },

  async verEnvioPorId(id) {
    const e = await this.buscarEnvio(String(id || ""));
    if (!e) { const msg = "O registro deste e-mail não foi encontrado (pode ter sido excluído)."; return typeof window.mouraAlert === "function" ? window.mouraAlert(msg) : alert(msg); }
    this.verEnvio(e.id);
  },

  resumoEnvioHtml(e) {
    const s = this.etapasEnvio(e);
    const linha = (r, v) => `<tr><td style="padding:5px 8px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:700;width:34%;">${r}</td><td style="padding:5px 8px;border:1px solid #e2e8f0;">${v}</td></tr>`;
    return `<table style="border-collapse:collapse;width:100%;font-size:12px;margin-bottom:12px;">
      ${linha("Cliente", this.esc(this.nomeClienteEnvio(e)))}
      ${linha("Título", this.esc(e.titulo || "—"))}
      ${linha("Template", this.esc(e.templateNome || ((this.achar(e.templateId) || {}).nome) || e.templateId || "—"))}
      ${linha("De", this.esc(e.caixa || e.de || "—"))}
      ${linha("Para", this.esc(e.para || "—"))}
      ${e.cc ? linha("Cópia", this.esc(e.cc)) : ""}
      ${linha("Envio", this.esc(s.envio.txt) + (s.envio.dica ? " · " + this.esc(s.envio.dica) : ""))}
      ${linha("Entrega", this.esc(s.entrega.txt) + (s.entrega.dica ? " · " + this.esc(s.entrega.dica) : ""))}
      ${linha("Confirmação de leitura", this.esc(s.leitura.txt))}
      ${linha("Abertura (rastreio)", this.esc(s.abertura.txt) + (e.ultimaAbertura && Number(e.aberturas) > 1 ? " · última " + this.esc(this.dataHora(e.ultimaAbertura)) : ""))}
      ${linha("Extrato anexado", e.extrato ? "Sim" : "Não")}
      ${e.canal === "wesend" ? linha("Canal", "WeSend (carimbo do tempo no envio, na entrega e na abertura)" + (e.wesendErro ? " · <span style=\"color:#b91c1c;\">" + this.esc(e.wesendErro) + "</span>" : "")) : ""}
      ${e.nex ? linha("Notificação extrajudicial", "Anexada em PDF") : ""}
      ${e.respostaEm ? linha("Resposta do cliente", "<strong>" + this.esc(this.dataHora(e.respostaUltimaEm || e.respostaEm)) + "</strong>"
        + (Number(e.respostas) > 1 ? " · " + this.esc(e.respostas) + " respostas" : "") + (e.respostaDe ? " · de " + this.esc(e.respostaDe) : "")
        + "<br><span style=\"white-space:pre-wrap;\">" + this.esc(e.respostaTexto || "") + "</span>") : ""}
    </table>`;
  },

  // Laudo da WeSend (zip com os carimbos) do envio.
  /* ---------- Aba WeSend (05/12/2026): cota mensal, relatório de entrega com selos, Excel e laudos em lote ----------
     O relatório usa os envios do período do Acompanhamento com canal WeSend. A cota vem do servidor
     (lib/wesend-cota.js): cada envio conta 1 (com quantos CCs tiver); e-mail e WhatsApp têm cota própria. */
  async lerCota() {
    try {
      const r = await this.chamarApi({ wesendCota: "ler" });
      if (r.ok && r.body) this.state.cota = r.body;
    } catch (e) {}
    return this.state.cota || null;
  },

  cotaBarraHtml(compacta) {
    const c = this.state.cota;
    if (!c || !c.email) return "";
    const barra = (rot, x) => {
      if (!x) return "";
      const lim = Number(x.limiteMensal) || 0;
      const pct = lim > 0 ? Math.min(100, Math.round((Number(x.usados) || 0) * 100 / lim)) : 0;
      const cor = x.nivel === "esgotada" ? "#dc2626" : (x.nivel === "alerta" ? "#d97706" : "#15803d");
      return `<div class="cem-cota" title="${this.esc(rot)}: ${x.usados} de ${lim} neste mês (alerta em ${x.alertaPct}%)">
        <span class="cem-cota-rot">${this.esc(rot)}</span>
        <span class="cem-cota-trilho"><span style="width:${pct}%;background:${cor};"></span></span>
        <b style="color:${cor};">${x.usados} de ${lim}</b>${x.nivel === "esgotada" ? `<span class="cem-cota-aviso">esgotada: envios parados até a virada do mês</span>` : (x.nivel === "alerta" ? `<span class="cem-cota-aviso is-alerta">perto do limite</span>` : "")}
      </div>`;
    };
    return `<div class="cem-cotas${compacta ? " is-compacta" : ""}">${barra("WeSend e-mail", c.email)}${barra("WeSend WhatsApp", c.whatsapp)}</div>`;
  },

  /** 31/12/2026 (Israel): aba WeSend com um card por canal: anel do consumo, usados, restantes, ritmo e previsão do mês. */
  cotaCardsHtml() {
    const c = this.state.cota;
    if (!c || !c.email) return "";
    const J = window.CentralEmailJanela;
    const hoje = this.hojeIso();
    const [a, m] = hoje.split("-").map(Number);
    const fimMes = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
    const uteis = (de, ate) => { let n = 0; for (let d = de; d <= ate; d = J ? J.somarDias(d, 1) : ate + "x") { if (!J || J.diaUtil(d)) n++; if (!J) break; } return n; };
    const passados = Math.max(1, uteis(hoje.slice(0, 8) + "01", hoje));
    const faltam = Math.max(0, uteis(hoje, fimMes) - 1);
    const fmt = (n) => Number(n || 0).toLocaleString("pt-BR");
    const card = (rot, ic, x) => {
      if (!x) return "";
      const lim = Number(x.limiteMensal) || 0, us = Number(x.usados) || 0;
      const pct = lim > 0 ? Math.min(100, Math.round(us * 100 / lim)) : 0;
      const cor = x.nivel === "esgotada" ? "#dc2626" : (x.nivel === "alerta" ? "#f37021" : "#1b8253");
      const ritmo = us / passados;
      const prev = Math.round(us + ritmo * faltam);
      const r = 46, circ = 2 * Math.PI * r, off = circ * (1 - pct / 100);
      const chip = x.nivel === "esgotada" ? `<span class="cem-wsc-chip is-esg">Esgotada</span>` : (x.nivel === "alerta" ? `<span class="cem-wsc-chip is-ale">Perto do limite</span>` : `<span class="cem-wsc-chip">Dentro da cota</span>`);
      const prevTxt = lim > 0 ? (prev > lim ? `<b class="is-ruim">${fmt(prev)}</b> · passa do limite` : `<b>${fmt(prev)}</b> de ${fmt(lim)}`) : `<b>${fmt(prev)}</b>`;
      return `<div class="cem-wsc" title="${this.esc(rot)}: ${us} de ${lim} neste mês (alerta em ${x.alertaPct}%)">
        <div class="cem-wsc-h"><span class="cem-wsc-ic" style="background:${cor}1a;color:${cor};"><i data-lucide="${ic}"></i></span><b>${this.esc(rot)}</b>${chip}</div>
        <div class="cem-wsc-c">
          <svg class="cem-wsc-anel" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="${r}" fill="none" stroke="#e2e8f0" stroke-width="12"/>
            <circle cx="60" cy="60" r="${r}" fill="none" stroke="${cor}" stroke-width="12" stroke-linecap="round" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 60 60)"/>
            <text x="60" y="58" text-anchor="middle" class="cem-wsc-pct" fill="${cor}">${pct}%</text><text x="60" y="76" text-anchor="middle" class="cem-wsc-sub">da cota</text></svg>
          <div class="cem-wsc-nums">
            <div><span>Usados no mês</span><b>${fmt(us)}</b></div>
            <div><span>Restantes</span><b>${lim > 0 ? fmt(Math.max(0, lim - us)) : "sem limite"}</b></div>
            <div><span>Limite mensal</span><b>${lim > 0 ? fmt(lim) : "—"}</b></div>
          </div>
        </div>
        <div class="cem-wsc-f"><span><i data-lucide="activity"></i> ${ritmo.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} por dia útil</span><span><i data-lucide="calendar-range"></i> Previsão do mês: ${prevTxt}</span></div>
      </div>`;
    };
    return `<div class="cem-wsc-grade">${card("WeSend e-mail", "mail", c.email)}${card("WeSend WhatsApp", "message-circle", c.whatsapp)}</div>`;
  },

  enviosWesend() {
    const a = this.acomp();
    const q = this.norm(a.busca || "");
    return (a.lista || []).filter((e) => e && (e.canal === "wesend" || e.canal === "wesend-whats" || (e.whats && (e.whats.enviadoEm || e.whats.emitidoEm))))
      .filter((e) => !q || this.norm([e.clienteNome, e.titulo, e.templateNome, e.para].join(" ")).indexOf(q) >= 0);
  },

  /** Canais WeSend de um envio: { email, whats }. */
  canaisEnvio(e) {
    const w = e && e.whats;
    return {
      email: !!e && e.canal === "wesend",
      whats: !!e && (e.canal === "wesend-whats" || !!(w && (w.emitidoEm || w.enviadoEm || w.erro)))
    };
  },

  wesendHtml() {
    const c = this.state.cota || {};
    const admin = this.souAdmin();
    const cfg = admin && c.email ? (this.state.cotaCfgAberta ? `<div class="cem-cota-cfg">
        <div class="cem-ws-cfg-tit"><b>Cota da WeSend</b><button type="button" class="tvig-ico" title="Fechar" onclick="CentralEmailApp.state.cotaCfgAberta=false; CentralEmailApp.render()"><i data-lucide="x" style="width:15px;height:15px;"></i></button></div>
        <div class="cem2-grade cem2-g3">
          <label>Limite mensal do e-mail<input id="cem-cota-email" class="cem-campo" type="number" min="0" step="1" value="${Number(c.email.limiteMensal)}"></label>
          <label>Alerta do e-mail (%)<input id="cem-cota-email-pct" class="cem-campo" type="number" min="1" max="100" step="1" value="${Number(c.email.alertaPct)}"></label>
          <span></span>
          <label>Limite mensal do WhatsApp<input id="cem-cota-whats" class="cem-campo" type="number" min="0" step="1" value="${Number((c.whatsapp || {}).limiteMensal || 400)}"></label>
          <label>Alerta do WhatsApp (%)<input id="cem-cota-whats-pct" class="cem-campo" type="number" min="1" max="100" step="1" value="${Number((c.whatsapp || {}).alertaPct || 80)}"></label>
          <span></span>
          <label class="cem2-span">E-mails que recebem o aviso (alerta e cota esgotada)<input id="cem-cota-avisos" class="cem-campo" placeholder="Separe por vírgula" value="${this.esc((c.emailsAlerta || []).join(", "))}"></label>
        </div>
        <p class="cem2-nota">Cada envio conta 1, com quantos destinatários e CCs tiver. Ao chegar no limite, os envios pela WeSend param até a virada do mês ou até o limite subir. Limite 0 = sem limite.</p>
        <button type="button" class="btn btn-primary" onclick="CentralEmailApp.gravarCota()">Salvar cota</button>
      </div>` : "") : "";
    // 30/12/2026 (Israel): a aba WeSend fica só com o consumo do mês; os envios, laudos, Excel e Testar caixa
    // estão no Acompanhamento (a tabela daqui repetia a de lá).
    return `<div class="cem-wesend-topo cem-ws-topo">
        <div class="cem-ws-cota">${this.cotaCardsHtml() || `<p class="cem-vazio">Lendo a cota da WeSend…</p>`}</div>
        ${admin && c.email ? `<button type="button" class="tvig-ico" title="Configurar a cota (administrador)" onclick="CentralEmailApp.state.cotaCfgAberta=!CentralEmailApp.state.cotaCfgAberta; CentralEmailApp.render()"><i data-lucide="settings" style="width:16px;height:16px;"></i></button>` : ""}
      </div>
      ${cfg}
      <p class="cem2-nota">Os envios, os selos, os laudos e o Excel da WeSend ficam em <a href="#" onclick="event.preventDefault(); CentralEmailApp.setAba('acompanhamento')">Acompanhamento</a>.</p>`;
  },

  async gravarCota() {
    if (!this.souAdmin()) return;
    const n = (id) => Math.round(Number((document.getElementById(id) || {}).value));
    const corpo = {
      wesendCota: "gravar",
      email: { limiteMensal: n("cem-cota-email"), alertaPct: n("cem-cota-email-pct") },
      whatsapp: { limiteMensal: n("cem-cota-whats"), alertaPct: n("cem-cota-whats-pct") },
      emailsAlerta: this.listaEmails((document.getElementById("cem-cota-avisos") || {}).value)
    };
    const avisar = (msg) => (typeof window.mouraAlert === "function" ? window.mouraAlert(msg) : alert(msg));
    const r = await this.chamarApi(corpo);
    if (!r.ok) return avisar("Não foi possível salvar a cota: " + ((r.body && r.body.error) || ("HTTP " + r.status)));
    this.state.cota = r.body;
    if (typeof window.showToast === "function") window.showToast("Cota da WeSend salva.", "success");
    this.render();
  },

  exportarWesend() {
    const avisar = (msg) => (typeof window.mouraAlert === "function" ? window.mouraAlert(msg) : alert(msg));
    if (typeof XLSX === "undefined") return avisar("A biblioteca do Excel não carregou. Atualize a página.");
    const dt = (v) => (v ? this.dataHora(v) : "");
    const aoa = [["Cliente", "Título", "Canal", "Template", "Para", "Enviado", "Entregue", "Aberto", "Devolução", "Motivo", "Selos", "Id WeSend", "WhatsApp enviado", "WhatsApp entregue", "WhatsApp lido", "WhatsApp erro"]];
    this.enviosWesend().forEach((e) => {
      const w = e.whats || {};
      const k = this.canaisEnvio(e);
      aoa.push([e.clienteNome || "", e.titulo || "", [k.email ? "E-mail" : "", k.whats ? "WhatsApp" : "", e.teste ? "Teste" : ""].filter(Boolean).join(" + "), e.templateNome || "", e.para || "", dt(e.em), dt(e.entregaEm), dt(e.primeiraAbertura), dt(e.naoEntregueEm),
        e.naoEntregueMotivo || e.wesendErro || "", (Array.isArray(e.carimbos) ? e.carimbos : []).filter((x) => x && x.carimbo).length, e.wesendEmailId || "",
        dt(w.enviadoEm), dt(w.entregueEm), dt(w.lidoEm), w.erro || ""]);
    });
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Envios WeSend");
    const a = this.acomp();
    XLSX.writeFile(wb, "envios-wesend-" + a.de + "-a-" + a.ate + ".xlsx");
  },

  // Carimbos do WhatsApp de um envio (um zip por selo), juntos num zip.
  async baixarCarimbosWhats(id, btn) {
    const avisar = (msg) => (typeof window.mouraAlert === "function" ? window.mouraAlert(msg) : alert(msg));
    if (typeof JSZip === "undefined") return avisar("A biblioteca de zip não carregou. Atualize a página.");
    if (btn) btn.disabled = true;
    try {
      const r = await this.chamarApi({ carimbosWhats: String(id) });
      if (!r.ok) throw new Error((r.body && r.body.error) || ("HTTP " + r.status));
      const zip = new JSZip();
      (r.body.arquivos || []).forEach((f) => zip.file(f.nome, f.base64, { base64: true }));
      const url = URL.createObjectURL(await zip.generateAsync({ type: "blob" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "carimbos-whatsapp-" + id + ".zip";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e) {
      avisar("Não foi possível baixar os carimbos do WhatsApp: " + ((e && e.message) || e));
    } finally {
      if (btn) btn.disabled = false;
    }
  },

  // Baixa os laudos um por um (a WeSend limita as consultas) e junta num zip só.
  async laudosEmLote(btn) {
    const avisar = (msg) => (typeof window.mouraAlert === "function" ? window.mouraAlert(msg) : alert(msg));
    if (typeof JSZip === "undefined") return avisar("A biblioteca de zip não carregou. Atualize a página.");
    const lista = this.enviosWesend().filter((e) => e.wesendEmailId || (e.whats && Number(e.whats.selos) > 0));
    if (!lista.length) return;
    const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm("Baixar os laudos de " + lista.length + " envio(s)? Pode levar alguns minutos.") : confirm("Baixar " + lista.length + " laudos?");
    if (!ok) return;
    const zip = new JSZip();
    const falhas = [];
    const antes = btn ? btn.innerHTML : "";
    try {
      for (let i = 0; i < lista.length; i++) {
        const e = lista[i];
        if (btn) { btn.disabled = true; btn.textContent = "Laudo " + (i + 1) + " de " + lista.length + "…"; }
        const nome = (String(e.titulo || "") + " " + String(e.clienteNome || "")).trim().replace(/[\\/:*?"<>|]+/g, "").slice(0, 80) || e.id;
        try {
          if (e.wesendEmailId) {
            const r = await this.chamarApi({ laudo: String(e.id) });
            if (!r.ok || !r.body || !r.body.base64) throw new Error((r.body && r.body.error) || ("HTTP " + r.status));
            zip.file(nome + " - " + (r.body.nome || "laudo.zip"), r.body.base64, { base64: true });
          }
          if (e.whats && Number(e.whats.selos) > 0) {
            const rw = await this.chamarApi({ carimbosWhats: String(e.id) });
            if (rw.ok && rw.body) (rw.body.arquivos || []).forEach((f) => zip.file(nome + " - WhatsApp/" + f.nome, f.base64, { base64: true }));
          }
        } catch (er) {
          falhas.push((e.titulo || e.id) + ": " + ((er && er.message) || er));
        }
      }
      const blob = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "laudos-wesend-" + this.hojeIso() + ".zip";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      if (falhas.length) avisar(falhas.length + " laudo(s) não vieram:\n" + falhas.slice(0, 5).join("\n"));
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = antes; if (window.lucide && lucide.createIcons) lucide.createIcons(); }
    }
  },

  /* NEX que foi anexa no e-mail da WeSend: o PDF guardado no envio; nos envios antigos (antes de guardar),
     refaz o PDF com o HTML gravado no histórico da NEX do cliente (registro ligado a este envio). */
  async baixarNexEnvio(id, btn) {
    const avisar = (msg) => (typeof window.mouraAlert === "function" ? window.mouraAlert(msg) : alert(msg));
    const antes = btn ? btn.innerHTML : "";
    if (btn) { btn.disabled = true; btn.textContent = "…"; }
    const abrir = (blob, nome) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = nome;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    };
    try {
      const e = this.acharEnvio(id) || {};
      const nome = "Notificação extrajudicial " + (e.titulo || "") + ".pdf";
      const r = await this.chamarApi({ nexEnvio: String(id) });
      if (r.ok && r.body && r.body.base64) {
        const bin = atob(r.body.base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return abrir(new Blob([bytes], { type: "application/pdf" }), r.body.nome || nome);
      }
      if (typeof window.loadNexHistory !== "function" || typeof window.nexHtmlToPdfFile !== "function") {
        throw new Error("abra a Central de Notificações uma vez e tente de novo");
      }
      const hist = (await window.loadNexHistory(String(e.customerId || ""), String(e.titulo || ""))) || [];
      const rec = hist.find((x) => x && String(x.centralEmailEnvioId || "") === String(id) && x.html);
      if (!rec) throw new Error("a NEX deste envio não está no histórico do cliente");
      abrir(await window.nexHtmlToPdfFile(rec.html, nome), nome);
    } catch (err) {
      avisar("Não foi possível baixar a notificação extrajudicial: " + ((err && err.message) || err));
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = antes; if (window.lucide && lucide.createIcons) lucide.createIcons(); }
    }
  },

  botaoNexEnvio(e) {
    return e && e.canal === "wesend" && (e.nex || e.carta)
      ? `<button type="button" class="tvig-ico" title="${e.carta ? "Baixar a carta de suspensão (anexo do e-mail)" : "Baixar a notificação extrajudicial (anexo do e-mail)"}" onclick="CentralEmailApp.baixarNexEnvio('${this.esc(e.id)}', this)"><i data-lucide="paperclip" style="width:15px;height:15px;color:#c2410c;"></i></button>`
      : "";
  },

  async baixarLaudo(id, btn) {
    const avisar = (msg) => (typeof window.mouraAlert === "function" ? window.mouraAlert(msg) : alert(msg));
    const antes = btn ? btn.innerHTML : "";
    if (btn) { btn.disabled = true; btn.textContent = "Baixando…"; }
    try {
      const r = await this.chamarApi({ laudo: String(id) });
      if (!r.ok || !r.body || !r.body.base64) throw new Error((r.body && r.body.error) || ("HTTP " + r.status));
      const bin = atob(r.body.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: r.body.tipo || "application/zip" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = r.body.nome || "laudo-wesend.zip";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e) {
      avisar("Não foi possível baixar o laudo: " + ((e && e.message) || e));
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = antes; if (window.lucide && lucide.createIcons) lucide.createIcons(); }
    }
  },

  // Prévia: abre a NEX que seria anexada para o cliente escolhido.
  async verNexPrevia() {
    const dp = this.dadosPrevia();
    const c = dp && dp.cliente;
    const avisar = (msg) => (typeof window.mouraAlert === "function" ? window.mouraAlert(msg) : alert(msg));
    if (!c || typeof window.generateSingleNEXHtml !== "function") return avisar("Escolha um cliente da prévia para ver a NEX.");
    try {
      const html = await window.generateSingleNEXHtml(String(c.customerId), String(c.saleId), "nex");
      const w = window.open("", "_blank");
      if (!w) return avisar("O navegador bloqueou a janela da NEX.");
      w.document.write("<!DOCTYPE html><html><head><meta charset=\"utf-8\"><title>NEX " + this.esc(c.saleId) + "</title></head><body style=\"max-width:794px;margin:20px auto;padding:40px 48px;font-family:Arial,sans-serif;\">" + html + "</body></html>");
      w.document.close();
    } catch (e) {
      avisar("Não foi possível gerar a NEX: " + ((e && e.message) || e));
    }
  },

  // 30/12/2026: canal "email" ou "whats" mostra só aquele canal (cada um tem sua linha no Acompanhamento).
  verEnvio(id, canal) {
    const e = this.acharEnvio(id);
    if (!e) return;
    this.fecharModal();
    const soWhats = !!(e.soWhats || e.canal === "wesend-whats") || canal === "whats";
    const temWhats = canal !== "email" && !!(e.whats && (e.whats.status === "enviado" || e.whats.status === "erro" || e.whats.enviadoEm));
    const titulo = soWhats ? "WhatsApp enviado" : (temWhats ? "E-mail e WhatsApp enviados" : "E-mail enviado");
    const pop = document.createElement("div");
    pop.id = "cem-modal";
    pop.className = "cem-modal";
    pop.innerHTML = `<div class="cem-card" role="dialog" aria-labelledby="cem-titulo">
      <div class="cem-head"><h3 id="cem-titulo">${titulo}</h3>
        <div style="display:flex;gap:8px;">${e.canal === "wesend" && !soWhats ? `<button type="button" class="btn btn-outline" title="Laudo da WeSend com os carimbos do tempo (envio, entrega e abertura)" onclick="CentralEmailApp.baixarLaudo('${this.esc(e.id)}', this)"><i data-lucide="stamp"></i> Laudo WeSend</button>` : ""}${soWhats ? "" : `<button type="button" class="btn btn-excel" onclick="CentralEmailApp.pdfEnvio('${this.esc(e.id)}')"><i data-lucide="file-down"></i> PDF</button>`}
        <button type="button" class="btn btn-fechar" onclick="CentralEmailApp.fecharModal()">Fechar</button></div></div>
      <div class="cem-body">${this.resumoEnvioHtml(e)}
        ${temWhats ? `<div class="cem-previa"><p style="margin:0 0 8px;"><strong>WhatsApp</strong> · ${this.esc(e.whats.telefone || "—")}${e.whats.status === "erro" ? ` · <span style="color:#b91c1c;">${this.esc(e.whats.erro || "erro")}</span>` : ""}</p>
          <div class="cem-whats-tela"><div class="cem-whats-balao" id="cem-whats-msg">Carregando a mensagem…</div>
          ${e.whats.anexo || e.nomeNex ? `<div class="cem-whats-balao cem-whats-anexo">📄 ${this.esc(e.whats.anexo || e.nomeNex)}</div>` : ""}</div></div>` : ""}
        ${soWhats ? "" : `<div class="cem-previa"><p style="margin:0 0 8px;"><strong>E-mail</strong> · <strong>Assunto:</strong> ${this.esc(e.assunto || "—")}</p>
        <div id="cem-envio-corpo"></div></div>`}
      </div></div>`;
    document.body.appendChild(pop);
    const corpo = pop.querySelector("#cem-envio-corpo");
    if (corpo) {
      if (e.html) corpo.innerHTML = this.htmlSeguro(e.html);
      else corpo.textContent = "O texto deste e-mail não foi guardado (envios anteriores a 25/11/2026).";
    }
    if (temWhats) this.pintarMensagemWhats(e, pop.querySelector("#cem-whats-msg"));
    if (window.lucide) window.lucide.createIcons({ root: pop });
  },

  // Texto do WhatsApp: o guardado no envio; nos envios antigos, o layout do template da WeSend.
  async pintarMensagemWhats(e, box) {
    if (!box) return;
    const w = e.whats || {};
    if (w.mensagem) { box.textContent = w.mensagem; return; }
    try {
      if (!this.whatsEd.templates) {
        const r = await this.chamarApi({ wesendWhats: "templates" });
        if (!r.ok) throw new Error((r.body && r.body.error) || ("HTTP " + r.status));
        this.whatsEd.templates = (r.body && r.body.templates) || [];
      }
      const t = (this.whatsEd.templates || []).find((x) => String(x.templateId) === String(w.templateId));
      if (!t || !t.layout) { box.textContent = "A mensagem deste WhatsApp não foi guardada (template " + (w.templateId || "—") + ")."; return; }
      let txt = String(t.layout);
      const vars = w.variaveis || {};
      Object.keys(vars).forEach((cod) => {
        const esc = cod.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        txt = txt.replace(new RegExp("\\{\\{\\s*" + esc + "\\s*\\}\\}|\\{" + esc + "\\}|\\[" + esc + "\\]|#" + esc + "#", "g"), () => String(vars[cod] == null ? "" : vars[cod]));
      });
      box.textContent = txt;
      if (!Object.keys(vars).length) box.insertAdjacentHTML("afterend", `<p class="cem2-nota" style="margin:6px 0 0;">Envio anterior a 08/12/2026: mostra o modelo do template, sem os dados do cliente.</p>`);
    } catch (err) {
      box.textContent = "Não consegui ler o template do WhatsApp na WeSend: " + ((err && err.message) || err);
    }
  },

  // O HTML guardado é o montado pelo servidor (texto escapado + quadro de parcelas). Por segurança, tira script,
  // eventos e links javascript antes de mostrar.
  htmlSeguro(html) {
    const tpl = document.createElement("template");
    tpl.innerHTML = String(html || "");
    tpl.content.querySelectorAll("script,iframe,object,embed,link,meta,style").forEach((n) => n.remove());
    tpl.content.querySelectorAll("*").forEach((n) => {
      Array.from(n.attributes).forEach((at) => {
        if (/^on/i.test(at.name) || /^\s*javascript:/i.test(at.value)) n.removeAttribute(at.name);
      });
    });
    const div = document.createElement("div");
    div.appendChild(tpl.content.cloneNode(true));
    return div.innerHTML;
  },

  async pdfEnvio(id) {
    const e = this.acharEnvio(id);
    if (!e) return;
    if (!window.jspdf || typeof window.html2canvas !== "function") { this.aviso("O gerador de PDF ainda não carregou. Tente de novo em instantes."); return; }
    const box = document.createElement("div");
    box.style.cssText = "position:fixed;left:-10000px;top:0;width:794px;background:#fff;padding:32px;font-family:Arial,Helvetica,sans-serif;color:#1f2937;";
    box.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #105436;padding-bottom:10px;margin-bottom:14px;">
        <div><div style="font-size:18px;font-weight:800;color:#105436;">Comprovante de envio de e-mail</div>
        <div style="font-size:11px;color:#64748b;">Central de e-mail do IntegrA · gerado em ${this.esc(this.dataHora(new Date().toISOString()))}</div></div>
        <div style="font-size:12px;font-weight:800;color:#105436;">Moura Leite</div></div>
      ${this.resumoEnvioHtml(e)}
      <div style="font-size:12px;margin:6px 0 8px;"><strong>Assunto:</strong> ${this.esc(e.assunto || "—")}</div>
      <div id="cem-pdf-corpo" style="border:1px solid #e2e8f0;border-radius:6px;padding:14px;"></div>
      <p style="font-size:10px;color:#64748b;margin-top:12px;">Entrega e leitura: confirmações enviadas pelo servidor e pelo leitor de e-mail do destinatário, quando ele as gera. Abertura: registrada quando o leitor do destinatário carregou a imagem de rastreio do e-mail.</p>`;
    const corpo = box.querySelector("#cem-pdf-corpo");
    if (e.html) corpo.innerHTML = this.htmlSeguro(e.html);
    else corpo.textContent = "O texto deste e-mail não foi guardado (envios anteriores a 25/11/2026).";
    document.body.appendChild(box);
    try {
      const canvas = await window.html2canvas(box, { scale: 2, useCORS: true, backgroundColor: "#ffffff", logging: false, imageTimeout: 4000 });
      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF("p", "mm", "a4");
      const larg = pdf.internal.pageSize.getWidth();
      const alt = pdf.internal.pageSize.getHeight();
      const pxPorPagina = Math.floor(canvas.width * (alt / larg));
      for (let y = 0, pagina = 0; y < canvas.height; y += pxPorPagina, pagina++) {
        const fatia = document.createElement("canvas");
        fatia.width = canvas.width;
        fatia.height = Math.min(pxPorPagina, canvas.height - y);
        fatia.getContext("2d").drawImage(canvas, 0, y, canvas.width, fatia.height, 0, 0, canvas.width, fatia.height);
        if (pagina) pdf.addPage("a4", "p");
        pdf.addImage(fatia.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, larg, fatia.height * (larg / canvas.width));
      }
      pdf.save("E-mail " + String(e.titulo || "") + " " + String(e.dia || "") + ".pdf");
    } catch (err) {
      console.error("[Central e-mail] PDF", err);
      this.aviso("Não foi possível gerar o PDF.");
    } finally {
      box.remove();
    }
  },

  situacao(t) {
    if (!t || t.status !== "aprovado") return "Pendente";
    return t.ativo ? "Ligada" : "Desligada";
  },

  tabelaHtml() {
    const pode = this.podeEditar();
    const admin = this.souAdmin();
    // Dois passos, em colunas separadas: 1) Aprovação do texto; 2) Régua (o interruptor só libera depois de aprovado).
    const aprovacao = (t) => {
      if (t.status === "aprovado") {
        const quando = t.aprovadoEm ? new Date(t.aprovadoEm).toLocaleDateString("pt-BR") : "";
        return `<span class="cem-sit is-on" title="${quando ? "Aprovado em " + this.esc(quando) : "Aprovado"}">✓ Aprovado</span>`;
      }
      return admin
        ? `<button type="button" class="cem-aprovar" onclick="CentralEmailApp.abrirAprovacao('${this.esc(t.id)}')"><i data-lucide="check" style="width:14px;height:14px;"></i> Aprovar</button>`
        : `<span class="cem-sit is-pendente">Aguardando aprovação</span>`;
    };
    const regua = (t) => {
      if (t.status !== "aprovado") {
        return `<span class="cem-switch is-travado" title="Aprove o template primeiro. Depois o interruptor libera para ligar a régua.">
          <span class="cem-switch-trilho"><span class="cem-switch-bola"></span></span><span class="cem-switch-txt">Aprove primeiro</span></span>`;
      }
      if (!admin) return `<span class="cem-sit ${t.ativo ? "is-on" : "is-off"}">${t.ativo ? "Ligada" : "Desligada"}</span>`;
      return `<button type="button" role="switch" aria-checked="${t.ativo ? "true" : "false"}" class="cem-switch${t.ativo ? " is-on" : ""}"
        title="${t.ativo ? "Clique para desligar a régua" : "Clique para ligar a régua"}" onclick="CentralEmailApp.alternarAtivo('${this.esc(t.id)}')">
        <span class="cem-switch-trilho"><span class="cem-switch-bola"></span></span><span class="cem-switch-txt">${t.ativo ? "Ligada" : "Desligada"}</span></button>`;
    };
    // 03/12/2026: tag e dias numa coluna "Quando envia"; destinatários com rótulos alinhados (Para / Cópia / De).
    const dest = (rot, valor) => `<div class="cem-dest"><span>${rot}</span><b title="${this.esc(valor)}">${this.esc(valor)}</b></div>`;
    const linhas = this.state.templates.map((t) => `<tr class="${t.status === "aprovado" && !t.ativo ? "cem-desligada" : ""}">
      <td title="${this.esc(t.nome)}" class="cem-quebra"><strong class="cem-nome">${this.esc(t.nome)}</strong>${t.criadoPorNome ? `<small class="cem-cc cem-criado">Criado por ${this.esc(t.criadoPorNome)}</small>` : ""}${t.alteradoEm ? `<small class="cem-cc cem-criado">Alterado por ${this.esc(t.alteradoPorNome || t.alteradoPorEmail || "—")} em ${this.esc(new Date(t.alteradoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }))}</small>` : ""}</td>
      <td class="cem-quebra">${this.quandoHtml(t)}${Number(t.diasPagamento) > 0 && this.ehTagComPagto(t.tag) ? `<div class="cem-tag">${Number(t.diasPagamento)} ${Number(t.diasPagamento) === 1 ? "dia" : "dias"} após o último pagamento</div>` : ""}${t.wesend ? `<span class="cem-chip-wesend" title="Sai pela WeSend com carimbo do tempo">WeSend</span>` : ""}${t.anexarNex ? `<span class="cem-chip-wesend nex" title="Leva a notificação extrajudicial em PDF">NEX anexa</span>` : ""}${t.wesendWhats ? `<span class="cem-chip-wesend nex" title="NEX também por WhatsApp (WeSend): ${this.esc(t.wesendWhatsTemplateNome || "")}">WhatsApp</span>` : ""}${t.dommus ? `<span class="cem-chip-wesend nex" title="WhatsApp oficial (Conecta Dommus): ${this.esc(t.dommusTemplateNome || "")}">WhatsApp Dommus</span>` : ""}${this.temBoleto(t) ? `<span class="cem-chip-wesend" title="${t.gerarBoleto ? "Gera o boleto da parcela mais antiga em " + this.boletoDiasDe(t) + " dia(s) útil(eis)" : "Anexa o boleto válido"}">Boleto</span>` : ""}</td>
      <td class="cem-para">${dest("Para", t.destino === "fixo" ? (t.para || "—") : "E-mails do contrato")}${t.cc ? dest("Cópia", t.cc) : ""}${dest("De", this.rotuloCaixa(t.remetente))}</td>
      <td class="is-center cem-regua">${aprovacao(t)}</td>
      <td class="is-center cem-regua">${regua(t)}</td>
      <td class="is-center cem-acoes">
        <button type="button" class="tvig-ico" title="Ver" onclick="CentralEmailApp.verTemplate('${this.esc(t.id)}')"><i data-lucide="eye" style="width:15px;height:15px;"></i></button>
        ${this.souAdmin() && t.status === "aprovado" && !this.ehSuspensao(t) && !this.ehCec(t) ? `<button type="button" class="tvig-ico" title="${this.gatilhoDe(t) === "manual" ? "Disparar agora para o público do template" : "Forçar envio agora: manda para os clientes da tag com " + this.esc(t.diasVencido) + " dias ou mais de atraso que ainda não receberam este e-mail"}" onclick="CentralEmailApp.forcarEnvio('${this.esc(t.id)}')"><i data-lucide="send" style="width:15px;height:15px;"></i></button>` : ""}
        ${pode ? `<button type="button" class="tvig-ico" title="Editar" onclick="CentralEmailApp.editar('${this.esc(t.id)}')"><i data-lucide="pencil" style="width:15px;height:15px;"></i></button>
        <button type="button" class="tvig-ico is-danger" title="Excluir" onclick="CentralEmailApp.excluir('${this.esc(t.id)}')"><i data-lucide="trash-2" style="width:15px;height:15px;"></i></button>` : ""}
      </td>
    </tr>`).join("");
    return `<div class="cc-scroll"><table class="cc-table is-confortavel cem-tabela">
      <colgroup><col style="width:24%"><col style="width:22%"><col><col style="width:140px"><col style="width:150px"><col style="width:112px"></colgroup>
      <thead><tr><th>Template</th><th>Quando envia</th><th>Destinatários</th><th class="is-center">1. Aprovação</th><th class="is-center">2. Régua</th><th class="is-center">Ações</th></tr></thead>
      <tbody>${linhas || `<tr><td colspan="6" style="text-align:center;padding:30px;">Nenhum template. Crie o texto, escolha a tag e quantos dias depois do vencimento.</td></tr>`}</tbody>
    </table></div>`;
  },

  // Coluna "Quando envia": gatilho (dias ou manual), público e frequência.
  quandoHtml(t) {
    const pub = this.publicoDe(t);
    if (this.ehSuspensao(t)) {
      return `<div class="cem-quando"><span class="cem-dias">CEC suspensiva</span><span class="cem-quando-txt">ao efetivar a suspensão</span></div><div class="cem-tag">Cláusula suspensiva · carta anexa · WeSend</div>`;
    }
    if (this.ehCec(t)) {
      return `<div class="cem-quando"><span class="cem-dias">CEC NEX</span><span class="cem-quando-txt">ao gerar a CEC</span></div><div class="cem-tag">NEX cumprida · CEC anexa · WeSend${t.wesendWhats ? " + WhatsApp" : ""}</div>`;
    }
    if (this.ehEvento(t)) {
      const d = this.diasEventoDe(t);
      return `<div class="cem-quando"><span class="cem-dias">${this.esc(this.rotuloEvento(t.gatilho))}</span><span class="cem-quando-txt">${d ? d + " dia(s) depois" : "no dia do evento"}</span></div><div class="cem-tag" title="${this.esc(this.resumoPublico(t))}">${this.esc(this.resumoPublico(t))}</div><div class="cem-tag">Uma vez por contrato</div>`;
    }
    const manual = this.gatilhoDe(t) === "manual";
    const freq = this.frequenciaDe(t) === "unico" ? "Disparo único" : (this.intervaloDe(t) > 1 ? "Recorrente, a cada " + this.intervaloDe(t) + " dias" : "Recorrente");
    const topo = manual
      ? `<div class="cem-quando"><span class="cem-dias">Manual</span><span class="cem-quando-txt">${pub.situacao === "inadimplentes" && Number(t.diasVencido) > 0 ? "a partir de " + this.esc(t.diasVencido) + " dias" : "Disparar agora"}</span></div>`
      : `<div class="cem-quando"><span class="cem-dias">${this.esc(t.diasVencido)} ${Number(t.diasVencido) === 1 ? "dia" : "dias"}</span><span class="cem-quando-txt">após vencer</span></div>`;
    const tag = pub.situacao === "inadimplentes"
      ? `<div class="cem-tag" title="${this.esc(this.rotuloTag(t.tag))}">${this.esc(this.rotuloTag(t.tag))}${t.tag === "todas" && pub.tagsExcluidas.length ? " (" + pub.tagsExcluidas.length + " fora)" : ""}</div>` : "";
    return topo + tag + `<div class="cem-tag" title="${this.esc(this.resumoPublico(t))}">${this.esc(this.resumoPublico(t))}</div><div class="cem-tag">${this.esc(freq)}</div>`;
  },

  filaHtml() {
    // Só a régua do dia (gatilho por dias). Templates de disparo manual ficam fora da fila.
    const ativos = this.state.templates.filter((t) => t.ativo && this.gatilhoDe(t) === "dias_vencido");
    if (!ativos.length) return `<p class="cem-vazio">Nenhuma régua ligada. O administrador liga a régua ao aprovar o template.</p>`;
    if (!(window.rawClientList || []).length) {
      // 31/12/2026 (Israel): busca sozinha a fila pronta do dia (a mesma da Fila de Cobrança), sem precisar abrir outra tela.
      if (!this._buscandoFila && Date.now() - (this._filaTentativa || 0) > 60000) {
        this._buscandoFila = true;
        this._filaTentativa = Date.now();
        this.garantirFila().finally(() => {
          this._buscandoFila = false;
          if (this.state.aba === "fila" && document.getElementById("central-email-root")) this.render();
          if ((window.rawClientList || []).length) this.dispararDoDia().catch(() => {});
        });
      }
      return this._buscandoFila
        ? `<p class="cem-vazio">Buscando a fila de cobrança de hoje…</p>`
        : `<p class="cem-vazio">A fila de cobrança de hoje ainda não está pronta. A central busca de novo sozinha a cada minuto.</p>`;
    }
    return ativos.map((t) => {
      const todos = this.clientesDoTemplate(t);
      // Quem já recebeu hoje sai da fila (fica só no Acompanhamento); o índice original segue para o "Ver e-mail".
      const gente = todos.map((c, i) => ({ c, i })).filter((x) => { const e = this.envioDe(t, x.c); return !(e && e.status === "enviado"); });
      const enviados = todos.length - gente.length;
      const linhas = gente.map(({ c, i }) => `<tr>
        <td title="${this.esc(c.customerName || "")}">${this.esc(c.customerName || "—")}</td>
        <td>${this.esc(c.unitName || "—")}</td>
        <td class="cem-para">${this.esc(this.destinatarios(t, c).para.join(", ") || (t.destino === "fixo" ? "—" : "E-mail do cliente no Sienge"))}</td>
        <td>${(() => { const e = this.envioDe(t, c); if (!e) { const ad = this.adiadoHoje(t, c); return ad ? `<span class="cem-env adiado" title="${ad === "prioridade" ? "Este cliente recebe hoje um comunicado de maior prioridade. Este fica para depois." : "Este cliente recebeu outro comunicado de cobrança há poucos dias. Este sai quando completar o intervalo mínimo."}">Adiado (${ad})</span>` : `<span class="cem-env">Aguardando</span>`; } if (e.status === "enviado") return `<span class="cem-env ok" title="${this.esc(e.para || "")}">Enviado ${this.esc(this.dataHora(e.em).slice(-5))}</span>`; return `<span class="cem-env erro" title="${this.esc(e.erro || "")}">Erro</span>`; })()}</td>
        <td class="is-right cem-acoes"><button type="button" class="tvig-ico" title="Ver e-mail" onclick="CentralEmailApp.verCliente('${this.esc(t.id)}', ${i})"><i data-lucide="eye" style="width:15px;height:15px;"></i></button></td>
      </tr>`).join("");
      return `<section class="cem-bloco">
        <h4>${this.esc(t.nome)}</h4>
        <p>${this.esc(this.rotuloTag(t.tag))} · ${this.esc(t.diasVencido)} dia(s) depois de vencido · ${gente.length} cliente(s) na fila${enviados ? ` · <a href="#" class="cem-link-acomp" onclick="event.preventDefault(); CentralEmailApp.verEnviadosHoje('${this.esc(t.id)}')">${enviados} já enviado(s) hoje: ver no Acompanhamento</a>` : ""}${t.cc ? " · Cópia: " + this.esc(t.cc) : ""}${t.wesend ? " · <strong>WeSend</strong>" + (t.anexarNex ? " com NEX anexa" : "") : ""}${(() => { const J = window.CentralEmailJanela; if (!J) return ""; const p = J.podeEnviar(t); const f = J.folgaHoje(t); return (p.ok ? "" : ` · <span style="color:#b45309;font-weight:700;">Aguardando a janela de envio (${this.esc(J.texto(t))})</span>`) + (f ? ` · inclui ${t.diasVencido} a ${Number(t.diasVencido) + f} dias (prazo que caiu em dia não útil)` : ""); })()}</p>
        <div class="cc-scroll"><table class="cc-table is-confortavel cem-tabela">
          <colgroup><col style="width:28%"><col style="width:110px"><col><col style="width:120px"><col style="width:70px"></colgroup>
          <thead><tr><th>Cliente</th><th>Unidade</th><th>E-mail</th><th>Envio de hoje</th><th class="is-right">Ações</th></tr></thead>
          <tbody>${linhas || `<tr><td colspan="5" style="text-align:center;padding:30px;">${enviados ? "Todos os e-mails de hoje já foram enviados." : "Ninguém completa esse atraso hoje."}</td></tr>`}</tbody>
        </table></div>
      </section>`;
    }).join("");
  },

  // 03/12/2026: topo da aba Templates — os 3 passos do fluxo, o resumo (total / ligadas / aguardando) e o botão Novo.
  topoTemplatesHtml(pode) {
    const lista = this.state.templates || [];
    const ligadas = lista.filter((t) => t.status === "aprovado" && t.ativo).length;
    const aguardando = lista.filter((t) => t.status !== "aprovado").length;
    const passo = (n, titulo, txt) => `<div class="cem-passo"><span>${n}</span><div><b>${titulo}</b><small>${txt}</small></div></div>`;
    return `<div class="cem-passos">
        ${passo(1, "Escrever", "O operador escreve o e-mail com variáveis, escolhe a tag e os dias após o vencimento.")}
        ${passo(2, "Aprovar", "O administrador confere e aprova o texto. Até lá a régua fica desligada.")}
        ${passo(3, "Ligar a régua", "Ligada, os títulos que completam os dias entram na fila do dia e recebem o e-mail.")}
      </div>
      <div class="cem-topo">
        <div class="cem-resumo">
          <span><b>${lista.length}</b> ${lista.length === 1 ? "template" : "templates"}</span>
          <span class="is-on"><b>${ligadas}</b> ${ligadas === 1 ? "régua ligada" : "réguas ligadas"}</span>
          <span class="${aguardando ? "is-pend" : ""}"><b>${aguardando}</b> aguardando aprovação</span>
        </div>
        ${pode ? `<button type="button" class="btn btn-primary cem-novo" onclick="CentralEmailApp.editar('')"><i data-lucide="plus"></i> Novo template</button>` : ""}
      </div>`;
  },

  render() {
    const root = document.getElementById("central-email-root");
    if (!root) return;
    const pode = this.podeEditar();
    if (this.state.aba === "reguas" && !window.CentralReguas) this.state.aba = "templates";
    const corpo = this.state.aba === "reguas" ? window.CentralReguas.html(this) : this.state.aba === "fila"
      ? this.filaHtml()
      : (this.state.aba === "acompanhamento"
        ? this.acompanhamentoHtml()
        : (this.state.aba === "wesend" ? this.wesendHtml()
          : (this.state.aba === "remessa" ? `<div id="remessa-avulsa-root"></div>` : this.topoTemplatesHtml(pode) + this.cotaBarraHtml(true) + this.tabelaHtml())));
    root.innerHTML = `
      ${this.abasHtml()}
      <div class="cem-painel">${corpo}</div>`;
    if (this.state.aba === "remessa" && window.RemessaAvulsaApp) {
      // Na primeira vez analisa no Sienge (só leitura, como a tela antiga); depois só repinta com o que já tem.
      if (!window.RemessaAvulsaApp.state.inited) window.RemessaAvulsaApp.init();
      else window.RemessaAvulsaApp.render();
    }
    if (window.lucide) window.lucide.createIcons({ root: root });
  },

  achar(id) {
    return this.state.templates.find((t) => t.id === id) || null;
  },

  /** "Editar" no pop-up de aprovação: fecha o pop-up (sem reabrir sozinho por cima) e abre o editor do template. */
  editarDaAprovacao(id) {
    try { sessionStorage.setItem("crm_cem_aprov_sessao", "1"); } catch (e) {}
    this.editar(id);
  },

  editar(id) {
    if (!this.podeEditar()) return;
    const atual = id ? this.achar(id) : null;
    const podeLigar = !!(atual && atual.status === "aprovado" && this.souAdmin());
    const destino = atual && atual.destino === "fixo" ? "fixo" : "contrato";
    const janela = window.CentralEmailJanela ? CentralEmailJanela.janelaDe(atual) : { ativa: true, de: "08:00", ate: "18:00" };
    this.fecharModal();
    this.iaReset();
    // "+ Novo aviso" da aba Réguas: já abre com o público e o gatilho da régua.
    const preset = !atual && this._preset ? this._preset : null;
    this._preset = null;
    const pubAtual = this.publicoDe(atual || preset);
    const gatilho = atual ? this.gatilhoDe(atual) : (preset && preset.gatilho) || "dias_vencido";
    const frequencia = atual ? this.frequenciaDe(atual) : (preset && preset.frequencia) || "recorrente";
    // Estado do público enquanto o modal está aberto (as listas de empresa/empreendimento/cidade repintam sozinhas).
    this.pubEd = Object.assign({ aberto: "", busca: {} }, pubAtual);
    this.abaEd = "ident";
    this.concluidas = {};
    this.whatsEd = {
      templates: null, templateId: String((atual && atual.wesendWhatsTemplate) || ""), templateNome: String((atual && atual.wesendWhatsTemplateNome) || ""),
      vars: Object.assign({}, (atual && atual.wesendWhatsVars) || {})
    };
    this.dommusEd = {
      templates: null, templateId: String((atual && atual.dommusTemplate) || ""), templateNome: String((atual && atual.dommusTemplateNome) || ""),
      vars: Object.assign({}, (atual && atual.dommusVars && Object.keys(atual.dommusVars).length) ? atual.dommusVars : { nome: "primeiro_nome", empreendimento: "empreendimento", unidade: "unidade" })
    };
    const grupos = [];
    this.VARIAVEIS.forEach((v) => {
      let g = grupos.find((x) => x.nome === v.grupo);
      if (!g) {
        g = { nome: v.grupo, itens: [] };
        grupos.push(g);
      }
      g.itens.push(v);
    });
    // Cada variável: clicar insere no texto; o ícone copia o código para colar onde quiser (texto ou título);
    // também dá para arrastar até o texto.
    const botoes = grupos.map((g) => `<section class="cem-var-grupo"><h4>${this.esc(g.nome)}</h4><div class="cem2-vars">${g.itens.map((v) => `<div class="cem-var-item"><button type="button" class="cem-var" draggable="true" title="Clique para inserir ${this.esc(v.token)} no texto ou arraste até ele" ondragstart="event.dataTransfer.setData('text/plain','${v.token}')" onclick="CentralEmailApp.inserir('${v.token}')">${this.esc(v.label)}</button><button type="button" class="cem-var-copiar" title="Copiar ${this.esc(v.token)}" aria-label="Copiar ${this.esc(v.label)}" onclick="CentralEmailApp.copiarVariavel('${v.token}', this)"><i data-lucide="copy" style="width:13px;height:13px;"></i></button></div>`).join("")}</div></section>`).join("");
    const aviso = atual && atual.status === "aprovado"
      ? "Se alterar o título, o texto, a tag ou os dias, o template volta para o administrador e a régua desliga."
      : "Ao salvar, a régua fica desligada até o administrador aprovar.";
    const pop = document.createElement("div");
    pop.id = "cem-modal";
    pop.className = "cem-modal";
    pop.innerHTML = `<div class="cem-card" role="dialog" aria-modal="true" aria-labelledby="cem-titulo">
      <div class="cem-head">
        <h3 id="cem-titulo">${atual ? "Editar template" : "Novo template"}</h3>
        <button type="button" class="btn btn-fechar" onclick="CentralEmailApp.fecharModal()">Fechar</button>
      </div>
      <div class="cem-body cem2">
        <div class="cem3-abas" role="tablist" aria-label="Etapas do template">
          ${this.ABAS_EDITOR.map((a, i) => `<button type="button" role="tab" class="cem3-aba${i === 0 ? " is-on" : ""}" data-aba="${a.id}" data-n="${i + 1}" aria-selected="${i === 0 ? "true" : "false"}" onclick="CentralEmailApp.clicarEtapa('${a.id}')"><span class="cem3-aba-n">${i + 1}</span><span class="cem3-aba-txt"><b>${this.esc(a.rotulo)}</b><small class="cem3-aba-est"></small></span></button>`).join("")}
        </div>
        <div class="cem-editor etapa-config${this.varsOcultas() ? " vars-off" : ""}" id="cem-editor">
          <div class="cem-escrever cem-config">
            <section class="cem2-bloco cem4-etapa" data-cem-aba="ident">
              <p class="cem5-guia">Dê um nome ao template e escolha quais clientes entram nesta régua.</p>
              <div class="cem4-cols">
                <div class="cem4-card">
                  ${this.cabCartao("tag", "Nome do template *", "Só a equipe vê, na lista de templates. O título que o cliente vê fica na etapa 5.")}
                  <label class="cem4-campo"><span class="cem5-rot">Nome</span><input id="cem-nome" class="cem-campo" value="${this.esc(atual ? atual.nome : (preset && preset.nome) || "")}" placeholder="Ex.: 3 vencidas, com pagamento recente"></label>
                </div>
                ${this.publicoHtml(atual, preset && preset.publico)}
              </div>
            </section>
            <section class="cem2-bloco cem4-etapa" data-cem-aba="quando" hidden>
              <p class="cem5-guia">Defina o que dispara o envio, quantas vezes o cliente pode receber e o horário permitido.</p>
              <div class="cem4-cols">
              <div class="cem4-card">
              ${this.cabCartao("zap", "Gatilho e prazos *", "O que faz o título entrar na fila de envio.")}
              <div id="cem-gatilho-wrap"${pubAtual.situacao === "inadimplentes" ? "" : " hidden"}>
                <div class="cem-dest-opcoes" role="radiogroup">
                  <label class="cem-radio"><input type="radio" name="cem-gatilho" value="dias_vencido"${gatilho === "dias_vencido" ? " checked" : ""} onchange="CentralEmailApp.trocarGatilho()"> Dias de atraso (régua do dia)</label>
                  <label class="cem-radio"><input type="radio" name="cem-gatilho" value="manual"${gatilho === "manual" ? " checked" : ""} onchange="CentralEmailApp.trocarGatilho()"> Disparo manual</label>
                  <label class="cem-radio" title="Sai ao efetivar a suspensão do contrato, com a carta de suspensão anexa, pela WeSend"><input type="radio" name="cem-gatilho" value="suspensao"${gatilho === "suspensao" ? " checked" : ""} onchange="CentralEmailApp.trocarGatilho()"> Ao efetivar a suspensão (CEC da cláusula suspensiva)</label>
                  <label class="cem-radio" title="Sai ao clicar em Gerar CEC na ficha do cliente, com a CEC anexa, pela WeSend (e WhatsApp, se marcado)"><input type="radio" name="cem-gatilho" value="cec"${gatilho === "cec" ? " checked" : ""} onchange="CentralEmailApp.trocarGatilho()"> Ao gerar a CEC (NEX cumprida)</label>
                </div>
              </div>
              <div id="cem-evento-wrap"${pubAtual.situacao === "inadimplentes" ? " hidden" : ""}>
                <div class="cem-dest-opcoes" role="radiogroup">
                  <label class="cem-radio"><input type="radio" name="cem-evento" value="manual"${this.EVENTOS.indexOf(gatilho) < 0 ? " checked" : ""} onchange="CentralEmailApp.trocarGatilho()"> Disparo manual</label>
                  <label class="cem-radio" title="Onboarding: sai quando o contrato é emitido no Sienge"><input type="radio" name="cem-evento" value="compra"${gatilho === "compra" ? " checked" : ""} onchange="CentralEmailApp.trocarGatilho()"> Na compra (emissão do contrato)</label>
                  <label class="cem-radio" title="Parabéns: sai quando o cliente paga a última parcela"><input type="radio" name="cem-evento" value="quitacao"${gatilho === "quitacao" ? " checked" : ""} onchange="CentralEmailApp.trocarGatilho()"> Na quitação (última parcela paga)</label>
                </div>
                <label id="cem-dias-evento-wrap" class="cem3-inline"${this.EVENTOS.indexOf(gatilho) >= 0 ? "" : " hidden"}>Enviar <input id="cem-dias-evento" class="cem-campo" type="number" min="0" max="365" step="1" value="${this.diasEventoDe(atual || preset)}"> dia(s) depois do evento (0 = no mesmo dia)</label>
              </div>
              <p class="cem2-nota" id="cem-gatilho-nota"></p>
              <div class="cem2-grade cem2-g3">
                <label id="cem-dias-wrap"><span class="cem3-rot-dias">Dias depois de vencido</span><input id="cem-dias" class="cem-campo" type="number" min="0" step="1" value="${atual ? atual.diasVencido : 5}"></label>
                <label id="cem-retorno-wrap"${this.ehGatilhoCarta(gatilho) ? " hidden" : ""} title="No envio, a régua grava a ocorrência em Ocorrências e Promessas com esta data de retorno. Até lá o título não entra na fila nova da Agenda do operador.">Dias para retorno<input id="cem-retorno" class="cem-campo" type="number" min="0" max="90" step="1" value="${atual ? atual.diasRetorno : 5}"></label>
                <label id="cem-diaspag-wrap" title="Só envia quando o último pagamento do cliente tiver pelo menos esta quantidade de dias. Vazio ou 0: envia sem olhar a data do pagamento." style="${atual && this.ehTagComPagto(atual.tag) && pubAtual.situacao === "inadimplentes" ? "" : "display:none;"}">Dias depois do pagamento<input id="cem-dias-pag" class="cem-campo" type="number" min="0" max="30" step="1" placeholder="Ex.: 10" value="${atual && Number(atual.diasPagamento) > 0 ? Number(atual.diasPagamento) : ""}"></label>
              </div>
              </div>
              <div class="cem4-card">
              ${this.cabCartao("repeat", "Frequência *", "Quantas vezes o mesmo cliente pode receber este e-mail.")}
              <div class="cem-dest-opcoes" role="radiogroup">
                <label class="cem-radio" title="O cliente recebe este template uma vez só, por título."><input type="radio" name="cem-freq" value="unico"${frequencia === "unico" ? " checked" : ""} onchange="CentralEmailApp.trocarFrequencia()"> Disparo único</label>
                <label class="cem-radio" title="Sempre que o gatilho acontecer, respeitando o intervalo mínimo entre dois envios para o mesmo cliente e título."><input type="radio" name="cem-freq" value="recorrente"${frequencia === "recorrente" ? " checked" : ""} onchange="CentralEmailApp.trocarFrequencia()"> Recorrente</label>
              </div>
              <label id="cem-intervalo-wrap" class="cem3-inline"${frequencia === "recorrente" ? "" : " hidden"}>Intervalo mínimo entre envios ao mesmo cliente: <input id="cem-intervalo" class="cem-campo" type="number" min="1" max="365" step="1" value="${atual ? this.intervaloDe(atual) : 30}"> dia(s)</label>
              </div>
              <div class="cem4-card cem4-largo">
              ${this.cabCartao("clock", "Régua e horário", "A régua só liga depois que o administrador aprova o template.")}
              <div class="cem5-linha">
              <div class="cem-ativo" id="cem-regua-wrap">
                <span class="cem-rotulo">Régua automática</span>
                <label class="moura-switch"${podeLigar ? "" : ` title="${atual && atual.status === "aprovado" ? "Só o administrador liga ou desliga a régua." : "A régua só pode ser ligada depois que o administrador aprovar o template."}"`}>
                  <input type="checkbox" id="cem-ativo"${atual && atual.ativo ? " checked" : ""}${podeLigar ? "" : " disabled"}>
                  <span class="moura-switch-track" aria-hidden="true"></span>
                  <span class="moura-switch-text">${atual && atual.ativo ? "Ativada" : "Desativada"}</span>
                </label>
              </div>
              <div class="cem2-janela" title="Prazo que cair em sábado, domingo ou feriado vai no próximo dia útil.">
                <label class="cem-radio"><input type="checkbox" id="cem-janela"${janela.ativa ? " checked" : ""} onchange="CentralEmailApp.trocarJanela()"> Enviar só em dias úteis</label>
                <span class="cem2-janela-horas" id="cem-janela-horas"${janela.ativa ? "" : " hidden"}>das <input id="cem-janela-de" class="cem-campo" type="time" value="${this.esc(janela.de)}"> às <input id="cem-janela-ate" class="cem-campo" type="time" value="${this.esc(janela.ate)}"></span>
              </div>
              </div>
              <p class="cem2-nota">Prazo que cai em sábado, domingo ou feriado vai no próximo dia útil. O envio registra a ocorrência na ficha do cliente com a data de retorno; até lá ele não entra na fila nova da Agenda.</p>
              </div>
              </div>
            </section>
            <section class="cem2-bloco cem4-etapa" data-cem-aba="dest" hidden>
              <p class="cem5-guia">Para quem o e-mail vai, quem recebe cópia e de qual caixa ele sai.</p>
              <div class="cem4-cols">
              <div class="cem4-card">
              ${this.cabCartao("mail", "Para quem vai *", "Os e-mails cadastrados no contrato do cliente ou um endereço fixo.")}
              <div class="cem-dest-opcoes" role="radiogroup">
                <label class="cem-radio"><input type="radio" name="cem-destino" value="contrato"${destino === "contrato" ? " checked" : ""} onchange="CentralEmailApp.trocarDestino()"> E-mails do contrato</label>
                <label class="cem-radio"><input type="radio" name="cem-destino" value="fixo"${destino === "fixo" ? " checked" : ""} onchange="CentralEmailApp.trocarDestino()"> E-mail selecionado</label>
              </div>
              <label id="cem-para-wrap" class="cem4-campo"${destino === "fixo" ? "" : " hidden"}>E-mail de destino<input id="cem-para" class="cem-campo" placeholder="nome@empresa.com.br" value="${this.esc(atual ? atual.para : "")}"></label>
              </div>
              <div class="cem4-card">
              ${this.cabCartao("send", "Cópia e remetente", "Quem recebe cópia de cada envio e de qual caixa o e-mail sai.")}
              <div class="cem2-grade">
                <label class="cem2-span">Cópia (CC)<input id="cem-cc" class="cem-campo" placeholder="Separe por vírgula" value="${this.esc(atual ? atual.cc : "")}"></label>
                <label class="cem2-span">Enviar de<select id="cem-de" class="cem-campo">${this.CAIXAS_ENVIO.map((c) => `<option value="${this.esc(c.valor)}"${this.caixaValida(atual && atual.remetente) === c.valor ? " selected" : ""}>${this.esc(c.rotulo)}</option>`).join("")}</select></label>
              </div>
              </div>
              <div class="cem4-card cem4-largo">
              ${this.cabCartao("shield", "Restrições", "Clientes que ficam fora deste envio.")}
              <label class="cem-radio" title="Clientes cujo operador na fila é da cobrança terceirizada não recebem este e-mail.">
                <input type="checkbox" id="cem-sem-terc"${atual && atual.semTerceirizada ? " checked" : ""}> Não enviar para clientes da carteira da terceirizada
              </label>
              </div>
              </div>
            </section>
            <section class="cem2-bloco cem4-etapa" data-cem-aba="canal" hidden>
              <p class="cem5-guia">Por onde a mensagem sai e o que vai anexado. Sem marcar nada, sai pelo e-mail comum do Integra (Microsoft 365). Extrato: use a variável <code>{{extrato}}</code> no texto e o PDF do Sienge vai anexo.</p>
              <p class="cem2-nota cem6-aviso" id="cem-canal-estoque"${pubAtual.situacao === "inadimplentes" ? " hidden" : ""}>Adimplentes, quitados e ativos recebem só pelo e-mail comum (Microsoft 365). E-mail e WhatsApp WeSend, NEX e boleto ficam só para inadimplentes.</p>
              <div class="cem4-cols cem6-canal">
              <div class="cem6-inad" id="cem-canal-inad"${pubAtual.situacao === "inadimplentes" ? "" : " hidden"}>
              <div class="cem4-card">
              ${this.cabCartao("mail-check", "E-mail WeSend", "Envio com carimbo do tempo no envio, na entrega e na abertura.")}
              <div class="cem6-opcoes">
                <label class="cem-radio" title="O e-mail sai pela WeSend (CTD Digital), com carimbo do tempo no envio, na entrega e na abertura. Desmarcado, sai pelo Integra (Microsoft 365).">
                  <input type="checkbox" id="cem-wesend"${atual && atual.wesend ? " checked" : ""} onchange="CentralEmailApp.trocarWesend()"> Enviar pela WeSend (com carimbo do tempo)
                </label>
                <label class="cem-radio" id="cem-nex-wrap"${atual && atual.wesend ? "" : " hidden"} title="Gera a notificação extrajudicial do cliente (a mesma da Central de Notificações) e anexa em PDF. A NEX entra no histórico do cliente.">
                  <input type="checkbox" id="cem-nex"${atual && atual.anexarNex ? " checked" : ""} onchange="CentralEmailApp.trocarWhats(); CentralEmailApp.atualizarPreview()"> Anexar a notificação extrajudicial (NEX) em PDF
                </label>
                <label class="cem-radio cem-carta-susp" id="cem-carta-wrap" hidden title="Na suspensão, o e-mail leva sempre a carta de suspensão do contrato em PDF (a mesma gerada ao clicar em Efetivar suspensão). A NEX não vai junto.">
                  <input type="checkbox" checked disabled><span class="cem-carta-txt">${atual && this.ehCec(atual) ? " Anexar a Comunicação de Efetivação de Cancelamento (CEC) em PDF" : " Anexar a carta de suspensão do contrato em PDF"}</span>
                </label>
              </div>
              <div class="cem6-rodape">
                <span class="cem2-nota" id="cem-wesend-status"></span>
                ${this.souAdmin() ? `<button type="button" class="btn btn-outline" style="height:30px;align-self:flex-start;font-size:0.76rem;" onclick="CentralEmailApp.conferirWesend(true)"><i data-lucide="plug-zap" style="width:14px;height:14px;"></i> Testar conexão WeSend</button>` : ""}
              </div>
              </div>
              <div class="cem4-card">
              ${this.cabCartao("message-square", "WhatsApp WeSend", "A mesma NEX também por WhatsApp, com selos de envio, entrega e leitura.")}
              <p class="cem2-nota cem6-dica" id="cem-whats-dica"${atual && atual.wesend && atual.anexarNex ? " hidden" : ""}>Para liberar, marque no card <b>E-mail WeSend</b> o envio pela WeSend e a NEX em PDF.</p>
              <div class="cem6-opcoes">
                <div class="cem3-whats" id="cem-whats-wrap"${atual && atual.wesend && atual.anexarNex ? "" : " hidden"}>
                  <label class="cem-radio" title="A mesma NEX vai também por WhatsApp, pelo template aprovado na plataforma da WeSend, com os selos de envio, entrega e leitura. Cota própria de WhatsApp.">
                    <input type="checkbox" id="cem-whats"${atual && atual.wesendWhats ? " checked" : ""} onchange="CentralEmailApp.trocarWhats()"> Enviar também por WhatsApp (WeSend), com a NEX anexa
                  </label>
                  <div id="cem-whats-cfg"${atual && atual.wesendWhats ? "" : " hidden"}>
                    <label class="cem2-span">Template aprovado na WeSend<select id="cem-whats-tpl" class="cem-campo" onchange="CentralEmailApp.escolherTemplateWhats(this.value)"><option value="">Carregando…</option></select></label>
                    <div id="cem-whats-vars"></div>
                    <p class="cem2-nota">Celular: o primeiro celular válido do cadastro do cliente no Sienge. Sem celular, o WhatsApp fica de fora e o e-mail segue.</p>
                    ${this.souAdmin() ? `<button type="button" class="btn btn-outline" style="height:30px;font-size:0.76rem;" onclick="CentralEmailApp.testarWhats()"><i data-lucide="message-circle" style="width:14px;height:14px;"></i> Testar WhatsApp WeSend</button>` : ""}
                  </div>
                </div>
              </div>
              </div>
              <div class="cem4-card">
              ${this.cabCartao("receipt", "Boleto", "2ª via do boleto válido ou um boleto novo da parcela vencida mais antiga.")}
              <div class="cem6-opcoes">
                <div class="cem3-boleto">
                  <label class="cem-radio" title="Procura, nas parcelas vencidas, um boleto já emitido que ainda está dentro dos 28 dias depois do vencimento dele, e anexa a 2ª via.">
                    <input type="checkbox" id="cem-bol-valido"${atual && atual.anexarBoletoValido ? " checked" : ""} onchange="CentralEmailApp.trocarBoleto()"> Anexar o boleto já gerado que ainda está válido (28 dias)
                  </label>
                  <label class="cem-radio" title="Sem boleto válido, gera no Sienge o boleto da parcela vencida mais antiga (igual ao Reprocessar da ficha) e anexa.">
                    <input type="checkbox" id="cem-bol-gerar"${atual && atual.gerarBoleto ? " checked" : ""} onchange="CentralEmailApp.trocarBoleto()"> Gerar boleto da parcela vencida mais antiga para quem não tem
                  </label>
                  <label id="cem-bol-dias-wrap" class="cem3-inline"${atual && atual.gerarBoleto ? "" : " hidden"}>Vencimento do boleto gerado em <input id="cem-bol-dias" class="cem-campo" type="number" min="1" max="7" step="1" value="${atual ? this.boletoDiasDe(atual) : 3}"> dia(s) útil(eis) (máximo 7)</label>
                  <p class="cem2-nota">Use <code>{{boleto}}</code> no texto para mostrar o vencimento e a linha digitável.</p>
                </div>
              </div>
              </div>
              </div>
              <div class="cem4-card">
              ${this.cabCartao("message-circle", "WhatsApp oficial", "WhatsApp da Moura Leite pelo Conecta Dommus.")}
              <div class="cem6-opcoes">
                <div class="cem3-whats cem3-dommus">
                <label class="cem-radio" title="WhatsApp oficial da empresa (Meta) pelo Conecta Dommus, número 4020-2109. Vale para qualquer público. O envio fica registrado em Ocorrências e Promessas e a resposta do cliente vira ocorrência Receptivo.">
                  <input type="checkbox" id="cem-dommus"${atual && atual.dommus ? " checked" : ""} onchange="CentralEmailApp.trocarDommus()"> Enviar também pelo WhatsApp oficial (Conecta Dommus)
                </label>
                <div id="cem-dommus-cfg"${atual && atual.dommus ? "" : " hidden"}>
                  <label class="cem2-span">Template aprovado no Conecta<select id="cem-dommus-tpl" class="cem-campo" onchange="CentralEmailApp.escolherTemplateDommus(this.value)"><option value="">Carregando…</option></select></label>
                  <p id="cem-dommus-erro" class="cem2-nota" style="color:#b91c1c;" hidden></p>
                  <div id="cem-dommus-vars"></div>
                  <label class="cem-radio" title="A Meta só deixa a empresa mandar arquivo fora de um template quando o cliente escreveu nas últimas 24h. Se for recusado, o arquivo fica pendente e vai sozinho quando o cliente responder.">
                    <input type="checkbox" id="cem-dommus-anexo"${atual && atual.dommusAnexo ? " checked" : ""}> Mandar o anexo do e-mail (NEX, boleto ou extrato) logo depois do template
                  </label>
                  <p class="cem2-nota">Celular: o primeiro celular válido do cadastro. O atendimento abre no Conecta em nome do operador da carteira (se ele não existir lá, o Conecta distribui).</p>
                </div>
                ${this.souAdmin() ? `<div style="display:flex;gap:8px;flex-wrap:wrap;"><button type="button" class="btn btn-outline" style="height:30px;font-size:0.76rem;" onclick="CentralEmailApp.testarDommus()"><i data-lucide="plug-zap" style="width:14px;height:14px;"></i> Testar conexão Dommus</button><button type="button" class="btn btn-outline" style="height:30px;font-size:0.76rem;" onclick="CentralEmailApp.configurarDommus()"><i data-lucide="settings" style="width:14px;height:14px;"></i> Configurar Dommus</button><button type="button" class="btn btn-outline" style="height:30px;font-size:0.76rem;" onclick="CentralEmailApp.simularTemplatesDommus()"><i data-lucide="flask-conical" style="width:14px;height:14px;"></i> Simular templates</button></div>` : ""}
              </div>
              </div>
              </div>
              </div>
            </section>
          </div>
          <div class="cem-escrever cem-texto">
            <section class="cem2-bloco">
              <div class="cem2-tit-linha">
                <p class="cem5-guia cem5-guia-texto">O título que o cliente vê na caixa de entrada e o texto do e-mail, com a prévia ao vivo.</p>
                <div class="cem2-abas" role="tablist">
                  <button type="button" role="tab" id="cem2-aba-escrever" class="cem2-aba is-on" onclick="CentralEmailApp.iaAba('escrever')"><i data-lucide="pencil" style="width:14px;height:14px;"></i> Escrever</button>
                  <button type="button" role="tab" id="cem2-aba-sugestoes" class="cem2-aba" onclick="CentralEmailApp.iaAba('sugestoes')"><i data-lucide="sparkles" style="width:14px;height:14px;"></i> Sugestões</button>
                </div>
              </div>
              <label class="cem2-assunto">Título do e-mail<input id="cem-assunto" class="cem-campo" value="${this.esc(atual ? atual.assunto : (preset && preset.assunto) || "")}" placeholder="O que o cliente vê na caixa de entrada"></label>
              <div class="cem2-cliente">
                <label for="cem-cli-previa">Cliente da prévia</label>
                <select id="cem-cli-previa" class="cem-campo" onchange="CentralEmailApp.escolherClientePrevia(this.value)"></select>
                <span id="cem-cli-extrato"></span>
                <div id="cem-cli-dados" class="cem2-cli-dados" hidden></div>
              </div>
              <div id="cem2-escrever">
                <div class="cem2-ferramentas">
                  <button type="button" class="cem2-ferr" title="Negrito (Ctrl+B): selecione o trecho e clique" onclick="CentralEmailApp.negritoSelecao()"><i data-lucide="bold" style="width:14px;height:14px;"></i> Negrito</button>
                  <span class="cem2-ferr-nota">Selecione um trecho e clique em Negrito (ou Ctrl+B). No texto ele fica entre **asteriscos**; no e-mail sai em negrito.</span>
                </div>
                <textarea id="cem-corpo" class="cem-campo" placeholder="Escreva o e-mail ou use a aba Sugestões. Clique, arraste ou copie as variáveis ao lado.">${this.esc(atual ? atual.corpo : (preset && preset.corpo) || "")}</textarea>
                <div class="cem2-formato">
                  <span class="cem2-formato-rot">Formato do e-mail</span>
                  <button type="button" id="cem-fmt-texto" class="cem2-aba" onclick="CentralEmailApp.usarTextoSimples()"><i data-lucide="align-left" style="width:14px;height:14px;"></i> Texto simples</button>
                  <button type="button" id="cem-fmt-html" class="cem2-aba" onclick="CentralEmailApp.criarHtml()"><i data-lucide="layout-template" style="width:14px;height:14px;"></i> Criar HTML</button>
                  <span id="cem-fmt-nav" class="cem2-formato-nav" hidden>
                    <button type="button" class="btn btn-secondary" onclick="CentralEmailApp.trocarModelo(-1)">Anterior</button>
                    <select id="cem-fmt-nome" class="cem2-formato-nome" title="Escolha o modelo HTML" onchange="CentralEmailApp.escolherModelo(this.value)"></select>
                    <button type="button" class="btn btn-primary" onclick="CentralEmailApp.trocarModelo(1)">Próximo</button>
                    <button type="button" id="cem-fmt-textos" class="btn btn-outline" title="Mudar ou apagar textos fixos do modelo (botão, títulos, contatos, aviso)" onclick="CentralEmailApp.abrirTextos()"><i data-lucide="type" style="width:14px;height:14px;"></i> Editar textos</button>
                  </span>
                </div>
                <div id="cem-cores" class="cem2-cores" hidden></div>
                <div id="cem-textos" class="cem2-codigo" hidden>
                  <p class="cem2-nota"><strong>Textos do modelo.</strong> Mude ou apague o que quiser (deixe vazio para tirar). O texto do e-mail continua no campo acima. O que está entre <code>{{ }}</code> vira o dado do cliente. A prévia atualiza enquanto você digita.</p>
                  <div id="cem-textos-lista" class="cem2-textos-lista"></div>
                  <div class="cem2-codigo-acoes"><button type="button" class="btn btn-secondary" onclick="CentralEmailApp.restaurarTextos()">Restaurar textos originais</button></div>
                </div>
                <p class="cem2-nota" id="cem-previa-nota"></p>
                <div id="cem-previa" class="cem-previa"></div>
              </div>
              <div id="cem-ia" class="cem2-sug" hidden></div>
            </section>
          </div>
          <aside class="cem-vars-lado" id="cem-vars-lado">
            <button type="button" class="cem-vars-toggle" onclick="CentralEmailApp.alternarVars()" title="Mostrar ou ocultar as variáveis"><i data-lucide="panel-right-close" style="width:15px;height:15px;"></i><span>Variáveis</span></button>
            <p class="cem2-nota">Clique para inserir no texto, arraste até ele ou use <i data-lucide="copy" style="width:11px;height:11px;vertical-align:-1px;"></i> para copiar e colar onde quiser.</p>
            ${botoes}
            <section class="cem-var-grupo">
              <h4>Data de retorno</h4>
              <button type="button" class="cem-var" onclick="CentralEmailApp.inserirRetorno()">Inserir data de retorno</button>
            </section>
          </aside>
        </div>
      </div>
      <div class="cem-foot cem2-foot"><span class="cem5-rodape"><b id="cem-etapa-cont">Etapa 1 de ${this.ABAS_EDITOR.length}</b><span class="cem2-nota">${aviso}</span></span><span class="cem2-foot-acoes"><button type="button" id="cem-etapa-ant" class="btn cem5-btn-ant" onclick="CentralEmailApp.andarEtapa(-1)" hidden>← Anterior</button><button type="button" id="cem-etapa-prox" class="btn cem5-btn-prox" onclick="CentralEmailApp.andarEtapa(1)">Avançar</button><button type="button" id="cem-salvar" class="btn btn-primary" hidden onclick="CentralEmailApp.salvar('${this.esc(atual ? atual.id : "")}')">Salvar</button></span></div>
    </div>`;
    document.body.appendChild(pop);
    if (window.lucide && lucide.createIcons) lucide.createIcons();
    if (atual && atual.wesend) this.conferirWesend();
    // Abas: o ponto vermelho acompanha o que se digita em qualquer campo.
    pop.addEventListener("input", () => this.pintarPendencias());
    pop.addEventListener("change", (e) => {
      this.pintarPendencias();
      if (e.target && e.target.id === "cem-tag") this.pintarTagsExcluidas();
    });
    this.pintarFiltrosPublico();
    this.pintarTagsExcluidas();
    this.pintarResumoPublico();
    this.trocarGatilho();
    this.trocarWhats();
    this.trocarDommus();
    this.abaEditor("ident");
    const chave = document.getElementById("cem-ativo");
    if (chave) chave.addEventListener("change", () => {
      const txt = chave.parentElement && chave.parentElement.querySelector(".moura-switch-text");
      if (txt) txt.textContent = chave.checked ? "Ativada" : "Desativada";
    });
    const corpo = document.getElementById("cem-corpo");
    if (corpo) {
      corpo.addEventListener("input", () => this.atualizarPreview());
      corpo.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key).toLowerCase() === "b") {
          e.preventDefault();
          this.negritoSelecao();
        }
      });
      // Variável arrastada para o texto: entra no ponto em que foi solta (o navegador já faz) e a prévia atualiza.
      corpo.addEventListener("drop", () => setTimeout(() => this.atualizarPreview(), 0));
    }
    ["cem-assunto", "cem-retorno"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("input", () => this.atualizarPreview());
    });
    const S = window.CentralEmailSugestoes;
    if (S && S.tomSugerido) this.ia.tom = S.tomSugerido(this.iaCampos().tag);
    this.previa = { indice: -1, lista: [] };
    const layoutDe = atual ? atual.layout : (preset && preset.layout);
    this.layoutEdit = (layoutDe && this.modelos().achar(layoutDe)) ? layoutDe : "";
    // HTML livre (criado com IA no "Criar evento"): substitui o modelo no e-mail.
    this.htmlLivreEdit = String((atual ? atual.htmlLivre : (preset && preset.htmlLivre)) || "");
    // Cores do modelo (só da paleta oficial); vazio = cores padrão do modelo.
    this.coresEdit = this.coresValidas(atual && atual.layoutCores);
    // Textos mudados por modelo (trocar de modelo e voltar não perde o que foi editado).
    this.textosPorModelo = {};
    if (this.layoutEdit && atual && atual.layoutTextos && typeof atual.layoutTextos === "object") {
      this.textosPorModelo[this.layoutEdit] = Object.assign({}, atual.layoutTextos);
    }
    this.montarClientesPrevia();
    this.atualizarPreview();
  },

  /* ---------- Formato do e-mail ----------
     Texto simples: o e-mail sai só com o texto escrito. Criar HTML: o mesmo texto (com as variáveis) vestido
     num modelo visual da Moura Leite (js/nucleo/central-email-modelos.js); Próximo e Anterior trocam o modelo.
     O modelo escolhido fica no template (campo layout) e o servidor monta o e-mail com ele. */
  modelos() {
    return window.CentralEmailModelos || { MODELOS: [], achar: () => null, envolver: (id, h) => h };
  },

  usarTextoSimples() {
    this.layoutEdit = "";
    const box = document.getElementById("cem-textos");
    if (box) box.hidden = true;
    this.atualizarPreview();
  },

  /* Textos do modelo: cada texto fixo do modelo escolhido vira um campo. O que muda vai para
     textosPorModelo[modelo] = { textoOriginal: textoNovo }, salvo no template como layoutTextos. */
  textosAtuais() {
    const t = (this.textosPorModelo || {})[this.layoutEdit];
    return t && Object.keys(t).length ? t : null;
  },

  // Texto do HTML do modelo (com &amp; etc.) como a pessoa lê.
  semEntidades(s) {
    const ta = document.createElement("textarea");
    ta.innerHTML = String(s || "");
    return ta.value;
  },

  montarTextos() {
    const el = document.getElementById("cem-textos-lista");
    if (!el) return;
    const M = this.modelos();
    const lista = typeof M.textos === "function" ? M.textos(this.layoutEdit) : [];
    this._textosLista = lista;
    const mudados = (this.textosPorModelo || {})[this.layoutEdit] || {};
    el.innerHTML = lista.length ? lista.map((k, i) => {
      const original = this.semEntidades(k);
      const atual = Object.prototype.hasOwnProperty.call(mudados, k) ? String(mudados[k]) : original;
      const campo = original.length > 70
        ? `<textarea class="cem-campo" rows="2" oninput="CentralEmailApp.digitouTexto(${i}, this.value)">${this.esc(atual)}</textarea>`
        : `<input class="cem-campo" value="${this.esc(atual)}" oninput="CentralEmailApp.digitouTexto(${i}, this.value)">`;
      return `<div class="cem2-texto-item${atual !== original ? " is-mudado" : ""}" title="Original: ${this.esc(original)}">${campo}<button type="button" class="btn btn-outline" title="Apagar este texto do e-mail" onclick="CentralEmailApp.apagarTexto(${i}, this)"><i data-lucide="eraser" style="width:14px;height:14px;"></i></button></div>`;
    }).join("") : `<p class="cem2-nota">Este modelo não tem textos fixos para editar.</p>`;
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  },

  abrirTextos() {
    const box = document.getElementById("cem-textos");
    if (!box) return;
    if (typeof this.modelos().textos !== "function") return this.aviso("A edição de textos não carregou. Atualize a página (Ctrl+F5).");
    box.hidden = !box.hidden;
    if (!box.hidden) this.montarTextos();
    this.pintarFormato();
  },

  digitouTexto(i, valor) {
    const k = (this._textosLista || [])[i];
    if (k == null || !this.layoutEdit) return;
    this.textosPorModelo = this.textosPorModelo || {};
    const mapa = this.textosPorModelo[this.layoutEdit] = this.textosPorModelo[this.layoutEdit] || {};
    if (String(valor) === this.semEntidades(k)) delete mapa[k];
    else mapa[k] = String(valor);
    const item = document.querySelectorAll("#cem-textos-lista .cem2-texto-item")[i];
    if (item) item.classList.toggle("is-mudado", Object.prototype.hasOwnProperty.call(mapa, k));
    clearTimeout(this._textosT);
    this._textosT = setTimeout(() => this.atualizarPreview(), 250);
  },

  apagarTexto(i, bt) {
    const campo = bt && bt.parentElement && bt.parentElement.querySelector(".cem-campo");
    if (campo) campo.value = "";
    this.digitouTexto(i, "");
  },

  restaurarTextos() {
    if (this.textosPorModelo) delete this.textosPorModelo[this.layoutEdit];
    this.montarTextos();
    this.atualizarPreview();
  },

  /* 28/12/2026: no template da CEC (NEX) vêm primeiro os modelos da CEC (grupo "cec"); no da suspensão (CEC da
     cláusula suspensiva), os do grupo "suspensao". Nos demais templates esses grupos não aparecem. */
  listaModelos() {
    const todos = this.modelos().MODELOS || [];
    let g = "";
    try { g = this.gatilhoForm(); } catch (e) {}
    const comuns = todos.filter((m) => m.grupo !== "cec" && m.grupo !== "suspensao");
    if (g !== "cec" && g !== "suspensao") return comuns;
    return todos.filter((m) => m.grupo === g).concat(comuns);
  },

  criarHtml() {
    const lista = this.listaModelos();
    if (!lista.length) return this.aviso("Os modelos HTML não carregaram. Atualize a página (Ctrl+F5).");
    if (!this.layoutEdit) this.layoutEdit = lista[0].id;
    this.atualizarPreview();
  },

  trocarModelo(passo) {
    const lista = this.listaModelos();
    if (!lista.length) return;
    const i = Math.max(0, lista.findIndex((m) => m.id === this.layoutEdit));
    this.layoutEdit = lista[(i + passo + lista.length) % lista.length].id;
    this.aposTrocarModelo();
  },

  escolherModelo(id) {
    if (!this.modelos().achar(id)) return;
    this.layoutEdit = id;
    this.aposTrocarModelo();
  },

  aposTrocarModelo() {
    const box = document.getElementById("cem-textos");
    if (box && !box.hidden) this.montarTextos();
    this.atualizarPreview();
  },

  coresValidas(c) {
    const M = this.modelos();
    return typeof M.coresValidas === "function" ? M.coresValidas(c) : {};
  },

  /* Cores do e-mail HTML: para cada papel do modelo (principal, escura, destaque) as bolinhas da paleta
     oficial e "Padrão" (a cor original do modelo). Só aparece com um modelo HTML escolhido. */
  pintarCores(comModelo) {
    const box = document.getElementById("cem-cores");
    if (!box) return;
    const M = this.modelos();
    const paleta = M.PALETA || [];
    const papeis = M.PAPEIS || [];
    box.hidden = !comModelo || !paleta.length;
    if (box.hidden) return;
    const c = this.coresEdit || {};
    box.innerHTML = `<div class="cem2-cores-tit">Cores do e-mail <span class="cem2-nota">(paleta da Moura Leite)</span></div>`
      + papeis.map((p) => `<div class="cem2-cores-linha"><span class="cem2-cores-rot" title="${this.esc(p.dica)}">${this.esc(p.nome)}</span>`
        + `<button type="button" class="cem2-cor cem2-cor-padrao${c[p.id] ? "" : " is-on"}" title="Cor padrão do modelo" style="--cor:${p.padrao}" onclick="CentralEmailApp.escolherCor('${p.id}','')">Padrão</button>`
        + paleta.map((q) => `<button type="button" class="cem2-cor${c[p.id] === q.cor ? " is-on" : ""}" title="${this.esc(q.nome)} ${q.cor}" aria-label="${this.esc(p.nome)}: ${this.esc(q.nome)}" style="--cor:${q.cor}" onclick="CentralEmailApp.escolherCor('${p.id}','${q.cor}')"></button>`).join("")
        + `</div>`).join("");
  },

  escolherCor(papel, cor) {
    const novo = Object.assign({}, this.coresEdit || {});
    if (cor) novo[papel] = cor; else delete novo[papel];
    this.coresEdit = this.coresValidas(novo);
    this.atualizarPreview();
  },

  pintarFormato() {
    const lista = this.listaModelos();
    const m = this.layoutEdit ? this.modelos().achar(this.layoutEdit) : null;
    const bt = document.getElementById("cem-fmt-texto");
    const bh = document.getElementById("cem-fmt-html");
    const nav = document.getElementById("cem-fmt-nav");
    const nome = document.getElementById("cem-fmt-nome");
    if (bt) bt.classList.toggle("is-on", !m);
    if (bh) bh.classList.toggle("is-on", !!m);
    if (nav) nav.hidden = !m;
    this.pintarCores(!!m);
    if (nome && m) {
      const mud = this.textosPorModelo || {};
      nome.innerHTML = lista.map((x, i) => `<option value="${this.esc(x.id)}">Modelo ${i + 1} de ${lista.length}: ${this.esc(x.nome)}${mud[x.id] && Object.keys(mud[x.id]).length ? " (textos editados)" : ""}</option>`).join("");
      nome.value = m.id;
      nome.title = m.descricao;
    }
    const box = document.getElementById("cem-textos");
    if (box && !m) box.hidden = true;
    const bc = document.getElementById("cem-fmt-textos");
    if (bc) bc.classList.toggle("is-on", !!(box && !box.hidden));
    return m;
  },

  /* ---------- Cliente da prévia ----------
     A prévia (aba Escrever e Sugestões) usa um cliente real da fila com a tag escolhida: dados do contrato,
     parcelas vencidas no quadro e o extrato do Sienge pelo botão. Sem fila carregada, usa o cliente de exemplo. */
  previa: { indice: -1, lista: [] },

  clientesDaTag(tag, filtro) {
    const lista = window.rawClientList || [];
    const n = Number(tag);
    if (!Number.isFinite(n) || typeof window.getFilaQueueGroup !== "function") return [];
    // Mesma ordem da Fila: maior atraso primeiro, depois o nome.
    return lista.filter((c) => c && this.clienteNaTag(c, n) && (!filtro || filtro(c)))
      .sort((a, b) => (this.diasAtraso(b, n) - this.diasAtraso(a, n)) || String(a.customerName || "").localeCompare(String(b.customerName || ""), "pt-BR"))
      .slice(0, 400);
  },

  // Clientes da prévia conforme a aba Público (tag, tags fora e recorte de empresa/empreendimento/cidade).
  // Adimplentes/quitados/ativos usam o cliente de exemplo: a lista deles vem do servidor no "Disparar agora".
  clientesPreviaForm(tag) {
    const pub = this.publicoForm();
    if (pub.situacao !== "inadimplentes") return [];
    const noRecorte = (c) => this.clienteNoPublico(pub, c);
    if (String((document.getElementById("cem-tag") || {}).value || "") !== "todas") return this.clientesDaTag(tag, noRecorte);
    if (typeof window.getFilaQueueGroup !== "function") return [];
    const fora = new Set(pub.tagsExcluidas.map(Number));
    return (window.rawClientList || []).filter((c) => {
      const g = Number(window.getFilaQueueGroup(c));
      return Number.isFinite(g) && !fora.has(g) && noRecorte(c);
    }).sort((a, b) => ((Number(b.maxDaysDelay) || 0) - (Number(a.maxDaysDelay) || 0)) || String(a.customerName || "").localeCompare(String(b.customerName || ""), "pt-BR"))
      .slice(0, 400);
  },

  montarClientesPrevia() {
    const sel = document.getElementById("cem-cli-previa");
    if (!sel) return;
    const tag = this.iaCampos().tag;
    const anterior = this.previa.lista[this.previa.indice];
    const lista = this.clientesPreviaForm(tag);
    this.previa.lista = lista;
    // Mantém o cliente escolhido se ele continua na tag; se não, pega o primeiro da lista.
    let idx = anterior ? lista.findIndex((c) => c.customerId === anterior.customerId && String(c.saleId) === String(anterior.saleId)) : -1;
    if (idx < 0 && lista.length) idx = 0;
    this.previa.indice = idx;
    const escolhido = lista[idx];
    if (escolhido) {
      this.garantirUltimoPagamento([escolhido]).then(() => {
        if (this.clientePrevia() === escolhido && document.getElementById("cem-cli-previa")) this.repintarPrevia();
      });
    }
    const semFila = !(window.rawClientList || []).length;
    // Sem a Fila montada nesta sessão, a Central monta sozinha (não precisa abrir a tela da Fila).
    if (semFila) this.carregarFilaParaPrevia();
    const rotVazio = semFila
      ? (this._carregandoFila ? "Carregando os clientes da Fila…" : "Cliente de exemplo (a Fila não carregou; tente de novo em instantes)")
      : (lista.length ? "Cliente de exemplo" : "Cliente de exemplo (nenhum cliente nesta tag hoje)");
    const opcoes = [`<option value="-1">${rotVazio}</option>`]
      .concat(lista.map((c, i) => {
        const dias = this.diasAtraso(c, tag);
        const rot = [String(c.customerName || "Cliente").trim(), String(c.unitName || "").trim(), c.saleId ? "título " + c.saleId : "", dias ? dias + " dias" : ""].filter(Boolean).join(" · ");
        return `<option value="${i}"${i === idx ? " selected" : ""}>${this.esc(rot)}</option>`;
      }));
    sel.innerHTML = opcoes.join("");
    if (idx < 0) sel.value = "-1";
    this.pintarBotaoExtrato();
  },

  /** Monta a Fila do dia (mesma carga da tela da Fila, que usa o cache do dia) e preenche a lista da prévia. */
  carregarFilaParaPrevia() {
    if (this._carregandoFila || (window.rawClientList || []).length) return;
    if (typeof loadDashboardData !== "function") return;
    this._carregandoFila = true;
    try {
      if (!window._isDefaultersLoading) loadDashboardData(false);
    } catch (e) {}
    const inicio = Date.now();
    const esperar = () => {
      const pronta = (window.rawClientList || []).length > 0;
      if (pronta || Date.now() - inicio > 120000) {
        this._carregandoFila = false;
        if (document.getElementById("cem-cli-previa")) {
          this.montarClientesPrevia();
          if (this.ia.aba === "sugestoes") this.iaPintar();
          else this.atualizarPreview();
        }
        return;
      }
      setTimeout(esperar, 1500);
    };
    setTimeout(esperar, 1500);
  },

  escolherClientePrevia(valor) {
    const i = Number(valor);
    this.previa.indice = Number.isFinite(i) && i >= 0 && i < this.previa.lista.length ? i : -1;
    this.repintarPrevia();
    // Último pagamento fora dos 30 dias da Fila: busca no Sienge e repinta quando chegar.
    const c = this.clientePrevia();
    if (c) this.garantirUltimoPagamento([c]).then(() => { if (this.clientePrevia() === c) this.repintarPrevia(); });
    if (c && this.gatilhoForm() === "cec") this.garantirDatasNex(c).then((d) => { if (d && this.clientePrevia() === c) this.repintarPrevia(); });
  },

  repintarPrevia() {
    this.pintarBotaoExtrato();
    if (this.ia.aba === "sugestoes") this.iaPintar();
    else this.atualizarPreview();
  },

  clientePrevia() {
    return this.previa.indice >= 0 ? this.previa.lista[this.previa.indice] || null : null;
  },

  /** Dados que a prévia usa: do cliente escolhido ou do exemplo. */
  dadosPrevia() {
    const c = this.clientePrevia();
    if (!c) return { ctx: this.EXEMPLO, parcelas: this.PARCELAS_EXEMPLO, cliente: null };
    return { ctx: this.contextoCliente(c), parcelas: this.parcelasDe(c), cliente: c };
  },

  pintarBotaoExtrato() {
    const box = document.getElementById("cem-cli-extrato");
    if (!box) return;
    const c = this.clientePrevia();
    // Valores que as variáveis trazem para o cliente escolhido, para conferir com o extrato.
    const dados = document.getElementById("cem-cli-dados");
    if (dados) {
      if (c) {
        const ctx = this.contextoCliente(c);
        const parc = this.parcelasDe(c);
        const tot = parc.reduce((s, p) => s + (Number(p.corrigido) || 0), 0);
        const item = (rot, v) => `<span><em>${this.esc(rot)}</em> ${this.esc(v == null || v === "" ? "—" : v)}</span>`;
        // Recolhido por padrão (a tela ficava com informação demais); abre para conferir com o extrato.
        dados.innerHTML = `<details class="cem2-cli-det"${this._cliDadosAberto ? " open" : ""} ontoggle="CentralEmailApp._cliDadosAberto = this.open"><summary>Dados do cliente que entram nas variáveis</summary><div class="cem2-cli-itens">` + item("Nome", ctx.nome) + item("Unidade", ctx.unidade) + item("Empreendimento", ctx.empreendimento) + item("Cidade", ctx.cidade)
          + item("Título", ctx.titulo) + item("Vencimento", ctx.vencimento) + item("Parcelas em aberto", ctx.texto_abertas)
          + item("Próxima parcela", ctx.ordinal_proxima) + item("Último pagamento", ctx.ultimo_pagamento) + item("Vencidas no quadro", parc.length + " · " + this.money(tot) + " corrigido")
          + item("E-mail do contrato", this.emailDe(c) || "sem e-mail no cadastro") + "</div></details>";
        dados.hidden = false;
      } else {
        dados.innerHTML = "";
        dados.hidden = true;
      }
    }
    if (typeof window.visualizarExtratoDireto !== "function") {
      box.innerHTML = "";
      return;
    }
    if (!c) {
      // Botão sempre à vista; sem cliente real escolhido ele fica desativado e explica o porquê.
      box.innerHTML = `<button type="button" class="btn btn-outline cem2-extrato" disabled title="Escolha um cliente da Fila na lista ao lado para abrir o extrato dele"><i data-lucide="file-text" style="width:14px;height:14px;"></i> Ver extrato</button>`;
      if (window.lucide && lucide.createIcons) lucide.createIcons();
      return;
    }
    box.innerHTML = this.botaoExtrato(c);
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  },

  /** Botão "Ver extrato" do Sienge do cliente da prévia (editor, olhinho, aprovação e aviso de aprovado). */
  botaoExtrato(c) {
    if (!c || typeof window.visualizarExtratoDireto !== "function") return "";
    return `<button type="button" class="btn btn-outline cem2-extrato" title="Abrir o extrato do Sienge deste cliente para conferir se as variáveis trazem os mesmos dados" data-customer-id="${this.esc(c.customerId)}" data-title="${this.esc(c.saleId || "")}" data-name="${this.esc(c.customerName || "")}" data-unit="${this.esc(c.unitName || "")}" data-cc="${this.esc(c.costCenterId || "")}" onclick="window.visualizarExtratoDireto(this)"><i data-lucide="file-text" style="width:14px;height:14px;"></i> Ver extrato</button>`;
  },

  /** Coloca **asteriscos** em volta do trecho selecionado no texto (ou tira, se já estiver em negrito). */
  negritoSelecao() {
    const el = document.getElementById("cem-corpo");
    if (!el) return;
    const i = el.selectionStart || 0;
    const f = el.selectionEnd || 0;
    const v = el.value;
    const trecho = v.slice(i, f);
    if (i === f || !trecho.trim()) {
      this.aviso("Selecione no texto o trecho que deve sair em negrito.");
      return;
    }
    let novo;
    let ini;
    let fim;
    if (/^\*\*[\s\S]+\*\*$/.test(trecho)) {
      novo = trecho.slice(2, -2);
      ini = i;
      fim = i + novo.length;
    } else if (v.slice(i - 2, i) === "**" && v.slice(f, f + 2) === "**") {
      el.value = v.slice(0, i - 2) + trecho + v.slice(f + 2);
      el.focus();
      el.setSelectionRange(i - 2, f - 2);
      this.atualizarPreview();
      return;
    } else {
      // Espaços nas pontas ficam fora do negrito (senão o ** não fecha no e-mail).
      const a = trecho.match(/^\s*/)[0];
      const z = trecho.match(/\s*$/)[0];
      const miolo = trecho.slice(a.length, trecho.length - z.length);
      novo = a + "**" + miolo.replace(/\*\*/g, "") + "**" + z;
      ini = i + a.length;
      fim = i + novo.length - z.length;
    }
    el.value = v.slice(0, i) + novo + v.slice(f);
    el.focus();
    el.setSelectionRange(ini, fim);
    this.atualizarPreview();
  },

  async copiarVariavel(token, btn) {
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(token);
        ok = true;
      }
    } catch (e) {}
    if (!ok) {
      try {
        const t = document.createElement("textarea");
        t.value = token;
        document.body.appendChild(t);
        t.select();
        ok = document.execCommand("copy");
        t.remove();
      } catch (e) {}
    }
    if (btn) {
      btn.classList.add(ok ? "is-ok" : "is-erro");
      btn.title = ok ? "Copiado: " + token + " (cole com Ctrl+V)" : "Não consegui copiar";
      setTimeout(() => { btn.classList.remove("is-ok", "is-erro"); btn.title = "Copiar " + token; }, 1600);
    }
  },

  trocarDestino() {
    const marcado = document.querySelector('input[name="cem-destino"]:checked');
    const wrap = document.getElementById("cem-para-wrap");
    if (wrap) wrap.hidden = !(marcado && marcado.value === "fixo");
  },

  async alternarAtivo(id) {
    if (!this.souAdmin()) return;
    const t = this.achar(id);
    if (!t || t.status !== "aprovado") return;
    t.ativo = !t.ativo;
    if (t.ativo) { t.avisoCriador = false; t.ligadoEm = new Date().toISOString(); }
    await this.gravar();
    this.render();
  },

  fecharModal() {
    const pop = document.getElementById("cem-modal");
    if (pop) pop.remove();
  },

  inserir(token) {
    const el = document.getElementById("cem-corpo");
    if (!el) return;
    const i = el.selectionStart || 0;
    const f = el.selectionEnd || 0;
    el.value = el.value.slice(0, i) + token + el.value.slice(f);
    const p = i + token.length;
    el.focus();
    el.setSelectionRange(p, p);
    this.atualizarPreview();
  },

  /* ---------- Sugestões de texto (biblioteca, sem IA e sem custo) ----------
     Aba "Sugestões" do bloco Texto: um tom por vez (Cobrança com boas-vindas, Lembrete, Atraso contumaz, Jurídico).
     O tom já vem escolhido pelo racional da tag e a prévia usa o cliente escolhido em "Cliente da prévia". "Outra sugestão" traz outra combinação do tom, sem repetir; as setas voltam às
     anteriores. "Usar este texto" copia título e texto para a aba Escrever. Biblioteca: central-email-sugestoes.js. */
  ia: { aba: "escrever", tom: "lembrete", tomManual: false, porTom: {}, pos: {}, vistos: new Set(), cru: false, tag: "", erro: "" },

  iaReset() {
    this.ia = { aba: "escrever", tom: "lembrete", tomManual: false, porTom: {}, pos: {}, vistos: new Set(), cru: false, tag: "", erro: "" };
  },

  iaTomId(nome) {
    const n = String(nome || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
    return n.split(/\s+/)[0] || n;
  },

  iaCampos() {
    const val = (id) => String((document.getElementById(id) || {}).value || "");
    const tag = Number(val("cem-tag"));
    return {
      tag: Number.isFinite(tag) && val("cem-tag") !== "" ? String(tag) : "10",
      retorno: Math.max(0, Math.round(Number(val("cem-retorno")) || 0))
    };
  },

  /** Sugestão atual do tom (gera a primeira se ainda não houver). */
  iaAtual() {
    const S = window.CentralEmailSugestoes;
    if (!S) return null;
    const { tag, retorno } = this.iaCampos();
    if (this.ia.tag !== tag) {
      this.ia.porTom = {};
      this.ia.pos = {};
      this.ia.vistos = new Set();
      this.ia.tag = tag;
    }
    const tom = this.ia.tom;
    const lista = this.ia.porTom[tom] = this.ia.porTom[tom] || [];
    if (!lista.length) {
      const s = S.proxima(tag, tom, retorno, this.ia.vistos);
      this.ia.vistos.add(s.chave);
      lista.push(s);
      this.ia.pos[tom] = 0;
    }
    return lista[Math.min(this.ia.pos[tom] || 0, lista.length - 1)];
  },

  iaHtml() {
    const S = window.CentralEmailSugestoes;
    if (!S) return `<p class="cem-ia-erro">A biblioteca de sugestões não carregou. Atualize a página (Ctrl+F5).</p>`;
    const s = this.iaAtual();
    const tom = this.ia.tom;
    const lista = this.ia.porTom[tom] || [];
    const pos = Math.min(this.ia.pos[tom] || 0, lista.length - 1);
    const dp = this.dadosPrevia();
    const titulo = this.ia.cru ? this.esc(s.assunto) : this.esc(this.semNegrito(this.aplicar(String(s.assunto || ""), dp.ctx)));
    const corpo = this.ia.cru
      ? `<div class="cem2-sug-cru">${this.esc(s.texto)}</div>`
      : this.htmlEmail(s.texto, dp.ctx, dp.parcelas);
    const sugerido = S.tomSugerido ? S.tomSugerido(this.ia.tag) : "";
    const ehJur = (id) => id === "juridico" || /^jur_/.test(String(id || ""));
    const botaoTom = (t, rotulo) => {
      const on = t.id === "juridico" && !rotulo ? ehJur(tom) : t.id === tom;
      const sug = t.id === "juridico" && !rotulo ? ehJur(sugerido) : t.id === sugerido;
      return `<button type="button" class="cem2-tom${on ? " is-on" : ""}" title="${this.esc(t.dica || (sug ? "Tom sugerido para esta tag" : t.nome))}" onclick="CentralEmailApp.iaTom('${t.id}')">${this.esc(rotulo || t.nome)}${t.id === "juridico" && !rotulo ? ' <i data-lucide="' + (ehJur(tom) ? "chevron-up" : "chevron-down") + '" style="width:13px;height:13px;"></i>' : ""}${sug ? ' <span class="cem2-tom-sug">sugerido</span>' : ""}</button>`;
    };
    // Tons gerais numa linha. Os assuntos jurídicos (notificação, mora, NEX…) só abrem, como subgrupo, quando o tom é Jurídico.
    const juridicos = S.TONS.filter((t) => t.grupo === "juridico");
    const tomJur = S.TONS.find((t) => t.id === "juridico");
    return `<div class="cem2-tons" role="tablist">${S.TONS.filter((t) => t.grupo !== "juridico").map((t) => botaoTom(t)).join("")}</div>
      ${ehJur(tom) && juridicos.length ? `<div class="cem2-tons cem2-tons-jur" role="tablist"><span class="cem2-tons-rot">Assunto jurídico</span>${tomJur ? botaoTom(tomJur, "Geral") : ""}${juridicos.map((t) => botaoTom(t)).join("")}</div>` : ""}
      <div class="cem2-sug-card">
        <div class="cem2-sug-topo">
          <span class="cem2-sug-tag">Tag: ${this.esc(this.rotuloTag(Number(this.ia.tag)))}</span>
          <label class="cem2-sug-cru-op"><input type="checkbox" ${this.ia.cru ? "checked" : ""} onchange="CentralEmailApp.iaCru(this.checked)"> Mostrar variáveis</label>
        </div>
        <div class="cem2-sug-assunto"><b>Título:</b> ${titulo}</div>
        <div class="cem2-sug-texto">${corpo}</div>
        <div class="cem2-sug-acoes">
          <div class="cem2-sug-nav">
            <button type="button" class="btn btn-outline" title="Sugestão anterior" onclick="CentralEmailApp.iaMover(-1)" ${pos <= 0 ? "disabled" : ""}><i data-lucide="chevron-left" style="width:16px;height:16px;"></i></button>
            <span>${pos + 1} de ${lista.length}</span>
            <button type="button" class="btn btn-outline" title="Próxima já vista" onclick="CentralEmailApp.iaMover(1)" ${pos >= lista.length - 1 ? "disabled" : ""}><i data-lucide="chevron-right" style="width:16px;height:16px;"></i></button>
          </div>
          <button type="button" class="btn btn-outline" onclick="CentralEmailApp.iaOutra()"><i data-lucide="refresh-cw" style="width:14px;height:14px;"></i> Outra sugestão</button>
          <button type="button" class="btn btn-primary" onclick="CentralEmailApp.iaUsar()"><i data-lucide="check" style="width:14px;height:14px;"></i> Usar este texto</button>
        </div>
      </div>
      <p class="cem2-nota">Prévia com ${dp.cliente ? "o cliente escolhido acima" : "o cliente de exemplo"}. Ao usar, o texto vai para a aba Escrever com as variáveis, e você pode ajustar.</p>`;
  },

  iaPintar() {
    const el = document.getElementById("cem-ia");
    if (!el) return;
    el.innerHTML = this.iaHtml();
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  },

  iaAba(aba) {
    this.ia.aba = aba === "sugestoes" ? "sugestoes" : "escrever";
    const sug = this.ia.aba === "sugestoes";
    const esc = document.getElementById("cem2-escrever");
    const ia = document.getElementById("cem-ia");
    if (esc) esc.hidden = sug;
    if (ia) ia.hidden = !sug;
    const a1 = document.getElementById("cem2-aba-escrever");
    const a2 = document.getElementById("cem2-aba-sugestoes");
    if (a1) a1.classList.toggle("is-on", !sug);
    if (a2) a2.classList.toggle("is-on", sug);
    if (sug) this.iaPintar();
    else this.atualizarPreview();
  },

  iaTom(tom) {
    this.ia.tom = tom;
    this.ia.tomManual = true;
    this.iaPintar();
  },

  iaCru(on) {
    this.ia.cru = !!on;
    this.iaPintar();
  },

  iaMover(passo) {
    const lista = this.ia.porTom[this.ia.tom] || [];
    this.ia.pos[this.ia.tom] = Math.max(0, Math.min(lista.length - 1, (this.ia.pos[this.ia.tom] || 0) + passo));
    this.iaPintar();
  },

  iaOutra() {
    const S = window.CentralEmailSugestoes;
    if (!S) return;
    const { tag, retorno } = this.iaCampos();
    this.iaAtual();
    const s = S.proxima(tag, this.ia.tom, retorno, this.ia.vistos);
    this.ia.vistos.add(s.chave);
    const lista = this.ia.porTom[this.ia.tom];
    lista.push(s);
    this.ia.pos[this.ia.tom] = lista.length - 1;
    this.iaPintar();
  },

  /** Tag "Com pagamento nos últimos 30 dias": o template pode esperar N dias depois do último pagamento. */
  ehTagComPagto(tag) {
    const G = window.FILA_QUEUE_GROUPS || {};
    return G.SEM_CATEGORIA_COM_PAGTO != null && Number(tag) === Number(G.SEM_CATEGORIA_COM_PAGTO);
  },

  iaTrocouTag() {
    // Suspensão não é tag da fila: escolher na lista marca o gatilho "Ao efetivar a suspensão".
    const selTag = document.getElementById("cem-tag");
    if (selTag && this.ehGatilhoCarta(selTag.value)) {
      const r = document.querySelector('input[name="cem-gatilho"][value="' + selTag.value + '"]');
      if (r && !r.checked) { r.checked = true; this.trocarGatilho(); }
    }
    this.pintarDicaTag();
    const wrap = document.getElementById("cem-diaspag-wrap");
    if (wrap) wrap.style.display = this.ehTagComPagto(this.iaCampos().tag) ? "" : "none";
    // Tag nova: o tom acompanha o racional dela (se o operador ainda não escolheu outro) e a lista de clientes muda.
    const S = window.CentralEmailSugestoes;
    if (S && S.tomSugerido && !this.ia.tomManual) this.ia.tom = S.tomSugerido(this.iaCampos().tag);
    this.montarClientesPrevia();
    if (this.ia.aba === "sugestoes") this.iaPintar();
    else this.atualizarPreview();
  },

  iaUsar() {
    const s = this.iaAtual();
    if (!s) return;
    const assunto = document.getElementById("cem-assunto");
    const corpo = document.getElementById("cem-corpo");
    if (assunto && s.assunto) assunto.value = s.assunto;
    if (corpo) corpo.value = s.texto;
    this.iaAba("escrever");
    if (corpo) corpo.focus();
  },

  inserirRetorno() {
    const n = document.getElementById("cem-retorno");
    const dias = Math.max(0, Math.round(Number(n && n.value) || 0));
    this.inserir("{{retorno:" + dias + "}}");
  },

  atualizarPreview() {
    const previa = document.getElementById("cem-previa");
    const corpo = document.getElementById("cem-corpo");
    const assunto = document.getElementById("cem-assunto");
    if (!previa) return;
    const dp = this.dadosPrevia();
    const nota = document.getElementById("cem-previa-nota");
    if (nota) nota.textContent = dp.cliente
      ? "Prévia com o cliente escolhido acima: dados do contrato e parcelas vencidas da fila de hoje."
      : "Prévia com um cliente de exemplo. No envio, nome, unidade, empreendimento, cidade e vencimento saem do contrato.";
    const titulo = this.semNegrito(this.aplicar(String((assunto && assunto.value) || "").split("{{quadro_parcelas}}").join("").split("{{extrato}}").join(""), dp.ctx));
    const anexo = /\{\{extrato\}\}/.test(String((corpo && corpo.value) || "") + String((assunto && assunto.value) || ""));
    if (this.htmlLivreEdit) {
      const ctxEv = Object.assign({ data_compra: this.dataBr(this.hojeIso()), data_quitacao: this.dataBr(this.hojeIso()) }, dp.ctx);
      if (nota) nota.textContent = "E-mail em HTML criado com IA (o texto acima vai como versão simples para quem não abre HTML).";
      previa.classList.add("is-html");
      previa.innerHTML = (titulo ? `<p style="margin:0 0 8px;"><strong>Título:</strong> ${this.esc(titulo)}</p>` : "")
        + `<p style="margin:0 0 8px;"><button type="button" class="btn btn-outline btn-sm" onclick="CentralEmailApp.removerHtmlLivre()">Remover o HTML da IA e usar os modelos</button></p>`
        + `<iframe class="cem-previa-html" title="Prévia do e-mail em HTML"></iframe>`;
      const fl = previa.querySelector("iframe");
      if (fl) {
        fl.srcdoc = "<!DOCTYPE html><html><head><meta charset=\"utf-8\"></head><body style=\"margin:0;\">" + this.modelos().htmlLivre(this.htmlLivreEdit, ctxEv) + "</body></html>";
        fl.addEventListener("load", () => { try { fl.style.height = (fl.contentDocument.body.scrollHeight + 10) + "px"; } catch (e) {} });
      }
      return;
    }
    const modelo = this.pintarFormato();
    const textoHtml = this.htmlEmail(corpo && corpo.value, dp.ctx, dp.parcelas);
    const comNex = !!(document.getElementById("cem-wesend") || {}).checked && !!(document.getElementById("cem-nex") || {}).checked;
    const comBoleto = !!(document.getElementById("cem-bol-valido") || {}).checked || !!(document.getElementById("cem-bol-gerar") || {}).checked;
    const rodapeAnexo = (comBoleto && this.situacaoForm() === "inadimplentes" ? `<br><br><span style="color:#1d4ed8;font-weight:700;">📎 Boleto ${this.esc(dp.ctx.titulo)}.pdf (${(document.getElementById("cem-bol-valido") || {}).checked ? "2ª via válida" : ""}${(document.getElementById("cem-bol-valido") || {}).checked && (document.getElementById("cem-bol-gerar") || {}).checked ? " ou " : ""}${(document.getElementById("cem-bol-gerar") || {}).checked ? "gerado no envio" : ""})</span>` : "") + (anexo ? `<br><br><span style="color:#105436;font-weight:700;">📎 Extrato ${this.esc(dp.ctx.titulo)}.pdf (anexado no envio)</span>` : "")
      + (comNex ? `<br>${anexo ? "" : "<br>"}<span style="color:#c2410c;font-weight:700;">📎 Notificação extrajudicial ${this.esc(dp.ctx.titulo)}.pdf (gerada e anexada no envio pela WeSend)</span>`
        + (dp.cliente ? ` <button type="button" class="btn btn-outline" style="height:28px;padding:0 10px;font-size:0.74rem;" onclick="CentralEmailApp.verNexPrevia()">Ver NEX</button>` : "") : "");
    if (!modelo) {
      previa.classList.remove("is-html");
      previa.innerHTML = (titulo ? `<strong>Título:</strong> ${this.esc(titulo)}<br><br>` : "") + textoHtml + rodapeAnexo;
      return;
    }
    // Modelo HTML: a prévia vai num iframe para os estilos do e-mail não se misturarem com os do Integra.
    if (nota) nota.textContent += " Modelo " + modelo.nome + ": " + modelo.descricao;
    const doc = "<!DOCTYPE html><html><head><meta charset=\"utf-8\"></head><body style=\"margin:0;\">"
      + this.modelos().envolver(modelo.id, `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1f2937;line-height:1.5;">${textoHtml}</div>`, dp.ctx, this.textosAtuais(), this.coresEdit)
      + "</body></html>";
    previa.classList.add("is-html");
    previa.innerHTML = (titulo ? `<p style="margin:0 0 8px;"><strong>Título:</strong> ${this.esc(titulo)}</p>` : "")
      + `<iframe class="cem-previa-html" title="Prévia do e-mail em HTML"></iframe>` + rodapeAnexo;
    const fr = previa.querySelector("iframe");
    if (fr) {
      fr.srcdoc = doc;
      fr.addEventListener("load", () => {
        try { fr.style.height = (fr.contentDocument.body.scrollHeight + 10) + "px"; } catch (e) { /* prévia segue com a altura padrão */ }
      });
    }
  },

  removerHtmlLivre() {
    this.htmlLivreEdit = "";
    this.atualizarPreview();
  },

  async salvar(id) {
    if (this._salvando) return;
    this._salvando = true;
    try {
      await this.salvarAgora(id);
    } catch (e) {
      console.error("[Central e-mail] salvar", e);
      this.aviso("Não foi possível salvar: " + ((e && e.message) || e) + ".");
    } finally {
      this._salvando = false;
    }
  },

  /* ---------- Revisão de português antes de salvar (05/12/2026) ----------
     Usa o LanguageTool (api.languagetool.org, pt-BR): só ortografia (inclui acento) e gramática (concordância).
     Variáveis {{...}}, asteriscos de negrito e tags HTML vão como marcação, sem serem revisadas. Só o texto do
     template é enviado (nunca dados de cliente). Nomes próprios da empresa ficam na lista de exceções. */
  REVISAO_URL: "https://api.languagetool.org/v2/check",
  REVISAO_IGNORAR: ["moura", "leite", "wesend", "sienge", "integra", "dommus", "nex", "cnd", "iptu", "ctd", "conecta", "scod", "pix", "whatsapp", "e-mail", "email", "cpf", "cnpj"],

  // Texto do template em pedaços: texto comum é revisado; variáveis, ** e tags HTML entram como marcação.
  revisaoAnotacao(txt) {
    const partes = [];
    const re = /\{\{\s*([\w.:\-]+)\s*\}\}|\*\*|<[^>]+>/g;
    let ult = 0, m;
    while ((m = re.exec(txt))) {
      if (m.index > ult) partes.push({ text: txt.slice(ult, m.index) });
      let como = "";
      if (m[1]) {
        const v = m[1].toLowerCase();
        como = /quadro|parcelas_vencidas|extrato|boleto/.test(v) ? "\n" : /venc|retorno|data|pagamento/.test(v) ? "10/12/2026" : /abertas|proxima|ordinal/.test(v) ? "duas" : "Fulano";
      } else if (/^<(br|\/p|p|\/div|div|\/li|li|\/tr|tr)\b/i.test(m[0])) como = "\n";
      partes.push({ markup: m[0], interpretAs: como });
      ult = re.lastIndex;
    }
    if (ult < txt.length) partes.push({ text: txt.slice(ult) });
    return partes;
  },

  async revisarCampo(txt) {
    if (!String(txt || "").trim()) return [];
    const corpo = new URLSearchParams();
    corpo.set("data", JSON.stringify({ annotation: this.revisaoAnotacao(txt) }));
    corpo.set("language", "pt-BR");
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    const t = setTimeout(() => ctrl && ctrl.abort(), 20000);
    let r;
    try {
      r = await fetch(this.REVISAO_URL, { method: "POST", body: corpo, signal: ctrl ? ctrl.signal : undefined });
    } finally { clearTimeout(t); }
    if (!r.ok) throw new Error("revisor respondeu " + r.status);
    const j = await r.json();
    return (j.matches || []).filter((m) => {
      const cat = (m.rule && m.rule.category && m.rule.category.id) || "";
      const tipo = (m.rule && m.rule.issueType) || "";
      if (!(cat === "TYPOS" || cat === "GRAMMAR" || cat === "CONFUSED_WORDS" || tipo === "misspelling" || tipo === "grammar")) return false;
      const trecho = txt.substr(m.offset, m.length);
      if (/\{\{|\}\}|\*\*|[<>]/.test(trecho)) return false;
      if (tipo === "misspelling" && this.REVISAO_IGNORAR.includes(trecho.toLowerCase())) return false;
      return true;
    }).map((m) => ({
      offset: m.offset, length: m.length, trecho: txt.substr(m.offset, m.length),
      msg: m.message || m.shortMessage || "Possível erro",
      tipo: ((m.rule && m.rule.issueType) || "") === "misspelling" ? "Ortografia" : "Concordância/gramática",
      sugestoes: (m.replacements || []).slice(0, 4).map((x) => x.value),
      antes: txt.slice(Math.max(0, m.offset - 40), m.offset), depois: txt.slice(m.offset + m.length, m.offset + m.length + 40)
    }));
  },

  async revisarAntesDeSalvar(assunto, corpo, id) {
    this.aviso("Revisando o português do título e do texto…");
    let erros;
    try {
      const [a, c] = await Promise.all([this.revisarCampo(assunto), this.revisarCampo(corpo)]);
      erros = a.map((e) => Object.assign(e, { campo: "cem-assunto", onde: "Título" })).concat(c.map((e) => Object.assign(e, { campo: "cem-corpo", onde: "Texto" })));
    } catch (e) {
      console.warn("[Central e-mail] revisão", e);
      return confirm("Não consegui revisar o português agora (" + ((e && e.message) || e) + ").\n\nConfira o texto com atenção. Salvar mesmo assim?");
    }
    if (!erros.length) return true;
    this.mostrarRevisao(erros, id);
    return false;
  },

  mostrarRevisao(erros, id) {
    document.getElementById("cem-revisao")?.remove();
    this._revisao = { erros, id };
    const ov = document.createElement("div");
    ov.id = "cem-revisao";
    ov.className = "cem-rev-ov";
    ov.innerHTML = `<div class="cem-rev-box" role="dialog" aria-modal="true">
      <div class="cem-rev-cab"><i data-lucide="spell-check" style="width:18px;height:18px;"></i>
        <div><strong>Corrija o português antes de salvar</strong><span>${erros.length} ponto(s) com erro de ortografia, acento ou concordância. O template só é salvo sem erros.</span></div></div>
      <div class="cem-rev-lista">${erros.map((e, i) => `<div class="cem-rev-item">
        <div class="cem-rev-tipo">${this.esc(e.onde)} · ${this.esc(e.tipo)}</div>
        <div class="cem-rev-ctx">…${this.esc(e.antes)}<mark>${this.esc(e.trecho)}</mark>${this.esc(e.depois)}…</div>
        <div class="cem-rev-msg">${this.esc(e.msg)}</div>
        <div class="cem-rev-sug">${e.sugestoes.length ? e.sugestoes.map((s, k) => `<button type="button" class="btn btn-outline btn-sm" onclick="CentralEmailApp.aplicarRevisao(${i}, ${k})">Trocar por “${this.esc(s)}”</button>`).join("") : '<span class="cem2-nota">Sem sugestão automática: ajuste no texto.</span>'}</div>
      </div>`).join("")}</div>
      <div class="cem-rev-rod">
        <button type="button" class="btn btn-outline" onclick="CentralEmailApp.fecharRevisao()">Corrigir no texto</button>
        <button type="button" class="btn btn-primary" onclick="CentralEmailApp.revisarDeNovo()"><i data-lucide="refresh-cw" style="width:14px;height:14px;"></i> Revisar de novo e salvar</button>
      </div></div>`;
    document.body.appendChild(ov);
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  },

  // Troca o trecho pela sugestão no campo (confere se o trecho ainda está no lugar; senão procura a 1ª ocorrência).
  aplicarRevisao(i, k) {
    const R = this._revisao;
    const e = R && R.erros[i];
    const el = e && document.getElementById(e.campo);
    if (!el) return;
    const v = String(el.value || "");
    const nova = e.sugestoes[k];
    let pos = v.substr(e.offset, e.length) === e.trecho ? e.offset : v.indexOf(e.antes.slice(-15) + e.trecho);
    if (pos !== e.offset && pos >= 0) pos += e.antes.slice(-15).length;
    if (pos < 0) pos = v.indexOf(e.trecho);
    if (pos < 0) { this.aviso("Não achei mais esse trecho no texto: ele já foi alterado."); return; }
    el.value = v.slice(0, pos) + nova + v.slice(pos + e.trecho.length);
    const dif = nova.length - e.trecho.length;
    R.erros.forEach((o, j) => { if (j !== i && o.campo === e.campo && o.offset > pos) o.offset += dif; });
    el.dispatchEvent(new Event("input", { bubbles: true }));
    R.erros.splice(i, 1);
    if (R.erros.length) this.mostrarRevisao(R.erros, R.id);
    else { this.fecharRevisao(); this.aviso("Correções aplicadas. Clique em Salvar para revisar de novo e salvar."); }
  },

  fecharRevisao() {
    document.getElementById("cem-revisao")?.remove();
    if (typeof this.abaEditor === "function") this.abaEditor("texto");
    if (typeof this.iaAba === "function") this.iaAba("escrever");
  },

  revisarDeNovo() {
    const id = this._revisao ? this._revisao.id : "";
    document.getElementById("cem-revisao")?.remove();
    this.salvar(id);
  },

  async salvarAgora(id) {
    if (!this.podeEditar()) {
      this.aviso("Seu usuário não tem permissão para editar templates da Central de e-mail.");
      return;
    }
    const nome = String((document.getElementById("cem-nome") || {}).value || "").trim();
    const assunto = String((document.getElementById("cem-assunto") || {}).value || "").trim();
    const corpo = String((document.getElementById("cem-corpo") || {}).value || "");
    const publico = this.publicoForm();
    const inad = publico.situacao === "inadimplentes";
    const tagTxt = String((document.getElementById("cem-tag") || {}).value || "");
    // "todas" = todas as tags menos as marcadas; adimplentes/quitados/ativos não usam tag.
    const gatilho = this.gatilhoForm();
    const evento = !inad && this.EVENTOS.indexOf(gatilho) >= 0;
    const susp = this.ehGatilhoCarta(gatilho);
    const tag = !inad || susp ? "" : (tagTxt === "todas" ? "todas" : (tagTxt === "" ? NaN : Number(tagTxt)));
    const frequencia = evento ? "unico" : this.frequenciaForm();
    const intervaloN = Math.round(Number((document.getElementById("cem-intervalo") || {}).value));
    let dias = Math.round(Number((document.getElementById("cem-dias") || {}).value));
    if (!inad || susp || (gatilho === "manual" && !Number.isFinite(dias))) dias = 0;
    if (!nome || !assunto || !corpo.trim()) {
      this.aviso("Informe o nome, o título do e-mail e o texto.");
      return;
    }
    // Revisão de português (ortografia, acentos e concordância): com erro, não salva até a pessoa corrigir.
    if (!(await this.revisarAntesDeSalvar(assunto, corpo, id))) return;
    if (inad && !susp && (tag === "" || (tag !== "todas" && !Number.isFinite(tag)))) {
      this.abaEditor("ident");
      this.aviso("Escolha a tag da fila (ou \"Todas as tags\") na etapa Identificação e público.");
      return;
    }
    if (!Number.isFinite(dias) || dias < 0) {
      this.abaEditor("quando");
      this.aviso("Informe os dias depois de vencido na aba Quando enviar.");
      return;
    }
    if (frequencia === "recorrente" && !(intervaloN >= 1)) {
      this.abaEditor("quando");
      this.aviso("Informe o intervalo mínimo (em dias) entre dois envios recorrentes.");
      return;
    }
    const marcado = document.querySelector('input[name="cem-destino"]:checked');
    const destino = marcado && marcado.value === "fixo" ? "fixo" : "contrato";
    const paraTxt = String((document.getElementById("cem-para") || {}).value || "");
    const ccTxt = String((document.getElementById("cem-cc") || {}).value || "");
    const ruins = this.emailsInvalidos((destino === "fixo" ? paraTxt + "," : "") + ccTxt);
    if (ruins.length) {
      this.aviso("E-mail inválido: " + ruins.join(", ") + ".");
      return;
    }
    if (destino === "fixo" && !this.listaEmails(paraTxt).length) {
      this.abaEditor("dest");
      this.aviso("Informe o e-mail de destino ou escolha E-mails do contrato.");
      return;
    }
    // 16/12/2026: a aprovação e a régua vêm do banco (outra pessoa pode ter aprovado/ligado depois que esta tela abriu).
    let anterior = id ? this.achar(id) : null;
    if (id) { try { const b = await this.lerRemoto(); const x = b && b.find((t) => String(t.id) === String(id)); if (x) anterior = x; } catch (e) {} }
    const quem = this.eu();
    const retornoN = Math.round(Number((document.getElementById("cem-retorno") || {}).value));
    const item = {
      id: id || ("cem_" + Date.now().toString(36)),
      nome, assunto, corpo, tag, diasVencido: dias,
      diasRetorno: Number.isFinite(retornoN) ? Math.min(90, Math.max(0, retornoN)) : 5,
      destino,
      para: destino === "fixo" ? this.listaEmails(paraTxt).join(", ") : "",
      cc: this.listaEmails(ccTxt).join(", "),
      remetente: this.caixaValida((document.getElementById("cem-de") || {}).value),
      layout: this.layoutEdit && this.modelos().achar(this.layoutEdit) ? this.layoutEdit : "",
      layoutTextos: this.layoutEdit && this.textosAtuais() ? Object.assign({}, this.textosAtuais()) : {},
      layoutCores: this.layoutEdit ? this.coresValidas(this.coresEdit) : {},
      diasPagamento: inad && this.ehTagComPagto(tag) ? Math.min(30, Math.max(0, Math.round(Number((document.getElementById("cem-dias-pag") || {}).value) || 0))) : 0,
      criadoPorEmail: (anterior && anterior.criadoPorEmail) || quem.email,
      criadoPorNome: (anterior && anterior.criadoPorNome) || quem.nome,
      alteradoPorEmail: anterior ? quem.email : "",
      alteradoPorNome: anterior ? quem.nome : "",
      alteradoEm: anterior ? new Date().toISOString() : "",
      status: "pendente",
      ativo: false,
      aprovadoEm: "",
      avisoCriador: false,
      semTerceirizada: !!(document.getElementById("cem-sem-terc") || {}).checked,
      janela: this.janelaDoForm(),
      // WeSend e NEX só para inadimplentes (adimplentes/quitados vão só pelo e-mail comum).
      wesend: inad && (susp || !!(document.getElementById("cem-wesend") || {}).checked),
      anexarNex: inad && !susp && !!(document.getElementById("cem-wesend") || {}).checked && !!(document.getElementById("cem-nex") || {}).checked,
      publico,
      gatilho,
      frequencia,
      intervaloDias: frequencia === "recorrente" ? Math.min(365, intervaloN) : 1,
      anexarBoletoValido: inad && !!(document.getElementById("cem-bol-valido") || {}).checked,
      gerarBoleto: inad && !!(document.getElementById("cem-bol-gerar") || {}).checked,
      boletoDiasUteis: Math.round(Number((document.getElementById("cem-bol-dias") || {}).value)) || 3,
      // WhatsApp da WeSend (só com WeSend + NEX).
      wesendWhats: inad && (susp || !!(document.getElementById("cem-wesend") || {}).checked)
        && (!!(document.getElementById("cem-nex") || {}).checked || this.ehGatilhoCarta(gatilho))
        && !!(document.getElementById("cem-whats") || {}).checked,
      wesendWhatsTemplate: String((this.whatsEd && this.whatsEd.templateId) || ""),
      wesendWhatsTemplateNome: String((this.whatsEd && this.whatsEd.templateNome) || ""),
      wesendWhatsVars: Object.assign({}, (this.whatsEd && this.whatsEd.vars) || {})
    };
    if (!item.wesendWhats) { item.wesendWhatsTemplate = ""; item.wesendWhatsTemplateNome = ""; item.wesendWhatsVars = {}; }
    item.diasEvento = evento ? Math.min(365, Math.max(0, Math.round(Number((document.getElementById("cem-dias-evento") || {}).value) || 0))) : 0;
    item.htmlLivre = this.htmlLivreEdit ? this.modelos().limparHtml(this.htmlLivreEdit) : "";
    item.ligadoEm = (anterior && anterior.ligadoEm) || "";
    item.dommus = !!(document.getElementById("cem-dommus") || {}).checked;
    item.dommusTemplate = item.dommus ? String((this.dommusEd && this.dommusEd.templateId) || "") : "";
    item.dommusTemplateNome = item.dommus ? String((this.dommusEd && this.dommusEd.templateNome) || "") : "";
    item.dommusVars = item.dommus ? this.varsDommusDaTela() : {};
    item.dommusAnexo = item.dommus && !!(document.getElementById("cem-dommus-anexo") || {}).checked;
    if (item.dommus && !item.dommusTemplate) {
      this.abaEditor("canal");
      this.aviso("Escolha o template do WhatsApp Dommus (aba Anexos e canal).");
      return;
    }
    if (item.wesendWhats && !item.wesendWhatsTemplate) {
      this.abaEditor("canal");
      this.aviso("Escolha o template de WhatsApp aprovado na WeSend (aba Anexos e canal).");
      return;
    }
    if (item.gerarBoleto && !(item.boletoDiasUteis >= 1 && item.boletoDiasUteis <= 7)) {
      this.abaEditor("canal");
      this.aviso("O vencimento do boleto gerado precisa ser de 1 a 7 dias úteis.");
      return;
    }
    if (item.janela.ativa && item.janela.de >= item.janela.ate) {
      this.aviso("O horário de início do envio precisa ser antes do horário final.");
      return;
    }
    if (anterior && this.assinatura(anterior) === this.assinatura(item)) {
      item.status = anterior.status || "pendente";
      item.ativo = item.status === "aprovado" && !!anterior.ativo;
      item.aprovadoEm = anterior.aprovadoEm || "";
      item.avisoCriador = !!anterior.avisoCriador;
      // Interruptor do modal: só o administrador liga ou desliga, e só template aprovado.
      const chave = document.getElementById("cem-ativo");
      if (chave && !chave.disabled && this.souAdmin() && item.status === "aprovado") {
        if (chave.checked && !anterior.ativo) item.ligadoEm = new Date().toISOString();
        item.ativo = !!chave.checked;
        if (item.ativo) item.avisoCriador = false;
      }
    }
    const antes = this.state.templates;
    this.state.templates = antes.filter((t) => t.id !== item.id).concat([item]);
    const erro = await this.gravar();
    if (erro) {
      this.state.templates = antes;
      this.aviso("Não foi possível gravar o template: " + erro + ". Nada foi alterado; tente de novo.");
      return;
    }
    this.fecharModal();
    this.render();
  },

  aviso(texto) {
    let el = document.getElementById("cem-aviso");
    if (!el) {
      el = document.createElement("p");
      el.id = "cem-aviso";
      el.className = "cem-aviso";
      // No rodapé, ao lado do Salvar: no topo do pop-up o aviso ficava fora da vista quando a tela estava rolada.
      const foot = document.querySelector("#cem-modal .cem-foot");
      const body = document.querySelector("#cem-modal .cem-body");
      if (foot) foot.insertBefore(el, foot.lastElementChild);
      else if (body) body.prepend(el);
    }
    el.textContent = texto;
  },

  async excluir(id) {
    if (!this.podeEditar()) return;
    const t = this.achar(id);
    if (!t) return;
    const pergunta = "Excluir o template " + t.nome + "?";
    const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(pergunta) : confirm(pergunta);
    if (!ok) return;
    this.state.templates = this.state.templates.filter((item) => item.id !== id);
    await this.gravar();
    this.render();
  },

  abrirLeitura(titulo, texto, extraRodape, topo) {
    this.fecharModal();
    const pop = document.createElement("div");
    pop.id = "cem-modal";
    pop.className = "cem-modal";
    pop.innerHTML = `<div class="cem-card" role="dialog" aria-modal="true" aria-labelledby="cem-titulo">
      <div class="cem-head">
        <h3 id="cem-titulo">${this.esc(titulo)}</h3>
        <button type="button" class="btn btn-fechar" onclick="CentralEmailApp.fecharModal()">Fechar</button>
      </div>
      <div class="cem-body">${topo || ""}<div id="cem-leitura" class="cem-previa"></div></div>
      <div class="cem-foot cem-foot-acoes">${extraRodape || ""}<button type="button" class="btn btn-primary" onclick="CentralEmailApp.copiar()">Copiar</button></div>
    </div>`;
    document.body.appendChild(pop);
    const caixa = document.getElementById("cem-leitura");
    if (caixa) caixa.innerHTML = texto;
    if (extraRodape && window.lucide && lucide.createIcons) lucide.createIcons();
  },

  async verTemplate(id) {
    const t = this.achar(id);
    if (!t) return;
    // Fila ainda não montada nesta sessão: abre já com o aviso e troca pela prévia do cliente real quando chegar.
    if (!(window.rawClientList || []).length || (Number(t.tag) === this.TAG_ENVIAR_NEX && !window._nexBagHydrated)) {
      this.abrirLeitura(t.nome, `<span style="color:#64748b;">Carregando os clientes da Fila para a prévia com um título real desta tag…</span>`, "");
    }
    const p = await this.previaTemplate(t);
    this.abrirLeitura(p.titulo, p.html, this.botaoExtrato(p.cliente) + this.botaoEnviarUm(t, p.cliente), this.seletorPrevia(t, p.cliente));
    // 30/12/2026 (Israel): o olhinho mostra também o anexo e o WhatsApp, igual à prévia da aprovação.
    const cx = document.getElementById("cem-leitura");
    if (cx && p.cliente) this.extrasPrevia(cx, t, p.cliente);
  },

  /* Clientes que se encaixam no template para escolher na prévia (olhinho): quem entra no Forçar envio
     (atraso igual ou maior que os dias do template); sem ninguém, os da mesma tag. Maior atraso primeiro. */
  listaPrevia(t) {
    // 30/12/2026 (Israel): suspensão e CEC usam a mesma lista da prévia da aprovação (antes vinha a categoria do atraso).
    if (this.ehSuspensao(t) || this.ehCec(t)) {
      const susp = this.ehSuspensao(t), dias = window.clientSuspensivaDias;
      return this.candidatosPrevia(t).filter((c) => c && c.customerId && c.saleId)
        .map((c) => ({ c, dias: susp && typeof dias === "function" ? (Number(dias(c)) || 0) : (Number(this.diasAtraso(c, t.tag)) || 0) }));
    }
    const tagDe = (c) => (t.tag === "todas" && typeof window.getFilaQueueGroup === "function" ? Number(window.getFilaQueueGroup(c)) : Number(t.tag));
    let lista = this.clientesDoTemplate(t, true).filter((c) => c && c.customerId && c.saleId);
    if (!lista.length && t.tag !== "todas") lista = this.clientesDaTag(t.tag).filter((c) => c && c.customerId && c.saleId);
    return lista
      .map((c) => ({ c, dias: Number(this.diasAtraso(c, tagDe(c))) || 0 }))
      .sort((a, b) => (b.dias - a.dias) || String(a.c.customerName || "").localeCompare(String(b.c.customerName || ""), "pt-BR"))
      .slice(0, 500);
  },

  seletorPrevia(t, atual) {
    if (!t || this.publicoDe(t).situacao !== "inadimplentes") return "";
    const lista = this.listaPrevia(t);
    this._previa = { id: t.id, lista: lista.map((x) => x.c) };
    if (!lista.length) return "";
    const chave = (c) => String(c.customerId) + "|" + String(c.saleId);
    const sel = atual ? chave(atual) : "";
    const opts = lista.map((x, i) => `<option value="${i}"${chave(x.c) === sel ? " selected" : ""}>${this.esc((x.c.customerName || "Sem nome") + " · título " + x.c.saleId + " · " + x.dias + " dias")}</option>`).join("");
    return `<div class="cem-previa-escolha" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:0 0 10px;">
      <label style="font-size:12px;font-weight:700;color:#105436;">Ver com o cliente (${lista.length} ${this.ehSuspensao(t) ? "com a tag Suspender" : "na categoria"})</label>
      <input type="search" class="cem-campo" placeholder="Buscar nome ou título" style="flex:1;min-width:160px;max-width:240px;" oninput="CentralEmailApp.filtrarPrevia(this)">
      <select class="cem-campo" style="flex:2;min-width:240px;" onchange="CentralEmailApp.trocarClientePrevia(this.value)">${opts}</select>
    </div>`;
  },

  filtrarPrevia(inp) {
    const sel = inp && inp.parentElement && inp.parentElement.querySelector("select");
    if (!sel) return;
    const q = this.norm(inp.value || "");
    let primeiro = null;
    Array.from(sel.options).forEach((o) => {
      const ok = !q || this.norm(o.textContent).indexOf(q) >= 0;
      o.hidden = !ok;
      if (ok && primeiro == null) primeiro = o;
    });
    if (q && primeiro && sel.selectedOptions[0] && sel.selectedOptions[0].hidden) {
      sel.value = primeiro.value;
      this.trocarClientePrevia(primeiro.value);
    }
  },

  /** Mantém a altura da caixa e esmaece o conteúdo enquanto a nova prévia é montada; devolve a função que solta. */
  segurarAltura(el) {
    if (!el) return () => {};
    el.style.minHeight = el.offsetHeight + "px";
    el.style.transition = "opacity .15s";
    el.style.opacity = "0.45";
    el.style.pointerEvents = "none";
    el.setAttribute("aria-busy", "true");
    return () => { el.style.minHeight = ""; el.style.opacity = ""; el.style.pointerEvents = ""; el.removeAttribute("aria-busy"); };
  },

  async trocarClientePrevia(indice) {
    const p = this._previa || {};
    const t = this.achar(p.id);
    const c = (p.lista || [])[Number(indice)];
    if (!t || !c) return;
    const caixa = document.getElementById("cem-leitura");
    // 30/12/2026 (Israel): troca o cliente sem a janela encolher e reabrir: mantém a altura e só esmaece o conteúdo.
    const soltar = this.segurarAltura(caixa);
    let html;
    try { html = await this.previaCliente(t, c); } finally { if (!html) soltar(); }
    if (!document.getElementById("cem-leitura")) return;
    document.getElementById("cem-leitura").innerHTML = html;
    soltar();
    this.extrasPrevia(document.getElementById("cem-leitura"), t, c);
    const tit = document.getElementById("cem-titulo");
    if (tit) tit.textContent = c.customerName || t.nome;
    const foot = document.querySelector("#cem-modal .cem-foot");
    if (foot) {
      foot.innerHTML = this.botaoExtrato(c) + this.botaoEnviarUm(t, c) + `<button type="button" class="btn btn-primary" onclick="CentralEmailApp.copiar()">Copiar</button>`;
      if (window.lucide && lucide.createIcons) lucide.createIcons();
    }
  },

  /** Monta a Fila se ainda não estiver na memória e espera (até 2 min) os clientes chegarem. */
  esperarFila(limiteMs) {
    if ((window.rawClientList || []).length) return Promise.resolve(true);
    this.carregarFilaParaPrevia();
    const inicio = Date.now();
    const limite = Number(limiteMs) || 120000;
    return new Promise((ok) => {
      const ver = () => {
        if ((window.rawClientList || []).length) return ok(true);
        if (Date.now() - inicio > limite) return ok(false);
        setTimeout(ver, 1000);
      };
      ver();
    });
  },

  /** Prévia do e-mail do template com um cliente real: primeiro quem recebe hoje por ele; senão, alguém da mesma
      tag na fila (maior atraso primeiro); sem ninguém na tag, o cliente de exemplo. Usada no olhinho e na aprovação. */
  // A tag "Enviar Nex" só reconhece os clientes com o histórico de NEX carregado: a prévia espera por ele.
  async esperarNex(t) {
    if (!t || Number(t.tag) !== this.TAG_ENVIAR_NEX || window._nexBagHydrated) return;
    if (typeof window.hydrateNexHistoryBag !== "function") return;
    try { await window.hydrateNexHistoryBag(); } catch (e) {}
  },

  /** 30/12/2026 (Israel): clientes que a prévia da aprovação deixa escolher (os da tag do template, sem repetir). */
  candidatosPrevia(t) {
    // Suspensão: só quem está com a tag "N dias - Suspender" na Fila (cláusula suspensiva), maior atraso primeiro.
    if (this.ehSuspensao(t)) {
      const aplica = window.clientAppliesClausulaSuspensiva, dias = window.clientSuspensivaDias;
      if (typeof aplica !== "function") return [];
      return (window.rawClientList || []).filter((c) => { try { return c && aplica(c); } catch (e) { return false; } })
        .sort((a, b) => ((Number(typeof dias === "function" ? dias(b) : 0) || 0) - (Number(typeof dias === "function" ? dias(a) : 0) || 0)) || String(a.customerName || "").localeCompare(String(b.customerName || ""), "pt-BR"))
        .slice(0, 400);
    }
    const vistos = new Set();
    return this.clientesDoTemplate(t).concat(this.clientesDaTag(t.tag)).filter((c) => {
      const k = String(c.customerId) + "-" + String(c.saleId);
      if (vistos.has(k)) return false;
      vistos.add(k);
      return true;
    });
  },

  async previaTemplate(t, escolhido) {
    try { await this.esperarFila(); } catch (e) {}
    await this.esperarNex(t);
    if (escolhido) return { titulo: escolhido.customerName || t.nome, html: await this.previaCliente(t, escolhido), cliente: escolhido };
    let c = this.ehSuspensao(t) ? this.candidatosPrevia(t)[0] : (this.clientesDoTemplate(t)[0] || this.clientesDaTag(t.tag)[0]);
    // 28/12/2026: a CEC precisa da data de entrega da NEX e do fim dos 30 dias. A prévia usa o primeiro cliente
    // que já tem NEX entregue registrada (antes pegava qualquer um e as datas saíam em branco "___").
    if (c && this.ehCec(t)) {
      const cands = this.clientesDoTemplate(t).concat(this.clientesDaTag(t.tag)).slice(0, 25);
      for (const x of cands) {
        const d = await this.garantirDatasNex(x);
        if (d && d.entrega) { c = x; break; }
      }
    }
    if (c) return { titulo: c.customerName || t.nome, html: await this.previaCliente(t, c), cliente: c };
    const assunto = this.semNegrito(this.aplicar(String(t.assunto || "").split("{{quadro_parcelas}}").join("").split("{{extrato}}").join(""), this.EXEMPLO));
    return {
      titulo: t.nome,
      html: `<span style="color:#b45309;font-weight:600;">${(window.rawClientList || []).length
          ? "Nenhum cliente nesta tag na Fila de hoje"
          : "A Fila não carregou (tente de novo em instantes)"}: prévia com dados de EXEMPLO, não use para conferir valores.</span><br><br>`
        + (assunto ? `<strong>${this.esc(assunto)}</strong><br><br>` : "")
        + this.modelos().envolver(t.layout, this.htmlEmail(t.corpo, this.EXEMPLO, this.PARCELAS_EXEMPLO), this.EXEMPLO, t.layoutTextos, t.layoutCores)
        + (this.temExtrato(t) ? `<br><br><span style="color:#105436;font-weight:700;">📎 Extrato em PDF anexado no envio</span>` : "")
    };
  },

  async verCliente(id, indice) {
    const t = this.achar(id);
    if (!t) return;
    const c = this.clientesDoTemplate(t)[indice];
    if (!c) return;
    return this.verClienteObj(t, c);
  },

  async verClienteObj(t, c) {
    this.abrirLeitura(c.customerName || t.nome, await this.previaCliente(t, c), this.botaoExtrato(c) + this.botaoEnviarUm(t, c));
  },

  /** Administrador: manda o e-mail deste template agora só para este cliente (no e-mail do Sienge). */
  botaoEnviarUm(t, c) {
    if (!t || !c || !this.podeTestar() || (t.status !== "aprovado" && t.status !== "pendente")) return "";
    // Back office: só o teste de um cliente (nunca o envio em massa).
    if (!this.souAdmin() && this.soManual(t)) return "";
    if (!this.souAdmin()) return `<button type="button" class="btn btn-secondary" title="Envia um TESTE deste template só para este cliente, no e-mail (e WhatsApp) do Sienge. Não conta como notificação." onclick="CentralEmailApp.forcarEnvio('${this.esc(t.id)}', { customerId: '${this.esc(c.customerId)}', saleId: '${this.esc(c.saleId)}' })"><i data-lucide="send" style="width:14px;height:14px;"></i> Enviar teste para este cliente</button>`;
    // Aguardando aprovação: o administrador pode testar com um cliente antes de aprovar (WeSend e WhatsApp incluídos).
    if (t.status === "pendente") return `<button type="button" class="btn btn-secondary" title="Template aguardando aprovação: envia um teste só para este cliente, no e-mail (e WhatsApp) do Sienge" onclick="CentralEmailApp.forcarEnvio('${this.esc(t.id)}', { customerId: '${this.esc(c.customerId)}', saleId: '${this.esc(c.saleId)}' })"><i data-lucide="send" style="width:14px;height:14px;"></i> Enviar teste para este cliente</button>`;
    return `<button type="button" class="btn btn-secondary" title="Enviar este e-mail agora só para este cliente, no e-mail cadastrado no Sienge" onclick="CentralEmailApp.forcarEnvio('${this.esc(t.id)}', { customerId: '${this.esc(c.customerId)}', saleId: '${this.esc(c.saleId)}' })"><i data-lucide="send" style="width:14px;height:14px;"></i> Enviar agora para este cliente</button>`;
  },

  async previaCliente(t, c) {
    try { await this.garantirUltimoPagamento([c]); } catch (e) {}
    if (this.ehCec(t)) { try { await this.garantirDatasNex(c); } catch (e) {} }
    const ctx = this.contextoCliente(c);
    const assunto = this.semNegrito(this.aplicar(String(t.assunto || "").split("{{quadro_parcelas}}").join("").split("{{extrato}}").join(""), ctx));
    const dest = this.destinatarios(t, c);
    const cab = "Cliente: " + this.esc(c.customerName || "") + (c.saleId ? " · título " + this.esc(c.saleId) : "") + "<br>"
      + "De: " + this.esc(this.rotuloCaixa(t.remetente)) + "<br>"
      + (dest.para.length ? "Para: " + this.esc(dest.para.join(", ")) + "<br>" : (t.destino === "fixo" ? "" : "Para: e-mail do cliente no Sienge<br>"))
      + (dest.cc.length ? "Cópia: " + this.esc(dest.cc.join(", ")) + "<br>" : "");
    return `<span style="color:#64748b;">${cab}</span><br>` + (assunto ? `<strong>${this.esc(assunto)}</strong><br><br>` : "")
      + this.modelos().envolver(t.layout, this.htmlEmail(t.corpo, ctx, this.parcelasDe(c)), ctx, t.layoutTextos, t.layoutCores)
      + this.anexosPrevia(t, c, ctx);
  },

  // Anexos que vão no envio (07/12/2026: a prévia do cliente mostrava só o extrato; faltavam a NEX e o boleto).
  anexosPrevia(t, c, ctx) {
    const sid = this.esc(ctx.titulo || (c && c.saleId) || "");
    const inad = this.publicoDe(t).situacao === "inadimplentes";
    let out = "";
    if (this.temBoleto(t) && inad) {
      out += `<br><span style="color:#1d4ed8;font-weight:700;">📎 Boleto ${sid}.pdf (${t.anexarBoletoValido ? "2ª via válida" : ""}${t.anexarBoletoValido && t.gerarBoleto ? " ou " : ""}${t.gerarBoleto ? "gerado no envio" : ""})</span>`;
    }
    if (this.temExtrato(t)) out += `<br><span style="color:#105436;font-weight:700;">📎 Extrato ${sid}.pdf</span>`;
    if (t.wesend && t.anexarNex && inad) {
      out += `<br><span style="color:#c2410c;font-weight:700;">📎 Notificação extrajudicial ${sid}.pdf (gerada e anexada no envio pela WeSend)</span>`
        + (c ? ` <button type="button" class="btn btn-outline btn-sm" style="margin-left:6px;padding:2px 10px;font-size:12px;" onclick="CentralEmailApp.verNexPrevia('${this.esc(c.customerId)}','${this.esc(c.saleId)}', this)">Ver a NEX</button>` : "");
    }
    return out ? "<br>" + out : "";
  },

  /** Gera agora a NEX deste cliente (a mesma que vai anexa) e abre o PDF numa aba nova. Não grava nada. */
  async verNexPrevia(customerId, saleId, btn) {
    const c = (window.rawClientList || []).find((x) => String(x.customerId) === String(customerId) && String(x.saleId) === String(saleId))
      || { customerId, saleId };
    const txt = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "Gerando…"; }
    try {
      const nex = await this.prepararNex(c);
      if (!nex.b64) { alert(nex.erro || "A NEX não foi gerada."); return; }
      const bin = atob(nex.b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      window.open(url, "_blank");
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = txt; }
    }
  },

  async copiar() {
    const caixa = document.getElementById("cem-leitura");
    if (!caixa) return;
    const html = caixa.innerHTML;
    const texto = caixa.innerText;
    try {
      if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([texto], { type: "text/plain" }) })]);
      } else if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(texto);
      }
    } catch (e) {}
  },

  /* ---------- Envio automático das réguas ligadas ----------
     Quando a fila do dia está carregada, manda ao servidor os clientes de cada régua aprovada e ligada.
     O servidor monta o e-mail pelo template aprovado, anexa o extrato e envia; um envio por régua, cliente e título por dia.
     Só roda na produção: os ambientes de teste usam dados reais e não podem mandar e-mail para cliente. */
  hojeIso() {
    return this.iso(new Date());
  },

  naProducao() {
    // 31/12/2026: o Integra mudou para integra-mouraleite.vercel.app e a régua automática parou de rodar (só o endereço
    // antigo contava como produção). Vale o endereço novo; o antigo continua valendo enquanto existir.
    const h = String(location.hostname || "").toLowerCase();
    return h === "integra-mouraleite.vercel.app" || h === "crm-gestao.vercel.app";
  },

  async lerEnviosDoDia() {
    if (!window.DadosNucleo) return {};
    const mapa = {};
    try {
      const envios = await window.DadosNucleo.tabela("central_email_envios").listar({ filtros: [["dia", "eq", this.hojeIso()]] });
      const testes = {};
      envios.forEach((v) => {
        // Teste da WeSend não conta como envio ao cliente: ele continua na fila e recebe a notificação de verdade depois.
        const k = v.templateId + "|" + v.customerId + "|" + v.titulo;
        if (v.teste) { (testes[k] = testes[k] || []).push(v); return; }
        mapa[k] = v;
      });
      this.state.testesDoDia = testes;
    } catch (e) {
      console.warn("[Central e-mail] envios do dia", e);
    }
    this.state.envios = mapa;
    return mapa;
  },

  /* 30/12/2026 (Israel): cadência entre templates da mesma tag (5 → 15 → 25). Ver central-email-cadencia.js. */
  grupoCadencia(t) {
    const C = window.CentralEmailCadencia;
    if (!C) return [];
    return C.grupo(t, this.state.templates || [], (x) => this.gatilhoDe(x), (x) => this.publicoDe(x).situacao);
  },

  /** Envios dos últimos dias dos templates de cadência: { "customerId|titulo": [{ templateId, dia }] }. */
  async historicoCadencia(grupos) {
    const C = window.CentralEmailCadencia;
    const ids = [...new Set((grupos || []).flat().map((x) => String(x.id)))];
    const mapa = {};
    if (!C || !ids.length || !window.DadosNucleo) return mapa;
    const desde = new Date(Date.parse(this.hojeIso() + "T12:00:00Z") - C.JANELA_HIST * 864e5).toISOString().slice(0, 10);
    const envios = await window.DadosNucleo.tabela("central_email_envios").listar({
      colunas: "template_id,customer_id,titulo,dia,status,extra",
      filtros: [["template_id", "in", "(" + ids.map((i) => '"' + i + '"').join(",") + ")"], ["dia", "gte", desde], ["status", "eq", "enviado"]]
    });
    envios.forEach((v) => {
      if (!v || v.teste) return;
      const k = String(v.customerId) + "|" + String(v.titulo);
      (mapa[k] = mapa[k] || []).push({ templateId: v.templateId, dia: v.dia });
    });
    return mapa;
  },

  /* 31/12/2026 (Israel): prioridade entre réguas e intervalo mínimo entre comunicados (central-email-prioridade.js). */
  async lerConfigRegua(fresco) {
    const P = window.CentralEmailPrioridade;
    if (!P) return null;
    if (!fresco && this._cfgRegua && Date.now() - this._cfgReguaEm < 5 * 60 * 1000) return this._cfgRegua;
    let v = null;
    try {
      const snap = await window.DadosNucleo.lerConfig("central_email_regua");
      const existe = snap && (typeof snap.exists === "function" ? snap.exists() : snap.exists);
      v = existe ? snap.data() : null;
    } catch (e) { console.warn("[Central e-mail] config da régua", e); }
    this._cfgRegua = P.config(v);
    this._cfgReguaEm = Date.now();
    return this._cfgRegua;
  },

  /** Templates de régua que vão ao cliente (cobrança): entram na prioridade e no intervalo. */
  templatesDeCobranca() {
    return (this.state.templates || []).filter((t) => t && this.publicoDe(t).situacao === "inadimplentes" && t.destino !== "fixo");
  },

  /** Comunicados de cobrança dos últimos `dias` dias: { customerId: [{ templateId, dia }] }. null se não leu. */
  async historicoCobranca(dias) {
    const ids = this.templatesDeCobranca().map((t) => String(t.id));
    const mapa = {};
    if (!ids.length) return mapa;
    if (!window.DadosNucleo) return null;
    const desde = new Date(Date.parse(this.hojeIso() + "T12:00:00Z") - Math.max(1, Number(dias) || 1) * 864e5).toISOString().slice(0, 10);
    const envios = await window.DadosNucleo.tabela("central_email_envios").listar({
      colunas: "template_id,customer_id,titulo,dia,status,extra",
      filtros: [["template_id", "in", "(" + ids.map((i) => '"' + i + '"').join(",") + ")"], ["dia", "gte", desde], ["status", "eq", "enviado"]]
    });
    envios.forEach((v) => {
      if (!v || v.teste || !v.customerId) return;
      (mapa[String(v.customerId)] = mapa[String(v.customerId)] || []).push({ templateId: v.templateId, dia: v.dia });
    });
    return mapa;
  },

  /** Motivo do adiamento de hoje na régua ("prioridade" | "intervalo") ou "". */
  adiadoHoje(t, c) {
    const a = this.state.adiadosHoje;
    if (!a || a.dia !== this.hojeIso()) return "";
    return a.mapa[t.id + "|" + String(c.customerId || "") + "|" + String(c.saleId || "")] || "";
  },

  envioDe(t, c) {
    const m = this.state.envios || {};
    return m[t.id + "|" + String(c.customerId || "") + "|" + String(c.saleId || "")] || null;
  },

  /** Fila de cobrança na memória; se ainda não veio nesta sessão, lê a fila pronta do dia. */
  async garantirFila() {
    if ((window.rawClientList || []).length) return true;
    if (typeof window.carregarFilaProntaDoDia !== "function") return false;
    try {
      const rows = await window.carregarFilaProntaDoDia();
      if (Array.isArray(rows) && rows.length && !(window.rawClientList || []).length) {
        window.rawClientList = rows;
        try { window.dispatchEvent(new Event("integra:fila-pronta")); } catch (e) {}
      }
    } catch (e) { console.warn("[Central e-mail] fila pronta", e); }
    return (window.rawClientList || []).length > 0;
  },

  /** A tag "Enviar Nex" depende do histórico de NEX: sem ele, ninguém entra (para não pegar quem já recebeu). */
  async garantirHistoricoNex(templates) {
    if (window._nexBagHydrated || typeof window.hydrateNexHistoryBag !== "function") return;
    if (!(templates || []).some((t) => Number(t && t.tag) === this.TAG_ENVIAR_NEX)) return;
    try { await window.hydrateNexHistoryBag(); } catch (e) { console.warn("[Central e-mail] histórico de NEX", e); }
  },

  async dispararDoDia() {
    if (this._disparando || this._forcando || !this.naProducao()) return;
    // 31/12/2026 (Israel): sem a Fila de Cobrança aberta, usa a fila pronta do dia (antes a régua só rodava se alguém abrisse a fila).
    if (!(await this.garantirFila())) return;
    // A carteira na memória tem o atraso do dia em que foi carregada. Com o navegador aberto na virada do dia, ela
    // ainda é a de ontem (cliente com X dias ontem continua com X): não dispara até a carteira ser carregada de novo.
    if (this._carteiraRef !== window.rawClientList) {
      this._carteiraRef = window.rawClientList;
      this._carteiraDia = this.hojeIso();
    }
    if (this._carteiraDia !== this.hojeIso()) return;
    const chave = "crm_cem_disparo_" + this.hojeIso();
    const chave41 = "crm_cem_41_" + this.hojeIso();
    const forcar41 = this.excecao41Hoje();
    try {
      if (!forcar41 && Number(localStorage.getItem(chave) || 0) > Date.now() - 30 * 60 * 1000) return;
      if (forcar41 && localStorage.getItem(chave41) === "1") return;
    } catch (e) {}
    this._disparando = true;
    try {
      if (!this.state.pronto) await this.carregar();
      await this.sincronizarTags();
      // Janela de envio do template (padrão: dias úteis, 8h às 18h). Fora dela, a régua espera.
      const J = window.CentralEmailJanela;
      // Disparo manual (e adimplentes/quitados/ativos) não entra na régua do dia.
      const ligados = this.state.templates.filter((t) => t.status === "aprovado" && t.ativo && this.gatilhoDe(t) === "dias_vencido" && (!J || J.podeEnviar(t).ok));
      try { await this.dispararEventosDoDia(); } catch (e) { console.warn("[Central e-mail] eventos do dia", e); }
      if (!ligados.length) return;
      // 30/12/2026: antes o disparo rodava sem o histórico de NEX e o template de início de contrato saía vazio.
      await this.garantirHistoricoNex(ligados);
      const feitos = await this.lerEnviosDoDia();
      const itens = [];
      const pares = [];
      // 30/12/2026 (Israel): templates em cadência (ex.: 5 → 15 → 25) esperam 10 dias entre um passo e o próximo e,
      // depois do Forçar envio, o passo seguinte alcança quem já passou do dia exato. Sem histórico, vale o dia exato.
      const C = window.CentralEmailCadencia;
      const grupos = {};
      ligados.forEach((t) => { const g = this.grupoCadencia(t); if (g.length) grupos[t.id] = g; });
      let histCad = null;
      if (Object.keys(grupos).length) {
        try { histCad = await this.historicoCadencia(Object.values(grupos)); } catch (e) { console.warn("[Central e-mail] cadência", e); }
      }
      // 31/12/2026 (Israel): prioridade entre réguas e intervalo mínimo entre comunicados ao mesmo cliente.
      const Pz = window.CentralEmailPrioridade;
      const cfgRegua = Pz ? await this.lerConfigRegua() : null;
      let histCob = null;
      if (Pz) {
        try { histCob = await this.historicoCobranca(cfgRegua.intervaloMinimoDias + cfgRegua.janelaAlcanceDias + 1); } catch (e) { console.warn("[Central e-mail] histórico de comunicados", e); }
        if (!histCob) return; // sem o histórico não dá para garantir o intervalo: espera a próxima rodada
      }
      // Régua adiada (prioridade/intervalo) alcança, por alguns dias depois do dia exato, quem esteve bloqueado.
      const alcancados = (t) => {
        if (!Pz || Number(t.tag) === this.TAG_ENVIAR_NEX || Number(t.tag) === this.tagReenviar()) return [];
        return this.clientesDoTemplate(t, true).filter((c) => {
          const tag = t.tag === "todas" && typeof window.getFilaQueueGroup === "function" ? Number(window.getFilaQueueGroup(c)) : Number(t.tag);
          return Pz.alcancaAdiado(t, this.diasAtraso(c, tag), histCob[String(c.customerId)] || [], this.hojeIso(), cfgRegua);
        });
      };
      const clientesDoDia = (t) => {
        const g = grupos[t.id];
        // 30/12/2026 (Israel): no dia do disparo inicial a régua faz o que o Forçar envio faria (atraso igual ou maior
        // que o do template); em cadência, cada cliente só recebe o comunicado mais próximo do atraso dele.
        if (t.disparoInicial && t.disparoInicial === this.hojeIso()) {
          const todos = this.clientesDoTemplate(t, true);
          if (!g) return todos;
          if (!histCad) return [];
          return todos.filter((c) => C.forcarPode(t, g, this.diasAtraso(c, Number(t.tag)), histCad[String(c.customerId) + "|" + String(c.saleId)] || [], this.hojeIso()));
        }
        if (!g) {
          const exatos = this.clientesDoTemplate(t);
          const ja = new Set(exatos.map((c) => String(c.customerId) + "|" + String(c.saleId)));
          return exatos.concat(alcancados(t).filter((c) => !ja.has(String(c.customerId) + "|" + String(c.saleId))));
        }
        if (!histCad) return []; // sem o histórico não dá para respeitar o intervalo: espera a próxima rodada
        const exatos = new Set(this.clientesDoTemplate(t).map((c) => String(c.customerId) + "|" + String(c.saleId)));
        return this.clientesDoTemplate(t, true).filter((c) => {
          const k = String(c.customerId) + "|" + String(c.saleId);
          return C.reguaPode(t, g, this.diasAtraso(c, Number(t.tag)), histCad[k] || [], this.hojeIso(), exatos.has(k));
        });
      };
      ligados.forEach((t) => {
        clientesDoDia(t).forEach((c) => {
          if (!c || !c.customerId || !c.saleId) return;
          const v = feitos[t.id + "|" + String(c.customerId) + "|" + String(c.saleId)];
          if (v && v.status === "enviado") return;
          pares.push([t, c]);
        });
      });
      if (Pz && pares.length) {
        const esc = Pz.escolher(pares.map((p) => ({ t: p[0], c: p[1] })), { hoje: this.hojeIso(), historico: histCob, config: cfgRegua });
        const adiados = {};
        esc.adiados.forEach((a) => { adiados[a.par.t.id + "|" + String(a.par.c.customerId) + "|" + String(a.par.c.saleId)] = a.motivo; });
        this.state.adiadosHoje = { dia: this.hojeIso(), mapa: adiados };
        pares.length = 0;
        esc.enviar.forEach((p) => pares.push([p.t, p.c]));
        if (!pares.length) return;
      }
      // {{ultimo_pagamento}} com a data real também para quem pagou há mais de 30 dias (só templates que usam a variável).
      const usaUltPag = (t) => /\{\{ultimo_pagamento\}\}/.test(String(t.corpo || "") + String(t.assunto || ""));
      try { await this.garantirUltimoPagamento(pares.filter((p) => usaUltPag(p[0])).map((p) => p[1])); } catch (e) {}
      // operador: dono da carteira do título; a ocorrência do envio fica na agenda dele com a data de retorno.
      // Template WeSend com NEX anexa: o PDF da notificação de cada cliente é gerado aqui.
      try { localStorage.setItem(chave, String(Date.now())); } catch (e) {}
      const montados = await this.itensComNex(pares);
      montados.itens.forEach((x) => itens.push(x));
      const nexDe = montados.nexDe;
      // Com PDF da NEX o pedido fica grande: lotes de 2.
      // Com NEX ou boleto (o Sienge gera e registra o boleto) o pedido demora: lotes de 2.
      const comBoleto = new Set(ligados.filter((t) => this.temBoleto(t)).map((t) => t.id));
      const lote = itens.some((x) => x.nexPdf || comBoleto.has(x.templateId)) ? 2 : 8;
      let mudouTag = false;
      let enviou41 = false;
      const auth = window.MouraAuth;
      const token = auth && typeof auth.getIntegraToken === "function" ? await auth.getIntegraToken() : "";
      const headers = { "Content-Type": "application/json" };
      if (token) headers["X-Integra-Token"] = token;
      for (let i = 0; i < itens.length; i += lote) {
        try {
          const res = await fetch("/api/central-email-enviar", { method: "POST", headers, body: JSON.stringify({ itens: itens.slice(i, i + lote) }) });
          if (res.status === 503) break;
          const body = await res.json().catch(() => null);
          const resultados = (body && body.resultados) || [];
          for (const r of resultados) {
            const n = r && r.status === "enviado" && r.nex ? nexDe[r.templateId + "|" + r.customerId + "|" + r.titulo] : null;
            if (n) await this.registrarNex(n.c, n.nex, r.envioId);
          }
          for (const r of resultados) {
            if (!r || (r.status !== "enviado" && r.status !== "ja-enviado") || !this.templateEhReenviar(r.templateId)) continue;
            await this.marcarAlterarSubjudice(r.customerId, r.titulo);
            mudouTag = true;
            enviou41 = true;
          }
        } catch (e) {
          console.warn("[Central e-mail] envio", e);
        }
      }
      if (forcar41 && enviou41) {
        try { localStorage.setItem(chave41, "1"); } catch (e) {}
      }
      if (itens.length) await this.lerEnviosDoDia();
      if (mudouTag && typeof loadDashboardData === "function" && window.AppState && AppState.defaultersLoaded && !window._isDefaultersLoading) {
        try { loadDashboardData(false); } catch (e) {}
      }
      if (document.getElementById("central-email-root") && this.state.aba === "fila") this.render();
      if (document.getElementById("regua-email-templates")) this.pintarPainelRegua();
    } finally {
      this._disparando = false;
    }
  },

  /* 18/12/2026: eventos Compra e Quitação na régua do dia. Para cada template aprovado e ligado, lista os
     contratos com o evento no período (janelaEvento) e manda para quem ainda não recebeu. O servidor confere de
     novo o evento e o "uma vez por contrato". */
  async dispararEventosDoDia() {
    const J = window.CentralEmailJanela;
    const lista = this.state.templates.filter((t) => t.status === "aprovado" && t.ativo && this.ehEvento(t) && (!J || J.podeEnviar(t).ok));
    if (!lista.length) return;
    // No máximo a cada 30 minutos por navegador (a lista da compra vem do Sienge).
    const chave = "crm_cem_eventos_" + this.hojeIso();
    try {
      if (Number(localStorage.getItem(chave) || 0) > Date.now() - 30 * 60 * 1000) return;
      localStorage.setItem(chave, String(Date.now()));
    } catch (e) {}
    const feitos = await this.lerEnviosDoDia();
    for (const t of lista) {
      let r;
      try { r = await this.publicoDoEstoque(t); } catch (e) { console.warn("[Central e-mail] evento", t.nome, e); continue; }
      const itens = (r.clientes || [])
        .filter((c) => c && c.customerId && c.titulo)
        .filter((c) => { const v = feitos[t.id + "|" + String(c.customerId) + "|" + String(c.titulo)]; return !(v && v.status === "enviado"); })
        .map((c) => ({ templateId: t.id, customerId: String(c.customerId), titulo: String(c.titulo), ctx: this.contextoEstoque(c), parcelas: [], operador: "" }));
      for (let i = 0; i < itens.length; i += 8) {
        try {
          const res = await this.chamarRota("/api/central-email-enviar", { itens: itens.slice(i, i + 8) });
          if (res.status === 503 || res.status === 403) break;
        } catch (e) { console.warn("[Central e-mail] envio do evento", e); }
      }
    }
  },

  /* Disparar agora (administrador) para adimplentes, quitados ou ativos: a lista vem da Posição de Estoque
     (servidor) e só libera com o batimento de hoje fechado. Sem o batimento fechado, o administrador pode
     disparar mesmo assim, com confirmação (o servidor confere o perfil). Sai só pelo e-mail comum. */
  async dispararEstoque(t) {
    const avisar = (msg) => (typeof window.mouraAlert === "function" ? window.mouraAlert(msg) : alert(msg));
    const confirmar = async (msg) => (typeof window.mouraConfirm === "function" ? window.mouraConfirm(msg) : confirm(msg));
    if (this._disparando || this._forcando) return avisar("Já existe um envio em andamento. Aguarde terminar.");
    this._forcando = true;
    let lista;
    try {
      this.progresso("abrir", { titulo: "Disparar \"" + t.nome + "\"", total: 1, sub: "Lendo a Posição de Estoque…" });
      lista = await this.publicoDoEstoque(t);
    } catch (e) {
      this._forcando = false;
      this.progresso("fechar");
      return avisar("Não consegui ler a Posição de Estoque: " + ((e && e.message) || e));
    }
    this.progresso("fechar");
    this._forcando = false;
    const bat = lista.batimento || {};
    let semBatimento = false;
    if (!bat.fechado) {
      const motivo = bat.data !== bat.hoje
        ? "O batimento de hoje da Posição de Estoque ainda não rodou."
        : "O batimento de hoje da Posição de Estoque ainda não fechou" + (bat.pendentesN ? " (" + bat.pendentesN + " pendência(s))" : "") + ".";
      const ok = await confirmar(motivo + "\n\nAdimplentes e quitados só devem receber com o batimento fechado. Disparar mesmo assim (fica registrado que saiu sem o batimento fechado)?");
      if (!ok) return;
      semBatimento = true;
    }
    const clientes = lista.clientes || [];
    if (!clientes.length) return avisar(this.ehEvento(t)
      ? "Nenhum contrato com o evento \"" + this.rotuloEvento(t.gatilho) + "\" entre " + this.dataBr((lista.janela || {}).de) + " e " + this.dataBr((lista.janela || {}).ate) + " no recorte deste template (só contam os eventos depois que a régua foi aprovada/ligada)."
      : "Nenhum cliente " + this.rotuloSituacao(this.publicoDe(t).situacao).toLowerCase() + " no recorte deste template.");
    const semEmail = t.destino === "fixo" ? 0 : clientes.filter((c) => !(c.emails || []).length).length;
    const pergunta = this.textoConfirmacaoEnvio(t, clientes.length, {
      publico: this.resumoPublico(t),
      semEmail,
      repeticao: this.frequenciaDe(t) === "unico" ? "Disparo único: quem já recebeu este template não recebe de novo." : "Recorrente: quem recebeu há menos de " + this.intervaloDe(t) + " dia(s) fica de fora."
    });
    if (!(await confirmar(pergunta))) return;
    const itens = clientes.map((c) => ({
      templateId: t.id, customerId: c.customerId, titulo: c.titulo, ctx: this.contextoEstoque(c), parcelas: [], operador: ""
    }));
    this._forcando = true;
    const cont = { enviado: 0, ja: 0, erro: 0, erros: [] };
    this.progresso("abrir", { titulo: "Enviando \"" + t.nome + "\"", total: itens.length, sub: "Enviando…" });
    try {
      const lote = 8;
      for (let i = 0; i < itens.length; i += lote) {
        this.progresso("atualizar", { feitos: i, total: itens.length, sub: "Enviando " + Math.min(i + lote, itens.length) + " de " + itens.length + "… não feche esta tela.", cont });
        try {
          const r = await this.chamarRota("/api/central-email-enviar", { itens: itens.slice(i, i + lote), forcar: true, semBatimento });
          if (!r.ok) {
            cont.erro += itens.slice(i, i + lote).length;
            cont.erros.push((r.body && r.body.error) || ("HTTP " + r.status));
            if (r.status === 503 || r.status === 403) break;
            continue;
          }
          for (const x of (r.body && r.body.resultados) || []) {
            if (x.status === "enviado") cont.enviado++;
            else if (x.status === "ja-enviado" || x.status === "enviado-antes") cont.ja++;
            else { cont.erro++; if (x.erro) cont.erros.push(x.erro); }
          }
        } catch (e) {
          cont.erro += itens.slice(i, i + lote).length;
          cont.erros.push((e && e.message) || String(e));
        }
        this.progresso("atualizar", { feitos: Math.min(i + lote, itens.length), total: itens.length, cont });
      }
      await this.lerEnviosDoDia();
    } finally {
      this._forcando = false;
      this.progresso("fechar");
    }
    const unicos = cont.erros.filter((e, i, a) => e && a.indexOf(e) === i).slice(0, 3);
    avisar("Disparo de \"" + t.nome + "\": " + cont.enviado + " enviado(s)"
      + (cont.ja ? ", " + cont.ja + " já tinham recebido" : "") + (cont.erro ? ", " + cont.erro + " com erro" : "") + "."
      + (unicos.length ? "\n\nErros: " + unicos.join(" | ") : "") + "\n\nO acompanhamento mostra cada envio.");
    if (document.getElementById("central-email-root")) this.render();
  },

  /* Suspensão efetivada (modal "Suspender contrato"): manda o e-mail do template de suspensão aprovado e ligado,
     pela WeSend, com a carta de suspensão anexa. Devolve { status: "enviado" | "sem-template" | "erro", ... }. */
  async enviarSuspensao(o) {
    o = o || {};
    try {
      if (!this.state.pronto) await this.carregar();
    } catch (e) {}
    const lista = (this.state.templates || []).filter((t) => t && t.status === "aprovado" && t.ativo && this.ehSuspensao(t));
    lista.sort((a, b) => String(b.aprovadoEm || "").localeCompare(String(a.aprovadoEm || "")));
    const t = lista[0];
    if (!t) return { status: "sem-template", erro: "Nenhum template de suspensão aprovado e ligado na Central de e-mail." };
    const cid = String(o.customerId || "");
    const sid = String(o.saleId || "");
    const c = (window.rawClientList || []).find((x) => x && String(x.customerId) === cid && String(x.saleId) === sid)
      || Object.assign({ customerId: cid, saleId: sid }, o.cliente || {});
    const ctx = this.contextoCliente(c);
    delete ctx.titulo;
    if (o.contrato) ctx.contrato = String(o.contrato);
    let cartaPdf = "";
    if (o.cartaFile) {
      cartaPdf = await new Promise((ok) => {
        const fr = new FileReader();
        fr.onload = () => ok(String(fr.result || "").split(",")[1] || "");
        fr.onerror = () => ok("");
        fr.readAsDataURL(o.cartaFile);
      });
    }
    if (!cartaPdf) return { status: "erro", erro: "A carta de suspensão em PDF não ficou pronta para anexar." };
    const item = { templateId: t.id, customerId: cid, titulo: sid, ctx, parcelas: this.parcelasDe(c) || [], operador: String(c.assignedOperator || ""), costCenterId: String(c.costCenterId || ""), cartaPdf };
    try {
      const r = await this.chamarRota("/api/central-email-enviar", { itens: [item], evento: "suspensao" });
      const res = r && r.body && Array.isArray(r.body.resultados) ? r.body.resultados[0] : null;
      if (!r.ok || !res) throw new Error((r.body && r.body.error) || ("HTTP " + r.status));
      if (res.status !== "enviado") return { status: "erro", erro: res.erro || res.motivo || res.status, template: t.nome };
      return { status: "enviado", envioId: res.envioId, template: t.nome };
    } catch (e) {
      return { status: "erro", erro: String((e && e.message) || e).slice(0, 200), template: t.nome };
    }
  },

  /* 21/12/2026: CEC gerada (botão "Gerar CEC" da ficha): manda pelo template de CEC aprovado e ligado, pela WeSend,
     com a CEC em PDF anexa (e WhatsApp, se o template tiver). Sem template ligado não manda nada.
     Devolve { status: "enviado" | "sem-template" | "sub-judice" | "erro", ... }. */
  async enviarCec(o) {
    o = o || {};
    try {
      if (!this.state.pronto) await this.carregar();
    } catch (e) {}
    const lista = (this.state.templates || []).filter((t) => t && t.status === "aprovado" && t.ativo && this.ehCec(t));
    lista.sort((a, b) => String(b.aprovadoEm || "").localeCompare(String(a.aprovadoEm || "")));
    const t = lista[0];
    if (!t) return { status: "sem-template", erro: "Nenhum template de CEC aprovado e ligado na Central de e-mail." };
    const cid = String(o.customerId || "");
    const sid = String(o.saleId || "");
    const c = (window.rawClientList || []).find((x) => x && String(x.customerId) === cid && String(x.saleId) === sid)
      || Object.assign({ customerId: cid, saleId: sid }, o.cliente || {});
    // Sub judice não recebe carta interna pelo Integra (mesma regra da NEX).
    if (typeof window.clientIsSubjudice === "function" ? window.clientIsSubjudice(c) : (c.subjudice === "S" || c.subjudice === true)) {
      return { status: "sub-judice", erro: "Cliente sub judice: a CEC não sai pela WeSend." };
    }
    try { await this.garantirDatasNex(c); } catch (e) {}
    const ctx = this.contextoCliente(c);
    delete ctx.titulo;
    if (o.contrato) ctx.contrato = String(o.contrato);
    let cartaPdf = "";
    if (o.cartaFile) {
      cartaPdf = await new Promise((ok) => {
        const fr = new FileReader();
        fr.onload = () => ok(String(fr.result || "").split(",")[1] || "");
        fr.onerror = () => ok("");
        fr.readAsDataURL(o.cartaFile);
      });
    }
    if (!cartaPdf) return { status: "erro", erro: "A CEC em PDF não ficou pronta para anexar." };
    const item = { templateId: t.id, customerId: cid, titulo: sid, ctx, parcelas: this.parcelasDe(c) || [], operador: String(c.assignedOperator || ""), costCenterId: String(c.costCenterId || ""), cartaPdf };
    try {
      const r = await this.chamarRota("/api/central-email-enviar", { itens: [item], evento: "cec" });
      const res = r && r.body && Array.isArray(r.body.resultados) ? r.body.resultados[0] : null;
      if (!r.ok || !res) throw new Error((r.body && r.body.error) || ("HTTP " + r.status));
      if (res.status !== "enviado") return { status: "erro", erro: res.erro || res.motivo || res.status, template: t.nome };
      return { status: "enviado", envioId: res.envioId, template: t.nome, whats: !!t.wesendWhats };
    } catch (e) {
      return { status: "erro", erro: String((e && e.message) || e).slice(0, 200), template: t.nome };
    }
  },

  /* Suspensão: quando o e-mail da WeSend é entregue, o laudo (carimbos do tempo) sobe para a unidade no Sienge.
     O servidor marca o envio (laudoSiengeEm) para não subir de novo. */
  async laudosSuspensaoParaSienge() {
    if (typeof window.nexLaudoWesendArquivo !== "function" || typeof window.nexUploadToSiengeUnit !== "function") return;
    if (this._laudosSusp) return;
    this._laudosSusp = true;
    const tent = (this._tentLaudo = this._tentLaudo || {});
    const pode = (k) => { if (tent[k] && Date.now() - tent[k] < 10 * 60 * 1000) return false; tent[k] = Date.now(); return true; };
    try {
      // 30/12/2026 (Israel): com os selos, sobem dois arquivos — o laudo do e-mail (mesmo se não entregue: o selo da
      // devolução é prova) e os carimbos do WhatsApp (quando lido, ou entregue há mais de 24 h).
      const comSelos = (e) => (Array.isArray(e.carimbos) ? e.carimbos : []).some((x) => x && x.carimbo);
      // 30/12/2026 (Israel): sobe com os 3 selos (lido) ou, sem leitura, 3 dias úteis depois da entrega.
      const tresUteis = (iso) => {
        const C = window.BrCalendar;
        if (!iso || !C || typeof C.addBusinessDaysIso !== "function") return !!iso && Date.now() - new Date(iso).getTime() > 5 * 86400000;
        return C.todayIsoSP(new Date()) >= C.addBusinessDaysIso(C.todayIsoSP(new Date(iso)), 3);
      };
      const lista = (this.acomp().lista || []).filter((e) => e && (e.evento === "suspensao" || e.evento === "cec") && e.canal === "wesend" && (e.primeiraAbertura || e.leituraConfirmadaEm || tresUteis(e.entregaEm) || (e.naoEntregueEm && comSelos(e))) && e.wesendEmailId && !e.laudoSiengeEm && e.customerId && e.titulo);
      const listaW = typeof JSZip === "undefined" ? [] : (this.acomp().lista || []).filter((e) => {
        const w = e && e.whats;
        if (!w || !(e.evento === "suspensao" || e.evento === "cec" || (e.canal === "wesend" && e.nex)) || e.whatsSiengeEm || !e.customerId || !e.titulo || !(Number(w.selos) > 0)) return false;
        return !!w.lidoEm || tresUteis(w.entregueEm);
      });
      for (const e of listaW) {
        if (!pode("w:" + e.id)) continue;
        try {
          const r = await this.chamarApi({ carimbosWhats: String(e.id) });
          const arqs = (r.ok && r.body && r.body.arquivos) || [];
          if (!arqs.length) continue;
          const zip = new JSZip();
          arqs.forEach((f) => zip.file(f.nome, f.base64, { base64: true }));
          // 30/12/2026 (Israel): nome no Sienge "SELO WHATSAPP WESEND CEC-SUSPENSAO" (ou "... NEX" quando é notificação).
          const ehNex = !(e.evento === "suspensao" || e.evento === "cec");
          const compl = ehNex ? "NEX" : "CEC-SUSPENSAO";
          const nome = "SELO WHATSAPP WESEND " + compl + " " + e.titulo + ".zip";
          const file = new File([await zip.generateAsync({ type: "blob" })], nome, { type: "application/zip" });
          const item = r.body.unidade ? { titulo: String(e.titulo), unitLabel: r.body.unidade } : null;
          const sent = await window.nexUploadToSiengeUnit(String(e.customerId), String(e.titulo), file, ["=SELO WHATSAPP WESEND " + compl], item, ehNex ? "nex-whats" : "suspensao-whats");
          await this.chamarApi({ laudoSienge: String(e.id), canal: "whats", nome: String((sent && sent.fileName) || nome) });
          e.whatsSiengeEm = new Date().toISOString();
        } catch (err) { console.warn("[Central e-mail] selos do WhatsApp no Sienge", err); }
      }
      for (const e of lista) {
        if (!pode("e:" + e.id)) continue;
        try {
          const arq = await window.nexLaudoWesendArquivo(e.id, e.titulo, { completo: true });
          const cec = e.evento === "cec";
          const nome = "SELO E-MAIL WESEND CEC-SUSPENSAO " + e.titulo + "." + (/pdf$/i.test(arq.type) ? "pdf" : "zip");
          const file = new File([arq], nome, { type: arq.type });
          // Sem a Fila carregada o navegador não sabe a unidade: o servidor devolve a do aviso do distrato.
          const ru = await this.chamarApi({ unidadeEnvio: String(e.id) }).catch(() => null);
          const un = ru && ru.ok && ru.body && ru.body.unidade;
          const sent = await window.nexUploadToSiengeUnit(String(e.customerId), String(e.titulo), file, ["=SELO E-MAIL WESEND CEC-SUSPENSAO"], un ? { titulo: String(e.titulo), unitLabel: un } : null, cec ? "cec-laudo" : "suspensao-laudo");
          await this.chamarApi({ laudoSienge: String(e.id), nome: String((sent && sent.fileName) || nome) });
          e.laudoSiengeEm = new Date().toISOString();
        } catch (err) { console.warn("[Central e-mail] laudo da suspensão no Sienge", err); }
      }
    } finally {
      this._laudosSusp = false;
    }
  },

  // Sincroniza os laudos da WeSend (NEX e suspensão) no máximo a cada 30 min por navegador.
  sincronizarLaudosWesend(forcar) {
    const chave = "crm_cem_laudos_sync";
    // 30/12/2026: selos de suspensão/CEC pendentes sobem sempre que a lista abre (não esperam os 30 min);
    // cada envio é tentado no máximo a cada 10 min (laudosSuspensaoParaSienge).
    this.laudosSuspensaoParaSienge();
    try {
      if (!forcar && Number(localStorage.getItem(chave) || 0) > Date.now() - 30 * 60 * 1000) return;
      localStorage.setItem(chave, String(Date.now()));
    } catch (e) {}
    this.nexWesendEntregues();
  },

  /* NEX enviadas pela WeSend já entregues: marca ENTREGUE na NEX do cliente, o laudo vira o AR Digital e sobe
     para o Sienge (window.nexSincronizarWesend, na Central de Notificações). Roda em segundo plano. */
  async nexWesendEntregues() {
    if (typeof window.nexSincronizarWesend !== "function" || typeof window.loadNexHistory !== "function") return;
    const lista = (this.acomp().lista || []).filter((e) => e && e.canal === "wesend" && e.nex && e.entregaEm && e.customerId && e.titulo);
    for (const e of lista) {
      try {
        const hist = (await window.loadNexHistory(String(e.customerId), String(e.titulo))) || [];
        const its = hist.filter((x) => x && String(x.centralEmailEnvioId || "") === String(e.id) && !(x.arDigital && x.arDigital.siengeSent));
        if (its.length) await window.nexSincronizarWesend(its);
      } catch (err) { console.warn("[Central e-mail] NEX WeSend entregue", err); }
    }
  },

  /* Aviso antes de forçar/disparar: a quantidade de clientes vem na primeira linha, depois público, destino,
     remetente e as regras. o: { publico, semEmail, repeticao, regua } */
  textoConfirmacaoEnvio(t, n, o) {
    o = o || {};
    const fixo = t.destino === "fixo";
    const para = fixo ? this.listaEmails(t.para).join(", ") : "";
    const linhas = ["Você vai enviar o e-mail \"" + t.nome + "\" para " + n + " cliente(s).", ""];
    if (o.publico) linhas.push("Público: " + o.publico);
    linhas.push(fixo
      ? "Destino: " + (para || "—") + " (" + n + " e-mail(s) para esse endereço)"
      : "Destino: e-mails do contrato");
    if (t.cc) linhas.push("Cópia: " + t.cc);
    linhas.push("De: " + this.rotuloCaixa(t.remetente) + (t.wesend ? " (via WeSend)" : ""));
    if (o.semEmail) linhas.push("", o.semEmail + " sem e-mail no cadastro (vão aparecer como erro).");
    if (o.repeticao) linhas.push("", o.repeticao);
    if (o.regua) linhas.push("", o.regua);
    linhas.push("", "Deseja continuar?");
    return linhas.join("\n");
  },

  /* Forçar envio (administrador): manda agora o e-mail do template para todos os clientes da tag com atraso igual
     ou maior que os dias do template (ex.: 61 dias ou mais), e não só para quem completa os dias hoje.
     O servidor não reenvia para quem já recebeu este template, então clicar de novo não duplica. */
  // soCliente: { customerId, saleId } = envia só para esse cliente da fila (botão da prévia do cliente).
  async forcarEnvio(id, soCliente) {
    if (!this.souAdmin() && !(soCliente && this.souBackOffice())) return;
    const soTeste = !this.souAdmin();
    const t = this.achar(id);
    if (!t) return;
    const avisar = (msg) => (typeof window.mouraAlert === "function" ? window.mouraAlert(msg) : alert(msg));
    if (t.status !== "aprovado" && !(soCliente && t.status === "pendente")) return avisar("Aprove o template antes de enviar.");
    if (this.soManual(t)) {
      if (soCliente) return avisar("Este template é de adimplentes/quitados: use o Disparar agora.");
      return this.dispararEstoque(t);
    }
    // 30/12/2026 (Israel): sem a fila nesta sessão, lê a fila pronta do dia (a mesma da Home), em vez de pedir para abrir a Fila.
    if (!(await this.garantirFila())) return avisar("A fila de cobrança de hoje ainda não está pronta. Tente de novo em alguns minutos.");
    if (this._disparando || this._forcando) return avisar("Já existe um envio em andamento. Aguarde terminar.");
    await this.garantirHistoricoNex([t]);
    const feitos = await this.lerEnviosDoDia();
    let base = soCliente
      ? (window.rawClientList || []).filter((c) => c && String(c.customerId) === String(soCliente.customerId) && String(c.saleId) === String(soCliente.saleId)).slice(0, 1)
      : this.clientesDoTemplate(t, true);
    // 30/12/2026 (Israel): template em cadência (ex.: 5 → 15 → 25). Em lote, cada cliente recebe só o passo mais próximo
    // do atraso dele, e quem recebeu um passo do grupo há menos de 10 dias fica de fora.
    const grupoCad = soCliente ? [] : this.grupoCadencia(t);
    let foraCadencia = 0;
    if (grupoCad.length) {
      let hist;
      try { hist = await this.historicoCadencia([grupoCad]); } catch (e) { return avisar("Não consegui ler os envios anteriores da cadência. Tente de novo."); }
      const C = window.CentralEmailCadencia;
      const antes = base.length;
      base = base.filter((c) => C.forcarPode(t, grupoCad, this.diasAtraso(c, Number(t.tag)), hist[String(c.customerId) + "|" + String(c.saleId)] || [], this.hojeIso()));
      foraCadencia = antes - base.length;
    }
    // 31/12/2026 (Israel): em lote, quem recebeu comunicado de cobrança há menos do intervalo mínimo fica de fora.
    let foraIntervalo = 0;
    const PzF = window.CentralEmailPrioridade;
    if (!soCliente && PzF && this.publicoDe(t).situacao === "inadimplentes" && t.destino !== "fixo") {
      const cfgF = await this.lerConfigRegua(true);
      if (cfgF.intervaloMinimoDias > 0) {
        let histF;
        try { histF = await this.historicoCobranca(cfgF.intervaloMinimoDias + 1); } catch (e) { histF = null; }
        if (!histF) return avisar("Não consegui ler os comunicados anteriores dos clientes. Tente de novo.");
        const antes = base.length;
        base = base.filter((c) => !PzF.bloqueadoPorIntervalo(histF[String(c && c.customerId)] || [], this.hojeIso(), cfgF.intervaloMinimoDias));
        foraIntervalo = antes - base.length;
      }
    }
    const txtIntervalo = foraIntervalo ? foraIntervalo + " cliente(s) ficaram de fora por terem recebido outro comunicado de cobrança há menos de " + this._cfgRegua.intervaloMinimoDias + " dias." : "";
    const pares = base
      .filter((c) => c && c.customerId && c.saleId)
      // Um cliente só (botão da prévia): pode reenviar quantas vezes quiser (testes); em lote, quem já recebeu fica de fora.
      .filter((c) => { if (soCliente) return true; const v = feitos[t.id + "|" + String(c.customerId) + "|" + String(c.saleId)]; return !(v && v.status === "enviado"); })
      .map((c) => [t, c]);
    const jaRecebeu = soCliente && pares.length
      ? !!((feitos[t.id + "|" + String(pares[0][1].customerId) + "|" + String(pares[0][1].saleId)] || {}).status === "enviado") : false;
    if (!pares.length) {
      return avisar(soCliente
        ? "Este cliente não está mais na fila."
        : "Nenhum cliente da tag " + this.rotuloTag(t.tag) + " com " + t.diasVencido + " dias ou mais de atraso para receber agora."
          + (foraCadencia ? " " + foraCadencia + " cliente(s) ficaram de fora pela cadência (recebem outro comunicado do grupo ou receberam um há menos de 10 dias)." : "")
          + (txtIntervalo ? " " + txtIntervalo : ""));
    }
    const regua = t.ativo ? "" : "\n\nA régua deste template está desligada: este envio sai mesmo assim, só desta vez.";
    const comCanais = !!(soCliente && t.wesend && t.wesendWhats);
    const pergunta = soCliente
      ? (soTeste ? "TESTE (não conta como notificação). " : "") + "Enviar agora \"" + t.nome + "\" para " + (pares[0][1].customerName || "este cliente") + " (título " + pares[0][1].saleId + ")"
        + (comCanais ? ", nos canais marcados abaixo (e-mail e celular do cadastro no Sienge)?" : ", no e-mail cadastrado no Sienge?")
        + (jaRecebeu ? "\n\nEste cliente já recebeu este e-mail hoje: vai receber de novo (novo registro no Acompanhamento)." : "") + regua
        + "\n\nDeseja continuar?"
      : this.textoConfirmacaoEnvio(t, pares.length, {
        publico: "tag " + this.rotuloTag(t.tag) + ", com " + t.diasVencido + " dias ou mais de atraso",
        semEmail: t.destino === "fixo" ? 0 : pares.filter((p) => !this.destinatarios(t, p[1]).para.length).length,
        repeticao: "Quem já recebeu este template antes não recebe de novo."
          + (grupoCad.length ? " Cadência " + grupoCad.map((x) => x.diasVencido).join(" → ") + " dias: cada cliente recebe só o comunicado mais próximo do atraso dele"
            + (foraCadencia ? " (" + foraCadencia + " ficaram de fora: recebem outro do grupo ou receberam um há menos de 10 dias)" : "") + "." : "")
          + (txtIntervalo ? " " + txtIntervalo : ""),
        regua: regua.trim()
      });
    let canais = null;
    // Já houve teste só pelo WhatsApp hoje para este cliente: o próximo teste libera só o e-mail.
    const testesCli = soCliente && pares.length ? ((this.state.testesDoDia || {})[t.id + "|" + String(pares[0][1].customerId) + "|" + String(pares[0][1].saleId)] || []) : [];
    const whatsJaFoi = testesCli.some((v) => v && v.whats && v.whats.status === "enviado");
    if (comCanais) {
      // Para onde vai: e-mail e celular lidos agora do cadastro do Sienge.
      let contato = null;
      if (t.destino !== "fixo" || t.wesendWhats) {
        try { const rc = await this.chamarApi({ contato: String(pares[0][1].customerId) }); if (rc.ok) contato = rc.body; } catch (e) {}
      }
      const paraEmail = t.destino === "fixo" ? String(t.para || "") : (contato && contato.emails && contato.emails.length ? contato.emails.join(", ") : "");
      canais = await this.confirmarCanais(pergunta, {
        whatsJaFoi,
        email: contato || t.destino === "fixo" ? (paraEmail || "cliente sem e-mail no Sienge") : "não consegui ler o cadastro agora",
        celular: contato ? (contato.celular || "cliente sem celular válido no Sienge") : "não consegui ler o cadastro agora"
      });
      if (!canais) return;
    } else {
      const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(pergunta) : confirm(pergunta);
      if (!ok) return;
    }
    this._forcando = true;
    const whatsRes = [];
    const cont = { enviado: 0, ja: 0, erro: 0, erros: [] };
    this.progresso("abrir", { titulo: "Enviando os e-mails de \"" + t.nome + "\"", total: pares.length, sub: "Preparando os dados dos clientes…", temNex: !!(t.wesend && t.anexarNex) });
    let concluiu = false;
    try {
      const usaUltPag = /\{\{ultimo_pagamento\}\}/.test(String(t.corpo || "") + String(t.assunto || ""));
      if (usaUltPag) { try { await this.garantirUltimoPagamento(pares.map((p) => p[1])); } catch (e) {} }
      const { itens, nexDe } = await this.itensComNex(pares, (i, n) => this.progresso("atualizar", { fase: "nex", feitos: i + 1, total: n, sub: "Gerando a notificação extrajudicial " + (i + 1) + " de " + n + "…", cont }));
      const lote = itens.some((x) => x.nexPdf) || this.temBoleto(t) ? 2 : 8;
      const auth = window.MouraAuth;
      const token = auth && typeof auth.getIntegraToken === "function" ? await auth.getIntegraToken() : "";
      const headers = { "Content-Type": "application/json" };
      if (token) headers["X-Integra-Token"] = token;
      let mudouTag = false;
      for (let i = 0; i < itens.length; i += lote) {
        this.progresso("atualizar", { fase: "envio", feitos: i, total: itens.length, sub: "Enviando " + Math.min(i + lote, itens.length) + " de " + itens.length + "… não feche esta tela.", cont });
        try {
          const res = await fetch("/api/central-email-enviar", { method: "POST", headers, body: JSON.stringify(Object.assign({ itens: itens.slice(i, i + lote), forcar: true, reenviar: !!soCliente }, soTeste ? { teste: true } : {}, canais ? { canais } : {})) });
          const body = await res.json().catch(() => null);
          if (!res.ok) {
            cont.erro += itens.slice(i, i + lote).length;
            cont.erros.push((body && body.error) || ("HTTP " + res.status));
            if (res.status === 503) break;
            continue;
          }
          for (const r of (body && body.resultados) || []) {
            const n = r.status === "enviado" && r.nex ? nexDe[r.templateId + "|" + r.customerId + "|" + r.titulo] : null;
            if (n) await this.registrarNex(n.c, n.nex, r.envioId, !!r.teste);
            if (r.whats) whatsRes.push(r);
            if (r.status === "enviado") cont.enviado++;
            else if (r.status === "ja-enviado" || r.status === "enviado-antes" || r.status === "intervalo-minimo") cont.ja++;
            else { cont.erro++; if (r.erro || r.error) cont.erros.push(r.erro || r.error); }
            if ((r.status === "enviado" || r.status === "ja-enviado") && this.templateEhReenviar(r.templateId)) {
              await this.marcarAlterarSubjudice(r.customerId, r.titulo);
              mudouTag = true;
            }
          }
        } catch (e) {
          cont.erro += itens.slice(i, i + lote).length;
          cont.erros.push((e && e.message) || String(e));
        }
        this.progresso("atualizar", { feitos: Math.min(i + lote, itens.length), total: itens.length, cont });
      }
      this.progresso("atualizar", { feitos: itens.length, total: itens.length, sub: "Atualizando o acompanhamento…", cont });
      await this.lerEnviosDoDia();
      if (mudouTag && typeof loadDashboardData === "function" && window.AppState && AppState.defaultersLoaded && !window._isDefaultersLoading) {
        try { loadDashboardData(false); } catch (e) {}
      }
      concluiu = true;
    } finally {
      this._forcando = false;
      if (!concluiu || soCliente) this.progresso("fechar");
    }
    const unicos = cont.erros.filter((e, i, a) => e && a.indexOf(e) === i).slice(0, 3);
    if (soCliente) {
      const r0 = whatsRes[0];
      const rotW = { enviado: "enviado", "sem-celular": "não enviado: cliente sem celular válido no Sienge", cota: "não enviado: cota esgotada", erro: "erro" };
      const linhaEmail = canais && canais.email === false ? "E-mail: não marcado." : (cont.enviado ? "E-mail: enviado." : "E-mail: não enviado.");
      const linhaWhats = !t.wesendWhats || !t.wesend ? "" : (canais && canais.whats === false ? "WhatsApp: não marcado."
        : r0 ? "WhatsApp: " + (rotW[r0.whats] || r0.whats) + (r0.whatsTelefone ? " (" + r0.whatsTelefone + ")" : "") + (r0.whatsErro && r0.whats !== "enviado" ? " — " + r0.whatsErro : "") + "."
          : "WhatsApp: não enviado.");
      avisar("Teste de \"" + t.nome + "\" para " + (pares[0][1].customerName || "o cliente") + ":\n\n" + linhaEmail + (linhaWhats ? "\n" + linhaWhats : "")
        + (unicos.length ? "\n\nErros: " + unicos.join(" | ") : "") + "\n\nO acompanhamento mostra o envio.");
      if (document.getElementById("central-email-root")) this.render();
      return;
    }
    // 30/12/2026: o resumo aparece no próprio quadro do progresso, com o check verde.
    this.progresso("fim", { cont, erros: unicos });
    if (document.getElementById("central-email-root")) this.render();
  },

  /** Confirmação do teste de um cliente com os canais da WeSend: e-mail e WhatsApp ligados, cada um pode ser desligado.
      Devolve { email, whats } ou null (cancelou). */
  confirmarCanais(pergunta, o) {
    o = o || {};
    return new Promise((resolve) => {
      const velho = document.getElementById("cem-canais");
      if (velho) velho.remove();
      const el = document.createElement("div");
      el.id = "cem-canais";
      el.style.cssText = "position:fixed;inset:0;z-index:2147483001;display:flex;align-items:center;justify-content:center;background:rgba(12,41,29,0.55);padding:16px;";
      const chave = (id, rot, sub, desmarcado) => `<label style="display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid #cfe3d8;border-radius:8px;margin-top:8px;cursor:pointer;">`
        + `<input type="checkbox" id="${id}" ${desmarcado ? "" : "checked"} style="width:18px;height:18px;accent-color:#105436;">`
        + `<span><b style="color:#105436;">${rot}</b><br><small style="color:#64748b;">${sub}</small></span></label>`;
      el.innerHTML = `<div style="background:#fff;border-radius:12px;width:100%;max-width:480px;box-shadow:0 18px 40px rgba(0,0,0,0.22);padding:22px 22px 18px;">
          <div style="font-size:0.95rem;font-weight:800;color:#105436;margin-bottom:10px;">Moura Leite Loteamentos</div>
          <div style="font-size:0.92rem;color:#1e293b;line-height:1.45;white-space:pre-line;">${this.esc(pergunta)}</div>
          ${chave("cem-canal-email", "E-mail WeSend", o.email ? "Vai para: <b style=\"color:#0f172a;\">" + this.esc(o.email) + "</b> · com carimbo do tempo" : "No e-mail do cliente, com carimbo do tempo")}
          ${o.whatsJaFoi
            ? chave("cem-canal-whats", "WhatsApp WeSend", (o.celular ? "Vai para: " + this.esc(o.celular) + " · " : "") + "já enviado no teste de hoje: desmarcado. Marque para enviar de novo", true)
            : chave("cem-canal-whats", "WhatsApp WeSend", o.celular ? "Vai para: <b style=\"color:#0f172a;\">" + this.esc(o.celular) + "</b> · com a NEX anexa" : "No celular do cliente, com a NEX anexa")}
          <div id="cem-canais-aviso" style="color:#b91c1c;font-size:0.85rem;margin-top:8px;min-height:1em;"></div>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">
            <button type="button" class="btn btn-cancel" id="cem-canais-cancel" style="padding:8px 16px;border-radius:8px;">Cancelar</button>
            <button type="button" id="cem-canais-ok" style="padding:8px 16px;border-radius:8px;border:0;background:#105436;color:#fff;font-weight:800;cursor:pointer;">Enviar teste</button>
          </div></div>`;
      document.body.appendChild(el);
      const fim = (v) => { el.remove(); resolve(v); };
      el.querySelector("#cem-canais-cancel").onclick = () => fim(null);
      el.addEventListener("click", (ev) => { if (ev.target === el) fim(null); });
      el.querySelector("#cem-canais-ok").onclick = () => {
        const email = el.querySelector("#cem-canal-email").checked;
        const whats = el.querySelector("#cem-canal-whats").checked;
        if (!email && !whats) { el.querySelector("#cem-canais-aviso").textContent = "Marque pelo menos um canal."; return; }
        fim({ email, whats });
      };
    });
  },

  /** 30/12/2026 (Israel): progresso do envio no meio da tela, com etapas (Preparar · Gerar NEX · Enviar · Pronto),
      envelope animado e barra verde do total. Ao terminar mostra o resumo com o check verde.
      acao: "abrir" { titulo, total, sub, temNex } · "atualizar" { feitos, total, sub, cont, fase: "nex"|"envio" }
      · "fim" { cont, erros } · "fechar". */
  progresso(acao, o) {
    let el = document.getElementById("cem-prog");
    if (acao === "fechar") { if (el) el.remove(); return; }
    o = o || {};
    if (acao === "abrir" || !el) {
      if (el) el.remove();
      this._prog = { temNex: !!o.temNex, fase: o.temNex ? "nex" : "envio" };
      el = document.createElement("div");
      el.id = "cem-prog";
      el.className = "cem-prog-fundo";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      const etapas = [["prep", "Preparar"]].concat(o.temNex ? [["nex", "Gerar NEX"]] : []).concat([["envio", "Enviar"], ["fim", "Pronto"]]);
      el.innerHTML = `<div class="cem-prog">
        <div class="cem-prog-anim" aria-hidden="true"><span class="cem-prog-env"></span><span class="cem-prog-ok">✓</span></div>
        <strong class="cem-prog-tit">${this.esc(o.titulo || "Enviando os e-mails")}</strong>
        <div class="cem-prog-etapas">${etapas.map((e) => `<span data-et="${e[0]}">${e[1]}</span>`).join("")}</div>
        <div class="cem-prog-barra"><span id="cem-prog-barra"></span></div>
        <div class="cem-prog-linha"><small id="cem-prog-sub"></small><b class="cem-prog-num" id="cem-prog-num"></b></div>
        <div class="cem-prog-res" id="cem-prog-res" hidden></div>
      </div>`;
      document.body.appendChild(el);
      this.progEtapa("prep");
    }
    const P = this._prog || { temNex: false };
    if (acao === "fim") {
      const c = o.cont || { enviado: 0, ja: 0, erro: 0 };
      el.classList.add("is-fim");
      if (c.erro && !c.enviado) el.classList.add("is-erro");
      this.progEtapa("fim");
      const barra = document.getElementById("cem-prog-barra");
      if (barra) barra.style.width = "100%";
      const sub = document.getElementById("cem-prog-sub");
      if (sub) sub.textContent = c.erro && !c.enviado ? "O envio não foi concluído." : "Envio concluído.";
      const num = document.getElementById("cem-prog-num");
      if (num) num.textContent = "";
      const res = document.getElementById("cem-prog-res");
      if (res) {
        res.hidden = false;
        res.innerHTML = `<div class="cem-prog-chips"><span class="is-ok">${c.enviado} enviado(s)</span>${c.ja ? `<span>${c.ja} já tinham recebido</span>` : ""}${c.erro ? `<span class="is-err">${c.erro} com erro</span>` : ""}</div>`
          + ((o.erros || []).length ? `<p class="cem-prog-erros">${o.erros.map((e) => this.esc(e)).join("<br>")}</p>` : "")
          + `<p class="cem-prog-dica">O Acompanhamento mostra cada envio.</p>`
          + `<button type="button" class="btn" onclick="document.getElementById('cem-prog').remove()">Fechar</button>`;
      }
      return;
    }
    if (o.fase) { P.fase = o.fase; this.progEtapa(o.fase); }
    else if (!P.temNex && /^Enviando/.test(o.sub || "")) this.progEtapa("envio");
    const total = Math.max(0, Number(o.total) || 0);
    const feitos = Math.min(total, Math.max(0, Number(o.feitos) || 0));
    // Barra do total: com NEX, gerar os PDFs vale 40% e o envio 60%.
    let pct = total ? feitos / total : 0;
    if (P.temNex) pct = P.fase === "nex" ? pct * 0.4 : 0.4 + pct * 0.6;
    const barra = document.getElementById("cem-prog-barra");
    if (barra) barra.style.width = Math.round(pct * 100) + "%";
    const num = document.getElementById("cem-prog-num");
    if (num) num.textContent = total ? (P.fase === "nex" ? "NEX " : "") + feitos + " de " + total : "";
    const c = o.cont;
    const sub = o.sub || (c ? c.enviado + " enviado(s)" + (c.ja ? " · " + c.ja + " já tinham recebido" : "") + (c.erro ? " · " + c.erro + " com erro" : "") : "");
    const subEl = document.getElementById("cem-prog-sub");
    if (subEl && sub) subEl.textContent = sub;
  },

  progEtapa(et) {
    const box = document.querySelector("#cem-prog .cem-prog-etapas");
    if (!box) return;
    const lista = [...box.children];
    const k = lista.findIndex((x) => x.dataset.et === et);
    if (k < 0) return;
    lista.forEach((x, i) => { x.classList.toggle("is-feito", i < k); x.classList.toggle("is-atual", i === k); });
  },

  pendentes() {
    return this.state.templates.filter((t) => t.status !== "aprovado");
  },

  chaveVisto(t) {
    return "crm_cem_visto_" + this.eu().email + "_" + t.id + "_" + (t.aprovadoEm || "");
  },

  visto(t) {
    try { return localStorage.getItem(this.chaveVisto(t)) === "1"; } catch (e) { return false; }
  },

  marcarVisto(t) {
    try { localStorage.setItem(this.chaveVisto(t), "1"); } catch (e) {}
  },

  avisosDoCriador() {
    const email = this.eu().email;
    if (!email) return [];
    return this.state.templates.filter((t) => t.status === "aprovado" && !t.ativo && t.avisoCriador && t.criadoPorEmail === email && !this.visto(t));
  },

  async avisar() {
    if (this._avisando || !this.eu().email) return;
    this._avisando = true;
    try {
    if (!this.state.pronto) {
      try { await this.carregar(); } catch (e) { return; }
    }
    if (document.getElementById("cem-modal")) return;
    let sessao = "";
    try { sessao = sessionStorage.getItem("crm_cem_aprov_sessao") || ""; } catch (e) {}
    if (this.souAdmin() && this.pendentes().length && sessao !== "1") {
      this.abrirAprovacao("");
      return;
    }
    const meus = this.avisosDoCriador();
    if (meus.length) this.abrirAvisoCriador(meus);
    } finally {
      this._avisando = false;
    }
  },

  abrirAprovacao(id) {
    if (!this.souAdmin()) return;
    const lista = id ? this.pendentes().filter((t) => t.id === id) : this.pendentes();
    if (!lista.length) return;
    this.fecharModal();
    // 15/12/2026: lista sanfonada. Cada template numa linha; clicar abre a prévia (e fecha a anterior).
    // A prévia (cliente real da tag) só é montada ao abrir, para a lista abrir rápido.
    const blocos = lista.map((t, i) => `<section class="cem-bloco cem-acc" id="cem-acc-${i}">
      <div class="cem-aprova-topo cem-acc-head" role="button" tabindex="0" aria-expanded="false" data-i="${i}">
        <i data-lucide="chevron-right" class="cem-acc-ico" style="width:16px;height:16px;flex:0 0 auto;"></i>
        <div style="flex:1;min-width:0;">
          <h4>${this.esc(t.nome)}</h4>
          <p>${this.ehSuspensao(t) ? "Evento: ao efetivar a suspensão (cláusula suspensiva)" : this.ehCec(t) ? "Evento: ao gerar a CEC (NEX)" : this.esc(this.rotuloTag(t.tag)) + " · " + this.esc(t.diasVencido) + " dia(s) depois de vencido" + (Number(t.diasPagamento) > 0 && this.ehTagComPagto(t.tag) ? " · " + Number(t.diasPagamento) + " dia(s) depois do pagamento" : "")}${t.criadoPorNome ? " · " + this.esc(t.criadoPorNome) : ""}</p>
        </div>
        <div class="cem-aprova-botoes" onclick="event.stopPropagation()">
          <span id="cem-aprova-extrato-${i}"></span>
          ${this.podeEditar() ? `<button type="button" class="btn btn-outline" title="Abrir o editor deste template para corrigir o texto antes de aprovar" onclick="CentralEmailApp.editarDaAprovacao('${this.esc(t.id)}')"><i data-lucide="pencil" style="width:14px;height:14px;"></i> Editar</button>` : ""}
          <button type="button" class="btn btn-primary" onclick="CentralEmailApp.aprovar('${this.esc(t.id)}')"><i data-lucide="check" style="width:14px;height:14px;"></i> Aprovar texto</button>
        </div>
      </div>
      <div id="cem-aprova-previa-${i}" class="cem-previa cem-aprova-previa" hidden>Carregando a prévia com um cliente da fila…</div>
    </section>`).join("");
    const pop = document.createElement("div");
    pop.id = "cem-modal";
    pop.className = "cem-modal";
    pop.innerHTML = `<div class="cem-card cem-card-aviso cem-card-aprova" role="dialog" aria-modal="true" aria-labelledby="cem-titulo">
      <style>
        .cem-acc{border:1px solid #e2e8f0;border-radius:10px;margin:0 0 8px;padding:0;overflow:hidden;}
        .cem-acc-head{display:flex;align-items:center;gap:10px;padding:10px 12px;cursor:pointer;margin:0;}
        .cem-acc-head:hover{background:#f8fafc;}
        .cem-acc.is-open .cem-acc-head{background:#f0fdf4;border-bottom:1px solid #e2e8f0;}
        .cem-acc-head h4{margin:0;}
        .cem-acc-head p{margin:2px 0 0;}
        .cem-acc .cem-aprova-previa{margin:10px 12px 12px;}
        .cem-aprova-cli{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 10px;padding:8px 10px;background:#f3f8f5;border:1px solid #bfdccb;border-radius:8px;}
        .cem-aprova-cli label{font-weight:700;color:#105436;font-size:.85rem;white-space:nowrap;}
        .cem-aprova-cli label small{font-weight:500;color:#64748b;}
        .cem-aprova-cli select{flex:1;min-width:260px;max-width:100%;}
      </style>
      <div class="cem-head">
        <h3 id="cem-titulo">Aprovar template <small style="font-weight:500;color:#64748b;">${lista.length} pendente(s)</small></h3>
        <button type="button" class="btn btn-fechar" id="cem-aprov-fechar">Fechar</button>
      </div>
      <div class="cem-body">
        <p class="cem-legenda"><strong>Passo 1 de 2: aprovar o texto.</strong> Clique no template para ver a prévia. Depois de aprovado, ele aparece com "✓ Aprovado" e o interruptor da coluna <strong>2. Régua</strong> libera: é nele que você liga a régua para os e-mails começarem a sair.</p>
        ${blocos}
      </div>
    </div>`;
    document.body.appendChild(pop);
    pop.querySelector("#cem-aprov-fechar").addEventListener("click", () => {
      try { sessionStorage.setItem("crm_cem_aprov_sessao", "1"); } catch (e) {}
      this.fecharModal();
    });
    const carregados = {};
    const carregar = async (i) => {
      if (carregados[i]) return;
      carregados[i] = true;
      const t = lista[i];
      // 30/12/2026 (Israel: "não apareceu opção pra eu escolher um cliente que está com a tag"): seletor com os
      // clientes da tag do template; trocar o cliente remonta a prévia, o anexo e o WhatsApp com os dados dele.
      const pintar = async (escolhido) => {
        let html;
        let cliente = null;
        try { const p = await this.previaTemplate(t, escolhido); html = p.html; cliente = p.cliente; } catch (e) { html = "Não foi possível montar a prévia agora."; }
        // Só no pop-up desta abertura (aprovar um fecha e reabre o pop-up com a lista nova).
        const caixa = pop.isConnected ? pop.querySelector("#cem-aprova-previa-" + i) : null;
        if (!caixa) return;
        const cands = this.candidatosPrevia(t);
        const idx = cliente ? cands.findIndex((c) => c.customerId === cliente.customerId && String(c.saleId) === String(cliente.saleId)) : -1;
        const susp = this.ehSuspensao(t);
        const diasDe = (c) => susp && typeof window.clientSuspensivaDias === "function" ? Number(window.clientSuspensivaDias(c)) || 0 : this.diasAtraso(c, t.tag);
        const rot = (c) => [String(c.customerName || "Cliente").trim(), String(c.unitName || "").trim(), c.saleId ? "título " + c.saleId : "", diasDe(c) ? diasDe(c) + " dias" : ""].filter(Boolean).join(" · ");
        const seletor = cands.length
          ? `<div class="cem-aprova-cli"><label for="cem-aprova-cli-${i}">Cliente da prévia <small>(${cands.length} ${susp ? "com a tag Suspender" : "na tag " + this.esc(this.rotuloTag(t.tag))})</small></label>
              <select id="cem-aprova-cli-${i}" class="cem-campo">${idx < 0 ? `<option value="-1" selected>Escolha um cliente</option>` : ""}${cands.map((c, j) => `<option value="${j}"${j === idx ? " selected" : ""}>${this.esc(rot(c))}</option>`).join("")}</select></div>`
          : (susp ? `<div class="cem-aprova-cli"><label>Nenhum cliente com cláusula suspensiva (tag Suspender) na Fila de hoje.</label></div>` : "");
        caixa.innerHTML = seletor + `<div class="cem-aprova-corpo">${html}</div>`;
        const sel = caixa.querySelector("select");
        if (sel) sel.addEventListener("change", () => {
          const c = cands[Number(sel.value)];
          if (!c) return;
          // 30/12/2026 (Israel): sem encolher e reabrir ao trocar o cliente.
          const soltar = this.segurarAltura(caixa);
          sel.disabled = true;
          Promise.resolve(pintar(c)).finally(soltar);
        });
        if (cliente) this.extrasPrevia(caixa, t, cliente);
        const ext = pop.isConnected ? pop.querySelector("#cem-aprova-extrato-" + i) : null;
        if (ext) {
          ext.innerHTML = cliente ? this.botaoExtrato(cliente) : "";
          if (window.lucide && lucide.createIcons) lucide.createIcons();
        }
      };
      await pintar(null);
    };
    const alternar = (i) => {
      pop.querySelectorAll(".cem-acc").forEach((sec) => {
        const j = Number(sec.id.replace("cem-acc-", ""));
        const abrir = j === i && !sec.classList.contains("is-open");
        sec.classList.toggle("is-open", abrir);
        const head = sec.querySelector(".cem-acc-head");
        if (head) head.setAttribute("aria-expanded", abrir ? "true" : "false");
        const prev = sec.querySelector(".cem-aprova-previa");
        if (prev) prev.hidden = !abrir;
        const ico = sec.querySelector(".cem-acc-ico");
        if (ico) ico.style.transform = abrir ? "rotate(90deg)" : "";
        if (abrir) { carregar(j); sec.scrollIntoView({ behavior: "smooth", block: "nearest" }); }
      });
    };
    pop.querySelectorAll(".cem-acc-head").forEach((h) => {
      const i = Number(h.getAttribute("data-i"));
      h.addEventListener("click", () => alternar(i));
      h.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); alternar(i); } });
    });
    if (window.lucide && lucide.createIcons) lucide.createIcons();
    // Um só pendente: já abre.
    if (lista.length === 1) alternar(0);
  },

  /* 28/12/2026 (pedido do Israel): na aprovação, conferir também o documento anexo (CEC, carta de suspensão ou NEX)
     e como o WhatsApp da WeSend chega no celular. Tudo só leitura: monta o documento como no envio e troca as variáveis
     do template da WeSend pelos dados do mesmo cliente da prévia. */
  extrasPrevia(caixa, t, c) {
    const tipo = this.ehCec(t) ? "cec" : this.ehSuspensao(t) ? "suspensao" : (t.wesend && t.anexarNex ? "nex" : "");
    const nomeDoc = { cec: "CEC (Comunicação de Efetivação de Cancelamento)", suspensao: "Carta de suspensão", nex: "Notificação extrajudicial (NEX)" }[tipo];
    const arq = { cec: "CEC", suspensao: "Carta de suspensão", nex: "NEX" }[tipo];
    if (!tipo && !t.wesendWhats) return;
    const box = document.createElement("div");
    box.className = "cem-extras";
    box.innerHTML = (tipo ? `<section class="cem-ext-sec"><div class="cem-ext-cab"><span>📎 Anexo do envio: <b>${this.esc(nomeDoc)}</b></span>
        <button type="button" class="btn btn-outline cem-ext-ver">Ver documento anexo</button></div><div class="cem-ext-doc" hidden></div></section>` : "")
      + (t.wesendWhats ? `<section class="cem-ext-sec"><div class="cem-ext-cab"><span>📱 WhatsApp WeSend: <b>como chega no celular</b></span></div>
        <div class="cem-cel"><div class="cem-cel-topo"><span class="cem-cel-av">ML</span><span><b>Moura Leite</b><small>WhatsApp</small></span></div>
        <div class="cem-cel-chat"><div class="cem-cel-bolha"><div class="cem-cel-txt">Carregando o template da WeSend…</div>${arq ? `<div class="cem-cel-anexo"><span class="cem-cel-pdf">PDF</span><span>${this.esc(arq)} | Título ${this.esc(c.saleId || "")}.pdf</span></div>` : ""}<small class="cem-cel-hora">${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</small></div></div></div></section>` : "");
    caixa.appendChild(box);
    const ver = box.querySelector(".cem-ext-ver");
    if (ver) ver.addEventListener("click", async () => {
      const alvo = box.querySelector(".cem-ext-doc");
      if (!alvo.hidden) { alvo.hidden = true; ver.textContent = "Ver documento anexo"; return; }
      alvo.hidden = false; ver.disabled = true; ver.textContent = "Montando…";
      alvo.innerHTML = `<p class="cem2-nota">Montando o documento com os dados deste cliente…</p>`;
      try {
        let html = "";
        if (tipo === "suspensao") {
          if (typeof window.gerarTermoSuspensaoPdf !== "function") throw new Error("gerador da carta de suspensão indisponível");
          const r = await window.gerarTermoSuspensaoPdf(c.customerId, c.saleId, { returnHtml: true, skipBtn: true });
          html = r && r.html;
        } else {
          if (typeof window.generateSingleNEXHtml !== "function") throw new Error("gerador da NEX/CEC indisponível");
          try { await this.garantirDatasNex(c); } catch (e) {}
          html = await window.generateSingleNEXHtml(c.customerId, c.saleId, tipo === "cec" ? "cec" : "nex");
        }
        if (!html) throw new Error("o documento não foi montado");
        alvo.innerHTML = "";
        const dn = tipo === "cec" ? this.datasNexDe(c) : null;
        if (tipo === "cec" && !(dn && dn.entrega)) {
          const av = document.createElement("p");
          av.className = "cem2-nota";
          av.style.color = "#b45309";
          av.textContent = "Este cliente não tem NEX entregue registrada no Integra: a data de entrega e o fim dos 30 dias saem em branco. A CEC só deve ir para quem tem a NEX entregue.";
          alvo.appendChild(av);
        }
        const fr = document.createElement("iframe");
        fr.className = "cem-ext-frame";
        fr.setAttribute("sandbox", "allow-same-origin");
        fr.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{margin:0;background:#e5e7eb;padding:16px;font-family:Arial,sans-serif}.pg{background:#fff;max-width:800px;margin:0 auto;padding:40px 48px;box-shadow:0 2px 10px rgba(0,0,0,.12)}</style></head><body><div class="pg">${html}</div></body></html>`;
        alvo.appendChild(fr);
        ver.textContent = "Esconder documento";
      } catch (e) {
        alvo.innerHTML = `<p class="cem2-nota" style="color:#b91c1c;">Não consegui montar o documento agora: ${this.esc((e && e.message) || e)}</p>`;
        ver.textContent = "Ver documento anexo";
      }
      ver.disabled = false;
    });
    if (t.wesendWhats) this.textoWhatsPrevia(t, c).then((txt) => {
      const el = box.querySelector(".cem-cel-txt");
      if (el) el.innerHTML = this.esc(txt).replace(/\*([^*\n]+)\*/g, "<b>$1</b>").replace(/_([^_\n]+)_/g, "<i>$1</i>").replace(/\n/g, "<br>");
    });
  },

  async textoWhatsPrevia(t, c) {
    try {
      if (!this.whatsEd) this.whatsEd = { templates: null, templateId: "", templateNome: "", vars: {} };
      if (!this.whatsEd.templates) {
        const r = await this.chamarApi({ wesendWhats: "templates" });
        if (!r.ok) throw new Error((r.body && r.body.error) || ("HTTP " + r.status));
        this.whatsEd.templates = (r.body && r.body.templates) || [];
      }
      const w = (this.whatsEd.templates || []).find((x) => String(x.templateId) === String(t.wesendWhatsTemplate));
      if (!w || !w.layout) return "Template \"" + (t.wesendWhatsTemplateNome || t.wesendWhatsTemplate || "—") + "\" não encontrado entre os aprovados na WeSend.";
      const ctx = Object.assign({}, this.contextoCliente(c));
      ctx.titulo = String(c.saleId || ctx.titulo || "");
      const h = new Date().getHours();
      ctx.saudacao = h < 12 ? "Bom dia" : (h < 18 ? "Boa tarde" : "Boa noite");
      const mapa = Object.assign({}, t.wesendWhatsVars || {});
      const susp = typeof this.ehSuspensao === "function" && this.ehSuspensao(t);
      (w.variaveis || []).concat(Object.keys(mapa)).forEach((cod) => { if (!mapa[cod]) mapa[cod] = this.palpiteWhats(cod, susp); });
      // Na suspensão, "vencimento" é sempre o do sinal (mapa antigo podia apontar para o vencimento da parcela mais antiga).
      if (susp) Object.keys(mapa).forEach((cod) => { if (mapa[cod] === "vencimento") mapa[cod] = "vencimento_sinal"; });
      let txt = String(w.layout);
      Object.keys(mapa).forEach((cod) => {
        const v = ctx[mapa[cod]] != null ? String(ctx[mapa[cod]]) : "";
        const e = cod.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        txt = txt.replace(new RegExp("\\{\\{\\s*" + e + "\\s*\\}\\}|\\{" + e + "\\}|\\[" + e + "\\]|#" + e + "#", "g"), () => v);
      });
      return txt;
    } catch (e) {
      return "Não consegui ler o template do WhatsApp na WeSend: " + ((e && e.message) || e);
    }
  },

  async aprovar(id) {
    if (!this.souAdmin()) return;
    const t = this.achar(id);
    if (!t) return;
    t.status = "aprovado";
    // Aprovar não liga a régua: o passo 2 é o interruptor da coluna Régua.
    t.ativo = false;
    t.aprovadoEm = new Date().toISOString();
    t.avisoCriador = !t.ativo;
    await this.gravar();
    const ainda = this.pendentes();
    if (ainda.length && document.getElementById("cem-modal")) this.abrirAprovacao("");
    else this.fecharModal();
    if (document.getElementById("central-email-root")) this.render();
  },

  abrirAvisoCriador(lista) {
    const itens = lista || [];
    if (!itens.length) return;
    this.fecharModal();
    const chip = (rot, val) => val ? `<span class="cem-ok-chip"><b>${this.esc(rot)}</b> ${this.esc(val)}</span>` : "";
    const blocos = itens.map((t, i) => {
      const quando = t.aprovadoEm ? this.dataHora(t.aprovadoEm) : "";
      const modelo = t.layout && this.modelos().achar(t.layout) ? this.modelos().achar(t.layout).nome : "Texto simples";
      return `<section class="cem-bloco cem-ok-bloco" data-cem-ok="${i}">
        <div class="cem-ok-topo">
          <span class="cem-ok-selo"><i data-lucide="badge-check" style="width:18px;height:18px;"></i></span>
          <div>
            <h4>${this.esc(t.nome)}</h4>
            <p class="cem-ok-sub">Aprovado pelo administrador${quando ? " em " + this.esc(quando) : ""}.</p>
          </div>
        </div>
        <div class="cem-ok-chips">
          ${chip("Tag", this.rotuloTag(t.tag))}
          ${chip("Quando", t.diasVencido + " dia(s) após vencer" + (Number(t.diasPagamento) > 0 && this.ehTagComPagto(t.tag) ? " · " + Number(t.diasPagamento) + " após o pagamento" : ""))}
          ${chip("Para", t.destino === "fixo" ? (t.para || "—") : "E-mails do contrato")}
          ${chip("Modelo", modelo)}
        </div>
        <div class="cem-ok-passos">
          <div class="is-feito"><span>1</span> Texto aprovado</div>
          <div class="is-agora"><span>2</span> Régua desligada: o administrador liga quando for a hora de começar a enviar</div>
        </div>
        <p class="cem-ok-pergunta">Confira o e-mail. Se quiser ajustar algo, modifique agora: depois de salvo, o template volta para aprovação.</p>
        <div id="cem-ok-previa-${i}" class="cem-previa cem-aprova-previa" hidden></div>
        <div class="cem-ok-acoes">
          <button type="button" class="btn btn-outline" onclick="CentralEmailApp.previaNoAviso('${this.esc(t.id)}', ${i}, this)"><i data-lucide="eye" style="width:14px;height:14px;"></i> Ver o e-mail</button>
          <button type="button" class="btn btn-secondary" onclick="CentralEmailApp.modificarAprovado('${this.esc(t.id)}')"><i data-lucide="pencil" style="width:14px;height:14px;"></i> Modificar</button>
          <button type="button" class="btn btn-primary" onclick="CentralEmailApp.okAprovado('${this.esc(t.id)}', ${i})"><i data-lucide="check" style="width:14px;height:14px;"></i> Está tudo certo</button>
        </div>
      </section>`;
    }).join("");
    const pop = document.createElement("div");
    pop.id = "cem-modal";
    pop.className = "cem-modal";
    pop.innerHTML = `<div class="cem-card cem-card-aviso cem-card-aprova" role="dialog" aria-modal="true" aria-labelledby="cem-titulo">
      <div class="cem-head">
        <h3 id="cem-titulo">${itens.length > 1 ? itens.length + " templates aprovados" : "Template aprovado"}</h3>
        <button type="button" class="btn btn-fechar" id="cem-criador-fechar">Fechar</button>
      </div>
      <div class="cem-body">${blocos}</div>
    </div>`;
    document.body.appendChild(pop);
    if (window.lucide && lucide.createIcons) lucide.createIcons();
    pop.querySelector("#cem-criador-fechar").addEventListener("click", () => {
      itens.forEach((t) => this.marcarVisto(t));
      this.fecharModal();
    });
  },

  async previaNoAviso(id, i, bt) {
    const t = this.achar(id);
    const caixa = document.getElementById("cem-ok-previa-" + i);
    if (!t || !caixa) return;
    if (!caixa.hidden) { caixa.hidden = true; return; }
    caixa.hidden = false;
    if (caixa.dataset.pronto) return;
    caixa.textContent = "Carregando a prévia com um cliente da fila…";
    try {
      const p = await this.previaTemplate(t);
      caixa.innerHTML = p.html;
      caixa.dataset.pronto = "1";
      const acoes = bt && bt.parentElement;
      if (acoes && p.cliente && !acoes.querySelector(".cem2-extrato")) {
        acoes.insertAdjacentHTML("afterbegin", this.botaoExtrato(p.cliente));
        if (window.lucide && lucide.createIcons) lucide.createIcons();
      }
    } catch (e) { caixa.textContent = "Não foi possível montar a prévia agora."; }
    if (bt) bt.blur();
  },

  // "Está tudo certo": não mostra mais este aviso; fecha o pop-up quando não sobra nenhum.
  okAprovado(id, i) {
    const t = this.achar(id);
    if (t) this.marcarVisto(t);
    const bloco = document.querySelector(`#cem-modal [data-cem-ok="${i}"]`);
    if (bloco) bloco.remove();
    if (!document.querySelector("#cem-modal [data-cem-ok]")) this.fecharModal();
  },

  modificarAprovado(id) {
    const t = this.achar(id);
    if (t) this.marcarVisto(t);
    this.fecharModal();
    this.editar(id);
  },

  templateEhReenviar(id) {
    const t = this.achar(String(id || ""));
    const g = this.tagReenviar();
    return !!(t && Number.isFinite(g) && Number(t.tag) === g);
  },

  gravarCacheTags() {
    try { localStorage.setItem("crm_acordo_email_tag", JSON.stringify(window.acordoEmailTags || {})); } catch (e) {}
  },

  async marcarAlterarSubjudice(customerId, titulo) {
    if (typeof window.acordoEmailTagChave !== "function") return;
    const k = window.acordoEmailTagChave(customerId, titulo);
    if (!k) return;
    window.acordoEmailTags = window.acordoEmailTags || {};
    window.acordoEmailTags[k] = true;
    this.gravarCacheTags();
    if (!window.DadosNucleo) return;
    try {
      await window.DadosNucleo.tabela("acordo_email_tag").gravar(k, {
        customerId: String(customerId || ""),
        titulo: String(titulo || ""),
        tag: "Acordo Judicial - Alterar p/ Sub judice Sienge",
        em: new Date().toISOString()
      });
    } catch (e) {
      console.warn("[Central e-mail] tag sub judice", e);
    }
  },

  async sincronizarTags() {
    if (!window.DadosNucleo) return;
    window.acordoEmailTags = window.acordoEmailTags || {};
    const antes = Object.keys(window.acordoEmailTags).length;
    try {
      const linhas = await window.DadosNucleo.tabela("acordo_email_tag").listar({ colunas: "id" });
      linhas.forEach((d) => { if (d && d.id) window.acordoEmailTags[d.id] = true; });
    } catch (e) {
      console.warn("[Central e-mail] leitura da tag", e);
      return;
    }
    this.gravarCacheTags();
    if (this._disparando) return;
    if (Object.keys(window.acordoEmailTags).length !== antes
      && typeof loadDashboardData === "function"
      && window.AppState && AppState.defaultersLoaded && !window._isDefaultersLoading) {
      try { loadDashboardData(false); } catch (e2) {}
    }
  },

  async painelRegua() {
    if (!this.state.pronto) {
      try { await this.carregar(); } catch (e) {}
    }
    this.pintarPainelRegua();
  },

  /** Configurações › Régua de Cobrança: os templates saíram daqui (16/12/2026); fica só o link para a Central de Comunicados › Réguas. */
  pintarPainelRegua() {
    const root = document.getElementById("regua-email-templates");
    if (!root) return;
    const n = this.state.templates.length;
    const ligados = this.state.templates.filter((t) => t.status === "aprovado" && t.ativo).length;
    root.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;border:1px solid #e2e8f0;border-radius:12px;background:#f8fafc;padding:12px 16px;">
        <div style="display:flex;align-items:center;gap:10px;font-size:0.88rem;color:#334155;">
          <i data-lucide="megaphone" style="color:var(--color-primary);width:18px;height:18px;"></i>
          <span>Os avisos aos clientes agora ficam na <strong>Central de Comunicados › Réguas</strong>${n ? ` (${n} aviso(s), ${ligados} ligado(s))` : ""}.</span>
        </div>
        <button type="button" class="btn btn-outline btn-sm" onclick="CentralEmailApp.state.aba='reguas';switchTab('central-email','Central de Comunicados')"><i data-lucide="external-link" style="width:14px;height:14px;"></i> Abrir</button>
      </div>`;
    if (window.lucide) window.lucide.createIcons({ root: root });
  }
};

window.CentralEmailApp = CentralEmailApp;

document.addEventListener("tabChanged", function (e) {
  if (!window.CentralEmailApp) return;
  if (e && e.detail === "central-email") CentralEmailApp.abrir();
  if (e && e.detail === "configuracoes") CentralEmailApp.painelRegua();
});

document.addEventListener("DOMContentLoaded", function () {
  let tentativas = 0;
  const tentar = function () {
    tentativas += 1;
    const app = window.CentralEmailApp;
    const u = typeof window.crmUsuarioAcesso === "function" ? window.crmUsuarioAcesso() : (window.AppState && window.AppState.currentUser);
    if (!app || !u || !u.email) {
      if (tentativas < 20) setTimeout(tentar, 1000);
      return;
    }
    app.avisar();
  };
  setTimeout(tentar, 2500);
  if (window.CentralEmailApp) CentralEmailApp.sincronizarTags();
  // Envio automático das réguas: confere a cada 2 minutos se a fila do dia já está carregada.
  setInterval(function () {
    if (window.CentralEmailApp) CentralEmailApp.dispararDoDia().catch(() => {});
  }, 120000);
});
