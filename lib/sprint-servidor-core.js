/* 30/12/2026 (pedido do Israel: "leve a montagem do sprint para o servidor"). Decisão de cada rodada da rotina
   do Sprint no servidor, sem rede (testável). A rotina roda a cada 10 min das 8h às 12h50 (SP), em dia útil.

   modo (cobranca/sprint_teams_config.servidor):
   - "ensaio" (padrão): monta e guarda o PDF e o texto (cobranca/sprint_servidor_ensaio), sem postar no chat;
   - "ligado": monta e posta no chat Cobrança (o navegador deixa de montar);
   - "desligado": não faz nada. */
"use strict";

const HORA_SEM_WEBRO = 12; // sem o relatório da Webro até 12h, monta assim mesmo
const HORA_FALHA = 11;     // falhou depois das 11h: avisa no grupo (só no modo ligado)

function modoDe(cfg) {
  const m = String((cfg && cfg.servidor) || "ensaio");
  return m === "ligado" || m === "desligado" ? m : "ensaio";
}

/** Devolve { acao: "pular" | "esperar" | "gerar", motivo }. */
function decidir(o) {
  const { modo, diaUtil, horaSP, hoje, diaWebro, ultDia, ensaioDia } = o;
  if (modo === "desligado") return { acao: "pular", motivo: "servidor desligado" };
  if (!diaUtil) return { acao: "pular", motivo: "não é dia útil" };
  if (modo === "ensaio" && ensaioDia === hoje) return { acao: "pular", motivo: "ensaio de hoje já feito" };
  if (modo === "ligado" && ultDia === hoje) return { acao: "pular", motivo: "Sprint de hoje já saiu" };
  if (diaWebro !== hoje && horaSP < HORA_SEM_WEBRO) return { acao: "esperar", motivo: "relatório da Webro de hoje ainda não subiu" };
  return { acao: "gerar", motivo: "" };
}

/** Avisa a falha no grupo? Só no modo ligado, depois das 11h, uma vez por dia. */
function deveAvisarFalha({ modo, horaSP, hoje, falhaDia }) {
  return modo === "ligado" && horaSP >= HORA_FALHA && falhaDia !== hoje;
}

const MOTIVOS = {
  "fila-nao-carregada": "a fila de cobrança de hoje ainda não foi montada",
  "fila-incompleta": "a fila de cobrança de hoje veio incompleta"
};
function textoFalha(dataBr, erro, detalhe) {
  const m = MOTIVOS[erro] || String(erro || "erro desconhecido");
  return "⚠️ *Sprint Diário - " + dataBr + "*\nO Sprint de hoje não pôde ser gerado: " + m + "." + (detalhe ? "\n" + String(detalhe).slice(0, 300) : "")
    + "\n\nAbra a Fila de cobrança no Integra e use o botão do Sprint para gerar à mão.";
}

/** HTML da janela do Sprint pronto para o Chromium: endereço base (logo), sem botões e na largura fixa. */
function htmlParaImpressao(html, base) {
  const extra = `<base href="${base}"><style>.no-print,button{display:none!important}html,body{width:1100px!important;margin:0 auto!important}body{padding:14px!important;box-sizing:border-box}@page{margin:0}</style>`;
  // O @page A4 em pé da janela forçaria a orientação: sai, o tamanho é o do conteúdo.
  const s = String(html || "").replace(/@page\s*\{[^}]*\}/gi, "");
  return /<head[^>]*>/i.test(s) ? s.replace(/<head[^>]*>/i, (m) => m + extra) : extra + s;
}

module.exports = { modoDe, decidir, deveAvisarFalha, textoFalha, htmlParaImpressao, HORA_SEM_WEBRO, HORA_FALHA };
