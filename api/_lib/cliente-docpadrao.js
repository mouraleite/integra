/* 13/12/2026 (Z64): documentos padrões que o assistente da Área do cliente fornece sozinho.
   Em Documentos padrões, cada modelo liberado tem settings/docpadrao_assinatura[tipo].app = { modo, conferir, testemunhas }:
     modo "nao"        só a equipe gera (padrão);
     modo "entrega"    o assistente gera o PDF e o cliente baixa na hora;
     modo "assinatura" o assistente gera e manda pela Clicksign (só com a assinatura digital ligada no modelo).
   conferir = true: o documento vai para a equipe (Relacionamento › Pedidos do app) e só chega ao cliente depois do OK.
   Faltou dado no modelo (variável sem valor, ex.: matrícula ou preâmbulo): vai para a equipe, mesmo sem "conferir".
   Cada documento vira um pedido em cliente_pedidos (tipo "documento"), visto em Meus pedidos e em Pedidos do app.
   Regras de quando o assistente pode gerar (fixas):
     quitacao   contrato quitado e fora do jurídico;
     terceiros  contrato ativo (não distratado, não quitado), com nome, CPF, RG e telefone do terceiro.
   A troca de vencimento tem fluxo próprio (vencimento-pedir). Os demais modelos precisam de dados que só a equipe tem. */
const crypto = require("crypto");

