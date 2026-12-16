/* 16/12/2026: troca de endereço, telefone e e-mail pelo assistente do app (regras puras, testáveis).
   O pedido fica em cliente_pedidos (tipo "atendimento") com detalhe.fluxo = "endereco" | "telefone" | "email",
   detalhe.etapa e detalhe.hist [{ etapa, em, obs }] (sem migração).
   Usado por api/_lib/cliente-cadastro-bot.js, pela Área do cliente (Meus pedidos) e pelos testes. */
"use strict";
const { addBusinessDaysIso } = require("./br-calendar");

const FLUXOS = ["endereco", "telefone", "email"];
const NOME_FLUXO = { endereco: "Troca de endereço", telefone: "Troca de telefone", email: "Troca de e-mail" };
const BLOCO = { endereco: "endereco", telefone: "telefones", email: "email" };

// Etapas na ordem que o cliente vê (Meus pedidos). As de fim (cancelado/expirado) ficam fora da barra.
const ETAPAS = {
  endereco: [["pedido", "Pedido"], ["comprovante", "Comprovante"], ["canais", "Canais confirmados"], ["assinatura", "Termo para assinar"], ["assinado", "Assinado"], ["sienge", "Cadastro atualizado"], ["concluido", "Concluído"]],
  telefone: [["pedido", "Pedido"], ["codigo", "Código confirmado"], ["assinatura", "Termo para assinar"], ["assinado", "Assinado"], ["sienge", "Cadastro atualizado"], ["concluido", "Concluído"]],
  email: [["pedido", "Pedido"], ["teste", "E-mail de teste confirmado"], ["ciencia", "Autorização no e-mail atual"], ["assinatura", "Termo para assinar"], ["assinado", "Assinado"], ["sienge", "Cadastro atualizado"], ["concluido", "Concluído"]]
};
const FIM = { cancelado: "Cancelado", expirado: "Prazo vencido", recusado: "Não aprovado" };

function nomeEtapa(fluxo, etapa) {
  const e = (ETAPAS[fluxo] || []).find((x) => x[0] === etapa);
  return e ? e[1] : FIM[etapa] || etapa;
}
/** Posição (1..n) da etapa na barra; 0 se encerrado sem concluir. */
function passo(fluxo, etapa) {
  const i = (ETAPAS[fluxo] || []).findIndex((x) => x[0] === etapa);
  return i >= 0 ? i + 1 : 0;
}
/** Grava a etapa e o histórico no detalhe (devolve um novo objeto). */
function avancar(det, etapa, obs, agora) {
  const d = Object.assign({}, det || {});
  d.etapa = etapa;
  d.hist = (Array.isArray(d.hist) ? d.hist : []).concat({ etapa, em: new Date(agora || Date.now()).toISOString(), obs: obs ? String(obs).slice(0, 300) : undefined });
  return d;
}

const dia = (v) => String(v || "").slice(0, 10);
const isoSP = (ts) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ts));
const diasEntre = (a, b) => Math.round((Date.parse(dia(b) + "T12:00:00Z") - Date.parse(dia(a) + "T12:00:00Z")) / 864e5);

/** Pode abrir outro pedido de troca? Endereço respeita o intervalo; nenhum fluxo pode ter outro pedido em aberto. */
function podePedir(fluxo, info, cfg, agora) {
  const c = (cfg && cfg.cadastro) || {};
  const hoje = isoSP(agora || Date.now());
  if (info && info.aberto) return { pode: false, motivo: "Já existe um pedido de " + NOME_FLUXO[fluxo].toLowerCase() + " em andamento (veja em Meus pedidos)." };
  if (fluxo === "endereco" && info && info.ultimaTroca && c.intervaloEnderecoDias > 0) {
    const passou = diasEntre(info.ultimaTroca, hoje);
    if (passou < c.intervaloEnderecoDias) {
      const libera = new Date(Date.parse(dia(info.ultimaTroca) + "T12:00:00Z") + c.intervaloEnderecoDias * 864e5).toISOString().slice(0, 10);
      return { pode: false, motivo: "O endereço foi trocado há " + passou + " dias. Uma nova troca pode ser pedida a partir de " + br(libera) + ".", liberaEm: libera };
    }
  }
  return { pode: true };
}

const fold = (s) => String(s || "").toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Z ]/g, " ").replace(/\s+/g, " ").trim();
/** O nome do comprovante bate com algum dos nomes (cliente, cônjuge, principal ou secundários)?
    Bate se todas as palavras do nome mais curto (sem "de/da/do/dos/das/e") estão no outro, ou primeiro + último iguais. */
function mesmoNome(a, b) {
  const pal = (x) => fold(x).split(" ").filter((p) => p.length > 1 && ["DE", "DA", "DO", "DOS", "DAS", "E"].indexOf(p) < 0);
  const A = pal(a), B = pal(b);
  if (!A.length || !B.length) return false;
  const [cur, lon] = A.length <= B.length ? [A, B] : [B, A];
  if (cur.every((p) => lon.indexOf(p) >= 0)) return true;
  return A[0] === B[0] && A[A.length - 1] === B[B.length - 1];
}

/** Confere o comprovante lido: emissão até N dias e titular entre as partes do contrato.
    leitura = { emissao: "AAAA-MM-DD"|"", titular: "", legivel: bool }; partes = [nomes]. */
