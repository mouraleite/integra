/* Cartão de crédito · lembrete semanal de despesas sem título no Sienge (Dani, 15/12/2026).

   No dia da semana escolhido em Cartão de crédito › Configurações (cartao_clara/config_cartoes, campo lembrete),
   cada colaborador recebe pela financeiro@ a lista das compras dele com a situação "Sem título". A lista é a da
   última conferência de cada cartão marcado, gravada pela tela (cartao_clara/lembrete_pendentes_<cartão>).
   O e-mail de cada um vem das Configurações (colaboradores[chave].email); sem e-mail, a pessoa fica de fora.
   Sem a financeiro@ liberada (GRAPH_MAILBOXES_EXTRAS), sai pela caixa padrão com a financeiro@ em cópia.

   Compras que já têm nota fiscal recebida (aba Notas fiscais recebidas, cartao_clara/notas_recebidas) aparecem com
   o número da NF e o DANFE de cada nota vai anexo (lib/nfe-pdf.js, com os detalhes de notas_recebidas_det_<AAAAMM>):
   uma nota = o PDF; duas ou mais = um ZIP com os PDFs (lib/zip-simples.js).

   Rotas:
   - /api/cartao-lembrete-semanal: chamada pelo batimento das 7h (CRON_SECRET); ?force=1 envia fora do dia.
   - /api/cartao-lembrete-teste (POST, com login): manda para quem pediu uma prévia de todos os lembretes. */
const { dados } = require("../../lib/dados-servidor");
const { todayIsoSP } = require("../../lib/br-calendar");
const fs = require("fs");
const path = require("path");
const { notaPdf, nomeArquivo } = require("../../lib/nfe-pdf");
const { zipar } = require("../../lib/zip-simples");

const FINANCEIRO = "financeiro@mouraleite.com.br";
const COLECAO = "cartao_clara";
const ROTULOS = { clara: "Clara", itau_ml: "Itaú Moura Leite", itau_terras: "Itaú Terras de Itu" };
// Lista de pendências mais velha que isso não é enviada (ninguém conferiu o cartão nas últimas semanas).
const VALIDADE_DIAS = 21;

function authorized(req) {
  const secret = process.env.CRON_SECRET || process.env.WARMUP_SECRET;
  if (!secret) return true;
  const auth = String(req.headers.authorization || "");
  const q = req.query && (req.query.secret || req.query.token);
  return auth === `Bearer ${secret}` || String(q || "") === secret;
}

async function lerDoc(id) {
  const snap = await dados().DadosNucleo.lerConfig(id, COLECAO, { fresco: true });
  const ok = snap && (typeof snap.exists === "function" ? snap.exists() : snap.exists);
  return ok ? (snap.data() || {}) : null;
}

async function gravarStatus(obj) {
  try { await dados().DadosNucleo.gravarConfig("lembrete_status", obj, { merge: true }, COLECAO); } catch (e) { console.warn("[cartao-lembrete] status", e); }
}

