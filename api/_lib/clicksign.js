const https = require("https");

const HOST = String(process.env.CLICKSIGN_HOST || "sandbox.clicksign.com").replace(/^https?:\/\//, "").replace(/\/.*$/, "");

function sendJson(res, status, data) {
  if (typeof res.setHeader === "function") {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
  if (typeof res.status === "function") return res.status(status).json(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*"
  });
  res.end(JSON.stringify(data));
}

function detalhe(json, fallback) {
  const erros = json && json.errors;
  if (Array.isArray(erros) && erros[0]) return erros[0].detail || erros[0].title || fallback;
  if (json && typeof json.error === "string") return json.error;
  return fallback;
}

function click(method, path, token, body) {
  const data = body ? JSON.stringify(body) : "";
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: HOST,
      port: 443,
      path,
      method,
      headers: {
        Authorization: token,
        Accept: "application/vnd.api+json",
        "Content-Type": "application/vnd.api+json",
        "Content-Length": Buffer.byteLength(data)
      }
    }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        let json = null;
        try { json = raw ? JSON.parse(raw) : null; } catch (e) { json = { raw: raw.slice(0, 400) }; }
        resolve({ status: res.statusCode || 0, json });
      });
    });
    req.setTimeout(50000, () => req.destroy(new Error("A ClickSign demorou para responder.")));
    req.on("error", reject);
    req.end(data);
  });
}

function papelApi(papel) {
  const p = String(papel || "");
  if (/testemunha/i.test(p)) return "witness";
  if (/anuente/i.test(p)) return "intervening";
  if (/representante/i.test(p)) return "legal_representative";
  if (/cession/i.test(p)) return "transferee";
  if (/cedente/i.test(p)) return "transferor";
  return "party";
}

function grupoApi(papel) {
  return /testemunha/i.test(String(papel || "")) ? 2 : 1;
}

function prazoIso(valor) {
  const iso = String(valor || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return { error: "Informe a data limite da assinatura." };
  const quando = new Date(iso + "T12:00:00-03:00");
  if (Number.isNaN(quando.getTime())) return { error: "A data limite da assinatura é inválida." };
  const agora = Date.now();
  if (quando.getTime() <= agora) return { error: "A data limite precisa ser futura." };
  if (quando.getTime() > agora + 90 * 24 * 60 * 60 * 1000) {
    return { error: "A ClickSign aceita no máximo 90 dias a partir de hoje." };
  }
  return { iso: iso + "T12:00:00.000-03:00", dia: iso };
}

function lerBody(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  if (typeof req.body === "string" && req.body) {
    try { return Promise.resolve(JSON.parse(req.body)); } catch (e) { return Promise.resolve(null); }
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(new Error("Pedido inválido.")); }
    });
    req.on("error", reject);
  });
}

/** 23/12/2026: quem cancela um documento na Clicksign. "cancelar" | "confirmar" (admin, já assinado, sem forcar) | "pedir". */
function regraCancelamento(o) {
  const n = Number((o && o.assinados) || 0);
  if (!n) return "cancelar";
  if (!(o && o.admin)) return "pedir";
  return o.forcar ? "cancelar" : "confirmar";
}