function comprovanteValido(leitura, partes, cfg, agora) {
  const c = (cfg && cfg.cadastro) || {};
  const max = Number(c.comprovanteMaxDias) || 90;
  const l = leitura || {};
  if (l.legivel === false) return { ok: false, motivo: "ilegivel", texto: "Não consegui ler o comprovante. Envie uma foto mais nítida, com o documento inteiro." };
  const em = dia(l.emissao);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(em)) return { ok: false, motivo: "sem_data", texto: "Não achei a data de emissão no comprovante. Envie um comprovante em que a data apareça." };
  const idade = diasEntre(em, isoSP(agora || Date.now()));
  if (idade < -1) return { ok: false, motivo: "data_futura", texto: "A data de emissão do comprovante está no futuro. Confira o documento e envie de novo." };
  if (idade > max) return { ok: false, motivo: "antigo", texto: "O comprovante foi emitido há " + idade + " dias. Ele precisa ter no máximo " + max + " dias. Envie um mais recente.", idade };
  const titular = String(l.titular || "").trim();
  const casa = (partes || []).find((p) => mesmoNome(titular, p));
  if (!titular || !casa) return { ok: false, motivo: "titular", texto: "O comprovante está em nome de " + (titular || "outra pessoa") + ", que não é titular nem cônjuge no contrato. Envie um comprovante em seu nome. Se você não tiver, me diga o seu grau de parentesco com essa pessoa.", titular, idade };
  return { ok: true, titular: casa, idade };
}

/** Prazo para assinar: endereço e telefone em horas; e-mail em dias úteis (ciência + assinatura). ISO. */
function prazoAssinar(fluxo, agora, cfg) {
  const c = (cfg && cfg.cadastro) || {};
  const t = new Date(agora || Date.now());
  if (fluxo === "email") return addBusinessDaysIso(isoSP(t), Number(c.prazoEmailDiasUteis) || 2) + "T23:59:00-03:00";
  return new Date(t.getTime() + (Number(c.prazoAssinaturaHoras) || 48) * 3600e3).toISOString();
}

/** Precisa confirmar os dados? (última confirmação há mais de N meses). */
function precisaConfirmar(ultima, cfg, agora) {
  const meses = Number(((cfg && cfg.cadastro) || {}).validadeMeses) || 12;
  if (!ultima) return true;
  const lim = new Date(agora || Date.now()); lim.setMonth(lim.getMonth() - meses);
  return Date.parse(ultima) < lim.getTime();
}

const br = (iso) => { const s = dia(iso); return s ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : ""; };
const brHora = (iso) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Máscaras para o app e para o bot. */
function mascararEmail(e) {
  const [u, d] = String(e || "").split("@");
  if (!d) return e ? "***" : "";
  return (u.length <= 2 ? u[0] + "*" : u.slice(0, 2) + "***") + "@" + d;
}
function mascararTelefone(t) {
  const n = String((t && (t.ddd || "") + (t.numero || "")) || t || "").replace(/\D/g, "");
  return n.length >= 6 ? "(" + n.slice(0, 2) + ") *****-" + n.slice(-4) : n ? "***" : "";
}
function mascararEndereco(e) {
  if (!e) return "";
  return [e.rua ? String(e.rua).split(" ").slice(0, 2).join(" ") + " ***" : "", e.cidade, e.uf].filter(Boolean).join(", ");
}

/** Situação do pedido para o cliente (Meus pedidos): status, texto, passo e etapas. */
function paraCliente(row) {
  const det = (row && row.detalhe) || {};
  const f = det.fluxo, e = det.etapa;
  const etapas = (ETAPAS[f] || []).map((x) => x[1]);
  const p = passo(f, e);
  let status = "em_atendimento", resposta;
  if (e === "concluido") { status = "concluido"; resposta = NOME_FLUXO[f] + " concluída. Seu cadastro foi atualizado."; }
  else if (e === "expirado") { status = "recusado"; resposta = "O prazo para assinar o termo terminou. Se ainda quiser a troca, peça de novo ao assistente."; }
  else if (e === "cancelado" || e === "recusado") { status = "recusado"; resposta = det.motivo ? "Pedido encerrado: " + det.motivo : "Pedido encerrado."; }
  else if (e === "assinatura") resposta = "Falta a sua assinatura: abra o e-mail da Clicksign e assine pelo celular" + (det.prazoAssinar ? " até " + brHora(det.prazoAssinar) : "") + ".";
  else if (e === "teste" && f === "email") resposta = "Falta autorizar a troca pelo link enviado ao seu e-mail atual" + (det.prazoAssinar ? " até " + brHora(det.prazoAssinar) : "") + ".";
  else if (e === "ciencia") resposta = "Autorização recebida ✓. O termo vai para o seu e-mail novo.";
  else if (e === "assinado" || e === "sienge") resposta = "Termo assinado ✓. Estamos atualizando o seu cadastro.";
  else resposta = "Continue a conversa com o assistente para concluir.";
  return { status, resposta, passo: p, etapas, hist: (det.hist || []).map((h) => ({ etapa: nomeEtapa(f, h.etapa), em: h.em })) };
}

module.exports = { FLUXOS, NOME_FLUXO, BLOCO, ETAPAS, FIM, nomeEtapa, passo, avancar, podePedir, mesmoNome, comprovanteValido, prazoAssinar, precisaConfirmar, mascararEmail, mascararTelefone, mascararEndereco, paraCliente, br, brHora, isoSP };
