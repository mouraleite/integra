/* Vistoria no servidor (regra do app de vistoria, js/engenharia/vistoria-regra.js).
   - concluirVistoria(id): o que o "OK" do back-office (aprovarVistoriaModal em verificar-construcao.js) faz hoje,
     sem o back-office: fotos do bucket "arquivos" -> anexos da unidade no Sienge (mesmo nome e descrição),
     registro em construction_checks, status concluida e aviso só para quem pediu manualmente.
     Falha no Sienge: a vistoria fica concluida com siengePendente e a rotina diária tenta de novo.
   - atribuir(...): cria/atualiza a vistoria aguardando_fotos para o vistoriador, com prazo em dias úteis.
   Credenciais do Sienge só pelas variáveis da Vercel (SIENGE_API_USER / SIENGE_API_PASSWORD). */
const Regra = require("../js/engenharia/vistoria-regra.js");
const { todayIsoSP } = require("./br-calendar");
const { dados, tabela } = require("./dados-servidor");

const SIENGE = "https://api.sienge.com.br/mouraleite/public/api/v1";
const BUCKET = "arquivos";
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
const normal = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();

function auth() {
  return "Basic " + Buffer.from((process.env.SIENGE_API_USER || "") + ":" + (process.env.SIENGE_API_PASSWORD || "")).toString("base64");
}

async function sienge(caminho, opcoes, fetchFn) {
  const f = fetchFn || fetch;
  const o = opcoes || {};
  const esperas = [2000, 5000, 10000];
  let r;
  for (let i = 0; ; i++) {
    r = await f(SIENGE + caminho, { method: o.method || "GET", headers: Object.assign({ Authorization: auth(), Accept: "application/json" }, o.headers || {}), body: o.body });
    if ((r.status !== 429 && r.status !== 503) || i >= esperas.length) break;
    await esperar(esperas[i]);
  }
  const txt = await r.text();
  if (!r.ok) throw Object.assign(new Error("Sienge respondeu " + r.status + " em " + caminho.split("?")[0] + (txt ? ": " + String(txt).slice(0, 160) : "")), { status: r.status });
  try { return txt ? JSON.parse(txt) : null; } catch (e) { return txt; }
}

async function lerRegra() {
  const D = dados();
  const snap = await D.DadosNucleo.lerConfig(Regra.DOC, Regra.COLECAO);
  return Regra.lerRegra(snap && snap.exists && snap.exists() ? snap.data() : null);
}

let usuariosCache = null;
async function usuarios(T) {
  if (usuariosCache) return usuariosCache;
  usuariosCache = (await (T || tabela)("usuarios").listar()) || [];
  return usuariosCache;
}

/** Mesma conta de perfilCobrancaBackOffice (verificar-construcao.js). */
function perfilBackOffice(u) {
  if (!u) return false;
  const p = normal(u.profile_name || u.perfil || u.nivel || u.role);
  const admin = p.includes("ADMIN") || p.includes("GESTOR") || p.includes("GERENTE");
  return (p.includes("BACK OFFICE") || p.includes("BACKOFFICE")) && !admin;
}

async function pedidoDoBackOffice(v, T) {
  if (v.requestedByBackOffice === true) return true;
  const email = String(v.requestedByEmail || "").trim().toLowerCase();
  if (!email) return false;
  const lista = await usuarios(T);
  return perfilBackOffice(lista.find((u) => String(u.email || "").trim().toLowerCase() === email));
}

async function acharUnidade(costCenterId, unidade, fetchFn) {
  const alvo = String(unidade || "").replace(/^Quadra-Lote:\s*/i, "").trim().toUpperCase();
  const compacto = alvo.replace(/[\s-]+/g, "");
  const limit = 200;
  for (let offset = 0; offset < 20000; offset += limit) {
    const d = await sienge("/units?limit=" + limit + "&offset=" + offset + "&enterpriseId=" + encodeURIComponent(costCenterId) + "&additionalData=NONE", null, fetchFn);
    const lista = (d && d.results) || [];
    const m = lista.find((u) => { const n = String(u.name || "").trim().toUpperCase(); return n === alvo || n.replace(/[\s-]+/g, "") === compacto; });
    if (m) return m.id;
    if (lista.length < limit) break;
  }
  return null;
}