const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const dataBr = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "");
const brl = (cent) => (Number(cent || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const chave = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[^a-z0-9$ ]/g, "").replace(/\s+/g, " ").trim();

/** Mesma regra da tela (CartaoConciliacaoBase.mesmaPessoa): Clara e Itaú escrevem o nome de jeitos diferentes. */
function mesmaPessoa(a, b) {
  const wa = chave(a).split(" ").filter(Boolean);
  const wb = chave(b).split(" ").filter(Boolean);
  if (wa.length < 2 || wb.length < 2 || wa[0] !== wb[0]) return wa.join(" ") === wb.join(" ");
  const [curto, longo] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  if (!curto.slice(1, -1).every((w) => longo.slice(1, -1).indexOf(w) >= 0)) return false;
  const u1 = curto[curto.length - 1];
  const u2 = longo[longo.length - 1];
  return u1.indexOf(u2) === 0 || u2.indexOf(u1) === 0;
}

/** Junta as pendências dos cartões marcados por colaborador, com o e-mail das Configurações. */
async function montar(cfg, hoje) {
  const lb = cfg.lembrete || {};
  const cartoes = Array.isArray(lb.cartoes) ? lb.cartoes : ["clara"];
  const cols = cfg.colaboradores || {};
  const pessoas = new Map();
  const avisos = [];
  for (const k of cartoes) {
    const p = await lerDoc("lembrete_pendentes_" + k);
    const rotulo = ROTULOS[k] || k;
    if (!p || !Array.isArray(p.compras)) { avisos.push(rotulo + ": nenhuma conferência gravada"); continue; }
    const idade = (Date.parse(hoje + "T12:00:00Z") - Date.parse(p.atualizadoEm || 0)) / 86400000;
    if (!(idade <= VALIDADE_DIAS)) { avisos.push(rotulo + ": última conferência em " + dataBr(p.atualizadoEm) + " (mais de " + VALIDADE_DIAS + " dias)"); continue; }
    p.compras.forEach((c) => {
      const k2 = cols[c.chave] ? c.chave : (Object.keys(cols).find((x) => mesmaPessoa(x, c.chave)) || c.chave);
      const col = cols[k2] || {};
      if (!pessoas.has(k2)) pessoas.set(k2, { chave: k2, nome: col.nome || c.portador, email: String(col.email || "").trim().toLowerCase(), grupos: new Map() });
      const pe = pessoas.get(k2);
      if (!pe.grupos.has(k)) pe.grupos.set(k, { rotulo, vencimento: p.vencimento, atualizadoEm: p.atualizadoEm, compras: [] });
      pe.grupos.get(k).compras.push(c);
    });
  }
  return { pessoas: [...pessoas.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")), avisos };
}

/** Notas (com PDF) das compras da pessoa que já têm NF recebida. */
function notasDaPessoa(pe, notas) {
  const vistas = new Set();
  const lista = [];
  [...pe.grupos.values()].forEach((g) => g.compras.forEach((c) => {
    const k = c.nf && c.nf.chave;
    if (!k || vistas.has(k)) return;
    vistas.add(k);
    // Nota de serviço (NFS-e) não tem DANFE: não vai anexa.
    if (notas[k] && notas[k].tipo !== "nfse") lista.push(notas[k]);
  }));
  return lista;
}

/** Detalhes das notas (itens, impostos, transporte), guardados por mês de emissão. */
async function lerDetalhes(lista) {
  const meses = [...new Set(lista.map((n) => String(n.data || "").slice(0, 7).replace("-", "")).filter(Boolean))];
  const det = {};
  for (const mes of meses) {
    try { Object.assign(det, ((await lerDoc("notas_recebidas_det_" + mes)) || {}).notas || {}); } catch (e) { console.warn("[cartao-lembrete] detalhes", mes, e); }
  }
  return det;
}

const nomeZip = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 ]+/g, "").trim();

/** DANFE de cada nota: uma nota vai como PDF; duas ou mais vão num ZIP. */
function anexosNotas(lista, det, nome) {
  const pdfs = lista.map((n) => {
    try {
      return { nome: nomeArquivo(n), dados: notaPdf(n, det[n.chave]) };
    } catch (e) {
      console.warn("[cartao-lembrete] pdf da nota", n && n.chave, e);
      return null;
    }
  }).filter(Boolean);
  if (!pdfs.length) return [];
  if (pdfs.length === 1) return [{ name: pdfs[0].nome, contentType: "application/pdf", contentBytes: pdfs[0].dados.toString("base64") }];
  return [{ name: "Notas fiscais" + (nomeZip(nome) ? " - " + nomeZip(nome) : "") + ".zip", contentType: "application/zip", contentBytes: zipar(pdfs).toString("base64") }];
}

function corpoPessoa(pe) {
  const nNotas = [...pe.grupos.values()].reduce((n, g) => n + g.compras.filter((c) => c.nf && c.nf.numero).length, 0);
  const primeiro = String(pe.nome || "").trim().split(/\s+/)[0] || "";
  // Prazo: 5 dias antes do vencimento da fatura (o mais cedo, se a pessoa tiver compras em mais de um cartão).
  const vencs = [...pe.grupos.values()].map((g) => g.vencimento).filter(Boolean).sort();
  const prazo = vencs.length ? new Date(Date.parse(vencs[0] + "T12:00:00Z") - 5 * 86400000).toISOString().slice(0, 10) : "";
  const td = 'style="padding:6px 10px;border-bottom:1px solid #e2e8f0;"';
  const blocos = [...pe.grupos.values()].map((g) => {
    const linhas = g.compras.slice().sort((a, b) => String(a.data).localeCompare(String(b.data))).map((c) => `<tr>
      <td ${td}>${esc(dataBr(c.data))}</td><td ${td}>${esc(c.estabelecimento)}</td><td ${td}>${c.final ? "•••• " + esc(c.final) : ""}</td>
      <td ${td.replace('style="', 'style="text-align:right;')}>${esc(brl(c.valor))}</td>
      <td ${td}>${c.nf && c.nf.numero ? "<b>NF " + esc(c.nf.numero) + "</b> (anexa)" : "—"}</td></tr>`).join("");
    const total = g.compras.reduce((n, c) => n + Number(c.valor || 0), 0);
    return `<p style="margin:14px 0 6px;"><b>Cartão ${esc(g.rotulo)}</b> · fatura com vencimento em ${esc(dataBr(g.vencimento))}</p>
      <table style="border-collapse:collapse;font-size:13px;min-width:460px;">
        <thead><tr style="background:#105436;color:#fff;"><th ${td}>Data</th><th ${td}>Estabelecimento</th><th ${td}>Cartão</th><th ${td.replace('style="', 'style="text-align:right;')}>Valor</th><th ${td}>Nota fiscal</th></tr></thead>
        <tbody>${linhas}</tbody>
        <tfoot><tr><td ${td} colspan="3"><b>Total</b></td><td ${td.replace('style="', 'style="text-align:right;')}><b>${esc(brl(total))}</b></td><td ${td}></td></tr></tfoot>
      </table>`;
  }).join("");
  return `<div style="font-family:Arial,sans-serif;font-size:13px;color:#1c2e24;line-height:1.5;">
    <p>Olá${primeiro ? ", " + esc(primeiro) : ""},</p>
    <p>As despesas abaixo, pagas com o cartão de crédito corporativo, ainda não têm título lançado no Sienge. Por favor, lance a nota fiscal em sistema, com a forma de pagamento cartão de crédito${prazo ? " até <b>" + esc(dataBr(prazo)) + "</b>" : ""}.</p>
    <p>Se algum título já foi lançado, responda por favor esse e-mail com a compra e o título do Sienge.</p>
    ${nNotas ? `<p style="background:#e8f1ec;border-left:3px solid #105436;padding:8px 10px;">Localizamos que <b>${nNotas === 1 ? "1 compra já tem nota fiscal emitida" : nNotas + " compras já têm nota fiscal emitida"}</b> contra a empresa (coluna Nota fiscal). ${nNotas === 1 ? "O DANFE (PDF) da nota segue em anexo" : "Os DANFEs (PDF) das notas seguem em anexo, numa pasta zipada,"} para lançamento no Sienge.</p>` : ""}
    ${blocos}
    <p style="margin:14px 0 8px;">Obrigado!<br>Atenciosamente,</p>
    ${assinaturaHtml()}
    <p style="color:#64748b;font-size:11px;margin-top:14px;">Envio automático do Integra · lista da última conferência da fatura.</p>
  </div>`;
}

/* Assinatura da Danielle (Tesouraria), a mesma dos e-mails do Rydoo (assets/assinaturas-rydoo), como imagem
   no corpo do e-mail. Sem o arquivo, assina em texto no mesmo modelo. */
const ASSINATURA = { arquivo: "danielle.png", cid: "assinatura-danielle", alt: "Danielle Martins · Tesouraria · (14) 3880-5352" };
let assinaturaBytes;
function anexoAssinatura() {
  if (assinaturaBytes === undefined) {
    try {
      assinaturaBytes = fs.readFileSync(path.join(__dirname, "..", "..", "assets", "assinaturas-rydoo", ASSINATURA.arquivo));
    } catch (e) {
      console.warn("[cartao-lembrete] assinatura", e && e.message);
      assinaturaBytes = null;
    }
  }
  return assinaturaBytes ? { name: ASSINATURA.arquivo, contentType: "image/png", contentBytes: assinaturaBytes.toString("base64"), contentId: ASSINATURA.cid, isInline: true } : null;
}
function assinaturaHtml() {
  if (anexoAssinatura()) return `<img src="cid:${ASSINATURA.cid}" alt="${esc(ASSINATURA.alt)}" width="520" style="display:block;width:520px;max-width:100%;height:auto;margin:4px 0 0;">`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 0;background:#fdf8ee;border-radius:4px;"><tr><td style="padding:16px 22px;font-family:Calibri,Arial,sans-serif;">
    <div style="font-size:22px;color:#1c2e24;">Danielle Martins</div>
    <div style="font-size:15px;color:#b8913a;margin-top:6px;">Tesouraria</div>
    <div style="font-size:13px;color:#1c2e24;margin-top:8px;">(14) 3880-5352</div>
    <div style="font-size:12px;color:#1f6b3a;font-weight:700;margin-top:8px;letter-spacing:.04em;">MOURA LEITE LOTEAMENTOS</div>
  </td></tr></table>`;
}

/** Envia pela financeiro@; sem ela liberada, pela caixa padrão com a financeiro@ em cópia. Vai com a assinatura. */
async function enviar(msg, semCopia) {
  const { sendMail } = require("../../lib/graph-mail");
  const ass = anexoAssinatura();
  if (ass) msg = Object.assign({}, msg, { attachments: [ass].concat(msg.attachments || []) });
  try {
    await sendMail(Object.assign({ from: FINANCEIRO }, msg));
    return { remetente: FINANCEIRO, motivoPadrao: "" };
  } catch (e) {
    if (Number(e && e.status) !== 403) throw e;
    await sendMail(Object.assign({}, msg, { cc: semCopia ? "" : FINANCEIRO }));
    return { remetente: String(process.env.GRAPH_MAILBOX || "caixa padrão do Integra"), motivoPadrao: String((e && e.message) || e).slice(0, 200) };
  }
}

async function run(opts) {
  opts = opts || {};
  const hoje = todayIsoSP();
  const diaSemana = new Date(hoje + "T12:00:00Z").getUTCDay();
  const teste = String(opts.teste || "").trim().toLowerCase();
  const cfg = (await lerDoc("config_cartoes")) || {};
  const lb = cfg.lembrete || {};
  if (!teste && !opts.force && !lb.ativo) return { pulou: "lembrete desligado" };
  const dia = lb.diaSemana != null ? Number(lb.diaSemana) : 1;
  if (!teste && !opts.force && dia !== diaSemana) return { pulou: "não é o dia do envio" };
  const status = (await lerDoc("lembrete_status")) || {};
  if (!teste && !opts.force && status.ultimoEnvio === hoje) return { pulou: "já enviado hoje" };
  const { pessoas, avisos } = await montar(cfg, hoje);
  const notas = ((await lerDoc("notas_recebidas")) || {}).notas || {};
  const totalCompras = pessoas.reduce((n, p) => n + [...p.grupos.values()].reduce((m, g) => m + g.compras.length, 0), 0);
  const assunto = "Despesas do cartão sem título no Sienge · " + dataBr(hoje);

  if (teste) {
    if (!pessoas.length) return { pulou: "nenhuma compra sem título nas últimas conferências" + (avisos.length ? " (" + avisos.join("; ") + ")" : "") };
    const partes = pessoas.map((p) => `<div style="border:1px solid #cbd5e1;border-radius:8px;padding:10px 14px;margin:14px 0;">
      <p style="margin:0 0 6px;font-family:Arial,sans-serif;font-size:12px;color:#475569;"><b>Para:</b> ${p.email ? esc(p.email) : '<b style="color:#b91c1c;">sem e-mail cadastrado (não recebe)</b>'}</p>${corpoPessoa(p)}</div>`).join("");
    const topo = `<p style="font-family:Arial,sans-serif;font-size:13px;">Prévia do lembrete semanal: ${pessoas.length} colaborador(es), ${totalCompras} compra(s).${avisos.length ? "<br>Fora: " + esc(avisos.join("; ")) : ""}</p>`;
    const todas = pessoas.reduce((l, p) => l.concat(notasDaPessoa(p, notas)), []);
    const anexosTeste = anexosNotas(todas, await lerDetalhes(todas), "");
    const r = await enviar({ to: teste, subject: "[TESTE] " + assunto, html: topo + partes, attachments: anexosTeste }, true);
    return Object.assign({ ok: true, para: teste, pessoas: pessoas.length, compras: totalCompras, financeiroLiberada: r.remetente === FINANCEIRO }, r);
  }

  const enviados = [];
  const semEmail = [];
  const erros = [];
  let remetente = "";
  for (const p of pessoas) {
    if (!p.email) { semEmail.push(p.nome); continue; }
    try {
      const dela = notasDaPessoa(p, notas);
      const r = await enviar({ to: p.email, subject: assunto, html: corpoPessoa(p), attachments: anexosNotas(dela, await lerDetalhes(dela), p.nome) });
      remetente = r.remetente;
      enviados.push(p.email);
    } catch (e) {
      erros.push(p.nome + ": " + String((e && e.message) || e).slice(0, 120));
    }
  }
  const resumo = enviados.length + " e-mail(s)" + (semEmail.length ? ", " + semEmail.length + " sem e-mail" : "") + (erros.length ? ", " + erros.length + " com erro" : "");
  await gravarStatus({ ultimoEnvio: hoje, ultimoEnvioEm: new Date().toISOString(), ultimoResumo: resumo, ultimoRemetente: remetente, semEmail, erros, avisos });
  return { ok: true, hoje, enviados, semEmail, erros, avisos, remetente };
}

async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.status(204).end();
  }
  const url = String(req.url || "");
  try {
    if (url.indexOf("cartao-lembrete-teste") >= 0) {
      const email = String(req.integraEmail || "").trim().toLowerCase();
      if (!email) return res.status(401).json({ error: "Faça login no Integra para enviar o teste." });
      return res.status(200).json(await run({ teste: email }));
    }
    if (!authorized(req)) return res.status(401).json({ error: "unauthorized" });
    const force = !!(req.query && (req.query.force === "1" || req.query.force === "true"));
    return res.status(200).json(await run({ force }));
  } catch (e) {
    console.error("[cartao-lembrete]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

module.exports = handler;
module.exports.run = run;
// Assinatura dos e-mails da financeiro@ (também usada pelo e-mail "NF para liberação" do Título Via Medição).
module.exports.anexoAssinatura = anexoAssinatura;
module.exports.assinaturaHtml = assinaturaHtml;
