/**
 * 14/12/2026: fim da renegociação (etapas 7 a 9 da barra de etapas).
 *  - estado {titulo}: proposta, TCD na Clicksign, TCD salvo no Sienge, reparcelamento e boleto (só datas e números);
 *  - concluir {titulo, confirmoTeste}: com o TCD assinado por todos, salva o PDF assinado na unidade (se faltar),
 *    lança o reparcelamento no Sienge (POST /remade-installments), gera o boleto da 1ª parcela do acordo depois do
 *    sinal e manda ao e-mail do cliente pela caixa recebimentos@. Chamar de novo continua de onde parou.
 * Regra de 09/12: o lançamento sai só com o OK do operador (este botão). Título de teste (sinalSimulado) exige
 * confirmoTeste. Credenciais do Sienge e do Graph só nas variáveis da Vercel.
 */
const { tabela } = require("../../lib/dados-servidor");
const { supabaseAdmin } = require("../../lib/supabase-admin");
const { todayIsoSP } = require("../../lib/br-calendar");

const Remade = require("../../lib/reneg-remade-core");
const CAIXA_RECEBIMENTOS = "recebimentos@mouraleite.com.br";
const ESPERA_BOLETO_MS = 4000;
const so = (v) => String(v == null ? "" : v).replace(/\D/g, "");
const billDe = (v) => so(String(v || "").replace(/^B-/i, "").split("-")[0]);
const dataBr = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : String(iso || ""); };
const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const mascararEmail = (e) => String(e || "").replace(/^(.{2})[^@]*(@.).*?(\.[^.]+)$/, "$1***$2***$3");

function lerCorpo(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    const partes = [];
    let total = 0;
    req.on("data", (c) => { total += c.length; if (total > 64 * 1024) { reject(new Error("Pedido grande demais.")); req.destroy(); return; } partes.push(c); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(partes).toString("utf8") || "{}")); } catch (e) { reject(new Error("JSON inválido.")); } });
    req.on("error", reject);
  });
}

function deps(o) {
  o = o || {};
  return {
    tab: o.tabela || tabela,
    bol: o.boleto || require("../../lib/boleto-cobranca"),
    acomp: o.acompanha || require("../../lib/clicksign-acompanha"),
    mail: o.mail || require("../../lib/graph-mail"),
    sb: o.sb || (() => supabaseAdmin()),
    hoje: o.hoje || todayIsoSP,
    esperar: o.esperar || ((ms) => new Promise((ok) => setTimeout(ok, ms)))
  };
}

/* Proposta do título: a concluída mais recente; sem ela, a mais recente de qualquer situação. */
async function propostaDoTitulo(D, titulo) {
  const lista = await D.tab("reneg_propostas").listar({ filtros: [["sale_id", "like", "%" + titulo + "%"]], limite: 50 });
  const doTit = (lista || []).filter((p) => billDe(p.saleId) === titulo);
  const ord = (p) => String(p.concluidaEm || p.createdAt || "");
  doTit.sort((a, b) => ord(b).localeCompare(ord(a)));
  return doTit.find((p) => p.status === "concluida") || doTit[0] || null;
}

/* TCD do título em relacionamento_docs_assinatura (tipo reneg), o mais recente com envelope. */
async function tcdDoTitulo(D, titulo) {
  const lista = await D.tab("relacionamento_docs_assinatura").listar({ filtros: [["tipo", "eq", "reneg"], ["titulo", "eq", titulo]], limite: 20 });
  const com = (lista || []).filter((r) => r && r.clicksign && r.clicksign.envelopeId);
  com.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  return com[0] || null;
}

const todosAssinaram = (cs) => { const p = cs && Array.isArray(cs.pessoas) ? cs.pessoas : []; return p.length > 0 && p.every((x) => x.situacao === "assinou"); };
const tcdFechado = (cs) => !!(cs && (cs.status === "closed" || cs.concluidoEm || todosAssinaram(cs)));

