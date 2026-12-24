/* 24/12/2026: cálculo do simulador de renegociação, o mesmo da Área do cliente (vistoria-app/cliente.js, painelReneg)
   e das regras do servidor (api/_lib/cliente.js, avaliarReneg). Usado pelo app de gestão (Cobrança › ficha).
   R: resposta do servidor (total, taxa, parcelaAtual). p: a modalidade. st: { valor, pct, n, bandeira }. */
(function (raiz) {
  const r2 = (v) => Math.round(v * 100) / 100;
  function pmt(v, t, n) {
    n = Math.max(0, Math.round(n || 0));
    if (!(v > 0) || n < 1) return 0;
    if (!(t > 0) || n === 1) return v / n;
    const f = Math.pow(1 + t, n);
    return v * (t * f) / (f - 1);
  }
  function calcular(R, p, st) {
    st = st || {};
    const total = Number(R.total) || 0;
    if (p.mod === "cartao") {
      const max = Math.max(1, p.maxParcelas || 1);
      const n = Math.min(Math.max(st.n || max, 1), max);
      const band = st.bandeira === "eloAmex" ? "eloAmex" : "masterVisa";
      const t = (p.tabela || []).find((x) => x.n === n && x.bandeira === band) || { cobrado: total, parcela: r2(total / n), taxa: 0, repassa: false, bandeira: band };
      return { mod: p.mod, pct: 0, sinal: 0, vMin: 0, vMax: 0, saldo: total, n, nMin: 1, nMax: max, parcela: t.parcela, cartao: t };
    }
    const sMin = Number(p.sinalMin) || 0, sMax = Number(p.sinalMax) || 100;
    const vMin = r2(total * sMin / 100), vMax = r2(total * sMax / 100);
    const pedido = st.valor != null && Number.isFinite(Number(st.valor)) ? Number(st.valor) : total * (st.pct != null ? Number(st.pct) : sMin) / 100;
    const sinal = r2(Math.min(vMax, Math.max(vMin, pedido)));
    const pct = total > 0 ? Math.round(sinal / total * 1000) / 10 : 0;
    const saldo = r2(total - sinal);
    let n, nMin = 1, nMax = 1;
    if (p.mod === "somar") { nMax = Math.max(1, p.maxParcelas || 1); n = Math.min(Math.max(st.n || nMax, 1), nMax); }
    else if (p.mod === "diluir") { n = Math.max(1, p.parcelas || 1); nMin = nMax = n; }
    else {
      const teto = (Number(R.parcelaAtual) || 0) * (p.tetoPct || 110) / 100;
      nMin = teto > 0.009 ? Math.max(1, Math.ceil((saldo - 0.004) / teto)) : 1;
      let g = 0; while (g++ < 240 && pmt(saldo, R.taxa, nMin) > teto + 0.009) nMin++;
      nMax = Math.max(nMin, 36); n = Math.min(Math.max(st.n || nMin, nMin), nMax);
    }
    return { mod: p.mod, pct, sinal, vMin, vMax, saldo, n, nMin, nMax, parcela: r2(pmt(saldo, R.taxa, n)) };
  }
  const api = { pmt, calcular };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else raiz.RenegSimulador = api;
})(typeof window !== "undefined" ? window : globalThis);
