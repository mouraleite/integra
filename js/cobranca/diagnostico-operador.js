/* Diagnóstico da operadora de cobrança (últimos 30 dias), aberto pelo botão "Rodar diagnóstico" da home.
   03/12/2026: por enquanto só o administrador vê o botão (home-dashboard.js). Gera 4 páginas A4 numa janela nova,
   prontas para imprimir ou salvar em PDF:
     1. Seu resultado: o que saiu pago (com e sem ação), conversão e 5 perguntas simples (procura, promessa, contato,
        ligação, atendimento);
     2. O que fazer: os comportamentos que mais se repetem nos registros, cruzados com quem pagou depois;
     3. Clientes para olhar: os maiores valores de cada grupo (negociar, promessa vencida, pulou parcela, mais de um
        contrato, sem contato, terceirizada ou demais).
   Fontes: Fila pronta de cada dia (sienge_defaulters_history), ocorrências (customer_notes) e distratos enviados
   (relacionamento_docs_assinatura). Carregado sob demanda (grupo "diagnostico-operador" no index.html).
   11/12/2026: nova página 3, "O que ficou pendente" (documentos sem assinar, CND/CPD do distrato, contratos para
   suspender, boletos do Integra vencidos sem baixa, pedidos do gestor). A página de clientes passou a ser a 4.
   O mesmo arquivo roda no servidor (api/_lib/diagnostico-semanal.js: e-mail de segunda com o PDF). Por isso as
   leituras recebem "env" ({ sb, DadosCobranca, DadosBase }); no navegador é o window. */
