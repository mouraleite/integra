/* 11/12/2026: Comercial > Black list.
   A pessoa busca o cliente pelo CPF/CNPJ ou pelo nome (sienge_customers) e vê o diagnóstico completo, com o veredito
   "vale a pena vender?":
   - score de 0 a 1000 (js/nucleo/score-cliente.js, a mesma conta da ficha): parcelas pagas em dia/atrasadas,
     lotes quitados/em dia/em atraso, distratos e o jurídico (sub judice hoje −180, já passou −150);
   - contratos (estoque_comercial + Sienge), comportamento de pagamento, jurídico e processos contra a empresa;
   - black list manual: quem tem a permissão de editar inclui o cliente com o motivo (settings/black_list).
     Cliente na lista = venda não recomendada.
   Permissão: sub_com_geral_black_list (acessar / editar). */
(function () {
  const CHAVE = "black_list";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const so = (v) => String(v || "").replace(/\D/g, "");
  const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const dataBr = (v) => { if (!v) return ""; const s = String(v).slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split("-").reverse().join("/") : ""; };
  const doc = (c) => { const d = so(c.cpf) || so(c.cnpj); return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : d.length === 14 ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") : ""; };
  const usuario = () => { const u = (window.AppState && AppState.currentUser) || {}; return u.name || u.nome || u.email || ""; };
  const toast = (t, tipo) => { if (typeof window.showToast === "function") window.showToast(t, tipo || "success"); else alert(t); };
  const podeEditar = () => {
    try { if (typeof window.isCrmSuperAdmin === "function" && window.isCrmSuperAdmin()) return true; } catch (e) {}
    return typeof window.hasCrmPerm === "function" && window.hasCrmPerm("sub_com_geral_black_list_editar");
  };
  const SIT = { quitado: ["Quitado", "#15803d"], adimplente: ["Em dia", "#0d9488"], inadimplente: ["Em atraso", "#dc2626"], distratado: ["Distrato", "#64748b"], acessorio: ["Título acessório", "#94a3b8"] };
  const COR = { sim: ["#15803d", "#f0fdf4", "✅"], cautela: ["#b45309", "#fffbeb", "⚠️"], nao: ["#b91c1c", "#fef2f2", "⛔"], novo: ["#1d4ed8", "#eff6ff", "🆕"] };
  // 12/12/2026: carregamento no padrão do Integra (círculo girando + texto verde + barra verde), css/style.css .ml-load.
  const carregando = (id, txt, pct, extra) => `<div class="ml-load" id="${id}"><div class="loading-spinner" aria-hidden="true"></div><span class="loading-status-text">${esc(txt)}</span><div class="ml-load-track"><div class="loading-progress-bar" style="width:${Math.max(4, Math.min(100, Math.round(pct || 0)))}%"></div></div>${extra ? `<span class="loading-time-text">${extra}</span>` : ""}</div>`;
  const progresso = (id, txt, pct) => {
    const el = document.getElementById(id); if (!el) return false;
    const b = el.querySelector(".loading-progress-bar"); if (b) b.style.width = Math.max(4, Math.min(100, Math.round(pct))) + "%";
    const t = el.querySelector(".loading-status-text"); if (t && txt) t.textContent = txt;
    return true;
  };
  // Motivos da lista "Venda não recomendada" (mesma regra do selo Não vender: black list, sub judice, atraso hoje, score < 450).
  const MOT = { bl: ["Black list", "#111827", "⛔"], sj: ["Sub judice", "#7c2d12", "⚖️"], at: ["Atraso hoje", "#dc2626", "🔴"], sc: ["Score baixo", "#9333ea", "📉"] };
  // 13/12/2026: sub judice já subentende o atraso: o motivo fica só "Sub judice".
  const limparMot = (x) => { if (x && x.mot && x.mot.includes("sj")) x.mot = x.mot.filter((k) => k !== "at"); return x; };
  const motivosCid = (x) => {
    let p = (x.principais || []).slice();
    if (x.juridico === "sub_judice") { p = p.filter((m) => !/em atraso hoje|vencida hoje/i.test(m)); if (!p.some((m) => /sub judice/i.test(m))) p.unshift("está no sub judice hoje"); }
    return p;
  };
  const VER = { nao: "Não vender", cautela: "Cautela", sim: "Pode vender", novo: "Sem histórico", "?": "Sem consulta" };
  // 13/12/2026: score interno Moura Leite (0 a 1000), não é o Serasa. Faixa e barra de 10 blocos na cor da faixa.
  const faixaSc = (sc) => (sc == null || !window.ScoreCliente || !ScoreCliente.faixaDe) ? null : ScoreCliente.faixaDe(Number(sc));
  const barraSc = (sc) => { const f = faixaSc(sc); if (!f) return ""; const n = Math.max(0, Math.min(10, Math.round(Number(sc) / 100))); return "▰".repeat(n) + "▱".repeat(10 - n) + " " + f.nome; };
  const lotesTxt = (x) => [[x.quitados, "quitado", "quitados"], [x.emDia, "em dia", "em dia"], [x.atraso, "em atraso", "em atraso"], [x.distratos, "distrato", "distratos"]]
    .filter((k) => k[0]).map((k) => k[0] + " " + (k[0] === 1 ? k[1] : k[2])).join(" · ");
  // Score de quem já foi diagnosticado (consulta ou relatório por cidade), guardado no navegador por 24 h.
  const SC_KEY = "crm_bl_scores_v1";
  const lerScores = () => { try { const o = JSON.parse(localStorage.getItem(SC_KEY) || "{}"); const lim = Date.now() - 864e5; Object.keys(o).forEach((k) => { if (!o[k] || o[k].t < lim) delete o[k]; }); return o; } catch (e) { return {}; } };
  const guardarScore = (id, name, score, nivel) => { try { const o = lerScores(); o[String(id)] = { s: score, n: nivel, nm: name || "", t: Date.now() }; localStorage.setItem(SC_KEY, JSON.stringify(o)); } catch (e) {} };

  const CH_EST = "integra-black-list-estado-v1";
  const CSS = `
  .bl-pop-ov { position: fixed; inset: 0; background: rgba(15,23,42,.5); z-index: 10060; display: flex; align-items: flex-start; justify-content: center; padding: 12px; }
  .bl-pop { background: #f8fafc; border-radius: 14px; width: min(1240px, 100%); max-height: calc(100vh - 24px); display: flex; flex-direction: column; box-shadow: 0 20px 50px rgba(15,23,42,.35); overflow: hidden; }
  .bl-pop-cab { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 12px 18px; background: #fff; border-bottom: 1px solid #e2e8f0; }
  .bl-pop-cab strong { color: #105436; font-size: 1.05rem; }
  .bl-pop-corpo { overflow: auto; padding: 12px 16px; }
  .bl-pop-tit { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
  .bl-pop-abas { display: inline-flex; background: #eef2f7; border-radius: 999px; padding: 3px; gap: 2px; }
  .bl-pop-abas button { border: 0; background: transparent; padding: 6px 14px; border-radius: 999px; font: inherit; font-size: .8rem; font-weight: 700; color: #475569; cursor: pointer; }
  .bl-pop-abas button.on { background: #105436; color: #fff; }
  .bl-score-det { margin-top: 10px; background: rgba(255,255,255,.16); color: #fff; border: 1px solid rgba(255,255,255,.6); border-radius: 8px; padding: 5px 12px; font: inherit; font-size: .76rem; font-weight: 700; cursor: pointer; }
  .bl-score-det:hover { background: rgba(255,255,255,.28); }
  .bl-det-faixa { display: flex; align-items: center; gap: 14px; padding: 12px 16px; border-radius: 12px; color: #fff; margin-bottom: 10px; }
  .bl-det-faixa > b { font-size: 2.2rem; font-weight: 900; line-height: 1; }
  .bl-det-faixa strong { display: block; }
  .bl-det-faixa span { font-size: .82rem; opacity: .9; }
  .bl-pop #bl-root table.bl-ct { min-width: 0; }
  .bl-pop #bl-root table.bl-ct td:last-child { white-space: normal; line-height: 1.25; }
  .bl-pop #bl-root .bl-ct-box { overflow-x: hidden; }
  .bl-pop #bl-root .bl-card { margin-bottom: 10px; }
  #bl-root .bl-hist { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 8px 0 0; font-size: .78rem; color: #64748b; }
  #bl-root .bl-hist button { border: 1px solid #cbd5e1; background: #fff; color: #334155; border-radius: 999px; padding: 3px 10px; font: inherit; font-size: .76rem; font-weight: 600; cursor: pointer; max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #bl-root .bl-hist button:hover { border-color: #1b8253; color: #1b8253; }
  #bl-root .bl-hist button.on { background: #e8f5ee; border-color: #1b8253; color: #105436; }
  #bl-root { max-width: none; width: 100%; }
  #bl-root .bl-topo { display: grid; grid-template-columns: 1fr; gap: 0 12px; }
  @media (min-width: 1300px) { #bl-root .bl-topo { grid-template-columns: 1fr 1fr; } }
  #bl-root .bl-swrap { position: relative; flex: 1; display: flex; }
  #bl-root .bl-sl-it { display: flex; width: 100%; justify-content: space-between; align-items: center; gap: 10px; padding: 7px 10px; border: 0; background: none; border-radius: 8px; font: inherit; font-size: .9rem; color: #0f172a; cursor: pointer; text-align: left; }
  #bl-root .bl-sl-it:hover, #bl-root .bl-sl-it.on { background: #f0fdf4; }
  #bl-root .bl-pend { margin-top: 8px; padding: 8px 10px; border-radius: 9px; background: #fff7ed; border: 1px solid #fdba74; color: #9a3412; font-size: .86rem; }
  #bl-root .bl-lotes { display: flex; flex-wrap: wrap; gap: 4px; }
  #bl-root .bl-acess { margin-top: 8px; font-size: .8rem; color: #64748b; }
  #bl-root .bl-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; margin-bottom: 12px; }
  #bl-root .bl-busca { display: flex; gap: 8px; }
  #bl-root .bl-cwrap { position: relative; flex: 1; display: flex; }
  #bl-root .bl-clista { position: absolute; z-index: 30; top: calc(100% + 4px); left: 0; right: 0; max-height: 340px; overflow: auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; box-shadow: 0 12px 28px rgba(15,23,42,.14); padding: 4px; }
  #bl-root .bl-cl-cab { display: flex; justify-content: space-between; padding: 6px 10px 4px; font-size: .7rem; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: #94a3b8; }
  #bl-root .bl-cl-it { display: flex; width: 100%; justify-content: space-between; align-items: center; gap: 10px; padding: 7px 10px; border: 0; background: none; border-radius: 8px; font: inherit; font-size: .9rem; color: #0f172a; cursor: pointer; text-align: left; }
  #bl-root .bl-cl-it b { font-size: .78rem; font-weight: 700; color: #105436; background: #ecfdf5; border-radius: 999px; padding: 1px 9px; }
  #bl-root .bl-cl-it:hover, #bl-root .bl-cl-it.on { background: #f0fdf4; }
  #bl-root .bl-cl-vazio { padding: 10px; color: #94a3b8; font-size: .85rem; }
  #bl-root .bl-ctop { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; font-size: .78rem; color: #64748b; }
  #bl-root .bl-cchip { border: 1px solid #e2e8f0; background: #fff; border-radius: 999px; padding: 3px 10px; font: inherit; font-size: .78rem; color: #334155; cursor: pointer; }
  #bl-root .bl-cchip b { color: #105436; margin-left: 2px; }
  #bl-root .bl-cchip:hover, #bl-root .bl-cchip.on { border-color: #105436; background: #f0fdf4; }
  #bl-root .bl-busca input { flex: 1; font: inherit; font-size: .9rem; height: 40px; padding: 0 12px; border: 1.5px solid #94a3b8; border-radius: 8px; background: #fff; color: #0f172a; outline: none; box-sizing: border-box; }
  #bl-root .bl-busca input:focus { border-color: #105436; box-shadow: 0 0 0 3px rgba(16,84,54,.12); }
  #bl-root .bl-busca .bl-bt { height: 40px; }
  #bl-root .bl-clista { top: calc(100% + 2px); max-height: 260px; border: 1px solid #ccc; border-radius: 4px; box-shadow: 0 4px 6px rgba(0,0,0,.1); padding: 0; }
  #bl-root .bl-sl-it, #bl-root .bl-cl-it { border-radius: 0; padding: 8px 12px; font-size: .85rem; color: #333; border-bottom: 1px solid #f3f4f6; }
  #bl-root .bl-sl-it:hover, #bl-root .bl-sl-it.on, #bl-root .bl-cl-it:hover, #bl-root .bl-cl-it.on { background: #f3f4f6; }
  #bl-root .bl-cl-it b { color: #475569; background: #f1f5f9; }
  #bl-root .bl-abas { display: flex; gap: 4px; border-bottom: 2px solid #e2e8f0; margin-bottom: 12px; }
  #bl-root .bl-aba { border: 0; background: none; font: inherit; font-weight: 700; font-size: .92rem; color: #64748b; padding: 10px 16px; cursor: pointer; border-bottom: 3px solid transparent; margin-bottom: -2px; }
  #bl-root .bl-aba.on { color: #105436; border-bottom-color: #105436; }
  #bl-root .bl-aba span { font-weight: 600; font-size: .75rem; color: #94a3b8; margin-left: 4px; }
  #bl-root .bl-linha3 { display: grid; grid-template-columns: 240px minmax(0, 1fr) 300px; gap: 12px; align-items: stretch; margin-bottom: 12px; }
  @media (max-width: 1250px) { #bl-root .bl-linha3 { grid-template-columns: 220px minmax(0, 1fr); } #bl-root .bl-linha3 > .bl-jur { grid-column: 1 / -1; } }
  @media (max-width: 800px) { #bl-root .bl-linha3 { grid-template-columns: 1fr; } }
  #bl-root .bl-linha3 > .bl-card { margin-bottom: 0; }
  #bl-root .bl-score { display: flex; flex-direction: column; justify-content: center; }
  .bl-pop-comp { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 4px 24px; font-size: .84rem; }
  .bl-pop-comp ul { margin: 4px 0 0 18px; padding: 0; }
  #bl-root .bl-comp-cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 4px 24px; }
  #bl-root details.bl-card > summary { cursor: pointer; font-weight: 700; color: #105436; list-style: none; }
  #bl-root details.bl-card > summary::before { content: "▸ "; } #bl-root details.bl-card[open] > summary::before { content: "▾ "; }
  #bl-root table:not(.cc-table) td .bl-meta { display: block; }
  #bl-root td.n, #bl-root th.n { text-align: right; white-space: nowrap; }
  /* 12/12/2026: quadro Contratos no padrão de tabela do Integra; colunas de valores centralizadas. */
  #bl-root .bl-ct-box { overflow-x: auto; border: 1px solid #e2e8f0; border-radius: 10px; }
  #bl-root .bl-cbar { align-items: flex-end; }
  /* 13/12/2026: duas linhas alinhadas: 1ª cidade + Limpar à esquerda e busca + ações à direita; 2ª só os chips. */
  #bl-root .bl-cbar { display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-end; }
  #bl-root .bl-cbar .ml-emp-filter-btn { height: 40px; min-height: 40px; }
  #bl-root .bl-cbar .bl-limpar { height: 40px; display: inline-flex; align-items: center; }
  #bl-root .bl-cdir { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-left: auto; }
  #bl-root .bl-cdir .bl-fil { flex: 0 1 260px; width: 260px; font: inherit; font-size: .85rem; height: 40px; padding: 0 12px; border: 1.5px solid #94a3b8; border-radius: 8px; outline: none; }
  #bl-root .bl-cdir .bl-fil:focus { border-color: #105436; box-shadow: 0 0 0 3px rgba(16,84,54,.12); }
  #bl-root .bl-cdir .bl-acoes .bl-bt { height: 40px; }
  #bl-root .bl-cidf { flex: 0 1 400px; width: 400px; max-width: 100%; }
  #bl-root .bl-cidf .ml-emp-filter-btn { height: 40px; border-color: #94a3b8; font: inherit; font-weight: 700; }
  #bl-root .bl-cidf .ml-emp-filter-btn .bl-cid-seta { flex: none; color: #64748b; }
  #bl-root .bl-cidf .ml-emp-filter-panel { width: 100%; max-width: 100%; }
  #bl-root .bl-cidf .ml-emp-filter-list { max-height: 320px; }
  #bl-root .bl-cid-it { justify-content: space-between; }
  #bl-root .bl-cid-it b { font-size: .74rem; font-weight: 700; color: #105436; background: #ecfdf5; border-radius: 999px; padding: 2px 8px; flex: none; }
  #bl-root .bl-cid-it.on, #bl-root .bl-cid-it:hover { background: #f1f5f9; }
  #bl-root .bl-cid-it.atual span { color: #105436; font-weight: 800; }
  #bl-root .bl-score b.bl-score-sem { font-size: 1.9rem; line-height: 1.2; }
  #bl-root table.bl-ct { table-layout: fixed; min-width: 980px; }
  #bl-root table.bl-ct thead th { background: #1b8253; color: #fff; font-size: .72rem; text-transform: uppercase; border: 0; padding: 9px 10px; font-weight: 700; letter-spacing: .02em; white-space: nowrap; }
  #bl-root table.bl-ct td { padding: 8px 10px; vertical-align: middle; border-bottom: 1px solid #edf2ef; white-space: nowrap; }
  #bl-root table.bl-ct .c { text-align: center; }
  #bl-root table.bl-ct .r { text-align: right; }
  #bl-root .bl-como { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  #bl-root .bl-como b { color: #105436; }
  #bl-root .bl-como .bl-meta { display: block; }
  #bl-root table.bl-ct thead th { white-space: normal; line-height: 1.2; vertical-align: middle; }
  #bl-root table.bl-ct td.r, #bl-root table.bl-ct td.c { font-variant-numeric: tabular-nums; }
  #bl-root table.bl-ct td .bl-meta { display: block; font-size: .72rem; }
  #bl-root table.bl-ct td.bl-ct-emp { overflow: hidden; text-overflow: ellipsis; font-weight: 600; color: #1c2e24; }
  #bl-root table.bl-ct td.bl-ct-sit .bl-meta { display: inline; margin-left: 4px; }
  #bl-root table.bl-ct tbody tr:nth-child(even) td { background: #f7faf8; }
  #bl-root table.bl-ct tbody tr:hover td { background: #e7f6ee; }
  #bl-root table.bl-ct tbody tr:last-child td { border-bottom: 0; }
  #bl-root .bl-bt { border: 1px solid #cbd5e1; background: #fff; border-radius: 9px; padding: 8px 12px; font-weight: 600; cursor: pointer; font-size: .85rem; }
  #bl-root .bl-bt.pri { background: #105436; border-color: #105436; color: #fff; }
  #bl-root .bl-bt.rem { color: #b91c1c; border-color: #fecaca; }
  #bl-root .bl-res { margin-top: 10px; display: grid; gap: 6px; }
  #bl-root .bl-item { display: flex; justify-content: space-between; gap: 10px; align-items: center; text-align: left; border: 1px solid #e2e8f0; border-radius: 9px; padding: 8px 12px; background: #fff; cursor: pointer; font: inherit; }
  #bl-root .bl-item:hover { background: #f8fafc; }
  #bl-root .bl-meta { font-size: .78rem; color: #64748b; }
  #bl-root .bl-tag { font-size: .7rem; font-weight: 700; padding: 2px 8px; border-radius: 99px; color: #fff; white-space: nowrap; }
  #bl-root .bl-kpis { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  @media (max-width: 1100px) { #bl-root .bl-kpis { grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); } }
  #bl-root .bl-score { border-radius: 12px; color: #fff; padding: 16px; text-align: center; }
  #bl-root .bl-score b { font-size: 3rem; line-height: 1; display: block; }
  #bl-root .bl-ver { border-radius: 12px; padding: 14px 16px; border: 2px solid; margin-bottom: 12px; }
  #bl-root .bl-ver h3 { margin: 0 0 4px; font-size: 1.25rem; }
  #bl-root .bl-ver ul { margin: 8px 0 0 18px; padding: 0; font-size: .88rem; }
  #bl-root .bl-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; }
  #bl-root .bl-contato { display: grid; grid-template-columns: 1fr 1fr 1.6fr; gap: 10px 16px; margin: 0 0 10px; padding: 10px 12px; border: 1px solid #e2e8f0; border-radius: 10px; background: #f8fafc; font-size: .84rem; }
  #bl-root .bl-contato > div { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  #bl-root .bl-contato b { font-size: .7rem; text-transform: uppercase; color: #64748b; letter-spacing: .02em; }
  #bl-root .bl-contato .bl-ct-it { color: #0f172a; overflow-wrap: anywhere; }
  #bl-root .bl-contato a { color: #14532d; font-weight: 600; text-decoration: none; }
  #bl-root .bl-contato a:hover { text-decoration: underline; }
  #bl-root .bl-contato small { color: #64748b; }
  @media (max-width: 760px) { #bl-root .bl-contato { grid-template-columns: 1fr; } }
  #bl-root .bl-kpi { background: #f8fafc; border-radius: 9px; padding: 8px 10px; }
  #bl-root .bl-kpi b { display: block; font-size: 1.15rem; color: #0f172a; }
  #bl-root .bl-kpi span { font-size: .72rem; color: #64748b; }
  #bl-root table:not(.cc-table) { width: 100%; border-collapse: collapse; font-size: .84rem; }
  #bl-root table:not(.cc-table) th { text-align: left; font-size: .72rem; color: #64748b; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; padding: 6px; }
  #bl-root table:not(.cc-table) td { border-bottom: 1px solid #f1f5f9; padding: 6px; }
  #bl-root .bl-comp li { font-size: .84rem; margin: 2px 0; }
  #bl-root .bl-pos { color: #15803d; font-weight: 700; } #bl-root .bl-neg { color: #b91c1c; font-weight: 700; }
  #bl-root h4 { margin: 0 0 8px; color: #105436; }
  #bl-root .bl-vazio { color: #64748b; padding: 14px; text-align: center; background: #f8fafc; border-radius: 10px; }
  #bl-root .bl-barra { display: flex; height: 10px; border-radius: 99px; overflow: hidden; background: #e2e8f0; margin: 6px 0 4px; }
  #bl-root .ml-load { padding: 22px 16px; }
  #bl-root .ml-load .bl-bt { margin-top: 2px; }
  #bl-root .bl-tb1 { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 2px 0 10px; }
  #bl-root .bl-tb1 .bl-fil { flex: 0 1 240px; font: inherit; font-size: .85rem; height: 34px; padding: 0 10px; border: 1.5px solid #94a3b8; border-radius: 8px; outline: none; }
  #bl-root .bl-tb1 .bl-fil:focus { border-color: #105436; box-shadow: 0 0 0 3px rgba(16,84,54,.12); }
  #bl-root .bl-fc { border: 1px solid #e2e8f0; background: #fff; border-radius: 999px; padding: 5px 12px; font: inherit; font-size: .8rem; font-weight: 600; color: #334155; cursor: pointer; white-space: nowrap; }
  #bl-root .bl-fc b { margin-left: 4px; color: #64748b; font-weight: 700; }
  #bl-root .bl-fc:hover { border-color: #105436; }
  #bl-root .bl-fc.on { background: #105436; border-color: #105436; color: #fff; } #bl-root .bl-fc.on b { color: #d1fae5; }
  /* 12/12/2026: listas no padrão de tabela do Integra (cc-table: cabeçalho verde fixo, zebra, uma linha por cliente). */
  /* 13/12/2026: tabela padrão do centro de custo (cc-table): sem cor, padding ou fonte próprios; sem rolagem lateral. */
  #bl-root .bl-t1wrap.cc-scroll { max-height: calc(100vh - 250px); overflow-x: hidden; }
  #bl-root table.bl-t1 td .bl-doc { color: #64748b; margin-left: 6px; font-weight: 400; }
  #bl-root table.bl-t1 td.bl-ac { overflow: visible; }
  #bl-root table.bl-t1 .bl-ck { width: 16px; height: 16px; accent-color: #105436; margin: 0; cursor: pointer; vertical-align: middle; }
  #bl-root .bl-ext { border: 1px solid #b7d4c3; background: #fff; border-radius: 7px; width: 28px; height: 22px; padding: 0; font-size: .85rem; line-height: 1; cursor: pointer; }
  #bl-root .bl-ext:hover { background: #e7f6ee; } #bl-root .bl-ext[disabled] { opacity: .6; cursor: wait; }
  #bl-root .bl-lt { color: #334155; } #bl-root .bl-lt i { font-style: normal; color: #94a3b8; }
  /* Barra: filtros à esquerda, ações à direita, todas na mesma altura e sem encavalar. */
  #bl-root .bl-tb1 .bl-fc { height: 34px; display: inline-flex; align-items: center; }
  #bl-root .bl-acoes { display: flex; flex-wrap: wrap; gap: 8px; margin-left: auto; justify-content: flex-end; }
  #bl-root .bl-acoes .bl-bt { height: 34px; padding: 0 12px; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; font-size: .82rem; }
  #bl-root .bl-acoes .bl-bt.blk { background: #111827; border-color: #111827; color: #fff; }
  #bl-root .bl-acoes .bl-bt[disabled] { opacity: .5; cursor: not-allowed; }
  #bl-root .bl-scb { display: block; height: 4px; border-radius: 99px; background: #e2e8f0; margin: 3px auto 0; max-width: 56px; overflow: hidden; } #bl-root .bl-scb i { display: block; height: 100%; border-radius: 99px; }
  #bl-root .bl-nm { font-weight: 700; color: #0f172a; } #bl-root .bl-cd { color: #94a3b8; font-size: .72rem; margin-left: 6px; font-weight: 500; }
  #bl-root .bl-ord { background: none; border: 0; color: inherit; font: inherit; font-weight: 700; cursor: pointer; padding: 0; white-space: nowrap; } #bl-root .bl-ord.on { text-decoration: underline; }
  #bl-root table.bl-t1 .cc-selo-alerta { margin-right: 4px; }
  #bl-root .bl-mais { display: block; margin: 10px auto 0; }
  #bl-root .bl-sub { font-size: .8rem; color: #64748b; margin: 0 0 8px; }`;

  const App = {
    lista: { itens: [] },
    resultados: null,
    atual: null,
    carregando: false,
    busca: "",

    raiz() { return document.getElementById("black-list-root"); },
    naLista(id) { return (this.lista.itens || []).find((x) => String(x.customerId) === String(id)) || null; },
    // 17/12/2026: detalhamento do score em pop-up (o mesmo "Entenda o Score" da ficha do cliente).
    /** 17/12/2026: conteúdo do detalhamento (aba do pop-up e pop-up da tela da Black list). */
    htmlDetalheScore() {
      const d = this._scoreDet; if (!d) return `<div class="bl-vazio">Detalhamento indisponível para este cliente.</div>`;
      const r = d.res;
      const corpo = typeof ScoreCliente.regrasHtml === "function" ? ScoreCliente.regrasHtml(r) : `<div class="bl-comp-cols">${d.comp}</div>`;
      return `<div class="bl-det-faixa" style="background:${r.gradiente || "#105436"}"><b>${r.score}</b><div><strong>Detalhamento do score</strong><span>${esc(d.nome)}${d.nome ? " · " : ""}${esc(r.faixa || "")} · de 0 a 1000</span></div></div>
        <div class="bl-card"><b style="font-size:.9rem;color:#105436">Como chegou em ${r.score}</b><div class="bl-comp-cols bl-pop-comp" style="margin-top:8px">${d.comp}</div></div>
        <div class="bl-card sc-regras">${corpo}</div>`;
    },
    abrirDetalheScore() {
      const d = this._scoreDet; if (!d) return;
      const r = d.res;
      document.getElementById("bl-score-pop")?.remove();
      const corpo = typeof ScoreCliente.regrasHtml === "function" ? ScoreCliente.regrasHtml(r) : `<div class="bl-comp-cols">${d.comp}</div>`;
      const el = document.createElement("div");
      el.id = "bl-score-pop";
      el.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:10070;display:flex;align-items:center;justify-content:center;padding:16px";
      el.innerHTML = `<div style="background:#fff;border-radius:14px;max-width:860px;width:100%;max-height:90vh;display:flex;flex-direction:column;box-shadow:0 20px 50px rgba(0,0,0,.25);overflow:hidden">
          <div style="display:flex;align-items:center;gap:14px;padding:14px 18px;background:${r.gradiente || "#105436"};color:#fff">
            <div style="font-size:2.2rem;font-weight:900;line-height:1">${r.score}</div>
            <div style="flex:1;min-width:0"><div style="font-weight:800">Detalhamento do score</div><div style="font-size:.82rem;opacity:.9">${esc(d.nome)}${d.nome ? " · " : ""}${esc(r.faixa || "")} · de 0 a 1000</div></div>
            <button type="button" class="btn" style="background:#f97316;color:#fff;border:0" onclick="document.getElementById('bl-score-pop').remove()">Fechar</button>
          </div>
          <div style="padding:16px 18px;overflow:auto">
            <div style="margin-bottom:14px"><b style="font-size:.9rem;color:#105436">Como chegou em ${r.score}</b><div class="bl-comp-cols bl-pop-comp" style="margin-top:8px">${d.comp}</div></div>
            <div class="sc-regras">${corpo}</div>
          </div></div>`;
      el.addEventListener("click", (e) => { if (e.target === el) el.remove(); });
      document.body.appendChild(el);
    },

    async carregarLista() {
      try {
        const snap = await DadosNucleo.lerSetting(CHAVE);
        this.lista = Object.assign({ itens: [] }, (snap && snap.exists && snap.exists() && snap.data()) || {});
        if (!Array.isArray(this.lista.itens)) this.lista.itens = [];
      } catch (e) { console.warn("[Black list]", e); }
    },

    async buscar(txt) {
      const t = String(txt || "").trim();
      this.busca = t;
      const d = so(t);
      if (d.length < 11 && t.replace(/\s+/g, "").length < 3) return toast("Digite o CPF/CNPJ completo ou pelo menos 3 letras do nome.", "warning");
      this.resultados = "carregando"; this.render();
      // 11/12/2026: mesma busca do Relacionamento › Buscar Cliente (base de clientes do Sienge no navegador):
      // nome sem acento e em qualquer ordem, CPF/CNPJ, código, telefone ou e-mail. Só se não achar, consulta o banco.
      try {
        const achados = await this.buscarNaBase(t);
        if (achados.length) {
          this.resultados = achados.slice(0, 30);
          if (this.resultados.length === 1) return this.abrir(this.resultados[0]);
          return this.render();
        }
      } catch (e) { console.warn("[Black list] base de clientes", e); }
      try {
        let q = window.sb.from("sienge_customers").select("id, name, cpf, cnpj, is_subjudice");
        if (d.length === 11 || d.length === 14) q = q.or(`cpf.eq.${d},cnpj.eq.${d}`);
        else q = q.ilike("name", "%" + t.replace(/[%_,()]/g, " ").trim().replace(/\s+/g, "%") + "%").order("name").limit(30);
        const r = await q;
        if (r.error) throw r.error;
        this.resultados = r.data || [];
        if (this.resultados.length === 1) return this.abrir(this.resultados[0]);
      } catch (e) { this.resultados = []; toast("Não foi possível buscar: " + (e.message || e), "error"); }
      this.render();
    },

    async buscarNaBase(t) {
      const G = window.GlobalCustomerCache;
      if ((!G || !Array.isArray(G.data) || !G.data.length) && typeof window.startCustomerBackgroundSync === "function") {
        try { await window.startCustomerBackgroundSync(false, true); } catch (e) {}
      }
      const base = (window.GlobalCustomerCache && Array.isArray(window.GlobalCustomerCache.data)) ? window.GlobalCustomerCache.data : [];
      const norm = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const d = so(t), q = norm(t).trim();
      const termos = q.split(/\s+/).filter(Boolean);
      const L = base.filter((c) => {
        if (!c) return false;
        const docC = so(c.cpf) || so(c.cnpj) || so(c.cpfCnpj);
        if (d && d === String(c.id)) return true;
        if (d.length >= 6 && docC && docC.indexOf(d) >= 0) return true;
        if (d.length >= 8 && (c.phones || []).some((p) => so(String(p.areaCode || "") + String(p.number || "")).indexOf(d) >= 0)) return true;
        if (q.indexOf("@") > 0) return norm(c.email).indexOf(q) >= 0;
        if (!termos.length || /^\d+$/.test(q)) return false;
        const n = norm(c.name);
        return termos.every((x) => n.indexOf(x) >= 0);
      }).sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
      return L.map((c) => ({ id: String(c.id), name: c.name, cpf: c.cpf || (so(c.cpfCnpj).length === 11 ? c.cpfCnpj : ""), cnpj: c.cnpj || (so(c.cpfCnpj).length === 14 ? c.cpfCnpj : "") }));
    },

    // 12/12/2026: o que foi consultado fica guardado neste navegador por 12 h (aba, último cliente, últimos
    // consultados e o relatório por cidade), para não sumir quando a página recarrega.
    hist: [],
    salvarEstado() {
      clearTimeout(this._tSalvar);
      this._tSalvar = setTimeout(() => {
        const mini = (c) => c && { id: String(c.id), name: c.name || "", cpf: c.cpf || "", cnpj: c.cnpj || "" };
        const C = this.cid;
        const est = { em: Date.now(), aba: this.aba, cli: this.atual && this.atual.cli ? mini(this.atual.cli) : null, hist: this.hist.slice(0, 8),
          cid: C.cidade && Array.isArray(C.rel) && !C.rodando ? { cidade: C.cidade, rel: C.rel, filtro: C.filtro || "" } : null };
        try { localStorage.setItem(CH_EST, JSON.stringify(est)); }
        catch (e) { try { est.cid = null; localStorage.setItem(CH_EST, JSON.stringify(est)); } catch (e2) {} }
      }, 400);
    },
    restaurarEstado() {
      if (this._restaurado) return null; this._restaurado = true;
      let e = null; try { e = JSON.parse(localStorage.getItem(CH_EST) || "null"); } catch (x) {}
      if (!e || !(Date.now() - e.em < 12 * 3600 * 1000)) return null;
      if (Array.isArray(e.hist)) this.hist = e.hist;
      if (e.aba) this.aba = e.aba;
      if (e.cid && e.cid.cidade && Array.isArray(e.cid.rel) && !this.cid.rel) { Object.assign(this.cid, { cidade: e.cid.cidade, rel: e.cid.rel, filtro: e.cid.filtro || "" }); this.cid.cache[e.cid.cidade] = e.cid.rel; }
      return e.cli && e.cli.id && !this.atual ? e.cli : null;
    },
    async abrir(cli) {
      { const m = { id: String(cli.id), name: cli.name || "", cpf: cli.cpf || "", cnpj: cli.cnpj || "" }; this.hist = [m].concat(this.hist.filter((x) => x.id !== m.id)).slice(0, 8); }
      this.aba = "cliente"; this.busca = cli.name || this.busca; this.resultados = null;
      this.atual = { cli, carregando: true };
      this.render();
      const id = String(cli.id);
      const A = await this.diagnosticar(cli);
      if (this.atual && String(this.atual.cli.id) === id) this.atual = A;
      this.render();
    },

    /* Monta o diagnóstico do cliente (Sienge, estoque, jurídico, IPCA e score). Usado pela tela da Black list e pelo
       pop-up do Painel SDR (15/12/2026). Devolve { cli, contratos, jur, res, ver, estoque, semSienge } ou { cli, erro }. */
    async diagnosticar(cli) {
      const id = String(cli.id);
      const S = typeof SiengeApiService !== "undefined" ? SiengeApiService : null;
      // Barra por etapa: anda sozinha até a resposta do Sienge, depois jurídico, IPCA e score.
      let pct = 12; const passo = (t, p) => { pct = Math.max(pct, p); progresso("bl-dload", t, pct); };
      const tick = setInterval(() => { if (pct < 28) passo("", pct + 2); }, 400);
      // 15/12/2026: endereço e contatos do cliente (para o SDR ligar ou visitar sem abrir a ficha).
      const pContato = window.sb ? Promise.resolve(window.sb.from("sienge_customers").select("phones, email, addresses").eq("id", id).maybeSingle()).then((r) => (r && r.data) || null).catch(() => null) : Promise.resolve(null);
      try {
        if (!this._listaLida && !(this.lista.itens || []).length) { this._listaLida = true; await this.carregarLista(); }
        const [bills, fin] = await Promise.all([
          S ? S.getReceivableBills(id).catch(() => ({ results: [] })) : { results: [] },
          S ? S.getCustomerFinancialStatements(id).catch(() => ({ results: [] })) : { results: [] }
        ]);
        // 24/12/2026: o Sienge não respondeu: não monta o score com contratos vazios (daria "sem histórico" ou "pode vender").
        if ((bills && bills.falhou) || (fin && fin.falhou)) { const x = new Error("O Sienge não respondeu a tempo. Tente de novo."); x.sienge = true; throw x; }
        const rbs = Array.isArray(bills) ? bills : (bills && bills.results) || [];
        const deb = ((fin && fin.results) || []).flatMap((x) => x.billsReceivable || []);
        clearInterval(tick); passo("Lendo o estoque e o jurídico…", 40);
        const contratos = ScoreCliente.contratosDoSienge(deb, rbs);
        // 11/12/2026: contratos vêm dos títulos do Sienge do próprio cliente (como no Buscar Cliente). O estoque só completa
        // empreendimento, lote e valores pelo título: a linha atual do estoque pode ser de outro comprador (lote revendido).
        const titulos = [...new Set(contratos.map((c) => c.titulo).concat(rbs.map((r) => String(r.receivableBillId || ""))).filter(Boolean))];
        let est = { data: [] };
        if (titulos.length) {
          try { est = await window.sb.from("estoque_comercial").select("receivable_bill_id, customer_id, enterprise_name, name, contract_value, received_amount, kpi_vencidas, quitacao_date, distrato_data").in("receivable_bill_id", titulos.map(Number).filter(Number.isFinite)).limit(200); } catch (e) { est = { data: [] }; }
        }
        contratos.forEach((c) => { const r = rbs.find((x) => String(x.receivableBillId) === c.titulo); c.rb = r || null; });
        passo("Consultando o jurídico…", 60);
        const jur = await ScoreCliente.juridicoDoCliente(id, { contratos });
        passo("Corrigindo pelo IPCA e calculando o score…", 80);
        if (ScoreCliente.carregarIpca) await ScoreCliente.carregarIpca();
        if (ScoreCliente.marcarFinanciamento) await ScoreCliente.marcarFinanciamento(contratos, id);
        const res = ScoreCliente.calcular(contratos, null, { juridico: jur.status });
        const ver = ScoreCliente.vereditoVenda(res, { juridico: jur.status, juridicoData: jur.ultimaData, processosContra: jur.processosContra, blackList: this.naLista(id), contratos });
        passo("Pronto", 100);
        guardarScore(id, cli.name, res.semHistorico ? null : res.score, ver.nivel);
        return { cli, contratos, jur, res, ver, estoque: (est && est.data) || [], semSienge: !S || (!rbs.length && !deb.length), contato: await pContato };
      } catch (e) {
        clearInterval(tick);
        console.warn("[Black list] diagnóstico", e);
        return { cli, erro: e.message || String(e), tentarDeNovo: !!e.sienge };
      }
    },

    /* 15/12/2026: diagnóstico completo num pop-up, sem sair da tela (Painel SDR). */
    async abrirPopup(cli) {
      if (!cli || cli.id == null) return;
      if (!document.getElementById("bl-css")) { const st = document.createElement("style"); st.id = "bl-css"; st.textContent = CSS; document.head.appendChild(st); }
      let ov = document.getElementById("bl-pop");
      if (!ov) { ov = document.createElement("div"); ov.id = "bl-pop"; ov.className = "bl-pop-ov"; document.body.appendChild(ov); }
      const id = String(cli.id);
      this._popId = id;
      this._popAba = "diag";
      // 17/12/2026: abas Diagnóstico | Detalhamento do score no mesmo pop-up (antes o detalhamento abria atrás dele).
      const pintar = (A) => {
        const temScore = !A.carregando && !A.erro && this._scoreDet;
        const aba = temScore ? this._popAba : "diag";
        this._semHoje = true;
        const corpo = aba === "score" ? this.htmlDetalheScore() : this.htmlDiagnostico(A, { popup: true });
        this._semHoje = false;
        ov.innerHTML = `<div class="bl-pop" role="dialog" aria-modal="true" aria-label="Diagnóstico do cliente">
          <div class="bl-pop-cab"><div class="bl-pop-tit"><strong>Diagnóstico completo</strong>${temScore ? `<div class="bl-pop-abas"><button type="button" class="${aba === "diag" ? "on" : ""}" data-blaba="diag">Diagnóstico</button><button type="button" class="${aba === "score" ? "on" : ""}" data-blaba="score">Detalhamento do score</button></div>` : ""}</div><button type="button" class="btn btn-fechar" data-blpopfechar>Fechar</button></div>
          <div class="bl-pop-corpo" id="bl-root">${corpo}</div></div>`;
        ov.querySelectorAll("[data-blaba]").forEach((b) => { b.onclick = (e) => { e.preventDefault(); this._popAba = b.getAttribute("data-blaba"); pintar(A); }; });
        ov.querySelectorAll("[data-blpopfechar]").forEach((b) => { b.onclick = () => this.fecharPopup(); });
        ov.querySelectorAll("[data-bltentar]").forEach((b) => { b.onclick = (e) => { e.preventDefault(); this.abrirPopup(cli); }; });
        ov.querySelectorAll("[data-blficha]").forEach((b) => { b.onclick = (e) => { e.preventDefault(); this.fecharPopup(); window.viewCustomerCard(b.getAttribute("data-blficha")); }; });
        ov.querySelectorAll("[data-blfila]").forEach((b) => { b.onclick = (e) => { e.preventDefault(); this.fecharPopup(); window.SdrFilaApp.incluirCliente({ id: cli.id, name: cli.name, cpf: cli.cpf, cnpj: cli.cnpj }); }; });
      };
      ov.onclick = (e) => { if (e.target === ov) this.fecharPopup(); };
      if (!this._popEsc) { this._popEsc = (e) => { if (e.key === "Escape" && document.getElementById("bl-pop")) this.fecharPopup(); }; document.addEventListener("keydown", this._popEsc); }
      pintar({ cli, carregando: true });
      const A = await this.diagnosticar(cli);
      if (this._popId === id && document.getElementById("bl-pop")) pintar(A);
    },
    fecharPopup() { const ov = document.getElementById("bl-pop"); if (ov) ov.remove(); this._popId = null; },

    /* 11/12/2026: relatório por cidade de residência (sienge_customers.addresses[0].city). Só entram clientes que têm
       algum lote no estoque; cada um passa pelo mesmo diagnóstico (Sienge: score e veredito), 3 consultas por vez. */
    cid: { cidades: null, cidade: "", rel: null, filtro: "", rodando: false, cancelar: false, feitos: 0, total: 0, cache: {} },
    // 12/12/2026: "CERQUEIRA CESAR" → "Cerqueira Cesar" (lista de cidades mais legível).
    nomeCidade(c) { return String(c || "").toLowerCase().split(" ").map((w, i) => (i && /^(de|do|da|dos|das|e|d')$/.test(w)) ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(" "); },
    // Lista própria no lugar do datalist do navegador: busca sem acento, mais clientes primeiro, nome e quantidade na mesma linha.
    // 12/12/2026: busca ao digitar (como o Relacionamento › Buscar cliente): a lista abre embaixo do campo e o clique
    // (ou Enter) já abre o diagnóstico.
    ligarBusca(r) {
      const inp = r.querySelector("#bl-txt"), box = r.querySelector("#bl-slista");
      if (!inp || !box) return;
      let sel = -1, vis = [], timer = null, seq = 0;
      const pintar = () => {
        box.innerHTML = vis.length ? vis.map((c, i) => `<button type="button" class="bl-sl-it${i === sel ? " on" : ""}" data-i="${i}"><span>${esc(c.id)} - ${esc(c.name)}${doc(c) ? " - " + esc(doc(c)) : ""}</span>${this.naLista(c.id) ? `<span class="bl-tag" style="background:#111827">Black list</span>` : ""}</button>`).join("") : `<div class="bl-cl-vazio">Nenhum cliente com esse nome na lista. Tecle Enter para buscar no banco.</div>`;
        box.hidden = false;
        box.querySelectorAll(".bl-sl-it").forEach((b) => { b.onmousedown = (e) => { e.preventDefault(); escolher(vis[Number(b.dataset.i)]); }; });
        const on = box.querySelector(".bl-sl-it.on"); if (on) on.scrollIntoView({ block: "nearest" });
      };
      const escolher = (c) => { if (!c) return; box.hidden = true; inp.value = c.name; this.busca = c.name; this.resultados = null; this.abrir(c); };
      const procurar = async () => {
        const t = inp.value.trim(), d = so(t);
        if (t.replace(/\s+/g, "").length < 3 && d.length < 6) { box.hidden = true; vis = []; return; }
        const meu = ++seq;
        const G = window.GlobalCustomerCache;
        if (!G || !Array.isArray(G.data) || !G.data.length) { box.innerHTML = `<div class="bl-cl-vazio">Carregando clientes…</div>`; box.hidden = false; }
        let L = [];
        try { L = await this.buscarNaBase(t); } catch (e) { L = []; }
        if (meu !== seq || document.activeElement !== inp) return;
        vis = L.slice(0, 12); sel = vis.length ? 0 : -1; pintar();
      };
      inp.oninput = () => { clearTimeout(timer); timer = setTimeout(procurar, 250); };
      inp.onfocus = () => { if (vis.length) pintar(); };
      inp.onblur = () => setTimeout(() => { box.hidden = true; }, 150);
      inp.onkeydown = (e) => {
        if (box.hidden || !vis.length) return;
        if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(vis.length - 1, sel + 1); pintar(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); pintar(); }
        else if (e.key === "Enter" && sel >= 0 && vis[sel]) { e.preventDefault(); escolher(vis[sel]); }
        else if (e.key === "Escape") box.hidden = true;
      };
    },
    // 12/12/2026: filtro de cidade no padrão do filtro de empresa (botão + painel com busca), cada cidade com o nº de clientes.
    ligarCidades(r) {
      const wrap = r.querySelector("#bl-cidf"), btn = r.querySelector("#bl-cidbtn"), inp = r.querySelector("#bl-cidade"), box = r.querySelector("#bl-clista");
      if (wrap && btn && inp && box) {
        const lista = Array.isArray(this.cid.cidades) ? this.cid.cidades : [];
        let sel = -1, vis = [];
        const pintar = () => {
          const q = this.normCidade(inp.value);
          vis = lista.filter((x) => !q || x.c.includes(q)).sort((a, b) => (q ? (b.c.startsWith(q) - a.c.startsWith(q)) : 0) || b.n - a.n || a.c.localeCompare(b.c));
          sel = Math.min(sel, vis.length - 1);
          box.innerHTML = vis.length ? vis.map((x, i) => `<div class="ml-emp-filter-item bl-cid-it${i === sel ? " on" : ""}${this.cid.cidade === x.c ? " atual" : ""}" data-i="${i}"><span>${esc(this.nomeCidade(x.c))}</span><b>${x.n.toLocaleString("pt-BR")} ${x.n === 1 ? "cliente" : "clientes"}</b></div>`).join("") : `<div class="bl-cl-vazio">Nenhuma cidade com esse nome.</div>`;
          box.querySelectorAll(".bl-cid-it").forEach((b) => { b.onmousedown = (e) => { e.preventDefault(); escolher(vis[Number(b.dataset.i)]); }; });
          const on = box.querySelector(".bl-cid-it.on"); if (on) on.scrollIntoView({ block: "nearest" });
        };
        const fora = (e) => { if (!wrap.contains(e.target)) fechar(); };
        const fechar = () => { wrap.classList.remove("is-open"); document.removeEventListener("mousedown", fora); };
        const abrir = () => { wrap.classList.add("is-open"); inp.value = ""; sel = -1; pintar(); inp.focus(); document.addEventListener("mousedown", fora); };
        const escolher = (x) => { if (!x) return; fechar(); this.gerarCidade(x.c); };
        btn.onclick = () => (wrap.classList.contains("is-open") ? fechar() : abrir());
        inp.oninput = () => { sel = -1; pintar(); };
        inp.onkeydown = (e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(vis.length - 1, sel + 1); pintar(); }
          else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); pintar(); }
          else if (e.key === "Enter") { e.preventDefault(); escolher(vis[sel >= 0 ? sel : 0]); }
          else if (e.key === "Escape") fechar();
        };
        this._abrirCidades = abrir;
      }
      r.querySelectorAll("[data-blcid]").forEach((b) => { b.onclick = () => this.gerarCidade(b.getAttribute("data-blcid")); });
    },
    normCidade(x) { return String(x || "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim(); },
    // 13/12/2026: lê em paralelo (6 páginas por vez) e guarda no navegador por 12 h; com o guardado, abre na hora.
    async carregarCidades(forcar) {
      if (this.cid.cidades && !forcar) return;
      const CH = "bl_cidades_v1";
      if (!forcar) { try { const g = JSON.parse(localStorage.getItem(CH) || "null"); if (g && Array.isArray(g.l) && g.l.length) { this.cid.cidades = g.l; this.render(); if (Date.now() - g.em < 12 * 36e5) return; } } catch (e) {} }
      const tinha = Array.isArray(this.cid.cidades);
      if (!tinha) { this.cid.cidades = "carregando"; this.render(); }
      try {
        const cont = {};
        const h = await window.sb.from("sienge_customers").select("id", { count: "exact", head: true });
        const total = Math.min(60000, (h && h.count) || 60000), pags = [];
        for (let de = 0; de < total; de += 1000) pags.push(de);
        let feitas = 0;
        const ler = async (de) => {
          const r = await window.sb.from("sienge_customers").select("cidade:addresses->0->>city").order("id").range(de, de + 999);
          if (r.error) throw r.error;
          (r.data || []).forEach((x) => { const c = this.normCidade(x.cidade); if (c) cont[c] = (cont[c] || 0) + 1; });
          feitas++; if (!tinha) progresso("bl-cload", "Lendo as cidades dos clientes…", Math.min(95, 10 + 85 * feitas / pags.length));
        };
        for (let i = 0; i < pags.length; i += 6) await Promise.all(pags.slice(i, i + 6).map(ler));
        this.cid.cidades = Object.keys(cont).sort().map((c) => ({ c, n: cont[c] }));
        try { localStorage.setItem(CH, JSON.stringify({ em: Date.now(), l: this.cid.cidades })); } catch (e) {}
      } catch (e) { if (!tinha) this.cid.cidades = null; toast("Não consegui ler as cidades: " + (e.message || e), "error"); }
      this.render();
    },
    async diagnosticoRapido(id) {
      const S = typeof SiengeApiService !== "undefined" ? SiengeApiService : null;
      if (!S) throw new Error("Sienge indisponível");
      const [bills, fin] = await Promise.all([S.getReceivableBills(id), S.getCustomerFinancialStatements(id)]);
      // 24/12/2026: sem resposta do Sienge o cliente fica sem nota (não entra no cache) e é lido de novo na próxima carga.
      if ((bills && bills.falhou) || (fin && fin.falhou)) throw new Error("O Sienge não respondeu a tempo. Tente de novo.");
      const rbs = Array.isArray(bills) ? bills : (bills && bills.results) || [];
      const deb = ((fin && fin.results) || []).flatMap((x) => x.billsReceivable || []);
      const contratos = ScoreCliente.contratosDoSienge(deb, rbs);
      const jur = await ScoreCliente.juridicoDoCliente(id, { contratos });
      if (ScoreCliente.carregarIpca) await ScoreCliente.carregarIpca();
      if (ScoreCliente.marcarFinanciamento) await ScoreCliente.marcarFinanciamento(contratos, id);
      const res = ScoreCliente.calcular(contratos, null, { juridico: jur.status });
      const ver = ScoreCliente.vereditoVenda(res, { juridico: jur.status, juridicoData: jur.ultimaData, processosContra: jur.processosContra, blackList: this.naLista(id), contratos });
      const n = res.contagem;
      return { score: res.semHistorico ? null : res.score, faixa: res.faixa, nivel: ver.nivel, veredito: ver.titulo, motivos: ver.motivos.concat(ver.obs || []), principais: ver.motivos || [], obs: ver.obs || [], pendencias: ver.pendencias || [],
        quitados: n.quitado, emDia: n.adimplente, atraso: n.inadimplente, distratos: (n.distrato || 0) + (n.distratoEmDia || 0),
        vencidas: contratos.reduce((t, x) => t + ((x.situacao === "inadimplente" || x.situacao === "acessorio") ? x.vencidasHoje : 0), 0),
        juridico: jur.status, blackList: !!this.naLista(id),
        tit: contratos.filter((x) => x.situacao !== "acessorio" && x.titulo).map((x) => ({ t: String(x.titulo), u: x.unidade || "", s: x.situacao })) };
    },
    // 12/12/2026: extrato do Sienge de todos os lotes do cliente num PDF só (mesmo caminho do Relacionamento: proxy + pdf-lib).
    carregarPdfLib() {
      if (window.PDFLib) return Promise.resolve(window.PDFLib);
      if (this._pdfLib) return this._pdfLib;
      this._pdfLib = new Promise((ok, falha) => {
        const sc = document.createElement("script");
        sc.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js";
        sc.onload = () => (window.PDFLib ? ok(window.PDFLib) : falha(new Error("pdf-lib indisponível")));
        sc.onerror = () => { this._pdfLib = null; falha(new Error("Não consegui carregar o juntador de PDF.")); };
        document.head.appendChild(sc);
      });
      return this._pdfLib;
    },
    async extratoBytes(id, titulo) {
      const res = await SiengeApiService.getCustomerFinancialStatementsPdf(id, titulo);
      const r0 = res && res.results && res.results[0];
      const url = r0 && (r0.urlReport || r0.value);
      if (!url) throw new Error("o Sienge não devolveu o extrato do título " + titulo);
      const resp = await fetch(`/api/proxy-download?url=${encodeURIComponent(url)}&filename=extrato.pdf`);
      if (!resp.ok) throw new Error("falha ao baixar o extrato do título " + titulo + " (" + resp.status + ")");
      return resp.arrayBuffer();
    },
    async baixarExtratos(id, tits, btn) {
      if (typeof SiengeApiService === "undefined" || typeof SiengeApiService.getCustomerFinancialStatementsPdf !== "function") return toast("Extrato indisponível nesta tela.", "error");
      const txt = btn ? btn.textContent : "";
      if (btn) { btn.disabled = true; btn.textContent = "⏳"; }
      try {
        let L = (tits || []).filter((x) => x && x.t);
        const ativos = L.filter((x) => x.s !== "distratado"); if (ativos.length) L = ativos;
        if (!L.length) {
          const b = await SiengeApiService.getReceivableBills(id).catch(() => null);
          const rbs = Array.isArray(b) ? b : (b && b.results) || [];
          L = rbs.map((r) => ({ t: String(r.receivableBillId || r.id || ""), u: r.unityName || "" })).filter((x) => x.t);
        }
        const vistos = new Set(); L = L.filter((x) => !vistos.has(x.t) && vistos.add(x.t));
        if (!L.length) return toast("Este cliente não tem título de lote para tirar o extrato.", "warning");
        const partes = []; const erros = [];
        for (const x of L) { try { partes.push(await this.extratoBytes(id, x.t)); } catch (e) { erros.push(e.message || String(e)); } }
        if (!partes.length) throw new Error(erros[0] || "nenhum extrato");
        let bytes = partes[0];
        if (partes.length > 1) {
          const { PDFDocument } = await this.carregarPdfLib();
          const out = await PDFDocument.create();
          for (const b of partes) { const d = await PDFDocument.load(b, { ignoreEncryption: true }); (await out.copyPages(d, d.getPageIndices())).forEach((pg) => out.addPage(pg)); }
          bytes = await out.save();
        }
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
        a.download = "Extrato-" + id + ".pdf";
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        toast(partes.length > 1 ? `Extrato de ${partes.length} lotes num PDF só.` : "Extrato baixado.");
        if (erros.length) toast("Sem extrato: " + erros.join("; "), "warning");
      } catch (e) { toast("Não consegui gerar o extrato: " + (e.message || e), "error"); }
      finally { if (btn) { btn.disabled = false; btn.textContent = txt; } }
    },
    // 12/12/2026: marcar clientes do relatório por cidade e gravar todos na black list de uma vez.
    async gravarSelecionados() {
      const C = this.cid; if (!podeEditar()) return;
      const sel = (C.rel || []).filter((x) => C.sel && C.sel.has(x.id) && !this.naLista(x.id));
      if (!sel.length) return toast("Marque os clientes que ainda não estão na black list.", "warning");
      const motivo = (prompt(`Motivo para incluir ${sel.length} cliente(s) na black list:`, "Venda não recomendada · relatório de " + this.nomeCidade(C.cidade)) || "").trim();
      if (motivo.length < 5) return toast("Escreva o motivo (pelo menos 5 letras).", "warning");
      try {
        await this.carregarLista();
        const ids = new Set(sel.map((x) => String(x.id))), em = new Date().toISOString(), por = usuario();
        await this.gravar((this.lista.itens || []).filter((x) => !ids.has(String(x.customerId))).concat(sel.map((x) => ({ customerId: String(x.id), nome: x.name, doc: so(x.cpf) || so(x.cnpj), motivo: motivo.slice(0, 300), por, em }))));
        sel.forEach((x) => { x.blackList = true; });
        C.sel = new Set(); this.nr.em = 0;
        toast(`${sel.length} cliente(s) gravado(s) na black list.`);
      } catch (e) { toast("Não foi possível salvar: " + (e.message || e), "error"); }
      this.render();
    },
    /* 13/12/2026: cidade grande mais leve.
       1) só os clientes da cidade vêm do banco (filtro no endereço), sem baixar a base inteira;
       2) prévio na hora pelo estoque: black list, sub judice ou parcela vencida hoje já dão "Não vender" sem o Sienge;
       3) o Sienge confere o resto, primeiro quem tem contrato em dia (5 por vez);
       4) o resultado fica salvo por 7 dias (settings/black_list_cidade_*, sem nome nem CPF): reabrir é imediato. */
    chaveCidade(c) { return "black_list_cidade_" + String(c || "").replace(/[^A-Z0-9]+/g, "_").toLowerCase(); },
    async lerCacheCidade(cidade) {
      try { const snap = await DadosNucleo.lerSetting(this.chaveCidade(cidade)); const d = snap && snap.exists && snap.exists() && snap.data(); return (d && d.itens) || {}; } catch (e) { return {}; }
    },
    async salvarCacheCidade(cidade, itens) {
      try { await DadosNucleo.gravarSetting(this.chaveCidade(cidade), { cidade, em: new Date().toISOString(), por: usuario(), itens }); } catch (e) { console.warn("[Black list] cache da cidade", e); }
    },
    paraCache(d) {
      return { t: Date.now(), sc: d.score ?? null, fx: d.faixa || "", nv: d.nivel, vd: d.veredito || "", pr: (d.principais || []).slice(0, 4), ob: (d.obs || []).slice(0, 3), pe: (d.pendencias || []).slice(0, 3),
        q: d.quitados || 0, ed: d.emDia || 0, at: d.atraso || 0, di: d.distratos || 0, vc: d.vencidas || 0, jz: d.juridico || "", tit: (d.tit || []).slice(0, 6) };
    },
    deCache(s) {
      return { score: s.sc, faixa: s.fx, nivel: s.nv, veredito: s.vd, principais: s.pr || [], obs: s.ob || [], pendencias: s.pe || [], motivos: (s.pr || []).concat(s.ob || []),
        quitados: s.q, emDia: s.ed, atraso: s.at, distratos: s.di, vencidas: s.vc, juridico: s.jz, tit: s.tit || [], salvoEm: s.t };
    },
    async gerarCidade(cidade, forcar) {
      const C = this.cid;
      if (!cidade || C.rodando) return;
      C.cidade = cidade; C.filtro = ""; C.q = ""; C.lim = 300; C.sel = new Set();
      if (!forcar && C.cache[cidade]) { C.rel = C.cache[cidade]; return this.render(); }
      C.rodando = true; C.cancelar = false; C.feitos = 0; C.total = 0; C.rel = []; C.salvos = 0; this.render();
      this.nr.em = 0; // a lista "Não recomendada" relê os scores guardados
      try {
        // 1) Clientes da cidade, filtrados no banco (vogais e C viram curinga por causa dos acentos; confere sem acento aqui).
        const pad = "%" + cidade.replace(/[AEIOUC]/g, "_") + "%";
        const clientes = [];
        for (let de = 0; de < 60000; de += 1000) {
          const r = await window.sb.from("sienge_customers").select("id, name, cpf, cnpj, is_subjudice, cidade:addresses->0->>city").ilike("addresses->0->>city", pad).order("id").range(de, de + 999);
          if (r.error) throw r.error;
          (r.data || []).forEach((x) => { if (this.normCidade(x.cidade) === cidade) clientes.push(x); });
          if (!r.data || r.data.length < 1000) break;
        }
        // 2) Lotes de cada cliente no estoque (só quem comprou alguma vez entra).
        const E = {};
        const ids = clientes.map((x) => String(x.id));
        for (let i = 0; i < ids.length; i += 300) {
          const r = await window.sb.from("estoque_comercial").select("customer_id, kpi_vencidas, rel_fin, quitado").in("customer_id", ids.slice(i, i + 300)).limit(5000);
          if (r.error) throw r.error;
          (r.data || []).forEach((l) => {
            const k = E[String(l.customer_id)] || (E[String(l.customer_id)] = { q: 0, a: 0, v: 0, d: 0, venc: 0 });
            const rf = String(l.rel_fin || "");
            if (/distrat/i.test(rf)) k.d++;
            else if (l.quitado === true || /quitado/i.test(rf)) k.q++;
            else if (Number(l.kpi_vencidas) > 0) { k.v++; k.venc += Number(l.kpi_vencidas) || 0; }
            else k.a++;
          });
        }
        const salvo = forcar ? {} : await this.lerCacheCidade(cidade);
        const lim = Date.now() - 7 * 864e5;
        const fila = [];
        clientes.filter((x) => E[String(x.id)]).sort((a, b) => String(a.name).localeCompare(String(b.name))).forEach((x) => {
          const id = String(x.id), e = E[id], bl = this.naLista(id);
          const base = { id, name: x.name, cpf: x.cpf, cnpj: x.cnpj, blackList: !!bl, quitados: e.q, emDia: e.a, atraso: e.v, distratos: e.d, valorVencido: e.venc };
          if (bl || x.is_subjudice || e.v) {
            const mot = bl ? "está na black list do Comercial" + (bl.motivo ? ": " + bl.motivo : "") : x.is_subjudice ? "está no sub judice (cobrança judicial) hoje" : e.v + " contrato(s) com parcela em atraso hoje";
            C.rel.push(Object.assign(base, { nivel: "nao", veredito: "Não vender", principais: [mot], obs: [], pendencias: [], juridico: x.is_subjudice ? "sub_judice" : "", previo: true, valorVencido: e.venc }));
            return;
          }
          const s = salvo[id];
          if (s && s.t >= lim && s.nv && s.nv !== "?") { C.rel.push(Object.assign(base, this.deCache(s))); C.salvos++; return; }
          const row = Object.assign(base, { nivel: "?", veredito: "", principais: [], obs: [], pendencias: [] });
          C.rel.push(row);
          fila.push({ row, pri: e.a ? 0 : 1 });
        });
        fila.sort((a, b) => a.pri - b.pri);
        C.total = fila.length; this.render();
        // 3) Sienge só para quem ainda não tem resposta, 5 por vez; salva a cada 100.
        const novos = Object.assign({}, salvo);
        let i = 0, desdeSalvo = 0;
        const trab = async () => {
          while (i < fila.length && !C.cancelar) {
            const { row } = fila[i++];
            try {
              const d = await this.diagnosticoRapido(row.id);
              guardarScore(row.id, row.name, d.score, d.nivel);
              Object.assign(row, d, { blackList: row.blackList, valorVencido: row.valorVencido });
              if (d.nivel && d.nivel !== "?") { novos[row.id] = this.paraCache(d); desdeSalvo++; }
            } catch (e) { row.motivos = [String(e.message || e)]; }
            C.feitos++;
            if (desdeSalvo >= 100) { desdeSalvo = 0; this.salvarCacheCidade(cidade, Object.assign({}, novos)); }
            if (C.feitos % 10 === 0 || C.feitos === fila.length) this.renderSemFoco();
            else progresso("bl-rload", this.txtCidade(), C.feitos / Math.max(1, C.total) * 100);
          }
        };
        await Promise.all([trab(), trab(), trab(), trab(), trab()]);
        if (fila.length) await this.salvarCacheCidade(cidade, novos);
        if (!C.cancelar) C.cache[cidade] = C.rel;
      } catch (e) { toast("Não consegui gerar o relatório: " + (e.message || e), "error"); }
      C.rodando = false;
      this.render();
    },
    txtCidade() {
      const C = this.cid, nm = this.nomeCidade(C.cidade);
      if (!C.rel || (!C.rel.length && !C.total)) return "Procurando os clientes que moram em " + nm + "…";
      return `Prévio pronto (${C.rel.length} clientes${C.salvos ? ", " + C.salvos + " já conferidos nos últimos 7 dias" : ""}) · conferindo no Sienge: ${C.feitos} de ${C.total}`;
    },
    // Repinta sem tirar o foco de quem está digitando no filtro.
    renderSemFoco() {
      const a = document.activeElement;
      if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return progresso("bl-rload", this.txtCidade(), this.cid.feitos / Math.max(1, this.cid.total) * 100);
      this.render();
    },
    // 12/12/2026: exportação para análise, com cara de relatório (xlsx-js-style): faixa de título, resumo, cabeçalho
    // verde fixo com filtro, linhas zebradas, valores em R$, motivos coloridos e linha de total.
    planilha(linhas, aba, arquivo, titulo, opts) {
      const corFonte = (opts && opts.corFonte) || {};
      if (!linhas.length) return toast("Nada para exportar.", "warning");
      if (typeof XLSX === "undefined") return toast("Planilha indisponível nesta tela.", "error");
      const cab = Object.keys(linhas[0]), n = linhas.length, nc = cab.length;
      const ehMoeda = (k) => /^valor/i.test(k);
      const ehNum = (k) => linhas.some((l) => typeof l[k] === "number");
      const total = (k) => linhas.reduce((t, l) => t + (Number(l[k]) || 0), 0);
      const brl = (v) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
      const agora = new Date().toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
      const moedas = cab.filter(ehMoeda);
      const resumo = [n + (n === 1 ? " cliente" : " clientes")].concat(moedas.map((k) => k.toLowerCase() + " " + brl(total(k)))).join(" · ") + " · gerado em " + agora;
      const aoa = [[titulo || aba], [resumo], []].concat([cab], linhas.map((l) => cab.map((k) => (l[k] == null ? "" : l[k]))));
      const somaCols = cab.filter((k) => ehNum(k) && k !== "Código" && !/^score/i.test(k));
      aoa.push(cab.map((k, c) => (c === 0 ? "Total" : somaCols.includes(k) ? Math.round(total(k) * 100) / 100 : "")));
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      const H = 3, VERDE = "1B8253", ESC = "105436";
      const borda = { top: { style: "thin", color: { rgb: "E2E8F0" } }, bottom: { style: "thin", color: { rgb: "E2E8F0" } }, left: { style: "thin", color: { rgb: "E2E8F0" } }, right: { style: "thin", color: { rgb: "E2E8F0" } } };
      const COR_MOT = { "sub judice": ["FEF3C7", "92400E"], "atraso": ["FEE2E2", "991B1B"], "black list": ["1F2937", "FFFFFF"], "score": ["EDE9FE", "5B21B6"], "não vender": ["FEE2E2", "991B1B"], "cautela": ["FEF3C7", "92400E"], "pode vender": ["DCFCE7", "166534"] };
      const corDe = (v) => { const t = String(v || "").toLowerCase(); const k = Object.keys(COR_MOT).find((x) => t.indexOf(x) === 0) || Object.keys(COR_MOT).find((x) => t.indexOf(x) >= 0); return k ? COR_MOT[k] : null; };
      const set = (r, c, st) => { const a = XLSX.utils.encode_cell({ r, c }); if (!ws[a]) ws[a] = { t: "s", v: "" }; ws[a].s = st; return ws[a]; };
      for (let c = 0; c < nc; c++) {
        set(0, c, { fill: { fgColor: { rgb: ESC } }, font: { bold: true, sz: 15, color: { rgb: "FFFFFF" } }, alignment: { vertical: "center" } });
        set(1, c, { fill: { fgColor: { rgb: "E8F5EE" } }, font: { italic: true, sz: 10, color: { rgb: "334155" } }, alignment: { vertical: "center" } });
        set(H, c, { fill: { fgColor: { rgb: VERDE } }, font: { bold: true, color: { rgb: "FFFFFF" } }, alignment: { vertical: "center", horizontal: ehNum(cab[c]) ? "center" : "left", wrapText: true }, border: borda });
      }
      for (let r = 0; r < n; r++) {
        const zebra = r % 2 ? "F7FAF8" : "FFFFFF";
        cab.forEach((k, c) => {
          const cel = set(H + 1 + r, c, { fill: { fgColor: { rgb: zebra } }, border: borda, alignment: { vertical: "center", horizontal: ehNum(k) && !ehMoeda(k) ? "center" : undefined }, font: { sz: 10, color: { rgb: "1C2E24" }, bold: c === 0 } });
          if (ehMoeda(k) && typeof cel.v === "number") { cel.z = '"R$" #,##0.00'; cel.s.font = { sz: 10, bold: true, color: { rgb: cel.v > 0 ? "B91C1C" : "1C2E24" } }; }
          if (corFonte[k]) { const rgb = corFonte[k](linhas[r]); if (rgb) cel.s.font = { sz: 11, bold: true, color: { rgb } }; }
          if (/^(motivos|veredito|motivo principal)$/i.test(k)) { const cor = corDe(cel.v); if (cor) { cel.s.fill = { fgColor: { rgb: cor[0] } }; cel.s.font = { sz: 10, bold: true, color: { rgb: cor[1] } }; } }
        });
      }
      cab.forEach((k, c) => {
        const cel = set(H + 1 + n, c, { fill: { fgColor: { rgb: "D1FAE5" } }, font: { bold: true, color: { rgb: ESC } }, border: { top: { style: "medium", color: { rgb: VERDE } } }, alignment: { horizontal: ehNum(k) && !ehMoeda(k) ? "center" : undefined } });
        if (ehMoeda(k) && typeof cel.v === "number") cel.z = '"R$" #,##0.00';
      });
      ws["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: nc - 1 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: nc - 1 } }];
      ws["!rows"] = [{ hpt: 30 }, { hpt: 20 }, { hpt: 6 }, { hpt: 30 }];
      ws["!cols"] = cab.map((k) => ({ wch: Math.min(55, Math.max(k.length + 4, ...linhas.slice(0, 300).map((l) => String(l[k] == null ? "" : l[k]).length + 2), ehMoeda(k) ? 16 : 0)) }));
      ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: H, c: 0 }, e: { r: H + n, c: nc - 1 } }) };
      ws["!freeze"] = { xSplit: 1, ySplit: H + 1 }; ws["!views"] = [{ state: "frozen", xSplit: 1, ySplit: H + 1 }];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, aba);
      XLSX.writeFile(wb, arquivo + "-" + new Date().toISOString().slice(0, 10) + ".xlsx");
    },
    visCidade() {
      const C = this.cid, rel = Array.isArray(C.rel) ? C.rel : [];
      const q = this.normCidade(C.q || ""), d = so(C.q || "");
      return rel.filter((x) => (!C.filtro || x.nivel === C.filtro) && (!q || this.normCidade(x.name).includes(q) || String(x.id) === (C.q || "").trim() || (d.length >= 3 && (so(x.cpf) + so(x.cnpj)).includes(d))));
    },
    baixarCidade() {
      const C = this.cid;
      // 13/12/2026: Excel enxuto (8 colunas), por veredito e depois pelo nome.
      const o = { nao: 0, cautela: 1, novo: 2, sim: 3 };
      const L = this.visCidade().slice().sort((a, b) => (o[a.nivel] ?? 4) - (o[b.nivel] ?? 4) || String(a.name).localeCompare(String(b.name)));
      // 13/12/2026: score interno Moura Leite (não confundir com o Serasa) + barra na cor da faixa; valor vencido hoje (estoque);
      // o jurídico fica só no motivo (o sub judice vem primeiro).
      const SC = "Score interno Moura Leite (0 a 1000)", GR = "Score (gráfico)";
      this.planilha(L.map((x) => ({ Cliente: x.name, "CPF/CNPJ": doc(x), [SC]: x.score ?? "", [GR]: barraSc(x.score), Veredito: VER[x.nivel] || x.veredito || "",
        "Motivo principal": (x.blackList ? "Na black list" : motivosCid(x)[0] || (x.obs || [])[0] || ""), Lotes: lotesTxt(x),
        "Valor vencido hoje": Math.round((Number(x.valorVencido) || 0) * 100) / 100 })), "Clientes", "Black-list-" + C.cidade.replace(/[^A-Z0-9]+/g, "-"), "Black list · relatório de " + this.nomeCidade(C.cidade) + " · Moura Leite",
        { corFonte: { [GR]: (l) => { const f = faixaSc(l[SC] === "" ? null : l[SC]); return f ? f.cor.replace("#", "").toUpperCase() : null; } } });
    },
    ordenar(L) {
      // 12/12/2026: ordem pelo score (clique no cabeçalho Score: menor → maior, maior → menor, volta ao padrão).
      const ord = this.cid.ord;
      if (ord === "asc" || ord === "desc") { const sem = ord === "asc" ? 1e9 : -1e9, k = ord === "asc" ? 1 : -1; return L.slice().sort((a, b) => k * ((a.score ?? sem) - (b.score ?? sem))); }
      const o = { nao: 0, cautela: 1, novo: 2, sim: 3 }; return L.slice().sort((a, b) => (o[a.nivel] ?? 4) - (o[b.nivel] ?? 4) || (a.score ?? 9999) - (b.score ?? 9999)); },
    htmlCidade() {
      const C = this.cid;
      const lista = Array.isArray(C.cidades) ? C.cidades : [];
      const rel = Array.isArray(C.rel) ? C.rel : [];
      const cont = { nao: 0, cautela: 0, sim: 0, novo: 0, "?": 0 };
      rel.forEach((x) => { cont[x.nivel] = (cont[x.nivel] || 0) + 1; });
      const vis = this.ordenar(this.visCidade());
      const chip = (k, t) => `<button type="button" class="bl-fc${C.filtro === k ? " on" : ""}" data-blcf="${k}">${t}<b>${k ? cont[k] || 0 : rel.length}</b></button>`;
      if (!(C.sel instanceof Set)) C.sel = new Set();
      const ed = podeEditar();
      const marcaveis = vis.filter((x) => !x.blackList);
      const nSel = marcaveis.filter((x) => C.sel.has(x.id)).length;
      const todosMarc = marcaveis.length > 0 && nSel === marcaveis.length;
      const linhas = vis.slice(0, C.lim || 300).map((x) => {
        const ic = (COR[x.nivel] || [0, 0, "⏳"])[2];
        const mp = motivosCid(x);
        const mot = x.blackList && !mp.length ? "Na black list" : mp[0] || (x.obs || [])[0] || "";
        const todos = mp.concat(x.obs || [], (x.pendencias || []).map((p) => "Pendência: " + p)).join("\n");
        const vd = x.nivel === "?" ? (C.rodando ? "Conferindo…" : "Sem consulta") : (VER[x.nivel] || x.veredito || "");
        return `<tr class="bl-rl is-clicavel${x.nivel === "nao" ? " is-alerta" : ""}" tabindex="0" data-blcabrir="${esc(x.id)}" title="${esc(todos)}">
          ${ed ? `<td class="is-center bl-ac"><input type="checkbox" class="bl-ck" data-blck="${esc(x.id)}" ${C.sel.has(x.id) ? "checked" : ""} ${x.blackList ? "disabled title=\"Já está na black list\"" : ""}></td>` : ""}
          <td title="${esc(x.name + " · cód. " + x.id)}"><span class="bl-nm">${esc(x.name)}</span><span class="bl-doc">${esc(doc(x))}</span></td>
          <td class="is-center" title="${esc(x.score != null ? "Score interno Moura Leite: " + x.score + " de 1000 · " + ((faixaSc(x.score) || {}).nome || "") : "Sem score (prévio)")}">${x.score != null ? `<b style="color:${(faixaSc(x.score) || {}).cor || "inherit"}">${esc(x.score)}</b><span class="bl-scb"><i style="width:${Math.max(0, Math.min(100, x.score / 10))}%;background:${(faixaSc(x.score) || {}).cor || "#94a3b8"}"></i></span>` : "—"}</td>
          <td>${x.nivel === "nao" ? `<span class="cc-selo-alerta">${ic} ${esc(vd)}</span>` : `${ic} ${esc(vd)}`}${x.previo ? ` <span class="bl-meta" title="Pelo que já está no banco, sem consultar o Sienge">· prévio</span>` : ""}</td>
          <td>${x.blackList ? "⛔ " : ""}${(x.pendencias || []).length ? "📌 " : ""}${esc(mot)}</td>
          <td title="${esc(lotesTxt(x))}">${esc(lotesTxt(x)) || "—"}</td>
          <td class="is-right">${x.valorVencido > 0 ? `<span class="bl-neg">${brl(x.valorVencido)}</span>` : "—"}</td>
          <td class="is-center bl-ac"><button type="button" class="bl-ext" data-blcext="${esc(x.id)}" title="Extrato do Sienge de todos os lotes do cliente">📄</button></td></tr>`;
      }).join("");
      return `<div class="bl-card">
        ${C.cidades === "carregando" ? carregando("bl-cload", "Lendo as cidades dos clientes…", 10) : !Array.isArray(C.cidades) ? carregando("bl-cload", "Carregando as cidades…", 6) : `
        <div class="bl-busca bl-cbar"><div class="ml-emp-filter bl-cidf" id="bl-cidf"><div class="ml-emp-filter-label">Cidade onde o cliente mora</div>
          <button type="button" class="ml-emp-filter-btn" id="bl-cidbtn" ${C.rodando ? "disabled" : ""}><span>${C.cidade ? esc(this.nomeCidade(C.cidade)) + ((lista.find((x) => x.c === C.cidade) || {}).n ? " · " + lista.find((x) => x.c === C.cidade).n.toLocaleString("pt-BR") + " clientes" : "") : "Escolha a cidade"}</span><span class="bl-cid-seta" aria-hidden="true">▾</span></button>
          <div class="ml-emp-filter-panel"><div class="ml-emp-filter-search"><input id="bl-cidade" placeholder="Buscar cidade…" autocomplete="off"></div>
            <div class="ml-emp-filter-sec">${lista.length.toLocaleString("pt-BR")} cidades · ${lista.reduce((t, x) => t + x.n, 0).toLocaleString("pt-BR")} clientes</div>
            <div class="ml-emp-filter-list" id="bl-clista"></div></div></div>
          ${C.cidade || C.rodando ? `<button type="button" class="bl-bt bl-limpar" data-bllimpar>✕ Limpar</button>` : ""}
          ${rel.length ? `<div class="bl-cdir"><input class="bl-fil" id="bl-cq" placeholder="Filtrar por nome, CPF ou código" value="${esc(C.q || "")}">
          <div class="bl-acoes">${C.rodando ? "" : `<button type="button" class="bl-bt" data-blcforcar title="Consulta de novo no Sienge todos os clientes da cidade">↻ Atualizar tudo</button>`}${ed ? `<button type="button" class="bl-bt blk" data-blcgravar ${nSel ? "" : "disabled"} title="Grava os clientes marcados na black list">⛔ Gravar na black list${nSel ? ` (${nSel})` : ""}</button>` : ""}<button type="button" class="bl-bt pri" data-blcxls>⬇ Exportar para Excel${C.filtro || C.q ? ` (${vis.length})` : ""}</button></div></div>` : ""}</div>
        ${rel.length || C.rodando ? "" : `<div class="bl-ctop"><span>Mais clientes:</span>${lista.slice().sort((a, b) => b.n - a.n).slice(0, 8).map((x) => `<button type="button" class="bl-cchip${C.cidade === x.c ? " on" : ""}" data-blcid="${esc(x.c)}">${esc(this.nomeCidade(x.c))} <b>${x.n.toLocaleString("pt-BR")} ${x.n === 1 ? "cliente" : "clientes"}</b></button>`).join("")}</div>`}`}
        ${C.rodando ? carregando("bl-rload", this.txtCidade(), C.total ? C.feitos / C.total * 100 : 8, `<button type="button" class="bl-bt" data-blccancel>Cancelar</button>`) : ""}
        ${rel.length ? `<div class="bl-tb1" style="margin-top:12px">${chip("", "Todos")}${chip("nao", "⛔ Não recomendada")}${chip("cautela", "⚠️ Cautela")}${chip("sim", "✅ Pode vender")}${cont.novo ? chip("novo", "🆕 Sem histórico") : ""}${cont["?"] ? chip("?", "Sem consulta") : ""}</div>
          <div class="bl-t1wrap cc-scroll"><table class="bl-t1 cc-table"><colgroup>${ed ? `<col style="width:34px">` : ""}<col><col style="width:86px"><col style="width:13%"><col style="width:24%"><col style="width:17%"><col style="width:110px"><col style="width:56px"></colgroup>
          <thead><tr>${ed ? `<th class="is-center"><input type="checkbox" class="bl-ck" data-blcktodos title="Marcar todos${C.filtro || C.q ? " do filtro" : ""}" ${todosMarc ? "checked" : ""} ${marcaveis.length ? "" : "disabled"}></th>` : ""}<th>Cliente</th><th class="is-center"><button type="button" class="bl-ord${C.ord ? " on" : ""}" data-blord title="Score interno Moura Leite (0 a 1000), não é o Serasa · clique para ordenar">Score ML ${C.ord === "asc" ? "▲" : C.ord === "desc" ? "▼" : "⇅"}</button></th><th>Veredito</th><th>Motivo principal</th><th>Lotes</th><th class="is-right">Valor vencido</th><th class="is-center">Extrato</th></tr></thead><tbody>${linhas}</tbody></table></div>
          ${vis.length > (C.lim || 300) ? `<button type="button" class="bl-bt bl-mais" data-blcmais>Mostrar mais (${vis.length - (C.lim || 300)})</button>` : ""}
          <div class="bl-meta" style="margin-top:6px">Passe o mouse na linha para ver todos os motivos. Clique para abrir o diagnóstico. "Prévio" = Não vender pelo que já está no banco (black list, sub judice ou atraso hoje), sem consultar o Sienge. A consulta no Sienge fica salva por 7 dias.</div>` : (!C.rodando && C.cidade && Array.isArray(C.rel) ? `<div class="bl-vazio" style="margin-top:8px">Nenhum cliente com lote mora em ${esc(this.nomeCidade(C.cidade))}.</div>` : "")}
      </div>`;
    },

    /* 12/12/2026: "Venda não recomendada" já carregada, sem consultar o Sienge cliente a cliente: black list manual,
       sub judice (sienge_customers.is_subjudice), lote com parcela vencida hoje (estoque_comercial.kpi_vencidas > 0) e
       score abaixo de 450 de quem já foi diagnosticado (guardado no navegador por 24 h). Guardada por 10 min. */
    nr: { itens: null, em: 0, carregando: false, pct: 0, txt: "", filtro: "", q: "", lim: 300 },
    async carregarNR(forcar) {
      const N = this.nr;
      if (N.carregando || (!forcar && N.itens && Date.now() - N.em < 6e5)) return;
      N.carregando = true; N.pct = 5; N.txt = "Lendo a black list e o sub judice…"; this.render();
      const passo = (t, p) => { N.txt = t; N.pct = p; progresso("bl-nload", t, p); };
      const M = {};
      const add = (id, name, docv, k) => { id = String(id); const x = M[id] || (M[id] = { id, name: name || "", cpf: "", cnpj: "", mot: [], lotes: 0, vencido: 0, emps: [], tit: [] }); if (!x.name && name) x.name = name; if (docv && !x.cpf && !x.cnpj) { const d = so(docv); if (d.length === 14) x.cnpj = d; else x.cpf = d; } if (!x.mot.includes(k)) x.mot.push(k); return x; };
      try {
        await this.carregarLista();
        (this.lista.itens || []).forEach((b) => { const x = add(b.customerId, b.nome, b.doc, "bl"); x.blMotivo = b.motivo || ""; });
        for (let de = 0; de < 20000; de += 1000) {
          const r = await window.sb.from("sienge_customers").select("id, name, cpf, cnpj").eq("is_subjudice", true).order("id").range(de, de + 999);
          if (r.error) throw r.error;
          (r.data || []).forEach((c) => add(c.id, c.name, c.cpf || c.cnpj, "sj"));
          if (!r.data || r.data.length < 1000) break;
        }
        passo("Lendo os lotes com parcela vencida hoje…", 30);
        for (let de = 0; de < 30000; de += 1000) {
          const r = await window.sb.from("estoque_comercial").select("id, customer_id, customer_name, customer_doc, enterprise_name, name, receivable_bill_id, kpi_vencidas, rel_fin, quitado").gt("kpi_vencidas", 0).order("id").range(de, de + 999);
          if (r.error) throw r.error;
          (r.data || []).forEach((l) => {
            if (!l.customer_id || l.quitado === true || /^(quitado|distratado)$/i.test(String(l.rel_fin || ""))) return;
            const x = add(l.customer_id, l.customer_name, l.customer_doc, "at");
            x.lotes++; x.vencido += Number(l.kpi_vencidas) || 0;
            const e = String(l.enterprise_name || "").replace(/^.*? - /, ""); if (e && !x.emps.includes(e)) x.emps.push(e);
            if (l.receivable_bill_id) x.tit.push({ t: String(l.receivable_bill_id), u: l.name || "", e, s: "inadimplente" });
          });
          passo("Lendo os lotes com parcela vencida hoje…", Math.min(85, 35 + de / 200));
          if (!r.data || r.data.length < 1000) break;
        }
        const sc = lerScores();
        Object.keys(sc).forEach((id) => { const s = sc[id]; if (s && s.s != null && s.s < 450 && s.n === "nao") add(id, s.nm, "", "sc"); });
        // 12/12/2026: lote e título de quem entrou por black list, sub judice ou score (sem parcela vencida hoje).
        const semTit = Object.values(M).filter((x) => !x.tit.length).map((x) => x.id);
        for (let i = 0; i < semTit.length; i += 200) {
          passo("Lendo os lotes e títulos dos clientes…", Math.min(97, 86 + i / Math.max(1, semTit.length) * 10));
          const r = await window.sb.from("estoque_comercial").select("customer_id, enterprise_name, name, receivable_bill_id, rel_fin, quitado").in("customer_id", semTit.slice(i, i + 200)).limit(5000);
          if (r.error) throw r.error;
          (r.data || []).forEach((l) => {
            const x = M[String(l.customer_id)]; if (!x || !l.receivable_bill_id) return;
            const dist = /distrat/i.test(String(l.rel_fin || "")), quit = l.quitado === true || /quitado/i.test(String(l.rel_fin || ""));
            const e = String(l.enterprise_name || "").replace(/^.*? - /, "");
            x.tit.push({ t: String(l.receivable_bill_id), u: l.name || "", e, s: dist ? "distratado" : quit ? "quitado" : "adimplente" });
            if (!dist && e && !x.emps.includes(e)) x.emps.push(e);
          });
        }
        Object.keys(sc).forEach((id) => { const s = sc[id]; if (s && s.s != null && s.s < 450 && s.n === "nao") add(id, s.nm, "", "sc").score = s.s; else if (M[id] && s) M[id].score = s.s; });
        // Nome e CPF de quem veio só da black list ou do score (base de clientes do navegador, se já carregada).
        const G = window.GlobalCustomerCache && Array.isArray(window.GlobalCustomerCache.data) ? window.GlobalCustomerCache.data : [];
        if (G.length) { const ix = {}; G.forEach((c) => { if (c) ix[String(c.id)] = c; }); Object.values(M).forEach((x) => { const c = ix[x.id]; if (!c) return; if (!x.name) x.name = c.name; if (!x.cpf && !x.cnpj) { const d = so(c.cpf) || so(c.cnpj) || so(c.cpfCnpj); if (d.length === 14) x.cnpj = d; else x.cpf = d; } }); }
        const ordem = { bl: 0, sj: 1, at: 2, sc: 3 };
        Object.values(M).forEach(limparMot);
        N.itens = Object.values(M).sort((a, b) => Math.min(...a.mot.map((k) => ordem[k])) - Math.min(...b.mot.map((k) => ordem[k])) || b.vencido - a.vencido || String(a.name).localeCompare(String(b.name)));
        N.em = Date.now();
      } catch (e) { toast("Não consegui montar a lista: " + (e.message || e), "error"); if (!N.itens) N.itens = []; }
      N.carregando = false; this.render();
      this.completarTitulosNR();
    },
    // 12/12/2026: quem ficou "sem lote no estoque" (sub judice, black list) pode ter título no Sienge em que o estoque
    // aponta outro comprador (cessão, lote revendido). Busca os títulos do próprio cliente no Sienge, aos poucos.
    async completarTitulosNR() {
      const N = this.nr, S = typeof SiengeApiService !== "undefined" ? SiengeApiService : null;
      if (!S || !N.itens || N._completando) return;
      const fila = N.itens.filter((x) => !(x.tit || []).length && !x._sienge);
      if (!fila.length) return;
      N._completando = true;
      const lote = async (x) => {
        x._sienge = true;
        let rbs = [];
        try { const b = await S.getReceivableBills(x.id); rbs = Array.isArray(b) ? b : (b && b.results) || []; } catch (e) { return; }
        const ids = [...new Set(rbs.map((r) => Number(r.receivableBillId)).filter(Number.isFinite))];
        if (!ids.length) return;
        let est = [];
        try { const r = await window.sb.from("estoque_comercial").select("receivable_bill_id, enterprise_name, name, kpi_vencidas, rel_fin, quitado").in("receivable_bill_id", ids).limit(200); est = (r && r.data) || []; } catch (e) {}
        ids.forEach((t) => {
          const l = est.find((e) => String(e.receivable_bill_id) === String(t));
          const rb = rbs.find((r) => Number(r.receivableBillId) === t) || {};
          const e = l ? String(l.enterprise_name || "").replace(/^.*? - /, "") : "";
          const dist = l ? /distrat/i.test(String(l.rel_fin || "")) : false, quit = l ? (l.quitado === true || /quitado/i.test(String(l.rel_fin || ""))) : false;
          const venc = l && !dist && !quit ? Number(l.kpi_vencidas) || 0 : 0;
          x.tit.push({ t: String(t), u: (l && l.name) || "", e, s: dist ? "distratado" : quit ? "quitado" : venc > 0 ? "inadimplente" : "adimplente" });
          if (!dist && e && !x.emps.includes(e)) x.emps.push(e);
          if (venc > 0) { x.lotes++; x.vencido += venc; if (!x.mot.includes("at")) x.mot.push("at"); limparMot(x); }
          if (!l && rb.documentId && !x.tit[x.tit.length - 1].u) x.tit[x.tit.length - 1].u = "título";
        });
      };
      for (let i = 0; i < fila.length; i += 3) {
        await Promise.all(fila.slice(i, i + 3).map(lote));
        const digitando = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
        if (this.aba === "nr" && !digitando && (i % 15 === 0 || i + 3 >= fila.length)) this.render();
      }
      N._completando = false;
      if (this.aba === "nr" && !(document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName))) this.render();
    },
    visNR() {
      const N = this.nr, L = N.itens || [];
      const q = this.normCidade(N.q || ""), d = so(N.q || "");
      return L.filter((x) => (!N.filtro || x.mot.includes(N.filtro)) && (!q || this.normCidade(x.name).includes(q) || x.id === (N.q || "").trim() || (d.length >= 3 && (x.cpf + x.cnpj).includes(d))));
    },
    baixarNR() {
      // 13/12/2026: Excel enxuto (6 colunas).
      this.planilha(this.visNR().map((x) => ({ Cliente: x.name || "cliente " + x.id, "CPF/CNPJ": doc(x), Motivo: x.mot.map((k) => MOT[k][0] + (k === "sc" && x.score != null ? " (" + x.score + ")" : "") + (k === "bl" && x.blMotivo ? ": " + x.blMotivo : "")).join(", "),
        Lotes: (x.tit || []).filter((k) => k.s !== "distratado").map((k) => (k.u || "lote ?") + " · título " + k.t + (k.s === "quitado" ? " (quitado)" : "")).join("; "),
        "Valor vencido": Math.round(x.vencido * 100) / 100, Empreendimento: x.emps.join(", ") })), "Não recomendada", "Venda-nao-recomendada", "Venda não recomendada · Moura Leite" + (this.nr.filtro ? " · só " + MOT[this.nr.filtro][0] : ""));
    },
    htmlNR() {
      const N = this.nr, L = N.itens || [];
      if (!N.itens) return `<div class="bl-card">${carregando("bl-nload", N.txt || "Montando a lista de venda não recomendada…", N.pct || 5, "Black list, sub judice, atraso hoje e score baixo")}</div>`;
      const cont = { bl: 0, sj: 0, at: 0, sc: 0 }; L.forEach((x) => x.mot.forEach((k) => { cont[k]++; }));
      const vis = this.visNR();
      const chip = (k, t) => `<button type="button" class="bl-fc${N.filtro === k ? " on" : ""}" data-blnf="${k}">${t}<b>${k ? cont[k] : L.length}</b></button>`;
      const SITL = { distratado: "distrato", quitado: "quitado" };
      const linhas = vis.slice(0, N.lim || 300).map((x) => {
        const tit = (x.tit || []).slice().sort((a, b) => (a.s === "distratado") - (b.s === "distratado"));
        const lt = tit.map((k) => `${k.u || "lote ?"} · título ${k.t}${SITL[k.s] ? " (" + SITL[k.s] + ")" : ""}`);
        const p0 = tit[0];
        const motTit = x.mot.map((k) => MOT[k][0] + (k === "bl" && x.blMotivo ? ": " + x.blMotivo : "")).join(" · ");
        return `<tr class="bl-rl is-clicavel" tabindex="0" data-blnabrir="${esc(x.id)}">
          <td title="${esc((x.name || "") + " · cód. " + x.id)}"><span class="bl-nm">${esc(x.name || "cliente " + x.id)}</span><span class="bl-doc">${esc(doc(x))}</span></td>
          <td title="${esc(motTit)}">${x.mot.map((k) => `<span class="cc-selo-alerta">${MOT[k][2]} ${MOT[k][0]}${k === "sc" && x.score != null ? " " + x.score : ""}</span>`).join("")}</td>
          <td title="${esc(lt.join("\n"))}">${p0 ? `${esc(p0.u || "lote ?")} · ${esc(p0.t)}${SITL[p0.s] ? " · " + SITL[p0.s] : ""}${tit.length > 1 ? ` +${tit.length - 1}` : ""}` : "sem lote no estoque"}</td>
          <td class="is-center">${x.lotes || "—"}</td><td class="is-right">${x.vencido ? brl(x.vencido) : "—"}</td>
          <td title="${esc(x.emps.join(", "))}">${esc(x.emps.join(", ")) || (p0 && p0.e ? esc(p0.e) : "")}</td>
          <td class="is-center bl-ac"><button type="button" class="bl-ext" data-blnext="${esc(x.id)}" title="Extrato do Sienge de todos os lotes do cliente">📄</button></td></tr>`;
      }).join("");
      return `<div class="bl-card">
        <p class="bl-sub">Clientes com o selo ⛔ Venda não recomendada pelo que já está no banco: black list, sub judice e lote com parcela vencida hoje. Score abaixo de 450 entra depois que o cliente é diagnosticado (consulta ou relatório por cidade).${N.em ? ` Atualizado às ${new Date(N.em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}.` : ""}</p>
        <div class="bl-tb1">${chip("", "Todos")}${chip("bl", "⛔ Black list")}${chip("sj", "⚖️ Sub judice")}${chip("at", "🔴 Atraso hoje")}${chip("sc", "📉 Score baixo")}
          <input class="bl-fil" id="bl-nq" placeholder="Filtrar por nome, CPF ou código" value="${esc(N.q || "")}">
          <div class="bl-acoes"><button type="button" class="bl-bt" data-blnatual ${N.carregando ? "disabled" : ""}>↻ Atualizar</button><button type="button" class="bl-bt pri" data-blnxls>⬇ Exportar para Excel${N.filtro || N.q ? ` (${vis.length})` : ""}</button></div></div>
        ${N.carregando ? carregando("bl-nload", N.txt, N.pct) : ""}
        ${vis.length ? `<div class="bl-t1wrap cc-scroll"><table class="bl-t1 cc-table"><colgroup><col><col style="width:17%"><col style="width:16%"><col style="width:72px"><col style="width:110px"><col style="width:16%"><col style="width:56px"></colgroup>
          <thead><tr><th>Cliente</th><th>Motivo</th><th>Lote · título</th><th class="is-center">Em atraso</th><th class="is-right">Valor vencido</th><th>Empreendimento</th><th class="is-center">Extrato</th></tr></thead><tbody>${linhas}</tbody></table></div>
          ${vis.length > (N.lim || 300) ? `<button type="button" class="bl-bt bl-mais" data-blnmais>Mostrar mais (${vis.length - (N.lim || 300)})</button>` : ""}` : `<div class="bl-vazio">Nenhum cliente${N.filtro || N.q ? " com esse filtro" : ""}.</div>`}
      </div>`;
    },

    htmlContato(k) {
      if (!k) return "";
      const fmt = (n) => { const d = String(n || "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, ""); return d.length === 11 ? d.replace(/(\d{2})(\d{5})(\d{4})/, "($1) $2-$3") : d.length === 10 ? d.replace(/(\d{2})(\d{4})(\d{4})/, "($1) $2-$3") : d; };
      const vistos = new Set();
      const fones = (Array.isArray(k.phones) ? k.phones : []).map((p) => {
        const n = String((p && (p.number || p.phoneNumber || p.phone)) || "").replace(/\D/g, "");
        if (!n || vistos.has(n)) return "";
        vistos.add(n);
        const tipo = String((p && (p.type || p.phoneType)) || "").toLowerCase();
        const cel = n.replace(/^55/, "").length === 11;
        const wa = cel ? ` <a href="https://wa.me/55${n.replace(/^55/, "")}" target="_blank" rel="noopener" title="Abrir no WhatsApp">WhatsApp</a>` : "";
        return `<span class="bl-ct-it"><a href="tel:${n}">📞 ${esc(fmt(n))}</a>${tipo ? ` <small>${esc(tipo)}</small>` : ""}${p && (p.main === true || p.main === "true") ? " <small>principal</small>" : ""}${wa}</span>`;
      }).filter(Boolean);
      const emails = String(k.email || "").split(/[;,\s]+/).filter((e) => /@/.test(e));
      const ends = (Array.isArray(k.addresses) ? k.addresses : []).slice(0, 2).map((a) => {
        if (!a) return "";
        const rua = [a.streetName || a.street || a.address, a.number].filter(Boolean).join(", ");
        const cid = [a.city, a.state].filter(Boolean).join("/");
        const cep = String(a.zipCode || a.zipcode || a.cep || "").replace(/\D/g, "").replace(/^(\d{5})(\d{3})$/, "$1-$2");
        const txt = [rua, a.complement, a.neighborhood || a.district, cid, cep && "CEP " + cep].filter(Boolean).join(" · ");
        if (!txt) return "";
        const mapa = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent([rua, a.neighborhood, cid, cep].filter(Boolean).join(", "));
        return `<span class="bl-ct-it">📍 ${esc(txt)} <a href="${mapa}" target="_blank" rel="noopener">mapa</a></span>`;
      }).filter(Boolean);
      if (!fones.length && !emails.length && !ends.length) return `<div class="bl-contato"><b>Contato</b><span class="bl-meta">Sem telefone, e-mail ou endereço no cadastro do Sienge.</span></div>`;
      return `<div class="bl-contato">
        <div><b>Telefones</b>${fones.length ? fones.join("") : '<span class="bl-meta">—</span>'}</div>
        <div><b>E-mail</b>${emails.length ? emails.map((e) => `<span class="bl-ct-it"><a href="mailto:${esc(e)}">✉️ ${esc(e)}</a></span>`).join("") : '<span class="bl-meta">—</span>'}</div>
        <div><b>Endereço</b>${ends.length ? ends.join("") : '<span class="bl-meta">—</span>'}</div>
      </div>`;
    },

    htmlDiagnostico(Ap, opts) {
      const A = Ap || this.atual;
      const popup = !!(opts && opts.popup);
      if (!A) return "";
      const c = A.cli;
      const cab = `<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
        <div><h3 style="margin:0">${esc(c.name)}</h3><div class="bl-meta">${esc(doc(c))} · código ${esc(c.id)}</div></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${popup && window.SdrFilaApp ? `<button class="bl-bt" data-blfila="${esc(c.id)}">⏳ Colocar na fila de espera</button>` : ""}
          ${!popup && typeof window.viewCustomerCard === "function" ? `<button class="bl-bt" data-blficha="${esc(c.id)}">Abrir ficha completa</button>` : ""}
          ${podeEditar() && !popup ? (this.naLista(c.id) ? `<button class="bl-bt rem" data-blsair="${esc(c.id)}">Retirar da black list</button>` : `<button class="bl-bt rem" data-blentrar="${esc(c.id)}">⛔ Incluir na black list</button>`) : ""}
        </div></div>`;
      if (A.carregando) return `<div class="bl-card">${cab}${carregando("bl-dload", "Consultando contratos e parcelas no Sienge…", 12, "Montando o diagnóstico: Sienge, estoque, jurídico e score")}</div>`;
      if (A.erro && A.tentarDeNovo) return `<div class="bl-card">${cab}<div class="ficha-sienge-aviso" role="alert"><span><strong>O Sienge não respondeu a tempo.</strong> O diagnóstico não foi montado para não mostrar um score errado.</span><button type="button" class="btn btn-primary btn-sm" data-bltentar="${esc(c.id)}">Tentar de novo</button></div></div>`;
      if (A.erro) return `<div class="bl-card">${cab}<div class="bl-vazio">Não foi possível montar o diagnóstico: ${esc(A.erro)}</div></div>`;
      const { res, ver, jur, contratos } = A;
      const [cor, fundo, ic] = COR[ver.nivel];
      const n = res.contagem;
      const pagas = n.emDia + (n.tolerancia || 0) + n.atraso7 + n.atraso30 + n.atraso90 + n.atrasoMais;
      const todasP = contratos.filter((x) => x.situacao !== "distratado").flatMap((x) => x.parcelas).map((x) => (x && typeof x === "object" ? Number(x.dias) || 0 : Number(x) || 0));
      const pmp = todasP.length ? Math.round(todasP.reduce((t, d) => t + Math.max(0, d), 0) / todasP.length) : 0;
      const maior = todasP.reduce((m, d) => Math.max(m, d), 0);
      const vencidasHoje = contratos.reduce((t, x) => t + ((x.situacao === "inadimplente" || x.situacao === "acessorio") ? x.vencidasHoje : 0), 0);
      const maiorHoje = contratos.reduce((m, x) => Math.max(m, (x.situacao === "inadimplente" || x.situacao === "acessorio") ? x.maiorAtrasoHoje : 0), 0);
      const barra = pagas ? [["emDia", "#16a34a"], ["tolerancia", "#86efac"], ["atraso7", "#a3e635"], ["atraso30", "#facc15"], ["atraso90", "#f97316"], ["atrasoMais", "#dc2626"]]
        .map(([k, cc]) => n[k] ? `<span title="${n[k]}" style="width:${(n[k] / pagas * 100).toFixed(2)}%;background:${cc}"></span>` : "").join("") : "";
      // Contratos: estoque_comercial (empreendimento, lote, valores) com a situação do Sienge.
      const porTitulo = {}; contratos.forEach((x) => { porTitulo[x.titulo] = x; });
      // Uma linha por título do Sienge do cliente; o estoque completa pelo número do título.
      const porEst = {}; (A.estoque || []).forEach((e) => { porEst[String(e.receivable_bill_id)] = e; });
      const ordem = { inadimplente: 0, acessorio: 1, adimplente: 2, quitado: 3, distratado: 4 };
      // 12/12/2026: o quadro mostra só os contratos de lote (CT); os títulos acessórios ficam numa linha de rodapé.
      const acess = contratos.filter((x) => x.situacao === "acessorio");
      const acessVenc = acess.filter((x) => x.vencidasHoje);
      const acessTxt = acess.length ? `<div class="bl-acess">Fora da lista: ${acess.length} título(s) acessório(s) (${esc([...new Set(acess.map((x) => x.documento || "sem tipo"))].join(", "))})${acessVenc.length ? `, <span class="bl-neg">${acessVenc.map((x) => "título " + esc(x.titulo) + (x.documento ? " (" + esc(x.documento) + ")" : "") + ": " + x.vencidasHoje + " parcela(s)" + (x.valorVencidoHoje ? " · " + brl(x.valorVencidoHoje) : "") + " vencida(s) há " + x.maiorAtrasoHoje + " dias").join("; ")}</span>` : ""}.</div>` : "";
      const linhas = contratos.filter((x) => x.situacao !== "acessorio").slice().sort((a, b) => (ordem[a.situacao] ?? 9) - (ordem[b.situacao] ?? 9)).map((s) => {
        const e = porEst[s.titulo] || {};
        const rb = s.rb || {};
        const [nome, cc] = SIT[s.situacao] || [s.situacao || "—", "#64748b"];
        // 17/12/2026: distrato/revenda não casa com o estoque pelo título; usa o centro de custo do título do Sienge.
        const ccId = String(rb.enterpriseId || rb.costCenterId || (rb.costCenter && rb.costCenter.id) || "");
        const ccLista = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || [];
        const ccHit = ccId ? ccLista.find((x) => String(x.id) === ccId) : null;
        const emp = e.enterprise_name || rb.enterpriseName || (ccHit && ccHit.name) || (ccId ? "Centro de custo " + ccId : "");
        const lote = e.name || s.unidade || rb.unityName || "";
        const quitData = s.situacao === "quitado" ? (rb.payOffDate || e.quitacao_date) : "";
        const antiga = s.situacao === "quitado" && String(quitData || "").slice(0, 10) <= "2016-12-31";
        const fimM = { financiamento: "financiamento", antecipacao: "antecipação (recursos próprios)", ultima: "última parcela", avista: "à vista", renegociacao: "após renegociação" }[(s.fim && s.fim.modo) || ""];
        const dataQD = s.situacao === "quitado" ? (antiga ? "até 2016 (carga inicial)" : dataBr(quitData) + (fimM ? ` <span class="bl-meta">· ${fimM}${s.fim.nAntecipadas ? " (" + s.fim.nAntecipadas + " parc.)" : ""}</span>` : ""))
          : s.situacao === "distratado" ? (dataBr(s.distratoData || e.distrato_data) + (s.distratoEmDia === true ? " · estava em dia" : s.distratoEmDia === false ? ` · ${s.distratoVencidas} vencida(s) na data` : "")) : "";
        const venc = s.vencidasHoje && s.situacao !== "distratado" && s.situacao !== "quitado" ? `<span class="bl-neg">${s.vencidasHoje} parc. · ${s.maiorAtrasoHoje} dias</span>` : "—";
        // 12/12/2026: valor pago sempre preenchido. Antes de 2017 (carga inicial) o Sienge não tem as parcelas: usa o
        // recebido do estoque; sem ele, o valor do contrato quitado.
        const vContrato = Number(e.contract_value) || Number(s.valorContrato) || 0;
        const somaParc = (s.parcelas || []).reduce((t, x) => t + (x && typeof x === "object" ? Number(x.valor) || 0 : 0), 0);
        const vPago = Number(e.received_amount) || somaParc || (s.situacao === "quitado" ? vContrato : 0);
        const pct = vContrato && vPago ? Math.min(100, Math.round(vPago / vContrato * 100)) : null;
        const f = ScoreCliente.fatorIpca ? ScoreCliente.fatorIpca(s.emissao || s.quitadoEm) : 1;
        const hoje = !this._semHoje && f > 1.15 && vContrato ? `<span class="bl-meta" title="Corrigido pelo IPCA">${brl(vContrato * f)} hoje</span>` : "";
        const nParc = s.situacao === "distratado" ? "—" : (antiga && !s.parcelas.length ? `<span class="bl-meta">antes de 2017</span>` : s.parcelas.length);
        const docTipo = s.situacao === "acessorio" && s.documento ? ` <span class="bl-meta">(${esc(s.documento)})</span>` : "";
        const revendido = e.customer_id && String(e.customer_id) !== String(c.id) ? `<span class="bl-meta" title="Hoje o lote é de outro comprador">lote revendido</span>` : "";
        return `<tr><td class="bl-ct-emp" title="${esc(emp)}">${esc(emp)}</td><td class="c">${esc(lote)}</td><td class="c">${esc(s.titulo)}${docTipo}</td>
          <td class="bl-ct-sit"><span class="bl-tag" style="background:${cc}">${esc(nome)}</span>${s.subJudice ? ` <span class="bl-tag" style="background:#7c2d12">Sub judice</span>` : ""}${revendido}</td>
          <td class="r">${vContrato ? brl(vContrato) + hoje : "—"}</td>
          <td class="r">${s.situacao === "distratado" ? "—" : vPago ? brl(vPago) + (pct != null ? `<span class="bl-meta">${pct}% do contrato</span>` : "") : "—"}</td>
          <td class="c">${nParc}</td><td class="c">${venc}</td><td class="c">${dataQD || "—"}</td></tr>`;
      }).join("");
      const JUR = { sub_judice: ["🚨 No sub judice hoje", "#b91c1c"], passou: ["⚠️ Já passou pelo jurídico", "#b45309"], "": ["Sem registro no jurídico", "#15803d"] };
      const [jt, jc] = JUR[jur.status] || JUR[""];
      const comp = ScoreCliente.composicaoHtml(res);
      this._scoreDet = { res, comp, nome: (c && (c.name || c.nome)) || "" };
      return `<div class="bl-card">${cab}${this.htmlContato(A.contato)}
        <div class="bl-ver" style="border-color:${cor};background:${fundo}">
          <h3 style="color:${cor}">${ic} ${esc(ver.titulo)}</h3><div>${esc(ver.texto)}</div>
          ${ver.motivos.length ? `<ul>${ver.motivos.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : ""}
          ${ver.pendencias && ver.pendencias.length ? ver.pendencias.map((t) => `<div class="bl-pend">📌 Pendência: ${esc(t)}</div>`).join("") : ""}
          ${ver.obs && ver.obs.length ? `<div class="bl-meta" style="margin-top:6px">Observação: ${esc(ver.obs.join(" · "))}</div>` : ""}
          ${ver.bons.length ? `<div class="bl-meta" style="margin-top:6px">A favor: ${esc(ver.bons.join(" · "))}</div>` : ""}
        </div>
        <div class="bl-linha3">
          <div class="bl-score" style="background:${res.gradiente}"><small>Score do cliente</small>${res.semHistorico ? `<b class="bl-score-sem">Sem score</b><span>Sem compras nem pagamentos na Moura Leite</span>` : `<b>${res.score}</b><span>${esc(res.faixa)} · de 0 a 1000</span>${popup ? `<button type="button" class="bl-score-det" data-blaba="score">Ver detalhamento do score</button>` : ""}`}</div>
          <div class="bl-card"><h4>Comportamento de pagamento</h4>
            <div class="bl-kpis">
              <div class="bl-kpi"><b>${pagas}</b><span>Parcelas pagas</span></div>
              <div class="bl-kpi"><b>${pagas ? Math.round((n.emDia + (n.tolerancia || 0)) / pagas * 100) + "%" : "—"}</b><span>Pagas em dia (até ${res.pesos.toleranciaDias} dias)</span></div>
              <div class="bl-kpi"><b>${pagas ? pmp + " dias" : "—"}</b><span>Atraso médio (PMP)</span></div>
              <div class="bl-kpi"><b>${pagas ? maior + " dias" : "—"}</b><span>Maior atraso já pago</span></div>
              <div class="bl-kpi"><b class="${vencidasHoje ? "bl-neg" : ""}">${vencidasHoje}</b><span>Vencidas hoje${maiorHoje ? " (até " + maiorHoje + " dias)" : ""}</span></div>
            </div>
            ${pagas ? `<div class="bl-barra">${barra}</div><div class="bl-meta">Em dia ${n.emDia} · até ${res.pesos.toleranciaDias} dias ${n.tolerancia || 0} · ${res.pesos.toleranciaDias + 1}–7 dias ${n.atraso7} · 8–30 ${n.atraso30} · 31–90 ${n.atraso90} · +90 ${n.atrasoMais}</div>` : ""}
            ${A.semSienge ? `<div class="bl-meta" style="margin-top:6px">Sem contratos no Sienge para este cliente.</div>` : ""}
          </div>
          <div class="bl-card bl-jur"><h4>Jurídico</h4>
            <div style="font-weight:700;color:${jc}">${jt}</div>
            ${jur.motivos.length ? `<ul style="margin:6px 0 0 18px;padding:0;font-size:.86rem">${jur.motivos.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : ""}
            ${jur.processosContra ? `<div style="margin-top:6px;color:#b91c1c;font-size:.86rem">⚖️ ${jur.processosContra} processo(s) do cliente contra a empresa.</div>` : ""}
            ${this.naLista(c.id) ? `<div style="margin-top:6px;color:#b91c1c;font-size:.86rem">⛔ Na black list: ${esc(this.naLista(c.id).motivo || "")} <span class="bl-meta">(${esc(this.naLista(c.id).por || "")}, ${esc(dataBr(this.naLista(c.id).em))})</span></div>` : ""}
          </div>
        </div>
        <div class="bl-card"><h4>Contratos</h4>
          ${linhas ? `<div class="bl-ct-box"><table class="bl-ct"><colgroup><col style="width:22%"><col style="width:8%"><col style="width:7%"><col style="width:11%"><col style="width:13%"><col style="width:13%"><col style="width:7%"><col style="width:8%"><col></colgroup><thead><tr><th>Empreendimento</th><th class="c">Lote</th><th class="c">Título</th><th>Situação</th><th class="r">Valor do contrato</th><th class="r">Valor pago</th><th class="c">Parcelas pagas</th><th class="c">Vencido hoje</th><th class="c">Quitação / distrato</th></tr></thead><tbody>${linhas}</tbody></table></div>` : `<div class="bl-vazio">Nenhum contrato de lote encontrado.</div>`}
          ${acessTxt}
        </div>
        ${res.semHistorico || popup ? "" : `<div class="bl-card bl-como"><div><b>Como chegou em ${res.score}</b><span class="bl-meta">Começa em 500 e soma ou tira pontos por compras, pagamentos e ocorrências.</span></div><button type="button" class="btn btn-primary btn-sm" onclick="BlackListApp.abrirDetalheScore()">Ver detalhamento do score</button></div>`}
        <div class="bl-meta">Score e veredito pela regra de Contas a receber › Configurações › Score do cliente. Confira a ficha completa antes de decidir.</div>
      </div>`;
    },

    render() {
      const raiz = this.raiz(); if (!raiz) return;
      this.salvarEstado();
      if (!document.getElementById("bl-css")) { const st = document.createElement("style"); st.id = "bl-css"; st.textContent = CSS; document.head.appendChild(st); }
      const R = this.resultados;
      const L = this.lista.itens || [];
      const aba = this.aba || "nr";
      const cli = `<div class="bl-card">
          <form class="bl-busca" id="bl-form"><div class="bl-swrap"><input id="bl-txt" placeholder="Digite o nome, CPF/CNPJ, código, telefone ou e-mail do cliente e tecle Enter" value="${esc(this.busca)}" autocomplete="off" style="flex:1"><div class="bl-clista" id="bl-slista" hidden></div></div>${this.atual || this.busca || R ? `<button type="button" class="bl-bt" data-bllimpar>✕ Limpar</button>` : ""}</form>
          ${this.hist.length ? `<div class="bl-hist"><span>Consultados antes:</span>${this.hist.map((h) => `<button type="button" data-blhist="${esc(h.id)}"${this.atual && this.atual.cli && String(this.atual.cli.id) === h.id ? ' class="on"' : ""}>${esc(h.name || "Cliente " + h.id)}</button>`).join("")}</div>` : ""}
          ${R === "carregando" ? `<div class="bl-vazio" style="margin-top:10px">Buscando…</div>` : Array.isArray(R) ? (R.length ? `<div class="bl-res">${R.map((c) => `<button type="button" class="bl-item" data-blabrir="${esc(c.id)}"><span><b>${esc(c.name)}</b><br><span class="bl-meta">${esc(doc(c))} · código ${esc(c.id)}</span></span>${this.naLista(c.id) ? `<span class="bl-tag" style="background:#111827">Black list</span>` : c.is_subjudice ? `<span class="bl-tag" style="background:#b91c1c">Sub judice</span>` : ""}</button>`).join("")}</div>` : `<div class="bl-vazio" style="margin-top:10px">Nenhum cliente encontrado.</div>`) : ""}
        </div>
        ${this.htmlDiagnostico()}
        `;
      raiz.innerHTML = `<div id="bl-root">
        <div class="bl-abas"><button type="button" class="bl-aba${aba === "nr" ? " on" : ""}" data-blaba="nr">⛔ Venda não recomendada${this.nr.itens ? `<span>${this.nr.itens.length.toLocaleString("pt-BR")}</span>` : ""}</button><button type="button" class="bl-aba${aba === "cliente" ? " on" : ""}" data-blaba="cliente">Consultar cliente</button><button type="button" class="bl-aba${aba === "cidade" ? " on" : ""}" data-blaba="cidade">Relatório por cidade</button></div>
        ${aba === "cidade" ? this.htmlCidade() : aba === "nr" ? this.htmlNR() : cli}
      </div>`;
      this.ligar();
    },

    ligar() {
      const r = this.raiz(); if (!r) return;
      const on = (sel, fn) => r.querySelectorAll(sel).forEach((b) => { b.onclick = (e) => { e.preventDefault(); fn(b); }; });
      const form = r.querySelector("#bl-form");
      if (form) form.onsubmit = (e) => { e.preventDefault(); this.buscar(r.querySelector("#bl-txt").value); };
      on("[data-blabrir]", (b) => { const c = (Array.isArray(this.resultados) ? this.resultados : []).find((x) => String(x.id) === b.getAttribute("data-blabrir")); if (c) this.abrir(c); });
      on("[data-blver]", (b) => { const x = this.naLista(b.getAttribute("data-blver")); if (x) { this.abrir({ id: x.customerId, name: x.nome, cpf: x.doc || "" }); window.scrollTo({ top: 0, behavior: "smooth" }); } });
      on("[data-blficha]", (b) => window.viewCustomerCard(b.getAttribute("data-blficha")));
      on("[data-bltentar]", () => { if (this.atual && this.atual.cli) this.abrir(this.atual.cli); });
      on("[data-blentrar]", () => this.incluir());
      on("[data-blcload]", () => this.carregarCidades());
      on("[data-blccancel]", () => { this.cid.cancelar = true; });
      on("[data-blcforcar]", () => { const c = this.cid.cidade; if (c) { delete this.cid.cache[c]; this.gerarCidade(c, true); } });
      on("[data-blcxls]", () => this.baixarCidade());
      on("[data-blcgravar]", () => this.gravarSelecionados());
      r.querySelectorAll("[data-blcext],[data-blnext]").forEach((b) => { b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const id = b.getAttribute("data-blcext") || b.getAttribute("data-blnext"); const x = (b.hasAttribute("data-blcext") ? this.cid.rel || [] : this.nr.itens || []).find((y) => y.id === id); this.baixarExtratos(id, x && x.tit, b); }; });
      r.querySelectorAll("[data-blck]").forEach((b) => { b.onclick = (e) => e.stopPropagation(); b.onchange = () => { const C = this.cid; if (!(C.sel instanceof Set)) C.sel = new Set(); const id = b.getAttribute("data-blck"); if (b.checked) C.sel.add(id); else C.sel.delete(id); this.atualizarSel(r); }; });
      const tod = r.querySelector("[data-blcktodos]");
      if (tod) tod.onchange = () => { const C = this.cid; if (!(C.sel instanceof Set)) C.sel = new Set(); this.visCidade().filter((x) => !x.blackList).forEach((x) => { if (tod.checked) C.sel.add(x.id); else C.sel.delete(x.id); }); r.querySelectorAll("[data-blck]").forEach((k) => { if (!k.disabled) k.checked = C.sel.has(k.getAttribute("data-blck")); }); this.atualizarSel(r); };
      on("[data-blord]", () => { const C = this.cid; C.ord = C.ord === "asc" ? "desc" : C.ord === "desc" ? "" : "asc"; this.render(); });
      on("[data-blcf]", (b) => { this.cid.filtro = b.getAttribute("data-blcf"); this.cid.lim = 300; this.render(); });
      on("[data-blcmais]", () => { this.cid.lim = (this.cid.lim || 300) + 300; this.render(); });
      on("[data-blnf]", (b) => { this.nr.filtro = b.getAttribute("data-blnf"); this.nr.lim = 300; this.render(); });
      on("[data-blnmais]", () => { this.nr.lim = (this.nr.lim || 300) + 300; this.render(); });
      on("[data-blnxls]", () => this.baixarNR());
      on("[data-blnatual]", () => this.carregarNR(true));
      on("[data-blnabrir]", (b) => { const x = (this.nr.itens || []).find((y) => y.id === b.getAttribute("data-blnabrir")); if (x) { this.abrir({ id: x.id, name: x.name, cpf: x.cpf, cnpj: x.cnpj }); window.scrollTo({ top: 0, behavior: "smooth" }); } });
      // Filtros por texto: repinta mantendo o cursor no campo.
      [["#bl-nq", this.nr], ["#bl-cq", this.cid]].forEach(([sel, st]) => {
        const inp = r.querySelector(sel); if (!inp) return;
        let tm = null;
        inp.oninput = () => { clearTimeout(tm); tm = setTimeout(() => { st.q = inp.value; st.lim = 300; const pos = inp.selectionStart; this.render(); const n = this.raiz().querySelector(sel); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} } }, 250); };
      });
      on("[data-blcabrir]", (b) => { const x = (this.cid.rel || []).find((y) => y.id === b.getAttribute("data-blcabrir")); if (x) { this.aba = "cliente"; this.abrir({ id: x.id, name: x.name, cpf: x.cpf, cnpj: x.cnpj }); window.scrollTo({ top: 0, behavior: "smooth" }); } });
      const cf = r.querySelector("#bl-cform");
      if (cf) cf.onsubmit = (e) => { e.preventDefault(); this.gerarCidade(this.normCidade(r.querySelector("#bl-cidade").value)); };
      this.ligarCidades(r);
      this.ligarBusca(r);
      on("[data-blsair]", () => this.retirar());
      on("[data-bllimpar]", () => this.limpar());
      on("[data-blhist]", (b) => { const h = this.hist.find((x) => x.id === b.getAttribute("data-blhist")); if (h) this.abrir(h); });
      on("[data-blaba]", (b) => { this.aba = b.getAttribute("data-blaba"); if (this.aba === "cliente" && !this.atual && this._voltar) { const v = this._voltar; this._voltar = null; return this.abrir(v); } if (this.aba === "cidade" && !this.cid.cidades) this.carregarCidades(); else if (this.aba === "nr" && (!this.nr.itens || Date.now() - this.nr.em > 6e5)) this.carregarNR(); else this.render(); if (this.aba === "nr") return; const vazio = this.aba === "cidade" ? !Array.isArray(this.cid.rel) : !this.atual; const t = this.raiz().querySelector(this.aba === "cidade" ? "#bl-cidade" : "#bl-txt"); if (t && vazio) t.focus(); });
    },

    // Marcar não repinta a tabela (mantém a rolagem): só o contador do botão e o "marcar todos".
    atualizarSel(r) {
      const C = this.cid, marc = this.visCidade().filter((x) => !x.blackList), n = marc.filter((x) => C.sel.has(x.id)).length;
      const bt = r.querySelector("[data-blcgravar]"); if (bt) { bt.disabled = !n; bt.textContent = "⛔ Gravar na black list" + (n ? ` (${n})` : ""); }
      const t = r.querySelector("[data-blcktodos]"); if (t) { t.checked = marc.length > 0 && n === marc.length; t.indeterminate = n > 0 && n < marc.length; }
    },
    limpar() {
      if (this.aba === "nr") { this.nr.filtro = ""; this.nr.q = ""; return this.render(); }
      if (this.aba === "cidade") { const C = this.cid; if (C.rodando) C.cancelar = true; C.cidade = ""; C.rel = null; C.filtro = ""; }
      else { this.atual = null; this.busca = ""; this.resultados = null; }
      this.render();
      const t = this.raiz() && this.raiz().querySelector(this.aba === "cidade" ? "#bl-cidade" : "#bl-txt"); if (t) t.focus();
    },
    async gravar(itens) {
      const novo = { itens, por: usuario(), em: new Date().toISOString() };
      await DadosNucleo.gravarSetting(CHAVE, novo);
      this.lista = novo;
    },
    async incluir() {
      const c = this.atual && this.atual.cli; if (!c || !podeEditar()) return;
      const motivo = (prompt("Motivo para incluir " + c.name + " na black list:") || "").trim();
      if (motivo.length < 5) return toast("Escreva o motivo (pelo menos 5 letras).", "warning");
      try {
        await this.carregarLista();
        await this.gravar((this.lista.itens || []).filter((x) => String(x.customerId) !== String(c.id)).concat({ customerId: String(c.id), nome: c.name, doc: so(c.cpf) || so(c.cnpj), motivo: motivo.slice(0, 300), por: usuario(), em: new Date().toISOString() }));
        toast("Cliente incluído na black list."); this.nr.em = 0;
        this.abrir(c);
      } catch (e) { toast("Não foi possível salvar: " + (e.message || e), "error"); }
    },
    async retirar() {
      const c = this.atual && this.atual.cli; if (!c || !podeEditar()) return;
      if (!confirm("Retirar " + c.name + " da black list?")) return;
      try {
        await this.carregarLista();
        await this.gravar((this.lista.itens || []).filter((x) => String(x.customerId) !== String(c.id)));
        toast("Cliente retirado da black list."); this.nr.em = 0;
        this.abrir(c);
      } catch (e) { toast("Não foi possível salvar: " + (e.message || e), "error"); }
    },

    async init() {
      const r = this.raiz(); if (!r) return;
      const voltar = this.restaurarEstado();
      if (!this.lista.em) await this.carregarLista();
      if (!this.aba) this.aba = "nr";
      if (voltar) { this.busca = voltar.name; if (this.aba === "cliente") { this.abrir(voltar); return; } this.atual = null; this._voltar = voltar; }
      if (this.aba === "nr") this.carregarNR(); else this.render();
      const t = r.querySelector("#bl-txt"); if (t && !this.atual) t.focus();
    }
  };

  // 14/12/2026: SDR › Reativação de carteira usa as mesmas contas e o mesmo cache por cidade.
  App.util = { esc, doc, brl, toast, usuario, carregando, progresso, guardarScore, barraSc, faixaSc, lotesTxt, COR, VER };
  window.BlackListApp = App;
  document.addEventListener("tabChanged", (e) => { if (e.detail === "comercial-black-list") App.init(); });
})();