module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") return sendJson(res, 204, {});
  if (req.method !== "POST") return sendJson(res, 405, { error: "Somente POST." });
  const token = String(process.env.CLICKSIGN_ACCESS_TOKEN || "").trim();
  if (!token) {
    return sendJson(res, 503, { error: "A chave de teste da ClickSign não está no servidor. Nenhum documento foi enviado." });
  }
  let body;
  try { body = await lerBody(req); } catch (e) { return sendJson(res, 400, { error: "Pedido inválido." }); }
  if (body && (body.acao === "simular" || body.acao === "situacao")) return simulacao(req, res, body);
  if (body && (body.acao === "enviar" || body.acao === "atualizar" || body.acao === "lembrar" || body.acao === "arquivo" || body.acao === "cancelar" || body.acao === "pedir-cancelamento" || body.acao === "recusar-cancelamento")) return documentoPadrao(req, res, body);
  if (body && body.acao === "permutaMovimentada") return permutaMovimentada(req, res, body);
  if (body && body.acao === "permutaConferir") return permutaConferir(req, res, body);
  if (body && body.acao === "permutaCiente") return permutaCiente(req, res, body);
  const nome = String((body && body.nome) || "Cessão de direitos").replace(/[\\/:*?"<>|]/g, " ").trim().slice(0, 180);
  let filename = String((body && body.filename) || (nome + ".pdf")).replace(/[\\/]/g, " ").trim();
  if (!/\.pdf$/i.test(filename)) filename += ".pdf";
  const b64 = String((body && body.contentBase64) || "").replace(/^data:application\/pdf;base64,/, "").replace(/\s/g, "");
  if (b64.length < 80 || b64.length > 6000000) {
    return sendJson(res, 400, { error: "O PDF da cessão não pôde ser enviado." });
  }
  const signatarios = Array.isArray(body && body.signatarios) ? body.signatarios.slice(0, 20) : [];
  const prazo = prazoIso(body && body.prazo);
  if (prazo.error) return sendJson(res, 400, { error: prazo.error });
  try {
    const envelope = await click("POST", "/api/v3/envelopes", token, {
      data: {
        type: "envelopes",
        attributes: {
          name: nome,
          locale: "pt-BR",
          auto_close: true,
          deadline_at: prazo.iso,
          remind_interval: null
        }
      }
    });
    if (envelope.status < 200 || envelope.status >= 300) {
      return sendJson(res, 502, { error: detalhe(envelope.json, "A ClickSign não abriu o envelope.") });
    }
    const envelopeId = envelope.json && envelope.json.data && envelope.json.data.id;
    if (!envelopeId) return sendJson(res, 502, { error: "A ClickSign não devolveu o envelope." });
    const doc = await click("POST", "/api/v3/envelopes/" + encodeURIComponent(envelopeId) + "/documents", token, {
      data: {
        type: "documents",
        attributes: {
          filename,
          content_base64: "data:application/pdf;base64," + b64
        }
      }
    });
    if (doc.status < 200 || doc.status >= 300) {
      return sendJson(res, 502, { error: detalhe(doc.json, "A ClickSign não guardou o PDF."), envelopeId });
    }
    const documentId = doc.json && doc.json.data && doc.json.data.id;
    if (!documentId) return sendJson(res, 502, { error: "A ClickSign não devolveu o documento.", envelopeId });
    const ordem = [];
    for (const s of signatarios) {
      const email = String(s && s.email || "").trim();
      const person = String(s && s.nome || "").trim();
      const papel = String(s && s.papel || "").trim();
      if (!email || !person || email.indexOf("@") < 0) continue;
      const grupo = grupoApi(papel);
      const role = papelApi(papel);
      const signer = await click("POST", "/api/v3/envelopes/" + encodeURIComponent(envelopeId) + "/signers", token, {
        data: {
          type: "signers",
          attributes: {
            name: person.slice(0, 120),
            email,
            refusable: false,
            group: grupo,
            communicate_events: {
              signature_request: "none",
              signature_reminder: "none"
            }
          }
        }
      });
      if (signer.status < 200 || signer.status >= 300) {
        return sendJson(res, 502, { error: detalhe(signer.json, "A ClickSign não guardou o signatário " + person + "."), envelopeId });
      }
      const signerId = signer.json && signer.json.data && signer.json.data.id;
      if (!signerId) return sendJson(res, 502, { error: "A ClickSign não devolveu o signatário " + person + ".", envelopeId });
      const reqs = await click("POST", "/api/v3/envelopes/" + encodeURIComponent(envelopeId) + "/requirements", token, {
        data: {
          type: "requirements",
          attributes: { action: "agree", role },
          relationships: {
            document: { data: { type: "documents", id: documentId } },
            signer: { data: { type: "signers", id: signerId } }
          }
        }
      });
      if (reqs.status < 200 || reqs.status >= 300) {
        return sendJson(res, 502, { error: detalhe(reqs.json, "A ClickSign não gravou o papel de " + person + "."), envelopeId });
      }
      ordem.push({ grupo, nome: person, papel: papel || role });
    }
    const teste = /sandbox/i.test(HOST);
    return sendJson(res, 200, {
      ok: true,
      envelopeId,
      nome,
      prazo: prazo.dia,
      ordem,
      onde: teste
        ? "Ambiente de teste: sandbox.clicksign.com, na lista de rascunhos. Envelope " + envelopeId + "."
        : "Conta ClickSign em " + HOST + ", na lista de rascunhos. Envelope " + envelopeId + "."
    });
  } catch (e) {
    return sendJson(res, 502, { error: e && e.message ? e.message : "Falha ao falar com a ClickSign." });
  }
};

/* 10/12/2026: envio direto pelo servidor (Área do cliente): abre o envelope, guarda o PDF, cadastra o cliente como
   signatário (CPF conferido na assinatura, token por e-mail), ativa e manda o pedido de assinatura por e-mail.
   Sem CLICKSIGN_HOST, a conta é a de teste (sandbox). */
async function enviarParaAssinatura(o) {
  const token = String(process.env.CLICKSIGN_ACCESS_TOKEN || "").trim();
  if (!token) throw new Error("ClickSign sem chave no servidor.");
  const ok = (r, msg) => { if (r.status < 200 || r.status >= 300) throw new Error(detalhe(r.json, msg)); return r.json && r.json.data; };
  const prazo = new Date(Date.now() + (o.prazoDias || 15) * 864e5);
  const env = ok(await click("POST", "/api/v3/envelopes", token, { data: { type: "envelopes", attributes: {
    name: String(o.nome).slice(0, 180), locale: "pt-BR", auto_close: true, remind_interval: 3, block_after_refusal: true,
    deadline_at: prazo.toISOString().slice(0, 10) + "T12:00:00.000-03:00" } } }), "A ClickSign não abriu o envelope.");
  const id = env.id;
  const doc = ok(await click("POST", "/api/v3/envelopes/" + id + "/documents", token, { data: { type: "documents", attributes: {
    filename: o.filename, content_base64: "data:application/pdf;base64," + o.base64 } } }), "A ClickSign não guardou o PDF.");
  const s = o.signatario || {};
  const cpf = String(s.cpf || "").replace(/\D/g, "");
  const attrs = { name: String(s.nome).slice(0, 120), email: s.email, refusable: true, group: 1,
    communicate_events: { signature_request: "email", signature_reminder: "email", document_signed: "email" } };
  if (cpf.length === 11) Object.assign(attrs, { has_documentation: true, documentation: cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") });
  const sig = ok(await click("POST", "/api/v3/envelopes/" + id + "/signers", token, { data: { type: "signers", attributes: attrs } }), "A ClickSign não cadastrou o signatário.");
  const rel = { document: { data: { type: "documents", id: doc.id } }, signer: { data: { type: "signers", id: sig.id } } };
  ok(await click("POST", "/api/v3/envelopes/" + id + "/requirements", token, { data: { type: "requirements", attributes: { action: "agree", role: "party" }, relationships: rel } }), "A ClickSign não gravou o papel do signatário.");
  ok(await click("POST", "/api/v3/envelopes/" + id + "/requirements", token, { data: { type: "requirements", attributes: { action: "provide_evidence", auth: "email" }, relationships: rel } }), "A ClickSign não gravou a autenticação do signatário.");
  ok(await click("PATCH", "/api/v3/envelopes/" + id, token, { data: { id, type: "envelopes", attributes: { status: "running" } } }), "A ClickSign não ativou o envelope.");
  try { await click("POST", "/api/v3/envelopes/" + id + "/notifications", token, { data: { type: "notifications", attributes: { message: o.mensagem || "" } } }); } catch (e) {}
  return { envelopeId: id, documentId: doc.id, signerId: sig.id, teste: /sandbox/i.test(HOST), host: HOST };
}
/* 11/12/2026: envelope com vários assinantes, em etapas (ordem de assinatura).
   A Clicksign ignora o "group" na criação do signatário; a ordem é gravada com PATCH do signatário
   enquanto o envelope está em rascunho. Prazo por pessoa não existe na Clicksign: o Integra controla. */
async function enviarEnvelope(o) {
  const token = String(process.env.CLICKSIGN_ACCESS_TOKEN || "").trim();
  if (!token) throw new Error("ClickSign sem chave no servidor.");
  const ok = (r, msg) => { if (r.status < 200 || r.status >= 300) throw new Error(detalhe(r.json, msg)); return r.json && r.json.data; };
  const assinantes = (o.assinantes || []).filter((a) => a && a.email && a.nome);
  if (!assinantes.length) throw new Error("Nenhum assinante com nome e e-mail.");
  const etapas = [...new Set(assinantes.map((a) => Number(a.etapa) || 1))].sort((x, y) => x - y);
  const dias = Math.max(1, Math.min(89, Number(o.prazoDias) || 15));
  const prazo = new Date(Date.now() + dias * 864e5);
  const lembrete = [1, 2, 3, 7, 14].indexOf(Number(o.lembrete)) >= 0 ? Number(o.lembrete) : null;
  const attrsEnv = { name: String(o.nome).slice(0, 180), locale: "pt-BR", auto_close: true, remind_interval: lembrete, block_after_refusal: true,
    deadline_at: prazo.toISOString().slice(0, 10) + "T20:00:00.000-03:00" };
  if (o.metadata) attrsEnv.metadata = o.metadata;
  const env = ok(await click("POST", "/api/v3/envelopes", token, { data: { type: "envelopes", attributes: attrsEnv } }), "A ClickSign não abriu o envelope.");
  const id = env.id;
  const doc = ok(await click("POST", "/api/v3/envelopes/" + id + "/documents", token, { data: { type: "documents", attributes: {
    filename: o.filename, content_base64: "data:application/pdf;base64," + o.base64 } } }), "A ClickSign não guardou o PDF.");
  const saida = [];
  for (const a of assinantes) {
    const cpf = String(a.cpf || "").replace(/\D/g, "");
    // 14/12/2026: a ordem (group) vai na criação do signatário, como no envio de um assinante só; o PATCH
    // separado do group era recusado pela Clicksign ("não gravou a ordem").
    const grupo = etapas.indexOf(Number(a.etapa) || 1) + 1;
    const attrs = { name: String(a.nome).slice(0, 120), email: String(a.email).trim().toLowerCase(), refusable: true, group: grupo,
      communicate_events: { signature_request: "email", signature_reminder: "email", document_signed: "email" } };
    if (cpf.length === 11) Object.assign(attrs, { has_documentation: true, documentation: cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") });
    const sig = ok(await click("POST", "/api/v3/envelopes/" + id + "/signers", token, { data: { type: "signers", attributes: attrs } }), "A ClickSign não cadastrou " + a.nome + ".");
    const rel = { document: { data: { type: "documents", id: doc.id } }, signer: { data: { type: "signers", id: sig.id } } };
    ok(await click("POST", "/api/v3/envelopes/" + id + "/requirements", token, { data: { type: "requirements", attributes: { action: "agree", role: papelApi(a.papel) }, relationships: rel } }), "A ClickSign não gravou o papel de " + a.nome + ".");
    ok(await click("POST", "/api/v3/envelopes/" + id + "/requirements", token, { data: { type: "requirements", attributes: { action: "provide_evidence", auth: "email" }, relationships: rel } }), "A ClickSign não gravou a autenticação de " + a.nome + ".");
    saida.push({ signerId: sig.id, nome: attrs.name, email: attrs.email, papel: a.papel || "", etapa: grupo, prazoDias: Number(a.prazoDias) || null });
  }
  ok(await click("PATCH", "/api/v3/envelopes/" + id, token, { data: { id, type: "envelopes", attributes: { status: "running" } } }), "A ClickSign não ativou o envelope.");
  try { await click("POST", "/api/v3/envelopes/" + id + "/notifications", token, { data: { type: "notifications", attributes: { message: o.mensagem || "" } } }); } catch (e) {}
  return { envelopeId: id, documentId: doc.id, assinantes: saida, prazo: attrsEnv.deadline_at, teste: /sandbox/i.test(HOST), host: HOST };
}

/* Quem já assinou: eventos "sign" do documento (e-mail e data). Situação do envelope junto. */
async function assinaturas(envelopeId, documentId) {
  const token = String(process.env.CLICKSIGN_ACCESS_TOKEN || "").trim();
  const status = await situacaoEnvelope(envelopeId);
  const assinados = [];
  const visualizados = [];
  if (token && documentId) {
    const r = await click("GET", "/api/v3/envelopes/" + encodeURIComponent(envelopeId) + "/documents/" + encodeURIComponent(documentId) + "/events?filter%5Bname%5D=sign", token);
    ((r.json && r.json.data) || []).forEach((ev) => {
      const at = ev.attributes || {}, d = at.data || {}, sg = d.signer || d.user || d;
      const email = String(sg.email || "").toLowerCase();
      if (email) assinados.push({ email, quando: at.created || "" });
    });
    // 21/12/2026: visualização: "signature_started" = o signatário clicou para ver o documento e abriu a assinatura.
    try {
      const v = await click("GET", "/api/v3/envelopes/" + encodeURIComponent(envelopeId) + "/documents/" + encodeURIComponent(documentId) + "/events?filter%5Bname%5D=signature_started", token);
      ((v.json && v.json.data) || []).forEach((ev) => {
        const at = ev.attributes || {}, d = at.data || {}, sg = d.signer || d.user || d;
        const email = String(sg.email || "").toLowerCase();
        if (email) visualizados.push({ email, quando: at.created || "" });
      });
    } catch (e) { /* visualização é extra */ }
  }
  return { status, assinados, visualizados };
}

// Situação do envelope: running (aguardando), closed (assinado), canceled/refused etc.
async function situacaoEnvelope(id) {
  const token = String(process.env.CLICKSIGN_ACCESS_TOKEN || "").trim();
  if (!token || !id) return "";
  const r = await click("GET", "/api/v3/envelopes/" + encodeURIComponent(id), token);
  return r.status === 200 && r.json && r.json.data ? String(r.json.data.attributes && r.json.data.attributes.status || "") : "";
}
/* 11/12/2026: Documentos padrões › "Simular envio": manda um PDF de simulação para assinatura com um único
   signatário, sempre quem está logado (o e-mail vem do login do gateway, nunca da tela). Até 5 por pessoa por dia. */
const simulacoes = new Map();
async function simulacao(req, res, body) {
  const email = String(req.integraEmail || "").trim().toLowerCase();
  if (!email || email.indexOf("@") < 0) return sendJson(res, 401, { error: "Faça login no Integra para simular o envio." });
  if (body.acao === "situacao") {
    const id = String(body.envelopeId || "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 60);
    if (!id) return sendJson(res, 400, { error: "Envelope não informado." });
    const docId = String(body.documentId || "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 60);
    try { const r = await assinaturas(id, docId); return sendJson(res, 200, { ok: true, status: r.status, assinados: r.assinados }); }
    catch (e) { return sendJson(res, 502, { error: "Não foi possível consultar a Clicksign." }); }
  }
  const dia = new Date().toISOString().slice(0, 10);
  const chave = dia + "|" + email;
  const usados = simulacoes.get(chave) || 0;
  if (usados >= 5) return sendJson(res, 429, { error: "Limite de 5 simulações por dia atingido." });
  const b64 = String(body.contentBase64 || "").replace(/^data:application\/pdf;base64,/, "").replace(/\s/g, "");
  if (b64.length < 80 || b64.length > 3000000) return sendJson(res, 400, { error: "O PDF de simulação não pôde ser enviado." });
  const modelo = String(body.modelo || "Documento").replace(/[\\/:*?"<>|]/g, " ").trim().slice(0, 80);
  const nomePessoa = String(body.nomePessoa || "").replace(/[<>]/g, "").trim().slice(0, 120) || email.split("@")[0];
  // Assinantes do modelo: todos recebem no e-mail de quem simula, com "+papel" (nenhum cliente recebe nada).
  const [loc, dom] = email.split("@");
  const slug = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 20) || "assinante";
  const papeis = Array.isArray(body.assinantes) ? body.assinantes.slice(0, 10) : [];
  const usados2 = {};
  const assinantes = papeis.length ? papeis.map((a) => {
    const sl = slug(a && a.papel); usados2[sl] = (usados2[sl] || 0) + 1;
    const tag = sl + (usados2[sl] > 1 ? usados2[sl] : "");
    return { nome: nomePessoa + " (" + String((a && a.papel) || "Assinante").slice(0, 30) + ")", email: loc + "+" + tag + "@" + dom,
      papel: String((a && a.papel) || ""), etapa: Math.max(1, Math.min(9, Number(a && a.etapa) || 1)), prazoDias: Number(a && a.prazoDias) || null };
  }) : [{ nome: nomePessoa, email, papel: "", etapa: 1 }];
  try {
    simulacoes.set(chave, usados + 1);
    const r = await enviarEnvelope({
      nome: "SIMULAÇÃO - " + modelo,
      filename: "Simulacao - " + modelo + ".pdf",
      base64: b64,
      prazoDias: Math.max(1, Math.min(30, Number(body.prazoDias) || 3)),
      lembrete: Number(body.lembrete) || null,
      assinantes,
      mensagem: "Simulação do Integra: este documento não tem valor. Assine para ver como o cliente recebe."
    });
    return sendJson(res, 200, { ok: true, envelopeId: r.envelopeId, documentId: r.documentId, assinantes: r.assinantes, prazo: r.prazo, email, teste: r.teste, host: r.host });
  } catch (e) {
    simulacoes.set(chave, usados);
    return sendJson(res, 502, { error: e && e.message ? e.message : "Falha ao falar com a Clicksign." });
  }
}
/* 15/12/2026: distrato permuta: o ADMINISTRADOR fez as baixas da transferência de valores → ocorrência e e-mail ao cliente. */
/* 20/12/2026: confere no Sienge (só leitura) se a transferência do distrato permuta já foi feita. Qualquer usuário logado
   pode pedir (o pop-up de quem gerou e o do ADM); só conclui o que o Sienge confirma. No máximo a cada 30 min por documento. */
const _ultimaConferencia = new Map();
async function permutaConferir(req, res, body) {
  const quem = String(req.integraEmail || "").trim().toLowerCase();
  if (!quem) return sendJson(res, 401, { error: "Faça login no Integra." });
  const ids = (Array.isArray(body.ids) ? body.ids : []).map((x) => String(x || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80)).filter(Boolean).slice(0, 20);
  if (!ids.length) return sendJson(res, 200, { ok: true, olhados: 0, concluidos: 0, ids: [] });
  const agora = Date.now();
  const livres = ids.filter((id) => !(_ultimaConferencia.get(id) > agora - 30 * 60000));
  livres.forEach((id) => _ultimaConferencia.set(id, agora));
  if (!livres.length) return sendJson(res, 200, { ok: true, olhados: 0, concluidos: 0, ids: [], espera: true });
  try {
    const r = await require("../../lib/distrato-permuta-email").conferirPendentes({ ids: livres });
    return sendJson(res, 200, Object.assign({ ok: true }, r));
  } catch (e) {
    return sendJson(res, 500, { error: String((e && e.message) || e).slice(0, 200) });
  }
}

/* 20/12/2026: "Cliente avisado" no pop-up de quem gerou o distrato permuta (só quem gerou ou administrador). */
async function permutaCiente(req, res, body) {
  const quem = String(req.integraEmail || "").trim().toLowerCase();
  if (!quem) return sendJson(res, 401, { error: "Faça login no Integra." });
  const id = String(body.id || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80);
  if (!id) return sendJson(res, 400, { error: "Documento não informado." });
  try {
    const auth = require("../../lib/integra-auth");
    const T = require("../../lib/dados-servidor").tabela("relacionamento_docs_assinatura");
    const row = await T.obter(id);
    const dono = row && String(row.userEmail || "").trim().toLowerCase() === quem;
    if (!dono && !(await auth.adminDoPedido(req, quem))) return sendJson(res, 403, { error: "Só quem gerou o distrato marca o aviso ao cliente." });
    const cad = (await auth.cadastrosAtivos(quem)) || [];
    const nome = String((cad[0] && (cad[0].nome || cad[0].name)) || "");
    const r = await require("../../lib/distrato-permuta-email").ciente(id, { email: quem, nome }, { tabela: T });
    if (!r.ok) return sendJson(res, r.status || 400, { error: r.erro || "Não foi possível registrar." });
    return sendJson(res, 200, r);
  } catch (e) {
    return sendJson(res, 500, { error: String((e && e.message) || e).slice(0, 200) });
  }
}

async function permutaMovimentada(req, res, body) {
  const quem = String(req.integraEmail || "").trim().toLowerCase();
  if (!quem) return sendJson(res, 401, { error: "Faça login no Integra." });
  const auth = require("../../lib/integra-auth");
  if (!(await auth.adminDoPedido(req, quem))) return sendJson(res, 403, { error: "Só o administrador registra a transferência de valores." });
  const id = String(body.id || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80);
  if (!id) return sendJson(res, 400, { error: "Documento não informado." });
  try {
    const cad = (await auth.cadastrosAtivos(quem)) || [];
    const nome = String((cad[0] && (cad[0].nome || cad[0].name)) || "");
    const r = await require("../../lib/distrato-permuta-email").concluir(id, { email: quem, nome });
    if (!r.ok) return sendJson(res, r.status || 400, { error: r.erro || "Não foi possível registrar." });
    return sendJson(res, 200, r);
  } catch (e) {
    return sendJson(res, 500, { error: String((e && e.message) || e).slice(0, 200) });
  }
}

/* 12/12/2026: documento gerado pelo Integra (Documentos padrões com a assinatura ligada).
   - enviar: abre o envelope com todos os assinantes em etapas (compradores e cônjuges → empresa → testemunhas).
   - atualizar: relê a Clicksign e grava o estado no documento (relacionamento_docs_assinatura.extra.clicksign).
   - lembrar: a Clicksign reenvia o pedido para quem ainda não assinou. */
const emailOk = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e || ""));
async function documentoPadrao(req, res, body) {
  const quem = String(req.integraEmail || "").trim().toLowerCase();
  if (!quem) return sendJson(res, 401, { error: "Faça login no Integra para enviar documentos para assinatura." });
  const limpaId = (v) => String(v || "").replace(/[^A-Za-z0-9-]/g, "").slice(0, 60);
  try {
    if (body.acao === "atualizar") {
      const acomp = require("../../lib/clicksign-acompanha");
      const id = limpaId(body.envelopeId);
      if (!id) return sendJson(res, 400, { error: "Envelope não informado." });
      const r = await acomp.atualizarPorEnvelope(id, { avisar: body.avisar === false ? false : undefined });
      const um = r.find(Boolean);
      return sendJson(res, 200, { ok: true, status: um ? um.status : "", estado: um ? um.estado : null, documentos: r.length });
    }
    // 14/12/2026: PDF do envelope (original ou assinado), entregue pelo servidor; o link da Clicksign não sai daqui.
    if (body.acao === "arquivo") {
      const id = limpaId(body.envelopeId);
      if (!id) return sendJson(res, 400, { error: "Envelope não informado." });
      const rows = await require("../../lib/dados-servidor").tabela("relacionamento_docs_assinatura").listar({ filtros: [["extra->clicksign->>envelopeId", "eq", id]] });
      const cs = rows && rows[0] && rows[0].clicksign;
      if (!cs) return sendJson(res, 404, { error: "Documento não encontrado no Integra." });
      const qual = body.qual === "original" ? "original" : "signed";
      const url = await linkDocumento(id, cs.documentId, qual);
      if (!url) return sendJson(res, 404, { error: qual === "signed" ? "A Clicksign ainda não liberou o PDF assinado por todos." : "PDF não encontrado na Clicksign." });
      const r = await fetch(url);
      if (!r.ok) return sendJson(res, 502, { error: "A Clicksign não entregou o arquivo (" + r.status + ")." });
      const buf = Buffer.from(await r.arrayBuffer());
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Cache-Control", "private, no-store");
      res.end(buf);
      return;
    }
    // 21/12/2026: cancelar o documento na Clicksign (e-mail errado etc.), para reenviar com os dados corrigidos.
    // 23/12/2026: ninguém assinou → qualquer usuário do Integra cancela. Alguém assinou → só o ADMINISTRADOR
    // PRINCIPAL (com confirmação extra); o operador pede pelo "pedir-cancelamento" e o administrador decide no pop-up.
    if (body.acao === "cancelar" || body.acao === "pedir-cancelamento" || body.acao === "recusar-cancelamento") {
      const auth = require("../../lib/integra-auth");
      const cad = (await auth.cadastrosAtivos(quem)) || [];
      const admin = cad.some((x) => auth.ehPerfilAdminPrincipal(x.perfil));
      const id = limpaId(body.envelopeId);
      if (!id) return sendJson(res, 400, { error: "Envelope não informado." });
      const motivo = String(body.motivo || "").replace(/[<>]/g, "").trim().slice(0, 300);
      const T = require("../../lib/dados-servidor").tabela("relacionamento_docs_assinatura");
      const rows = await T.listar({ filtros: [["extra->clicksign->>envelopeId", "eq", id]] });
      const row = rows && rows[0];
      const cs = row && row.clicksign;
      if (!cs || !cs.documentId) return sendJson(res, 404, { error: "Documento não encontrado no Integra." });
      if (cs.status === "canceled") return sendJson(res, 409, { error: "Este documento já está cancelado na Clicksign." });
      if (cs.status === "closed" || cs.concluidoEm) return sendJson(res, 409, { error: "Documento assinado por todos: não dá para cancelar." });
      const em = new Date().toISOString();
      const pedido = cs.pedidoCancelamento && !cs.pedidoCancelamento.decidido ? cs.pedidoCancelamento : null;
      if (body.acao === "recusar-cancelamento") {
        if (!admin) return sendJson(res, 403, { error: "Só o administrador principal decide o pedido de cancelamento." });
        if (!pedido) return sendJson(res, 409, { error: "Não há pedido de cancelamento aberto." });
        await T.gravar(row.id, { clicksign: Object.assign({}, cs, { pedidoCancelamento: Object.assign({}, pedido, { decidido: "recusado", decididoPor: quem, decididoEm: em }) }) }, { merge: true });
        return sendJson(res, 200, { ok: true });
      }
      if (motivo.length < 3) return sendJson(res, 400, { error: "Informe o motivo." });
      // quem assinou, lido agora na Clicksign (se falhar, o que o Integra já sabe)
      let assinados = Array.isArray(cs.assinados) ? cs.assinados : [];
      try { const a = await assinaturas(id, cs.documentId); if (a && Array.isArray(a.assinados)) assinados = a.assinados; } catch (eA) {}
      const regra = regraCancelamento({ assinados: assinados.length, admin, forcar: body.forcar === true });
      if (body.acao === "pedir-cancelamento") {
        if (!assinados.length) return sendJson(res, 409, { error: "Ninguém assinou ainda: você mesmo pode cancelar." });
        if (pedido) return sendJson(res, 409, { error: "O cancelamento já foi pedido e está com o administrador." });
        const novoPedido = { em, por: quem, nome: String(body.nome || "").replace(/[<>]/g, "").slice(0, 80), motivo, assinados: assinados.length };
        await T.gravar(row.id, { clicksign: Object.assign({}, cs, { pedidoCancelamento: novoPedido }) }, { merge: true });
        console.log("[clicksign] cancelamento pedido " + JSON.stringify({ envelopeId: id, por: quem }));
        return sendJson(res, 200, { ok: true, pedido: novoPedido });
      }
      if (regra === "pedir") return sendJson(res, 403, { error: "Alguém já assinou este documento: peça o cancelamento ao administrador principal.", precisaPedir: true, assinados: assinados.length });
      if (regra === "confirmar") return sendJson(res, 409, { error: "Alguém já assinou este documento. Confirme para cancelar mesmo assim.", precisaConfirmar: true });
      const token = String(process.env.CLICKSIGN_ACCESS_TOKEN || "").trim();
      const docId = limpaId(cs.documentId);
      const r = await click("PATCH", "/api/v3/envelopes/" + id + "/documents/" + docId, token, { data: { id: docId, type: "documents", attributes: { status: "canceled" } } });
      if (r.status < 200 || r.status >= 300) return sendJson(res, 502, { error: detalhe(r.json, "A Clicksign não cancelou o documento.") });
      const novo = Object.assign({}, cs, { status: "canceled", canceladoEm: em, canceladoPor: quem, motivoCancelamento: motivo, atualizadoEm: em });
      if (pedido) novo.pedidoCancelamento = Object.assign({}, pedido, { decidido: "cancelado", decididoPor: quem, decididoEm: em });
      await T.gravar(row.id, { clicksign: novo }, { merge: true });
      console.log("[clicksign] documento cancelado " + JSON.stringify({ envelopeId: id, por: quem, admin, assinados: assinados.length }));
      return sendJson(res, 200, { ok: true, status: "canceled", canceladoEm: em });
    }
    if (body.acao === "lembrar") {
      const token = String(process.env.CLICKSIGN_ACCESS_TOKEN || "").trim();
      const id = limpaId(body.envelopeId);
      if (!id) return sendJson(res, 400, { error: "Envelope não informado." });
      const r = await click("POST", "/api/v3/envelopes/" + id + "/notifications", token, { data: { type: "notifications", attributes: { message: "Lembrete: o documento está aguardando a sua assinatura." } } });
      if (r.status < 200 || r.status >= 300) return sendJson(res, 502, { error: detalhe(r.json, "A Clicksign não reenviou o lembrete.") });
      return sendJson(res, 200, { ok: true });
    }
    let b64 = String(body.contentBase64 || "").replace(/^data:application\/pdf;base64,/, "").replace(/\s/g, "");
    // 17/12/2026: aditamento aprovado pelo ADMINISTRADOR PRINCIPAL: o PDF já foi gerado pelo operador e está guardado no
    // documento (relacionamento_docs_assinatura). Só o principal envia por aqui, e só arquivo do storage do Integra.
    if (!b64 && body.docId) {
      const auth = require("../../lib/integra-auth");
      const cad = (await auth.cadastrosAtivos(quem)) || [];
      if (!cad.some((x) => auth.ehPerfilAdminPrincipal(x.perfil))) return sendJson(res, 403, { error: "Só o administrador principal envia o documento aprovado." });
      const docId = String(body.docId).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80);
      const rows = docId ? await require("../../lib/dados-servidor").tabela("relacionamento_docs_assinatura").listar({ filtros: [["id", "eq", docId]] }) : [];
      const row = rows && rows[0];
      if (!row) return sendJson(res, 404, { error: "Documento do pedido não encontrado no Integra." });
      if (row.clicksign && row.clicksign.envelopeId) return sendJson(res, 409, { error: "Este documento já foi enviado para a Clicksign (envelope " + row.clicksign.envelopeId + ")." });
      // 17/12/2026: o PDF agora fica no Supabase Storage (bucket "arquivos"); o pdfUrl é o link /arquivo?p=assinaturas/…
      // (ou o caminho). Só arquivo da pasta assinaturas/; link antigo do Firebase continua valendo.
      const url = String(row.pdfUrl || row.pdf_url || "");
      const DadosBase = require("../../js/nucleo/dados-base.js");
      const caminho = String(DadosBase.caminhoStorage(url) || "");
      if (!caminho || !/^assinaturas\/[^/]+\.pdf$/i.test(caminho)) return sendJson(res, 400, { error: "O PDF do pedido não ficou guardado. Peça ao operador para gerar o pedido de novo." });
      let buf = null;
      try {
        const { supabaseAdmin } = require("../../lib/supabase-admin");
        const r = await supabaseAdmin().storage.from("arquivos").download(DadosBase.chaveStorage(caminho));
        if (!r.error && r.data) buf = Buffer.from(await r.data.arrayBuffer());
      } catch (e) { buf = null; }
      if (!buf) {
        let host = "";
        try { host = new URL(url).hostname; } catch (e) { host = ""; }
        if (host !== "firebasestorage.googleapis.com") return sendJson(res, 502, { error: "Não consegui ler o PDF guardado do pedido. Peça ao operador para gerar o pedido de novo." });
        const rf = await fetch(url);
        if (!rf.ok) return sendJson(res, 502, { error: "Não consegui ler o PDF guardado (" + rf.status + ")." });
        buf = Buffer.from(await rf.arrayBuffer());
      }
      b64 = buf.toString("base64");
    }
    if (b64.length < 80 || b64.length > 6000000) return sendJson(res, 400, { error: "O PDF do documento não pôde ser enviado." });
    const lista = Array.isArray(body.assinantes) ? body.assinantes.slice(0, 21) : [];
    if (!lista.length || lista.length > 20) return sendJson(res, 400, { error: "Informe de 1 a 20 assinantes." });
    const vistos = {};
    const assinantes = [];
    for (const a of lista) {
      const email = String((a && a.email) || "").trim().toLowerCase();
      const nome = String((a && a.nome) || "").replace(/[<>]/g, "").trim().slice(0, 120);
      if (!nome || !emailOk(email)) return sendJson(res, 400, { error: "Assinante sem nome ou com e-mail inválido: " + (nome || email || "?") + "." });
      if (vistos[email]) return sendJson(res, 400, { error: "O e-mail " + email + " aparece duas vezes. Cada assinante precisa de um e-mail próprio." });
      vistos[email] = 1;
      assinantes.push({ nome, email, papel: String(a.papel || "").slice(0, 40), etapa: Math.max(1, Math.min(9, Number(a.etapa) || 1)),
        prazoDias: Number(a.prazoDias) || null, cpf: String(a.cpf || "").replace(/\D/g, "").slice(0, 14) });
    }
    const nome = String(body.nome || "Documento").replace(/[\\/:*?"<>|]/g, " ").trim().slice(0, 180);
    let filename = String(body.filename || nome + ".pdf").replace(/[\\/]/g, " ").trim();
    if (!/\.pdf$/i.test(filename)) filename += ".pdf";
    const r = await enviarEnvelope({ nome, filename, base64: b64, prazoDias: Math.max(1, Math.min(89, Number(body.prazoDias) || 15)),
      lembrete: Number(body.lembrete) || null, assinantes,
      mensagem: String(body.mensagem || "Moura Leite: documento para a sua assinatura digital.").slice(0, 400) });
    return sendJson(res, 200, { ok: true, envelopeId: r.envelopeId, documentId: r.documentId, assinantes: r.assinantes, prazo: r.prazo, teste: r.teste, host: r.host, por: quem });
  } catch (e) {
    return sendJson(res, 502, { error: e && e.message ? e.message : "Falha ao falar com a Clicksign." });
  }
}

/* Link do arquivo do documento (original ou assinado), para guardar o assinado no Sienge. */
async function linkDocumento(envelopeId, documentId, tipo) {
  const token = String(process.env.CLICKSIGN_ACCESS_TOKEN || "").trim();
  if (!token || !envelopeId || !documentId) return "";
  const r = await click("GET", "/api/v3/envelopes/" + encodeURIComponent(envelopeId) + "/documents/" + encodeURIComponent(documentId), token);
  const d = r.json && r.json.data;
  const files = (d && d.links && d.links.files) || (d && d.attributes && d.attributes.links && d.attributes.links.files) || {};
  return String(files[tipo || "signed"] || "");
}

module.exports.linkDocumento = linkDocumento;
module.exports.regraCancelamento = regraCancelamento;
module.exports.click = click;
module.exports.enviarParaAssinatura = enviarParaAssinatura;
module.exports.situacaoEnvelope = situacaoEnvelope;
module.exports.enviarEnvelope = enviarEnvelope;
module.exports.assinaturas = assinaturas;
module.exports.HOST = HOST;