async function estado(D, titulo) {
  const p = await propostaDoTitulo(D, titulo);
  const doc = await tcdDoTitulo(D, titulo);
  const cs = (doc && doc.clicksign) || null;
  return {
    titulo,
    proposta: p ? {
      id: p.id, status: p.status, sinalPago: !!p.sinalPago, sinalSimulado: !!p.sinalSimulado,
      concluidaEm: p.concluidaEm || "", siengeRenegEm: p.siengeRenegEm || "", boletoEnviadoEm: p.boletoEnviadoEm || "",
      boletoVenc: p.boletoVenc || "", boletoEmail: p.boletoEmail || "", boletoPendente: p.boletoPendente || ""
    } : null,
    tcd: cs ? {
      envelopeId: cs.envelopeId, status: cs.status || "", enviadoEm: cs.enviadoEm || (doc && doc.createdAt) || "",
      concluidoEm: cs.concluidoEm || "", siengeSalvoEm: cs.siengeSalvoEm || "", siengeErro: cs.siengeErro || "",
      host: cs.host || "", teste: !!cs.teste,
      // Antes da primeira conferência na Clicksign, a lista vem dos assinantes do envio (todos aguardando).
      pessoas: (Array.isArray(cs.pessoas) && cs.pessoas.length ? cs.pessoas : (Array.isArray(cs.assinantes) ? cs.assinantes : [])).map((x) => ({ nome: x.nome || "", papel: x.papel || "", etapa: x.etapa, situacao: x.situacao || "", assinouEm: x.assinouEm || "", prazo: x.prazo || "", atrasado: !!x.atrasado }))
    } : null
  };
}

/* Parcelas do título no Sienge (paginado). */
async function parcelasDoTitulo(D, billId) {
  const todas = [];
  for (let off = 0; off < 4000; off += 200) {
    const j = await D.bol.sienge("/accounts-receivable/receivable-bills/" + billId + "/installments?limit=200&offset=" + off);
    const rows = (j && (j.results || (Array.isArray(j) ? j : null))) || [];
    if (!rows.length) break;
    todas.push(...rows);
    if (rows.length < 200) break;
  }
  return todas;
}

const saldoDe = (i) => Number(i.balanceDue != null ? i.balanceDue : (i.balance != null ? i.balance : i.openValue)) || 0;
const vencDe = (i) => String(i.dueDate || i.installmentDueDate || "").slice(0, 10);
const idDe = (i) => Number(i.installmentId != null ? i.installmentId : i.id);

/* 14/12/2026: corpo no formato da documentação do Sienge (remade-installments v1): parcelas separadas por "/",
   datas do dia do lançamento, diferença a maior como juros e vencimentos que podem coincidir com as parcelas
   originais (o acordo corre junto com elas). */
function corpoSienge(corpo, hoje, opcoes) {
  opcoes = opcoes || {};
  const ids = String(corpo.installments || "").split(/[,/;\s]+/).map((x) => String(x).replace(/\D/g, "")).filter(Boolean);
  return Object.assign({}, corpo, {
    installments: ids.join("/"),
    remadeDate: hoje,
    calculationDate: hoje,
    operationType: corpo.operationType || "R",
    differenceType: corpo.differenceType || "J",
    // Os reparcelamentos já feitos no Sienge geram as parcelas como PM; "A1", "A2"… (faixas do acordo no Integra)
    // não existem lá. O sinal segue como SA (cadastrado); sinalPM troca também o sinal por PM.
    paymentConditions: (corpo.paymentConditions || []).map((c) => Object.assign({ matchMaturities: "S" }, c, {
      conditionTypeId: c.conditionTypeId === "SA" && !opcoes.sinalPM ? "SA" : "PM"
    }))
  });
}

/* 14/12/2026: corpo no formato da equipe (lib/reneg-remade-core.js): lê o contrato de venda (indexador, tipo de juros
   e taxa da condição PM, data do contrato) e a retroatividade do indexador no Sienge. Só leitura. */
