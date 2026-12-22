/* Cartão de crédito · busca das notas fiscais emitidas contra a empresa, com o certificado A1 (Dani, 22/12/2026).

   Dois serviços do governo, um de cada vez (corpo.tipo):
   - "nfse": NFS-e Nacional (ADN), GET /contribuintes/DFe/{NSU}. Só o Integra consulta.
   - "nfe":  SEFAZ, NFeDistribuicaoDFe (NT 2014.002), consulta distNSU. O Sienge também consulta esse CNPJ. A NT (3.11.4.1)
     exige que todos os sistemas do mesmo CNPJ sigam a mesma sequência de NSU; fora dela a SEFAZ responde 656 (consumo
     indevido) e bloqueia o CNPJ por 1 hora, também para o Sienge. Por isso: no 656 a rota para na hora e não insiste.

   A rota só baixa documentos: não manifesta (a ciência é do Sienge) e não grava as notas. Quem lê e grava é a tela
   (cartao-conciliacao.js), que depois confirma (acao "confirmar") até onde guardou; sem a confirmação, a próxima busca
   recomeça do mesmo ponto e nenhuma nota se perde.

   POST /api/notas-recebidas-busca (com login):
   - { acao: "status" }                      → se há certificado e quando foi a última busca de cada tipo;
   - { acao: "buscar", tipo }                → 1 vez por dia por tipo (pode continuar se ficou nota para trás);
   - { acao: "confirmar", tipo, nsu }        → guarda o NSU até onde a tela gravou.
   Controle: cartao_clara/notas_busca_a1. Variáveis (Vercel): NFE_CERT_PFX_BASE64 e NFE_CERT_SENHA. */
const https = require("https");
const zlib = require("zlib");
const { dados } = require("../../lib/dados-servidor");
const { todayIsoSP } = require("../../lib/br-calendar");

const COLECAO = "cartao_clara";
const CONTROLE = "notas_busca_a1";
// Teste só com a Moura Leite (empresa 1, SP = 35). As outras empresas entram depois, cada uma com o seu certificado.
const EMPRESA = { id: "1", cnpj: "01066134000178", uf: "35" };
const TIPOS = ["nfe", "nfse"];
const MAX_LOTES = 12;           // por busca (cada lote traz até 50 documentos)
const MAX_BYTES = 3000000;      // a resposta da Vercel aceita até 4,5 MB
const TEMPO_MS = 40000;         // a função tem 60 s
const HOST_NFE = "www1.nfe.fazenda.gov.br";
const HOST_NFSE = "adn.nfse.gov.br";

function responder(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

function lerBody(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    const partes = [];
    let tam = 0;
    req.on("data", (c) => { tam += c.length; if (tam > 10000) { reject(new Error("Pedido grande demais.")); req.destroy(); return; } partes.push(c); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(partes).toString("utf8") || "{}")); } catch (e) { reject(new Error("Pedido inválido.")); } });
    req.on("error", reject);
  });
}

async function lerControle() {
  const snap = await dados().DadosNucleo.lerConfig(CONTROLE, COLECAO, { fresco: true });
  return (snap && snap.exists() && snap.data()) || {};
}
const gravarControle = (tipo, obj) => dados().DadosNucleo.gravarConfig(CONTROLE, { [tipo]: obj }, { merge: true }, COLECAO);

const temCertificado = () => !!(process.env.NFE_CERT_PFX_BASE64 && process.env.NFE_CERT_SENHA);

/** Conexão com o certificado. Erro em português, sem expor nada do certificado. */
function agente() {
  const pfx = Buffer.from(String(process.env.NFE_CERT_PFX_BASE64).replace(/\s+/g, ""), "base64");
  try {
    require("tls").createSecureContext({ pfx, passphrase: process.env.NFE_CERT_SENHA });
  } catch (e) {
    const m = String((e && e.message) || e);
    if (/mac verify/i.test(m)) throw new Error("A senha do certificado (NFE_CERT_SENHA) não confere com o arquivo.");
    // Muitos A1 vêm com a criptografia antiga (RC2/3DES), que o servidor não abre mais: reexportar em AES-256.
    if (/unsupported/i.test(m)) throw new Error("O arquivo do certificado está num formato antigo, que o servidor não abre. É preciso exportar de novo o .pfx com criptografia AES-256 e cadastrar outra vez.");
    throw new Error("Não consegui abrir o arquivo do certificado (NFE_CERT_PFX_BASE64).");
  }
  return new https.Agent({ pfx, passphrase: process.env.NFE_CERT_SENHA, keepAlive: true, maxSockets: 1 });
}

function pedir(opcoes, corpo) {
  return new Promise((resolve, reject) => {
    const r = https.request(Object.assign({ timeout: 20000 }, opcoes), (resp) => {
      const partes = [];
      resp.on("data", (c) => partes.push(c));
      resp.on("end", () => resolve({ status: resp.statusCode, texto: Buffer.concat(partes).toString("utf8") }));
      resp.on("error", reject);
    });
    r.on("timeout", () => r.destroy(new Error("O serviço demorou demais para responder.")));
    r.on("error", reject);
    if (corpo) r.write(corpo);
    r.end();
  });
}

