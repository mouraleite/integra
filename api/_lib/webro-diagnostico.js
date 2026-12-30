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

/* 30/12/2026 (Israel: "esse e-mail da webro não está legal e o excel tbm ta muito simples"): e-mail em cartões, com
   "o que fazer hoje" e tabelas por atraso; planilha .xlsx com abas por grupo, resumo por empreendimento e totais. */
const AC = {
  repasse: "Cobrar o repasse na Webro e baixar a parcela no Sienge assim que o valor entrar.",
  baixa: "Dar a baixa da parcela no Sienge: a Webro já repassou.",
  comissao: "Comissão da Moura parada na Webro: pedir o repasse.",
  parcela: "Dinheiro do cliente retido na Webro: pedir o repasse e conferir a baixa no Sienge.",
  verificar: "Conferir no CV o contrato e a unidade antes de cobrar o repasse.",
};
const NOME = { repasse: "Repasse atrasado na Webro", baixa: "Baixa atrasada no Sienge", comissao: "Retido na Webro: comissão", parcela: "Retido na Webro: parcela do cliente", verificar: "Retido na Webro: verificar" };
const empNome = (w) => String(w.empreendimento || "").replace(/\s*-\s*\d{4,6}\s*$/, "").trim() || "Sem empreendimento";
const valorW = (x) => Number(x.w.disponivel) || Number(x.w.comissao) || Number(x.w.valor) || 0;
const diasDe = (iso, hoje) => { const a = Date.parse(String(iso || "").slice(0, 10)), b = Date.parse(hoje); return isFinite(a) && isFinite(b) ? Math.max(0, Math.round((b - a) / 864e5)) : ""; };

function grupos(d) {
  const R = d.retidos;
  const ret = (k) => R.grupos[k].map((w) => ({ w, dias: diasDe(w.pagamento, d.hoje), valor: Number(w.valor) || 0 })).sort((a, b) => (b.dias || 0) - (a.dias || 0));
  return {
    repasse: d.repasse.map((x) => Object.assign({ valor: valorW(x) }, x)),
    baixa: d.baixa.map((x) => Object.assign({ valor: valorW(x) }, x)),
    comissao: ret("comissao"), parcela: ret("parcela"), verificar: ret("verificar"),
  };
}

function porEmpreendimento(G) {
  const m = new Map();
  Object.keys(G).forEach((k) => G[k].forEach((x) => {
    const e = empNome(x.w);
    if (!m.has(e)) m.set(e, { emp: e, repasse: 0, baixa: 0, retido: 0, nRepasse: 0, nBaixa: 0, nRetido: 0 });
    const o = m.get(e), g = k === "repasse" || k === "baixa" ? k : "retido";
    o[g] += x.valor; o["n" + g[0].toUpperCase() + g.slice(1)]++;
  }));
  return [...m.values()].map((o) => Object.assign(o, { total: o.repasse + o.baixa + o.retido })).sort((a, b) => b.total - a.total);
}

