/* Mapa de processos (21/12/2026): como o Integra funciona por dentro, módulo a módulo. Cada processo mostra o caminho
   que o operador e o sistema percorrem (etapas por tipo: operador, sistema, automação, decisão, documento, envio,
   integração, fim), as rotinas automáticas, os documentos, as integrações e as travas.
   - Base: js/nucleo/mapa-processos-base.js (window.MAPA_PROCESSOS_BASE), levantada do código.
   - Ajustes e liberações: setting "mapa_processos" (configuracoes settings/mapa_processos). Só o ADMINISTRADOR PRINCIPAL
     edita e libera; administradores veem tudo; os demais veem só o módulo ou processo liberado para o e-mail deles.
   - v1.0.2966: o fluxo é desenhado no padrão do "Desenho do fluxo" da Base de conhecimento (início, etapas, losango de
     decisão com os caminhos Sim e Não, setas em SVG) e a navegação é por pesquisa e filtros (sem abas). */
(function () {
  "use strict";
  const SETTING = "mapa_processos";
  const FILTROS_KEY = "mp-filtros";
  const TIPOS = {
    operador: { nome: "Operador", ic: "👤", cor: "#1d4ed8", fundo: "#eff6ff" },
    sistema: { nome: "Sistema", ic: "⚙️", cor: "#475569", fundo: "#f8fafc" },
    automacao: { nome: "Automação", ic: "⏱️", cor: "#7c3aed", fundo: "#f5f3ff" },
    decisao: { nome: "Decisão", ic: "🔀", cor: "#b45309", fundo: "#fffbeb" },
    documento: { nome: "Documento", ic: "📄", cor: "#0891b2", fundo: "#ecfeff" },
    envio: { nome: "Envio", ic: "✉️", cor: "#15803d", fundo: "#f0fdf4" },
    integracao: { nome: "Integração", ic: "🔗", cor: "#0369a1", fundo: "#f0f9ff" },
    cliente: { nome: "Ação do cliente", ic: "🙋", cor: "#c2410c", fundo: "#fff7ed" },
    externo: { nome: "Terceiro", ic: "🏛️", cor: "#44403c", fundo: "#f5f5f4" },
    fim: { nome: "Fim", ic: "🏁", cor: "#334155", fundo: "#f1f5f9" }
  };
  const GATILHO = { manual: "👤 Manual", rotina: "⏱️ Rotina", evento: "⚡ Evento" };
  const CONTEM = ["decisao", "documento", "envio", "automacao", "integracao", "cliente", "externo"];
  // Quem age em cada etapa (v1.0.2967).
  const AGE = { interno: "👤 Ação interna (operador)", sistema: "⚙️ Sistema", cliente: "🙋 Ação do cliente", terceiro: "🏛️ Terceiro" };
  const ATOR = { operador: "interno", cliente: "cliente", externo: "terceiro", sistema: "sistema", automacao: "sistema", documento: "sistema", envio: "sistema", integracao: "sistema" };
  // Ligações entre processos.
  const LIG = { dispara: "Dispara", depende: "Depende de", compartilha: "Compartilha com", substitui: "Substitui" };
  const SIT = { ligado: "🔗 Ligado a outros processos", solto: "⚪ Solto (sem ligação)", aguardando: "⏳ Aguardando decisão" };
  const COR_SETA = { segue: "#64748b", sim: "#16a34a", nao: "#dc2626" };
  // Texto do "não" que indica que o caminho para ali (sem destino escolhido).
  const PARA_AQUI = /(bloque|cancel|encerr|interromp|impede|recus|abort|barra |n[aã]o (envia|grava|segue|gera|libera|avan[cç]a|prossegue|deixa|permite|aceita|sai)|nada (é|e) (enviado|gravado|feito)|n[aã]o h[aá] envio|fica parado|devolve com erro|mostra erro|exibe erro|erro)/i;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const semAcento = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const clone = (o) => JSON.parse(JSON.stringify(o == null ? null : o));
  const dataCurta = (v) => { const d = new Date(v); return isNaN(d) ? "" : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" }); };
  const fn = (nome) => { try { return typeof window[nome] === "function" && !!window[nome](); } catch (e) { return false; } };
  const ehPrincipal = () => fn("crmAdminPrincipal");
  const ehAdmin = () => ehPrincipal() || fn("crmAdminCadastrado") || fn("isCrmSuperAdmin");
  const eu = () => { const u = (window.AppState && AppState.currentUser) || {}; return { email: String(u.email || "").toLowerCase(), nome: u.name || u.nome || u.email || "" }; };
  const toast = (t, tipo) => { if (typeof window.showToast === "function") window.showToast(t, tipo || "success"); else if (typeof window.mostrarToast === "function") window.mostrarToast(t, tipo || "success"); };
  const confirmar = (m) => (typeof window.mouraConfirm === "function" ? window.mouraConfirm(m) : Promise.resolve(false));
  const avisar = (m) => (typeof window.mouraAlert === "function" ? window.mouraAlert(m) : Promise.resolve(console.warn(m)));
  const nomeInteg = (s) => String(s || "").split(" (")[0].trim();
  const cssEsc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/"/g, '\\"'));

  const ESTILO = `
  #mapa-processos-root { max-width: 1320px; }
  .mp-topo { background:#fff; border:1px solid #e5e7eb; border-radius:12px; padding:16px 18px; margin-bottom:14px; }
  .mp-topo h2 { margin:0; color:#105436; font-size:1.3rem; }
  .mp-topo > p { margin:4px 0 0; color:#64748b; font-size:.85rem; }
  .mp-kpis { display:grid; grid-template-columns:4fr 4fr 3fr; gap:12px; margin-top:12px; }
  .mp-kgrp { background:#fff; border:1px solid #e5e7eb; border-radius:12px; padding:8px 10px 10px; min-width:0; }
  .mp-kgrp-t { font-size:.72rem; font-weight:800; color:#105436; margin:0 2px 6px; }
  .mp-kgrp-c { display:grid; gap:6px; }
  .mp-kpi { background:#f4f7f5; border:1px solid #dbe7df; border-radius:10px; padding:7px 10px; min-width:0; }
  .mp-kpi span { display:block; line-height:1.2; }
  @media (max-width:1100px) { .mp-kpis { grid-template-columns:1fr; } }
  .mp-kpi b { display:block; font-size:1.2rem; color:#105436; } .mp-kpi span { font-size:.7rem; color:#475569; font-weight:700; text-transform:uppercase; letter-spacing:.03em; }
  .mp-filtros { display:grid; grid-template-columns:repeat(auto-fill,minmax(165px,1fr)); gap:8px; align-items:end; margin-top:14px; }
  .mp-filtros .mp-f-q { grid-column:span 2; }
  .mp-f { display:flex; flex-direction:column; gap:3px; font-size:.68rem; font-weight:800; color:#475569; text-transform:uppercase; letter-spacing:.03em; min-width:0; }
  .mp-f input, .mp-f select { border:1px solid #cbd5e1; border-radius:8px; padding:8px 10px; font-size:.86rem; font-family:inherit; text-transform:none; letter-spacing:0; font-weight:400; color:#0f172a; background:#fff; min-width:0; width:100%; box-sizing:border-box; }
  .mp-f select.is-on, .mp-f input.is-on { border-color:#105436; box-shadow:0 0 0 2px rgba(16,84,54,.15); background:#f4faf6; }
  .mp-limpar { border:1px solid #cbd5e1; background:#fff; border-radius:8px; padding:8px 12px; font-size:.8rem; font-weight:700; cursor:pointer; color:#334155; white-space:nowrap; }
  .mp-limpar:disabled { opacity:.45; cursor:default; }
  .mp-res-cab { display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin:0 0 10px; color:#334155; font-size:.9rem; }
  .mp-grp { background:#fff; border:1px solid #e5e7eb; border-radius:12px; margin-bottom:12px; overflow:hidden; }
  .mp-grp-cab { display:flex; justify-content:space-between; align-items:center; gap:10px; padding:10px 14px; background:#f4f7f5; border-bottom:1px solid #e5e7eb; color:#105436; font-weight:800; font-size:.92rem; }
  .mp-grp-cab small { color:#475569; font-weight:700; }
  .mp-row { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:12px; align-items:center; padding:10px 14px; border-top:1px solid #f1f5f9; cursor:pointer; }
  .mp-row:first-of-type { border-top:0; }
  .mp-row:hover, .mp-row:focus { background:#f8fbf9; outline:none; }
  .mp-row b { display:block; color:#0f172a; font-size:.9rem; }
  .mp-row span.mp-obj { display:block; color:#64748b; font-size:.78rem; margin-top:2px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .mp-selos { display:flex; flex-wrap:wrap; gap:5px; justify-content:flex-end; }
  .mp-selo { border-radius:999px; padding:2px 8px; font-size:.68rem; font-weight:800; background:#f1f5f9; color:#334155; white-space:nowrap; }
  .mp-selo.is-gat { background:#105436; color:#fff; } .mp-selo.is-aj { background:#fef3c7; color:#92400e; } .mp-selo.is-novo { background:#dbeafe; color:#1e40af; }
  .mp-vazio { background:#fff; border:1px dashed #cbd5e1; border-radius:12px; padding:30px; text-align:center; color:#64748b; }
  .mp-fluxo-cab { background:#fff; border:1px solid #e5e7eb; border-radius:12px; padding:14px 16px; margin-bottom:12px; display:flex; justify-content:space-between; gap:12px; align-items:flex-start; flex-wrap:wrap; }
  .mp-fluxo-cab h3 { margin:6px 0 4px; color:#105436; font-size:1.15rem; } .mp-fluxo-cab p { margin:0 0 6px; color:#475569; font-size:.86rem; }
  .mp-meta { font-size:.78rem; color:#475569; } .mp-meta b { color:#1f2937; }
  .mp-acoes { display:flex; gap:8px; flex-wrap:wrap; }
  .mp-corpo { display:grid; grid-template-columns:minmax(0,1fr) 300px; gap:14px; align-items:start; }
  @media (max-width: 1100px) { .mp-corpo { grid-template-columns:1fr; } }
  .mp-lado { display:flex; flex-direction:column; gap:12px; }
  .mp-box { background:#fff; border:1px solid #e5e7eb; border-radius:12px; padding:12px 14px; }
  .mp-box h5 { margin:0 0 8px; color:#105436; font-size:.8rem; text-transform:uppercase; letter-spacing:.03em; }
  .mp-box ul { margin:0; padding-left:18px; font-size:.82rem; color:#334155; } .mp-box li { margin-bottom:4px; }
  .mp-box details summary { cursor:pointer; font-size:.8rem; font-weight:700; color:#475569; }
  .mp-box code { font-size:.72rem; background:#f1f5f9; padding:1px 4px; border-radius:4px; word-break:break-all; }
  .mp-leg { display:flex; flex-wrap:wrap; gap:6px; justify-content:center; margin:0 0 12px; }
  .mp-leg span { font-size:.68rem; font-weight:700; border-radius:999px; padding:2px 8px; border:1px solid; }
  /* Desenho do fluxo (mesma linguagem do "Desenho do fluxo" da Base de conhecimento) */
  .mp-fx { background:#f8fafc; border:1px solid #e2e8f0; border-radius:12px; padding:14px 8px; }
  .mp-fx h5 { margin:0 0 8px; text-align:center; color:#334155; font-size:.9rem; }
  .mp-fx-scroll { overflow-x:auto; }
  .mp-fx-in { position:relative; width:max-content; margin:0 auto; padding:0 46px; }
  .mp-fx-svg { position:absolute; left:0; top:0; pointer-events:none; overflow:visible; }
  .mp-fx-row { display:grid; grid-template-columns:190px 250px 190px; column-gap:36px; align-items:center; margin-bottom:34px; position:relative; }
  .mp-fx-row:last-child { margin-bottom:4px; }
  .mp-fx-c { display:flex; justify-content:center; }
  .mp-fx-n { width:250px; box-sizing:border-box; padding:8px 12px 9px; text-align:center; font-size:.8rem; color:#0f172a; border:2px solid #94a3b8; background:#fff; border-radius:6px; position:relative; cursor:pointer; transition:box-shadow .12s; }
  .mp-fx-n small { display:block; font-size:.62rem; font-weight:800; text-transform:uppercase; letter-spacing:.04em; margin-bottom:2px; }
  .mp-fx-n .mp-fx-tx { font-weight:600; line-height:1.3; }
  .mp-fx-n .mp-fx-dt { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; font-size:.7rem; color:#64748b; margin-top:3px; line-height:1.3; }
  .mp-fx-n .num, .mp-fx-dz .num { position:absolute; left:-10px; top:-10px; background:#0f172a; color:#fff; border-radius:99px; font-size:.62rem; font-weight:700; width:20px; height:20px; line-height:20px; text-align:center; z-index:2; }
  .mp-fx-n:hover { box-shadow:0 0 0 3px #e2e8f0; }
  .mp-fx-n.on { box-shadow:0 0 0 4px #bbf7d0; }
  .mp-fx-n.ini, .mp-fx-n.fim { border-radius:999px; padding:9px 16px; cursor:default; }
  .mp-fx-n.ini { border-color:#16a34a; background:#f0fdf4; width:210px; }
  .mp-fx-n.fim { border-color:#475569; background:#f1f5f9; width:230px; cursor:pointer; }
  .mp-fx-n.documento { border-radius:4px 4px 45% 45% / 4px 4px 14px 14px; padding-bottom:16px; }
  .mp-fx-n.automacao { border-style:dashed; }
  .mp-fx-n.integracao { border-left-width:8px; border-right-width:8px; }
  .mp-fx-n.destaque { outline:3px solid #fde047; outline-offset:2px; }
  .mp-fx-n.cliente { border-radius:22px 22px 6px 6px; border-width:3px; }
  .mp-fx-n.externo { border-style:double; border-width:4px; }
  .mp-fx-lig { display:flex; flex-wrap:wrap; gap:4px; justify-content:center; margin-top:6px; }
  .mp-ir { display:inline-block; border:1px solid #a7f3d0; background:#ecfdf5; color:#065f46; border-radius:99px; padding:1px 9px; font-size:.66rem; font-weight:800; cursor:pointer; text-decoration:none; max-width:230px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .mp-ir:hover { background:#d1fae5; border-color:#059669; }
  .mp-ir.off { cursor:default; background:#f1f5f9; border-color:#e2e8f0; color:#64748b; }
  .mp-selo.is-lig { background:#d1fae5; color:#065f46; } .mp-selo.is-solto { background:#f1f5f9; color:#64748b; border:1px dashed #94a3b8; } .mp-selo.is-agu { background:#fef9c3; color:#854d0e; }
  .mp-pend { background:#fefce8; border:1px solid #fde047; border-radius:12px; padding:10px 14px; color:#713f12; font-size:.84rem; }
  .mp-pend b { display:block; font-size:.74rem; text-transform:uppercase; letter-spacing:.03em; margin-bottom:3px; }
  .mp-ligs h6 { margin:8px 0 4px; font-size:.68rem; text-transform:uppercase; letter-spacing:.04em; color:#475569; }
  .mp-ligs h6:first-of-type { margin-top:0; }
  .mp-ligs .mp-lig-it { margin-bottom:6px; font-size:.78rem; color:#475569; } .mp-ligs .mp-lig-it .mp-ir { max-width:100%; font-size:.72rem; }
  .mp-ed-ligs .mp-ed-lig { display:grid; grid-template-columns:minmax(0,2fr) 150px minmax(0,2fr) auto; gap:6px; margin-bottom:6px; }
  .mp-ed-ligs select, .mp-ed-ligs input { width:100%; box-sizing:border-box; border:1px solid #cbd5e1; border-radius:6px; padding:6px 8px; font-size:.82rem; font-family:inherit; }
  .mp-fx-dz { width:250px; height:132px; position:relative; cursor:pointer; }
  .mp-fx-dz::before { content:""; position:absolute; inset:0; background:#d97706; clip-path:polygon(50% 0, 100% 50%, 50% 100%, 0 50%); }
  .mp-fx-dz::after { content:""; position:absolute; inset:3px 5px; background:#fef3c7; clip-path:polygon(50% 0, 100% 50%, 50% 100%, 0 50%); }
  .mp-fx-dz:hover::before { background:#b45309; } .mp-fx-dz.on::before { background:#16a34a; }
  .mp-fx-dz.destaque::before { background:#ca8a04; }
  .mp-fx-dz > div { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:150px; text-align:center; font-size:.72rem; font-weight:700; color:#78350f; line-height:1.25; z-index:1; display:-webkit-box; -webkit-line-clamp:5; -webkit-box-orient:vertical; overflow:hidden; }
  .mp-fx-dz .num { left:112px; top:-12px; }
  .mp-fx-lado { box-sizing:border-box; width:190px; border:2px solid; border-radius:10px; padding:6px 9px 7px; font-size:.74rem; line-height:1.3; position:relative; }
  .mp-fx-lado b { display:block; font-size:.62rem; text-transform:uppercase; letter-spacing:.05em; margin-bottom:2px; }
  .mp-fx-lado.sim { border-color:#16a34a; background:#f0fdf4; color:#14532d; }
  .mp-fx-lado.nao { border-color:#dc2626; background:#fef2f2; color:#7f1d1d; }
  .mp-fx-lado .mp-fx-para { display:inline-block; margin-top:5px; font-size:.64rem; font-weight:800; border-radius:99px; padding:1px 8px; background:#fee2e2; color:#991b1b; }
  .mp-fx-lado.sim .mp-fx-para { background:#dcfce7; color:#166534; }
  .mp-fx-det { margin-top:12px; background:#fff; border:1px solid #e2e8f0; border-radius:10px; padding:10px 12px; font-size:.84rem; color:#334155; }
  .mp-fx-det h6 { margin:0 0 4px; font-size:.7rem; text-transform:uppercase; letter-spacing:.04em; }
  .mp-fx-det .mp-ramos { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:8px; }
  .mp-fx-det .mp-ramo { border-radius:8px; padding:6px 9px; font-size:.78rem; } .mp-fx-det .mp-ramo b { display:block; font-size:.66rem; text-transform:uppercase; }
  .mp-fx-det .mp-ramo.sim { background:#dcfce7; color:#14532d; } .mp-fx-det .mp-ramo.nao { background:#fee2e2; color:#7f1d1d; }
  /* Edição */
  .mp-etapas { background:#fff; border:1px solid #e5e7eb; border-radius:12px; padding:16px; }
  .mp-ed-etapa { display:grid; grid-template-columns:32px 140px 1fr auto; gap:6px; align-items:start; background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:8px; margin-bottom:8px; }
  .mp-ed-etapa.foco { border-color:#16a34a; box-shadow:0 0 0 3px #bbf7d0; }
  .mp-ed-etapa .mp-ed-n { background:#0f172a; color:#fff; border-radius:99px; width:24px; height:24px; line-height:24px; text-align:center; font-size:.72rem; font-weight:700; margin-top:4px; }
  .mp-ed-etapa select, .mp-ed-etapa input, .mp-ed-cab input, .mp-ed-cab textarea, .mp-ed-cab select { width:100%; box-sizing:border-box; border:1px solid #cbd5e1; border-radius:6px; padding:6px 8px; font-size:.82rem; font-family:inherit; }
  .mp-ed-etapa .mp-ed-campos { display:flex; flex-direction:column; gap:5px; }
  .mp-ed-etapa .mp-ed-lin { display:grid; grid-template-columns:1fr 1fr; gap:6px; }
  .mp-ed-etapa .mp-ed-lin label { font-size:.68rem; font-weight:800; color:#475569; display:flex; flex-direction:column; gap:2px; }
  .mp-ed-etapa .mp-ed-bts { display:flex; flex-direction:column; gap:4px; }
  .mp-ed-etapa .mp-ed-bts button { border:1px solid #cbd5e1; background:#fff; border-radius:6px; padding:3px 8px; cursor:pointer; font-size:.8rem; }
  .mp-ed-cab { display:grid; grid-template-columns:1fr 1fr; gap:8px; width:100%; }
  .mp-ed-cab label { display:flex; flex-direction:column; gap:3px; font-size:.72rem; font-weight:800; color:#475569; text-transform:uppercase; }
  .mp-ed-cab .mp-full { grid-column:1 / -1; }
  /* Liberações */
  .mp-lib-mod { background:#fff; border:1px solid #e5e7eb; border-radius:12px; padding:12px 14px; margin-bottom:10px; }
  .mp-lib-mod h4 { margin:0 0 8px; color:#105436; font-size:.95rem; display:flex; justify-content:space-between; gap:10px; align-items:center; }
  .mp-lib-pessoas { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
  .mp-pessoa { background:#ecfdf5; border:1px solid #bbf7d0; color:#14532d; border-radius:999px; padding:2px 4px 2px 10px; font-size:.75rem; font-weight:700; display:inline-flex; align-items:center; gap:4px; }
  .mp-pessoa button { border:0; background:transparent; cursor:pointer; color:#991b1b; font-weight:800; }
  .mp-lib-add { display:flex; gap:6px; } .mp-lib-add select { border:1px solid #cbd5e1; border-radius:6px; padding:5px 8px; font-size:.8rem; max-width:280px; }
  .mp-lib-mod details { margin-top:8px; } .mp-lib-mod details summary { cursor:pointer; font-size:.8rem; font-weight:700; color:#475569; }
  .mp-lib-proc { display:flex; justify-content:space-between; gap:10px; align-items:center; padding:6px 0; border-top:1px dashed #e2e8f0; font-size:.82rem; flex-wrap:wrap; }
  .mp-resumo { color:#475569; font-size:.86rem; margin:0 0 12px; }
  /* Ramificação: processos da pesquisa ligados entre si (22/12/2026) */
  .mp-rm { background:#fff; border:1px solid #e5e7eb; border-radius:12px; padding:12px 14px; margin-bottom:14px; }
  .mp-rm-top { display:flex; justify-content:space-between; gap:10px; flex-wrap:wrap; align-items:center; margin-bottom:8px; }
  .mp-rm-top h4 { margin:0; color:#105436; font-size:.98rem; }
  .mp-rm-leg { display:flex; gap:12px; flex-wrap:wrap; font-size:.72rem; color:#475569; align-items:center; }
  .mp-rm-leg i { display:inline-block; width:22px; height:0; border-top:2px solid; vertical-align:middle; margin-right:4px; }
  .mp-rm-bloco { border:1px solid #eef2f7; border-radius:10px; margin-top:10px; background:#fbfdfc; }
  .mp-rm-cab { font-size:.76rem; font-weight:800; color:#334155; padding:7px 10px; border-bottom:1px solid #eef2f7; text-transform:uppercase; letter-spacing:.03em; }
  .mp-rm-scroll { overflow-x:auto; }
  .mp-rm-in { position:relative; display:inline-block; min-width:100%; padding:14px 10px; box-sizing:border-box; }
  .mp-rm-svg { position:absolute; left:0; top:0; pointer-events:none; overflow:visible; }
  .mp-rm-svg path { transition:opacity .15s; } .mp-rm-svg path.cp { opacity:0; } .mp-rm-svg.foco path { opacity:.12; } .mp-rm-svg.foco path.cp { opacity:0; } .mp-rm-svg.foco path.on { opacity:1; stroke-width:2.6; }
  .mp-rm-cols { position:relative; display:flex; gap:64px; align-items:flex-start; }
  .mp-rm-col { display:flex; flex-direction:column; gap:12px; }
  .mp-rm-n { position:relative; z-index:1; width:210px; box-sizing:border-box; background:#fff; border:2px solid #105436; border-radius:10px; padding:7px 10px; cursor:pointer; font-size:.8rem; line-height:1.25; }
  .mp-rm-n:hover, .mp-rm-n:focus { box-shadow:0 0 0 3px #bbf7d0; outline:none; }
  .mp-rm-n b { display:block; color:#0f172a; }
  .mp-rm-n small { display:block; color:#64748b; font-size:.68rem; margin-top:2px; }
  .mp-rm-n.fora { border-style:dashed; border-color:#94a3b8; background:#f8fafc; }
  .mp-rm-n.fora b { color:#475569; }
  .mp-rm-selo { display:inline-block; font-size:.6rem; font-weight:800; border-radius:99px; padding:0 6px; margin-top:4px; background:#e2e8f0; color:#475569; }
  .mp-rm-solto { margin-top:10px; font-size:.8rem; color:#475569; }
  .mp-rm-solto .mp-ir { margin:3px 4px 0 0; }
  `;

  const FILTRO_VAZIO = { q: "", mod: "", gat: "", tem: "", integ: "", sit: "", age: "", ver: "processos" };

  const App = {
    procAberto: "",
    etapaSel: -1,
    editando: null,
    F: Object.assign({}, FILTRO_VAZIO),
    cfg: { alterados: {}, novos: {}, liberacoes: { modulos: {}, processos: {} } },
    carregou: false,

    base() { return window.MAPA_PROCESSOS_BASE || { modulos: [], rotinas: [] }; },

    async init() {
      const root = document.getElementById("mapa-processos-root");
      if (!root) return;
      if (!document.getElementById("mp-css")) { const st = document.createElement("style"); st.id = "mp-css"; st.textContent = ESTILO; document.head.appendChild(st); }
      if (!this.carregou) {
        try { const s = JSON.parse(sessionStorage.getItem(FILTROS_KEY) || "null"); if (s && typeof s === "object") this.F = Object.assign({}, FILTRO_VAZIO, s); } catch (e) { /* sem filtros guardados */ }
        root.innerHTML = '<div class="mp-vazio">Carregando o mapa de processos…</div>';
        await this.lerCfg(); this.carregou = true;
        let t = null;
        window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(() => { this.desenharSetas(); this.desenharRamo(); }, 120); });
      }
      this.render();
    },

    async lerCfg() {
      try {
        if (window.DadosNucleo && typeof DadosNucleo.lerSetting === "function") {
          const snap = await DadosNucleo.lerSetting(SETTING);
          const d = snap && (typeof snap.exists === "function" ? (snap.exists() ? snap.data() : null) : snap);
          if (d && typeof d === "object") this.cfg = this.normCfg(d);
        }
      } catch (e) { console.warn("[mapa-processos] leitura", e); }
    },
    normCfg(d) {
      const c = clone(d) || {};
      c.alterados = c.alterados && typeof c.alterados === "object" ? c.alterados : {};
      c.novos = c.novos && typeof c.novos === "object" ? c.novos : {};
      c.liberacoes = c.liberacoes && typeof c.liberacoes === "object" ? c.liberacoes : {};
      c.liberacoes.modulos = c.liberacoes.modulos || {};
      c.liberacoes.processos = c.liberacoes.processos || {};
      return c;
    },
    // Relê antes de gravar e aplica só a mudança (não perde gravação feita em outra janela).
    async gravar(mudar) {
      if (!ehPrincipal()) { await avisar("Só o ADMINISTRADOR PRINCIPAL altera o mapa de processos."); return false; }
      await this.lerCfg();
      const novo = this.normCfg(this.cfg);
      mudar(novo);
      const quem = eu();
      novo.atualizadoPor = quem.nome; novo.atualizadoPorEmail = quem.email; novo.atualizadoEm = new Date().toISOString();
      try {
        await DadosNucleo.gravarSetting(SETTING, novo);
        this.cfg = novo; this.limparCache();
        return true;
      } catch (e) {
        await avisar("Não consegui gravar: " + ((e && e.message) || e));
        return false;
      }
    },

    // Etapas com id estável (e1, e2…) para ligar os caminhos (Depois / Se SIM / Se NÃO vai para).
    normEtapas(L) { return (L || []).map((e, i) => Object.assign({}, e, { id: e.id || "e" + (i + 1) })); },
    // Módulos com os ajustes e os processos novos aplicados.
    modulos() {
      if (this._mods) return this._mods;
      this._mods = (this.base().modulos || []).map((m) => {
        const procs = (m.processos || []).map((p) => {
          const aj = this.cfg.alterados[p.id];
          return aj ? Object.assign({}, p, aj, { _ajustado: true }) : Object.assign({}, p);
        }).filter((p) => !p.removido);
        (this.cfg.novos[m.id] || []).forEach((p) => {
          const aj = this.cfg.alterados[p.id];
          const x = aj ? Object.assign({}, p, aj) : Object.assign({}, p);
          if (!x.removido) procs.push(Object.assign(x, { _novo: true }));
        });
        procs.forEach((p) => { p.etapas = this.normEtapas(p.etapas); p._modulo = m.id; });
        return Object.assign({}, m, { processos: procs });
      });
      return this._mods;
    },
    limparCache() { this._mods = null; this._vis = null; this._rede = null; },
    // O que a pessoa pode ver: administradores veem tudo; os demais, o que foi liberado para o e-mail dela.
    visiveis() {
      if (this._vis) return this._vis;
      this._vis = this.calcVisiveis();
      return this._vis;
    },
    calcVisiveis() {
      const todos = this.modulos();
      if (ehAdmin()) return todos;
      const mail = eu().email;
      const L = this.cfg.liberacoes;
      const tem = (lista) => Array.isArray(lista) && lista.map((x) => String(x).toLowerCase()).indexOf(mail) >= 0;
      return todos.map((m) => {
        if (tem(L.modulos[m.id])) return m;
        const procs = m.processos.filter((p) => tem(L.processos[p.id]));
        return procs.length ? Object.assign({}, m, { processos: procs }) : null;
      }).filter(Boolean);
    },
    // Rede de ligações entre processos (saídas declaradas + etapas que continuam em outro processo; chegadas calculadas).
    calcRede() {
      const nomes = {}, saidas = {}, chegadas = {};
      const mods = this.modulos();
      mods.forEach((m) => m.processos.forEach((p) => { nomes[p.id] = { nome: p.nome, mod: m.nome, icone: m.icone || "" }; }));
      const add = (de, para, tipo, texto) => {
        if (!para || para === de || !nomes[para]) return;
        saidas[de] = saidas[de] || []; chegadas[para] = chegadas[para] || [];
        if (saidas[de].some((x) => x.para === para && x.tipo === tipo)) return;
        saidas[de].push({ para, tipo, texto: texto || "" });
        chegadas[para].push({ de, tipo, texto: texto || "" });
      };
      mods.forEach((m) => m.processos.forEach((p) => {
        (p.ligacoes || []).forEach((l) => add(p.id, l.para, LIG[l.tipo] ? l.tipo : "dispara", l.texto));
        (p.etapas || []).forEach((e, i) => { if (e.processo) add(p.id, e.processo, "dispara", "Etapa " + (i + 1) + ": " + (e.texto || "")); });
      }));
      return { nomes, saidas, chegadas };
    },
    rede() { if (!this._rede) this._rede = this.calcRede(); return this._rede; },
    situacao(p) {
      if (p.pendencia) return "aguardando";
      const R = this.rede();
      return (R.saidas[p.id] || []).length || (R.chegadas[p.id] || []).length ? "ligado" : "solto";
    },
    atores(p) { const s = {}; (p.etapas || []).forEach((e) => { const a = e.ator || ATOR[e.tipo]; if (a) s[a] = 1; }); return s; },
    // Botão que leva a outro processo (sem acesso: só o nome).
    irHtml(id, prefixo) {
      const n = this.rede().nomes[id]; if (!n) return "";
      const pode = !!this.acharProc(id);
      return `<span class="mp-ir${pode ? "" : " off"}"${pode ? ` data-mp-ir="${esc(id)}" role="button" tabindex="0"` : ""} title="${esc(n.mod + " › " + n.nome)}">${esc(prefixo || "")}${esc(n.nome)}</span>`;
    },
    acharProc(id) {
      for (const m of this.visiveis()) { const p = m.processos.find((x) => x.id === id); if (p) return { m, p }; }
      return null;
    },

    // ---------- Filtros ----------
    combina(p, ignorar) {
      const F = this.F;
      if (ignorar !== "gat" && F.gat && (p.gatilho || "manual") !== F.gat) return false;
      if (ignorar !== "tem" && F.tem && !(p.etapas || []).some((e) => e.tipo === F.tem) && !(F.tem === "documento" && (p.documentos || []).length) && !(F.tem === "integracao" && (p.integracoes || []).length) && !(F.tem === "automacao" && (p.automacoes || []).length)) return false;
      if (ignorar !== "integ" && F.integ && !(p.integracoes || []).some((i) => nomeInteg(i) === F.integ)) return false;
      if (ignorar !== "sit" && F.sit && this.situacao(p) !== F.sit) return false;
      if (ignorar !== "age" && F.age && !this.atores(p)[F.age]) return false;
      if (!F.q) return true;
      const txt = semAcento([p.nome, p.objetivo, p.onde, p.quem].concat((p.etapas || []).map((e) => [e.texto, e.detalhe, e.sim, e.nao].join(" ")), p.documentos || [], p.integracoes || [], p.travas || [], p.automacoes || []).join(" "));
      return semAcento(F.q).split(/\s+/).filter(Boolean).every((w) => txt.indexOf(w) >= 0);
    },
    filtrados(mods, ignorar) {
      return mods.filter((m) => ignorar === "mod" || !this.F.mod || m.id === this.F.mod)
        .map((m) => Object.assign({}, m, { processos: m.processos.filter((p) => this.combina(p, ignorar)) }))
        .filter((m) => m.processos.length);
    },
    temFiltro() { const F = this.F; return !!(F.q || F.mod || F.gat || F.tem || F.integ || F.sit || F.age); },
    guardarFiltros() { try { sessionStorage.setItem(FILTROS_KEY, JSON.stringify(this.F)); } catch (e) { /* sem sessionStorage */ } },

    // ---------- Tela ----------
    render() {
      const root = document.getElementById("mapa-processos-root");
      if (!root) return;
      this.limparCache();
      const mods = this.visiveis();
      if (!mods.length) {
        root.innerHTML = this.topoHtml([], [], true) + '<div class="mp-vazio">Nada liberado para você no Mapa de processos. Peça ao ADMINISTRADOR PRINCIPAL para liberar o módulo ou o processo.</div>';
        this.ligar(root);
        return;
      }
      if ((this.F.ver === "rotinas" || this.F.ver === "ligacoes") && !ehAdmin()) this.F.ver = "processos";
      if (this.F.ver === "liberacoes" && !ehPrincipal()) this.F.ver = "processos";
      if (this.F.mod && !mods.some((m) => m.id === this.F.mod)) this.F.mod = "";
      const fil = this.filtrados(mods);
      let corpo = "";
      let achado = null;
      if (this.editando) corpo = this.editorHtml(this.editando);
      else if (this.procAberto && (achado = this.acharProc(this.procAberto))) corpo = this.fluxoHtml(achado.m, achado.p);
      else {
        this.procAberto = "";
        if (this.F.ver === "rotinas") corpo = this.rotinasHtml();
        else if (this.F.ver === "ligacoes") corpo = this.ligacoesHtml(fil);
        else if (this.F.ver === "liberacoes") corpo = this.liberacoesHtml(this.modulos().filter((m) => !this.F.mod || m.id === this.F.mod));
        else corpo = (this.temFiltro() ? this.ramificacaoHtml(fil) : "") + this.resultadoHtml(fil);
      }
      root.innerHTML = this.topoHtml(mods, fil, false) + corpo;
      this.ligar(root);
      if (achado && !this.editando) this.agendarSetas();
      if (root.querySelector(".mp-rm-in")) { requestAnimationFrame(() => this.desenharRamo()); setTimeout(() => this.desenharRamo(), 250); }
    },

    topoHtml(mods, fil, vazio) {
      const procs = fil.reduce((a, m) => a.concat(m.processos), []);
      const conta = (t) => procs.reduce((n, p) => n + (p.etapas || []).filter((e) => e.tipo === t).length, 0);
      const docs = procs.reduce((n, p) => n + (p.documentos || []).length, 0);
      const sitN = (k) => procs.filter((p) => this.situacao(p) === k).length;
      // 22/12/2026: cards em 3 grupos (Estrutura, O que acontece, Situação), sem quebrar linha.
      const k = (n, t, extra) => `<div class="mp-kpi"${extra || ""}><b>${n}</b><span>${t}</span></div>`;
      const grupo = (tit, itens) => `<div class="mp-kgrp"><div class="mp-kgrp-t">${tit}</div><div class="mp-kgrp-c" style="grid-template-columns:repeat(${itens.length},1fr)">${itens.join("")}</div></div>`;
      const est = [k(fil.length, "Módulos"), k(procs.length, "Processos"), k(procs.reduce((n, p) => n + (p.etapas || []).length, 0), "Etapas")];
      if (ehAdmin()) est.push(k((this.base().rotinas || []).length, "Rotinas automáticas"));
      const kpis = vazio ? "" : `<div class="mp-kpis">
        ${grupo("🧱 Estrutura", est)}
        ${grupo("⚙️ O que acontece", [k(conta("decisao"), "Decisões"), k(docs, "Documentos"), k(conta("envio"), "Envios"), k(conta("cliente"), "Ações do cliente")])}
        ${grupo("🔎 Situação", [k(procs.reduce((n, p) => n + (this.rede().saidas[p.id] || []).length, 0), "Ligações"),
          k(sitN("solto"), "Soltos", sitN("solto") ? ' style="border-color:#94a3b8;border-style:dashed"' : ""),
          k(sitN("aguardando"), "Aguardando decisão", sitN("aguardando") ? ' style="background:#fefce8;border-color:#fde047"' : "")])}
      </div>`;
      const alt = this.cfg.atualizadoEm ? ` Último ajuste: ${esc(this.cfg.atualizadoPor || "")} em ${esc(dataCurta(this.cfg.atualizadoEm))}.` : "";
      return `<div class="mp-topo">
        <h2>🗺️ Mapa de processos</h2>
        <p>Como o Integra funciona: o caminho que o operador e o sistema percorrem em cada processo, com automações, decisões, documentos, envios e integrações.${alt}</p>
        ${kpis}
        ${vazio || this.editando ? "" : this.filtrosHtml(mods)}
      </div>`;
    },

    filtrosHtml(mods) {
      const F = this.F;
      const conta = (ign) => this.filtrados(mods, ign).reduce((a, m) => a.concat(m.processos), []);
      const pMod = this.filtrados(mods, "mod");
      const totMod = (id) => { const m = pMod.find((x) => x.id === id); return m ? m.processos.length : 0; };
      const optMod = `<option value="">Todos (${pMod.reduce((n, m) => n + m.processos.length, 0)})</option>` + mods.map((m) => `<option value="${esc(m.id)}"${m.id === F.mod ? " selected" : ""}>${esc(m.nome)} (${totMod(m.id)})</option>`).join("");
      const pGat = conta("gat");
      const optGat = `<option value="">Todos</option>` + Object.keys(GATILHO).map((g) => `<option value="${g}"${g === F.gat ? " selected" : ""}>${GATILHO[g]} (${pGat.filter((p) => (p.gatilho || "manual") === g).length})</option>`).join("");
      const optTem = `<option value="">Qualquer etapa</option>` + CONTEM.map((t) => `<option value="${t}"${t === F.tem ? " selected" : ""}>${TIPOS[t].ic} ${TIPOS[t].nome}</option>`).join("");
      const pInt = conta("integ");
      const ints = {};
      mods.forEach((m) => m.processos.forEach((p) => (p.integracoes || []).forEach((i) => { ints[nomeInteg(i)] = 0; })));
      pInt.forEach((p) => { const vistos = {}; (p.integracoes || []).forEach((i) => { const k = nomeInteg(i); if (!vistos[k]) { vistos[k] = 1; ints[k] = (ints[k] || 0) + 1; } }); });
      const optInt = `<option value="">Todas</option>` + Object.keys(ints).sort((a, b) => a.localeCompare(b, "pt-BR")).map((k) => `<option value="${esc(k)}"${k === F.integ ? " selected" : ""}>${esc(k)} (${ints[k]})</option>`).join("");
      const pSit = conta("sit");
      const optSit = `<option value="">Todas</option>` + Object.keys(SIT).map((k) => `<option value="${k}"${k === F.sit ? " selected" : ""}>${SIT[k]} (${pSit.filter((p) => this.situacao(p) === k).length})</option>`).join("");
      const pAge = conta("age");
      const optAge = `<option value="">Todos</option>` + Object.keys(AGE).map((k) => `<option value="${k}"${k === F.age ? " selected" : ""}>${AGE[k]} (${pAge.filter((p) => this.atores(p)[k]).length})</option>`).join("");
      const ver = ehAdmin() ? `<label class="mp-f">Ver<select data-mp-f="ver"${F.ver !== "processos" ? ' class="is-on"' : ""}>
          <option value="processos"${F.ver === "processos" ? " selected" : ""}>🗂️ Processos</option>
          <option value="ligacoes"${F.ver === "ligacoes" ? " selected" : ""}>🔗 Ligações entre processos</option>
          <option value="rotinas"${F.ver === "rotinas" ? " selected" : ""}>⏱️ Rotinas automáticas</option>
          ${ehPrincipal() ? `<option value="liberacoes"${F.ver === "liberacoes" ? " selected" : ""}>🔓 Liberações</option>` : ""}
        </select></label>` : "<span></span>";
      const on = (v) => (v ? ' class="is-on"' : "");
      return `<div class="mp-filtros">
        <label class="mp-f mp-f-q">Pesquisar<input type="search" id="mp-busca"${on(F.q)} placeholder="Processo, documento, integração… (ex.: CEC, Clicksign, boleto)" value="${esc(F.q)}"></label>
        <label class="mp-f">Módulo<select data-mp-f="mod"${on(F.mod)}>${optMod}</select></label>
        <label class="mp-f">Gatilho<select data-mp-f="gat"${on(F.gat)}>${optGat}</select></label>
        <label class="mp-f">Contém<select data-mp-f="tem"${on(F.tem)}>${optTem}</select></label>
        <label class="mp-f">Integração<select data-mp-f="integ"${on(F.integ)}>${optInt}</select></label>
        <label class="mp-f">Situação<select data-mp-f="sit"${on(F.sit)}>${optSit}</select></label>
        <label class="mp-f">Quem age<select data-mp-f="age"${on(F.age)}>${optAge}</select></label>
        ${ver}
        <button type="button" class="mp-limpar" data-mp-limpar="1"${this.temFiltro() ? "" : " disabled"}>Limpar filtros</button>
      </div>`;
    },

    seloContagem(p) {
      const n = (t) => (p.etapas || []).filter((e) => e.tipo === t).length;
      const s = [`<span class="mp-selo is-gat">${esc(GATILHO[p.gatilho] || "👤 Manual")}</span>`, `<span class="mp-selo">${(p.etapas || []).length} etapas</span>`];
      if (n("decisao")) s.push(`<span class="mp-selo">🔀 ${n("decisao")}</span>`);
      if ((p.documentos || []).length) s.push(`<span class="mp-selo">📄 ${p.documentos.length}</span>`);
      if (n("envio")) s.push(`<span class="mp-selo">✉️ ${n("envio")}</span>`);
      if ((p.integracoes || []).length) { const ks = [...new Set(p.integracoes.map(nomeInteg))]; s.push(`<span class="mp-selo">🔗 ${esc(ks.slice(0, 3).join(", "))}${ks.length > 3 ? "…" : ""}</span>`); }
      if (n("cliente")) s.push(`<span class="mp-selo">🙋 ${n("cliente")}</span>`);
      const sit = this.situacao(p), R = this.rede();
      const nl = (R.saidas[p.id] || []).length + (R.chegadas[p.id] || []).length;
      s.push(sit === "aguardando" ? `<span class="mp-selo is-agu" title="${esc(p.pendencia)}">⏳ Aguardando decisão</span>` : sit === "ligado" ? `<span class="mp-selo is-lig">🔗 ${nl} ligaç${nl === 1 ? "ão" : "ões"}</span>` : '<span class="mp-selo is-solto">⚪ Solto</span>');
      if (p._novo) s.push('<span class="mp-selo is-novo">Novo</span>'); else if (p._ajustado) s.push('<span class="mp-selo is-aj">Ajustado</span>');
      return `<div class="mp-selos">${s.join("")}</div>`;
    },

    resultadoHtml(fil) {
      const total = fil.reduce((n, m) => n + m.processos.length, 0);
      const modSel = this.F.mod ? this.visiveis().find((m) => m.id === this.F.mod) : null;
      const novo = ehPrincipal() ? (modSel ? `<button type="button" class="btn btn-primary btn-sm" data-mp-novo="${esc(modSel.id)}">+ Novo processo em ${esc(modSel.nome)}</button>` : '<small style="color:#64748b">Escolha um módulo para incluir um processo novo.</small>') : "";
      const cab = `<div class="mp-res-cab"><span><b>${total}</b> processo${total === 1 ? "" : "s"} encontrado${total === 1 ? "" : "s"}${fil.length > 1 ? ` em <b>${fil.length}</b> módulos` : ""}. Clique para ver o fluxo.</span>${novo}</div>`;
      if (!total) return cab + '<div class="mp-vazio">Nenhum processo com a pesquisa e os filtros escolhidos.</div>';
      return cab + fil.map((m) => `<div class="mp-grp"><div class="mp-grp-cab"><span>${esc(m.icone || "")} ${esc(m.nome)}</span><small>${m.processos.length} processo${m.processos.length === 1 ? "" : "s"}</small></div>
        ${modSel && m.resumo ? `<div style="padding:8px 14px 0;color:#475569;font-size:.82rem">${esc(m.resumo)}</div>` : ""}
        ${m.processos.map((p) => `<div class="mp-row" tabindex="0" role="button" data-mp-proc="${esc(p.id)}"><div style="min-width:0"><b>${esc(p.nome)}</b><span class="mp-obj" title="${esc(p.objetivo || "")}">${esc(p.objetivo || "")}</span></div>${this.seloContagem(p)}</div>`).join("")}</div>`).join("");
    },

    // ---------- Ramificação (22/12/2026, pedido de Israel) ----------
    // Os processos da pesquisa e as ligações entre eles, num desenho só. Entram também os processos de fora da
    // pesquisa que fazem a ponte entre dois achados (até dois passos), em tracejado. Cada grupo ligado vira um bloco.
    ramoCalc(fil) {
      const R = this.rede();
      const vis = new Set(); this.visiveis().forEach((m) => m.processos.forEach((p) => vis.add(p.id)));
      const achados = new Set(); fil.forEach((m) => m.processos.forEach((p) => { if (vis.has(p.id)) achados.add(p.id); }));
      const arestas = [], viz = {}, vizF = {};
      const liga = (V, a, b) => { (V[a] = V[a] || new Set()).add(b); (V[b] = V[b] || new Set()).add(a); };
      Object.keys(R.saidas).forEach((de) => (R.saidas[de] || []).forEach((l) => {
        if (!vis.has(de) || !vis.has(l.para)) return;
        arestas.push({ de, para: l.para, tipo: l.tipo, texto: l.texto }); liga(viz, de, l.para);
        if (l.tipo === "dispara" || l.tipo === "depende") liga(vizF, de, l.para);
      }));
      const nos = new Set(achados);
      const vz = (id) => Array.from(viz[id] || []);
      const vf = (id) => Array.from(vizF[id] || []); // só dispara / depende: é o que faz ponte no fluxo
      // Processo central (ligado a muitos, como a rotina matinal) não entra como ponte: juntaria tudo num bloco só.
      const central = (id) => vz(id).length > 8;
      // Ponte de um passo: fora da pesquisa e ligado a dois achados.
      vis.forEach((x) => { if (!achados.has(x) && !central(x) && vf(x).filter((y) => achados.has(y)).length >= 2) nos.add(x); });
      // Ponte de dois passos: achado A - x - y - achado B.
      achados.forEach((a) => vf(a).forEach((x) => {
        if (achados.has(x) || central(x)) return;
        vf(x).forEach((y) => { if (achados.has(y) || y === a || central(y)) return; if (vf(y).some((b) => achados.has(b) && b !== a)) { nos.add(x); nos.add(y); } });
      }));
      let lista = Array.from(nos);
      const grau = (id) => vz(id).filter((y) => nos.has(y)).length;
      let cortado = 0;
      if (lista.length > 40) {
        lista.sort((a, b) => (achados.has(b) - achados.has(a)) || grau(b) - grau(a));
        cortado = lista.length - 40; lista = lista.slice(0, 40);
      }
      const dentro = new Set(lista);
      const A = arestas.filter((e) => dentro.has(e.de) && dentro.has(e.para));
      // Grupos ligados.
      const pai = {}; lista.forEach((id) => { pai[id] = id; });
      const raiz = (x) => (pai[x] === x ? x : (pai[x] = raiz(pai[x])));
      A.forEach((e) => { pai[raiz(e.de)] = raiz(e.para); });
      const grupos = {}; lista.forEach((id) => { (grupos[raiz(id)] = grupos[raiz(id)] || []).push(id); });
      const blocos = [], soltos = [];
      Object.values(grupos).forEach((ids) => {
        if (ids.length === 1) { if (achados.has(ids[0])) soltos.push(ids[0]); return; }
        const set = new Set(ids);
        const E = A.filter((e) => set.has(e.de));
        // Ordem: quem dispara vem antes; o pré-requisito (depende de) vem antes de quem depende.
        const antes = E.filter((e) => e.tipo === "dispara" || e.tipo === "depende").map((e) => (e.tipo === "dispara" ? [e.de, e.para] : [e.para, e.de]));
        // Ligações em círculo: a seta que volta (achada na busca em profundidade) não conta para a ordem.
        const suc = {}; antes.forEach(([a, b]) => { if (a !== b) (suc[a] = suc[a] || []).push(b); });
        const est = {}, ordem = [], volta = new Set();
        const dfs = (u) => { est[u] = 1; (suc[u] || []).forEach((v) => { if (est[v] === 1) volta.add(u + ">" + v); else if (!est[v]) dfs(v); }); est[u] = 2; ordem.push(u); };
        ids.slice().sort((a, b) => antes.filter((x) => x[1] === a).length - antes.filter((x) => x[1] === b).length).forEach((id) => { if (!est[id]) dfs(id); });
        const col = {}; ids.forEach((id) => { col[id] = 0; });
        ordem.reverse().forEach((u) => (suc[u] || []).forEach((v) => { if (!volta.has(u + ">" + v) && col[v] < col[u] + 1) col[v] = col[u] + 1; }));
        const n = Math.max(...ids.map((id) => col[id])) + 1;
        const cols = Array.from({ length: n }, () => []);
        ids.forEach((id) => cols[col[id]].push(id));
        const nome = (id) => (R.nomes[id] ? R.nomes[id].mod + " " + R.nomes[id].nome : id);
        cols.forEach((c) => c.sort((a, b) => nome(a).localeCompare(nome(b), "pt-BR")));
        // Duas passadas para cruzar menos setas: cada processo perto da média de onde vêm as ligações.
        const pos = {}; const marca = () => cols.forEach((c) => c.forEach((id, i) => { pos[id] = i; }));
        marca();
        for (let k = 0; k < 2; k++) {
          cols.forEach((c, ci) => {
            if (!ci) return;
            const media = (id) => { const ps = E.filter((e) => (e.de === id && col[e.para] < ci) || (e.para === id && col[e.de] < ci)).map((e) => pos[e.de === id ? e.para : e.de]); return ps.length ? ps.reduce((s, x) => s + x, 0) / ps.length : pos[id]; };
            c.sort((a, b) => media(a) - media(b)); marca();
          });
        }
        blocos.push({ ids, cols, arestas: E, col });
      });
      blocos.sort((a, b) => b.ids.length - a.ids.length);
      return { blocos, soltos, achados, cortado };
    },
    ramificacaoHtml(fil) {
      const C = this.ramoCalc(fil);
      this._ramo = C;
      if (!C.blocos.length && !C.soltos.length) return "";
      const R = this.rede();
      const cartao = (id) => {
        const n = R.nomes[id] || { nome: id, mod: "" };
        const a = this.acharProc(id); const g = a ? GATILHO[a.p.gatilho || "manual"] || "" : "";
        const fora = !C.achados.has(id);
        return `<div class="mp-rm-n${fora ? " fora" : ""}" tabindex="0" role="button" data-mp-proc="${esc(id)}" data-mp-rmn="${esc(id)}" title="${esc((a && a.p.objetivo) || n.nome)}">
          <b>${esc(n.nome)}</b><small>${esc(n.icone || "")} ${esc(n.mod)}</small>${fora ? '<span class="mp-rm-selo">fora da pesquisa · faz a ponte</span>' : g ? `<span class="mp-rm-selo">${esc(g)}</span>` : ""}</div>`;
      };
      const ligados = C.blocos.reduce((s, b) => s + b.ids.filter((id) => C.achados.has(id)).length, 0);
      return `<div class="mp-rm"><div class="mp-rm-top"><h4>🌳 Como os processos encontrados se ligam</h4>
          <div class="mp-rm-leg"><span><i style="border-color:#16a34a"></i>dispara</span><span><i style="border-color:#2563eb"></i>é pré-requisito de</span><span><i style="border-color:#94a3b8;border-top-style:dashed"></i>compartilha (aparece ao passar o mouse)</span><span>Tracejado: fora da pesquisa, faz a ponte</span></div></div>
        <small style="color:#64748b">${ligados} de ${C.achados.size} processo${C.achados.size === 1 ? "" : "s"} encontrados estão ligados entre si${C.blocos.length > 1 ? `, em ${C.blocos.length} ramificações` : ""}. Lê da esquerda para a direita. Clique num processo para ver o fluxo; passe o mouse para destacar as ligações dele.</small>
        ${C.blocos.map((b, k) => `<div class="mp-rm-bloco"><div class="mp-rm-cab">Ramificação ${k + 1} · ${b.ids.length} processos</div>
          <div class="mp-rm-scroll"><div class="mp-rm-in" data-mp-rm="${k}"><svg class="mp-rm-svg" aria-hidden="true"></svg>
          <div class="mp-rm-cols">${b.cols.map((c) => `<div class="mp-rm-col">${c.map(cartao).join("")}</div>`).join("")}</div></div></div></div>`).join("")}
        ${C.soltos.length ? `<div class="mp-rm-solto"><b>⚪ Sem ligação com os demais encontrados (${C.soltos.length}):</b><br>${C.soltos.map((id) => this.irHtml(id)).join("")}</div>` : ""}
        ${C.cortado ? `<div class="mp-rm-solto">Mostrando 40 processos; ${C.cortado} ficaram de fora. Refine a pesquisa.</div>` : ""}
      </div>`;
    },
    desenharRamo() {
      const C = this._ramo; if (!C) return;
      const COR = { dispara: "#16a34a", depende: "#2563eb", compartilha: "#94a3b8", substitui: "#94a3b8" };
      document.querySelectorAll("#mapa-processos-root .mp-rm-in").forEach((box) => {
        const b = C.blocos[Number(box.dataset.mpRm)]; if (!b) return;
        const svg = box.querySelector(".mp-rm-svg"); const base = box.getBoundingClientRect(); if (!svg || !base.width) return;
        const ret = (id) => { const el = box.querySelector(`[data-mp-rmn="${cssEsc(id)}"]`); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height }; };
        const W = box.scrollWidth, H = box.scrollHeight;
        svg.setAttribute("width", W); svg.setAttribute("height", H); svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
        const p = [`<defs>${["dispara", "depende"].map((k) => `<marker id="mp-rm-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="${COR[k]}"/></marker>`).join("")}</defs>`];
        b.arestas.forEach((e) => {
          // Depende de: a seta sai do pré-requisito para quem depende dele (sempre da esquerda para a direita).
          const [o, d] = e.tipo === "depende" ? [e.para, e.de] : [e.de, e.para];
          const a = ret(o), z = ret(d); if (!a || !z) return;
          const cor = COR[e.tipo] || COR.compartilha, tr = e.tipo === "compartilha" || e.tipo === "substitui";
          let dpath;
          if (z.x > a.x + a.w) { const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = z.x - 1, y2 = z.y + z.h / 2, m = (x1 + x2) / 2; dpath = `M${x1},${y1} C${m},${y1} ${m},${y2} ${x2},${y2}`; }
          else if (z.x + z.w < a.x) { const x1 = a.x, y1 = a.y + a.h / 2, x2 = z.x + z.w + 1, y2 = z.y + z.h / 2, m = (x1 + x2) / 2; dpath = `M${x1},${y1} C${m},${y1} ${m},${y2} ${x2},${y2}`; }
          else { const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = z.x + z.w + 1, y2 = z.y + z.h / 2, cx = Math.max(x1, x2) + 34; dpath = `M${x1},${y1} C${cx},${y1} ${cx},${y2} ${x2},${y2}`; }
          p.push(`<path${tr ? ' class="cp"' : ""} d="${dpath}" fill="none" stroke="${cor}" stroke-width="1.8"${tr ? ' stroke-dasharray="5 4"' : ` marker-end="url(#mp-rm-${e.tipo})"`} data-a="${esc(e.de)}" data-b="${esc(e.para)}"><title>${esc((LIG[e.tipo] || e.tipo) + ": " + (e.texto || ""))}</title></path>`);
        });
        svg.innerHTML = p.join("");
      });
    },
    realcarRamo(id) {
      document.querySelectorAll("#mapa-processos-root .mp-rm-svg").forEach((svg) => {
        svg.classList.toggle("foco", !!id);
        svg.querySelectorAll("path[data-a]").forEach((pt) => pt.classList.toggle("on", !!id && (pt.getAttribute("data-a") === id || pt.getAttribute("data-b") === id)));
      });
    },

    lista(titulo, itens, mono) {
      if (!itens || !itens.length) return "";
      return `<div class="mp-box"><h5>${titulo}</h5><ul>${itens.map((x) => `<li>${mono ? `<code>${esc(x)}</code>` : esc(x)}</li>`).join("")}</ul></div>`;
    },

    // ---------- Desenho do fluxo ----------
    // Para cada decisão: para onde vai o Sim e o Não (índice da etapa, -2 = encerra aqui, -1 = sem caminho).
    caminhos(L) {
      const idx = {}; L.forEach((e, i) => { idx[e.id] = i; });
      return L.map((e, i) => {
        const prox = i + 1 < L.length ? i + 1 : -1;
        if (e.tipo === "fim") return {};
        if (e.tipo !== "decisao") return { segue: idx[e.prox] != null ? idx[e.prox] : prox };
        const sim = e.simPara === "__fim" ? -2 : idx[e.simPara] != null ? idx[e.simPara] : prox;
        let nao;
        if (e.naoPara === "__fim") nao = -2;
        else if (idx[e.naoPara] != null) nao = idx[e.naoPara];
        else if (!e.nao) nao = -1;
        else nao = PARA_AQUI.test(e.nao) ? -2 : prox;
        return { sim, nao };
      });
    },
    fluxoDesenhoHtml(p) {
      const L = p.etapas || [];
      const C = this.caminhos(L);
      const realce = this.F.tem;
      const linha = (l, c, r, k) => `<div class="mp-fx-row" data-mp-row="${k}"><div class="mp-fx-l">${l}</div><div class="mp-fx-c">${c}</div><div class="mp-fx-r">${r}</div></div>`;
      const rotulo = (j) => (j >= 0 && L[j] ? `vai para a etapa ${j + 1}` : "");
      const R = this.rede();
      const cheg = (R.chegadas[p.id] || []).filter((l) => l.tipo === "dispara");
      const ligIni = cheg.length ? `<div class="mp-fx-lig">${cheg.slice(0, 4).map((l) => this.irHtml(l.de, "↘ Chega de: ")).join("")}${cheg.length > 4 ? `<span class="mp-ir off">+${cheg.length - 4}</span>` : ""}</div>` : "";
      const segue = (R.saidas[p.id] || []).filter((l) => l.tipo === "dispara" && !(p.etapas || []).some((e) => e.processo === l.para));
      const ini = linha("", `<div class="mp-fx-n ini" data-mp-no="ini"><small style="color:#15803d">Início</small><div class="mp-fx-tx">${esc(GATILHO[p.gatilho] || "👤 Manual")}${p.quem ? ` · ${esc(p.quem)}` : ""}</div>${ligIni}</div>`, "", "ini");
      const rows = L.map((e, i) => {
        const T = TIPOS[e.tipo] || TIPOS.sistema;
        const on = this.etapaSel === i ? " on" : "";
        const dest = realce && realce === e.tipo ? " destaque" : "";
        const tip = esc([e.texto, e.detalhe].filter(Boolean).join(" — "));
        if (e.tipo === "decisao") {
          const c = C[i];
          const naoBox = c.nao === -1 ? "" : `<div class="mp-fx-lado nao" data-mp-no="${esc(e.id)}:nao" data-mp-etapa="${i}"><b>✖ Não</b>${esc(e.nao || "Não segue.")}${c.nao === -2 ? '<br><span class="mp-fx-para">⛔ o caminho para aqui</span>' : (c.nao !== i + 1 ? `<br><span class="mp-fx-para">↪ ${rotulo(c.nao)}</span>` : "")}</div>`;
          const simBox = e.sim || c.sim === -2 ? `<div class="mp-fx-lado sim" data-mp-no="${esc(e.id)}:sim" data-mp-etapa="${i}"><b>✔ Sim</b>${esc(e.sim || "Segue.")}${c.sim === -2 ? '<br><span class="mp-fx-para">🏁 encerra o processo</span>' : c.sim !== i + 1 ? `<br><span class="mp-fx-para">↪ ${rotulo(c.sim)}</span>` : ""}</div>` : "";
          return linha(naoBox, `<div class="mp-fx-dz${on}${dest}" data-mp-no="${esc(e.id)}" data-mp-etapa="${i}" title="${tip}"><span class="num">${i + 1}</span><div>${esc(e.texto || "")}</div></div>`, simBox, e.id);
        }
        const cls = e.tipo === "fim" ? "fim" : e.tipo;
        const liga = e.processo ? `<div class="mp-fx-lig">${this.irHtml(e.processo, "↗ Continua em: ")}</div>` : e.tipo === "fim" && segue.length ? `<div class="mp-fx-lig">${segue.slice(0, 4).map((l) => this.irHtml(l.para, "➜ Segue para: ")).join("")}</div>` : "";
        return linha("", `<div class="mp-fx-n ${cls}${on}${dest}" data-mp-no="${esc(e.id)}" data-mp-etapa="${i}" style="border-color:${T.cor};background:${T.fundo}" title="${tip}"><span class="num">${i + 1}</span><small style="color:${T.cor}">${T.ic} ${esc(T.nome)}</small><div class="mp-fx-tx">${esc(e.texto || "")}</div>${e.detalhe && e.tipo !== "fim" ? `<div class="mp-fx-dt">${esc(e.detalhe)}</div>` : ""}${liga}</div>`, "", e.id);
      }).join("");
      return `<div class="mp-fx-scroll"><div class="mp-fx-in" id="mp-fx-in"><svg class="mp-fx-svg" aria-hidden="true"></svg>${ini}${rows}</div></div>`;
    },
    agendarSetas() {
      requestAnimationFrame(() => this.desenharSetas());
      setTimeout(() => this.desenharSetas(), 250);
    },
    // Desenha as setas medindo onde cada forma ficou (como desenharSetas da Base de conhecimento).
    desenharSetas() {
      const box = document.getElementById("mp-fx-in"); if (!box || !this.procAberto) return;
      const svg = box.querySelector(".mp-fx-svg"); if (!svg) return;
      const ach = this.acharProc(this.procAberto); if (!ach) return;
      const L = ach.p.etapas || [];
      const C = this.caminhos(L);
      const base = box.getBoundingClientRect();
      if (!base.width) return;
      const ret = (sel) => { const el = box.querySelector(`[data-mp-no="${cssEsc(sel)}"]`); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height }; };
      const ini = ret("ini");
      const F = L.map((e) => ret(e.id));
      if (!ini || F.some((f) => !f)) return;
      const W = box.scrollWidth, H = box.scrollHeight;
      svg.setAttribute("width", W); svg.setAttribute("height", H); svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
      const todos = [ini].concat(F);
      L.forEach((e) => { ["sim", "nao"].forEach((k) => { const r = ret(e.id + ":" + k); if (r) todos.push(r); }); });
      const dir = Math.max(...todos.map((f) => f.x + f.w)), esq = Math.min(...todos.map((f) => f.x));
      let lanesD = 0, lanesE = 0;
      const p = [`<defs>${Object.entries(COR_SETA).map(([k, c]) => `<marker id="mp-ah-${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${c}"/></marker>`).join("")}</defs>`];
      const seta = (d, k, tracejado) => p.push(`<path d="${d}" fill="none" stroke="${COR_SETA[k]}" stroke-width="1.7"${tracejado ? ' stroke-dasharray="5 4"' : ""} marker-end="url(#mp-ah-${k})"/>`);
      const rot = (x, y, txt, k, anc) => p.push(`<text x="${x}" y="${y}" font-size="11" font-weight="700" fill="${COR_SETA[k]}" text-anchor="${anc || "middle"}" paint-order="stroke" stroke="#f8fafc" stroke-width="3">${txt}</text>`);
      const meioY = (b) => b.y + Math.min(b.h / 2, 16);
      // Seta vertical de uma forma para a de baixo.
      const desce = (a, b, k) => { const x = a.x + a.w / 2; seta(`M${x},${a.y + a.h} L${x},${b.y - 1}`, k); };
      // Seta por uma faixa lateral (direita ou esquerda) até a etapa de destino.
      const pelaFaixa = (a, b, k, lado) => {
        const sy = a.y + a.h / 2, ty = meioY(b) + (lado === "e" ? 4 : -4);
        if (lado === "e") { const cx = esq - 14 - (lanesE++) * 9; seta(`M${a.x},${sy} L${cx},${sy} L${cx},${ty} L${b.x - 1},${ty}`, k); }
        else { const cx = dir + 14 + (lanesD++) * 9; seta(`M${a.x + a.w},${sy} L${cx},${sy} L${cx},${ty} L${b.x + b.w + 1},${ty}`, k); }
      };
      // Do quadro lateral (Sim à direita, Não à esquerda) até a etapa de baixo: desce e entra pela lateral.
      const doLado = (a, b, k, lado) => {
        const sx = a.x + a.w / 2, ty = meioY(b);
        seta(`M${sx},${a.y + a.h} L${sx},${ty} L${lado === "e" ? b.x - 1 : b.x + b.w + 1},${ty}`, k);
      };
      if (F[0]) desce(ini, F[0], "segue");
      L.forEach((e, i) => {
        const c = C[i], a = F[i];
        if (e.tipo === "fim") return;
        if (e.tipo !== "decisao") {
          if (c.segue < 0) return;
          if (c.segue === i + 1) desce(a, F[c.segue], "segue"); else pelaFaixa(a, F[c.segue], "segue", "d");
          return;
        }
        const cy = a.y + a.h / 2;
        // Sim
        const sb = ret(e.id + ":sim");
        if (sb) {
          seta(`M${a.x + a.w},${cy} L${sb.x - 1},${cy}`, "sim"); rot(a.x + a.w + 6, cy - 6, "Sim", "sim", "start");
          if (c.sim >= 0) { if (c.sim === i + 1) doLado(sb, F[c.sim], "sim", "d"); else pelaFaixa(sb, F[c.sim], "sim", "d"); }
        } else if (c.sim >= 0) {
          if (c.sim === i + 1) { desce(a, F[c.sim], "sim"); rot(a.x + a.w / 2 + 6, a.y + a.h + 14, "Sim", "sim", "start"); }
          else { pelaFaixa(a, F[c.sim], "sim", "d"); rot(a.x + a.w + 6, cy - 6, "Sim", "sim", "start"); }
        }
        // Não
        const nb = ret(e.id + ":nao");
        if (nb) {
          seta(`M${a.x},${cy} L${nb.x + nb.w + 1},${cy}`, "nao"); rot(a.x - 6, cy - 6, "Não", "nao", "end");
          if (c.nao >= 0) { if (c.nao === i + 1) doLado(nb, F[c.nao], "nao", "e"); else pelaFaixa(nb, F[c.nao], "nao", "e"); }
        }
      });
      svg.innerHTML = p.join("");
    },
    detalheHtml(p) {
      const i = this.etapaSel, e = (p.etapas || [])[i];
      if (!e) return `<div class="mp-fx-det" id="mp-fx-det" style="text-align:center;color:#64748b">Clique numa etapa do desenho para ver o detalhe.</div>`;
      const T = TIPOS[e.tipo] || TIPOS.sistema;
      const C = this.caminhos(p.etapas)[i] || {};
      const para = (j, sim) => (j === -2 ? (sim ? "encerra o processo" : "o caminho para aqui") : j >= 0 ? `vai para a etapa ${j + 1}` : "");
      const ramos = e.tipo === "decisao" ? `<div class="mp-ramos"><div class="mp-ramo sim"><b>Se sim</b>${esc(e.sim || "Segue.")}${para(C.sim, true) ? `<br><small>→ ${para(C.sim, true)}</small>` : ""}</div><div class="mp-ramo nao"><b>Se não</b>${esc(e.nao || "—")}${para(C.nao) ? `<br><small>→ ${para(C.nao)}</small>` : ""}</div></div>` : "";
      const ed = ehPrincipal() ? `<button type="button" class="btn btn-secondary btn-sm" style="margin-top:8px" data-mp-editar="${esc(p.id)}" data-mp-foco="${i}">✏️ Editar esta etapa</button>` : "";
      return `<div class="mp-fx-det" id="mp-fx-det" style="border-left:4px solid ${T.cor}"><h6 style="color:${T.cor}">Etapa ${i + 1} · ${T.ic} ${esc(T.nome)}</h6>
        <div style="font-weight:700;color:#0f172a">${esc(e.texto || "")}</div>${e.detalhe ? `<div style="margin-top:4px">${esc(e.detalhe)}</div>` : ""}
        ${e.tipo !== "decisao" && e.tipo !== "fim" && C.segue >= 0 && C.segue !== i + 1 ? `<div style="margin-top:4px;color:#475569">→ depois ${para(C.segue)}</div>` : ""}${ATOR[e.tipo] ? `<div style="margin-top:4px;color:#475569">Quem age: <b>${esc(AGE[ATOR[e.tipo]])}</b></div>` : ""}${e.processo ? `<div style="margin-top:6px">${this.irHtml(e.processo, "↗ Continua em: ")}</div>` : ""}${ramos}${ed}</div>`;
    },

    fluxoHtml(m, p) {
      const ajuste = p._ajustado && this.cfg.alterados[p.id] ? `<div class="mp-meta" style="margin-top:4px;color:#92400e;">✏️ Ajustado por ${esc(this.cfg.alterados[p.id].por || "")} em ${esc(dataCurta(this.cfg.alterados[p.id].em))}</div>` : "";
      const acoes = ehPrincipal() ? `<button type="button" class="btn btn-primary btn-sm" data-mp-editar="${esc(p.id)}">Editar fluxo</button>${p._ajustado && !p._novo ? `<button type="button" class="btn btn-secondary btn-sm" data-mp-restaurar="${esc(p.id)}">Restaurar o original</button>` : ""}` : "";
      const leg = Object.keys(TIPOS).map((t) => `<span style="background:${TIPOS[t].fundo};color:${TIPOS[t].cor};border-color:${TIPOS[t].cor}55">${TIPOS[t].ic} ${TIPOS[t].nome}</span>`).join("")
        + `<span style="background:#f0fdf4;color:#15803d;border-color:#16a34a55">━ Sim</span><span style="background:#fef2f2;color:#b91c1c;border-color:#dc262655">━ Não</span>`;
      const lib = ehPrincipal() ? this.libProcHtml(p) : "";
      return `<div class="mp-fluxo-cab"><div style="min-width:0;flex:1">
          <button type="button" class="btn btn-secondary btn-sm" data-mp-voltar="1">← Voltar ao resultado</button>
          <div class="mp-meta" style="margin-top:8px">${esc(m.icone || "")} ${esc(m.nome)}</div>
          <h3>${esc(p.nome)}</h3><p>${esc(p.objetivo || "")}</p>
          <div class="mp-meta">${p.onde ? `📍 <b>Onde:</b> ${esc(p.onde)} · ` : ""}${p.quem ? `👥 <b>Quem:</b> ${esc(p.quem)} · ` : ""}<b>Gatilho:</b> ${esc(GATILHO[p.gatilho] || "👤 Manual")}</div>${ajuste}</div>
          <div class="mp-acoes">${acoes}</div></div>
        <div class="mp-corpo"><div class="mp-fx"><h5>Desenho do fluxo</h5><div class="mp-leg">${leg}</div>
          ${(p.etapas || []).length ? this.fluxoDesenhoHtml(p) : '<div class="mp-vazio">Sem etapas cadastradas.</div>'}
          ${this.detalheHtml(p)}</div>
        <div class="mp-lado">
          ${p.pendencia ? `<div class="mp-pend"><b>⏳ Aguardando decisão</b>${esc(p.pendencia)}</div>` : ""}
          ${this.ligadosHtml(p)}
          ${this.lista("⏱️ Automações", p.automacoes)}
          ${this.lista("📄 Documentos", p.documentos)}
          ${this.lista("🔗 Integrações", p.integracoes)}
          ${this.lista("🔒 Regras e travas", p.travas)}
          ${p.origem && p.origem.length ? `<div class="mp-box"><details><summary>🛠️ Onde está no código</summary><ul style="margin-top:6px">${p.origem.map((x) => `<li><code>${esc(x)}</code></li>`).join("")}</ul></details></div>` : ""}
          ${lib}
        </div></div>`;
    },

    ligadosHtml(p) {
      const R = this.rede();
      const sai = R.saidas[p.id] || [], che = R.chegadas[p.id] || [];
      if (!sai.length && !che.length) return `<div class="mp-box" style="border-style:dashed"><h5>🔗 Processos ligados</h5><small style="color:#64748b">⚪ Processo solto: não tem ligação com outro processo do mapa.${ehPrincipal() ? " Use Editar fluxo para ligar, se houver." : ""}</small></div>`;
      const grupos = [
        ["➜ Dispara (sai para)", sai.filter((l) => l.tipo === "dispara").map((l) => [l.para, l.texto])],
        ["↘ Chega de", che.filter((l) => l.tipo === "dispara").map((l) => [l.de, l.texto])],
        ["⏮ Depende de", sai.filter((l) => l.tipo === "depende").map((l) => [l.para, l.texto])],
        ["⏭ É pré-requisito de", che.filter((l) => l.tipo === "depende").map((l) => [l.de, l.texto])],
        ["⚠️ Compartilha com (vigiar conflito)", sai.filter((l) => l.tipo === "compartilha").map((l) => [l.para, l.texto]).concat(che.filter((l) => l.tipo === "compartilha").map((l) => [l.de, l.texto]))],
        ["♻️ Substitui / substituído por", sai.filter((l) => l.tipo === "substitui").map((l) => [l.para, l.texto]).concat(che.filter((l) => l.tipo === "substitui").map((l) => [l.de, l.texto]))]
      ].filter((g) => g[1].length);
      return `<div class="mp-box mp-ligs"><h5>🔗 Processos ligados (${sai.length + che.length})</h5>${grupos.map(([t, L]) => `<h6>${t}</h6>${L.map(([id, tx]) => `<div class="mp-lig-it">${this.irHtml(id)}${tx ? `<br>${esc(tx)}` : ""}</div>`).join("")}`).join("")}</div>`;
    },

    // ---------- Edição (ADMINISTRADOR PRINCIPAL) ----------
    opcoesProcessos(sel, exceto) {
      return this.modulos().map((m) => `<optgroup label="${esc(m.nome)}">${m.processos.filter((x) => x.id !== exceto).map((x) => `<option value="${esc(x.id)}"${x.id === sel ? " selected" : ""}>${esc(x.nome)}</option>`).join("")}</optgroup>`).join("");
    },
    editorHtml(p) {
      const opcoes = (sel) => Object.keys(TIPOS).map((t) => `<option value="${t}"${t === sel ? " selected" : ""}>${TIPOS[t].ic} ${TIPOS[t].nome}</option>`).join("");
      const gat = (sel) => Object.keys(GATILHO).map((g) => `<option value="${g}"${g === sel ? " selected" : ""}>${GATILHO[g]}</option>`).join("");
      const L = p.etapas || [];
      const destinos = (e, i, campo, padrao, comFim) => `<select data-mp-ed="${campo}"><option value="">${padrao}</option>${comFim ? `<option value="__fim"${e[campo] === "__fim" ? " selected" : ""}>${campo === "simPara" ? "🏁 Encerra o processo" : "⛔ O caminho para aqui"}</option>` : ""}${L.map((x, j) => (j === i ? "" : `<option value="${esc(x.id)}"${e[campo] === x.id ? " selected" : ""}>${j + 1}. ${esc(String(x.texto || "(sem texto)").slice(0, 48))}</option>`)).join("")}</select>`;
      const linhas = L.map((e, i) => `<div class="mp-ed-etapa${this.editFoco === i ? " foco" : ""}" data-mp-i="${i}">
          <div class="mp-ed-n">${i + 1}</div>
          <select data-mp-ed="tipo">${opcoes(e.tipo)}</select>
          <div class="mp-ed-campos">
            <input data-mp-ed="texto" placeholder="O que acontece nesta etapa" value="${esc(e.texto || "")}">
            <input data-mp-ed="detalhe" placeholder="Detalhe (opcional)" value="${esc(e.detalhe || "")}">
            ${e.tipo === "decisao" ? `<div class="mp-ed-lin"><input data-mp-ed="sim" placeholder="Se SIM, o que acontece" value="${esc(e.sim || "")}"><input data-mp-ed="nao" placeholder="Se NÃO, o que acontece" value="${esc(e.nao || "")}"></div>
              <div class="mp-ed-lin"><label>Se SIM, vai para${destinos(e, i, "simPara", "A etapa de baixo", true)}</label><label>Se NÃO, vai para${destinos(e, i, "naoPara", "Automático (pelo texto)", true)}</label></div>` : ""}
            ${e.tipo !== "decisao" && e.tipo !== "fim" ? `<div class="mp-ed-lin"><label>Depois, vai para${destinos(e, i, "prox", "A etapa de baixo")}</label><label>Continua em outro processo<select data-mp-ed="processo"><option value="">Não</option>${this.opcoesProcessos(e.processo, p.id)}</select></label></div>` : ""}
          </div>
          <div class="mp-ed-bts"><button type="button" data-mp-mov="-1" title="Subir">↑</button><button type="button" data-mp-mov="1" title="Descer">↓</button><button type="button" data-mp-del="1" title="Excluir">🗑</button></div>
        </div>`).join("");
      const txt = (k, rot, full, area) => `<label class="${full ? "mp-full" : ""}">${rot}${area ? `<textarea data-mp-cab="${k}" rows="2">${esc(Array.isArray(p[k]) ? p[k].join("\n") : (p[k] || ""))}</textarea>` : `<input data-mp-cab="${k}" value="${esc(p[k] || "")}">`}</label>`;
      return `<div class="mp-fluxo-cab"><div class="mp-ed-cab">
          ${txt("nome", "Nome do processo")}<label>Gatilho<select data-mp-cab="gatilho">${gat(p.gatilho || "manual")}</select></label>
          ${txt("objetivo", "Objetivo", true)}
          ${txt("onde", "Onde fica (Menu > Tela)")}${txt("quem", "Quem executa")}
          ${txt("automacoes", "Automações (uma por linha)", false, true)}${txt("documentos", "Documentos (um por linha)", false, true)}
          ${txt("integracoes", "Integrações (uma por linha)", false, true)}${txt("travas", "Regras e travas (uma por linha)", false, true)}
          <label class="mp-full">⏳ Aguardando decisão (deixe vazio se não há decisão pendente)<input data-mp-cab="pendencia" value="${esc(p.pendencia || "")}" placeholder="Ex.: envio ao Sienge pausado; aguarda decisão para religar"></label>
        </div></div>
        <div class="mp-box mp-ed-ligs" style="margin-bottom:12px"><h5>🔗 Ligações com outros processos</h5>
          <small style="display:block;color:#64748b;margin-bottom:8px">Ligue sempre que o mesmo assunto, dado, documento ou etapa aparecer em outro processo. A chegada aparece sozinha no outro processo.</small>
          ${(p.ligacoes || []).map((l, k) => `<div class="mp-ed-lig" data-mp-lig="${k}"><select data-mp-lg="para"><option value="">Escolha o processo…</option>${this.opcoesProcessos(l.para, p.id)}</select>
            <select data-mp-lg="tipo">${Object.keys(LIG).map((t) => `<option value="${t}"${t === l.tipo ? " selected" : ""}>${LIG[t]}</option>`).join("")}</select>
            <input data-mp-lg="texto" placeholder="Por quê (1 frase)" value="${esc(l.texto || "")}"><button type="button" class="btn btn-secondary btn-sm" data-mp-lig-del="${k}" title="Tirar a ligação">🗑</button></div>`).join("")}
          <button type="button" class="btn btn-secondary btn-sm" data-mp-lig-add="1">+ Ligação</button></div>
        <div class="mp-etapas"><div id="mp-ed-lista">${linhas}</div>
          <div class="mp-acoes" style="margin-top:6px;justify-content:space-between">
            <button type="button" class="btn btn-secondary btn-sm" data-mp-add="1">+ Etapa</button>
            <div class="mp-acoes">${p._novo ? `<button type="button" class="btn btn-secondary btn-sm" data-mp-excluir-proc="1">Excluir processo</button>` : ""}
              <button type="button" class="btn btn-secondary btn-sm" data-mp-cancelar="1">Cancelar</button>
              <button type="button" class="btn btn-primary btn-sm" data-mp-salvar="1">Salvar</button></div>
          </div></div>`;
    },
    lerEditor() {
      const ed = this.editando; if (!ed) return;
      document.querySelectorAll("#mapa-processos-root [data-mp-cab]").forEach((el) => {
        const k = el.getAttribute("data-mp-cab");
        ed[k] = el.tagName === "TEXTAREA" ? el.value.split("\n").map((x) => x.trim()).filter(Boolean) : el.value.trim();
      });
      document.querySelectorAll("#mapa-processos-root .mp-ed-etapa").forEach((box) => {
        const e = ed.etapas[Number(box.getAttribute("data-mp-i"))]; if (!e) return;
        box.querySelectorAll("[data-mp-ed]").forEach((el) => { e[el.getAttribute("data-mp-ed")] = el.value.trim(); });
        if (e.tipo !== "decisao") { delete e.sim; delete e.nao; delete e.simPara; delete e.naoPara; }
        if (e.tipo === "decisao" || e.tipo === "fim") { delete e.prox; delete e.processo; }
        if (!e.processo) delete e.processo;
      });
      ed.ligacoes = [...document.querySelectorAll("#mapa-processos-root [data-mp-lig]")].map((row) => {
        const v = (k) => { const el = row.querySelector(`[data-mp-lg="${k}"]`); return el ? el.value.trim() : ""; };
        return { para: v("para"), tipo: v("tipo") || "dispara", texto: v("texto") };
      });
    },
    async salvarEdicao() {
      this.lerEditor();
      const ed = this.editando;
      if (!ed.nome) { await avisar("Dê um nome ao processo."); return; }
      const etapas = (ed.etapas || []).filter((e) => e.texto);
      if (!etapas.length) { await avisar("Inclua pelo menos uma etapa com texto."); return; }
      const ids = {}; etapas.forEach((e) => { ids[e.id] = 1; });
      const valido = (v, comFim) => (v && (ids[v] || (comFim && v === "__fim")) ? v : "");
      const existe = {}; this.modulos().forEach((m) => m.processos.forEach((x) => { existe[x.id] = 1; }));
      const quem = eu();
      const dados = { nome: ed.nome, objetivo: ed.objetivo || "", gatilho: ed.gatilho || "manual", onde: ed.onde || "", quem: ed.quem || "",
        etapas: etapas.map((e) => {
          const x = { id: e.id, tipo: TIPOS[e.tipo] ? e.tipo : "sistema", texto: e.texto };
          if (e.detalhe) x.detalhe = e.detalhe;
          if (x.tipo === "decisao") { x.sim = e.sim || ""; x.nao = e.nao || ""; if (valido(e.simPara, true)) x.simPara = e.simPara; if (valido(e.naoPara, true)) x.naoPara = e.naoPara; }
          else if (x.tipo !== "fim") { if (valido(e.prox)) x.prox = e.prox; if (e.processo && existe[e.processo] && e.processo !== ed.id) x.processo = e.processo; }
          return x;
        }),
        ligacoes: (ed.ligacoes || []).filter((l) => l.para && existe[l.para] && l.para !== ed.id).map((l) => ({ para: l.para, tipo: LIG[l.tipo] ? l.tipo : "dispara", texto: l.texto || "" })),
        pendencia: ed.pendencia || "",
        automacoes: ed.automacoes || [], documentos: ed.documentos || [], integracoes: ed.integracoes || [], travas: ed.travas || [],
        por: quem.nome, porEmail: quem.email, em: new Date().toISOString() };
      const modId = ed._modulo;
      const ok = await this.gravar((c) => {
        if (ed._criando) {
          c.novos[modId] = c.novos[modId] || [];
          c.novos[modId].push(Object.assign({ id: ed.id, origem: [] }, dados));
        } else {
          c.alterados[ed.id] = dados;
        }
      });
      if (!ok) return;
      this.procAberto = ed.id; this.editando = null; this.editFoco = -1;
      toast("Processo salvo no mapa.");
      this.render();
    },

    // ---------- Liberações ----------
    usuarios() {
      let L = [];
      try { L = typeof window.getCrmUsersList === "function" ? window.getCrmUsersList() || [] : []; } catch (e) { L = []; }
      return L.filter((u) => u && u.email).map((u) => ({ email: String(u.email).toLowerCase(), nome: u.name || u.nome || u.email }))
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    },
    nomeDe(email) { const u = this.usuarios().find((x) => x.email === email); return u ? u.nome : email; },
    pessoasHtml(tipo, id, lista) {
      const ja = (lista || []).map((x) => String(x).toLowerCase());
      const ops = this.usuarios().filter((u) => ja.indexOf(u.email) < 0).map((u) => `<option value="${esc(u.email)}">${esc(u.nome)}</option>`).join("");
      return `<div class="mp-lib-pessoas">${ja.map((e) => `<span class="mp-pessoa">${esc(this.nomeDe(e))}<button type="button" title="Tirar a liberação" data-mp-lib-tirar="${tipo}|${esc(id)}|${esc(e)}"><span class="ico-lixeira" aria-hidden="true"></span></button></span>`).join("") || '<small style="color:#64748b">Só administradores.</small>'}
        <span class="mp-lib-add"><select data-mp-lib-sel="${tipo}|${esc(id)}"><option value="">Liberar para…</option>${ops}</select><button type="button" class="btn btn-secondary btn-sm" data-mp-lib-add="${tipo}|${esc(id)}">Liberar</button></span></div>`;
    },
    libProcHtml(p) {
      return `<div class="mp-box"><h5>🔓 Liberado para</h5>${this.pessoasHtml("processos", p.id, this.cfg.liberacoes.processos[p.id])}
        <small style="display:block;margin-top:6px;color:#64748b">Administradores sempre veem. A pessoa também precisa da permissão do menu Mapa de processos.</small></div>`;
    },
    liberacoesHtml(mods) {
      return `<p class="mp-resumo">Escolha quem, além dos administradores, pode ver cada módulo inteiro ou só alguns processos. A pessoa também precisa da permissão "Mapa de processos" no perfil (Usuários e Perfis). Use o filtro Módulo para ir direto a um módulo.</p>`
        + mods.map((m) => `<div class="mp-lib-mod"><h4><span>${esc(m.icone || "")} ${esc(m.nome)}</span><small style="color:#64748b">${m.processos.length} processos</small></h4>
          <div style="font-size:.75rem;font-weight:800;color:#475569;margin-bottom:4px">MÓDULO INTEIRO</div>${this.pessoasHtml("modulos", m.id, this.cfg.liberacoes.modulos[m.id])}
          <details><summary>Liberar processos um a um</summary>${m.processos.map((p) => `<div class="mp-lib-proc"><span>${esc(p.nome)}</span>${this.pessoasHtml("processos", p.id, this.cfg.liberacoes.processos[p.id])}</div>`).join("")}</details></div>`).join("");
    },
    async liberar(chave, email, tirar) {
      const [tipo, id] = chave.split("|");
      if (!email) return;
      const ok = await this.gravar((c) => {
        const L = c.liberacoes[tipo]; const atual = (L[id] || []).map((x) => String(x).toLowerCase());
        const novo = tirar ? atual.filter((x) => x !== email) : (atual.indexOf(email) < 0 ? atual.concat(email) : atual);
        if (novo.length) L[id] = novo; else delete L[id];
      });
      if (ok) { toast(tirar ? "Liberação retirada." : "Liberado."); this.render(); }
    },

    // ---------- Ligações entre processos ----------
    ligacoesHtml(fil) {
      const R = this.rede();
      const procs = fil.reduce((a, m) => a.concat(m.processos), []);
      const linhas = [];
      procs.forEach((p) => (R.saidas[p.id] || []).forEach((l) => linhas.push({ p, l })));
      const soltos = procs.filter((p) => this.situacao(p) === "solto");
      const agu = procs.filter((p) => this.situacao(p) === "aguardando");
      const tab = linhas.length ? `<div class="cc-scroll" style="max-height:none"><table class="cc-table is-confortavel"><thead><tr><th>Processo</th><th>Ligação</th><th>Com o processo</th><th>Por quê</th></tr></thead><tbody>
        ${linhas.map(({ p, l }) => `<tr><td style="white-space:normal">${this.irHtml(p.id)}<br><small style="color:#64748b">${esc(R.nomes[p.id].mod)}</small></td><td><b>${esc(LIG[l.tipo] || l.tipo)}</b></td><td style="white-space:normal">${this.irHtml(l.para)}<br><small style="color:#64748b">${esc(R.nomes[l.para].mod)}</small></td><td style="white-space:normal">${esc(l.texto)}</td></tr>`).join("")}
        </tbody></table></div>` : '<div class="mp-vazio">Nenhuma ligação com os filtros escolhidos.</div>';
      const lista = (titulo, L, extra) => (L.length ? `<div class="mp-box" style="margin-top:12px"><h5>${titulo} (${L.length})</h5><ul>${L.map((p) => `<li>${this.irHtml(p.id)} <small style="color:#64748b">${esc(R.nomes[p.id].mod)}</small>${extra ? `<br><small>${esc(extra(p))}</small>` : ""}</li>`).join("")}</ul></div>` : "");
      return `<p class="mp-resumo"><b>${linhas.length}</b> ligaç${linhas.length === 1 ? "ão" : "ões"} saindo dos processos filtrados. <b>Dispara</b>: um processo inicia o outro. <b>Depende de</b>: precisa que o outro tenha acontecido antes. <b>Compartilha com</b>: os dois mexem no mesmo dado, documento ou etapa (vigiar conflito). <b>Substitui</b>: um tomou o lugar do outro.</p>${tab}
        ${lista("⏳ Aguardando decisão", agu, (p) => p.pendencia)}${lista("⚪ Processos soltos (sem ligação)", soltos)}`;
    },

    // ---------- Rotinas ----------
    rotinasHtml() {
      const q = semAcento(this.F.q);
      const mod = this.F.mod ? (this.visiveis().find((m) => m.id === this.F.mod) || {}).nome : "";
      const R = (this.base().rotinas || []).filter((r) => (!q || semAcento([r.nome, r.oQueFaz, r.modulo, r.caminho].join(" ")).indexOf(q) >= 0)
        && (!mod || semAcento(r.modulo).indexOf(semAcento(mod).split(" (")[0]) >= 0 || semAcento(mod).indexOf(semAcento(r.modulo)) >= 0));
      if (!R.length) return '<div class="mp-vazio">Nenhuma rotina com a pesquisa e os filtros escolhidos.</div>';
      return `<p class="mp-resumo"><b>${R.length}</b> rotina${R.length === 1 ? "" : "s"} que o servidor roda sozinho, sem ninguém clicar. Horários em Brasília. A situação de cada execução fica em Segurança > Saúde das rotinas.</p>
        <div class="cc-scroll" style="max-height:none"><table class="cc-table is-confortavel"><thead><tr><th>Rotina</th><th>Quando roda</th><th>O que faz</th><th>Módulo</th><th>Grava / envia</th></tr></thead><tbody>
        ${R.map((r) => `<tr><td style="font-weight:700;white-space:normal">${esc(r.nome)}<br><code style="font-size:.68rem;color:#64748b;font-weight:400">${esc(r.caminho)}</code></td><td style="white-space:normal">${esc(r.horario)}</td><td style="white-space:normal">${esc(r.oQueFaz)}</td><td>${esc(r.modulo)}</td><td style="white-space:normal">${esc(r.grava || "")}</td></tr>`).join("")}
        </tbody></table></div>`;
    },

    // ---------- Eventos ----------
    abrirEditor(id, foco) {
      const a = this.acharProc(id); if (!a) return;
      this.editando = Object.assign(clone(a.p), { _modulo: a.m.id });
      this.editFoco = foco == null ? -1 : foco;
      this.render();
      const alvo = foco != null && document.querySelector(`#mapa-processos-root .mp-ed-etapa[data-mp-i="${foco}"]`);
      (alvo || document.getElementById("mapa-processos-root")).scrollIntoView({ behavior: "smooth", block: alvo ? "center" : "start" });
    },
    ligar(root) {
      root.querySelectorAll("[data-mp-rmn]").forEach((n) => {
        n.addEventListener("mouseenter", () => this.realcarRamo(n.getAttribute("data-mp-rmn")));
        n.addEventListener("mouseleave", () => this.realcarRamo(""));
      });
      const inp = document.getElementById("mp-busca");
      if (inp) inp.addEventListener("input", () => {
        this.F.q = inp.value; this.procAberto = ""; this.etapaSel = -1; this.guardarFiltros();
        const pos = inp.selectionStart; this.render();
        const n = document.getElementById("mp-busca"); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) { /* ok */ } }
      });
      root.onclick = async (ev) => {
        const ir = ev.target.closest("[data-mp-ir]");
        if (ir && !this.editando) { this.procAberto = ir.getAttribute("data-mp-ir"); this.etapaSel = -1; this.render(); return root.scrollIntoView({ behavior: "smooth", block: "start" }); }
        const no = ev.target.closest("[data-mp-etapa]");
        if (no && !this.editando) {
          const ach = this.acharProc(this.procAberto); if (!ach) return;
          this.etapaSel = Number(no.getAttribute("data-mp-etapa"));
          root.querySelectorAll(".mp-fx-n.on,.mp-fx-dz.on").forEach((x) => x.classList.remove("on"));
          const forma = root.querySelector(`[data-mp-no="${cssEsc(ach.p.etapas[this.etapaSel].id)}"]`); if (forma) forma.classList.add("on");
          const det = document.getElementById("mp-fx-det"); if (det) det.outerHTML = this.detalheHtml(ach.p);
          return;
        }
        const lg = ev.target.closest("[data-mp-lig-add],[data-mp-lig-del]");
        if (lg && this.editando) {
          this.lerEditor(); const L = this.editando.ligacoes = this.editando.ligacoes || [];
          if (lg.dataset.mpLigAdd) L.push({ para: "", tipo: "dispara", texto: "" }); else L.splice(Number(lg.dataset.mpLigDel), 1);
          const y = window.scrollY; this.render(); window.scrollTo(0, y); return;
        }
        const t = ev.target.closest("[data-mp-limpar],[data-mp-proc],[data-mp-voltar],[data-mp-editar],[data-mp-restaurar],[data-mp-novo],[data-mp-add],[data-mp-mov],[data-mp-del],[data-mp-cancelar],[data-mp-salvar],[data-mp-excluir-proc],[data-mp-lib-add],[data-mp-lib-tirar]");
        if (!t) return;
        const d = t.dataset;
        if (d.mpLimpar) { this.F = Object.assign({}, FILTRO_VAZIO, { ver: this.F.ver }); this.procAberto = ""; this.guardarFiltros(); return this.render(); }
        if (d.mpProc) { this.procAberto = d.mpProc; this.etapaSel = -1; this.render(); return root.scrollIntoView({ behavior: "smooth", block: "start" }); }
        if (d.mpVoltar) { this.procAberto = ""; this.etapaSel = -1; return this.render(); }
        if (d.mpEditar) return this.abrirEditor(d.mpEditar, d.mpFoco != null ? Number(d.mpFoco) : null);
        if (d.mpNovo) {
          this.editando = { id: d.mpNovo + ".novo-" + Date.now().toString(36), _modulo: d.mpNovo, _criando: true, _novo: true, nome: "", objetivo: "", gatilho: "manual", onde: "", quem: "",
            etapas: [{ id: "n1", tipo: "operador", texto: "" }, { id: "n2", tipo: "fim", texto: "" }], automacoes: [], documentos: [], integracoes: [], travas: [] };
          this.editFoco = -1;
          return this.render();
        }
        if (d.mpAdd || d.mpMov || d.mpDel) {
          this.lerEditor(); const L = this.editando.etapas;
          const box = t.closest(".mp-ed-etapa"); const i = box ? Number(box.getAttribute("data-mp-i")) : -1;
          if (d.mpAdd) L.splice(Math.max(0, L.length - (L.length && L[L.length - 1].tipo === "fim" ? 1 : 0)), 0, { id: "n" + Date.now().toString(36), tipo: "sistema", texto: "" });
          else if (d.mpDel) L.splice(i, 1);
          else { const j = i + Number(d.mpMov); if (j >= 0 && j < L.length) { const x = L[i]; L[i] = L[j]; L[j] = x; } }
          const y = window.scrollY; this.render(); window.scrollTo(0, y);
          return;
        }
        if (d.mpCancelar) { const criando = this.editando && this.editando._criando; this.editando = null; this.editFoco = -1; if (criando) this.procAberto = ""; return this.render(); }
        if (d.mpSalvar) return this.salvarEdicao();
        if (d.mpExcluirProc) {
          const ed = this.editando;
          if (!(await confirmar("Excluir o processo \"" + (ed.nome || "novo") + "\" do mapa?"))) return;
          if (ed._criando) { this.editando = null; this.procAberto = ""; return this.render(); }
          const ok = await this.gravar((c) => { Object.keys(c.novos).forEach((k) => { c.novos[k] = (c.novos[k] || []).filter((p) => p.id !== ed.id); }); delete c.alterados[ed.id]; });
          if (ok) { this.editando = null; this.procAberto = ""; toast("Processo excluído."); this.render(); }
          return;
        }
        if (d.mpRestaurar) {
          if (!(await confirmar("Voltar este processo ao levantamento original? Os ajustes feitos nele serão descartados."))) return;
          const ok = await this.gravar((c) => { delete c.alterados[d.mpRestaurar]; });
          if (ok) { toast("Processo restaurado."); this.render(); }
          return;
        }
        if (d.mpLibAdd) { const sel = root.querySelector(`[data-mp-lib-sel="${cssEsc(d.mpLibAdd)}"]`); return this.liberar(d.mpLibAdd, sel && sel.value, false); }
        if (d.mpLibTirar) { const [tipo, id, email] = d.mpLibTirar.split("|"); return this.liberar(tipo + "|" + id, email, true); }
      };
      root.onkeydown = (ev) => { const c = ev.target.closest && ev.target.closest("[data-mp-proc],[data-mp-ir]"); if (c && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); c.click(); } };
      root.onchange = (ev) => {
        const f = ev.target.closest && ev.target.closest("[data-mp-f]");
        if (f) {
          this.F[f.getAttribute("data-mp-f")] = f.value;
          if (this.editando) this.editando = null;
          this.procAberto = ""; this.etapaSel = -1; this.guardarFiltros();
          return this.render();
        }
        const s = ev.target.closest && ev.target.closest('.mp-ed-etapa [data-mp-ed="tipo"]');
        if (s) { this.lerEditor(); const y = window.scrollY; this.render(); window.scrollTo(0, y); }
      };
    }
  };

  window.MapaProcessosApp = App;
})();
