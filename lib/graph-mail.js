const https = require("https");

function graphMailConfigured() {
  const secret = String(process.env.GRAPH_CLIENT_SECRET || "").trim();
  if (String(process.env.GRAPH_MAIL_ENABLED || "true").toLowerCase() === "false") return false;
  return !!(process.env.GRAPH_TENANT_ID && process.env.GRAPH_CLIENT_ID && secret && process.env.GRAPH_MAILBOX);
}

function request(method, url, headers, body) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request({
      hostname: u.hostname,
      path: u.pathname + u.search,
      method,
      headers
    }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

async function graphToken() {
  const form = new URLSearchParams({
    client_id: process.env.GRAPH_CLIENT_ID,
    client_secret: process.env.GRAPH_CLIENT_SECRET,
    scope: "https://graph.microsoft.com/.default",
    grant_type: "client_credentials"
  }).toString();
  const res = await request(
    "POST",
    "https://login.microsoftonline.com/" + process.env.GRAPH_TENANT_ID + "/oauth2/v2.0/token",
    { "Content-Type": "application/x-www-form-urlencoded", "Content-Length": Buffer.byteLength(form) },
    form
  );
  let json = {};
  try { json = JSON.parse(res.body); } catch (e) {}
  if (!json.access_token) {
    const desc = String(json.error_description || "");
    const cod = (desc.match(/AADSTS\d+/) || [""])[0];
    const DICAS = {
      AADSTS7000215: "o segredo do aplicativo (GRAPH_CLIENT_SECRET) está errado; confira se foi copiado o VALOR do segredo, não o ID do segredo",
      AADSTS7000222: "o segredo do aplicativo (GRAPH_CLIENT_SECRET) expirou; gere outro no Entra e atualize na Vercel",
      AADSTS700016: "o aplicativo (GRAPH_CLIENT_ID) não foi encontrado nesse tenant; confira o ID do aplicativo",
      AADSTS90002: "o tenant (GRAPH_TENANT_ID) não foi encontrado"
    };
    const dica = DICAS[cod] || "";
    const err = new Error((json.error || "Falha ao autenticar o aplicativo de e-mail") + (cod ? " (" + cod + (dica ? ": " + dica : "") + ")" : ""));
    err.status = res.status;
    err.detail = desc.split("\n")[0].slice(0, 280);
    console.warn("[graph-mail] token recusado:", res.status, json.error || "", cod);
    throw err;
  }
  return json.access_token;
}

function addrList(value) {
  return String(value || "")
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((address) => ({ emailAddress: { address } }));
}

/* Caixas de onde o Integra pode enviar: a padrão (GRAPH_MAILBOX) e as extras de GRAPH_MAILBOXES_EXTRAS
   (lista separada por vírgula na Vercel). Pedir outra caixa dá erro, para ninguém enviar em nome de qualquer
   pessoa da empresa só mudando o template. */
function caixasPermitidas() {
  const padrao = String(process.env.GRAPH_MAILBOX || "").trim().toLowerCase();
  const extras = String(process.env.GRAPH_MAILBOXES_EXTRAS || "").toLowerCase().split(/[\s,;]+/).filter(Boolean);
  return [padrao].concat(extras).filter((e, i, a) => e && a.indexOf(e) === i);
}

function caixaDeEnvio(pedida) {
  const padrao = String(process.env.GRAPH_MAILBOX || "").trim();
  const alvo = String(pedida || "").trim().toLowerCase();
  if (!alvo || alvo === padrao.toLowerCase()) return padrao;
  if (caixasPermitidas().indexOf(alvo) < 0) {
    const err = new Error("A caixa " + alvo + " não está liberada para envio (GRAPH_MAILBOXES_EXTRAS).");
    err.status = 403;
    throw err;
  }
  return alvo;
}

function erroGraph(res, prefixo) {
  // A mensagem leva o código da Microsoft (ex.: ErrorAccessDenied, MailboxNotEnabledForRESTAPI) para dar para
  // saber o que pedir à TI. E-mails no texto da Microsoft viram <e-mail> para não ficarem gravados no registro.
  let codigo = "";
  try {
    const j = JSON.parse(res.body || "{}");
    codigo = [j.error && j.error.code, j.error && j.error.message].filter(Boolean).join(": ");
  } catch (e) {}
  codigo = codigo.replace(/[\w.+-]+@[\w.-]+/g, "<e-mail>").slice(0, 160);
  const err = new Error((prefixo || "Falha ao enviar e-mail") + " (HTTP " + res.status + (codigo ? " · " + codigo : "") + ")");
  err.status = res.status;
  err.detail = String(res.body || "").slice(0, 400);
  return err;
}

function requestBinario(method, url, headers, bodyBuf) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request({
      hostname: u.hostname,
      path: u.pathname + u.search,
      method,
      headers
    }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    if (bodyBuf && bodyBuf.length) req.write(bodyBuf);
    req.end();
  });
}

