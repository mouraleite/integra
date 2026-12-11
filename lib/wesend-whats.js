/* WeSend Publish WhatsApp (CTD Digital): NEX por WhatsApp com os 3 selos de tempo (envio, entrega e leitura).
   Documentação: https://ctddigital.ctd.com.br/WeSendDoc/wesendpublish/api/
   É outra API (base ctdweb/api/integracao), com token próprio, mas o MESMO login da plataforma
   (WESEND_EMAIL / WESEND_SENHA na Vercel). Se a CTD pedir usuário separado: WESEND_WHATS_EMAIL / WESEND_WHATS_SENHA.
   O template é o aprovado na plataforma (ex.: "Notificação extrajudicial inadimplência"), com anexo:
   cada destinatário leva a NEX dele (AnexoUnico:false). Telefone: 55 + DDD + 9 dígitos (13 caracteres). */
const BASE = "https://ctddigital.ctd.com.br/ctdweb/api/integracao";

// TipoEventoID dos eventos do WhatsApp.
const EVENTO = { ENVIADO: 7, ENTREGUE: 8, LIDO: 9, ENFILEIRADO: 12, ERROS: [4, 5, 6, 10, 11] };

function credenciais() {
  return {
    email: String(process.env.WESEND_WHATS_EMAIL || process.env.WESEND_EMAIL || process.env.ENVIAR_EMAIL || "").trim(),
    senha: String(process.env.WESEND_WHATS_SENHA || process.env.WESEND_SENHA || "")
  };
}

function configurada() {
  const c = credenciais();
  return !!(c.email && c.senha);
}

function lerJson(texto) {
  const s = String(texto || "").trim();
  if (!s) return null;
  try { return JSON.parse(s); } catch (e) {}
  try { return JSON.parse(s.replace(/,\s*([}\]])/g, "$1")); } catch (e) {}
  return s;
}

// Campo em qualquer caixa (a documentação mistura "Token" e "token").
function campo(o, nome) {
  if (!o || typeof o !== "object") return undefined;
  if (o[nome] !== undefined) return o[nome];
  const k = Object.keys(o).find((x) => x.toLowerCase() === nome.toLowerCase());
  return k ? o[k] : undefined;
}

const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));

// 429 (limite de requisições) e 503: espera o Retry-After (até 20 s) e tenta de novo, 3 vezes.
async function chamar(caminho, opts) {
  const esperas = [2000, 5000, 10000];
  for (let i = 0; ; i++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), (opts && opts.timeout) || 45000);
    let r;
    try {
      r = await fetch(BASE + caminho, Object.assign({}, opts, { signal: ctrl.signal }));
    } finally {
      clearTimeout(timer);
    }
    if ((r.status === 429 || r.status === 503) && i < esperas.length) {
      const ra = Number(r.headers.get("retry-after"));
      await espera(Number.isFinite(ra) && ra > 0 ? Math.min(20000, ra * 1000) : esperas[i]);
      continue;
    }
    return r;
  }
}

/* ---------- token ---------- */
let sessao = null;

function quando(v, padraoMs) {
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : Date.now() + padraoMs;
}

function guardar(j) {
  const tk = campo(j, "token");
  if (!tk) throw new Error("A WeSend WhatsApp não devolveu o token de acesso.");
  sessao = {
    token: tk,
    expira: quando(campo(j, "expiraToken"), 25 * 60000),
    renovacao: campo(j, "tokenRenovacao") || "",
    expiraRenovacao: quando(campo(j, "expiraTokenRenovacao"), 0),
    clientes: campo(j, "clientes") || []
  };
  return sessao;
}

async function login() {
  const c = credenciais();
  if (!c.email || !c.senha) throw new Error("WeSend WhatsApp não configurada na Vercel (e-mail e senha).");
  const r = await chamar("/autenticacao", {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ email: c.email, senha: c.senha })
  });
  const j = lerJson(await r.text());
  if (r.status !== 200) {
    const msg = typeof j === "string" ? j : (j && (campo(j, "erro") || campo(j, "message"))) || "";
    throw new Error("A WeSend WhatsApp recusou o login (" + r.status + ")" + (msg ? ": " + String(msg).slice(0, 160) : "."));
  }
  return guardar(j);
}

async function renovar() {
  const r = await chamar("/renovar", {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ token: sessao.token, tokenRenovacao: sessao.renovacao })
  });
  if (r.status !== 200) throw new Error("renovação recusada");
  return guardar(lerJson(await r.text()));
}

