/**
 * Contas a Receber · Remessa avulsa
 * Mesma leitura da planilha GERAÇÃO DE BOLETO AVULSO:
 * extrato CT/TC no vencimento, sem recebimento e sem boleto (sentToScripturalCharge = false),
 * situação Normal no income, condição Parcelas Mensais ou Parcela Acordo (origem CO).
 * Entrada, sinal (SI/SA) e parcela única ficam de fora.
 */
const RemessaAvulsaApp = {
  state: {
    inited: false,
    loading: false,
    geracao: 0,
    de: "",
    ate: "",
    empresas: [],
    empOpen: false,
    empQuery: "",
    busca: "",
    sort: "conta",
    dir: "asc",
    status: "",
    progresso: 0,
    erro: "",
    linhas: [],
    contas: {},
    analisou: false,
    origem: "",
    // Abas (Parcelas / Configurações), envio do boleto por e-mail e configuração do texto.
    aba: "parcelas",
    cfg: null,
    envios: {},
    sel: new Set(),
    enviando: false,
    pulado: ""
  },

  /* Texto padrão do e-mail do boleto (o mesmo do Sienge). O servidor usa o mesmo padrão quando a configuração
     ainda não foi gravada (api/_lib/remessa-avulsa-email.js). Variáveis no formato do Sienge. */
  CFG_PADRAO: {
    autoEnvio: true,
    remetente: "recebimentos@mouraleite.com.br",
    cc: "",
    assunto: "Boleto Mensal: <dtCobranca> | Moura Leite Loteamentos",
    corpo: "Olá, <nmCliente>.\n\nSeu boleto referente a parcela de <dtCobranca> já está disponível em anexo.\nCidade e loteamento: <nmEmpreend> | Quadra/Lote: <nuUnidade>\n\n🔑 Como acessar o boleto:\n1. Abra o arquivo do boleto;\n2. Insira a senha solicitada (seu CPF ou CNPJ completo, sem pontos e traços);\n3. O pagamento pode ser realizado a partir de 1 hora após o recebimento deste e-mail.\n⚠️ Antes de concluir o pagamento, confira se os dados do beneficiário correspondem às informações do boleto.\n\n📲 Canais de atendimento Moura Leite:\nTelefone/WhatsApp: 4020-2109\nE-mail: relacionamento@mouraleite.com.br\nPortal do Cliente: https://www.mouraleite.com.br/portaldocliente/\n\n✨ Indique e Ganhe:\nAgora que você já conquistou seu lote, que tal indicar amigos e familiares? Seus indicados compram com desconto, e você recebe R$ 500 por venda concretizada.\nSaiba mais em mouraleite.com.br/indique-e-ganhe\n\nAtenciosamente,\n\nMoura Leite Loteamentos",
    // 10/12/2026: boleto da parcela vencida (sai no lugar da do mês, com o OK do administrador).
    assuntoVencida: "Boleto da parcela em aberto: vence em <dtCobranca> | Moura Leite Loteamentos",
    corpoVencida: "Olá, <nmCliente>.\n\nIdentificamos o seu pagamento e agradecemos!\nPara que o seu contrato fique em dia, geramos o boleto da parcela em aberto (vencimento original <dtVencida>), que segue em anexo, com vencimento em <dtCobranca>.\nCidade e loteamento: <nmEmpreend> | Quadra/Lote: <nuUnidade>\n\n🔑 Como acessar o boleto:\n1. Abra o arquivo do boleto;\n2. Insira a senha solicitada (seu CPF ou CNPJ completo, sem pontos e traços);\n3. O pagamento pode ser realizado a partir de 1 hora após o recebimento deste e-mail.\n⚠️ Antes de concluir o pagamento, confira se os dados do beneficiário correspondem às informações do boleto.\n\n📲 Canais de atendimento Moura Leite:\nTelefone/WhatsApp: 4020-2109\nE-mail: relacionamento@mouraleite.com.br\nPortal do Cliente: https://www.mouraleite.com.br/portaldocliente/\n\n✨ Indique e Ganhe:\nAgora que você já conquistou seu lote, que tal indicar amigos e familiares? Seus indicados compram com desconto, e você recebe R$ 500 por venda concretizada.\nSaiba mais em mouraleite.com.br/indique-e-ganhe\n\nAtenciosamente,\n\nMoura Leite Loteamentos"
  },

  VARS_EMAIL: [
    { token: "<nmCliente>", label: "Nome do cliente" },
    { token: "<dtCobranca>", label: "Vencimento da parcela" },
    { token: "<nmEmpreend>", label: "Empreendimento" },
    { token: "<nuUnidade>", label: "Quadra/Lote" },
    { token: "<nmEmpresa>", label: "Empresa do título" },
    { token: "<dtVencida>", label: "Vencimento da parcela em aberto (e-mail da vencida)" },
    { token: "<extrato>", label: "Extrato do contrato (vai em anexo, em PDF)" }
  ],

  CAIXAS: [
    { valor: "recebimentos@mouraleite.com.br", rotulo: "recebimentos@mouraleite.com.br" },
    { valor: "financeiro@mouraleite.com.br", rotulo: "financeiro@mouraleite.com.br" },
    { valor: "", rotulo: "Caixa padrão do Integra" }
  ],

  /** Unidade(s) do título no extrato do Sienge (campo units), usada no texto do e-mail. */
  unidadesDe(bill, item) {
    for (const row of [bill, item]) {
      if (!row) continue;
      if (typeof row.units === "string" && row.units.trim()) return row.units.trim();
      if (Array.isArray(row.units)) {
        const nomes = row.units.map((u) => u && (u.name || u.unitName || u.id)).filter(Boolean);
        if (nomes.length) return nomes.join(", ");
      }
      if (row.unitName) return String(row.unitName);
    }
    return "";
  },

  chave(r) {
    return String(r.titulo) + "_" + String(r.parcela);
  },

  COLS: [
    { id: "conta", label: "Conta" },
    { id: "empresa", label: "Empresa" },
    { id: "cc", label: "Centro de Custo" },
    { id: "empreendimento", label: "Empreendimento" },
    { id: "titulo", label: "Título" },
    { id: "parcela", label: "Parcela" },
    { id: "clienteId", label: "Id cliente" },
    { id: "cliente", label: "Cliente" },
    { id: "vencimento", label: "Vencimento" }
  ],

  esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  pad(n) {
    return String(n).padStart(2, "0");
  },

  iso(d) {
    return d.getFullYear() + "-" + this.pad(d.getMonth() + 1) + "-" + this.pad(d.getDate());
  },

  mesCorrente() {
    const hoje = new Date();
    const ini = new Date(hoje.getFullYear(), hoje.getMonth(), 1, 12);
    const fim = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0, 12);
    return { de: this.iso(ini), ate: this.iso(fim) };
  },

  fmtData(iso) {
    const s = String(iso || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "—";
    return s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4);
  },

  empresasLista() {
    const lista = (window.AppState && AppState.companies) || [];
    return lista.map((c) => ({
      id: String(c.id),
      label: String(c.id) + " - " + String(c.name || c.tradeName || "").toUpperCase()
    }));
  },

  init() {
    const mes = this.mesCorrente();
    if (!this.state.de) this.state.de = mes.de;
    if (!this.state.ate) this.state.ate = mes.ate;
    this.state.inited = true;
    this.render();
    this.carregarEmpresas();
    // 02/12/2026: ao entrar, já analisa no Sienge naquele instante (o mesmo do botão Analisar), em vez de mostrar o
    // batimento das 7h e depois conferir: a lista que aparece já é a atual, sem precisar clicar em Analisar de novo.
    if (!this.state.loading) this.analisar();
    if (!this.state.cfg) this.carregarConfig();
  },

  /* ---------- 10/12/2026: OK do administrador para o boleto da parcela vencida ----------
     O pop-up antigo do back office ("Boletos avulsos para gerar") foi retirado. Agora, quando o envio automático
     das 7h acha um título com parcela vencida em aberto, ele não manda o boleto do mês: deixa uma pendência
     (remessa_avulsa_envios, status aguardando_ok) com o boleto proposto das vencidas. No login, o administrador
     vê a lista e decide: Aprovar e enviar (gera no Sienge e manda o e-mail) ou Não enviar. */
  async avisarVencidas(previa) {
    let lista;
    if (previa) {
      lista = [{ id: "10426_219", titulo: "10426", clienteId: "1", parcela: "219", cliente: "CLIENTE DE EXEMPLO", vencimento: "2026-12-15", atrasoDias: 24, vencimentoProposto: "2026-12-17",
        vencidas: [{ parcela: "218", vencimento: "2026-11-15", valor: 998.04 }], linha: { empreendimento: "AVARÉ - RESERVA CENTRAL PARQUE", unidade: "Q1 L5" },
        promessa: { data: "2026-12-05", autor: "Operador de exemplo", canal: "WhatsApp", texto: "Cliente disse que paga dia 05 quando receber o salário.", quebrada: true } },
        { id: "10427_88", status: "promessa_ativa", titulo: "10427", parcela: "88", cliente: "OUTRO CLIENTE DE EXEMPLO", vencimento: "2026-12-20", atrasoDias: 10, vencimentoProposto: "2026-12-17",
        vencidas: [{ parcela: "87", vencimento: "2026-11-30", valor: 812.5 }], linha: { empreendimento: "AVARÉ - RESERVA CENTRAL PARQUE", unidade: "Q3 L9" },
        promessa: { data: "2026-12-16", autor: "Operador de exemplo", canal: "Telefone", texto: "Vai pagar a parcela atrasada no dia 16.", ativa: true } }];
    } else {
      // 13/12/2026: o pop-up do OK abre só para o ADMINISTRADOR PRINCIPAL (a lista continua para todo administrador).
      const adm = typeof window.crmAdminPrincipal === "function" && window.crmAdminPrincipal();
      if (!adm) return;
      if (typeof window.PopupAtivo === "function" && !window.PopupAtivo("remessa-vencida")) return;
      for (let i = 0; i < 20 && !(window.DadosNucleo && typeof window.DadosNucleo.listarDocs === "function"); i++) await new Promise((r) => setTimeout(r, 1000));
      if (!window.DadosNucleo || typeof window.DadosNucleo.listarDocs !== "function") return;
      try {
        const snap = await window.DadosNucleo.listarDocs("remessa_avulsa_envios");
        lista = [];
        const decididos = this.decididos();
        snap.forEach((d) => { const x = d.data() || {}; if ((x.status === "aguardando_ok" || x.status === "promessa_ativa") && !decididos[d.id]) lista.push(Object.assign({ id: d.id }, x)); });
      } catch (e) { return; }
      try { if (sessionStorage.getItem("crm_remav_vencida_depois") === "1") return; } catch (e) {}
    }
    // Só abre sozinho se houver algum aguardando OK; os segurados por promessa vão junto, numa seção recolhida.
    if (!lista.some((x) => x.status !== "promessa_ativa")) return;
    this.abrirVencidas(lista, !!previa);
  },

  vencidaItemHtml(x, previa) {
    const L = x.linha || {};
    const br = (iso) => String(iso || "").slice(0, 10).split("-").reverse().join("/");
    const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    const vs = x.vencidas || [];
    const totalAberto = vs.reduce((t, v) => t + (Number(v.valor) || 0), 0);
    const venc = vs.map((v) => `<div class="rv-l"><span>Parcela ${this.esc(v.parcela)} · venceu ${br(v.vencimento)}</span><b>${brl(v.valor)}</b></div>`).join("");
    const p = x.promessa, segurado = x.status === "promessa_ativa";
    const promessa = p ? `<details class="rv-prom${p.ativa ? " ativa" : ""}"><summary>📞 Promessa do operador para <b>${br(p.data)}</b>${p.ativa ? " · aguardando a data" : " · <b>não cumprida</b>"}
        <span>${this.esc([p.autor, p.canal].filter(Boolean).join(" · "))}</span>${p.texto ? `<em>ver registro</em>` : ""}</summary>${p.texto ? `<p>“${this.esc(p.texto)}”</p>` : ""}</details>` : "";
    const id = this.esc(x.id), pv = previa ? "true" : "false";
    const dias = Number(x.atrasoDias) || 0;
    // 18/12/2026: cartão enxuto. Uma linha com o que está em aberto e o boleto proposto; duas ações só (Não enviar e
    // Aprovar e enviar); o extrato virou link discreto ao lado do título.
    return `<div class="remav-venc-item rv-card" data-id="${id}"${segurado ? ' data-segurado="1"' : ""}>
      <div class="rv-cab">
        <div class="rv-id"><b>${this.esc(x.cliente || "Cliente")}</b><span>Título ${this.esc(x.titulo)} · ${this.esc([L.empreendimento, L.unidade].filter(Boolean).join(" · "))}${this.botaoExtrato(x)}</span></div>
        <span class="rv-atraso${dias > 20 ? " alto" : ""}">${dias} dias de atraso</span>
      </div>
      <div class="rv-fluxo">
        <div class="rv-b rv-aberto"><small>Em aberto</small>${venc}${vs.length > 1 ? `<div class="rv-l rv-tot"><span>Total</span><b>${brl(totalAberto)}</b></div>` : ""}</div>
        <div class="rv-seta">›</div>
        <div class="rv-b rv-prop"><small>${segurado ? "Boleto (se propuser)" : "Boleto que vai ao cliente"}</small><b>vence ${br(x.vencimentoProposto)}</b><span>multa 2% + juros 1% a.m.</span></div>
      </div>
      <div class="rv-obs">A parcela ${this.esc(x.parcela)} do mês (vence ${br(x.vencimento)}) não foi enviada por causa da vencida.</div>${promessa}
      <div class="remav-venc-acoes rv-acoes"><span class="remav-venc-msg"></span>
        <button type="button" class="btn btn-outline btn-sm" onclick="RemessaAvulsaApp.decidirVencida(this, false, ${pv})">Não enviar</button>
        ${segurado ? `<button type="button" class="btn btn-primary btn-sm" onclick="RemessaAvulsaApp.decidirVencida(this, 'propor', ${pv})">Propor mesmo assim</button>`
          : `<button type="button" class="btn btn-primary btn-sm" onclick="RemessaAvulsaApp.decidirVencida(this, true, ${pv})">Aprovar e enviar</button>`}</div>
    </div>`;
  },

  // 18/12/2026: decisões tomadas neste navegador (3 dias). Mesmo que a leitura venha atrasada, o cartão não volta.
  decididos() {
    let m = {};
    try { m = JSON.parse(localStorage.getItem("crm_remav_decididos") || "{}") || {}; } catch (e) {}
    const lim = Date.now() - 3 * 864e5;
    Object.keys(m).forEach((k) => { if (!(m[k] > lim)) delete m[k]; });
    return m;
  },
  lembrarDecidido(id) {
    if (!id) return;
    const m = this.decididos(); m[id] = Date.now();
    try { localStorage.setItem("crm_remav_decididos", JSON.stringify(m)); } catch (e) {}
  },

  // 15/12/2026: extrato do cliente (PDF do Sienge) direto no pop-up, para decidir na hora.
  botaoExtrato(x) {
    const L = x.linha || {};
    const cli = x.clienteId || L.clienteId;
    if (!cli || !x.titulo) return "";
    return `<button type="button" class="rv-link remav-venc-ext" data-customer-id="${this.esc(cli)}" data-title="${this.esc(x.titulo)}" data-name="${this.esc(x.cliente || L.cliente || "")}" data-unit="${this.esc(L.unidade || "")}" data-cc="${this.esc(L.cc || "")}" onclick="RemessaAvulsaApp.verExtrato(this)" title="Abre o extrato do título no Sienge (PDF)">📄 extrato</button>`;
  },

  verExtrato(btn) {
    if (typeof window.visualizarExtratoDireto !== "function") { alert("O extrato não está disponível nesta tela. Recarregue a página."); return; }
    window.visualizarExtratoDireto(btn);
  },

  abrirVencidas(lista, previa) {
    let pop = document.getElementById("remav-venc");
    if (pop) pop.remove();
    pop = document.createElement("div");
    pop.id = "remav-venc";
    pop.className = "cem-modal";
    const cfg = this.state.cfg || this.CFG_PADRAO;
    const comProm = lista.filter((x) => x.status === "promessa_ativa");
    lista = lista.filter((x) => x.status !== "promessa_ativa");
    if (!document.getElementById("remav-venc-css")) {
      const st = document.createElement("style"); st.id = "remav-venc-css";
      st.textContent = `.remav-venc-prom { margin: 8px 0 0; padding: 8px 10px; border-radius: 8px; background: #fef3c7; border: 1px solid #fcd34d; color: #78350f; font-size: .84rem; display: flex; flex-wrap: wrap; gap: 2px 8px; align-items: baseline; }
        .remav-venc-prom.ativa { background: #ecfdf5; border-color: #6ee7b7; color: #065f46; }
        .remav-venc-prom span { color: inherit; opacity: .8; } .remav-venc-prom i { flex-basis: 100%; }
        .remav-venc-promsec { margin-top: 12px; border-top: 1px solid #e2e8f0; padding-top: 10px; }
        .remav-venc-promsec > summary { cursor: pointer; font-weight: 600; color: #065f46; margin-bottom: 8px; }`;
      document.head.appendChild(st);
    }
    pop.innerHTML = `<div class="cem-card rv-pop" role="dialog" aria-modal="true" aria-labelledby="remav-venc-tit" style="max-width:900px;width:96vw;">
      <div class="cem-head rv-head"><div><h3 id="remav-venc-tit">Boleto da parcela em aberto <span class="rv-n">${lista.length}</span></h3>
        <p>${lista.length === 1 ? "Um cliente tem" : lista.length + " clientes têm"} parcela vencida. Em vez da parcela do mês, o boleto vai com a vencida. Nada foi gerado no Sienge ainda.</p></div></div>
      <div class="cem-body rv-body" style="max-height:66vh;overflow:auto;">
        <details class="rv-email" id="remav-venc-email"><summary>✉️ Texto do e-mail que o cliente recebe</summary>
          <div>${this.esc(cfg.assuntoVencida || this.CFG_PADRAO.assuntoVencida)}\n\n${this.esc(cfg.corpoVencida || this.CFG_PADRAO.corpoVencida)}</div></details>
        ${lista.map((x) => this.vencidaItemHtml(x, previa)).join("")}
        ${comProm.length ? `<details class="remav-venc-promsec"${lista.length ? "" : " open"}><summary>📞 Com promessa de pagamento do operador (${comProm.length}): o boleto espera a data prometida</summary>
          <p style="margin:0 0 8px;color:#475569;font-size:.84rem;">O operador registrou nas ocorrências que o cliente vai pagar numa data que ainda não passou. Se a data passar sem pagamento, o cliente volta para a lista acima com o aviso "não cumprida".</p>
          ${comProm.map((x) => this.vencidaItemHtml(x, previa)).join("")}</details>` : ""}
      </div>
      <div class="cem-foot rv-foot">
        <span id="remav-venc-reconf-msg" class="rv-foot-msg"></span>
        <button type="button" class="rv-link" onclick="RemessaAvulsaApp.reconferirVencidas(this, ${previa ? "true" : "false"})" title="Tira da lista quem já tem boleto válido ou já pagou">↻ Reconferir no Sienge</button>
        <button type="button" class="btn btn-fechar" onclick="RemessaAvulsaApp.fecharVencidas(${previa ? "true" : "false"})" title="Decide depois: volta na próxima entrada">Fechar</button>
      </div>
    </div>`;
    document.body.appendChild(pop);
    // 15/12/2026: ao abrir, já reconfere no Sienge: quem tem boleto ainda válido (28 dias) ou já pagou sai sozinho.
    if (!previa) { const b = pop.querySelector('button[onclick^="RemessaAvulsaApp.reconferirVencidas"]'); if (b) this.reconferirVencidas(b, false); }
  },

  // 11/12/2026: reconfere as pendências no Sienge (boleto ainda válido ou parcela paga saem da lista).
  async reconferirVencidas(btn, previa) {
    const out = document.getElementById("remav-venc-reconf-msg");
    if (previa) { out.textContent = "Prévia: nada é conferido."; return; }
    btn.disabled = true; out.textContent = "Conferindo no Sienge…";
    try {
      const auth = window.MouraAuth;
      const token = auth && typeof auth.getIntegraToken === "function" ? await auth.getIntegraToken() : "";
      const headers = { "Content-Type": "application/json" };
      if (token) headers["X-Integra-Token"] = token;
      const res = await fetch("/api/remessa-avulsa-email", { method: "POST", headers, body: JSON.stringify({ acao: "aprovar-vencida", reavaliar: true }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j.error) throw new Error(j.error || ("HTTP " + res.status));
      (j.descartados || []).forEach((d) => {
        const it = document.querySelector(`#remav-venc .remav-venc-item[data-id="${d.id}"]`);
        if (it) { it.style.opacity = ".55"; it.querySelectorAll("button").forEach((b) => { b.disabled = true; }); const m = it.querySelector(".remav-venc-msg"); if (m) m.textContent = d.motivo; this.marcarFeito(it, previa); }
      });
      out.textContent = (j.descartados || []).length ? (j.descartados.length + " saíram da lista (boleto válido ou já pago).") : "Todos continuam pendentes.";
    } catch (e) { out.textContent = (e && e.message) || "Falhou."; }
    btn.disabled = false;
  },

  decidirDaLista(id) {
    const e = ((this.gerados().lista) || []).find((x) => x.id === id) || (this.listaGerados() || []).find((x) => x.id === id);
    if (e) this.abrirVencidas([e], false);
  },

  // 11/12/2026: quando todos os cartões do aviso foram decididos, a janela fecha sozinha.
  marcarFeito(item, previa) {
    if (!item) return;
    item.dataset.feito = "1";
    if (!previa) this.lembrarDecidido(item.dataset.id);
    // 18/12/2026: o cartão decidido sai da tela (não fica apagado no meio da lista).
    setTimeout(() => { item.classList.add("rv-saindo"); setTimeout(() => { if (item.parentNode && item.closest("#remav-venc")) item.style.display = "none"; }, 400); }, 900);
    const pop = document.getElementById("remav-venc");
    if (!pop) return;
    const itens = pop.querySelectorAll(".remav-venc-item");
    const n = pop.querySelector(".rv-n");
    if (n) n.textContent = String(Array.from(itens).filter((x) => x.dataset.feito !== "1" && x.dataset.segurado !== "1").length);
    if (!itens.length || Array.from(itens).some((x) => x.dataset.feito !== "1" && x.dataset.segurado !== "1")) return;
    clearTimeout(this._fechaVenc);
    this._fechaVenc = setTimeout(() => {
      const p = document.getElementById("remav-venc");
      if (p) p.remove();
      if (typeof window.showToast === "function") window.showToast("Tudo decidido.", "success");
    }, 1200);
  },

  fecharVencidas(previa) {
    const pop = document.getElementById("remav-venc");
    if (pop) pop.remove();
    if (!previa) { try { sessionStorage.setItem("crm_remav_vencida_depois", "1"); } catch (e) {} }
  },

  async decidirVencida(btn, enviar, previa, forcar) {
    const item = btn.closest(".remav-venc-item");
    const msg = item.querySelector(".remav-venc-msg");
    if (previa) { msg.textContent = "Prévia: nada é enviado."; return; }
    const propor = enviar === "propor";
    if (propor && !confirm("O operador registrou promessa de pagamento. Propor o boleto da parcela em aberto mesmo assim? (Ele ainda espera o seu OK para enviar.)")) return;
    if (enviar === true && !forcar && !confirm("Gerar no Sienge o boleto da parcela em aberto e enviar ao cliente?")) return;
    item.querySelectorAll("button").forEach((b) => { b.disabled = true; });
    msg.textContent = propor ? "Registrando…" : enviar ? "Gerando e enviando…" : "Registrando…";
    try {
      const auth = window.MouraAuth;
      const token = auth && typeof auth.getIntegraToken === "function" ? await auth.getIntegraToken() : "";
      const headers = { "Content-Type": "application/json" };
      if (token) headers["X-Integra-Token"] = token;
      const corpo = propor ? { acao: "aprovar-vencida", id: item.dataset.id, propor: true } : { acao: "aprovar-vencida", id: item.dataset.id, enviar: enviar === true, forcar: !!forcar };
      const res = await fetch("/api/remessa-avulsa-email", { method: "POST", headers, body: JSON.stringify(corpo) });
      const j = await res.json().catch(() => ({}));
      // Promessa registrada depois da proposta: confirma antes de enviar.
      if (res.status === 409 && j.promessa && enviar === true && !forcar) {
        item.querySelectorAll("button").forEach((b) => { b.disabled = false; }); msg.textContent = "";
        if (confirm((j.error || "O operador registrou promessa de pagamento.") + "\n\nEnviar o boleto mesmo assim?")) return this.decidirVencida(btn, true, previa, true);
        return;
      }
      if (j.descartado) { msg.textContent = j.error; item.style.opacity = ".55"; this.marcarFeito(item, previa); return; }
      if (!res.ok || j.error) throw new Error(j.error || ("HTTP " + res.status));
      msg.textContent = propor ? "Proposto: agora aguarda o seu OK na lista acima (reabra o aviso)." : enviar ? "Enviado para " + (j.para || "o cliente") + "." : "Não será enviado.";
      item.style.opacity = ".55";
      this.marcarFeito(item, previa);
      if (this.state.aba === "gerados" && typeof this.carregarGerados === "function") this.carregarGerados();
    } catch (e) {
      msg.textContent = (e && e.message) || "Falhou.";
      item.querySelectorAll("button").forEach((b) => { b.disabled = false; });
    }
  },

  async carregarEmpresas() {
    if (this.empresasLista().length) return;
    if (!window.SiengeApiService || typeof SiengeApiService.getCompanies !== "function") return;
    try {
      const lista = await SiengeApiService.getCompanies();
      if (window.AppState) AppState.companies = lista || [];
      this.pintarEmpresas();
    } catch (e) {}
  },

  render() {
    const root = document.getElementById("remessa-avulsa-root");
    if (!root) return;
    const st = this.state;
    // Abas: Parcelas (a remessa e o envio do boleto) e Configurações (título, caixa e texto do e-mail).
    const aba = (id, ico, rot) => `<button type="button" role="tab" aria-selected="${st.aba === id}" class="ml-tab ${st.aba === id ? "is-active" : ""}" onclick="RemessaAvulsaApp.setAba('${id}')"><i data-lucide="${ico}"></i> ${rot}</button>`;
    // 30/12/2026 (Israel): os textos dos dois e-mails saíram daqui e ficam em Réguas › Eventos e avulsos (editor padrão).
    const linkCfg = window.CentralEmailApp ? `<button type="button" class="remav-link-cfg" onclick="try{sessionStorage.setItem('crg-regua','eventos')}catch(e){}; if(window.CentralReguas) CentralReguas._sel='eventos'; CentralEmailApp.setAba('reguas')" title="Abrir os e-mails do boleto avulso em Réguas › Eventos e avulsos"><i data-lucide="settings"></i> Textos dos e-mails em Réguas › Eventos e avulsos</button>` : "";
    const abas = `<div class="ml-tabs remav-abas" role="tablist">${aba("parcelas", "list", "Parcelas")}${aba("gerados", "file-check", "Boletos gerados")}${linkCfg}</div>`;
    if (st.aba === "config") st.aba = "parcelas";
    if (st.aba === "gerados") {
      root.innerHTML = abas + this.geradosHtml();
      this.pintarGerados();
      if (window.lucide) window.lucide.createIcons();
      return;
    }
    if (st.aba === "config") {
      root.innerHTML = abas + this.configHtml();
      this.ligarConfig();
      if (window.lucide) window.lucide.createIcons();
      return;
    }
    // 27/11/2026: tela no padrão do Integra. Filtros, busca e ações numa linha; regra em nota recolhível;
    // KPIs compactos com o status do batimento; tabela cc-table (cabeçalho verde fixo, zebra, valores alinhados).
    root.innerHTML = abas + `
      <div class="remav-painel">
        <div class="remav-filtros">
          <div id="remav-emp"></div>
          <label class="remav-campo">Início<input type="date" id="remav-de" value="${this.esc(st.de)}"></label>
          <label class="remav-campo">Fim<input type="date" id="remav-ate" value="${this.esc(st.ate)}"></label>
          <label class="remav-campo remav-busca">Buscar<input type="search" id="remav-busca" placeholder="Título, cliente ou empreendimento" value="${this.esc(st.busca)}"></label>
          <div class="remav-acoes">
            <button type="button" class="btn btn-primary cc-atualizar" id="remav-analisar"><i data-lucide="refresh-cw" style="width:14px;height:14px;"></i> Analisar</button>
            <button type="button" class="btn btn-excel" id="remav-excel" title="Exportar a tabela atual para Excel" ${st.linhas.length ? "" : "disabled"}><i data-lucide="download" style="width:14px;height:14px;"></i> Exportar em Excel</button>
            <button type="button" class="btn btn-outline remav-enviar" id="remav-enviar" title="Enviar por e-mail o boleto das parcelas marcadas (o boleto precisa já estar gerado no Sienge)" onclick="RemessaAvulsaApp.enviarSelecionados()" disabled><i data-lucide="mail" style="width:14px;height:14px;"></i> <span id="remav-enviar-rot">Enviar por e-mail</span></button>
          </div>
        </div>
        <details class="remav-regra">
          <summary><i data-lucide="info" style="width:13px;height:13px;"></i> Quais parcelas entram?</summary>
          <p>Parcelas do período que ainda não têm boleto nem recebimento, com situação Normal e condição Parcelas Mensais ou Parcela Acordo. Entrada, sinal e parcela única não entram. Cliente com financiamento em aberto também fica de fora. O batimento do mês corrente roda todo dia às 7h. A conta é a do centro de custo de parceria da obra (ex.: 13701 para o 13700), quando ele existe e tem conta cadastrada; senão, a conta do próprio centro de custo do título.</p>
        </details>
      </div>
      <div class="remav-resumo">
        <div id="remav-kpis" class="remav-kpis"></div>
        <div id="remav-status" class="remav-status"></div>
      </div>
      <div class="cc-scroll remav-scroll">
        <table class="cc-table remav-tabela" id="remav-tabela">
          <colgroup><col style="width:34px"><col style="width:8%"><col style="width:14%"><col style="width:6%"><col style="width:15%"><col style="width:6%"><col style="width:6%"><col style="width:7%"><col><col style="width:8%"><col style="width:150px"></colgroup>
          <thead><tr id="remav-head"></tr></thead>
          <tbody id="remav-body"></tbody>
        </table>
      </div>`;
    this.ligar();
    this.pintarEmpresas();
    this.pintarKpis();
    this.pintarStatus();
    this.pintarTabela();
    if (window.lucide) window.lucide.createIcons();
  },

  ligar() {
    const de = document.getElementById("remav-de");
    const ate = document.getElementById("remav-ate");
    const busca = document.getElementById("remav-busca");
    const analisar = document.getElementById("remav-analisar");
    const excel = document.getElementById("remav-excel");
    if (de) de.addEventListener("change", () => { this.state.de = de.value; });
    if (ate) ate.addEventListener("change", () => { this.state.ate = ate.value; });
    if (busca) busca.addEventListener("input", () => {
      this.state.busca = busca.value;
      this.pintarTabela();
      this.pintarKpis();
    });
    if (analisar) analisar.addEventListener("click", () => this.analisar());
    if (excel) excel.addEventListener("click", () => this.exportar());
    if (window.MlEmpresaFilter) {
      MlEmpresaFilter.bind("remav-empresas", {
        toggleOpen: () => {
          this.state.empOpen = !this.state.empOpen;
          this.pintarEmpresas();
        },
        setQuery: (q) => {
          this.state.empQuery = q;
          const list = document.getElementById("remav-empresas-list");
          if (list && window.MlEmpresaFilter) {
            list.innerHTML = MlEmpresaFilter.listHtml({
              id: "remav-empresas",
              items: this.empresasLista(),
              selectedIds: this.state.empresas,
              query: q
            });
          }
        },
        toggleId: (id, on) => {
          const set = new Set(this.state.empresas.map(String));
          if (on) set.add(String(id));
          else set.delete(String(id));
          this.state.empresas = Array.from(set);
          this.pintarEmpresas();
          this.pintarTabela();
          this.pintarKpis();
        },
        selectAll: () => {
          this.state.empresas = this.empresasLista().map((e) => e.id);
          this.pintarEmpresas();
          this.pintarTabela();
          this.pintarKpis();
        },
        selectNone: () => {
          this.state.empresas = [];
          this.pintarEmpresas();
          this.pintarTabela();
          this.pintarKpis();
        }
      });
    }
  },

  pintarEmpresas() {
    const host = document.getElementById("remav-emp");
    if (!host || !window.MlEmpresaFilter) return;
    host.innerHTML = MlEmpresaFilter.html({
      id: "remav-empresas",
      label: "Empresas",
      items: this.empresasLista(),
      selectedIds: this.state.empresas,
      open: this.state.empOpen,
      query: this.state.empQuery,
      emptyMeansAll: true
    });
    if (window.lucide) window.lucide.createIcons();
    if (this.state.empOpen && this.state.empQuery) {
      const input = document.getElementById("remav-empresas-search");
      if (input) {
        input.focus();
        const n = input.value.length;
        try { input.setSelectionRange(n, n); } catch (e) {}
      }
    }
  },

  visiveis() {
    const q = String(this.state.busca || "").trim().toLowerCase();
    const emp = new Set(this.state.empresas.map(String));
    let rows = this.state.linhas.filter((r) => !emp.size || emp.has(String(r.empresaId)));
    // 02/12/2026: parcela que ganhou boleto no Sienge fora do Integra (depois do batimento) sai da lista;
    // a que o Integra gerou e enviou continua, marcada como Enviado.
    // 09/12/2026: a que o Integra gerou o boleto e o e-mail falhou também continua, com "Tentar de novo".
    rows = rows.filter((r) => !(r.conf === "boleto" && !this.enviado(r) && !this.geradoPeloIntegra(r)));
    if (q) {
      rows = rows.filter((r) => {
        const blob = [r.conta, r.empresa, r.cc, r.empreendimento, r.titulo, r.parcela, r.clienteId, r.cliente].join(" ").toLowerCase();
        return blob.indexOf(q) >= 0;
      });
    }
    const col = this.state.sort;
    const dir = this.state.dir === "desc" ? -1 : 1;
    rows = rows.slice().sort((a, b) => {
      const va = String(a[col] == null ? "" : a[col]);
      const vb = String(b[col] == null ? "" : b[col]);
      const na = Number(va);
      const nb = Number(vb);
      if (va !== "" && vb !== "" && Number.isFinite(na) && Number.isFinite(nb) && String(na) === va && String(nb) === vb) {
        return (na - nb) * dir;
      }
      return va.localeCompare(vb, "pt-BR", { numeric: true }) * dir;
    });
    return rows;
  },

  pintarKpis() {
    const box = document.getElementById("remav-kpis");
    if (!box) return;
    if (!this.state.analisou || this.state.conferindo) {
      box.innerHTML = "";
      return;
    }
    // 23/12/2026: cartões Parcelas/Títulos/Clientes retirados a pedido do Israel (a tabela já mostra a contagem).
    box.innerHTML = "";
  },

  pintarStatus() {
    const box = document.getElementById("remav-status");
    if (!box) return;
    // O carregamento aparece dentro da tabela (pintarTabela); aqui fica só a linha de status.
    if (this.state.loading) {
      box.innerHTML = "";
    } else if (this.state.erro) {
      box.innerHTML = `<span class="remav-tag is-erro"><i data-lucide="alert-triangle" style="width:13px;height:13px;"></i> ${this.esc(this.state.erro)}</span>`;
    } else if (this.state.pulado === "primeiro-dia-util" && !this.state.analisou) {
      box.innerHTML = `<span class="remav-tag"><i data-lucide="calendar" style="width:13px;height:13px;"></i> Hoje é o primeiro dia útil do mês: é o dia da remessa mensal, então o batimento das 7h não roda. Analisar lê o Sienge se precisar.</span>`;
    } else if (this.state.origem === "7h" && this.state.batimentoEm) {
      // Conferência com o Sienge (lista das 7h x agora): o que já foi pago, os boletos gerados e as novas.
      let conf = "";
      if (this.state.conferindo) conf = " · conferindo com o Sienge agora…";
      else if (this.state.conferenciaErro) conf = " · não consegui conferir com o Sienge: " + this.state.conferenciaErro;
      else if (this.state.conferidaEm) {
        const n = (c) => this.state.linhas.filter((r) => r.conf === c).length;
        const hora = new Date(this.state.conferidaEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
        conf = " · conferido com o Sienge às " + hora + ": " + n("paga") + " paga(s), " + n("boleto") + " com boleto gerado (fora da lista), "
          + n("pendente") + " ainda sem boleto, " + n("saiu") + " fora do extrato, " + n("nova") + " nova(s)";
      }
      const alerta = !this.state.conferindo && this.state.linhas.some((r) => r.conf === "paga" || r.conf === "saiu");
      box.innerHTML = `<span class="remav-tag${alerta ? " is-erro" : " is-info"}"><i data-lucide="${this.state.conferindo ? "loader" : "clock"}" style="width:13px;height:13px;"></i> Batimento das 7h · ${this.esc(this.state.batimentoEm)}${this.esc(conf)}.</span>`;
      const au = this.state.auto;
      if (au) {
        const txt = "Envio automático: " + Number(au.enviados || 0) + " enviado(s), " + Number(au.erros || 0) + " com erro"
          + (Number(au.falta || 0) > 0 ? ", " + au.falta + " ainda na fila" : "") + (au.falhaGeral ? " · falha: " + au.falhaGeral : "") + ".";
        const dica = (au.ultimosErros || []).map((x) => x.titulo + "/" + x.parcela + ": " + x.erro).join("\n");
        box.innerHTML += ` <span class="remav-tag${Number(au.erros || 0) || au.falhaGeral ? " is-erro" : " is-info"}" title="${this.esc(dica)}"><i data-lucide="send" style="width:13px;height:13px;"></i> ${this.esc(txt)}</span>`;
      }
    } else {
      box.innerHTML = "";
    }
    if (window.lucide) window.lucide.createIcons();
  },

  th(col) {
    const centro = ["cc", "titulo", "parcela", "clienteId", "vencimento"].indexOf(col.id) >= 0;
    const ativo = this.state.sort === col.id;
    const ico = ativo ? (this.state.dir === "desc" ? "chevron-down" : "chevron-up") : "chevrons-up-down";
    return `<th class="${centro ? "is-center" : ""}${ativo ? " is-sorted" : ""}" onclick="RemessaAvulsaApp.ordenar('${col.id}')" style="cursor:pointer;user-select:none;">${this.esc(col.label === "Centro de Custo" ? "C. custo" : col.label)} <i data-lucide="${ico}" style="width:11px;height:11px;vertical-align:-1px;opacity:${ativo ? 1 : 0.6};"></i></th>`;
  },

  pintarTabela() {
    const head = document.getElementById("remav-head");
    const body = document.getElementById("remav-body");
    if (!head || !body) return;
    const visiveis = this.state.loading || this.state.conferindo || !this.state.analisou ? [] : this.visiveis();
    const marcaveis = visiveis.filter((r) => !this.enviado(r));
    const todasMarcadas = marcaveis.length > 0 && marcaveis.every((r) => this.state.sel.has(this.chave(r)));
    head.innerHTML = `<th class="is-center"><input type="checkbox" title="Marcar todas as parcelas ainda não enviadas" ${todasMarcadas ? "checked" : ""} ${marcaveis.length ? "" : "disabled"} onchange="RemessaAvulsaApp.marcarTodas(this.checked)"></th>`
      + this.COLS.map((c) => this.th(c)).join("") + `<th class="is-center">E-mail do boleto</th>`;
    if (this.state.conferindo) {
      // 02/12/2026: enquanto confere o batimento das 7h com o Sienge, a lista antiga não aparece.
      body.innerHTML = `<tr><td colspan="11" class="remav-vazio">
        <div class="ml-load" style="margin:8px auto;">
          <div class="loading-spinner" aria-hidden="true"></div>
          <div class="loading-status-text">Atualizando com o Sienge: conferindo o batimento das 7h…</div>
        </div></td></tr>`;
    } else if (this.state.loading) {
      const w = Math.max(8, Math.min(100, this.state.progresso || 8));
      body.innerHTML = `<tr><td colspan="11" class="remav-vazio">
        <div class="ml-load" style="margin:8px auto;">
          <div class="loading-spinner" aria-hidden="true"></div>
          <div class="loading-status-text">${this.esc(this.state.status || "Analisando…")}</div>
          <div class="ml-load-track"><div class="loading-progress-bar" style="width:${w}%"></div></div>
        </div></td></tr>`;
    } else if (!this.state.analisou) {
      body.innerHTML = `<tr><td colspan="11" class="remav-vazio">Escolha o período e clique em Analisar.</td></tr>`;
    } else {
      const rows = visiveis;
      if (!rows.length) {
        body.innerHTML = `<tr><td colspan="11" class="remav-vazio">Nenhuma parcela elegível nesse período.</td></tr>`;
      } else {
        // 02/12/2026: agrupado por conta (o boleto sai na conta da linha); dentro do grupo vale a ordenação escolhida.
        const grupos = new Map();
        rows.forEach((r) => {
          const n = this.numeroConta(r.conta) || "";
          if (!grupos.has(n)) grupos.set(n, []);
          grupos.get(n).push(r);
        });
        const chavesGrupo = Array.from(grupos.keys()).sort((a, b) => (a ? 0 : 1) - (b ? 0 : 1) || a.localeCompare(b, "pt-BR", { numeric: true }));
        const linhaGrupo = (n, lista) => {
          const marc = lista.filter((r) => this.marcavel(r));
          const todas = marc.length > 0 && marc.every((r) => this.state.sel.has(this.chave(r)));
          const empresas = Array.from(new Set(lista.map((r) => r.empresa).filter(Boolean)));
          return `<tr class="remav-grupo" style="background:#e7f6ee;color:#105436;font-weight:800;">
            <td class="is-center" style="background:#e7f6ee;">${marc.length ? `<input type="checkbox" title="Marcar as parcelas desta conta" ${todas ? "checked" : ""} onchange="RemessaAvulsaApp.marcarConta('${this.esc(n)}', this.checked)">` : ""}</td>
            <td colspan="10" style="background:#e7f6ee;color:#105436;">${n ? "Conta " + this.esc(n) : "Sem conta cadastrada"} · ${lista.length} parcela(s)${empresas.length ? " · " + this.esc(empresas.join(" / ")) : ""}</td>
          </tr>`;
        };
        body.innerHTML = chavesGrupo.map((n) => linhaGrupo(n, grupos.get(n)) + grupos.get(n).map((r) => `<tr>
          <td class="is-center">${this.marcavel(r) ? `<input type="checkbox" ${this.state.sel.has(this.chave(r)) ? "checked" : ""} onchange="RemessaAvulsaApp.marcar('${this.esc(this.chave(r))}', this.checked)">` : ""}</td>
          <td title="${this.esc(r.conta || "")}">${this.esc(this.numeroConta(r.conta) || "—")}</td>
          <td title="${this.esc(r.empresa)}">${this.esc(r.empresa)}</td>
          <td class="is-center">${this.esc(r.cc)}</td>
          <td title="${this.esc(r.empreendimento)}">${this.esc(r.empreendimento)}</td>
          <td class="is-center">${this.esc(r.titulo)}</td>
          <td class="is-center">${this.esc(r.parcela)}</td>
          <td class="is-center">${this.esc(r.clienteId)}</td>
          <td title="${this.esc(r.cliente)}">${this.esc(r.cliente)}${this.conferenciaTag(r)}</td>
          <td class="is-center">${this.esc(this.fmtData(r.vencimento))}</td>
          <td class="is-center remav-email-cel">${this.celulaEnvio(r)}</td>
        </tr>`).join("")).join("");
      }
    }
    this.pintarBotaoEnviar();
    const excel = document.getElementById("remav-excel");
    if (excel) excel.disabled = this.state.loading || !this.visiveis().length;
    const analisar = document.getElementById("remav-analisar");
    if (analisar) analisar.disabled = !!this.state.loading;
    if (window.lucide) window.lucide.createIcons();
  },

  ordenar(col) {
    if (this.state.sort === col) this.state.dir = this.state.dir === "asc" ? "desc" : "asc";
    else {
      this.state.sort = col;
      this.state.dir = "asc";
    }
    this.pintarTabela();
  },

  etapa(texto, progresso) {
    this.state.status = texto;
    this.state.progresso = progresso;
    this.pintarStatus();
    // O progresso aparece dentro da tabela: atualiza só a linha de carga, sem refazer o cabeçalho.
    const txt = document.querySelector("#remav-body .loading-status-text");
    const bar = document.querySelector("#remav-body .loading-progress-bar");
    if (txt && bar) {
      txt.textContent = texto || "Analisando…";
      bar.style.width = Math.max(8, Math.min(100, progresso || 8)) + "%";
    } else if (this.state.loading) {
      this.pintarTabela();
    }
  },

  dias(iso) {
    const p = String(iso || "").slice(0, 10).split("-");
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 12).getTime();
  },

  meio(de, ate) {
    const a = this.dias(de);
    const b = this.dias(ate);
    const m = new Date(a + Math.floor((b - a) / 2));
    const mid = this.iso(m);
    const next = new Date(m);
    next.setDate(next.getDate() + 1);
    return { mid: mid, next: this.iso(next) };
  },

  async bulk(path) {
    const once = window.siengeFetchWithRetry;
    if (typeof once !== "function") throw new Error("API Sienge indisponível.");
    const payload = await once(path, 4);
    if (!payload) return [];
    if (Array.isArray(payload)) return payload;
    if (Array.isArray(payload.data)) return payload.data;
    if (Array.isArray(payload.results)) return payload.results;
    return [];
  },

  async bulkPeriodo(montar, de, ate, depth) {
    try {
      return await this.bulk(montar(de, ate));
    } catch (err) {
      if (Number(err && err.status) !== 507 || de >= ate || depth > 8) throw err;
      const corte = this.meio(de, ate);
      if (!corte.mid || corte.mid < de || corte.mid >= ate || corte.next > ate) throw err;
      const esq = await this.bulkPeriodo(montar, de, corte.mid, depth + 1);
      const dir = await this.bulkPeriodo(montar, corte.next, ate, depth + 1);
      return esq.concat(dir);
    }
  },

  nomeEmpresa(id, fallback) {
    if (typeof getCompanyName === "function" && id) {
      const nome = getCompanyName(id, true);
      if (nome && nome.indexOf("Empresa #") !== 0) return nome;
    }
    return String(fallback || (id ? ("Empresa " + id) : "")).toUpperCase();
  },

  nomeCc(id, fallback) {
    if (typeof getCostCenterName === "function" && id) {
      const nome = getCostCenterName(id);
      if (nome) return String(nome).replace(/^(?:C\.C\.\s*)?(?:\d+\s*-\s*)+/i, "").trim().toUpperCase();
    }
    return String(fallback || "").toUpperCase();
  },

  async mapaContas() {
    const mapa = {};
    const app = window.CentrosCustoApp;
    if (!app || typeof app.carregarContasParceria !== "function") return mapa;
    try {
      const remoto = await app.carregarContasParceria();
      Object.keys(remoto || {}).forEach((id) => {
        const c = remoto[id] && remoto[id].conta;
        if (!c || !c.numero) return;
        const ag = String(c.agencia || "").trim();
        mapa[String(id)] = "Agencia: " + ag + " C/C: " + String(c.numero).trim();
      });
    } catch (e) {}
    return this.contasComParceria(mapa);
  },

  /**
   * 02/12/2026: obra com parceria (ex.: 13700 e 13701 - PARCERIA) gera o boleto na conta do parceiro.
   * O CC de parceria é o da mesma obra (mesmo id sem os 2 últimos dígitos), da mesma empresa, com
   * "parceiro/parceria" no nome e com conta cadastrada; sem ele, fica a conta do próprio CC do título.
   */
  contasComParceria(mapa) {
    const lista = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || [];
    const ccs = lista.filter((c) => c && typeof c === "object" && c.id != null);
    if (!ccs.length) return mapa;
    const app = window.CentrosCustoApp;
    const ehParceiro = (c) => {
      if (app && typeof app.isParceiro === "function") {
        try { return app.isParceiro(c); } catch (e) {}
      }
      return /parce(ir|ri)/i.test(String(c.name || ""));
    };
    const empresa = (c) => String(c.idCompany || c.companyId || "");
    const parceiros = ccs.filter(ehParceiro).sort((a, b) => Number(a.id) - Number(b.id));
    const saida = Object.assign({}, mapa);
    ccs.forEach((cc) => {
      const id = String(cc.id);
      if (ehParceiro(cc) || id.length < 3) return;
      const obra = id.slice(0, -2);
      const par = parceiros.find((p) => String(p.id).slice(0, -2) === obra && String(p.id) !== id
        && (!empresa(cc) || !empresa(p) || empresa(cc) === empresa(p)) && mapa[String(p.id)]);
      if (par) saida[id] = mapa[String(par.id)];
    });
    return saida;
  },

  obj(v) {
    return v && typeof v === "object" ? v : null;
  },

  titulosDoExtrato(row) {
    if (!row || typeof row !== "object") return [];
    if (row.billReceivableId || row.receivableBillId || Array.isArray(row.installments)) return [row];
    const nested = row.billsReceivable || row.bills;
    return Array.isArray(nested) ? nested : [];
  },

  semRecebimento(inst) {
    const recs = inst && inst.receipts;
    if (!recs) return true;
    const lista = Array.isArray(recs) ? recs : [recs];
    if (!lista.length) return true;
    return lista.every((r) => !r || r.type == null || String(r.type).trim() === "");
  },

  boletoNaoGerado(inst) {
    const v = inst && inst.sentToScripturalCharge;
    return v === false || v === "false" || v === 0 || v === "0";
  },

  situacaoNormal(valor) {
    return String(valor || "").trim().toLowerCase() === "normal";
  },

  condicaoElegivel(id, descricao) {
    const d = String(descricao || "");
    const i = String(id || "");
    if (d.indexOf("Entrada") >= 0) return false;
    if (i.indexOf("SI") >= 0) return false;
    if (d.indexOf("Unica") >= 0 || d.indexOf("Única") >= 0) return false;
    if (i.indexOf("SA") >= 0) return false;
    if (d === "Parcelas Mensais") return true;
    if (d.indexOf("Parcela Acordo") >= 0) return true;
    return false;
  },

  termoDaLinha(row) {
    const termo = this.obj(row && row.paymentTerm) || {};
    return {
      id: termo.id != null ? termo.id : (row && (row.paymentTermId || row.conditionType)),
      descricao: termo.descrition || termo.description || termo.name || ""
    };
  },

  soDigitos(v) {
    return String(v == null ? "" : v).replace(/\D/g, "");
  },

  async financiamentosAbertos() {
    const titulos = new Set();
    const clientes = new Set();
    const app = window.FinanciamentoApp;
    if (!app || typeof app.listOpenProcesses !== "function") return { titulos, clientes };
    try { if (app.puxarNuvem) await app.puxarNuvem(true); } catch (e) {}
    app.listOpenProcesses().forEach((row) => {
      const proc = row && row.proc;
      if (!proc) return;
      const titulo = this.soDigitos(proc.titulo);
      const cliente = this.soDigitos(proc.customerId);
      if (titulo) titulos.add(titulo);
      if (cliente) clientes.add(cliente);
    });
    return { titulos, clientes };
  },

  semFinanciamento(linhas, fin) {
    return linhas.filter((r) => !fin.titulos.has(this.soDigitos(r.titulo)) && !fin.clientes.has(this.soDigitos(r.clienteId)));
  },

  async carregarBatimento() {
    if (this.state.analisou || this.state.loading) return;
    // Supabase: o batimento das 7h fica em configuracoes ("remessa_avulsa_batimento/atual").
    if (!window.DadosNucleo || typeof window.DadosNucleo.lerConfig !== "function") return;
    const mes = this.mesCorrente();
    try {
      const snap = await window.DadosNucleo.lerConfig("atual", "remessa_avulsa_batimento");
      const existe = snap && (typeof snap.exists === "function" ? snap.exists() : snap.exists);
      if (!existe || this.state.analisou || this.state.loading) return;
      const data = snap.data() || {};
      // Primeiro dia útil do mês: o batimento das 7h não roda (é o dia da remessa mensal).
      if (data.pulado === "primeiro-dia-util" && data.date === this.iso(new Date())) {
        this.state.pulado = data.pulado;
        this.pintarStatus();
        return;
      }
      if (!data.done || data.de !== mes.de || data.ate !== mes.ate || !Array.isArray(data.linhas)) return;
      const fin = await this.financiamentosAbertos();
      if (this.state.analisou || this.state.loading) return;
      const contas = await this.mapaContas();
      this.state.de = mes.de;
      this.state.ate = mes.ate;
      this.state.linhas = this.semFinanciamento(data.linhas, fin).map((r) => ({
        conta: r.conta || contas[String(r.cc)] || "",
        empresaId: r.empresaId,
        empresa: this.nomeEmpresa(r.empresaId, r.empresa),
        cc: r.cc,
        empreendimento: this.nomeCc(r.cc, r.empreendimento),
        titulo: r.titulo,
        parcela: r.parcela,
        clienteId: r.clienteId,
        cliente: r.cliente,
        unidade: r.unidade || "",
        vencimento: r.vencimento
      }));
      this.state.analisou = true;
      this.state.origem = "7h";
      this.carregarEnvios();
      const quando = data.at ? new Date(data.at) : null;
      this.state.batimentoEm = quando && !isNaN(quando.getTime())
        ? quando.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })
        : this.fmtData(data.date);
      // 09/12/2026: andamento do envio automático das 7h (remessa_avulsa_batimento/auto).
      try {
        const sa = await window.DadosNucleo.lerConfig("auto", "remessa_avulsa_batimento");
        const ex = sa && (typeof sa.exists === "function" ? sa.exists() : sa.exists);
        const au = ex ? (sa.data() || {}) : null;
        this.state.auto = au && au.date === data.date ? au : null;
      } catch (e) { this.state.auto = null; }
      this.render();
      // 02/12/2026: confere na hora com o Sienge o que mudou desde as 7h (pagas, boletos gerados, novas).
      this.conferir();
    } catch (e) {}
  },

  /** 02/12/2026: confere a lista do batimento das 7h com o Sienge agora (mesma leitura do Analisar, sem trocar a lista). */
  conferir() {
    if (this.state.origem !== "7h" || this.state.conferindo) return Promise.resolve();
    return this.analisar({ conferir: true });
  },

  async analisar(opts) {
    opts = opts || {};
    const conferir = !!opts.conferir;
    const de = String((document.getElementById("remav-de") || {}).value || this.state.de || "");
    const ate = String((document.getElementById("remav-ate") || {}).value || this.state.ate || "");
    if (conferir) {
      this.state.conferindo = true;
      this.pintarStatus();
      this.pintarKpis();
      this.pintarTabela();
      try { await this._lerParaConferir(de, ate); } catch (e) { this.state.conferenciaErro = (e && e.message) || "Não foi possível conferir com o Sienge."; }
      this.state.conferindo = false;
      this.pintarStatus();
      this.pintarKpis();
      this.pintarTabela();
      return;
    }
    this.state.de = de;
    this.state.ate = ate;
    if (!de || !ate || de > ate) {
      this.state.erro = "Informe o início e o fim do vencimento.";
      this.pintarStatus();
      return;
    }
    const dias = Math.round((this.dias(ate) - this.dias(de)) / 86400000) + 1;
    if (dias > 62) {
      this.state.erro = "O período pode ter no máximo 62 dias. A consulta da planilha é a do mês do vencimento.";
      this.pintarStatus();
      return;
    }
    const geracao = ++this.state.geracao;
    this.state.loading = true;
    this.state.erro = "";
    this.state.analisou = false;
    this.etapa("Lendo o extrato do período…", 18);
    this.pintarTabela();
    try {
      const extratoPath = (ini, fim) => "/bulk-data/v1/customer-extract-history?startDueDate=" + encodeURIComponent(ini)
        + "&endDueDate=" + encodeURIComponent(fim)
        + "&documentsId=" + encodeURIComponent("CT,TC")
        + "&includeRemadeInstallments=false&includeCanceledInstallments=false&includeRevokedInstallments=false&includeRenegotiatedDischarge=false";
      const incomePath = (ini, fim) => "/bulk-data/v1/income?startDate=" + encodeURIComponent(ini)
        + "&endDate=" + encodeURIComponent(fim)
        + "&selectionType=D";
      const condicaoPath = (ini, fim) => incomePath(ini, fim) + "&originsIds=CO";
      const extrato = await this.bulkPeriodo(extratoPath, de, ate, 0);
      if (geracao !== this.state.geracao) return;
      this.etapa("Lendo a situação dos títulos…", 48);
      const income = await this.bulkPeriodo(incomePath, de, ate, 0);
      if (geracao !== this.state.geracao) return;
      this.etapa("Lendo as condições de pagamento…", 72);
      const condicoes = await this.bulkPeriodo(condicaoPath, de, ate, 0);
      if (geracao !== this.state.geracao) return;
      this.etapa("Montando a remessa…", 90);
      const contas = await this.mapaContas();
      const situacao = new Map();
      income.forEach((row) => {
        const id = String(row && (row.billId || row.receivableBillId || row.billReceivableId) || "");
        if (!id) return;
        if (!situacao.has(id)) situacao.set(id, new Set());
        situacao.get(id).add(String(row.defaulterSituation || ""));
      });
      const termos = new Map();
      condicoes.forEach((row) => {
        const titulo = String(row && (row.billId || row.receivableBillId) || "");
        const parcela = String(row && (row.installmentId != null ? row.installmentId : row.installmentNumber) || "");
        if (!titulo || !parcela) return;
        const termo = this.termoDaLinha(row);
        const chave = titulo + "|" + parcela;
        if (!termos.has(chave)) termos.set(chave, []);
        termos.get(chave).push(termo);
      });
      // 09/12/2026: boleto que o próprio Integra gerou e o e-mail não saiu continua na lista (para "Tentar de novo").
      const pendentesIntegra = new Set();
      try {
        if (window.DadosNucleo && typeof window.DadosNucleo.listarDocs === "function") {
          const snapEnv = await window.DadosNucleo.listarDocs("remessa_avulsa_envios");
          snapEnv.forEach((d) => {
            const v = d.data() || {};
            if (v.status !== "enviado" && (v.boletoGeradoEm || v.status === "erro" || v.status === "gerado")) {
              pendentesIntegra.add(String(v.titulo || "") + "|" + String(v.parcela || ""));
            }
          });
        }
      } catch (e) {}
      const vistos = new Set();
      const linhas = [];
      extrato.forEach((item) => {
        this.titulosDoExtrato(item).forEach((bill) => {
          const titulo = String(bill.billReceivableId || bill.receivableBillId || "");
          if (!titulo) return;
          const sits = situacao.get(titulo);
          if (!sits) return;
          let normal = false;
          sits.forEach((s) => { if (this.situacaoNormal(s)) normal = true; });
          if (!normal) return;
          const empresaObj = this.obj(bill.company) || this.obj(item.company);
          const ccObj = this.obj(bill.costCenter) || this.obj(item.costCenter);
          const cliObj = this.obj(bill.customer) || this.obj(item.customer);
          const empresaId = String((empresaObj && (empresaObj.id || empresaObj.companyId)) || bill.companyId || item.companyId || "");
          const ccId = String((ccObj && (ccObj.id || ccObj.costCenterId)) || bill.costCenterId || item.costCenterId || "");
          const clienteId = String((cliObj && cliObj.id) || bill.clientId || bill.customerId || "");
          const cliente = String((cliObj && (cliObj.name || cliObj.tradeName)) || bill.clientName || "");
          (bill.installments || []).forEach((inst) => {
            if (!inst || !this.semRecebimento(inst)) return;
            const venc = String(inst.dueDate || inst.originalDueDate || "").slice(0, 10);
            if (!venc || venc < de || venc > ate) return;
            const parcela = String(inst.id != null ? inst.id : (inst.installmentId != null ? inst.installmentId : ""));
            if (!parcela) return;
            if (!this.boletoNaoGerado(inst) && !pendentesIntegra.has(titulo + "|" + parcela)) return;
            const lista = termos.get(titulo + "|" + parcela) || [];
            if (!lista.some((t) => this.condicaoElegivel(t.id, t.descricao))) return;
            const chave = titulo + "|" + parcela;
            if (vistos.has(chave)) return;
            vistos.add(chave);
            linhas.push({
              conta: contas[ccId] || "",
              empresaId: empresaId,
              empresa: this.nomeEmpresa(empresaId, empresaObj && empresaObj.name),
              cc: ccId,
              empreendimento: this.nomeCc(ccId, ccObj && ccObj.name),
              titulo: titulo,
              parcela: parcela,
              clienteId: clienteId,
              cliente: cliente.toUpperCase(),
              unidade: this.unidadesDe(bill, item),
              vencimento: venc
            });
          });
        });
      });
      linhas.sort((a, b) => String(a.conta).localeCompare(b.conta, "pt-BR")
        || String(a.empresa).localeCompare(b.empresa, "pt-BR")
        || String(a.cc).localeCompare(b.cc, "pt-BR", { numeric: true })
        || String(a.cliente).localeCompare(b.cliente, "pt-BR"));
      if (geracao !== this.state.geracao) return;
      const fin = await this.financiamentosAbertos();
      if (geracao !== this.state.geracao) return;
      this.state.linhas = this.semFinanciamento(linhas, fin);
      this.state.origem = "";
      this.state.contas = contas;
      this.state.analisou = true;
      this.state.loading = false;
      this.state.status = "";
      this.pintarStatus();
      this.pintarKpis();
      this.pintarTabela();
      this.carregarEnvios();
    } catch (e) {
      if (geracao !== this.state.geracao) return;
      this.state.loading = false;
      this.state.erro = (e && e.message) || "Não foi possível ler o Sienge.";
      this.pintarStatus();
      this.pintarTabela();
    }
  },

  /**
   * Lê o Sienge agora e marca cada parcela do batimento das 7h:
   * pendente (segue sem boleto), boleto (boleto gerado desde as 7h, pode enviar), paga (recebida: não envia),
   * saiu (não está mais no extrato do mês: renegociada, cancelada ou vencimento mudou) e acrescenta as novas.
   */
  async _lerParaConferir(de, ate) {
    this.state.conferenciaErro = "";
    const extratoPath = (ini, fim) => "/bulk-data/v1/customer-extract-history?startDueDate=" + encodeURIComponent(ini)
      + "&endDueDate=" + encodeURIComponent(fim)
      + "&documentsId=" + encodeURIComponent("CT,TC")
      + "&includeRemadeInstallments=false&includeCanceledInstallments=false&includeRevokedInstallments=false&includeRenegotiatedDischarge=false";
    const incomePath = (ini, fim) => "/bulk-data/v1/income?startDate=" + encodeURIComponent(ini) + "&endDate=" + encodeURIComponent(fim) + "&selectionType=D";
    const condicaoPath = (ini, fim) => incomePath(ini, fim) + "&originsIds=CO";
    const [extrato, income, condicoes] = await Promise.all([
      this.bulkPeriodo(extratoPath, de, ate, 0),
      this.bulkPeriodo(incomePath, de, ate, 0),
      this.bulkPeriodo(condicaoPath, de, ate, 0)
    ]);
    const contas = await this.mapaContas();
    const situacao = new Map();
    income.forEach((row) => {
      const id = String(row && (row.billId || row.receivableBillId || row.billReceivableId) || "");
      if (!id) return;
      if (!situacao.has(id)) situacao.set(id, new Set());
      situacao.get(id).add(String(row.defaulterSituation || ""));
    });
    const termos = new Map();
    condicoes.forEach((row) => {
      const titulo = String(row && (row.billId || row.receivableBillId) || "");
      const parcela = String(row && (row.installmentId != null ? row.installmentId : row.installmentNumber) || "");
      if (!titulo || !parcela) return;
      const chave = titulo + "|" + parcela;
      if (!termos.has(chave)) termos.set(chave, []);
      termos.get(chave).push(this.termoDaLinha(row));
    });
    const estado = new Map();
    const novas = [];
    extrato.forEach((item) => {
      this.titulosDoExtrato(item).forEach((bill) => {
        const titulo = String(bill.billReceivableId || bill.receivableBillId || "");
        if (!titulo) return;
        const empresaObj = this.obj(bill.company) || this.obj(item.company);
        const ccObj = this.obj(bill.costCenter) || this.obj(item.costCenter);
        const cliObj = this.obj(bill.customer) || this.obj(item.customer);
        (bill.installments || []).forEach((inst) => {
          if (!inst) return;
          const parcela = String(inst.id != null ? inst.id : (inst.installmentId != null ? inst.installmentId : ""));
          if (!parcela) return;
          const chave = titulo + "|" + parcela;
          const pago = !this.semRecebimento(inst);
          const comBoleto = !this.boletoNaoGerado(inst);
          estado.set(chave, pago ? "paga" : (comBoleto ? "boleto" : "pendente"));
          if (pago || comBoleto) return;
          const venc = String(inst.dueDate || inst.originalDueDate || "").slice(0, 10);
          if (!venc || venc < de || venc > ate) return;
          let normal = false;
          (situacao.get(titulo) || new Set()).forEach((s) => { if (this.situacaoNormal(s)) normal = true; });
          if (!normal) return;
          if (!(termos.get(chave) || []).some((t) => this.condicaoElegivel(t.id, t.descricao))) return;
          const empresaId = String((empresaObj && (empresaObj.id || empresaObj.companyId)) || bill.companyId || item.companyId || "");
          const ccId = String((ccObj && (ccObj.id || ccObj.costCenterId)) || bill.costCenterId || item.costCenterId || "");
          novas.push({
            conta: contas[ccId] || "", empresaId, empresa: this.nomeEmpresa(empresaId, empresaObj && empresaObj.name),
            cc: ccId, empreendimento: this.nomeCc(ccId, ccObj && ccObj.name), titulo, parcela,
            clienteId: String((cliObj && cliObj.id) || bill.clientId || bill.customerId || ""),
            cliente: String((cliObj && (cliObj.name || cliObj.tradeName)) || bill.clientName || "").toUpperCase(),
            unidade: this.unidadesDe(bill, item), vencimento: venc, conf: "nova"
          });
        });
      });
    });
    const atuais = new Set();
    this.state.linhas.forEach((r) => {
      const k = String(r.titulo) + "|" + String(r.parcela);
      atuais.add(k);
      r.conf = estado.get(k) || "saiu";
    });
    const fin = await this.financiamentosAbertos();
    const acrescentar = this.semFinanciamento(novas.filter((r) => !atuais.has(String(r.titulo) + "|" + String(r.parcela))), fin);
    this.state.linhas = this.state.linhas.concat(acrescentar);
    this.state.conferidaEm = Date.now();
  },

  /** Etiqueta da conferência com o Sienge (lista do batimento das 7h). */
  conferenciaTag(r) {
    const t = {
      pendente: ["Sem boleto", "#475569", "#f1f5f9", "Continua sem boleto no Sienge: gere o boleto antes de enviar."],
      boleto: ["Boleto gerado", "#166534", "#dcfce7", "Boleto gerado no Sienge depois das 7h: pode enviar."],
      paga: ["Paga", "#991b1b", "#fee2e2", "Parcela recebida depois das 7h: não envie boleto."],
      saiu: ["Fora do extrato", "#92400e", "#fef3c7", "Não está mais no extrato do mês (renegociada, cancelada ou vencimento mudou): não envie."],
      nova: ["Nova", "#1d4ed8", "#dbeafe", "Entrou na lista depois do batimento das 7h."]
    }[r && r.conf];
    if (!t) return "";
    return `<span title="${this.esc(t[3])}" style="display:inline-block;margin-left:6px;padding:1px 7px;border-radius:999px;font-size:0.62rem;font-weight:800;color:${t[1]};background:${t[2]};white-space:nowrap;">${t[0]}</span>`;
  },

  /* ---------- Envio do boleto por e-mail ----------
     O back office gera o boleto avulso no Sienge; aqui o Integra busca a 2ª via (PDF) e manda para o e-mail do
     cliente pela caixa configurada, com o texto da aba Configurações. Envios ficam em remessa_avulsa_envios. */
  setAba(id) {
    this.state.aba = ["config", "gerados"].indexOf(id) >= 0 ? id : "parcelas";
    if (this.state.aba === "config" && !this.state.cfg) this.carregarConfig();
    if (this.state.aba === "gerados") this.carregarGerados();
    this.render();
  },

  /** Boleto gerado pelo próprio Integra (remessa avulsa) que ainda não saiu por e-mail. */
  geradoPeloIntegra(r) {
    const e = this.state.envios[this.chave(r)];
    return !!(e && (e.boletoGeradoEm || e.status === "erro" || e.status === "gerado"));
  },

  enviado(r) {
    const e = this.state.envios[this.chave(r)];
    return !!(e && e.status === "enviado");
  },

  /** Vencimento antes de hoje: o boleto não vai por e-mail; o operador contata o cliente para gerar em outra data. */
  vencida(r) {
    const d = new Date();
    const hoje = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    return !!(r && r.vencimento && String(r.vencimento).slice(0, 10) < hoje);
  },

  async contatarCliente(k) {
    const r = this.state.linhas.find((x) => this.chave(x) === k);
    if (!r) return;
    if (typeof window.viewCustomerCard !== "function") {
      alert("A ficha do cliente não está disponível nesta página. Atualize (Ctrl+F5).");
      return;
    }
    await window.viewCustomerCard(r.clienteId, r.titulo, r.titulo);
  },

  celulaEnvio(r) {
    const e = this.state.envios[this.chave(r)];
    const k = this.esc(this.chave(r));
    if (!(e && e.status === "enviado") && this.bloqueadaConferencia(r)) {
      return `<span class="remav-env is-vencido" title="${r.conf === "paga" ? "Parcela recebida depois do batimento das 7h: não envie boleto." : "Não está mais no extrato do mês (renegociada, cancelada ou vencimento mudou)."}">${r.conf === "paga" ? "Paga · não enviar" : "Fora do extrato"}</span>`;
    }
    if (e && e.status === "enviado") {
      const quando = e.em ? new Date(e.em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "") : "";
      return `<span class="remav-env is-ok" title="Enviado para ${this.esc(e.para || "")}${e.por ? " por " + this.esc(e.por) : ""}. Não é enviado de novo pela remessa avulsa.">Enviado ${this.esc(quando)}</span>
`;
    }
    if (e && e.status === "enviando") return `<span class="remav-env">Enviando…</span>`;
    if (this.vencida(r)) {
      // 02/12/2026: um botão só por célula (cabe na coluna, sem rolagem horizontal); o motivo fica no título.
      return `<button type="button" class="remav-env-btn is-texto is-contato" title="Vencimento já passou: o boleto não pode ir por e-mail. Abre a ficha para contatar o cliente e registrar em Ocorrências e Promessas." onclick="RemessaAvulsaApp.contatarCliente('${k}')"><i data-lucide="phone" style="width:13px;height:13px;"></i> Vencido · contatar</button>`;
    }
    if (e && e.status === "sem_email") return `<span class="remav-env" title="Cliente sem e-mail no cadastro do Sienge: o boleto não é gerado nem enviado.">Sem e-mail</span>`;
    if (e && e.status === "erro") {
      return `<button type="button" class="remav-env-btn is-texto is-erro" title="Erro no envio: ${this.esc(e.erro || "")} Clique para tentar de novo." onclick="RemessaAvulsaApp.enviarUm('${k}', false)" ${this.state.enviando ? "disabled" : ""}><i data-lucide="alert-triangle" style="width:13px;height:13px;"></i> Tentar de novo</button>`;
    }
    return `<button type="button" class="remav-env-btn is-texto" title="Enviar o boleto desta parcela por e-mail" onclick="RemessaAvulsaApp.enviarUm('${k}', false)" ${this.state.enviando ? "disabled" : ""}><i data-lucide="mail" style="width:13px;height:13px;"></i> Enviar</button>`;
  },

  marcar(k, on) {
    if (on) this.state.sel.add(k);
    else this.state.sel.delete(k);
    this.pintarTabela();
  },

  /** Só o número da conta corrente ("Agencia: 000223 C/C: 99370-0" → "99370-0"). */
  numeroConta(conta) {
    const m = String(conta || "").match(/C\/C:\s*([\dXx-]+)/i);
    return m ? m[1].trim() : String(conta || "").trim();
  },

  marcavel(r) {
    return !(this.enviado(r) || this.vencida(r) || this.bloqueadaConferencia(r));
  },

  marcarConta(n, on) {
    this.visiveis().forEach((r) => {
      if ((this.numeroConta(r.conta) || "") !== String(n || "") || !this.marcavel(r)) return;
      if (on) this.state.sel.add(this.chave(r));
      else this.state.sel.delete(this.chave(r));
    });
    this.pintarTabela();
  },

  marcarTodas(on) {
    this.visiveis().forEach((r) => {
      if (this.enviado(r) || this.vencida(r)) return;
      if (on) this.state.sel.add(this.chave(r));
      else this.state.sel.delete(this.chave(r));
    });
    this.pintarTabela();
  },

  pintarBotaoEnviar() {
    const btn = document.getElementById("remav-enviar");
    const rot = document.getElementById("remav-enviar-rot");
    if (!btn) return;
    const n = this.visiveis().filter((r) => this.state.sel.has(this.chave(r)) && !this.enviado(r) && !this.vencida(r)).length;
    btn.disabled = !n || this.state.enviando || this.state.loading;
    if (rot) rot.textContent = this.state.enviando ? "Enviando…" : (n ? "Enviar por e-mail (" + n + ")" : "Enviar por e-mail");
  },

  /* ---------- Aba Boletos gerados (02/12/2026) ----------
     Registro de cada boleto que a remessa avulsa gerou e/ou enviou por e-mail (remessa_avulsa_envios), no mesmo
     espírito do Acompanhamento da Central de e-mail: período pela data do envio, busca e situação. */
  gerados() {
    if (!this.state.ger) {
      const d = new Date();
      const iso = (x) => x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0");
      const ini = new Date(d.getFullYear(), d.getMonth(), 1);
      this.state.ger = { de: iso(ini), ate: iso(d), busca: "", situacao: "", lista: [], carregando: false, erro: "" };
    }
    return this.state.ger;
  },

  async carregarGerados() {
    const g = this.gerados();
    if (!window.DadosNucleo || typeof window.DadosNucleo.listarDocs !== "function") return;
    // 30/12/2026 (Israel: "demora muito pra carregar"): a lista aparece na hora; entrega/leitura e pagos no Sienge
    // atualizam por trás e a lista se repinta quando terminam.
    if (!Array.isArray(g.lista) || !g.lista.length) { g.carregando = true; g.erro = ""; this.pintarGerados(); }
    await this.lerGerados();
    this.atualizarGeradosAoFundo();
  },

  async lerGerados() {
    const g = this.gerados();
    try {
      const [snap, bat, auto] = await Promise.all([
        window.DadosNucleo.listarDocs("remessa_avulsa_envios"),
        window.DadosNucleo.lerConfiguracao ? window.DadosNucleo.lerConfiguracao("remessa_avulsa_batimento/atual").catch(() => null) : null,
        window.DadosNucleo.lerConfiguracao ? window.DadosNucleo.lerConfiguracao("remessa_avulsa_batimento/auto").catch(() => null) : null,
      ]);
      const lista = [];
      snap.forEach((d) => { const v = d.data() || {}; lista.push(Object.assign({ id: d.id }, v)); });
      g.lista = lista;
      g.rotina = { bat: bat || {}, auto: auto || {} };
      g.erro = "";
    } catch (e) {
      g.erro = (e && e.message) || "Não foi possível ler os boletos gerados.";
    }
    g.carregando = false;
    if (this.state.aba === "gerados") this.pintarGerados();
  },

  async atualizarGeradosAoFundo() {
    if (this._geradosFundo) return;
    this._geradosFundo = true;
    let mudou = false;
    try {
      const auth = window.MouraAuth;
      const token = auth && typeof auth.getIntegraToken === "function" ? await auth.getIntegraToken() : "";
      const headers = { "Content-Type": "application/json" };
      if (token) headers["X-Integra-Token"] = token;
      const tarefas = [];
      // Entrega e leitura: confirmações na caixa de envio (mesma rota da Central de e-mail), no máximo a cada 5 min.
      const ult = Number(sessionStorage.getItem("crm_remav_conf_em") || 0);
      if (Date.now() - ult > 5 * 60000) {
        tarefas.push(fetch("/api/central-email-confirmacoes", { method: "POST", headers, body: JSON.stringify({ dias: 30 }) })
          .then(() => { sessionStorage.setItem("crm_remav_conf_em", String(Date.now())); mudou = true; })
          .catch((e) => console.warn("[Remessa avulsa] confirmações", e)));
      }
      // 23/12/2026: confere no Sienge (só leitura) quais parcelas enviadas já foram pagas, no máximo a cada 30 min.
      const ultP = Number(sessionStorage.getItem("crm_remav_pagos_em") || 0);
      if (Date.now() - ultP > 30 * 60000) {
        tarefas.push(fetch("/api/remessa-avulsa-email", { method: "POST", headers, body: JSON.stringify({ acao: "conferir-pagos" }) })
          .then(async (r) => { const j = await r.json().catch(() => ({})); if (r.ok && !(j && j.faltam)) sessionStorage.setItem("crm_remav_pagos_em", String(Date.now())); mudou = true; })
          .catch((e) => console.warn("[Remessa avulsa] pagos", e)));
      }
      await Promise.all(tarefas);
      if (mudou) await this.lerGerados();
    } finally {
      this._geradosFundo = false;
    }
  },

  filtroGerados(campo, valor) {
    const g = this.gerados();
    g[campo] = String(valor || "");
    g.pagina = 1;
    this.pintarGerados();
  },

  /** 09/12/2026: Boletos gerados de 50 em 50. */
  paginaGerados(n) {
    const g = this.gerados();
    g.pagina = Math.max(1, Number(n) || 1);
    this.pintarGerados();
    const tab = document.querySelector(".remav-ger-tabela");
    if (tab && tab.closest(".cc-scroll")) tab.closest(".cc-scroll").scrollTop = 0;
  },

  diaDoEnvio(e) {
    if (e.dia) return String(e.dia).slice(0, 10);
    const t = e.em ? new Date(e.em) : null;
    if (!t || isNaN(t)) return "";
    return t.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  },

  listaGerados() {
    const g = this.gerados();
    const q = String(g.busca || "").trim().toLowerCase();
    return g.lista.filter((e) => {
      const dia = this.diaDoEnvio(e);
      if (g.de && dia && dia < g.de) return false;
      if (g.ate && dia && dia > g.ate) return false;
      if (g.situacao === "enviado" && e.status !== "enviado") return false;
      if (g.situacao === "erro" && e.status !== "erro") return false;
      if (g.situacao === "aguardando_ok" && e.status !== "aguardando_ok") return false;
      if (g.situacao === "vencida" && e.tipo !== "vencida") return false;
      if (g.situacao === "pago" && !e.pagoEm) return false;
      if (g.situacao === "vencida_paga" && !(e.tipo === "vencida" && e.status === "enviado" && e.pagoEm && e.pagoDepoisDoEnvio)) return false;
      if (g.situacao === "pago_auto" && !(e.pagoEm && e.pagoDepoisDoEnvio && e.por === "batimento-automatico")) return false;
      if (g.situacao === "atencao" && !this.precisaAtencao(e)) return false;
      if (g.situacao === "promessa" && e.status !== "promessa_ativa") return false;
      if (g.situacao === "entregue" && !(e.status === "enviado" && !e.naoEntregueEm)) return false;
      if (g.situacao === "aberto" && !e.primeiraAbertura) return false;
      if (g.situacao === "enviados" && e.status !== "enviado") return false;
      if (q) {
        const blob = [e.titulo, e.parcela, e.cliente, e.clienteId, e.para, e.por].join(" ").toLowerCase();
        if (blob.indexOf(q) < 0) return false;
      }
      return true;
    }).sort((a, b) => String(b.em || "").localeCompare(String(a.em || "")));
  },

  geradosHtml() {
    const g = this.gerados();
    return `
      <div class="remav-painel">
        <div class="remav-filtros">
          <label class="remav-campo">De<input type="date" value="${this.esc(g.de)}" onchange="RemessaAvulsaApp.filtroGerados('de', this.value)"></label>
          <label class="remav-campo">Até<input type="date" value="${this.esc(g.ate)}" onchange="RemessaAvulsaApp.filtroGerados('ate', this.value)"></label>
          <label class="remav-campo remav-busca">Buscar<input type="search" placeholder="Título, cliente, e-mail ou operador" value="${this.esc(g.busca)}" oninput="RemessaAvulsaApp.filtroGerados('busca', this.value)"></label>
          <div class="remav-acoes">
            <button type="button" class="btn btn-primary cc-atualizar" onclick="RemessaAvulsaApp.carregarGerados()"><i data-lucide="refresh-cw" style="width:14px;height:14px;"></i> Atualizar</button>
          </div>
        </div>
      </div>
      <div id="remav-ger-rotina" class="remav-rotina"></div>
      <div class="remav-resumo"><div id="remav-ger-kpis" class="remav-kpis"></div></div>
      <div id="remav-ger-chips" class="remav-chips"></div>
      <div class="cc-scroll remav-scroll">
        <table class="cc-table remav-tabela remav-ger-tabela">
          <colgroup><col style="width:8%"><col style="width:6%"><col style="width:14%"><col style="width:13%"><col style="width:6%"><col style="width:8%"><col style="width:8%"><col style="width:7%"><col style="width:7%"><col style="width:8%"><col style="width:15%"></colgroup>
          <thead><tr><th>Enviado em</th><th class="is-center">Título · parcela</th><th>Cliente</th><th>E-mail</th><th class="is-center">Vencimento</th><th>Boleto</th><th class="is-center" title="O servidor do cliente confirmou a entrega? Gmail, Hotmail e Yahoo não devolvem confirmação (Sem retorno).">Entrega</th><th class="is-center" title="O cliente abriu o e-mail (imagem de rastreio)">Abertura</th><th class="is-center" title="Parcela paga no Sienge depois do envio">Pagamento</th><th>Por</th><th>Situação</th></tr></thead>
          <tbody id="remav-ger-body"></tbody>
        </table>
      </div>
      <div id="remav-ger-pag" class="remav-ger-pag"></div>`;
  },

  /** Resume a mensagem de devolução do servidor de e-mail (caixa cheia, endereço inexistente…). */
  motivoNaoEntregue(texto) {
    const t = String(texto || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    if (!t.trim()) return "Motivo não informado";
    const regras = [
      [/caixa de correio .*cheia|mailbox (is )?full|quota|over ?quota|storage/, "Caixa do cliente cheia"],
      [/nao (foi possivel )?encontr|nao existe|does not exist|unknown (user|recipient)|user unknown|no such user|recipient not found|address rejected|invalid recipient|endereco .*invalid/, "Endereço de e-mail não existe"],
      [/dominio|domain .*(not found|does not exist)|host .*not found|dns/, "Domínio do e-mail inválido"],
      [/spam|bloquead|blocked|blacklist|rejected .*policy|politica/, "Bloqueado pelo servidor do cliente (spam/política)"],
      [/desativad|disabled|inactive|suspens/, "Caixa do cliente desativada"],
      [/tamanho|too large|size/, "Mensagem grande demais para a caixa do cliente"],
      [/tempo|timeout|tentativa|retry|temporar/, "Falha temporária: o servidor do cliente não respondeu"]
    ];
    for (const [re, rot] of regras) if (re.test(t)) return rot;
    const limpo = String(texto).replace(/^.*?destinat[áa]rios ou grupos:\s*(<e-mail>\s*\(<e-mail>\)\s*)?/i, "").trim();
    return limpo.split(/(?<=\.)\s/)[0].slice(0, 120) || "Motivo não informado";
  },

  /** 30/12/2026: erro, não entregue ou esperando decisão do administrador. */
  precisaAtencao(e) {
    if (e.status === "sem_email" || (e.status === "erro" && /sem e-?mail/i.test(String(e.erro || "")))) return false;
    return e.status === "erro" || e.status === "fora_regra" || e.status === "aguardando_ok" || (e.status === "enviado" && !!e.naoEntregueEm);
  },

  erroCurto(txt) {
    const t = String(txt || "");
    if (!t.trim()) return "";
    if (/sem e-?mail/i.test(t)) return "sem e-mail no Sienge";
    if (/\b422\b/.test(t)) return "Sienge recusou (422)";
    if (/\b(429|50\d)\b|rate limit|timeout|fetch failed/i.test(t)) return "Sienge ocupado";
    if (/boleto válido/i.test(t)) return "já tinha boleto válido";
    if (/administrador/i.test(t)) return "não enviado pelo ADM";
    return t.split(/(?<=\.)\s/)[0].slice(0, 28);
  },

  porCurto(por) {
    if (por === "batimento-automatico") return "Automático (7h)";
    const s = String(por || "").split("@")[0];
    if (!s) return "—";
    return s.split(/[._-]+/).filter(Boolean).slice(0, 2).map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(" ");
  },

  /** Faixa: como foi o envio automático de hoje e por que saiu (ou não saiu) boleto. */
  pintarRotinaGerados() {
    const box = document.getElementById("remav-ger-rotina");
    if (!box) return;
    const r = this.gerados().rotina;
    if (!r) { box.innerHTML = ""; return; }
    const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
    const hora = (iso) => { const t = iso ? new Date(iso) : null; return t && !isNaN(t) ? t.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }) : ""; };
    const bat = r.bat || {}, auto = r.auto || {};
    const dow = new Date(hoje + "T12:00:00").getDay();
    let tom = "ok", txt;
    if (auto.date === hoje && auto.falhaGeral) { tom = "alerta"; txt = "a rodada de hoje falhou: " + auto.falhaGeral; }
    else if (bat.date !== hoje) {
      if (dow === 0 || dow === 6) { tom = "neutro"; txt = "fim de semana: volta no próximo dia útil."; }
      else { tom = "alerta"; txt = "o batimento das 7h de hoje ainda não rodou."; }
    } else if (bat.pulado) { tom = "neutro"; txt = "hoje não tem envio automático (primeiro dia útil do mês: a remessa normal cobre)."; }
    else {
      const doDia = auto.date === hoje;
      const env = doDia ? Number(auto.enviados) || 0 : 0;
      const erros = doDia ? Number(auto.erros) || 0 : 0;
      const rs = doDia ? auto.resumo || {} : {};
      const linhas = bat.linhas || [];
      const nLin = rs.linhasBatimento != null ? rs.linhasBatimento : linhas.length;
      const venc = rs.vencidasForaDoAuto != null ? rs.vencidasForaDoAuto : linhas.filter((x) => String(x.vencimento || "") < hoje).length;
      txt = "hoje " + env + (env === 1 ? " boleto enviado" : " boletos enviados") + (erros ? " · " + erros + " com erro" : "");
      if (!env) {
        const motivos = [];
        if (!nLin) motivos.push("nenhuma parcela do mês está sem boleto");
        if (venc) motivos.push(venc + (venc === 1 ? " parcela do batimento já está vencida e vai" : " parcelas do batimento já estão vencidas e vão") + " para o OK do administrador (boleto da vencida)");
        if (rs.jaEnviadas) motivos.push(rs.jaEnviadas + " já tinham boleto enviado");
        if (motivos.length) txt += ": " + motivos.join("; ");
      }
      if (erros) tom = "alerta";
    }
    const pagos = Number(sessionStorage.getItem("crm_remav_pagos_em") || 0);
    const extra = pagos ? " · pagos conferidos no Sienge às " + hora(new Date(pagos).toISOString()) : "";
    box.className = "remav-rotina is-" + tom;
    box.innerHTML = `<i data-lucide="${tom === "alerta" ? "alert-triangle" : tom === "neutro" ? "calendar" : "check-circle-2"}"></i><span><b>Envio automático das 7h</b> · ${this.esc(txt)}${this.esc(extra)}</span>`;
  },

  pintarGerados() {
    const body = document.getElementById("remav-ger-body");
    if (!body) return;
    const g = this.gerados();
    const kpis = document.getElementById("remav-ger-kpis");
    const chips = document.getElementById("remav-ger-chips");
    this.pintarRotinaGerados();
    if (g.carregando) {
      body.innerHTML = `<tr><td colspan="11" class="remav-vazio">Carregando os boletos gerados…</td></tr>`;
      if (kpis) kpis.innerHTML = "";
      return;
    }
    if (g.erro) {
      body.innerHTML = `<tr><td colspan="11" class="remav-vazio">${this.esc(g.erro)}</td></tr>`;
      return;
    }
    const quando = (iso) => {
      if (!iso) return "—";
      const t = new Date(iso);
      return isNaN(t) ? "—" : t.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", "");
    };
    const curta = (iso) => { const t = iso ? new Date(iso) : null; return t && !isNaN(t) ? t.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" }) : ""; };
    const dataBr = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || "")); return m ? m[3] + "/" + m[2] + "/" + m[1] : "—"; };
    const brl = (v) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
    // Cartões e chips contam o período e a busca, sem o filtro de situação (é ele que eles escolhem).
    const sit0 = g.situacao;
    g.situacao = "";
    const base = this.listaGerados();
    g.situacao = sit0;
    const rows = this.listaGerados();
    const env = base.filter((e) => e.status === "enviado");
    const pct = (n) => env.length ? Math.round(n * 100 / env.length) + "% dos enviados" : "";
    const entregues = env.filter((e) => !e.naoEntregueEm).length;
    const abertos = env.filter((e) => e.primeiraAbertura).length;
    const pagos = base.filter((e) => e.pagoEm && e.pagoDepoisDoEnvio);
    const somaPagos = pagos.reduce((t, e) => t + (Number(e.pagoValor) || 0), 0);
    const semValor = pagos.some((e) => !(Number(e.pagoValor) > 0));
    const atencao = base.filter((e) => this.precisaAtencao(e)).length;
    // 30/12/2026: boleto da parcela VENCIDA enviado como sugestão (OK do ADM) e pago pelo cliente depois do envio.
    const vencEnv = env.filter((e) => e.tipo === "vencida");
    const vencPagas = vencEnv.filter((e) => e.pagoEm && e.pagoDepoisDoEnvio);
    const somaVenc = vencPagas.reduce((t, e) => t + (Number(e.pagoValor) || 0), 0);
    if (kpis) {
      const card = (rot, valor, sub, ico, filtro, tom) => `<button type="button" class="remav-kpi remav-kpi-btn${tom ? " is-" + tom : ""}${g.situacao === filtro ? " is-on" : ""}" onclick="RemessaAvulsaApp.filtroGerados('situacao', '${g.situacao === filtro ? "" : filtro}')" title="Filtrar a tabela"><span class="remav-kpi-ico"><i data-lucide="${ico}"></i></span><div><label>${rot}</label><strong>${valor}</strong>${sub ? `<small>${this.esc(sub)}</small>` : ""}</div></button>`;
      const subPagos = !pagos.length ? "" : (somaPagos ? brl(somaPagos) : "") + (semValor ? (somaPagos ? " · parte em conferência" : "valor em conferência no Sienge") : "");
      kpis.innerHTML = card("Enviados", env.length.toLocaleString("pt-BR"), base.length !== env.length ? "de " + base.length + " registros" : "", "mail", "enviados")
        + card("Entregues ou sem retorno", entregues.toLocaleString("pt-BR"), pct(entregues), "inbox", "entregue")
        + card("Abertos pelo cliente", abertos.toLocaleString("pt-BR"), pct(abertos), "mail-open", "aberto")
        + card("Pagos após o envio", pagos.length.toLocaleString("pt-BR"), subPagos, "badge-dollar-sign", "pago")
        + card("Vencidas pagas", vencPagas.length.toLocaleString("pt-BR"), vencEnv.length ? "de " + vencEnv.length + " vencida(s) enviada(s)" + (somaVenc ? " · " + brl(somaVenc) : "") : "nenhuma vencida enviada", "rotate-ccw", "vencida_paga", vencPagas.length ? "ok" : "")
        + card("Precisam de atenção", atencao.toLocaleString("pt-BR"), atencao ? "erro, não entregue ou OK" : "tudo em ordem", "alert-triangle", "atencao", atencao ? "alerta" : "");
    }
    if (chips) {
      const n = (f) => base.filter(f).length;
      const chip = (rot, filtro, qtd) => `<button type="button" class="remav-chip${(g.situacao || "") === filtro ? " is-on" : ""}" onclick="RemessaAvulsaApp.filtroGerados('situacao', '${filtro}')">${rot} <b>${qtd}</b></button>`;
      chips.innerHTML = chip("Todos", "", base.length) + chip("Precisam de atenção", "atencao", atencao) + chip("Pagos", "pago", n((e) => !!e.pagoEm))
        + chip("Promessa", "promessa", n((e) => e.status === "promessa_ativa")) + chip("Aguardando OK", "aguardando_ok", n((e) => e.status === "aguardando_ok"))
        + chip("Parcela vencida", "vencida", n((e) => e.tipo === "vencida"));
    }
    const POR_PAG = 50;
    const totPag = Math.max(1, Math.ceil(rows.length / POR_PAG));
    if (!g.pagina || g.pagina > totPag) g.pagina = Math.min(Math.max(1, g.pagina || 1), totPag);
    const ini = (g.pagina - 1) * POR_PAG;
    const pag = document.getElementById("remav-ger-pag");
    if (pag) {
      if (rows.length <= POR_PAG) pag.innerHTML = rows.length ? `<span>${rows.length.toLocaleString("pt-BR")} envio(s)</span>` : "";
      else {
        const b = (k, rot, off) => `<button type="button" class="remav-pag-btn${k === g.pagina ? " is-on" : ""}" ${off ? "disabled" : ""} onclick="RemessaAvulsaApp.paginaGerados(${k})">${rot}</button>`;
        const nums = [];
        for (let k = 1; k <= totPag; k++) {
          if (k === 1 || k === totPag || Math.abs(k - g.pagina) <= 2) nums.push(b(k, k, false));
          else if (nums[nums.length - 1] !== "…") nums.push("…");
        }
        pag.innerHTML = `<span>${(ini + 1).toLocaleString("pt-BR")}–${Math.min(ini + POR_PAG, rows.length).toLocaleString("pt-BR")} de ${rows.length.toLocaleString("pt-BR")}</span>
          <div class="remav-pag-nums">${b(g.pagina - 1, "‹ Anterior", g.pagina <= 1)}${nums.map((x) => x === "…" ? `<span class="remav-pag-gap">…</span>` : x).join("")}${b(g.pagina + 1, "Próxima ›", g.pagina >= totPag)}</div>`;
      }
    }
    if (!rows.length) {
      body.innerHTML = `<tr><td colspan="11" style="text-align:center;padding:30px;">Nenhum boleto nesse filtro e período.</td></tr>`;
      if (window.lucide) window.lucide.createIcons();
      return;
    }
    const tag = (txt, cls, dica) => `<span class="remav-env${cls ? " is-" + cls : ""}" title="${this.esc(dica || txt)}">${this.esc(txt)}</span>`;
    const seta = `<span class="remav-trilha-seta">›</span>`;
    const adm = typeof window.crmAdministradorReal === "function" && window.crmAdministradorReal();
    body.innerHTML = rows.slice(ini, ini + POR_PAG).map((e) => {
      const ok = e.status === "enviado";
      const venc = e.tipo === "vencida" ? (e.vencidas || []).map((v) => v.parcela).join(", ") : "";
      const boleto = e.tipo === "vencida"
        ? (ok ? "Vencida (" + venc + ") · vence " + dataBr(e.vencimentoProposto) : e.status === "aguardando_ok" ? "Proposto: vencida (" + venc + ")" : e.status === "promessa_ativa" ? "Esperando a promessa (" + venc + ")" : "Vencida (" + venc + ") · não gerado")
        : (e.boletoGeradoEm ? "Integra · " + curta(e.boletoGeradoEm) : (e.status === "erro" || e.status === "sem_email") ? "Não gerado" : "Já existia no Sienge");
      // 30/12/2026 (Israel): entrega, abertura e pagamento em colunas próprias, sempre no mesmo lugar.
      const nada = `<span class="remav-nada">—</span>`;
      let cEnt = nada, cAbr = nada, cPag = nada;
      if (ok) {
        cEnt = e.naoEntregueEm
          ? tag("Não entregue", "vencido", this.motivoNaoEntregue(e.naoEntregueMotivo) + " · " + quando(e.naoEntregueEm))
          : e.entregaEm ? tag(e.entregaTipo === "retransmitido" ? "No servidor" : "Entregue", "ok", quando(e.entregaEm))
          : tag("Sem retorno", "", "Gmail, Hotmail e Yahoo não devolvem confirmação de entrega. Não é falha: se não fosse entregue, voltaria como Não entregue.");
        cAbr = e.primeiraAbertura
          ? tag("Aberto" + (Number(e.aberturas) > 1 ? " " + e.aberturas + "×" : ""), "ok", "Primeira abertura " + quando(e.primeiraAbertura) + (e.leituraConfirmadaEm ? " · leitura confirmada " + quando(e.leituraConfirmadaEm) : ""))
          : e.naoEntregueEm ? nada : e.rastreio ? tag("Não aberto", "", "A imagem de rastreio ainda não foi carregada.") : nada;
        cPag = e.pagoEm ? tag("Pago " + dataBr(e.pagoEm).slice(0, 5), "pago", "Parcela paga no Sienge em " + dataBr(e.pagoEm) + (Number(e.pagoValor) > 0 ? " · " + brl(e.pagoValor) : "") + (e.pagoDepoisDoEnvio ? " (depois do envio)" : "")) : tag("Em aberto", "", "Ainda sem pagamento no Sienge");
      }
      const promessa = dataBr(e.promessa && e.promessa.data).slice(0, 5);
      // 30/12/2026 (Israel): situação em palavras, com o motivo escrito embaixo (não só no passar do mouse).
      const st = (rot, cls, det) => `<div class="remav-sit"><span class="remav-sit-rot is-${cls}">${this.esc(rot)}</span>${det ? `<small title="${this.esc(det)}">${this.esc(det)}</small>` : ""}</div>`;
      const sit = ok
        ? (e.pagoEm ? st("Pago", "pago", "boleto enviado e pago") : e.naoEntregueEm ? st("Enviado, não chegou", "erro", this.motivoNaoEntregue(e.naoEntregueMotivo)) : st("Enviado", "ok", e.primeiraAbertura ? "cliente abriu o e-mail" : ""))
        : e.status === "sem_email" || /sem e-?mail/i.test(String(e.erro || "")) ? st("Não enviado", "neutro", "cliente sem e-mail no Sienge")
        : e.status === "aguardando_ok"
          ? (adm ? `<button type="button" class="remav-env-btn is-texto" onclick="RemessaAvulsaApp.decidirDaLista('${this.esc(e.id)}')">Aguardando OK · decidir</button>` : st("Aguardando OK", "alerta", "só sai com o OK do administrador"))
          : e.status === "promessa_ativa" ? (adm ? `<button type="button" class="remav-env-btn is-texto" onclick="RemessaAvulsaApp.decidirDaLista('${this.esc(e.id)}')">Promessa até ${this.esc(promessa)} · ver</button>` : st("Promessa até " + promessa, "neutro", "operador registrou promessa"))
          : e.status === "descartado" ? st("Não enviado", "neutro", this.erroCurto(e.erro) || "")
          : e.status === "fora_regra" ? st("Fora da regra", "erro", this.erroCurto(e.erro) || "")
          : e.status === "enviando" ? st("Enviando", "neutro", "")
          : st("Erro no envio", "erro", this.erroCurto(e.erro) || "ver detalhe");
      return `<tr>
        <td>${this.esc(quando(e.em))}</td>
        <td class="is-center"><b>${this.esc(e.titulo || "")}</b> · ${this.esc(e.parcela || "")}</td>
        <td title="${this.esc(e.cliente || "")}"><div class="remav-cli">${this.esc(String(e.cliente || "").toUpperCase() || "—")}</div></td>
        <td class="remav-mail-col" title="${this.esc(e.para || "")}">${this.esc(e.para || "—")}</td>
        <td class="is-center">${this.esc(dataBr(e.vencimento))}</td>
        <td title="${this.esc(boleto)}">${this.esc(boleto)}</td>
        <td class="is-center">${cEnt}</td>
        <td class="is-center">${cAbr}</td>
        <td class="is-center">${cPag}</td>
        <td title="${this.esc(e.por || "")}">${this.esc(this.porCurto(e.por))}</td>
        <td>${sit}</td>
      </tr>`;
    }).join("");
    if (window.lucide) window.lucide.createIcons();
  },

  async carregarEnvios() {
    // Supabase: cada envio fica em configuracoes (remessa_avulsa_envios/<título>_<parcela>), gravado pelo servidor.
    if (!window.DadosNucleo || typeof window.DadosNucleo.listarDocs !== "function") return;
    try {
      const snap = await window.DadosNucleo.listarDocs("remessa_avulsa_envios");
      const mapa = {};
      snap.forEach((d) => {
        const v = d.data() || {};
        const venc = String(v.vencimento || "");
        if (venc && (venc < this.state.de || venc > this.state.ate)) return;
        mapa[d.id] = v;
      });
      // Mantém o que acabou de ser enviado nesta tela e ainda não voltou da leitura.
      Object.keys(this.state.envios).forEach((k) => { if (!mapa[k] && this.state.envios[k].status !== "enviando") mapa[k] = this.state.envios[k]; });
      this.state.envios = mapa;
      this.pintarTabela();
    } catch (e) {
      console.warn("[Remessa avulsa] envios", e);
    }
  },

  /** 02/12/2026: painel fixo com o andamento da geração e do envio dos boletos (lote a lote). */
  pintarProgressoEnvio() {
    const p = this.state.envioProg;
    let el = document.getElementById("remav-prog-envio");
    if (!p) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement("div");
      el.id = "remav-prog-envio";
      el.setAttribute("role", "status");
      el.style.cssText = "position:fixed;right:20px;bottom:20px;z-index:2147482980;width:340px;max-width:calc(100vw - 32px);background:#fff;border:1px solid #cfe3d7;border-left:5px solid #105436;border-radius:12px;box-shadow:0 14px 32px rgba(0,0,0,.18);padding:14px 16px;font-family:inherit;";
      document.body.appendChild(el);
    }
    const pct = p.total ? Math.round((p.feitos / p.total) * 100) : 0;
    el.innerHTML = `<div style="display:flex;align-items:center;gap:10px;">
        <div class="loading-spinner" aria-hidden="true" style="width:22px;height:22px;flex-shrink:0;"></div>
        <div style="min-width:0;">
          <div style="font-weight:800;color:#105436;font-size:0.9rem;">Gerando e enviando boletos</div>
          <div style="font-size:0.78rem;color:#475569;">${p.feitos} de ${p.total} parcela(s) · não feche esta tela</div>
        </div>
      </div>
      <div style="margin-top:10px;height:8px;background:#e7f6ee;border-radius:999px;overflow:hidden;"><div style="height:100%;width:${Math.max(4, pct)}%;background:#1b8253;transition:width .4s;"></div></div>
      ${p.atual ? `<div style="margin-top:6px;font-size:0.72rem;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Agora: título/parcela ${this.esc(p.atual)}</div>` : ""}`;
  },

  async enviarUm(k, reenviar) {
    const r = this.state.linhas.find((x) => this.chave(x) === k);
    if (!r) return;
    await this.enviar([r], !!reenviar);
  },

  async enviarSelecionados() {
    const rows = this.visiveis().filter((r) => this.state.sel.has(this.chave(r)) && !this.enviado(r) && !this.vencida(r));
    if (!rows.length) return;
    await this.enviar(rows, false);
  },

  /** Paga ou fora do extrato na conferência com o Sienge: não envia boleto. */
  bloqueadaConferencia(r) {
    return !!(r && (r.conf === "paga" || r.conf === "saiu"));
  },

  async enviar(rows, reenviar) {
    if (this.state.enviando) return;
    // Lista do batimento das 7h: confere com o Sienge antes (de novo se a última conferência tem mais de 30 min).
    if (this.state.origem === "7h" && (!this.state.conferidaEm || Date.now() - this.state.conferidaEm > 30 * 60000)) {
      await this.conferir();
      const chaves = new Set((rows || []).map((r) => this.chave(r)));
      rows = this.state.linhas.filter((r) => chaves.has(this.chave(r)));
    }
    const bloqueadas = (rows || []).filter((r) => this.bloqueadaConferencia(r));
    if (bloqueadas.length) {
      alert(bloqueadas.length + " parcela(s) não vão por e-mail: já foram pagas ou saíram do extrato do mês depois do batimento das 7h ("
        + bloqueadas.map((r) => r.titulo + "/" + r.parcela).join(", ") + ").");
      rows = rows.filter((r) => !this.bloqueadaConferencia(r));
      if (!rows.length) return;
    }
    const vencidas = (rows || []).filter((r) => this.vencida(r));
    if (vencidas.length) {
      alert("Parcela com vencimento já passado não pode ter o boleto enviado por e-mail. Contate o cliente para gerar o boleto em outra data e registre em Ocorrências e Promessas.");
      rows = rows.filter((r) => !this.vencida(r));
      if (!rows.length) return;
    }
    // Pede o login já no clique (abre a janela da Microsoft se o token não renovou sozinho).
    const auth = window.MouraAuth;
    let pedidoToken = Promise.resolve("");
    try {
      if (auth && typeof auth.getIntegraTokenInterativo === "function") pedidoToken = auth.getIntegraTokenInterativo();
      else if (auth && typeof auth.getIntegraToken === "function") pedidoToken = auth.getIntegraToken();
    } catch (e) {}
    const cfg = this.state.cfg || this.CFG_PADRAO;
    const caixa = cfg.remetente || "caixa padrão do Integra";
    const pergunta = (reenviar ? "Enviar de novo" : "Enviar") + " o boleto de " + rows.length + " parcela(s) por e-mail, pela caixa " + caixa + "?\n\nO boleto precisa já estar gerado no Sienge; sem ele a parcela volta com erro.";
    const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(pergunta) : false;
    if (!ok) return;
    let token = "";
    try { token = await pedidoToken; } catch (e) { token = ""; }
    this.state.enviando = true;
    rows.forEach((r) => { this.state.envios[this.chave(r)] = { status: "enviando" }; });
    this.pintarTabela();
    const headers = { "Content-Type": "application/json" };
    if (token) headers["X-Integra-Token"] = token;
    let enviados = 0;
    const erros = [];
    try {
      // 02/12/2026: o passo era 10 com lote de 3, e as parcelas 4 a 10 de cada dezena ficavam sem enviar.
      const LOTE = 3;
      this.state.envioProg = { feitos: 0, total: rows.length };
      this.pintarProgressoEnvio();
      for (let i = 0; i < rows.length; i += LOTE) {
        // Lote menor: gerar o boleto no Sienge e esperar a 2ª via leva alguns segundos por parcela.
        const lote = rows.slice(i, i + LOTE);
        this.state.envioProg.atual = lote.map((r) => r.titulo + "/" + r.parcela).join(", ");
        this.pintarProgressoEnvio();
        // empresa e conta: o servidor gera o boleto no Sienge quando ele ainda não existe (02/12/2026).
        const itens = lote.map((r) => ({ titulo: r.titulo, parcela: r.parcela, clienteId: r.clienteId, cliente: r.cliente, empreendimento: r.empreendimento, unidade: r.unidade || "", vencimento: r.vencimento, empresaId: r.empresaId || "", empresa: r.empresa || "", conta: r.conta || "" }));
        let body = {};
        try {
          const res = await fetch("/api/remessa-avulsa-email", { method: "POST", headers, body: JSON.stringify({ itens, reenviar: !!reenviar }) });
          body = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(body.error || ("HTTP " + res.status));
        } catch (e) {
          lote.forEach((r) => { this.state.envios[this.chave(r)] = { status: "erro", erro: (e && e.message) || String(e) }; });
          erros.push((e && e.message) || String(e));
          this.state.envioProg.feitos += lote.length;
          this.pintarTabela();
          this.pintarProgressoEnvio();
          continue;
        }
        (body.resultados || []).forEach((x) => {
          const k = String(x.titulo) + "_" + String(x.parcela);
          if (x.status === "enviado" || x.status === "ja-enviado") {
            this.state.envios[k] = { status: "enviado", em: x.em || new Date().toISOString(), para: x.para || "" };
            this.state.sel.delete(k);
            if (x.status === "enviado") enviados += 1;
          } else {
            this.state.envios[k] = { status: "erro", erro: x.erro || "Erro no envio." };
            erros.push(x.erro || "Erro no envio.");
          }
        });
        // Parcela que o servidor não devolveu não fica presa em "Enviando…".
        lote.forEach((r) => {
          const e = this.state.envios[this.chave(r)];
          if (e && e.status === "enviando") this.state.envios[this.chave(r)] = { status: "erro", erro: "Sem resposta do servidor para esta parcela. Tente de novo." };
        });
        this.state.envioProg.feitos += lote.length;
        this.pintarTabela();
        this.pintarProgressoEnvio();
      }
    } finally {
      this.state.enviando = false;
      this.state.envioProg = null;
      this.pintarProgressoEnvio();
      this.pintarTabela();
    }
    const msg = enviados + " boleto(s) enviado(s)." + (erros.length ? " " + erros.length + " com erro: " + Array.from(new Set(erros)).slice(0, 3).join(" | ") : "");
    if (typeof window.showToast === "function") window.showToast(msg, erros.length ? "warning" : "success");
    else alert(msg);
    this.carregarEnvios();
  },

  /* ---------- Configurações do e-mail ---------- */
  async carregarConfig() {
    let salvo = null;
    try {
      // Supabase: config/remessa_avulsa_email em configuracoes (a mesma chave que o servidor lê no envio).
      if (window.DadosNucleo && typeof window.DadosNucleo.lerConfig === "function") {
        const snap = await window.DadosNucleo.lerConfig("remessa_avulsa_email");
        if (snap && snap.exists()) salvo = snap.data() || null;
      }
    } catch (e) {
      console.warn("[Remessa avulsa] configuração", e);
    }
    this.state.cfg = Object.assign({}, this.CFG_PADRAO, salvo || {});
    if (this.state.aba === "config") this.render();
  },

  configHtml() {
    const c = this.state.cfg;
    if (!c) return `<div class="remav-painel"><p class="remav-vazio-txt">Carregando a configuração…</p></div>`;
    const caixas = this.CAIXAS.map((x) => `<option value="${this.esc(x.valor)}"${String(c.remetente || "") === x.valor ? " selected" : ""}>${this.esc(x.rotulo)}</option>`).join("");
    const vars = this.VARS_EMAIL.map((v) => `<button type="button" class="cem-var" title="Inserir ${this.esc(v.token)} no texto" onclick="RemessaAvulsaApp.inserirVar('${this.esc(v.token)}')">${this.esc(v.label)} <small>${this.esc(v.token)}</small></button>`).join("");
    // 10/12/2026: dois modelos de e-mail, cada um no seu cartão (1 = boleto do mês; 2 = parcela em aberto).
    const mod = this.state.cfgModelo === "venc" ? "venc" : "mes";
    const aba = (id, n, tit, sub) => `<button type="button" class="remav-cfg-aba${mod === id ? " on" : ""}" onclick="RemessaAvulsaApp.trocarModelo('${id}')"><span class="remav-cfg-num">${n}</span><span><b>${tit}</b><small>${sub}</small></span></button>`;
    return `<div class="remav-painel remav-cfg">
        <div class="remav-cfg-esq">
          <section class="remav-cfg-bloco">
            <h4 class="remav-cfg-h">Envio <small>vale para os dois e-mails</small></h4>
            <div class="remav-cfg-grade">
              <label class="remav-campo">Enviar de<select id="remav-cfg-de">${caixas}</select></label>
              <label class="remav-campo">Cópia (CC)<input id="remav-cfg-cc" value="${this.esc(c.cc || "")}" placeholder="Separe por vírgula"></label>
            </div>
          </section>
          <div class="remav-cfg-abas" role="tablist">
            ${aba("mes", "1", "E-mail do boleto do mês", "Parcela a vencer · envio automático às 7h")}
            ${aba("venc", "2", "E-mail da parcela em aberto", "Cliente com parcela vencida · sai com o OK do administrador")}
          </div>
          <section class="remav-cfg-bloco remav-cfg-modelo" data-modelo="mes"${mod === "mes" ? "" : " hidden"}>
            <label class="remav-cfg-auto" title="Depois do batimento das 7h, em dia útil (menos o primeiro dia útil do mês), o boleto vai sozinho por e-mail para cada parcela da lista com vencimento de hoje em diante e ainda sem envio."><input type="checkbox" id="remav-cfg-auto"${c.autoEnvio !== false ? " checked" : ""}> Enviar automaticamente no batimento das 7h <small>(menos no primeiro dia útil do mês)</small></label>
            <label class="remav-campo">Título do e-mail<input id="remav-cfg-assunto" value="${this.esc(c.assunto || "")}"></label>
            <label class="remav-campo">Corpo do e-mail<textarea id="remav-cfg-corpo" rows="18">${this.esc(c.corpo || "")}</textarea></label>
          </section>
          <section class="remav-cfg-bloco remav-cfg-modelo" data-modelo="venc"${mod === "venc" ? "" : " hidden"}>
            <p class="remav-cfg-dica">Vai para o cliente que tem parcela vencida: o sistema propõe o boleto da parcela em aberto e o e-mail só sai depois do OK do administrador.</p>
            <label class="remav-campo">Título do e-mail<input id="remav-cfg-assunto-venc" value="${this.esc(c.assuntoVencida || this.CFG_PADRAO.assuntoVencida)}"></label>
            <label class="remav-campo">Corpo do e-mail<textarea id="remav-cfg-corpo-venc" rows="18">${this.esc(c.corpoVencida || this.CFG_PADRAO.corpoVencida)}</textarea></label>
          </section>
        </div>
        <aside class="remav-cfg-lado">
          <h4>Variáveis do Sienge</h4>
          <p>Clique para inserir no corpo. No envio, cada uma vira o dado da parcela.</p>
          <div class="remav-cfg-vars">${vars}</div>
          <h4>Prévia <small id="remav-cfg-previa-mod">${mod === "venc" ? "· e-mail 2 (parcela em aberto)" : "· e-mail 1 (boleto do mês)"}</small></h4>
          <div id="remav-cfg-previa" class="remav-cfg-previa"></div>
        </aside>
      </div>
      <div class="remav-cfg-rodape">
        <span>${c.atualizadoPor ? "Última alteração: " + this.esc(c.atualizadoPor) + (c.atualizadoEm ? " · " + this.esc(new Date(c.atualizadoEm).toLocaleString("pt-BR")) : "") : "Texto padrão do Sienge (ainda não alterado)."} O boleto vai em anexo, em PDF.</span>
        <div>
          <button type="button" class="btn btn-outline" onclick="RemessaAvulsaApp.restaurarConfig()">Restaurar texto do Sienge</button>
          <button type="button" class="btn btn-primary" onclick="RemessaAvulsaApp.salvarConfig()"><i data-lucide="save" style="width:14px;height:14px;"></i> Salvar</button>
        </div>
      </div>`;
  },

  /** Troca o modelo à vista (1 = boleto do mês, 2 = parcela em aberto) sem perder o que foi digitado. */
  trocarModelo(id) {
    this.state.cfgModelo = id === "venc" ? "venc" : "mes";
    document.querySelectorAll(".remav-cfg-modelo").forEach((el) => { el.hidden = el.getAttribute("data-modelo") !== this.state.cfgModelo; });
    document.querySelectorAll(".remav-cfg-aba").forEach((b, i) => b.classList.toggle("on", (i === 1) === (this.state.cfgModelo === "venc")));
    const t = document.getElementById("remav-cfg-previa-mod");
    if (t) t.textContent = this.state.cfgModelo === "venc" ? "· e-mail 2 (parcela em aberto)" : "· e-mail 1 (boleto do mês)";
    this.previaConfig();
  },

  ligarConfig() {
    ["remav-cfg-assunto", "remav-cfg-corpo", "remav-cfg-assunto-venc", "remav-cfg-corpo-venc"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("input", () => this.previaConfig());
    });
    this.previaConfig();
  },

  /** Prévia com uma parcela de exemplo (ou a primeira da tabela, se já analisada). */
  previaConfig() {
    const box = document.getElementById("remav-cfg-previa");
    if (!box) return;
    const r = this.state.linhas[0] || { cliente: "MARIA JOSE DE OLIVEIRA", vencimento: "2026-12-10", empreendimento: "ITU - TERRAS DE ITU", unidade: "Q 12 L 08", empresa: "MOURA LEITE DESENVOLVIMENTO E URBANIZAÇÃO LTDA" };
    const nome = String(r.cliente || "").toLowerCase().split(/\s+/).map((p, i) => (i > 0 && /^(de|da|do|das|dos|e)$/.test(p) ? p : p.charAt(0).toUpperCase() + p.slice(1))).join(" ");
    const venc = this.state.cfgModelo === "venc";
    const v = { "<nmCliente>": nome, "<dtVencida>": "10/11/2026", "<dtCobranca>": this.fmtData(r.vencimento), "<nmEmpreend>": r.empreendimento || "—", "<nuUnidade>": r.unidade || "—", "<nmEmpresa>": r.empresa || "—", "<extrato>": "O extrato do seu contrato segue em anexo." };
    const aplicar = (s) => { let t = String(s || ""); Object.keys(v).forEach((k) => { t = t.split(k).join(v[k]); }); return t; };
    const assunto = aplicar((document.getElementById(venc ? "remav-cfg-assunto-venc" : "remav-cfg-assunto") || {}).value);
    const corpo = aplicar((document.getElementById(venc ? "remav-cfg-corpo-venc" : "remav-cfg-corpo") || {}).value);
    const temExtrato = /<extrato>/.test((document.getElementById(venc ? "remav-cfg-corpo-venc" : "remav-cfg-corpo") || {}).value || "");
    box.innerHTML = `<div class="remav-cfg-previa-tit"><b>Título:</b> ${this.esc(assunto)}</div><div>${this.esc(corpo).replace(/\r?\n/g, "<br>")}</div><div class="remav-cfg-anexo">📎 Boleto ${this.esc(r.titulo || "12345")}-${this.esc(r.parcela || "4")}.pdf</div>${temExtrato ? `<div class="remav-cfg-anexo">📎 Extrato ${this.esc(r.titulo || "12345")}.pdf</div>` : ""}`;
  },

  inserirVar(token) {
    const el = document.getElementById(this.state.cfgModelo === "venc" ? "remav-cfg-corpo-venc" : "remav-cfg-corpo");
    if (!el) return;
    const i = el.selectionStart || 0;
    const f = el.selectionEnd || 0;
    el.value = el.value.slice(0, i) + token + el.value.slice(f);
    el.focus();
    el.setSelectionRange(i + token.length, i + token.length);
    this.previaConfig();
  },

  async restaurarConfig() {
    const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm("Voltar o título e o texto para o padrão do Sienge? A mudança só vale depois de Salvar.") : false;
    if (!ok) return;
    const a = document.getElementById("remav-cfg-assunto");
    const c = document.getElementById("remav-cfg-corpo");
    if (a) a.value = this.CFG_PADRAO.assunto;
    if (c) c.value = this.CFG_PADRAO.corpo;
    const av = document.getElementById("remav-cfg-assunto-venc");
    const cv = document.getElementById("remav-cfg-corpo-venc");
    if (av) av.value = this.CFG_PADRAO.assuntoVencida;
    if (cv) cv.value = this.CFG_PADRAO.corpoVencida;
    this.previaConfig();
  },

  async testarCaixas(btn) {
    const rot = btn ? btn.innerHTML : "";
    if (btn) { btn.disabled = true; btn.textContent = "Testando…"; }
    try {
      const res = await fetch("/api/remessa-avulsa-email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "testar-caixas" }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || ("HTTP " + res.status));
      const linhas = (body.resultados || []).map((r) => (r.ok ? "✓ " : "✗ ") + r.caixa + (r.ok ? ": enviou" : ": " + r.erro));
      alert("Teste enviado para " + (body.para || "você") + ":\n\n" + (linhas.join("\n") || "Nenhuma caixa liberada."));
    } catch (e) {
      alert("Não consegui testar: " + ((e && e.message) || e));
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = rot; if (window.lucide) lucide.createIcons(); }
    }
  },

  /** 30/12/2026: grava só os campos de um dos e-mails (o outro fica como está). Usado pelo editor de Réguas. */
  async gravarCfgEmail(campos) {
    const base = Object.assign({}, this.CFG_PADRAO, this.state.cfg || {});
    const cc = String(campos.cc != null ? campos.cc : base.cc || "").split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
    const ruins = cc.filter((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
    if (ruins.length) throw new Error("E-mail inválido na cópia: " + ruins.join(", "));
    const u = (window.AppState && AppState.currentUser) || {};
    const dados = Object.assign({}, campos, { cc: cc.join(", "), atualizadoPor: String(u.name || u.email || ""), atualizadoEm: new Date().toISOString() });
    if (dados.remetente != null) dados.remetente = String(dados.remetente).trim().toLowerCase();
    if (!window.DadosNucleo || typeof window.DadosNucleo.gravarConfig !== "function") throw new Error("O banco não está disponível agora. Tente de novo em instantes.");
    await window.DadosNucleo.gravarConfig("remessa_avulsa_email", dados, { merge: true });
    this.state.cfg = Object.assign({}, base, dados);
    return this.state.cfg;
  },

  /** Prévia (HTML) de um e-mail com uma parcela de exemplo. modelo: "mes" ou "venc". */
  previaHtml(modelo, assunto, corpo) {
    const r = this.state.linhas[0] || { cliente: "MARIA JOSE DE OLIVEIRA", vencimento: "2026-12-10", empreendimento: "ITU - TERRAS DE ITU", unidade: "Q 12 L 08", empresa: "MOURA LEITE DESENVOLVIMENTO E URBANIZAÇÃO LTDA" };
    const nome = String(r.cliente || "").toLowerCase().split(/\s+/).map((p, i) => (i > 0 && /^(de|da|do|das|dos|e)$/.test(p) ? p : p.charAt(0).toUpperCase() + p.slice(1))).join(" ");
    const v = { "<nmCliente>": nome, "<dtVencida>": "10/11/2026", "<dtCobranca>": this.fmtData(r.vencimento), "<nmEmpreend>": r.empreendimento || "—", "<nuUnidade>": r.unidade || "—", "<nmEmpresa>": r.empresa || "—", "<extrato>": "O extrato do seu contrato segue em anexo." };
    const aplicar = (x) => { let t = String(x || ""); Object.keys(v).forEach((k) => { t = t.split(k).join(v[k]); }); return t; };
    const temExtrato = /<extrato>/.test(String(corpo || ""));
    return `<div class="remav-cfg-previa-tit"><b>Título:</b> ${this.esc(aplicar(assunto))}</div><div>${this.esc(aplicar(corpo)).replace(/\r?\n/g, "<br>")}</div><div class="remav-cfg-anexo">📎 Boleto ${this.esc(r.titulo || "12345")}-${this.esc(r.parcela || "4")}.pdf</div>${temExtrato ? `<div class="remav-cfg-anexo">📎 Extrato ${this.esc(r.titulo || "12345")}.pdf</div>` : ""}`;
  },

  async salvarConfig() {
    const val = (id) => String((document.getElementById(id) || {}).value || "");
    const assunto = val("remav-cfg-assunto").trim();
    const corpo = val("remav-cfg-corpo");
    if (!assunto || !corpo.trim()) {
      alert("Informe o título e o corpo do e-mail.");
      return;
    }
    const cc = val("remav-cfg-cc").split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
    const ruins = cc.filter((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
    if (ruins.length) {
      alert("E-mail inválido na cópia: " + ruins.join(", "));
      return;
    }
    const u = (window.AppState && AppState.currentUser) || {};
    const dados = {
      remetente: val("remav-cfg-de").trim().toLowerCase(),
      autoEnvio: !!((document.getElementById("remav-cfg-auto") || {}).checked),
      cc: cc.join(", "),
      assunto,
      corpo,
      assuntoVencida: val("remav-cfg-assunto-venc").trim() || this.CFG_PADRAO.assuntoVencida,
      corpoVencida: val("remav-cfg-corpo-venc").trim() ? val("remav-cfg-corpo-venc") : this.CFG_PADRAO.corpoVencida,
      atualizadoPor: String(u.name || u.email || ""),
      atualizadoEm: new Date().toISOString()
    };
    if (!window.DadosNucleo || typeof window.DadosNucleo.gravarConfig !== "function") {
      alert("O banco não está disponível agora. Tente de novo em instantes.");
      return;
    }
    try {
      await window.DadosNucleo.gravarConfig("remessa_avulsa_email", dados, { merge: true });
      this.state.cfg = Object.assign({}, this.CFG_PADRAO, dados);
      if (typeof window.showToast === "function") window.showToast("Configuração do e-mail salva.", "success");
      this.render();
    } catch (e) {
      alert("Não consegui salvar a configuração: " + ((e && e.message) || e));
    }
  },

  async exportar() {
    const rows = this.visiveis();
    if (!rows.length) return;
    const inv = window.InvestimentoApp;
    if (!inv || typeof inv.ensureExcelJS !== "function") {
      alert("A exportação em Excel não está disponível nesta tela.");
      return;
    }
    const ExcelJS = await inv.ensureExcelJS();
    const wb = new ExcelJS.Workbook();
    wb.creator = "CRM Moura Leite";
    const porEmpresa = new Map();
    rows.forEach((r) => {
      const id = r.empresaId || "0";
      if (!porEmpresa.has(id)) porEmpresa.set(id, []);
      porEmpresa.get(id).push(r);
    });
    const used = new Set();
    const headers = this.COLS.map((c) => c.label);
    let logo = null;
    try { logo = await inv.logoDataUrl(); } catch (e) { logo = null; }
    for (const [id, lista] of porEmpresa) {
      const nome = inv.excelSheetName(id, used);
      const ws = wb.addWorksheet(nome, { views: [{ state: "frozen", xSplit: 1, ySplit: 4, showGridLines: false }] });
      ws.getColumn(1).width = 34;
      ws.getColumn(2).width = 36;
      ws.getColumn(3).width = 16;
      ws.getColumn(4).width = 32;
      ws.getColumn(5).width = 14;
      ws.getColumn(6).width = 12;
      ws.getColumn(7).width = 14;
      ws.getColumn(8).width = 36;
      ws.getColumn(9).width = 16;
      ws.mergeCells("A1:A2");
      const titulo = ws.getCell("A1");
      titulo.value = "Remessa avulsa\n" + this.fmtData(this.state.de) + " a " + this.fmtData(this.state.ate);
      inv.excelPaint(titulo, {
        font: { size: 14, bold: true, color: { argb: "FF475569" } },
        align: { vertical: "middle", horizontal: "left", wrapText: true, indent: 8 }
      });
      ws.getRow(1).height = 28;
      ws.getRow(2).height = 22;
      ws.getRow(3).height = 8;
      const kpis = [["Parcelas", lista.length], ["Títulos", new Set(lista.map((r) => r.titulo)).size], ["Clientes", new Set(lista.map((r) => r.clienteId || r.cliente)).size]];
      kpis.forEach((par, i) => {
        const col = 4 + i;
        const rot = ws.getCell(1, col);
        rot.value = par[0];
        inv.excelPaint(rot, { font: { size: 8, bold: true, color: { argb: "FF94A3B8" } }, align: { horizontal: "right", vertical: "middle" } });
        const val = ws.getCell(2, col);
        val.value = par[1];
        inv.excelPaint(val, { font: { size: 12, bold: true, color: { argb: "FF105436" } }, align: { horizontal: "right", vertical: "middle" } });
      });
      const head = ws.getRow(4);
      head.height = 20;
      headers.forEach((h, i) => {
        const cell = head.getCell(i + 1);
        cell.value = h;
        inv.excelPaint(cell, {
          font: { size: 9, bold: true, color: { argb: "FFFFFFFF" } },
          fill: "FF334155",
          align: { vertical: "middle", horizontal: i >= 2 && i <= 6 || i === 8 ? "right" : "left" },
          border: true
        });
      });
      lista.forEach((r) => {
        const line = ws.addRow([
          this.numeroConta(r.conta) || "",
          r.empresa,
          r.cc,
          r.empreendimento,
          r.titulo,
          r.parcela,
          r.clienteId,
          r.cliente,
          r.vencimento ? new Date(r.vencimento + "T12:00:00") : null
        ]);
        line.eachCell((cell, col) => {
          const opts = {
            font: { size: 9, color: { argb: "FF0F172A" } },
            border: true,
            align: { vertical: "middle", horizontal: col >= 3 && col <= 7 ? "right" : "left" }
          };
          if (col === 9) opts.numFmt = "dd/mm/yyyy";
          inv.excelPaint(cell, opts);
        });
      });
      const foot = ws.addRow([]);
      const rodape = ws.addRow([inv.generatedAtLabel(new Date())]);
      inv.excelPaint(rodape.getCell(1), { font: { size: 8, italic: true, color: { argb: "FF64748B" } } });
      void foot;
      if (logo && logo.dataUrl) {
        const img = wb.addImage({ base64: logo.dataUrl, extension: logo.extension || "png" });
        ws.addImage(img, { tl: { col: 0, row: 0 }, ext: { width: 58, height: 58 } });
      }
    }
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "Remessa_avulsa_" + this.state.de + "_" + this.state.ate + ".xlsx";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1000);
  }
};

// 30/12/2026: a tela saiu do menu do Financeiro e virou a aba "Remessa boleto avulso" da Central de Comunicados.
document.addEventListener("tabChanged", function (e) {
  if (e.detail === "remessa-avulsa" && typeof window.switchTab === "function") {
    window.switchTab("central-email", "Central de Comunicados");
    setTimeout(function () { if (window.CentralEmailApp) window.CentralEmailApp.setAba("remessa"); }, 0);
  }
});

window.RemessaAvulsaApp = RemessaAvulsaApp;

// Prévia na Gestão de pop-ups: o mesmo pop-up, com número de exemplo; os botões só fecham.
window.PopupPrevias = window.PopupPrevias || {};
window.PopupPrevias["remessa-vencida"] = function () { RemessaAvulsaApp.avisarVencidas(true); };
