/* Título Via Medição: e-mail "NF para liberação" ao Fiscal quando a medição está autorizada (22/12/2026).
   - POST /api/titulo-medicao-email (com login): { documentId, contractNumber, buildingId, measurementNumber, teste }.
     A tela chama quando a medição nasce autorizada ou quando o gestor autoriza pelo Integra.
     teste=true manda só para quem pediu, com "[TESTE]" no assunto, e não marca o envio.
   - GET /api/titulo-medicao-email-rotina (CRON_SECRET): medições lançadas pelo Integra que ainda não tiveram o e-mail;
     as que foram autorizadas direto no Sienge saem por aqui.
   Lê tudo do Sienge (medição, contrato, credor e anexos da medição) e o registro do Integra
   (configuracoes "medicoes_integra/<doc>_<contrato>_<obra>_<medição>": valor da NF, forma de pagamento).
   Sai pela financeiro@; se a caixa não estiver liberada para o Integra, pela caixa padrão com a financeiro@ em cópia.
   A mesma medição não sai duas vezes (emailEnviadoEm no registro).
   Configuração (28/12/2026; config "titulo_medicao_fiscal", aba Título Via Medição › Configuração):
   - vaiQuandoTiver: tipos de documento que mandam a medição ao Fiscal (padrão: só NF). Sem nenhum deles
     (ex.: só boleto de contribuição), a medição não vai ao Fiscal: fica fiscalDispensado no registro;
   - anexar: tipos que vão anexados no e-mail (padrão: todos).
   Tipo de cada anexo: pela descrição que o Integra grava ("Nota fiscal", "Boleto", "Fatura", "Documento") ou pelo nome.
   No mesmo envio, a medição entra na fila da aba Fiscal › Consultar Liberações (liberacaoStatus "pendente" no registro),
   com os dados do e-mail, a lista de anexos da medição e as retenções lidas da NF. */
const { graphMailConfigured, sendMail } = require("../../lib/graph-mail");
const { dados } = require("../../lib/dados-servidor");

const SIENGE = "https://api.sienge.com.br/mouraleite/public/api/v1";
const FINANCEIRO = "financeiro@mouraleite.com.br";
const FISCAL = "fiscal@mouraleite.com.br";
const COLECAO = "medicoes_integra";
const EMAIL_EMPRESA = /^[^\s@]+@mouraleite\.com(\.br)?$/i;
const LIMITE_ANEXOS = 18 * 1024 * 1024;

function responder(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
      if (raw.length > 16 * 1024) reject(new Error("Pedido grande demais."));
    });
    req.on("end", () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(new Error("JSON inválido.")); }
    });
    req.on("error", reject);
  });
}

function autorizadoCron(req) {
  const segredo = process.env.CRON_SECRET || process.env.WARMUP_SECRET;
  if (!segredo) return false;
  const auth = String(req.headers.authorization || "");
  const q = (String(req.url || "").match(/[?&](?:secret|token)=([^&]+)/) || [])[1];
  return auth === "Bearer " + segredo || decodeURIComponent(q || "") === segredo;
}

const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBr = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : "—"; };

function siengeAuth() {
  return "Basic " + Buffer.from((process.env.SIENGE_API_USER || "") + ":" + (process.env.SIENGE_API_PASSWORD || "")).toString("base64");
}