async function corpoEquipe(D, corpo, p, conf, hoje) {
  const bill = Number(corpo.billReceivableId);
  const j = await D.bol.sienge("/sales-contracts?receivableBillId=" + bill + "&limit=10").catch(() => null);
  const lista = (j && (j.results || j.data)) || (Array.isArray(j) ? j : []);
  const ct = lista.find((c) => Number(c.receivableBillId) === bill) || lista[0] || null;
  if (!ct) throw new Error("Não achei o contrato de venda do título no Sienge para copiar o indexador e o juros.");
  const k = Remade.condicaoDoContrato(ct);
  let retro = 0;
  if (k.indexerId != null) {
    const ix = await D.bol.sienge("/indexers/" + encodeURIComponent(k.indexerId)).catch(() => null);
    let r = ix && ix.revenueRetroactivity;
    if (r == null) {
      const todos = await D.bol.sienge("/indexers?limit=200").catch(() => null);
      const achado = ((todos && todos.results) || []).find((x) => String(x.id) === String(k.indexerId));
      r = achado && achado.revenueRetroactivity;
    }
    retro = Number(r) || 0;
  }
  let numero = 1;
  try {
    const props = await D.tab("reneg_propostas").listar({ filtros: [["customer_id", "eq", String(p.customerId)]], limite: 100 });
    numero = (props || []).filter((x) => x && x.siengeRenegEm).length + 1;
  } catch (e) {}
  const qtd = String(corpo.installments || "").split(/[,/]/).filter(Boolean).length;
  // 24/12/2026: a modalidade (diluir, somar, deslocar) define A1/PM (regras do Israel).
  return Remade.montarRemade(corpo, k, retro, { hoje, numeroAcordo: numero, valorAtraso: conf && conf.soma, qtdParcelas: qtd, codigo: p.codigoAuth, modalidade: p.cenario });
}

/* Só leitura: o que o título tem no Sienge que possa travar o reparcelamento (sem dados pessoais). */
async function diagnosticoRemade(D, corpo) {
  const ids = new Set(String(corpo.installments || "").split(/[,/]/).map((x) => Number(String(x).replace(/\D/g, ""))).filter((n) => n > 0));
  const parcelas = await parcelasDoTitulo(D, corpo.billReceivableId);
  const sel = parcelas.filter((i) => ids.has(idDe(i)));
  const cont = (lista, f) => { const m = {}; lista.forEach((i) => { const k = String(f(i)); m[k] = (m[k] || 0) + 1; }); return Object.entries(m).map(([k, v]) => k + "×" + v).join(",") || "-"; };
  const tipo = (i) => i.conditionType || i.conditionTypeId || i.paymentConditionTypeId || i.paymentTerm || "?";
  const partes = [
    "condições no título: " + cont(parcelas, tipo),
    "condições das reparceladas: " + cont(sel, tipo),
    "com boleto gerado: " + sel.filter((i) => i.generatedBillet === true).length,
    "indexadores: " + cont(sel, (i) => i.indexerId != null ? i.indexerId : (i.indexer || "-")),
    "campos da parcela: " + Object.keys(parcelas[0] || {}).slice(0, 30).join("/")
  ];
  const bill = await D.bol.sienge("/accounts-receivable/receivable-bills/" + corpo.billReceivableId).catch(() => null);
  if (bill && typeof bill === "object") {
    const curtos = Object.entries(bill).filter(([k, v]) => (typeof v === "boolean" || typeof v === "number" || (typeof v === "string" && v.length <= 12)) && !/name|nome|cpf|cnpj|document|email|phone|address/i.test(k))
      .slice(0, 40).map(([k, v]) => k + "=" + v).join(" ");
    partes.push("título: " + curtos);
    // Reparcelamentos já feitos na empresa: quais condições o Sienge gerou neles (só códigos e quantidades).
    const rem = await D.bol.sienge("/remade-installments?companyId=" + encodeURIComponent(bill.companyId || "") + "&limit=20").catch(() => null);
    const lista = ((rem && rem.results) || []).filter((x) => x && x.receivableBillId && x.receivableBillId !== corpo.billReceivableId).slice(0, 3);
    for (const x of lista) {
      const ger = new Set(String(x.generatedInstallmentsDescription || "").split(/[,\s]+/).map((n) => Number(n)).filter((n) => n > 0));
      const ps = await parcelasDoTitulo(D, x.receivableBillId).catch(() => []);
      const geradas = ps.filter((i) => ger.has(idDe(i)) || ger.has(Number(i.installmentNumber)));
      partes.push("reparcelamento do título " + x.receivableBillId + " em " + x.remadeDate + " gerou: " + cont(geradas, tipo));
    }
    if (!lista.length) partes.push("nenhum reparcelamento anterior encontrado na empresa " + (bill.companyId || ""));
  }
  return partes.join(" | ");
}

