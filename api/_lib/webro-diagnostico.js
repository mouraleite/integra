/* 29/12/2026 (pedido do Israel): diagnóstico diário da Webro por e-mail, assim que a cobrança sobe o relatório detalhado.
   Cron de hora em hora em dia útil: só envia quando o relatório de hoje ainda não foi diagnosticado (uma vez por dia).
   Destinatários em configuracoes "comercial/webro_diag_config" { para: [...] }; último envio em "comercial/webro_diag_ultimo".
   Só leitura no Sienge (lista de inadimplentes já guardada) e no CV (pelo controle de comissão). */
const cal = require("../../lib/br-calendar");
const core = require("../../lib/webro-diagnostico-core");
const base = require("./carteira-rotina")._t;

const CFG = "comercial/webro_diag_config";
const ULT = "comercial/webro_diag_ultimo";
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const brl = (v) => "R$ " + (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataBr = (iso) => { const m = String(iso || "").slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; };

async function lerCfg(D, chave) {
  const r = await D.from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  let v = r.data && r.data.valor;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
  return v || null;
}
async function gravarCfg(D, chave, valor) {
  const r = await D.from("configuracoes").upsert({ chave, valor, atualizado_em: new Date().toISOString(), atualizado_por: "webro-diagnostico" }, { onConflict: "chave" });
  if (r.error) throw new Error(r.error.message);
}
async function lerRelatorio(D) {
  const r = await D.from("configuracoes").select("chave, valor, atualizado_em").in("chave", ["config/webro_relatorio_detalhado", "webro_relatorio_detalhado"]);
  if (r.error) throw new Error(r.error.message);
  const val = (x) => { let v = x && x.valor; if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } } return v; };
  const l = (r.data || []).map((x) => ({ v: val(x), em: x.atualizado_em })).filter((x) => x.v && typeof x.v === "object")
    .sort((a, b) => String(b.v.quando || b.em).localeCompare(String(a.v.quando || a.em)))[0];
  return l ? Object.assign({ quando: l.em }, l.v) : null;
}
async function lerInadimplentes(D) {
  const m = await D.from("sienge_defaulters_history").select("date").eq("tipo", "bloco").order("date", { ascending: false }).limit(1);
  if (m.error) throw new Error(m.error.message);
  const d = m.data && m.data[0] && m.data[0].date;
  if (!d) return { dia: null, lista: [] };
  const r = await D.from("sienge_defaulters_history").select("data").eq("tipo", "bloco").eq("date", d);
  if (r.error) throw new Error(r.error.message);
  const lista = [];
  (r.data || []).forEach((x) => { if (Array.isArray(x.data)) lista.push(...x.data); });
  return { dia: d, lista };
}
/** Situação das comissões pelo próprio controle de comissão (CV × Webro), sem passar pela rede. */
async function lerSituacao(o) {
  if (o.situacao) { if (!Array.isArray(o.situacao.contratos)) throw new Error("CV indisponível"); return o.situacao; }
  const handler = require("./controle-comissao");
  let out = null, status = 0;
  const res = { setHeader() {}, status(s) { status = s; return { json(d) { out = d; } }; } };
  await handler({ method: "GET", url: "/api/controle-comissao?visao=situacao", headers: {} }, res);
  if (status >= 400 || !out || !Array.isArray(out.contratos)) throw new Error((out && out.error) || "CV indisponível");
  return out;
}

