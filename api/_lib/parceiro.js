/*
 * /api/parceiro: Integra no celular › Parceiros (10/12/2026).
 * Único caminho do parceiro (e-mail de fora da empresa, convidado no Entra ID) para dentro do Integra.
 * - Confere o login Microsoft (assinatura, aplicativo e tenant) com verificarTokenParceiro, SEM exigir @mouraleite.
 * - Parceiro: só entra se o e-mail estiver ativo em public.parceiros_acesso, e só vê as parcerias ligadas a ele.
 * - Interno (@mouraleite, ativo no Integra): ADMINISTRADOR ou perfil com permissão de Parceiros vê todas.
 * - Devolve só números somados (vendas, distratos, estoque, recebíveis, inadimplência). Nenhum nome, CPF ou
 *   contato de cliente. Sienge e banco são lidos aqui no servidor; o parceiro nunca recebe acesso a eles.
 * - POST acao=acesso (só ADMINISTRADOR interno): liga/desliga um e-mail de uma parceria, com registro na auditoria.
 * Fica fora do ROTAS_COM_LOGIN do gateway de propósito (lá só entra @mouraleite): a conferência é feita aqui.
 */
"use strict";

const { verificarTokenParceiro, cadastrosAtivos, acessoPermitidoNaFaseDeTeste } = require("../../lib/integra-auth");
const { supabaseAdmin } = require("../../lib/supabase-admin");
const core = require("../../lib/parceiro-core");
const REL = require("../../lib/parceiro-relatorios");
// 28/12/2026: parceria de demonstração (só dados fictícios), para o gerente de novos negócios mostrar o portal.
const DEMO = require("../../lib/parceiro-demo");

const SIENGE_BASE = "https://api.sienge.com.br/mouraleite/public/api/v1";
const CACHE_MS = 30 * 60 * 1000;
const cache = new Map();

function responder(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

function lerCorpo(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((ok) => {
    const partes = [];
    let tam = 0;
    req.on("data", (c) => { tam += c.length; if (tam < 20000) partes.push(c); });
    req.on("end", () => { try { ok(JSON.parse(Buffer.concat(partes).toString("utf8") || "{}")); } catch (e) { ok({}); } });
    req.on("error", () => ok({}));
  });
}

function parametros(req) {
  const u = new URL(String(req.url || ""), "http://x");
  return u.searchParams;
}

const normal = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || ""));

/** Quem é e o que pode ver: { tipo: "interno"|"parceiro", admin, parcerias: [ids] | "todas" } ou null. */
async function quemPode(login) {
  const db = supabaseAdmin();
  const email = String(login.email || "").toLowerCase().trim();
  if (login.interno) {
    if (!acessoPermitidoNaFaseDeTeste(email)) return null;
    const cad = await cadastrosAtivos(email);
    if (!Array.isArray(cad) || !cad.length) return null;
    const admin = cad.some((x) => /^ADMINISTRADOR( PRINCIPAL)?$/.test(normal(x.perfil)));
    if (admin) return { tipo: "interno", admin: true, parcerias: "todas" };
    const perfis = [...new Set(cad.map((x) => String(x.perfil || "").trim()).filter(Boolean))];
    if (!perfis.length) return null;
    const r = await db.from("perfis").select("permissoes").in("nome", perfis);
    if (r.error) throw r.error;
    const perms = Object.assign({}, ...(r.data || []).map((p) => {
      const o = {}; const pp = (p && p.permissoes) || {}; Object.keys(pp).forEach((k) => { if (pp[k] === true) o[k] = true; }); return o;
    }));
    const tem = (pref) => Object.keys(perms).some((k) => k.indexOf(pref) === 0);
    // 28/12/2026: quem tem só a permissão de demonstração vê só a parceria fictícia, mesmo que a tela de perfis
    // tenha ligado o módulo Parceiros junto (mod_parceiros). Parcerias reais pedem uma permissão real do portal.
    const real = tem("sub_parc_portal_") || perms.sub_fin_pc === true || tem("sub_fin_cp_prestacao_") || tem("sub_fin_cp_parametrizacao_parceiro_");
    if (tem("sub_parc_demo") && !real) return { tipo: "interno", admin: false, parcerias: DEMO.parcerias().map((x) => x.id) };
    return perms.mod_parceiros === true || tem("sub_parc_portal_") ? { tipo: "interno", admin: false, parcerias: "todas" } : null;
  }
  const r = await db.from("parceiros_acesso").select("parceria_id").eq("email", email).eq("ativo", true);
  if (r.error) throw r.error;
  const ids = [...new Set((r.data || []).map((x) => String(x.parceria_id)))];
  return ids.length ? { tipo: "parceiro", admin: false, parcerias: ids } : null;
}

async function lerParcerias(ids) {
  // 29/12/2026: duas parcerias fictícias (Jardim, um produto; Reserva, fase 1 e fase 2).
  const demos = DEMO.parcerias().filter((d) => !Array.isArray(ids) || ids.map(String).indexOf(d.id) >= 0);
  const reais = Array.isArray(ids) ? ids.map(String).filter((x) => !DEMO.ehDemo(x)) : null;
  const lista = reais && !reais.length ? [] : await lerParceriasBanco(reais);
  return lista.concat(demos);
}
async function lerParceriasBanco(ids) {
  let q = supabaseAdmin().from("parcerias").select("id, company_id, company_name, partner_name, kind, obra_code, obras, cost_centers, ordem, socios").order("ordem");
  if (Array.isArray(ids)) q = q.in("id", ids);
  const r = await q;
  if (r.error) throw r.error;
  return r.data || [];
}

async function siengeGet(caminho) {
  const auth = "Basic " + Buffer.from((process.env.SIENGE_API_USER || "") + ":" + (process.env.SIENGE_API_PASSWORD || "")).toString("base64");
  let ultimo;
  for (let i = 0; i < 4; i++) {
    const r = await fetch(SIENGE_BASE + caminho, { headers: { Authorization: auth, Accept: "application/json" } });
    if (r.ok) { const t = await r.text(); return t ? JSON.parse(t) : {}; }
    ultimo = new Error("Sienge " + r.status);
    if (!(r.status === 429 || r.status >= 500)) break;
    await new Promise((ok) => setTimeout(ok, 1500 * (i + 1)));
  }
  throw ultimo;
}

async function paginasSienge(base) {
  const out = [];
  for (let off = 0; off < 20000; off += 200) {
    const r = await siengeGet(base + "&limit=200&offset=" + off);
    const l = (r && r.results) || [];
    out.push(...l);
    if (l.length < 200) break;
  }
  return out;
}

async function lerLotes(ids) {
  if (DEMO.soDemo(ids)) return DEMO.lotes(hojeSP(), ids);
  const out = [];
  for (const id of ids) {
    for (let de = 0; de < 50000; de += 1000) {
      const r = await supabaseAdmin().from("estoque_comercial")
        .select("id, name, enterprise_id, enterprise_name, commercial_stock, area, rel_fin, quitado, kpi_vencidas, kpi_a_vencer, open_parcelas, receivable_bill_id, contract_number, contract_id, date, contract_value, received_amount")
        .eq("enterprise_id", id).order("id").range(de, de + 999);
      if (r.error) throw r.error;
      out.push(...(r.data || []));
      if (!r.data || r.data.length < 1000) break;
    }
  }
  return out;
}

/* 10/12/2026: vendas e distratos do ano. Antes vinham do Sienge filtrados por empreendimento (enterpriseId), e o
   Sienge respondia 502, o que derrubava o resumo inteiro. Agora: batimento do banco (comercial_batimento, uma linha
   por mês, gravado às 7h) filtrado aqui, mais o dia de hoje do Sienge. Sem batimento do ano, tenta o Sienge mês a mês;
   se o Sienge falhar, o resumo sai sem as vendas e com um aviso, em vez de erro. */
const empDoContrato = (c) => {
  const u = (c && (c.salesContractUnits || c.units) || [])[0] || {};
  return String((c && (c.enterpriseId || c.costCenterId)) || u.enterpriseId || u.costCenterId || "");
};
/* 13/12/2026: todos os contratos de venda gravados no batimento (desde 2023), para a data da venda e o plano de
   cada lote. Só os campos usados; nada do comprador sai daqui. */