/* Confere as parcelas do reparcelamento no título: existem, estão em aberto e quanto somam hoje. */
async function conferirParcelasRemade(D, corpo) {
  const ids = String(corpo.installments || "").split(",").map((x) => Number(String(x).replace(/\D/g, ""))).filter((n) => n > 0);
  const parcelas = await parcelasDoTitulo(D, corpo.billReceivableId);
  const porId = new Map(parcelas.map((i) => [idDe(i), i]));
  const faltam = ids.filter((n) => !porId.has(n));
  const leSaldo = parcelas.some((i) => saldoDe(i) > 0.009); // sem o campo de saldo, não conclui que estão pagas
  const pagas = leSaldo ? ids.filter((n) => porId.has(n) && !(saldoDe(porId.get(n)) > 0.009)) : [];
  const soma = ids.reduce((s, n) => s + (porId.has(n) ? saldoDe(porId.get(n)) : 0), 0);
  const total = (corpo.paymentConditions || []).reduce((s, c) => s + (Number(c.totalValue) || 0), 0);
  const resumo = ids.length + " parcelas no acordo; saldo delas no Sienge " + brl(soma) + "; total das condições " + brl(total)
    + (faltam.length ? "; não existem no título: " + faltam.slice(0, 10).join(",") : "")
    + (pagas.length ? "; já sem saldo: " + pagas.slice(0, 10).join(",") : "");
  let bloqueio = "";
  // Só bloqueia quando os ids casam com o título (se nenhum casar, o campo é outro: não conclui nada).
  if (parcelas.length && faltam.length < ids.length && (faltam.length || pagas.length)) bloqueio = "O acordo inclui parcelas que não estão mais em aberto no Sienge (" + (faltam.concat(pagas)).slice(0, 10).join(", ") + "). Gere o acordo de novo com as parcelas atuais.";
  return { resumo, bloqueio, soma, total };
}

/* 1ª parcela do acordo depois do sinal: a aberta com vencimento igual ao firstPayment da condição A1; sem ela, a 1ª
   aberta a partir de hoje. */
function parcelaDoAcordo(parcelas, corpo, hoje) {
  const conds = (corpo && Array.isArray(corpo.paymentConditions)) ? corpo.paymentConditions : [];
  const a1 = conds.find((c) => c && c.conditionTypeId === "A1") || conds.find((c) => c && c.conditionTypeId !== "SA");
  const alvo = a1 && String(a1.firstPayment || "").slice(0, 10);
  const abertas = parcelas.filter((i) => saldoDe(i) > 0.009 && vencDe(i)).sort((a, b) => vencDe(a).localeCompare(vencDe(b)));
  return (alvo && abertas.find((i) => vencDe(i) === alvo)) || abertas.find((i) => vencDe(i) >= hoje) || null;
}

function htmlEmail(nome, venc, valor, linha) {
  return '<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">'
    + '<div style="background:#2b5d49;color:#fff;padding:18px 22px;font-size:18px;font-weight:bold">Moura Leite Loteamentos</div>'
    + '<div style="padding:22px;color:#1f2937;font-size:15px;line-height:1.5">'
    + "<p>Olá" + (nome ? ", " + nome.split(" ")[0] : "") + "!</p>"
    + "<p>Sua renegociação foi concluída. Segue em anexo o boleto da <b>1ª parcela do acordo</b>, com vencimento em <b>" + dataBr(venc) + "</b>, no valor de <b>" + brl(valor) + "</b>.</p>"
    + (linha ? '<p style="background:#f1f5f3;border-radius:8px;padding:10px 12px;font-family:monospace;font-size:13px;word-break:break-all">' + linha + "</p>" : "")
    + "<p>Qualquer dúvida, fale com a nossa central: 4020-2109.</p></div></div>";
}

