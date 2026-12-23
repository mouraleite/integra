/* Dommus Conecta: WhatsApp oficial (Meta) pela Central de e-mail e pela Agenda do operador.
   Rotas: dommus (login) e dommus-rotina (cron, CRON_SECRET).
   Ações (POST { acao }):
   - testar (admin): login, situações, tipos, formato do contato_origem e templates de um atendimento recente.
     Nunca devolve token, chave ou senha.
   - config / gravarConfig (admin): configuracoes "dommus_config"
     { contatoOrigem, tipoAtendimento, situacao, deParaAtendentes: { emailIntegra: atendenteConecta }, anotarNoConecta, atendimentoRef }
   - templates: templates aprovados do número da empresa (lidos de um atendimento do número).
   - enviar: { customerId, titulo, templateId, templateNome, tags, anexo: { base64, nome }, promiseDate, origem }
     Acha (ou abre) o atendimento do celular do cliente, envia o template, manda o anexo (ou deixa pendente pela
     janela de 24h da Meta) e grava a ocorrência em Ocorrências e Promessas (id dommus-<idMensagem>).
   Rotina (30 min): olha os atendimentos que o Integra abriu nos últimos 15 dias; mensagem recebida do cliente vira
   ocorrência Receptivo (dommus-resp-<id>) e entra no card "Respostas de clientes"; anexo pendente é reenviado. */
const crypto = require("crypto");
const dommus = require("../../lib/dommus");
const { celularDe } = require("../../lib/wesend-whats");
const { supabaseAdmin } = require("../../lib/supabase-admin");

const sb = () => supabaseAdmin();
const CANAL = "WhatsApp Dommus";

