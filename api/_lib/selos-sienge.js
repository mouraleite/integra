/* 30/12/2026 (Israel): selos da WeSend sobem para a unidade no Sienge pelo servidor, na rotina de 30 min
   (rotinas-telas?rotina=central-email), sem depender de alguém abrir o Acompanhamento.
   - Selo do e-mail (suspensão/CEC): laudo da WeSend (PDF de dentro do zip) → "SELO E-MAIL WESEND CEC-SUSPENSAO".
   - Selo do WhatsApp (suspensão/CEC/NEX): carimbos guardados no Storage, juntados num zip →
     "SELO WHATSAPP WESEND CEC-SUSPENSAO" ou "SELO WHATSAPP WESEND NEX".
   Grava os mesmos campos que o navegador grava (laudoSiengeEm / whatsSiengeEm), então a tela mostra "no Sienge"
   e o navegador não sobe de novo. O laudo do e-mail da NEX (AR Digital) continua no navegador: ele também mexe no
   histórico da NEX e nos Anexos do Jurídico. */
const zip = require("../../lib/zip-simples");

const H = 3600 * 1000;
const MAX_TENTATIVAS = 5;
const ESPERA_TENTATIVA = 2 * H;
const POR_RODADA = 10;

const ehSuspCec = (e) => e.evento === "suspensao" || e.evento === "cec";
const comCarimbo = (e) => (Array.isArray(e.carimbos) ? e.carimbos : []).some((x) => x && x.carimbo);

// 30/12/2026 (Israel): envio + entrega já valem juridicamente; a leitura reforça. Sobe com os 3 selos (lido) ou,
// sem leitura, 3 dias úteis depois da entrega. O mesmo prazo vale para o alerta de "nada recebido".
const DIAS_UTEIS = 3;
function passouDiasUteis(iso, agora, n) {
  if (!iso) return false;
  const Cal = require("../../lib/br-calendar");
  const dia = Cal.todayIsoSP(new Date(iso));
  return Cal.todayIsoSP(new Date(agora || Date.now())) >= Cal.addBusinessDaysIso(dia, n == null ? DIAS_UTEIS : n);
}
const emailLido = (e) => !!(e.primeiraAbertura || e.leituraConfirmadaEm);
function precisaEmail(e, agora) {
  return !!(e && ehSuspCec(e) && e.canal === "wesend" && e.wesendEmailId && !e.laudoSiengeEm && e.titulo
    && (emailLido(e) || passouDiasUteis(e.entregaEm, agora) || (e.naoEntregueEm && comCarimbo(e))));
}
function precisaWhats(e, agora) {
  const w = e && e.whats;
  if (!w || e.whatsSiengeEm || !e.titulo || !(Number(w.selos) > 0)) return false;
  if (!(ehSuspCec(e) || (e.canal === "wesend" && e.nex))) return false;
  return !!w.lidoEm || passouDiasUteis(w.entregueEm, agora);
}
// Comunicado da WeSend que o cliente não recebeu por nenhum canal (nem e-mail nem WhatsApp) em 3 dias úteis.
function semRecebimento(e, agora) {
  if (!e || e.teste || e.alertaSemRecebimentoEm || !e.titulo) return false;
  const w = e.whats || null;
  if (!(e.canal === "wesend" || w)) return false;
  if (!(ehSuspCec(e) || e.nex)) return false;
  const recebeu = e.entregaEm || emailLido(e) || (w && (w.entregueEm || w.lidoEm));
  return !recebeu && passouDiasUteis(e.enviadoEm || (w && w.enviadoEm), agora);
}
// Trava: no máximo uma tentativa a cada 2 h e até 5 falhas por canal.
function podeTentar(e, canal, agora) {
  const t = (e.selosSienge && e.selosSienge[canal]) || {};
  if ((Number(t.falhas) || 0) >= MAX_TENTATIVAS) return false;
  return !t.em || (agora || Date.now()) - new Date(t.em).getTime() >= ESPERA_TENTATIVA;
}