async function concluir(D, titulo, corpoReq, email, nomeUsuario) {
  const hoje = D.hoje();
  const p = await propostaDoTitulo(D, titulo);
  if (!p) return { ok: false, etapa: 1, motivo: "Não há proposta de renegociação deste título." };
  if (p.status !== "concluida") return { ok: false, etapa: 4, motivo: "O termo de confissão (TCD) ainda não foi gerado." };
  let doc = await tcdDoTitulo(D, titulo);
  if (!doc) return { ok: false, etapa: 5, motivo: "O TCD ainda não foi enviado para a Clicksign." };
  let cs = doc.clicksign;
  if (!tcdFechado(cs)) {
    try { await D.acomp.atualizar(doc); } catch (e) {}
    doc = await tcdDoTitulo(D, titulo);
    cs = doc && doc.clicksign;
    if (!tcdFechado(cs)) return { ok: false, etapa: 6, motivo: "O TCD ainda não foi assinado por todos na Clicksign." };
  }
  const tabDocs = D.tab("relacionamento_docs_assinatura");
  if (!cs.siengeSalvoEm) {
    try {
      await D.acomp.salvarAssinadoSienge(doc, cs);
      cs = Object.assign({}, cs, { siengeSalvoEm: new Date().toISOString(), siengeErro: "" });
      await tabDocs.gravar(doc.id, { clicksign: cs }, { merge: true });
    } catch (e) {
      return { ok: false, etapa: 7, motivo: "Não consegui salvar o TCD assinado na unidade do Sienge: " + ((e && e.message) || e) };
    }
  }
  const tabProp = D.tab("reneg_propostas");
  const propId = p.id;
  if (!p.siengeRenegEm) {
    if (p.sinalSimulado && corpoReq.confirmoTeste !== true) {
      return { ok: false, etapa: 8, http: 409, teste: true, motivo: "Título de TESTE: confirme que é para lançar de verdade no Sienge e enviar o boleto ao e-mail do cliente." };
    }
    if (!p.codigoAuth) return { ok: false, etapa: 8, motivo: "A proposta não tem o código do acordo autenticado." };
    const tabAuth = D.tab("documentos_autenticados");
    const prova = await tabAuth.obter(p.codigoAuth);
    if (!prova || prova.tipo !== "acordo" || !prova.reparcelamento) return { ok: false, etapa: 8, motivo: "Acordo autenticado sem o reparcelamento." };
    if (prova.substituido) return { ok: false, etapa: 8, motivo: "Este acordo foi substituído por outro." };
    if (!prova.reparcelamentoEnviado) {
      const corpo = prova.reparcelamento;
      if (!(Number(corpo.billReceivableId) > 0) || !corpo.installments || !(corpo.paymentConditions || []).length) {
        return { ok: false, etapa: 8, motivo: "O acordo não tem parcelas suficientes para o reparcelamento." };
      }
      // 14/12/2026: antes de lançar, confere as parcelas do acordo no Sienge; o 500 do Sienge vem sem motivo.
      const conf = await conferirParcelasRemade(D, corpo).catch(() => null);
      if (conf && conf.bloqueio) return { ok: false, etapa: 8, motivo: conf.bloqueio };
      let env = null;
      try {
        env = await corpoEquipe(D, corpo, p, conf, hoje);
        if (!env.paymentConditions.length) return { ok: false, etapa: 8, motivo: "O acordo não tem parcelas depois do sinal para reparcelar." };
        // 24/12/2026: sem vencimento na mesma data de outra parcela em aberto do título (intermediárias depois).
        const abertas = (await parcelasDoTitulo(D, env.billReceivableId).catch(() => [])).filter((i) => saldoDe(i) > 0.005).map((i) => ({ id: idDe(i), vencimento: vencDe(i) }));
        const choque = Remade.vencimentosColidem(env.paymentConditions, abertas, String(env.installments || "").split("/"));
        if (choque.length) return { ok: false, etapa: 8, motivo: "Vencimento em " + choque.map((d) => d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(0, 4)).join(", ") + " coincide com outra parcela do título. Mude o dia do acordo." };
        await D.bol.sienge("/remade-installments", { method: "POST", body: Remade.paraEnvio(env) });
      } catch (e) {
        const diag = await diagnosticoRemade(D, corpo).catch((x) => "diagnóstico falhou: " + ((x && x.message) || x));
        try { console.log("[reneg-final] remade diagnostico", JSON.stringify({ titulo, diag })); } catch (x) {}
        if (conf) conf.resumo = (conf.resumo || "") + " · " + diag;
        try { console.log("[reneg-final] remade recusado", JSON.stringify({ titulo, status: e && e.status, conf: conf && conf.resumo, enviado: env ? Object.assign({}, Remade.paraEnvio(env), { installments: undefined, remadeDescription: undefined }) : null, conds: (corpo.paymentConditions || []).map((c) => [c.conditionTypeId, c.installmentsNumber, c.firstPayment, c.totalValue]) })); } catch (x) {}
        return { ok: false, etapa: 8, motivo: "O Sienge recusou o reparcelamento: " + ((e && e.message) || e) + (conf && conf.resumo ? " · Conferência: " + conf.resumo : "") };
      }
      await tabAuth.gravar(p.codigoAuth, { reparcelamentoEnviado: true, reparcelamentoEnviadoEm: new Date().toISOString() }, { merge: true });
    }
    p.siengeRenegEm = new Date().toISOString();
    p.siengeRenegPor = email;
    await tabProp.gravar(propId, { siengeRenegEm: p.siengeRenegEm, siengeRenegPor: email }, { merge: true });
    p._reparcelamento = prova.reparcelamento;
  }
  if (!p.boletoEnviadoEm) {
    let corpo = p._reparcelamento;
    if (!corpo && p.codigoAuth) { const pv = await D.tab("documentos_autenticados").obter(p.codigoAuth); corpo = pv && pv.reparcelamento; }
    const parcelas = await parcelasDoTitulo(D, titulo);
    const parc = parcelaDoAcordo(parcelas, corpo || p.reparcelamento, hoje);
    if (!parc) return { ok: false, etapa: 9, motivo: "Não achei a 1ª parcela do acordo em aberto no Sienge." };
    const instId = idDe(parc);
    let sv = await D.bol.segundaVia(titulo, instId).catch(() => null);
    if (!(sv && sv.url)) {
      const bill = await D.bol.sienge("/accounts-receivable/receivable-bills/" + titulo).catch(() => null);
      const cc = String((bill && (bill.costCenterId || (bill.costCentersId && bill.costCentersId[0]))) || doc.centroId || "");
      if (!cc) return { ok: false, etapa: 9, motivo: "Título sem centro de custo para gerar o boleto." };
      const { companyId, conta } = await D.bol.contaDoCentroCusto(cc);
      await D.bol.sienge("/prepayment-slip-register/", { method: "POST", body: {
        companyId: String(companyId), installments: [{ billId: String(titulo), installmentId: instId }], accountNumber: conta,
        newDueDate: vencDe(parc), groupBy: "CUSTOMER", matchDueDate: "ALL", percentPresentValue: 0, calculatePresentValue: false, correctAnnualInstallment: false
      } });
      for (let k = 0; k < 5 && !(sv && sv.url); k++) { await D.esperar(ESPERA_BOLETO_MS); sv = await D.bol.segundaVia(titulo, instId).catch(() => null); }
      if (!(sv && sv.url)) {
        await tabProp.gravar(propId, { boletoPendente: "Boleto gerado; o banco ainda não liberou. Clique de novo em alguns minutos." }, { merge: true });
        return { ok: false, etapa: 9, motivo: "Boleto gerado no Sienge; ele leva alguns minutos para ficar disponível. Clique de novo daqui a pouco." };
      }
    }
    const pdf = await D.bol.boletoPdf(titulo, instId);
    const cli = await D.bol.sienge("/customers/" + so(p.customerId)).catch(() => null);
    const emailCli = String((cli && (cli.email || (Array.isArray(cli.emails) && cli.emails[0]) || "")) || "").trim();
    const valor = saldoDe(parc);
    const base = { boletoParcela: instId, boletoVenc: vencDe(parc), boletoValor: valor };
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailCli)) {
      await tabProp.gravar(propId, Object.assign({}, base, { boletoPendente: "Cliente sem e-mail no cadastro do Sienge: baixe o boleto e envie por outro canal." }), { merge: true });
      return { ok: false, etapa: 9, semEmail: true, motivo: "O cliente não tem e-mail no cadastro do Sienge. O boleto foi gerado: baixe e envie por outro canal.", boletoUrl: sv.url };
    }
    await D.mail.sendMail({
      from: CAIXA_RECEBIMENTOS, to: emailCli,
      subject: "Renegociação concluída · boleto da 1ª parcela do acordo",
      html: htmlEmail(String((cli && cli.name) || p.customerName || ""), vencDe(parc), valor, pdf.linha),
      attachments: [{ name: "boleto-" + titulo + "-" + instId + ".pdf", contentType: "application/pdf", contentBytes: Buffer.from(pdf.buf).toString("base64") }]
    });
    p.boletoEnviadoEm = new Date().toISOString();
    await tabProp.gravar(propId, Object.assign({}, base, { boletoEnviadoEm: p.boletoEnviadoEm, boletoEmail: mascararEmail(emailCli), boletoPendente: "" }), { merge: true });
    try {
      const sb = D.sb();
      await sb.from("customer_notes").upsert({
        id: "reneg-final-" + so(p.customerId) + "-" + titulo + "-" + Date.now(), customer_id: String(p.customerId), date: p.boletoEnviadoEm,
        author: nomeUsuario || email, canal: "Renegociação concluída", iniciativa: "Ativo", reminder: "", promise_status: null,
        text: "RENEGOCIAÇÃO DO TÍTULO " + titulo + " LANÇADA NO SIENGE. BOLETO DA 1ª PARCELA DO ACORDO (" + dataBr(vencDe(parc)) + ", " + brl(valor) + ") ENVIADO A " + mascararEmail(emailCli).toUpperCase() + ".",
        sale_id: titulo, receivable_bill_id: titulo, pinned: false, origem: "reneg-final", updated_at: p.boletoEnviadoEm
      }, { onConflict: "id" });
    } catch (e) { console.warn("[reneg-final] ocorrência", e && e.message); }
  }
  return { ok: true, etapa: 10, siengeRenegEm: p.siengeRenegEm, boletoEnviadoEm: p.boletoEnviadoEm };
}