function responder(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

async function lerCorpo(req) {
  const partes = [];
  let total = 0;
  for await (const c of req) {
    total += c.length;
    if (total > 12 * 1024 * 1024) throw new Error("Pedido grande demais.");
    partes.push(c);
  }
  return JSON.parse(Buffer.concat(partes).toString("utf8") || "{}");
}

function cronAutorizado(req) {
  const segredo = process.env.CRON_SECRET || process.env.WARMUP_SECRET || "";
  return !!segredo && String((req.headers && req.headers.authorization) || "") === "Bearer " + segredo;
}

const fmt = (campos) => new Intl.DateTimeFormat("en-CA", Object.assign({ timeZone: "America/Sao_Paulo" }, campos)).formatToParts(new Date())
  .reduce((o, p) => { o[p.type] = p.value; return o; }, {});
function hojeIso(deslocDias) {
  const d = new Date(Date.now() + (deslocDias || 0) * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
function agoraDommus() {
  const p = fmt({ year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  return p.year + "-" + p.month + "-" + p.day + " " + (p.hour === "24" ? "00" : p.hour) + ":" + p.minute + ":" + p.second;
}

const digitos = (s) => String(s || "").replace(/\D/g, "");
const fim8 = (s) => digitos(s).slice(-8);
const mascarar = (t) => { const n = digitos(t); return n.length >= 10 ? "(" + n.slice(-11, -9) + ") " + n.slice(-9, -4) + "-" + n.slice(-4) : n; };

async function lerConfig() {
  const r = await sb().from("configuracoes").select("valor").eq("chave", "dommus_config").maybeSingle();
  let v = r && r.data ? r.data.valor : null;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
  v = v && typeof v === "object" ? v : {};
  return {
    contatoOrigem: String(v.contatoOrigem || "").trim(),
    tipoAtendimento: v.tipoAtendimento == null ? "" : String(v.tipoAtendimento),
    situacao: v.situacao == null ? "" : String(v.situacao),
    deParaAtendentes: v.deParaAtendentes && typeof v.deParaAtendentes === "object" ? v.deParaAtendentes : {},
    anotarNoConecta: !!v.anotarNoConecta,
    atendimentoRef: v.atendimentoRef || null,
    celularTeste: digitos(v.celularTeste || "")
  };
}

// 11/12/2026: celular para a simulação dos templates (só no banco, nunca no código). Vira 55DDD9XXXXXXXX.
function normalizarCelular(v) {
  let n = digitos(v);
  if (!n) return "";
  if (n.length === 10 || n.length === 11) n = "55" + n;
  return /^55\d{10,11}$/.test(n) ? n : "";
}

async function gravarConfig(novo) {
  const atual = await lerConfig();
  const deParaLimpo = {};
  Object.entries((novo && novo.deParaAtendentes) || atual.deParaAtendentes).forEach(([k, v]) => {
    const e = String(k || "").trim().toLowerCase();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && String(v || "").trim()) deParaLimpo[e] = String(v).trim().slice(0, 120);
  });
  const valor = {
    contatoOrigem: digitos(novo && novo.contatoOrigem != null ? novo.contatoOrigem : atual.contatoOrigem).slice(0, 15),
    tipoAtendimento: String(novo && novo.tipoAtendimento != null ? novo.tipoAtendimento : atual.tipoAtendimento).replace(/\D/g, ""),
    situacao: String(novo && novo.situacao != null ? novo.situacao : atual.situacao).replace(/\D/g, ""),
    deParaAtendentes: deParaLimpo,
    anotarNoConecta: novo && novo.anotarNoConecta != null ? !!novo.anotarNoConecta : atual.anotarNoConecta,
    // Id do atendimento na API = COD ATENDIMENTO do Filtro de pesquisa do Conecta (ex.: 146547). O COD PROCESSO (ex.: 358) dá 404.
    atendimentoRef: digitos((novo && novo.atendimentoRef) || atual.atendimentoRef || "").replace(/^0+/, "").slice(0, 20) || null,
    celularTeste: novo && novo.celularTeste != null ? normalizarCelular(novo.celularTeste) : atual.celularTeste
  };
  const r = await sb().from("configuracoes").upsert({ chave: "dommus_config", valor }, { onConflict: "chave" });
  if (r && r.error) throw new Error(r.error.message);
  return valor;
}

/* 10/12/2026: o WhatsApp oficial sai sempre do número fixo da central (4020-2109, telefone público). O formato exato
   vem dos atendimentos do Conecta; tipo de atendimento e situação inicial vêm do atendimento de referência
   (COD ATENDIMENTO configurado, ex.: 139869). Completa uma vez e grava; não precisa configurar na Central de e-mail. */
const NUMERO_FIXO = "40202109";
const idOuNum = (v) => digitos(v && typeof v === "object" ? (v.id != null ? v.id : v.codigo) : v);
async function completarConfig(cfg) {
  const novo = {};
  if (fim8(cfg.contatoOrigem) !== NUMERO_FIXO) {
    let achado = "";
    try {
      const lista = await dommus.atendimentos(hojeIso(-30), hojeIso(), {});
      const a = lista.find((x) => fim8(x.contato_origem) === NUMERO_FIXO);
      achado = a ? digitos(a.contato_origem) : "";
    } catch (e) { console.warn("[dommus] número fixo: " + e.message); }
    novo.contatoOrigem = achado || "55" + NUMERO_FIXO;
  }
  if (!cfg.tipoAtendimento || !cfg.situacao) {
    let ref = cfg.atendimentoRef ? String(cfg.atendimentoRef) : "";
    if (!ref) { try { ref = await atendimentoReferencia({ contatoOrigem: novo.contatoOrigem || cfg.contatoOrigem }); } catch (e) {} }
    if (ref) {
      try {
        const at = await dommus.atendimento(ref);
        const t = idOuNum(at && (at.tipo_atendimento != null ? at.tipo_atendimento : at.id_tipo_atendimento));
        const st = idOuNum(at && (at.situacao != null ? at.situacao : at.id_situacao));
        if (!cfg.tipoAtendimento && t) novo.tipoAtendimento = t;
        if (!cfg.situacao && st) novo.situacao = st;
      } catch (e) { console.warn("[dommus] atendimento de referência " + ref + ": " + e.message); }
    }
  }
  if (!Object.keys(novo).length) return cfg;
  try { await gravarConfig(novo); } catch (e) { console.warn("[dommus] gravar config: " + e.message); }
  return Object.assign({}, cfg, novo);
}

function exigirConfig(cfg) {
  const falta = [];
  if (!cfg.tipoAtendimento) falta.push("tipo de atendimento");
  if (!cfg.situacao) falta.push("situação inicial");
  if (falta.length) throw new Error("Não achei " + falta.join(" e ") + " no atendimento de referência do Conecta"
    + (cfg.atendimentoRef ? " (COD ATENDIMENTO " + cfg.atendimentoRef + ")" : "") + ". Confira o código em Configurar Dommus e tente de novo.");
}

async function souAdmin(req) {
  // Perfil ADMINISTRADOR ou "Assumir como administrador" ligado (lib/integra-auth.adminDoPedido).
  try { return await require("../../lib/integra-auth").adminDoPedido(req); } catch (e) { return false; }
}

// Nome do operador (operadorRetorno / dono da carteira) -> e-mail do cadastro do Integra.
async function emailDoOperador(nome) {
  const n = String(nome || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\./g, " ").replace(/\s+/g, " ").trim().toUpperCase();
  if (!n) return "";
  const r = await sb().from("usuarios").select("nome, email, sienge_user, status").eq("status", "ATIVO").limit(2000);
  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\./g, " ").replace(/\s+/g, " ").trim().toUpperCase();
  const u = (r.data || []).find((x) => norm(x.nome) === n || norm(x.sienge_user) === n);
  return u ? String(u.email || "").toLowerCase() : "";
}

async function clienteDe(customerId) {
  const r = await sb().from("sienge_customers").select("id, name, phones").eq("id", String(customerId)).maybeSingle();
  if (r && r.error) throw new Error("Não consegui ler o cliente: " + r.error.message);
  if (!r || !r.data) throw new Error("Cliente " + customerId + " não encontrado.");
  let phones = r.data.phones;
  if (typeof phones === "string") { try { phones = JSON.parse(phones); } catch (e) { phones = []; } }
  return { id: String(r.data.id), nome: String(r.data.name || ""), celular: celularDe(phones) };
}

const idDe = (o) => (o && (o.id || o.id_atendimento || o.atendimento_id || (o.atendimento && o.atendimento.id))) || null;

// Atendimento do cliente no número da empresa (últimos 90 dias); senão abre um novo.
async function atendimentoDoCliente(cfg, cli, atendenteEmail, avisos) {
  const tel = dommus.telefoneDommus(cli.celular);
  let achados = [];
  try { achados = await dommus.atendimentos(hojeIso(-90), hojeIso(), { contato_destino: tel }); } catch (e) { avisos.push("Busca de atendimento: " + e.message); }
  const doNumero = achados.filter((a) => !cfg.contatoOrigem || fim8(a.contato_origem) === fim8(cfg.contatoOrigem));
  doNumero.sort((a, b) => String(b.atualizado_em || b.data_hora_atendimento || "").localeCompare(String(a.atualizado_em || a.data_hora_atendimento || "")));
  if (doNumero[0] && idDe(doNumero[0])) return { id: String(idDe(doNumero[0])), novo: false };

  const base = {
    contato_origem: cfg.contatoOrigem,
    contato_atendimento: tel,
    nome: cli.nome || ("Cliente " + cli.id),
    data_hora_atendimento: agoraDommus(),
    meio_comunicacao: "whatsapp",
    tipo_atendimento: Number(cfg.tipoAtendimento),
    situacao: Number(cfg.situacao),
    tags: "integra,cliente " + cli.id
  };
  const atendente = atendenteEmail ? (cfg.deParaAtendentes[atendenteEmail] || atendenteEmail) : "";
  try {
    const r = await dommus.criarAtendimento(Object.assign({}, base, atendente ? { atendente } : { distribuir: true }));
    if (idDe(r)) return { id: String(idDe(r)), novo: true, atendente: atendente || "distribuído" };
    throw new Error("O Dommus não devolveu o id do atendimento.");
  } catch (e) {
    if (!atendente) throw e;
    // Operador não reconhecido no Conecta: distribuição automática do próprio Conecta.
    avisos.push("Operador " + atendente + " não aceito pelo Conecta (" + e.message + "); atendimento distribuído automaticamente.");
    const r = await dommus.criarAtendimento(Object.assign({}, base, { distribuir: true }));
    if (!idDe(r)) throw new Error("O Dommus não devolveu o id do atendimento.");
    return { id: String(idDe(r)), novo: true, atendente: "distribuído" };
  }
}

async function guardarAnexoPendente(atendimentoId, base64, nome) {
  const caminho = "dommus-pendentes/" + atendimentoId + "/" + Date.now() + "-" + String(nome || "anexo.pdf").replace(/[^\w.-]/g, "_");
  const up = await sb().storage.from("arquivos").upload(caminho, Buffer.from(base64, "base64"), { contentType: "application/pdf", upsert: true });
  if (up && up.error) throw new Error(up.error.message);
  return caminho;
}

async function gravarOcorrencia(linha) {
  const r = await sb().from("customer_notes").upsert(linha, { onConflict: "id", ignoreDuplicates: true });
  if (r && r.error) throw new Error("Banco não gravou a ocorrência: " + r.error.message);
}

/* Envio para um cliente (Central ou Agenda). o: { customerId, titulo, templateId, templateNome, tags, anexo, promiseDate,
   origem: "agenda"|"central", autor, atendenteEmail, operadorRetorno, envioId } */
async function enviarParaCliente(o) {
  const cfg = await completarConfig(await lerConfig());
  exigirConfig(cfg);
  const avisos = [];
  const cli = await clienteDe(o.customerId);
  const agenda = o.origem === "agenda";
  const titulo = String(o.titulo || "").replace(/\D/g, "");
  const baseOc = {
    customer_id: cli.id, canal: CANAL, iniciativa: agenda ? "Ativo" : null, reminder: "",
    sale_id: titulo || null, receivable_bill_id: titulo || null, pinned: false, origem: "dommus",
    author: o.autor || (agenda ? "Operador" : "Conecta Dommus (automático)")
  };
  const falhar = async (motivo) => {
    const em = new Date().toISOString();
    await gravarOcorrencia(Object.assign({}, baseOc, {
      id: "dommus-falha-" + crypto.createHash("sha1").update(cli.id + "|" + o.templateId + "|" + em).digest("hex").slice(0, 20),
      date: em, updated_at: em, promise_status: null, promise_date: null,
      text: ("WHATSAPP DOMMUS NÃO ENVIADO (" + (o.templateNome || "template " + o.templateId) + "): " + motivo).slice(0, 1500),
      extra: { templateId: o.templateId, templateNome: o.templateNome || "", erro: motivo, centralEmailEnvioId: o.envioId || null }
    })).catch(() => {});
    return { ok: false, erro: motivo };
  };
  if (!o.templateId) throw new Error("Escolha o template.");
  if (!cli.celular) return falhar("cliente sem celular válido no cadastro");

  let at;
  try { at = await atendimentoDoCliente(cfg, cli, o.atendenteEmail, avisos); } catch (e) { return falhar("não consegui abrir o atendimento no Conecta: " + e.message); }
  if (!cfg.atendimentoRef) { try { await gravarConfig({ atendimentoRef: at.id }); } catch (e) {} }

  let msg;
  try { msg = await dommus.enviarTemplate(at.id, o.templateId, o.tags || {}); } catch (e) { return falhar("template recusado: " + e.message); }
  const det = dommus.detalhes(msg);
  const mensagemId = String((msg && msg.id) || crypto.randomBytes(6).toString("hex"));

  let anexo = null;
  if (o.anexo && o.anexo.base64) {
    const nome = String(o.anexo.nome || "documento.pdf");
    try {
      await dommus.enviarArquivo(at.id, o.anexo.base64, nome);
      anexo = { nome, status: "enviado" };
    } catch (e) {
      // Fora da janela de 24h a Meta só aceita template: o arquivo vai quando o cliente responder.
      try {
        anexo = { nome, status: "pendente", caminho: await guardarAnexoPendente(at.id, o.anexo.base64, nome), erro: String(e.message).slice(0, 200) };
      } catch (e2) {
        anexo = { nome, status: "falhou", erro: String(e.message).slice(0, 200) };
      }
    }
  }

  const em = String((msg && msg.criado_em) || new Date().toISOString());
  const conteudo = String((msg && msg.conteudo) || "").trim();
  const retorno = /^\d{4}-\d{2}-\d{2}$/.test(String(o.promiseDate || "")) ? o.promiseDate : null;
  await gravarOcorrencia(Object.assign({}, baseOc, {
    id: "dommus-" + mensagemId,
    date: em, updated_at: em,
    text: ("WHATSAPP DOMMUS (" + (o.templateNome || "template " + o.templateId) + ") ENVIADO PARA " + mascarar(cli.celular)
      + (conteudo ? ": " + conteudo : "")
      + (anexo ? " · ANEXO " + anexo.nome + (anexo.status === "enviado" ? " ENVIADO" : (anexo.status === "pendente" ? " PENDENTE (VAI QUANDO O CLIENTE RESPONDER)" : " NÃO ENVIADO")) : "")).slice(0, 1800),
    promise_status: retorno ? "Pendente" : null,
    promise_date: retorno,
    extra: Object.assign({
      dommusAtendimentoId: at.id, dommusMensagemId: mensagemId, templateId: String(o.templateId), templateNome: o.templateNome || "",
      telefone: cli.celular, situacao: det.situacao || "", messageSid: det.MessageSid || "", atendente: at.atendente || "",
      enviadoEm: em, centralEmailEnvioId: o.envioId || null
    }, anexo ? { anexo: { nome: anexo.nome, status: anexo.status } } : {}, anexo && anexo.status === "pendente" ? { anexoPendente: { caminho: anexo.caminho, nome: anexo.nome } } : {},
    o.operadorRetorno ? { operadorRetorno: String(o.operadorRetorno) } : {}, avisos.length ? { avisos } : {})
  }));

  if (cfg.anotarNoConecta && titulo) {
    try { await dommus.anotar(at.id, "Registro do Integra: mensagem enviada sobre o título " + titulo + "."); } catch (e) {}
  }
  return { ok: true, atendimentoId: at.id, atendimentoNovo: at.novo, mensagemId, conteudo, situacao: det.situacao || "", anexo, telefone: mascarar(cli.celular), avisos };
}

async function atendimentoReferencia(cfg) {
  if (cfg.atendimentoRef) return String(cfg.atendimentoRef);
  const lista = await dommus.atendimentos(hojeIso(-30), hojeIso(), cfg.contatoOrigem ? { contato_origem: [cfg.contatoOrigem] } : {});
  const a = lista.find((x) => !cfg.contatoOrigem || fim8(x.contato_origem) === fim8(cfg.contatoOrigem)) || lista[0];
  return a && idDe(a) ? String(idDe(a)) : "";
}

async function testar() {
  const saida = { configurada: dommus.configurada(), slug: dommus.slug(), login: "", situacoes: [], tipos: [], contatosOrigem: [], templates: [], config: null, erro: "" };
  if (!saida.configurada) { saida.erro = "Faltam variáveis na Vercel: DOMMUS_CHAVE_DESENVOLVEDOR, DOMMUS_USUARIO e DOMMUS_SENHA."; return saida; }
  try { await dommus.login(true); saida.login = "OK"; } catch (e) { saida.login = "Falhou"; saida.erro = e.message; return saida; }
  try { saida.situacoes = (await dommus.situacoes()).map((s) => ({ id: s.id, nome: s.nome || s.descricao || s.situacao || "" })); } catch (e) { saida.erro += "Situações: " + e.message + ". "; }
  try { saida.tipos = (await dommus.tiposAtendimento()).map((s) => ({ id: s.id, nome: s.nome || s.descricao || "" })); } catch (e) { saida.erro += "Tipos: " + e.message + ". "; }
  const cfg = await lerConfig();
  saida.config = Object.assign({}, cfg);
  try {
    const lista = await dommus.atendimentos(hojeIso(-7), hojeIso(), {});
    const cont = {};
    lista.forEach((a) => { if (a.contato_origem) cont[a.contato_origem] = (cont[a.contato_origem] || 0) + 1; });
    saida.contatosOrigem = Object.entries(cont).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([numero, atendimentos]) => ({ numero, atendimentos }));
    saida.atendimentosSemana = lista.length;
    const ref = cfg.atendimentoRef || (lista.find((x) => !cfg.contatoOrigem || fim8(x.contato_origem) === fim8(cfg.contatoOrigem)) || {}).id;
    if (ref) saida.templates = (await dommus.templates(ref)).map((t) => ({ id: t.id, nome: t.nome }));
  } catch (e) { saida.erro += "Atendimentos/templates: " + e.message + ". "; }
  return saida;
}

/* 10/12/2026: variáveis do template entre colchetes duplos ([[data_generica]]): o Dommus recusa o envio se faltar alguma.
   O formato do template não é documentado, então procura no objeto inteiro. */
function resumoTemplate(t) {
  const bruto = JSON.stringify(t || {});
  const tags = [];
  (bruto.match(/\[\[\s*([\w.-]+)\s*\]\]/g) || []).forEach((m) => {
    const k = m.replace(/[[\]\s]/g, "");
    if (k && tags.indexOf(k) < 0) tags.push(k);
  });
  const campos = ["corpo", "texto", "conteudo", "mensagem", "body", "template", "text"];
  let texto = "";
  for (const c of campos) { if (t && typeof t[c] === "string" && t[c].trim()) { texto = t[c]; break; } }
  if (!texto && t && Array.isArray(t.components)) {
    const b = t.components.find((x) => x && typeof x.text === "string");
    if (b) texto = b.text;
  }
  return { id: t.id, nome: t.nome, tags, texto: String(texto || "").slice(0, 1500) };
}

/* ---------- 11/12/2026: simulação dos templates ----------
   Manda cada template aprovado SEM variáveis para o celular de teste (dommus_config.celularTeste). O Dommus recusa os que
   têm variáveis e diz quais faltam ("as tags: [x, y] não foram preenchidas"); os que não têm variável são entregues no
   WhatsApp de teste. Em lotes (a função da Vercel tem 60 s): { desde, limite } e a tela chama até acabar.
   Resultado em configuracoes "dommus_templates_simulacao" { em, por, celular (mascarado), itens: { id: {...} } }. */
const SIM_CHAVE = "dommus_templates_simulacao";
function tagsFaltando(texto) {
  const m = String(texto || "").match(/tags?\s*:?\s*\[([^\]]+)\]\s*n[ãa]o\s+foram\s+preenchid/i);
  return m ? m[1].split(/[,;\s]+/).map((x) => x.replace(/["'\[\]]/g, "").trim()).filter(Boolean) : [];
}
// Variáveis já descobertas na simulação entram na lista de templates (o modal do WhatsApp pede as certas).
async function comTagsConhecidas(lista) {
  let sim = { itens: {} };
  try { sim = await lerSimulacao(); } catch (e) {}
  return lista.map((t) => {
    const s0 = sim.itens[String(t.id)];
    const extra = s0 ? [].concat(s0.tagsFaltando || [], s0.tagsDoTexto || []) : [];
    const tags = [...new Set([].concat(t.tags || [], extra))];
    return Object.assign({}, t, { tags }, s0 && s0.cobranca != null ? { cobranca: s0.cobranca } : {});
  });
}
async function lerSimulacao() {
  const r = await sb().from("configuracoes").select("valor").eq("chave", SIM_CHAVE).maybeSingle();
  let v = r && r.data ? r.data.valor : null;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
  v = v && typeof v === "object" ? v : {};
  if (!v.itens || typeof v.itens !== "object") v.itens = {};
  return v;
}
async function gravarSimulacao(v) {
  const r = await sb().from("configuracoes").upsert({ chave: SIM_CHAVE, valor: v }, { onConflict: "chave" });
  if (r && r.error) throw new Error(r.error.message);
}
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function simularTemplates(corpo, quem) {
  const cfg = await completarConfig(await lerConfig());
  exigirConfig(cfg);
  if (!cfg.celularTeste) throw Object.assign(new Error("Informe o celular de teste em Configurar Dommus."), { http: 400 });
  const avisos = [];
  const at = await atendimentoDoCliente(cfg, { id: "teste", nome: "Teste Integra (simulação de templates)", celular: cfg.celularTeste }, "", avisos);
  const todos = (await dommus.templates(at.id)).map(resumoTemplate);
  const desde = Math.max(0, Number(corpo.desde) || 0);
  const limite = Math.min(12, Math.max(1, Number(corpo.limite) || 8));
  const lote = todos.slice(desde, desde + limite);
  const sim = await lerSimulacao();
  if (!desde) { sim.itens = Object.fromEntries(Object.entries(sim.itens).filter(([, x]) => x && x.cobranca != null).map(([k, x]) => [k, { cobranca: x.cobranca }])); }
  const inicio = Date.now();
  let feitos = 0;
  for (const t of lote) {
    if (Date.now() - inicio > 40000) break;
    const item = { id: String(t.id), nome: t.nome || "", tagsDoTexto: t.tags || [], texto: t.texto || "", em: new Date().toISOString() };
    try {
      await dommus.enviarTemplate(at.id, t.id, {});
      Object.assign(item, { ok: true, erro: "", tagsFaltando: [] });
    } catch (e) {
      const msg = String((e && e.message) || e).slice(0, 400);
      Object.assign(item, { ok: false, erro: msg, tagsFaltando: tagsFaltando(msg) });
    }
    const antes = sim.itens[item.id] || {};
    sim.itens[item.id] = Object.assign(item, antes.cobranca != null ? { cobranca: antes.cobranca } : {});
    feitos++;
    await esperar(1500);
  }
  Object.assign(sim, { em: new Date().toISOString(), por: quem || "", celular: mascarar(cfg.celularTeste), total: todos.length, atendimentoId: at.id });
  await gravarSimulacao(sim);
  const proximo = desde + feitos;
  return { total: todos.length, feitos: proximo, acabou: proximo >= todos.length, proximo, avisos, itens: Object.values(sim.itens) };
}
async function marcarTemplateCobranca(id, valor) {
  const sim = await lerSimulacao();
  const k = String(id || "").replace(/[^\w-]/g, "").slice(0, 60);
  if (!k) throw Object.assign(new Error("Template inválido."), { http: 400 });
  sim.itens[k] = Object.assign(sim.itens[k] || { id: k }, { cobranca: valor === null ? null : !!valor });
  await gravarSimulacao(sim);
  return { ok: true };
}

/* ---------- rotina: respostas do cliente e anexos pendentes ---------- */
async function rotina() {
  const desde = new Date(Date.now() - 15 * 86400000).toISOString();
  const r = await sb().from("customer_notes").select("id, customer_id, date, extra, sale_id")
    .eq("origem", "dommus").gte("date", desde).not("extra->>dommusAtendimentoId", "is", null).order("date", { ascending: false }).limit(500);
  if (r.error) throw new Error(r.error.message);
  const porAt = new Map();
  (r.data || []).forEach((n) => { const id = String(n.extra.dommusAtendimentoId); if (!porAt.has(id)) porAt.set(id, []); porAt.get(id).push(n); });
  const resumo = { atendimentos: porAt.size, respostas: 0, anexosEnviados: 0, erros: 0 };
  let n = 0;
  for (const [atId, notas] of porAt) {
    if (++n > 60) break;
    let at;
    try { at = await dommus.atendimento(atId); } catch (e) { resumo.erros++; continue; }
    const primeiraEnvio = notas.map((x) => Date.parse(x.date)).filter(Number.isFinite).sort((a, b) => a - b)[0] || 0;
    const recebidas = dommus.mensagensDe(at).filter((m) => String(m.direcao || "").toLowerCase() === "recebido" && Date.parse(m.criado_em || m.data || "") > primeiraEnvio);
    const nota = notas.find((x) => !x.extra.resposta) || notas[0];
    for (const m of recebidas) {
      const mid = String(m.id || crypto.createHash("sha1").update(atId + (m.criado_em || "") + (m.conteudo || "")).digest("hex").slice(0, 16));
      const em = String(m.criado_em || new Date().toISOString());
      const texto = String(m.conteudo || (m.tipo_conteudo && m.tipo_conteudo !== 1 ? "(arquivo ou mídia)" : "")).slice(0, 1500);
      const ocId = "dommus-resp-" + mid;
      const ja = await sb().from("customer_notes").select("id").eq("id", ocId).maybeSingle();
      if (ja && ja.data) continue;
      await gravarOcorrencia({
        id: ocId, customer_id: nota.customer_id, date: em, updated_at: em, author: "Cliente (WhatsApp)",
        text: ("RESPOSTA DO CLIENTE NO WHATSAPP (CONECTA DOMMUS): " + texto).slice(0, 1800),
        canal: CANAL, iniciativa: "Receptivo", reminder: "", promise_status: "Pendente", promise_date: hojeIso(),
        sale_id: nota.sale_id || null, receivable_bill_id: nota.sale_id || null, pinned: false, origem: "dommus",
        extra: Object.assign({ dommusAtendimentoId: atId, dommusMensagemId: mid, resposta: true }, nota.extra.operadorRetorno ? { operadorRetorno: nota.extra.operadorRetorno } : {})
      }).catch(() => { resumo.erros++; });
      // Card "Respostas de clientes" (mesma tabela da caixa recebimentos@).
      await sb().from("caixa_recebimentos_mensagens").upsert({
        id: "wa-" + crypto.createHash("sha1").update(atId + "|" + mid).digest("hex").slice(0, 29),
        conversation_id: "dommus-" + atId, caixa: "whatsapp-dommus", pasta: CANAL, de: mascarar(nota.extra.telefone),
        assunto: "Resposta no WhatsApp", recebido_em: em, preview: texto.slice(0, 500), customer_id: String(nota.customer_id),
        customer_ids: [String(nota.customer_id)], classificacao: "cliente", status: "pendente", operador: nota.extra.operadorRetorno || "",
        extra: { dommusAtendimentoId: atId, dommusMensagemId: mid }
      }, { onConflict: "id", ignoreDuplicates: true }).then(() => {}, () => {});
      resumo.respostas++;
    }
    // Cliente respondeu: a janela de 24h abriu, manda os anexos pendentes.
    if (recebidas.length) {
      for (const p of notas.filter((x) => x.extra && x.extra.anexoPendente)) {
        try {
          const dl = await sb().storage.from("arquivos").download(p.extra.anexoPendente.caminho);
          if (dl.error) throw new Error(dl.error.message);
          const b64 = Buffer.from(await dl.data.arrayBuffer()).toString("base64");
          await dommus.enviarArquivo(atId, b64, p.extra.anexoPendente.nome);
          const extra = Object.assign({}, p.extra, { anexo: { nome: p.extra.anexoPendente.nome, status: "enviado", enviadoEm: new Date().toISOString() } });
          delete extra.anexoPendente;
          await sb().from("customer_notes").update({ extra }).eq("id", p.id);
          resumo.anexosEnviados++;
        } catch (e) { resumo.erros++; }
      }
    }
  }
  return resumo;
}

async function handler(req, res) {
  if (/dommus-rotina/.test(String(req.url || ""))) {
    if (!cronAutorizado(req)) return responder(res, 401, { error: "Rotina não autorizada." });
    if (!dommus.configurada()) return responder(res, 200, { ok: true, pulado: "Dommus não configurado." });
    try { return responder(res, 200, { ok: true, resumo: await rotina() }); } catch (e) { return responder(res, 502, { error: String(e.message || e).slice(0, 300) }); }
  }
  if (String(req.method || "").toUpperCase() !== "POST") return responder(res, 405, { error: "Use POST." });
  let corpo;
  try { corpo = await lerCorpo(req); } catch (e) { return responder(res, 400, { error: e.message }); }
  const acao = String(corpo.acao || "");
  try {
    if (acao === "simularTemplates" || acao === "marcarTemplate") {
      if (!(await souAdmin(req))) return responder(res, 403, { error: "Só o administrador." });
      if (acao === "marcarTemplate") return responder(res, 200, await marcarTemplateCobranca(corpo.id, corpo.cobranca));
      return responder(res, 200, await simularTemplates(corpo, String(req.integraEmail || "").toLowerCase()));
    }
    if (acao === "simulacao") {
      const v = await lerSimulacao();
      return responder(res, 200, { em: v.em || null, por: v.por || "", celular: v.celular || "", total: v.total || 0, itens: Object.values(v.itens || {}) });
    }
    if (acao === "testar" || acao === "gravarConfig" || acao === "rotina") {
      if (!(await souAdmin(req))) return responder(res, 403, { error: "Só o administrador." });
      if (acao === "testar") return responder(res, 200, await testar());
      if (acao === "rotina") return responder(res, 200, { ok: true, resumo: await rotina() });
      return responder(res, 200, { ok: true, config: await gravarConfig(corpo.config || {}) });
    }
    if (acao === "config") {
      const c = await lerConfig();
      return responder(res, 200, { configurada: dommus.configurada(), config: Object.assign({}, c, { celularTeste: c.celularTeste ? mascarar(c.celularTeste) : "" }) });
    }
    if (acao === "templates") {
      const cfg = await lerConfig();
      // Cada etapa diz o que o Dommus recusou (o 401 "Usuário não possui acesso" é permissão do usuário da API no Conecta).
      const etapa = async (nome, fn) => {
        try { return await fn(); } catch (e) {
          const acesso = e && (e.status === 401 || e.status === 403);
          if (!acesso) throw new Error(nome + ": " + e.message);
          // Detalhe técnico fica no log da Vercel; a tela recebe uma frase curta.
          console.warn("[dommus] " + nome + ": " + e.message);
          throw new Error("O Dommus recusou (" + nome + "): o login funcionou, mas o usuário da API ainda não tem permissão para os templates do WhatsApp no Conecta. Peça ao Dommus para liberar no perfil dele.");
        }
      };
      let ref = cfg.atendimentoRef ? String(cfg.atendimentoRef) : "";
      if (!ref) {
        try { ref = await atendimentoReferencia(cfg); } catch (e) {
          if (e && (e.status === 401 || e.status === 403)) {
            throw new Error("O usuário da API do Dommus não pode listar atendimentos (" + e.message + "). Para ler os templates, um administrador informa o número de um atendimento qualquer do Conecta em Central de E-mail > Configurar Dommus. Ou peça ao Dommus para liberar a listagem de atendimentos para esse usuário.");
          }
          throw new Error("Listar atendimentos (GET /atendimento): " + e.message);
        }
      }
      if (!ref) throw new Error("Nenhum atendimento do número da empresa nos últimos 30 dias para ler os templates. Faça um primeiro envio ou informe o número na configuração.");
      let lista;
      try {
        lista = await etapa("Templates do WhatsApp (GET /atendimento/" + ref + "/whatsapp/templates)", () => dommus.templates(ref));
      } catch (e) {
        // 10/12/2026: número de referência que não existe no Conecta (404): tenta um atendimento recente da lista;
        // se não der, explica o motivo e pede o id de API ao Dommus (a tela mostra o campo para corrigir).
        if (!/HTTP 404|não encontrado/i.test(String(e.message))) throw e;
        let outro = "", porque = "";
        try { outro = await atendimentoReferencia({ contatoOrigem: cfg.contatoOrigem }); } catch (x) { porque = String((x && x.message) || x); console.warn("[dommus] listar atendimentos: " + porque); }
        if (outro && outro !== ref) {
          lista = await etapa("Templates do WhatsApp (GET /atendimento/" + outro + "/whatsapp/templates)", () => dommus.templates(outro));
          await gravarConfig({ atendimentoRef: outro }).catch(() => {});
          return responder(res, 200, { templates: await comTagsConhecidas(lista.map(resumoTemplate)), numero: "4020-2109" });
        }
        // O "Processo" que aparece na tela do Conecta (ex.: 00358) não é o id da API: o 358 também deu 404.
        const lst = porque ? " A busca automática de atendimentos também falhou: " + porque + "." : (outro ? "" : " A busca automática não achou atendimentos do número da empresa nos últimos 30 dias.");
        throw new Error("O número " + ref + " não é um id de atendimento da API do Dommus (404)." + lst + " Use o COD ATENDIMENTO (1ª coluna do Filtro de pesquisa do Conecta, ex.: 146547) de um atendimento de WhatsApp do número da empresa, não o COD PROCESSO, e informe esse número aqui.");
      }
      if (!cfg.atendimentoRef) await gravarConfig({ atendimentoRef: ref }).catch(() => {});
      return responder(res, 200, { templates: await comTagsConhecidas(lista.map(resumoTemplate)), numero: "4020-2109" });
    }
    if (acao === "enviar") {
      const quem = String(req.integraEmail || "").toLowerCase();
      const r = await enviarParaCliente({
        customerId: String(corpo.customerId || "").replace(/\D/g, ""), titulo: corpo.titulo, templateId: corpo.templateId,
        templateNome: String(corpo.templateNome || "").slice(0, 200), tags: corpo.tags && typeof corpo.tags === "object" ? corpo.tags : {},
        anexo: corpo.anexo, promiseDate: corpo.promiseDate, origem: corpo.origem === "agenda" ? "agenda" : "central",
        autor: String(corpo.autor || quem || "Operador").slice(0, 120), atendenteEmail: quem, operadorRetorno: corpo.operadorRetorno || corpo.autor || ""
      });
      return responder(res, r.ok ? 200 : 422, r.ok ? r : { error: r.erro, ok: false });
    }
    return responder(res, 400, { error: "Ação desconhecida." });
  } catch (e) {
    return responder(res, (e && e.http) || 502, { error: String((e && e.message) || e).slice(0, 300) });
  }
}

module.exports = handler;
module.exports.enviarParaCliente = enviarParaCliente;
module.exports.emailDoOperador = emailDoOperador;
module.exports.rotina = rotina;
module.exports.lerConfig = lerConfig;
module.exports._teste = { tagsFaltando, normalizarCelular, simularTemplates, comTagsConhecidas };
