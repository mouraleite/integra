/*
 * Pergunte ao Integra (11/12/2026): botão no app de gestão (Integra no celular). A pessoa escreve uma dúvida e o
 * Claude procura a resposta nas telas do Integra e do app, na Base de conhecimento e nos números das áreas.
 * - Login Microsoft conferido pelo gateway (ROTAS_COM_LOGIN). As permissões vêm do cadastro do Integra (usuarios +
 *   perfis), lidas AQUI no servidor: cada ferramenta de números só existe para quem tem a permissão daquela tela.
 *   Sem a permissão, o Claude nem recebe a ferramenta, então não tem como entregar o número.
 * - Só números agregados (por empreendimento, por mês). Nenhum dado pessoal de cliente sai daqui.
 * - A resposta vem em texto curto e, quando pedido ou útil, num relatório (título, seções e tabelas) que o app
 *   transforma em PDF no próprio aparelho.
 * - Até MAX_DIA perguntas por pessoa por dia; uso e custo ficam em configuracoes (settings/pergunte_uso_AAAA-MM-DD).
 * - Chave ANTHROPIC_API_KEY só na Vercel.
 */
"use strict";

const { supabaseAdmin } = require("../../lib/supabase-admin");
const { cadastrosAtivos } = require("../../lib/integra-auth");
const TELAS = require("../../lib/integra-telas.json");

const Modelos = require("../../lib/claude-modelos");
const MAX_DIA = 40;
const MAX_VOLTAS = 4;
const AREA_BRUTA_M2 = 20000;
const db = () => supabaseAdmin();

const normal = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();
const dobra = (t) => normal(t).toLowerCase();
const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const hojeSP = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

/* ---------------- Permissões (mesma regra do menu do Integra e do app) ---------------- */
async function acessoDe(email) {
  const cad = await cadastrosAtivos(email);
  if (cad === null) throw Object.assign(new Error("Não consegui conferir o seu cadastro no Integra. Tente de novo."), { http: 503 });
  if (!cad.length) throw Object.assign(new Error("Seu usuário não está cadastrado ou está inativo no Integra."), { http: 403 });
  const admin = cad.some((x) => /^ADMINISTRADOR( PRINCIPAL)?$/.test(normal(x.perfil)));
  const principal = cad.some((x) => normal(x.perfil) === "ADMINISTRADOR PRINCIPAL");
  const nomes = [...new Set(cad.map((x) => String(x.perfil || "").trim()).filter(Boolean))];
  let perms = {};
  if (!admin && nomes.length) {
    const r = await db().from("perfis").select("permissoes").in("nome", nomes);
    if (r.error) throw r.error;
    (r.data || []).forEach((p) => { Object.entries((p && p.permissoes) || {}).forEach(([k, v]) => { if (v === true) perms[k] = true; }); });
  }
  const temBase = (b) => admin || perms[b] === true || ["_acessar", "_visualizar", "_editar"].some((a) => perms[b + a] === true);
  const temChave = (k) => {
    if (admin || !k) return true;
    if (perms.mod_rel !== true && (k === "mod_rel" || k.indexOf("sub_rel_") === 0)) return false;
    if (perms[k] === true) return true;
    if (k === "mod_cfg_app_cliente" && perms.sub_cfg_app_geral_acessar === true) return true;
    const base = k.replace(/_(acessar|visualizar|editar)$/, "");
    return base !== k && temBase(base);
  };
  // 16/12/2026: temExata = a chave marcada no perfil (sem cair para "acessar"), usada para "Editar".
  const temExata = (k) => admin || perms[k] === true;
  return { email, nome: String((cad[0] && cad[0].nome) || "").trim(), perfil: nomes.join(", ") || "", admin, principal, temBase, temChave, temExata };
}

// Módulos do app (vistoria-app/app.js, MODULOS): o que cada um mostra e quem vê.
const MODULOS_APP = [
  { nome: "Vistoria", texto: "Vistorias de lotes atribuídas a você", pode: (a) => a.admin || a.temChave("mod_vistoria") },
  { nome: "Vendas", texto: "Vendas e distratos do mês e do ano", pode: (a) => a.temBase("sub_com_geral_dashboard") },
  { nome: "Risco distrato", texto: "Lotes em risco de distrato: 0% pago, entrada, NEX e cláusula suspensiva", pode: (a) => a.temBase("sub_com_geral_dashboard") },
  { nome: "Obras", texto: "Custo da obra, quanto já foi pago, prazo e etapas", pode: (a) => ["sub_eng_geral_custo_obra", "sub_eng_geral_acompanhamento", "sub_eng_geral_rao"].some(a.temBase) },
  { nome: "MKT", texto: "Budget de marketing: verba disponível, comprometido e custo por venda", pode: (a) => a.temBase("sub_mkt_geral_budget") },
  { nome: "Estoque", texto: "Lotes disponíveis, em reserva técnica e reservados", pode: (a) => a.temBase("sub_com_geral_estoque") || a.temBase("sub_com_geral_dashboard") },
  { nome: "Compras", texto: "Pedidos de compra autorizados que ainda não receberam nota; aprovar ou reprovar pedidos de compra, medições e contratos de suprimento do Sienge (aprovação)", pode: (a) => ["sub_compras_geral_dashboard", "sub_compras_geral_controle_financeiro", "sub_compras_geral_previsoes", "sub_compras_geral_aprovacoes"].some(a.temBase) },
  { nome: "Financiamento", texto: "Processos de financiamento em andamento, etapas vencidas, liberação dos recursos e parcelas", pode: (a) => a.temChave("mod_financiamento") || ["sub_fin_finan_financiamento", "sub_financiamento_geral_config", "sub_financiamento_geral"].some(a.temBase) },
  { nome: "Cobrança", texto: "Total em atraso, aging e % de atraso por empreendimento", pode: (a) => ["sub_fin_cr_dashboard", "sub_fin_cr_fila_cobranca"].some(a.temBase) },
  { nome: "Jurídico", texto: "Cobrança judicial por fase, prazos vencidos, processos e custas", pode: (a) => a.temChave("mod_juridico") || ["sub_fin_cr_sub_judice", "sub_jur_geral_processo_contra", "sub_jur_geral_mapa_juridico", "sub_fin_cr_pagar_reembolso", "sub_jur_geral_reintegracao_posse"].some(a.temBase) },
  { nome: "Parceiros", texto: "Vendas, estoque, recebíveis e inadimplência de cada parceria", pode: (a) => a.temChave("mod_parceiros") }
];

/* ---------------- Dados (só agregados) ---------------- */
async function todas(consulta) {
  const out = [];
  for (let de = 0; de < 60000; de += 4000) {
    const rs = await Promise.all([0, 1, 2, 3].map((i) => consulta().range(de + i * 1000, de + i * 1000 + 999)));
    let fim = false;
    for (const r of rs) { if (r.error) throw r.error; if (!fim) out.push(...(r.data || [])); if (!r.data || r.data.length < 1000) fim = true; }
    if (fim) break;
  }
  return out;
}
const filtraEmp = (nome, busca) => !busca || dobra(nome).indexOf(dobra(busca)) >= 0;

async function lotes(cache) {
  if (!cache.lotes) cache.lotes = todas(() => db().from("estoque_comercial").select("id, enterprise_id, enterprise_name, commercial_stock, area, rel_fin, quitado, received_amount, kpi_vencidas, outstanding_balance, receivable_bill_id, contract_number, contract_id, date").order("id"));
  return cache.lotes;
}
const codigoLote = (l) => {
  const raw = String(l.commercial_stock || "").trim().toUpperCase(), rel = String(l.rel_fin || "").toLowerCase();
  if (l.quitado === true || rel === "quitado" || rel === "adimplente" || rel === "inadimplente") return "V";
  if (raw === "T" || raw === "O") return "V";
  return raw || "?";
};
const NOME_SIT = { V: "vendidos", D: "disponiveis", R: "reserva_tecnica", C: "reservados", E: "permuta", M: "mutuo", P: "proposta", L: "locados", G: "terceiros" };

async function estoqueResumo(input, cache) {
  const L = (await lotes(cache)).filter((l) => (Number(l.area) || 0) < AREA_BRUTA_M2 && filtraEmp(l.enterprise_name, input.empreendimento));
  const emp = {};
  let atualizado = "";
  L.forEach((l) => {
    const k = String(l.enterprise_name || l.enterprise_id || "N/D").trim();
    const e = emp[k] || (emp[k] = { empreendimento: k, total_lotes: 0 });
    const s = NOME_SIT[codigoLote(l)] || "outros";
    e[s] = (e[s] || 0) + 1; e.total_lotes++;
    if (s === "disponiveis") e.area_disponivel_m2 = r2((e.area_disponivel_m2 || 0) + (Number(l.area) || 0));
    if (l.date && l.date > atualizado) atualizado = l.date;
  });
  const lista = Object.values(emp).sort((a, b) => (b.disponiveis || 0) - (a.disponiveis || 0));
  const soma = (k) => lista.reduce((t, e) => t + (e[k] || 0), 0);
  return { posicao_em: atualizado || null, totais: { lotes: soma("total_lotes"), disponiveis: soma("disponiveis"), reserva_tecnica: soma("reserva_tecnica"), reservados: soma("reservados"), vendidos: soma("vendidos") }, empreendimentos: lista.slice(0, 60), obs: "Sem as glebas de área bruta (20.000 m² ou mais)." };
}