/* 14/12/2026: documentos de cada etapa (só os links do Integra; os PDFs de fora passam por acao=arquivo). */
async function documentos(D, titulo) {
  const p = await propostaDoTitulo(D, titulo);
  const doc = await tcdDoTitulo(D, titulo);
  const cs = (doc && doc.clicksign) || null;
  const viaRota = (qual) => "/api/reneg-final?acao=arquivo&titulo=" + titulo + "&qual=" + qual;
  const et = {};
  const add = (n, item) => { (et[n] = et[n] || []).push(item); };
  if (p) {
    add(1, { nome: "Proposta gravada", texto: "Sinal de " + brl(p.sinalValue) + " · " + (Number(p.instQty) || 0) + "× de " + brl(p.installmentValue) + (p.gravadaEm ? " · gravada em " + dataBr(p.gravadaEm) : "") });
    if (p.propostaPdf) add(2, { nome: "Proposta de acordo com QR Code (PDF)", url: p.propostaPdf });
    else add(2, { nome: "Proposta de acordo com QR Code", texto: "O PDF desta proposta não ficou guardado (gerada antes de 14/12/2026). As próximas ficam guardadas aqui." });
    if (p.sinalComprovante) add(3, { nome: "Comprovante do sinal (PDF)", url: p.sinalComprovante });
    add(3, { nome: "Sinal", texto: p.sinalPago ? (p.sinalSimulado ? "Confirmado manualmente (título de teste)" : "Pago") + (p.sinalPagoEm ? " em " + dataBr(p.sinalPagoEm) : "") : "Ainda não aparece como pago." });
  }
  if (doc && doc.pdfUrl) add(4, { nome: "Termo de confissão de dívida (PDF gerado)", url: doc.pdfUrl });
  if (cs && cs.envelopeId) {
    add(5, { nome: "TCD enviado à Clicksign (PDF original)", url: viaRota("original") });
    const pes = Array.isArray(cs.pessoas) ? cs.pessoas : [];
    add(6, { nome: "Assinaturas", texto: pes.filter((x) => x.situacao === "assinou").length + " de " + pes.length + " assinaram" });
    if (tcdFechado(cs)) add(6, { nome: "TCD assinado por todos (PDF da Clicksign)", url: viaRota("assinado") });
    if (cs.siengeSalvoEm) add(7, { nome: "TCD assinado na unidade do Sienge", texto: "Salvo em " + dataBr(cs.siengeSalvoEm) + (cs.siengeArquivo ? " · " + cs.siengeArquivo : "") + " (Sienge › Unidade " + (doc.unidade || "") + " › Anexos)", url: viaRota("assinado") });
  }
  if (p && p.codigoAuth) {
    const prova = await D.tab("documentos_autenticados").obter(p.codigoAuth).catch(() => null);
    const r = prova && prova.reparcelamento;
    if (r) add(8, { nome: "Reparcelamento" + (prova.reparcelamentoEnviado ? " lançado no Sienge" + (prova.reparcelamentoEnviadoEm ? " em " + dataBr(prova.reparcelamentoEnviadoEm) : "") : " (ainda não lançado)"),
      texto: String(r.installments || "").split(/[,/]/).filter(Boolean).length + " parcelas reparceladas · " + (r.paymentConditions || []).map((c) => (c.conditionTypeId === "SA" ? "sinal" : "condição " + c.conditionTypeId) + " " + c.installmentsNumber + "× a partir de " + dataBr(c.firstPayment) + " (total " + brl(c.totalValue) + ")").join(" · ") });
  }
  if (p && p.boletoParcela) add(9, { nome: "Boleto da 1ª parcela do acordo (PDF)", texto: "Vence " + dataBr(p.boletoVenc) + " · " + brl(p.boletoValor) + (p.boletoEnviadoEm ? " · enviado para " + (p.boletoEmail || "o cliente") : ""), url: viaRota("boleto") });
  return { titulo, etapas: et };
}