async function lerContratosVenda(emps) {
  if (DEMO.soDemo(emps)) return DEMO.contratosVenda(hojeSP(), emps);
  const set = new Set(emps.map(String));
  const r = await supabaseAdmin().from("comercial_batimento").select("id, vendas").like("id", "____-__");
  if (r.error) throw r.error;
  const out = [];
  (r.data || []).forEach((l) => (l.vendas || []).forEach((c) => {
    if (c && set.has(empDoContrato(c))) out.push({ id: c.id, number: c.number, contractDate: c.contractDate, issueDate: c.issueDate, value: c.value, totalSellingValue: c.totalSellingValue, paymentConditions: c.paymentConditions, salesContractUnits: c.salesContractUnits });
  }));
  return out;
}

async function lerVendasDistratos(emps, hoje) {
  if (DEMO.soDemo(emps)) return DEMO.vendasDistratos(hoje, emps);
  const set = new Set(emps.map(String));
  const ano = Number(hoje.slice(0, 4));
  const vendas = [], distratos = [];
  const doEmp = (c) => set.has(empDoContrato(c));
  const marca = (c) => Object.assign({}, c, { enterpriseId: empDoContrato(c) });
  // 13/12/2026: últimos 12 meses (o gráfico do app mostra sempre 12 meses, inclusive do ano anterior).
  // 15/12/2026: 24 meses, para comparar com o mesmo período do ano passado (só o que já está no batimento).
  const ini12 = (() => { const d = new Date(hoje.slice(0, 7) + "-15T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() - 24); return d.toISOString().slice(0, 7); })();
  const r = await supabaseAdmin().from("comercial_batimento").select("id, vendas, distratos").like("id", "____-__").gte("id", ini12);
  const linhas = (r && !r.error && r.data) || [];
  const meses = new Set(linhas.map((l) => l.id));
  const mesHoje = hoje.slice(0, 7);
  linhas.forEach((l) => {
    (l.vendas || []).filter(doEmp).forEach((c) => { if (String(c.contractDate || c.issueDate || "").slice(0, 10) !== hoje) vendas.push(marca(c)); });
    (l.distratos || []).filter(doEmp).forEach((c) => { if (String(c.cancellationDate || "").slice(0, 10) !== hoje) distratos.push(marca(c)); });
  });
  // Meses do ano que faltam no banco (o mês atual sempre se completa com o dia de hoje abaixo).
  const faltam = [];
  for (let m = 1; m <= Number(hoje.slice(5, 7)); m++) {
    const id = ano + "-" + String(m).padStart(2, "0");
    if (!meses.has(id)) faltam.push(id);
  }
  let aviso = "";
  const periodo = async (ini, fim) => {
    const [a, c, q, d] = await Promise.all([
      paginasSienge(`/sales-contracts?situation=2&initialIssueDate=${ini}&finalIssueDate=${fim}`),
      paginasSienge(`/sales-contracts?situation=3&initialIssueDate=${ini}&finalIssueDate=${fim}`),
      paginasSienge(`/sales-contracts?situation=4&initialIssueDate=${ini}&finalIssueDate=${fim}`),
      paginasSienge(`/sales-contracts?situation=3&initialCancelDate=${ini}&finalCancelDate=${fim}`)
    ]);
    vendas.push(...a.concat(c, q).filter(doEmp).map(marca));
    distratos.push(...d.filter(doEmp).map(marca));
  };
  try {
    const passados = faltam.filter((id) => id !== mesHoje);
    // Muitos meses sem batimento (a rotina das 7h ainda não rodou): não segura o resumo esperando o Sienge.
    if (passados.length > 2) aviso = "As vendas dos meses anteriores ainda estão sendo preparadas. Volte em alguns minutos.";
    for (const id of passados.length > 2 ? [] : passados) {
      const [y, m] = id.split("-").map(Number);
      await periodo(id + "-01", id + "-" + String(new Date(y, m, 0).getDate()).padStart(2, "0"));
    }
    // Mês atual: do banco até ontem (se tiver) + hoje do Sienge; sem o mês no banco, o mês inteiro do Sienge.
    await periodo(meses.has(mesHoje) ? hoje : mesHoje + "-01", hoje);
  } catch (e) {
    console.warn("[parceiro] vendas do Sienge: " + (e && e.message));
    aviso = linhas.length ? "As vendas de hoje ainda não entraram (o Sienge não respondeu agora)." : "Não foi possível ler as vendas no Sienge agora. Os demais números estão atualizados.";
  }
  return { vendas, distratos, aviso };
}

/** Obras dos centros da parceria: acompanhamento (datas) + último RAO (avanço físico). Sem custos. */
async function lerObras(ids, hoje) {
  if (!ids.length) return [];
  if (DEMO.soDemo(ids)) {
    const o = DEMO.obraLinhas(hoje, ids);
    return core.resumoObras(o.acomps, o.raos, hoje).map((x) => Object.assign(x, { etapas: DEMO.etapas(x.id) }));
  }
  const sb = supabaseAdmin();
  const [a, r] = await Promise.all([
    sb.from("engenharia_acompanhamento").select("id, nome, infra, lazer, cliente, lo").in("id", ids),
    sb.from("engenharia_rao").select("obra_cc, obra_nome, ref_mes, dados").in("obra_cc", ids).order("ref_mes", { ascending: false })
  ]);
  if (a.error) throw new Error(a.error.message);
  if (r.error) throw new Error(r.error.message);
  const obras = core.resumoObras(a.data || [], r.data || [], hoje);
  const D = dadosCustoObra();
  obras.forEach((o) => { o.etapas = D && String(D.obra) === String(o.id) ? core.etapasObra(D) : []; });
  return obras;
}

/* 13/12/2026: orçamento por etapa do Sienge (js/engenharia/engenharia-custo-obra-dados.js, script do navegador que
   define window.CustoObraDados). Lido uma vez por instância; hoje só a 13900 tem. */
let custoObraCache;
function dadosCustoObra() {
  if (custoObraCache !== undefined) return custoObraCache;
  custoObraCache = null;
  try {
    const fs = require("fs"), path = require("path"), vm = require("vm");
    const src = fs.readFileSync(path.join(process.cwd(), "js", "engenharia", "engenharia-custo-obra-dados.js"), "utf8");
    const ctx = { window: {} };
    vm.runInNewContext(src, ctx, { timeout: 2000 });
    custoObraCache = ctx.window.CustoObraDados || null;
  } catch (e) { console.warn("[parceiro] etapas: " + (e && e.message)); }
  return custoObraCache;
}

async function montarResumo(parceria, hoje, filtro) {
  const centros = core.centrosDaParceria(parceria);
  const todosLotes = await lerLotes(centros.map((c) => c.id));
  // Empreendimentos = centros que têm lotes (os de "PARCERIA", "OBRAS", "MARKETING"... não têm).
  const todos = [...new Set(todosLotes.map((l) => String(l.enterprise_id)))];
  const nomesTodos = {};
  todosLotes.forEach((l) => { nomesTodos[String(l.enterprise_id)] = String(l.enterprise_name || l.enterprise_id).trim(); });
  /* 13/12/2026: filtro de empreendimentos escolhido pelo parceiro (só ids da própria parceria; o resto é ignorado). */
  const sel = core.filtrarEmps(todos, filtro);
  const emps = sel || todos;
  const lotes = sel ? todosLotes.filter((l) => sel.indexOf(String(l.enterprise_id)) >= 0) : todosLotes;
  const { vendas, distratos, aviso } = await lerVendasDistratos(emps, hoje);
  const nomes = {};
  lotes.forEach((l) => { nomes[String(l.enterprise_id)] = String(l.enterprise_name || l.enterprise_id).trim(); });
  const vd = core.vendasDistratos(vendas.map((x) => Object.assign(x, { enterpriseName: nomes[String(x.enterpriseId)] || x.enterpriseName })),
    distratos.map((x) => Object.assign(x, { enterpriseName: nomes[String(x.enterpriseId)] || x.enterpriseName })), hoje, core.areaPorContrato(lotes));
  let contratos = [];
  try { contratos = await lerContratosVenda(emps); } catch (e) { console.warn("[parceiro] contratos: " + (e && e.message)); }
  let obras = [];
  try { obras = await lerObras(centros.map((c) => c.id), hoje); } catch (e) { console.warn("[parceiro] obras: " + (e && e.message)); }
  if (sel) obras = obras.filter((o) => sel.some((id) => String(o.id) === id || String(o.id).slice(0, 3) === id.slice(0, 3)));
  // 29/12/2026: quantos lotes a obra atende (para o custo por lote).
  obras.forEach((o) => { const id = String(o.id); const n = todosLotes.filter((l) => String(l.enterprise_id) === id).length || todosLotes.filter((l) => String(l.enterprise_id).slice(0, 3) === id.slice(0, 3)).length; o.lotes = n || null; });
  let verbas = { mkt: null, comercial: null };
  const demo = DEMO.ehDemo(parceria.id);
  if (demo) verbas = core.verbasParceria(DEMO.verbaMkt(hoje, parceria.id), DEMO.verbaCom(hoje, parceria.id), emps);
  else try {
    const r = await supabaseAdmin().from("configuracoes").select("chave, valor").in("chave", ["marketing/budget_celular", "comercial/budget_celular"]);
    if (r.error) throw r.error;
    const doc = (k) => ((r.data || []).find((x) => x.chave === k) || {}).valor || null;
    verbas = core.verbasParceria(doc("marketing/budget_celular"), doc("comercial/budget_celular"), emps);
  } catch (e) { console.warn("[parceiro] verbas: " + (e && e.message)); }
  // 13/12/2026: carteira a vencer mês a mês da conferência do estoque com o Sienge (todas as parcelas reais).
  let carteira = {};
  if (demo) carteira = DEMO.carteira(hoje, emps);
  else try {
    const r = await supabaseAdmin().from("estoque_comercial_controle").select("dados").eq("id", "_conferencia_geral").maybeSingle();
    if (r.error) throw r.error;
    const set = new Set(emps.map(String));
    ((r.data && r.data.dados && r.data.dados.ccs) || []).forEach((c) => {
      if (c && set.has(String(c.ccId)) && c.carteiraMes) carteira[String(c.ccId)] = { meses: c.carteiraMes, titulos: c.carteiraTit || null, em: c.carteiraEm || null };
    });
  } catch (e) { console.warn("[parceiro] carteira: " + (e && e.message)); }
  const posicao = lotes.reduce((m, l) => (l.date && String(l.date) > m ? String(l.date) : m), "");
  const estoque = core.resumoEstoque(lotes, hoje, contratos.concat(vendas));
  vd.indicadores = core.indicadores(vd, estoque.total);
  return {
    parceria: { id: parceria.id, nome: core.nomeParceria(parceria), empresa: parceria.company_name || "" },
    empreendimentos: todos.map((id) => ({ id, nome: nomesTodos[id] })),
    filtro: sel || [],
    vendas: vd,
    avisoVendas: aviso || "",
    estoque,
    recebiveis: core.recebiveis(lotes, hoje, carteira),
    inadimplencia: core.inadimplencia(lotes, hoje),
    obras: core.obrasComConcluidas(obras, emps.filter((id) => lotes.some((l) => String(l.enterprise_id) === id && core.codigoEstoque(l) === "V")).map((id) => ({ id, nome: nomes[id] }))),
    verbas,
    posicaoEm: posicao.slice(0, 10),
    geradoEm: new Date().toISOString()
  };
}

async function registrarAuditoria(por, detalhe) {
  try {
    const agora = new Date().toISOString();
    await supabaseAdmin().from("auditoria_logs").insert({
      id: "parc_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8), timestamp: agora, user_email: por,
      action: "parceiros_acesso", module: "parceiros", status: "ok",
      summary: (detalhe.ativo ? "Liberou " : "Desligou ") + detalhe.email + " na parceria " + detalhe.parceria,
      details: detalhe, extra: {}, criado_em: agora, atualizado_em: agora
    });
  } catch (e) {}
}

/* 13/12/2026: o que cada parceria vê no portal (configuracoes "parceiros/visibilidade" = { <parceriaId>: [ids ocultos] }).
   Só o administrador muda. Para quem entra como parceiro, os blocos ocultos de verba, perfil e obra nem saem do servidor. */
const TOPICOS_OCULTAVEIS = ["vendas", "perfil", "estoque", "receb", "anos", "carteira", "inad", "vmkt", "vcom", "obras", "rel", "docs", "dfc"];
const CHAVE_VIS = "parceiros/visibilidade";
const CHAVE_ACESSO_SOCIO = "parceiros/acesso_socio";
async function lerAcessoSocio() {
  const r = await supabaseAdmin().from("configuracoes").select("valor").eq("chave", CHAVE_ACESSO_SOCIO).maybeSingle();
  if (r.error) throw r.error;
  return (r.data && r.data.valor && typeof r.data.valor === "object") ? r.data.valor : {};
}
async function socioDoEmail(email, parceria) {
  try { const m = await lerAcessoSocio(); return String(((m[String(email || "").toLowerCase()] || {})[parceria]) || ""); } catch (e) { return ""; }
}
async function lerVisibilidade() {
  const r = await supabaseAdmin().from("configuracoes").select("valor").eq("chave", CHAVE_VIS).maybeSingle();
  if (r.error) throw r.error;
  return (r.data && r.data.valor && typeof r.data.valor === "object") ? r.data.valor : {};
}
function aplicarOcultos(dados, ocultos, ehParceiro) {
  const out = Object.assign({}, dados, { ocultos: ocultos.slice() });
  if (!ehParceiro) return out;
  const fora = new Set(ocultos);
  if (fora.has("vmkt") || fora.has("vcom")) out.verbas = Object.assign({}, dados.verbas || {}, fora.has("vmkt") ? { mkt: null } : {}, fora.has("vcom") ? { comercial: null } : {});
  if (fora.has("perfil") && out.vendas) out.vendas = Object.assign({}, out.vendas, { perfil: null });
  if (fora.has("obras")) out.obras = [];
  return out;
}


/* ===================== 13/12/2026: relatórios do parceiro =====================
   Unidades (planilha/PDF, cliente e documento mascarados), a receber por mês (por visão da divisão) e mapa dos lotes (PDF).
   Baixar, enviar por e-mail e agendar (todo mês no dia escolhido; rotina diária por cron). */
const CHAVE_AGENDA = "parceiros/agendamentos";
const hojeSP = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const listaEmails = (v) => [...new Set((Array.isArray(v) ? v : String(v || "").split(/[,;\s]+/)).map((e) => String(e || "").trim().toLowerCase()).filter(Boolean))];

async function lerLotesRel(ids) {
  if (DEMO.soDemo(ids)) return DEMO.lotesRel(hojeSP(), ids);
  const out = [];
  for (const id of ids) {
    for (let de = 0; de < 50000; de += 1000) {
      const r = await supabaseAdmin().from("estoque_comercial")
        .select("id, name, enterprise_id, enterprise_name, commercial_stock, area, rel_fin, quitado, kpi_vencidas, kpi_a_vencer, open_parcelas, contract_number, contract_id, date, contract_value, received_amount, customer_name, customer_doc, customer_id")
        .eq("enterprise_id", id).order("id").range(de, de + 999);
      if (r.error) throw r.error;
      out.push(...(r.data || []));
      if (!r.data || r.data.length < 1000) break;
    }
  }
  // 12/12/2026: o estoque não guarda o CPF/CNPJ (customer_doc vazio); vem do cadastro do cliente. Sai mascarado
  // pelo mascararDoc dos relatórios; o documento completo nunca deixa o servidor.
  const semDoc = [...new Set(out.filter((l) => l.customer_id != null && !l.customer_doc).map((l) => String(l.customer_id)))];
  const docs = new Map();
  for (let i = 0; i < semDoc.length; i += 500) {
    const r = await supabaseAdmin().from("sienge_customers").select("id, cpf, cnpj").in("id", semDoc.slice(i, i + 500));
    if (r.error) { console.warn("[parceiro] documentos: " + r.error.message); break; }
    (r.data || []).forEach((c) => docs.set(String(c.id), String(c.cnpj || "").replace(/\D/g, "") || String(c.cpf || "").replace(/\D/g, "")));
  }
  out.forEach((l) => { if (!l.customer_doc && l.customer_id != null) l.customer_doc = docs.get(String(l.customer_id)) || ""; });
  return out;
}
async function lerCcRows(parceria) {
  if (parceria && DEMO.ehDemo(parceria.id)) return DEMO.ccRows(parceria.id);
  const ids = core.centrosDaParceria(parceria).map((c) => c.id);
  if (!ids.length) return [];
  const r = await supabaseAdmin().from("centros_custo").select("id, perc_ml, perc_terrenista, tipo_cc").in("id", ids);
  if (r.error) throw r.error;
  return r.data || [];
}
async function resumoCache(p, hoje, filtro) {
  const chave = p.id + "|" + filtro.join(",");
  const c = cache.get(chave);
  if (c && Date.now() - c.em < CACHE_MS) return c.dados;
  const dados = await montarResumo(p, hoje, filtro);
  if (cache.size > 200) cache.clear();
  cache.set(chave, { em: Date.now(), dados });
  return dados;
}
const filtroDe = (v) => (Array.isArray(v) ? v : String(v || "").split(",")).map((x) => String(x).trim()).filter((x) => /^\d{1,10}$/.test(x)).sort();

async function previaMensal(p, hoje, filtro, visaoId) {
  const dados = await resumoCache(p, hoje, filtro);
  const vs = REL.visoes(p, await lerCcRows(p));
  const v = vs.find((x) => x.id === visaoId) || vs[0];
  return { visoes: vs, mensal: REL.mensal(dados.recebiveis, v), posicao: dados.posicaoEm, nome: core.nomeParceria(p) };
}

/* 15/12/2026: despesas pagas nos centros de custo da parceria (base do Controle financeiro até o último mês gravado;
   depois, Sienge direto por centro de custo, com tempo limite e aviso de parcial). */
async function lerDespesas(ccs, de, ate) {
  if (DEMO.soDemo(ccs)) return { bills: DEMO.despesas(hojeSP(), ccs), aviso: "" };
  const G = require("./pergunte-gastos");
  const prazo = Date.now() + 30000;
  const cat = await G.catalogo();
  const base = cat.ate || "2025-12";
  const somaMes = (ym, n) => { let [a, m] = ym.split("-").map(Number); m += n; while (m < 1) { m += 12; a--; } while (m > 12) { m -= 12; a++; } return a + "-" + String(m).padStart(2, "0"); };
  const fimMes = (ym) => { const [a, m] = ym.split("-").map(Number); return ym + "-" + String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, "0"); };
  const tarefas = [];
  if (de.slice(0, 7) <= base) tarefas.push(G._lerBase(somaMes(de.slice(0, 7), -3), ate.slice(0, 7) < base ? ate.slice(0, 7) : base, ccs, null, null));
  let faltou = [];
  const iniApi = de.slice(0, 7) > base ? de : fimMes(base) < ate ? new Date(Date.parse(fimMes(base) + "T12:00:00Z") + 864e5).toISOString().slice(0, 10) : null;
  if (iniApi && iniApi <= ate) {
    if (!process.env.SIENGE_API_USER) faltou.push("depois de " + base);
    else tarefas.push(G.lerSienge(iniApi, ate, ccs, prazo).then((r) => { faltou = r.faltou || []; return r.bills; }));
  }
  const bills = (await Promise.all(tarefas)).flat();
  return { bills, aviso: faltou.length ? "Parcial: o Sienge não respondeu a tempo para " + faltou.length + " consulta(s); esses pagamentos ficaram de fora. Gere de novo em alguns minutos." : "" };
}
async function lerVisoesDfc() {
  const r = await supabaseAdmin().from("configuracoes").select("valor").eq("chave", "crm_plano_visoes_v2").maybeSingle();
  if (r.error) throw r.error;
  let v = r.data && r.data.valor;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = []; } }
  return Array.isArray(v) ? v : [];
}
/** Grupos que a parceria pode ver (verba de marketing ou comercial oculta tira o grupo para quem entra como parceiro). */
function gruposLiberados(visoes, ocultos) {
  const fora = new Set();
  if ((ocultos || []).indexOf("vmkt") >= 0) fora.add("g_05_02");
  if ((ocultos || []).indexOf("vcom") >= 0) fora.add("g_05_01");
  return REL.opcoesGrupos(visoes).filter((g) => !fora.has(g.id));
}