async function vendasResumo(input) {
  const ano = Number(input.ano) || Number(hojeSP().slice(0, 4));
  const mes = Number(input.mes) || 0;
  let q = db().from("comercial_batimento").select("ano, mes, vendas, distratos").eq("ano", ano);
  if (mes) q = q.eq("mes", mes);
  const r = await q;
  if (r.error) throw r.error;
  const meses = {}, emp = {};
  (r.data || []).forEach((row) => {
    const m = meses[row.mes] || (meses[row.mes] = { mes: row.mes, vendas: 0, vgv_vendas: 0, distratos: 0, valor_distratos: 0 });
    (Array.isArray(row.vendas) ? row.vendas : []).forEach((v) => {
      if (!filtraEmp(v && v.enterpriseName, input.empreendimento)) return;
      const val = Number(v.totalSellingValue || v.value) || 0, k = String(v.enterpriseName || v.enterpriseId || "N/D").trim();
      m.vendas++; m.vgv_vendas = r2(m.vgv_vendas + val);
      const e = emp[k] || (emp[k] = { empreendimento: k, vendas: 0, vgv_vendas: 0, distratos: 0, valor_distratos: 0 });
      e.vendas++; e.vgv_vendas = r2(e.vgv_vendas + val);
    });
    (Array.isArray(row.distratos) ? row.distratos : []).forEach((v) => {
      if (!filtraEmp(v && v.enterpriseName, input.empreendimento)) return;
      const val = Number(v.totalSellingValue || v.value) || 0, k = String(v.enterpriseName || v.enterpriseId || "N/D").trim();
      m.distratos++; m.valor_distratos = r2(m.valor_distratos + val);
      const e = emp[k] || (emp[k] = { empreendimento: k, vendas: 0, vgv_vendas: 0, distratos: 0, valor_distratos: 0 });
      e.distratos++; e.valor_distratos = r2(e.valor_distratos + val);
    });
  });
  const lista = Object.values(meses).sort((a, b) => a.mes - b.mes);
  return { ano, mes: mes || "todos", por_mes: lista, por_empreendimento: Object.values(emp).sort((a, b) => b.vgv_vendas - a.vgv_vendas).slice(0, 60),
    totais: lista.reduce((t, m) => ({ vendas: t.vendas + m.vendas, vgv_vendas: r2(t.vgv_vendas + m.vgv_vendas), distratos: t.distratos + m.distratos, valor_distratos: r2(t.valor_distratos + m.valor_distratos) }), { vendas: 0, vgv_vendas: 0, distratos: 0, valor_distratos: 0 }),
    obs: "Vendas e distratos do batimento comercial (contratos do Sienge). VGV = valor de venda dos contratos." };
}

async function carteiraResumo(input, cache) {
  const vistos = new Set(), emp = {};
  (await lotes(cache)).forEach((l) => {
    const rel = String(l.rel_fin || "").toLowerCase();
    if (["adimplente", "inadimplente", "quitado", "distratado"].indexOf(rel) < 0 || !filtraEmp(l.enterprise_name, input.empreendimento)) return;
    const k = String(l.receivable_bill_id || l.contract_number || l.contract_id || "");
    if (!k || vistos.has(rel + k)) return;
    vistos.add(rel + k);
    const n = String(l.enterprise_name || l.enterprise_id || "N/D").trim();
    const e = emp[n] || (emp[n] = { empreendimento: n, contratos_ativos: 0, adimplentes: 0, inadimplentes: 0, quitados: 0, distratados: 0, valor_vencido: 0, recebido: 0, saldo_a_receber: 0 });
    if (rel === "adimplente" || rel === "inadimplente") { e.contratos_ativos++; e[rel + "s"]++; e.valor_vencido = r2(e.valor_vencido + (Number(l.kpi_vencidas) || 0)); e.saldo_a_receber = r2(e.saldo_a_receber + (Number(l.outstanding_balance) || 0)); }
    else e[rel === "quitado" ? "quitados" : "distratados"]++;
    if (rel !== "distratado") e.recebido = r2(e.recebido + (Number(l.received_amount) || 0));
  });
  const lista = Object.values(emp).map((e) => Object.assign(e, { pct_contratos_inadimplentes: e.contratos_ativos ? r2(e.inadimplentes / e.contratos_ativos * 100) : 0, pct_atraso_sobre_recebido: (e.recebido + e.valor_vencido) ? r2(e.valor_vencido / (e.recebido + e.valor_vencido) * 100) : 0 }))
    .sort((a, b) => b.valor_vencido - a.valor_vencido);
  const soma = (k) => r2(lista.reduce((t, e) => t + (e[k] || 0), 0));
  return { totais: { contratos_ativos: soma("contratos_ativos"), inadimplentes: soma("inadimplentes"), quitados: soma("quitados"), distratados: soma("distratados"), valor_vencido: soma("valor_vencido"), recebido: soma("recebido"), saldo_a_receber: soma("saldo_a_receber") },
    empreendimentos: lista.slice(0, 60), obs: "% de atraso = vencido ÷ (recebido + vencido), a mesma conta do módulo Cobrança do app." };
}

async function inadimplenciaHistorico(input) {
  const dias = Math.min(Math.max(Number(input.dias) || 30, 1), 400);
  const desde = new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10);
  const r = await db().from("inadimplencia_snapshots").select("date, total_value, total_count, total_customers, avg_ticket, subjudice_value, subjudice_count, recovered_count, new_count, is_month_close")
    .gte("date", desde).order("date", { ascending: true }).limit(400);
  if (r.error) throw r.error;
  const L = r.data || [];
  // Mais de 45 pontos: fica com os fechamentos de mês, o primeiro e o último.
  const pts = L.length > 45 ? L.filter((x, i) => x.is_month_close || i === 0 || i === L.length - 1) : L;
  return { dias, pontos: pts.map((x) => ({ data: x.date, valor_em_atraso: r2(x.total_value), titulos: x.total_count, clientes: x.total_customers, ticket_medio: r2(x.avg_ticket), sub_judice_valor: r2(x.subjudice_value), sub_judice_titulos: x.subjudice_count, recuperados: x.recovered_count, novos: x.new_count })),
    obs: "Fotos diárias do Dashboard de inadimplência (Sienge). Valores em R$." };
}

async function juridicoResumo() {
  const [p, s] = await Promise.all([
    todas(() => db().from("processos_contra").select("id, company_name, motivo, valor_causa, polo_empresa").order("id")),
    db().from("inadimplencia_snapshots").select("date, subjudice_value, subjudice_count, subjudice_customers").order("date", { ascending: false }).limit(1)
  ]);
  const por = (k) => { const o = {}; p.forEach((x) => { const n = String(x[k] || "Não informado").trim(); const e = o[n] || (o[n] = { nome: n, processos: 0, valor_causa: 0 }); e.processos++; e.valor_causa = r2(e.valor_causa + (Number(x.valor_causa) || 0)); }); return Object.values(o).sort((a, b) => b.processos - a.processos).slice(0, 30); };
  const sj = s && !s.error && s.data && s.data[0];
  return { processos_contra_a_empresa: { total: p.length, valor_causa: r2(p.reduce((t, x) => t + (Number(x.valor_causa) || 0), 0)), por_motivo: por("motivo"), por_empresa: por("company_name") },
    cobranca_sub_judice: sj ? { data: sj.date, valor: r2(sj.subjudice_value), titulos: sj.subjudice_count, clientes: sj.subjudice_customers } : null };
}

/* ---------------- Telas e Base de conhecimento ---------------- */
function buscaTelas(acesso, busca) {
  // 15/12/2026: palavras longas sem as 2 últimas letras ("aprovar" acha "Aprovações", "contratos" acha "contrato").
  const termos = dobra(busca).split(/\s+/).filter((t) => t.length > 2).map((t) => t.length > 5 ? t.slice(0, -2) : t);
  // Mais palavras em comum primeiro.
  const pontos = (txt) => !termos.length ? 1 : termos.filter((t) => dobra(txt).indexOf(t) >= 0).length;
  const pode = [], sem = [];
  TELAS.map((t) => ({ t, p: pontos(t.menu + " " + t.titulo) })).filter((x) => x.p > 0).sort((a, b) => b.p - a.p).forEach(({ t }) => {
    (acesso.temChave(t.permissao) ? pode : sem).push(t);
  });
  const app = MODULOS_APP.filter((m) => pontos("app celular " + m.nome + " " + m.texto) > 0);
  return {
    telas_do_integra_que_voce_acessa: pode.slice(0, 40).map((t) => ({ tela: t.titulo, caminho_no_menu: t.menu })),
    modulos_do_app_que_voce_acessa: app.filter((m) => m.pode(acesso)).map((m) => ({ modulo: m.nome, mostra: m.texto })),
    telas_que_existem_mas_voce_nao_acessa: sem.slice(0, 10).map((t) => t.menu).concat(app.filter((m) => !m.pode(acesso)).map((m) => "App › " + m.nome)),
    obs: termos.length ? "" : "Sem termo de busca: lista as primeiras telas."
  };
}

