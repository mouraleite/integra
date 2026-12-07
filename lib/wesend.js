/* WeSend Mail (CTD Digital): disparo de e-mail com carimbo do tempo.
   Documentação: https://ctddigital.ctd.com.br/WeSendDoc/wesendmail/api/
   Variáveis na Vercel:
   - WESEND_EMAIL (ou ENVIAR_EMAIL) e WESEND_SENHA: o mesmo login da tela da CTD;
   - WESEND_CODIGO_CLIENTE e WESEND_CODIGO_SERVICO: códigos da conta para a API. Se não existirem, o Integra
     tenta achar no que a CTD devolve no login (campo Usuario);
   - WESEND_REMETENTE (opcional): e-mail remetente autorizado pela CTD; sem ele, usa o remetente do template. */
const BASE = "https://ctddigital.ctd.com.br/sgeerv2/api";

// Tipos de evento devolvidos em emaildetails (LogEvento.TipoEventoID).
const EVENTO = {
  ENVIADO_API: 1, RECEBIDO: 2, CAPTURADO: 3, ERRO: 4, ENVIADO_SERVICO: 5, ENVIADO_DESTINATARIO: 6,
  ENTREGUE: 7, DEVOLUCAO: 8, RECLAMACAO: 9, REJEITADO: 10, ABERTO: 11, LINK: 12
};

function credenciais() {
  return {
    email: String(process.env.WESEND_EMAIL || process.env.ENVIAR_EMAIL || "").trim(),
    senha: String(process.env.WESEND_SENHA || ""),
    codigoCliente: String(process.env.WESEND_CODIGO_CLIENTE || "").trim(),
    codigoServico: String(process.env.WESEND_CODIGO_SERVICO || "").trim(),
    remetente: String(process.env.WESEND_REMETENTE || "").trim().toLowerCase()
  };
}

function configurada() {
  const c = credenciais();
  return !!(c.email && c.senha);
}

// A documentação tem exemplos com vírgula sobrando; a resposta pode vir como texto puro ("Solicitação encaminhada.").
function lerJson(texto) {
  const s = String(texto || "").trim();
  if (!s) return null;
  try { return JSON.parse(s); } catch (e) {}
  try { return JSON.parse(s.replace(/,\s*([}\]])/g, "$1")); } catch (e) {}
  return s;
}

const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));

// POST/GET com nova tentativa em 429/503 (Retry-After até 15 s; 3 novas tentativas).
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
      await espera(Number.isFinite(ra) && ra > 0 ? Math.min(15000, ra * 1000) : esperas[i]);
      continue;
    }
    return r;
  }
}

/* ---------- token (guardado na memória da função enquanto ela estiver quente) ---------- */
let sessao = null; // { token, expira (ms), renovacao, expiraRenovacao (ms), usuario }

function quando(v, padraoMs) {
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : Date.now() + padraoMs;
}

function guardar(j) {
  if (!j || typeof j !== "object" || !j.Token) throw new Error("A WeSend não devolveu o token de acesso.");
  sessao = {
    token: j.Token,
    expira: quando(j.ExpiraToken, 25 * 60000),
    renovacao: j.TokenRenovacao || "",
    expiraRenovacao: quando(j.ExpiraTokenRenovacao, 0),
    usuario: j.Usuario || null
  };
  return sessao;
}

async function login() {
  const c = credenciais();
  if (!c.email || !c.senha) throw new Error("WeSend não configurada na Vercel (e-mail e senha).");
  const tentar = (senha) => chamar("/acesso/autenticacao", {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ Email: c.email, Senha: senha })
  });
  let r = await tentar(c.senha);
  // Senha colada na Vercel com espaço ou quebra de linha no fim: tenta de novo sem eles.
  if (r.status === 401 && c.senha.trim() !== c.senha) r = await tentar(c.senha.trim());
  const j = lerJson(await r.text());
  if (r.status !== 200) {
    throw new Error("A WeSend recusou o login (" + r.status + ")" + (typeof j === "string" ? ": " + j.slice(0, 160) : ".")
      + (r.status === 401 ? " Confira se WESEND_EMAIL e WESEND_SENHA na Vercel são os mesmos que entram no site da CTD (ctddigital.ctd.com.br) e publique de novo depois de trocar." : ""));
  }
  return guardar(j);
}