// 429 = limite de chamadas do Sienge (mesma conta das outras telas): espera e tenta de novo (Retry-After até 15 s).
async function sienge(caminho, binario) {
  const esperas = [2000, 5000, 10000];
  let r;
  for (let i = 0; ; i++) {
    r = await fetch(SIENGE + caminho, { headers: { Authorization: siengeAuth(), Accept: binario ? "*/*" : "application/json" } });
    if ((r.status !== 429 && r.status !== 503) || i >= esperas.length) break;
    const ra = Number(r.headers && r.headers.get && r.headers.get("retry-after"));
    await new Promise((ok) => setTimeout(ok, Number.isFinite(ra) && ra > 0 ? Math.min(15000, ra * 1000) : esperas[i]));
  }
  if (r.status === 404) return null;
  if (!r.ok) {
    const err = new Error(r.status === 429 ? "O Sienge está com limite de chamadas no momento (429). Tente de novo em 1 minuto."
      : "Sienge respondeu " + r.status + " em " + caminho.split("?")[0]);
    err.status = r.status;
    throw err;
  }
  if (binario) {
    return { buf: Buffer.from(await r.arrayBuffer()), tipo: r.headers.get("content-type") || "", disp: r.headers.get("content-disposition") || "" };
  }
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

function idRegistro(k) {
  return [k.documentId, k.contractNumber, k.buildingId, k.measurementNumber].map((v) => String(v).replace(/[^\w-]/g, "")).join("_");
}

async function lerRegistro(id) {
  try {
    const snap = await dados().DadosNucleo.lerConfig(id, COLECAO, { fresco: true });
    const ok = snap && (typeof snap.exists === "function" ? snap.exists() : snap.exists);
    return ok ? (snap.data() || {}) : null;
  } catch (e) { return null; }
}

async function gravarRegistro(id, campos) {
  await dados().DadosNucleo.gravarConfig(id, campos, { merge: true }, COLECAO);
}

function chaveValida(k) {
  return k && /^[A-Za-z]{1,6}$/.test(String(k.documentId || ""))
    && /^[\w./-]{1,20}$/.test(String(k.contractNumber || ""))
    && /^\d{1,9}$/.test(String(k.buildingId || ""))
    && /^\d{1,9}$/.test(String(k.measurementNumber || ""));
}

function qs(k, extra) {
  return "documentId=" + encodeURIComponent(k.documentId) + "&contractNumber=" + encodeURIComponent(k.contractNumber)
    + "&buildingId=" + encodeURIComponent(k.buildingId) + "&measurementNumber=" + encodeURIComponent(k.measurementNumber) + (extra || "");
}

async function lerMedicao(k) {
  const lista = await sienge("/supply-contracts/measurements/all?documentId=" + encodeURIComponent(k.documentId)
    + "&contractNumber=" + encodeURIComponent(k.contractNumber) + "&buildingId=" + encodeURIComponent(k.buildingId) + "&limit=200");
  const ms = (lista && lista.results) || [];
  return ms.find((m) => String(m.measurementNumber) === String(k.measurementNumber)) || null;
}

/* Anexos da medição (NF, boleto...), baixados do Sienge para irem no e-mail. */
async function anexosDaMedicao(k, m) {
  const d = String(m.measurementDate || "").slice(0, 10);
  const lista = await sienge("/supply-contracts/measurements/attachments/all?" + qs(k, "&measurementStartDate=" + d + "&measurementEndDate=" + d + "&limit=50"));
  const itens = ((lista && lista.results) || []).filter((a) => String(a.measurementNumber) === String(k.measurementNumber));
  const out = [];
  let total = 0;
  for (const a of itens) {
    const arq = await sienge("/supply-contracts/measurements/attachments?" + qs(k, "&attachmentNumber=" + encodeURIComponent(a.attachmentNumber)), true);
    if (!arq || !arq.buf.length) continue;
    total += arq.buf.length;
    if (total > LIMITE_ANEXOS) break;
    const nome = String(a.name || ("anexo-" + a.attachmentNumber)).slice(0, 120);
    out.push({ attachmentNumber: a.attachmentNumber, name: nome, contentType: /pdf$/i.test(nome) ? "application/pdf" : (arq.tipo || "application/octet-stream"), contentBytes: arq.buf.toString("base64"), descricao: a.description || "" });
  }
  return out;
}

const TIPOS_DOC = ["nf", "fatura", "boleto", "outro"];
const CONFIG_PADRAO = { vaiQuandoTiver: ["nf"], anexar: TIPOS_DOC.slice() };

async function lerConfigFiscal() {
  try {
    const snap = await dados().DadosNucleo.lerConfig("titulo_medicao_fiscal", "config", { fresco: true });
    const ok = snap && (typeof snap.exists === "function" ? snap.exists() : snap.exists);
    const c = ok ? (snap.data() || {}) : {};
    const lista = (v, pad) => (Array.isArray(v) ? v.filter((t) => TIPOS_DOC.includes(t)) : pad);
    return { vaiQuandoTiver: lista(c.vaiQuandoTiver, CONFIG_PADRAO.vaiQuandoTiver), anexar: lista(c.anexar, CONFIG_PADRAO.anexar),
      envioFiscal: c.envioFiscal === true, envioFiscalDesde: c.envioFiscalDesde || "" };
  } catch (e) { return Object.assign({}, CONFIG_PADRAO); }
}

function tipoDoAnexo(a) {
  const d = String(a.descricao || "").trim();
  if (/^nota fiscal/i.test(d)) return "nf";
  if (/^boleto/i.test(d)) return "boleto";
  if (/^fatura/i.test(d)) return "fatura";
  if (/^documento\b/i.test(d)) return "outro";
  const t = (d + " " + String(a.name || "")).toLowerCase();
  if (/boleto/.test(t)) return "boleto";
  if (/\bnf|nfs|nota|danf|\.xml$/.test(t)) return "nf";
  if (/fatura/.test(t)) return "fatura";
  return "outro";
}

const ROTULO_TIPO = { nf: "nota fiscal", fatura: "fatura", boleto: "boleto", outro: "outro documento" };

function formaPelosAnexos(anexos) {
  const txt = anexos.map((a) => (a.descricao + " " + a.name).toLowerCase()).join(" ");
  if (/boleto/.test(txt)) return "Boleto";
  if (/\bpix\b/.test(txt)) return "PIX";
  return "";
}

/* Monta e envia o e-mail de uma medição. Devolve { ok, para, remetente, ... } ou { pulou }. */
async function enviarMedicao(k, opcoes) {
  let teste = !!(opcoes && opcoes.teste);
  const id = idRegistro(k);
  const reg = (await lerRegistro(id)) || {};
  if (!teste && reg.emailEnviadoEm) return { ok: true, jaEnviado: true, em: reg.emailEnviadoEm };
  // Envio ao Fiscal pausado (config "envioFiscal" diferente de true): o e-mail sai só como teste para quem mediu
  // (ou quem pediu o envio), uma vez por medição, e nada vai para a fila do Fiscal.
  const cfgEnvio = await lerConfigFiscal();
  let pausado = false;
  if (!teste && !cfgEnvio.envioFiscal) {
    const quem = String((opcoes && opcoes.quem) || reg.criadoPorEmail || "").trim().toLowerCase();
    if (reg.emailTesteEm) return { ok: false, pulou: "Envio ao Fiscal pausado: o teste desta medição já foi para " + (reg.emailTestePara || "quem mediu") + "." };
    if (!EMAIL_EMPRESA.test(quem)) return { ok: false, pulou: "Envio ao Fiscal pausado e sem e-mail de quem mediu." };
    pausado = true;
    opcoes = Object.assign({}, opcoes, { para: quem });
  }
  // Quando o envio for ligado, a rotina não manda ao Fiscal as medições lançadas antes disso.
  if (!teste && !pausado && !(opcoes && opcoes.quem) && cfgEnvio.envioFiscalDesde && String(reg.criadoEm || "") < cfgEnvio.envioFiscalDesde)
    return { ok: false, pulou: "Medição lançada antes de o envio ao Fiscal ser ligado." };
  const m = await lerMedicao(k);
  if (!m) return { ok: false, pulou: "Medição não encontrada no Sienge." };
  if (String(m.statusApproval || "").toUpperCase().startsWith("D")) {
    if (!teste) await gravarRegistro(id, { reprovada: true });
    return { ok: false, pulou: "Medição reprovada." };
  }
  if (!m.authorized && !teste) return { ok: false, pulou: "Medição ainda aguarda autorização." };
  if (pausado) teste = true;

  const contrato = await sienge("/supply-contracts?documentId=" + encodeURIComponent(k.documentId) + "&contractNumber=" + encodeURIComponent(k.contractNumber));
  const credorId = (contrato && contrato.supplierId) || m.contractSupplierId;
  let credorNome = reg.credorNome || "";
  let credorCnpj = reg.credorCnpj || "";
  if (credorId != null && (!credorNome || !credorCnpj)) {
    try {
      const c = await sienge("/creditors/" + encodeURIComponent(credorId));
      credorNome = credorNome || (c && (c.name || c.tradeName)) || "";
      credorCnpj = credorCnpj || String((c && (c.cnpj || c.cpf)) || "").replace(/\D/g, "");
    } catch (e) {}
  }
  const todosAnexos = await anexosDaMedicao(k, m);
  todosAnexos.forEach((a) => { a.tipo = tipoDoAnexo(a); });
  const cfg = await lerConfigFiscal();
  const tipos = new Set(todosAnexos.map((a) => a.tipo).concat(Array.isArray(reg.tiposDocumentos) ? reg.tiposDocumentos : []));
  const vai = cfg.vaiQuandoTiver.some((t) => tipos.has(t));
  if (!vai) {
    const motivo = "Sem " + cfg.vaiQuandoTiver.map((t) => ROTULO_TIPO[t]).join(" ou ") + " na medição"
      + (tipos.size ? " (só " + Array.from(tipos).map((t) => ROTULO_TIPO[t] || t).join(", ") + ")" : "") + ": pela configuração, não vai ao Fiscal.";
    if (!teste) await gravarRegistro(id, Object.assign({}, k, { fiscalDispensado: true, fiscalDispensadoMotivo: motivo, fiscalDispensadoEm: new Date().toISOString() }));
    return { ok: false, pulou: motivo, dispensado: true };
  }
  const anexos = todosAnexos.filter((a) => cfg.anexar.includes(a.tipo));
  const valorNf = Number(reg.valorNf) || ((Number(m.totalLaborValue) || 0) + (Number(m.totalMaterialValue) || 0)) || Number(m.netValue) || 0;
  const forma = reg.formaPagamento || formaPelosAnexos(anexos) || "Não informada";
  const credor = (credorId != null ? credorId + " - " : "") + (credorNome || "credor");
  const linha = (rot, val) => `<tr><td style="padding:4px 16px 4px 0;color:#64748b;vertical-align:top;white-space:nowrap;">${rot}</td><td style="padding:4px 0;">${val}</td></tr>`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1c2e24;line-height:1.5;">
    ${teste ? `<p style="background:#fff4e0;border-left:4px solid #b45309;padding:6px 10px;color:#7c2d12;"><b>E-mail de teste</b>: ${pausado ? "o envio ao Fiscal está pausado; este e-mail foi só para você. Quando for ligado, o de verdade vai" : "o de verdade vai"} para ${FISCAL}.</p>` : ""}
    <p>Prezados, seguem NF para liberação de medição.</p>
    <table style="border-collapse:collapse;margin:8px 0;">
      ${linha("Credor", "<b>" + esc(credor) + "</b>")}
      ${linha("Contrato", esc(k.documentId + " " + k.contractNumber) + (contrato && contrato.object ? " · " + esc(contrato.object) : ""))}
      ${linha("Medição", "nº " + esc(k.measurementNumber) + " · obra " + esc(k.buildingId) + " · medida em " + dataBr(m.measurementDate))}
      ${linha("NF", esc(reg.numeroNf ? "nº " + reg.numeroNf + (reg.emissaoNf ? " de " + dataBr(reg.emissaoNf) : "") : "em anexo"))}
      ${linha("Valor da NF", "<b>" + brl(valorNf) + "</b>")}
      ${linha("Vencimento", "<b>" + dataBr(m.dueDate) + "</b>")}
      ${linha("Forma de pagamento", esc(forma))}
    </table>
    ${retencoesHtml(reg.retencoes)}
    ${reg.valorBoleto && Number(reg.valorBoleto) < valorNf - 0.009 ? `<p>O boleto é de ${brl(reg.valorBoleto)}: a diferença de ${brl(valorNf - Number(reg.valorBoleto))} é retenção de imposto a lançar na validação.</p>` : ""}
    <p>${anexos.length ? "Documentos em anexo: " + anexos.map((a) => esc(a.name)).join(", ") + "." : "<b>Atenção:</b> a medição não tem documentos anexados no Sienge."}</p>
    <p style="color:#64748b;font-size:12px;margin-top:16px;">Enviado pelo Integra (Contas a Pagar › Título Via Medição) · Moura Leite.</p></div>`;
  const msg = {
    to: teste ? opcoes.para : FISCAL,
    subject: (teste ? "[TESTE] " : "") + "NF para liberação - " + (credorNome || credor),
    html,
    attachments: anexos.map((a) => ({ name: a.name, contentType: a.contentType, contentBytes: a.contentBytes }))
  };
  // Cópia para quem mediu e para quem pediu o envio (ex.: o gestor que autorizou), só e-mails da Moura Leite.
  const copia = teste ? [] : Array.from(new Set([reg.criadoPorEmail, opcoes && opcoes.quem]
    .map((e) => String(e || "").trim().toLowerCase())
    .filter((e) => EMAIL_EMPRESA.test(e) && e !== FISCAL && e !== FINANCEIRO)));
  if (copia.length) msg.cc = copia.join(";");
  let remetente = FINANCEIRO;
  let cc = msg.cc || "";
  try {
    await sendMail(Object.assign({ from: FINANCEIRO }, msg));
  } catch (e) {
    // financeiro@ ainda não liberada para o Integra: sai pela caixa padrão com a financeiro@ em cópia.
    if (!(e && (e.status === 403 || /liberada|ErrorAccessDenied|403/.test(String(e.message || e))))) throw e;
    remetente = "caixa padrão do Integra";
    cc = teste ? "" : [FINANCEIRO].concat(copia).join(";");
    await sendMail(Object.assign({}, msg, { cc }));
  }
  if (pausado) await gravarRegistro(id, Object.assign({}, k, { emailTesteEm: new Date().toISOString(), emailTestePara: msg.to }));
  if (!teste) {
    const agora = new Date().toISOString();
    await gravarRegistro(id, Object.assign({}, k, {
      emailEnviadoEm: agora, emailPara: FISCAL, emailRemetente: remetente, emailCopia: cc,
      credorId: credorId != null ? credorId : null, credorNome, credorCnpj,
      // Fila do Fiscal (aba Consultar Liberações).
      liberacaoStatus: reg.liberacaoStatus || "pendente", liberacaoDesde: reg.liberacaoDesde || agora,
      contratoObjeto: (contrato && contrato.object) || "", empresaId: (contrato && contrato.companyId) || null,
      medicaoData: String(m.measurementDate || "").slice(0, 10), vencimento: String(m.dueDate || "").slice(0, 10),
      valorMedido: (Number(m.totalLaborValue) || 0) + (Number(m.totalMaterialValue) || 0), valorNf, formaPagamento: forma,
      anexos: anexos.map((a) => ({ attachmentNumber: a.attachmentNumber, name: a.name, descricao: a.descricao }))
    }));
  }
  return { ok: true, para: msg.to, cc, remetente, anexos: anexos.length, financeiroLiberada: remetente === FINANCEIRO, teste, pausado };
}

const RET_ROTULOS = [["iss", "ISS"], ["irrf", "IRRF"], ["inss", "INSS"], ["pis", "PIS"], ["cofins", "COFINS"], ["csll", "CSLL"], ["csrf", "PIS/COFINS/CSLL"], ["outras", "Outras"]];

/* Retenções lidas da NF no Medir contrato (o Fiscal confere na aba Consultar Liberações). */
function retencoesHtml(r) {
  if (!r || typeof r !== "object") return "";
  const itens = RET_ROTULOS.filter(([k]) => Number(r[k]) > 0).map(([k, rot]) => rot + " " + brl(r[k]));
  if (!itens.length) return `<p>Retenções na NF: nenhuma destacada${r.issRetido === false ? " (ISS não retido)" : ""}.</p>`;
  return `<p>Retenções na NF: ${esc(itens.join(" · "))}.</p>`;
}

async function rotina() {
  const snap = await dados().DadosNucleo.listarDocs(COLECAO);
  const pendentes = [];
  snap.forEach((d) => {
    const r = d.data() || {};
    if (r.emailEnviadoEm || r.reprovada || r.substituida || r.fiscalDispensado || !chaveValida(r)) return;
    const criada = Date.parse(r.criadoEm || "") || 0;
    if (criada && Date.now() - criada > 90 * 86400000) return; // mais de 90 dias sem autorização: para de olhar
    pendentes.push(r);
  });
  const resultado = [];
  for (const r of pendentes.slice(0, 15)) {
    try {
      const k = { documentId: r.documentId, contractNumber: r.contractNumber, buildingId: r.buildingId, measurementNumber: r.measurementNumber };
      resultado.push(Object.assign({ id: idRegistro(k) }, await enviarMedicao(k)));
    } catch (e) {
      resultado.push({ id: r.documentId + " " + r.contractNumber + "/" + r.measurementNumber, erro: String((e && e.message) || e).slice(0, 200) });
    }
  }
  return { ok: true, pendentes: pendentes.length, resultado };
}

module.exports = async function handler(req, res) {
  if (!graphMailConfigured()) return responder(res, 503, { error: "Envio de e-mail não configurado." });
  const ehRotina = /^\/api\/titulo-medicao-email-rotina/.test(String(req.url || ""));
  try {
    if (ehRotina) {
      if (!autorizadoCron(req)) return responder(res, 401, { error: "Não autorizado." });
      return responder(res, 200, await rotina());
    }
    if (req.method !== "POST") return responder(res, 405, { error: "Use POST." });
    if (!req.integraEmail) return responder(res, 401, { error: "Faça login no Integra." });
    const corpo = await lerCorpo(req);
    const k = { documentId: String(corpo.documentId || "").trim().toUpperCase(), contractNumber: String(corpo.contractNumber || "").trim(),
      buildingId: String(corpo.buildingId || "").trim(), measurementNumber: String(corpo.measurementNumber || "").trim() };
    if (!chaveValida(k)) return responder(res, 400, { error: "Medição inválida." });
    const teste = !!corpo.teste;
    const para = String(req.integraEmail || "").toLowerCase();
    if (teste && !EMAIL_EMPRESA.test(para)) return responder(res, 400, { error: "O teste só vai para e-mail da Moura Leite." });
    return responder(res, 200, await enviarMedicao(k, { teste, para, quem: para }));
  } catch (e) {
    console.error("[titulo-medicao-email]", e);
    return responder(res, 500, { error: String((e && e.message) || e).slice(0, 300) });
  }
};
