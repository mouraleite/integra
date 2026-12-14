/* 13/12/2026: troca de vencimento pela Área do cliente como documento do app.
   Etapas (extra.etapa em relacionamento_docs_assinatura, sem migração):
     assinatura → o cliente assina o termo pela Clicksign (prazo: N dias úteis do envio, padrão 2);
     validar    → termo assinado; a equipe confere (prazo de resolução: N dias úteis da assinatura, padrão 3);
     sienge     → validado; falta lançar o novo dia no Sienge;
     finalizar  → o Integra viu a troca nas parcelas do Sienge; falta guardar o termo assinado no Sienge;
     concluido  → finalizado e cliente avisado;
     recusado / expirado → encerrado sem a troca (o cliente pode pedir de novo).
   Funções puras: usadas pela Área do cliente (api/_lib/cliente.js), pelo painel Solicitações pelo app
   (api/_lib/solicitacoes-app.js) e pelos testes. */
const { addBusinessDaysIso } = require("./br-calendar");

const PADRAO = { prazoAssinatura: 2, prazoResolucao: 3 };
const ETAPAS = ["assinatura", "validar", "sienge", "finalizar", "concluido", "recusado", "expirado"];
const NOME = {
  assinatura: "Aguardando assinatura", validar: "Validar", sienge: "Lançar no Sienge", finalizar: "Pronto para finalizar",
  concluido: "Concluído", recusado: "Recusado", expirado: "Assinatura expirada"
};
const ABERTAS = ["assinatura", "validar", "sienge", "finalizar"];

/** Prazos do modelo (Documentos padrões › Alteração de vencimento, docpadrao_assinatura.vencimento.cfg). */
function prazos(cfgAssinatura) {
  const c = (cfgAssinatura && cfgAssinatura.vencimento && cfgAssinatura.vencimento.cfg) || {};
  const n = (v, p) => { const x = Math.round(Number(v)); return x >= 1 && x <= 30 ? x : p; };
  return { prazoAssinatura: n(c.prazoAssinatura, PADRAO.prazoAssinatura), prazoResolucao: n(c.prazoResolucao, PADRAO.prazoResolucao) };
}

const dia = (iso) => String(iso || "").slice(0, 10);
const isoSP = (ts) => {
  const d = new Date(ts);
  if (isNaN(d)) return dia(ts);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
};

function etapaDe(row) {
  const x = (row && row.extra) || {};
  if (row && row.status === "lancado") return "concluido";
  if (row && row.status === "baixado") return x.etapa === "expirado" ? "expirado" : "recusado";
  if (ETAPAS.indexOf(x.etapa) >= 0) return x.etapa;
  return x.assinadoEm ? "validar" : "assinatura";
}

/** Data limite da etapa (AAAA-MM-DD) ou "" quando a etapa não tem prazo. */
function prazoDe(row, P) {
  const x = (row && row.extra) || {};
  const e = etapaDe(row);
  const p = P || PADRAO;
  if (e === "assinatura") return x.prazoAssinatura || addBusinessDaysIso(isoSP(x.enviadoEm || row.created_at), p.prazoAssinatura);
  if (e === "validar" || e === "sienge" || e === "finalizar") return x.prazoResolucao || (x.assinadoEm ? addBusinessDaysIso(isoSP(x.assinadoEm), p.prazoResolucao) : "");
  return "";
}

/** "ok" | "hoje" | "atrasado" | "" */
function situacaoPrazo(prazo, hoje) {
  if (!prazo) return "";
  if (prazo < hoje) return "atrasado";
  if (prazo === hoje) return "hoje";
  return "ok";
}

const ultimoDia = (ym) => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate();
/** A troca já aparece nas parcelas do Sienge? abertas = [{ venc: "AAAA-MM-DD" }].
    Olha a primeira parcela em aberto a partir do mês da troca: precisa vencer no dia novo (ou no último dia do mês). */
function trocaNoSienge(abertas, x) {
  const novo = dia(x && x.novo), d = Number(x && x.dia);
  if (!novo || !d) return false;
  const L = (abertas || []).map((p) => dia(p.venc)).filter(Boolean).filter((v) => v.slice(0, 7) >= novo.slice(0, 7)).sort();
  if (!L.length) return false;
  if (x.original && L.indexOf(dia(x.original)) >= 0) return false;
  const v = L[0];
  return Number(v.slice(8, 10)) === Math.min(d, ultimoDia(v.slice(0, 7)));
}

const br = (iso) => { const s = dia(iso); return s ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : ""; };

/** Texto do pedido em Meus pedidos (Área do cliente). */
function paraCliente(row, P) {
  const x = (row && row.extra) || {};
  const e = etapaDe(row);
  const prazo = prazoDe(row, P);
  const passo = { assinatura: 2, validar: 3, sienge: 3, finalizar: 3, concluido: 4 }[e] || 0;
  let status = "em_atendimento", resposta;
  if (e === "assinatura") resposta = x.assinatura === "clicksign"
    ? "Falta a sua assinatura: abra o e-mail da Clicksign e assine pelo celular" + (prazo ? " até " + br(prazo) : "") + "."
    : "A equipe vai enviar o termo para você assinar.";
  else if (e === "validar" || e === "sienge" || e === "finalizar") resposta = "Termo assinado ✓. A equipe está fazendo a troca" + (prazo ? " até " + br(prazo) : "") + ".";
  else if (e === "concluido") { status = "concluido"; resposta = "Troca concluída: a partir de " + br(x.novo) + " suas parcelas vencem todo dia " + x.dia + "."; }
  else if (e === "expirado") { status = "recusado"; resposta = "O prazo para assinar o termo terminou. Se ainda quiser trocar o vencimento, faça um novo pedido."; }
  else { status = "recusado"; resposta = x.motivoRecusa ? "Pedido não aprovado: " + x.motivoRecusa : "Pedido cancelado."; }
  return { status, resposta, passo, prazo };
}

module.exports = { PADRAO, ETAPAS, NOME, ABERTAS, prazos, etapaDe, prazoDe, situacaoPrazo, trocaNoSienge, paraCliente, isoSP, br };
