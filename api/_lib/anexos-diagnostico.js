/* 29/12/2026 (pedido do Israel): diagnóstico de quanto tempo os anexos ficam parados até subir no Sienge.
   Pedido em configuracoes "avisos/anexos_diag_pedido" { email }. Roda pela rotina dos avisos (aviso-pdf-rotina, 10 min):
   lê os contratos de venda de cada empreendimento no Sienge (retoma na rodada seguinte), cruza com anexos_mapa
   (envios do Assistente de Anexos, por contrato) e manda o e-mail com o resumo e um CSV dos contratos sem anexo.
   Só leitura no Sienge (GET). Não grava nada fora de configuracoes. */
const SIENGE = "https://api.sienge.com.br/mouraleite/public/api/v1";
const CHAVE = "avisos/anexos_diag_pedido";
const INICIO_ASSISTENTE = "2026-09-01";

const dia = (s) => String(s || "").slice(0, 10);
const dias = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const dataBr = (iso) => { const m = dia(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; };
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function faixa(d) {
  if (d <= 7) return "até 7 dias";
  if (d <= 30) return "8 a 30 dias";
  if (d <= 90) return "31 a 90 dias";
  if (d <= 180) return "91 a 180 dias";
  return "mais de 180 dias";
}
const FAIXAS = ["até 7 dias", "8 a 30 dias", "31 a 90 dias", "91 a 180 dias", "mais de 180 dias"];

function quantil(arr, q) {
  if (!arr.length) return null;
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1) + 0.5))];
}

/** contratos: [{ cc, ccNome, id, numero, unidade, data }]; envios: [{ contract_id, sent_at }]. */
function calcular(contratos, envios, hoje) {
  const primeiro = {};
  (envios || []).forEach((e) => {
    const k = String(e.contract_id || "").trim();
    if (!k || !e.sent_at) return;
    if (!primeiro[k] || e.sent_at < primeiro[k]) primeiro[k] = e.sent_at;
  });
  const enviados = [], pendentes = [];
  (contratos || []).forEach((c) => {
    if (!c.data) return;
    const s = primeiro[String(c.id)];
    if (s) enviados.push(Object.assign({}, c, { enviadoEm: dia(s), demora: Math.max(0, dias(c.data, dia(s))) }));
    else pendentes.push(Object.assign({}, c, { parado: Math.max(0, dias(c.data, hoje)) }));
  });
  const recentes = (l) => l.filter((c) => c.data >= INICIO_ASSISTENTE);
  const resumoDemora = (l) => ({ n: l.length, mediana: quantil(l.map((c) => c.demora), 0.5), p90: quantil(l.map((c) => c.demora), 0.9) });
  const porFaixa = (l) => FAIXAS.map((f) => [f, l.filter((c) => faixa(c.parado) === f).length]);
  const porEmp = {};
  pendentes.concat(enviados).forEach((c) => {
    const e = porEmp[c.cc] = porEmp[c.cc] || { cc: c.cc, nome: c.ccNome, recentes: 0, pendRec: 0, enviadosRec: 0, maisAntigo: null, demoras: [] };
    if (c.data < INICIO_ASSISTENTE) return;
    e.recentes++;
    if (c.enviadoEm) { e.enviadosRec++; e.demoras.push(c.demora); }
    else { e.pendRec++; if (e.maisAntigo == null || c.parado > e.maisAntigo) e.maisAntigo = c.parado; }
  });
  const emps = Object.values(porEmp).filter((e) => e.recentes).map((e) => Object.assign(e, { mediana: quantil(e.demoras, 0.5) }))
    .sort((a, b) => b.pendRec - a.pendRec || (b.maisAntigo || 0) - (a.maisAntigo || 0));
  return {
    total: contratos.length, enviados: enviados.length, pendentes: pendentes.length,
    demora: resumoDemora(enviados), demoraRecentes: resumoDemora(recentes(enviados)),
    pendRecentes: recentes(pendentes).length, faixasRecentes: porFaixa(recentes(pendentes)), faixasTodos: porFaixa(pendentes),
    emps, listaPendentes: pendentes.sort((a, b) => b.parado - a.parado),
  };
}

