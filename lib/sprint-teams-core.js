/* 30/12/2026 (pedido do Israel): Sprint Diário postado no chat Cobrança do Teams pelo fluxo do Power Automate
   (webhook em TEAMS_SPRINT_WEBHOOK, só no servidor). Aqui só a montagem do cartão, sem rede. */

/** Converte o *negrito* do texto padrão do Sprint (estilo WhatsApp/Teams) para **negrito** do cartão adaptável. */
function negrito(linha) {
  return String(linha || "").replace(/\*([^*\n]+)\*/g, "**$1**");
}

/** Cartão adaptável a partir do texto padrão do Sprint. A 1ª linha vira o título; linha em branco separa blocos. */
function montarCartao(texto, linkPdf, rotulo) {
  const linhas = String(texto || "").replace(/\r/g, "").split("\n");
  const titulo = negrito(linhas.shift() || "Sprint Diário").replace(/\*\*/g, "");
  const blocos = [];
  let atual = [];
  linhas.forEach((l) => {
    if (!l.trim()) { if (atual.length) blocos.push(atual); atual = []; } else atual.push(l);
  });
  if (atual.length) blocos.push(atual);
  const body = [{ type: "TextBlock", text: titulo, weight: "Bolder", size: "Medium", wrap: true }];
  blocos.forEach((b, i) => {
    body.push({ type: "TextBlock", text: b.map(negrito).join("\n\n"), wrap: true, spacing: i ? "Medium" : "Small", separator: i > 0 });
  });
  const card = { $schema: "http://adaptivecards.io/schemas/adaptive-card.json", type: "AdaptiveCard", version: "1.4", body };
  if (linkPdf) card.actions = [{ type: "Action.OpenUrl", title: rotulo || "📄 Abrir o PDF do Sprint", url: linkPdf }];
  return card;
}

/** Corpo do POST para o webhook do Teams (formato que o gatilho "solicitação de webhook do Teams" espera). */
function corpoWebhook(texto, linkPdf, rotulo) {
  return { type: "message", attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", contentUrl: null, content: montarCartao(texto, linkPdf, rotulo) }] };
}

/** Aviso das 9h: em dia útil, a partir das 9h (SP), se o relatório da Webro de hoje não subiu e o aviso ainda não saiu. */
function deveAvisarWebro({ diaUtil, horaSP, diaRelatorio, hoje, avisadoEm, sprintEm }) {
  if (!diaUtil || horaSP < 9) return false;
  if (diaRelatorio === hoje || sprintEm === hoje || avisadoEm === hoje) return false;
  return true;
}
function textoAvisoWebro(dataBr) {
  return "⏰ *Sprint Diário - " + dataBr + "*\nPrecisamos do relatório de comissão da Webro para gerar o Sprint diário. Assim que ele subir em Recebimentos Webro, o Sprint sai aqui automaticamente.";
}

module.exports = { negrito, montarCartao, corpoWebhook, deveAvisarWebro, textoAvisoWebro };