async function gerarRelatorio(p, o, hoje) {
  const tipo = REL.TIPOS[o.tipo] ? o.tipo : "unidades";
  const formato = REL.TIPOS[tipo].formatos.includes(o.formato) ? o.formato : REL.TIPOS[tipo].formatos[0];
  const filtro = filtroDe(o.emps);
  const nomeP = core.nomeParceria(p);
  let buf, titulo = REL.TIPOS[tipo].nome, posicao = hoje, numeros = [], empsNomes = [];
  if (tipo === "unidades") {
    const centros = core.centrosDaParceria(p).map((c) => c.id);
    const todos = await lerLotesRel(centros);
    const emps = [...new Set(todos.map((l) => String(l.enterprise_id)))];
    const sel = core.filtrarEmps(emps, filtro);
    const lotes = sel ? todos.filter((l) => sel.indexOf(String(l.enterprise_id)) >= 0) : todos;
    let contratos = [];
    try { contratos = await lerContratosVenda(sel || emps); } catch (e) { console.warn("[parceiro] rel contratos: " + (e && e.message)); }
    posicao = (lotes.reduce((m, l) => (l.date && String(l.date) > m ? String(l.date) : m), "") || hoje).slice(0, 10);
    const linhas = REL.linhasUnidades(lotes, contratos, hoje);
    buf = formato === "pdf" ? REL.pdfUnidades(linhas, { parceria: nomeP, posicao }) : REL.xlsxUnidades(linhas, { parceria: nomeP, posicao });
    const vend = linhas.filter((l) => l.valor != null), soma = (k) => vend.reduce((t, l) => t + (Number(l[k]) || 0), 0);
    const cont = (sit) => linhas.filter((l) => l.sit === sit).length;
    empsNomes = [...new Set(linhas.map((l) => l.emp))];
    numeros = [["Unidades no relatório", String(linhas.length)], ["Vendidas", `${vend.length} (em dia ${cont("Em dia")} · inadimplentes ${cont("Inadimplente")} · quitadas ${cont("Quitado")})`],
      ["Disponíveis", String(cont("Disponível"))], ["Valor dos contratos", REL.brl(soma("valor"))], ["Já recebido", REL.brl(soma("recebido"))],
      ["A receber", REL.brl(soma("aReceber"))], ["Vencido", REL.brl(soma("vencido"))]];
  } else if (tipo === "mensal") {
    const pr = await previaMensal(p, hoje, filtro, o.visao);
    posicao = pr.posicao || hoje;
    titulo += " · " + pr.mensal.visao.nome;
    const m = pr.mensal, prox12 = m.meses.slice(0, 12).reduce((t, x) => t + x.valor, 0);
    numeros = [["Visão", `${m.visao.nome} (${String(m.visao.pct).replace(".", ",")}%)`], ["Vencido até hoje", REL.brl(m.vencido)],
      ["Próximos 12 meses", REL.brl(prox12)], ["Total a vencer", REL.brl(m.total)],
      ["Período", m.meses.length ? `${REL.mesRot(m.meses[0].mes)} a ${REL.mesRot(m.meses[m.meses.length - 1].mes)}` : "—"]];
    buf = formato === "pdf" ? REL.pdfMensal(pr.mensal, { parceria: nomeP, posicao }) : REL.xlsxMensal(pr.mensal, { parceria: nomeP, posicao });
  } else if (tipo === "despesas") {
    const per = REL.periodoDespesas(hoje, o);
    const emps = core.centrosDaParceria(p).map((c) => String(c.id));
    const sel = core.filtrarEmps(emps, filtro);
    const ccs = sel || emps;
    const visoes = DEMO.ehDemo(p.id) ? DEMO.visoesDfc() : await lerVisoesDfc();
    const liberados = gruposLiberados(visoes, o.ocultos).map((g) => g.id);
    const pedidos = (Array.isArray(o.grupos) ? o.grupos : []).filter((g) => liberados.indexOf(g) >= 0);
    const grupos = pedidos.length ? pedidos : liberados;
    const { bills, aviso } = ccs.length ? await lerDespesas(ccs, per.de, per.ate) : { bills: [], aviso: "" };
    const linhas = REL.linhasDespesas(bills, { ccs, de: per.de, ate: per.ate, grupos, visoes });
    const cab = { parceria: nomeP, de: per.de, ate: per.ate, aviso };
    posicao = per.ate;
    titulo += " · " + REL.dataBr(per.de) + " a " + REL.dataBr(per.ate);
    buf = formato === "pdf" ? REL.pdfDespesas(linhas, cab) : REL.xlsxDespesas(linhas, cab);
    const rs = REL.resumoDespesas(linhas);
    numeros = [["Período", REL.dataBr(per.de) + " a " + REL.dataBr(per.ate)], ["Total pago", REL.brl(rs.total)]]
      .concat(rs.grupos.map((g) => [g.nome, REL.brl(g.total)]), [["Juros e acréscimos", REL.brl(rs.juros)], ["Títulos pagos", String(rs.titulos)]]);
    if (aviso) numeros.push(["Atenção", aviso]);
  } else {
    const dados = await resumoCache(p, hoje, filtro);
    posicao = dados.posicaoEm || hoje;
    buf = REL.pdfMapa(dados.estoque, { parceria: nomeP, posicao });
    const c = { V: 0, emDia: 0, atr: 0, qt: 0, D: 0, R: 0, C: 0, n: 0 };
    ((dados.estoque && dados.estoque.empreendimentos) || []).forEach((e) => {
      if (!Array.isArray(e.lotes) || !e.lotes.length) return;
      empsNomes.push(e.nome);
      e.lotes.forEach(([, k, det]) => { c.n++; if (k === "V") { c.V++; c[det && det.rel === "Q" ? "qt" : det && det.rel === "I" ? "atr" : "emDia"]++; } else if (c[k] != null) c[k]++; });
    });
    const pc = (v) => (c.n ? " (" + String(Math.round((v / c.n) * 1000) / 10).replace(".", ",") + "%)" : "");
    numeros = [["Lotes no mapa", String(c.n)], ["Vendidos", c.V + pc(c.V)], ["Em dia", String(c.emDia)], ["Inadimplentes", String(c.atr)],
      ["Quitados", String(c.qt)], ["Disponíveis", c.D + pc(c.D)], ["Reserva técnica / reservados", `${c.R} / ${c.C}`]];
  }
  const nome = REL.nomeArq(titulo + "-" + (p.partner_name || p.company_name || p.id) + "-" + hoje) + "." + formato;
  return { nome, mime: REL.MIME[formato], buf, titulo, formato, parceria: nomeP, tipo, posicao, numeros, empsNomes,
    sobre: REL.TIPOS[tipo].sobre, comoLer: REL.TIPOS[tipo].comoLer || [] };
}

