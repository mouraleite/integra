/* 29/12/2026 (pedido do Israel): distrato no Sienge × CND do IPTU anexada na unidade.
   A API do Sienge não informa quem fez o distrato; o responsável sai em cascata:
   1) quem cancelou o contrato pelo Integra (auditoria "Cancelar contrato");
   2) quem subiu o DISTRATO (ou o cálculo) na unidade pelo Integra (auditoria ANEXO_ENVIADO);
   3) o operador da carteira do cliente (último retorno gravado na ficha).
   Funções puras: sem rede e sem banco. */
const cal = require("./br-calendar");

const fold = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
const dia = (s) => String(s || "").slice(0, 10);

/** Anexo que vale como CND do IPTU (o Integra grava "CND IPTU" ou "CPD IPTU"). */
function ehCnd(texto) {
  const t = fold(texto);
  return /\bC[NP]D\b/.test(t) && /IPTU|PREFEITURA|MUNICIPA/.test(t) || /CERTIDAO (NEGATIVA|POSITIVA).*(IPTU|MUNICIP)/.test(t);
}
function ehDistratoDoc(texto) { return /DISTRATO/.test(fold(texto)); }

/** Prazo de n dias úteis depois do distrato já passou. */
function prazoVencido(dataDistrato, hoje, n) {
  const d = dia(dataDistrato);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  return cal.addBusinessDaysIso(d, n == null ? 2 : n) < hoje;
}

/** fontes: { cancelamento: email, anexoDistrato: email, operador: email } → { email, origem }. */
function escolherResponsavel(f) {
  f = f || {};
  if (f.cancelamento) return { email: f.cancelamento, origem: "cancelou o contrato pelo Integra" };
  if (f.anexoDistrato) return { email: f.anexoDistrato, origem: "subiu o distrato na unidade pelo Integra" };
  if (f.operador) return { email: f.operador, origem: "operador da carteira do cliente" };
  return { email: "", origem: "sem responsável identificado" };
}

/** Avisa de novo só depois de n dias úteis do último aviso. */
function deveAvisar(ultimoAviso, hoje, n) {
  if (!ultimoAviso) return true;
  return cal.addBusinessDaysIso(dia(ultimoAviso), n == null ? 2 : n) <= hoje;
}

/** Monta a situação de cada distrato. d: { unidadeId, cc, empreendimento, unidade, titulo, data, tipo }; cnd: bool. */
function situacao(d, cnd, hoje, prazo) {
  if (cnd) return "com CND";
  return prazoVencido(d.data, hoje, prazo) ? "pendente" : "no prazo";
}

module.exports = { ehCnd, ehDistratoDoc, prazoVencido, escolherResponsavel, deveAvisar, situacao };
