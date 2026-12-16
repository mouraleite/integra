/* Dommus Conecta (WhatsApp oficial da Meta), API pública: https://api.atendimento.dommus.com.br/publica
   Variáveis na Vercel (só lá; nunca no código): DOMMUS_CHAVE_DESENVOLVEDOR (token do desenvolvedor, vai no header
   Authorization do login), DOMMUS_USUARIO e DOMMUS_SENHA (login do Conecta), DOMMUS_SLUG (opcional, padrão "mouraleite").
   Login: POST /{slug}/login -> token, usado no header Authorization das demais chamadas.
   Nada aqui devolve ou registra token, chave ou senha. */
const BASE = String(process.env.DOMMUS_BASE_URL || "https://api.atendimento.dommus.com.br/publica").replace(/\/+$/, "");

let sessao = null; // { token, em, prefixo }

function configurada() {
  return !!(process.env.DOMMUS_CHAVE_DESENVOLVEDOR && process.env.DOMMUS_USUARIO && process.env.DOMMUS_SENHA);
}

function slug() {
  return String(process.env.DOMMUS_SLUG || "mouraleite").trim() || "mouraleite";
}

function lerJson(t) {
  try { return JSON.parse(t); } catch (e) { return null; }
}

function mensagemErro(status, j, texto) {
  // O Conecta às vezes responde só uma lista de textos (ex.: ["Usuário não possui acesso à esse recurso!"]) ou um texto JSON.
  const m = typeof j === "string" ? j
    : Array.isArray(j) ? j.filter((x) => typeof x === "string").join("; ")
    : j && (j.mensagem || j.message || j.erro || j.error || (j.errors && (Array.isArray(j.errors) ? j.errors.join("; ") : JSON.stringify(j.errors))));
  return "Dommus HTTP " + status + (m ? ": " + String(m).slice(0, 240) : (texto ? ": " + String(texto).replace(/\s+/g, " ").slice(0, 160) : ""));
}

// O token pode vir em formatos diferentes; procura o primeiro texto longo com nome de token.
function tokenDe(j) {
  if (!j || typeof j !== "object") return "";
  const candidatos = [j.token_autenticacao, j.token, j.access_token, j.accessToken, j.jwt, j.data && j.data.token, j.data && j.data.access_token,
    j.dados && j.dados.token, j.usuario && j.usuario.token, j.user && j.user.token];
  const t = candidatos.find((x) => typeof x === "string" && x.length >= 10);
  if (t) return t;
  // Qualquer campo com "token" no nome (o Conecta devolve token_autenticacao), também um nível abaixo.
  const procurar = (o) => {
    if (!o || typeof o !== "object") return "";
    const k = Object.keys(o).find((c) => /token|jwt/i.test(c) && typeof o[c] === "string" && o[c].length >= 10);
    return k ? o[k] : "";
  };
  return procurar(j) || Object.values(j).map(procurar).find(Boolean) || "";
}

async function login(forcar) {
  if (!configurada()) throw new Error("Dommus não configurado na Vercel (DOMMUS_CHAVE_DESENVOLVEDOR, DOMMUS_USUARIO e DOMMUS_SENHA).");
  if (sessao && !forcar && Date.now() - sessao.em < 45 * 60000) return sessao;
  const r = await fetch(BASE + "/" + encodeURIComponent(slug()) + "/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: String(process.env.DOMMUS_CHAVE_DESENVOLVEDOR) },
    body: JSON.stringify({ usuario: String(process.env.DOMMUS_USUARIO), senha: String(process.env.DOMMUS_SENHA) })
  });
  const texto = await r.text();
  const j = lerJson(texto);
  if (!r.ok) throw new Error("Login no Dommus falhou (" + mensagemErro(r.status, j, "").replace(/^Dommus /, "") + "). Confira usuário, senha, chave e o identificador do cliente (DOMMUS_SLUG = " + slug() + ").");
  const token = tokenDe(j) || (typeof j === "string" ? j : "") || (!j && texto.length > 10 && texto.length < 4000 ? texto.trim() : "");
  if (!token) throw new Error("O login no Dommus respondeu, mas sem token reconhecível (campos: " + Object.keys(j || {}).join(", ").slice(0, 120) + ").");
  sessao = { token, em: Date.now(), prefixo: sessao ? sessao.prefixo : "" };
  return sessao;
}

/* Chamada autenticada. A doc mostra o token puro no Authorization, mas descreve "Bearer Token":
   tenta puro e, se vier 401, refaz o login e tenta com "Bearer ". O formato que funcionou fica guardado. */