async function token(forcarLogin) {
  const agora = Date.now();
  if (!forcarLogin && sessao && sessao.expira - agora > 60000) return sessao.token;
  if (!forcarLogin && sessao && sessao.renovacao && sessao.expiraRenovacao - agora > 60000) {
    try { return (await renovar()).token; } catch (e) {}
  }
  return (await login()).token;
}

async function autenticado(caminho, opts) {
  for (let i = 0; i < 2; i++) {
    const tk = await token(i > 0);
    const headers = Object.assign({ Accept: "application/json" }, (opts && opts.headers) || {}, { Authorization: "Bearer " + tk });
    const r = await chamar(caminho, Object.assign({}, opts, { headers }));
    if (r.status === 401 && i === 0) continue;
    return r;
  }
  throw new Error("WeSend WhatsApp: acesso negado (401).");
}

/* ---------- telefone ---------- */
// Primeiro celular válido do cliente (phones do Sienge: [{ areaCode, number }]) no formato 55DDD9XXXXXXXX.
function celularDe(phones) {
  const lista = Array.isArray(phones) ? phones : [];
  for (const p of lista) {
    if (!p) continue;
    let ddd = String(p.areaCode || p.ddd || "").replace(/\D/g, "");
    let num = String(p.number || p.phoneNumber || p.phone || "").replace(/\D/g, "");
    if (!ddd && num.length >= 10) {
      if (num.startsWith("55") && num.length >= 12) num = num.slice(2);
      // Sienge grava muito como 0 + DDD + número (015988072166) ou 0 + operadora + DDD + número (01415988072166).
      if (num.startsWith("0")) { num = num.replace(/^0+/, ""); if (num.length >= 12) num = num.slice(2); }
      ddd = num.slice(0, 2);
      num = num.slice(2);
    }
    ddd = ddd.replace(/^0+/, "");
    if (num.length === 8 && /^[6-9]/.test(num)) num = "9" + num; // celular antigo sem o 9
    if (/^[1-9][1-9]$/.test(ddd) && /^9\d{8}$/.test(num)) return "55" + ddd + num;
  }
  return "";
}

/* ---------- templates, emissão e eventos ---------- */
// Templates aprovados na plataforma: [{ templateId, template, temAnexo, layout, variaveis: [..], remetente, nomeServico }]
async function templates() {
  const r = await autenticado("/templates", { method: "GET" });
  const j = lerJson(await r.text());
  if (r.status !== 200) throw new Error("A WeSend WhatsApp não devolveu os templates (" + r.status + ").");
  const lista = Array.isArray(j) ? j : (campo(j, "templates") || campo(j, "dados") || []);
  return (Array.isArray(lista) ? lista : []).map((t) => ({
    templateId: campo(t, "templateId"),
    template: String(campo(t, "template") || ""),
    temAnexo: !!campo(t, "temAnexo"),
    layout: String(campo(t, "layout") || "").slice(0, 4000),
    variaveis: (campo(t, "variaveis") || []).map((v) => (typeof v === "string" ? v : String(campo(v, "codigo") || campo(v, "nome") || ""))).filter(Boolean),
    remetente: String(campo(t, "remetente") || ""),
    nomeServico: String(campo(t, "nomeServico") || "")
  }));
}

/* o: { id, telefone (13 dígitos), templateId, variaveis: { codigo: valor }, pdfBase64, nomeArquivo }
   IdNoSistemaDeOrigem = id (o envio do Integra + "_wa"): é por ele que os eventos são consultados. */
async function emitir(o) {
  const tel = String(o.telefone || "").replace(/\D/g, "");
  if (!/^55\d{11}$/.test(tel)) throw new Error("Celular inválido para o WhatsApp.");
  const dest = {
    Destinatario: tel,
    IdNoSistemaDeOrigem: String(o.id).slice(0, 100),
    Variaveis: Object.keys(o.variaveis || {}).map((k) => ({ Codigo: k, Valor: String(o.variaveis[k] == null ? "" : o.variaveis[k]).slice(0, 500) }))
  };
  if (o.pdfBase64) {
    dest.Anexo = String(o.pdfBase64);
    // 08/12/2026: o WhatsApp baixa o PDF por um link montado com este nome; com acento ou espaço o download
    // falhava ("Media upload error (#131053) ... http code 400"). Nome só com letras, números, ponto, hífen e _.
    let nome = String(o.nomeArquivo || "Notificacao.pdf").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9._-]+/g, "_").replace(/_+/g, "_").replace(/^_|_(?=\.pdf$)/gi, "");
    if (!/\.pdf$/i.test(nome)) nome += ".pdf";
    dest.NomeAnexo = nome.slice(0, 120);
  }
  const corpo = {
    IdentificacaoEmissao: String(o.id).slice(0, 100),
    EventosCarimbaveis: "SEND|DELIVER|READ",
    TemplateId: Number(o.templateId) || o.templateId,
    AnexoUnico: false,
    Destinatarios: [dest]
  };
  const r = await autenticado("/emissao", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo), timeout: 60000 });
  const j = lerJson(await r.text());
  if (r.status !== 200) {
    const msg = typeof j === "string" ? j : (j && (campo(j, "erro") || campo(j, "message") || campo(j, "mensagem"))) || "";
    throw new Error("A WeSend recusou o WhatsApp (" + r.status + ")" + (msg ? ": " + String(msg).slice(0, 200) : "."));
  }
  return { resposta: typeof j === "string" ? j.slice(0, 200) : j };
}