/* PDF de fora (Clicksign ou boleto do Sienge), entregue pelo servidor: o link da Clicksign não sai daqui. */
async function arquivo(D, titulo, qual, res) {
  let buf = null, nome = "documento.pdf";
  if (qual === "original" || qual === "assinado") {
    const doc = await tcdDoTitulo(D, titulo);
    const cs = doc && doc.clicksign;
    if (!cs || !cs.envelopeId) return res.status(404).json({ error: "Sem TCD na Clicksign." });
    const url = await require("./clicksign").linkDocumento(cs.envelopeId, cs.documentId, qual === "assinado" ? "signed" : "original");
    if (!url) return res.status(404).json({ error: qual === "assinado" ? "A Clicksign ainda não liberou o PDF assinado." : "PDF não encontrado na Clicksign." });
    const r = await fetch(url);
    if (!r.ok) return res.status(502).json({ error: "A Clicksign não entregou o arquivo (" + r.status + ")." });
    buf = Buffer.from(await r.arrayBuffer());
    nome = "TCD-" + titulo + (qual === "assinado" ? "-assinado" : "") + ".pdf";
  } else if (qual === "boleto") {
    const p = await propostaDoTitulo(D, titulo);
    if (!p || !p.boletoParcela) return res.status(404).json({ error: "O boleto ainda não foi gerado." });
    const b = await D.bol.boletoPdf(titulo, p.boletoParcela);
    buf = Buffer.from(b.buf);
    nome = "boleto-" + titulo + "-" + p.boletoParcela + ".pdf";
  } else return res.status(400).json({ error: "Arquivo inválido." });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", "inline; filename=\"" + nome + "\"");
  res.setHeader("Cache-Control", "private, no-store");
  return res.status(200).send(buf);
}