function dataBR(d) {
  const p = (n) => String(n).padStart(2, "0");
  return { arquivo: p(d.getDate()) + "-" + p(d.getMonth() + 1) + "-" + d.getFullYear(), desc: d.getFullYear() + "." + p(d.getMonth() + 1) + "." + p(d.getDate()) };
}

/** Fotos da vistoria (caminhos no bucket), na ordem frente / meio-fundo / fundo-frente. */
function caminhosFotos(v) {
  const B = dados().DadosBase;
  return [v.fotoFrente, v.fotoMeioFundo, v.fotoFundoFrente].map((x) => (x ? B.caminhoStorage(x) || x : "")).filter(Boolean);
}

async function enviarFotosSienge(v, opcoes) {
  const o = opcoes || {};
  const fotos = caminhosFotos(v);
  if (!fotos.length) throw new Error("Vistoria sem fotos.");
  const unitId = await acharUnidade(v.costCenterId, v.unidade, o.fetch);
  if (!unitId) throw new Error("Unidade \"" + v.unidade + "\" não encontrada no empreendimento " + v.costCenterId + " no Sienge.");
  const sb = o.sb || dados().sb;
  const B = dados().DadosBase;
  const hoje = dataBR(o.agora || new Date());
  const unidadeNome = String(v.unidade || "").replace(/^Quadra-Lote:\s*/i, "").replace(/-/g, " ");
  for (let i = 0; i < fotos.length; i++) {
    const baixado = await sb.storage.from(BUCKET).download(B.chaveStorage(fotos[i]));
    if (baixado.error || !baixado.data) throw new Error("Foto não encontrada no Storage (" + (i + 1) + ").");
    // 13/12/2026: a vistoria de rotina do estoque (Check list de lotes) usa outro nome e outra descrição.
    const nome = (String(v.costCenterId || "") + " " + unidadeNome + " - " + (o.rotuloArquivo || "FOTO VISTORIA") + " " + (i + 1) + " - " + hoje.arquivo).toUpperCase() + ".jpg";
    const desc = hoje.desc + " - " + (o.rotuloDescricao || "FOTO DE VISTORIA") + " " + (i + 1);
    const form = new FormData();
    form.append("file", new Blob([await baixado.data.arrayBuffer()], { type: "image/jpeg" }), nome);
    await sienge("/units/" + unitId + "/attachments?description=" + encodeURIComponent(desc), { method: "POST", body: form }, o.fetch);
  }
  return { unitId, fotos };
}

function textoRespostas(r) {
  const rotulos = { possuiEnergia: "Possui Energia", possuiAgua: "Possui Água", estagioObra: "Estágio da Obra", permiteAcesso: "Permite Acesso", possuiEntulho: "Possui Entulho" };
  let t = "Respostas do Cliente:\n";
  Object.entries(r || {}).forEach(([k, val]) => { if (!/^obs/.test(k)) t += "- " + (rotulos[k] || k) + ": " + val + "\n"; });
  if (r && r.observacoes) t += "- Observações: " + r.observacoes + "\n";
  return t;
}

/**
 * Conclui a vistoria enviada pelo vistoriador (regra ligada). Idempotente: sem siengePendente e já concluída, não faz nada.
 * Devolve { ok, sienge: "enviado" | "pendente", aviso: bool, erro? }.
 */