const campo = (xml, nome) => { const m = String(xml).match(new RegExp("<(?:\\w+:)?" + nome + "[^>]*>([^<]*)<")); return m ? m[1].trim() : ""; };
const abrir = (b64) => zlib.gunzipSync(Buffer.from(b64, "base64")).toString("utf8");

/** Um lote da SEFAZ a partir do último NSU recebido. */
async function loteNfe(ag, nsu) {
  const corpo = '<?xml version="1.0" encoding="utf-8"?><soap12:Envelope xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Body>'
    + '<nfeDistDFeInteresse xmlns="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe"><nfeDadosMsg>'
    + '<distDFeInt xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.01"><tpAmb>1</tpAmb><cUFAutor>' + EMPRESA.uf + "</cUFAutor><CNPJ>" + EMPRESA.cnpj
    + "</CNPJ><distNSU><ultNSU>" + String(nsu).padStart(15, "0") + "</ultNSU></distNSU></distDFeInt>"
    + "</nfeDadosMsg></nfeDistDFeInteresse></soap12:Body></soap12:Envelope>";
  const r = await pedir({ host: HOST_NFE, path: "/NFeDistribuicaoDFe/NFeDistribuicaoDFe.asmx", method: "POST", agent: ag, headers: {
    "Content-Type": 'application/soap+xml; charset=utf-8; action="http://www.portalfiscal.inf.br/nfe/wsdl/NFeDistribuicaoDFe/nfeDistDFeInteresse"',
    "Content-Length": Buffer.byteLength(corpo) } }, corpo);
  const cStat = campo(r.texto, "cStat");
  const motivo = campo(r.texto, "xMotivo");
  if (!cStat) throw new Error("A SEFAZ não respondeu como esperado (HTTP " + r.status + ").");
  const ult = Number(campo(r.texto, "ultNSU")) || 0;
  if (cStat === "656") return { bloqueio: true, motivo, ultNSU: ult };
  if (cStat !== "137" && cStat !== "138") throw new Error("A SEFAZ recusou a consulta: " + cStat + " " + motivo);
  const docs = [];
  const re = /<(?:\w+:)?docZip([^>]*)>([^<]+)</g;
  for (let m; (m = re.exec(r.texto));) docs.push({ schema: (m[1].match(/schema="([^"]*)"/) || [])[1] || "", zip: m[2].trim() });
  return { docs, ultNSU: Math.max(ult, nsu), fim: cStat === "137" || ult <= nsu || ult >= (Number(campo(r.texto, "maxNSU")) || 0) };
}

/** Um lote da NFS-e Nacional a partir do último NSU recebido. */
async function loteNfse(ag, nsu) {
  const r = await pedir({ host: HOST_NFSE, path: "/contribuintes/DFe/" + nsu + "?cnpjConsulta=" + EMPRESA.cnpj + "&lote=true", method: "GET", agent: ag, headers: { Accept: "application/json" } });
  let j = null;
  try { j = JSON.parse(r.texto); } catch (e) { j = null; }
  const erros = [].concat((j && (j.Erros || j.erros)) || []);
  const cod = erros.map((e) => String((e && (e.Codigo || e.codigo)) || "")).join(" ");
  if (/E22[23]0/.test(cod) || (r.status === 404 && j)) return { docs: [], ultNSU: nsu, fim: true };
  if (r.status === 429) return { bloqueio: true, motivo: "Muitas consultas em pouco tempo.", ultNSU: 0 };
  if (r.status !== 200 || !j) {
    throw new Error("A NFS-e Nacional recusou a consulta (HTTP " + r.status + ")" + (erros.length ? ": " + erros.map((e) => (e.Codigo || e.codigo || "") + " " + (e.Descricao || e.descricao || "")).join("; ") : "."));
  }
  const lote = j.LoteDFe || j.loteDFe || [];
  const docs = lote.map((d) => ({ nsu: Number(d.NSU || d.nsu) || 0, schema: String(d.TipoDocumento || d.tipoDocumento || ""), zip: d.ArquivoXml || d.arquivoXml || "" })).filter((d) => d.zip && d.nsu > nsu);
  const ult = docs.reduce((m, d) => Math.max(m, d.nsu), nsu);
  return { docs, ultNSU: ult, fim: ult <= nsu };
}

/** Separa as notas completas, os resumos (SEFAZ antes da ciência) e as canceladas. */
function separar(tipo, docs, out) {
  docs.forEach((d) => {
    let xml = "";
    try { xml = abrir(d.zip); } catch (e) { out.ilegiveis++; return; }
    if (/<(?:\w+:)?resNFe[\s>]/.test(xml)) { out.resumos++; return; }
    if (tipo === "nfe" ? /<(?:\w+:)?infNFe[\s>]/.test(xml) : /<(?:\w+:)?infNFSe[\s>]/.test(xml)) { out.notas.push(d.zip); out.bytes += d.zip.length; return; }
    out.eventos++;
    // Cancelamento: NF-e 110111/110112; NFS-e e101101, e105102 (substituição) e e105104/e105105.
    const canc = tipo === "nfe" ? /<(?:\w+:)?tpEvento>11011[12]</.test(xml) : /<(?:\w+:)?e(101101|105102|105104|105105)[\s>]/.test(xml);
    const ch = campo(xml, tipo === "nfe" ? "chNFe" : "chNFSe");
    if (canc && ch) out.canceladas.push(ch);
  });
}

async function buscar(tipo, email) {
  const hoje = todayIsoSP();
  const ctl = (await lerControle())[tipo] || {};
  const agora = Date.now();
  if (ctl.bloqueadoAte && Date.parse(ctl.bloqueadoAte) > agora) return { pulou: "bloqueio", ate: ctl.bloqueadoAte, motivo: ctl.motivo || "" };
  if (ctl.dia === hoje && !ctl.falta) return { pulou: "hoje", em: ctl.em || "" };
  const ag = agente();
  // Marca antes de consultar: se a tela for fechada no meio, não há uma segunda consulta no mesmo dia.
  await gravarControle(tipo, { dia: hoje, em: new Date().toISOString(), por: email, falta: false, motivo: "" });
  const out = { notas: [], resumos: 0, eventos: 0, ilegiveis: 0, canceladas: [], bytes: 0 };
  let nsu = Number(ctl.nsu) || 0;
  let falta = false;
  let aviso = "";
  try {
    for (let i = 0; ; i++) {
      if (i >= MAX_LOTES || out.bytes > MAX_BYTES || Date.now() - agora > TEMPO_MS) { falta = true; break; }
      let l;
      try {
        l = await (tipo === "nfe" ? loteNfe : loteNfse)(ag, nsu);
      } catch (e) {
        // Caiu no meio: entrega o que já veio; a próxima busca continua daqui.
        if (!i) throw e;
        aviso = String((e && e.message) || e);
        falta = true;
        break;
      }
      if (l.bloqueio) {
        // Não insiste: consultar antes de 1 hora zera a contagem do bloqueio.
        const ate = new Date(Date.now() + 65 * 60000).toISOString();
        await gravarControle(tipo, { bloqueadoAte: ate, motivo: l.motivo, nsuInformado: l.ultNSU, falta: !!i });
        if (!i) return { pulou: "bloqueio", ate, motivo: l.motivo };
        aviso = l.motivo;
        falta = true;
        break;
      }
      separar(tipo, l.docs, out);
      nsu = l.ultNSU;
      if (l.fim) break;
    }
  } catch (e) {
    // Falhou antes de receber qualquer resposta válida: libera nova tentativa no mesmo dia.
    await gravarControle(tipo, { falta: true });
    throw e;
  } finally {
    ag.destroy();
  }
  await gravarControle(tipo, { falta });
  return { ok: true, tipo, empresa: EMPRESA.id, cnpj: EMPRESA.cnpj, nsu, falta, aviso, notas: out.notas, canceladas: out.canceladas, resumos: out.resumos, ilegiveis: out.ilegiveis };
}

async function handler(req, res) {
  if (req.method === "OPTIONS") { res.statusCode = 204; return res.end(); }
  if (req.method !== "POST") return responder(res, 405, { error: "Use POST." });
  // O gateway só registra quando o bloqueio está desligado; aqui o login é sempre obrigatório.
  const email = String(req.integraEmail || "").trim().toLowerCase();
  if (!email) return responder(res, 401, { error: "Faça login no Integra para buscar as notas." });
  try {
    const b = await lerBody(req);
    if (b.acao === "status") {
      const ctl = await lerControle();
      const de = (t) => { const c = ctl[t] || {}; return { dia: c.dia || "", em: c.em || "", falta: !!c.falta, bloqueadoAte: c.bloqueadoAte || "" }; };
      return responder(res, 200, { certificado: temCertificado(), hoje: todayIsoSP(), empresa: EMPRESA.id, nfe: de("nfe"), nfse: de("nfse") });
    }
    if (TIPOS.indexOf(b.tipo) < 0) return responder(res, 400, { error: "Tipo de nota inválido." });
    if (b.acao === "confirmar") {
      const novo = Number(b.nsu);
      const atual = Number(((await lerControle())[b.tipo] || {}).nsu) || 0;
      if (!Number.isSafeInteger(novo) || novo < 0) return responder(res, 400, { error: "NSU inválido." });
      if (novo > atual) await gravarControle(b.tipo, { nsu: novo });
      return responder(res, 200, { ok: true });
    }
    if (b.acao !== "buscar") return responder(res, 400, { error: "Ação inválida." });
    if (!temCertificado()) return responder(res, 503, { error: "O certificado A1 ainda não foi cadastrado no Integra (pendente com o Israel)." });
    return responder(res, 200, await buscar(b.tipo, email));
  } catch (e) {
    console.error("[notas-recebidas-busca]", e && e.message);
    return responder(res, 502, { error: String((e && e.message) || e) });
  }
}

module.exports = handler;
module.exports._teste = { separar, agente };