function montar(d) {
  const linha = (cols, th) => "<tr>" + cols.map((c, i) => `<${th ? "th" : "td"} style="border:1px solid #e2e8f0;padding:5px 8px;white-space:nowrap;text-align:${i < 3 ? "left" : "right"};${th ? "background:#105436;color:#fff;" : ""}">${esc(c)}</${th ? "th" : "td"}>`).join("") + "</tr>";
  const tab = (cab, linhas, vazio) => linhas.length ? `<table style="border-collapse:collapse;font-size:12.5px;margin:4px 0 14px;">${linha(cab, true)}${linhas.map((l) => linha(l)).join("")}</table>` : `<p style="color:#64748b;margin:2px 0 14px;">${esc(vazio)}</p>`;
  const un = (w) => (String(w.empreendimento || "").replace(/\s*-\s*\d{4,6}\s*$/, "") + " · " + (w.unidade || "")).trim();
  const R = d.retidos, T = R.totais;
  const soma = (l, f) => l.reduce((t, x) => t + (Number(f(x)) || 0), 0);
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;color:#1e293b;font-size:14px;">
  <h2 style="color:#105436;margin:0 0 4px;">Diagnóstico diário da Webro · ${dataBr(d.hoje)}</h2>
  <p style="margin:0 0 12px;color:#475569;">Relatório detalhado da Webro subido em ${esc(d.relEm)}${d.relPor ? " por " + esc(d.relPor) : ""} · ${d.nLinhas} linhas.</p>
  ${tab(["Indicador", "", "", "Linhas", "Valor"], [
    ["Repasse atrasado na Webro e parcela em aberto no Sienge", "", "", d.repasse.length, brl(soma(d.repasse, (x) => Number(x.w.disponivel) || Number(x.w.comissao)))],
    ["Baixa atrasada no Sienge (mais de 1 dia útil após o repasse)", "", "", d.baixa.length, brl(soma(d.baixa, (x) => Number(x.w.disponivel) || Number(x.w.comissao)))],
    ["Retido na Webro: comissão", "", "", T.comissao.n, brl(T.comissao.valor)],
    ["Retido na Webro: parcela do cliente (não é comissão)", "", "", T.parcela.n, brl(T.parcela.valor)],
    ["Retido na Webro: verificar", "", "", T.verificar.n, brl(T.verificar.valor)],
  ], "")}
  <h3 style="color:#105436;margin:8px 0 2px;">1. Repasse atrasado na Webro</h3>
  <p style="margin:0;color:#475569;font-size:12.5px;">A Webro recebeu do cliente, não repassou em 3 dias úteis e a parcela continua em aberto no Sienge (parcela já baixada não entra).</p>
  ${tab(["Cliente", "Empreendimento · unidade", "Parcela", "Pago na Webro", "Prazo do repasse", "Dias", "Valor"], d.repasse.map((x) => [x.w.pagador, un(x.w), x.w.parcela, dataBr(x.w.pagamento), dataBr(x.limite), x.dias, brl(Number(x.w.disponivel) || Number(x.w.comissao))]), "Nenhum repasse atrasado.")}
  <h3 style="color:#105436;margin:8px 0 2px;">2. Baixa atrasada no Sienge</h3>
  <p style="margin:0;color:#475569;font-size:12.5px;">A Webro já repassou e a parcela do mesmo vencimento segue em aberto no Sienge (lista de inadimplentes de ${dataBr(d.inadDia)}). Só confere parcelas já vencidas.</p>
  ${tab(["Cliente", "Empreendimento · unidade", "Título", "Vencimento", "Repasse", "Dias", "Valor"], d.baixa.map((x) => [x.w.pagador, un(x.w), x.titulo, dataBr(x.w.vencimento), dataBr(x.w.dataRepasse), x.dias, brl(Number(x.w.disponivel) || Number(x.w.comissao))]), "Nenhuma baixa atrasada encontrada.")}
  <h3 style="color:#105436;margin:8px 0 2px;">3. Valores retidos na Webro</h3>
  ${R.semCv ? `<p style="color:#b45309;">O CV não respondeu: as linhas ficaram todas em "verificar".</p>` : ""}
  <p style="margin:0;color:#475569;font-size:12.5px;"><b>Comissão</b>: o valor bate com a comissão da Moura no CV · <b>Parcela do cliente</b>: não bate, é dinheiro do cliente retido · <b>Verificar</b>: sem contrato no CV, cancelado ou ligado só pela unidade.</p>
  ${["verificar", "parcela", "comissao"].map((k) => `<p style="margin:8px 0 0;font-weight:bold;">${{ verificar: "Verificar", parcela: "Parcela do cliente", comissao: "Comissão" }[k]} (${T[k].n} · ${brl(T[k].valor)})</p>` +
    tab(["Cliente", "Empreendimento · unidade", "Parcela", "Pago na Webro", "Motivo", "Valor"], R.grupos[k].slice(0, 60).map((w) => [w.pagador, un(w), w.parcela, dataBr(w.pagamento), w.motivo || "", brl(w.valor)]), "Nenhuma.")
    + (R.grupos[k].length > 60 ? `<p style="color:#64748b;font-size:12px;">+ ${R.grupos[k].length - 60} linhas na planilha anexa.</p>` : "")).join("")}
  <p style="color:#64748b;font-size:12px;">A planilha anexa traz todas as linhas. Diagnóstico automático do Integra: só leitura, nada foi alterado no Sienge, no CV ou na Webro.</p></div>`;
  const csvL = [["Grupo", "Cliente", "Empreendimento", "Unidade", "Parcela", "Vencimento", "Pago na Webro", "Repasse", "Dias", "Motivo", "Valor"].join(";")];
  const cel = (x) => String(x == null ? "" : x).replace(/[;\n]/g, ",");
  d.repasse.forEach((x) => csvL.push(["Repasse atrasado", x.w.pagador, x.w.empreendimento, x.w.unidade, x.w.parcela, dataBr(x.w.vencimento), dataBr(x.w.pagamento), "", x.dias, "", (Number(x.w.disponivel) || Number(x.w.comissao)).toFixed(2).replace(".", ",")].map(cel).join(";")));
  d.baixa.forEach((x) => csvL.push(["Baixa atrasada no Sienge", x.w.pagador, x.w.empreendimento, x.w.unidade, x.w.parcela, dataBr(x.w.vencimento), dataBr(x.w.pagamento), dataBr(x.w.dataRepasse), x.dias, "Título " + x.titulo, (Number(x.w.disponivel) || Number(x.w.comissao)).toFixed(2).replace(".", ",")].map(cel).join(";")));
  ["comissao", "parcela", "verificar"].forEach((k) => R.grupos[k].forEach((w) => csvL.push(["Retido: " + { comissao: "comissão", parcela: "parcela do cliente", verificar: "verificar" }[k], w.pagador, w.empreendimento, w.unidade, w.parcela, dataBr(w.vencimento), dataBr(w.pagamento), "", "", w.motivo || "", Number(w.valor).toFixed(2).replace(".", ",")].map(cel).join(";"))));
  return { html, csv: "\ufeff" + csvL.join("\n") };
}

async function rodar(o) {
  o = o || {};
  const { supabaseAdmin } = require("../../lib/supabase-admin");
  const D = o.db || supabaseAdmin();
  const hoje = o.hoje || cal.todayIsoSP(new Date());
  const cfg = await lerCfg(D, CFG);
  const para = ((cfg && cfg.para) || []).filter((x) => /@/.test(String(x)));
  if (!para.length) return { pulado: "sem destinatário" };
  const rel = await lerRelatorio(D);
  const ultimo = await lerCfg(D, ULT);
  if (!core.deveEnviar(rel, ultimo, hoje, o.forcar)) return { pulado: "relatório de hoje ainda não subiu ou já foi diagnosticado", quando: rel && rel.quando };
  const linhas = Array.isArray(rel.linhas) ? rel.linhas : [];
  const inad = await lerInadimplentes(D);
  let retidos;
  try { retidos = core.classificarRetidos(await lerSituacao(o)); } catch (e) { console.warn("[webro-diagnostico] CV", e && e.message); retidos = core.retidosSemCv(linhas); }
  const d = { hoje, relEm: rel.quando ? new Date(rel.quando).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "", relPor: rel.por || "", nLinhas: linhas.length,
    repasse: core.repasseAtrasado(linhas, hoje, 3, inad.lista && inad.lista.length ? inad.lista : null), baixa: core.baixaAtrasada(linhas, inad.lista, hoje, { prazo: 1 }), inadDia: inad.dia, retidos };
  const { html, csv } = montar(d);
  const T = retidos.totais;
  const assunto = "Webro " + hoje.split("-").reverse().join("/") + ": " + (d.repasse.length + d.baixa.length) + " baixas fora do prazo e " + brl(T.comissao.valor + T.parcela.valor + T.verificar.valor) + " retidos";
  const { sendMail } = require("../../lib/graph-mail");
  await (o.sendMail || sendMail)({ to: o.simular ? para[0] : para.join(","), subject: (o.simular ? "[teste] " : "") + assunto, html,
    attachments: [{ name: "webro-diagnostico-" + hoje + ".csv", contentType: "text/csv", contentBytes: Buffer.from(csv, "utf8").toString("base64") }] });
  const resumo = { repasse: d.repasse.length, baixa: d.baixa.length, comissao: T.comissao, parcela: T.parcela, verificar: T.verificar, semCv: !!retidos.semCv };
  if (!o.simular) await gravarCfg(D, ULT, { quando: rel.quando, dia: hoje, enviadoEm: new Date().toISOString(), resumo });
  return Object.assign({ enviado: true }, resumo);
}

async function handler(req, res) {
  if (!base.cronAutorizado(req)) return res.status(401).json({ error: "Rotina não autorizada." });
  try {
    const u = new URL(req.url, "http://localhost");
    const hoje = cal.todayIsoSP(new Date());
    const forcar = u.searchParams.get("forcar") === "1", simular = u.searchParams.get("simular") === "1";
    if (!forcar && !cal.isBusinessDaySP(new Date())) return res.status(200).json({ pulado: "não é dia útil" });
    // 30/12/2026 (Israel): relatório da Webro não subiu até as 9h → aviso no chat Cobrança (uma vez por dia).
    let aviso = null;
    if (!simular) { try { aviso = await require("./sprint-teams").avisoSemWebro(); } catch (e) { console.warn("[webro-diagnostico] aviso Teams", e && e.message); } }
    if (aviso && aviso.avisado) console.log("[webro-diagnostico] aviso do Sprint postado no Teams");
    const r = await rodar({ hoje, forcar, simular });
    if (r.enviado) console.log("[webro-diagnostico]", JSON.stringify(r));
    return res.status(200).json(r);
  } catch (e) {
    console.error("[webro-diagnostico]", e);
    return res.status(500).json({ error: String((e && e.message) || e) });
  }
}

module.exports = handler;
module.exports._t = { rodar, montar };