function htmlEmailRel(r, extra) {
  const e = (s) => String(s || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const tit = (t) => `<div style="font-size:12px;font-weight:bold;color:#2b5d49;text-transform:uppercase;letter-spacing:.05em;margin:18px 0 8px">${t}</div>`;
  const pos = r.posicao ? String(r.posicao).slice(0, 10).split("-").reverse().join("/") : "";
  const sobre = r.sobre ? r.sobre.charAt(0).toUpperCase() + r.sobre.slice(1) : "";
  const fmt = r.formato === "xlsx" ? "planilha do Excel (.xlsx)" : "PDF";
  const nums = (r.numeros || []).map(([k, v], i) => `<tr style="background:${i % 2 ? "#f8faf9" : "#fff"}"><td style="padding:7px 10px;color:#475569">${e(k)}</td><td style="padding:7px 10px;text-align:right;font-weight:bold;white-space:nowrap">${e(v)}</td></tr>`).join("");
  const emps = (r.empsNomes || []).slice(0, 12);
  return `<div style="font-family:Arial,sans-serif;max-width:600px;color:#0f172a;font-size:14px;line-height:1.5">
    <div style="background:#2b5d49;color:#fff;padding:16px 20px;border-radius:12px 12px 0 0"><div style="font-size:11px;letter-spacing:.08em;opacity:.85">MOURA LEITE · PORTAL DO PARCEIRO</div><div style="font-size:19px;font-weight:bold;margin-top:4px">${e(r.titulo)}</div><div style="font-size:13px;opacity:.9;margin-top:2px">${e(r.parceria)}${pos ? " · posição de " + pos : ""}</div></div>
    <div style="border:1px solid #e2e8f0;border-top:0;padding:4px 20px 18px;border-radius:0 0 12px 12px">
      <p style="margin:14px 0 0">Olá! Segue em anexo (${fmt}) o relatório <b>${e(r.titulo)}</b> da parceria <b>${e(r.parceria)}</b>.</p>
      ${sobre ? tit("O que é este documento") + `<p style="margin:0">${e(sobre)}</p>` : ""}
      ${nums ? tit("Números principais") + `<table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;font-size:13px">${nums}</table>` : ""}
      ${r.comoLer && r.comoLer.length ? tit("Como ler") + `<ul style="margin:0;padding-left:18px;color:#334155">${r.comoLer.map((t) => `<li style="margin:2px 0">${e(t)}</li>`).join("")}</ul>` : ""}
      ${emps.length ? tit("Empreendimentos") + `<p style="margin:0;color:#334155">${emps.map(e).join(" · ")}${r.empsNomes.length > emps.length ? " · e mais " + (r.empsNomes.length - emps.length) : ""}</p>` : ""}
      ${tit("Observações")}
      <ul style="margin:0;padding-left:18px;color:#475569;font-size:13px">
        ${r.tipo === "despesas" ? `<li>Pagamentos até ${pos}, pela data do pagamento, com os dados do Sienge. O mês corrente ainda está em apuração e não entra.</li>
        <li>Valor pago = líquido + impostos retidos; juros e acréscimos já estão dentro do valor pago.</li>` : `<li>Posição${pos ? " de " + pos : ""}, com os dados do Sienge consolidados no Integra.</li>
        <li>Valores brutos (valor de face), sem juros, multa ou correção.</li>
        <li>Nomes e documentos dos clientes saem mascarados, para proteger os dados pessoais.</li>`}
      </ul>
      ${extra ? `<p style="margin:14px 0 0;color:#475569">${e(extra)}</p>` : ""}
      <p style="margin:14px 0 0;color:#64748b;font-size:12px">Dúvidas? É só responder este e-mail que a equipe da Moura Leite recebe.</p>
    </div></div>`;
}
async function enviarRelatorio(r, para, rotulo, extra) {
  const { sendMail, graphMailConfigured } = require("../../lib/graph-mail");
  if (typeof graphMailConfigured === "function" && !graphMailConfigured()) throw Object.assign(new Error("O envio de e-mail não está configurado."), { status: 503 });
  await sendMail({
    to: para.join(","), subject: `[Integra Parceiros #${rotulo}] ${r.titulo} · ${r.parceria}`,
    html: htmlEmailRel(r, extra), attachments: [{ name: r.nome, contentType: r.mime, contentBytes: r.buf.toString("base64") }]
  });
}
async function lerAgendas() {
  const r = await supabaseAdmin().from("configuracoes").select("valor").eq("chave", CHAVE_AGENDA).maybeSingle();
  if (r.error) throw r.error;
  const v = r.data && r.data.valor;
  return Array.isArray(v && v.lista) ? v.lista : [];
}
async function gravarAgendas(lista) {
  const w = await supabaseAdmin().from("configuracoes").upsert({ chave: CHAVE_AGENDA, valor: { lista } }, { onConflict: "chave" });
  if (w.error) throw w.error;
}
const NOME_PERIODO = { mes_anterior: "mês anterior", ult3: "últimos 3 meses", ano: "ano até o mês anterior" };
const agendaPublica = (a) => ({ id: a.id, tipo: a.tipo, formato: a.formato, visao: a.visao || "", visaoNome: a.visaoNome || "", periodo: a.periodo || "", periodoNome: NOME_PERIODO[a.periodo] || "", grupos: a.grupos || [], emps: a.emps || [], dia: a.dia, para: a.para, por: a.por, ultimo: a.ultimo || "", erro: a.erro || "" });

