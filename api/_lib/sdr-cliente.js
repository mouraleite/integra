/**
 * 14/12/2026: SDR no app de gestão: consultar um cliente por nome ou CPF/CNPJ e ver o score onde estiver.
 * GET ?acao=buscar&q=  → até 12 clientes (sienge_customers), documento mascarado.
 * GET ?acao=score&id=  → score, faixa, veredito de venda e contratos, pela mesma regra da Black list
 *   (js/nucleo/score-cliente.js com o Sienge lido no servidor; pesos da equipe em settings/score_cliente).
 * Quem pode: ADMINISTRADOR (ou PRINCIPAL) ou perfil com o menu SDR / Black list (mod_sdr, sub_sdr_*, sub_com_geral_black_list_*).
 */
const { supabaseAdmin } = require("../../lib/supabase-admin");
const { cadastrosAtivos } = require("../../lib/integra-auth");
const SC = require("../../js/nucleo/score-cliente.js");

const SIENGE = "https://api.sienge.com.br/mouraleite/public/api/v1";
const so = (s) => String(s || "").replace(/\D/g, "");
const normal = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();

function mascararDoc(d) {
  const x = so(d);
  if (x.length === 11) return "***." + x.slice(3, 6) + "." + x.slice(6, 9) + "-**";
  if (x.length === 14) return "**." + x.slice(2, 5) + "." + x.slice(5, 8) + "/****-**";
  return "";
}
const cidadeDe = (c) => { const a = Array.isArray(c && c.addresses) ? c.addresses[0] : null; return a ? [a.city, a.state].filter(Boolean).join(" - ") : ""; };

async function podeSdr(email, sb) {
  const cad = await cadastrosAtivos(email);
  if (!Array.isArray(cad) || !cad.length) return false;
  const perfis = [...new Set(cad.map((x) => String(x.perfil || x.profile_name || "").trim()).filter(Boolean))];
  if (perfis.some((p) => /^ADMINISTRADOR( PRINCIPAL)?$/.test(normal(p)))) return true;
  if (!perfis.length) return false;
  const r = await sb.from("perfis").select("permissoes").in("nome", perfis);
  if (r.error) throw new Error(r.error.message);
  return (r.data || []).some((p) => Object.entries((p && p.permissoes) || {}).some(([k, v]) => v === true && (k === "mod_sdr" || k.indexOf("sub_sdr_") === 0 || k.indexOf("sub_com_geral_black_list") === 0)));
}

async function lerConfig(sb, chave) {
  const r = await sb.from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
  return (r && r.data && r.data.valor) || null;
}

async function siengeGet(caminho) {
  const auth = "Basic " + Buffer.from((process.env.SIENGE_API_USER || "") + ":" + (process.env.SIENGE_API_PASSWORD || "")).toString("base64");
  let ultimo;
  for (let i = 0; i < 3; i++) {
    const r = await fetch(SIENGE + caminho, { headers: { Authorization: auth, Accept: "application/json" } });
    const t = await r.text();
    if (r.ok) return t ? JSON.parse(t) : {};
    ultimo = new Error("Sienge " + r.status);
    if (!(r.status === 429 || r.status >= 500)) break;
    await new Promise((ok) => setTimeout(ok, 1500 * (i + 1)));
  }
  throw ultimo;
}

async function buscar(sb, q) {
  const t = String(q || "").trim();
  const d = so(t);
  const campos = "id, name, cpf, cnpj, is_subjudice, addresses";
  let L = [];
  if (d.length >= 3 && /^[\d.\-/\s]+$/.test(t)) {
    const or = [`id.eq.${d}`];
    if (d.length >= 6) or.push(`cpf.like.%${d}%`, `cnpj.like.%${d}%`);
    const r = await sb.from("sienge_customers").select(campos).or(or.join(",")).limit(12);
    if (r.error) throw new Error(r.error.message);
    L = r.data || [];
  } else {
    const termos = t.split(/\s+/).map((x) => x.replace(/[%_,()]/g, "")).filter((x) => x.length >= 2).slice(0, 5);
    if (!termos.length) return [];
    let qb = sb.from("sienge_customers").select(campos);
    termos.forEach((x) => { qb = qb.ilike("name", `%${x}%`); });
    const r = await qb.order("name").limit(12);
    if (r.error) throw new Error(r.error.message);
    L = r.data || [];
  }
  return L.map((c) => ({ id: String(c.id), nome: c.name || "", doc: mascararDoc(c.cpf || c.cnpj), cidade: cidadeDe(c), subjudice: !!c.is_subjudice }));
}