function montarEmail(r, hoje) {
  const linha = (cols, th) => "<tr>" + cols.map((c, i) => `<${th ? "th" : "td"} style="border:1px solid #e2e8f0;padding:6px 10px;white-space:nowrap;text-align:${i ? "right" : "left"};${th ? "background:#105436;color:#fff;" : ""}">${esc(c)}</${th ? "th" : "td"}>`).join("") + "</tr>";
  const tab = (cab, linhas) => `<table style="border-collapse:collapse;font-size:13px;margin:6px 0 16px;">${linha(cab, true)}${linhas.map((l) => linha(l)).join("")}</table>`;
  const d = (n) => (n == null ? "—" : n + " dia" + (n === 1 ? "" : "s"));
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;color:#1e293b;font-size:14px;">
    <h2 style="color:#105436;margin:0 0 6px;">Diagnóstico dos anexos no Sienge</h2>
    <p style="margin:0 0 14px;color:#475569;">Contratos de venda ativos no Sienge × envios do Assistente de Anexos, em ${dataBr(hoje)}. Tempo contado da data do contrato até o primeiro anexo enviado ao Sienge para aquele contrato.</p>
    <h3 style="color:#105436;margin:10px 0 4px;">Vendas desde ${dataBr(INICIO_ASSISTENTE)} (início do assistente)</h3>
    ${tab(["Indicador", "Valor"], [
      ["Contratos com anexo enviado", r.demoraRecentes.n],
      ["Tempo até subir (mediana)", d(r.demoraRecentes.mediana)],
      ["Tempo até subir (90% dos casos em até)", d(r.demoraRecentes.p90)],
      ["Contratos ainda sem anexo", r.pendRecentes],
    ])}
    <p style="margin:0;">Há quanto tempo os sem anexo estão parados:</p>
    ${tab(["Parado há", "Contratos"], r.faixasRecentes)}
    <h3 style="color:#105436;margin:10px 0 4px;">Por empreendimento (vendas desde ${dataBr(INICIO_ASSISTENTE)})</h3>
    ${tab(["Empreendimento", "Vendas", "Enviados", "Sem anexo", "Mais antigo parado", "Mediana até subir"],
      r.emps.map((e) => [(e.cc + " - " + (e.nome || "")).trim(), e.recentes, e.enviadosRec, e.pendRec, d(e.maisAntigo), d(e.mediana)]))}
    <h3 style="color:#105436;margin:10px 0 4px;">Carteira inteira (todos os contratos ativos)</h3>
    ${tab(["Indicador", "Valor"], [
      ["Contratos ativos", r.total],
      ["Com anexo enviado pelo assistente", r.enviados],
      ["Sem anexo enviado pelo assistente", r.pendentes],
    ])}
    ${tab(["Sem anexo, por idade do contrato", "Contratos"], r.faixasTodos)}
    <p style="color:#64748b;font-size:12px;">Contratos anteriores a ${dataBr(INICIO_ASSISTENTE)} podem ter anexos enviados direto no Sienge, fora do assistente: por isso aparecem à parte. A lista completa dos contratos sem anexo vai no CSV.</p>
  </div>`;
  const csv = "\ufeff" + [["Empreendimento", "Nome", "Unidade", "Contrato", "Data do contrato", "Dias parado"].join(";")]
    .concat(r.listaPendentes.map((c) => [c.cc, c.ccNome, c.unidade, c.numero || c.id, dataBr(c.data), c.parado].map((x) => String(x == null ? "" : x).replace(/;/g, ",")).join(";"))).join("\n");
  return { html, csv };
}

/* 30/12/2026 (Israel): contrato pode ter subido à mão nos anexos da unidade, fora do assistente.
   Vale descrição com CONTRATO (não distrato, cessão nem aditamento) e data na descrição (AAAA.MM.DD) a partir de 15 dias antes do contrato. */
function contratoManual(anexos, dataContrato) {
  const min = dataContrato ? new Date(Date.parse(dataContrato) - 15 * 864e5).toISOString().slice(0, 10) : "";
  for (const a of anexos || []) {
    const d = String((a && (a.description || a.descricao || a.name)) || "").toUpperCase();
    if (!/\bCONTRATO\b/.test(d) || /DISTRATO|CESS[AÃ]O|ADITAMENTO|ADITIVO/.test(d)) continue;
    const m = d.match(/(\d{4})[.\-/](\d{2})[.\-/](\d{2})/);
    const dt = m ? m[1] + "-" + m[2] + "-" + m[3] : "";
    if (!dt || !min || dt >= min) return dt || "sem data";
  }
  return null;
}
/** Documentos do cliente enviados à mão no cadastro do Sienge, datados a partir de 15 dias antes do contrato. */
function docsCliente(anexos, dataContrato) {
  const min = dataContrato ? new Date(Date.parse(dataContrato) - 15 * 864e5).toISOString().slice(0, 10) : "";
  return (anexos || []).filter((a) => {
    const m = String((a && (a.description || a.descricao || a.name)) || "").match(/(\d{4})[.\-/](\d{2})[.\-/](\d{2})/);
    return m && (!min || m[1] + "-" + m[2] + "-" + m[3] >= min);
  }).length;
}

function lista(x) { const r = (x && (x.results || x.data || x.attachments)) || (Array.isArray(x) ? x : []); return Array.isArray(r) ? r.slice() : []; }

async function siengeGet(caminho, f, prazoMs) {
  const auth = "Basic " + Buffer.from((process.env.SIENGE_API_USER || "") + ":" + (process.env.SIENGE_API_PASSWORD || "")).toString("base64");
  const r = await (f || fetch)(SIENGE + caminho, { headers: { Authorization: auth, Accept: "application/json" }, signal: AbortSignal.timeout(prazoMs) });
  const t = await r.text();
  if (!r.ok) throw Object.assign(new Error("Sienge " + r.status), { status: r.status });
  return t ? JSON.parse(t) : {};
}

async function preparar(o) {
  o = o || {};
  const { supabaseAdmin } = require("../../lib/supabase-admin");
  const D = o.db || supabaseAdmin();
  const ler = async () => { const r = await D.from("configuracoes").select("valor").eq("chave", CHAVE).maybeSingle(); if (r.error) throw new Error(r.error.message); return (r.data && r.data.valor) || null; };
  const gravar = async (v) => { const r = await D.from("configuracoes").upsert({ chave: CHAVE, valor: v, atualizado_em: new Date().toISOString(), atualizado_por: "anexos-diagnostico" }, { onConflict: "chave" }); if (r.error) throw new Error(r.error.message); };
  const pedido = await ler();
  if (!pedido || pedido.feitoEm || (!pedido.email && !pedido.guardar)) return null;
  const hoje = require("../../lib/br-calendar").todayIsoSP(new Date());
  const est = Object.assign({ contratos: [] }, pedido.estado || {});
  if (!Array.isArray(est.fila)) {
    const r = await D.from("estoque_comercial").select("enterprise_id").eq("commercial_stock", "V").not("contract_id", "is", null).limit(20000);
    if (r.error) throw new Error(r.error.message);
    est.fila = [...new Set((r.data || []).map((x) => String(x.enterprise_id)))].sort().map((cc) => [cc, 0]);
  }
  const inicio = Date.now(), limite = o.tempoMs != null ? o.tempoMs : 30000;
  const salvar = () => gravar(Object.assign({}, pedido, { estado: est }));
  while (est.fila.length) {
    const resta = limite - (Date.now() - inicio);
    if (resta < 5000) break;
    const [cc, offset] = est.fila[0];
    const data = await siengeGet("/sales-contracts?limit=200&offset=" + offset + "&enterpriseId=" + encodeURIComponent(cc), o.fetch, Math.min(resta - 2000, 25000));
    const res = (data && data.results) || [];
    res.forEach((c) => {
      if (c.cancellationDate || /cancel/i.test(String(c.situation || ""))) return;
      const un = (c.salesContractUnits || c.units || [])[0] || {};
      est.contratos.push({ cc, ccNome: String(c.enterpriseName || ""), id: String(c.id), numero: String(c.number || c.contractNumber || ""),
        unidade: String(un.name || un.unitName || ""), unitId: String(un.id || un.unitId || ""), customerId: String(((c.salesContractCustomers || c.customers || []).find((x) => x && x.main) || (c.salesContractCustomers || c.customers || [])[0] || {}).id || ""), data: dia(c.contractDate || c.issueDate) });
    });
    if (res.length < 200) est.fila.shift(); else est.fila[0] = [cc, offset + res.length];
    await salvar();
  }
  if (est.fila.length) return { faltam: est.fila.length, contratos: est.contratos.length };
  const env = [];
  for (let de = 0; ; de += 1000) {
    const r = await D.from("anexos_mapa").select("contract_id, sent_at, tag").range(de, de + 999);
    if (r.error) throw new Error(r.error.message);
    env.push(...(r.data || []));
    if (!r.data || r.data.length < 1000) break;
  }
  if (pedido.guardar) {
    // Pendentes recentes: confere os anexos da unidade no Sienge (GET), retomando na rodada seguinte.
    const comEnvio = new Set(env.map((e) => String(e.contract_id || "")));
    est.manual = est.manual || {};
    if (!Array.isArray(est.filaUn)) {
      const recentes = est.contratos.filter((c) => c.data >= INICIO_ASSISTENTE && !comEnvio.has(String(c.id)));
      est.filaUn = recentes.filter((c) => c.unitId).map((c) => c.id);
      // 30/12/2026: contadores para entender a conferência (só números, sem dados de cliente).
      est.diag = { recentes: recentes.length, semUnitId: recentes.length - est.filaUn.length, fila: est.filaUn.length, unOk: 0, unAnexos: 0, cliOk: 0, cliAnexos: 0, erros: {} };
    }
    const dg = est.diag || (est.diag = { erros: {} });
    const porId = {}; est.contratos.forEach((c) => { porId[c.id] = c; });
    while (est.filaUn.length) {
      const resta = limite - (Date.now() - inicio);
      if (resta < 4000) break;
      const c = porId[est.filaUn[0]];
      try {
        // 30/12/2026: sem ?limit/offset (com eles o Sienge responde 405), igual ao Assistente de Anexos.
        // 30/12/2026: a lista de anexos da unidade respondeu 405 em todas as chamadas do servidor; ela não pode
        // mais impedir a leitura dos anexos do contrato e do cliente.
        const la = [];
        try { la.push(...lista(await siengeGet("/units/" + encodeURIComponent(c.unitId) + "/attachments", o.fetch, Math.min(resta - 1500, 15000)))); }
        catch (e1) { if (e1 && e1.status === 429) throw e1; const k1 = "unidade-" + String((e1 && (e1.status || e1.name)) || "erro"); dg.erros = dg.erros || {}; dg.erros[k1] = (dg.erros[k1] || 0) + 1; }
        // Anexos do próprio contrato de venda (onde o contrato subido à mão costuma ficar).
        try { la.push(...lista(await siengeGet("/sales-contracts/" + encodeURIComponent(c.id) + "/attachments", o.fetch, Math.min(resta - 1500, 15000)))); }
        catch (e2) { const k2 = "contrato-" + String((e2 && (e2.status || e2.name)) || "erro"); dg.erros = dg.erros || {}; dg.erros[k2] = (dg.erros[k2] || 0) + 1; }
        dg.unOk = (dg.unOk || 0) + 1; dg.unAnexos = (dg.unAnexos || 0) + la.length;
        const m = contratoManual(la, c.data);
        if (m) est.manual[c.id] = m;
        else if (c.customerId) {
          // 30/12/2026 (Israel): cruza também os anexos do cliente (contrato ou documentos da venda subidos à mão).
          const lb = lista(await siengeGet("/customers/" + encodeURIComponent(c.customerId) + "/attachments", o.fetch, Math.min(resta - 1500, 15000)));
          dg.cliOk = (dg.cliOk || 0) + 1; dg.cliAnexos = (dg.cliAnexos || 0) + lb.length;
          const mc = contratoManual(lb, c.data);
          if (mc) est.manual[c.id] = mc;
          else { const n = docsCliente(lb, c.data); if (n) (est.docsCli = est.docsCli || {})[c.id] = n; }
        }
      } catch (e) {
        const k = String((e && (e.status || e.name)) || "erro");
        dg.erros = dg.erros || {}; dg.erros[k] = (dg.erros[k] || 0) + 1;
        if (e && e.status === 429) break;
      }
      est.filaUn.shift();
      if (est.filaUn.length % 20 === 0) await salvar();
    }
    if (est.filaUn.length) { await salvar(); return { faltamUnidades: est.filaUn.length }; }
  }
  const r = calcular(est.contratos, env, hoje);
  if (pedido.guardar) {
    // 29/12/2026: modo só dados (sem e-mail), para montar o PDF do comercial. Sem nome nem CPF: só empreendimento, unidade e contrato.
    const tags = {};
    env.forEach((e) => { const k = String(e.contract_id || ""); if (k && e.tag) (tags[k] = tags[k] || []).includes(e.tag) || tags[k].push(e.tag); });
    const corpo = JSON.stringify({ hoje, inicioAssistente: INICIO_ASSISTENTE, contratos: est.contratos.map((c) => Object.assign({}, c, { tags: tags[c.id] || [] })), envios: env });
    const caminho = "diagnosticos/anexos-" + hoje + ".json";
    const up = await D.storage.from("arquivos").upload(caminho, Buffer.from(corpo, "utf8"), { contentType: "application/json", upsert: true });
    if (up.error) throw new Error(up.error.message);
    // Versão compacta em configuracoes (o Storage é privado): [cc, unidade, contrato, data do contrato, tags].
    const nomes = {};
    est.contratos.forEach((c) => { if (c.ccNome) nomes[c.cc] = c.ccNome; });
    await D.from("configuracoes").upsert({ chave: "diagnosticos/anexos_ultimo", valor: { hoje, nomes, campos: ["cc", "unidade", "contrato", "data", "tags"],
      linhas: est.contratos.map((c) => [c.cc, c.unidade, c.numero || c.id, c.data, (tags[c.id] || []).concat(est.manual && est.manual[c.id] ? ["CONTRATO_MANUAL"] : []).concat(est.docsCli && est.docsCli[c.id] ? ["DOCS_CLIENTE_" + est.docsCli[c.id]] : []).join("|")]) }, atualizado_em: new Date().toISOString(), atualizado_por: "anexos-diagnostico" }, { onConflict: "chave" });
    await gravar(Object.assign({}, pedido, { estado: undefined, feitoEm: new Date().toISOString(), arquivo: caminho, resumo: { contratos: r.total, pendRecentes: r.pendRecentes, conferencia: est.diag || null, manual: Object.keys(est.manual || {}).length, docsCli: Object.keys(est.docsCli || {}).length } }));
    return { guardado: caminho };
  }
  const { html, csv } = montarEmail(r, hoje);
  const { sendMail } = require("../../lib/graph-mail");
  await (o.sendMail || sendMail)({ to: pedido.email, subject: "Diagnóstico dos anexos no Sienge (" + r.pendRecentes + " vendas recentes sem anexo)", html,
    attachments: [{ name: "anexos-sem-envio-" + hoje + ".csv", contentType: "text/csv", contentBytes: Buffer.from(csv, "utf8").toString("base64") }] });
  const resumo = { contratos: r.total, enviados: r.enviados, pendRecentes: r.pendRecentes, medianaRecentes: r.demoraRecentes.mediana };
  await gravar(Object.assign({}, pedido, { estado: undefined, feitoEm: new Date().toISOString(), resumo }));
  return Object.assign({ enviado: true }, resumo);
}

module.exports = { preparar, _t: { calcular, montarEmail, faixa, contratoManual, docsCliente } };