async function handler(req, res, o) {
  const email = String(req.integraEmail || "").toLowerCase();
  if (!email) return res.status(401).json({ error: "Faça login no Integra." });
  try {
    const D = deps(o);
    const b = req.method === "GET" ? (req.query || {}) : await lerCorpo(req);
    const titulo = billDe(b.titulo);
    if (!titulo) return res.status(400).json({ error: "Título não informado." });
    if ((b.acao || "estado") === "estado") return res.status(200).json(await estado(D, titulo));
    if (b.acao === "documentos") return res.status(200).json(await documentos(D, titulo));
    if (b.acao === "arquivo") return arquivo(D, titulo, String(b.qual || ""), res);
    // 22/12/2026: sinal por boleto (parcelas vencidas inteiras). Gera no Sienge o boleto agrupado e devolve o PDF.
    if (b.acao === "boleto-sinal") {
      const r = await D.bol.gerarBoletoParcelas({ billId: titulo, costCenterId: b.costCenterId, installmentIds: b.installmentIds, vencimento: b.vencimento, hojeIso: D.hoje() });
      console.log("[reneg-final]", JSON.stringify({ por: email, titulo, acao: "boleto-sinal", parcelas: (b.installmentIds || []).length, gerado: r.gerado }));
      return res.status(200).json({ ok: true, pdf: r.buf.toString("base64"), linha: r.linha, vencimento: r.vencimento, gerado: r.gerado });
    }
    if (b.acao === "concluir") {
      const r = await concluir(D, titulo, b, email, String(b.nomeUsuario || "").slice(0, 80));
      console.log("[reneg-final]", JSON.stringify({ por: email, titulo, ok: r.ok, etapa: r.etapa }));
      return res.status(r.http || 200).json(r);
    }
    return res.status(400).json({ error: "Ação inválida." });
  } catch (e) {
    console.error("[reneg-final]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

module.exports = handler;
module.exports._t = { concluir, estado, documentos, corpoSienge, corpoEquipe, parcelaDoAcordo, mascararEmail };
