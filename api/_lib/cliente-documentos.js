/* Área do cliente: documentos do contrato e registro do lote quitado (Z39, 12/12/2026).

   documentos {titulo}: anexos do Sienge (unidade e contrato de venda) com descrição de CONTRATO (sem distrato nem
   vistoria), CESSÃO, CONFISSÃO DE DÍVIDA e ADITAMENTO, mais os documentos lançados no Integra
   (relacionamento_docs_assinatura, status lancado). O cliente recebe ids opacos; nada do caminho do Sienge sai daqui.
   documento-baixar {titulo, id}: Sienge → base64 (até 3,5 MB); Integra → link assinado de 10 min.

   situacaoRegistro(lista, s): nos contratos quitados, c.registro = {situacao, fonte}:
     registrado (Relacionamento › Registro com "M", ou pedido de matrícula confirmado), financiado ("F" ou processo de
     financiamento concluído), enviado (matrícula enviada pelo app e em análise), "" (nada).
   registro-arquivo / registro-enviar: o cliente envia fotos ou o PDF da matrícula; vira cliente_pedidos tipo registro
   (Relacionamento › Pedidos do app). */
const crypto = require("crypto");

const NOMES = { contrato: "Contrato de compra e venda", cessao: "Cessão de direitos", confissao: "Termo de confissão de dívida", aditamento: "Aditamento ao contrato" };
const TIPO_INTEGRA = { cessao: "cessao", aditamento: "aditamento", reneg: "confissao" };
const MAX_BYTES = 3.5 * 1024 * 1024;
const MAX_ARQ_REGISTRO = 5;
const ABERTOS = ["novo", "em_atendimento", "atendimento", "aberto"];

const semAcento = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
const chaveUni = (u) => semAcento(u).replace(/\s+/g, "");

/** Tipo do anexo pela descrição; null quando não é documento para o cliente. */
function tipoDoAnexo(desc) {
  const d = semAcento(desc);
  if (!d || /DISTRAT|VISTORIA/.test(d)) return null;
  if (/CONFISS/.test(d)) return "confissao";
  if (/CESS/.test(d)) return "cessao";
  if (/ADITA/.test(d)) return "aditamento";
  if (/CONTRATO/.test(d)) return "contrato";
  return null;
}
const attIdDe = (a) => { const v = a && (a.attachmentid ?? a.attachmentId ?? a.attachmentID ?? a.id ?? a.fileId ?? a.documentId); return v == null ? "" : String(v).trim(); };
const dataDe = (a) => String((a && (a.uploadDate || a.createdAt || a.date)) || "").slice(0, 10);

/** Situação do registro de um contrato quitado (função pura). */
function situacaoDe(c, linhas, procs, pedidos) {
  const unis = (c.unidades || []).map(chaveUni);
  const minhas = (linhas || []).filter((l) => String(l.obra_id) === String(c.empId || "") && unis.includes(chaveUni(l.unidade)));
  const letras = minhas.map((l) => semAcento(l.letra).trim());
  const ped = (pedidos || []).filter((p) => String(p.titulo) === String(c.titulo));
  if (letras.includes("M") || ped.some((p) => p.status === "concluido" && p.detalhe && p.detalhe.registroOk)) return { situacao: "registrado", fonte: letras.includes("M") ? "cadastro" : "matricula" };
  const fin = (procs || []).find((x) => String(x.customerId || "") === String(c.customerId || "") &&
    [x.titulo, x.contractId, x.receivableBillId].some((v) => v != null && String(v) === String(c.titulo)));
  const finOk = fin && (fin.finishedAt || fin.done || fin.status === "concluido" || fin.status === "finalizado");
  if (letras.includes("F") || finOk) return { situacao: "financiado", fonte: letras.includes("F") ? "cadastro" : "financiamento" };
  const aberto = ped.find((p) => ABERTOS.includes(String(p.status || "novo")));
  if (aberto) return { situacao: "enviado", fonte: "app", em: String(aberto.criado_em || "").slice(0, 10) };
  const refazer = ped.find((p) => p.status === "refazer");
  if (refazer) return { situacao: "", refazer: String(refazer.resposta || "").slice(0, 300) };
  return { situacao: "" };
}

