/* 22/12/2026: SDR › Lotes que podem cair nos próximos 30 dias, por empreendimento (pedido de Israel para a SDR
   organizar clientes e corretores interessados com antecedência).
   - Cláusula suspensiva: contrato 0% pago, cláusula ativa no empreendimento; o atraso chega ao limite da cláusula
     em até 30 dias (ou já chegou e falta suspender).
   - NEX: início de contrato (até 10% pago), carta ENTREGUE e com validade jurídica (AR e sem pagamento depois do
     envio); o prazo de 30 dias da entrega termina em até 30 dias (ou já terminou).
   Ficam de fora os casos que a cobrança já tira (sub judice, acordo, pago na Webro, suspensão prorrogada).
   Mostra só a unidade: sem nome nem CPF do comprador. A função de cálculo é pura (testável em node). */
(function(raiz) {
  "use strict";
  const DIA = 86400000;
  const iso = (d) => new Date(d).toISOString().slice(0, 10);
  const somaDias = (hojeIso, n) => iso(Date.parse(hojeIso + "T12:00:00Z") + n * DIA);
  const diasEntre = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / DIA);
  const tituloDe = (v) => String(v == null ? "" : v).replace(/^B-/i, "").split("-")[0].trim();

  /**
   * clientes: linhas da fila do dia. nexPorTitulo: { titulo: [itens NEX] }. hoje: "aaaa-mm-dd".
   * h: { excluido(c), suspensiva(c) -> { ativa, minDias, dias, zero }, pctPago(c), nexValida(item), entregaIso(item) }.
   * Devolve [{ emp, empId, itens: [{ unidade, titulo, motivo, data, faltam }] }], empreendimentos em ordem do lote mais próximo.
   */
  function calcular(clientes, nexPorTitulo, hoje, h, janela) {
    const lim = janela == null ? 30 : janela;
    const porTitulo = new Map();
    (clientes || []).forEach((c) => {
      if (!c || (h.excluido && h.excluido(c))) return;
      const titulo = tituloDe(c.saleId || c.titulo || c.receivableBillId);
      if (!titulo) return;
      const cand = [];
      const s = h.suspensiva ? h.suspensiva(c) : null;
      if (s && s.ativa && s.zero) {
        const faltam = (Number(s.minDias) || 30) - (Number(s.dias) || 0);
        if (faltam <= lim) cand.push({ motivo: "Suspensiva", data: somaDias(hoje, Math.max(0, faltam)), faltam: faltam });
      }
      const pct = h.pctPago ? h.pctPago(c) : null;
      if (pct != null && pct <= 10) {
        (nexPorTitulo[titulo] || []).forEach((it) => {
          if (!h.nexValida(it)) return;
          const ent = h.entregaIso(it);
          if (!ent) return;
          const fim = somaDias(ent, 30);
          const faltam = diasEntre(hoje, fim);
          if (faltam <= lim) cand.push({ motivo: "NEX", data: fim, faltam: faltam });
        });
      }
      if (!cand.length) return;
      cand.sort((a, b) => a.faltam - b.faltam);
      const ant = porTitulo.get(titulo);
      const novo = {
        unidade: String(c.unitName || c.unidade || "").trim() || "Título " + titulo,
        titulo: titulo,
        empId: String(c.enterpriseId || c.costCenterId || ""),
        emp: String(c.enterpriseName || c.costCenterName || c.empreendimento || "Sem empreendimento").trim(),
        motivo: cand[0].motivo,
        motivos: Array.from(new Set(cand.map((x) => x.motivo))),
        data: cand[0].data,
        faltam: cand[0].faltam
      };
      if (!ant || novo.faltam < ant.faltam) porTitulo.set(titulo, novo);
    });
    const grupos = new Map();
    porTitulo.forEach((it) => {
      const k = it.empId || it.emp;
      if (!grupos.has(k)) grupos.set(k, { emp: it.emp, empId: it.empId, itens: [] });
      grupos.get(k).itens.push(it);
    });
    const out = Array.from(grupos.values());
    out.forEach((g) => g.itens.sort((a, b) => a.faltam - b.faltam || a.unidade.localeCompare(b.unidade, "pt-BR")));
    out.sort((a, b) => a.itens[0].faltam - b.itens[0].faltam || a.emp.localeCompare(b.emp, "pt-BR"));
    return out;
  }

  /* Ligações com as regras do Integra (só no navegador). */
  function ajudantesNavegador() {
    const w = raiz;
    return {
      excluido(c) {
        if (typeof w.clientIsSubjudice === "function" ? w.clientIsSubjudice(c) : (c.subjudice === "S" || c.subjudice === true)) return true;
        if (typeof w.clientIsAcordoJudicialQuebrado === "function" && w.clientIsAcordoJudicialQuebrado(c)) return true;
        if (typeof w.clientIsAcordoInternoQuebrado === "function" && w.clientIsAcordoInternoQuebrado(c)) return true;
        if (c.hasOverdueAgreement) return true;
        if (typeof w.getActiveProrrogacaoSuspensao === "function" && w.getActiveProrrogacaoSuspensao(c)) return true;
        if (typeof w.getActiveWebroBaixaOccurrence === "function" && w.getActiveWebroBaixaOccurrence(c)) return true;
        if (typeof w.clientPagoNaWebro === "function" && w.clientPagoNaWebro(c)) return true;
        return false;
      },
      suspensiva(c) {
        const cc = typeof w.clausulaSuspensivaConfig === "function" ? w.clausulaSuspensivaConfig(c.costCenterId, c.unitName) : {};
        const ativa = !!(cc && cc.clausula_suspensiva_ativa);
        if (!ativa) return { ativa: false };
        const minDias = typeof w.clausulaSuspensivaDias === "function" ? w.clausulaSuspensivaDias(cc) : (Number(cc.clausula_suspensiva_dias) || 30);
        const zero = c.isZeroPaid === true || (typeof w.clientIsZeroPercentPaid === "function" && w.clientIsZeroPercentPaid(c));
        const dias = typeof w.clientSuspensivaDias === "function" ? w.clientSuspensivaDias(c) : (Number(c.maxDaysDelay) || 0);
        return { ativa: true, minDias: minDias, dias: dias, zero: zero };
      },
      pctPago(c) { return typeof w.clientPaidPercent === "function" ? w.clientPaidPercent(c) : null; },
      nexValida(it) {
        try { return !!(typeof w.nexIsLegallyValid === "function" && w.nexIsLegallyValid(it).ok); } catch (e) { return false; }
      },
      entregaIso(it) {
        const d = typeof w.nexParseIso === "function" ? w.nexParseIso(it && it.deliveredAt) : String((it && it.deliveredAt) || "").slice(0, 10);
        return /^\d{4}-\d{2}-\d{2}/.test(String(d || "")) ? String(d).slice(0, 10) : "";
      }
    };
  }

  /* Carrega a fila do dia e as NEX e calcula. Devolve { grupos, semDados }. */
  async function carregar() {
    const w = raiz;
    const hoje = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
    let clientes = null;
    try { clientes = typeof w.carregarFilaProntaDoDia === "function" ? await w.carregarFilaProntaDoDia() : null; } catch (e) { clientes = null; }
    if (!Array.isArray(clientes) || !clientes.length) return { grupos: [], semDados: true };
    const nex = {};
    try {
      const docs = w.DadosCobranca && typeof w.DadosCobranca.listarNex === "function" ? await w.DadosCobranca.listarNex({ semHtml: true }) : []; // sem o texto das cartas (pesado; a fila não usa)
      (docs || []).forEach((d) => {
        (Array.isArray(d && d.items) ? d.items : []).forEach((it) => {
          const t = tituloDe(it.titulo || d.titulo || d.saleId || String(d.id || "").split("_")[1]);
          if (!t) return;
          (nex[t] = nex[t] || []).push(Object.assign({ titulo: t }, it));
        });
      });
    } catch (e) { console.warn("[SDR] NEX não carregou", e); }
    return { grupos: calcular(clientes, nex, hoje, ajudantesNavegador()), semDados: false };
  }

  const api = { calcular: calcular, carregar: carregar };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (raiz && raiz.document) raiz.SdrLotesCair = api;
})(typeof window !== "undefined" ? window : globalThis);
