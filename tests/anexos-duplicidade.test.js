// 23/12/2026: documento enviado antes, pelo arquivo, pelo texto e pela assinatura (textos fictícios).
const test = require("node:test");
const assert = require("node:assert");
const D = require("../js/cobranca/anexos-duplicidade");

const base = "Instrumento particular de compromisso de venda e compra do lote 12 da quadra B do loteamento exemplo, "
  + "entre a vendedora e o comprador, pelo preço certo e ajustado, pago em parcelas mensais e sucessivas corrigidas pelo índice "
  + "previsto neste contrato, com multa de dois por cento e juros de um por cento ao mês em caso de atraso no pagamento.";

test("amostra e semelhança: mesmo texto com quebras diferentes é igual; outro texto não", () => {
  const a = D.amostraTexto(base);
  const b = D.amostraTexto(base.toUpperCase().replace(/ /g, "  \n"));
  const c = D.amostraTexto("Comprovante de residência em nome do titular, conta de energia elétrica do mês de novembro, endereço rua das flores número cem, bairro centro, cidade exemplo, valor total da fatura e consumo do período medido.");
  assert.ok(a.length > 10 && a.length <= 128);
  assert.strictEqual(D.semelhanca(a, b), 1);
  assert.ok(D.semelhanca(a, c) < 0.2);
  assert.deepStrictEqual(D.amostraTexto("curto demais"), []);
});

test("assinatura: campo de assinatura no PDF ou marca no texto", () => {
  assert.strictEqual(D.assinado({ pdf: true, bytesLatin1: "%PDF-1.7 ... /Type /Sig /ByteRange [0 10 20 30]", texto: base }), true);
  assert.strictEqual(D.assinado({ pdf: true, bytesLatin1: "%PDF-1.7", texto: base + " Documento assinado eletronicamente pela Clicksign." }), true);
  assert.strictEqual(D.assinado({ pdf: true, bytesLatin1: "%PDF-1.7", texto: base }), false);
  assert.strictEqual(D.assinado({ pdf: false, texto: "foto do documento" }), null);
});

test("comparação: igual, mesmo texto, versão assinada, diferente, sem leitura", () => {
  const am = D.amostraTexto(base);
  const outro = D.amostraTexto(base.replace("lote 12 da quadra B", "lote 40 da quadra K").replace("dois por cento", "dez por cento").replace("um por cento", "meio por cento"));
  assert.strictEqual(D.comparar({ hash: "h1", amostra: [] }, { hash: "h1" }), "igual");
  assert.strictEqual(D.comparar({ hash: "h2", amostra: am, assinado: false }, { hash: "h1", amostra: am, assinado: false }), "mesmo-texto");
  assert.strictEqual(D.comparar({ hash: "h2", amostra: am, assinado: true }, { hash: "h1", amostra: am, assinado: false }), "versao-assinada");
  assert.strictEqual(D.comparar({ hash: "h2", amostra: am, assinado: false }, { hash: "h1", amostra: am, assinado: true }), "versao-sem-assinatura");
  assert.strictEqual(D.comparar({ hash: "h2", amostra: am }, { hash: "h1", amostra: outro }), "diferente");
  assert.strictEqual(D.comparar({ hash: "h2", amostra: [] }, { hash: "h1", amostra: am }), "sem-leitura");
});

test("decisão: relacionamento só é avisado; demais perfis bloqueiam o igual que ainda está no Sienge", () => {
  assert.ok(D.ehRelacionamento("TIME RELACIONAMENTO") && D.ehRelacionamento("Supervisor de Relacionamento") && !D.ehRelacionamento("FINANCEIRO"));
  assert.strictEqual(D.decisao({ resultado: "igual", relacionamento: true, aindaNoSienge: true }), "avisar");
  assert.strictEqual(D.decisao({ resultado: "igual", relacionamento: false, aindaNoSienge: true }), "bloquear");
  assert.strictEqual(D.decisao({ resultado: "mesmo-texto", relacionamento: false, aindaNoSienge: false }), "avisar");
  assert.strictEqual(D.decisao({ resultado: "diferente", relacionamento: false }), "avisar");
  assert.strictEqual(D.decisao({ resultado: "versao-assinada", relacionamento: false, aindaNoSienge: true }), "informar");
});

test("versão assinada com página de log a mais continua reconhecida pelo texto", () => {
  const log = " Log de assinatura Clicksign. Documento assinado eletronicamente por todas as partes, com data, hora, endereço de rede e hash do documento registrados para fins de validade jurídica conforme a legislação vigente no país.";
  const semAss = { hash: "a", amostra: D.amostraTexto(base), assinado: false };
  const comAss = { hash: "b", amostra: D.amostraTexto(base + log), assinado: D.assinado({ pdf: true, texto: base + log }) };
  assert.strictEqual(comAss.assinado, true);
  assert.strictEqual(D.comparar(comAss, semAss), "versao-assinada");
});