function montarHtml(d, G, E) {
  const soma = (l) => l.reduce((t, x) => t + x.valor, 0);
  const verde = "#105436", laranja = "#f37021", cinza = "#64748b";
  const chip = (n) => { const v = Number(n) || 0; const c = v > 15 ? ["#fdecea", "#b42318"] : v > 5 ? ["#fff4ea", "#9a3412"] : ["#eef6f1", verde]; return `<span style="display:inline-block;padding:1px 8px;border-radius:999px;background:${c[0]};color:${c[1]};font-weight:700;font-size:12px;">${v} d</span>`; };
  const card = (rot, n, v, cor, sub) => `<td style="padding:6px;width:25%;vertical-align:top;"><div style="border:1px solid #e2e8f0;border-top:4px solid ${cor};border-radius:10px;padding:10px 12px;background:#fff;">
    <div style="font-size:11px;text-transform:uppercase;letter-spacing:.4px;color:${cinza};font-weight:700;">${esc(rot)}</div>
    <div style="font-size:20px;font-weight:800;color:#0f172a;margin-top:2px;white-space:nowrap;">${brl(v)}</div>
    <div style="font-size:12px;color:${cinza};">${n} ${n === 1 ? "linha" : "linhas"}${sub ? " · " + esc(sub) : ""}</div></div></td>`;
  const th = (t, dir) => `<th style="background:${verde};color:#fff;padding:7px 9px;font-size:12px;text-align:${dir || "left"};white-space:nowrap;">${esc(t)}</th>`;
  const td = (t, dir, html) => `<td style="padding:6px 9px;border-bottom:1px solid #edf0f3;font-size:12.5px;text-align:${dir || "left"};white-space:nowrap;">${html ? t : esc(t)}</td>`;
  const tabela = (cab, linhas, total) => `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;margin:6px 0 4px;">
    <tr>${cab.map((c) => th(c[0], c[1])).join("")}</tr>${linhas.join("")}${total || ""}</table>`;
  const LIM = 15;
  const mais = (l) => l.length > LIM ? `<p style="margin:2px 0 0;color:${cinza};font-size:12px;">Mostrando os ${LIM} mais antigos. As outras ${l.length - LIM} estão na planilha anexa.</p>` : "";
  const totalLinha = (cols, v) => `<tr><td colspan="${cols}" style="padding:7px 9px;font-weight:800;font-size:12.5px;background:#e6f2ec;">Total</td><td style="padding:7px 9px;font-weight:800;font-size:12.5px;background:#e6f2ec;text-align:right;white-space:nowrap;">${brl(v)}</td></tr>`;
  const secao = (k, num, explica, cab, linha) => {
    const l = G[k];
    return `<tr><td style="padding:18px 0 0;">
      <div style="font-size:16px;font-weight:800;color:${verde};">${num}. ${esc(NOME[k])} <span style="font-weight:600;color:${cinza};font-size:13px;">· ${l.length} ${l.length === 1 ? "linha" : "linhas"} · ${brl(soma(l))}</span></div>
      <div style="font-size:12.5px;color:#475569;margin:2px 0 2px;">${explica}</div>
      <div style="font-size:12.5px;color:#9a3412;margin:0 0 4px;"><b>O que fazer:</b> ${esc(AC[k])}</div>
      ${l.length ? tabela(cab, l.slice(0, LIM).map(linha), totalLinha(cab.length - 1, soma(l))) + mais(l) : `<div style="padding:10px 12px;border:1px dashed #cbd5e1;border-radius:8px;color:${cinza};font-size:12.5px;">Nada nesse grupo hoje.</div>`}
    </td></tr>`;
  };
  const un = (w) => (empNome(w) + " · " + (w.unidade || "")).trim();
  const fazer = [];
  if (G.baixa.length) fazer.push(`<b>${G.baixa.length}</b> ${G.baixa.length === 1 ? "parcela para baixar" : "parcelas para baixar"} no Sienge (${brl(soma(G.baixa))}): a Webro já repassou.`);
  if (G.repasse.length) fazer.push(`<b>${G.repasse.length}</b> ${G.repasse.length === 1 ? "repasse para cobrar" : "repasses para cobrar"} na Webro (${brl(soma(G.repasse))}), o mais antigo com ${G.repasse[0].dias} dias.`);
  if (G.parcela.length) fazer.push(`<b>${G.parcela.length}</b> ${G.parcela.length === 1 ? "parcela de cliente retida" : "parcelas de cliente retidas"} na Webro (${brl(soma(G.parcela))}).`);
  if (G.comissao.length) fazer.push(`<b>${G.comissao.length}</b> ${G.comissao.length === 1 ? "comissão parada" : "comissões paradas"} na Webro (${brl(soma(G.comissao))}).`);
  if (G.verificar.length) fazer.push(`<b>${G.verificar.length}</b> ${G.verificar.length === 1 ? "linha para conferir" : "linhas para conferir"} no CV antes de cobrar (${brl(soma(G.verificar))}).`);
  const top = E.slice(0, 8);
  return `<div style="background:#f3f6f4;padding:18px 0;font-family:Segoe UI,Arial,sans-serif;color:#1e293b;">
  <table cellpadding="0" cellspacing="0" align="center" style="width:100%;max-width:880px;margin:0 auto;border-collapse:collapse;">
  <tr><td style="background:${verde};border-radius:12px 12px 0 0;padding:16px 20px;color:#fff;">
    <div style="font-size:12px;opacity:.85;text-transform:uppercase;letter-spacing:.5px;">Integra · Diagnóstico diário</div>
    <div style="font-size:22px;font-weight:800;margin-top:2px;">Webro · ${dataBr(d.hoje)}</div>
    <div style="font-size:12.5px;opacity:.9;margin-top:4px;">Relatório detalhado subido em ${esc(d.relEm)}${d.relPor ? " por " + esc(d.relPor) : ""} · ${d.nLinhas} linhas lidas · inadimplentes do Sienge de ${dataBr(d.inadDia) || "—"}</div>
  </td></tr>
  <tr><td style="background:#fff;padding:12px 14px 18px;border-radius:0 0 12px 12px;">
    <table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;"><tr>
      ${card("Baixa atrasada no Sienge", G.baixa.length, soma(G.baixa), "#b42318", "já repassado")}
      ${card("Repasse atrasado na Webro", G.repasse.length, soma(G.repasse), laranja, "mais de 3 dias úteis")}
      ${card("Retido: comissão", G.comissao.length, soma(G.comissao), verde)}
      ${card("Retido: cliente e verificar", G.parcela.length + G.verificar.length, soma(G.parcela) + soma(G.verificar), "#1b8253")}
    </tr></table>
    ${d.retidos.semCv ? `<div style="margin:8px 6px 0;padding:8px 12px;border-radius:8px;background:#fff4ea;color:#9a3412;font-size:12.5px;">O CV não respondeu hoje: todos os retidos ficaram em "verificar".</div>` : ""}
    <div style="margin:12px 6px 0;padding:12px 14px;border-radius:10px;background:#f3f8f5;border:1px solid #bfdccb;">
      <div style="font-weight:800;color:${verde};margin-bottom:4px;">O que fazer hoje</div>
      ${fazer.length ? `<ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.6;">${fazer.map((f) => `<li>${f}</li>`).join("")}</ul>` : `<div style="font-size:13px;">Nada pendente: repasses e baixas em dia.</div>`}
    </div>
    <div style="padding:0 6px;"><table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;">
    ${top.length ? `<tr><td style="padding:18px 0 0;"><div style="font-size:16px;font-weight:800;color:${verde};">Onde está o valor</div>
      <div style="font-size:12.5px;color:#475569;margin:2px 0 4px;">Empreendimentos com mais valor pendente na Webro, somando os três grupos.</div>
      ${tabela([["Empreendimento"], ["Baixa atrasada", "right"], ["Repasse atrasado", "right"], ["Retido", "right"], ["Total", "right"]],
        top.map((o) => `<tr>${td(o.emp)}${td(o.baixa ? brl(o.baixa) : "—", "right")}${td(o.repasse ? brl(o.repasse) : "—", "right")}${td(o.retido ? brl(o.retido) : "—", "right")}${td("<b>" + brl(o.total) + "</b>", "right", true)}</tr>`))}
      ${E.length > top.length ? `<p style="margin:2px 0 0;color:${cinza};font-size:12px;">Todos os ${E.length} empreendimentos na aba "Por empreendimento" da planilha.</p>` : ""}</td></tr>` : ""}
    ${secao("baixa", 1, "A Webro já repassou e a parcela do mesmo vencimento segue em aberto no Sienge mais de 1 dia útil depois. Só confere parcelas já vencidas.",
      [["Cliente"], ["Empreendimento · unidade"], ["Título"], ["Vencimento", "center"], ["Repasse", "center"], ["Atraso", "center"], ["Valor", "right"]],
      (x) => `<tr>${td(x.w.pagador)}${td(un(x.w))}${td(x.titulo)}${td(dataBr(x.w.vencimento), "center")}${td(dataBr(x.w.dataRepasse), "center")}${td(chip(x.dias), "center", true)}${td(brl(x.valor), "right")}</tr>`)}
    ${secao("repasse", 2, "A Webro recebeu do cliente, não repassou em 3 dias úteis e a parcela continua em aberto no Sienge.",
      [["Cliente"], ["Empreendimento · unidade"], ["Parcela"], ["Pago na Webro", "center"], ["Prazo do repasse", "center"], ["Atraso", "center"], ["Valor", "right"]],
      (x) => `<tr>${td(x.w.pagador)}${td(un(x.w))}${td(x.w.parcela)}${td(dataBr(x.w.pagamento), "center")}${td(dataBr(x.limite), "center")}${td(chip(x.dias), "center", true)}${td(brl(x.valor), "right")}</tr>`)}
    ${["parcela", "comissao", "verificar"].map((k, i) => secao(k, 3 + i, { parcela: "Valor disponível na Webro que não bate com a comissão da Moura no CV: é parcela do cliente.", comissao: "Valor disponível na Webro que bate com a comissão da Moura no CV.", verificar: "Sem contrato no CV, contrato cancelado ou ligado só pela unidade." }[k],
      [["Cliente"], ["Empreendimento · unidade"], ["Parcela"], ["Pago na Webro", "center"], ["Parado há", "center"], ...(k === "verificar" ? [["Motivo"]] : []), ["Valor", "right"]],
      (x) => `<tr>${td(x.w.pagador)}${td(un(x.w))}${td(x.w.parcela)}${td(dataBr(x.w.pagamento), "center")}${td(chip(x.dias), "center", true)}${k === "verificar" ? td(x.w.motivo || "") : ""}${td(brl(x.valor), "right")}</tr>`)).join("")}
    </table></div>
    <p style="margin:18px 6px 0;color:${cinza};font-size:11.5px;">A planilha anexa traz todas as linhas, uma aba por grupo, com filtro. Diagnóstico automático do Integra: só leitura, nada foi alterado no Sienge, no CV ou na Webro.</p>
  </td></tr></table></div>`;
}

function montarXlsx(d, G, E) {
  const { xlsx } = require("../../lib/xlsx-simples");
  const soma = (l) => l.reduce((t, x) => t + x.valor, 0);
  const sub = "Relatório da Webro de " + d.relEm + " · " + d.nLinhas + " linhas · inadimplentes do Sienge de " + (dataBr(d.inadDia) || "—");
  const tot = (n, v, pos) => { const a = new Array(n).fill(""); a[0] = "Total"; a[pos] = v; return { _total: true, v: a }; };
  const resumo = {
    nome: "Resumo", titulo: "Diagnóstico da Webro · " + dataBr(d.hoje), subtitulo: sub,
    kpis: [
      { rot: "Baixa atrasada no Sienge", valor: soma(G.baixa), tipo: "brl", ruim: G.baixa.length > 0, sub: G.baixa.length + " linhas" },
      { rot: "Repasse atrasado na Webro", valor: soma(G.repasse), tipo: "brl", ruim: G.repasse.length > 0, sub: G.repasse.length + " linhas" },
      { rot: "Retido na Webro", valor: soma(G.comissao) + soma(G.parcela) + soma(G.verificar), tipo: "brl", sub: (G.comissao.length + G.parcela.length + G.verificar.length) + " linhas" },
    ],
    colunas: [{ tit: "Grupo", larg: 34 }, { tit: "Linhas", larg: 10, tipo: "num" }, { tit: "Valor", larg: 16, tipo: "brl" }, { tit: "Mais antigo (dias)", larg: 14, tipo: "num" }, { tit: "O que fazer", larg: 70 }],
    linhas: ["baixa", "repasse", "parcela", "comissao", "verificar"].map((k) => [NOME[k], G[k].length, soma(G[k]), G[k].length ? Math.max(...G[k].map((x) => Number(x.dias) || 0)) : "", AC[k]])
      .concat([tot(5, Object.keys(G).reduce((t, k) => t + soma(G[k]), 0), 2)]),
  };
  resumo.linhas[resumo.linhas.length - 1].v[1] = Object.keys(G).reduce((t, k) => t + G[k].length, 0);
  const emp = {
    nome: "Por empreendimento", titulo: "Valor pendente por empreendimento", subtitulo: "Soma de baixa atrasada, repasse atrasado e retidos na Webro.",
    colunas: [{ tit: "Empreendimento", larg: 34 }, { tit: "Baixa atrasada", larg: 15, tipo: "brl" }, { tit: "Linhas", larg: 8, tipo: "num" }, { tit: "Repasse atrasado", larg: 15, tipo: "brl" }, { tit: "Linhas", larg: 8, tipo: "num" }, { tit: "Retido", larg: 15, tipo: "brl" }, { tit: "Linhas", larg: 8, tipo: "num" }, { tit: "Total", larg: 16, tipo: "brl" }],
    linhas: E.map((o) => [o.emp, o.baixa, o.nBaixa, o.repasse, o.nRepasse, o.retido, o.nRetido, o.total])
      .concat(E.length ? [{ _total: true, v: ["Total", E.reduce((t, o) => t + o.baixa, 0), E.reduce((t, o) => t + o.nBaixa, 0), E.reduce((t, o) => t + o.repasse, 0), E.reduce((t, o) => t + o.nRepasse, 0), E.reduce((t, o) => t + o.retido, 0), E.reduce((t, o) => t + o.nRetido, 0), E.reduce((t, o) => t + o.total, 0)] }] : []),
  };
  const C = { cli: { tit: "Cliente", larg: 34 }, emp: { tit: "Empreendimento", larg: 28 }, un: { tit: "Unidade", larg: 12 }, parc: { tit: "Parcela", larg: 10 }, valor: { tit: "Valor", larg: 15, tipo: "brl" } };
  const aba = (k, nome, cols, linha) => ({ nome, titulo: NOME[k], subtitulo: "O que fazer: " + AC[k], colunas: cols, linhas: G[k].map(linha).concat(G[k].length ? [tot(cols.length, soma(G[k]), cols.length - 1)] : []) });
  const abas = [resumo, emp,
    aba("baixa", "Baixa atrasada", [C.cli, C.emp, C.un, { tit: "Título Sienge", larg: 12 }, C.parc, { tit: "Vencimento", larg: 12, tipo: "data" }, { tit: "Repasse Webro", larg: 13, tipo: "data" }, { tit: "Prazo da baixa", larg: 13, tipo: "data" }, { tit: "Dias", larg: 7, tipo: "num" }, C.valor],
      (x) => [x.w.pagador, empNome(x.w), x.w.unidade, x.titulo, x.w.parcela, String(x.w.vencimento || "").slice(0, 10), String(x.w.dataRepasse || "").slice(0, 10), x.limite, x.dias, x.valor]),
    aba("repasse", "Repasse atrasado", [C.cli, C.emp, C.un, { tit: "Título Sienge", larg: 12 }, C.parc, { tit: "Vencimento", larg: 12, tipo: "data" }, { tit: "Pago na Webro", larg: 13, tipo: "data" }, { tit: "Prazo do repasse", larg: 14, tipo: "data" }, { tit: "Dias", larg: 7, tipo: "num" }, C.valor],
      (x) => [x.w.pagador, empNome(x.w), x.w.unidade, x.titulo, x.w.parcela, String(x.w.vencimento || "").slice(0, 10), String(x.w.pagamento || "").slice(0, 10), x.limite, x.dias, x.valor]),
  ].concat(["parcela", "comissao", "verificar"].map((k) => aba(k, { parcela: "Retido - cliente", comissao: "Retido - comissão", verificar: "Retido - verificar" }[k],
    [C.cli, C.emp, C.un, { tit: "Contrato CV", larg: 12 }, C.parc, { tit: "Vencimento", larg: 12, tipo: "data" }, { tit: "Pago na Webro", larg: 13, tipo: "data" }, { tit: "Parado (dias)", larg: 11, tipo: "num" }, { tit: "Motivo", larg: 40 }, C.valor],
    (x) => [x.w.pagador, empNome(x.w), x.w.unidade, x.w.contrato || "", x.w.parcela, String(x.w.vencimento || "").slice(0, 10), String(x.w.pagamento || "").slice(0, 10), x.dias, x.w.motivo || "", x.valor])));
  return xlsx(abas);
}

function montar(d) {
  const G = grupos(d), E = porEmpreendimento(G);
  return { html: montarHtml(d, G, E), xlsx: montarXlsx(d, G, E), G };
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
  const { html, xlsx } = montar(d);
  const T = retidos.totais;
  const assunto = "Webro " + hoje.split("-").reverse().join("/") + ": " + d.baixa.length + " baixas atrasadas no Sienge, " + d.repasse.length + " repasses atrasados e " + brl(T.comissao.valor + T.parcela.valor + T.verificar.valor) + " retidos";
  const { sendMail } = require("../../lib/graph-mail");
  await (o.sendMail || sendMail)({ to: o.simular ? para[0] : para.join(","), subject: (o.simular ? "[teste] " : "") + assunto, html,
    attachments: [{ name: "webro-diagnostico-" + hoje + ".xlsx", contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", contentBytes: Buffer.from(xlsx).toString("base64") }] });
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