async function renovar() {
  const r = await chamar("/acesso/renovar", {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ token: sessao.token, tokenRenovacao: sessao.renovacao })
  });
  if (r.status !== 200) throw new Error("renovação recusada");
  const j = lerJson(await r.text());
  const usuario = sessao.usuario;
  guardar(j);
  if (!sessao.usuario) sessao.usuario = usuario;
  return sessao;
}

// Token válido por pelo menos mais 1 minuto (renova ou faz login de novo).
async function token(forcarLogin) {
  const agora = Date.now();
  if (!forcarLogin && sessao && sessao.expira - agora > 60000) return sessao.token;
  if (!forcarLogin && sessao && sessao.renovacao && sessao.expiraRenovacao - agora > 60000) {
    try { return (await renovar()).token; } catch (e) {}
  }
  return (await login()).token;
}

// Chamada autenticada; 401 faz um novo login e tenta mais uma vez.
async function autenticado(caminho, opts) {
  for (let i = 0; i < 2; i++) {
    const tk = await token(i > 0);
    const headers = Object.assign({ Accept: "application/json" }, (opts && opts.headers) || {}, { Authorization: "Bearer " + tk });
    const r = await chamar(caminho, Object.assign({}, opts, { headers }));
    if (r.status === 401 && i === 0) continue;
    return r;
  }
  throw new Error("WeSend: acesso negado (401).");
}

/* ---------- códigos da conta ---------- */
// Procura, no que a CTD devolve no login, campos com "codigo"/"id" + "cliente"/"servico" (o formato não é documentado).
function acharCodigo(obj, alvo) {
  let achado = "";
  const visitar = (o, prof) => {
    if (achado || !o || typeof o !== "object" || prof > 4) return;
    for (const k of Object.keys(o)) {
      const v = o[k];
      const nome = k.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
      if ((v !== null && typeof v !== "object") && nome.includes(alvo) && /cod|^id|id$/.test(nome) && String(v).trim()) {
        achado = String(v).trim();
        return;
      }
    }
    for (const k of Object.keys(o)) {
      const v = o[k];
      const nome = k.toLowerCase();
      // Objeto "Cliente" / "Servico" (ou lista deles) com Id/Codigo dentro.
      if (v && typeof v === "object" && nome.includes(alvo)) {
        const item = Array.isArray(v) ? v[0] : v;
        if (item && typeof item === "object") {
          const id = item.Codigo || item.codigo || item.Id || item.id || item.CodigoCliente || item.CodigoServico;
          if (id != null && String(id).trim()) { achado = String(id).trim(); return; }
        }
      }
      visitar(v, prof + 1);
      if (achado) return;
    }
  };
  visitar(obj, 0);
  return achado;
}

async function codigos() {
  const c = credenciais();
  let cliente = c.codigoCliente;
  let servico = c.codigoServico;
  if (!cliente || !servico) {
    if (!sessao) await token();
    const u = sessao && sessao.usuario;
    if (!cliente) cliente = acharCodigo(u, "cliente");
    if (!servico) servico = acharCodigo(u, "servico");
  }
  return { cliente, servico };
}

// Teste de conexão (botão do administrador): login, códigos e o que a CTD devolve no Usuario (sem token).
async function testar() {
  const c = credenciais();
  const saida = { configurada: configurada(), login: false, codigoCliente: "", codigoServico: "", remetente: c.remetente, usuario: null, pronto: false, falta: "" };
  if (!saida.configurada) {
    saida.falta = "Cadastre na Vercel o e-mail (WESEND_EMAIL ou ENVIAR_EMAIL) e a senha (WESEND_SENHA) da WeSend.";
    return saida;
  }
  await token(true);
  saida.login = true;
  saida.usuario = limparUsuario(sessao.usuario);
  const k = await codigos();
  saida.codigoCliente = k.cliente;
  saida.codigoServico = k.servico;
  saida.pronto = !!(k.cliente && k.servico);
  if (!saida.pronto) {
    saida.falta = "Login OK. Falta cadastrar na Vercel WESEND_CODIGO_CLIENTE e WESEND_CODIGO_SERVICO: o código do cliente e o do serviço WeSend Mail (com os zeros à esquerda, ex.: 000123 e 001). A API não informa esses códigos; peça à CTD. Depois de cadastrar, junte na main ou faça Redeploy.";
  }
  return saida;
}

