/* Órion (transição) › Dashboard de orçamento › Indicadores e Metas (03/12/2026).
 * Visual no formato do BI (Indicadores e Metas), com os números do Integra (os mesmos do Resumo Geral):
 *  - cartões Saldo orçado (meta) / Saldo realizado / Realizado % da meta, com o velocímetro;
 *  - barras por mês, orçado × realizado, com os valores;
 *  - rosca do acumulado do ano: realizado no período × orçado do ano, e o "potencial de geração de caixa"
 *    (realizado até o último mês filtrado + orçado dos meses que ainda faltam);
 *  - tabela Mês / Orçado / Realizado / Diferença / %.
 * "Saldo" = geração de caixa = receitas − despesas (mesma conta do Resumo). Não grava nada. */
(function () {
  const A = window.OrionResumoApp;
  if (!A) return;
  const VERDE = "#105436", VERDE2 = "#22a06b", CINZA = "#94a3b8", VERM = "#dc2626";

  Object.assign(A, {
    imMi(c) { // centavos → "R$ 12,3 mi" / "R$ 850 mil"
      const v = (c || 0) / 100, a = Math.abs(v);
      if (a >= 1e6) return "R$ " + (v / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " mi";
      if (a >= 1e3) return "R$ " + Math.round(v / 1e3).toLocaleString("pt-BR") + " mil";
      return "R$ " + Math.round(v).toLocaleString("pt-BR");
    },
    imPct(v) { return v == null || !isFinite(v) ? "—" : (v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%"; },

    /** Velocímetro (meia-lua): de 0 a 200% da meta; se o realizado passar disso, a escala cresce de 100 em 100 (300%, 400%…).
     *  O ponteiro marca o realizado; o traço preto, a meta (100%), com o valor escrito ao lado (07/12/2026). */
    imGauge(real, meta) {
      const W = 380, H = 170, cx = W / 2, cy = 140, R = 100, esp = 22;
      const p = meta > 0 ? real / meta : null;
      const esc = p == null ? 2 : Math.max(2, Math.ceil(p)); // fim da escala, em vezes a meta
      const frac = p == null ? 0 : Math.max(0, Math.min(1, p / esc)), fm = 1 / esc;
      const pt = (f, r) => [cx - r * Math.cos(Math.PI * f), cy - r * Math.sin(Math.PI * f)];
      const arco = (f0, f1, cor) => { const [x0, y0] = pt(f0, R), [x1, y1] = pt(f1, R); return `<path d="M${x0},${y0} A${R},${R} 0 0 1 ${x1},${y1}" fill="none" stroke="${cor}" stroke-width="${esp}"/>`; };
      const [mx0, my0] = pt(fm, R - esp / 2 - 4), [mx1, my1] = pt(fm, R + esp / 2 + 4), [tx, ty] = pt(fm, R + esp / 2 + 10);
      const [nx, ny] = pt(frac, R - 6);
      const cor = p == null ? CINZA : p >= 1 ? VERDE2 : p >= 0.9 ? "#f59e0b" : VERM;
      const anc = "middle";
      return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="max-width:340px;display:block;margin:0 auto">
        ${arco(0, 1, "#e2e8f0")}${frac > 0.001 ? arco(0, frac, cor) : ""}
        <line x1="${mx0}" y1="${my0}" x2="${mx1}" y2="${my1}" stroke="#0f172a" stroke-width="3"/>
        <line x1="${cx}" y1="${cy}" x2="${nx}" y2="${ny}" stroke="#334155" stroke-width="3" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="6" fill="#334155"/>
        <text x="${cx}" y="${cy - 34}" text-anchor="middle" font-size="22" font-weight="800" fill="${cor}">${this.imPct(p)}</text>
        <text x="${cx - R}" y="${cy + 16}" text-anchor="middle" font-size="10" fill="#64748b">0%</text>
        <text x="${tx}" y="${ty - 2}" text-anchor="${anc}" font-size="10" font-weight="700" fill="#0f172a">meta ${meta > 0 ? this.imMi(meta) : ""} (100%)</text>
        <text x="${cx + R}" y="${cy + 16}" text-anchor="middle" font-size="10" fill="#64748b">${esc * 100}%</text></svg>${esc > 2 ? `<div style="text-align:center;font-size:0.7rem;color:#64748b">Escala ampliada até ${esc * 100}% porque o realizado passou de 200% da meta.</div>` : ""}`;
    },


    /** Barras agrupadas orçado × realizado por mês, com os valores em cima (aceita negativos). */
    imBarras(meses) {
      const n = meses.length, W = Math.max(640, n * 92), H = 280, padT = 26, padB = 28, padL = 8;
      const vals = meses.flatMap((m) => [m.o, m.r]);
      const max = Math.max(0, ...vals), min = Math.min(0, ...vals), amp = max - min || 1;
      const y = (v) => padT + ((max - v) / amp) * (H - padT - padB);
      const gw = (W - padL * 2) / n, bw = Math.min(34, gw / 2 - 6);
      let svg = `<line x1="${padL}" x2="${W - padL}" y1="${y(0)}" y2="${y(0)}" stroke="#cbd5e1"/>`;
      meses.forEach((m, i) => {
        const x0 = padL + i * gw + gw / 2 - bw - 2;
        [[m.o, CINZA, x0], [m.r, m.r < 0 ? VERM : VERDE2, x0 + bw + 4]].forEach(([v, cor, x]) => {
          const y1 = y(Math.max(v, 0)), y2 = y(Math.min(v, 0)), h = Math.max(1, y2 - y1);
          svg += `<rect x="${x}" y="${y1}" width="${bw}" height="${h}" rx="3" fill="${cor}"/>`;
          if (v) svg += `<text x="${x + bw / 2}" y="${v >= 0 ? y1 - 4 : y2 + 11}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#334155">${this.imMi(v).replace("R$ ", "")}</text>`;
        });
        svg += `<text x="${padL + i * gw + gw / 2}" y="${H - 8}" text-anchor="middle" font-size="11" fill="#475569">${m.rot}</text>`;
      });
      return `<div class="cc-scroll"><svg viewBox="0 0 ${W} ${H}" width="100%" style="min-width:${Math.min(W, 640)}px;display:block">${svg}</svg></div>
        <div style="font-size:0.72rem;color:#475569;display:flex;gap:14px;margin-top:2px"><span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${CINZA}"></span> Orçado (meta)</span><span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${VERDE2}"></span> Realizado</span><span><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:${VERM}"></span> Realizado negativo</span></div>`;
    },

    /** Rosca: quanto do orçado do ano já foi realizado. */
    imRosca(real, metaAno) {
      const R = 62, C = 2 * Math.PI * R, p = metaAno > 0 ? Math.max(0, Math.min(1, real / metaAno)) : 0;
      return `<svg viewBox="0 0 170 170" width="170" height="170" style="display:block;margin:0 auto">
        <circle cx="85" cy="85" r="${R}" fill="none" stroke="#e2e8f0" stroke-width="20"/>
        <circle cx="85" cy="85" r="${R}" fill="none" stroke="${VERDE}" stroke-width="20" stroke-dasharray="${C * p} ${C}" transform="rotate(-90 85 85)"/>
        <text x="85" y="82" text-anchor="middle" font-size="20" font-weight="800" fill="${VERDE}">${this.imPct(metaAno > 0 ? real / metaAno : null)}</text>
        <text x="85" y="100" text-anchor="middle" font-size="10" fill="#64748b">do orçado do ano</text></svg>`;
    },

    htmlIndicadores(r, ms, ref) {
      const C = this.C(), refL = ref.toLowerCase();
      const k = r.kpis.resultado;
      const meses = ms.map((m) => { const x = r.mensal[m - 1]; return { mes: m, rot: C.MESES[m - 1], o: x.res_orcado, r: x.res_realizado }; });
      const metaAno = r.mensal.reduce((s, x) => s + x.res_orcado, 0);
      const ultimo = ms.length ? Math.max(...ms) : 0;
      const restante = r.mensal.filter((x) => x.mes > ultimo).reduce((s, x) => s + x.res_orcado, 0);
      const potencial = k.realizado + restante;
      const pReal = k.orcado ? k.realizado / k.orcado : null;
      const card = (tit, val, sub, cor) => `<div style="flex:1;min-width:200px;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px;border-top:4px solid ${cor}">
        <div style="font-size:0.72rem;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.04em">${tit}</div>
        <div style="font-size:1.6rem;font-weight:800;color:${cor};margin-top:4px">${val}</div><div style="font-size:0.72rem;color:#64748b;margin-top:2px">${sub}</div></div>`;
      const caixa = (tit, corpo) => `<div style="background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px"><div style="font-weight:800;color:${VERDE};font-size:0.9rem;margin-bottom:8px">${tit}</div>${corpo}</div>`;
      const f = (c) => C.fmtReais(c, true);
      const corV = (v) => (v < 0 ? VERM : v > 0 ? "#047857" : "#475569");
      const linhas = meses.map((m, i) => { const d = m.r - m.o; return `<tr style="${i % 2 ? "background:#f8fafc" : ""}"><td>${m.rot}</td><td class="is-right">${f(m.o)}</td><td class="is-right"><b>${f(m.r)}</b></td><td class="is-right" style="color:${corV(d)};font-weight:700">${f(d)}</td><td class="is-right">${this.imPct(m.o > 0 ? m.r / m.o : null)}</td></tr>`; }).join("");
      const dTot = k.realizado - k.orcado;
      return `<div style="display:flex;gap:12px;flex-wrap:wrap;margin:6px 0 14px">
          ${card(`Saldo ${refL} (meta)`, this.imMi(k.orcado), `Receitas − despesas ${refL} no período`, "#64748b")}
          ${card("Saldo realizado", this.imMi(k.realizado), `Diferença: ${this.imMi(dTot)}`, k.realizado < 0 ? VERM : VERDE)}
          ${card("Realizado % da meta", this.imPct(pReal), this.farol(k.semaforo), pReal != null && pReal >= 1 ? VERDE2 : "#f59e0b")}
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px;margin-bottom:12px">
          ${caixa("Atingimento da meta no período", this.imGauge(k.realizado, k.orcado) + `<div style="text-align:center;font-size:0.75rem;color:#64748b">Realizado ${this.imMi(k.realizado)} de ${this.imMi(k.orcado)} ${refL}</div>`)}
          ${caixa("Acumulado do ano", `<div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;justify-content:center">${this.imRosca(k.realizado, metaAno)}
            <div style="font-size:0.8rem;color:#334155;line-height:1.7">
              <div>Realizado no período: <b>${this.imMi(k.realizado)}</b></div>
              <div>${ref} do ano: <b>${this.imMi(metaAno)}</b></div>
              <div style="margin-top:6px;padding:8px 10px;border-radius:8px;background:#ecfdf5;color:${VERDE}">Potencial geração de caixa no ano<br><span style="font-size:1.25rem;font-weight:800">${this.imMi(potencial)}</span>
              <div style="font-size:0.68rem;color:#475569">realizado até ${ultimo ? C.MESES[ultimo - 1] : "—"} + ${refL} dos meses que faltam (${this.imMi(restante)})</div></div></div></div>`)}
        </div>
        ${caixa(`Geração de caixa por mês: ${refL} × realizado`, this.imBarras(meses))}
        <div class="or-sec">Mês a mês</div>
        <div class="cc-scroll"><table class="cc-table"><colgroup><col style="width:80px"><col span="3" style="width:160px"><col style="width:90px"></colgroup>
          <thead><tr><th>Mês</th><th class="is-right">${ref}</th><th class="is-right">Realizado</th><th class="is-right">Diferença</th><th class="is-right">%</th></tr></thead>
          <tbody>${linhas}<tr class="or-total"><td>Total</td><td class="is-right">${f(k.orcado)}</td><td class="is-right">${f(k.realizado)}</td><td class="is-right">${f(dTot)}</td><td class="is-right">${this.imPct(pReal)}</td></tr></tbody></table></div>
        <div style="font-size:0.72rem;color:#64748b;margin-top:6px">Saldo = receitas − despesas (a mesma conta do Resumo Geral). Meta = ${refL} do período. % = realizado ÷ ${refL} (só quando o ${refL} do mês é positivo).
          <a style="font-weight:700;color:${VERDE};cursor:pointer" onclick="OrionDashOrcamento.ir('analitico1')">Abrir Analítico I →</a></div>`;
    }
  });

  const orig = A.htmlResultado;
  A.htmlResultado = function () {
    const h = orig.apply(this, arguments);
    if (this !== A || this.modoDash !== "indicadores" || !this.resultado) return h;
    try {
      const C = this.C(), F = window.OrionFiltros, d = this.resultado;
      const ms = F.mesesAtivos(this, d.ate);
      const fd = F.filtrarEmpresas(this, d.desp, d.real.alocacoes), fr = F.filtrarEmpresas(this, d.rec, d.real.alocacoes);
      const r = C.resumoGeral(fd.linhas, fr.linhas, fd.alocacoes, ms);
      const ref = this.base === "forecast" ? "Forecast" : "Orçado";
      const info = h.slice(0, h.indexOf("</div>") + 6);
      return info + this.htmlIndicadores(r, ms, ref);
    } catch (e) { console.warn("[Resumo] indicadores", e); return h; }
  };
})();
