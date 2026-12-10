/*
 * Integra no celular › gráficos simples sem biblioteca (10/12/2026).
 * velocimetro(pct, opts): meia-lua em SVG de 0 a 100% (passa de 100% e fica cheio, com o número real no centro).
 *   opts.rotulo  texto embaixo do número
 *   opts.marca   ponteiro fino do planejado (0–100)
 *   opts.cor     cor fixa; sem ela usa opts.faixas [[até, cor], …] (padrão: verde até 85, laranja até 100, vermelho)
 *   opts.texto   texto do centro no lugar do "%"
 *   opts.grande  versão maior (tela do MKT)
 *   opts.extremos [texto da esquerda, texto da direita] embaixo das pontas do arco (ex.: ["0%", "4%"])
 */
(function () {
  "use strict";

  const FAIXAS = [[85, "#1b8253"], [100, "#f59e0b"], [Infinity, "#dc2626"]];
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  // Ponto da meia-lua (centro 60,60, raio r) para a fração f de 0 a 1, da esquerda para a direita.
  function ponto(f, r) {
    const a = Math.PI * (1 - f);
    return [60 + r * Math.cos(a), 60 - r * Math.sin(a)];
  }
  function arco(f0, f1, r) {
    const [x0, y0] = ponto(f0, r), [x1, y1] = ponto(f1, r);
    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  }

  function velocimetro(pct, opts) {
    const o = opts || {};
    const v = pct == null ? null : num(pct);
    const f = v == null ? 0 : Math.max(0, Math.min(1, v / 100));
    const faixas = o.faixas || FAIXAS;
    const corFinal = o.cor || (faixas.find((x) => (v == null ? 0 : v) <= x[0]) || faixas[faixas.length - 1])[1];
    const texto = o.texto != null ? o.texto : (v == null ? "—" : v.toLocaleString("pt-BR", { maximumFractionDigits: v >= 10 ? 0 : 1 }) + "%");
    let marca = "";
    if (o.marca != null) {
      const fm = Math.max(0, Math.min(1, num(o.marca) / 100));
      const [a1, b1] = ponto(fm, 40), [a2, b2] = ponto(fm, 56);
      marca = `<line x1="${a1.toFixed(2)}" y1="${b1.toFixed(2)}" x2="${a2.toFixed(2)}" y2="${b2.toFixed(2)}" stroke="#0f172a" stroke-width="2.2" stroke-linecap="round"/>`;
    }
    return `<div class="gv${o.grande ? " grande" : ""}"><svg viewBox="0 0 120 70" role="img" aria-label="${esc(o.rotulo || "")} ${esc(texto)}">
        <path d="${arco(0, 1, 48)}" fill="none" stroke="#e2e8f0" stroke-width="12" stroke-linecap="round"/>
        ${f > 0.001 ? `<path d="${arco(0, f, 48)}" fill="none" stroke="${corFinal}" stroke-width="12" stroke-linecap="round"/>` : ""}
        ${marca}
        <text x="60" y="58" text-anchor="middle" class="gv-num">${esc(texto)}</text>
        ${o.extremos ? `<text x="12" y="69.5" text-anchor="middle" class="gv-ext">${esc(o.extremos[0])}</text><text x="108" y="69.5" text-anchor="middle" class="gv-ext">${esc(o.extremos[1])}</text>` : ""}
      </svg>${o.rotulo ? `<div class="gv-rot">${esc(o.rotulo)}</div>` : ""}</div>`;
  }

  window.IntegraCelularGraf = { velocimetro };
})();