// Eventos da mensagem (a partir do último log já lido). Cada evento carimbado traz o Carimbo (zip em base64).
async function eventos(id, ultimoLogId) {
  const r = await autenticado("/eventos", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idNoSistemaDeOrigem: String(id), idUltimoLogJaRetornado: Number(ultimoLogId) || 0 })
  });
  const j = lerJson(await r.text());
  if (r.status !== 200) throw new Error("WeSend WhatsApp respondeu " + r.status + " na consulta dos eventos.");
  return Array.isArray(j) ? j : (j ? [j] : []);
}

function dataIso(bruta) {
  const s = String(bruta || "");
  if (!s) return "";
  const d = new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : s + "-03:00");
  return isNaN(d) ? "" : d.toISOString();
}

/* Resume para o registro: { ultimoLogId, enviadoEm, entregueEm, lidoEm, erro, eventos: [{ id, tipo, descricao, data, carimbo }],
   carimbos: [{ id, tipo, base64 }] } (os carimbos vão para o Storage, não para o registro). */
function resumir(lista) {
  const s = { ultimoLogId: 0, enviadoEm: "", entregueEm: "", lidoEm: "", erro: "", eventos: [], carimbos: [] };
  (lista || []).forEach((m) => {
    const logs = campo(m, "LogEvento") || campo(m, "logEventos") || [];
    (Array.isArray(logs) ? logs : []).forEach((ev) => {
      const tipo = Number(campo(ev, "TipoEventoID"));
      const id = Number(campo(ev, "Id")) || 0;
      const data = dataIso(campo(ev, "Data"));
      const carimbo = campo(ev, "Carimbo");
      s.ultimoLogId = Math.max(s.ultimoLogId, id);
      s.eventos.push({ id, tipo, descricao: String(campo(ev, "TipoEventoDescricao") || campo(ev, "Descricao") || "").slice(0, 120), data, carimbo: !!carimbo });
      if (carimbo) s.carimbos.push({ id, tipo, base64: String(carimbo) });
      if (tipo === EVENTO.ENVIADO && !s.enviadoEm) s.enviadoEm = data;
      if (tipo === EVENTO.ENTREGUE && !s.entregueEm) s.entregueEm = data;
      if (tipo === EVENTO.LIDO && !s.lidoEm) s.lidoEm = data;
      if (EVENTO.ERROS.includes(tipo) && !s.erro) s.erro = String(campo(ev, "Descricao") || campo(ev, "TipoEventoDescricao") || "Erro no WhatsApp").slice(0, 200);
    });
  });
  return s;
}

// Teste (administrador): login, templates (com anexo) e, se houver, os eventos do último envio.
async function testar(ultimoId) {
  const saida = { configurada: configurada(), login: false, templates: [], ultimo: null };
  if (!saida.configurada) { saida.falta = "Cadastre na Vercel o e-mail e a senha da WeSend."; return saida; }
  await token(true);
  saida.login = true;
  saida.templates = (await templates()).map((t) => ({ templateId: t.templateId, template: t.template, temAnexo: t.temAnexo, variaveis: t.variaveis }));
  if (ultimoId) {
    try {
      const r = resumir(await eventos(ultimoId, 0));
      delete r.carimbos;
      saida.ultimo = Object.assign({ id: ultimoId }, r);
    } catch (e) { saida.ultimoErro = String((e && e.message) || e).slice(0, 200); }
  }
  return saida;
}

module.exports = { EVENTO, configurada, celularDe, templates, emitir, eventos, resumir, testar, _lerJson: lerJson };