const doisDig = (n) => String(n).padStart(2, "0");
function nomes(cc, unidade, tag, ext, data) {
  const d = data || new Date();
  const sp = new Date(d.toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const dd = doisDig(sp.getDate()), mm = doisDig(sp.getMonth() + 1), aa = sp.getFullYear();
  return {
    arquivo: (String(cc) + " " + String(unidade).replace(/-/g, " ") + " - " + tag + " " + dd + "." + mm + "." + aa).toUpperCase() + "." + ext,
    descricao: aa + "." + mm + "." + dd + " - " + tag
  };
}

function depsPadrao() {
  const { supabaseAdmin } = require("../../lib/supabase-admin");
  const ce = require("./central-email-enviar");
  const vs = require("../../lib/vistoria-servidor");
  return {
    sb: supabaseAdmin(),
    lerEnvio: ce.lerEnvio,
    gravarCampos: ce.gravarCampos,
    rotuloUnidade: ce.rotuloUnidadeDoTitulo,
    wesendLaudo: (id) => require("../../lib/wesend").laudo(id),
    acharUnidade: (cc, un) => vs.acharUnidade(cc, un),
    sienge: (caminho, opcoes) => vs._sienge(caminho, opcoes)
  };
}

async function unidadeDo(e, d) {
  const r = await d.rotuloUnidade(e.titulo).catch(() => "");
  if (r && r.indexOf(" - ") > 0) { const i = r.indexOf(" - "); return { cc: r.slice(0, i).trim(), unidade: r.slice(i + 3).trim() }; }
  const q = await d.sb.from("estoque_comercial").select("enterprise_id, name").eq("receivable_bill_id", String(e.titulo)).limit(1);
  const u = q && q.data && q.data[0];
  return u ? { cc: String(u.enterprise_id), unidade: String(u.name) } : null;
}

async function subir(e, d, canal) {
  const un = await unidadeDo(e, d);
  if (!un) throw new Error("Unidade do título " + e.titulo + " não encontrada.");
  const unitId = await d.acharUnidade(un.cc, un.unidade);
  if (!unitId) throw new Error("Unidade " + un.unidade + " não encontrada no empreendimento " + un.cc + " no Sienge.");
  let dados, ext, tipo, tag;
  if (canal === "email") {
    tag = "SELO E-MAIL WESEND CEC-SUSPENSAO";
    const l = await d.wesendLaudo(e.wesendEmailId);
    // 30/12/2026 (Israel): sobe o laudo completo da WeSend (o zip com todos os arquivos), não só o PDF de dentro.
    dados = l.buffer; ext = "zip"; tipo = "application/zip";
    if (!zip.ehZip(dados) && dados && dados[0] === 0x25 && dados[1] === 0x50) { ext = "pdf"; tipo = "application/pdf"; }
  } else {
    tag = "SELO WHATSAPP WESEND " + (ehSuspCec(e) ? "CEC-SUSPENSAO" : "NEX");
    const pasta = "wesend-carimbos/" + String(e.id).replace(/[^\w-]/g, "_");
    const lst = await d.sb.storage.from("arquivos").list(pasta, { limit: 20 });
    if (lst.error) throw new Error(lst.error.message);
    const arqs = [];
    for (const f of (lst.data || [])) {
      const b = await d.sb.storage.from("arquivos").download(pasta + "/" + f.name);
      if (!b.error && b.data) arqs.push({ nome: f.name, dados: Buffer.from(await b.data.arrayBuffer()) });
    }
    if (!arqs.length) throw new Error("Carimbos do WhatsApp ainda não guardados.");
    dados = zip.montar(arqs); ext = "zip"; tipo = "application/zip";
  }
  const n = nomes(un.cc, un.unidade, tag, ext, d.agora);
  const form = new FormData();
  form.append("file", new Blob([dados], { type: tipo }), n.arquivo);
  await d.sienge("/units/" + unitId + "/attachments?description=" + encodeURIComponent(n.descricao), { method: "POST", body: form });
  return n.arquivo;
}

/** Uma rodada: sobe o que falta, até POR_RODADA envios e dentro do prazo. */
async function rodar(opcoes) {
  const o = opcoes || {};
  const d = o.deps || depsPadrao();
  const agora = d.agora ? d.agora.getTime() : Date.now();
  const inicio = Date.now(), prazo = Number(o.prazoMs) || 60000;
  const desde = new Date(agora - 30 * 24 * H).toISOString().slice(0, 10);
  const q = await d.sb.from("central_email_envios").select("id, titulo, customer_id, em, extra").gte("dia", desde).limit(2000);
  if (q.error) throw new Error(q.error.message);
  const fila = [], alertas = [];
  for (const r of (q.data || [])) {
    const e = Object.assign({}, r.extra || {}, { id: r.id, titulo: r.titulo || (r.extra && r.extra.titulo), customerId: r.customer_id, enviadoEm: r.em });
    if (semRecebimento(e, agora)) alertas.push(e);
    if (precisaEmail(e, agora) && podeTentar(e, "email", agora)) fila.push([e, "email"]);
    if (precisaWhats(e, agora) && podeTentar(e, "whats", agora)) fila.push([e, "whats"]);
  }
  const res = { candidatos: fila.length, enviados: [], erros: [] };
  for (const [e0, canal] of fila.slice(0, POR_RODADA)) {
    if (Date.now() - inicio > prazo) { res.parouPorTempo = true; break; }
    // Relê o registro: o navegador pode ter subido entre a leitura e agora.
    const e = Object.assign({}, (await d.lerEnvio(e0.id)) || e0, { id: e0.id, titulo: e0.titulo });
    if (canal === "email" ? e.laudoSiengeEm : e.whatsSiengeEm) continue;
    const t = Object.assign({}, (e.selosSienge && e.selosSienge[canal]) || {});
    const selos = Object.assign({}, e.selosSienge || {});
    try {
      const nome = await subir(e, d, canal);
      const quando = new Date(agora).toISOString();
      selos[canal] = Object.assign(t, { em: quando, erro: "", por: "rotina" });
      await d.gravarCampos(e.id, Object.assign({ selosSienge: selos },
        canal === "email" ? { laudoSiengeEm: quando, laudoSiengeArquivo: nome } : { whatsSiengeEm: quando, whatsSiengeArquivo: nome }));
      res.enviados.push({ id: e.id, titulo: e.titulo, canal });
    } catch (err) {
      const msg = String((err && err.message) || err).slice(0, 240);
      selos[canal] = Object.assign(t, { em: new Date(agora).toISOString(), falhas: (Number(t.falhas) || 0) + 1, erro: msg });
      try { await d.gravarCampos(e.id, { selosSienge: selos }); } catch (e2) {}
      res.erros.push({ id: e.id, titulo: e.titulo, canal, erro: msg });
    }
  }
  // Alerta ao ADMINISTRADOR PRINCIPAL (push), uma vez por envio.
  if (alertas.length) {
    res.semRecebimento = alertas.map((e) => e.titulo);
    try {
      const avisar = d.avisar || avisarAdminPrincipal;
      await avisar(alertas);
      const quando = new Date(agora).toISOString();
      for (const e of alertas) { try { await d.gravarCampos(e.id, { alertaSemRecebimentoEm: quando }); } catch (e2) {} }
    } catch (eA) { res.erroAlerta = String((eA && eA.message) || eA).slice(0, 200); }
  }
  return res;
}

async function avisarAdminPrincipal(alertas) {
  const VS = require("../../lib/vistoria-servidor");
  const emails = require("../../lib/integra-auth").emailsAvisoAdmin(await VS.usuarios());
  const P = require("../../lib/push");
  const tit = alertas.map((e) => e.titulo);
  const corpo = (alertas.length === 1 ? "Título " + tit[0] : "Títulos " + tit.slice(0, 6).join(", ") + (tit.length > 6 ? " e mais " + (tit.length - 6) : ""))
    + ": o cliente não recebeu o comunicado da WeSend nem por e-mail nem por WhatsApp em 3 dias úteis. Veja Central de Comunicados › Acompanhamento.";
  for (const em of emails) await P.enviar(em, { titulo: alertas.length === 1 ? "Comunicado sem recebimento" : alertas.length + " comunicados sem recebimento", corpo, url: "/", tag: "wesend-sem-recebimento-" + new Date().toISOString().slice(0, 10) });
}

module.exports = { rodar, precisaEmail, precisaWhats, semRecebimento, passouDiasUteis, podeTentar, nomes, _subir: subir };