// Tira do Usuario qualquer campo que pareça segredo antes de mostrar na tela.
function limparUsuario(u) {
  if (!u || typeof u !== "object") return u || null;
  const fora = /senha|password|token|secret|hash|chave/i;
  const copia = (o, prof) => {
    if (!o || typeof o !== "object" || prof > 4) return o;
    if (Array.isArray(o)) return o.slice(0, 10).map((x) => copia(x, prof + 1));
    const r = {};
    Object.keys(o).forEach((k) => { if (!fora.test(k)) r[k] = copia(o[k], prof + 1); });
    return r;
  };
  return copia(u, 0);
}

/* ---------- disparo ---------- */
/* o: { id, de, nomeDe, replyTo, para: [e-mails], assunto, html, texto, anexos: [{ nome, base64 }] }
   O primeiro anexo vai em Documento/NomeArquivo (o principal, ex.: a NEX); os demais em Anexos. */
// Versão em texto puro do HTML do e-mail: a WeSend exige ConteudoTexto preenchido (400 "não pode ser vazio").
function textoDoHtml(html) {
  return String(html || "")
    .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|h[1-6]|li|table)>/gi, "\n")
    .replace(/<\/(td|th)>/gi, " | ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/gi, "&")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\| *\n/g, "\n")
    .replace(/ *\n */g, "\n")
    .replace(/^ *\| */gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function emitir(o) {
  const k = await codigos();
  if (!k.cliente || !k.servico) throw new Error("Faltam os códigos do cliente e do serviço da WeSend na Vercel.");
  const c = credenciais();
  const anexos = (o.anexos || []).filter((a) => a && a.base64);
  const principal = anexos[0] || null;
  const item = {
    NomeRemetente: String(o.nomeDe || "Moura Leite").slice(0, 120),
    Remetente: c.remetente || String(o.de || "").toLowerCase(),
    ReplyTo: String(o.replyTo || c.remetente || o.de || "").toLowerCase(),
    Assunto: String(o.assunto || "").slice(0, 250),
    NomeArquivo: principal ? principal.nome : "",
    EventosCarimbaveis: "SEND|DELIVERY|OPEN",
    IdNoSistemaDeOrigem: String(o.id),
    Destinatarios: (o.para || []).map((e) => ({ Destinatario: String(o.nomePara || e).slice(0, 120), Email: e })),
    Variaveis: [],
    Documento: principal ? principal.base64 : "",
    Anexos: anexos.slice(1).map((a) => ({ Nome: a.nome, Documento: a.base64 }))
  };
  if (!item.Remetente) throw new Error("Sem e-mail remetente para a WeSend (cadastre WESEND_REMETENTE ou escolha a caixa no template).");
  const corpo = {
    IdentificacaoEmissao: String(o.id).slice(0, 100),
    // Como texto, do jeito da documentação ("000001", "001"): número perderia os zeros à esquerda.
    CodigoCliente: String(k.cliente).trim(),
    CodigoServico: String(k.servico).trim(),
    TipoDocumento: "BASE64",
    ConteudoHtml: String(o.html || ""),
    ConteudoTexto: String(o.texto || "").trim() || textoDoHtml(o.html) || String(o.assunto || "Moura Leite"),
    Emails: [item]
  };
  const r = await autenticado("/ctdnet/emissao", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo), timeout: 60000 });
  const txt = await r.text();
  const j = lerJson(txt);
  if (r.status !== 200) {
    const msg = typeof j === "string" ? j : (j && (j.Message || j.message || j.Mensagem || j.title)) || "";
    // 401 "Nenhum remetente de integração cadastrado": falta cadastrar na WeSend (CTD) o e-mail remetente da integração.
    if (/remetente/i.test(String(msg || ""))) {
      throw new Error("A WeSend recusou o envio (" + r.status + "): " + String(msg).slice(0, 160)
        + ". Cadastre na WeSend o remetente de integração (" + (item.Remetente || "e-mail do template") + ") e, se for outro e-mail, coloque-o em WESEND_REMETENTE na Vercel.");
    }
    throw new Error("A WeSend recusou o envio (" + r.status + ")" + (msg ? ": " + String(msg).slice(0, 200) : "."));
  }
  return { resposta: typeof j === "string" ? j.slice(0, 200) : j };
}