function tamanhoAnexo(a) {
  try { return Buffer.from(String(a && a.contentBytes || ""), "base64").length; } catch (e) { return 0; }
}

/* Anexos grandes: cria rascunho, sobe cada arquivo por sessão de upload e envia.
   O sendMail com contentBytes no JSON só aguenta ~3–4 MB no pedido inteiro. */
async function sendMailComUpload(mailbox, access, message, anexos) {
  const base = "https://graph.microsoft.com/v1.0/users/" + encodeURIComponent(mailbox);
  const criar = await request(
    "POST",
    base + "/messages",
    {
      Authorization: "Bearer " + access,
      "Content-Type": "application/json"
    },
    JSON.stringify(message)
  );
  if (criar.status !== 201 && criar.status !== 200) throw erroGraph(criar, "Falha ao criar o rascunho do e-mail");
  let draft = {};
  try { draft = JSON.parse(criar.body || "{}"); } catch (e) {}
  const draftId = String(draft.id || "");
  if (!draftId) throw new Error("O Graph não devolveu o id do rascunho.");

  try {
    for (const a of anexos) {
      const bytes = Buffer.from(String(a.contentBytes || ""), "base64");
      const sessao = await request(
        "POST",
        base + "/messages/" + encodeURIComponent(draftId) + "/attachments/createUploadSession",
        {
          Authorization: "Bearer " + access,
          "Content-Type": "application/json"
        },
        JSON.stringify({
          AttachmentItem: {
            attachmentType: "file",
            name: a.name || "anexo",
            size: bytes.length,
            contentType: a.contentType || "application/octet-stream"
          }
        })
      );
      if (sessao.status !== 201 && sessao.status !== 200) throw erroGraph(sessao, "Falha ao abrir upload do anexo " + (a.name || ""));
      let up = {};
      try { up = JSON.parse(sessao.body || "{}"); } catch (e) {}
      const uploadUrl = String(up.uploadUrl || "");
      if (!uploadUrl) throw new Error("O Graph não devolveu a URL de upload do anexo " + (a.name || "") + ".");
      // Fragmentos de 3.125 MB (múltiplo de 320 KiB), exigência da sessão de upload do Graph.
      const passo = 320 * 1024 * 10;
      for (let ini = 0; ini < bytes.length; ini += passo) {
        const fim = Math.min(ini + passo, bytes.length) - 1;
        const fatia = bytes.subarray(ini, fim + 1);
        const put = await requestBinario(
          "PUT",
          uploadUrl,
          {
            "Content-Length": String(fatia.length),
            "Content-Range": "bytes " + ini + "-" + fim + "/" + bytes.length,
            "Content-Type": "application/octet-stream"
          },
          fatia
        );
        if (put.status !== 200 && put.status !== 201 && put.status !== 202) {
          throw erroGraph(put, "Falha ao enviar o anexo " + (a.name || ""));
        }
      }
    }
    const envio = await request(
      "POST",
      base + "/messages/" + encodeURIComponent(draftId) + "/send",
      { Authorization: "Bearer " + access },
      ""
    );
    if (envio.status !== 202 && envio.status !== 200) throw erroGraph(envio, "Falha ao enviar o e-mail");
  } catch (e) {
    try {
      await request(
        "DELETE",
        base + "/messages/" + encodeURIComponent(draftId),
        { Authorization: "Bearer " + access },
        ""
      );
    } catch (e2) {}
    throw e;
  }
}