async function chamar(metodo, caminho, corpo) {
  let s = await login();
  const tentar = async (prefixo) => {
    const headers = { Accept: "application/json", Authorization: prefixo + s.token };
    if (corpo !== undefined) headers["Content-Type"] = "application/json";
    const r = await fetch(BASE + caminho, { method: metodo, headers, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    const texto = await r.text();
    return { r, j: lerJson(texto), texto };
  };
  // Token fixo de integração (DOMMUS_API_TOKEN), se o Dommus tiver fornecido um: usado quando o token do login é recusado.
  const fixo = String(process.env.DOMMUS_API_TOKEN || "").trim();
  const tentarFixo = async (prefixo) => {
    const headers = { Accept: "application/json", Authorization: prefixo + fixo };
    if (corpo !== undefined) headers["Content-Type"] = "application/json";
    const r = await fetch(BASE + caminho, { method: metodo, headers, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    const texto = await r.text();
    return { r, j: lerJson(texto), texto };
  };
  if (s.modo === "fixo" && fixo) {
    const z = await tentarFixo(s.prefixoFixo || "");
    if (z.r.status !== 401) return terminar(z);
  }
  let prefixo = s.prefixo || "";
  let x = await tentar(prefixo);
  if (x.r.status === 401) {
    s = await login(true);
    const outro = prefixo ? "" : "Bearer ";
    const y = await tentar(outro);
    if (y.r.status !== 401) { s.prefixo = outro; x = y; }
    else if (fixo) {
      for (const p of ["", "Bearer "]) {
        const z = await tentarFixo(p);
        if (z.r.status !== 401) { s.modo = "fixo"; s.prefixoFixo = p; x = z; break; }
      }
    }
  }
  if (x.r.status === 401) x.tentativas = "token do login (puro e com Bearer)" + (fixo ? " e token fixo DOMMUS_API_TOKEN (puro e com Bearer)" : "; DOMMUS_API_TOKEN não está na Vercel");
  return terminar(x);
}

function terminar(x) {
  if (!x.r.ok) {
    const e = new Error(mensagemErro(x.r.status, x.j, x.texto) + (x.tentativas ? " [tentado: " + x.tentativas + "]" : ""));
    e.status = x.r.status;
    e.corpo = x.j;
    throw e;
  }
  return x.j;
}

const lista = (j) => (Array.isArray(j) ? j : (j && Array.isArray(j.data) ? j.data : (j && Array.isArray(j.dados) ? j.dados : [])));

async function situacoes() { return lista(await chamar("GET", "/situacao")); }
async function tiposAtendimento() { return lista(await chamar("GET", "/tipo-atendimento")); }

// Atendimentos com movimento no período (datas AAAA-MM-DD). filtros: { contato_destino, direcao, situacao: [..] }
async function atendimentos(dataInicio, dataFim, filtros) {
  // 10/12/2026: o Dommus pede data_inicial/data_final (422 sem eles); data_inicio/data_fim ficam por compatibilidade.
  const p = new URLSearchParams({ data_inicial: dataInicio, data_final: dataFim, data_inicio: dataInicio, data_fim: dataFim });
  Object.entries(filtros || {}).forEach(([k, v]) => {
    if (v == null || v === "") return;
    if (Array.isArray(v)) v.forEach((x) => p.append(k + "[]", String(x)));
    else p.append(k, String(v));
  });
  return lista(await chamar("GET", "/atendimento?" + p.toString()));
}

async function atendimento(id) {
  const j = await chamar("GET", "/atendimento/" + encodeURIComponent(id));
  return (j && (j.data || j.dados)) || j;
}

async function criarAtendimento(dados) {
  const j = await chamar("POST", "/atendimento", dados);
  return (j && (j.data || j.dados)) || j;
}

async function templates(idAtendimento) {
  return lista(await chamar("GET", "/atendimento/" + encodeURIComponent(idAtendimento) + "/whatsapp/templates?apenas_aprovados=true"));
}

async function enviarTemplate(idAtendimento, idTemplate, tags) {
  return chamar("POST", "/atendimento/" + encodeURIComponent(idAtendimento) + "/whatsapp/templates/" + encodeURIComponent(idTemplate), { tags: tags || {} });
}

async function enviarTexto(idAtendimento, texto) {
  return chamar("POST", "/atendimento/" + encodeURIComponent(idAtendimento) + "/whatsapp/conteudo-atendimento", { body: String(texto) });
}

async function enviarArquivo(idAtendimento, base64, nomeArquivo) {
  return chamar("POST", "/atendimento/" + encodeURIComponent(idAtendimento) + "/whatsapp/conteudo-atendimento",
    { arquivo: base64, tipo: "pdf", nome_arquivo: nomeArquivo, extensao: "pdf" });
}

// Registro interno no Conecta (não envia ao cliente): "enviado" com texto, para quem atende ver o contexto.
async function anotar(idAtendimento, texto) {
  return chamar("PATCH", "/atendimento/" + encodeURIComponent(idAtendimento) + "/conteudo",
    { conteudo_atendimento: [{ direcao: "enviado", conteudo: String(texto), tipo: "texto" }] });
}

// Mensagens do atendimento (o formato do GET /atendimento/{id} não é documentado: procura listas conhecidas).
// 11/12/2026: o GET /atendimento/{id} não traz conteudo_atendimento; procura também em "detalhes" (JSON em texto)
// e, por último, a primeira lista de objetos com cara de mensagem (direção + texto) até 3 níveis.
const CHAVES_MSG = ["conteudo_atendimento", "conteudos", "mensagens", "conteudo", "historico", "chat", "messages"];
const pareceMsg = (m) => m && typeof m === "object" && ("direcao" in m || "sentido" in m || "direction" in m || "from_me" in m || "fromMe" in m)
  && ("conteudo" in m || "texto" in m || "mensagem" in m || "body" in m);
function acharMensagens(o, nivel) {
  if (o == null || nivel > 3) return null;
  if (typeof o === "string") { const t = o.trim(); if (!/^[\[{]/.test(t)) return null; o = lerJson(t); if (!o) return null; }
  if (Array.isArray(o)) {
    if (o.length && o.some(pareceMsg)) return o;
    for (const x of o.slice(0, 5)) { const r = acharMensagens(x, nivel + 1); if (r) return r; }
    return null;
  }
  if (typeof o !== "object") return null;
  for (const k of CHAVES_MSG) {
    let v = o[k];
    if (typeof v === "string") v = lerJson(v);
    if (Array.isArray(v) && v.length) return v;
  }
  for (const k of Object.keys(o)) { const r = acharMensagens(o[k], nivel + 1); if (r) return r; }
  return null;
}
function mensagensDe(at) {
  if (!at || typeof at !== "object") return [];
  if (Array.isArray(at)) return at.some(pareceMsg) ? at : [];
  const l = at.conteudo_atendimento || at.conteudos || at.mensagens || at.conteudo || (at.atendimento && at.atendimento.conteudo_atendimento);
  if (Array.isArray(l) && l.length) return l;
  return acharMensagens(at, 0) || [];
}

// Formato (só chaves e tipos, nenhum valor) de um objeto, para diagnóstico sem dados pessoais.
function formatoDe(o, nivel) {
  const n = nivel || 0;
  if (typeof o === "string") { const t = o.trim(); if (/^[\[{]/.test(t)) { const j = lerJson(t); if (j) return { json_em_texto: formatoDe(j, n) }; } return "texto(" + o.length + ")"; }
  if (o == null) return "nulo";
  if (Array.isArray(o)) return { lista: o.length, item: o.length && n < 3 ? formatoDe(o[0], n + 1) : null };
  if (typeof o !== "object") return typeof o;
  if (n >= 3) return "objeto(" + Object.keys(o).length + ")";
  const r = {};
  Object.keys(o).slice(0, 40).forEach((k) => { r[k.slice(0, 40)] = formatoDe(o[k], n + 1); });
  return r;
}

// Mensagens de um atendimento por rotas que a doc não lista (tentativa defensiva; 404/405 ignorados).
const ROTAS_MSG = ["/atendimento/{id}/conteudo", "/atendimento/{id}/conteudo-atendimento", "/atendimento/{id}/whatsapp/conteudo-atendimento", "/atendimento/{id}/mensagens"];
async function conteudoAtendimento(id, rotaConhecida) {
  const rotas = rotaConhecida ? [rotaConhecida] : ROTAS_MSG;
  const tentativas = {};
  for (const r of rotas) {
    try {
      const j = await chamar("GET", r.replace("{id}", encodeURIComponent(id)));
      const l = mensagensDe(Array.isArray(j) ? j : (j && (j.data || j.dados)) || j);
      tentativas[r] = "ok(" + l.length + ")";
      if (l.length) return { mensagens: l, rota: r, tentativas };
    } catch (e) { tentativas[r] = e.status || "erro"; }
  }
  return { mensagens: [], rota: null, tentativas };
}

function detalhes(m) {
  let d = m && m.detalhes;
  if (typeof d === "string") d = lerJson(d);
  return d && typeof d === "object" ? d : {};
}

// Telefone no formato do Dommus a partir do "55DDD9XXXXXXXX": DDD + número (sem 55), como no exemplo da doc.
function telefoneDommus(celular55) {
  const n = String(celular55 || "").replace(/\D/g, "");
  return n.length === 13 && n.startsWith("55") ? n.slice(2) : n;
}

module.exports = {
  BASE, configurada, slug, login, chamar, situacoes, tiposAtendimento, atendimentos, atendimento, criarAtendimento,
  templates, enviarTemplate, enviarTexto, enviarArquivo, anotar, mensagensDe, formatoDe, conteudoAtendimento, detalhes, telefoneDommus, _tokenDe: tokenDe
};