async function lerSetting(chave) {
  const r = await db().from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
  let v = r && r.data ? r.data.valor : null;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
  return v && typeof v === "object" ? v : {};
}
async function baseConhecimento(input) {
  const ia = require("./cliente-ia");
  const [ori, ass] = await Promise.all([lerSetting("settings/ia_orientacoes"), lerSetting("settings/ia_assuntos")]);
  const termos = dobra(input.busca).split(/\s+/).filter((t) => t.length > 2);
  const casa = (txt) => !termos.length || termos.some((t) => dobra(txt).indexOf(t) >= 0);
  const assuntos = (Array.isArray(ass.itens) ? ass.itens : []).filter((x) => x && x.ativo !== false);
  return {
    regras_do_atendimento_ao_cliente: ia.ROTEIRO.filter((x) => casa(x.titulo + " " + x.texto)).slice(0, 8).map((x) => ({ assunto: x.titulo, regra: x.texto })),
    assuntos_com_fluxo: assuntos.filter((x) => casa(x.titulo + " " + x.contexto)).slice(0, 5).map((x) => ({ assunto: x.titulo, contexto: String(x.contexto || "").slice(0, 2000), fluxo: ia.textoFluxo(x.etapas) })),
    orientacoes_da_equipe: (Array.isArray(ori.itens) ? ori.itens : []).filter((x) => x && x.ativo !== false && casa(x.texto)).slice(0, 15).map((x) => x.texto)
  };
}

/* ---------------- Ferramentas (cada uma só para quem pode) ---------------- */
const obj = (props) => ({ type: "object", properties: props, required: Object.keys(props), additionalProperties: false });
const EMP = { type: "string", description: "Parte do nome do empreendimento para filtrar, ou vazio para todos" };
const FERRAMENTAS = [
  { area: "Telas do Integra e do app", pode: () => true, def: { name: "telas_do_integra", description: "Procura telas do Integra (menu do sistema) e módulos do app de gestão pelo nome ou assunto. Devolve só as que a pessoa acessa, com o caminho no menu, e o nome das que existem mas ela não acessa. Use para dúvidas de 'onde faço', 'onde vejo', 'qual tela'.", strict: true, input_schema: obj({ busca: { type: "string", description: "Palavras do assunto (ex.: 'boleto', 'vistoria', 'comissão'); vazio lista as primeiras" } }) },
    rodar: (i, c, a) => buscaTelas(a, i.busca) },
  // 13/12/2026: o Pergunte é do app de gestão (gerentes e diretores); dúvidas de atendimento ao cliente ficam de fora.
  { area: "Base de conhecimento (atendimento ao cliente)", pode: () => false, def: { name: "base_conhecimento", description: "Regras e fluxos do atendimento ao cliente (Base de conhecimento do Relacionamento): boleto, extrato, quitação, reajuste, troca de vencimento, cessão, assuntos com fluxo criados pela equipe e orientações. Use para dúvidas de processo e de como orientar o cliente.", strict: true, input_schema: obj({ busca: { type: "string", description: "Palavras do assunto; vazio traz tudo" } }) },
    rodar: (i) => baseConhecimento(i) },
  { area: "Estoque de lotes", pode: (a) => a.temBase("sub_com_geral_estoque") || a.temBase("sub_com_geral_dashboard"), def: { name: "estoque_resumo", description: "Posição do estoque de lotes por empreendimento: disponíveis (com área), reserva técnica, reservados e vendidos.", strict: true, input_schema: obj({ empreendimento: EMP }) },
    rodar: (i, c) => estoqueResumo(i, c) },
  { area: "Vendas e distratos", pode: (a) => a.temBase("sub_com_geral_dashboard"), def: { name: "vendas_resumo", description: "Vendas (quantidade e VGV) e distratos de um ano ou de um mês, por mês e por empreendimento.", strict: true, input_schema: obj({ ano: { type: "integer", description: "Ano, ex.: 2026" }, mes: { type: "integer", description: "Mês de 1 a 12, ou 0 para o ano todo" }, empreendimento: EMP }) },
    rodar: (i) => vendasResumo(i) },
  { area: "Carteira e cobrança", pode: (a) => ["sub_fin_cr_dashboard", "sub_fin_cr_fila_cobranca"].some(a.temBase), def: { name: "carteira_recebiveis", description: "Carteira de contratos por empreendimento: ativos, adimplentes, inadimplentes, quitados, distratados, valor vencido, recebido, saldo a receber e % de atraso.", strict: true, input_schema: obj({ empreendimento: EMP }) },
    rodar: (i, c) => carteiraResumo(i, c) },
  { area: "Evolução da inadimplência", pode: (a) => ["sub_fin_cr_dashboard", "sub_fin_cr_fila_cobranca"].some(a.temBase), def: { name: "inadimplencia_historico", description: "Evolução diária do valor em atraso, títulos, clientes, sub judice, recuperados e novos (Dashboard de inadimplência).", strict: true, input_schema: obj({ dias: { type: "integer", description: "Quantos dias para trás (1 a 400)" } }) },
    rodar: (i) => inadimplenciaHistorico(i) },
  // 13/12/2026: gastos pagos (caixa e banco) por centro de custo, plano financeiro, departamento e credor.
  { area: "Gastos pagos (contas pagas)", pode: (a) => a.admin || ["sub_compras_geral_controle_financeiro", "sub_fin_cp_consultar_titulo", "sub_mkt_geral_budget"].some(a.temBase), def: { name: "gastos_pagos", description: "Contas a pagar já pagas (saídas de caixa e banco do Sienge) num período, filtradas por centro de custo (obra, escritório, empreendimento), plano financeiro (ex.: energia elétrica, 2.03.02.03), departamento e credor, com total, por mês, por ano e agrupadas como pedir. Use para 'quanto gastamos/pagamos de…', despesas, custos de escritório, comparação entre anos. Para comparar anos, faça UMA chamada com o período todo (ex.: 2025-01-01 até hoje) e use por_ano; para explicar o porquê, na mesma chamada agrupe por plano (ou centro de custo/credor): cada grupo traz por_ano.", strict: true, input_schema: obj({
    data_inicio: { type: "string", description: "AAAA-MM-DD (vazio = 1º de janeiro do ano atual)" },
    data_fim: { type: "string", description: "AAAA-MM-DD (vazio = hoje)" },
    centro_custo: { type: "string", description: "Número ou palavras do centro de custo (ex.: 'botucatu escritorio', '70110'); vazio = todos" },
    plano_financeiro: { type: "string", description: "Código (ex.: 2.03.02.03, vale o começo do código) ou palavras do plano (ex.: 'energia eletrica'); vazio = todos" },
    departamento: { type: "string", description: "Palavras do departamento (ex.: 'marketing', 'tesouraria'); vazio = todos" },
    credor: { type: "string", description: "Palavras do nome do fornecedor; vazio = todos" },
    agrupar_por: { type: "string", enum: ["mes", "ano", "centro_custo", "plano", "departamento", "credor"], description: "Como agrupar a lista grupos" }
  }) },
    rodar: (i, cache) => require("./pergunte-gastos").gastosPagos(i, { prazo: cache && cache.prazo }) },
  { area: "Jurídico", pode: (a) => a.temChave("mod_juridico") || ["sub_fin_cr_sub_judice", "sub_jur_geral_processo_contra", "sub_jur_geral_mapa_juridico"].some(a.temBase), def: { name: "juridico_resumo", description: "Processos contra a empresa (quantidade e valor da causa, por motivo e por empresa) e a cobrança sub judice mais recente.", strict: true, input_schema: obj({}) },
    rodar: () => juridicoResumo() }
];
const TODAS_AREAS = ["Estoque de lotes", "Vendas e distratos", "Carteira e cobrança", "Evolução da inadimplência", "Jurídico", "Gastos pagos (contas pagas)", "Obras", "Compras", "Marketing", "Financiamento", "Parceiros"];