/* ---------- situação e laudo ---------- */
// Eventos do e-mail enviado com IdNoSistemaDeOrigem = id (a partir do último log já lido).
async function situacao(id, ultimoLogId) {
  const r = await autenticado("/ctdnet/emaildetails", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ IdNoSistemaOrigem: String(id), IdUltimoLogJaRetornado: Number(ultimoLogId) || 0 })
  });
  const j = lerJson(await r.text());
  if (r.status !== 200) throw new Error("WeSend respondeu " + r.status + " na consulta do e-mail.");
  return Array.isArray(j) ? j : (j ? [j] : []);
}

// Resume os eventos para o registro do envio: entrega, abertura, devolução/erro e a lista de carimbos.
function resumirEventos(lista) {
  const saida = { wesendEmailId: "", ultimoLogId: 0, entregaEm: "", primeiraAbertura: "", naoEntregueEm: "", motivo: "", erro: "", eventos: [] };
  (lista || []).forEach((em) => {
    if (em && em.Id && !saida.wesendEmailId) saida.wesendEmailId = String(em.Id);
    ((em && em.LogEvento) || []).forEach((ev) => {
      const tipo = Number(ev.TipoEventoID);
      // A CTD manda a data sem fuso (horário de Brasília); a Vercel roda em UTC.
      const bruta = String(ev.Data || "");
      const d = bruta ? new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(bruta) ? bruta : bruta + "-03:00") : null;
      const data = d && !isNaN(d) ? d.toISOString() : "";
      saida.ultimoLogId = Math.max(saida.ultimoLogId, Number(ev.Id) || 0);
      saida.eventos.push({ id: Number(ev.Id) || 0, tipo, descricao: String(ev.TipoEventoDescricao || ev.Descricao || "").slice(0, 120), data, carimbo: !!ev.Carimbo });
      if (tipo === EVENTO.ENTREGUE && !saida.entregaEm) saida.entregaEm = data;
      if (tipo === EVENTO.ABERTO && (!saida.primeiraAbertura || data < saida.primeiraAbertura)) saida.primeiraAbertura = data;
      if ((tipo === EVENTO.DEVOLUCAO || tipo === EVENTO.REJEITADO) && !saida.naoEntregueEm) {
        saida.naoEntregueEm = data;
        saida.motivo = String(ev.Descricao || ev.TipoEventoDescricao || "").slice(0, 200);
      }
      if (tipo === EVENTO.ERRO && !saida.erro) saida.erro = String(ev.Descricao || "Erro na WeSend").slice(0, 200);
    });
  });
  return saida;
}

// Laudo com os carimbos (zip). Devolve { buffer, tipo, nome }.
async function laudo(emailId) {
  const r = await autenticado("/evento/laudo/getlaudo?emailId=" + encodeURIComponent(emailId), { method: "GET", headers: { Accept: "application/zip" }, timeout: 60000 });
  if (r.status !== 200) throw new Error("A WeSend não devolveu o laudo (" + r.status + ").");
  const buf = Buffer.from(await r.arrayBuffer());
  const tipo = String(r.headers.get("content-type") || "application/zip");
  // Algumas respostas vêm em JSON com o arquivo em base64.
  if (/json/i.test(tipo)) {
    const j = lerJson(buf.toString("utf8"));
    const b64 = j && (j.Arquivo || j.arquivo || j.Laudo || j.laudo || j.Documento || (typeof j === "string" ? j : ""));
    if (b64) return { buffer: Buffer.from(String(b64), "base64"), tipo: "application/zip", nome: "laudo-wesend-" + emailId + ".zip" };
  }
  return { buffer: buf, tipo, nome: "laudo-wesend-" + emailId + (/pdf/i.test(tipo) ? ".pdf" : ".zip") };
}

module.exports = { configurada, testar, emitir, situacao, resumirEventos, laudo, EVENTO, _acharCodigo: acharCodigo, _lerJson: lerJson, _textoDoHtml: textoDoHtml };
