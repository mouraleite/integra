/**
 * 15/12/2026: aprovação de pedidos de compra e medições de contrato pelo Integra e pelo app de gestão.
 * Quem aprova: ADMINISTRADOR (tudo) ou quem está em configuracoes "compras/aprovadores"
 *   { "<email>": { obras: [buildingId, ...] | "todas", pedidos: true, medicoes: true } }.
 * A aprovação vai ao Sienge pelas credenciais da Vercel (o Sienge registra o usuário da API); quem aprovou de
 * verdade fica no registro "compras/aprovacoes_log_AAAA-MM". Não passa pelo sienge-proxy, para a regra valer sempre.
 * GET  ?acao=lista | detalhe&tipo=pedido&id= | detalhe&tipo=medicao&doc=&contrato=&obra=&num= | anexo&... | aprovadores
 * POST { acao: "aprovar"|"reprovar", tipo, id | doc/contrato/obra/num, motivo } | { acao: "aprovadores", mapa }
 */
const { supabaseAdmin } = require("../../lib/supabase-admin");
const { cadastrosAtivos, ehPerfilAdmin } = require("../../lib/integra-auth");
const BC = require("../../lib/boleto-cobranca");

const CH_APROV = "compras/aprovadores";
const SIENGE = "https://api.sienge.com.br/mouraleite/public/api/v1";
const so = (s) => String(s == null ? "" : s).replace(/\D/g, "");
const hojeIso = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const somaDias = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const lista = (d) => (d && (d.results || d.data)) || (Array.isArray(d) ? d : []);

function lerCorpo(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    const partes = []; let total = 0;
    req.on("data", (c) => { total += c.length; if (total > 256 * 1024) { reject(new Error("Pedido grande demais.")); req.destroy(); return; } partes.push(c); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(partes).toString("utf8") || "{}")); } catch (e) { reject(new Error("JSON inválido.")); } });
    req.on("error", reject);
  });
}

async function lerCfg(sb, chave) {
  const r = await sb.from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  return (r.data && r.data.valor) || null;
}
async function gravarCfg(sb, chave, valor) {
  const r = await sb.from("configuracoes").upsert({ chave, valor }, { onConflict: "chave" });
  if (r.error) throw new Error(r.error.message);
}

/** { admin, nome, pedidos, medicoes, obras: Set|null (null = todas) } */
async function quem(email, sb, deps) {
  const cad = await ((deps && deps.cadastrosAtivos) || cadastrosAtivos)(email);
  const ativos = Array.isArray(cad) ? cad : [];
  const nome = String((ativos[0] && (ativos[0].nome || ativos[0].name)) || email);
  if (ativos.some((x) => ehPerfilAdmin(x.perfil || x.profile_name))) return { admin: true, nome, pedidos: true, medicoes: true, obras: null };
  if (!ativos.length) return { admin: false, nome, pedidos: false, medicoes: false, obras: new Set() };
  const mapa = (await lerCfg(sb, CH_APROV)) || {};
  const c = mapa[email] || null;
  if (!c) return { admin: false, nome, pedidos: false, medicoes: false, obras: new Set() };
  const obras = c.obras === "todas" ? null : new Set((Array.isArray(c.obras) ? c.obras : []).map(String));
  return { admin: false, nome, pedidos: c.pedidos !== false, medicoes: c.medicoes !== false, obras };
}
const podeObra = (q, obra) => q.obras === null || q.obras.has(String(obra));