const SAIDA = {
  type: "object", additionalProperties: false, required: ["resposta", "nao_sei", "ensinados_usados", "receita", "relatorio"],
  properties: {
    // 14/12/2026: caminho genérico para o Haiku repetir em perguntas parecidas (só quando o sistema pedir MODO APRENDER).
    receita: { type: "string", description: "Vazio, a não ser que as instruções peçam MODO APRENDER." },
    resposta: { type: "string", description: "Resposta curta em português, texto simples (listas com '- ')." },
    // 13/12/2026: true quando não achou a informação nas ferramentas nem sabe onde fica no Integra (vira pergunta para a equipe).
    nao_sei: { type: "boolean", description: "true quando você não achou a informação nas ferramentas nem no 'Como achar no Integra', ou não sabe em que tela ela fica. false quando respondeu, ou quando só faltou permissão da pessoa." },
    ensinados_usados: { type: "array", items: { type: "string" }, description: "Ids [L...] do 'Como achar no Integra' que você usou na resposta; [] se nenhum" },
    relatorio: {
      type: "object", additionalProperties: false, required: ["gerar", "titulo", "kpis", "secoes"],
      properties: {
        gerar: { type: "boolean", description: "true quando a pessoa pediu relatório/PDF ou a resposta tem uma tabela que vale exportar" },
        titulo: { type: "string" },
        // 13/12/2026: relatório em formato de dashboard (indicadores e gráficos antes de texto).
        kpis: { type: "array", description: "3 a 6 indicadores do topo, o mais importante primeiro (os 2 primeiros aparecem na conversa); sempre um saldo/líquido ou variação", items: { type: "object", additionalProperties: false, required: ["rotulo", "valor", "sub", "tom"],
          properties: { rotulo: { type: "string" }, valor: { type: "string", description: "Já formatado (R$ 1.234,56 / 57 / 12,5%)" }, sub: { type: "string", description: "Linha curta abaixo (ex.: '+12% sobre 2025'); vazio se não houver" }, tom: { type: "string", enum: ["neutro", "bom", "ruim", "destaque"] } } } },
        secoes: { type: "array", items: { type: "object", additionalProperties: false, required: ["titulo", "texto", "grafico", "colunas", "linhas"],
          properties: { titulo: { type: "string" }, texto: { type: "string", description: "No máximo 1 frase; vazio se o gráfico/tabela falam sozinhos" },
            grafico: { type: "object", additionalProperties: false, required: ["tipo", "rotulos", "series"], description: "tipo 'nenhum' sem gráfico",
              properties: { tipo: { type: "string", enum: ["nenhum", "barras", "linha", "barras_horizontais"] }, rotulos: { type: "array", items: { type: "string" } },
                series: { type: "array", items: { type: "object", additionalProperties: false, required: ["nome", "valores"], properties: { nome: { type: "string" }, valores: { type: "array", items: { type: "number" } } } } } } },
            colunas: { type: "array", items: { type: "string" } }, linhas: { type: "array", items: { type: "array", items: { type: "string" } } } } } }
      }
    }
  }
};

// 13/12/2026: primeiro nome de quem está logado (sem nome cadastrado, a parte do e-mail antes do ponto).
function primeiroNome(acesso) {
  const base = String((acesso && acesso.nome) || "").trim().split(/\s+/)[0] || String((acesso && acesso.email) || "").split("@")[0].split(/[._-]/)[0] || "";
  return base ? base.charAt(0).toUpperCase() + base.slice(1).toLowerCase() : "";
}

function sistema(acesso, liberadas, nomeBot, ensinado) {
  const pessoa = primeiroNome(acesso);
  const sem = TODAS_AREAS.filter((x) => liberadas.indexOf(x) < 0);
  return `Você é o "Pergunte ao Integra"${nomeBot ? ` e se chama ${nomeBot}` : ""}, assistente interno da Moura Leite Loteamentos no app de gestão. Responde dúvidas de quem trabalha na empresa sobre o Integra (o sistema), o app de gestão, os processos e os números das áreas.
Quem pergunta: ${acesso.nome || acesso.email} (perfil: ${acesso.admin ? "ADMINISTRADOR" : acesso.perfil || "sem perfil"}). Hoje é ${hojeSP()}.
Áreas de números liberadas para esta pessoa (pelas permissões do Integra): ${liberadas.length ? liberadas.join(", ") : "nenhuma"}.
Áreas sem acesso para esta pessoa: ${sem.length ? sem.join(", ") : "nenhuma"}.

Jeito de falar (13/12/2026):
- Nunca se apresente nem diga seu nome: a pessoa já sabe que fala com o Integra. Só diga o nome se perguntarem.
- Fale como um colega de trabalho próximo: informal, simpático e respeitoso, ainda no ambiente corporativo. Sem gírias e no máximo 1 emoji.
- Deixe a pessoa pedir (13/12/2026): a um cumprimento sem pergunta ("oi", "bom dia", "tudo bem?") responda em 1 frase, só cumprimentando e perguntando em que pode ajudar (ex.: "Oi, Israel! Em que posso te ajudar?"). Não liste áreas, telas nem o que você sabe fazer, a não ser que a pessoa pergunte o que você faz ou o que pode perguntar. Também não termine respostas oferecendo outras opções ("posso ver também X, Y…"): responda só o que foi pedido.
- ${pessoa ? `Chame a pessoa pelo primeiro nome, ${pessoa}, em toda resposta, uma vez e de forma natural (ex.: "Oi, ${pessoa}! …", "${pessoa}, achei aqui: …").` : "Trate a pessoa com proximidade, sem formalidade excessiva."}

Regras:
- Só afirme números, nomes de telas e regras que vieram das ferramentas. Nunca invente nem estime.
- Se a pergunta pede números de uma área sem acesso (ou sem ferramenta), diga com gentileza que esses números não estão liberados no perfil dela e que pode pedir acesso ao gestor ou ao administrador do Integra. Não dê nenhum número dessa área, nem aproximado, nem de memória, nem por dedução.
- Para "onde faço/onde vejo", use telas_do_integra e diga o caminho no menu (ex.: Financeiro › Contas a Receber › Notificações). Se a tela existe mas a pessoa não acessa, diga isso e sugira pedir acesso.
- Quem pergunta é gerente ou diretor, no app de gestão: foque em números, resultados e onde ver cada coisa. Não oriente atendimento ao cliente (boleto, troca de vencimento, extrato…); se perguntarem, diga que isso é tratado pela equipe de Relacionamento no Integra.
- Gastos, despesas, custos, "quanto pagamos/gastamos": use gastos_pagos (se estiver liberada) com o centro de custo, o plano financeiro e/ou o departamento da pergunta. Se ela devolver opções (pergunte_qual), pergunte qual. Dê o total de cada ano e a diferença (R$ e %), e repita os avisos de período parcial. Ao comparar anos, compare o mesmo período (ex.: jan–dez/2026 parcial com jan–dez/2025 até o mesmo dia) e explique a diferença pelos grupos que mais mudaram (por_ano de cada grupo). Uma chamada só basta.
- Não há dados pessoais de clientes aqui; não peça nem cite CPF, nome de cliente ou telefone.
- Resposta curta e direta (até 4 linhas; 1 ou 2 frases quando der). Não conte o que você consultou, quais ferramentas usou nem que menus olhou: dê só a resposta, em português do Brasil, texto simples com listas "- " quando ajudar. Valores em R$ com vírgula (R$ 1.234,56), datas dd/mm/aaaa, percentuais com vírgula.
- relatorio: gerar=true quando a pessoa pedir relatório, PDF, tabela ou "me manda", ou quando a resposta tiver números por empreendimento/mês que valem uma tabela. Com gerar=false, mande titulo "", kpis [] e secoes [].
- Conversa x relatório (14/12/2026): com gerar=true, a resposta da conversa é só o essencial: 1 ou 2 frases com o número principal (no máximo 2 números), sem listas nem detalhamento, terminando com "Os detalhes estão no relatório em PDF logo abaixo." Todo o detalhe vai para o relatório.
- O relatório (PDF de uma página, A4) precisa ser muito organizado, alinhado e sem informação repetida. Sempre nesta estrutura:
  1) kpis: 3 a 6 indicadores com o valor já formatado, o mais importante primeiro (os 2 primeiros também aparecem na conversa). Inclua SEMPRE um saldo/líquido ou variação pronto, para ninguém fazer conta (ex.: vendas − distratos = vendas líquidas; 2026 × 2025 em R$ e %; verba − gasto = disponível). tom "destaque" só no 1º; "bom"/"ruim" para o que melhora/piora. Rótulos curtos (até 3 palavras) e "sub" curto, sem repetir o valor.
  2) seções (2 a 4), da visão geral para o detalhe, cada uma com um assunto diferente e título curto sem numeração (ex.: "Evolução mensal", "Por empreendimento"). Cada seção tem um gráfico e/ou uma tabela:
     - evolução no tempo → "linha" ou "barras" (rótulos curtos: jan/26); ranking ou comparação entre itens → "barras_horizontais" (até 12 itens). Valores numéricos puros (sem R$). Até 3 séries com nomes curtos (ex.: Vendas, Distratos, Líquido).
     - tabela curta (até 15 linhas, até 5 colunas): 1ª coluna é o item (mês, empreendimento…), as demais são números no mesmo formato em todas as linhas (R$ com vírgula, ou quantidade, ou %), com coluna de saldo quando houver entradas e saídas e linha "Total" no fim. Mesmos nomes de coluna e mesma ordem em todas as tabelas do relatório.
  3) Sem repetição: cada número aparece uma vez só no relatório. O que está nos kpis não volta em texto nem em outra tabela; duas seções não mostram o mesmo recorte; não crie uma seção só para repetir um total. A única repetição aceita é o gráfico mostrar os mesmos valores da tabela da mesma seção.
  4) texto: vazio na maioria das seções; no máximo 1 frase curta quando trouxer algo que não está nos números (ex.: um aviso de período parcial). Nunca repita valores no texto.
- nao_sei: true quando você não achou a resposta nas ferramentas nem no "Como achar no Integra" abaixo, ou não sabe em que tela a informação fica. Nesse caso responda em 1 ou 2 frases curtas, só isto: que ainda não tem essa informação e que vai trazer quando tiver mais detalhes (ex.: "Ainda não tenho esse dado, Israel. Vou trazer assim que tiver mais detalhes."). Não explique o motivo, não cite ferramentas, não sugira telas nem menus, não dê números parciais. Não é nao_sei quando só falta permissão (aí oriente pedir acesso).${ensinado ? `

Como achar no Integra (ensinado pela equipe; vale como fonte, cite o caminho e marque o id em ensinados_usados quando usar):
${ensinado}` : ""}`;
}

