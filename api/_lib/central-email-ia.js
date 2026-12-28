/* Central de Comunicados › Criar evento (18/12/2026): a IA (Claude) monta o e-mail em HTML a partir da descrição
   da campanha ou do evento (ex.: Black Friday, boas-vindas na compra, parabéns na quitação).
   Devolve { assunto, html, corpo }: o HTML vai limpo (sem script, eventos ou links javascript) e usa as variáveis
   {{...}} da Central; o servidor do envio troca as variáveis pelos dados de cada cliente.
   Rota com login do Integra (ROTAS_COM_LOGIN no gateway); só o administrador. Nada de dado de cliente vai para a IA. */
"use strict";
const { adminDoPedido } = require("../../lib/integra-auth");
const Modelos = require("../../lib/claude-modelos");
const modelos = require("../../js/nucleo/central-email-modelos.js");

function responder(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(data));
}
function lerBody(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on("data", (c) => { n += c.length; if (n > 200000) { reject(new Error("Pedido grande demais.")); req.destroy(); return; } chunks.push(c); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch (e) { reject(new Error("Pedido inválido.")); } });
    req.on("error", reject);
  });
}
const curto = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);

const ESQUEMA = {
  type: "object", additionalProperties: false, required: ["assunto", "html", "corpo"],
  properties: { assunto: { type: "string" }, html: { type: "string" }, corpo: { type: "string" } }
};

const TIPOS = {
  compra: "Boas-vindas na compra do lote (onboarding). Mostre uma linha do tempo com as etapas: Compra (hoje, destacada), Pagamento das parcelas, Obras e infraestrutura, Escritura, Quitado. Dê orientações curtas para as próximas etapas (manter os boletos em dia, acompanhar as obras, canais de atendimento).",
  quitacao: "Parabéns pela quitação do lote (último pagamento feito). Mostre a linha do tempo completa (Compra, Pagamento das parcelas, Obras e infraestrutura, Escritura, Quitado), com todas as etapas concluídas e Quitado em destaque. Explique os próximos passos (termo de quitação e escritura).",
  campanha: "Campanha de marketing ou comunicado para clientes.",
  suspensao: "Aviso formal de suspensão de contrato. Tom sério e respeitoso, sem promessas.",
  cec: "Comunicação formal de efetivação do cancelamento do contrato (fim do prazo da notificação extrajudicial). Tom sério e respeitoso, sem promessas."
};

const SISTEMA = [
  "Você cria e-mails em HTML para a Moura Leite Loteamentos (loteadora do interior de São Paulo), em português do Brasil.",
  "Regras do HTML (vai para Outlook, Gmail e celular):",
  "- Layout com <table> (role=\"presentation\"), largura máxima 600px, centralizado, todo o estilo em linha (style=\"...\"). Nada de <style>, <script>, formulários, iframes, eventos on* ou JavaScript.",
  "- Fonte Arial/Helvetica, texto de 14 a 16px, botões feitos com tabela e link.",
  "- Imagens: só o logo da empresa em https://integra-mouraleite.vercel.app/assets/marca/logo%20branca.png (fundo escuro) ou https://integra-mouraleite.vercel.app/assets/marca/logo%20moura%20leite%20loteamentos.png (fundo claro). Nenhuma outra imagem externa.",
  "- Cores padrão da Moura Leite: verde #105436 (principal), verde claro #e8f3ec, dourado #c9a227 (destaque), cinza #1f2937 no texto. Se o pedido trouxer outras cores, use as do pedido.",
  "- Use as variáveis entre chaves duplas exatamente assim, sem inventar outras: {{saudacao}} (Bom dia/Boa tarde), {{primeiro_nome}}, {{nome}}, {{unidade}}, {{empreendimento}}, {{cidade}}, {{data_compra}}, {{data_quitacao}}, {{botao_whatsapp}} (botão Fale com a Moura Leite), {{qr_code}} (QR Code da Central).",
  "- Comece com {{saudacao}}, {{primeiro_nome}}. Termine com os canais de atendimento ({{botao_whatsapp}}) e a assinatura Moura Leite Loteamentos.",
  "- Não prometa descontos, prazos ou condições que não estejam no pedido. Se o pedido citar um desconto, escreva exatamente como pedido.",
  "Devolva: assunto (até 80 caracteres, sem variáveis de dados sensíveis), html (o documento do e-mail, só o conteúdo do <body>) e corpo (a mesma mensagem em texto simples, com as variáveis, para quem não abre HTML)."
].join("\n");

module.exports = async function handler(req, res) {
  if (String(req.method || "").toUpperCase() !== "POST") return responder(res, 405, { error: "Somente POST." });
  const email = String(req.integraEmail || "").toLowerCase();
  if (!email) return responder(res, 401, { error: "Faça login no Integra." });
  if (!(await adminDoPedido(req, email))) return responder(res, 403, { error: "Só o administrador cria templates com IA." });
  let body;
  try { body = await lerBody(req); } catch (e) { return responder(res, 400, { error: e.message }); }
  const descricao = curto(body && body.descricao, 3000);
  const tipo = TIPOS[body && body.tipo] ? body.tipo : "campanha";
  const cores = curto(body && body.cores, 300);
  const anterior = String((body && body.htmlAnterior) || "").slice(0, 60000);
  const ajuste = curto(body && body.ajuste, 1500);
  if (!descricao && !anterior) return responder(res, 400, { error: "Descreva o e-mail que você quer." });
  if (!process.env.ANTHROPIC_API_KEY) return responder(res, 503, { error: "IA não configurada." });
  const pedido = ["Tipo: " + TIPOS[tipo], descricao ? "Pedido: " + descricao : "", cores ? "Cores pedidas: " + cores : "Cores: padrão da Moura Leite."];
  if (anterior && ajuste) pedido.push("HTML atual (ajuste este, mantendo o que não foi pedido para mudar):\n" + anterior, "Ajuste pedido: " + ajuste);
  try {
    const Anthropic = require("@anthropic-ai/sdk");
    const A = Anthropic.default || Anthropic;
    const api = new A({ maxRetries: 1, timeout: 120000 });
    const mp = (await Modelos.para("central_email_template")).p;
    const resp = await api.beta.messages.create({
      ...mp, max_tokens: 16000,
      output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMA } },
      system: SISTEMA,
      messages: [{ role: "user", content: pedido.filter(Boolean).join("\n\n") }]
    });
    await require("../../lib/claude-uso").registrar("central_email_template", resp.usage, resp.model || mp.model);
    if (resp.stop_reason === "refusal") return responder(res, 422, { error: "A IA não criou este e-mail. Reescreva o pedido." });
    if (resp.stop_reason === "max_tokens") return responder(res, 422, { error: "O e-mail ficou grande demais. Peça uma versão mais curta." });
    let j = null;
    try { j = JSON.parse((resp.content || []).filter((b) => b.type === "text").map((b) => b.text).join("")); } catch (e) { j = null; }
    const html = modelos.limparHtml(String((j && j.html) || ""));
    if (!html.trim()) return responder(res, 502, { error: "A IA não devolveu o HTML. Tente de novo." });
    return responder(res, 200, { assunto: curto(j.assunto, 120), html, corpo: String(j.corpo || "").slice(0, 8000) });
  } catch (e) {
    console.warn("[central-email-ia] " + String(e && e.message || e).slice(0, 200));
    return responder(res, 502, { error: "Não foi possível criar o e-mail agora." });
  }
};