function criar(d) {
  const { supabaseAdmin, siengeGet, tituloDoCliente, registrar, contarLog, sendMail, graphMailConfigured, EMAIL_RELACIONAMENTO, MSG_PREVIA, so, sha, tipoArquivo, lerSettingJson, SIENGE } = d;
  const erro = (m, http) => Object.assign(new Error(m), { http });
  const cache = new Map();

  async function siengeBinario(caminho) {
    const auth = "Basic " + Buffer.from((process.env.SIENGE_API_USER || "") + ":" + (process.env.SIENGE_API_PASSWORD || "")).toString("base64");
    for (const suf of ["", "/file"]) {
      try {
        const r = await fetch(SIENGE + caminho + suf, { headers: { Authorization: auth } });
        const tipo = String(r.headers.get("content-type") || "");
        if (!r.ok || /json|text\/html/i.test(tipo)) continue;
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length > MAX_BYTES) throw erro("Este documento é grande demais para o app. Peça pelo Atendimento que enviamos por e-mail.", 413);
        return buf;
      } catch (e) { if (e.http) throw e; }
    }
    throw erro("Documento indisponível agora. Tente de novo em instantes.", 502);
  }

  async function listarInterno(s, titulo) {
    const k = s.cpf + "|" + titulo;
    const c = cache.get(k);
    if (c && Date.now() - c.em < 600000) return c.itens;
    const b = await tituloDoCliente(s, titulo);
    const db = supabaseAdmin();
    const est = ((await db.from("estoque_comercial").select("id").eq("receivable_bill_id", titulo).limit(10)).data) || [];
    const bases = est.map((u) => String(u.id || "")).filter((x) => /^\d+$/.test(x)).map((u) => "/units/" + u + "/attachments");
    try {
      const j = await siengeGet("/sales-contracts?customerId=" + encodeURIComponent(b.customerId) + "&limit=100");
      const v = ((j && j.results) || []).find((x) => String(x.receivableBillId || "") === String(titulo));
      if (v && v.id) bases.push("/sales-contracts/" + encodeURIComponent(v.id) + "/attachments");
    } catch (e) { /* sem contrato de venda */ }
    const itens = [];
    const vistos = new Set();
    for (const base of bases) {
      let rows = [];
      try { const j = await siengeGet(base); rows = (j && (j.results || j)) || []; } catch (e) { rows = []; }
      (Array.isArray(rows) ? rows : []).forEach((a) => {
        const desc = a.description || a.name || a.fileName || "";
        const tipo = tipoDoAnexo(desc), att = attIdDe(a);
        if (!tipo || !att) return;
        const id = "s" + sha(base + "/" + att).slice(0, 16);
        if (vistos.has(id)) return; vistos.add(id);
        itens.push({ id, tipo, nome: NOMES[tipo], data: dataDe(a), origem: "sienge", _caminho: base + "/" + att });
      });
    }
    try {
      const r = await db.from("relacionamento_docs_assinatura").select("id, tipo, pdf_url, lancado_em, created_at")
        .eq("titulo", String(titulo)).eq("status", "lancado").in("tipo", Object.keys(TIPO_INTEGRA)).limit(20);
      ((r && r.data) || []).forEach((x) => {
        const m = /^\/arquivo\?p=([^&]+)/.exec(String(x.pdf_url || ""));
        if (!m) return;
        const p = decodeURIComponent(m[1]);
        if (!/^assinaturas\/[\w.-]+\.pdf$/i.test(p)) return;
        const tipo = TIPO_INTEGRA[x.tipo];
        itens.push({ id: "d" + sha("d:" + x.id).slice(0, 16), tipo, nome: NOMES[tipo], data: String(x.lancado_em || x.created_at || "").slice(0, 10), origem: "integra", _caminho: p });
      });
    } catch (e) { /* sem documentos do Integra */ }
    itens.sort((x, y) => String(y.data).localeCompare(String(x.data)));
    cache.set(k, { em: Date.now(), itens });
    if (cache.size > 500) cache.clear();
    return itens;
  }

  async function documentos(s, corpo) {
    const titulo = so(corpo.titulo);
    const itens = await listarInterno(s, titulo);
    return { titulo, documentos: itens.map(({ id, tipo, nome, data, origem }) => ({ id, tipo, nome, data, origem })) };
  }

  async function baixar(s, corpo, ip) {
    const titulo = so(corpo.titulo);
    if (await contarLog(s.cpf, "documento_baixado", 864e5) >= 40) throw erro("Muitos downloads hoje. Tente de novo amanhã.", 429);
    const doc = (await listarInterno(s, titulo)).find((x) => x.id === String(corpo.id || ""));
    if (!doc) throw erro("Documento não encontrado.", 404);
    const nome = (doc.nome + " - título " + titulo + ".pdf").replace(/[\\/:*?"<>|]/g, "");
    let out;
    if (doc.origem === "integra") {
      const u = await supabaseAdmin().storage.from("arquivos").createSignedUrl(doc._caminho, 600);
      if (!u || u.error || !u.data) throw erro("Documento indisponível agora. Tente de novo em instantes.", 502);
      out = { url: u.data.signedUrl, nome, tipo: "application/pdf" };
    } else {
      const buf = await siengeBinario(doc._caminho);
      const t = tipoArquivo(buf) || ["pdf", "application/pdf"];
      out = { base64: buf.toString("base64"), tipo: t[1], nome: nome.replace(/\.pdf$/, "." + t[0]) };
    }
    await registrar(s.cpf, "documento_baixado", titulo, { tipo: doc.tipo, origem: doc.origem }, ip, s);
    return out;
  }

  /* ---------- registro do lote quitado ---------- */
  const linhasCache = new Map();
  let procCache = null, procEm = 0;
  async function linhasDaObra(obra) {
    const c = linhasCache.get(obra);
    if (c && Date.now() - c.em < 600000) return c.l;
    const r = await supabaseAdmin().from("registro_cadastro_linhas").select("obra_id, unidade, letra").eq("obra_id", obra).limit(5000);
    const l = (r && r.data) || [];
    linhasCache.set(obra, { em: Date.now(), l });
    return l;
  }
  async function processosFinanciamento() {
    if (procCache && Date.now() - procEm < 600000) return procCache;
    const m = await lerSettingJson("crm_moura_financiamentos_proc").catch(() => ({}));
    procCache = (Array.isArray(m) ? m : Object.values(m || {})).filter((x) => x && typeof x === "object").map((x) => ({
      customerId: x.customerId, titulo: x.titulo, contractId: x.contractId, receivableBillId: x.receivableBillId, finishedAt: x.finishedAt, done: x.done, status: x.status }));
    procEm = Date.now();
    return procCache;
  }
  async function pedidosRegistro(cpf) {
    const r = await supabaseAdmin().from("cliente_pedidos").select("titulo, status, detalhe, resposta, criado_em").eq("cpf", cpf).eq("tipo", "registro").order("criado_em", { ascending: false }).limit(20);
    return (r && r.data) || [];
  }
  async function situacaoRegistro(lista, s) {
    const q = (lista || []).filter((c) => c.situacao === "quitado");
    if (!q.length) return;
    const obras = [...new Set(q.map((c) => String(c.empId || "")).filter(Boolean))];
    const linhas = [];
    for (const o of obras) { try { linhas.push(...await linhasDaObra(o)); } catch (e) { /* sem cadastro */ } }
    const procs = await processosFinanciamento().catch(() => []);
    const peds = await pedidosRegistro(s.cpf).catch(() => []);
    q.forEach((c) => { c.registro = situacaoDe(c, linhas, procs, peds); });
  }

  const pastaRegistro = (s, rasc) => "cliente-registro/" + sha(s.cpf).slice(0, 16) + "/" + String(rasc || "").replace(/[^a-z0-9]/gi, "").slice(0, 24);
  async function tituloQuitado(s, titulo) {
    const b = await tituloDoCliente(s, titulo);
    const r = await supabaseAdmin().from("estoque_comercial").select("rel_fin, quitacao_date, enterprise_name, name").eq("receivable_bill_id", titulo).limit(10);
    const L = (r && r.data) || [];
    if (!L.some((x) => x.rel_fin === "quitado" || x.quitacao_date)) throw erro("O envio da matrícula é para lote quitado.", 409);
    return { b, emp: String((L[0] && L[0].enterprise_name) || "").trim(), uni: L.map((x) => x.name).filter(Boolean).join(", ") };
  }

  async function registroArquivo(s, corpo, ip) {
    if (s.visto_por) throw erro(MSG_PREVIA, 403);
    const n = Number(corpo.n);
    if (!corpo.rascunho || !(n >= 1 && n <= MAX_ARQ_REGISTRO)) throw erro("Arquivo inválido.", 400);
    if (await contarLog(s.cpf, "registro_arquivo", 864e5) >= 30) throw erro("Muitos envios hoje. Tente de novo amanhã ou fale com a central.", 429);
    const buf = Buffer.from(String(corpo.base64 || "").replace(/^data:[^,]*,/, ""), "base64");
    if (buf.length < 200) throw erro("Arquivo vazio.", 400);
    if (buf.length > MAX_BYTES) throw erro("Arquivo grande demais (máximo 3,5 MB). Tire uma foto ou envie um PDF menor.", 413);
    const t = tipoArquivo(buf);
    if (!t) throw erro("Envie uma foto (JPG ou PNG) ou um PDF.", 415);
    const pasta = pastaRegistro(s, corpo.rascunho);
    const db = supabaseAdmin();
    const ant = ((await db.storage.from("arquivos").list(pasta)).data) || [];
    const velhos = ant.filter((f) => f.name.startsWith("matricula-" + n + ".")).map((f) => pasta + "/" + f.name);
    if (velhos.length) await db.storage.from("arquivos").remove(velhos);
    const up = await db.storage.from("arquivos").upload(pasta + "/matricula-" + n + "." + t[0], buf, { contentType: t[1], upsert: true });
    if (up.error) throw erro("Não foi possível guardar o arquivo agora. Tente de novo.", 502);
    await registrar(s.cpf, "registro_arquivo", null, { n }, ip);
    return { ok: true, n };
  }

  async function registroEnviar(s, corpo, ip) {
    if (s.visto_por) throw erro(MSG_PREVIA, 403);
    const titulo = so(corpo.titulo);
    if (await contarLog(s.cpf, "pedido", 864e5) >= 10) throw erro("Você já enviou vários pedidos hoje. A equipe vai responder em breve.", 429);
    const { b, emp, uni } = await tituloQuitado(s, titulo);
    const peds = await pedidosRegistro(s.cpf);
    if (peds.some((p) => String(p.titulo) === titulo && ABERTOS.includes(String(p.status || "novo")))) throw erro("A matrícula deste lote já foi enviada e está em análise.", 409);
    const pasta = pastaRegistro(s, corpo.rascunho);
    const db = supabaseAdmin();
    const lista = (((await db.storage.from("arquivos").list(pasta)).data) || []).filter((f) => /^matricula-\d\./.test(f.name)).sort((x, y) => x.name.localeCompare(y.name));
    if (!lista.length) throw erro("Envie pelo menos uma foto ou o PDF da matrícula.", 400);
    const arquivos = [];
    for (const f of lista.slice(0, MAX_ARQ_REGISTRO)) {
      const caminho = pasta + "/" + f.name;
      const u = await db.storage.from("arquivos").createSignedUrl(caminho, 60 * 86400);
      arquivos.push({ nome: "Matrícula " + f.name.replace(/^matricula-/, "").replace(/\..*$/, ""), caminho, url: (u.data && u.data.signedUrl) || "" });
    }
    const mensagem = String(corpo.mensagem || "").slice(0, 1000);
    const ins = await db.from("cliente_pedidos").insert({
      tipo: "registro", cpf: s.cpf, customer_id: String(b.customerId), cliente: s.nome || "", titulo, empreendimento: emp, unidade: uni,
      detalhe: { arquivos }, mensagem
    }).select("id").single();
    if (ins.error) throw ins.error;
    await registrar(s.cpf, "pedido", titulo, { tipo: "registro", id: ins.data.id, arquivos: arquivos.length }, ip);
    if (graphMailConfigured()) {
      const e = (v) => String(v || "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
      sendMail({ to: EMAIL_RELACIONAMENTO,
        subject: "Área do cliente · Matrícula do lote quitado · Título " + titulo,
        html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0f172a"><p><b>O cliente informou que o lote já está registrado e enviou a matrícula pela Área do cliente.</b></p>
          <p>Cliente: <b>${e(s.nome)}</b> · título ${e(titulo)}${emp ? " · " + e(emp) : ""}${uni ? " · " + e(uni) : ""}</p>
          ${mensagem ? `<p>Recado: ${e(mensagem)}</p>` : ""}
          <p>Arquivos (links válidos por 60 dias):<br>${arquivos.map((a) => `<a href="${e(a.url)}">${e(a.nome)}</a>`).join("<br>")}</p>
          <p style="color:#64748b;font-size:12px">Confira e confirme em https://integra-mouraleite.vercel.app › Relacionamento › Pedidos do app.</p></div>` })
        .catch((x) => console.warn("[cliente] e-mail da matrícula: " + x.message));
    }
    return { ok: true, id: ins.data.id, protocolo: String(ins.data.id).slice(0, 8).toUpperCase() };
  }

  return { documentos, baixar, situacaoRegistro, registroArquivo, registroEnviar, rascunho: () => crypto.randomBytes(9).toString("hex") };
}

module.exports = { criar, tipoDoAnexo, situacaoDe, NOMES, MAX_ARQ_REGISTRO };