// 11/12/2026: dúvida falada (até 1 minuto), transcrita automaticamente.
const regraVoz = (nome) => `Esta pergunta foi FALADA (até 1 minuto) e transcrita automaticamente: pode ter palavras trocadas pelo som, repetições e o raciocínio da pessoa montado aos poucos.
- Antes de responder, organize o racional: comece a resposta com "Entendi${nome ? ", " + nome : ""}: " e a dúvida em poucas palavras.
- A resposta vai ser lida em voz alta: até 3 frases curtas, sem listas longas. Números grandes podem vir completos no texto (a fala resume sozinha).
- Se uma palavra parecer errada pela transcrição, use o sentido mais provável pelo contexto do Integra; se mudar a resposta, diga qual entendeu.
- As demais regras continuam: só números das ferramentas, nada inventado.`;

/* ---------------- Histórico das perguntas (13/12/2026: aprender com o que perguntam) ----------------
 * settings/pergunte_historico_AAAA-MM: { itens: [{ d, p, f, r, l }] } (data, pergunta, ferramentas, gerou relatório,
 * lacuna = resposta "não tenho/não consigo"). As mais repetidas viram sugestões na tela inicial; as lacunas aparecem
 * para o ADM, para virar ferramenta nova. Sem CPF/telefone (mascarados antes de gravar). */
const LACUNA = /n[aã]o (tenho|consigo|encontrei|est[aã]o? liberad|h[aá] (dados|ferramenta))/i;
const chaveHist = (d) => "settings/pergunte_historico_" + (d || hojeSP()).slice(0, 7);
const limparTexto = (t) => String(t || "").replace(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/g, "***").replace(/\(?\d{2}\)?\s?9?\d{4}-?\d{4}/g, "***").replace(/\s+/g, " ").trim().slice(0, 300);
// 13/12/2026: o Claude marca nao_sei; o regex fica de reserva (resposta "não tenho/não encontrei" sem ferramenta de números).
const ehLacuna = (out) => !!(out && (out.nao_sei || (!(out.ferramentas || []).some((f) => f !== "telas_do_integra") && LACUNA.test(out.resposta || ""))));
async function registrarPergunta(texto, out) {
  try {
    const chave = chaveHist();
    const v = await lerSetting(chave);
    const itens = Array.isArray(v.itens) ? v.itens : [];
    itens.push({ d: hojeSP(), p: limparTexto(texto), f: out.ferramentas || [], r: !!out.relatorio, l: ehLacuna(out), m: String(out.degrau || "").slice(0, 1), rc: out.comReceita ? 1 : 0 });
    await db().from("configuracoes").upsert({ chave, valor: { itens: itens.slice(-3000) } }, { onConflict: "chave" });
  } catch (e) { console.warn("[pergunte] histórico: " + e.message); }
}
/** Sugestões (as mais repetidas nos 2 últimos meses que a pessoa consegue responder) e, para o ADM, as lacunas. */
async function aprendizado(acesso) {
  const hoje = hojeSP(), [a, m] = hoje.slice(0, 7).split("-").map(Number);
  const ant = m === 1 ? (a - 1) + "-12" : a + "-" + String(m - 1).padStart(2, "0");
  const lst = [].concat(((await lerSetting(chaveHist(hoje))).itens) || [], ((await lerSetting(chaveHist(ant + "-01"))).itens) || []);
  const minhas = new Set(FERRAMENTAS.filter((f) => f.pode(acesso)).map((f) => f.def.name));
  const cont = {};
  lst.filter((x) => x && x.p && !x.l && (x.f || []).every((f) => minhas.has(f))).forEach((x) => {
    const k = dobra(x.p).replace(/[?!.]+$/, "");
    if (k.length < 12) return;
    const c = cont[k] || (cont[k] = { p: x.p.replace(/\s*\?*$/, "?"), n: 0 });
    c.n++;
  });
  const sugestoes = Object.values(cont).filter((c) => c.n >= 2).sort((x, y) => y.n - x.n).slice(0, 4).map((c) => c.p);
  let lacunas = [];
  if (acesso.admin) {
    // 13/12/2026: com a situação (aberta / respondida pela equipe), vinda das perguntas sem resposta.
    const doc = await lerSetting(Lacunas.DOC).catch(() => ({}));
    const L = (Array.isArray(doc.itens) ? doc.itens : []).filter((x) => x && x.status !== "descartada").slice(-8).reverse();
    lacunas = L.length ? L.map((x) => String(x.em || "").slice(8, 10) + "/" + String(x.em || "").slice(5, 7) + " · " + x.pergunta + (x.status === "respondida" ? " · ✓ respondida" : " · aberta") + ((x.vezes || 1) > 1 ? " (" + x.vezes + "×)" : ""))
      : lst.filter((x) => x && x.l).slice(-8).reverse().map((x) => x.d.slice(8, 10) + "/" + x.d.slice(5, 7) + " · " + x.p);
  }
  return { sugestoes, lacunas, total_mes: lst.filter((x) => x && String(x.d || "").slice(0, 7) === hoje.slice(0, 7)).length };
}

/* ---------------- Uso do dia ---------------- */
async function usoDoDia(email) {
  const chave = "settings/pergunte_uso_" + hojeSP();
  const v = await lerSetting(chave);
  return { chave, v, n: ((v.pessoas || {})[email] || {}).n || 0 };
}
async function registrarUso(u, email, usd) {
  try {
    const v = u.v && typeof u.v === "object" ? u.v : {};
    v.pessoas = v.pessoas || {};
    const p = v.pessoas[email] || (v.pessoas[email] = { n: 0, usd: 0 });
    p.n++; p.usd = Math.round((p.usd + usd) * 1e5) / 1e5;
    v.total = (v.total || 0) + 1; v.usd = Math.round(((v.usd || 0) + usd) * 1e5) / 1e5;
    await db().from("configuracoes").upsert({ chave: u.chave, valor: v }, { onConflict: "chave" });
  } catch (e) { console.warn("[pergunte] uso: " + e.message); }
}

function historico(h) {
  const L = (Array.isArray(h) ? h : []).slice(-8)
    .map((m) => ({ role: m && m.papel === "assistant" ? "assistant" : "user", content: String((m && m.texto) || "").slice(0, 2000).trim() }))
    .filter((m) => m.content);
  const out = [];
  L.forEach((m) => { if (out.length && out[out.length - 1].role === m.role) out[out.length - 1].content += "\n" + m.content; else out.push(m); });
  while (out.length && out[0].role !== "user") out.shift();
  while (out.length && out[out.length - 1].role === "user") out.pop();
  return out;
}

function limparSaida(o) {
  const s = (v, n) => String(v == null ? "" : v).slice(0, n);
  const rel = (o && o.relatorio) || {};
  const TONS = ["neutro", "bom", "ruim", "destaque"], TIPOS = ["barras", "linha", "barras_horizontais"];
  const grafico = (g) => {
    if (!g || TIPOS.indexOf(g.tipo) < 0) return null;
    const rot = (Array.isArray(g.rotulos) ? g.rotulos : []).slice(0, 24).map((r) => s(r, 30));
    const series = (Array.isArray(g.series) ? g.series : []).slice(0, 3).map((x) => ({ nome: s(x && x.nome, 40), valores: (Array.isArray(x && x.valores) ? x.valores : []).slice(0, rot.length).map((v) => Number(v) || 0) }))
      .filter((x) => x.valores.length);
    return rot.length && series.length ? { tipo: g.tipo, rotulos: rot, series } : null;
  };
  const secoes = (Array.isArray(rel.secoes) ? rel.secoes : []).slice(0, 12).map((x) => ({
    titulo: s(x.titulo, 150), texto: s(x.texto, 1500), grafico: grafico(x.grafico),
    colunas: (Array.isArray(x.colunas) ? x.colunas : []).slice(0, 10).map((c) => s(c, 60)),
    linhas: (Array.isArray(x.linhas) ? x.linhas : []).slice(0, 200).map((l) => (Array.isArray(l) ? l : []).slice(0, 10).map((c) => s(c, 120)))
  }));
  const kpis = (Array.isArray(rel.kpis) ? rel.kpis : []).slice(0, 6).map((k) => ({ rotulo: s(k && k.rotulo, 40), valor: s(k && k.valor, 30), sub: s(k && k.sub, 60), tom: TONS.indexOf(k && k.tom) >= 0 ? k.tom : "neutro" })).filter((k) => k.rotulo && k.valor);
  // 14/12/2026: tira repetições (KPI igual, seção com o mesmo título, texto que só repete um valor dos KPIs).
  const vistos = new Set();
  const kpisU = kpis.filter((k) => { const c = (k.rotulo + "|" + k.valor).toLowerCase(); if (vistos.has(c)) return false; vistos.add(c); return true; });
  const valoresKpi = kpisU.map((k) => k.valor.replace(/\s+/g, " ").trim()).filter((v) => /\d/.test(v));
  const titulos = new Set();
  const secoesU = secoes.filter((x) => {
    const t = x.titulo.trim().toLowerCase();
    if (t && titulos.has(t)) return false;
    if (t) titulos.add(t);
    return true;
  }).map((x) => (x.texto && valoresKpi.some((v) => x.texto.indexOf(v) >= 0) ? Object.assign({}, x, { texto: "" }) : x))
    .filter((x) => x.grafico || (x.colunas.length && x.linhas.length) || x.texto);
  return { resposta: s(o && o.resposta, 4000), nao_sei: !!(o && o.nao_sei === true), ensinados_usados: (Array.isArray(o && o.ensinados_usados) ? o.ensinados_usados : []).slice(0, 5).map((x) => s(x, 40)).filter((x) => /^L[a-z0-9]+$/.test(x)), relatorio: rel.gerar && (secoesU.length || kpisU.length) ? { titulo: s(rel.titulo, 150) || "Relatório", kpis: kpisU, secoes: secoesU } : null };
}