// ---------- nomes (cache em memória) ----------
const CACHE = { obras: null, obrasEm: 0, credores: {} };
async function nomesObras(S) {
  if (CACHE.obras && Date.now() - CACHE.obrasEm < 6 * 3600 * 1000) return CACHE.obras;
  const m = {};
  try {
    for (let off = 0; off < 2000; off += 200) {
      const d = await S(`/enterprises?limit=200&offset=${off}`);
      const rs = lista(d);
      rs.forEach((e) => { if (e && e.id != null) m[String(e.id)] = String(e.name || e.commercialName || "").trim(); });
      if (rs.length < 200) break;
    }
    CACHE.obras = m; CACHE.obrasEm = Date.now();
  } catch (e) { console.warn("[aprovacoes] obras: " + e.message); }
  return m;
}
async function nomesCredores(S, ids) {
  const falta = [...new Set(ids.map(String).filter((id) => id && CACHE.credores[id] === undefined))];
  let i = 0;
  const um = async () => {
    while (i < falta.length) {
      const id = falta[i++];
      try { const c = await S(`/creditors/${encodeURIComponent(id)}`); CACHE.credores[id] = String((c && (c.name || c.tradeName)) || "").trim(); }
      catch (e) { CACHE.credores[id] = ""; }
    }
  };
  await Promise.all([um(), um(), um(), um()]);
  const m = {};
  ids.forEach((id) => { m[String(id)] = CACHE.credores[String(id)] || ""; });
  return m;
}

// ---------- leitura ----------
async function todas(S, caminho, max) {
  const out = [];
  for (let off = 0; off < (max || 2000); off += 200) {
    const d = await S(caminho + (caminho.includes("?") ? "&" : "?") + `limit=200&offset=${off}`);
    const rs = lista(d);
    out.push(...rs);
    if (rs.length < 200) break;
  }
  return out;
}

const diasDesde = (iso, hoje) => { const t = Date.parse(String(iso || "").slice(0, 10) + "T12:00:00Z"); return Number.isFinite(t) ? Math.max(0, Math.round((Date.parse(hoje + "T12:00:00Z") - t) / 86400000)) : null; };

async function montarLista(q, S, hoje) {
  const out = { pedidos: [], medicoes: [], erros: [] };
  const obrasN = await nomesObras(S);
  if (q.pedidos) {
    try {
      const rs = await todas(S, `/purchase-orders?startDate=${somaDias(hoje, -365)}&endDate=${hoje}&authorized=false&status=PENDING`);
      out.pedidos = rs.filter((p) => p && !p.authorized && !p.disapproved && podeObra(q, p.buildingId)).map((p) => ({
        tipo: "pedido", id: String(p.id), num: String(p.formattedPurchaseOrderId || p.id), credorId: p.supplierId, obra: p.buildingId,
        obraNome: obrasN[String(p.buildingId)] || "", cc: p.costCenterId, data: String(p.date || "").slice(0, 10),
        valor: Number(p.totalAmount) || 0, quem: String(p.createdBy || p.buyerId || ""), consistente: p.consistent !== false,
        condicao: String(p.paymentCondition || ""), obs: String(p.notes || "").slice(0, 300), dias: diasDesde(p.date, hoje)
      }));
    } catch (e) { out.erros.push("pedidos: " + e.message); }
  }
  if (q.medicoes) {
    try {
      const rs = await todas(S, `/supply-contracts/measurements/all?authorization=N`);
      out.medicoes = rs.filter((m) => m && m.authorized !== true && podeObra(q, m.buildingId)).map((m) => ({
        tipo: "medicao", doc: String(m.documentId || ""), contrato: String(m.contractNumber || ""), obra: m.buildingId,
        num: m.measurementNumber, obraNome: obrasN[String(m.buildingId)] || "", credorId: m.contractSupplierId,
        data: String(m.measurementDate || "").slice(0, 10), venc: String(m.dueDate || "").slice(0, 10),
        valor: Number(m.netValue != null ? m.netValue : m.valueToRelease) || 0,
        maoObra: Number(m.totalLaborValue) || 0, material: Number(m.totalMaterialValue) || 0,
        quem: String(m.responsibleName || ""), consistente: m.consistent !== false, obs: String(m.notes || "").slice(0, 300),
        dias: diasDesde(m.measurementDate, hoje)
      }));
    } catch (e) { out.erros.push("medições: " + e.message); }
  }
  const credN = await nomesCredores(S, [...out.pedidos, ...out.medicoes].map((x) => x.credorId).filter((x) => x != null));
  [...out.pedidos, ...out.medicoes].forEach((x) => { x.credor = credN[String(x.credorId)] || ""; });
  out.pedidos.sort((a, b) => (b.dias || 0) - (a.dias || 0));
  out.medicoes.sort((a, b) => (b.dias || 0) - (a.dias || 0));
  return out;
}

