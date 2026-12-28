/* 17/12/2026: Anexos: classificação do documento pela leitura da 1ª página (Claude, imagem).
   A tela manda a 1ª página (JPEG/PNG em data URL), as TAGs ativas e as pessoas do contrato (id e nome).
   Devolve a TAG (só uma das enviadas, ou vazio), as pessoas que aparecem no documento e a data do documento.
   Substitui o /api/ocr/classify, que não existe no Integra: sem leitura, a memória de TAGs casava
   qualquer página A4 com a última TAG confirmada (tudo virava "comprovante de endereço"). */
const Modelos = require("../../lib/claude-modelos");

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(data));
}
function lerBody(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => { const raw = Buffer.concat(chunks).toString("utf8"); try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(new Error("Pedido inválido.")); } });
    req.on("error", reject);
  });
}

module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") return sendJson(res, 204, {});
  if (req.method !== "POST") return sendJson(res, 405, { error: "Somente POST." });
  if (!String(req.integraEmail || "").trim()) return sendJson(res, 401, { error: "Faça login no Integra." });
  let body;
  try { body = await lerBody(req); } catch (e) { return sendJson(res, 400, { error: "Pedido inválido." }); }
  const m = /^data:(image\/(?:jpeg|png));base64,(.+)$/s.exec(String((body && body.image_data) || ""));
  if (!m) return sendJson(res, 400, { error: "Envie a 1ª página como imagem (JPEG ou PNG)." });
  if (m[2].length > 6.5 * 1024 * 1024) { console.warn("[anexos-classificar] imagem grande demais"); return sendJson(res, 400, { error: "Imagem grande demais." }); }
  const tags = [...new Set((Array.isArray(body.tags) ? body.tags : []).map((t) => String(t || "").trim().slice(0, 80)).filter(Boolean))].slice(0, 80);
  if (!tags.length) return sendJson(res, 400, { error: "Sem TAGs ativas." });
  const pessoas = (Array.isArray(body.pessoas) ? body.pessoas : []).slice(0, 12)
    .map((p) => ({ id: String((p && p.id) || "").replace(/[^\w-]/g, "").slice(0, 20), nome: String((p && p.nome) || "").slice(0, 120), papel: String((p && p.papel) || "").slice(0, 40) }))
    .filter((p) => p.id && p.nome);
  const schema = { type: "object", additionalProperties: false, required: ["tag", "certeza", "pessoas", "nome_no_documento", "data_documento", "resumo"], properties: {
    tag: { type: "string", enum: tags.concat([""]), description: "A TAG da lista que descreve o documento; vazio se nenhuma servir" },
    certeza: { type: "string", enum: ["alta", "media", "baixa"] },
    pessoas: { type: "array", items: { type: "string", enum: pessoas.length ? pessoas.map((p) => p.id) : ["-"] }, description: "Ids das pessoas do contrato cujo nome (ou CPF/CNPJ) aparece como titular do documento" },
    nome_no_documento: { type: "string", description: "Nome do titular como está escrito no documento (vazio se não houver)" },
    data_documento: { type: "string", description: "Data de emissão do documento AAAA-MM-DD (vazio se não houver)" },
    resumo: { type: "string", description: "O que é o documento, em até 8 palavras" } } };
  try {
    const Anthropic = require("@anthropic-ai/sdk");
    const A = Anthropic.default || Anthropic;
    const api = new A({ maxRetries: 1, timeout: 45000 });
    const mp = (await Modelos.para("anexos_classificar")).p;
    const r = await api.beta.messages.create(Object.assign({}, mp, {
      max_tokens: 700,
      output_config: { effort: "low", format: { type: "json_schema", schema } },
      system: "Você classifica documentos anexados ao contrato de compra de lote de uma loteadora. Olhe a imagem da 1ª página e escolha a TAG da lista que melhor descreve o documento. " +
        "Exemplos: conta de luz/água/telefone = comprovante de endereço; CNH ou RG = documento pessoal correspondente; certidão de casamento/nascimento = certidão correspondente; cartão ou comprovante de CNPJ = documento da empresa; contrato social ou estatuto = ato constitutivo; contrato de compra e venda = contrato. " +
        "Só escolha uma TAG se ela realmente corresponder; na dúvida, deixe vazio. Diga quais pessoas do contrato são titulares do documento (pelo nome ou CPF/CNPJ). Não invente.",
      messages: [{ role: "user", content: [
        { type: "image", source: { type: "base64", media_type: m[1], data: m[2] } },
        { type: "text", text: "TAGs disponíveis:\n- " + tags.join("\n- ") + "\n\nPessoas do contrato:\n" + (pessoas.length ? pessoas.map((p) => "- id " + p.id + ": " + p.nome + (p.papel ? " (" + p.papel + ")" : "")).join("\n") : "(nenhuma)") +
          "\n\nArquivo: " + String(body.nome_arquivo || "").slice(0, 160) }
      ] }]
    }));
    try { await require("../../lib/claude-uso").registrar("anexos_classificar", r.usage, r.model || mp.model); } catch (e) {}
    if (r.stop_reason === "refusal") return sendJson(res, 200, { ok: true, tag: "", pessoas: [] });
    let d = {};
    try { d = JSON.parse((r.content || []).filter((b) => b.type === "text").map((b) => b.text).join("")); } catch (e) { d = {}; }
    const data = /^\d{4}-\d{2}-\d{2}$/.test(String(d.data_documento || "")) ? d.data_documento : "";
    return sendJson(res, 200, { ok: true, tag: tags.indexOf(d.tag) >= 0 ? d.tag : "", certeza: d.certeza || "", pessoas: (d.pessoas || []).filter((id) => pessoas.some((p) => p.id === id)),
      nome: String(d.nome_no_documento || "").slice(0, 120), data, resumo: String(d.resumo || "").slice(0, 120), text: String(d.resumo || "") });
  } catch (e) {
    console.warn("[anexos-classificar] " + String((e && e.message) || e).slice(0, 200));
    return sendJson(res, 502, { error: "Não consegui ler o documento agora: " + String((e && e.message) || e).slice(0, 160) });
  }
};