async function sendMail(opts) {
  // opts.from: caixa de envio (vazia = GRAPH_MAILBOX). Conferida antes de pedir o token.
  const mailbox = caixaDeEnvio(opts && opts.from);
  const access = await graphToken();
  const html = opts && opts.html;
  const anexos = (Array.isArray(opts && opts.attachments) ? opts.attachments : [])
    .filter((a) => a && a.contentBytes)
    .map((a) => ({
      "@odata.type": "#microsoft.graph.fileAttachment",
      name: a.name || "anexo",
      contentType: a.contentType || "application/octet-stream",
      contentBytes: a.contentBytes,
      contentId: a.contentId || undefined,
      isInline: !!a.isInline
    }));
  const message = {
    subject: (opts && opts.subject) || "",
    body: { contentType: html ? "HTML" : "Text", content: html || (opts && opts.text) || "" },
    toRecipients: addrList(opts && opts.to),
    ccRecipients: addrList(opts && opts.cc)
  };
  if (opts && opts.bcc) message.bccRecipients = addrList(opts.bcc);
  // Confirmações pedidas ao servidor e ao leitor do destinatário. Chegam como e-mails na caixa de envio
  // ("Entregue:", "Lida:"...) e são lidas por listarMensagens (precisa da permissão Application Mail.Read).
  if (opts && opts.replyTo) message.replyTo = addrList(opts.replyTo);
  if (opts && opts.confirmarEntrega) message.isDeliveryReceiptRequested = true;
  if (opts && opts.confirmarLeitura) message.isReadReceiptRequested = true;

  const totalBytes = anexos.reduce((s, a) => s + tamanhoAnexo(a), 0);
  // Acima de ~2,5 MB o JSON do sendMail estoura o teto do Graph; sobe por rascunho + sessão de upload.
  if (anexos.length && totalBytes > 2.5 * 1024 * 1024) {
    // Imagens no corpo (assinatura, contentId) vão no próprio rascunho: a sessão de upload não as deixa "inline".
    const noCorpo = anexos.filter((a) => a.isInline && a.contentId);
    if (noCorpo.length) message.attachments = noCorpo;
    return sendMailComUpload(mailbox, access, message, anexos.filter((a) => !(a.isInline && a.contentId)));
  }

  if (anexos.length) message.attachments = anexos;
  const payload = JSON.stringify({ message, saveToSentItems: true });
  const res = await request(
    "POST",
    "https://graph.microsoft.com/v1.0/users/" + encodeURIComponent(mailbox) + "/sendMail",
    {
      Authorization: "Bearer " + access,
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(payload)
    },
    payload
  );
  if (res.status !== 202 && res.status !== 200) throw erroGraph(res, "Falha ao enviar e-mail");
}

/* Mensagens da caixa de entrada recebidas a partir de "desde" (ISO), só os campos para casar as confirmações.
   Precisa da permissão "Application Mail.Read" no escopo da caixa. Devolve até "limite" mensagens. */
async function listarMensagens(caixa, desde, limite) {
  const mailbox = caixaDeEnvio(caixa);
  const access = await graphToken();
  const max = Math.max(1, Math.min(Number(limite) || 500, 2000));
  const filtro = encodeURIComponent("receivedDateTime ge " + new Date(desde).toISOString());
  let url = "https://graph.microsoft.com/v1.0/users/" + encodeURIComponent(mailbox) + "/mailFolders/inbox/messages"
    + "?$filter=" + filtro + "&$select=id,subject,from,receivedDateTime,bodyPreview&$orderby=receivedDateTime%20desc&$top=100";
  const out = [];
  while (url && out.length < max) {
    const res = await request("GET", url, { Authorization: "Bearer " + access, Prefer: 'outlook.body-content-type="text"' });
    if (res.status !== 200) {
      let codigo = "";
      try { const j = JSON.parse(res.body || "{}"); codigo = [j.error && j.error.code, j.error && j.error.message].filter(Boolean).join(": "); } catch (e) {}
      const err = new Error("Falha ao ler a caixa " + mailbox + " (HTTP " + res.status + (codigo ? " · " + codigo.replace(/[\w.+-]+@[\w.-]+/g, "<e-mail>").slice(0, 160) : "") + ")");
      err.status = res.status;
      throw err;
    }
    const j = JSON.parse(res.body || "{}");
    (j.value || []).forEach((m) => out.push(m));
    url = j["@odata.nextLink"] || "";
  }
  return out.slice(0, max);
}