const qsMed = (b) => `documentId=${encodeURIComponent(b.doc)}&contractNumber=${encodeURIComponent(b.contrato)}&buildingId=${encodeURIComponent(so(b.obra))}&measurementNumber=${encodeURIComponent(so(b.num))}`;

async function detalhe(q, S, b) {
  if (b.tipo === "pedido") {
    const id = so(b.id);
    if (!id) throw Object.assign(new Error("Pedido não informado."), { http: 400 });
    const p = await S(`/purchase-orders/${id}`);
    if (!podeObra(q, p && p.buildingId)) throw Object.assign(new Error("Esta obra não está liberada para você aprovar."), { http: 403 });
    const [itens, tot, anexos] = await Promise.all([
      S(`/purchase-orders/${id}/items`).then(lista).catch(() => []),
      S(`/purchase-orders/${id}/totalization`).catch(() => null),
      S(`/purchase-orders/${id}/attachments`).then(lista).catch(() => [])
    ]);
    return {
      tipo: "pedido", id, cabecalho: p,
      itens: itens.map((i) => ({ n: i.itemNumber, desc: [i.resourceDescription, i.detailDescription].filter(Boolean).join(" · "), un: i.unitOfMeasure,
        qtd: Number(i.quantity) || 0, unit: Number(i.netPrice != null ? i.netPrice : i.unitPrice) || 0, obs: i.notes || "" })),
      total: tot, anexos: anexos.map((a) => ({ n: a.attachmentNumber, nome: a.name || a.description || ("Anexo " + a.attachmentNumber), desc: a.description || "" }))
    };
  }
  if (!b.doc || !b.contrato || !so(b.obra) || !so(b.num)) throw Object.assign(new Error("Medição não informada."), { http: 400 });
  if (!podeObra(q, so(b.obra))) throw Object.assign(new Error("Esta obra não está liberada para você aprovar."), { http: 403 });
  const [cab, itens, anexos] = await Promise.all([
    S(`/supply-contracts/measurements?${qsMed(b)}`).catch(() => null),
    todas(S, `/supply-contracts/measurements/items?${qsMed(b)}`, 1000).catch(() => []),
    S(`/supply-contracts/measurements/attachments/all?${qsMed(b)}`).then(lista).catch(() => [])
  ]);
  return {
    tipo: "medicao", cabecalho: Array.isArray(cab) ? cab[0] : (lista(cab)[0] || cab),
    itens: itens.map((i) => ({ n: i.itemId, desc: String((i.additionalMeasurementItemInformation && (i.additionalMeasurementItemInformation.description || i.additionalMeasurementItemInformation.itemDescription)) || ("Item " + i.itemId)),
      qtd: Number(i.measuredQuantity) || 0, acum: Number(i.cumulativeMeasuredQuantity) || 0, contratado: Number(i.quantity) || 0,
      pct: Number(i.measuredPercentage) || 0, valor: (Number(i.measuredLaborValue) || 0) + (Number(i.measuredMaterialValue) || 0) })),
    anexos: anexos.map((a) => ({ n: a.attachmentNumber, nome: a.name || a.description || ("Anexo " + a.attachmentNumber), desc: a.description || "" }))
  };
}