(function () {
  "use strict";

  // Terceirizada que trabalha no mesmo pacote da operadora: o resultado e a carteira contam as duas juntas.
  const PACOTE_TERCEIRIZADA = { "LETICIA OLIVEIRA": ["THAIANE CORDEIRO"] };
  // Empresas fora da conta (Terras de Itu: parcelas grandes de um dia distorcem o resultado).
  const EMPRESAS_FORA = ["4"];
  const JURIDICO = ["CACO"];
  const DIAS = 30;

  const norm = (s) => String(s || "").toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\./g, " ").replace(/\s+/g, " ").trim();
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const br = (s) => (s ? String(s).slice(8, 10) + "/" + String(s).slice(5, 7) : "");
  const mais = (s, n) => { const d = new Date(s + "T12:00:00"); d.setDate(d.getDate() + n); return iso(d); };
  const mil = (v) => "R$ " + Math.round((Number(v) || 0) / 1000).toLocaleString("pt-BR") + " mil";
  const reais = (v) => "R$ " + Math.round(Number(v) || 0).toLocaleString("pt-BR");
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const nomeBonito = (s) => String(s || "").toLowerCase().replace(/(^|\s)(\S)/g, (m, a, b) => a + b.toUpperCase())
    .replace(/\s(De|Da|Do|Dos|Das|E)\s/g, (m) => m.toLowerCase());
  const frase = (s) => { const t = String(s || "").split("[SISTEMA]")[0].replace(/\s+/g, " ").trim().toLowerCase(); return t ? t.charAt(0).toUpperCase() + t.slice(1) : ""; };
  const corta = (s, n) => (s.length > n ? s.slice(0, n - 1).trim() + "…" : s);
  const umEm = (a, b) => { if (!a || !b) return "0 de " + b; const r = Math.round(b / a); return r >= 2 && Math.abs(b / a - r) < 0.35 ? "1 em " + r : a + " de " + b; };
  const deDez = (a, b) => { const r = Math.round((a / Math.max(b, 1)) * 10); return r + " em 10"; };

  // 18/12/2026: o período vem de fora (do último diagnóstico até hoje). r.nDias = dias do período (padrão 30).
  // Textos dizem "no mês" quando são 30 dias e "no período" nos outros; metas que são contagem do mês ficam proporcionais.
  const noP = (r) => ((r && r.nDias && r.nDias !== DIAS) ? "no período" : "no mês");
  const meta = (r, n) => Math.max(1, Math.round(n * ((r && r.nDias) || DIAS) / DIAS));

  const envNavegador = () => ({ sb: window.sb, DadosCobranca: window.DadosCobranca, DadosBase: window.DadosBase });
  function sb(env) {
    if (!env || !env.sb) throw new Error("Supabase não inicializado.");
    return env.sb;
  }
  async function lerTudo(env, montar) {
    if (env && env.DadosBase && typeof env.DadosBase.lerTudo === "function") return env.DadosBase.lerTudo(montar, 1000);
    const r = await montar();
    if (r.error) throw r.error;
    return r.data || [];
  }

  // ---------------------------------------------------------------------------------------------
  // Coleta
  async function lerFila(env, dias, aoPasso) {
    const out = {};
    let i = 0;
    let feitos = 0;
    const trabalhar = async () => {
      while (i < dias.length) {
        const d = dias[i++];
        try {
          const r = await env.DadosCobranca.lerBlocosDia(d, "pronta");
          if (r && Array.isArray(r.lista) && r.lista.length) out[d] = r.lista;
        } catch (e) { /* dia sem Fila: segue */ }
        feitos += 1;
        if (aoPasso) aoPasso("Lendo a Fila de cada dia (" + feitos + " de " + dias.length + ")…");
      }
    };
    await Promise.all([trabalhar(), trabalhar(), trabalhar(), trabalhar()]);
    // Dias com carga dobrada (reprocessamento) distorcem as saídas: fora quem passa 15% da mediana.
    const tam = Object.keys(out).map((d) => out[d].length).sort((a, b) => a - b);
    const med = tam[Math.floor(tam.length / 2)] || 0;
    Object.keys(out).forEach((d) => { if (med && out[d].length > med * 1.15) delete out[d]; });
    return out;
  }

  async function lerNotas(env, desde) {
    return lerTudo(env, () => sb(env).from("customer_notes")
      .select("id, sale_id, date, author, canal, iniciativa, promise_date, promise_status, status, text, origem, check_payment, boleto_due_date")
      .gte("date", desde).order("date", { ascending: true }));
  }

  // 11/12/2026: Pendente/Cumprido/Quebrado só existe na promessa com boleto gerado pelo Integra.
  function comBoleto(n) {
    return !!(n && (n.check_payment || n.boleto_due_date || /^quitacao-boleto-/.test(String(n.id || ""))));
  }

  async function lerDistratos(env, desde) {
    try {
      const l = await lerTudo(env, () => sb(env).from("relacionamento_docs_assinatura").select("titulo, tipo, created_at")
        .eq("tipo", "distrato").gte("created_at", desde));
      return new Set(l.map((r) => String(r.titulo || "").replace(/\D/g, "")).filter(Boolean));
    } catch (e) {
      return new Set();
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Pendências (página 3): o que a operadora deixou em aberto
  const TIPO_DOC = { distrato: "Distrato", cessao: "TCD (cessão)", aditamento: "Aditamento", vencimento: "Alteração de vencimento", terceiros: "Pagamento por terceiros" };
  const diasEntre = (a, b) => Math.round((new Date(String(b).slice(0, 10) + "T12:00:00") - new Date(String(a).slice(0, 10) + "T12:00:00")) / 86400000);
  // Cláusula suspensiva do centro de custo (mesma regra de lib/risco-cancelamento-core.js configClausula).
  function configClausula(centros, costCenterId, unitName) {
    const ids = [];
    const push = (v) => { const x = String(v == null ? "" : v).replace(/\D/g, ""); if (x && ids.indexOf(x) < 0) ids.push(x); };
    String(Array.isArray(costCenterId) ? costCenterId.join(",") : costCenterId || "").split(",").forEach(push);
    const m = String(unitName || "").match(/^(\d{4,6})/);
    if (m) push(m[1]);
    const todos = ids.slice();
    ids.forEach((id) => { if (id.length >= 4) ["00", "01", "02"].forEach((suf) => { const c = id.slice(0, -2) + suf; if (todos.indexOf(c) < 0) todos.push(c); }); });
    let melhor = null;
    todos.forEach((id) => {
      const row = centros[id] || centros[String(Number(id))];
      if (row && (!melhor || row.at >= melhor.at)) melhor = row;
    });
    return melhor;
  }
  const ehSim = (v) => v === true || ["S", "SIM", "TRUE", "1"].indexOf(norm(v)) >= 0;

  async function lerPendencias(env, ctx) {
    const { user, opsPacote, fila, notas, autorOk, hoje, ini } = ctx;
    const mail = String((user && user.email) || "").trim().toLowerCase();
    const ehDoOp = (email, nome) => {
      const m = String(email || "").trim().toLowerCase();
      if (mail && m) return m === mail;
      return autorOk(nome);
    };
    const datas = Object.keys(fila).sort();
    const filaHoje = fila[datas[datas.length - 1]] || [];
    const info = {};
    datas.forEach((d) => fila[d].forEach((e) => { info[String(e.saleId)] = e; }));
    const naFilaHoje = new Set(filaHoje.map((e) => String(e.saleId)));
    const p = { docs: [], cnd: [], suspender: [], promessas: [], gestor: [], erros: [] };

    // 1. Documentos para assinar em aberto (gerados pela operadora).
    try {
      const l = await lerTudo(env, () => sb(env).from("relacionamento_docs_assinatura")
        .select("id, tipo, status, titulo, cliente, user_email, user_name, created_at").not("status", "in", "(lancado,baixado)"));
      l.filter((r) => ehDoOp(r.user_email, r.user_name)).forEach((r) => {
        const d = String(r.created_at || "").slice(0, 10);
        const dias = d ? diasEntre(d, hoje) : 0;
        p.docs.push({ nome: nomeBonito(r.cliente || ("Título " + r.titulo)), sid: String(r.titulo || ""), det: (TIPO_DOC[r.tipo] || r.tipo || "Documento") + " aguardando assinatura", desde: d, dias, grave: dias > 7 });
      });
    } catch (e) { p.erros.push("documentos"); }

    // 2. CND do lote distratado: 10 dias corridos sem a certidão negativa (CPD sem regularizar).
    try {
      const r = await sb(env).from("configuracoes").select("valor").eq("chave", "config/followup_cnd").maybeSingle();
      const itens = (r && r.data && r.data.valor && r.data.valor.itens) || [];
      itens.filter((it) => it && !it.cndEntregue && String(it.prazo || "") <= hoje && ehDoOp(it.responsavelEmail, it.responsavelNome)).forEach((it) => {
        const cpd = /\bCPD\b|POSITIVA/i.test(String(it.documento || ""));
        p.cnd.push({ nome: nomeBonito(it.customerName || ""), sid: String(it.saleId || ""), un: it.unidade || "", det: cpd ? "CPD sem regularizar: falta a CND" : "CND não anexada", desde: it.prazo, dias: diasEntre(it.prazo, hoje), grave: true });
      });
    } catch (e) { p.erros.push("CND"); }

    // 3. Contratos para suspender: 0% pago com a cláusula suspensiva vencida (mesma regra do insight da home).
    try {
      const l = await lerTudo(env, () => sb(env).from("centros_custo").select("id, clausula_suspensiva_ativa, clausula_suspensiva_dias, updated_at").eq("clausula_suspensiva_ativa", true));
      const centros = {};
      l.forEach((c) => { centros[String(c.id)] = { dias: Number(c.clausula_suspensiva_dias) || 30, at: Date.parse(c.updated_at || "") || 0 }; });
      const vistos = new Set();
      filaHoje.forEach((e) => {
        if (opsPacote.indexOf(norm(e.assignedOperator)) < 0) return;
        if (!e.isZeroPaid || ehSim(e.subjudice) || e.hasOverdueAgreement || e.isAcordoJudicialQuebrado || e.isInternalBrokenAgreement) return;
        const cfg = configClausula(centros, e.costCenterId, e.unitName);
        if (!cfg) return;
        const dias = Math.max(Number(e.sinalDaysDelay) || 0, Number(e.maxDaysDelay) || 0);
        if (dias < cfg.dias) return;
        const k = String(e.customerId) + "|" + String(e.saleId);
        if (vistos.has(k)) return;
        vistos.add(k);
        p.suspender.push({ nome: nomeBonito(e.customerName || ""), sid: String(e.saleId || ""), un: e.unitName || "", det: "0% pago, sinal vencido há " + dias + " dias (cláusula de " + cfg.dias + ")", dias, v: Number(e.overdueValue) || 0, grave: dias >= cfg.dias + 15 });
      });
      p.suspender.sort((a, b) => b.dias - a.dias);
    } catch (e) { p.erros.push("suspensão"); }

    // 4. Boletos do Integra que venceram no período e continuam "Pendente" (sem marcar pago ou não pago).
    const porTitulo = {};
    (notas || []).forEach((n) => {
      if (!autorOk(n.author) || !comBoleto(n) || String(n.promise_status || "") !== "Pendente" || n.status === "Cancelada") return;
      const pd = String(n.promise_date || "").slice(0, 10);
      if (!pd || pd < ini || pd >= hoje) return;
      const sid = String(n.sale_id || "");
      if (!porTitulo[sid] || porTitulo[sid].desde < pd) porTitulo[sid] = { desde: pd };
    });
    Object.keys(porTitulo).forEach((sid) => {
      const e = info[sid] || {};
      const atr = naFilaHoje.has(sid);
      p.promessas.push({ nome: nomeBonito(e.customerName || ("Título " + sid)), sid, un: e.unitName || "", det: atr ? "Boleto não pago: ligar e marcar não pago" : "Saiu da Fila: marcar o boleto como pago", desde: porTitulo[sid].desde, dias: diasEntre(porTitulo[sid].desde, hoje), grave: atr });
    });
    p.promessas.sort((a, b) => (b.grave - a.grave) || (b.dias - a.dias));

    // 5. Pedidos de atualização do gestor sem resposta.
    try {
      const l = await lerTudo(env, () => sb(env).from("followup_gestor").select("sale_id, titulo, cliente, unidade, operador, pedido_por, pedido_em, status").eq("status", "aguardando"));
      l.filter((r) => opsPacote.indexOf(norm(r.operador)) >= 0 || autorOk(r.operador)).forEach((r) => {
        const d = String(r.pedido_em || "").slice(0, 10);
        p.gestor.push({ nome: nomeBonito(r.cliente || ""), sid: String(r.titulo || r.sale_id || ""), un: r.unidade || "", det: "Pedido de " + nomeBonito(String(r.pedido_por || "gestor").split(" ")[0]) + " sem resposta", desde: d, dias: d ? diasEntre(d, hoje) : 0, grave: true });
      });
    } catch (e) { p.erros.push("pedidos do gestor"); }

    p.total = p.docs.length + p.cnd.length + p.suspender.length + p.promessas.length + p.gestor.length;
    return p;
  }

  // ---------------------------------------------------------------------------------------------
  // Classificação dos registros (texto livre da operadora)
  const TIPOS = [
    { k: "transferiu", re: /TRANSF|TRASNF/ },
    { k: "desconto", re: /JUROS|DESCONTO|REPARCEL|CARENCIA|CARÊNCIA|BLACK/ },
    { k: "distrato", re: /DISTRAT/ },
    { k: "juridico", re: /JURIDIC|JURÍDIC|COLENCI/ },
    { k: "semSucesso", re: /SEM SUCESSO|NAO ATEND|NÃO ATEND|NINGUEM ATEND|NINGUÉM ATEND|BLOQUEADO/ },
    { k: "aguardando", re: /AGUARD/, so: "Receptivo" },
    { k: "mensagem", re: /^(MENSAGEM|ENCAMINHAD[OA] UMA MENSAGEM|ENVIADO MENSAGEM|ENCAMINHEI UMA MENSAGEM)/ },
    { k: "boleto", re: /BOLETO|SEGUNDA VIA|2 VIA|PARCELA .* ENVIAD/ },
  ];
  function tipoDaNota(n) {
    const u = norm(String(n.text || "").split("[SISTEMA]")[0]);
    if (!u) return /\[SISTEMA\]: Boleto gerado/i.test(String(n.text || "")) ? "boleto" : "outros";
    for (const t of TIPOS) {
      if (t.so && n.iniciativa !== t.so) continue;
      if (t.re.test(u)) return t.k;
    }
    return "outros";
  }

  // ---------------------------------------------------------------------------------------------
  // Cálculo
  function calcular(ctx) {
    const { opsPacote, opPrincipal, autorOk, fila, notas, distratos, hoje, ini } = ctx;
    const terceirizadas = opsPacote.filter((o) => o !== opPrincipal);
    const datas = Object.keys(fila).sort();
    const primeiro = datas[0];
    const ultimo = datas[datas.length - 1];
    const fora = (e) => EMPRESAS_FORA.indexOf(String(e.companyId || "")) >= 0;
    const chave = (e) => String(e.customerId || "") + "|" + String(e.saleId || "");

    // Títulos do pacote no período
    const t = {};
    datas.forEach((d) => {
      fila[d].forEach((e) => {
        if (fora(e) || opsPacote.indexOf(norm(e.assignedOperator)) < 0) return;
        const k = chave(e);
        const o = t[k] || (t[k] = { sid: String(e.saleId), cid: String(e.customerId || ""), dlmax: 0, porDia: {} });
        o.ult = e;
        o.op = norm(e.assignedOperator);
        o.dlmax = Math.max(o.dlmax, Number(e.maxDaysDelay) || 0);
        o.porDia[d] = Number(e.overdueValue) || 0;
      });
    });
    const noFim = {};
    (fila[ultimo] || []).forEach((e) => { noFim[chave(e)] = norm(e.assignedOperator); });

    // Registros da operadora (desde 6 dias antes do início, para pegar quem foi trabalhado na virada)
    const minhas = notas.filter((n) => autorOk(n.author) && n.origem !== "relatorio-webro");
    const porSale = {};
    minhas.filter((n) => String(n.date).slice(0, 10) >= mais(ini, -6)).forEach((n) => {
      const s = String(n.sale_id || "");
      const o = porSale[s] || (porSale[s] = { n: 0, ativos: 0, prom: 0 });
      o.n += 1;
      if (n.iniciativa === "Ativo") o.ativos += 1;
      if (n.promise_date) o.prom += 1;
    });

    // Destino de cada título
    const res = { pago: 0, pagoN: 0, comAcao: 0, comAcaoN: 0, ate5Acao: 0, ate5AcaoN: 0, trab: 0, trabPagou: 0 };
    Object.keys(t).forEach((k) => {
      const o = t[k];
      const opFim = noFim[k];
      const v = Number(o.ult.overdueValue) || 0;
      const nt = porSale[o.sid];
      let m;
      if (opFim && opsPacote.indexOf(opFim) >= 0) m = "continua";
      else if (opFim && JURIDICO.indexOf(opFim) >= 0) m = "juridico";
      else if (opFim) m = "outra";
      else if (distratos.has(o.sid)) m = "distrato";
      else m = "pago";
      if (nt && nt.n > 0) { res.trab += 1; if (m === "pago") res.trabPagou += 1; }
      if (m !== "pago") return;
      res.pago += v; res.pagoN += 1;
      const acao = (nt && nt.n > 0) || terceirizadas.indexOf(o.op) >= 0;
      if (acao) {
        res.comAcao += v; res.comAcaoN += 1;
        if (o.dlmax <= 5) { res.ate5Acao += v; res.ate5AcaoN += 1; }
      }
    });

    // Carteira no início e hoje
    const faixa = (dl) => (dl <= 30 ? 0 : dl <= 60 ? 1 : dl <= 90 ? 2 : dl <= 180 ? 3 : 4);
    const cart = (d) => {
      const c = { n: 0, v: 0, f: [0, 0, 0, 0, 0], fn: [0, 0, 0, 0, 0] };
      (fila[d] || []).forEach((e) => {
        if (fora(e) || opsPacote.indexOf(norm(e.assignedOperator)) < 0) return;
        const v = Number(e.overdueValue) || 0;
        const f = faixa(Number(e.maxDaysDelay) || 0);
        c.n += 1; c.v += v; c.f[f] += v; c.fn[f] += 1;
      });
      return c;
    };
    const c0 = cart(primeiro);
    const c1 = cart(ultimo);

    // Atividade no período
    const doPeriodo = minhas.filter((n) => String(n.date).slice(0, 10) >= ini);
    const ativos = doPeriodo.filter((n) => n.iniciativa === "Ativo");
    const recept = doPeriodo.filter((n) => n.iniciativa === "Receptivo");
    const ligAtivas = ativos.filter((n) => n.canal === "Ligação").length;
    const semanas = {};
    ativos.forEach((n) => { const d = new Date(String(n.date).slice(0, 10) + "T12:00:00"); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); const w = iso(d); semanas[w] = (semanas[w] || 0) + 1; });
    const semanaTop = Object.keys(semanas).sort((a, b) => semanas[b] - semanas[a])[0];
    const promVenc = doPeriodo.filter((n) => comBoleto(n) && n.promise_date && String(n.promise_date) < hoje);
    const promBaixa = promVenc.filter((n) => n.promise_status === "Cumprido" || n.promise_status === "Quebrado").length;
    const reunioes = new Set(notas.filter((n) => String(n.date).slice(0, 10) >= ini && n.canal === "Reunião Semanal Terceirizada").map((n) => String(n.date).slice(0, 10))).size;

    // Contato no mês (qualquer autor) na carteira de hoje
    const comContato = new Set(notas.filter((n) => String(n.date).slice(0, 10) >= ini && n.origem !== "relatorio-webro").map((n) => String(n.sale_id || "")));
    const hojeLista = (fila[ultimo] || []).filter((e) => !fora(e) && opsPacote.indexOf(norm(e.assignedOperator)) >= 0);
    const contatoN = hojeLista.filter((e) => comContato.has(String(e.saleId))).length;

    // Comportamentos: por tipo de registro, quem pagou depois (saiu da Fila ou atraso caiu mais de 10%)
    const idx = {};
    datas.forEach((d) => {
      const m = idx[d] = new Map();
      fila[d].forEach((e) => { const s = String(e.saleId); m.set(s, (m.get(s) || 0) + (Number(e.overdueValue) || 0)); });
    });
    const valorEm = (sid, d) => {
      for (let i = datas.length - 1; i >= 0; i--) {
        if (datas[i] > d) continue;
        if (idx[datas[i]].has(sid)) return idx[datas[i]].get(sid);
      }
      return null;
    };
    const valorFim = {};
    (fila[ultimo] || []).forEach((e) => { valorFim[String(e.saleId)] = (valorFim[String(e.saleId)] || 0) + (Number(e.overdueValue) || 0); });
    const limite = mais(hoje, -4);
    const tipos = {};
    const exemplos = {};
    doPeriodo.forEach((n) => {
      const k = tipoDaNota(n);
      const s = String(n.sale_id || "");
      const d = String(n.date).slice(0, 10);
      const txt = frase(n.text);
      if (txt) { const ex = exemplos[k] || (exemplos[k] = {}); const key = corta(txt, 90); ex[key] = (ex[key] || 0) + 1; }
      const o = tipos[k] || (tipos[k] = { registros: 0, sales: {} });
      o.registros += 1;
      if (d <= limite && s && !(s in o.sales)) o.sales[s] = d;
    });
    Object.keys(tipos).forEach((k) => {
      const o = tipos[k];
      let naFila = 0, pagou = 0;
      Object.keys(o.sales).forEach((s) => {
        const v0 = valorEm(s, o.sales[s]);
        if (v0 == null) return;
        naFila += 1;
        const v1 = valorFim[s];
        if (v1 == null || v1 < v0 * 0.9) pagou += 1;
      });
      o.titulos = Object.keys(o.sales).length;
      o.naFila = naFila; o.pagou = pagou; o.nao = naFila - pagou;
      const ex = exemplos[k] || {};
      o.frase = Object.keys(ex).sort((a, b) => ex[b] - ex[a])[0] || "";
    });
    const desconto = tipos.desconto || {};
    const negou = doPeriodo.filter((n) => tipoDaNota(n) === "desconto" && /NAO E POSSIVEL|NAO SERA POSSIVEL|NAO ERA POSSIVEL/.test(norm(n.text))).map((n) => frase(n.text));

    // Grupos da página 3
    const fc = {};
    (fila[ultimo] || []).forEach((e) => { const c = String(e.customerId || ""); if (c) fc[c] = (fc[c] || 0) + 1; });
    const promPorSale = {};
    notas.filter((n) => String(n.date).slice(0, 10) >= ini && n.promise_date && String(n.promise_date) < hoje && (!comBoleto(n) || n.promise_status === "Pendente" || n.promise_status === "Quebrado"))
      .forEach((n) => { const s = String(n.sale_id || ""); const p = promPorSale[s] || (promPorSale[s] = { n: 0, ult: "" }); p.n += 1; if (String(n.promise_date) > p.ult) p.ult = String(n.promise_date); });
    const ultNota = {};
    notas.forEach((n) => { if (n.origem === "relatorio-webro" || n.canal === "NEX") return; ultNota[String(n.sale_id || "")] = n; });
    const grupos = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
    hojeLista.forEach((e) => {
      const s = String(e.saleId);
      const dias = Number(e.maxDaysDelay) || 0;
      const lpd = e.lastPayDays == null || e.lastPayDays === "" ? null : Number(e.lastPayDays);
      const brk = !!(e.isInternalBrokenAgreement || e.hasOverdueAgreement);
      const pr = promPorSale[s];
      const multi = (fc[String(e.customerId || "")] || 0) >= 2;
      const op = norm(e.assignedOperator);
      let g;
      if (terceirizadas.indexOf(op) >= 0) g = 6;
      else if (dias > 60 || (Number(e.billCount) || 0) >= 3 || brk) g = 1;
      else if (pr) g = 2;
      else if (lpd != null && lpd < dias - 5) g = 3;
      else if (multi) g = 4;
      else if (!comContato.has(s)) g = 5;
      else g = terceirizadas.length ? 0 : 6;
      if (!g) return;
      const un = ultNota[s];
      let ob;
      if (g === 3 && lpd != null && lpd <= 2) ob = "Pagou há " + lpd + " dia" + (lpd === 1 ? "" : "s") + ". A parcela mais antiga ficou";
      else if (pr) ob = (pr.n > 1 ? pr.n + " promessas vencidas (última " + br(pr.ult) + ")" : "Prometeu " + br(pr.ult) + " e não pagou");
      else if (!un) ob = "Nunca teve registro";
      else ob = "Último registro em " + br(String(un.date).slice(0, 10)) + (frase(un.text) ? ": " + corta(frase(un.text), 60) : "");
      if (g === 4) ob = (fc[String(e.customerId || "")] || 0) + " títulos na Fila. " + ob;
      if (brk) ob = "Acordo quebrado. " + ob;
      grupos[g].push({ nome: nomeBonito(e.customerName || ""), sid: s, un: e.unitName || "", dias, v: Number(e.overdueValue) || 0, ob });
    });
    Object.keys(grupos).forEach((g) => grupos[g].sort((a, b) => b.v - a.v));

    return {
      primeiro, ultimo, terceirizadas, res, c0, c1,
      registros: doPeriodo.length, ativos: ativos.length, recept: recept.length, ligAtivas,
      semanas, semanaTop, promVenc: promVenc.length, promBaixa, reunioes,
      carteiraHoje: hojeLista.length, contatoN, tipos, negou, grupos,
    };
  }

  // ---------------------------------------------------------------------------------------------
  // Página 2: os comportamentos que mais pesam, com o que fazer
  function cartoes(r) {
    const c = [];
    const T = (k) => r.tipos[k] || { titulos: 0, naFila: 0, pagou: 0, nao: 0, registros: 0, frase: "" };
    const b = T("boleto");
    if (b.naFila >= 8 && b.nao / b.naFila >= 0.4) c.push({ peso: b.nao, big: deDez(b.nao, b.naFila), titulo: "O boleto sai e ninguém volta no cliente",
      dado: b.titulos + " clientes receberam boleto. De " + b.naFila + " que estavam na Fila, <b>" + b.nao + " não pagaram</b>.",
      quote: (b.frase || "Cliente solicitou o boleto") + " · " + b.registros + " vezes",
      faca: "ao mandar o boleto, pergunte \"qual dia você paga?\" e registre a data como promessa. No dia seguinte, confira. Se não pagou, ligue." });
    const m = T("mensagem");
    if (m.registros >= 15 && m.naFila && m.nao / m.naFila >= 0.4) c.push({ peso: m.nao, big: deDez(m.nao, m.naFila), titulo: "A mensagem padrão não traz o cliente de volta",
      dado: pct(m.registros, r.registros) + "% dos seus registros são mensagem enviada. De " + m.naFila + " clientes que receberam, <b>" + m.nao + " não pagaram</b>.",
      quote: (m.frase || "Mensagem de cobrança enviada") + " · " + m.registros + " vezes",
      faca: "na mensagem, cite a parcela, o valor e uma data limite. Registre o que o cliente respondeu. Sem resposta em 2 dias, ligue." });
    if (r.promVenc >= 10 && pct(r.promBaixa, r.promVenc) < 50) c.push({ peso: r.promVenc - r.promBaixa, big: pct(r.promBaixa, r.promVenc) + "%", titulo: "O boleto vence e ninguém confere",
      dado: r.promVenc + " boletos gerados pelo Integra venceram " + noP(r) + " e só " + r.promBaixa + " foram marcados como pagos ou não pagos. Sem marcar, você não sabe em quem voltar.",
      quote: "Boleto do Integra \"Pendente\" depois do vencimento",
      faca: "toda manhã, abra os boletos que venceram ontem. Pagou: marque pago. Não pagou: marque não pago e ligue no mesmo dia." });
    const a = T("aguardando");
    if (a.naFila >= 8) c.push({ peso: a.nao, big: umEm(a.nao, a.naFila), titulo: "Você informa as parcelas e fica esperando",
      dado: "Em " + a.titulos + " atendimentos a conversa terminou com \"aguardando retorno\". " + a.nao + " desses clientes não pagaram.",
      quote: a.frase || "Informei as parcelas em atraso, aguardando retorno",
      faca: "não deixe a conversa com o cliente. Termine com uma proposta: \"posso te mandar o boleto para sexta?\"." });
    const d = T("desconto");
    if (d.titulos >= 3) c.push({ peso: d.nao + 5, big: String(d.titulos), titulo: "Quem pede desconto ou reparcelamento quer pagar",
      dado: d.titulos + " clientes pediram tirar juros, reparcelar ou carência. " + d.nao + " deles não pagaram.",
      quote: corta(r.negou[0] || d.frase || "Solicitou um reparcelamento", 90),
      faca: "em vez de negar, peça a liberação de acordo no Integra no mesmo dia." });
    const s = T("semSucesso");
    if (s.naFila >= 4 || r.ligAtivas < meta(r, 30)) c.push({ peso: Math.max(s.nao, meta(r, 30) - r.ligAtivas), big: s.naFila >= 4 ? s.nao + " de " + s.naFila : String(r.ligAtivas), titulo: s.naFila >= 4 ? "A ligação sem sucesso vira só mensagem" : "Quase não há ligação",
      dado: "Foram " + r.ligAtivas + " ligações ativas " + noP(r) + "." + (s.naFila >= 4 ? " Dos " + s.naFila + " clientes com ligação sem sucesso, " + s.nao + " não pagaram." : " Atraso acima de 30 dias pede ligação."),
      quote: s.frase || "Tentei ligar e não atendeu",
      faca: "varie o horário (8h, 12h, depois das 18h) e tente os dois números. Não atendeu? Mande no WhatsApp na hora: \"acabei de te ligar\"." });
    const sem = r.semanaTop ? r.semanas[r.semanaTop] : 0;
    if (r.ativos >= 10 && sem / r.ativos >= 0.5) c.push({ peso: r.ativos - sem + 10, big: sem + " de " + r.ativos, titulo: "A cobrança ativa vem em mutirão e depois para",
      dado: "Quase todo o ativo foi numa só semana (a de " + br(r.semanaTop) + "). Nas outras, o cliente não foi procurado.",
      quote: "Contatos ativos concentrados numa semana",
      faca: "15 contatos ativos por dia, todo dia, começando pelos grupos 1 e 2 da próxima página." });
    const di = T("distrato");
    if (di.titulos >= 5) c.push({ peso: di.titulos, big: String(di.titulos), titulo: "Quem pede distrato recebe o cálculo direto",
      dado: di.titulos + " clientes falaram em distrato. Antes do cálculo, vale oferecer outra saída.",
      quote: di.frase || "Cliente solicitou o distrato",
      faca: "antes de mandar o cálculo, ofereça uma renegociação (mais parcelas ou entrada menor) pela liberação de acordo do Integra." });
    const j = T("juridico");
    if (j.titulos >= 3) c.push({ peso: j.titulos, big: String(j.titulos), titulo: "Cliente que procura vai para o jurídico e esfria",
      dado: j.titulos + " clientes do jurídico ou da Colenci procuraram você. Só receberam o contato de lá.",
      quote: j.frase || "Avisei que está no jurídico",
      faca: "avise o jurídico na mesma hora, com o nome e o telefone do cliente, e registre. Cliente que procura é cliente quente." });
    if (r.terceirizadas.length && r.reunioes < meta(r, 4)) c.push({ peso: 20, big: String(r.reunioes), titulo: r.reunioes === 1 ? "Só uma reunião com a terceirizada " + noP(r) : "Poucas reuniões com a terceirizada",
      dado: "Foram " + r.reunioes + " reuniões registradas em " + ((r.nDias) || DIAS) + " dias. Os títulos da terceirizada também são seus.",
      quote: "Reunião semanal com a terceirizada",
      faca: "faça a reunião toda semana, com a lista 6 da próxima página. Comece cobrando o retorno das promessas da semana anterior." });
    return c.sort((x, y) => y.peso - x.peso).slice(0, 6);
  }

  // ---------------------------------------------------------------------------------------------
  // HTML
  const CSS = `@page{size:A4;margin:0}
:root{--op:#1b8253;--ink:#191919;--ink2:#5f6661}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font-family:Segoe UI,Arial,sans-serif;color:var(--ink);font-size:12.5px;line-height:1.4;background:#ddd}
.barra{position:sticky;top:0;z-index:5;display:flex;justify-content:center;gap:10px;padding:10px;background:#105436}
.barra button{border:none;border-radius:8px;padding:8px 16px;font-weight:700;cursor:pointer;background:#fff;color:#105436}
.page{width:210mm;height:297mm;padding:11mm 12mm 9mm;background:#fff;margin:10px auto;overflow:hidden;break-after:page;display:flex;flex-direction:column;gap:12px}
.page>*{flex:none}.page:last-child{break-after:auto}
@media print{body{background:#fff}.page{margin:0}.barra{display:none}}
.top{display:flex;justify-content:space-between;align-items:center;background:var(--op);color:#fff;border-radius:10px;padding:12px 16px}
.top h1{margin:0;font-size:22px}.top .sub{font-size:12px;opacity:.95}.top .per{font-size:12px;text-align:right;line-height:1.3}.top .per b{font-size:15px}
h2{margin:4px 0 -4px;font-size:15px;color:#333}
.nums{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.num{border-radius:10px;background:#f6f7f6;padding:12px 14px}.num .v{font-size:30px;font-weight:800;line-height:1.05}
.num .t{font-size:13px;font-weight:700;margin:3px 0 6px}.num .x{font-size:12px;color:#333}
.num .bar{height:10px;border-radius:5px;background:#e3e6e4;margin:8px 0 4px;overflow:hidden;display:flex;gap:2px}.num .bar i{display:block;height:100%}
.num .bl{display:flex;justify-content:space-between;gap:6px;font-size:10.5px;color:var(--ink2)}
.placar{border:1px solid #e5e8e6;border-radius:10px;overflow:hidden}
.linha{display:grid;grid-template-columns:34px 1.4fr 1fr 1.6fr;align-items:center;gap:10px;padding:13px 14px;border-bottom:1px solid #eef0ef}.linha:last-child{border-bottom:none}
.linha .st{width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:14px}
.linha .q{font-weight:700;font-size:13px}.linha .q small{display:block;font-weight:400;color:var(--ink2);font-size:11px}
.linha .val{font-size:20px;font-weight:800}.linha .val small{font-size:11px;font-weight:400;color:var(--ink2)}.linha .meta{font-size:11.5px;color:#333}
.mini{height:8px;border-radius:4px;background:#eceeed;overflow:hidden;margin-top:4px}.mini i{display:block;height:100%}
.verm .st{background:#b42318}.verm .val{color:#b42318}.verm .mini i{background:#b42318}
.amar .st{background:#d97706}.amar .val{color:#b45309}.amar .mini i{background:#d97706}
.verd .st{background:#1b8253}.verd .val{color:#106b3d}.verd .mini i{background:#1b8253}
.ce{display:grid;grid-template-columns:1fr 1fr;gap:10px}.ce .col{border-radius:10px;padding:14px 16px}.ce .c{background:#eef8f1}.ce .e{background:#fdf0ef}.ce h3{margin:0 0 6px;font-size:14px}
.it{display:flex;gap:8px;align-items:flex-start;margin:9px 0;font-size:12.5px}
.it i{flex:none;width:19px;height:19px;border-radius:50%;color:#fff;font-style:normal;font-weight:800;font-size:12px;display:flex;align-items:center;justify-content:center;margin-top:1px}
.c .it i{background:#1b8253}.e .it i{background:#b42318}
.frase{border-radius:10px;background:#f4f6f5;border-left:5px solid var(--op);padding:11px 14px;font-size:13.5px}
.intro{font-size:12.5px;color:#333}
.foot{margin-top:auto !important;font-size:9.5px;color:var(--ink2);border-top:1px solid #e5e8e6;padding-top:5px}
.ins{display:grid;grid-template-columns:1fr 1fr;gap:9px}
.card{border:1px solid #e5e8e6;border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:6px}
.card .hd{display:flex;align-items:baseline;gap:9px}.card .big{font-size:22px;font-weight:800;color:#b42318;white-space:nowrap}
.card h3{margin:0;font-size:13.5px;line-height:1.25}.card .dado{font-size:12.2px;color:#333}
.card .quote{font-size:11px;color:#444;background:#f4f5f4;border-left:3px solid #b9bfbb;border-radius:4px;padding:3px 8px;font-style:italic}
.card .faca{font-size:12.3px;background:#eef8f1;border-radius:6px;padding:5px 8px;color:#123d27}.card .faca b{color:#106b3d}
.rot{border-radius:10px;background:#f4f6f5;border-left:5px solid var(--op);padding:10px 14px}.rot h3{margin:0 0 5px;font-size:14px}
.rot ol{margin:0;padding-left:18px;font-size:12.8px}.rot li{margin:4px 0}
.gp{display:inline-flex;align-items:center;justify-content:center;width:17px;height:17px;border-radius:50%;color:#fff;font-size:10.5px;font-weight:800;vertical-align:1px}
.lista{display:flex;flex-direction:column;gap:6px}
.grp h3{margin:0 0 2px;font-size:12.5px;display:flex;align-items:center;gap:7px}.grp h3 small{font-weight:400;color:var(--ink2);font-size:11px}
.grp table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:10.6px}
.grp th{background:#f1f3f2;color:#333;text-align:left;font-weight:700;padding:1px 6px}
.grp td{padding:1.5px 6px;border-bottom:1px solid #eef0ef;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.grp .r{text-align:right;font-variant-numeric:tabular-nums}.grp td.ob{color:#444}
.ptiles{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}
.pt{display:flex;gap:9px;align-items:center;border-radius:10px;background:#f6f7f6;border-top:4px solid var(--c);padding:10px 10px}
.pt .pi{color:var(--c)}.pt.zero{border-top-color:#1b8253}.pt.zero .pi{color:#1b8253}.pt.zero .pn{color:#1b8253}
.pt .pn{font-size:24px;font-weight:800;line-height:1;color:var(--c)}.pt .pl{font-size:10.5px;line-height:1.2;color:#333;margin-top:2px}
.pi{display:inline-flex;align-items:center;justify-content:center;flex:none}
.plista{display:flex;flex-direction:column;gap:9px}
.ps{border:1px solid #e5e8e6;border-left:4px solid var(--c);border-radius:8px;padding:7px 10px}
.ps h3{margin:0;font-size:12.8px;display:flex;align-items:center;gap:7px;color:#191919}.ps h3 .pi{color:var(--c)}.ps h3 small{font-weight:400;color:var(--ink2);font-size:10.5px}
.ps .como{font-size:10.8px;color:#444;margin:2px 0 4px}
.ps table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:10.4px}
.ps th{background:#f1f3f2;color:#333;text-align:left;font-weight:700;padding:1px 6px}
.ps td{padding:1.5px 6px;border-bottom:1px solid #eef0ef;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ps .r{text-align:right;font-variant-numeric:tabular-nums}.ps tr.gr td{color:#a51d1d}.ps tr.gr td:first-child{font-weight:700}
.vazio{color:#5f6661;font-style:italic;padding:3px 6px}`;

  const CORES_GRUPO = { 1: "#b42318", 2: "#d97706", 3: "#9f1239", 4: "#1d5fb3", 5: "#4b5563", 6: "#6d4bb8" };

  function linhaPlacar(cls, simb, q, sub, val, unid, barra, meta) {
    return `<div class="linha ${cls}"><div class="st">${simb}</div><div class="q">${q}<small>${sub}</small></div><div><div class="val">${val} <small>${unid}</small></div><div class="mini"><i style="width:${Math.max(2, Math.min(100, barra))}%"></i></div></div><div class="meta">${meta}</div></div>`;
  }

  // Ícones (SVG em linha: o PDF do servidor não tem fonte de emoji).
  const SVG = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const ICO = {
    docs: SVG('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 18c1.5-2 3-2 4 0s2.5 2 4 0"/>'),
    cnd: SVG('<path d="M3 21h18"/><path d="M5 21V10l7-5 7 5v11"/><path d="M9 21v-6h6v6"/>'),
    suspender: SVG('<circle cx="12" cy="12" r="10"/><path d="M10 15V9"/><path d="M14 15V9"/>'),
    promessas: SVG('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/><path d="m10 14 4 4M14 14l-4 4"/>'),
    gestor: SVG('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v4M12 14h.01"/>'),
    ok: SVG('<path d="M20 6 9 17l-5-5"/>'),
  };
  const SECOES_PEND = [
    { k: "docs", cor: "#6d4bb8", titulo: "Documentos sem assinatura", como: "Cobre a assinatura do cliente; o que passou de 7 dias trava o distrato e a cessão." },
    { k: "cnd", cor: "#b42318", titulo: "CND do distrato / CPD sem regularizar", como: "Pesquise na prefeitura, regularize a CPD e anexe a CND no pop-up “Providenciar a CND”." },
    { k: "suspender", cor: "#d97706", titulo: "Contratos para suspender", como: "0% pago e cláusula suspensiva vencida: suspenda o contrato pela Fila de cobrança." },
    { k: "promessas", cor: "#1d5fb3", titulo: "Boletos do Integra vencidos sem baixa", como: "Marque pago ou não pago; quem não pagou recebe ligação no mesmo dia." },
    { k: "gestor", cor: "#9f1239", titulo: "Pedidos do gestor sem resposta", como: "Responda o follow-up do gestor com o que foi feito e a próxima data." },
  ];

  function paginaPendencias(nomeOp, pend, hoje) {
    const LIM = pend.total > 30 ? 5 : 7;
    const tiles = SECOES_PEND.map((s) => {
      const n = (pend[s.k] || []).length;
      return `<div class="pt${n ? "" : " zero"}" style="--c:${s.cor}"><div class="pi">${n ? ICO[s.k] : ICO.ok}</div><div><div class="pn">${n}</div><div class="pl">${esc(s.titulo)}</div></div></div>`;
    }).join("");
    const secoes = SECOES_PEND.filter((s) => (pend[s.k] || []).length).map((s) => {
      const l = pend[s.k];
      const linhas = l.slice(0, LIM).map((x) => `<tr${x.grave ? ' class="gr"' : ""}><td>${esc(x.nome)}</td><td>${esc(x.sid)}${x.un ? " · " + esc(x.un) : ""}</td><td>${esc(x.det)}</td><td class="r">${x.desde ? br(x.desde) : ""}</td><td class="r">${x.dias != null ? x.dias + " d" : ""}</td></tr>`).join("");
      return `<div class="ps" style="--c:${s.cor}"><h3><span class="pi">${ICO[s.k]}</span>${esc(s.titulo)} <small>${l.length} ${l.length === 1 ? "item" : "itens"}${l.length > LIM ? " · os " + LIM + " mais antigos abaixo" : ""}</small></h3>
   <div class="como">${esc(s.como)}</div>
   <table><colgroup><col style="width:24%"><col style="width:20%"><col><col style="width:9%"><col style="width:7%"></colgroup>
   <tr><th>Cliente</th><th>Título · unid.</th><th>O que falta</th><th class="r">Desde</th><th class="r">Dias</th></tr>${linhas}</table></div>`;
    }).join("");
    return `<section class="page">
 <div class="top"><div><h1>O que ficou pendente · ${esc(nomeOp)}</h1><div class="sub">Tudo o que está em aberto com você hoje. Resolva os itens em vermelho primeiro.</div></div><div class="per">Posição de<br><b>${br(hoje)}/${String(hoje).slice(0, 4)}</b></div></div>
 <div class="ptiles">${tiles}</div>
 ${pend.total ? `<div class="plista">${secoes}</div>` : `<div class="frase"><b>Nenhuma pendência em aberto.</b> Documentos, CND, suspensões, promessas e pedidos do gestor estão em dia.</div>`}
 <div class="foot">Linhas em vermelho: documento parado há mais de 7 dias, CND com prazo vencido, suspensão 15 dias além da cláusula, boleto vencido com o cliente ainda em atraso e pedido do gestor.${pend.erros && pend.erros.length ? " Não foi possível ler: " + esc(pend.erros.join(", ")) + "." : ""}</div>
</section>`;
  }

  function montarHtml(nomeOp, r, pend, o) {
    o = o || {};
    const periodo = br(r.primeiro) + " a " + br(r.ultimo) + "/" + String(r.ultimo).slice(0, 4);
    const pacote = r.terceirizadas.length ? "Sua carteira + a da terceirizada" : "Sua carteira de cobrança";
    const res = r.res;
    const pAcao = pct(res.comAcao, res.pago);
    const varCart = r.c0.v ? Math.round(((r.c1.v - r.c0.v) / r.c0.v) * 100) : 0;
    const d6190 = r.c1.f[2] - r.c0.f[2];
    const d3160 = r.c1.f[1] - r.c0.f[1];
    const pAtivo = pct(r.ativos, r.registros);
    const pProm = pct(r.promBaixa, r.promVenc);
    const pCont = pct(r.contatoN, r.carteiraHoje);
    const conv = umEm(res.trabPagou, res.trab);
    const sem = r.semanaTop ? r.semanas[r.semanaTop] : 0;

    const status = (bom, ok) => (bom ? ["verd", "✓"] : ok ? ["amar", "!"] : ["verm", "✗"]);
    const sAt = status(pAtivo >= 45, pAtivo >= 30);
    const sPr = status(pProm >= 60, pProm >= 35);
    const sCo = status(pCont >= 75, pCont >= 55);
    const sLi = status(r.ligAtivas >= meta(r, 60), r.ligAtivas >= meta(r, 30));
    const sRe = status(r.recept > 0, false);
    const tiposT = r.tipos;
    const msgPadrao = (tiposT.mensagem && tiposT.mensagem.registros) || 0;

    const bons = [];
    const mudar = [];
    if (sRe[0] === "verd") bons.push("Você atende quem procura: " + r.recept + " atendimentos " + noP(r) + ".");
    if (sAt[0] === "verd") bons.push("Você procura o cliente: " + pAtivo + "% dos registros foram ativos.");
    if (sCo[0] === "verd") bons.push("Você fala com " + Math.round(pCont / 10) + " de cada 10 títulos da carteira.");
    if (d3160 < 0) bons.push("O atraso de 31 a 60 dias caiu " + noP(r) + " (" + r.c0.fn[1] + " → " + r.c1.fn[1] + " títulos).");
    if (sem >= 20 && r.ativos && sem / r.ativos >= 0.5) bons.push("Na semana de " + br(r.semanaTop) + " você fez " + sem + " contatos ativos: dá para repetir.");
    if (pct(res.comAcao, res.pago) >= 50) bons.push("Mais da metade do que saiu pago teve ação sua.");
    if (sPr[0] !== "verd") mudar.push("Conferir o boleto do Integra no dia seguinte ao vencimento.");
    if (sAt[0] !== "verd") mudar.push("Procurar o cliente todo dia, não só esperar ele chamar.");
    if (msgPadrao >= 30) mudar.push("Trocar a mensagem padrão por uma conversa com valor e data.");
    if (sLi[0] !== "verd") mudar.push("Ligar para quem passou de 30 dias de atraso.");
    if (sCo[0] !== "verd") mudar.push("Falar com os títulos que ficaram o mês sem contato.");
    const umaFrase = sAt[0] === "verd"
      ? "você procura muita gente, mas o pagamento só vem quando a conversa termina com uma data e você volta nela."
      : "você conversa com muita gente, mas o cliente só paga quando é cobrado de novo.";

    const p1 = `<section class="page">
 <div class="top"><div><h1>Seu resultado · ${esc(nomeOp)}</h1><div class="sub">${pacote}</div></div><div class="per">${r.nDias && r.nDias !== DIAS ? "Desde o último diagnóstico · " + r.nDias + " dias" : "Últimos 30 dias"}<br><b>${periodo}</b></div></div>
 <div class="nums">
  <div class="num"><div class="v">${mil(res.pago)}</div><div class="t">saíram pagos da carteira</div>
   <div class="bar"><i style="width:${Math.max(2, pAcao)}%;background:var(--op)"></i><i style="flex:1;background:#c4c9c6"></i></div>
   <div class="bl"><span><b>${mil(res.comAcao)}</b> com ação ${r.terceirizadas.length ? "da equipe" : "sua"}</span><span>${mil(res.pago - res.comAcao)} o cliente pagou sozinho</span></div>
   ${res.ate5Acao > res.comAcao * 0.4 && res.ate5AcaoN ? `<div class="x" style="margin-top:6px;font-size:11px">Inclui ${mil(res.ate5Acao)} de ${res.ate5AcaoN} títulos que estavam com até 5 dias de atraso.</div>` : ""}</div>
  <div class="num"><div class="v">${conv}</div><div class="t">clientes que você atendeu pagaram</div>
   <div class="x">Dos ${res.trab} clientes com quem você falou, ${res.trabPagou} pagaram. Conversar não basta: feche com uma data e volte no cliente.</div></div>
  <div class="num"><div class="v">${mil(r.c1.v)}</div><div class="t">em atraso hoje · <span style="color:${varCart > 0 ? "#b42318" : "#106b3d"}">${varCart > 0 ? "▲" : "▼"} ${Math.abs(varCart)}%</span></div>
   <div class="x">${d6190 > 0 ? "O atraso de <b>61 a 90 dias</b> cresceu " + mil(d6190) + ". São os clientes que vão para o jurídico se nada for feito." : "O atraso de 61 a 90 dias não cresceu " + noP(r) + "."}${varCart > 10 ? " Inclui títulos que entraram na carteira." : ""}</div></div>
 </div>
 <h2>Como você está</h2>
 <div class="placar">
  ${linhaPlacar(sAt[0], sAt[1], "Você procura o cliente?", "contatos que você iniciou", pAtivo + "%", "dos registros", pAtivo, sAt[0] === "verd" ? "Bom: " + r.ativos + " contatos ativos " + noP(r) + "." + (msgPadrao >= 30 ? " Mas " + msgPadrao + " foram mensagem padrão." : "") : "O ideal é pelo menos metade. Foram " + r.ativos + " contatos ativos " + noP(r) + ".")}
  ${linhaPlacar(sPr[0], sPr[1], "Você confere o boleto?", "boletos vencidos com baixa", pProm + "%", "baixados", pProm, r.promVenc + " boletos do Integra venceram e só " + r.promBaixa + " foram marcados como pagos ou não pagos.")}
  ${linhaPlacar(sCo[0], sCo[1], "Você fala com todos?", "títulos com contato " + noP(r), pCont + "%", "da carteira", pCont, (r.carteiraHoje - r.contatoN) + " títulos ficaram " + (r.nDias || DIAS) + " dias sem nenhum contato.")}
  ${linhaPlacar(sLi[0], sLi[1], "Você liga?", "ligações ativas " + noP(r), r.ligAtivas, noP(r), pct(r.ligAtivas, meta(r, 120)), sLi[0] === "verd" ? "Bom: a ligação faz parte da rotina." : "Quase tudo foi por WhatsApp. Atraso acima de 30 dias pede ligação.")}
  ${linhaPlacar(sRe[0], sRe[1], "Você atende quem procura?", "atendimentos receptivos", r.recept, "atendimentos", 90, "Bom: o cliente que chama é atendido.")}
 </div>
 <div class="ce">
  <div class="col c"><h3 style="color:#106b3d">O que está bom</h3>${bons.slice(0, 3).map((t) => `<div class="it"><i>✓</i><div>${esc(t)}</div></div>`).join("") || '<div class="it">Ainda nada se destacou no período.</div>'}</div>
  <div class="col e"><h3 style="color:#a51d1d">O que precisa mudar</h3>${mudar.slice(0, 3).map((t) => `<div class="it"><i>✗</i><div>${esc(t)}</div></div>`).join("") || '<div class="it">Nada crítico no período.</div>'}</div>
 </div>
 <div class="frase"><b>Em uma frase:</b> ${umaFrase} Na próxima página está por onde começar.</div>
 <div class="foot">Carteira = ${r.terceirizadas.length ? "seus títulos + os da terceirizada (" + esc(r.terceirizadas.map(nomeBonito).join(", ")) + ")" : "seus títulos"}. "Ação" = você registrou contato no título${r.terceirizadas.length ? ", ou o título estava com a terceirizada" : ""}. Período de ${periodo}, sem a empresa ${EMPRESAS_FORA.join(", ")}.</div>
</section>`;

    const cs = cartoes(r);
    const p2 = `<section class="page">
 <div class="top"><div><h1>O que fazer · ${esc(nomeOp)}</h1><div class="sub">O que os seus registros mostram e como agir</div></div><div class="per">Registros de<br><b>${periodo}</b></div></div>
 <div class="intro">Lemos todos os seus registros do mês e cruzamos com quem pagou. ${cs.length ? "Estes comportamentos se repetem:" : "Nenhum comportamento se destacou."}</div>
 <div class="ins">${cs.map((c) => `<div class="card"><div class="hd"><div class="big">${esc(c.big)}</div><h3>${esc(c.titulo)}</h3></div>
   <div class="dado">${c.dado}</div><div class="quote">"${esc(c.quote)}"</div><div class="faca"><b>Faça assim:</b> ${esc(c.faca)}</div></div>`).join("")}</div>
 <div class="rot"><h3>Sua rotina a partir de agora</h3><ol>
  <li><b>Primeira hora do dia:</b> retornos de hoje e boletos do Integra que venceram ontem. Marque o boleto e ligue para quem não pagou.</li>
  <li><b>Todo dia, 15 contatos ativos</b>, nesta ordem: <span class="gp" style="background:${CORES_GRUPO[1]}">1</span> negociar, <span class="gp" style="background:${CORES_GRUPO[2]}">2</span> promessa vencida, <span class="gp" style="background:${CORES_GRUPO[5]}">5</span> sem contato.</li>
  <li><b>Uma conversa só</b> para quem <span class="gp" style="background:${CORES_GRUPO[3]}">3</span> pulou parcela ou tem <span class="gp" style="background:${CORES_GRUPO[4]}">4</span> mais de um contrato: mande tudo o que está em aberto junto.</li>
  <li>${r.terceirizadas.length ? `<b>Uma vez por semana:</b> reunião com a terceirizada <span class="gp" style="background:${CORES_GRUPO[6]}">6</span>, registrada no Integra.` : `<b>Pediu desconto ou reparcelamento?</b> Peça a liberação de acordo no mesmo dia.`}</li>
 </ol></div>
 <div class="foot">${r.tipos.transferiu && r.tipos.transferiu.registros ? r.tipos.transferiu.registros + " atendimentos foram só transferência para outra pessoa e não entram na conta de cobrança. " : ""}"Pagou" = o título saiu da Fila ou o atraso caiu mais de 10% até ${br(r.ultimo)}.</div>
</section>`;

    const NOMES = {
      1: "Negociar: mais de 60 dias, 3+ parcelas ou acordo quebrado",
      2: "Prometeu e não pagou",
      3: "Pulou uma parcela: pagou a nova, a antiga ficou",
      4: "Mais de um contrato: uma conversa só",
      5: "Ninguém procurou " + noP(r) + ": dar um reforço",
      6: r.terceirizadas.length ? "Com a terceirizada: levar para a reunião" : "Os demais: troque a mensagem padrão por ligação",
    };
    const tabela = (g) => {
      const l = r.grupos[g];
      const tot = l.reduce((s, x) => s + x.v, 0);
      const linhas = l.slice(0, 6).map((x) => `<tr><td>${esc(x.nome)}</td><td>${esc(x.sid)} · ${esc(x.un)}</td><td class="r">${x.dias} d</td><td class="r">${reais(x.v)}</td><td class="ob">${esc(x.ob)}</td></tr>`).join("");
      return `<div class="grp"><h3><span class="gp" style="background:${CORES_GRUPO[g]}">${g}</span>${NOMES[g]} <small>${l.length} títulos · ${mil(tot)}</small></h3>
   ${l.length ? `<table><colgroup><col style="width:25%"><col style="width:15%"><col style="width:7%"><col style="width:10%"><col></colgroup>
   <tr><th>Cliente</th><th>Título · unid.</th><th class="r">Atraso</th><th class="r">Valor</th><th>O que os registros dizem</th></tr>${linhas}</table>` : '<div class="vazio">Nenhum título neste grupo.</div>'}</div>`;
    };
    const p3 = `<section class="page">
 <div class="top"><div><h1>Clientes para olhar · ${esc(nomeOp)}</h1><div class="sub">Os maiores valores de cada grupo · a lista completa está na Fila de cobrança</div></div><div class="per">Carteira de<br><b>${br(r.ultimo)}/${String(r.ultimo).slice(0, 4)}</b></div></div>
 <div class="lista">${[1, 2, 3, 4, 5, 6].map(tabela).join("")}</div>
 <div class="foot">Cada título aparece em um grupo só, o primeiro que se aplica, na ordem de 1 a ${r.terceirizadas.length ? 5 : 6}.</div>
</section>`;

    const p4 = p3;
    const pp = pend ? paginaPendencias(nomeOp, pend, o.hoje || r.ultimo) : "";
    return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Diagnóstico de cobrança · ${esc(nomeOp)}</title><style>${CSS}</style></head><body>
${o.paraPdf ? "" : '<div class="barra"><button onclick="window.print()">Imprimir / salvar PDF</button><button onclick="window.close()">Fechar</button></div>'}
${p1}${p2}${pp}${p4}</body></html>`;
  }

  // ---------------------------------------------------------------------------------------------
  // Entrada
  function telaEspera(win, msg) {
    try {
      win.document.open();
      win.document.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Diagnóstico de cobrança</title></head>
<body style="font-family:Segoe UI,Arial,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;color:#105436">
<div id="m" style="font-size:16px;font-weight:600">${esc(msg)}</div></body></html>`);
      win.document.close();
    } catch (e) {}
  }
  function passo(win, msg) {
    try { const el = win.document.getElementById("m"); if (el) el.textContent = msg; } catch (e) {}
  }

  const nomeCurto = (user) => nomeBonito(String((user && user.name) || "").split(" ")[0] + " " + String((user && user.name) || "").split(" ").slice(-1)[0]);

  /** Monta o diagnóstico de uma operadora. user: { name, sienge_user, email }.
      o: { env (padrão: window), aoPasso(msg), hoje ("aaaa-mm-dd"), paraPdf (sem a barra de botões) }.
      Devolve { nomeOp, r, pend, html, resumo }. */
  async function gerar(user, o) {
    o = o || {};
    const env = o.env || envNavegador();
    const passo = typeof o.aoPasso === "function" ? o.aoPasso : () => {};
    const nomeOp = nomeCurto(user);
    if (!env.DadosCobranca) throw new Error("Os dados da cobrança ainda não carregaram.");
    if (env.DadosCobranca.pronto) await env.DadosCobranca.pronto;
    const hoje = o.hoje || iso(new Date());
    // o.ini: início do período (do último diagnóstico). Sem ele, últimos 30 dias (e-mail de segunda).
    const iniPedido = /^\d{4}-\d{2}-\d{2}$/.test(String(o.ini || "")) && o.ini <= hoje ? o.ini : "";
    const ini = iniPedido && iniPedido < hoje ? iniPedido : mais(hoje, -(DIAS - 1));
    const nDias = diasEntre(ini, hoje) + 1;
    const dias = [];
    for (let d = ini; d <= hoje; d = mais(d, 1)) dias.push(d);
    dias.unshift(mais(ini, -1));

    const fila = await lerFila(env, dias, passo);
    if (!Object.keys(fila).length) throw new Error("Nenhuma Fila salva no período de " + br(ini) + " a " + br(hoje) + ".");

    // Nome da operadora na Fila (ex.: "MICHELLE VIEIRA") a partir do usuário do Sienge.
    const chaves = [user && user.sienge_user, user && user.name].filter(Boolean).map(norm);
    const opsFila = new Set();
    Object.keys(fila).forEach((d) => fila[d].forEach((e) => opsFila.add(norm(e.assignedOperator))));
    const opPrincipal = Array.from(opsFila).find((op) => chaves.indexOf(op) >= 0)
      || Array.from(opsFila).find((op) => { const p = op.split(" "); return p.length > 1 && chaves.some((c) => c.indexOf(p[0]) === 0 && c.split(" ").indexOf(p[p.length - 1]) >= 0); });
    if (!opPrincipal) throw new Error("Não achei a carteira de " + nomeOp + " na Fila.");
    const opsPacote = [opPrincipal].concat(PACOTE_TERCEIRIZADA[opPrincipal] || []);

    const nomeCadastro = norm(user && user.name);
    const partes = opPrincipal.split(" ");
    const autorOk = (a) => {
      const n = norm(a);
      if (!n) return false;
      if (nomeCadastro && n === nomeCadastro) return true;
      const p = n.split(" ");
      return p[0] === partes[0] && p.indexOf(partes[partes.length - 1]) >= 0;
    };

    passo("Lendo os registros de cobrança…");
    const notas = await lerNotas(env, mais(ini, -40));
    const distratos = await lerDistratos(env, mais(ini, -15));
    passo("Cruzando registros com quem pagou…");
    const r = calcular({ opsPacote, opPrincipal, autorOk, fila, notas, distratos, hoje, ini });
    r.nDias = nDias;
    r.ini = ini;
    passo("Levantando o que ficou pendente…");
    const pend = await lerPendencias(env, { user, opsPacote, fila, notas, autorOk, hoje, ini });
    const html = montarHtml(nomeOp, r, pend, { paraPdf: !!o.paraPdf, hoje });
    return { nomeOp, r, pend, html, ini, fim: hoje, nDias, resumo: resumo(nomeOp, r, pend) };
  }

  /** Destaques do e-mail de segunda: placar, resultado e pendências (texto curto, um ícone por linha). */
  function resumo(nomeOp, r, pend) {
    const res = r.res;
    const pAtivo = pct(r.ativos, r.registros);
    const pProm = pct(r.promBaixa, r.promVenc);
    const pCont = pct(r.contatoN, r.carteiraHoje);
    const tom = (bom, ok) => (bom ? "bom" : ok ? "atencao" : "ruim");
    const placar = [
      { ico: "📞", tom: tom(pAtivo >= 45, pAtivo >= 30), titulo: "Você procura o cliente?", valor: pAtivo + "%", texto: r.ativos + " contatos ativos " + noP(r) },
      { ico: "🤝", tom: tom(pProm >= 60, pProm >= 35), titulo: "Você confere o boleto?", valor: pProm + "%", texto: r.promBaixa + " de " + r.promVenc + " boletos vencidos com baixa" },
      { ico: "👥", tom: tom(pCont >= 75, pCont >= 55), titulo: "Você fala com todos?", valor: pCont + "%", texto: (r.carteiraHoje - r.contatoN) + " títulos " + (r.nDias || DIAS) + " dias sem contato" },
      { ico: "☎️", tom: tom(r.ligAtivas >= meta(r, 60), r.ligAtivas >= meta(r, 30)), titulo: "Você liga?", valor: String(r.ligAtivas), texto: "ligações ativas " + noP(r) },
    ];
    const numeros = [
      { ico: "💰", valor: mil(res.pago), texto: "saíram pagos da carteira (" + mil(res.comAcao) + " com ação sua)" },
      { ico: "🎯", valor: umEm(res.trabPagou, res.trab), texto: "clientes que você atendeu pagaram" },
      { ico: "📈", valor: mil(r.c1.v), texto: "em atraso hoje" },
    ];
    const pendencias = [
      { ico: "✍️", n: pend.docs.length, texto: "documentos aguardando assinatura", graves: pend.docs.filter((x) => x.grave).length, grave: "há mais de 7 dias" },
      { ico: "🏛️", n: pend.cnd.length, texto: "lotes distratados sem CND (CPD sem regularizar)", graves: pend.cnd.length, grave: "prazo vencido" },
      { ico: "⏸️", n: pend.suspender.length, texto: "contratos 0% pago para suspender", graves: pend.suspender.filter((x) => x.grave).length, grave: "há mais de 15 dias do prazo" },
      { ico: "📅", n: pend.promessas.length, texto: "boletos do Integra vencidos sem baixa", graves: pend.promessas.filter((x) => x.grave).length, grave: "com o cliente ainda em atraso" },
      { ico: "💬", n: pend.gestor.length, texto: "pedidos do gestor sem resposta", graves: pend.gestor.length, grave: "aguardando você" },
    ];
    const acoes = [];
    const nCnd = pend.cnd.length;
    const nSus = pend.suspender.length;
    if (nCnd) acoes.push((nCnd === 1 ? "Providencie a CND em atraso" : "Providencie as " + nCnd + " CND em atraso") + ": pesquise na prefeitura e anexe o PDF no pop-up.");
    if (nSus) acoes.push((nSus === 1 ? "Suspenda o contrato 0% pago" : "Suspenda os " + nSus + " contratos 0% pago") + " com a cláusula vencida.");
    if (pend.docs.filter((x) => x.grave).length) acoes.push("Cobre a assinatura dos documentos parados há mais de 7 dias.");
    if (pend.promessas.length) acoes.push("Marque os boletos do Integra vencidos como pagos ou não pagos e ligue para quem não pagou.");
    if (pend.gestor.length) acoes.push("Responda os pedidos de atualização do gestor.");
    if (pProm < 60) acoes.push("Confira o boleto do Integra no dia seguinte ao vencimento.");
    if (pAtivo < 45) acoes.push("Faça 15 contatos ativos por dia, começando pelos maiores valores.");
    return { nomeOp, periodo: br(r.primeiro) + " a " + br(r.ultimo) + "/" + String(r.ultimo).slice(0, 4), placar, numeros, pendencias, totalPendencias: pend.total, acoes: acoes.slice(0, 5) };
  }

  /** user: operadora (objeto do cadastro, com name e sienge_user). win: janela já aberta no clique (evita bloqueio de pop-up). */
  async function abrir(user, win, opts) {
    opts = opts || {};
    win = win || window.open("", "_blank");
    if (!win) { alert("O navegador bloqueou a janela do diagnóstico. Libere pop-ups para o Integra e tente de novo."); return; }
    telaEspera(win, "Montando o diagnóstico de " + nomeCurto(user) + "…");
    try {
      const g = await gerar(user, { aoPasso: (m) => passo(win, m), ini: opts.ini });
      win.document.open();
      win.document.write(g.html);
      win.document.close();
      return g;
    } catch (err) {
      console.error("[Diagnóstico]", err);
      telaEspera(win, "Não foi possível montar o diagnóstico: " + ((err && err.message) || err));
    }
  }

  const API = { abrir, gerar, resumo, _calcular: calcular, _montarHtml: montarHtml, _lerPendencias: lerPendencias };
  if (typeof module === "object" && module.exports) module.exports = API;
  if (typeof window !== "undefined") window.DiagnosticoOperador = API;
})();