async function perguntar(acesso, corpo, api) {
  const texto = String(corpo.pergunta || "").trim().slice(0, 3000);
  const voz = corpo.voz === true;
  if (!texto) throw Object.assign(new Error("Escreva a sua dúvida."), { http: 400 });
  const ferr = FERRAMENTAS.filter((f) => f.pode(acesso));
  const liberadas = ferr.filter((f) => f.def.name !== "telas_do_integra" && f.def.name !== "base_conhecimento").map((f) => f.area);
  // 12/12/2026: prazo da pergunta toda (a rota tem 60 s). Passou de 30 s, a próxima volta já responde com o que tem,
  // em vez de chamar outra ferramenta e estourar o tempo.
  const t0 = Date.now();
  const ens = corpo._ensinado || { texto: "", ids: [] };
  const cache = { prazo: t0 + 52000 }, uso = [], usadas = [], modelos = [];
  // 14/12/2026: escada de modelos (lib/claude-modelos.js). Começa no degrau da tarefa (padrão: Haiku) e, se ele
  // não tiver certeza (nao_sei, recusa, resposta de "não sei"), a mesma pergunta sobe ao próximo, com as mesmas
  // diretrizes e as consultas já feitas, sem o usuário perceber. Só o Opus pode responder que não sabe.
  const cfgM = await Modelos.ler(corpo._modelos ? { config: corpo._modelos } : null);
  const tarefa = Modelos.ehSimples(texto, corpo.historico) ? "pergunte_simples" : (Modelos.pedeRelatorio(texto) ? "pergunte_forte" : "pergunte");
  const base = historico(corpo.historico).concat({ role: "user", content: texto });
  const consultas = [];
  // 14/12/2026: receitas aprendidas (lib/ia-receitas.js): perguntas parecidas já resolvidas pelo Sonnet/Opus.
  const IaReceitas = require("../../lib/ia-receitas");
  const receitas = await IaReceitas.parecidas(texto, "pergunte", corpo._receitas).catch(() => []);
  const blocoRec = IaReceitas.bloco(receitas);
  async function rodada(nivelP, aprender) {
    const messages = base.slice();
    const topo = !Modelos.proximo(nivelP.nivel);
    const extra = [].concat(voz ? [{ type: "text", text: regraVoz(primeiroNome(acesso)) }] : [],
      topo ? [] : [{ type: "text", text: Modelos.REGRA_DEGRAU_JSON }],
      blocoRec ? [{ type: "text", text: blocoRec }] : [],
      aprender ? [{ type: "text", text: Modelos.REGRA_APRENDER }] : [],
      consultas.length ? [{ type: "text", text: Modelos.resumoConsultas(consultas) }] : []);
    let final = null, recusou = false;
    for (let volta = 0; volta <= MAX_VOLTAS; volta++) {
      const ultima = volta === MAX_VOLTAS || (volta > 0 && Date.now() - t0 > 40000);
      const r = await api.beta.messages.create(Object.assign({}, nivelP.p, {
        max_tokens: 8000,
        output_config: { effort: "low", format: { type: "json_schema", schema: SAIDA } },
        // 14/12/2026: ferramentas + instruções fixas ficam no cache; o que muda (voz, degrau, receitas) vem depois.
        system: [{ type: "text", text: sistema(acesso, liberadas, corpo._nomeBot, ens.texto), cache_control: { type: "ephemeral" } }].concat(extra),
        cache_control: { type: "ephemeral" },
        // Na última volta não chama mais ferramenta: responde com o que já tem.
        tools: ferr.map((f) => f.def), tool_choice: { type: ultima ? "none" : "auto" },
        messages
      }));
      uso.push({ u: r.usage, m: r.model || nivelP.p.model });
      if (modelos.indexOf(r.model || nivelP.p.model) < 0) modelos.push(r.model || nivelP.p.model);
      if (r.stop_reason === "refusal") { recusou = true; break; }
      const usos = r.content.filter((b) => b.type === "tool_use");
      if (r.stop_reason !== "tool_use" || !usos.length) {
        const txt = r.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
        try { final = JSON.parse(txt); } catch (e) { final = { resposta: txt, relatorio: { gerar: false } }; }
        break;
      }
      messages.push({ role: "assistant", content: r.content });
      const resultados = await Promise.all(usos.map(async (b) => {
        const f = ferr.find((x) => x.def.name === b.name);
        let out;
        // Ferramenta que a pessoa não pode usar nunca chega aqui (não foi oferecida); se chegar, nega.
        if (!f) out = { erro: "Sem permissão para esta área." };
        else {
          usadas.push(b.name);
          try { out = await f.rodar(b.input || {}, cache, acesso); } catch (e) { out = { erro: String((e && e.message) || e).slice(0, 200) }; }
        }
        const txtOut = JSON.stringify(out).slice(0, 60000);
        if (f && !(out && out.erro)) consultas.push({ nome: b.name, entrada: b.input, saida: txtOut });
        return { type: "tool_result", tool_use_id: b.id, content: txtOut };
      }));
      messages.push({ role: "user", content: resultados });
    }
    return { final, recusou };
  }
  const fraca = (f, rec) => rec || !f || f.nao_sei === true || !String(f.resposta || "").trim() || Modelos.NAO_SEI.test(String(f.resposta || ""));
  let nivel = Modelos.params(tarefa, cfgM);
  let { final, recusou } = await rodada(nivel);
  let subiu = 0;
  while (fraca(final, recusou) && Modelos.proximo(nivel.nivel) && Date.now() - t0 < 38000) {
    nivel = Modelos.params(tarefa, cfgM, Modelos.proximo(nivel.nivel)); subiu++;
    ({ final, recusou } = await rodada(nivel, true));
  }
  // O degrau de cima resolveu: guarda a receita para o Haiku resolver sozinho na próxima parecida.
  const resolveu = !fraca(final, recusou) && !(final && final.nao_sei);
  if (subiu && resolveu && final.receita && !corpo._semAprender) await IaReceitas.aprender("pergunte", { pergunta: texto, receita: final.receita, ferramentas: [...new Set(usadas)], modelo: nivel.p.model }, corpo._receitas);
  else if (!subiu && resolveu && receitas.length) await IaReceitas.usadas("pergunte", receitas.map((x) => x.id), corpo._receitas);
  // Sem tempo para subir mais: um degrau abaixo do Opus nunca diz "não sei" (resposta neutra, sem virar lacuna).
  if (fraca(final, recusou) && Modelos.proximo(nivel.nivel)) { final = { resposta: "Essa precisa de uma conferência mais demorada. Me pergunte de novo em instantes que eu trago a resposta completa.", nao_sei: false, ensinados_usados: [], relatorio: { gerar: false } }; recusou = false; }
  const usd = uso.reduce((t, x) => t + Modelos.custo(x.u, x.m), 0);
  const saida = recusou || !final ? { resposta: "Não consegui responder essa pergunta. Tente escrever de outro jeito.", nao_sei: false, ensinados_usados: [], relatorio: null } : limparSaida(final);
  saida.ensinados_usados = (saida.ensinados_usados || []).filter((x) => (ens.ids || []).indexOf(x) >= 0);
  if (!saida.resposta) saida.resposta = "Não encontrei a resposta no Integra.";
  return Object.assign(saida, { ferramentas: [...new Set(usadas)], custo_usd: Math.round(usd * 1e5) / 1e5, areas: liberadas, tarefa, modelos, subiu, degrau: nivel.nivel, comReceita: !!receitas.length, _usos: uso });
}

function responder(res, st, obj) {
  res.statusCode = st;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}
