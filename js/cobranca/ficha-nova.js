/* 23/12/2026: Ficha do cliente — Modelo 45 ("Cards + relógio do contrato", 3 colunas: dados à esquerda, resumo e
   extrato no centro, ocorrências à direita) em validação. Antes era o Modelo 43.
   Só o ADMINISTRADOR PRINCIPAL escolhe o modelo novo (no botão Detalhes ou na chave no topo da ficha; FichaModelo abaixo). A ficha atual continua igual para todos.
   Usa só o que a ficha já carregou (AppState e os campos da aba Contrato de Venda): nenhuma chamada nova ao
   Sienge ou ao CV e nenhuma gravação. Os botões da "Gestão de contrato" chamam as funções que já existem. */
(function () {
  "use strict";

  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const num = (n) => (Number(n) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // Velocímetro igual ao do app (vistoria-app/graficos.js): meia-lua 0–100 com ponteiro, trilho em zonas suaves.
  const velocimetro = (function () {
    const CX = 110, CY = 104, R = 86, ESP = 16; let seq = 0;
    const ponto = (f, r) => { const a = Math.PI * (1 - f); return [CX + r * Math.cos(a), CY - r * Math.sin(a)]; };
    const arco = (f0, f1, r) => { const [x0, y0] = ponto(f0, r), [x1, y1] = ponto(f1, r); return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`; };
    const e = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    return function (pct, o) {
      o = o || {}; seq++;
      const v = pct == null ? null : Math.max(0, Number(pct) || 0), fp = Math.max(0, Math.min(1, (v || 0) / 100));
      const zonas = [[0, 0.85, "#e3f1e8"], [0.85, 1, "#fde8c8"]].map((z) => `<path d="${arco(z[0], z[1], R)}" fill="none" stroke="${z[2]}" stroke-width="${ESP}"/>`).join("");
      const trecho = v && fp > 0.002 ? `<path d="${arco(0, fp, R)}" fill="none" stroke="${o.cor || "#1b8253"}" stroke-width="${ESP}"/>` : "";
      let marcas = "";
      for (let i = 0; i <= 10; i++) {
        const longa = i % 5 === 0, [a1, b1] = ponto(i / 10, R - ESP / 2 - 4), [a2, b2] = ponto(i / 10, R - ESP / 2 - (longa ? 12 : 8));
        marcas += `<line x1="${a1.toFixed(1)}" y1="${b1.toFixed(1)}" x2="${a2.toFixed(1)}" y2="${b2.toFixed(1)}" stroke="#94a3b8" stroke-width="${longa ? 1.6 : 1}" stroke-linecap="round"/>`;
      }
      const [px, py] = ponto(fp, R - ESP / 2 - 5), ang = Math.PI * (1 - fp), nx = Math.sin(ang) * 4.2, ny = Math.cos(ang) * 4.2;
      const ponteiro = v == null ? "" : `<path d="M ${(CX - nx).toFixed(2)} ${(CY - ny).toFixed(2)} L ${px.toFixed(2)} ${py.toFixed(2)} L ${(CX + nx).toFixed(2)} ${(CY + ny).toFixed(2)} Z" fill="#0f172a"/><circle cx="${CX}" cy="${CY}" r="8" fill="#0f172a"/><circle cx="${CX}" cy="${CY}" r="3.2" fill="#fff"/>`;
      return `<div class="fn-gv"><div class="fn-gv-arco"><svg viewBox="0 0 220 114" role="img" aria-label="${e(o.rotulo)} ${e(o.texto)}">
        <path d="${arco(0, 1, R)}" fill="none" stroke="#eef2f6" stroke-width="${ESP + 5}" stroke-linecap="round"/>${zonas}${trecho}${marcas}${ponteiro}</svg>
        ${o.extremos ? `<div class="fn-gv-ext"><span>${e(o.extremos[0])}</span><span>${e(o.extremos[1])}</span></div>` : ""}</div>
        <div class="fn-gv-num">${e(o.texto)}</div>${o.rotulo ? `<div class="fn-gv-rot" style="color:${o.cor || "inherit"}">${e(o.rotulo)}</div>` : ""}</div>`;
    };
  })();
  const txt = (id) => { const el = document.getElementById(id); const t = el ? String(el.textContent || "").trim() : ""; return t && t !== "---" && t !== "Carregando..." ? t : ""; };
  const dia = (s) => { const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
  const br = (s) => { const d = dia(s); return d ? String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear() : "—"; };
  const difDias = (a, b) => { const x = dia(a), y = dia(b); return x && y ? Math.round((x - y) / 864e5) : null; };
  const iniciais = (n) => String(n || "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();

  const CSS = `
  #tab-ficha-nova{--fn-ve:#105436;--fn-vc:#1b8253;--fn-la:#f37021;--fn-tx:#1c2e24;--fn-tm:#6b8474;--fn-rd:#b91c1c;--fn-rdl:#fde2e0;}
  .fn-wrap{display:flex;flex-direction:column;gap:12px;color:var(--fn-tx);font-size:13px;padding-bottom:70px;position:relative;}
  /* A ficha cabe na janela: a barra de ações rola de lado em vez de alargar a tela toda. */
  .fn-bar{width:0;min-width:100%;box-sizing:border-box;}
  .fn-grade3>*{min-width:0;}
  .fn-aviso{padding:8px 12px;border-radius:8px;background:#fff7ed;border:1px dashed #fdba74;color:#9a3412;font-size:12px;}
  .fn-topo{display:flex;flex-wrap:wrap;gap:12px;align-items:stretch;}
  .fn-cab{flex:1 1 420px;background:#fff;border-radius:12px;box-shadow:0 2px 10px rgba(16,84,54,.10);padding:12px 14px;}
  .fn-cab h2{margin:0;font-size:16px;font-weight:800;color:var(--fn-tx);}
  .fn-selos{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;}
  .fn-selo{display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:999px;font-size:11px;font-weight:700;background:#ecfdf3;color:var(--fn-ve);}
  .fn-selo.is-rd{background:var(--fn-rdl);color:var(--fn-rd);}
  .fn-selo.is-la{background:#fff1e7;color:#c2410c;}
  .fn-score{flex:0 1 420px;background:#fff;border-radius:12px;box-shadow:0 2px 10px rgba(16,84,54,.10);padding:10px 14px;display:flex;align-items:center;gap:12px;}
  .fn-score>b{font-size:11px;color:var(--fn-tm);letter-spacing:.04em;}
  .fn-faixas{flex:1;display:grid;grid-template-columns:2fr 1fr 1fr;gap:3px;position:relative;padding:8px 0;}
  .fn-faixa{border-radius:4px;color:#fff;text-align:center;font-size:10px;font-weight:700;line-height:1.15;padding:4px 2px;}
  .fn-faixa small{display:block;font-weight:500;opacity:.85;}
  .fn-marca{position:absolute;top:0;bottom:0;width:0;}
  .fn-marca:before,.fn-marca:after{content:"";position:absolute;left:-6px;border:6px solid transparent;}
  .fn-marca:before{top:-4px;border-top-color:#1c2e24;}
  .fn-marca:after{bottom:-4px;border-bottom-color:#1c2e24;}
  .fn-pts{font-size:12px;color:var(--fn-tm);white-space:nowrap;}
  .fn-grade{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:12px;}
  .fn-card{background:#fff;border-radius:12px;box-shadow:0 2px 10px rgba(16,84,54,.10);overflow:hidden;}
  .fn-card-h{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 14px;font-size:12px;font-weight:800;letter-spacing:.03em;text-transform:uppercase;}
  .fn-card-h.is-ve{background:var(--fn-ve);color:#fff;}
  .fn-card-h.is-cl{background:#fff;color:var(--fn-ve);border-bottom:1px solid #e5efe9;}
  .fn-card-h button{background:transparent;border:0;color:inherit;font-size:11px;cursor:pointer;opacity:.85;text-transform:none;}
  .fn-card-b{padding:10px 14px;}
  .fn-campos{display:grid;grid-template-columns:1fr 1fr;gap:8px 14px;}
  .fn-campo span{display:block;font-size:10px;font-weight:700;color:var(--fn-tm);text-transform:uppercase;letter-spacing:.03em;}
  .fn-campo b{font-weight:500;}
  .fn-campo.is-larga{grid-column:1/-1;}
  .fn-campo i{color:#94a3b8;}
  .fn-col{display:flex;flex-direction:column;gap:12px;min-width:0;}
  .fn-kpis{display:grid;grid-template-columns:1fr 1fr;gap:10px;}
  .fn-kpi{border:1px solid #e5efe9;border-bottom:3px solid var(--fn-vc);border-radius:10px;padding:8px 12px;}
  .fn-kpi.is-rd{border-bottom-color:var(--fn-rd);}
  .fn-kpi span{font-size:11px;font-weight:800;color:var(--fn-ve);}
  .fn-kpi.is-rd span,.fn-kpi.is-rd strong{color:var(--fn-rd);}
  .fn-kpi strong{display:block;font-size:24px;line-height:1.1;color:var(--fn-ve);}
  .fn-kpi small{color:var(--fn-tm);}
  .fn-barra-t{display:flex;justify-content:space-between;gap:8px;margin:12px 0 4px;font-size:11px;}
  .fn-barra-t b{color:var(--fn-ve);}
  .fn-barra{position:relative;height:10px;border-radius:999px;background:#e5efe9;margin-top:18px;}
  .fn-barra>i{position:absolute;left:0;top:0;bottom:0;border-radius:999px;background:linear-gradient(90deg,#1b8253,#4ade80);}
  .fn-barra>em{position:absolute;top:-19px;transform:translateX(-50%);background:var(--fn-ve);color:#fff;font-style:normal;font-size:10px;font-weight:800;padding:1px 6px;border-radius:999px;}
  .fn-anos{position:relative;height:16px;margin-top:3px;font-size:10px;color:var(--fn-tm);}
  .fn-anos span{position:absolute;transform:translateX(-50%);white-space:nowrap;}
  .fn-anos span:before{content:"";position:absolute;left:50%;top:-8px;height:6px;border-left:1px solid #b6c8bd;}
  .fn-ext-acoes{display:flex;flex-wrap:wrap;gap:6px;padding:8px 14px 0;}
  .fn-chip{border:1px solid #d6e4dc;background:#fff;border-radius:999px;padding:4px 10px;font-size:11px;font-weight:700;color:var(--fn-ve);cursor:pointer;}
  .fn-chip.is-on{background:var(--fn-ve);color:#fff;border-color:var(--fn-ve);}
  .fn-chip.is-rd{color:var(--fn-rd);border-color:#f5b5ad;}
  .fn-chip.is-rd.is-on{background:var(--fn-rd);color:#fff;}
  .fn-chip[disabled]{opacity:.5;cursor:not-allowed;}
  .fn-ext{max-height:420px;overflow:auto;margin-top:8px;}
  .fn-ext table{width:100%;font-size:12px;border-collapse:collapse;}
  .fn-boleto{border:1px solid #16a34a;background:#f0fdf4;color:#15803d;border-radius:999px;padding:1px 10px;font-size:11px;font-weight:700;cursor:pointer;}
  .fn-boleto:hover{background:#16a34a;color:#fff;}
  .fn-ext th{position:sticky;top:0;background:#f3f8f5;color:var(--fn-ve);font-size:10.5px;text-transform:uppercase;letter-spacing:.03em;padding:6px 8px;text-align:left;}
  .fn-ext td{padding:5px 8px;border-bottom:1px solid #eef2ef;}
  .fn-card-h svg,.fn-menu-h svg{width:16px;height:16px;display:inline-block;vertical-align:-3px;margin-right:4px;}
  .fn-ext td.is-r,.fn-ext th.is-r{text-align:right;white-space:nowrap;}
  .fn-ext td.is-c,.fn-ext th.is-c{text-align:center;white-space:nowrap;}
  /* Extrato enxuto: colunas do tamanho do conteúdo, sem quebrar linha, para sobrar largura às laterais. */
  .fn-ext table.cc-table{table-layout:auto;font-size:11.5px;}
  .fn-ext .cc-table th,.fn-ext .cc-table td{white-space:nowrap;padding:4px 7px;overflow:visible;text-overflow:clip;}
  .fn-ext .cc-table th{font-size:10px;letter-spacing:.02em;}
  .fn-ext .cc-table th:first-child,.fn-ext .cc-table td:first-child{width:1%;}
  .fn-ext .fn-boleto{padding:0 8px;font-size:10.5px;}
  .fn-ext-acoes{gap:5px;}
  .fn-ext-acoes .fn-chip{white-space:nowrap;}
  .fn-ext tr.is-venc td{background:#fff5f4;color:var(--fn-rd);}
  .fn-var{font-size:10px;color:var(--fn-tm);margin-left:4px;}
  .fn-grade3.is-palco>.fn-palco{grid-column:2 / 4;min-width:0;display:flex;flex-direction:column;}
  .fn-palco .fn-card-h button{border:0;background:rgba(255,255,255,.15);color:#fff;border-radius:999px;padding:3px 12px;font-weight:700;cursor:pointer;font-size:11px;}
  .fn-palco-corpo{padding:12px;overflow:auto;min-height:320px;flex:1;}
  .fn-grade3.is-ajuste>.fn-palco{min-height:0;}
  .fn-palco-corpo>.fn-no-palco{padding-bottom:0!important;}
  @media (max-width:1100px){.fn-grade3.is-palco>.fn-palco{grid-column:auto;}}
  .fn-campo.fn-pessoa-tit{padding-bottom:2px;border-bottom:1px solid #e2e8f0;margin-top:4px;}
  .fn-campo.fn-pessoa-tit span{font-size:11px;font-weight:800;color:#105436;}
  .fn-st{display:inline-block;padding:1px 8px;border-radius:999px;font-size:10px;font-weight:700;white-space:nowrap;}
  .fn-st.is-pg{background:#dcfce7;color:#166534;}.fn-st.is-vc{background:#fee2e2;color:#b91c1c;}.fn-st.is-ds{background:#f1f5f9;color:#475569;}
  .fn-var.is-rd{color:var(--fn-rd);}
  .fn-bar{position:sticky;bottom:0;z-index:5;display:flex;align-items:center;flex-wrap:wrap;gap:8px;overflow-x:visible;padding:8px 10px;background:#fff;border-radius:12px;box-shadow:0 -2px 12px rgba(16,84,54,.12);}
  .fn-gestao{display:inline-flex;align-items:center;gap:6px;background:var(--fn-la);color:#fff;border:0;border-radius:10px;padding:8px 14px;font-weight:800;cursor:pointer;white-space:nowrap;box-shadow:0 2px 8px rgba(243,112,33,.35);}
  .fn-bar-sep{font-size:10px;font-weight:800;color:var(--fn-tm);letter-spacing:.05em;white-space:nowrap;margin-left:6px;}
  .fn-atalho{display:inline-flex;align-items:center;gap:5px;border:1px solid #d6e4dc;background:#f8fbf9;color:var(--fn-ve);border-radius:999px;padding:6px 11px;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap;}
  .fn-atalho svg,.fn-gestao svg{width:14px;height:14px;}
  .fn-menu{position:absolute;left:0;bottom:62px;z-index:6;width:min(760px,100%);background:#fff;border-radius:14px;box-shadow:0 10px 40px rgba(12,41,29,.25);}
  .fn-menu-h{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:12px 16px;border-bottom:1px solid #eef2ef;}
  .fn-menu-h b{display:block;font-size:14px;}
  .fn-menu-h small{color:var(--fn-tm);}
  .fn-menu-x{border:0;background:transparent;font-size:18px;cursor:pointer;color:#64748b;line-height:1;}
  .fn-menu-b{padding:10px 16px 14px;max-height:62vh;overflow:auto;}
  .fn-g-t{font-size:10px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;margin:8px 0 6px;}
  .fn-top{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;}
  .fn-top button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;min-height:64px;border:0;border-radius:10px;color:#fff;font-weight:700;font-size:12px;cursor:pointer;padding:8px;}
  .fn-top button svg{width:20px;height:20px;}
  .fn-grupos{display:grid;grid-template-columns:1fr 1fr;gap:4px 18px;}
  .fn-it{display:flex;align-items:center;gap:9px;width:100%;border:0;background:transparent;text-align:left;padding:5px 4px;border-radius:7px;cursor:pointer;color:var(--fn-tx);font-size:12.5px;}
  .fn-it:hover{background:#f3f8f5;}
  .fn-it .fn-ic{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:6px;background:#f1f5f3;flex:none;}
  .fn-it .fn-ic svg{width:14px;height:14px;}
  .fn-it.is-off{color:#94a3b8;cursor:not-allowed;}
  .fn-it.is-off .fn-ic{opacity:.55;}
  .fn-it .fn-tag{margin-left:auto;font-size:10px;font-weight:700;color:#b45309;background:#fef3c7;border-radius:999px;padding:1px 7px;white-space:nowrap;}
  .fn-tog{margin-left:auto;width:32px;height:18px;border-radius:999px;background:#cbd5e1;position:relative;flex:none;}
  .fn-tog:after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#fff;transition:left .15s;}
  .fn-tog.is-on{background:var(--fn-vc);}
  .fn-tog.is-on:after{left:16px;}
  .fn-perfil{flex:0 1 260px;background:#ecfdf3;border-radius:12px;box-shadow:0 2px 10px rgba(16,84,54,.10);padding:10px 14px;}
  .fn-perfil span{display:block;font-size:10px;font-weight:800;color:var(--fn-tm);letter-spacing:.05em;}
  .fn-perfil b{display:block;font-size:13px;color:var(--fn-ve);margin-top:2px;}
  .fn-perfil small{color:var(--fn-tm);font-size:11px;}
  .fn-gv-box{padding:12px 14px 14px;}
  .fn-card-h .fn-ver-calc{opacity:1;display:inline-flex;align-items:center;gap:4px;border:1px solid #cfe3d8;border-radius:999px;padding:3px 10px;font-weight:800;color:var(--fn-ve);background:#f3f8f5;}
  .fn-card-h .fn-ver-calc:hover{background:var(--fn-ve);color:#fff;}
  .fn-card-h .fn-ver-calc svg{width:13px;height:13px;margin:0;vertical-align:0;}
  .fn-gv{text-align:center;}
  .fn-gv-arco{position:relative;width:100%;max-width:200px;margin:0 auto;}
  .fn-gv svg{width:100%;display:block;}
  .fn-gv-ext{display:flex;justify-content:space-between;padding:0 2px;margin-top:2px;font-size:10.5px;font-weight:700;color:var(--fn-tm);}
  .fn-gv-num{font-size:20px;font-weight:800;color:var(--fn-tx,#1c2e24);line-height:1.1;margin-top:4px;}
  .fn-gv-rot{font-size:12px;font-weight:700;margin-top:2px;}
  .fn-gv-perfil{margin-top:10px;background:#ecfdf3;border-radius:10px;padding:8px 12px;}
  .fn-gv-perfil span{display:block;font-size:10px;font-weight:800;color:var(--fn-tm);letter-spacing:.05em;}
  .fn-gv-perfil b{display:block;font-size:12.5px;line-height:1.25;color:var(--fn-ve);margin-top:2px;}
  .fn-gv-perfil small{color:var(--fn-tm);font-size:11px;}
  .fn-faixas.is-5{grid-template-columns:3fr 1.5fr 2fr 1.5fr 2fr;}
  .fn-grade3{display:grid;grid-template-columns:clamp(290px,22vw,370px) minmax(0,1fr) clamp(290px,22vw,370px);gap:12px;align-items:start;}
  .fn-lado{display:flex;flex-direction:column;gap:12px;min-width:0;}
  .fn-sec{border-top:1px solid #eef2ef;}
  .fn-sec>summary{list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:space-between;padding:8px 14px;font-size:11px;font-weight:800;color:var(--fn-ve);text-transform:uppercase;letter-spacing:.03em;background:#f6faf7;}
  .fn-sec>summary::-webkit-details-marker{display:none;}
  .fn-sec>summary:after{content:"▾";font-size:12px;color:var(--fn-tm);}
  .fn-sec:not([open])>summary:after{content:"▸";}
  .fn-sec .fn-campos{padding:8px 14px 10px;}
  .fn-sec>summary svg{width:14px;height:14px;vertical-align:-2px;margin-right:4px;}
  .fn-campo b.is-q{font-weight:600;font-size:12px;}
  .fn-alerta{display:inline-flex;align-items:center;gap:4px;margin:6px 6px 0 0;padding:2px 9px;border-radius:999px;font-size:11px;font-weight:700;background:#fff1e7;color:#c2410c;border:1px solid #fdba74;}
  .fn-mini{display:inline-flex;align-items:center;gap:4px;margin-top:6px;padding:2px 9px;border-radius:999px;font-size:11px;font-weight:700;background:#fff;color:var(--fn-ve);border:1px solid #b6c8bd;cursor:pointer;}
  .fn-cards4{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;}
  /* 24/12/2026: 4 cards lado a lado e, embaixo, a barra de quanto já foi pago (sem os cartões de datas). */
  .fn-meio.is-pago{display:flex;flex-direction:column;gap:10px;}
  .fn-pago{padding:2px 2px 0;}
  .fn-pago-t{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:11px;font-weight:800;color:var(--fn-tm);letter-spacing:.04em;}
  .fn-pago-t em{font-style:normal;font-size:13px;color:var(--fn-ve);letter-spacing:0;}
  .fn-pago .fn-barra{margin-top:6px;}
  .fn-pago small{display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px 12px;margin-top:6px;font-size:11px;color:var(--fn-tm);}
  .fn-pago-l{display:flex;align-items:center;gap:12px;margin-top:6px;}
  .fn-pago-d{flex:none;display:flex;flex-direction:column;gap:1px;font-size:12px;color:var(--fn-tx,#1c2e24);}
  .fn-pago-d small{display:block;margin:0;font-size:9.5px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;color:var(--fn-tm);}
  .fn-pago-d.is-dir{text-align:right;}
  .fn-pago-d.is-qt b{color:var(--fn-ve);}
  .fn-pago-bw{flex:1;position:relative;display:flex;flex-direction:column;}
  .fn-pago .fn-pago-bw .fn-barra.is-grossa{flex:none;height:20px;}
  .fn-pago-l:has(.fn-pago-bw){align-items:flex-start;}
  .fn-pago-l:has(.fn-pago-bw) .fn-pago-bw{margin-top:6px;}
  .fn-pago-m{position:relative;transform:translateX(-50%);width:max-content;max-width:220px;margin-top:4px;text-align:center;font-size:11.5px;color:var(--fn-tx,#1c2e24);line-height:1.25;}
  .fn-pago-m::before{content:"";display:block;width:0;height:0;margin:0 auto 2px;border:5px solid transparent;border-bottom-color:var(--fn-tm);border-top:0;}
  .fn-pago-m small{display:block;margin:0;font-size:9.5px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;color:var(--fn-tm);}
  .fn-pago-m span{display:block;font-size:10.5px;color:var(--fn-tm);}
  .fn-pago-m.is-rd small,.fn-pago-m.is-rd b{color:#b91c1c;}
  .fn-pago .fn-barra.is-grossa{flex:1;height:20px;margin-top:0;}
  .fn-barra.is-grossa>em{top:50%;transform:translateY(-50%);background:none;padding:0;font-size:11px;}
  .fn-barra.is-grossa>em.dentro{color:#fff;}
  .fn-barra.is-grossa>em.fora{color:var(--fn-ve);}
  .fn-lin{display:flex;align-items:center;gap:6px;margin-top:2px;}
  .fn-princ{font-style:normal;font-size:10px;font-weight:700;color:#166534;background:#dcfce7;border-radius:999px;padding:1px 7px;}
  .fn-copiar{background:none;border:0;padding:2px;cursor:pointer;color:var(--color-primary,#105436);display:inline-flex;}
  .fn-copiar svg{width:13px;height:13px;}
  .fn-pago-q{text-align:center;margin-top:6px;font-size:11.5px;font-weight:700;color:var(--fn-tm);}
  @media (max-width:700px){.fn-cards4{grid-template-columns:1fr 1fr;}}
  .fn-c4{border:1px solid #e3ece6;border-radius:10px;padding:8px 12px;border-bottom:3px solid var(--fn-ve);}
  .fn-c4 span{display:block;font-size:10px;font-weight:800;color:var(--fn-ve);letter-spacing:.04em;}
  .fn-c4 strong{display:block;font-size:22px;line-height:1.15;color:var(--fn-ve);}
  .fn-c4 small{display:block;font-size:10.5px;line-height:1.35;color:var(--fn-tm);margin-top:2px;}
  .fn-c4 b{display:block;font-size:14px;color:var(--fn-tx,#1c2e24);white-space:nowrap;}
  .fn-c4.is-rd{border-bottom-color:var(--fn-rd);} .fn-c4.is-rd span,.fn-c4.is-rd strong{color:var(--fn-rd);}
  .fn-c4.is-la{border-bottom-color:var(--fn-la);} .fn-c4.is-la span,.fn-c4.is-la strong{color:#c2410c;}
  .fn-c4.is-cz{border-bottom-color:#334155;} .fn-c4.is-cz span,.fn-c4.is-cz strong{color:#334155;}
  .fn-meio{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);gap:12px;padding:12px 14px;}
  .fn-relogio{border:1px solid #e3ece6;border-radius:10px;padding:10px 12px;}
  .fn-relogio>b{display:block;font-size:10px;font-weight:800;color:var(--fn-tm);letter-spacing:.05em;margin-bottom:8px;}
  .fn-relogio .fn-barra{margin-top:4px;}
  .fn-caixas{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:12px;}
  .fn-caixa{border:1px solid #cfe0d6;border-radius:8px;padding:5px 4px;text-align:center;background:#f6faf7;}
  .fn-caixa span{display:block;font-size:9px;font-weight:800;color:var(--fn-tm);letter-spacing:.03em;}
  .fn-caixa b{display:block;font-size:13px;color:var(--fn-ve);}
  .fn-caixa.is-hj{background:#fff1e7;border-color:#fdba74;} .fn-caixa.is-hj b{color:#c2410c;}
  .fn-relogio small{display:block;margin-top:6px;font-size:10px;color:var(--fn-tm);}
  .fn-card-h.is-la{background:var(--fn-la);color:#fff;}
  .fn-card-h .fn-add{background:#fff;color:#c2410c;border:0;border-radius:999px;padding:2px 10px;font-size:11px;font-weight:800;cursor:pointer;text-transform:none;}
  .fn-oc-b{padding:10px 12px;display:flex;flex-direction:column;gap:8px;}
  .fn-oc-vazio{border:1px dashed #b6c8bd;border-radius:8px;padding:8px 10px;color:var(--fn-tm);font-size:12px;}
  .fn-oc-t{font-size:10px;font-weight:800;color:var(--fn-la);letter-spacing:.05em;margin-top:4px;}
  .fn-ev{border:1px solid #e3ece6;border-left:3px solid var(--fn-vc);border-radius:8px;padding:6px 10px;font-size:12px;}
  .fn-ev.is-rd{border-left-color:var(--fn-rd);}
  .fn-ev.is-oc{border-left-color:#2563eb;}
  .fn-ev b{display:block;font-size:11px;color:var(--fn-vc);}
  .fn-ev.is-rd b{color:var(--fn-rd);} .fn-ev.is-oc b{color:#2563eb;}
  .fn-ev p{margin:2px 0 0;color:var(--fn-tx);overflow-wrap:anywhere;}
  .fn-ver{border:1px solid #fdba74;background:#fff7ed;color:#c2410c;border-radius:8px;padding:6px;font-size:12px;font-weight:700;cursor:pointer;}
  .fn-bar-sep.is-jd{color:var(--fn-rd);}
  .fn-atalho.is-jd{border-color:#f5b5ad;background:#fff5f4;color:var(--fn-rd);}
  .fn-topo.is-45{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:0;background:#fff;border-radius:12px;box-shadow:0 2px 10px rgba(16,84,54,.10);overflow:hidden;}
  .fn-topo.is-45.is-so{grid-template-columns:1fr;}
  .fn-topo.is-45>div{box-shadow:none;border-radius:0;flex:none;min-width:0;}
  .fn-topo.is-45>div+div{border-left:1px solid #eef2ef;}
  .fn-topo.is-45 .fn-cab h2{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:15px;}
  .fn-topo.is-45 .fn-score{display:block;padding:8px 14px;}
  .fn-score-t{display:flex;justify-content:space-between;align-items:baseline;font-size:10px;font-weight:800;color:var(--fn-tm);letter-spacing:.05em;}
  .fn-score-t b{font-size:13px;color:var(--fn-tx);letter-spacing:0;}
  .fn-topo.is-45 .fn-faixas{padding:7px 0 6px;gap:2px;}
  .fn-topo.is-45 .fn-faixa{font-size:9.5px;padding:4px 1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
  .fn-topo.is-45 .fn-faixa small{display:block;font-size:8.5px;opacity:.9;}
  .fn-topo.is-45 .fn-faixa{padding:4px 2px;}
  .fn-topo.is-45 .fn-perfil{background:#ecfdf3;padding:8px 14px;}
  .fn-topo.is-45 .fn-perfil b{font-size:12.5px;line-height:1.25;}
  .fn-relogio .fn-barra{margin-top:2px;}
  .fn-relogio-t{display:flex !important;justify-content:space-between;align-items:center;gap:8px;}
  .fn-relogio-t em{font-style:normal;background:var(--fn-ve);color:#fff;border-radius:999px;padding:1px 8px;font-size:10px;letter-spacing:0;}
  .fn-card-h>span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
  .fm-piloto{display:inline-flex;align-items:center;padding:2px 9px;border-radius:999px;background:#fff7ed;border:1px solid #fdba74;color:#9a3412;font-size:11px;font-weight:700;cursor:help;}
  @media (max-width:900px){.fn-topo.is-45{grid-template-columns:1fr;}.fn-topo.is-45>div+div{border-left:0;border-top:1px solid #eef2ef;}}
  /* 24/12/2026: as três colunas terminam na mesma altura. A altura vem dos Dados do cliente (ou das ocorrências, se
     forem mais altas); o extrato não empurra a linha: ocupa o que sobra e rola por dentro. */
  .fn-grade3{align-items:stretch;}
  .fn-grade3>.fn-col{height:0;min-height:100%;}
  .fn-col>.fn-card:last-child{flex:1;min-height:0;display:flex;flex-direction:column;}
  .fn-col .fn-ext{flex:1;max-height:none;min-height:220px;}
  .fn-lado>.fn-card:first-child{flex:1;}
  @media (max-width:1100px){.fn-grade3{grid-template-columns:1fr;}.fn-meio{grid-template-columns:1fr;}.fn-grade3>.fn-col{height:auto;min-height:0;}.fn-col .fn-ext{max-height:420px;}.fn-lado>.fn-card:first-child{flex:none;}}
  @media (max-width:900px){.fn-grade{grid-template-columns:1fr;}.fn-grupos{grid-template-columns:1fr;}.fn-top{grid-template-columns:1fr 1fr;}.fn-campos{grid-template-columns:1fr 1fr;}}
  @media (max-width:640px){.fn-score{flex-wrap:wrap;}.fn-faixa small{display:none;}.fn-menu{bottom:58px;}}
  /* 24/12/2026: barra inferior com ícones em destaque (círculo colorido por grupo + contador). */
  .fn-bar{gap:4px;padding:7px 10px;}
  .fn-bar-div{width:1px;align-self:stretch;background:#e2e8e4;margin:2px 4px;flex:none;}
  .fn-at{--c:#1b8253;--f:#e8f5ee;display:inline-flex;align-items:center;gap:7px;border:0;background:transparent;color:var(--fn-tx);border-radius:10px;padding:4px 9px 4px 4px;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap;transition:background .15s;}
  .fn-at .fn-at-i{position:relative;display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50%;background:var(--f);color:var(--c);flex:none;transition:background .15s,color .15s;}
  .fn-at .fn-at-i svg{width:18px;height:18px;}
  .fn-at .fn-at-n{position:absolute;top:-5px;right:-7px;min-width:16px;height:16px;padding:0 4px;box-sizing:border-box;border-radius:999px;background:var(--c);color:#fff;font-size:9.5px;font-weight:800;line-height:16px;text-align:center;border:2px solid #fff;}
  .fn-at:hover{background:var(--f);}
  .fn-at:hover .fn-at-i{background:var(--c);color:#fff;}
  .fn-at:hover .fn-at-n{background:#fff;color:var(--c);border-color:var(--c);}
  .fn-at:focus-visible{outline:2px solid var(--c);outline-offset:1px;}
  .fn-at.g-ve{--c:#1b8253;--f:#e8f5ee;} .fn-at.g-az{--c:#2563eb;--f:#eaf1fe;} .fn-at.g-la{--c:#ea6a12;--f:#fff1e6;} .fn-at.g-rd{--c:#c0392b;--f:#fdecea;}
  .fn-grade3.is-dir-fechado{grid-template-columns:clamp(290px,22vw,370px) minmax(0,1fr) 44px;}
  .fn-dir-faixa{display:flex;flex-direction:column;align-items:center;gap:10px;width:44px;padding:10px 0;border:0;border-radius:12px;background:#fff;box-shadow:0 1px 4px rgba(16,84,54,.12);cursor:pointer;color:#ea6a12;align-self:stretch;}
  .fn-dir-faixa:hover{background:#fff1e6;}
  .fn-dir-faixa svg{width:18px;height:18px;}
  .fn-dir-ic{position:relative;display:inline-flex;}
  .fn-dir-ic b{position:absolute;top:-7px;right:-9px;min-width:16px;height:16px;padding:0 4px;box-sizing:border-box;border-radius:999px;background:#ea6a12;color:#fff;font-size:9.5px;line-height:16px;text-align:center;}
  .fn-dir-tx{writing-mode:vertical-rl;transform:rotate(180deg);font-size:12px;font-weight:800;color:#334155;white-space:nowrap;}
  .fn-oc-acoes{display:inline-flex;align-items:center;gap:6px;}
  .fn-recolher{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border:0;border-radius:50%;background:rgba(255,255,255,.25);color:#fff;cursor:pointer;padding:0;}
  .fn-recolher:hover{background:rgba(255,255,255,.45);}
  .fn-recolher svg{width:16px;height:16px;}
  @media (max-width:1100px){.fn-grade3.is-dir-fechado{grid-template-columns:1fr;}.fn-dir-faixa{width:100%;flex-direction:row;justify-content:center;}.fn-dir-tx{writing-mode:horizontal-tb;transform:none;}}
  /* 29/12/2026: Unidade mais leve, endereço em campos, ocorrências e telas do palco sem faixa lateral. */
  .fn-campos.is-unidade .fn-campo b{font-size:12px;}
  .fn-end-acoes{display:flex;flex-wrap:wrap;gap:6px;align-items:center;}
  .fn-oc-tit{font-size:10px;font-weight:800;color:var(--fn-tm);text-transform:uppercase;letter-spacing:.04em;margin:10px 0 4px;}
  .fn-oc-vazio{font-size:12px;color:var(--fn-tm);margin:2px 0;}
  .fn-palco-corpo .crm-card,.fn-palco-corpo .timeline-card{box-shadow:none!important;border:1px solid #e6eeea!important;border-radius:12px!important;}
  .fn-palco-corpo [style*="inset 4px"],.fn-palco-corpo [style*="inset 3px"]{box-shadow:none!important;border:1px solid #e6eeea!important;border-radius:12px!important;}
  .fn-palco-corpo [style*="border-left"]:not(td):not(th){border-left-width:1px!important;border-left-color:#e6eeea!important;}
  .fn-at .fn-at-c{display:inline;} .fn-at .fn-at-l{display:none;}
  /* 29/12/2026 (Israel): barra numa linha só: rótulos curtos, ações de estado só com ícone (nome no title). */
  .fn-bar{flex-wrap:nowrap;}
  .fn-ac.is-sj span,.fn-ac.is-on span,.fn-ac.is-off span,.fn-ac.is-pa span{display:none;}
  .fn-ac.is-sj,.fn-ac.is-on,.fn-ac.is-off,.fn-ac.is-pa{padding:7px 9px;}
  .fn-bar-esp{flex:1;min-width:8px;}
  .fn-ac{display:inline-flex;align-items:center;gap:6px;flex:none;border-radius:9px;padding:7px 11px;font-size:12px;font-weight:800;cursor:pointer;white-space:nowrap;border:1px solid transparent;}
  .fn-ac svg{width:14px;height:14px;}
  .fn-ac.is-off{background:#f1f5f9;color:#64748b;border-color:#cbd5e1;} .fn-ac.is-on{background:#dcfce7;color:#166534;border-color:#86efac;}
  .fn-ac.is-sj,.fn-ac.is-pa{background:#fdf4ff;color:#86198f;border-color:#f0abfc;}
  .fn-ac.is-rn{background:#105436;color:#fff;} .fn-ac.is-ds{background:#f37021;color:#fff;}
  @media (max-width:1366px){.fn-ac span{display:none;}.fn-ac{padding:7px 9px;}}
  /* 28/12/2026: ficha na altura da tela; cada coluna rola por dentro. */
  .fn-grade3.is-ajuste>.fn-lado{min-height:0;overflow:auto;scrollbar-width:thin;}
  .fn-grade3.is-ajuste>.fn-col{height:auto;min-height:0;}
  .fn-grade3.is-ajuste .fn-col .fn-ext{min-height:120px;}
  .fn-wrap:has(.fn-grade3.is-ajuste){padding-bottom:0;}
  @media (max-width:1366px){.fn-at .fn-at-l{display:none;}.fn-at .fn-at-c{display:inline;}}
  @media (max-width:1440px){.fn-at .fn-at-c{display:none;}.fn-at{padding:4px;}}
  /* Pendências (no lugar do vazio das ocorrências). */
  .fn-pend{display:flex;flex-direction:column;gap:6px;}
  .fn-pend button{display:flex;align-items:center;gap:8px;width:100%;text-align:left;border:1px solid #f1d4cf;background:#fff8f6;color:var(--fn-tx);border-radius:8px;padding:7px 10px;font-size:12px;cursor:pointer;}
  .fn-pend button.is-am{border-color:#fde2bf;background:#fffaf2;}
  .fn-pend button svg{width:15px;height:15px;flex:none;color:var(--fn-rd);}
  .fn-pend button.is-am svg{color:#d97706;}
  .fn-pend button:hover{filter:brightness(.97);}
  .fn-pend-ok{border:1px dashed #b6c8bd;border-radius:8px;padding:8px 10px;color:var(--fn-ve);font-size:12px;}
  /* 24/12/2026: seleção de vencidas e barra do boleto. */
  .fn-ext input.fn-ck{width:16px;height:16px;accent-color:#f37021;cursor:pointer;margin:0;vertical-align:middle;}
  .fn-ext tr.is-sel td{background:#fff1e6 !important;}
  .fn-bol1{display:inline-flex;align-items:center;gap:3px;margin-left:6px;border:1px solid #f37021;background:#fff;color:#c2410c;border-radius:6px;padding:1px 6px;font-size:10.5px;font-weight:800;cursor:pointer;vertical-align:middle;}
  .fn-bol1 svg{width:11px;height:11px;}
  .fn-bol1:hover{background:#f37021;color:#fff;}
  /* 28/12/2026: dentro do extrato, acima da tabela (antes ficava fixa embaixo e cobria a tela ao rolar). */
  .fn-selbar{display:flex;align-items:center;flex-wrap:wrap;gap:10px 16px;margin:0 12px 8px;padding:9px 14px;background:#fff7ed;border:2px solid #f37021;border-radius:12px;}
  .fn-selbar .fn-sel-q{font-size:12px;font-weight:800;color:#9a3412;}
  .fn-selbar .fn-sel-v{display:flex;flex-direction:column;line-height:1.15;}
  .fn-selbar .fn-sel-v b{font-size:18px;color:var(--fn-tx);}
  .fn-selbar .fn-sel-v small{font-size:10.5px;color:var(--fn-tm);}
  .fn-selbar label{display:flex;align-items:center;gap:6px;font-size:11px;font-weight:800;color:var(--fn-tm);letter-spacing:.03em;}
  .fn-selbar input[type=date]{border:1px solid #fdba74;border-radius:8px;padding:5px 8px;font-size:13px;color:var(--fn-tx);}
  .fn-selbar .fn-sel-ir{margin-left:auto;display:inline-flex;align-items:center;gap:6px;background:#f37021;color:#fff;border:0;border-radius:10px;padding:9px 16px;font-weight:800;cursor:pointer;box-shadow:0 2px 8px rgba(243,112,33,.35);}
  .fn-selbar .fn-sel-ir svg{width:15px;height:15px;}
  .fn-selbar .fn-sel-x{border:0;background:none;color:var(--fn-tm);font-size:12px;text-decoration:underline;cursor:pointer;}
  /* Extrato: linha atual. */
  .fn-ext tr.is-atual td{box-shadow:inset 0 1px 0 #f37021,inset 0 -1px 0 #f37021;background:#fff7ed;}
  .fn-ext tr.is-atual.is-venc td{background:#ffeceb;}
  `;

  const ICON = {
    "refresh-cw": "refresh-cw", "calendar-clock": "calendar-clock", "file-plus": "file-plus", "arrow-left-right": "arrow-left-right",
    handshake: "handshake", receipt: "receipt", "file-text": "file-text", "scroll-text": "scroll-text", "user-plus": "user-plus",
    calculator: "calculator", "file-check": "file-check", "badge-check": "badge-check", stamp: "stamp", landmark: "landmark",
    "bell-ring": "bell-ring", "message-circle-question": "message-circle-question", "pause-circle": "pause-circle", "file-x": "file-x"
  };
  const ic = (n) => `<i data-lucide="${ICON[n] || n}"></i>`;

  const FichaNova = {
    filtro: "todas",
    menuAberto: false,

    pode() { return typeof window.crmAdminPrincipal === "function" && window.crmAdminPrincipal(); },

    /** Mostra o botão da aba só para o ADMINISTRADOR PRINCIPAL. */
    atualizarBotao() {
      const b = document.getElementById("btn-tab-ficha-nova");
      if (!b) return;
      const ok = this.pode();
      b.style.display = ok ? "" : "none";
      const pane = document.getElementById("tab-ficha-nova");
      if (!ok && pane && pane.style.display !== "none" && typeof window.switchCustomerTab === "function") window.switchCustomerTab("tab-contrato");
    },

    dados() {
      const A = window.AppState || {};
      const insts = Array.isArray(A.currentContractInstallments) ? A.currentContractInstallments : [];
      const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
      const pagas = insts.filter((i) => i && i.installmentSituation === 2);
      const abertas = insts.filter((i) => i && i.installmentSituation !== 2);
      const vencidas = abertas.filter((i) => { const d = dia(i.dueDate); return d && d < hoje; });
      const distr = pagas.some((i) => /distrato|cancelamento/i.test(String(i.receiptTypeStr || "")));
      const quitado = !distr && insts.length > 0 && abertas.length === 0;
      const status = distr ? "Distratado" : quitado ? "Quitado" : vencidas.length ? "Inadimplente" : "Adimplente";
      const atrasoMax = vencidas.reduce((m, i) => Math.max(m, difDias(hoje.toISOString().slice(0, 10), i.dueDate) || 0), 0);
      const recibos = pagas.filter((i) => i.receiptDate).map((i) => ({ data: String(i.receiptDate).slice(0, 10), venc: String(i.dueDate || "").slice(0, 10), parc: i.installmentNumber }));
      recibos.sort((a, b) => a.data.localeCompare(b.data));
      const atrasos = recibos.map((r) => difDias(r.data, r.venc)).filter((n) => n != null);
      const pmp = atrasos.length ? atrasos.reduce((t, n) => t + n, 0) / atrasos.length : null;
      const ult = recibos[recibos.length - 1] || null;
      const venctos = insts.map((i) => String(i.dueDate || "").slice(0, 10)).filter(Boolean).sort();
      const K = A.currentContractKpis || {};
      return {
        customerId: String(A.selectedCustomerId || ""), saleId: String(A.selectedSaleId || A.selectedTitulo || ""),
        contractId: String(A.selectedContractId || A.currentSalesContractId || ""), contractNumber: String(A.currentContractNumber || txt("det-contract-num") || ""),
        nome: txt("det-name"), cc: String(A.currentCostCenterId || ""), empresa: String(A.currentCompanyId || ""),
        empreendimento: txt("det-project-name"), unidade: txt("det-block-lot").replace(/\s*Ver mapas?\s*/gi, " ").replace(/\s+/g, " ").trim(), area: txt("det-area"), matricula: txt("det-matricula"),
        registro: txt("det-municipal-reg"), venda: txt("det-sale-date"), emissao: this.emissao(A),
        score: parseInt(txt("score-points"), 10), scoreRot: txt("score-label"),
        insts, pagas, abertas, vencidas, status, quitado, distr, atrasoMax, pmp, ult, primeiro: recibos[0] || null,
        anoIni: venctos.length ? +venctos[0].slice(0, 4) : null, anoFim: venctos.length ? +venctos[venctos.length - 1].slice(0, 4) : null,
        valorPago: Number(K.kpiLiquido || K.kpiPago || 0), valorVencido: Number(K.kpiVencidas || 0),
        whatsOn: /\bON\b/i.test(txt("text-whatsapp-alert")),
        aVencer: abertas.filter((i) => !vencidas.includes(i)),
        valorTotal: insts.reduce((t, i) => t + (Number(i && i.value) || 0), 0),
        ultimoPrevisto: venctos.length ? venctos[venctos.length - 1] : "",
        cad: this.cadastro()
      };
    },

    /** 24/12/2026: data de emissão do próprio título (Sienge); sem ela, a data da venda. */
    emissao(A) {
      const sid = String(A.selectedSaleId || A.selectedTitulo || "");
      const t = (A.sales || []).find((x) => x && sid && (String(x.receivableBillId) === sid || String(x.id) === sid));
      const v = t && (t.issueDate || t.contractDate);
      const m = v && String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
      return m ? m[3] + "/" + m[2] + "/" + m[1] : txt("det-sale-date");
    },

    /** Dados do cadastro que a ficha atual já mostrou (aba Cadastro, Cônjuge, Representante e o perfil analítico). */
    cadastro() {
      // Lê o texto do campo sem botões e selos (Principal, Ver Residência, avisos de KMZ / mora no lote).
      const linhas = (id) => {
        const el = document.getElementById(id); if (!el) return [];
        const c = el.cloneNode(true);
        c.querySelectorAll("button,a.btn,svg,i").forEach((x) => x.remove());
        c.querySelectorAll("span,small,div").forEach((x) => { if (!x.children.length && /^(⚠️?\s*)?(Principal|Necessário Upload do KMZ|Não mora no lote.*|Mora no lote.*|Ver Residência|Ver Comércio)$/i.test(String(x.textContent || "").trim())) x.remove(); });
        const t = String(c.innerText || c.textContent || "");
        return t.split(/\n+/).map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => x && x !== "Carregando...");
      };
      const cpf = txt("det-cpf").replace(/\s+/g, "");
      const dig = cpf.replace(/\D/g, "");
      // 28/12/2026: CPF/CNPJ à mostra (formatado) e copiado só com os números.
      const cpfFmt = !dig ? "" : dig.length === 11 ? dig.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4")
        : dig.length === 14 ? dig.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") : cpf;
      const end = document.getElementById("det-addresses");
      // 28/12/2026: só o endereço de cada item (o texto escondido do "endereço no lote" vinha junto e com caractere quebrado).
      const endTxt = end ? Array.from(end.children).map((it) => {
        const sp = it.querySelector("span"); return String((sp || it).textContent || "").replace(/\s+/g, " ").trim();
      }).filter((t) => t && t !== "Carregando..." && !/^ð/.test(t)) : [];
      // 28/12/2026: telefones um por linha, com o principal marcado (mesma marca da ficha atual).
      const telEl = document.getElementById("det-phones");
      const tels = telEl ? Array.from(telEl.children).map((it) => {
        const sp = it.querySelector("span"); const n = String((sp || it).textContent || "").replace(/\s+/g, " ").trim();
        return { num: n, principal: /Principal/i.test(String(it.textContent || "")) };
      }).filter((t) => t.num && t.num !== "N/D" && t.num !== "Carregando...") : [];
      const avisos = end ? Array.from(end.querySelectorAll("span,div,small")).map((e) => String(e.textContent || "").trim()).filter((t) => /Não mora no lote|Necessário Upload do KMZ/i.test(t) && t.length < 80) : [];
      const banner = document.getElementById("chronic-debtor-analysis-banner");
      const bt = banner ? String(banner.innerText || banner.textContent || "").replace(/\s+/g, " ").trim() : "";
      const mPerfil = bt.match(/Perfil[^:]*:\s*(.+?)(?=Pagou|$)/i);
      const mPagou = bt.match(/Pagou em dia[^·]*/i);
      // 29/12/2026 (Israel): cônjuge/representante campo a campo (o texto corrido saía colado: "CPFN/D").
      const pares = (id) => {
        const el = document.getElementById(id); if (!el) return [];
        return Array.from(el.querySelectorAll(".detail-item")).map((it) => {
          const rot = String((it.querySelector(".label") || {}).textContent || "").replace(/\s+/g, " ").trim();
          const val = String((it.querySelector(".val") || {}).textContent || "").replace(/\s+/g, " ").trim();
          return { rot: /^nome/i.test(rot) ? "Nome" : rot, val };
        }).filter((x) => x.rot && x.val && !/^(N\/D|Não informado|-|—|null|undefined)$/i.test(x.val));
      };
      const semDado = (arr) => arr.filter((x) => !/^(Nenhum|Não há|Sem )/i.test(x) || arr.length === 1);
      return {
        telefones: tels, email: txt("det-email"), cpf: cpfFmt, cpfDig: dig, idade: txt("det-age"),
        profissao: txt("det-profession"), civil: txt("det-civil-status"), endereco: endTxt.join(" · "),
        avisosEnd: Array.from(new Set(avisos.map((a) => a.replace(/^⚠️?\s*/, "")))),
        conjuge: semDado(linhas("det-conjuge-content")).slice(0, 3).join(" · "),
        representante: semDado(linhas("det-representante-content")).slice(0, 3).join(" · "),
        conjugeCampos: pares("det-conjuge-content"), representanteCampos: pares("det-representante-content"),
        perfil: mPerfil ? mPerfil[1].replace(/\s*\(score[^)]*\)/i, "").replace(/[·\s]+$/, "").replace(/\s+·\s+/g, " · ").trim() : "", perfilSub: mPagou ? mPagou[0].trim() : ""
      };
    },

    render() {
      const pane = document.getElementById("tab-ficha-nova");
      if (!pane) return;
      if (!this.pode()) { pane.innerHTML = ""; return; }
      if (!document.getElementById("fn-css")) { const st = document.createElement("style"); st.id = "fn-css"; st.textContent = CSS; document.head.appendChild(st); }
      const d = this.dados();
      this._d = d;
      if (this._selTitulo !== d.saleId) { this.sel = new Set(); this._selTitulo = d.saleId; }
      this.sel = this.sel || new Set();
      // Só ficam marcadas parcelas que continuam vencidas (depois de gerar/pagar, saem sozinhas).
      const vencIds = new Set(d.vencidas.map((i) => String(i.installmentId)));
      Array.from(this.sel).forEach((k) => { if (!vencIds.has(k)) this.sel.delete(k); });
      // 29/12/2026 (Israel): as abas abrem na "área de plotagem" (lugar do extrato e das ocorrências); os dados do
      // cliente ficam sempre à esquerda. O painel da aba é emprestado e volta ao lugar antes de redesenhar.
      this.devolverPalco();
      if (this.palco && this._palcoTitulo !== d.saleId + "|" + d.customerId) this.palco = null;
      const P = this.palco;
      pane.innerHTML = `<div class="fn-wrap">
        <div class="fn-grade3${P ? " is-palco" : ""}${!P && this.dirFechado() ? " is-dir-fechado" : ""}">
          <div class="fn-lado">${this.htmlDados(d)}</div>
          ${P ? `<div class="fn-palco fn-card"><div class="fn-card-h is-ve"><span>${ic(P.icone || "layout-panel-left")} ${esc(P.tit)}</span><button type="button" onclick="FichaNova.fecharPalco()">‹ Extrato e ocorrências</button></div><div class="fn-palco-corpo" id="fn-palco-corpo"></div></div>`
            : `<div class="fn-col">${this.htmlResumo(d)}${this.htmlExtrato(d)}</div>
          ${this.dirFechado() ? (this.htmlOcorrencias(d), "") + `<button type="button" class="fn-dir-faixa" title="Abrir Ocorrências e Score" onclick="FichaNova.ladoDir(false)">${ic("chevron-left")}<span class="fn-dir-ic">${ic("message-square")}${this._nOcs ? `<b>${this._nOcs > 99 ? "99+" : this._nOcs}</b>` : ""}</span><span class="fn-dir-tx">Ocorrências · Score</span></button>`
            : `<div class="fn-lado">${this.htmlOcorrencias(d)}${this.htmlScore(d)}</div>`}`}
        </div>
        ${this.menuAberto ? this.htmlMenu(d) : ""}
        ${this.htmlBarra(d)}
      </div>`;
      if (window.lucide && typeof lucide.createIcons === "function") { try { lucide.createIcons(); } catch (e) {} }
      this.carregarVp(d);
      if (P) this.emprestarPalco(P);
      this.ajustarAltura();
      if (!this._ouveResize) { this._ouveResize = true; let t = 0; window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(() => this.ajustarAltura(), 150); }); }
      // Extrato abre na parcela atual (rola só a caixa do extrato, não a página).
      const box = pane.querySelector(".fn-ext"), alvo = box && box.querySelector("tr[data-fn-atual]");
      if (box && alvo) { const th = box.querySelector("thead"); box.scrollTop = Math.max(0, alvo.offsetTop - (th ? th.offsetHeight : 0) - 4); }
    },

    /** 24/12/2026: score saiu do topo e virou velocímetro abaixo das ocorrências, com o desenho do app (vistoria-app/graficos.js). */
    htmlScore(d) {
      const pts = Number.isFinite(d.score) ? d.score : null;
      const FX = [[299, "#c0392b", "Risco alto"], [449, "#e08e0b", "Atenção"], [649, "#1d4ed8", "Regular"], [799, "#0f9488", "Bom"], [Infinity, "#2f855a", "Excelente"]];
      const fx = pts == null ? null : FX.find((f) => pts <= f[0]);
      const rot = d.scoreRot || (fx ? fx[2] : "");
      // O botão segue a mesma regra da aba Score Interno (advogado e terceirizado não veem).
      const bScore = document.querySelector('button[data-target="ficha-score"]');
      const podeCalc = !!document.getElementById("ficha-score") && !(bScore && bScore.style.display === "none");
      const c = d.cad || {};
      return `<div class="fn-card">
        <div class="fn-card-h is-cl"><span>${ic("gauge")} Score</span>${podeCalc ? `<button type="button" class="fn-ver-calc" onclick="FichaNova.ir('score')" title="Abre o Score Interno com o racional do cálculo">${ic("calculator")} Ver cálculo</button>` : ""}</div>
        <div class="fn-gv-box">${velocimetro(pts == null ? null : pts / 10, { cor: fx ? fx[1] : "#94a3b8", texto: pts == null ? "sem score" : pts + " pts", rotulo: rot, extremos: ["0", "1000"] })}
          ${c.perfil ? `<div class="fn-gv-perfil"><span>PERFIL</span><b>${esc(c.perfil)}</b>${c.perfilSub ? `<small>${esc(c.perfilSub)}</small>` : ""}</div>` : ""}
        </div>
      </div>`;
    },

    htmlTopo(d) {
      const uni = d.cc && d.unidade && d.unidade.indexOf(d.cc) !== 0 ? d.cc + " - " + d.unidade : d.unidade;
      const tit = [d.customerId, d.nome, d.saleId ? "Título " + d.saleId : "", uni].filter(Boolean).join(" - ");
      const selos = [];
      if (d.vencidas.length) selos.push(`<span class="fn-selo is-rd">⚠ ${d.vencidas.length} vencida${d.vencidas.length > 1 ? "s" : ""} · ${d.atrasoMax} dia${d.atrasoMax === 1 ? "" : "s"}</span>`);
      else selos.push(`<span class="fn-selo">${esc(d.status)}</span>`);
      if (d.empreendimento) selos.push(`<span class="fn-selo">📍 ${esc(d.empreendimento)}</span>`);
      const pts = Number.isFinite(d.score) ? d.score : null;
      // Faixas como no SDR: Risco alto 0–299 · Atenção 300–449 · Regular 450–649 · Bom 650–799 · Excelente 800+ (régua até 1000).
      const pos = pts == null ? null : Math.max(0, Math.min(100, pts / 1000 * 100));
      const c = d.cad || {};
      return `<div class="fn-topo is-45${c.perfil ? "" : " is-so"}">
        ${/* 23/12/2026: nome, título, unidade, vencidas e empreendimento já estão no cabeçalho verde e nos cartões; aqui fica só score e perfil. */ ""}
        <div class="fn-score"><div class="fn-score-t"><span>SCORE</span><b>${pts == null ? "sem score" : esc(pts + " pts")}</b></div>
          <div class="fn-faixas is-5">
            <div class="fn-faixa" style="background:#c0392b" title="Risco alto: 0–299 pontos">Risco alto<small>0–299</small></div>
            <div class="fn-faixa" style="background:#e08e0b" title="Atenção: 300–449 pontos">Atenção<small>300–449</small></div>
            <div class="fn-faixa" style="background:#1d4ed8" title="Regular: 450–649 pontos">Regular<small>450–649</small></div>
            <div class="fn-faixa" style="background:#0f9488" title="Bom: 650–799 pontos">Bom<small>650–799</small></div>
            <div class="fn-faixa" style="background:#2f855a" title="Excelente: 800+ pontos">Excelente<small>800+</small></div>
            ${pos == null ? "" : `<span class="fn-marca" style="left:${pos.toFixed(1)}%"></span>`}
          </div>
        </div>
        ${c.perfil ? `<div class="fn-perfil"><span>PERFIL</span><b>${esc(c.perfil)}</b>${c.perfilSub ? `<small>${esc(c.perfilSub)}</small>` : ""}</div>` : ""}
      </div>`;
    },

    htmlDados(d) {
      const c = (rot, val, larga) => `<div class="fn-campo${larga ? " is-larga" : ""}"><span>${rot}</span><b>${val ? esc(val) : "<i>no Sienge</i>"}</b></div>`;
      const q = (rot, val, larga) => `<div class="fn-campo${larga ? " is-larga" : ""}"><span>${rot}</span><b class="is-q">${val ? esc(val) : "—"}</b></div>`;
      const k = d.cad || {};
      const pessoa = (tit, campos, txtVelho) => {
        const sub = `<div class="fn-campo is-larga fn-pessoa-tit"><span>${tit}</span></div>`;
        if (campos && campos.length) return sub + campos.map((x) => q(x.rot, x.val, /^(Nome|E-mail)$/i.test(x.rot))).join("");
        const vazio = !txtVelho || /^(Nenhum|Não há|Sem |Nome Completo)/i.test(txtVelho);
        return sub + q("Situação", vazio ? "Não cadastrado" : txtVelho, true);
      };
      const copiar = (val, tit) => val ? `<button type="button" class="fn-copiar" title="${tit}" aria-label="${tit}" onclick="window.copyToClipboard ? copyToClipboard('${esc(String(val).replace(/['\\]/g, ""))}', this) : navigator.clipboard.writeText('${esc(String(val).replace(/['\\]/g, ""))}')">${ic("copy")}</button>` : "";
      const sec = (icone, tit, corpo, id) => `<details class="fn-sec"${this.secAberta(id) ? " open" : ""} ontoggle="FichaNova.secGravar('${id}', this.open)"><summary><span>${ic(icone)} ${tit}</span></summary><div class="fn-campos is-${id}">${corpo}</div></details>`;
      return `<div class="fn-card">
        <div class="fn-card-h is-ve"><span>${ic("file-text")} Dados do cliente</span><button type="button" onclick="FichaNova.ir('cadastro')">editar</button></div>
        ${sec("building-2", "Unidade", `
          ${c("Empreendimento", [d.cc, d.empreendimento].filter(Boolean).join(" - "), true)}
          ${c("Unidade", d.unidade)}${c("Área", d.area)}
          ${c("Registro", d.registro)}${c("Matrícula", d.matricula)}
          ${c("Empresa", this.nomeEmpresa(d.empresa), true)}
          ${/* 28/12/2026: venda, quitação, distrato e último pagamento foram para a barra "Já pago". */""}
          ${this.htmlConta(d)}
          ${c("PMP", d.pmp == null ? "—" : d.pmp.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " dias", true)}`, "unidade")}
        ${sec("phone", "Contato", `<div class="fn-campo is-larga"><span>Telefone</span>${(k.telefones || []).length ? k.telefones.map((t) => `<div class="fn-lin"><b class="is-q">${esc(t.num)}</b>${t.principal ? `<em class="fn-princ">Principal</em>` : ""}${copiar(t.num.replace(/\D/g, ""), "Copiar telefone")}</div>`).join("") : `<b class="is-q">—</b>`}</div>
          <div class="fn-campo is-larga"><span>E-mail</span>${k.email && k.email !== "N/D" ? `<div class="fn-lin"><b class="is-q">${esc(k.email)}</b>${copiar(k.email, "Copiar e-mail")}</div>` : `<b class="is-q">—</b>`}</div>`, "contato")}
        ${sec("user", "Pessoal", `<div class="fn-campo"><span>CPF/CNPJ</span>${k.cpf ? `<div class="fn-lin"><b class="is-q">${esc(k.cpf)}</b>${copiar(k.cpfDig, "Copiar só os números")}</div>` : `<b class="is-q">—</b>`}</div>${q("Idade", k.idade)}${q("Profissão", k.profissao)}${q("Estado civil", k.civil)}`, "pessoal")}
        ${sec("home", "Endereço", `${this.htmlEndereco(k.endereco, q)}
          <div class="fn-campo is-larga fn-end-acoes">${(k.avisosEnd || []).map((a) => `<span class="fn-alerta">⚠ ${esc(a)}</span>`).join("")}<button type="button" class="fn-mini" onclick="FichaNova.verResidencia()">${ic("map")} Ver no mapa</button></div></div>`, "endereco")}
        ${sec("users", "Cônjuge e representante legal", pessoa("Cônjuge", k.conjugeCampos, k.conjuge) + pessoa("Representante legal", k.representanteCampos, k.representante), "conjuge")}
      </div>`;
    },

    /** 29/12/2026 (Israel: "endereço muito amontoado"): separa rua, bairro, cidade e CEP em campos. */
    htmlEndereco(txt, q) {
      const t = String(txt || "").trim();
      if (!t) return q("Endereço", "", true);
      const mCep = t.match(/[-–]?\s*CEP:?\s*([\d.\-]+)\s*$/i);
      const cepD = mCep ? mCep[1].replace(/\D/g, "") : "";
      const sem = mCep ? t.slice(0, mCep.index).trim().replace(/[,\-–\s]+$/, "") : t;
      const p = sem.split(/\s*,\s*/).filter(Boolean);
      const cidade = p.length > 1 && /\/[A-Z]{2}$/i.test(p[p.length - 1]) ? p.pop() : "";
      const bairro = p.length > 2 ? p.pop() : "";
      const rua = p.join(", ");
      return q("Logradouro", rua || sem, true) + q("Bairro", bairro) + q("Cidade/UF", cidade) + (cepD ? q("CEP", cepD.length === 8 ? cepD.replace(/(\d{5})(\d{3})/, "$1-$2") : cepD) : "");
    },

    htmlResumo(d) {
      const total = d.insts.length;
      const pct = total ? d.pagas.length / total * 100 : 0;
      const valAV = d.aVencer.reduce((t, i) => t + (Number(i.currentBalance || i.value) || 0), 0);
      // Percentual pago pelo valor do contrato; sem valor total, pelo número de parcelas.
      // Cartões com o mesmo texto e os mesmos números dos cartões da ficha atual (AppState.currentContractKpis).
      const K = (window.AppState || {}).currentContractKpis || {};
      const brl = (v) => "R$ " + esc(num(Number(v) || 0));
      const qtd = (n) => (n === 1 ? "1 parc." : (n || 0) + " parc.");
      const kq = { pagas: K.kpiQtdPagas != null ? K.kpiQtdPagas : d.pagas.length, vencidas: K.kpiQtdVencidas != null ? K.kpiQtdVencidas : d.vencidas.length,
        aVencer: K.kpiQtdAVencer != null ? K.kpiQtdAVencer : d.aVencer.length, total: K.kpiTotalQtd != null ? K.kpiTotalQtd : total };
      const pctValor = Number(d.valorTotal) > 0 ? (Number(d.valorPago) || 0) / Number(d.valorTotal) * 100 : pct;
      // 28/12/2026 (pedido do Israel): debaixo do % pago, o último pagamento ou o distrato (até onde ele pagou).
      const pos = Math.max(8, Math.min(92, pctValor));
      const marco = d.distr && d.ult
        ? `<div class="fn-pago-m is-rd" style="left:${pos.toFixed(1)}%"><small>Distrato</small><b>${esc(br(d.ult.data))}</b><span>pagou ${Math.round(pctValor)}% antes de distratar</span></div>`
        : d.ult && !d.quitado ? `<div class="fn-pago-m" style="left:${pos.toFixed(1)}%"><small>Último pagamento</small><b>${esc(br(d.ult.data))} (parc. ${esc(d.ult.parc)})</b></div>` : "";
      return `<div class="fn-card">
        <div class="fn-meio is-pago">
          <div class="fn-cards4">
            <div class="fn-c4"><span>VALORES PAGOS</span><strong>${qtd(kq.pagas)}</strong><b>${brl(K.kpiLiquido)}</b><small>Orig. ${brl(K.kpiPago)} + Acrésc. ${brl(K.kpiAcrescimo)} − Desc. ${brl(K.kpiDesconto)}</small></div>
            <div class="fn-c4${kq.vencidas ? " is-rd" : ""}"><span>VALORES VENCIDOS</span><strong>${qtd(kq.vencidas)}</strong><b>${brl(K.kpiVencidas)}</b><small>Orig. ${brl(K.kpiVencidasOriginal)} + Acrésc. ${brl(Math.max(0, (Number(K.kpiVencidas) || 0) - (Number(K.kpiVencidasOriginal) || 0)))}</small></div>
            <div class="fn-c4 is-la"><span>VALORES A VENCER</span><strong>${qtd(kq.aVencer)}</strong><b>${brl(K.kpiAVencer != null ? K.kpiAVencer : valAV)}</b></div>
            <div class="fn-c4 is-cz"><span>TOTAL CONTRATO</span><strong>${qtd(kq.total)}</strong><b>${brl(K.kpiTotalContrato != null ? K.kpiTotalContrato : d.valorTotal)}</b><small>Líq. recebido ${brl((Number(K.kpiPago) || 0) - (Number(K.kpiDesconto) || 0))} + vencido atualiz. ${brl(K.kpiVencidas)} + a vencer ${brl(K.kpiAVencer != null ? K.kpiAVencer : valAV)}</small></div>
          </div>
          <div class="fn-pago">
            <div class="fn-pago-t"><span>JÁ PAGO</span></div>
            <div class="fn-pago-l">
              <div class="fn-pago-d"><small>Emissão do contrato</small><b>${d.emissao ? esc(d.emissao) : "—"}</b></div>
              <div class="fn-pago-bw">
                <div class="fn-barra is-grossa" title="R$ ${esc(num(d.valorPago))} de R$ ${esc(num(d.valorTotal))}"><i style="width:${Math.min(100, pctValor).toFixed(1)}%"></i><em class="${pctValor >= 12 ? "dentro" : "fora"}" style="${pctValor >= 12 ? "right:calc(" + (100 - Math.min(100, pctValor)).toFixed(1) + "% + 8px)" : "left:calc(" + Math.max(0, pctValor).toFixed(1) + "% + 6px)"}">${Math.round(pctValor)}%</em></div>
                ${marco}
              </div>
              ${d.quitado && d.ult ? `<div class="fn-pago-d is-dir is-qt"><small>Quitação</small><b>${esc(br(d.ult.data))}</b></div>`
                : `<div class="fn-pago-d is-dir"><small>Última parcela</small><b>${d.ultimoPrevisto ? esc(br(d.ultimoPrevisto)) : "—"}</b></div>`}
            </div>
          </div>
        </div>
      </div>`;
    },

    /** Coluna da direita: ocorrências do contrato e os últimos eventos das parcelas. */
    /* 29/12/2026 (Israel): coluna da direita (Ocorrências + Score) recolhível numa faixa; a escolha fica guardada. */
    dirFechado() { try { return localStorage.getItem("fn_lado_dir") === "1"; } catch (e) { return false; } },
    ladoDir(fechar) { try { localStorage.setItem("fn_lado_dir", fechar ? "1" : "0"); } catch (e) {} this.render(); },
    htmlOcorrencias(d) {
      const A = window.AppState || {};
      const cid = A.selectedCustomerId;
      const pega = (fonte) => !fonte ? [] : (typeof window.getCustomerNotesList === "function" ? window.getCustomerNotesList(fonte, cid) : (fonte[cid] || []));
      let ocs = [].concat(pega(A.notes), pega(A.judNotes)).filter(Boolean);
      ocs = ocs.filter((o) => typeof window.occurrenceMatchesCurrentContract === "function" ? window.occurrenceMatchesCurrentContract(o) : (!o.saleId || String(o.saleId) === String(A.selectedSaleId)));
      ocs = ocs.filter((o) => o.status !== "Cancelada");
      const quando = (o) => { const v = o.date || o.createdAt || o.timestamp || ""; const t = typeof v === "number" ? v : Date.parse(v); return Number.isFinite(t) ? t : 0; };
      ocs.sort((a, b) => quando(b) - quando(a));
      const dataOc = (o) => { const t = quando(o); return t ? new Date(t).toLocaleDateString("pt-BR") : String(o.date || ""); };
      // 28/12/2026 (pedido do Israel): os eventos de pagamento saíram do cartão de ocorrências.
      this._nOcs = ocs.length;
      const resto = Math.max(0, ocs.length - 3);
      return `<div class="fn-card">
        <div class="fn-card-h is-la"><span>${ic("message-square")} Ocorrências</span><span class="fn-oc-acoes"><button type="button" class="fn-add" onclick="FichaNova.ir('ocorrencias')">+ Ocorrência</button><button type="button" class="fn-recolher" title="Recolher para a lateral (Ocorrências e Score)" aria-label="Recolher" onclick="FichaNova.ladoDir(true)">${ic("chevron-right")}</button></span></div>
        <div class="fn-oc-b">
          ${/* 29/12/2026 (Israel): pendências + as 3 últimas ocorrências e notas do histórico; "Mais" abre a tela de Ocorrências. */""}
          ${this.htmlPendencias(d)}
          <div class="fn-oc-tit">Últimas ocorrências</div>
          ${ocs.length ? ocs.slice(0, 3).map((o) => `<div class="fn-ev is-oc"><b>${esc(dataOc(o))}${o.canal ? " · " + esc(o.canal) : ""}${o.type || o.tipo ? " · " + esc(o.type || o.tipo) : ""}${o.promiseDate || o.dataPromessa ? " · promessa " + esc(String(o.promiseDate || o.dataPromessa).slice(0, 10).split("-").reverse().join("/")) : ""}</b><p>${esc(String(o.text || o.texto || "").slice(0, 180))}</p></div>`).join("")
            : `<p class="fn-oc-vazio">Nenhuma ocorrência no histórico.</p>`}
          ${resto ? `<button type="button" class="fn-ver" onclick="FichaNova.ir('ocorrencias')">Mais (${resto}) ›</button>` : ""}
        </div>
      </div>`;
    },

    /** 24/12/2026: barra da seleção de vencidas: valor, vencimento do boleto e Gerar boleto. */
    htmlSelecao(d) {
      const ids = Array.from(this.sel || []);
      if (!ids.length) return "";
      const ps = d.vencidas.filter((i) => this.sel.has(String(i.installmentId)));
      const atual = ps.reduce((t, i) => t + (Number(i.currentBalanceWithAddition || i.currentBalance || i.value) || 0), 0);
      const orig = ps.reduce((t, i) => t + (Number(i.value) || 0), 0);
      const hoje = this.hojeIso();
      const venc = this.vencBoleto && this.vencBoleto >= hoje ? this.vencBoleto : hoje;
      return `<div class="fn-selbar">
        <span class="fn-sel-q">${ps.length} ${ps.length === 1 ? "parcela selecionada" : "parcelas selecionadas"}</span>
        <span class="fn-sel-v"><b>R$ ${esc(num(atual))}</b><small>atualizado · original R$ ${esc(num(orig))}</small></span>
        <label>VENCIMENTO DO BOLETO <input type="date" id="fn-sel-venc" min="${hoje}" value="${venc}" onchange="FichaNova.vencBoleto=this.value"></label>
        <button type="button" class="fn-sel-x" onclick="FichaNova.limparSel()">Limpar</button>
        <button type="button" class="fn-sel-ir" onclick="FichaNova.boleto(null)">${ic("receipt")} Gerar boleto (${ps.length})</button>
      </div>`;
    },
    hojeIso() { const h = new Date(); return h.getFullYear() + "-" + String(h.getMonth() + 1).padStart(2, "0") + "-" + String(h.getDate()).padStart(2, "0"); },
    marcar(id, on) { this.sel = this.sel || new Set(); if (on) this.sel.add(String(id)); else this.sel.delete(String(id)); this.render(); },
    marcarTodas(on) {
      const d = this._d || this.dados();
      const hoje = this.hojeIso();
      let linhas = d.insts;
      if (this.filtro === "vencidas") linhas = d.vencidas; else if (this.filtro === "pagas") linhas = d.pagas;
      else if (this.filtro === "avencer") linhas = d.abertas.filter((i) => String(i.dueDate || "").slice(0, 10) >= hoje);
      const venc = new Set(d.vencidas.map((i) => String(i.installmentId)));
      linhas.forEach((i) => { const k = String(i.installmentId); if (!venc.has(k)) return; if (on) this.sel.add(k); else this.sel.delete(k); });
      this.render();
    },
    limparSel() { this.sel = new Set(); this.render(); },
    /** Gera o boleto pelo mesmo caminho da ficha atual (janela de confirmação, regras e Sienge em js/nucleo/app.js). */
    boleto(ids) {
      const aviso = (m) => (typeof window.mouraAlert === "function" ? window.mouraAlert(m) : alert(m));
      const d = this._d || this.dados();
      const lista = (ids || Array.from(this.sel || [])).map(String).filter(Boolean);
      if (!lista.length) return aviso("Selecione ao menos uma parcela vencida.");
      const campo = document.getElementById("fn-sel-venc");
      const hoje = this.hojeIso();
      const venc = (campo && campo.value) || (this.vencBoleto && this.vencBoleto >= hoje ? this.vencBoleto : hoje);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(venc)) return aviso("Informe o vencimento do boleto.");
      if (venc < hoje) return aviso("O vencimento do boleto não pode ser no passado.");
      if (typeof window.reprocessBoleto !== "function") return aviso("A geração de boleto não está disponível nesta tela. Atualize a página (Ctrl+F5).");
      this.vencBoleto = venc;
      const sim = document.getElementById("simulador-data");
      if (sim) sim.value = venc;
      const A = window.AppState || {};
      const r = window.reprocessBoleto(d.saleId, lista.length === 1 ? lista[0] : lista, A.currentCostCenterId, "simulacao");
      const fixar = () => { const el = document.getElementById("reprocess-duedate"); if (el && el.value !== venc) el.value = venc; };
      fixar();
      if (r && typeof r.then === "function") r.then(fixar, () => {});
    },

    /** 29/12/2026 (Israel): nome completo da empresa, não só o código. */
    nomeEmpresa(id) {
      if (!id) return "";
      let n = "";
      try { n = typeof window.getCompanyName === "function" ? window.getCompanyName(id) : ""; } catch (e) { n = ""; }
      return n && !/^Empresa #/i.test(n) ? id + " - " + n : String(id);
    },

    /** 29/12/2026 (Israel): conta corrente do empreendimento. Primeiro a do parceiro (CC de parceria da mesma obra e empresa,
     *  com conta cadastrada em Centros de custo); sem parceiro, a conta do próprio CC; senão a que o Sienge tiver para o CC/empresa. */
    htmlConta(d) {
      const cc = String(d.cc || ""), m = this._conta || {};
      if (!cc) return "";
      if (!(cc in m)) this.carregarConta(d);
      const x = m[cc];
      const val = x === undefined ? "buscando…" : !x ? "não encontrada" : x.txt;
      return `<div class="fn-campo is-larga"><span>Conta corrente${x && x.origem ? " · " + esc(x.origem) : ""}</span><b class="is-q">${esc(val)}</b></div>`;
    },
    carregarConta(d) {
      const cc = String(d.cc || ""), emp = String(d.empresa || "");
      this._conta = this._conta || {};
      if (cc in this._conta) return;
      this._conta[cc] = undefined;
      const fmt = (c) => [c.banco ? "Banco " + c.banco : "", c.agencia ? "Ag. " + c.agencia : "", c.numero ? "C/C " + c.numero : "", c.nome || ""].filter(Boolean).join(" · ");
      (async () => {
        let mapa = this._contasParc;
        if (!mapa && window.DadosFinanceiro) {
          try {
            const lista = await window.DadosFinanceiro.tabela("cc_conta_parceria").listar();
            mapa = {}; (lista || []).forEach((r) => { if (r && r.conta && r.conta.numero) mapa[String(r.id)] = r.conta; });
            this._contasParc = mapa;
          } catch (e) { mapa = {}; }
        }
        mapa = mapa || {};
        const A = window.AppState || {};
        const ccs = A.cachedCostCenters || A.costCenters || [];
        const nomeCc = (id) => { const c = ccs.find((y) => String(y.id) === String(id)); return c ? String(c.name || "") : ""; };
        const empCc = (id) => { const c = ccs.find((y) => String(y.id) === String(id)); return c ? String(c.idCompany || c.companyId || "") : ""; };
        const obra = cc.slice(0, -2);
        const parc = Object.keys(mapa).find((id) => id !== cc && id.slice(0, -2) === obra && /parce(ir|ri)/i.test(nomeCc(id))
          && (!emp || !empCc(id) || empCc(id) === emp));
        if (parc) return { txt: fmt(mapa[parc]), origem: "parceiro (CC " + parc + ")" };
        if (mapa[cc]) return { txt: fmt(mapa[cc]), origem: "do centro de custo" };
        const api = window.SiengeApiService || {};
        let contas = [];
        if (typeof api.getCostCenterAvailableAccounts === "function") {
          try { const r = await api.getCostCenterAvailableAccounts(cc); contas = (r && (r.availables || r.availableCheckingAccounts || r.checkingAccounts || r.results)) || []; } catch (e) { contas = []; }
        }
        if (!contas.length && emp && typeof api.getCheckingAccounts === "function") {
          try { const r = await api.getCheckingAccounts(emp); contas = (r && r.results) || []; } catch (e) { contas = []; }
        }
        const c = contas.find((y) => y && y.selected !== false && y.selected !== "N" && (y.accountNumber || y.number));
        if (!c) return null;
        return { txt: [c.bankCode || c.bankId ? "Banco " + (c.bankCode || c.bankId) : "", c.agency || c.agencyNumber ? "Ag. " + (c.agency || c.agencyNumber) : "", "C/C " + String(c.accountNumber || c.number).trim(), c.accountName || c.name || ""].filter(Boolean).join(" · "), origem: "Sienge" };
      })().then((r) => { this._conta[cc] = r || null; }, () => { this._conta[cc] = null; }).finally(() => {
        const A = window.AppState || {};
        if (String(A.currentCostCenterId || "") === cc && document.getElementById("tab-ficha-nova")) this.render();
      });
    },

    /** 24/12/2026: valor presente das parcelas em aberto (Sienge, saldo devedor; só leitura), uma vez por título. */
    carregarVp(d) {
      const id = String(d.saleId || "");
      this._vp = this._vp || {};
      if (!id || id in this._vp) return;
      if (!window.SiengeApiService || typeof SiengeApiService.getCustomerDebtBalance !== "function") { this._vp[id] = null; return; }
      this._vp[id] = undefined;
      this._vpBusca = this._vpBusca || {};
      if (this._vpBusca[id]) return;
      this._vpBusca[id] = 1;
      SiengeApiService.getCustomerDebtBalance(id, { companyId: d.empresa }).then((res) => {
        const linhas = typeof window.flattenCustomerDebtBalance === "function" ? window.flattenCustomerDebtBalance(res) : ((res && (res.data || res.results)) || []);
        const m = {};
        linhas.forEach((x) => {
          const v = typeof window.distPermutaInstVp === "function" ? window.distPermutaInstVp(x) : Number(x.presentValue);
          if (!x || !Number.isFinite(Number(v))) return;
          if (x.installmentId != null) m[String(x.installmentId)] = Number(v);
          if (x.installmentNumber != null) m["n" + x.installmentNumber] = Number(v);
          // 28/12/2026: o saldo devedor pode vir com outro código de parcela; casa também pelo vencimento (e valor).
          const due = String(x.dueDate || "").slice(0, 10);
          if (due) (m["d" + due] = m["d" + due] || []).push({ v: Number(v), orig: Number(x.originalValue != null ? x.originalValue : x.value) || 0 });
        });
        this._vp[id] = m;
      }).catch(() => { this._vp[id] = null; }).finally(() => {
        delete this._vpBusca[id];
        const A = window.AppState || {};
        if (String(A.selectedSaleId || A.selectedTitulo || "") === id && document.getElementById("tab-ficha-nova")) this.render();
      });
    },

    /** 24/12/2026: sem ocorrência, o espaço mostra o que está pendente no contrato (só dados já em tela). */
    htmlPendencias(d) {
      const p = [];
      if (d.vencidas.length) {
        const mais = d.vencidas.map((i) => String(i.dueDate || "").slice(0, 10)).filter(Boolean).sort()[0];
        p.push(["alert-triangle", `${d.vencidas.length} parcela${d.vencidas.length > 1 ? "s" : ""} vencida${d.vencidas.length > 1 ? "s" : ""}${mais ? " · a mais antiga em " + br(mais) : ""} · ${d.atrasoMax} dia${d.atrasoMax === 1 ? "" : "s"} de atraso`, "FichaNova.filtrar('vencidas')", ""]);
      }
      if (!d.whatsOn && !d.quitado && !d.distr) p.push(["bell-off", "Alerta do WhatsApp desligado", "FichaNova.acao('whats')", "is-am"]);
      ((d.cad && d.cad.avisosEnd) || []).forEach((t) => p.push(["map-pin-off", t, "FichaNova.ir('cadastro')", "is-am"]));
      return `<div class="fn-oc-t" style="margin-top:0">PENDÊNCIAS</div>` + (p.length
        ? `<div class="fn-pend">${p.map((x) => `<button type="button" class="${x[3]}" onclick="${x[2]}">${ic(x[0])}<span>${esc(x[1])}</span></button>`).join("")}</div>`
        : `<div class="fn-pend-ok">Nada pendente neste contrato. Nenhuma ocorrência registrada.</div>`);
    },

    /** Recolher/abrir seções dos Dados do cliente; a escolha vale para os próximos clientes. */
    secAberta(id) {
      // 29/12/2026 (Israel): padrão Unidade, Contato e Pessoal abertos; Endereço e Cônjuge fechados (chave nova = vale para todos).
      const pad = { unidade: true, contato: true, pessoal: true };
      try { const m = JSON.parse(localStorage.getItem("fn-secoes2") || "{}"); if (id in m) return !!m[id]; } catch (e) {}
      return !!pad[id];
    },
    secGravar(id, aberta) {
      try { const m = JSON.parse(localStorage.getItem("fn-secoes2") || "{}"); m[id] = !!aberta; localStorage.setItem("fn-secoes2", JSON.stringify(m)); } catch (e) {}
    },

    /** "Ver no mapa": usa o botão Ver Residência da aba Cadastro. */
    verResidencia() {
      const end = document.getElementById("det-addresses");
      const b = end && Array.from(end.querySelectorAll("button,a")).find((x) => /Ver (Residência|Comércio)/i.test(x.textContent || ""));
      if (b) b.click(); else this.ir("lote");
    },

    htmlExtrato(d) {
      const hoje = new Date().toISOString().slice(0, 10);
      let linhas = d.insts;
      if (this.filtro === "vencidas") linhas = d.vencidas;
      else if (this.filtro === "pagas") linhas = d.pagas;
      else if (this.filtro === "avencer") linhas = d.abertas.filter((i) => String(i.dueDate || "").slice(0, 10) >= hoje);
      const pMes = window.BoletoMes && typeof BoletoMes.parcelaDoMes === "function" ? BoletoMes.parcelaDoMes() : null;
      const btnMes = `<button type="button" class="fn-boleto" onclick="window.boletoParcelaDoMes && boletoParcelaDoMes()" title="2ª via do Sienge; sem boleto, gera após confirmação">Boleto</button>`;
      const vencIds = new Set(d.vencidas.map((i) => String(i.installmentId)));
      // Linha atual: 1ª vencida; sem vencida, a próxima a vencer. Acrésc./Desc. somem se vazios no filtro.
      const atual = d.vencidas.slice().sort((x, y) => String(x.dueDate).localeCompare(String(y.dueDate)))[0]
        || d.abertas.filter((i) => String(i.dueDate || "").slice(0, 10) >= hoje).sort((x, y) => String(x.dueDate).localeCompare(String(y.dueDate)))[0];
      const vals = linhas.map((i) => { const pago = i.installmentSituation === 2; const corr = pago ? Number(i.receiptValue || 0) - Number(i.extra || 0) + Number(i.discount || 0) : Number(i.correctedValueWithoutAdditions || i.correctedValue || i.currentBalance || i.value || 0); const liq = pago ? Number(i.receiptValue || 0) : Number(i.currentBalanceWithAddition || i.currentBalance || i.value || 0); return { acr: pago ? Number(i.extra || 0) : Math.max(0, liq - corr), desc: pago ? Number(i.discount || 0) : 0 }; });
      const comAcr = vals.some((v) => v.acr > 0.004), comDesc = vals.some((v) => v.desc > 0.004);
      const vpMap = (this._vp || {})[String(d.saleId)];
      const vpDe = (m, i) => {
        if (!m) return null;
        if (m[String(i.installmentId)] != null) return m[String(i.installmentId)];
        if (m["n" + i.installmentNumber] != null) return m["n" + i.installmentNumber];
        const l = m["d" + String(i.dueDate || "").slice(0, 10)];
        if (!l || !l.length) return null;
        if (l.length === 1) return l[0].v;
        const x = l.find((y) => Math.abs(y.orig - Number(i.value || 0)) < 0.02);
        return x ? x.v : null;
      };
      const selVis = linhas.filter((i) => vencIds.has(String(i.installmentId)));
      const todasSel = selVis.length > 0 && selVis.every((i) => this.sel.has(String(i.installmentId)));
      const nCol = 10 + (comAcr ? 1 : 0) + (comDesc ? 1 : 0);
      const tr = linhas.map((i) => {
        const eMes = pMes && String(pMes.installmentId) === String(i.installmentId);
        const pago = i.installmentSituation === 2;
        const venc = !pago && String(i.dueDate || "").slice(0, 10) < hoje;
        const var_ = pago && i.receiptDate ? difDias(i.receiptDate, i.dueDate) : null;
        const varTxt = var_ == null ? "—" : `<span class="fn-var${var_ > 0 ? " is-rd" : ""}">${var_ > 0 ? "+" : ""}${var_}</span>`;
        const corr = pago ? Number(i.receiptValue || 0) - Number(i.extra || 0) + Number(i.discount || 0) : Number(i.correctedValueWithoutAdditions || i.correctedValue || i.currentBalance || i.value || 0);
        const liq = pago ? Number(i.receiptValue || 0) : Number(i.currentBalanceWithAddition || i.currentBalance || i.value || 0);
        const acr = pago ? Number(i.extra || 0) : Math.max(0, liq - corr);
        const ehAtual = atual && String(atual.installmentId) === String(i.installmentId) && String(atual.installmentNumber) === String(i.installmentNumber);
        const k = String(i.installmentId), podeSel = vencIds.has(k), marcada = podeSel && this.sel.has(k);
        // 29/12/2026 (Israel): status da parcela (Pago, Vencido, Distratado); a vencer fica em branco.
        const distrP = pago && (/distrato|cancelamento/i.test(String(i.receiptTypeStr || "")) || Number(i.receiptValue || 0) < 0.005);
        const stTxt = distrP ? `<span class="fn-st is-ds">Distratado</span>` : pago ? `<span class="fn-st is-pg">Pago</span>` : venc ? `<span class="fn-st is-vc">Vencido</span>` : "";
        return `<tr class="${venc ? "is-venc" : ""}${ehAtual ? " is-atual" : ""}${marcada ? " is-sel" : ""}"${ehAtual ? ' data-fn-atual="1"' : ""}><td>${podeSel ? `<input type="checkbox" class="fn-ck" aria-label="Selecionar parcela ${esc(i.installmentNumber || "")}"${marcada ? " checked" : ""} onclick="FichaNova.marcar('${esc(k)}', this.checked)">` : ""}</td><td>${esc(i.installmentNumber || "")}</td><td>${esc(br(i.dueDate))}</td>
          <td>${pago ? esc(br(i.receiptDate)) : venc ? `vencida${podeSel ? `<button type="button" class="fn-bol1" title="Gerar boleto só desta parcela" onclick="FichaNova.boleto(['${esc(k)}'])">${ic("receipt")}Boleto</button>` : ""}` : eMes ? btnMes : "—"}</td>
          <td class="is-c">${varTxt}</td>
          <td class="is-r">${esc(num(i.value))}</td><td class="is-r">${esc(num(corr))}</td>
          ${comAcr ? `<td class="is-r">${acr ? esc(num(acr)) : "—"}</td>` : ""}${comDesc ? `<td class="is-r">${pago && i.discount ? esc(num(i.discount)) : "—"}</td>` : ""}
          <td class="is-r"><b>${esc(num(liq))}</b></td>
          <td class="is-r fn-vp">${pago ? "—" : vpMap === undefined ? "…" : vpDe(vpMap, i) != null ? esc(num(vpDe(vpMap, i))) : "—"}</td><td class="is-c">${stTxt}</td></tr>`;
      }).join("");
      const chip = (id, rot, cls) => `<button type="button" class="fn-chip${cls ? " " + cls : ""}${this.filtro === id ? " is-on" : ""}" onclick="FichaNova.filtrar('${id}')">${rot}</button>`;
      return `<div class="fn-card">
        <div class="fn-card-h is-ve"><span>${ic("receipt")} Extrato do título ${esc(d.saleId)}</span></div>
        <div class="fn-ext-acoes">
          ${chip("todas", "Todas (" + d.insts.length + ")")}${chip("pagas", "Pagas (" + d.pagas.length + ")")}
          ${chip("vencidas", "Parcelas vencidas (" + d.vencidas.length + ")", "is-rd")}${chip("avencer", "A vencer")}
          <button type="button" class="fn-chip"${pMes ? ` onclick="window.boletoParcelaDoMes && boletoParcelaDoMes()" title="Parcela ${esc(pMes.installmentNumber || "")} · vence ${esc(br(pMes.dueDate))}"` : ` disabled title="Sem parcela em aberto vencendo neste mês"`}>Boleto do mês</button>
          <button type="button" class="fn-chip" onclick="FichaNova.acao('extrato')">Extrato completo</button>
        </div>
        ${this.htmlSelecao(d)}
        <div class="fn-ext"><table class="cc-table">
          <thead><tr><th>${selVis.length ? `<input type="checkbox" class="fn-ck" title="Marcar todas as vencidas" aria-label="Marcar todas as vencidas"${todasSel ? " checked" : ""} onclick="FichaNova.marcarTodas(this.checked)">` : ""}</th><th>Parc.</th><th>Vencimento</th><th>Pagamento</th><th class="is-c" title="Dias entre o vencimento e o pagamento (+ = pagou depois do vencimento)">Dias</th><th class="is-r">Valor</th><th class="is-r">Corrigido</th>${comAcr ? '<th class="is-r">Acrésc.</th>' : ""}${comDesc ? '<th class="is-r">Desc.</th>' : ""}<th class="is-r">Líquido</th><th class="is-r" title="Valor presente no Sienge (parcelas em aberto)">V. presente</th><th class="is-c">Status</th></tr></thead>
          <tbody>${tr || `<tr><td colspan="${nCol}" style="text-align:center;color:#64748b;padding:14px;">Nenhuma parcela neste filtro.</td></tr>`}</tbody>
        </table></div>
      </div>`;
    },

    /* Ações da janela "Gestão de contrato": [id, ícone, rótulo]. Pendentes ficam esmaecidas com "Em preparação". */
    PENDENTES: { simiq: 1, deciq: 1, quifin: 1, suspensao: 1 },
    GRUPOS: [
      { t: "Negociação", c: "#105436", l: [["reneg", "refresh-cw", "Renegociação"], ["vencimento", "calendar-clock", "Alteração de vencimento"], ["aditamento", "file-plus", "Aditamento"], ["permuta", "arrow-left-right", "Permuta de lote"], ["cessao", "handshake", "Cessão de direitos"]] },
      { t: "Documentos", c: "#1b8253", l: [["extrato", "receipt", "Extrato"], ["informe", "file-text", "Informe de rendimentos"], ["autorizacao", "scroll-text", "Autorização de escritura"], ["terceiros", "user-plus", "Autorização de terceiros"], ["quitacao", "badge-check", "Termo de quitação"], ["averbacao", "stamp", "Averbação de quitação na matrícula"]] }, /* 29/12/2026 (Israel): documentos de financiamento (IQ) não ficam aqui */
      { t: "Comunicação", c: "#f37021", l: [["whats", "bell-ring", "Alerta do WhatsApp (lembrete da remessa)"], ["explicacoes", "message-circle-question", "Solicitar explicações"]] },
      { t: "Encerramento", c: "#b91c1c", l: [["suspensao", "pause-circle", "Suspensão de contrato"], ["distrato", "file-x", "Distrato / rescisão"]] }
    ],
    DOCS: { aditamento: 1, vencimento: 1, autorizacao: 1, terceiros: 1, cessao: 1, permuta: 1, quitacao: 1, averbacao: 1 },

    bloqueio(id, d) {
      if (this.PENDENTES[id]) return "Em preparação";
      if (this.DOCS[id] && typeof window._gestaoDocBloqueio === "function") return window._gestaoDocBloqueio(id, d.status) || "";
      if (id === "explicacoes" && !(window.FollowupGestor && typeof FollowupGestor.abrirPedido === "function")) return "Indisponível";
      if (id === "reneg" && d.vencidas.length === 0) return "Sem parcelas vencidas para renegociar";
      return "";
    },

    htmlMenu(d) {
      const top = [["reneg", "refresh-cw", "Renegociação", "#105436"], ["vencimento", "calendar-clock", "Alteração de vencimento", "#0c4a32"], ["whats", "bell-ring", "Alerta WhatsApp", "#f37021"], ["extrato", "receipt", "Extrato", "#1b8253"]];
      const item = (x) => {
        const motivo = this.bloqueio(x[0], d);
        const pend = this.PENDENTES[x[0]];
        const tog = x[0] === "whats" ? `<span class="fn-tog${d.whatsOn ? " is-on" : ""}"></span>` : "";
        return `<button type="button" class="fn-it${motivo ? " is-off" : ""}" ${motivo ? `title="${esc(motivo)}"` : ""} onclick="FichaNova.acao('${x[0]}')">
          <span class="fn-ic">${ic(x[1])}</span><span>${esc(x[2])}</span>${pend ? `<span class="fn-tag">Em preparação</span>` : tog}</button>`;
      };
      const col = (gs) => gs.map((g) => `<div><div class="fn-g-t" style="color:${g.c}">${g.t}</div>${g.l.map(item).join("")}</div>`).join("");
      return `<div class="fn-menu" role="dialog" aria-label="Gestão de contrato">
        <div class="fn-menu-h"><div><b>${ic("briefcase")} Gestão de contrato</b><small>Título ${esc(d.saleId)}${d.unidade ? " · unidade " + esc(d.unidade) : ""} · ações que valem para este título</small></div>
          <button type="button" class="fn-menu-x" aria-label="Fechar" onclick="FichaNova.menu(false)">×</button></div>
        <div class="fn-menu-b">
          <div class="fn-g-t" style="color:#f37021">☆ Mais usados</div>
          <div class="fn-top">${top.map((x) => { const m = this.bloqueio(x[0], d); return `<button type="button" style="background:${x[3]};${m ? "opacity:.5;" : ""}" ${m ? `title="${esc(m)}"` : ""} onclick="FichaNova.acao('${x[0]}')">${ic(x[1])}<span>${esc(x[2])}</span></button>`; }).join("")}</div>
          <div class="fn-grupos">
            <div>${col([this.GRUPOS[0], this.GRUPOS[2]])}</div>
            <div>${col([this.GRUPOS[1], this.GRUPOS[3]])}</div>
          </div>
        </div>
      </div>`;
    },

    htmlBarra(d) {
      const A = window.AppState || {};
      const cid = String(A.selectedCustomerId || "");
      const outros = (A.sales || []).filter((x) => x && String(x.customerId) === cid && String(x.receivableBillId || x.id) !== String(d.saleId)).length;
      let nJur = 0;
      try { nJur = A.judNotes ? (typeof window.getCustomerNotesList === "function" ? window.getCustomerNotesList(A.judNotes, cid) : (A.judNotes[cid] || [])).length : 0; } catch (e) { nJur = 0; }
      const a = (id, icone, rot, curto, g, n) => `<button type="button" class="fn-at g-${g}" title="${esc(rot)}" aria-label="${esc(rot)}" onclick="FichaNova.ir('${id}')"><span class="fn-at-i">${ic(icone)}${n ? `<b class="fn-at-n">${n > 99 ? "99+" : n}</b>` : ""}</span><span class="fn-at-l">${rot}</span><span class="fn-at-c">${curto}</span></button>`;
      return `<div class="fn-bar">
        <button type="button" class="fn-gestao" onclick="FichaNova.menu(!FichaNova.menuAberto)">${ic("briefcase")} Gestão de contrato ${this.menuAberto ? "▴" : "▾"}</button>
        <span class="fn-bar-div"></span>
        ${a("cadastro", "user", "Cadastro", "Cadastro", "ve")}${a("lote", "map-pin", "Localização do lote", "Lote", "ve")}${a("anexos", "folder-open", "Anexos", "Anexos", "ve")}
        ${a("ocorrencias", "message-square", "Ocorrências", "Ocorrências", "az", this._nOcs || 0)}${a("repactuacoes", "repeat", "Repactuações", "Repactuações", "az")}
        ${a("construcao", "hard-hat", "Construção", "Construção", "la")}${a("outros", "files", "Outros contratos", "Outros", "la", outros)}
        <span class="fn-bar-div"></span>
        ${a("nexcec", "mail", "Notificações NEX/CEC", "NEX/CEC", "rd", nJur)}${a("judicial", "gavel", "Judicial", "Judicial", "rd")}
        ${this.htmlAcoesTopo()}
      </div>`;
    },

    /** 28/12/2026 (pedido do Israel): os botões do topo da ficha (WhatsApp, Pedir atualização, Renegociar, Distrato)
        ficam no fim da barra inferior; cada um clica no botão original, que continua com as mesmas regras e permissões. */
    htmlAcoesTopo() {
      const vis = (id) => { const el = document.getElementById(id); return el && el.style.display !== "none" ? el : null; };
      const b = (id, icone, rot, cls) => vis(id) ? `<button type="button" class="fn-ac ${cls}" data-fn-ac="${id}" title="${esc(rot)}" aria-label="${esc(rot)}" onclick="FichaNova.acaoTopo('${id}')">${ic(icone)}<span>${esc(rot)}</span></button>` : "";
      const wTxt = (document.getElementById("text-whatsapp-alert") || {}).textContent || "Alerta WhatsApp";
      const sj = vis("btn-toggle-subjudice-integra") ? ((document.getElementById("text-subjudice-integra") || {}).textContent || "Sub judice no Integra") : "";
      const html = b("btn-toggle-subjudice-integra", "scale", sj, "is-sj") + b("btn-toggle-whatsapp-alert", /ON/.test(wTxt) ? "bell-ring" : "bell-off", wTxt.trim(), /ON/.test(wTxt) ? "is-on" : "is-off")
        + b("btn-followup-gestor", "clipboard-list", "Pedir atualização", "is-pa") + b("btn-renegotiate-page", "handshake", "Renegociar dívida", "is-rn") + b("btn-distrato-page", "file-minus", "Simular distrato", "is-ds");
      return html ? `<span class="fn-bar-esp"></span>${html}` : "";
    },
    acaoTopo(id) {
      const el = document.getElementById(id); if (!el) return;
      el.click();
      // Os botões que só trocam um estado (WhatsApp, sub judice) atualizam o texto da cópia na barra.
      setTimeout(() => {
        const bar = document.querySelector("#tab-ficha-nova .fn-bar"); if (!bar) return;
        const velho = bar.querySelector(".fn-bar-esp"); if (!velho) return;
        bar.querySelectorAll(".fn-ac").forEach((x) => x.remove());
        velho.remove();
        bar.insertAdjacentHTML("beforeend", this.htmlAcoesTopo());
        if (window.lucide && typeof lucide.createIcons === "function") { try { lucide.createIcons(); } catch (e) {} }
      }, 700);
    },

    /** 28/12/2026: a ficha cabe na tela (monitor a 100%): as três colunas vão até a barra inferior e rolam por dentro. */
    ajustarAltura() {
      const pane = document.getElementById("tab-ficha-nova");
      const g = pane && pane.querySelector(".fn-grade3");
      if (!g) return;
      if (window.innerWidth <= 1100 || pane.style.display === "none") { g.style.height = ""; g.classList.remove("is-ajuste"); return; }
      const bar = pane.querySelector(".fn-bar");
      const topo = g.getBoundingClientRect().top + window.scrollY;
      // 28/12/2026 (pedido do Israel): 40% mais alta que a tela; a página rola para baixo.
      const h = Math.round(Math.max(480, window.innerHeight - topo - (bar ? bar.offsetHeight : 56) - 18) * 1.4);
      g.style.height = h + "px";
      g.classList.add("is-ajuste");
    },

    filtrar(f) { this.filtro = f; this.render(); },
    menu(abrir) { this.menuAberto = !!abrir; this.render(); },

    /** Atalhos da barra: levam às abas da ficha atual. */
    /** Painéis que abrem na área de plotagem: [id do painel, título, ícone, carregar]. */
    PALCO: {
      outros: ["tab-outros", "Outros contratos", "files"], nexcec: ["tab-notificacoes", "Notificações NEX/CEC", "mail"],
      judicial: ["tab-cobranca-judicial", "Judicial", "gavel"], lote: ["tab-mapa-emp", "Localização do lote", "map-pin", () => window.renderMapaEmpTab && window.renderMapaEmpTab()],
      repactuacoes: ["tab-repactuacoes", "Repactuações", "repeat", () => window.loadRepactuacoes && window.loadRepactuacoes()],
      ocorrencias: ["tab-ocorrencias", "Ocorrências", "message-square"], construcao: ["tab-construcao", "Construção", "hard-hat", () => window.loadConstrucoes && window.loadConstrucoes()],
      cadastro: ["ficha-cadastro", "Cadastro", "user", null, true], anexos: ["ficha-anexos", "Anexos", "paperclip", null, true], score: ["ficha-score", "Score interno", "gauge", null, true]
    },
    abrirPalco(onde) {
      const c = this.PALCO[onde]; if (!c) return false;
      const d = this._d || this.dados();
      this.palco = { onde, id: c[0], tit: c[1], icone: c[2], carregar: c[3], ficha: !!c[4] };
      this._palcoTitulo = d.saleId + "|" + d.customerId;
      this.render();
      const pane = document.getElementById("tab-ficha-nova");
      if (pane && pane.scrollIntoView) { const r = pane.getBoundingClientRect(); if (r.top < 0) pane.scrollIntoView({ block: "start" }); }
      return true;
    },
    fecharPalco() { this.devolverPalco(); this.palco = null; this.render(); },
    emprestarPalco(P) {
      const el = document.getElementById(P.id), alvo = document.getElementById("fn-palco-corpo");
      if (!el || !alvo) return;
      if (P.ficha && typeof window.switchFichaTab === "function") { try { window.switchFichaTab(P.id); } catch (e) {} }
      this._emprestado = { el, pai: el.parentNode, prox: el.nextSibling, disp: el.style.display, ativo: el.classList.contains("active") };
      alvo.appendChild(el);
      el.style.display = "block"; el.classList.add("active", "fn-no-palco");
      // Mesmo efeito de abrir a aba pelo caminho antigo (formulário de ocorrência, fase judicial...), sem trocar de tela.
      if (P.id === "tab-ocorrencias") {
        if (typeof window.atualizarCanalBaixaWebro === "function") { try { window.atualizarCanalBaixaWebro(); } catch (e) {} }
        if (typeof window.populatePromisedInstallmentsDropdown === "function") { try { window.populatePromisedInstallmentsDropdown(); } catch (e) {} }
      }
      if (P.id === "tab-cobranca-judicial" && typeof window.updateJudFaseDropdown === "function") {
        try { window.updateJudFaseDropdown(); if (typeof window.syncJudicialOccurrenceFormLock === "function") window.syncJudicialOccurrenceFormLock(); } catch (e) {}
      }
      if (typeof P.carregar === "function" && !P._carregou) { P._carregou = true; try { P.carregar(); } catch (e) {} }
      if (window.lucide && typeof lucide.createIcons === "function") { try { lucide.createIcons(); } catch (e) {} }
    },
    devolverPalco() {
      const e = this._emprestado; if (!e) return;
      this._emprestado = null;
      try {
        if (e.pai) e.pai.insertBefore(e.el, e.prox && e.prox.parentNode === e.pai ? e.prox : null);
        e.el.style.display = e.disp; e.el.classList.remove("fn-no-palco");
        if (!e.ativo) e.el.classList.remove("active");
      } catch (x) {}
    },

    ir(onde) {
      if (this.PALCO[onde] && document.getElementById(this.PALCO[onde][0]) && this.abrirPalco(onde)) return;
      const aba = (id, depois) => { if (typeof window.switchCustomerTab === "function") window.switchCustomerTab(id); if (typeof depois === "function") { try { depois(); } catch (e) {} } };
      const cad = (id) => { if (typeof window.switchFichaTab === "function") window.switchFichaTab(id); const el = document.getElementById(id); if (el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "start" }); };
      if (window.FichaModelo) window.FichaModelo._forcarAte = 0;
      const view = document.getElementById("view-customer-details");
      if (onde === "cadastro" || onde === "anexos" || onde === "score") {
        // Modelo novo: o bloco de cadastro antigo fica escondido; aqui ele aparece até "‹ Voltar à ficha nova".
        // "score" abre a aba Score Interno, com o racional completo do cálculo.
        if (view) view.classList.add("fn-ver-cadastro");
        cad(onde === "anexos" ? "ficha-anexos" : onde === "score" ? "ficha-score" : "ficha-cadastro");
        if (window.FichaModelo) window.FichaModelo.aplicar(false);
        return;
      }
      if (onde === "outros") aba("tab-outros");
      else if (onde === "nexcec") aba("tab-notificacoes");
      else if (onde === "judicial") aba("tab-cobranca-judicial");
      else if (onde === "lote") aba("tab-mapa-emp", () => window.renderMapaEmpTab && window.renderMapaEmpTab());
      else if (onde === "repactuacoes") aba("tab-repactuacoes", () => window.loadRepactuacoes && window.loadRepactuacoes());
      else if (onde === "ocorrencias") aba("tab-ocorrencias");
      else if (onde === "construcao") aba("tab-construcao", () => window.loadConstrucoes && window.loadConstrucoes());
    },

    /** Ações da Gestão de contrato: só chamam o que já existe na ficha. */
    acao(id) {
      const d = this._d || this.dados();
      const motivo = this.bloqueio(id, d);
      if (motivo) {
        const msg = motivo === "Em preparação" ? "Esta ação ainda está em preparação na ficha nova." : motivo;
        if (typeof window.mouraAlert === "function") window.mouraAlert(msg); else alert(msg);
        return;
      }
      const clicar = (elId) => { const el = document.getElementById(elId); if (el) { el.click(); return true; } return false; };
      this.menuAberto = false;
      if (this.DOCS[id]) {
        if (typeof window.openGestaoDocumentoMenu === "function" && typeof window.escolherGestaoDocumento === "function") {
          window.openGestaoDocumentoMenu({ customerId: d.customerId, contractId: d.contractId, titulo: d.saleId, contractNumber: d.contractNumber, customerName: d.nome, unidade: d.unidade, status: d.status });
          window.escolherGestaoDocumento(id);
        }
      } else if (id === "reneg") clicar("btn-renegotiate-page");
      else if (id === "distrato") clicar("btn-distrato-page");
      else if (id === "extrato") clicar("btn-visualizar-extrato-ativo");
      else if (id === "informe") { if (typeof window.switchCustomerTab === "function") window.switchCustomerTab("tab-informe-rendimentos"); }
      else if (id === "whats") { if (typeof window.toggleWhatsappAlert === "function") Promise.resolve(window.toggleWhatsappAlert()).then(() => this.render(), () => this.render()); }
      else if (id === "explicacoes") window.FollowupGestor.abrirPedido();
      this.render();
    }
  };

  window.FichaNova = FichaNova;

  /* 23/12/2026: modelo da ficha (novo × antigo) escolhido no botão "Detalhes", só para o ADMINISTRADOR PRINCIPAL.
     A escolha fica neste navegador (localStorage) e a chave no topo da ficha troca na hora. Os demais perfis
     continuam com a ficha atual, sem pergunta e sem chave. */
  const CHAVE = "crm_ficha_modelo";
  const FichaModelo = {
    pode() { return FichaNova.pode(); },
    escolha() { try { return localStorage.getItem(CHAVE) === "novo" ? "novo" : "antigo"; } catch (e) { return "antigo"; } },
    gravar(m) { try { localStorage.setItem(CHAVE, m === "novo" ? "novo" : "antigo"); } catch (e) {} },

    /** Botão Detalhes: o adm principal escolhe o modelo; os demais abrem direto. */
    detalhes(abrir, ...args) {
      if (typeof abrir !== "function") return;
      if (!this.pode()) return abrir(...args);
      this.perguntar().then((m) => {
        if (!m) return;
        this.gravar(m);
        const r = abrir(...args);
        Promise.resolve(r).finally(() => this.aplicar(true));
      });
    },

    perguntar() {
      return new Promise((ok) => {
        const atual = this.escolha();
        const ov = document.createElement("div");
        ov.style.cssText = "position:fixed;inset:0;z-index:2147483001;display:flex;align-items:center;justify-content:center;background:rgba(12,41,29,0.55);padding:16px;";
        const bt = (m, rot, sub) => `<button type="button" data-fm="${m}" style="flex:1;padding:14px 12px;border-radius:10px;cursor:pointer;text-align:left;border:2px solid ${m === atual ? "#105436" : "#d6e2da"};background:${m === atual ? "#ecfdf3" : "#fff"};">
          <b style="display:block;font-size:14px;color:#105436;">${rot}${m === atual ? " · última escolha" : ""}</b><small style="color:#6b8474;">${sub}</small></button>`;
        ov.innerHTML = `<div role="dialog" aria-modal="true" style="background:#fff;border-radius:12px;width:100%;max-width:460px;box-shadow:0 18px 40px rgba(0,0,0,.22);padding:20px;">
          <b style="font-size:15px;color:#1c2e24;">Abrir a ficha em qual modelo?</b>
          <p style="margin:6px 0 14px;font-size:12px;color:#6b8474;">Só o administrador principal vê esta escolha. Dentro da ficha, a chave no topo troca de modelo.</p>
          <div style="display:flex;gap:10px;">${bt("antigo", "Modelo antigo", "Ficha atual, com as abas")}${bt("novo", "Modelo novo", "Modelo 45, em validação")}</div>
          <div style="text-align:right;margin-top:14px;"><button type="button" data-fm="" style="background:#f37021;color:#fff;border:0;border-radius:8px;padding:8px 16px;font-weight:700;cursor:pointer;">Fechar</button></div></div>`;
        const fim = (m) => { document.removeEventListener("keydown", tecla); ov.remove(); ok(m); };
        const tecla = (e) => { if (e.key === "Escape") fim(""); else if (e.key === "Enter") fim(atual); };
        ov.addEventListener("click", (e) => { const b = e.target.closest("[data-fm]"); if (b) fim(b.getAttribute("data-fm")); else if (e.target === ov) fim(""); });
        document.addEventListener("keydown", tecla);
        document.body.appendChild(ov);
        const foco = ov.querySelector(`[data-fm="${atual}"]`); if (foco) foco.focus();
      });
    },

    /** Põe a chave no topo da ficha e mostra o modelo escolhido. */
    aplicar(abrindo) {
      const view = document.getElementById("view-customer-details");
      const abas = document.querySelector(".ficha-contrato-tabs");
      if (!view || !abas) return;
      if (!document.getElementById("fm-css")) {
        const st = document.createElement("style"); st.id = "fm-css";
        st.textContent = `#view-customer-details.fn-modo-novo .ficha-contrato-tabs{display:none!important;}
          #view-customer-details.fn-modo-novo:not(.fn-ver-cadastro) .ficha-tabs,
          #view-customer-details.fn-modo-novo:not(.fn-ver-cadastro) .ficha-tabs-content-container,
          #view-customer-details.fn-modo-novo #chronic-debtor-analysis-banner{display:none!important;}
          #view-customer-details.fn-modo-novo:not(.fn-ver-cadastro) .ficha-acoes{display:none!important;}
          .fm-chave{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:10px 0 6px;font-size:12px;color:#6b8474;}
          .fm-chave .fm-seg{display:inline-flex;border:1px solid #105436;border-radius:999px;overflow:hidden;}
          .fm-chave .fm-seg button{border:0;background:#fff;color:#105436;padding:4px 14px;font-size:12px;font-weight:700;cursor:pointer;}
          .fm-chave .fm-seg button.on{background:#105436;color:#fff;}
          .fm-chave.is-topo{margin:0;}
          .fm-chave .fm-volta{border:0;background:none;color:#c2410c;font-weight:700;cursor:pointer;font-size:12px;}`;
        document.head.appendChild(st);
      }
      let ch = document.getElementById("fm-chave");
      if (!this.pode()) {
        if (ch) ch.remove();
        view.classList.remove("fn-modo-novo");
        const pane = document.getElementById("tab-ficha-nova");
        if (pane && pane.style.display !== "none" && typeof window.switchCustomerTab === "function") window.switchCustomerTab("tab-contrato");
        return;
      }
      if (!ch) { ch = document.createElement("div"); ch.id = "fm-chave"; ch.className = "fm-chave"; }
      const m = this.escolha();
      // Modo Novo: a chave fica na linha do "Voltar para lista" (topo em uma faixa só); Antigo: acima das abas, como antes.
      const voltar = document.getElementById("btn-back-to-list");
      if (m === "novo" && voltar && voltar.parentNode) { if (ch.parentNode !== voltar.parentNode) voltar.parentNode.appendChild(ch); ch.classList.add("is-topo"); }
      else { if (ch.nextSibling !== abas) abas.parentNode.insertBefore(ch, abas); ch.classList.remove("is-topo"); }
      this.faixaNoTopo(m === "novo");
      const pane = document.getElementById("tab-ficha-nova");
      const foraDaNova = m === "novo" && !abrindo && ((pane && pane.style.display === "none") || view.classList.contains("fn-ver-cadastro"));
      ch.innerHTML = `<span>Modelo da ficha:</span><span class="fm-seg"><button type="button" data-fmc="antigo" class="${m === "antigo" ? "on" : ""}">Antigo</button><button type="button" data-fmc="novo" class="${m === "novo" ? "on" : ""}">Novo</button></span>
        ${m === "novo" ? `<span class="fm-piloto" title="Piloto da ficha nova (Modelo 45), visível só para o administrador principal. Os dados são os desta ficha; os botões abrem as telas que já existem.">🧪 Piloto · Modelo 45</span>` : ""}
        ${foraDaNova ? `<button type="button" class="fm-volta" data-fmc="novo">‹ Voltar à ficha nova</button>` : ""}`;
      ch.querySelectorAll("[data-fmc]").forEach((b) => { b.onclick = () => { this._forcarAte = 0; this.gravar(b.getAttribute("data-fmc")); this.aplicar(true); this._forcarAte = 0; }; });
      if (!abrindo) return;
      view.classList.remove("fn-ver-cadastro");
      if (m === "novo") {
        view.classList.add("fn-modo-novo");
        this._forcarAte = Date.now() + 20000;
        if (typeof window.switchCustomerTab === "function") window.switchCustomerTab("tab-ficha-nova");
        FichaNova.render();
        this.vigiar();
      } else {
        view.classList.remove("fn-modo-novo");
        if (pane && pane.style.display !== "none" && typeof window.switchCustomerTab === "function") window.switchCustomerTab("tab-contrato");
      }
    },

    /** 28/12/2026 (pedido do Israel): no modelo novo, a faixa do "Pesquisar Novo Cliente" / "Modelo da ficha" sobe para o
        cabeçalho (barra do título), para a ficha ganhar a altura dessa faixa. Volta ao lugar ao sair da ficha ou no Antigo. */
    faixaNoTopo(subir) {
      const voltar = document.getElementById("btn-back-to-list");
      const grupo = voltar && voltar.parentNode;
      const view = document.getElementById("view-customer-details");
      if (!grupo || !view) return;
      if (!this._faixaCasa) {
        this._faixaCasa = { pai: grupo.parentNode, antes: grupo.nextSibling };
        if (!document.getElementById("fm-topo-css")) {
          const st = document.createElement("style"); st.id = "fm-topo-css";
          st.textContent = `.fm-topo-slot{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 10px 0 auto;}
            .fm-topo-slot .btn{padding:4px 10px;font-size:12px;}
            .fm-topo-slot .fm-chave{font-size:11.5px;}
            #view-customer-details.fn-faixa-topo>div:first-child{margin-bottom:0 !important;}`;
          document.head.appendChild(st);
        }
        new MutationObserver(() => { if (view.style.display === "none") this.faixaNoTopo(false); }).observe(view, { attributes: true, attributeFilter: ["style"] });
      }
      const topbar = document.querySelector(".topbar");
      const acoes = topbar && topbar.querySelector(".topbar-actions");
      if (subir && topbar && view.style.display !== "none") {
        if (grupo.parentNode !== topbar) { grupo.classList.add("fm-topo-slot"); topbar.insertBefore(grupo, acoes || null); }
        view.classList.add("fn-faixa-topo");
      } else if (grupo.parentNode === topbar || grupo.classList.contains("fm-topo-slot")) {
        grupo.classList.remove("fm-topo-slot");
        const c = this._faixaCasa;
        c.pai.insertBefore(grupo, c.antes && c.antes.parentNode === c.pai ? c.antes : c.pai.firstChild);
        view.classList.remove("fn-faixa-topo");
      }
    },

    /** A ficha carrega parcelas e números aos poucos: redesenha o modelo novo quando chegam (até 40 s). */
    vigiar() {
      clearInterval(this._t);
      const marca = () => { const A = window.AppState || {}; const i = A.currentContractInstallments; return [A.selectedCustomerId, A.selectedSaleId, Array.isArray(i) ? i.length : -1, i && i[0] && i[0].installmentSituation, ((window.AppState || {}).currentContractKpis || {}).kpiTotalContrato, txt("det-name"), txt("score-points")].join("|"); };
      let antes = marca(), n = 0;
      this._t = setInterval(() => {
        n++;
        const pane = document.getElementById("tab-ficha-nova");
        if (n > 57 || this.escolha() !== "novo" || !pane || pane.style.display === "none") { clearInterval(this._t); return; }
        const agora = marca();
        if (agora !== antes) { antes = agora; FichaNova.render(); }
      }, 700);
    }
  };
  window.FichaModelo = FichaModelo;

  // 29/12/2026: se outra tela trocar de aba pelo caminho antigo, o painel emprestado à área de plotagem volta ao lugar antes.
  (function () {
    const orig = window.switchCustomerTab;
    if (typeof orig !== "function" || orig._fnPalco) return;
    const novo = function (tabId) {
      if (window.FichaNova && FichaNova._emprestado && tabId !== "tab-ficha-nova") {
        if (FichaNova.palco && FichaNova.palco.id === tabId && document.getElementById("tab-ficha-nova") && document.getElementById("tab-ficha-nova").style.display !== "none") return;
        FichaNova.devolverPalco(); FichaNova.palco = null;
      }
      return orig.apply(this, arguments);
    };
    novo._fnPalco = true;
    window.switchCustomerTab = novo;
  })();

  // Ao abrir, a ficha atual leva para a aba Contrato (ou Cobrança judicial) quando termina de carregar: no modelo
  // novo, nos primeiros segundos depois de abrir, volta para a ficha nova. Cliques do usuário em outras abas seguem normais.
  const trocarOriginal = window.switchCustomerTab;
  if (typeof trocarOriginal === "function") {
    window.switchCustomerTab = function (tabId) {
      const r = trocarOriginal.apply(this, arguments);
      if ((tabId === "tab-contrato" || tabId === "tab-cobranca-judicial") && FichaModelo._forcarAte > Date.now()
        && FichaModelo.escolha() === "novo" && FichaModelo.pode()) {
        trocarOriginal("tab-ficha-nova");
        FichaNova.render();
      }
      return r;
    };
  }

  // Ao abrir a ficha: aplica o modelo escolhido (o adm principal vê a chave); ao trocar de aba, atualiza o "Voltar à ficha nova".
  document.addEventListener("DOMContentLoaded", () => {
    const view = document.getElementById("view-customer-details");
    if (!view || typeof MutationObserver !== "function") return;
    let visivel = view.style.display !== "none";
    new MutationObserver(() => {
      const v = view.style.display !== "none";
      if (v && !visivel) setTimeout(() => FichaModelo.aplicar(true), 0);
      visivel = v;
    }).observe(view, { attributes: true, attributeFilter: ["style"] });
    const pane = document.getElementById("tab-ficha-nova");
    if (pane) new MutationObserver(() => { if (view.style.display !== "none") FichaModelo.aplicar(false); }).observe(pane, { attributes: true, attributeFilter: ["style"] });
  });
})();