/* Rotina diária (cron 7h30): manda os agendados do dia (dia de 1 a 28, uma vez por mês). */
async function rotinaRelatorios(req, res) {
  const segredo = process.env.CRON_SECRET || process.env.WARMUP_SECRET || "";
  if (!segredo || String((req.headers && req.headers.authorization) || "") !== "Bearer " + segredo) return responder(res, 401, { error: "Não autorizado." });
  const hoje = hojeSP(), dia = Number(hoje.slice(8, 10)), mes = hoje.slice(0, 7);
  const lista = await lerAgendas();
  const inicio = Date.now();
  let enviados = 0, falhas = 0, mudou = false;
  for (const a of lista) {
    if (Number(a.dia) !== dia || String(a.ultimo || "").slice(0, 7) === mes) continue;
    if (Date.now() - inicio > 45000) break;
    try {
      const [p] = await lerParcerias([a.parceria]);
      if (!p) { a.erro = "Parceria não encontrada."; mudou = true; continue; }
      let ocR = [];
      if (a.tipo === "despesas") { try { ocR = (await lerVisibilidade())[a.parceria] || []; } catch (e) {} }
      const r = await gerarRelatorio(p, Object.assign({}, a, { ocultos: ocR }), hoje);
      await enviarRelatorio(r, a.para, a.id, "Envio automático agendado para todo dia " + a.dia + ".");
      a.ultimo = hoje; a.erro = ""; enviados++; mudou = true;
    } catch (e) {
      falhas++; a.erro = String((e && e.message) || e).slice(0, 200); mudou = true;
      console.warn("[parceiro] rotina relatório " + a.id + ": " + a.erro);
    }
  }
  if (mudou) await gravarAgendas(lista);
  return responder(res, 200, { ok: true, enviados, falhas });
}