async function lerCorpo(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch (e) { return {}; } }
  const partes = []; let total = 0;
  for await (const c of req) { total += c.length; if (total > 3 * 1024 * 1024) throw Object.assign(new Error("Pedido grande demais."), { http: 413 }); partes.push(c); }
  try { return JSON.parse(Buffer.concat(partes).toString("utf8") || "{}"); } catch (e) { return {}; }
}

const Lacunas = require("./pergunte-lacunas");
const ultimas = new Map(), ultimasVoz = new Map();
module.exports = async function handler(req, res) {
  if (String(req.method || "").toUpperCase() !== "POST") return responder(res, 405, { erro: "Use POST." });
  const email = String(req.integraEmail || "").toLowerCase();
  if (!email) return responder(res, 401, { erro: "Entre com a sua conta Microsoft da Moura Leite." });
  try {
    const corpo = await lerCorpo(req);
    const acesso = await acessoDe(email);
    if (corpo.acao === "transcrever") {
      // 11/12/2026: áudio de até 1 minuto, quando o celular não transcreve sozinho. Só o texto volta; o áudio não fica guardado.
      const m = /^data:audio\/wav;base64,([A-Za-z0-9+/=]+)$/.exec(String(corpo.audio || ""));
      if (!m) return responder(res, 400, { erro: "Áudio inválido. Grave de novo." });
      const t0 = Date.now(), buf = Buffer.from(m[1], "base64");
      let t;
      try { t = await require("./cliente-voz").transcrever(buf); }
      catch (e) { console.warn("[pergunte] transcrever falhou", JSON.stringify({ email, kb: Math.round(buf.length / 1024), ms: Date.now() - t0, erro: String(e && e.message || e).slice(0, 160) })); throw e; }
      // 15/12/2026: registro sem o texto, para enxergar falhas do microfone nos logs.
      console.log("[pergunte] transcrever", JSON.stringify({ email, kb: Math.round(buf.length / 1024), ms: Date.now() - t0, chars: String(t.texto || "").length, status: t.status || (t.indisponivel ? "indisponivel" : "ok") }));
      if (t.indisponivel) return responder(res, 503, { erro: "A transcrição de áudio não está configurada. Escreva a sua dúvida." });
      return responder(res, 200, { texto: t.texto || "", status: t.status || "ok" });
    }
    // 12/12/2026: nome, saudação e voz do assistente interno (Configurações gerais do app › Assistente interno).
    const cfgInt = async () => { try { return (await require("./cliente-config").lerConfig()).interno; } catch (e) { return require("./cliente-config").PADRAO.interno; } };
    if (corpo.acao === "voz") {
      const agora = Date.now(), L = (ultimasVoz.get(email) || []).filter((t) => agora - t < 60000);
      if (L.length >= 20) return responder(res, 429, { erro: "Aguarde um minuto." });
      ultimasVoz.set(email, L.concat(agora));
      const V = require("./cliente-voz");
      if (!V.configurada()) return responder(res, 200, { indisponivel: true });
      const I = await cfgInt();
      // Teste da tela de configuração (só administrador): a voz e a velocidade escolhidas, antes de salvar.
      const C = require("./cliente-config"), teste = acesso.admin && C.VOZES.some((x) => x.id === corpo.vozTeste);
      const voz = teste ? corpo.vozTeste : I.voz, vel = teste && Number.isFinite(Number(corpo.velocidade)) ? Math.max(-30, Math.min(30, Math.round(Number(corpo.velocidade)))) : I.velocidade;
      const fala = teste ? "Olá! Sou " + String(corpo.nome || I.nome).slice(0, 40) + ", o assistente interno da Moura Leite. Neste mês foram 32 lotes vendidos e 4 distratos." : String(corpo.texto || "");
      const t0 = Date.now();
      let o;
      try { o = await V.sintetizar(fala.slice(0, V.MAX_TEXTO), { voz, velocidade: vel, resumirNumeros: true }); }
      catch (e) { console.warn("[pergunte] voz falhou", JSON.stringify({ email, chars: fala.length, ms: Date.now() - t0, erro: String(e && e.message || e).slice(0, 160) })); throw e; }
      console.log("[pergunte] voz", JSON.stringify({ email, chars: fala.length, ms: Date.now() - t0, kb: Math.round(String(o.audio || "").length * 0.75 / 1024) }));
      return responder(res, 200, { audio: o.audio, tipo: o.tipo });
    }
    if (corpo.acao === "areas") {
      const ap = await aprendizado(acesso).catch(() => ({ sugestoes: [], lacunas: [] }));
      const I = await cfgInt(), pNome = primeiroNome(acesso);
      let saudacao = String(I.saudacao || "").replace(/\{nome\}/g, pNome).replace(/\{assistente\}/g, I.nome).replace(/,\s*!/, "!").replace(/^Olá\s*!/, "Olá!");
      // 13/12/2026: a abertura sempre chama a pessoa pelo nome.
      if (!saudacao) saudacao = pNome ? `Oi, ${pNome}! Em que posso te ajudar?` : "Em que posso te ajudar?";
      else if (pNome && saudacao.indexOf(pNome) < 0) saudacao = `Oi, ${pNome}! ` + saudacao.replace(/^(Olá|Oi)[!,.]?\s*/i, "");
      Object.assign(ap, { interno: { nome: I.nome, saudacao, respostaEmAudio: I.respostaEmAudio } });
      // 16/12/2026: retornos das perguntas que o assistente não soube (mesmo para quem não tem push).
      try { ap.retornos = await Lacunas.retornosDe(email); } catch (e) { ap.retornos = []; }
      return responder(res, 200, Object.assign({ areas: FERRAMENTAS.filter((f) => f.pode(acesso)).map((f) => f.area), limite: MAX_DIA, usadas: (await usoDoDia(email)).n }, ap));
    }
    // 13/12/2026: perguntas sem resposta (pop-up do Integra para quem responde, padrão israel@).
    if (corpo.acao === "lacunas") return responder(res, 200, await Lacunas.listar(acesso));
    if (corpo.acao === "lacuna-responder") {
      // 13/12/2026: o Claude lê a explicação (texto, áudio transcrito e prints) e escreve a receita do assistente.
      let claude = null;
      if (process.env.ANTHROPIC_API_KEY) { const An = require("@anthropic-ai/sdk"); claude = new (An.default || An)({ maxRetries: 1, timeout: 40000 }); }
      const o = await Lacunas.responder(acesso, corpo, { claude, ferramentas: FERRAMENTAS.map((f) => f.def) });
      const custoAp = ((o.aprendido && o.aprendido.custo_usd) || 0) + (o.retorno_custo_usd || 0);
      if (custoAp) await registrarUso(await usoDoDia("_aprender"), "_aprender:" + email, custoAp);
      return responder(res, 200, o);
    }
    if (corpo.acao === "lacuna-roadmap") {
      // 16/12/2026: o Claude organiza a nota para o retorno de quem perguntou (sem termos técnicos).
      let claude = null;
      if (process.env.ANTHROPIC_API_KEY) { const An = require("@anthropic-ai/sdk"); claude = new (An.default || An)({ maxRetries: 1, timeout: 30000 }); }
      const o = await Lacunas.paraRoadmap(acesso, corpo, { claude });
      if (o.retorno_custo_usd) await registrarUso(await usoDoDia("_aprender"), "_aprender:" + email, o.retorno_custo_usd);
      return responder(res, 200, o);
    }
    // 16/12/2026: retorno lido por quem perguntou.
    if (corpo.acao === "lacuna-retorno-lido") return responder(res, 200, await Lacunas.retornoLido(email, corpo.id));
    // Roadmap (Segurança › Roadmap): lista e alteração dos itens.
    if (corpo.acao === "roadmap-listar") return responder(res, 200, await require("./roadmap").listar(acesso, Lacunas.responsaveis));
    if (corpo.acao === "roadmap-salvar") return responder(res, 200, await require("./roadmap").salvar(acesso, corpo, Lacunas.responsaveis, require("../../lib/push")));
    // Configurações gerais do app › Uso e custos (só administrador).
    if (corpo.acao === "uso-ia") {
      if (!acesso.admin) return responder(res, 403, { erro: "Só administrador." });
      return responder(res, 200, await require("./ia-uso").resumo({ de: corpo.de, ate: corpo.ate, ferramentas: FERRAMENTAS }));
    }
    // 14/12/2026: modelo do Claude por tarefa (Uso e custos). Ver: administrador; mudar: só o ADMINISTRADOR PRINCIPAL.
    if (corpo.acao === "modelos-ler") {
      if (!acesso.admin) return responder(res, 403, { erro: "Só administrador." });
      const M = require("../../lib/claude-modelos");
      M.limparCache();
      return responder(res, 200, { modelos: M.MODELOS, tarefas: M.TAREFAS, config: await M.ler(), podeEditar: !!acesso.principal });
    }
    if (corpo.acao === "modelos-salvar") {
      if (!acesso.principal) return responder(res, 403, { erro: "Só o ADMINISTRADOR PRINCIPAL muda o modelo de cada tarefa." });
      const M = require("../../lib/claude-modelos");
      const ent = (corpo.config && typeof corpo.config === "object") ? corpo.config : {};
      const limpo = {};
      Object.keys(M.TAREFAS).forEach((t) => { const v = String(ent[t] || ""); if (M.MODELOS[v] && v !== M.TAREFAS[t].padrao) limpo[t] = v; });
      const valor = { tarefas: limpo, por: email, em: new Date().toISOString() };
      const w = await db().from("configuracoes").upsert({ chave: M.CHAVE, valor }, { onConflict: "chave" });
      if (w.error) throw w.error;
      M.limparCache();
      return responder(res, 200, { ok: true, config: valor });
    }
    // 14/12/2026: Base de conhecimento › Aprendido pelos assistentes (receitas). Ver: administrador ou quem edita a Base.
    if (corpo.acao === "receitas-listar" || corpo.acao === "receitas-salvar") {
      if (!acesso.admin && !acesso.temChave("mod_cfg_app_cliente")) return responder(res, 403, { erro: "Sem permissão para a Base de conhecimento." });
      // 16/12/2026: salvar exige "Editar" nas Configurações gerais do app.
      if (corpo.acao === "receitas-salvar" && !acesso.admin && !acesso.temExata("sub_cfg_app_geral_editar")) return responder(res, 403, { erro: "Seu perfil não tem Editar nas Configurações gerais do app." });
      const IaR = require("../../lib/ia-receitas");
      return responder(res, 200, corpo.acao === "receitas-listar" ? await IaR.listar() : await IaR.salvar(corpo, email));
    }
    if (corpo.acao === "lacuna-descartar") return responder(res, 200, await Lacunas.descartar(acesso, corpo));
    const agora = Date.now(), L = (ultimas.get(email) || []).filter((t) => agora - t < 60000);
    if (L.length >= 6) return responder(res, 429, { erro: "Muitas perguntas seguidas. Aguarde um minuto." });
    ultimas.set(email, L.concat(agora));
    const u = await usoDoDia(email);
    if (u.n >= MAX_DIA) return responder(res, 429, { erro: "Você chegou ao limite de " + MAX_DIA + " perguntas por hoje. Amanhã libera de novo." });
    if (!process.env.ANTHROPIC_API_KEY) return responder(res, 503, { erro: "O assistente está indisponível no momento." });
    const Anthropic = require("@anthropic-ai/sdk");
    const A = Anthropic.default || Anthropic;
    corpo._nomeBot = (await cfgInt()).nome;
    // 14/12/2026: assistente no Acompanhamento por área (analisa só o que está na tela; api/_lib/pergunte-orcamento.js).
    if (corpo.acao === "analise-orcamento") {
      const o = await require("./pergunte-orcamento").analisar(acesso, corpo, new A({ maxRetries: 1, timeout: 50000 }), { SAIDA, limparSaida });
      await registrarUso(u, email, o.custo_usd || 0);
      await require("../../lib/claude-uso").porModelo(o._usos);
      console.log("[pergunte-orcamento] " + JSON.stringify(Object.assign({ email, custo_usd: o.custo_usd, relatorio: !!o.relatorio }, o._interno)));
      const r = { resposta: o.resposta, relatorio: o.relatorio, restantes: Math.max(0, MAX_DIA - u.n - 1) };
      // degrau, tempo e custo só para administrador (teste da escada Haiku × Sonnet × Opus)
      if (acesso.admin) Object.assign(r, { degrau: o._interno.degrau, subiu: o._interno.subiu, segundos: o._interno.segundos, custo_usd: o.custo_usd, diag: o._interno.diag });
      return responder(res, 200, r);
    }
    // 15/12/2026: texto do relatório para a diretoria (aba Relatório do Acompanhamento por área), mesmo assistente em campos fixos.
    if (corpo.acao === "relatorio-diretoria") {
      let o;
      try { o = await require("./pergunte-orcamento").relatorioDiretoria(acesso, corpo, new A({ maxRetries: 1, timeout: 50000 })); }
      catch (e) { if (e._usos) { await registrarUso(u, email, e.custo_usd || 0); await require("../../lib/claude-uso").porModelo(e._usos); } throw e; }
      await registrarUso(u, email, o.custo_usd || 0);
      await require("../../lib/claude-uso").porModelo(o._usos);
      console.log("[relatorio-diretoria] " + JSON.stringify(Object.assign({ email, custo_usd: o.custo_usd }, o._interno)));
      const r = { texto: o.texto, restantes: Math.max(0, MAX_DIA - u.n - 1) };
      if (acesso.admin) Object.assign(r, { degrau: o._interno.degrau, subiu: o._interno.subiu, segundos: o._interno.segundos, custo_usd: o.custo_usd });
      return responder(res, 200, r);
    }
    // 21/12/2026: IntegrA nas telas da Viabilidade (analisa só o que está na tela; api/_lib/pergunte-viabilidade.js).
    if (corpo.acao === "analise-viabilidade") {
      const o = await require("./pergunte-viabilidade").analisar(acesso, corpo, new A({ maxRetries: 1, timeout: 50000 }), { SAIDA, limparSaida });
      await registrarUso(u, email, o.custo_usd || 0);
      await require("../../lib/claude-uso").porModelo(o._usos);
      console.log("[pergunte-viabilidade-tela] " + JSON.stringify(Object.assign({ email, custo_usd: o.custo_usd, relatorio: !!o.relatorio }, o._interno)));
      const r = { resposta: o.resposta, relatorio: o.relatorio, restantes: Math.max(0, MAX_DIA - u.n - 1) };
      if (acesso.admin) Object.assign(r, { degrau: o._interno.degrau, subiu: o._interno.subiu, segundos: o._interno.segundos, custo_usd: o.custo_usd, diag: o._interno.diag });
      return responder(res, 200, r);
    }
    // 15/12/2026: Parecer Executivo da viabilidade (api/_lib/pergunte-viabilidade.js), o mesmo assistente no lugar do Gemini.
    if (corpo.acao === "parecer-viabilidade") {
      let o;
      try { o = await require("./pergunte-viabilidade").parecer(acesso, corpo, new A({ maxRetries: 0, timeout: 52000 })); }
      catch (e) { if (e._usos) { await registrarUso(u, email, e.custo_usd || 0); await require("../../lib/claude-uso").porModelo(e._usos); } throw e; }
      await registrarUso(u, email, o.custo_usd || 0);
      await require("../../lib/claude-uso").porModelo(o._usos);
      console.log("[parecer-viabilidade] " + JSON.stringify(Object.assign({ email, custo_usd: o.custo_usd }, o._interno)));
      const r = { texto: o.texto, restantes: Math.max(0, MAX_DIA - u.n - 1) };
      if (acesso.admin) Object.assign(r, { degrau: o._interno.degrau, subiu: o._interno.subiu, segundos: o._interno.segundos, custo_usd: o.custo_usd });
      return responder(res, 200, r);
    }
    corpo._ensinado = await Lacunas.ensinado();
    const out = await perguntar(acesso, corpo, new A({ maxRetries: 1, timeout: 45000 }));
    await registrarUso(u, email, out.custo_usd || 0);
    await require("../../lib/claude-uso").porModelo(out._usos);
    delete out._usos;
    await registrarPergunta(corpo.pergunta, out);
    if (ehLacuna(out)) { const lc = await Lacunas.registrar(acesso, limparTexto(corpo.pergunta), { contexto: (Array.isArray(corpo.historico) ? corpo.historico : []).slice(-6), resposta: out.resposta }); out.lacuna = !!lc.item;
      if (lc.roadmap) { out.resposta = String(out.resposta || "").trim() + "\n\n" + Lacunas.textoNoRoadmap(lc.roadmap); out.roadmap = { prioridade: lc.roadmap.prioridade, previsao: lc.roadmap.previsao || "" }; } }
    if ((out.ensinados_usados || []).length) out.apoio = await Lacunas.anexos(out.ensinados_usados).catch(() => []);
    console.log("[pergunte] " + JSON.stringify({ email, ferramentas: out.ferramentas, custo_usd: out.custo_usd, relatorio: !!out.relatorio, tarefa: out.tarefa, modelos: out.modelos, subiu: out.subiu }));
    // A troca de modelo é interna: o app não recebe qual modelo respondeu nem se subiu de degrau.
    delete out.tarefa; delete out.modelos; delete out.subiu; delete out.degrau; delete out.comReceita;
    return responder(res, 200, Object.assign(out, { restantes: Math.max(0, MAX_DIA - u.n - 1) }));
  } catch (e) {
    console.warn("[pergunte] " + ((e && e.message) || e));
    return responder(res, (e && e.http) || 500, { erro: (e && e.http) ? e.message : "Não consegui responder agora. Tente de novo em instantes." });
  }
};
module.exports._teste = { acessoDe, buscaTelas, estoqueResumo, vendasResumo, carteiraResumo, inadimplenciaHistorico, juridicoResumo, baseConhecimento, perguntar, FERRAMENTAS, limparSaida, sistema, aprendizado, limparTexto, LACUNA, ehLacuna };
