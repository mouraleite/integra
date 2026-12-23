/*
 * Integra no celular › gráficos simples sem biblioteca (10/12/2026).
 * velocimetro(pct, opts): meia-lua em SVG de 0 a 100% com ponteiro. Passa de 100% e o ponteiro fica no fim,
 * com o número real embaixo. O número e os textos ficam em HTML embaixo do arco (nada se sobrepõe).
 *   opts.texto    número grande embaixo do arco (padrão: o próprio %)
 *   opts.rotulo   texto pequeno embaixo do número
 *   opts.partes   [{ v, cor, listra }] trechos empilhados do arco (somam o valor); sem ele, um trecho só na cor da faixa
 *   opts.cor      cor fixa do trecho único; sem ela usa opts.faixas [[até, cor], …] (padrão: verde até 85, laranja até 100, vermelho)
 *   opts.extremos [texto da esquerda, texto da direita] embaixo das pontas do arco (ex.: ["0%", "4%"])
 *   opts.grande   versão maior (tela do MKT)
 * 12/12/2026: o visual do MKT é o padrão de todos (arco verde-escuro #1b8253, trilho em zonas suaves).
 */
(function () {
  "use strict";

  const FAIXAS = [[85, "#1b8253"], [100, "#f59e0b"], [Infinity, "#dc2626"]];
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const CX = 110, CY = 104, R = 86, ESP = 16;
  let seq = 0;

  // Ponto da meia-lua para a fração f de 0 a 1, da esquerda para a direita.
  function ponto(f, r) {
    const a = Math.PI * (1 - f);
    return [CX + r * Math.cos(a), CY - r * Math.sin(a)];
  }
  function arco(f0, f1, r) {
    const [x0, y0] = ponto(f0, r), [x1, y1] = ponto(f1, r);
    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  }
  const fracao = (v) => Math.max(0, Math.min(1, v / 100));

  function velocimetro(pct, opts) {
    const o = opts || {};
    const v = pct == null ? null : num(pct);
    const faixas = o.faixas || FAIXAS;
    const corFaixa = (x) => (faixas.find((f) => x <= f[0]) || faixas[faixas.length - 1])[1];
    const texto = o.texto != null ? o.texto : (v == null ? "—" : v.toLocaleString("pt-BR", { maximumFractionDigits: v >= 10 ? 0 : 1 }) + "%");
    const id = "gv" + (++seq);
    const partes = (o.partes && o.partes.length ? o.partes : [{ v: v || 0, cor: o.cor || corFaixa(v || 0) }]).filter((p) => num(p.v) > 0);

    // 12/12/2026: padrão do app (o mesmo do MKT): trilho com as zonas bem suaves, verde até 85% e laranja no fim.
    // Não aceita mais cor de trilho por tela, para todos os velocímetros ficarem iguais.
    const zonas = [[0, 0.85, "#e3f1e8"], [0.85, 1, "#fde8c8"]]
      .map((z) => `<path d="${arco(z[0], z[1], R)}" fill="none" stroke="${z[2]}" stroke-width="${ESP}"/>`).join("");

    // Trechos coloridos, um depois do outro (ex.: realizado e, em seguida, comprometido listrado).
    let ini = 0, trechos = "";
    partes.forEach((p) => {
      const fim = Math.min(1, ini + num(p.v) / 100);
      if (fim - ini > 0.002) {
        trechos += `<path d="${arco(ini, fim, R)}" fill="none" stroke="${p.cor}" stroke-width="${ESP}"/>`;
        if (p.listra) trechos += `<path d="${arco(ini, fim, R)}" fill="none" stroke="url(#${id}l)" stroke-width="${ESP}"/>`;
      }
      ini = fim;
    });

    // Marcas da escala a cada 10%, por dentro do arco.
    let marcas = "";
    for (let i = 0; i <= 10; i++) {
      const longa = i % 5 === 0;
      const [a1, b1] = ponto(i / 10, R - ESP / 2 - 4), [a2, b2] = ponto(i / 10, R - ESP / 2 - (longa ? 12 : 8));
      marcas += `<line x1="${a1.toFixed(1)}" y1="${b1.toFixed(1)}" x2="${a2.toFixed(1)}" y2="${b2.toFixed(1)}" stroke="#94a3b8" stroke-width="${longa ? 1.6 : 1}" stroke-linecap="round"/>`;
    }

    // Ponteiro no total.
    const total = o.partes ? partes.reduce((t, p) => t + num(p.v), 0) : (v || 0);
    const fp = fracao(total);
    const [px, py] = ponto(fp, R - ESP / 2 - 5);
    const ang = Math.PI * (1 - fp), nx = Math.sin(ang) * 4.2, ny = Math.cos(ang) * 4.2;
    const ponteiro = v == null ? "" : `<g class="gv-pont">
        <path d="M ${(CX - nx).toFixed(2)} ${(CY - ny).toFixed(2)} L ${px.toFixed(2)} ${py.toFixed(2)} L ${(CX + nx).toFixed(2)} ${(CY + ny).toFixed(2)} Z" fill="#0f172a"/>
        <circle cx="${CX}" cy="${CY}" r="8" fill="#0f172a"/><circle cx="${CX}" cy="${CY}" r="3.2" fill="#fff"/></g>`;

    const svg = `<svg viewBox="0 0 220 114" role="img" aria-label="${esc(o.rotulo || "")} ${esc(texto)}">
        <defs><pattern id="${id}l" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="3" height="6" fill="rgba(255,255,255,.5)"/></pattern></defs>
        <path d="${arco(0, 1, R)}" fill="none" stroke="#eef2f6" stroke-width="${ESP + 5}" stroke-linecap="round"/>
        ${zonas}${trechos}${marcas}${ponteiro}
      </svg>`;
    return `<div class="gv${o.grande ? " grande" : ""}">
        <div class="gv-arco">${svg}${o.extremos ? `<div class="gv-ext"><span>${esc(o.extremos[0])}</span><span>${esc(o.extremos[1])}</span></div>` : ""}</div>
        <div class="gv-num">${esc(texto)}</div>
        ${o.rotulo ? `<div class="gv-rot">${esc(o.rotulo)}</div>` : ""}
      </div>`;
  }

  /**
   * 20/12/2026: barras por mês com linhas de meta (Meta 2026 da Cobrança). Quanto menor, melhor.
   * pts: [{ id, rot, v, cor, parcial, sel }]  linhas: [{ v, cor, rot, traco }]  opts: { casas, sufixo, alvo }
   * Cada barra vira um <g data-<alvo>="id"> para a tela ligar o toque. Valores e rótulos em SVG (sem sobreposição:
   * os rótulos das linhas ficam numa coluna à direita).
   */
  function barrasMeta(pts, linhas, opts) {
    const o = opts || {};
    const W = 340, H = 178, X0 = 8, X1 = 278, Y0 = 18, Y1 = 146;
    const casas = o.casas == null ? 2 : o.casas;
    const fmt = (v) => num(v).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
    const vals = pts.map((p) => Math.max(num(p.v), p.faixa ? num(p.faixa[1]) : 0)).concat((linhas || []).map((l) => num(l.v)));
    const max = Math.max(0.01, ...vals) * 1.12;
    const y = (v) => Y1 - (num(v) / max) * (Y1 - Y0);
    const n = Math.max(1, pts.length), passo = (X1 - X0) / n, larg = Math.min(30, passo * 0.62);
    const id = "gb" + (++seq);
    let barras = "";
    pts.forEach((p, i) => {
      const cx = X0 + passo * (i + 0.5);
      const temV = p.v != null;
      const topo = temV ? y(p.v) : Y1;
      barras += `<g data-${esc(o.alvo || "barra")}="${esc(p.id)}" style="cursor:pointer">
        <rect x="${(cx - passo / 2).toFixed(1)}" y="${Y0 - 14}" width="${passo.toFixed(1)}" height="${H - Y0 + 14}" fill="${p.sel ? "#eef2f6" : "transparent"}"/>
        ${temV ? `<rect x="${(cx - larg / 2).toFixed(1)}" y="${topo.toFixed(1)}" width="${larg.toFixed(1)}" height="${(Y1 - topo).toFixed(1)}" rx="3" fill="${p.cor || "#64748b"}"${p.parcial ? ` opacity=".85"` : ""}/>` : ""}
        ${temV && p.parcial ? `<rect x="${(cx - larg / 2).toFixed(1)}" y="${topo.toFixed(1)}" width="${larg.toFixed(1)}" height="${(Y1 - topo).toFixed(1)}" rx="3" fill="url(#${id}l)"/>` : ""}
        <text x="${cx.toFixed(1)}" y="${((p.faixa ? Math.min(topo, y(p.faixa[1])) : topo) - 4).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="#1f2937">${temV ? fmt(p.v) : "—"}</text>
        <text x="${cx.toFixed(1)}" y="${Y1 + 13}" text-anchor="middle" font-size="10" fill="#475569">${esc(p.rot)}</text>
        ${temV && p.faixa ? `<line x1="${cx.toFixed(1)}" x2="${cx.toFixed(1)}" y1="${y(p.faixa[1]).toFixed(1)}" y2="${y(p.faixa[0]).toFixed(1)}" stroke="#334155" stroke-width="1.4"/><line x1="${(cx - 5).toFixed(1)}" x2="${(cx + 5).toFixed(1)}" y1="${y(p.faixa[1]).toFixed(1)}" y2="${y(p.faixa[1]).toFixed(1)}" stroke="#334155" stroke-width="1.4"/><line x1="${(cx - 5).toFixed(1)}" x2="${(cx + 5).toFixed(1)}" y1="${y(p.faixa[0]).toFixed(1)}" y2="${y(p.faixa[0]).toFixed(1)}" stroke="#334155" stroke-width="1.4"/>` : ""}
        ${p.parcial || p.nota ? `<text x="${cx.toFixed(1)}" y="${Y1 + 25}" text-anchor="middle" font-size="8" fill="#94a3b8">${esc(p.nota || "até hoje")}</text>` : ""}
      </g>`;
    });
    // Rótulos das linhas na coluna da direita, afastados se ficarem perto demais.
    const L = (linhas || []).map((l) => ({ l, yl: y(l.v), yt: y(l.v) + 3 })).sort((a, b) => a.yl - b.yl);
    for (let i = 1; i < L.length; i++) if (L[i].yt - L[i - 1].yt < 11) L[i].yt = L[i - 1].yt + 11;
    const lin = L.map(({ l, yl, yt }) => `<line x1="${X0}" x2="${X1}" y1="${yl.toFixed(1)}" y2="${yl.toFixed(1)}" stroke="${l.cor}" stroke-width="1.6"${l.traco ? ` stroke-dasharray="5 3"` : ""}/>
        <text x="${X1 + 5}" y="${yt.toFixed(1)}" font-size="9" fill="${l.cor}" font-weight="700">${esc(l.rot)} ${fmt(l.v)}</text>`).join("");
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(o.titulo || "")}">
      <defs><pattern id="${id}l" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="3" height="6" fill="rgba(255,255,255,.45)"/></pattern></defs>
      <line x1="${X0}" x2="${X1}" y1="${Y1}" y2="${Y1}" stroke="#cbd5e1"/>
      ${barras}${lin}
    </svg>`;
  }

  window.IntegraCelularGraf = { velocimetro, barrasMeta };
})();