/** Texto de uma mensagem recebida: só a parte nova (uniqueBody, sem o e-mail citado) em texto simples.
    Usado para guardar a resposta do cliente ao e-mail da Central. */
async function lerTextoMensagem(caixa, id) {
  const mailbox = caixaDeEnvio(caixa);
  const access = await graphToken();
  const url = "https://graph.microsoft.com/v1.0/users/" + encodeURIComponent(mailbox) + "/messages/" + encodeURIComponent(id)
    + "?$select=uniqueBody,body";
  const res = await request("GET", url, { Authorization: "Bearer " + access, Prefer: 'outlook.body-content-type="text"' });
  if (res.status !== 200) {
    const err = new Error("Falha ao ler a mensagem (HTTP " + res.status + ")");
    err.status = res.status;
    throw err;
  }
  const j = JSON.parse(res.body || "{}");
  const unico = j.uniqueBody && j.uniqueBody.content ? String(j.uniqueBody.content) : "";
  return unico.trim() ? unico : String((j.body && j.body.content) || "");
}

async function mailboxReadable() {
  const access = await graphToken();
  const mailbox = String(process.env.GRAPH_MAILBOX || "").trim();
  const res = await request(
    "GET",
    "https://graph.microsoft.com/v1.0/users/" + encodeURIComponent(mailbox) + "/mailFolders/inbox?$select=displayName",
    { Authorization: "Bearer " + access }
  );
  if (res.status !== 200) {
    const err = new Error("Falha ao ler a caixa");
    err.status = res.status;
    err.detail = String(res.body || "").slice(0, 400);
    throw err;
  }
  return true;
}

function erroGraph(res, oque) {
  let codigo = "";
  try { const j = JSON.parse(res.body || "{}"); codigo = [j.error && j.error.code, j.error && j.error.message].filter(Boolean).join(": "); } catch (e) {}
  const err = new Error(oque + " (HTTP " + res.status + (codigo ? " · " + codigo.replace(/[\w.+-]+@[\w.-]+/g, "<e-mail>").slice(0, 160) : "") + ")");
  err.status = res.status;
  return err;
}

/* GET de um caminho da caixa (ex.: "/mailFolders/sentitems/messages?$top=1"), com paginação até "limite" itens
   quando a resposta tem "value". Só caixas liberadas (caixasPermitidas). */
async function graphGetCaixa(caixa, caminho, limite) {
  const mailbox = caixaDeEnvio(caixa);
  const access = await graphToken();
  let url = "https://graph.microsoft.com/v1.0/users/" + encodeURIComponent(mailbox) + caminho;
  const max = Math.max(1, Math.min(Number(limite) || 1, 5000));
  const itens = [];
  let unico = null;
  while (url) {
    const res = await request("GET", url, { Authorization: "Bearer " + access, Prefer: 'outlook.body-content-type="text"' });
    if (res.status !== 200) throw erroGraph(res, "Falha ao ler " + caminho.split("?")[0] + " da caixa " + mailbox);
    const j = JSON.parse(res.body || "{}");
    if (!Array.isArray(j.value)) { unico = j; break; }
    j.value.forEach((m) => itens.push(m));
    url = itens.length < max ? (j["@odata.nextLink"] || "") : "";
  }
  return unico || itens.slice(0, max);
}

/* Responde a uma mensagem recebida mantendo a conversa no Outlook (POST /messages/{id}/reply).
   html: o texto da resposta (vai acima do e-mail citado). Usa a permissão Mail.Send, a mesma do sendMail. */
async function responderMensagem(caixa, id, html) {
  const mailbox = caixaDeEnvio(caixa);
  const access = await graphToken();
  const payload = JSON.stringify({ comment: String(html || "") });
  const res = await request(
    "POST",
    "https://graph.microsoft.com/v1.0/users/" + encodeURIComponent(mailbox) + "/messages/" + encodeURIComponent(id) + "/reply",
    { Authorization: "Bearer " + access, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) },
    payload
  );
  if (res.status !== 202 && res.status !== 200) throw erroGraph(res, "Falha ao responder o e-mail");
  return true;
}

module.exports = { graphToken, graphMailConfigured, sendMail, mailboxReadable, caixasPermitidas, listarMensagens, lerTextoMensagem, caixaDeEnvio, graphGetCaixa, responderMensagem };
