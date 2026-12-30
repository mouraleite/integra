/* 29/12/2026 (pedido do Israel): diagnóstico diário da Webro, depois que a cobrança sobe o relatório detalhado.
   - Repasse atrasado: a Webro recebeu (pagamento), não repassou em 3 dias úteis e a parcela continua em aberto no Sienge.
   - Baixa atrasada no Sienge: a Webro repassou e, 1 dia útil depois, a parcela do mesmo vencimento ainda está em aberto
     na lista de inadimplentes do Sienge (só dá para conferir parcela já vencida).
   - Retidos na Webro: linhas "disponível", separadas em comissão (valor bate com o CV), parcela do cliente (não bate) e
     verificar (sem contrato no CV, contrato cancelado ou ligado só pela unidade). Funções puras: sem rede e sem banco. */
const cal = require("./br-calendar");
const W = require("./comissao-webro-core");

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const dia = (s) => String(s || "").slice(0, 10);
const ccDe = (emp) => { const m = String(emp || "").match(/\b(\d{4,6})\s*$/) || String(emp || "").match(/\b(\d{4,6})\b/); return m ? m[1] : ""; };
const diasEntre = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/** Prazo de n dias úteis a partir da data já passou em "hoje" (o dia limite ainda vale). */
function venceu(dataIso, n, hoje) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia(dataIso))) return false;
  return cal.addBusinessDaysIso(dia(dataIso), n) < hoje;
}

/** Agrupa os blocos de inadimplentes do Sienge por centro de custo. */
function porCcDe(defaulters) {
  const m = new Map();
  (defaulters || []).forEach((d) => {
    const cc = String(d.costCenterId || "");
    if (!m.has(cc)) m.set(cc, []);
    m.get(cc).push(d);
  });
  return m;
}

/** Bloco do Sienge em que a parcela da linha da Webro (mesma unidade, vencimento ±3 dias) ainda está em aberto. */
function abertaNoSienge(w, porCc) {
  const venc = dia(w.vencimento);
  if (!venc) return null;
  return (porCc.get(ccDe(w.empreendimento)) || []).find((d) => W.mesmaUnidade(d.units, w.unidade)
    && (d.defaulterInstallments || []).some((p) => p.dueDate && Math.abs(diasEntre(dia(p.dueDate), venc)) <= 3)) || null;
}

/** 30/12/2026 (Israel): com defaulters, só entra o que continua em aberto no Sienge; parcela já baixada não precisa de aviso. */
function repasseAtrasado(linhas, hoje, prazo, defaulters) {
  const porCc = Array.isArray(defaulters) ? porCcDe(defaulters) : null;
  const out = [];
  (linhas || []).forEach((w) => {
    if (W.statusWebro(w) !== "disponivel" || !w.pagamento || !venceu(w.pagamento, prazo || 3, hoje)) return;
    let titulo = "";
    if (porCc) {
      const hit = abertaNoSienge(w, porCc);
      if (!hit) return;
      titulo = String(hit.saleId || "");
    }
    out.push({ w, titulo, limite: cal.addBusinessDaysIso(dia(w.pagamento), prazo || 3), dias: diasEntre(dia(w.pagamento), hoje) });
  });
  return out.sort((a, b) => b.dias - a.dias);
}

/** defaulters: blocos do Sienge [{ costCenterId, units, saleId, defaulterInstallments:[{ dueDate }] }]. */
function baixaAtrasada(linhas, defaulters, hoje, o) {
  o = o || {};
  const janela = o.janelaDias || 90, prazo = o.prazo || 1;
  const porCc = porCcDe(defaulters);
  const out = [];
  (linhas || []).forEach((w) => {
    if (W.statusWebro(w) !== "pago" || !w.dataRepasse) return;
    const rep = dia(w.dataRepasse);
    if (diasEntre(rep, hoje) > janela || !venceu(rep, prazo, hoje)) return;
    const venc = dia(w.vencimento);
    if (!venc || venc >= hoje) return;
    const hit = abertaNoSienge(w, porCc);
    if (hit) out.push({ w, titulo: String(hit.saleId || ""), limite: cal.addBusinessDaysIso(rep, prazo), dias: diasEntre(rep, hoje) });
  });
  return out.sort((a, b) => b.dias - a.dias);
}

/** situacao: saída de /api/controle-comissao?visao=situacao (contratos com comissaoWebro/parcelasCliente e soWebro). */
function classificarRetidos(situacao) {
  const g = { comissao: [], parcela: [], verificar: [] };
  const disp = (w) => w && w.status === "disponivel";
  ((situacao && situacao.contratos) || []).forEach((c) => {
    (c.comissaoWebro || []).filter(disp).forEach((w) => {
      if (c.situacao === "divergencia") g.verificar.push(Object.assign({}, w, { motivo: "Contrato cancelado no CV" }));
      else if (/ligado pela unidade/i.test(c.motivo || "")) g.verificar.push(Object.assign({}, w, { motivo: "Cliente diferente no CV (ligado pela unidade)" }));
      else g.comissao.push(Object.assign({}, w, { contrato: c.contrato }));
    });
    (c.parcelasCliente || []).filter(disp).forEach((w) => g.parcela.push(Object.assign({}, w, { contrato: c.contrato, motivo: "Valor não bate com a comissão do CV" })));
  });
  ((situacao && situacao.soWebro) || []).filter(disp).forEach((w) => g.verificar.push(Object.assign({}, w, { motivo: "Sem contrato do cliente e unidade no CV" })));
  const soma = (l) => r2(l.reduce((t, w) => t + (Number(w.valor) || 0), 0));
  return { grupos: g, totais: { comissao: { n: g.comissao.length, valor: soma(g.comissao) }, parcela: { n: g.parcela.length, valor: soma(g.parcela) }, verificar: { n: g.verificar.length, valor: soma(g.verificar) } } };
}

/** Sem o CV: todas as linhas disponíveis vão para "verificar". */
function retidosSemCv(linhas) {
  const l = (linhas || []).filter((w) => W.statusWebro(w) === "disponivel").map((w) => ({ status: "disponivel", valor: r2(W.valorWebro(w)), pagamento: w.pagamento || "", vencimento: w.vencimento || "",
    parcela: w.parcela || "", unidade: w.unidade || "", empreendimento: w.empreendimento || "", pagador: w.pagador || "", motivo: "CV indisponível: classificação não feita" }));
  const v = r2(l.reduce((t, w) => t + w.valor, 0));
  return { grupos: { comissao: [], parcela: [], verificar: l }, totais: { comissao: { n: 0, valor: 0 }, parcela: { n: 0, valor: 0 }, verificar: { n: l.length, valor: v } }, semCv: true };
}

/** Envia hoje? Relatório subido hoje (horário de SP), diferente do último já diagnosticado, e nenhum envio hoje. */
function deveEnviar(rel, ultimo, hoje, forcar) {
  if (forcar) return !!rel;
  if (!rel || !rel.quando) return false;
  const q = String(rel.quando);
  const diaRel = cal.todayIsoSP(new Date(q));
  if (diaRel !== hoje) return false;
  if (ultimo && (ultimo.quando === q || ultimo.dia === hoje)) return false;
  return true;
}

module.exports = { venceu, repasseAtrasado, baixaAtrasada, classificarRetidos, retidosSemCv, deveEnviar, ccDe };
