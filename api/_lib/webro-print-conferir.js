/* 30/12/2026 (Israel): Suspender contrato: confere o print da Webro antes de aceitar o anexo.
   A tela manda o print (PNG/JPEG em data URL) e o que se espera: empreendimento, unidade, cliente e CPF.
   O Claude só LÊ a tela (o que está escrito); a comparação é feita aqui no código:
   - é a tela de Parcelas da Webro (empreendimento, unidade, cliente e lista de parcelas);
   - empreendimento e unidade iguais aos do título;
   - cliente igual (nome ou CPF);
   - todas as parcelas da lista com status "Cancelado".
   O título do Sienge não aparece na tela da Webro: a conferência é pela unidade + cliente. */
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

const fold = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const digitos = (s) => String(s || "").replace(/\D/g, "");
// "C-31", "C 31", "C31", "Quadra C Lote 31" → "C31"
const unidadeChave = (s) => fold(s).replace(/\b(QUADRA|QD|LOTE|LT|UNIDADE)\b/g, "").replace(/\s+/g, "").replace(/^0+/, "");

// Compara o que foi lido com o esperado. Exportada para teste.
function conferir(lido, esp) {
  const motivos = [];
  const l = lido || {};
  if (!l.eh_tela_parcelas_webro) motivos.push("O print não é a tela de Parcelas da Webro (com empreendimento, unidade, cliente e a lista de parcelas).");
  const empEsp = digitos(esp.empreendimentoId);
  if (empEsp && digitos(l.empreendimento_codigo) !== empEsp) motivos.push("Empreendimento do print (" + (l.empreendimento_codigo || "não lido") + ") diferente do título (" + empEsp + ").");
  // "16103 - C-31" (centro de custo na frente) vale como "C-31".
  const unEsp = String(esp.unidade || "").split(" - ").pop().trim();
  if (unEsp && unidadeChave(l.unidade) !== unidadeChave(unEsp)) motivos.push("Unidade do print (" + (l.unidade || "não lida") + ") diferente do título (" + unEsp + ").");
  const cpfEsp = digitos(esp.cpf), cpfLido = digitos(l.cliente_cpf);
  const nomeEsp = fold(esp.cliente), nomeLido = fold(l.cliente_nome);
  const cpfOk = cpfEsp && cpfLido && cpfEsp === cpfLido;
  const nomeOk = nomeEsp && nomeLido && (nomeEsp === nomeLido || nomeEsp.indexOf(nomeLido) === 0 || nomeLido.indexOf(nomeEsp) === 0);
  if (cpfEsp && cpfLido && !cpfOk) motivos.push("CPF do print diferente do cliente do título.");
  else if (!cpfOk && !nomeOk) motivos.push("Cliente do print (" + (l.cliente_nome || "não lido") + ") diferente do cliente do título.");
  const parcelas = Array.isArray(l.parcelas) ? l.parcelas : [];
  if (!parcelas.length) motivos.push("Não achei a lista de parcelas no print.");
  const abertas = parcelas.filter((p) => fold(p && p.status) !== "CANCELADO");
  if (abertas.length) motivos.push(abertas.length + " parcela(s) sem status Cancelado no print: " + abertas.slice(0, 6).map((p) => (p.numero || "?") + " (" + (p.status || "sem status") + ")").join(", ") + ".");
  return { valido: !motivos.length, motivos, parcelas: parcelas.length };
}

async function handler(req, res) {
  if (req.method === "OPTIONS") return sendJson(res, 204, {});
  if (req.method !== "POST") return sendJson(res, 405, { error: "Somente POST." });
  if (!String(req.integraEmail || "").trim()) return sendJson(res, 401, { error: "Faça login no Integra." });
  let body;
  try { body = await lerBody(req); } catch (e) { return sendJson(res, 400, { error: "Pedido inválido." }); }
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/s.exec(String((body && body.image_data) || ""));
  if (!m) return sendJson(res, 200, { ok: true, valido: false, motivos: ["Envie o print como imagem (PNG ou JPEG)."] });
  if (m[2].length > 6.5 * 1024 * 1024) return sendJson(res, 200, { ok: true, valido: false, motivos: ["Imagem grande demais."] });
  const esp = {
    empreendimentoId: String(body.empreendimentoId || "").slice(0, 20),
    unidade: String(body.unidade || "").slice(0, 40),
    cliente: String(body.cliente || "").slice(0, 160),
    cpf: digitos(body.cpf).slice(0, 14)
  };
  const schema = { type: "object", additionalProperties: false, required: ["eh_tela_parcelas_webro", "empreendimento_codigo", "empreendimento_nome", "unidade", "cliente_nome", "cliente_cpf", "parcelas"], properties: {
    eh_tela_parcelas_webro: { type: "boolean", description: "true se é a tela de um contrato da Webro com a aba Parcelas e a lista de parcelas visível" },
    empreendimento_codigo: { type: "string", description: "Código numérico do empreendimento no cabeçalho (ex.: o número depois do nome do loteamento)" },
    empreendimento_nome: { type: "string" },
    unidade: { type: "string", description: "Unidade como escrita no cabeçalho (ex.: C-31)" },
    cliente_nome: { type: "string" },
    cliente_cpf: { type: "string" },
    parcelas: { type: "array", items: { type: "object", additionalProperties: false, required: ["numero", "status"], properties: {
      numero: { type: "string" }, status: { type: "string", description: "Texto do status exatamente como aparece (ex.: Cancelado, Pago, Em aberto)" } } } }
  } };
  try {
    const Anthropic = require("@anthropic-ai/sdk");
    const A = Anthropic.default || Anthropic;
    const api = new A({ maxRetries: 1, timeout: 45000 });
    const mp = (await Modelos.para("webro_print")).p;
    const r = await api.beta.messages.create(Object.assign({}, mp, {
      max_tokens: 1500,
      output_config: { effort: "low", format: { type: "json_schema", schema } },
      system: "Você lê prints de tela do sistema Webro (gestão de contratos de lotes). Transcreva apenas o que está escrito na imagem, sem deduzir nem completar. " +
        "Se um campo não aparecer, devolva vazio. Liste todas as parcelas visíveis na tabela, com o número e o texto do status.",
      messages: [{ role: "user", content: [
        { type: "image", source: { type: "base64", media_type: m[1], data: m[2] } },
        { type: "text", text: "Leia o cabeçalho (empreendimento, unidade, cliente, CPF) e a tabela de parcelas deste print." }
      ] }]
    }));
    try { await require("../../lib/claude-uso").registrar("webro_print", r.usage, r.model || mp.model); } catch (e) {}
    if (r.stop_reason === "refusal") return sendJson(res, 200, { ok: true, valido: false, motivos: ["Não consegui ler o print."] });
    let d = {};
    try { d = JSON.parse((r.content || []).filter((b) => b.type === "text").map((b) => b.text).join("")); } catch (e) { d = {}; }
    const c = conferir(d, esp);
    return sendJson(res, 200, { ok: true, valido: c.valido, motivos: c.motivos, parcelas: c.parcelas,
      lido: { empreendimento: String(d.empreendimento_codigo || ""), unidade: String(d.unidade || ""), cliente: String(d.cliente_nome || "").slice(0, 120) } });
  } catch (e) {
    console.warn("[webro-print-conferir] " + String((e && e.message) || e).slice(0, 200));
    return sendJson(res, 502, { error: "Não consegui conferir o print agora: " + String((e && e.message) || e).slice(0, 160) });
  }
}

module.exports = handler;
module.exports.conferir = conferir;