async function score(sb, id, deps) {
  const get = (deps && deps.siengeGet) || siengeGet;
  const [cli, bills, fin, pesosCfg, bl] = await Promise.all([
    sb.from("sienge_customers").select("id, name, cpf, cnpj, email, phones, addresses, is_subjudice").eq("id", id).maybeSingle(),
    get(`/accounts-receivable/receivable-bills?customerId=${id}&limit=100&offset=0`).catch(() => ({ results: [] })),
    get(`/customer-financial-statements?customerId=${id}&includeSubJudice=true&includeRemadeInstallments=N&includeRenegotiation=N`),
    lerConfig(sb, "settings/score_cliente").catch(() => null),
    lerConfig(sb, "settings/black_list").catch(() => null)
  ]);
  const c = cli && cli.data;
  if (!c) throw Object.assign(new Error("Cliente não encontrado."), { http: 404 });
  SC.definirPesos(pesosCfg && pesosCfg.pesos ? pesosCfg.pesos : null);
  const rbs = Array.isArray(bills) ? bills : (bills && bills.results) || [];
  const deb = ((fin && fin.results) || []).flatMap((x) => x.billsReceivable || []);
  const contratos = SC.contratosDoSienge(deb, rbs);
  const jur = await SC.juridicoDoCliente(id, { sb, contratos });
  const naLista = ((bl && bl.itens) || []).find((x) => String(x.customerId) === String(id)) || null;
  const res = SC.calcular(contratos, null, { juridico: jur.status });
  const ver = SC.vereditoVenda(res, { juridico: jur.status, juridicoData: jur.ultimaData, processosContra: jur.processosContra, blackList: naLista, contratos });
  const n = res.contagem || {};
  const fone = (Array.isArray(c.phones) ? c.phones : []).map((p) => so(String(p.areaCode || "") + String(p.number || ""))).find((x) => x.length >= 10) || "";
  return {
    cliente: { id: String(c.id), nome: c.name || "", doc: mascararDoc(c.cpf || c.cnpj), cidade: cidadeDe(c), fone, email: String(c.email || "").split(/[;,\s]+/)[0] || "" },
    score: res.semHistorico ? null : res.score, faixa: res.faixa || "", semHistorico: !!res.semHistorico,
    nivel: ver.nivel, veredito: ver.titulo, texto: ver.texto || "", bons: ver.bons || [], motivos: ver.motivos || [], obs: ver.obs || [], pendencias: ver.pendencias || [],
    juridico: jur.status || "", blackList: naLista ? (naLista.motivo || "sim") : "",
    contagem: { quitados: n.quitado || 0, emDia: n.adimplente || 0, atraso: n.inadimplente || 0, distratos: (n.distrato || 0) + (n.distratoEmDia || 0) },
    contratos: contratos.filter((x) => x.situacao !== "acessorio" && x.titulo).map((x) => ({
      titulo: String(x.titulo), unidade: x.unidade || "", valorVencido: Math.round(Number(x.valorVencidoHoje || 0)), situacao: x.situacao,
      valor: Math.round(Number(x.valorContrato || 0)), vencidas: x.vencidasHoje || 0
    })),
    em: new Date().toISOString()
  };
}

/* 22/12/2026 (chamado da Stefany): lead do CV para a fila de espera, para quem ainda não é cliente no Sienge.
   Número do lead → /v1/comercial/leads/{id}; nome, e-mail ou telefone → lista de leads do CV filtrada aqui.
   Devolve no máximo 12 leads com o que a fila precisa (nome, cidade/UF, contato, situação e motivo). */