module.exports = async function handler(req, res) {
  const metodo = String(req.method || "GET").toUpperCase();
  if (metodo === "OPTIONS") return responder(res, 204, {});
  if (parametros(req).get("acao") === "rel-rotina") {
    try { return await rotinaRelatorios(req, res); } catch (e) { console.error("[parceiro] rotina: " + (e && e.message)); return responder(res, 500, { error: "Falha na rotina." }); }
  }
  // 28/12/2026: PDF de exemplo da demonstração (só texto fictício, nenhum dado real): abre direto numa aba.
  if (parametros(req).get("acao") === "demo-pdf") {
    // 29/12/2026: PDF de verdade por tipo de documento, com os dados fictícios do cenário (Jardim ou Reserva).
    const pid = DEMO.ehDemo(parametros(req).get("p")) ? parametros(req).get("p") : DEMO.ID;
    const d = DEMO.documentoPorId(parametros(req).get("id"), hojeSP(), pid);
    if (!d) return responder(res, 404, { error: "Documento não encontrado." });
    const buf = DEMO.pdfDocumento(d, hojeSP(), pid);
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", "inline; filename=\"" + d.arquivo_nome.replace(/[^\w .-]/g, "") + "\"");
    res.setHeader("Cache-Control", "no-store");
    return res.end(buf);
  }
  const login = await verificarTokenParceiro(req);
  if (!login.ok) {
    console.warn("[parceiro] " + JSON.stringify({ motivo: login.motivo, email: login.email || "" }));
    return responder(res, 401, { error: "Faça login para ver o portal do parceiro." });
  }
  let pode;
  try { pode = await quemPode(login); } catch (e) {
    console.error("[parceiro] erro ao conferir acesso: " + (e && e.message));
    return responder(res, 503, { error: "Não foi possível conferir o seu acesso agora. Tente de novo." });
  }
  if (!pode) {
    console.warn("[parceiro] " + JSON.stringify({ motivo: "sem-acesso", email: login.email }));
    return responder(res, 403, { error: "Seu acesso ao portal do parceiro ainda não foi liberado. Fale com a Moura Leite." });
  }
  const q = parametros(req);
  const acao = q.get("acao") || "eu";
  try {
    if (metodo === "GET" && acao === "eu") {
      const lista = await lerParcerias(pode.parcerias === "todas" ? null : pode.parcerias);
      return responder(res, 200, {
        email: login.email, tipo: pode.tipo, admin: pode.admin,
        parcerias: lista.map((p) => Object.assign({ id: p.id, nome: core.nomeParceria(p), empresa: p.company_name || "", tipo: p.kind || "" }, p.demo ? { demo: true } : {}))
      });
    }
    // 13/12/2026: nota (anexo do título no Sienge) de um pagamento da verba de marketing/comercial da parceria.
    // Só título que está na verba da própria parceria (conferido no resumo dela).
    if (metodo === "GET" && acao === "nota") {
      const id = String(q.get("parceria") || ""), titulo = String(q.get("titulo") || "").replace(/\D/g, "");
      if (!id || (pode.parcerias !== "todas" && pode.parcerias.indexOf(id) < 0)) return responder(res, 403, { error: "Parceria não liberada para você." });
      if (!titulo) return responder(res, 400, { error: "Título inválido." });
      if (DEMO.ehDemo(id)) return responder(res, 200, { arquivos: [{ nome: "Nota " + titulo + " (exemplo).pdf", tipo: "application/pdf", b64: DEMO.pdfExemplo("Nota fiscal " + titulo + " (exemplo)").toString("base64") }] });
      let dados = (cache.get(id + "|") || {}).dados;
      if (!dados) {
        const [p] = await lerParcerias([id]);
        if (!p) return responder(res, 404, { error: "Parceria não encontrada." });
        dados = await montarResumo(p, new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10), []);
        cache.set(id + "|", { em: Date.now(), dados });
      }
      let ocN = [];
      try { ocN = (await lerVisibilidade())[id] || []; } catch (e) {}
      const V = aplicarOcultos(dados, ocN, pode.tipo === "parceiro").verbas || {};
      const tem = [V.mkt, V.comercial].some((b) => b && (b.planos || []).some((pl) => (pl.pagamentos || []).concat(pl.pendentes || []).some((x) => x[0] === titulo)));
      if (!tem) return responder(res, 404, { error: "Título não encontrado nesta parceria." });
      const auth = "Basic " + Buffer.from((process.env.SIENGE_API_USER || "") + ":" + (process.env.SIENGE_API_PASSWORD || "")).toString("base64");
      const lr = await fetch(SIENGE_BASE + "/bills/" + titulo + "/attachments", { headers: { Authorization: auth, Accept: "application/json" } });
      if (lr.status === 404) return responder(res, 200, { arquivos: [] });
      if (!lr.ok) return responder(res, 502, { error: "Não foi possível buscar a nota no Sienge agora." });
      const lj = await lr.json().catch(() => ({}));
      const anexos = ((lj && lj.results) || []).map((a) => ({ id: a.attachmentid != null ? a.attachmentid : a.attachmentId, nome: String(a.name || "nota.pdf") })).filter((a) => a.id != null && a.id !== "").slice(0, 4);
      const arquivos = [];
      let total = 0;
      for (const a of anexos) {
        const r = await fetch(SIENGE_BASE + "/bills/" + titulo + "/attachments/" + encodeURIComponent(a.id), { headers: { Authorization: auth } });
        const tipo = String(r.headers.get("content-type") || "");
        if (!r.ok || /json|text\/html/i.test(tipo)) continue;
        const buf = Buffer.from(await r.arrayBuffer());
        total += buf.length; if (total > 8 * 1024 * 1024) break;
        arquivos.push({ nome: a.nome.slice(0, 120), tipo: tipo || "application/octet-stream", b64: buf.toString("base64") });
      }
      return responder(res, 200, { arquivos });
    }
    if (metodo === "GET" && acao === "resumo") {
      const id = String(q.get("parceria") || "");
      if (!id || (pode.parcerias !== "todas" && pode.parcerias.indexOf(id) < 0)) return responder(res, 403, { error: "Parceria não liberada para você." });
      const hoje = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); // dia de Brasília
      const filtro = String(q.get("emps") || "").split(",").map((x) => x.trim()).filter((x) => /^\d{1,10}$/.test(x)).sort();
      const chave = id + "|" + filtro.join(",");
      let ocultos = [];
      try { const vis = await lerVisibilidade(); ocultos = Array.isArray(vis[id]) ? vis[id].filter((x) => TOPICOS_OCULTAVEIS.includes(x)) : []; } catch (e) { console.warn("[parceiro] visibilidade: " + (e && e.message)); }
      const ehParceiro = pode.tipo === "parceiro";
      const c = cache.get(chave);
      if (c && Date.now() - c.em < CACHE_MS && q.get("novo") !== "1") return responder(res, 200, aplicarOcultos(c.dados, ocultos, ehParceiro));
      const [p] = await lerParcerias([id]);
      if (!p) return responder(res, 404, { error: "Parceria não encontrada." });
      const dados = await montarResumo(p, hoje, filtro);
      if (cache.size > 200) cache.clear();
      cache.set(chave, { em: Date.now(), dados });
      return responder(res, 200, aplicarOcultos(dados, ocultos, ehParceiro));
    }
    // 13/12/2026: relatórios (rel = arquivo; rel-previa = mês a mês na tela; rel-enviar; agendas).
    if (/^rel(-|$)/.test(acao)) {
      const corpo = metodo === "POST" ? await lerCorpo(req) : {};
      const id = String(corpo.parceria || q.get("parceria") || "");
      const liberada = (x) => x && (pode.parcerias === "todas" || pode.parcerias.indexOf(x) >= 0);
      const ehParceiro = pode.tipo === "parceiro";
      const hoje = hojeSP();
      if (acao === "rel-agenda-excluir") {
        if (metodo !== "POST") return responder(res, 405, { error: "Use POST." });
        const lista = await lerAgendas();
        const i = lista.findIndex((a) => a.id === String(corpo.id || ""));
        if (i < 0) return responder(res, 404, { error: "Agendamento não encontrado." });
        const a = lista[i];
        if (!liberada(a.parceria) || (!pode.admin && a.por !== login.email)) return responder(res, 403, { error: "Só quem agendou (ou o administrador) pode excluir." });
        lista.splice(i, 1); await gravarAgendas(lista);
        return responder(res, 200, { ok: true });
      }
      if (!liberada(id)) return responder(res, 403, { error: "Parceria não liberada para você." });
      if (DEMO.ehDemo(id) && (acao === "rel-enviar" || acao === "rel-agendar")) return responder(res, 400, { error: "Na demonstração o envio por e-mail e o agendamento ficam desligados. O download funciona normalmente." });
      if (ehParceiro) {
        let oc = [];
        try { oc = (await lerVisibilidade())[id] || []; } catch (e) {}
        if (oc.indexOf("rel") >= 0) return responder(res, 403, { error: "Relatórios não liberados para esta parceria." });
      }
      const [p] = await lerParcerias([id]);
      if (!p) return responder(res, 404, { error: "Parceria não encontrada." });
      if (acao === "rel-agendas") {
        const lista = (await lerAgendas()).filter((a) => a.parceria === id && (pode.admin || !ehParceiro || a.por === login.email));
        return responder(res, 200, { agendas: lista.map(agendaPublica) });
      }
      if (acao === "rel-grupos") {
        let oc = [];
        if (ehParceiro) { try { oc = (await lerVisibilidade())[id] || []; } catch (e) {} }
        return responder(res, 200, { grupos: gruposLiberados(DEMO.ehDemo(id) ? DEMO.visoesDfc() : await lerVisoesDfc(), oc), limite: REL.limiteFechado(hoje) });
      }
      if (acao === "rel-previa") {
        const pr = await previaMensal(p, hoje, filtroDe(q.get("emps")), String(q.get("visao") || ""));
        return responder(res, 200, pr);
      }
      const pedido = { tipo: String(corpo.tipo || q.get("tipo") || ""), formato: String(corpo.formato || q.get("formato") || ""), visao: String(corpo.visao || q.get("visao") || ""), emps: filtroDe(corpo.emps || q.get("emps")) };
      // 15/12/2026: despesas: período (de/até ou atalho) e grupos da visão; o que o parceiro não vê sai no servidor.
      if (pedido.tipo === "despesas") {
        const gs = corpo.grupos || q.get("grupos") || [];
        pedido.grupos = (Array.isArray(gs) ? gs : String(gs).split(",")).map((x) => String(x).trim()).filter((x) => /^[\w-]{1,40}$/.test(x)).slice(0, 30);
        pedido.de = String(corpo.de || q.get("de") || ""); pedido.ate = String(corpo.ate || q.get("ate") || "");
        pedido.periodo = ["mes_anterior", "ult3", "ano"].indexOf(String(corpo.periodo || q.get("periodo") || "")) >= 0 ? String(corpo.periodo || q.get("periodo")) : "";
        pedido.ocultos = [];
        if (ehParceiro) { try { pedido.ocultos = (await lerVisibilidade())[id] || []; } catch (e) {} }
      }
      if (!REL.TIPOS[pedido.tipo]) return responder(res, 400, { error: "Relatório inválido." });
      if (acao === "rel") {
        const r = await gerarRelatorio(p, pedido, hoje);
        return responder(res, 200, { nome: r.nome, mime: r.mime, titulo: r.titulo, b64: r.buf.toString("base64") });
      }
      const para = listaEmails(corpo.para);
      if (!para.length || para.length > 5 || !para.every(emailOk)) return responder(res, 400, { error: "Informe de 1 a 5 e-mails válidos." });
      if (acao === "rel-enviar") {
        if (metodo !== "POST") return responder(res, 405, { error: "Use POST." });
        const r = await gerarRelatorio(p, pedido, hoje);
        await enviarRelatorio(r, para, "R" + Date.now().toString(36).toUpperCase(), "Enviado por " + login.email + ".");
        return responder(res, 200, { ok: true, para });
      }
      if (acao === "rel-agendar") {
        if (metodo !== "POST") return responder(res, 405, { error: "Use POST." });
        const dia = Math.round(Number(corpo.dia));
        if (!(dia >= 1 && dia <= 28)) return responder(res, 400, { error: "Escolha um dia de 1 a 28." });
        const lista = await lerAgendas();
        if (lista.filter((a) => a.parceria === id).length >= 20) return responder(res, 400, { error: "Limite de 20 agendamentos por parceria." });
        let visaoNome = "";
        if (pedido.tipo === "mensal") { const vs = REL.visoes(p, await lerCcRows(p)); const v = vs.find((x) => x.id === pedido.visao) || vs[0]; pedido.visao = v.id; visaoNome = v.nome; }
        const formato = REL.TIPOS[pedido.tipo].formatos.includes(pedido.formato) ? pedido.formato : REL.TIPOS[pedido.tipo].formatos[0];
        const nova = { id: "AG" + Date.now().toString(36).toUpperCase(), parceria: id, tipo: pedido.tipo, formato, visao: pedido.visao, visaoNome, emps: pedido.emps, dia, para, por: login.email, criadoEm: new Date().toISOString(), ultimo: "" };
        if (pedido.tipo === "despesas") { nova.periodo = pedido.periodo || "mes_anterior"; nova.grupos = pedido.grupos; }
        lista.push(nova); await gravarAgendas(lista);
        return responder(res, 200, { ok: true, agenda: agendaPublica(nova) });
      }
      return responder(res, 400, { error: "Pedido inválido." });
    }
    // 14/12/2026: biblioteca de documentos (Portal do parceiro): as 7 pastas com o que já foi publicado.
    if (metodo === "GET" && acao === "dfc") {
      const id = String(q.get("parceria") || "");
      if (!id || (pode.parcerias !== "todas" && pode.parcerias.indexOf(id) < 0)) return responder(res, 403, { error: "Parceria não liberada para você." });
      const interno = pode.tipo === "interno";
      const socioId = interno ? "" : await socioDoEmail(login.email, id);
      if (DEMO.ehDemo(id)) return responder(res, 200, core.montarDfc(DEMO.dfc(hojeSP(), id), socioId, interno));
      const pref = "parceiros/dfc_" + id.replace(/[%_]/g, "\\$&") + "\\_";
      const r = await supabaseAdmin().from("configuracoes").select("chave, valor").like("chave", pref + "%").limit(240);
      if (r.error) throw r.error;
      return responder(res, 200, core.montarDfc((r.data || []).map((l) => l.valor), socioId, interno));
    }
    if (metodo === "GET" && (acao === "documentos" || acao === "documento-baixar")) {
      const id = String(q.get("parceria") || "");
      if (!id || (pode.parcerias !== "todas" && pode.parcerias.indexOf(id) < 0)) return responder(res, 403, { error: "Parceria não liberada para você." });
      const db = supabaseAdmin();
      const interno = pode.tipo === "interno";
      const socioId = interno ? "" : await socioDoEmail(login.email, id);
      if (DEMO.ehDemo(id)) {
        if (acao === "documentos") return responder(res, 200, { pastas: core.bibliotecaParceria(require("../../lib/portal-pastas").PASTAS, DEMO.documentos(hojeSP(), id), socioId, interno) });
        const dd = DEMO.documentoPorId(q.get("id"), hojeSP(), id);
        if (!dd) return responder(res, 404, { error: "Documento não encontrado." });
        return responder(res, 200, { url: "/api/parceiro?acao=demo-pdf&p=" + encodeURIComponent(id) + "&id=" + encodeURIComponent(dd.id), nome: dd.arquivo_nome });
      }
      if (acao === "documentos") {
        const r = await db.from("portal_documentos").select("id, pasta, documento, competencia, versao, chave_doc, visibilidade, socio_id, socio_nome, arquivo_nome, tamanho, publicado_em, observacao").eq("parceria_id", id).limit(2000);
        if (r.error) throw r.error;
        return responder(res, 200, { pastas: core.bibliotecaParceria(require("../../lib/portal-pastas").PASTAS, r.data || [], socioId, interno) });
      }
      const docId = String(q.get("id") || "");
      const r = await db.from("portal_documentos").select("id, parceria_id, visibilidade, socio_id, arquivo_path, arquivo_nome").eq("id", docId).maybeSingle();
      if (r.error) throw r.error;
      const d = r.data;
      if (!d || String(d.parceria_id) !== id) return responder(res, 404, { error: "Documento não encontrado." });
      if (d.visibilidade === "individual" && !interno && String(d.socio_id || "") !== String(socioId || "")) return responder(res, 403, { error: "Este documento é de outro sócio." });
      const u = await db.storage.from("arquivos").createSignedUrl(String(d.arquivo_path).replace(/^\/+/, ""), 600, { download: d.arquivo_nome || true });
      if (u.error || !u.data) return responder(res, 502, { error: "Não foi possível abrir o arquivo agora." });
      try { await registrarAuditoria(login.email, { documento: docId, parceria: id, acao: "baixou" }); } catch (e) {}
      return responder(res, 200, { url: u.data.signedUrl, nome: d.arquivo_nome || "" });
    }
    // 14/12/2026: qual sócio da parceria é cada e-mail de acesso (documentos individuais e repasses).
    if (acao === "acesso-socio") {
      if (!(pode.tipo === "interno" && pode.admin)) return responder(res, 403, { error: "Só o administrador do Integra muda isso." });
      if (metodo !== "POST") return responder(res, 405, { error: "Use POST." });
      const b = await lerCorpo(req);
      const email = String(b.email || "").toLowerCase().trim(), id = String(b.parceria || ""), socio = String(b.socio || "");
      if (!emailOk(email) || !id) return responder(res, 400, { error: "Informe o e-mail e a parceria." });
      if (DEMO.ehDemo(id)) return responder(res, 400, { error: "Na demonstração isso não é gravado." });
      const [pp] = await lerParcerias([id]);
      if (!pp) return responder(res, 404, { error: "Parceria não encontrada." });
      if (socio && !(Array.isArray(pp.socios) ? pp.socios : []).some((x) => String(x && x.id) === socio)) return responder(res, 400, { error: "Sócio não é desta parceria." });
      const mapa = await lerAcessoSocio();
      mapa[email] = Object.assign({}, mapa[email] || {});
      if (socio) mapa[email][id] = socio; else delete mapa[email][id];
      const w = await supabaseAdmin().from("configuracoes").upsert({ chave: CHAVE_ACESSO_SOCIO, valor: mapa }, { onConflict: "chave" });
      if (w.error) throw w.error;
      return responder(res, 200, { ok: true });
    }
    if (acao === "visibilidade") {
      if (!(pode.tipo === "interno" && pode.admin)) return responder(res, 403, { error: "Só o administrador do Integra muda o que o parceiro vê." });
      // 15/12/2026: leitura para o passo "Portal do parceiro" da parametrização da prestação de contas.
      if (metodo === "GET") {
        const id = String(q.get("parceria") || "");
        const vis = await lerVisibilidade();
        return responder(res, 200, { ocultos: (Array.isArray(vis[id]) ? vis[id] : []).filter((x) => TOPICOS_OCULTAVEIS.includes(x)) });
      }
      if (metodo !== "POST") return responder(res, 405, { error: "Use POST." });
      const b = await lerCorpo(req);
      const id = String(b.parceria || "");
      if (DEMO.ehDemo(id)) return responder(res, 400, { error: "Na demonstração isso não é gravado." });
      if (!id || !(await lerParcerias([id])).length) return responder(res, 404, { error: "Parceria não encontrada." });
      const ocultos = [...new Set((Array.isArray(b.ocultos) ? b.ocultos : []).map(String).filter((x) => TOPICOS_OCULTAVEIS.includes(x)))];
      const vis = await lerVisibilidade();
      if (ocultos.length) vis[id] = ocultos; else delete vis[id];
      const w = await supabaseAdmin().from("configuracoes").upsert({ chave: CHAVE_VIS, valor: vis }, { onConflict: "chave" });
      if (w.error) throw w.error;
      return responder(res, 200, { ok: true, ocultos });
    }
    if (acao === "acessos" || acao === "acesso") {
      if (!(pode.tipo === "interno" && pode.admin)) return responder(res, 403, { error: "Só o administrador do Integra libera acessos de parceiros." });
      const db = supabaseAdmin();
      if (metodo === "GET") {
        const id = String(q.get("parceria") || "");
        const r = await db.from("parceiros_acesso").select("email, ativo, criado_por, criado_em").eq("parceria_id", id).order("email");
        if (r.error) throw r.error;
        let mapa = {}; try { mapa = await lerAcessoSocio(); } catch (e) {}
        const [pp] = await lerParcerias([id]).catch(() => []);
        const socios = (pp && Array.isArray(pp.socios) ? pp.socios : []).filter((x) => x && x.id).map((x) => ({ id: String(x.id), nome: String(x.name || x.nome || "Credor " + x.id), papel: x.papel || "" }));
        return responder(res, 200, { acessos: (r.data || []).map((x) => Object.assign({}, x, { socio: ((mapa[x.email] || {})[id]) || "" })), socios });
      }
      if (metodo === "POST") {
        const b = await lerCorpo(req);
        const email = String(b.email || "").toLowerCase().trim();
        const id = String(b.parceria || "");
        const ativo = b.ativo !== false;
        if (!emailOk(email) || !id) return responder(res, 400, { error: "Informe um e-mail válido e a parceria." });
        if (DEMO.ehDemo(id)) return responder(res, 400, { error: "A demonstração não recebe acesso de parceiro: libere a permissão no perfil do usuário interno." });
        if (/@mouraleite\.com(\.br)?$/.test(email)) return responder(res, 400, { error: "E-mail da Moura Leite não precisa de acesso de parceiro: use o perfil no Integra." });
        const [p] = await lerParcerias([id]);
        if (!p) return responder(res, 404, { error: "Parceria não encontrada." });
        const r = await db.from("parceiros_acesso").upsert({ email, parceria_id: id, ativo, criado_por: login.email, criado_em: new Date().toISOString() }, { onConflict: "email,parceria_id" });
        if (r.error) throw r.error;
        await registrarAuditoria(login.email, { email, parceria: id, ativo });
        return responder(res, 200, { ok: true });
      }
    }
    return responder(res, 400, { error: "Pedido inválido." });
  } catch (e) {
    console.error("[parceiro] " + acao + ": " + (e && e.message));
    if (e && e.status >= 400 && e.status < 600 && /^rel/.test(acao)) return responder(res, e.status, { error: e.message });
    if (/^rel/.test(acao)) return responder(res, 502, { error: "Não foi possível gerar o relatório agora. Tente de novo em instantes." });
    return responder(res, 502, { error: "Não foi possível montar o resumo agora. Tente de novo em instantes." });
  }
};

module.exports._interno = { quemPode, montarResumo, htmlEmailRel };
