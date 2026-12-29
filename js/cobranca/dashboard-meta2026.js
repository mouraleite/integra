/* 29/12/2026: Dashboard › aba "Meta 2026" (mesmo gráfico da Cobrança no app de gestão).
   Meses: número oficial (configuracoes cobranca/meta_2026 › oficial), fechamento do 2º dia útil
   (inadimplencia_snapshots.extra.meta2026 com fechamento) e o mês atual (extra.meta2026 do último retrato).
   Prévia do próximo fechamento: extra.projecao do último retrato, uma coluna por cenário (otimista, base, pessimista). */
(function () {
  "use strict";
  const est = { dados: null, erro: "", lendo: false, sel: "" };
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const pct2 = (v) => (v == null ? "—" : num(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%");
  const brl = (v) => num(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const int = (v) => Math.round(num(v)).toLocaleString("pt-BR");
  const dataBr = (iso) => { const s = String(iso || ""); return s.length >= 10 ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : s; };
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const rotMes = (m) => { const [y, mm] = String(m).split("-"); return (MESES[Number(mm) - 1] || m) + "/" + String(y || "").slice(2); };
  const COR = { "120": "#1b8253", "100": "#1b8253", "80": "#f59e0b", fora: "#dc2626", "": "#94a3b8" };
  const CEN = [["otimista", "Otimista"], ["base", "Base"], ["pessimista", "Pessimista"]];
  let seq = 0;

  async function ler() {
    const MI = window.IntegraMetaInad;
    if (!MI) throw new Error("regra da meta não carregada");
    const sb = window.sb;
    if (!sb) throw new Error("banco indisponível");
    const [cfgR, fechR, ultR] = await Promise.all([
      sb.from("configuracoes").select("valor").eq("chave", "cobranca/meta_2026").maybeSingle(),
      sb.from("inadimplencia_snapshots").select("date, extra").eq("is_month_close", true).gte("date", "2026-07-01").order("date", { ascending: true }),
      sb.from("inadimplencia_snapshots").select("date, extra").order("date", { ascending: false }).limit(1)
    ]);
    let bruta = cfgR && cfgR.data && cfgR.data.valor;
    if (typeof bruta === "string") { try { bruta = JSON.parse(bruta); } catch (e) { bruta = null; } }
    const cfg = MI.config(bruta);
    const fech = {};
    ((fechR && fechR.data) || []).forEach((s) => { const m = s.extra && s.extra.meta2026; if (m && m.fechamento && m.mes) fech[m.mes] = m; });
    const ult = ultR && Array.isArray(ultR.data) ? ultR.data[0] : null;
    const hoje = new Date().toISOString().slice(0, 10);
    const mesAtual = hoje.slice(0, 7);
    const agora = ult && ult.extra && ult.extra.meta2026 && ult.extra.meta2026.mes === mesAtual ? ult.extra.meta2026 : null;
    const pts = MI.meses(cfg.inicio, mesAtual).map((m) => {
      const of = cfg.oficial[m], f = fech[m];
      let p;
      if (of) p = { mes: m, valor: num(of.valor), contratos: num(of.contratos), fonte: "oficial" };
      else if (f) p = { mes: m, valor: f.valor.pct, contratos: f.contratos.pct, fonte: "fechamento", det: f };
      else if (m === mesAtual && agora) p = { mes: m, valor: agora.valor.pct, contratos: agora.contratos.pct, fonte: "hoje", parcial: true, det: agora, snap: ult.date };
      else p = { mes: m, valor: null, contratos: null, fonte: "sem" };
      return p;
    });
    const pr = ult && ult.extra && ult.extra.projecao;
    const proj = pr && pr.cenarios && pr.cenarios.base && pr.fech >= hoje ? pr : null;
    return { cfg, pts, proj, snap: ult ? ult.date : "" };
  }

  function barras(pts, linhas, titulo) {
    const W = 760, H = 250, X0 = 10, X1 = 640, Y0 = 22, Y1 = 200;
    const fmt = (v) => num(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const max = Math.max(0.01, ...pts.map((p) => num(p.v)), ...linhas.map((l) => num(l.v))) * 1.12;
    const y = (v) => Y1 - (num(v) / max) * (Y1 - Y0);
    const passo = (X1 - X0) / Math.max(1, pts.length), larg = Math.min(46, passo * 0.6);
    const id = "dm26-" + (++seq);
    let g = "";
    pts.forEach((p, i) => {
      const cx = X0 + passo * (i + 0.5), tem = p.v != null, topo = tem ? y(p.v) : Y1;
      g += `<g data-dm26="${esc(p.id)}" style="cursor:pointer">
        <rect x="${(cx - passo / 2).toFixed(1)}" y="${Y0 - 16}" width="${passo.toFixed(1)}" height="${H - Y0 + 16}" fill="${p.sel ? "#eef2f6" : "transparent"}"/>
        ${p.sep ? `<line x1="${(cx - passo / 2).toFixed(1)}" x2="${(cx - passo / 2).toFixed(1)}" y1="${Y0 - 10}" y2="${Y1}" stroke="#cbd5e1" stroke-dasharray="3 3"/>` : ""}
        ${tem ? `<rect x="${(cx - larg / 2).toFixed(1)}" y="${topo.toFixed(1)}" width="${larg.toFixed(1)}" height="${(Y1 - topo).toFixed(1)}" rx="3" fill="${p.cor}"${p.parcial ? ' opacity=".85"' : ""}/>` : ""}
        ${tem && p.parcial ? `<rect x="${(cx - larg / 2).toFixed(1)}" y="${topo.toFixed(1)}" width="${larg.toFixed(1)}" height="${(Y1 - topo).toFixed(1)}" rx="3" fill="url(#${id})"/>` : ""}
        <text x="${cx.toFixed(1)}" y="${(topo - 5).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="700" fill="#1f2937">${tem ? fmt(p.v) : "—"}</text>
        <text x="${cx.toFixed(1)}" y="${Y1 + 16}" text-anchor="middle" font-size="12" fill="#475569">${esc(p.rot)}</text>
        ${p.nota ? `<text x="${cx.toFixed(1)}" y="${Y1 + 30}" text-anchor="middle" font-size="10" fill="#94a3b8">${esc(p.nota)}</text>` : ""}
      </g>`;
    });
    const L = linhas.map((l) => ({ l, yl: y(l.v), yt: y(l.v) + 4 })).sort((a, b) => a.yl - b.yl);
    for (let i = 1; i < L.length; i++) if (L[i].yt - L[i - 1].yt < 14) L[i].yt = L[i - 1].yt + 14;
    const lin = L.map(({ l, yl, yt }) => `<line x1="${X0}" x2="${X1}" y1="${yl.toFixed(1)}" y2="${yl.toFixed(1)}" stroke="${l.cor}" stroke-width="1.8"${l.traco ? ' stroke-dasharray="6 4"' : ""}/>
      <text x="${X1 + 8}" y="${yt.toFixed(1)}" font-size="12" fill="${l.cor}" font-weight="700">${esc(l.rot)} ${fmt(l.v)}</text>`).join("");
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(titulo)}">
      <defs><pattern id="${id}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="3.5" height="7" fill="rgba(255,255,255,.45)"/></pattern></defs>
      <line x1="${X0}" x2="${X1}" y1="${Y1}" y2="${Y1}" stroke="#cbd5e1"/>${g}${lin}</svg>`;
  }

  function html() {
    const MI = window.IntegraMetaInad;
    if (est.erro) return `<div class="crm-card" style="padding:20px">Meta indisponível: ${esc(est.erro)}</div>`;
    if (!est.dados) return `<div class="crm-card" style="padding:20px">Calculando a Meta 2026…</div>`;
    const D = est.dados, Lc = D.cfg.linhas, pr = D.proj;
    const linhas = (k) => [
      { v: Lc[k].c80, cor: "#f59e0b", rot: "80%", traco: true },
      { v: Lc[k].m100, cor: "#1b8253", rot: "100%" },
      { v: Lc[k].c120, cor: "#111827", rot: "120%", traco: true }
    ];
    const ehProj = est.sel.indexOf("proj") === 0;
    const graf = (k, titulo) => barras(D.pts.map((p) => ({ id: p.mes, rot: rotMes(p.mes), v: p[k], cor: COR[MI.faixa(p[k], Lc[k])], parcial: p.parcial, nota: p.parcial ? "até hoje" : "", sel: est.sel === p.mes }))
      .concat(pr ? CEN.map(([c, nome], i) => {
        const r = pr.cenarios[c] || pr.cenarios.base, v = r[k] ? r[k].pct : null;
        return { id: "proj-" + c, rot: nome, v, cor: COR[MI.faixa(v, Lc[k])], parcial: true, nota: i === 1 ? "prévia " + dataBr(pr.fech).slice(0, 5) : "", sel: ehProj, sep: i === 0 };
      }) : []), linhas(k), titulo);
    const ult = D.pts.filter((p) => p.valor != null).slice(-1)[0];
    const chip = (v, lin) => { const f = MI.faixa(v, lin); return `<b style="color:${COR[f]}">${pct2(v)}</b> <small>${esc(MI.NOME_FAIXA[f] || "")}</small>`; };
    let det = "";
    if (ehProj && pr) {
      const B = pr.cenarios.base, pa = B.ponteAtivos || {}, p31 = B.ponte31 || {}, rc = B.recebimentos || {};
      det = `<div class="crm-card" style="padding:16px;margin-top:12px">
        <b>Prévia do fechamento de ${esc(dataBr(pr.fech))}</b> <small>(apura ${esc(rotMes(pr.mes))})</small>
        <table class="cc-table" style="margin-top:8px"><thead><tr><th>Cenário</th><th>Contratos %</th><th>Contratos 31+</th><th>Contratos ativos</th><th>Valor %</th><th>Atraso 31+</th><th>Faltam p/ meta 100%</th></tr></thead><tbody>
        ${CEN.map(([c, nome]) => { const r = pr.cenarios[c]; if (!r) return ""; const g = r.gap || {};
          return `<tr><td><b>${nome}</b></td><td>${chip(r.contratos.pct, Lc.contratos)}</td><td>${int(r.contratos.atraso31)}</td><td>${int(r.contratos.ativos)}</td><td>${chip(r.valor.pct, Lc.valor)}</td><td>${brl(r.valor.atraso31)}</td><td>${g.contratos || g.valor ? int(g.contratos || 0) + " contratos · " + brl(g.valor || 0) : "dentro da meta"}</td></tr>`; }).join("")}
        </tbody></table>
        <div style="margin-top:10px;line-height:1.7;font-size:.9rem">
          <b>Contratos ativos (base)</b>: hoje ${int(pa.hoje)} + reservas em finalização ${int(pa.reservas)} − cancelamentos ${int(pa.cancelam)}${pa.suspensoes != null ? ` (${int(pa.suspensoes)} por suspensão)` : ""} − quitações no ritmo do mês ${int(pa.quitam)}${pa.quitamUltima != null ? ` − quitações pela última parcela ${int(pa.quitamUltima)} <small>(${int(pa.contratosUltima)} contratos terminam até ${esc(dataBr(pr.fech))})</small>` : ""} = <b>${int(pa.fech)}</b><br>
          <b>Contratos 31+ (base)</b>: hoje ${int(p31.hoje)} − pagam ${int(p31.curam)} + viram 31+ ${int(p31.viram)} − cancelam ${int(p31.cancelam)} = <b>${int(p31.fech)}</b><br>
          ${B.previstos ? `<b>Pagamentos previstos</b> (promessas e sinais de acordo até ${esc(dataBr(pr.fech))}): ${int(B.previstos.titulos)} títulos, ${brl(B.previstos.valor)}; tiram ${int(B.previstos.saem31)} do 31+ no base<br>` : ""}
          <b>Recebimentos esperados</b>: ${brl(rc.total)}<br>
          <small style="color:#64748b">Chance de pagar pelo prazo médio de pagamento (PMP) de cada título. Otimista: mais pagamentos e promessas cumpridas (80%); base: 50% das promessas; pessimista: 20% das promessas, só suspensões já agendadas e metade das reservas.</small>
        </div></div>`;
    } else if (est.sel) {
      const p = D.pts.find((x) => x.mes === est.sel);
      if (p) {
        const fonte = p.fonte === "oficial" ? "número oficial do e-mail Resultado inadimplência" : p.fonte === "fechamento" ? "fechamento do Integra (2º dia útil)" : p.fonte === "hoje" ? "até hoje (retrato de " + dataBr(p.snap) + ")" : "sem apuração";
        det = `<div class="crm-card" style="padding:16px;margin-top:12px"><b>${esc(rotMes(p.mes))}</b> · ${esc(fonte)}<br>Valor ${chip(p.valor, Lc.valor)} · Contratos ${chip(p.contratos, Lc.contratos)}
          ${p.det ? `<br>Atraso 31+ <b>${brl(p.det.valor.atraso31)}</b> ÷ base <b>${brl(p.det.valor.base)}</b> · Títulos 31+ <b>${int(p.det.contratos.atraso31)}</b> ÷ contratos ativos <b>${int(p.det.contratos.ativos)}</b>` : ""}</div>`;
      }
    }
    return `<div class="crm-card" style="padding:18px">
      <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:baseline">
        <h3 style="margin:0;color:#105436">🎯 Meta de inadimplência 2026</h3>
        <small style="color:#64748b">${ult ? `${esc(rotMes(ult.mes))}${ult.parcial ? " (até hoje)" : ""}: valor ${chip(ult.valor, Lc.valor)} · contratos ${chip(ult.contratos, Lc.contratos)}` : ""}</small>
      </div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:6px">
        ${pr ? `<small style="color:#64748b">Prévia calculada em ${esc(dataBr(String(pr.em || "").slice(0, 10)))} ${esc(String(pr.em || "").slice(11, 16))} UTC</small>` : `<small style="color:#b45309">A prévia do próximo fechamento ainda não foi calculada hoje.</small>`}
        <button type="button" class="btn btn-secondary" id="dm26-atualizar" style="height:30px;padding:0 12px;font-size:.8rem"${est.atualizando ? " disabled" : ""}>${est.atualizando ? "Calculando… (até 1 min)" : "Atualizar prévia agora"}</button>
        ${est.msg ? `<small style="color:${est.msgErro ? "#b91c1c" : "#1b8253"}">${esc(est.msg)}</small>` : ""}
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:16px;margin-top:12px">
        <div><div style="font-weight:700;margin-bottom:4px">Valor em atraso 31+ ÷ carteira (%)</div>${graf("valor", "Valor em atraso 31+")}</div>
        <div><div style="font-weight:700;margin-bottom:4px">Contratos com 31+ dias ÷ contratos ativos (%)</div>${graf("contratos", "Contratos 31+")}</div>
      </div>
      <div style="font-size:.82rem;color:#475569;margin-top:6px"><b style="color:#f59e0b">- - Curva 80%</b> (reduzir 5%) · <b style="color:#1b8253">— Meta 100%</b> (reduzir 10%) · <b>- - Curva 120%</b> (reduzir 15%). Sem a empresa 3 (Terra do Araçari). Clique num mês ou numa coluna da prévia para ver a conta.</div>
    </div>${det}`;
  }

  function pintar() {
    const root = document.getElementById("inadimplencia-meta2026-root");
    if (!root) return;
    root.innerHTML = html();
    const bt = document.getElementById("dm26-atualizar");
    if (bt) bt.addEventListener("click", atualizar);
    root.querySelectorAll("[data-dm26]").forEach((g) => {
      g.addEventListener("click", () => { const m = g.getAttribute("data-dm26"); const grupo = (x) => (x.indexOf("proj") === 0 ? "proj" : x);
        est.sel = grupo(est.sel) === grupo(m) ? "" : m; pintar(); });
    });
  }

  async function atualizar() {
    if (est.atualizando) return;
    est.atualizando = true; est.msg = ""; est.msgErro = false; pintar();
    try {
      const r = await fetch("/api/meta-previa", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.erro || ("Erro " + r.status));
      est.msg = "Prévia atualizada.";
      est.atualizando = false;
      await render(true);
      return;
    } catch (e) { est.msg = (e && e.message) || String(e); est.msgErro = true; }
    est.atualizando = false; pintar();
  }

  async function render(forcar) {
    pintar();
    if (est.lendo || (est.dados && !forcar)) return;
    est.lendo = true; est.erro = "";
    try { est.dados = await ler(); } catch (e) { est.erro = (e && e.message) || String(e); }
    est.lendo = false;
    pintar();
  }

  function abrirAba(aba) {
    document.querySelectorAll("[data-inad-aba]").forEach((b) => {
      const on = b.getAttribute("data-inad-aba") === aba;
      b.classList.toggle("is-active", on); b.setAttribute("aria-selected", on ? "true" : "false");
    });
    const geral = document.getElementById("inadimplencia-dashboard-root");
    const meta = document.getElementById("inadimplencia-meta2026-root");
    if (geral) geral.style.display = aba === "meta" ? "none" : "";
    if (meta) meta.style.display = aba === "meta" ? "" : "none";
    if (aba === "meta") render();
  }

  window.DashboardMeta2026 = { render, abrirAba };
})();