async function anexoBinario(caminho) {
  const user = process.env.SIENGE_API_USER || "", pass = process.env.SIENGE_API_PASSWORD || "";
  const r = await fetch(SIENGE + caminho, { headers: { Authorization: "Basic " + Buffer.from(user + ":" + pass).toString("base64") } });
  if (!r.ok) throw Object.assign(new Error("O Sienge não devolveu o anexo (" + r.status + ")."), { http: 502 });
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > 4 * 1024 * 1024) throw Object.assign(new Error("Anexo grande demais para abrir aqui; abra no Sienge."), { http: 413 });
  return { tipo: r.headers.get("content-type") || "application/octet-stream", base64: buf.toString("base64") };
}

async function registrar(sb, item) {
  const chave = "compras/aprovacoes_log_" + hojeIso().slice(0, 7);
  try {
    const v = (await lerCfg(sb, chave)) || { itens: [] };
    v.itens = (Array.isArray(v.itens) ? v.itens : []).concat([item]).slice(-5000);
    await gravarCfg(sb, chave, v);
  } catch (e) { console.warn("[aprovacoes] log: " + e.message); }
}

async function decidir(q, S, sb, b, email) {
  const aprovar = b.acao === "aprovar";
  const motivo = String(b.motivo || "").trim().slice(0, 250);
  if (!aprovar && motivo.length < 3) throw Object.assign(new Error("Escreva o motivo da reprovação."), { http: 400 });
  const obs = (aprovar ? "Aprovado" : "Reprovado") + " no Integra por " + q.nome + (motivo ? ": " + motivo : "");
  let ref, obra, valor = Number(b.valor) || 0;
  if (b.tipo === "pedido") {
    if (!q.pedidos) throw Object.assign(new Error("Você não aprova pedidos de compra."), { http: 403 });
    const id = so(b.id);
    const p = await S(`/purchase-orders/${id}`);
    if (!p) throw Object.assign(new Error("Pedido não encontrado."), { http: 404 });
    obra = p.buildingId;
    if (!podeObra(q, obra)) throw Object.assign(new Error("Esta obra não está liberada para você aprovar."), { http: 403 });
    if (p.authorized) throw Object.assign(new Error("Este pedido já está autorizado."), { http: 409 });
    valor = Number(p.totalAmount) || valor;
    await S(`/purchase-orders/${id}/${aprovar ? "authorize" : "disapprove"}`, { method: "PATCH", body: { observation: obs.slice(0, 300) } });
    ref = "pedido " + (p.formattedPurchaseOrderId || id);
  } else if (b.tipo === "medicao") {
    if (!q.medicoes) throw Object.assign(new Error("Você não aprova medições."), { http: 403 });
    if (!b.doc || !b.contrato || !so(b.obra) || !so(b.num)) throw Object.assign(new Error("Medição não informada."), { http: 400 });
    obra = so(b.obra);
    if (!podeObra(q, obra)) throw Object.assign(new Error("Esta obra não está liberada para você aprovar."), { http: 403 });
    await S(`/supply-contracts/measurements/${aprovar ? "authorize" : "disapprove"}?${qsMed(b)}`, { method: "PATCH", body: { observation: obs.slice(0, 300) } });
    ref = "medição " + b.num + " do contrato " + b.contrato;
  } else throw Object.assign(new Error("Tipo desconhecido."), { http: 400 });
  const item = { em: new Date().toISOString(), por: email, nome: q.nome, tipo: b.tipo, ref, obra: String(obra), valor, resultado: aprovar ? "aprovado" : "reprovado", motivo };
  await registrar(sb, item);
  console.log("[aprovacoes]", JSON.stringify({ por: email, tipo: b.tipo, ref, resultado: item.resultado }));
  return item;
}

const CACHE_LISTA = {};

