/**
 * 21/12/2026: Projeção da Meta de inadimplência 2026 para o próximo fechamento (2º dia útil do mês seguinte).
 * Regras puras; servem ao servidor (snapshot diário, extra.projecao), ao app (Cobrança › Meta 2026) e ao PDF.
 * Mesma conta da meta (js/cobranca/meta-inad.js): sem a empresa 3 e só atraso de 31 dias ou mais.
 *
 * Por título em atraso hoje (lista do Sienge de inadimplentes), com d = dias até o fechamento:
 *   - atraso de hoje + d < 31: não chega ao 31+ no fechamento (parcelas que vencem até lá também não);
 *   - atraso de hoje ≥ 31 ou 16..30 (vira 31+ até o fechamento): fica no 31+ com a chance P de NÃO se resolver,
 *     taxa da faixa no histórico diário (mesma janela de d dias) misturada com o histórico do próprio título
 *     (perfil do cliente: (fica + A·taxa) ÷ (vezes + A));
 *   - sub judice: fica no 31+ (P = 1) nos cenários base e pessimista; no otimista usa a taxa do histórico;
 *   - título na lista de Risco de cancelamento com data de cancelamento até o fechamento: sai do 31+ e dos ativos.
 * 21/12/2026 (PMP): o perfil do cliente é o prazo médio de pagamento (PMP) do título no histórico: com quantos
 * dias de atraso cada atraso anterior foi pago (saiu da lista de inadimplentes). Para um título com x dias hoje,
 * a chance de pagar até o fechamento = entre os pagamentos anteriores feitos com mais de x dias, os feitos até
 * x + d dias; misturada com a taxa da faixa (peso A). Parcelas que vencem até o fechamento: ficam sem pagar com a
 * chance (atrasos por mês) × (pagamentos anteriores feitos depois de ~metade da janela); sem histórico, pagam em dia.
 * Valor do título no 31+ = P × (vencido de hoje + parcelas que vencem até o fechamento).
 * Contratos ativos = ativos de hoje + reservas do CV nas etapas aceitas − cancelamentos − quitações no ritmo do mês.
 * Base do valor = recebido de hoje + o que deve ser pago até o fechamento (vencido curado e parcelas da janela, pelo
 * perfil) + quitados e distratos do mês + atraso 31+ projetado. Pagar uma parcela vencida só troca atraso por recebido:
 * a base quase não muda; por isso o que falta para a meta é atraso 31+ − meta × base.
 */