async function concluirVistoria(id, opcoes) {
  const o = opcoes || {};
  const T = (n) => (o.tabela || tabela)(n);
  const v = await T("vistorias").obter(String(id));
  if (!v) return { ok: false, erro: "Vistoria não encontrada." };
  const jaConcluida = v.status === "concluida";
  if (jaConcluida && !v.siengePendente) return { ok: true, sienge: "enviado", aviso: false, jaConcluida: true };
  if (!jaConcluida && v.status !== "aguardando_validacao") return { ok: false, erro: "Vistoria ainda não respondida." };

  let sienge = "enviado", erro = "", unitId = null;
  try { unitId = (await enviarFotosSienge(v, o)).unitId; } catch (e) { sienge = "pendente"; erro = String(e.message || e).slice(0, 300); }
  const agora = (o.agora || new Date()).toISOString();
  const resps = v.respostasFormulario || {};

  if (!jaConcluida) {
    const app = v.app || {};
    await T("construction_checks").criar({
      customerId: String(v.customerId || ""), contractId: String(v.contractId || ""), contractKeys: v.contractKeys || [],
      companyId: String(v.companyId || ""), cidade: v.cidade || "", costCenterId: v.costCenterId || "",
      empreendimento: v.empreendimento || "", unidade: v.unidade || "", vistoriaId: v.id, date: agora.slice(0, 10),
      responsible: app.responsavelNome || v.responsavelNome || "", stage: resps.estagioObra || "Vistoria Validada",
      observations: resps.observacoes || "-", detailsText: textoRespostas(resps),
      fileUrl: v.fotoFrente || null, fileUrls: [v.fotoFrente, v.fotoMeioFundo, v.fotoFundoFrente].filter(Boolean),
      fotoFrente: v.fotoFrente || null, fotoMeioFundo: v.fotoMeioFundo || null, fotoFundoFrente: v.fotoFundoFrente || null,
      fileName: "Foto Vistoria 1.jpg", sendToSienge: true, siengeSent: sienge === "enviado",
      siengeError: erro || null, createdAt: agora
    });
  }
  await T("vistorias").gravar(v.id, Object.assign(
    { status: "concluida", siengePendente: sienge === "pendente", siengeErro: erro || null, siengeUnitId: unitId },
    jaConcluida ? {} : { closedBy: "automatico", closedAt: agora }
  ), { merge: true });

  let aviso = false;
  if (!jaConcluida && Regra.pedidaPorPessoa(v) && v.requestedByEmail && !(await pedidoDoBackOffice(v, o.tabela))) {
    await T("vistoria_avisos").criar({
      vistoriaId: v.id, email: String(v.requestedByEmail).trim().toLowerCase(), nome: v.requestedBy || "",
      clienteName: v.clienteName || "", unidade: v.unidade || "", empreendimento: v.empreendimento || "",
      cidade: v.cidade || "", titulo: v.titulo || "", respostasFormulario: resps,
      fotoFrente: v.fotoFrente || "", fotoMeioFundo: v.fotoMeioFundo || "", fotoFundoFrente: v.fotoFundoFrente || "",
      customerId: String(v.customerId || ""), visto: false, createdAt: agora
    });
    aviso = true;
  }
  return { ok: true, sienge, aviso, erro: erro || undefined };
}

/** Dados de atribuição ao vistoriador (vão em app.* da vistoria; prazo e origem ficam em extra.app). */
function dadosAtribuicao(vistoriador, regra, origemAuto, por, agora) {
  const quando = agora || new Date();
  return {
    responsavelEmail: vistoriador.email, responsavelNome: vistoriador.nome,
    atribuidoEm: quando.toISOString(), atribuidoPor: por || "automatico",
    prazo: Regra.prazoDe(todayIsoSP(quando), regra), origemAuto: !!origemAuto, avisos: []
  };
}

module.exports = { lerRegra, usuarios, perfilBackOffice, acharUnidade, enviarFotosSienge, concluirVistoria, dadosAtribuicao, textoRespostas, _sienge: sienge, _limparCache: () => { usuariosCache = null; } };