async function handler(req, res, deps) {
  const sb = (deps && deps.sb) || supabaseAdmin();
  const S = (deps && deps.sienge) || BC.sienge;
  const hoje = (deps && deps.hoje) || hojeIso();
  const email = String(req.integraEmail || "").toLowerCase().trim();
  if (!email) return res.status(401).json({ error: "Faça login no Integra." });
  const url = new URL(req.url, "http://x");
  try {
    const q = await quem(email, sb, deps);
    if (req.method === "POST") {
      const b = await lerCorpo(req);
      if (b.acao === "aprovadores") {
        if (!q.admin) return res.status(403).json({ error: "Só o administrador define quem aprova." });
        const limpo = {};
        Object.entries(b.mapa || {}).forEach(([em, c]) => {
          const e = String(em || "").toLowerCase().trim();
          if (!/^[^@\s]+@[^@\s]+$/.test(e) || !c) return;
          limpo[e] = { obras: c.obras === "todas" ? "todas" : (Array.isArray(c.obras) ? c.obras.map(String).filter((x) => /^\d+$/.test(x)) : []), pedidos: c.pedidos !== false, medicoes: c.medicoes !== false };
        });
        await gravarCfg(sb, CH_APROV, limpo);
        Object.keys(CACHE_LISTA).forEach((k) => delete CACHE_LISTA[k]);
        return res.status(200).json({ ok: true });
      }
      if (b.acao === "aprovar" || b.acao === "reprovar") {
        if (!q.admin && !q.pedidos && !q.medicoes) return res.status(403).json({ error: "Você não está como aprovador." });
        const item = await decidir(q, S, sb, b, email);
        Object.keys(CACHE_LISTA).forEach((k) => delete CACHE_LISTA[k]);
        return res.status(200).json({ ok: true, item });
      }
      return res.status(400).json({ error: "Ação desconhecida." });
    }
    const acao = url.searchParams.get("acao") || "lista";
    if (acao === "eu") return res.status(200).json({ aprova: q.admin || q.pedidos || q.medicoes, admin: q.admin, pedidos: q.pedidos, medicoes: q.medicoes });
    if (acao === "aprovadores") {
      if (!q.admin) return res.status(403).json({ error: "Só o administrador define quem aprova." });
      return res.status(200).json({ mapa: (await lerCfg(sb, CH_APROV)) || {}, obras: await nomesObras(S) });
    }
    if (!q.admin && !q.pedidos && !q.medicoes) return res.status(403).json({ error: "Você não está como aprovador de pedidos ou medições." });
    if (acao === "lista") {
      const ck = email;
      const c = CACHE_LISTA[ck];
      if (c && Date.now() - c.em < 2 * 60 * 1000 && url.searchParams.get("novo") !== "1") return res.status(200).json(c.v);
      const v = Object.assign(await montarLista(q, S, hoje), { em: new Date().toISOString(), pode: { pedidos: q.pedidos, medicoes: q.medicoes, admin: q.admin } });
      CACHE_LISTA[ck] = { em: Date.now(), v };
      return res.status(200).json(v);
    }
    const b = { tipo: url.searchParams.get("tipo"), id: url.searchParams.get("id"), doc: url.searchParams.get("doc"), contrato: url.searchParams.get("contrato"), obra: url.searchParams.get("obra"), num: url.searchParams.get("num") };
    if (acao === "detalhe") return res.status(200).json(await detalhe(q, S, b));
    if (acao === "anexo") {
      const n = so(url.searchParams.get("n"));
      await detalhe(q, S, b); // confere a obra
      const caminho = b.tipo === "pedido" ? `/purchase-orders/${so(b.id)}/attachments/${n}` : `/supply-contracts/measurements/attachments?${qsMed(b)}&attachmentNumber=${n}`;
      return res.status(200).json(await ((deps && deps.anexoBinario) || anexoBinario)(caminho));
    }
    return res.status(400).json({ error: "Ação desconhecida." });
  } catch (e) {
    console.warn("[aprovacoes] " + e.message);
    return res.status(e.http || (e.status >= 400 && e.status < 500 ? 409 : 502)).json({ error: e.message || "Não consegui falar com o Sienge agora." });
  }
}

module.exports = handler;
module.exports._interno = { quem, montarLista, decidir, detalhe };