(function (raiz) {
  "use strict";

  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const r2 = (v) => Math.round(num(v) * 100) / 100;
  const diasEntre = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5);
  const somaDias = (iso, n) => new Date(Date.parse(iso + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);

  // Etapas do CV que contam como venda ativa no fechamento (resposta do Israel, 21/12/2026).
  const ETAPAS_RESERVA = ["contrato gerado", "contrato assinado", "assinado", "aguardando assinatura", "aguardando assinatura digital", "envio sienge"];
  const dobra = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const etapaConta = (s) => { const x = dobra(s); return ETAPAS_RESERVA.some((e) => x === e || x.indexOf(e) === 0); };

  /** Faixa do histórico pelo atraso de hoje. */
  function faixaHist(dd) {
    if (dd <= 15) return "a00-15";
    if (dd <= 20) return "a16-20";
    if (dd <= 25) return "a21-25";
    if (dd <= 30) return "a26-30";
    if (dd <= 60) return "b31-60";
    if (dd <= 90) return "c61-90";
    if (dd <= 120) return "d91-120";
    return "e120+";
  }

  /** 2º dia útil do mês seguinte a `mes` (YYYY-MM); feriados por eFeriado(iso) (lib/br-calendar.js › isHoliday). */
  function dataFechamento(mes, eFeriado) {
    const [y, m] = mes.split("-").map(Number);
    const d = new Date(Date.UTC(m === 12 ? y + 1 : y, m === 12 ? 0 : m, 1, 12));
    let uteis = 0;
    for (let i = 0; i < 31; i++, d.setUTCDate(d.getUTCDate() + 1)) {
      const iso = d.toISOString().slice(0, 10), wd = d.getUTCDay();
      if (wd === 0 || wd === 6 || (eFeriado && eFeriado(iso))) continue;
      if (++uteis === 2) return iso;
    }
    return "";
  }

  /** Chance de pagar até x + d dias, sabendo que não pagou até x, pelos pagamentos anteriores (PMP) do título. */
  function pPagaPmp(saidas, x, d, prior, peso) {
    const S = (saidas || []).filter((v) => v > x);
    const k = S.filter((v) => v <= x + d).length;
    return (k + peso * prior) / (S.length + peso);
  }
  const pmp = (saidas) => (saidas && saidas.length ? Math.round(saidas.reduce((a, b) => a + b, 0) / saidas.length) : null);

  // 29/12/2026: fatorPrev = chance de o título com pagamento previsto (promessa ou sinal de acordo até o fechamento)
  // NÃO pagar; suspAgendada = no pessimista só conta a suspensão com cancelamento já agendado (não estimado).
  const CENARIOS = {
    otimista: { fatorP: 0.9, sjFica: null, reservas: 1, fatorPrev: 0.2, suspAgendada: false, nome: "Otimista" },
    base: { fatorP: 1, sjFica: 1, reservas: 1, fatorPrev: 0.5, suspAgendada: false, nome: "Base" },
    pessimista: { fatorP: 1.1, sjFica: 1, reservas: 0.5, fatorPrev: 0.8, suspAgendada: true, nome: "Pessimista" }
  };
  const ehSuspensao = (r) => !!(r && (r.susp === true || r.susp === "S" || /suspens/i.test(String(r.tipo || ""))));

  /**
   * projetar(e)
   *   e.hoje, e.fech (YYYY-MM-DD)
   *   e.titulos: [{ bill, empresa, cc, dd, valor, sj, n1, k1, n3, k3, venc }]  (inadimplentes do Sienge hoje)
   *     n1/k1 = vezes no histórico entre 16 e 30 dias e quantas dessas ficaram no 31+; n3/k3 = o mesmo a partir de 31.
   *   e.ativos: [{ bill, cc, inad, recebido, janela }]  (estoque: em dia e em atraso; janela = parcelas até o fechamento)
   *   e.taxas: { "a16-20": P, …, sj: { faixa: P } }  (chance de continuar no 31+ depois de d dias)
   *   e.reservas: [{ id, etapa, cc, valor }]   e.riscos: [{ titulo, cc, cancela }]
   *   e.quit: { n, v, ritmoDia, vMedio }   e.dist: { n, v }
   *   e.meta: linhas { valor:{c80,m100,c120}, contratos:{…} }   e.excluirCc: ["14900"]   e.excluirEmpresas: ["3"]
   *   e.cenario: "base" | "otimista" | "pessimista"
   */
  function projetar(e) {
    const C = CENARIOS[e.cenario || "base"] || CENARIOS.base;
    const A = num(e.pesoPerfil) || 2;
    const SA = e.saidas || {};
    const meses = num(e.mesesHist) || 4.4;
    const exCc = new Set((e.excluirCc || ["14900"]).map(String));
    const exEmp = new Set((e.excluirEmpresas || ["3"]).map(String));
    const d = Math.max(0, diasEntre(e.hoje, e.fech));
    const tx = e.taxas || {};
    const cancela = new Map();
    (e.riscos || []).forEach((r) => {
      if (!r || !r.cancela || r.cancela > e.fech || exCc.has(String(r.cc))) return;
      if (C.suspAgendada && ehSuspensao(r) && r.estimado) return;
      cancela.set(String(r.titulo), r);
    });
    // Pagamentos previstos até o fechamento (promessas e sinais de acordo), por título.
    const previsto = new Map();
    (e.previstos || []).forEach((p) => {
      if (!p || !p.bill || (p.data && p.data > e.fech)) return;
      const k = String(p.bill), at = previsto.get(k) || { valor: 0, origens: [] };
      at.valor += num(p.valor); if (at.origens.indexOf(p.origem) < 0) at.origens.push(p.origem);
      previsto.set(k, at);
    });
    const ativosPorBill = new Map();
    (e.ativos || []).forEach((a) => { if (a && a.bill) ativosPorBill.set(String(a.bill), a); });

    const lista = [];
    let n31 = 0, v31 = 0, curaPaga = 0, cancelados31 = 0, cancelados31v = 0;
    const recebe = { atraso1a15: 0, n1a15: 0, v1a15: 0, q1a15: 0, curados: 0, janela: 0, janelaTotal: 0, janelaNao: 0 };
    const ponte = { hoje31: 0, hoje31v: 0, viram: 0, viramv: 0, curam: 0, curamv: 0, cancelam: 0, cancelamv: 0, susp: 0, suspv: 0, prev: 0, prevv: 0, prevSaem: 0 };
    (e.titulos || []).forEach((t) => {
      if (!t || exEmp.has(String(t.empresa)) || exCc.has(String(t.cc))) return;
      const dd = num(t.dd), dFech = dd + d, fx = faixaHist(dd);
      const est = ativosPorBill.get(String(t.bill));
      const janela = est ? num(est.janela) : 0;
      if (dd >= 31) { ponte.hoje31++; ponte.hoje31v += num(t.valor); }
      if (cancela.has(String(t.bill))) {
        if (dFech >= 31) {
          ponte.cancelam++; ponte.cancelamv += num(t.valor); cancelados31++; cancelados31v += num(t.valor);
          if (ehSuspensao(cancela.get(String(t.bill)))) { ponte.susp++; ponte.suspv += num(t.valor); }
        }
        return;
      }
      const sai = SA[String(t.bill)] || [];
      if (dFech < 31) {
        // Não chega ao 31+ nem sem pagar; o que pagar até lá (pelo PMP) entra no recebido.
        const pg = pPagaPmp(sai, dd, d, 1 - num(tx["a16-20"] != null ? tx["a16-20"] : 0.41), A);
        curaPaga += pg * num(t.valor);
        recebe.atraso1a15 += pg * num(t.valor); recebe.n1a15 += pg; recebe.v1a15 += num(t.valor); recebe.q1a15++;
        return;
      }
      const taxaFx = num(tx[fx] != null ? tx[fx] : 0.6);
      const vezes = sai.filter((v) => v > dd).length;
      let P = 1 - pPagaPmp(sai, dd, d, 1 - taxaFx, A);
      if (t.sj) P = C.sjFica != null ? C.sjFica : num((tx.sj || {})[fx] != null ? tx.sj[fx] : P);
      else P = Math.max(0, Math.min(1, P * C.fatorP));
      const pv = previsto.get(String(t.bill));
      if (pv && !t.sj) {
        const antes = P;
        P = Math.min(P, C.fatorPrev);
        ponte.prev++; ponte.prevv += pv.valor; ponte.prevSaem += antes - P;
      }
      const valorFech = num(t.valor) + janela;
      n31 += P; v31 += P * valorFech;
      curaPaga += (1 - P) * valorFech;
      recebe.curados += (1 - P) * valorFech;
      if (dd < 31) { ponte.viram += P; ponte.viramv += P * valorFech; }
      else { ponte.curam += 1 - P; ponte.curamv += (1 - P) * num(t.valor); }
      lista.push({ bill: String(t.bill), cc: String(t.cc), empresa: String(t.empresa), dd, dFech, vira31: dd < 31 ? somaDias(e.hoje, 31 - dd) : "", valor: r2(t.valor), janela: r2(janela), P: Math.round(P * 1000) / 1000, sj: !!t.sj, pmp: pmp(sai), pagamentos: sai.length, vezes });
    });

    // Ativos no fechamento.
    let ativosHoje = 0, recebido = 0, janelaEmDia = 0;
    const inad31 = new Set(lista.map((x) => x.bill));
    // 29/12/2026: contrato cuja última parcela em aberto vence até o fechamento quita se pagar tudo: sai dos ativos
    // com a chance de pagar (1 − P no 31+; nas parcelas em dia, 1 − chance de não pagar a janela).
    const Pde = new Map(lista.map((x) => [x.bill, x.P]));
    const quitUlt = { n: 0, contratos: 0 };
    (e.ativos || []).forEach((a) => {
      if (!a || exCc.has(String(a.cc))) return;
      ativosHoje++;
      recebido += num(a.recebido);
      const terminaAte = !!a.ult && a.ult <= e.fech && !cancela.has(String(a.bill));
      if (terminaAte && Pde.has(String(a.bill))) { quitUlt.contratos++; quitUlt.n += 1 - Pde.get(String(a.bill)); }
      if (inad31.has(String(a.bill)) || !num(a.janela)) return;
      // Parcelas que vencem até o fechamento, pelo PMP: atrasa com (atrasos ÷ meses do histórico) e, atrasando, só
      // fica sem pagar se costuma pagar depois de ~metade da janela.
      const sai = SA[String(a.bill)] || [];
      const pAtrasa = Math.min(1, sai.length / meses);
      const pTarde = sai.length ? sai.filter((v) => v > d / 2).length / sai.length : 0;
      const naoPaga = pAtrasa * pTarde;
      janelaEmDia += num(a.janela);
      recebe.janelaTotal += num(a.janela);
      recebe.janela += num(a.janela) * (1 - naoPaga);
      recebe.janelaNao += num(a.janela) * naoPaga;
      if (terminaAte) { quitUlt.contratos++; quitUlt.n += 1 - naoPaga; }
    });
    const reservas = (e.reservas || []).filter((r) => r && etapaConta(r.etapa) && !exCc.has(String(r.cc)));
    const nReservas = Math.round(reservas.length * C.reservas);
    const nCancel = Array.from(cancela.values()).length;
    const q = e.quit || {};
    const ritmo = num(q.ritmoDia);
    const fimMes = e.hoje.slice(0, 7) + "-31" < e.fech ? somaDias(e.fech.slice(0, 7) + "-01", -1) : e.fech;
    const quitAteFimMes = Math.round(ritmo * Math.max(0, diasEntre(e.hoje, fimMes)));
    const quitAteFech = Math.round(ritmo * d);
    const nQuitUlt = Math.round(quitUlt.n);
    const ativosFech = ativosHoje + nReservas - nCancel - quitAteFech - nQuitUlt;

    // Recebido até o fechamento: parcelas da janela dos contratos fora do 31+ (taxa de pagamento = 1 − fatia que
    // costuma estar com 1 a 15 dias de atraso) + o vencido curado.
    const pagJanela = recebe.janela;
    const quitMesV = num(q.v) + quitAteFimMes * num(q.vMedio);
    const distMesV = num((e.dist || {}).v);
    const recebidoFech = recebido + pagJanela + curaPaga;
    const base = recebidoFech + quitMesV + distMesV + v31;
    const L = e.meta || {};
    const pctC = ativosFech > 0 ? n31 / ativosFech * 100 : null;
    const pctV = base > 0 ? v31 / base * 100 : null;
    const m100c = num((L.contratos || {}).m100), m100v = num((L.valor || {}).m100);
    return {
      cenario: e.cenario || "base", nome: C.nome, hoje: e.hoje, fech: e.fech, dias: d,
      contratos: { ativos: ativosFech, atraso31: r2(n31), pct: pctC == null ? null : Math.round(pctC * 100) / 100 },
      valor: { atraso31: r2(v31), base: r2(base), recebido: r2(recebidoFech), quitMes: r2(quitMesV), distMes: r2(distMesV), pct: pctV == null ? null : Math.round(pctV * 100) / 100 },
      ponteAtivos: { hoje: ativosHoje, reservas: nReservas, cancelam: nCancel, suspensoes: Array.from(cancela.values()).filter(ehSuspensao).length, quitam: quitAteFech, quitamUltima: nQuitUlt, contratosUltima: quitUlt.contratos, fech: ativosFech },
      previstos: { titulos: ponte.prev, valor: r2(ponte.prevv), saem31: r2(ponte.prevSaem) },
      suspensoes31: { titulos: ponte.susp, valor: r2(ponte.suspv) },
      ponte31: { hoje: ponte.hoje31, hojeV: r2(ponte.hoje31v), curam: r2(ponte.curam), curamV: r2(ponte.curamv), viram: r2(ponte.viram), viramV: r2(ponte.viramv), cancelam: ponte.cancelam, cancelamV: r2(ponte.cancelamv), fech: r2(n31), fechV: r2(v31) },
      gap: {
        contratos: m100c ? Math.max(0, Math.ceil(n31 - m100c / 100 * ativosFech)) : null,
        valor: m100v ? r2(Math.max(0, v31 - m100v / 100 * base)) : null
      },
      recebimentos: { total: r2(pagJanela + curaPaga), janela: r2(recebe.janela), janelaTotal: r2(recebe.janelaTotal), janelaNao: r2(recebe.janelaNao),
        atraso1a15: r2(recebe.atraso1a15), atraso1a15Total: r2(recebe.v1a15), titulos1a15: recebe.q1a15, curados31: r2(recebe.curados) },
      lista: lista.sort((a, b) => b.P * (b.valor + b.janela) - a.P * (a.valor + a.janela))
    };
  }

  // Taxas do histórico de 10/08 a 21/12/2026 (chance de seguir no 31+ ~15 dias depois); usadas quando o servidor
  // não consegue ler o histórico.
  const TAXAS_PADRAO = { "a16-20": 0.4096, "a21-25": 0.5353, "a26-30": 0.5477, "b31-60": 0.6787, "c61-90": 0.8445, "d91-120": 0.8696, "e120+": 0.821,
    sj: { "a16-20": 0.6667, "a21-25": 1, "a26-30": 1, "b31-60": 0.9061, "c61-90": 0.7722, "d91-120": 0.8497, "e120+": 0.9254 } };

  /** 29/12/2026: resumo pequeno da prévia do dia (histórico da aba Meta 2026). out: saída de projecaoMetaDoDia. */
  function resumoPrevia(out, origem) {
    const o = out || {};
    const r = { fech: o.fech || "", em: o.em || "", origem: origem || "7h" };
    ["otimista", "base", "pessimista"].forEach((c) => {
      const x = o.cenarios && o.cenarios[c];
      if (!x) return;
      r[c] = { contratos: x.contratos.pct, valor: x.valor.pct, atraso31: x.valor.atraso31, ativos: x.contratos.ativos, n31: x.contratos.atraso31 };
    });
    return r;
  }

  const API = { TAXAS_PADRAO, pPagaPmp, pmp, projetar, dataFechamento, faixaHist, etapaConta, CENARIOS, diasEntre, somaDias, resumoPrevia };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  if (raiz && typeof raiz === "object" && raiz.window === raiz) raiz.IntegraMetaProjecao = API;
})(typeof window !== "undefined" ? window : this);