const pegaListaCv = (j) => (Array.isArray(j) ? j : j && (Array.isArray(j.dados) ? j.dados : Array.isArray(j.data) ? j.data : Array.isArray(j.leads) ? j.leads : null));
const txtCv = (v) => v == null ? "" : typeof v === "object" ? String(v.nome || v.name || v.titulo || v.descricao || "") : String(v);
function leadResumo(x) {
  if (!x || typeof x !== "object") return null;
  const id = String(x.idlead || x.id || "").replace(/\D/g, "");
  if (!id) return null;
  const tel = x.telefone || x.celular || (Array.isArray(x.telefones) && x.telefones[0] && (x.telefones[0].numero || x.telefones[0].telefone)) || "";
  return {
    idlead: id,
    nome: String(x.nome || x.cliente || "").trim().toUpperCase().slice(0, 120),
    cidade: txtCv(x.cidade).trim().toUpperCase().slice(0, 60),
    uf: txtCv(x.estado || x.uf).trim().toUpperCase().slice(0, 2),
    email: String(x.email || "").trim().slice(0, 120),
    telefone: String(tel || "").trim().slice(0, 30),
    situacao: txtCv(x.situacao || x.status || x.etapa).trim().slice(0, 60),
    motivo: txtCv(x.motivo_cancelamento || x.motivoCancelamento || x.motivo).trim().slice(0, 160)
  };
}
async function buscarLead(q, cv) {
  const termo = String(q || "").trim().replace(/^#/, "");
  const req = cv || require("./cvcrm-proxy").cvRequest;
  if (/^\d{1,9}$/.test(termo)) {
    const r = await req("/v1/comercial/leads/" + termo, {});
    const j = r && r.json;
    const lista = pegaListaCv(j);
    const um = lista ? lista.find((x) => String(x.idlead || x.id || "") === termo) : (j && (j.dados || j.data || j.lead || j));
    const l = leadResumo(um && !Array.isArray(um) ? um : null);
    return l && l.idlead === termo ? [l] : [];
  }
  const so = termo.replace(/\D/g, "");
  const ehEmail = termo.indexOf("@") > 0;
  const ehTel = !ehEmail && so.length >= 8 && so.length === termo.replace(/[\s()+-]/g, "").length;
  if (!ehEmail && !ehTel && termo.replace(/\s+/g, "").length < 3) { const e = new Error("Digite o número do lead ou pelo menos 3 letras do nome."); e.http = 400; throw e; }
  const filtro = ehEmail ? { email: termo } : ehTel ? { telefone: so } : { nome: termo };
  const r = await req("/v1/comercial/leads", Object.assign({ limit: 50 }, filtro));
  const n = (s) => String(s || "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
  const alvo = n(termo);
  return (pegaListaCv(r && r.json) || []).map(leadResumo).filter(Boolean).filter((l) =>
    ehEmail ? l.email.toLowerCase() === termo.toLowerCase() : ehTel ? l.telefone.replace(/\D/g, "").endsWith(so.slice(-8)) : alvo.split(" ").every((p) => n(l.nome).indexOf(p) >= 0)
  ).slice(0, 12);
}

async function handler(req, res, deps) {
  const sb = (deps && deps.sb) || supabaseAdmin();
  const email = String(req.integraEmail || "").toLowerCase().trim();
  if (!email) return res.status(401).json({ error: "Faça login no Integra." });
  const url = new URL(req.url, "http://x");
  const acao = url.searchParams.get("acao") || "";
  try {
    const pode = await ((deps && deps.podeSdr) || podeSdr)(email, sb);
    if (!pode) return res.status(403).json({ error: "Seu perfil não tem o menu SDR." });
    if (acao === "buscar") return res.status(200).json({ itens: await buscar(sb, url.searchParams.get("q")) });
    if (acao === "buscar-lead") return res.status(200).json({ itens: await buscarLead(url.searchParams.get("q"), deps && deps.cv) });
    if (acao === "score") {
      const id = so(url.searchParams.get("id"));
      if (!id) return res.status(400).json({ error: "Informe o cliente." });
      return res.status(200).json(await score(sb, id, deps));
    }
    return res.status(400).json({ error: "Ação desconhecida." });
  } catch (e) {
    console.warn("[sdr-cliente] " + acao + ": " + e.message);
    return res.status(e.http || 502).json({ error: e.http ? e.message : "Não consegui consultar agora. Tente de novo." });
  }
}

module.exports = handler;
module.exports._interno = { buscar, score, mascararDoc, podeSdr, buscarLead, leadResumo };