const MODELOS = {
  quitacao: { nome: "Termo de quitação", padraoTitulo: "INSTRUMENTO PARTICULAR DE QUITAÇÃO E NOTIFICAÇÃO", tag: "QUITACAO" },
  terceiros: { nome: "Autorização de terceiros", padraoTitulo: "AUTORIZAÇÃO DE TERCEIROS", tag: "AUTORIZACAO" }
};
const MODOS = ["nao", "entrega", "assinatura"];
const MAX_DIA = 3;
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const vazio = (v) => v == null || !String(v).trim() || /^(n\/?d|null|undefined|-)$/i.test(String(v).trim());
const brData = (iso) => String(iso).slice(8, 10) + "/" + String(iso).slice(5, 7) + "/" + String(iso).slice(0, 4);
const extensoData = (iso) => Number(String(iso).slice(8, 10)) + " de " + MESES[Number(String(iso).slice(5, 7)) - 1] + " de " + String(iso).slice(0, 4);
const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const so = (v) => String(v == null ? "" : v).replace(/\D/g, "");
const mascaraDoc = (d) => { d = so(d); return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") : d; };
const cpfValido = (c) => { c = so(c); if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false; const dv = (n) => { let s = 0; for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; }; return dv(9) === Number(c[9]) && dv(10) === Number(c[10]); };

// Valor por extenso em reais (até bilhões).
function extenso(v) {
  const U = ["", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
  const D = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
  const C = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];
  const ate999 = (n) => { if (!n) return ""; if (n === 100) return "cem"; const c = Math.floor(n / 100), r = n % 100; const p = []; if (c) p.push(C[c]); if (r) p.push(r < 20 ? U[r] : D[Math.floor(r / 10)] + (r % 10 ? " e " + U[r % 10] : "")); return p.join(" e "); };
  const inteiro = (n) => {
    if (!n) return "zero";
    const g = [[1e9, "bilhão", "bilhões"], [1e6, "milhão", "milhões"], [1e3, "mil", "mil"], [1, "", ""]];
    const p = [];
    for (const [b, s, pl] of g) {
      const q = Math.floor(n / b);
      if (!q) continue;
      p.push({ q, t: b === 1 ? ate999(q) : (b === 1e3 && q === 1 ? "mil" : ate999(q) + " " + (q === 1 ? s : pl)) });
      n %= b;
    }
    if (p.length === 1) return p[0].t;
    const ult = p[p.length - 1];
    return p.slice(0, -1).map((x) => x.t).join(" ") + (ult.q < 100 || ult.q % 100 === 0 ? " e " : " ") + ult.t;
  };
  const cent = Math.round((Number(v) || 0) * 100);
  const r = Math.floor(cent / 100), c = cent % 100;
  const partes = [];
  if (r) partes.push(inteiro(r) + (r === 1 ? " real" : (r % 1e6 === 0 ? " de reais" : " reais")));
  if (c) partes.push(ate999(c) + (c === 1 ? " centavo" : " centavos"));
  return partes.join(" e ") || "zero real";
}

const generoInclusivo = (w) => String(w || "").trim().toLowerCase().replace(/^(\S+?)(o|a)$/, "$1$2").replace(/^(\S*?)(eiro|eira)$/, (m, a) => a + "eiro(a)");
function nacionalidade(n) { if (vazio(n)) return "brasileiro(a)"; const l = String(n).trim().toLowerCase(); return /^brasileir/.test(l) ? "brasileiro(a)" : generoInclusivo(l); }
function profissao(p) { return vazio(p) ? "" : String(p).trim().replace(/\s+/g, " ").toLowerCase(); }
function endereco(c) {
  if (!c) return "";
  if (!vazio(c.address) && !/^,\s*,/.test(String(c.address))) return String(c.address).trim();
  const a = Array.isArray(c.addresses) && c.addresses[0] ? c.addresses[0] : null;
  if (!a) return "";
  const rua = String(a.street || a.streetName || "").trim();
  const tipo = String(a.streetTypeDescription || a.streetType || "").trim();
  const ruaT = tipo && rua && !/^(residencial|comercial|outros|correspond[eê]ncia)$/i.test(tipo) && !rua.toLowerCase().startsWith(tipo.toLowerCase()) ? tipo + " " + rua : rua;
  const cep = so(a.postalCode || a.zipCode || c.zipCode);
  return [ruaT && a.number ? ruaT + ", " + a.number : ruaT, a.complement, a.neighborhood, [a.cityName || a.city, a.stateName || a.state].filter(Boolean).join("/"), cep.length === 8 ? "CEP " + cep.replace(/(\d{5})(\d{3})/, "$1-$2") : ""]
    .map((x) => String(x || "").trim()).filter((x) => x && x !== "-" && x !== "/").join(", ");
}
function quadraLote(nome) {
  const m = String(nome || "").trim().match(/^([A-Za-z0-9]+)\s*[-–]\s*([A-Za-z0-9]+)$/);
  return m ? { quadra: m[1], lote: m[2] } : { quadra: "", lote: "" };
}
function matriculaFmt(raw) {
  const t = String(raw || "").trim();
  if (!t) return "";
  return /^[\d.\s]+$/.test(t) ? Number(so(t)).toLocaleString("pt-BR") : t;
}

// Preenche {{VAR}} e os blocos {{#VAR}}…{{/VAR}} (mostram o conteúdo só quando VAR tem valor). Devolve o texto e o que faltou.
const OPCIONAIS = new Set(["CANAIS_ATENDIMENTO"]);
function preencher(modelo, vars) {
  const faltam = new Set();
  let t = String(modelo || "").replace(/\{\{\s*#\s*([A-Z0-9_]+)\s*\}\}([\s\S]*?)\{\{\s*\/\s*\1\s*\}\}/g, (m, k, dentro) => (vazio(vars[k]) ? "" : dentro));
  t = t.replace(/\{\{\s*([A-Z0-9_]+)\s*\}\}/g, (m, k) => {
    if (OPCIONAIS.has(k) && vazio(vars[k])) return "";
    if (vazio(vars[k])) { faltam.add(k); return "____"; }
    return String(vars[k]);
  });
  // Marcação simples dos modelos (**negrito**, <b>): o PDF do servidor é texto puro.
  t = t.replace(/<\/?(b|strong|i|em|u|p|div|span)[^>]*>/gi, "").replace(/<br\s*\/?>/gi, "\n").replace(/\*\*(.+?)\*\*/g, "$1");
  return { texto: t, faltam: [...faltam] };
}

// Regra fixa de cada modelo. ctx: { situacao, quitado, juridico, distratado }.
function regra(tipo, ctx) {
  if (tipo === "quitacao") {
    if (ctx.distratado) return { pode: false, motivo: "Este contrato está distratado/cancelado." };
    if (!ctx.quitado) return { pode: false, motivo: "O termo de quitação sai quando o contrato está quitado" + (ctx.abertas ? ": ainda há " + ctx.abertas + (ctx.abertas === 1 ? " parcela em aberto." : " parcelas em aberto.") : ".") };
    if (ctx.juridico) return { pode: false, motivo: "Este contrato está com o nosso jurídico. O termo é emitido pela nossa central.", central: true };
    return { pode: true };
  }
  if (tipo === "terceiros") {
    if (ctx.distratado) return { pode: false, motivo: "Este contrato está distratado/cancelado." };
    if (ctx.quitado) return { pode: false, motivo: "O contrato já está quitado. Para autorizar alguém, fale com a nossa central.", central: true };
    return { pode: true };
  }
  return { pode: false, motivo: "Este documento é emitido pela nossa central.", central: true };
}

/* 14/12/2026 (Z126): a etapa "Documento gerado" de um fluxo em Assuntos e processos (settings/ia_assuntos) pode dizer
   como o assistente entrega: e.entrega = { clicksign, salvarUnidade, conferir }. Mapa tipo -> [{ assunto, entrega }]. */
const TIPO_DO_DOC = { "Termo de quitação": "quitacao", "Autorização de terceiros": "terceiros" };
function entregasDosFluxos(cfg) {
  const out = {};
  (cfg && Array.isArray(cfg.itens) ? cfg.itens : []).filter((a) => a && a.ativo !== false).forEach((a) => {
    (Array.isArray(a.etapas) ? a.etapas : []).forEach((e) => {
      const tipo = e && e.tipo === "doc_gerado" && TIPO_DO_DOC[e.doc];
      if (!tipo || !e.entrega) return;
      const cs = !!e.entrega.clicksign;
      (out[tipo] = out[tipo] || []).push({ assunto: String(a.id || ""), entrega: { clicksign: cs, salvarUnidade: cs && !!e.entrega.salvarUnidade, conferir: !!e.entrega.conferir } });
    });
  });
  return out;
}
// Config final: a etapa do assunto (ou a 1ª etapa de qualquer fluxo, se Documentos padrões não liberou) manda; sem etapa, Documentos padrões.
function appFinal(mapa, tipo, fluxos, assunto) {
  const base = appDe(mapa, tipo);
  const lista = (fluxos && fluxos[tipo]) || [];
  const f = lista.find((x) => assunto && x.assunto === String(assunto)) || (base.modo === "nao" ? lista[0] : null);
  if (!f || !MODELOS[tipo]) return Object.assign(base, { salvarUnidade: true, fonte: "docpadrao" });
  return Object.assign(base, { modo: f.entrega.clicksign ? "assinatura" : "entrega", conferir: f.entrega.conferir, salvarUnidade: f.entrega.salvarUnidade, fonte: "fluxo", assunto: f.assunto });
}

// Configuração do app de um modelo (lida de settings/docpadrao_assinatura).
function appDe(mapa, tipo) {
  const v = (mapa && mapa[tipo]) || {};
  const a = v.app || {};
  let modo = MODOS.includes(a.modo) ? a.modo : "nao";
  if (modo === "assinatura" && !v.ativo) modo = "entrega";
  if (!MODELOS[tipo]) modo = "nao";
  const testemunhas = (Array.isArray(a.testemunhas) ? a.testemunhas : []).filter((t) => t && t.nome && /@/.test(String(t.email || ""))).slice(0, 2)
    .map((t) => ({ nome: String(t.nome).slice(0, 120), email: String(t.email).trim().toLowerCase() }));
  return { modo, conferir: !!a.conferir, testemunhas, cfg: v.cfg || {} };
}

function criar(d) {
  const { supabaseAdmin, siengeGet, tituloDoCliente, lerParcelas, emJuridico, extratoDoCliente, pagoDoExtrato, registrar, contarLog,
    clientesDoCpf, emailAtual, mascararEmail, lerSettingJson, sendMail, graphMailConfigured, EMAIL_RELACIONAMENTO, MSG_PREVIA, todayIsoSP } = d;
  const erro = (m, http) => Object.assign(new Error(m), { http });
  const clicksign = () => d.clicksign || require("./clicksign");
  const pdfTexto = (o) => (d.pdfTexto || require("../../lib/pdf-texto").pdfTexto)(o);

  async function config() { return (await lerSettingJson("settings/docpadrao_assinatura")) || {}; }
  async function fluxos() { try { return entregasDosFluxos(await lerSettingJson("settings/ia_assuntos")); } catch (e) { return {}; } }

  // Os modelos liberados no app (para o assistente saber o que pode oferecer).
  async function liberados(assunto) {
    const m = await config(), fx = await fluxos();
    return Object.keys(MODELOS).map((t) => Object.assign({ tipo: t, nome: MODELOS[t].nome }, appFinal(m, t, fx, assunto))).filter((x) => x.modo !== "nao")
      .map((x) => ({ tipo: x.tipo, nome: x.nome, modo: x.modo, conferir: x.conferir }));
  }

  async function contexto(s, titulo) {
    const b = await tituloDoCliente(s, titulo);
    const lp = await lerParcelas(titulo);
    const est = ((await supabaseAdmin().from("estoque_comercial").select("id, enterprise_id, enterprise_name, name, rel_fin, quitacao_date").eq("receivable_bill_id", so(titulo)).limit(10)).data) || [];
    const sit = est.map((x) => x.rel_fin || "").join(" ");
    const distratado = /distrat|cancel/i.test(sit);
    const quitado = !distratado && (/quit/i.test(sit) || est.some((x) => x.quitacao_date) || !!(b && b.payOffDate) || !((lp && lp.abertas) || []).length);
    let juridico = false;
    try { juridico = await emJuridico(b.customerId, titulo); } catch (e) {}
    return { b, lp, est, distratado, quitado, juridico, abertas: ((lp && lp.abertas) || []).length };
  }

  async function opcoes(s, corpo) {
    const titulo = so(corpo.titulo);
    const lib = await liberados(corpo.assunto);
    if (!titulo) return { modelos: lib };
    const ctx = await contexto(s, titulo);
    return { titulo, modelos: lib.map((m) => Object.assign({}, m, regra(m.tipo, ctx))) };
  }

  async function preambulo(ccId) {
    if (!ccId) return "";
    const r = await supabaseAdmin().from("preambulos").select("texto, centros_custo_ids, excluido").limit(500);
    const alvo = String(ccId);
    const p = ((r && r.data) || []).find((x) => !x.excluido && (x.centros_custo_ids || []).some((c) => String(c).replace(/\D/g, "") === alvo || String(c) === alvo));
    return p ? String(p.texto || "").trim().replace(/[.;,\s]+$/, "") : "";
  }

  async function variaveis(s, tipo, ctx, terceiro) {
    const hoje = todayIsoSP();
    const cust = (await siengeGet("/customers/" + encodeURIComponent(ctx.b.customerId))) || {};
    const e0 = ctx.est[0] || {};
    const emp = String(e0.enterprise_name || "").trim();
    const partes = emp.split(/\s+[-–]\s+/);
    const cidade = partes.length > 1 ? partes[0] : "";
    const nomeEmp = partes.length > 1 ? partes.slice(1).join(" - ") : emp;
    const unidade = ctx.est.map((x) => x.name).filter(Boolean).join(", ");
    const ql = quadraLote(e0.name);
    const civil = [cust.maritalStatus || cust.civilStatus, cust.matrimonialRegime].filter((v) => !vazio(v)).join(" - ");
    const conj = cust.spouse || (Array.isArray(cust.spouses) && cust.spouses[0]) || null;
    const v = {
      TITULO: String(ctx.b.receivableBillId || ctx.b.id || ""), UNIDADE: unidade, UNIDADE_NOME: unidade, QUADRA: ql.quadra, LOTE: ql.lote,
      QUADRA_LOTE: e0.name || "", NOME_CLIENTE: String(cust.name || s.nome || "").trim().toUpperCase(), NOME: String(cust.name || s.nome || "").trim().toUpperCase(),
      CPF_CNPJ: mascaraDoc(cust.cpf || cust.cnpj || cust.cpfCnpj || s.cpf), CPF_CLIENTE: mascaraDoc(cust.cpf || cust.cpfCnpj || s.cpf),
      RG_CLIENTE: String(cust.numberIdentityCard || cust.rg || cust.identityCard || "").trim(),
      NACIONALIDADE_CLIENTE: nacionalidade(cust.nationality), PROFISSAO_CLIENTE: profissao(cust.profession || cust.occupation),
      ESTADO_CIVIL: (civil || "").toLowerCase() + (conj && conj.name ? " com " + String(conj.name).trim().toUpperCase() : ""),
      ENDERECO_CLIENTE: endereco(cust), EMPREENDIMENTO: nomeEmp, CIDADE_LOTEAMENTO: String(cidade).replace(/\s*[\/-]\s*SP\s*$/i, ""),
      CIDADE_ATUAL: "Botucatu", DATA_HOJE: brData(hoje), DATA_HOJE_EXTENSO: extensoData(hoje), CANAIS_ATENDIMENTO: ""
    };
    if (tipo === "quitacao") {
      v.PREAMBULO = await preambulo(e0.enterprise_id || ctx.b.costCenterId);
      let mat = "";
      try { if (e0.id) { const u = await siengeGet("/units/" + encodeURIComponent(e0.id)); mat = matriculaFmt(u && (u.legalRegistrationNumber || u.legalregistrationnumber)); } } catch (e) {}
      v.MATRICULA = mat;
      let pago = 0;
      try { const ex = await extratoDoCliente(ctx.b.customerId); const p = pagoDoExtrato(ex.get(String(v.TITULO))); pago = p ? p.pago : 0; } catch (e) {}
      if (!(pago > 0)) pago = Number(ctx.lp && ctx.lp.pago) || 0;
      v.VALOR_CONTRATO = v.VALOR_QUITACAO = pago > 0 ? brl(pago) : "";
      v.VALOR_CONTRATO_EXTENSO = v.VALOR_QUITACAO_EXTENSO = pago > 0 ? extenso(pago) : "";
    }
    if (tipo === "terceiros" && terceiro) {
      v.NOME_TERCEIRO = terceiro.nome; v.CPF_TERCEIRO = mascaraDoc(terceiro.cpf); v.RG_TERCEIRO = terceiro.rg; v.TELEFONE_TERCEIRO = terceiro.telefone;
    }
    return { v, cust };
  }

  function lerTerceiro(t) {
    t = t || {};
    const nome = String(t.nome || "").replace(/\s+/g, " ").trim().toUpperCase().slice(0, 120);
    const cpf = so(t.cpf), rg = String(t.rg || "").replace(/[^\dA-Za-z.\-]/g, "").slice(0, 20), tel = so(t.telefone);
    if (nome.split(" ").length < 2) throw erro("Escreva o nome completo da pessoa autorizada.", 400);
    if (!cpfValido(cpf)) throw erro("O CPF da pessoa autorizada não é válido.", 400);
    if (rg.length < 4) throw erro("Informe o RG da pessoa autorizada.", 400);
    if (tel.length < 10 || tel.length > 11) throw erro("Informe o telefone com DDD da pessoa autorizada.", 400);
    return { nome, cpf, rg, telefone: tel.replace(/(\d{2})(\d{4,5})(\d{4})/, "($1) $2-$3") };
  }

  async function urlAssinada(caminho, seg, nome) {
    const u = await supabaseAdmin().storage.from("arquivos").createSignedUrl(caminho, seg || 600, nome ? { download: nome } : undefined);
    return (u && u.data && u.data.signedUrl) || "";
  }

  // Envio pela Clicksign: cliente (etapa 1), representantes de Documentos padrões (2), testemunhas fixas do app (3).
  async function enviarAssinatura(o) {
    const app = o.app;
    const rep = (Array.isArray(app.cfg && app.cfg.assinantes) ? app.cfg.assinantes : []).filter((a) => a && a.papel === "Representante da empresa" && a.nome && /@/.test(String(a.email || "")));
    const assinantes = [{ papel: "Cliente", etapa: 1, nome: o.nome, email: o.email, cpf: o.cpf, prazoDias: 5 }]
      .concat(rep.map((a) => ({ papel: a.papel, etapa: 2, nome: a.nome, email: a.email, prazoDias: Number(a.prazoDias) || 3 })))
      .concat((app.testemunhas || []).map((t) => ({ papel: "Testemunha", etapa: 3, nome: t.nome, email: t.email, prazoDias: 2 })));
    return clicksign().enviarEnvelope({ nome: o.tituloDoc + " · Título " + o.titulo, filename: o.arquivo, base64: Buffer.from(o.pdf).toString("base64"), assinantes,
      prazoDias: Number(app.cfg && app.cfg.prazoDias) || 15, lembrete: app.cfg && app.cfg.lembrete != null ? app.cfg.lembrete : 3,
      mensagem: "Olá! Este é o documento que você pediu no app da Moura Leite. É só assinar pelo celular." });
  }
  async function registrarAssinatura(o) {
    const agora = new Date().toISOString();
    try {
      await supabaseAdmin().from("relacionamento_docs_assinatura").insert({ id: o.id, tipo: o.tipo, tipo_label: MODELOS[o.tipo].nome, status: "aguardando", cliente: o.cliente, titulo: o.titulo, unidade: o.unidade,
        arquivo: o.arquivo, pdf_url: await urlAssinada(o.caminho, 180 * 86400), user_id: "area-cliente", user_name: "Assistente da Área do cliente", user_email: "", created_at: agora,
        extra: { origem: "area_cliente", pedidoId: o.pedidoId, customerId: String(o.customerId || ""), clicksign: { envelopeId: o.envio.envelopeId, documentId: o.envio.documentId, host: o.envio.host, teste: o.envio.teste,
          assinantes: o.envio.assinantes, prazo: o.envio.prazo, enviadoEm: agora, por: o.por, tagSienge: MODELOS[o.tipo].tag, salvarUnidade: o.salvarUnidade !== false } } });
    } catch (e) { console.warn("[docpadrao] registro da assinatura: " + e.message); }
  }

  /* Z126: a equipe validou (Pedidos do app) um documento que vai por assinatura: manda o PDF gerado para a Clicksign. */
  async function enviarDoPedido(idPedido, quem) {
    const r = await supabaseAdmin().from("cliente_pedidos").select("*").eq("id", idPedido).maybeSingle();
    const p = r && r.data;
    if (!p || p.tipo !== "documento") throw erro("Pedido não encontrado.", 404);
    const d0 = p.detalhe || {};
    if (d0.envelopeId) throw erro("Este documento já foi enviado para assinatura.", 409);
    if ((d0.faltam || []).length) throw erro("Faltou dado neste documento: gere pelo Integra.", 409);
    const tipo = d0.doc;
    if (!MODELOS[tipo]) throw erro("Documento sem envio pela Clicksign.", 400);
    const arq = d0.arquivo || {};
    if (!/^cliente-docpadrao\//.test(String(arq.caminho || ""))) throw erro("Arquivo do documento não encontrado.", 404);
    const dl = await supabaseAdmin().storage.from("arquivos").download(arq.caminho);
    if (!dl || dl.error || !dl.data) throw erro("Não consegui ler o PDF gerado.", 502);
    const pdf = Buffer.from(await dl.data.arrayBuffer());
    const email = await emailAtual(await clientesDoCpf(p.cpf)).catch(() => "");
    if (!email) throw erro("O cliente não tem e-mail cadastrado para a assinatura.", 409);
    const app = appFinal(await config(), tipo, await fluxos(), d0.assunto);
    const modelo = await lerSettingJson("settings/docpadrao_" + tipo);
    const tituloDoc = String(modelo["doc-" + tipo + "-title"] || MODELOS[tipo].padraoTitulo);
    const envio = await enviarAssinatura({ app, pdf, arquivo: arq.nome, tituloDoc, titulo: p.titulo, nome: p.cliente, email, cpf: p.cpf });
    const agora = new Date().toISOString();
    const detalhe = Object.assign({}, d0, { envelopeId: envio.envelopeId, documentId: envio.documentId, clicksignTeste: !!envio.teste, enviadoEm: agora, liberadoPor: quem, liberadoEm: agora });
    const resposta = "Documento conferido pela equipe e enviado para você assinar pelo e-mail " + mascararEmail(email) + ".";
    await supabaseAdmin().from("cliente_pedidos").update({ status: "em_atendimento", detalhe, resposta, atendido_por: quem, respondido_em: agora, atualizado_em: agora }).eq("id", p.id);
    await registrarAssinatura({ id: "cli-" + tipo + "-" + p.titulo + "-" + Date.now().toString(36) + crypto.randomBytes(2).toString("hex"), tipo, cliente: p.cliente, titulo: p.titulo, unidade: p.unidade,
      arquivo: arq.nome, caminho: arq.caminho, pedidoId: p.id, customerId: p.customer_id, envio, salvarUnidade: d0.salvarUnidade !== false, por: quem });
    return { ok: true, status: "em_atendimento", resposta, detalhe };
  }

  async function gerar(s, corpo, ip) {
    if (s.visto_por) throw erro(MSG_PREVIA, 403);
    const tipo = String(corpo.tipo || ""), titulo = so(corpo.titulo);
    if (!MODELOS[tipo]) throw erro("Este documento é emitido pela nossa central.", 403);
    const mapa = await config();
    const app = appFinal(mapa, tipo, await fluxos(), corpo.assunto);
    if (app.modo === "nao") throw erro("Este documento é emitido pela nossa central.", 403);
    if (await contarLog(s.cpf, "docpadrao", 864e5) >= MAX_DIA) throw erro("Você já pediu vários documentos hoje. Tente amanhã ou fale com a nossa central.", 429);
    const ctx = await contexto(s, titulo);
    const rg = regra(tipo, ctx);
    if (!rg.pode) throw erro(rg.motivo, 409);
    const aberto = await supabaseAdmin().from("cliente_pedidos").select("id, status, detalhe").eq("cpf", s.cpf).eq("tipo", "documento").eq("titulo", titulo).in("status", ["novo", "em_atendimento"]).limit(10);
    if (((aberto && aberto.data) || []).some((p) => p.detalhe && p.detalhe.doc === tipo)) throw erro("Este documento já está com a nossa equipe para conferir. Você recebe o aviso quando ficar pronto.", 409);
    const terceiro = tipo === "terceiros" ? lerTerceiro(corpo.terceiro) : null;
    const modelo = await lerSettingJson("settings/docpadrao_" + tipo);
    const texto0 = String(modelo["doc-" + tipo + "-corpo"] || "");
    if (!texto0.trim()) throw erro("Este documento não está disponível agora. Fale com a nossa central.", 503);
    const { v, cust } = await variaveis(s, tipo, ctx, terceiro);
    const { texto, faltam } = preencher(texto0, v);
    const tituloDoc = String(modelo["doc-" + tipo + "-title"] || MODELOS[tipo].padraoTitulo);
    const pdf = pdfTexto({ titulo: tituloDoc, corpo: "Título: " + titulo + " | Unidade: " + (v.UNIDADE || "____") + "\n\n" + texto });
    const id = "cli-" + tipo + "-" + titulo + "-" + Date.now().toString(36) + crypto.randomBytes(2).toString("hex");
    const arquivo = (MODELOS[tipo].nome + " | Título " + titulo + " | " + v.NOME_CLIENTE + ".pdf").replace(/[\\/:*?"<>|]/g, " ");
    const caminho = "cliente-docpadrao/" + id + ".pdf";
    const up = await supabaseAdmin().storage.from("arquivos").upload(caminho, pdf, { contentType: "application/pdf", upsert: true });
    if (up && up.error) throw erro("Não consegui gerar o documento agora. Tente de novo em instantes.", 502);

    const equipe = app.conferir || faltam.length > 0;
    const detalhe = { doc: tipo, nome: MODELOS[tipo].nome, modo: app.modo, arquivo: { nome: arquivo, caminho }, faltam, origem: "assistente" };
    if (terceiro) detalhe.terceiro = { nome: terceiro.nome, cpf: mascaraDoc(terceiro.cpf).replace(/^\d{3}\.\d{3}/, "***.***"), telefone: terceiro.telefone };
    let status = equipe ? "novo" : "concluido", resposta = "", email = "", envio = null;
    detalhe.salvarUnidade = app.salvarUnidade !== false;
    if (app.fonte === "fluxo") detalhe.assunto = app.assunto;
    if (!equipe && app.modo === "assinatura") {
      email = await emailAtual(await clientesDoCpf(s.cpf)).catch(() => "");
      if (!email) { status = "novo"; detalhe.semEmail = true; }
      else {
        try {
          envio = await enviarAssinatura({ app, pdf, arquivo, tituloDoc, titulo, nome: v.NOME_CLIENTE, email, cpf: s.cpf });
          Object.assign(detalhe, { envelopeId: envio.envelopeId, documentId: envio.documentId, clicksignTeste: !!envio.teste, enviadoEm: new Date().toISOString() });
          status = "em_atendimento";
          resposta = "Enviamos o documento para você assinar pelo e-mail " + mascararEmail(email) + ".";
        } catch (e) { detalhe.erroClicksign = String(e.message || e).slice(0, 300); status = "novo"; }
      }
    }
    if (status === "concluido") resposta = "Documento gerado pelo assistente. Ele também fica aqui para baixar.";
    if (status === "novo") resposta = "";
    const agora = new Date().toISOString();
    const ins = await supabaseAdmin().from("cliente_pedidos").insert({
      tipo: "documento", cpf: s.cpf, customer_id: Number(ctx.b.customerId) || null, cliente: v.NOME_CLIENTE, titulo,
      empreendimento: [v.CIDADE_LOTEAMENTO, v.EMPREENDIMENTO].filter(Boolean).join(" - "), unidade: v.UNIDADE,
      detalhe, mensagem: MODELOS[tipo].nome + " pedido pelo assistente do app.", status, resposta: resposta || null,
      atendido_por: status === "concluido" ? "assistente" : null, respondido_em: status === "concluido" ? agora : null, criado_em: agora
    }).select("id").maybeSingle();
    if (ins && ins.error) throw ins.error;
    const pedidoId = ins && ins.data ? ins.data.id : null;
    if (envio) await registrarAssinatura({ id, tipo, cliente: v.NOME_CLIENTE, titulo, unidade: v.UNIDADE, arquivo, caminho, pedidoId, customerId: ctx.b.customerId, envio, salvarUnidade: detalhe.salvarUnidade, por: "assistente" });
    await registrar(s.cpf, "docpadrao", titulo, { tipo, modo: app.modo, status, faltam: faltam.length || undefined, pedido: pedidoId }, ip);
    if (graphMailConfigured() && status !== "concluido") {
      const esc = (x) => String(x || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
      const porque = detalhe.erroClicksign ? "A Clicksign não recebeu o envio: mande para assinatura pelo Integra." : detalhe.semEmail ? "O cliente não tem e-mail cadastrado para a assinatura." :
        faltam.length ? "Faltou no modelo: " + faltam.join(", ") + ". Confira e complete antes de liberar." : status === "em_atendimento" ? "Enviado para assinatura pela Clicksign." : "O modelo está marcado para a equipe conferir antes de liberar.";
      sendMail({ to: EMAIL_RELACIONAMENTO, subject: "Área do cliente · " + MODELOS[tipo].nome + " pelo assistente · Título " + titulo,
        html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0f172a"><p><b>${esc(MODELOS[tipo].nome)} gerado pelo assistente da Área do cliente.</b></p>
          <p>Cliente: <b>${esc(v.NOME_CLIENTE)}</b> · título ${esc(titulo)} · ${esc(v.UNIDADE)}</p><p>${esc(porque)}</p>
          <p>Veja em Integra › Relacionamento › Pedidos do app.</p></div>` }).catch((x) => console.warn("[docpadrao] e-mail: " + x.message));
    }
    const out = { ok: true, status, doc: tipo, nome: MODELOS[tipo].nome, pedido: pedidoId };
    if (status === "concluido") { out.url = await urlAssinada(caminho, 600, arquivo); out.arquivo = arquivo; }
    else if (status === "em_atendimento") { out.assinatura = true; out.email = mascararEmail(email); }
    else out.equipe = true;
    out.mensagem = status === "concluido" ? "Pronto! Seu documento está aqui para baixar." : status === "em_atendimento" ? resposta : "Nossa equipe vai conferir o documento e liberar para você em Meus pedidos. Você recebe o aviso.";
    return out;
  }

  // Baixar um documento já liberado (pedido do próprio CPF).
  async function baixar(s, corpo) {
    const r = await supabaseAdmin().from("cliente_pedidos").select("id, cpf, tipo, status, detalhe").eq("id", corpo.id).maybeSingle();
    const p = r && r.data;
    if (!p || p.cpf !== s.cpf || p.tipo !== "documento") throw erro("Documento não encontrado.", 404);
    const d0 = p.detalhe || {};
    const arq = d0.liberado || p.status === "concluido" ? (d0.arquivoFinal || d0.arquivo) : null;
    if (!arq || !/^cliente-docpadrao\//.test(String(arq.caminho || ""))) throw erro("O documento ainda não foi liberado pela equipe.", 409);
    return { url: await urlAssinada(arq.caminho, 600, arq.nome), arquivo: arq.nome };
  }

  return { liberados, opcoes, gerar, baixar, enviarDoPedido };
}

module.exports = { criar, MODELOS, regra, appDe, appFinal, entregasDosFluxos, preencher, extenso, quadraLote, MODOS };
