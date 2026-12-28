/* Órion (transição) › Análise de orçamento — igual à tela atual do ML Órion (Orçamento › Análise de Orçamento).
 * YTD = realizado do ano até o mês de corte; YTG = forecast do ano depois do corte; FY = YTD + YTG.
 * Comparado com o orçado (ou o forecast de mesma versão) do ano seguinte. Cheio e MLDU lado a lado (MLDU = % de consolidação
 * da empresa no cadastro de Empresas do Integra). Despesas ou receitas (filtro Tipo), sempre com o valor positivo.
 * Filtros: tipo, diretoria, departamento, empresas, grupo, empreendimento, ano, comparar com, versão e corte YTD.
 * Navegação na visão DFC do Integra: empresa › grupo › empreendimento › plano, mês a mês, com semáforo. Só leitura. */
function criarOrionAnalise(cfg) {
  cfg = cfg || {};
  const NOME = cfg.nome || "OrionAnaliseApp";
  return {
  ano: String(new Date().getFullYear()),
  cfg,
  tipo: cfg.tipoFixo || "DESPESAS", diretoria: "", dept: "TODOS", versao: "", base: cfg.grupoPermitido ? "orcamento_ano" : "orcamento", corte: null,
  ver: "real_fc", planos: [], plAberto: false, plBusca: "", diretorias: [], dirAberto: false, dirBusca: "", maisAberto: false, visao: "individual", meses: [], mesAberto: false, mesBusca: "", anos: [], anoAberto: false, anoBusca: "", anoRefSel: null, _req: 0, grupo: "", grupos: [], grpAberto: false, grpBusca: "", cc: "", ccs: [], ccAberto: false, ccBusca: "",
  empresas: [], empAberto: false, empBusca: "",
  series: { n: true, ref: true, n_mldu: false, ref_mldu: false }, colunas: "mensal",
  cabs: { orcamentos: null, forecasts: null },
  cadDep: null, fechamento: [],
  dados: null, abertos: {}, carregando: false, erro: "", passo: "",
  escondeZero: true, emMil: false, busca: {}, recolhidas: {}, // visual da tela por área (10/12/2026)
  aba: "resumo", resPer: "ytd", calcEm: null, // aba Resumo da tela por área (11/12/2026)
  // remodelagem da tela por área (12/12/2026, imagens aprovadas pelo Marcelo): Orçado | Forecast, período da tela toda
  // (YTD/YTG/FY ou meses), unidade Mil | Milhões e o realizado do ano anterior só como valor. Abre sempre assim:
  modoA: "orcado", per: "fy", unid: "mil", comAnt: false, carregandoAnt: false,
  COL: { orcamentos: { cab: "orion_orcamentos", itens: "orion_orcamento_itens" }, forecasts: { cab: "orion_forecasts", itens: "orion_forecast_itens" } },
  MESES: ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"],

  C() { return window.OrionOrcamentoCalc; },
  R() { return window.OrionRealizado; },
  fc() { return window.OrionBanco; },
  root() { return document.getElementById(cfg.root || "orion-analise-root"); },
  /** Grupos da Visão DFC que esta tela oferece no filtro (a por Área: 04, 05 e 01.04 Distratos, com os filhos). */
  gruposDaTela(lista) {
    const rot = (g) => `${g.code || g.codigo || ""} ${g.name || g.nome || g.id}`.trim();
    return typeof cfg.grupoPermitido === "function" ? lista.filter((g) => cfg.grupoPermitido(rot(g))) : lista;
  },
  esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); },

  init() { if (window.OrionFiltros) window.OrionFiltros.estilosGrade(); this.estilos(); this.render(); if (!this.cabs.orcamentos) this.lerCabecalhos(); },

  estilos() {
    if (document.getElementById("oan-estilos")) return;
    const st = document.createElement("style");
    st.id = "oan-estilos";
    st.textContent = `
      .oan-tab td, .oan-tab th { white-space:nowrap; font-size:0.7rem; padding:4px 6px !important; }
      .oan-tab tr.oan-empresa td { background:#e2e8f0 !important; font-weight:800; cursor:pointer; border-left:3px solid #105436; }
      .oan-tab tr.oan-grupo td { background:#f1f5f9 !important; font-weight:700; cursor:pointer; }
      .oan-tab tr.oan-centro td { background:#f8fafc !important; font-weight:600; cursor:pointer; }
      .oan-tab tr.oan-total td { background:#105436 !important; color:#fff !important; font-weight:800; }
      .oan-tab th.oan-mes { text-align:center; border-left:2px solid #cbd5e1; }
      .oan-tab td.oan-ini { border-left:2px solid #e2e8f0; }
      .oan-tab .oan-cod { color:#64748b; font-family:monospace; margin-right:6px; }
      .oan-cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(260px,1fr)); gap:12px; margin-bottom:12px; }
      .oan-card { border:1px solid #e2e8f0; border-radius:10px; padding:10px 14px; background:#fff; font-size:0.75rem; }
      .oan-card .l { display:flex; justify-content:space-between; padding:2px 0; }
      .oan-card .big { font-size:1.05rem; font-weight:800; }
      .oan-dot { display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:4px; vertical-align:middle; }
      .oan-neg { color:#b91c1c; }
      /* visual da tela por área (10/12/2026): cartões, barra única e tabelas mais limpas */
      .oan-card2 { border:1px solid #e2e8f0; border-radius:12px; padding:16px 18px; background:#fff; font-size:0.85rem; }
      .oan-card2 .t { display:flex; justify-content:space-between; align-items:center; gap:8px; }
      .oan-card2 .t b { font-size:0.95rem; font-weight:700; color:#0f172a; } .oan-card2 .t .p { color:#64748b; margin-left:6px; font-size:0.85rem; }
      .oan-card2 .v { font-size:1.75rem; font-weight:600; margin:12px 0 4px; color:#0f172a; font-variant-numeric:tabular-nums; line-height:1.15; }
      .oan-card2 .r { color:#64748b; font-size:0.82rem; } .oan-card2 .d { font-weight:600; margin-top:8px; font-size:0.9rem; }
      .oan-selo { border-radius:8px; padding:4px 10px; font-size:0.75rem; font-weight:600; white-space:nowrap; }
      .oan-selo.verde { background:#e7f6ee; color:#105436; } .oan-selo.amarelo { background:#fef3c7; color:#92400e; } .oan-selo.vermelho { background:#fee2e2; color:#991b1b; } .oan-selo.azul { background:#e0f2fe; color:#075985; } .oan-selo.cinza { background:#f1f5f9; color:#475569; }
      .oan-c-verde { color:#15803d; } .oan-c-amarelo { color:#b45309; } .oan-c-vermelho { color:#b91c1c; } .oan-c-azul { color:#0369a1; } .oan-c-cinza { color:#64748b; }
      .oan-barra { display:flex; align-items:center; flex-wrap:wrap; gap:16px; margin:0 0 12px; padding:8px 12px; border:1px solid #e2e8f0; border-radius:12px; background:#fff; }
      .oan-seg { display:inline-flex; border:1px solid #cbd5e1; border-radius:8px; overflow:hidden; }
      .oan-seg button { border:0; background:#fff; padding:0 12px; height:32px; font-size:0.75rem; font-weight:600; color:#334155; cursor:pointer; white-space:nowrap; }
      .oan-seg button.on { background:#105436; color:#fff; }
      .oan-leg { margin-left:auto; font-size:0.72rem; color:#64748b; display:flex; gap:6px; align-items:center; flex-wrap:wrap; }
      .oan-info { display:inline-flex; width:18px; height:18px; border-radius:50%; border:1px solid #94a3b8; align-items:center; justify-content:center; font-size:0.68rem; font-weight:800; color:#475569; cursor:help; }
      .oan-sec { display:flex; align-items:center; flex-wrap:wrap; gap:8px; margin:16px 0 6px; }
      .oan-sec-t { border:0; background:none; padding:0; font-size:0.95rem; color:#0f172a; cursor:pointer; display:inline-flex; align-items:center; gap:6px; }
      .oan-sec-s { font-size:0.7rem; color:#64748b; }
      .oan-busca { height:32px; box-sizing:border-box; border:1px solid #cbd5e1; border-radius:8px; padding:0 10px; font-size:0.75rem; width:230px; margin:0; }
      .oan-sec .btn.oan-mini { height:32px; padding:0 12px; font-size:0.72rem; margin:0; display:inline-flex; align-items:center; }
      .oan-area .oan-z { color:#cbd5e1 !important; }
      .oan-area th.oan-mes { border-left:2px solid #64748b; }
      .oan-area td.oan-ini { border-left:2px solid #94a3b8; }
      .oan-area td.oan-alt { box-shadow:inset 0 0 0 999px rgba(16,84,54,.04); }
      .oan-nf-tag { display:inline-block; margin-left:4px; padding:0 5px; border-radius:4px; background:#fef3c7; color:#92400e; font-size:0.66rem; font-weight:700; }
      .oan-estim { font-size:0.72rem; color:#475569; }
      .oan-area td.oan-nf, .oan-area th.oan-nf { box-shadow:inset 0 0 0 999px rgba(245,158,11,.10); }
      .oan-area td.oan-ab, .oan-area th.oan-ab { box-shadow:inset 0 0 0 999px rgba(100,116,139,.09); }
      .oan-area td.oan-ext, .oan-area th.oan-ext { color:#105436; }
      .oan-area tr.oan-fora td { opacity:.5; }
      .oan-atalhos { display:inline-flex; flex-wrap:wrap; gap:4px 14px; padding-left:12px; border-left:1px solid #e2e8f0; }
      .oan-area td.oan-var { font-weight:700; }
      .oan-area .oan-cod { font-family:inherit; font-size:0.66rem; color:#94a3b8; }
      .oan-area thead { z-index:6; }
      .oan-area tbody tr:not(.oan-empresa):not(.oan-grupo):not(.oan-centro):not(.oan-total) td:first-child { background:#fff !important; }
      .oan-area tbody tr:not(.oan-total):hover td:first-child { background:#e7f6ee !important; }
      .oan-area tbody td:first-child { z-index:2 !important; }
      .oan-area tbody tr.oan-total td:first-child { z-index:5 !important; }
      /* 10/12/2026: o estilo antigo das linhas (cinza, negrito, barra verde em cada célula) não vale na tela por área */
      .oan-area.oan-tab th { text-transform:none; }
      .oan-area.oan-tab tbody tr.oan-empresa td, .oan-area.oan-tab tbody tr.oan-grupo td, .oan-area.oan-tab tbody tr.oan-centro td { background:#fff !important; border-left:0; font-weight:400; }
      .oan-area.oan-tab tbody tr.oan-empresa td:first-child { font-weight:600; }
      .oan-area.oan-tab tbody tr.oan-grupo td, .oan-area.oan-tab tbody tr.oan-centro td { background:#f3faf6 !important; font-weight:600; }
      .oan-area.oan-tab tbody tr:not(.oan-total):hover td { background:#e7f6ee !important; }
      .oan-area.oan-tab tbody td.oan-ini { border-left:2px solid #94a3b8 !important; }
      .oan-area.oan-tab td.oan-c-verde { color:#15803d !important; } .oan-area.oan-tab td.oan-c-amarelo { color:#b45309 !important; } .oan-area.oan-tab td.oan-c-vermelho { color:#b91c1c !important; } .oan-area.oan-tab td.oan-c-azul { color:#0369a1 !important; } .oan-area.oan-tab td.oan-c-cinza { color:#64748b !important; }
      .oan-area.oan-tab tbody td.oan-z { color:#cbd5e1 !important; }
      .oan-area.oan-tab tbody tr.oan-total td.oan-c-verde { color:#bbf7d0 !important; } .oan-area.oan-tab tbody tr.oan-total td.oan-c-vermelho { color:#fecaca !important; } .oan-area.oan-tab tbody tr.oan-total td.oan-c-amarelo { color:#fde68a !important; } .oan-area.oan-tab tbody tr.oan-total td.oan-c-azul { color:#bae6fd !important; } .oan-area.oan-tab tbody tr.oan-total td.oan-c-cinza { color:#e2e8f0 !important; } .oan-area.oan-tab tbody tr.oan-total td.oan-z { color:#6b9e86 !important; }
      .oan-bloco { border:1px solid #e2e8f0; border-radius:12px; background:#fff; padding:4px 12px 12px; margin-top:12px; }
      .oan-bloco .oan-sec { margin:8px 0 8px; }
      .oan-busca { padding-left:30px !important; background:#fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2364748b' stroke-width='2' stroke-linecap='round'%3E%3Ccircle cx='11' cy='11' r='7'/%3E%3Cpath d='M21 21l-4.3-4.3'/%3E%3C/svg%3E") no-repeat 10px center; }
      .oan-area tr.oan-total td { position:sticky; bottom:0; z-index:3; }
      .oan-area tr.oan-total td:first-child { z-index:5; }
      .oan-area tr.oan-total td.oan-c-verde { color:#bbf7d0 !important; } .oan-area tr.oan-total td.oan-c-vermelho { color:#fecaca !important; } .oan-area tr.oan-total td.oan-c-amarelo { color:#fde68a !important; } .oan-area tr.oan-total td.oan-c-azul { color:#bae6fd !important; }
      .oan-area tr.oan-total td.oan-z { color:#6b9e86 !important; }
      .oan-nav .btn, .oan-nav span { white-space:nowrap; }
      /* abas Resumo | Detalhamento e aba Resumo da tela por área (11/12/2026) */
      .oan-abas { display:flex; align-items:flex-end; gap:4px; border-bottom:1px solid #e2e8f0; margin:0 0 12px; }
      .oan-abas button { border:0; background:none; padding:8px 20px; font-size:0.9rem; font-weight:600; color:#64748b; cursor:pointer; border-radius:10px 10px 0 0; }
      .oan-abas button.on { background:#e7f6ee; color:#105436; }
      .oan-abas-i { margin-left:auto; font-size:0.75rem; color:#64748b; padding:0 4px 8px; white-space:nowrap; }
      .oan-res-on .oan-cards { margin-bottom:10px; }
      .oan-res-on .oan-card2 { padding:8px 16px; }
      .oan-res-on .oan-card2 .v { font-size:1.4rem; margin:4px 0 2px; }
      .oan-res-on .oan-card2 .r, .oan-res-on .oan-card2 .d { display:inline; margin:0; font-size:0.8rem; }
      .oan-res-on .oan-card2 .d { margin-left:10px; white-space:nowrap; }
      .oan-res-on .oaf { padding:10px 14px; }
      /* faixa de cima do Resumo (11/12/2026): cartões empilhados à esquerda (valor e variação na mesma linha) + gráfico mensal */
      .oan-res-topo { display:grid; grid-template-columns:340px minmax(0, 1fr); gap:12px; margin-bottom:12px; align-items:stretch; }
      .oan-res-topo .oan-cards { grid-template-columns:1fr; gap:8px; margin:0; }
      .oan-res-topo .oan-card2 { display:grid; grid-template-columns:auto 1fr; grid-template-areas:"t t" "v d" "r r"; column-gap:10px; align-items:baseline; padding:8px 14px; }
      .oan-res-topo .oan-card2 .t { grid-area:t; } .oan-res-topo .oan-card2 .v { grid-area:v; font-size:1.3rem; margin:2px 0 0; }
      .oan-res-topo .oan-card2 .d { grid-area:d; display:block; margin:0; text-align:right; font-size:0.78rem; white-space:nowrap; }
      .oan-res-topo .oan-card2 .r { grid-area:r; display:block; margin:0; font-size:0.72rem; color:#64748b; }
      .oan-res-topo .oan-selo { padding:2px 8px; font-size:0.7rem; }
      .oan-res-gf { border:1px solid #e2e8f0; border-radius:12px; background:#fff; padding:10px 14px; display:flex; flex-direction:column; min-width:0; }
      .oan-res-gf-h { display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:4px; }
      .oan-res-gf-h b { font-size:0.88rem; color:#0f172a; }
      .oan-res-gf-l { display:flex; gap:12px; flex-wrap:wrap; font-size:0.72rem; color:#64748b; }
      .oan-res-gf-l i { display:inline-block; width:10px; height:10px; border-radius:2px; margin-right:4px; vertical-align:-1px; }
      .oan-res-gf-c { position:relative; flex:1; min-height:170px; }
      @media (max-width: 1199px) { .oan-res-topo { grid-template-columns:1fr; } .oan-res-gf-c { height:200px; } }
      .oaf-acao .btn.oaf-mais { height:40px; min-height:40px; margin:0; padding:0 14px; display:inline-flex; align-items:center; gap:6px; box-sizing:border-box; white-space:nowrap; font-size:0.85rem; font-weight:600; color:#105436; }
      .oan-res-h { display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin:2px 0 8px; }
      .oan-res-h b { font-size:0.95rem; color:#0f172a; }
      .oan-res-s { font-size:0.75rem; color:#64748b; }
      .oan-res-mes { font-size:0.75rem; color:#64748b; background:#f1f5f9; border-radius:999px; padding:2px 10px; white-space:nowrap; }
      .oan-res-mes b { font-weight:600; color:#334155; }
      .oan-res-mes, .oan-res-nota { cursor:help; }
      .oan-res-nota { font-size:0.6875rem; color:#64748b; white-space:nowrap; }
      .oan-res-g { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:12px; align-items:start; }
      .oan-res-col { display:grid; gap:12px; align-content:start; min-width:0; } /* Empresas com Centros de custo embaixo */
      .oan-res-t col.cv { width:76px; } .oan-res-t col.cp { width:52px; } .oan-res-t col.cn, .oan-res-t col.cr, .oan-res-t col.ca { width:68px; } .oan-res-t.oan-res-a th:nth-child(4), .oan-res-t.oan-res-a tr.r td:nth-child(4) { color:#64748b; }
      /* abaixo de 1600 px (notebook): só nome, Var e % (Real+FCST e Orç ficam na dica da linha), para o nome não cortar */
      @media (max-width: 1599px) { .oan-res-t col.cn, .oan-res-t col.cr, .oan-res-t col.ca { width:0; } .oan-res-t.oan-res-a th:nth-child(4), .oan-res-t.oan-res-a tr.r td:nth-child(4) { padding:0 !important; font-size:0; overflow:hidden; visibility:hidden; border:0; } .oan-res-t th:nth-child(2), .oan-res-t th:nth-child(3), .oan-res-t tr.r td:nth-child(2), .oan-res-t tr.r td:nth-child(3) { padding:0 !important; font-size:0; overflow:hidden; visibility:hidden; border:0; } .oan-res-t col.cv { width:66px; } .oan-res-t col.cp { width:44px; } .oan-res-t td, .oan-res-t th { padding-left:6px; padding-right:6px; } }
      @media (max-width: 1199px) { .oan-res-g { grid-template-columns:repeat(2, minmax(0, 1fr)); } }
      .oan-res-t { border:1px solid #e2e8f0; border-radius:12px; background:#fff; overflow:hidden; min-width:0; }
      .oan-res-cap { display:flex; justify-content:space-between; align-items:center; padding:8px 12px; border-bottom:1px solid #e2e8f0; }
      .oan-res-cap b { font-size:0.88rem; color:#0f172a; }
      .oan-res-cap button, .oan-res-pe button { border:0; background:none; color:#1b8253; cursor:pointer; font-size:0.75rem; font-weight:600; padding:0; }
      .oan-res-t table { width:100%; border-collapse:collapse; table-layout:fixed; font-size:0.78rem; }
      .oan-res-t th { font-weight:600; color:#64748b; text-align:right; padding:5px 8px; font-size:0.7rem; white-space:nowrap; }
      .oan-res-t td { text-align:right; padding:4px 8px; white-space:nowrap; font-variant-numeric:tabular-nums; color:#0f172a; }
      .oan-res-t th:first-child, .oan-res-t td:first-child { text-align:left; padding-left:12px; }
      .oan-res-nm { display:flex; align-items:center; min-width:0; }
      .oan-res-n { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; }
      .oan-res-t tr.r { cursor:pointer; }
      .oan-res-t tr.r:hover td { background:#e7f6ee; }
      .oan-res-t td.oan-res-v { font-weight:700; }
      .oan-res-t tr.fx td { font-size:0.7rem; font-weight:700; padding:3px 12px; text-align:left; }
      .oan-res-t tr.fx.up td { background:#fef2f2; color:#b91c1c; } .oan-res-t tr.fx.dn td { background:#f0fdf4; color:#15803d; }
      .oan-res-t tr.vz td { color:#94a3b8; font-style:italic; text-align:left; }
      .oan-res-t tr.ft td { border-top:1px solid #e2e8f0; color:#64748b; text-align:left; font-size:0.72rem; white-space:normal; }
      .oan-res-3m { display:inline-block; margin-left:6px; padding:0 5px; border-radius:4px; background:#fee2e2; color:#991b1b; font-size:0.65rem; font-weight:700; flex-shrink:0; }
      .oan-res-t tr.r2 { cursor:pointer; } .oan-res-t tr.r2:hover td { background:#e7f6ee; }
      .oan-res-x { display:grid; grid-template-columns:repeat(auto-fit, minmax(320px, 1fr)); gap:12px; margin-top:12px; align-items:start; }
      .oan-res-vem { padding:8px 12px 2px; font-size:0.8rem; color:#475569; } .oan-res-vem b { font-size:1.05rem; color:#0f172a; }
      .oan-res-pl { font-size:0.68rem; color:#64748b; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; line-height:1.2; }
      .oan-res-lei { display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 10px; margin:0 0 12px; padding:10px 14px; border:1px solid #c7e7d6; border-left:4px solid #1b8253; border-radius:0; background:#f6fbf8; font-size:0.82rem; line-height:1.55; color:#0f172a; }
      .oan-res-lei > b { color:#105436; font-size:0.8rem; } .oan-res-lei > span { flex:1 1 520px; } .oan-res-lei > i { font-style:normal; font-size:0.68rem; color:#64748b; }
      .oan-res-pe { display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:8px; font-size:0.75rem; color:#64748b; }
      /* faixa Acima/Abaixo = botão da janela de análise rápida (11/12/2026) */
      .oan-res-fx { display:flex; width:100%; justify-content:space-between; align-items:center; border:0; background:none; color:inherit; font:inherit; padding:0; cursor:pointer; }
      .oan-res-sm { font-weight:700; font-variant-numeric:tabular-nums; }
      .oan-res-top { margin-left:8px; padding:1px 7px; border-radius:999px; background:#e7f6ee; color:#105436; font-size:0.68rem; font-weight:700; vertical-align:1px; }
      .oan-res-t tr.fx:hover td { filter:brightness(0.95); } .oan-res-fx:hover { text-decoration:underline; }
      /* tela grande: o nome quebra em até 2 linhas em vez de cortar (no notebook continua numa linha, para caber sem rolar) */
      @media (min-width: 1800px) { .oan-res-n { white-space:normal; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; line-height:1.25; } }
      .oan-rap-av { display:flex; flex-wrap:wrap; align-items:center; gap:10px; }
      .oan-rap-seg { display:inline-flex; border:1px solid #cbd5e1; border-radius:8px; overflow:hidden; }
      .oan-rap-bt { border:0; background:#fff; padding:4px 12px; font-size:0.78rem; font-weight:600; color:#475569; cursor:pointer; }
      .oan-rap-bt + .oan-rap-bt { border-left:1px solid #cbd5e1; }
      .oan-rap-bt.on.up { background:#fef2f2; color:#b91c1c; } .oan-rap-bt.on.dn { background:#f0fdf4; color:#15803d; }
      .oan-rap-det { margin-left:auto; border:0; background:none; color:#1b8253; font-weight:600; font-size:0.78rem; cursor:pointer; padding:0; }
      /* barra em frase da tela por área (10/12/2026): campos de 40px alinhados, textos sem cortar */
      .oaf { border:1px solid #e2e8f0; border-radius:10px; background:#fff; padding:14px 16px; margin-bottom:12px; box-sizing:border-box; }
      .oaf-topo { display:flex; justify-content:space-between; gap:12px; align-items:flex-start; }
      .oaf-frase { display:flex; flex-direction:column; gap:10px; min-width:0; }
      .oaf-linha { display:flex; flex-wrap:wrap; align-items:center; gap:8px; row-gap:10px; }
      .oaf-w { font-size:0.9rem; color:#475569; white-space:nowrap; }
      .oaf select.oaf-sel { height:40px; box-sizing:border-box; border:1px solid #cbd5e1; border-radius:8px; padding:0 10px 0 12px; font-size:0.88rem; font-weight:600; color:#0f172a; background-color:#fff; width:auto; min-width:0; max-width:none; cursor:pointer; margin:0; }
      .oaf select.oaf-sel:focus { outline:none; border-color:#105436; box-shadow:0 0 0 3px rgba(16,84,54,.12); }
      .oaf .ml-sel input { font-weight:600; text-overflow:clip; }
      .oaf-fake { display:inline-flex; align-items:center; height:40px; box-sizing:border-box; padding:0 12px; border:1px solid #cbd5e1; border-radius:8px; background:#f8fafc; color:#94a3b8; font-size:0.88rem; font-weight:600; white-space:nowrap; }
      .oaf-fake-larga { display:flex; width:100%; }
      .oaf .ml-emp-filter-btn { height:40px; min-height:40px; box-sizing:border-box; border-color:#cbd5e1; border-radius:8px; font-weight:600; }
      .oaf-frase .ml-emp-filter { width:auto; min-width:0; max-width:none; flex:none; }
      .oaf-frase .ml-emp-filter-label { display:none; }
      .oaf-frase .ml-emp-filter-btn span { overflow:visible; text-overflow:clip; }
      .oaf .ml-emp-filter-panel { width:max-content; min-width:max(100%, 320px); max-width:min(640px, 90vw); }
      .oaf .ml-emp-filter-item span { white-space:nowrap; overflow:visible; text-overflow:clip; }
      .oaf-seg button { height:38px; font-size:0.84rem; padding:0 14px; }
      .oaf-seg button small { font-weight:500; opacity:.75; font-size:0.72rem; margin-left:2px; }
      .oaf-seg button:disabled { color:#94a3b8; cursor:not-allowed; background:#f8fafc; }
      .oaf-mes-on .ml-emp-filter-btn { border-color:#1b8253; color:#105436; }
      .oaf-ant { white-space:nowrap; }
      .oan-res-gf-x { margin-left:4px; border:1px solid #cbd5e1; background:#fff; border-radius:6px; width:26px; height:22px; cursor:pointer; color:#334155; font-size:13px; line-height:1; padding:0; }
      .oan-res-gf-x:hover { border-color:#105436; color:#105436; }
      .oan-gmodal { position:fixed; inset:0; background:rgba(15,23,42,.45); z-index:10050; display:flex; align-items:center; justify-content:center; }
      .oan-gmodal-c { background:#fff; border-radius:14px; width:min(1180px,92vw); height:min(560px,84vh); padding:16px 20px; box-shadow:0 20px 50px rgba(0,0,0,.25); display:flex; flex-direction:column; }
      .oan-gmodal-h { display:flex; align-items:center; gap:14px; margin-bottom:8px; flex-wrap:wrap; }
      .oan-gmodal-h b { font-size:0.95rem; color:#0f172a; }
      .oan-gmodal-h button { border:1px solid #cbd5e1; background:#fff; border-radius:8px; width:32px; height:32px; font-size:15px; cursor:pointer; margin-left:auto; }
      .oan-gmodal-g { flex:1; position:relative; min-height:0; }
      .oan-res-vz2 { padding:26px; text-align:center; color:#64748b; background:#f8fafc; border:1px dashed #cbd5e1; border-radius:10px; }
      .oan-ant { color:#64748b !important; }
      /* janelas da tela por área (Fase 4, 14/12/2026) */
      .oan-jan-tx { flex:1; min-width:0; }
      .oan-jan-l1 { display:block; color:#334155; }
      .oan-jan-l2 { display:block; font-size:11px; color:#94a3b8; margin-top:2px; }
      .oan-jan-so { color:#94a3b8 !important; font-weight:400; }
      .oan-jan-faixa { font-weight:700; color:#475569; }
      .oan-jan-ant { text-decoration:underline dotted; cursor:pointer; }
      .oan-jan-ant:hover { color:#105436 !important; }
      .ml-det-total .oan-ant, .ml-det-total [class*="oan-c-"] { color:#fff !important; }
      th.oan-ant { background:#eef2f6 !important; color:#475569 !important; }
      td.oan-ant { background:#f6f8fa; }
      .oaf-acao { display:flex; gap:8px; flex-shrink:0; }
      .oaf-acao .btn.oaf-atualizar { height:40px; min-height:40px; margin:0; padding:0 16px; display:inline-flex; align-items:center; gap:6px; box-sizing:border-box; white-space:nowrap; }
      .oaf-acao .btn svg { width:16px; height:16px; flex-shrink:0; }
      .oaf-sanf { margin-top:12px; border:1px solid #e2e8f0; border-radius:8px; }
      .oaf-sanf-cab { width:100%; display:flex; align-items:center; gap:8px; padding:9px 12px; background:#f8fafc; border:0; border-radius:8px; cursor:pointer; font-size:0.8rem; color:#64748b; text-align:left; flex-wrap:wrap; }
      .oaf-sanf-cab b { color:#105436; font-size:0.84rem; }
      .oaf-seta { color:#105436; width:12px; display:inline-block; }
      .oaf-badge { background:#e7f6ee; color:#105436; border-radius:10px; padding:1px 8px; font-size:0.72rem; font-weight:700; }
      .oaf-sanf-corpo { display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:12px 14px; padding:12px; align-items:end; border-top:1px solid #e2e8f0; }
      .oaf-campo { min-width:0; position:relative; }
      .oaf-sanf-corpo .ml-emp-filter { width:100%; max-width:none; min-width:0; flex:none; }
      .oaf-sanf-corpo .ml-emp-filter-label { white-space:nowrap; }
      .oaf-sanf-corpo select.idx-select { width:100% !important; height:40px; box-sizing:border-box; }
      .oaf-chips { display:flex; flex-wrap:wrap; gap:6px; align-items:center; margin-top:10px; font-size:0.75rem; }
      .oaf-chips-t { color:#64748b; }
      .oaf-chip { border:0; background:#e7f6ee; color:#105436; border-radius:12px; padding:3px 10px; font-size:0.75rem; font-weight:600; cursor:pointer; white-space:nowrap; }
      .oaf-chip:hover { background:#d1eedd; }
      .oaf-limpar { border:0; background:none; color:#1b8253; text-decoration:underline; cursor:pointer; font-size:0.75rem; padding:3px 4px; }
      @media (max-width: 1100px) { .oaf-sanf-corpo { grid-template-columns:repeat(2, minmax(0, 1fr)); } }
      @media (max-width: 700px) { .oaf-topo { flex-direction:column; } .oaf-sanf-corpo { grid-template-columns:1fr; } }
    `;
    document.head.appendChild(st);
  },

  async lerCabecalhos() {
    const fc = this.fc();
    if (!window.OrionBanco.db || !fc) { this.erro = "Banco do Integra ainda não carregou."; return this.render(); }
    try {
      for (const k of ["orcamentos", "forecasts"]) {
        const snap = await fc.getDocs(fc.collection(window.OrionBanco.db, this.COL[k].cab));
        const l = [];
        snap.forEach((d) => l.push(d.data()));
        this.cabs[k] = l;
      }
      const anos = [...new Set(this.cabs.forecasts.concat(this.cabs.orcamentos).map((c) => c.ano))].sort((a, b) => b - a);
      if (anos.length && anos.indexOf(Number(this.ano)) < 0) this.ano = String(anos[0]);
      this.fechamento = (await window.OrionStore.ler("fechamento_meses", [])).itens || [];
      const rDep = await window.OrionStore.ler("departamentos", null);
      this.cadDep = rDep.itens || null; this.cadDepVersao = rDep.versao;
      if (cfg.grupoPermitido) this.dep2027 = await window.OrionStore.ler("departamento_orcamento_2027", null); // departamento das linhas do orçado 2027
      if (cfg.grupoPermitido) await this.lerFotos(); // foto aprovada da divisão 2026/2027 (16/12/2026)
    } catch (e) { this.erro = e.message || String(e); }
    if (cfg.grupoPermitido && !this.erro) {
      const pr = this.lerPrefs() || {};
      // 21/12/2026: abre sempre com todas as áreas da pessoa (o corte é deptsPermitidos). Antes abria no primeiro
      // departamento do e-mail (ou na escolha guardada), e quem está em mais de um departamento só via esse um.
      this.dept = "TODOS";
      this.maisAberto = !!pr.maisAberto;
      // estado inicial (remodelagem, 12/12/2026): ano atual, Orçado, FY, Mil e sem o ano anterior
      const okAnos = this.anosLista().map(String), atual = String(this.anoAtual());
      this.ano = okAnos.indexOf(atual) >= 0 ? atual : String(okAnos[0] || this.ano);
      this.anos = [this.ano]; this.ver = "real_fc"; this.base = "orcamento_ano"; this.versao = "";
      this.modoA = "orcado"; this.versaoA = ""; this.per = "fy"; this.unid = "mil"; this.comAnt = false; this.meses = [];
      this.escondeZero = pr.escondeZero !== false;
      this.aba = pr.aba === "detalhe" ? "detalhe" : "resumo";
      this.corte = null;
      this.aplicarVisao(pr.visao === "consolidada" ? "consolidada" : "individual");
      return this.calcular();
    }
    this.render();
  },

  limpar() { this.dados = null; this.abertos = {}; this.render(); },
  set(campo, v) {
    this[campo] = v;
    if (["ano"].indexOf(campo) >= 0) { this.versao = ""; this.corte = null; }
    if (campo === "diretoria" || campo === "diretorias") this.dept = "TODOS";
    if (campo === "tipo") { this.versao = ""; this.grupo = ""; this.grupos = []; this.cc = ""; this.ccs = []; }
    if (["tipo", "ano", "dept", "diretoria", "diretorias", "versao", "base", "corte", "ver"].indexOf(campo) >= 0) {
      // tela por área (10/12/2026): sem botão Calcular, recalcula sozinha
      if (cfg.grupoPermitido) { this.guardarPrefs(); this.calcular(); } else this.limpar();
    } else this.render();
  },
  /** Período da tela por área: "ano|mês de corte". */
  /** Ano da tela por área (uma escolha); o corte é sempre o último mês fechado. */
  setAno(a) {
    if (!a || String(a) === String(this.ano)) return;
    this.ano = String(a); this.versao = ""; this.corte = null;
    if (cfg.grupoPermitido) {
      this.anos = [this.ano]; this.versaoA = "";
      this.prodSel = []; this.prodBusca = ""; // filtro Produto: os produtos mudam de um ano para outro (21/12/2026)
      // ano sem forecast (ex.: ano futuro): volta para o Orçado
      if (!this.temForecast()) this.modoA = "orcado";
    }
    this.guardarPrefs(); this.calcular();
  },
  /** Remodelagem da tela por área (12/12/2026): o forecast abre na versão mais recente; desde 14/12/2026 (pedido do
   * Marcelo, para ver os cenários do ano) dá para escolher uma versão anterior (versaoA). */
  temForecast() { return this.C().versoesForecast(this.cabs.forecasts || [], this.ano, [this.tipo]).length > 0; },
  /** Versão anterior escolhida e já lida: { versao, corte, nfc }; null = a mais recente. Só vale no modo Forecast. */
  fcVelha() { const d = this.dados; return cfg.grupoPermitido && !this.modoOrc() && d && d.fcV ? d.fcV : null; },
  /** Último mês com realizado no modo Forecast: o corte da versão escolhida (ex.: 3+9 → mar) ou o último mês fechado. */
  corteFc() { const v = this.fcVelha(); return v ? v.corte : (Number(this.dados && this.dados.corte) || 0); },
  setVersaoA(v) {
    const vs = this.C().versoesForecast(this.cabs.forecasts || [], this.ano, [this.tipo]);
    this.versaoA = v && vs.length && vs[0].descricao !== v && vs.some((x) => x.descricao === v) ? v : "";
    this.calcular();
  },
  rotForecast() {
    const fv = this.fcVelha();
    const v = (fv && fv.versao) || (this.dados && this.dados.versao) || ((this.C().versoesForecast(this.cabs.forecasts || [], this.ano, [this.tipo])[0] || {}).descricao) || "";
    const m = String(v).match(/(\d+)\s*\+\s*(\d+)/);
    return m ? `${m[1]}+${m[2]}` : "";
  },
  /** Modo Orçado: Orçado × Realizado (só os meses fechados têm realizado e variação). Modo Forecast: realizado + forecast × orçado. */
  modoOrc() { return !!cfg.grupoPermitido && this.modoA !== "forecast"; },
  setModoA(m) {
    if (m === "forecast" && !this.temForecast()) return;
    this.modoA = m === "forecast" ? "forecast" : "orcado";
    this.render();
  },
  /** Período da tela toda: YTD, YTG ou FY; escolher um tira os meses escolhidos (os dois não valem juntos). */
  setPer(p) { this.per = ["ytd", "ytg", "fy"].indexOf(p) >= 0 ? p : "fy"; this.meses = []; this.render(); },
  /** Chave do período em per{}: com meses escolhidos, "fy" = todos os meses escolhidos. */
  perK() { return this.mesesSel() ? "fy" : (["ytd", "ytg", "fy"].indexOf(this.per) >= 0 ? this.per : "fy"); },
  setUnid(u) { this.unid = u === "mi" ? "mi" : "mil"; this.render(); },
  /** Liga/desliga o realizado do ano anterior (só valor, sem variação). Lê o ano anterior só na primeira vez. */
  setComAnt(v) {
    this.comAnt = !!v;
    if (this.comAnt && this.dados && !this.dados.antL) return this.carregarAnt();
    this.render();
  },
  async carregarAnt() {
    const d = this.dados, req = this._req;
    if (!d) return;
    this.carregandoAnt = true; this.render();
    try {
      const l = await this.lerRealizadoAno(Number(this.ano) - 1, d.empresas, cfg.grupoPermitido ? this.deptsFiltro() || this.idsDeptsCad() : this.deptsFiltro(), d.tipo, !!cfg.grupoPermitido);
      if (req === this._req && this.dados === d) { d.antL = l; d.anoAnt = Number(this.ano) - 1; }
    } catch (e) { this.erro = "Realizado do ano anterior: " + (e.message || String(e)); }
    this.carregandoAnt = false;
    this.render();
  },
  /** Unidade da tela (Mil = 0 casas; Milhões = 3 casas nas tabelas e indicadores, dec no gráfico). Abaixo de R$ 500 = null ("–"). */
  fmU(c, dec) {
    const v = this.C().reais(c || 0), a = Math.abs(v);
    if (a < 500) return null; // nas duas unidades o menor número mostrado é R$ 1 mil
    const t = this.unid === "mi" ? (a / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: dec == null ? 3 : dec, maximumFractionDigits: dec == null ? 3 : dec }) : Math.round(a / 1000).toLocaleString("pt-BR");
    return (v < 0 ? "-" : "") + t;
  },
  uTxt() { return this.unid === "mi" ? "R$ milhões" : "R$ mil"; },
  uCurto() { return this.unid === "mi" ? "mi" : "mil"; },
  /** Valores de um nó num período, pela regra do modo (Orçado × Realizado ou Forecast × Orçado) e da Visão:
   * { n (null = sem realizado), ref (o que aparece), rb (base da variação), v (null = sem variação), ant }. */
  /** Orçado × realizado do ano anterior (pedido do Marcelo, 14/12/2026): no modo Orçado, com "Comparar com ano−1" ligado
   * e nenhum mês fechado no período (ano futuro ou YTG), a variação é Orçado − Real aa, sobre o Real aa. Fora disso, nada muda. */
  orcXant() { return !!cfg.grupoPermitido && this.modoOrc() && this.comAnt && !!(this.dados && this.dados.antL) && !this.mesesFechadosTela().length; },
  /** Nome do ano anterior na comparação: "2026 real+FCST" quando as abas compararam com o fechamento do ano anterior (pago até
   * o corte + último forecast; decisão do Marcelo, 15/12/2026), senão "realizado 2026". curto = "26 real+FCST" / "Real 26". */
  rotAnt(curto) {
    const a = Number(this.ano) - 1, aa = String(a).slice(2), d = this.dados;
    const f = !!(d && d.antFech && d.antL && d.antL === d.antFech.total && d.antFech.corte < 12);
    return f ? `${curto ? aa : a} real+FCST` : curto ? "Real " + aa : "realizado " + a;
  },
  /** FY (ou meses escolhidos) no modo Orçado com meses fechados e abertos no período e o pago do ano já lido. */
  /** Corte da tela (14/12/2026, decisão do Marcelo): no modo Orçado da tela por área, o realizado vai até o último mês
   * completo do calendário (ano atual: o mês anterior ao de hoje; ano passado: dez; ano futuro: nenhum), com o pago no
   * Sienge nos meses ainda não fechados em Configurações › Fechamento de meses. Sem o pago lido, ou no modo Forecast,
   * vale o último mês fechado (dados.corte). */
  corteTela() {
    const d = this.dados, c = Number(d && d.corte) || 0;
    if (!cfg.grupoPermitido || !this.modoOrc() || !d || !d.pagoL) return c;
    const hoje = new Date(), y = hoje.getFullYear(), a = Number(this.ano);
    return Math.max(c, a < y ? 12 : a > y ? 0 : hoje.getMonth());
  },
  /** Mês do calendário em andamento (0 = jan … 11 = dez) quando a tela é do ano atual; senão -1. */
  mesAndamento() { const h = new Date(); return Number(this.ano) === h.getFullYear() ? h.getMonth() : -1; },
  /** Meses depois do último fechado que já entram pelo pago (ex.: ago a nov). */
  mesesNaoFechados() { const c = Number(this.dados && this.dados.corte) || 0, cT = this.corteTela(); return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].filter((m) => m > c && m <= cT); },
  /** Substituída pelo corte da tela (14/12/2026): o FY não compara mais o pago com meses que ainda não aconteceram. */
  fyPago(k) {
    return false;
  },
  fyPagoAntigo(k) {
    if (!cfg.grupoPermitido || !this.modoOrc() || (k || this.perK()) !== "fy" || !(this.dados && this.dados.pagoL)) return false;
    const c = Number(this.dados.corte) || 0, ms = this.mesesSel();
    return ms ? ms.some((m) => m <= c) && ms.some((m) => m > c) : c >= 1 && c < 12;
  },
  valPer(x, k, mld) {
    const sN = mld ? "n_mldu" : "n", sR = mld ? "ref_mldu" : "ref", sA = mld ? "ant_mldu" : "ant";
    const p = (x.per || {})[k] || {}, ytd = (x.per || {}).ytd || {};
    const ant = p[sA] || 0;
    if (!this.modoOrc()) { const n = p[sN] || 0, r = p[sR] || 0; return { n, ref: r, rb: r, v: n - r, ant }; }
    const c = this.corteTela();
    const ms = this.mesesSel();
    const temFech = ms ? ms.some((m) => m <= c) : c >= 1;
    if (k === "ytg" || !temFech) { const r = p[sR] || 0; return this.orcXant() ? { n: null, ref: r, rb: ant, v: r - ant, c: r, ant } : { n: null, ref: r, rb: 0, v: null, ant }; }
    if (k === "ytd") { const n = p[sN] || 0, r = p[sR] || 0; return { n, ref: r, rb: r, v: n - r, ant }; }
    // FY (ou meses escolhidos) com mês aberto (pedido do Marcelo, 14/12/2026): realizado = tudo o que já foi pago no
    // período, inclusive meses ainda não fechados; variação sobre o orçado do período inteiro
    if (this.fyPago(k)) { const n = p[mld ? "pago_mldu" : "pago"] || 0, r = p[sR] || 0; return { n, ref: r, rb: r, v: n - r, ant }; }
    // sem o pago lido: orçado do período inteiro; realizado e variação só dos meses fechados (decisão P2)
    const n = ytd[sN] || 0, rb = ytd[sR] || 0;
    return { n, ref: p[sR] || 0, rb, v: n - rb, ant };
  },
  valMes(x, i, mld) {
    const sN = mld ? "n_mldu" : "n", sR = mld ? "ref_mldu" : "ref", sA = mld ? "ant_mldu" : "ant";
    const r = (x[sR] || [])[i] || 0, ant = (x[sA] || [])[i] || 0;
    if (this.modoOrc() && i >= this.corteTela()) return this.orcXant() ? { n: null, ref: r, rb: ant, v: r - ant, c: r, ant } : { n: null, ref: r, rb: 0, v: null, ant };
    const n = (x[sN] || [])[i] || 0;
    return { n, ref: r, rb: r, v: n - r, ant };
  },
  /** Ano do último mês fechado (hoje: o ano corrente, se já fechou algum mês dele; senão o anterior). */
  anoAtual() {
    const y = new Date().getFullYear(), C = this.C();
    return C && C.corteForecast(this.fechamento || [], y) > 0 ? y : y - 1;
  },
  /** Anos da lista: os que têm orçado ou forecast, mais o anterior ao mais antigo (para comparar com o realizado). */
  anosLista() {
    const l = [...new Set((this.cabs.forecasts || []).concat(this.cabs.orcamentos || []).map((c) => Number(c.ano)).filter(Boolean))];
    if (!l.length) l.push(Number(this.ano));
    l.push(Math.min(...l) - 1);
    return [...new Set(l)].sort((a, b) => b - a);
  },
  /** Anos marcados → ano visto, ano da referência e tipo da referência (10/12/2026, pedido do Marcelo):
   * o visto é o marcado mais perto do ano atual; outro ano mais novo = orçado dele, mais velho = realizado dele;
   * um ano só = orçado do mesmo ano (com "Orçado" em O que ver, o realizado do ano anterior). */
  resolverAnos() {
    const atual = this.anoAtual();
    let sel = (this.anos || []).map(Number).filter(Boolean).sort((a, b) => a - b);
    if (!sel.length) sel = [this.anosLista().indexOf(atual) >= 0 ? atual : Number(this.ano)];
    const visto = sel.slice().sort((a, b) => Math.abs(a - atual) - Math.abs(b - atual) || a - b)[0];
    const outros = sel.filter((a) => a !== visto);
    if (!outros.length) return this.ver === "orcamento" ? { visto, ref: visto - 1, base: "realizado_ant", sel } : { visto, ref: visto, base: "orcamento_ano", sel };
    const novos = outros.filter((a) => a > visto), velhos = outros.filter((a) => a < visto);
    const ref = novos.length ? novos[0] : velhos[velhos.length - 1];
    return { visto, ref, base: ref > visto ? "orcamento" : "realizado_ant", sel };
  },
  /** Meses marcados da tela por área: null = ano inteiro; [] = nenhum; senão a lista (1 a 12). */
  mesesSel() {
    if (!cfg.grupoPermitido || !this.meses.length) return null;
    if (this.meses[0] === "__nenhum__") return [];
    return this.meses.map(Number).filter((m) => m >= 1 && m <= 12).sort((a, b) => a - b);
  },
  /** Resumo de uma lista de meses: "jul", "jan a jul", "jan, mar" ou "3 meses". */
  rotMeses(l, vazio) {
    const mm = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    if (!l.length) return vazio || "—";
    if (l.length === 1) return mm[l[0] - 1];
    const seguidos = l.every((m, i) => !i || m === l[i - 1] + 1);
    if (seguidos) return `${mm[l[0] - 1]} a ${mm[l[l.length - 1] - 1]}`;
    return l.length === 2 ? `${mm[l[0] - 1]}, ${mm[l[1] - 1]}` : `${l.length} meses`;
  },
  setPeriodo(v) {
    const [a, m] = String(v || "").split("|");
    if (a && a !== String(this.ano)) { this.ano = a; this.versao = ""; }
    this.corte = Number(m) || null;
    this.guardarPrefs(); this.calcular();
  },
  /** O que ver: "real_fc|versão" (realizado + forecast), "forecast|versão" ou "orcamento|" (orçado do ano). */
  setVer(v) {
    const i = String(v || "").indexOf("|"), modo = i >= 0 ? v.slice(0, i) : v, versao = i >= 0 ? v.slice(i + 1) : "";
    this.ver = ["real_fc", "forecast", "orcamento"].indexOf(modo) >= 0 ? modo : "real_fc";
    if (versao) this.versao = versao;
    if (this.ver === "orcamento" && this.base === "orcamento_ano") this.base = "realizado_ant"; // não compara o orçado com ele mesmo
    this.guardarPrefs(); this.calcular();
  },
  /** Última escolha da tela por área, guardada no navegador (departamento, comparação, o que ver, sanfona). */
  guardarPrefs() {
    if (!cfg.grupoPermitido) return;
    try { localStorage.setItem("oan-area-prefs", JSON.stringify({ dept: this.dept, base: this.base, ver: this.ver, maisAberto: !!this.maisAberto, visao: this.visao, anos: this.anos, meses: this.meses, escondeZero: !!this.escondeZero, emMil: !!this.emMil, aba: this.aba, resPer: this.resPer })); } catch (e) { /* sem localStorage */ }
  },
  lerPrefs() { try { return JSON.parse(localStorage.getItem("oan-area-prefs") || "null") || null; } catch (e) { return null; } },
  /** Departamento do cadastro em que o usuário está (lista de e-mails do departamento). */
  deptDoUsuario() {
    const email = String((window.OrionStore && OrionStore.usuario && OrionStore.usuario()) || "").trim().toLowerCase();
    if (!email || !this.cadDep) return "";
    const d = (this.cadDep.departamentos || []).find((x) => x.ativo !== false && (x.usuarios || []).map((u) => String(u).toLowerCase()).indexOf(email) >= 0);
    return d ? String(d.id) : "";
  },
  /** Visão Individual (cheio, 100% da empresa) ou Consolidada (MLDU, % de consolidação do cadastro de Empresas). Só redesenha. */
  aplicarVisao(v) {
    this.visao = v === "consolidada" ? "consolidada" : "individual";
    const m = this.visao === "consolidada";
    this.series = Object.assign({}, this.series, { n: !m, ref: !m, n_mldu: m, ref_mldu: m });
  },
  setVisao(v) { this.aplicarVisao(v); this.guardarPrefs(); this.render(); },
  alternarMais() { this.maisAberto = !this.maisAberto; this.guardarPrefs(); this.render(); },
  /** Tira um filtro pela etiqueta (×). */
  tirarFiltro(campo, id) {
    const l = (this[campo] || []).filter((x) => String(x) !== String(id) && x !== "__nenhum__" && x !== "__nenhuma__");
    this[campo] = l;
    if (campo === "ccs") this.cc = "";
    this.abertos = {};
    if (campo === "diretorias") { this.dept = "TODOS"; this.guardarPrefs(); return this.calcular(); }
    this.render();
  },
  limparFiltros() {
    const recalc = (this.diretorias || []).length > 0;
    this.planos = []; this.empresas = []; this.grupos = []; this.ccs = []; this.cc = ""; this.diretorias = []; this.abertos = {};
    if (recalc) { this.dept = "TODOS"; return this.calcular(); }
    this.render();
  },
  alternarSerie(k) { this.series[k] = !this.series[k]; this.render(); },
  alternar(id) { this.abertos[id] = !this.abertos[id]; if (this.renderParado) this.renderParado(); else this.render(); }, // sem a tela pular (15/12/2026)
  /** Visual da tela por área (10/12/2026): chaves da barra, recolher uma tabela e buscar dentro dela (só redesenha). */
  setOpcao(k, v) { this[k] = !!v; this.guardarPrefs(); this.render(); },
  recolherTabela(q) { this.recolhidas = Object.assign({}, this.recolhidas, { [q]: !this.recolhidas[q] }); this.render(); },
  buscar(q, v) {
    this.busca = Object.assign({}, this.busca, { [q]: String(v || "") });
    clearTimeout(this._tBusca);
    this._tBusca = setTimeout(() => {
      this.render();
      const el = document.getElementById("oan-busca-" + q);
      if (el) { el.focus(); const n = el.value.length; try { el.setSelectionRange(n, n); } catch (e) { /* sem cursor */ } }
    }, 250);
  },
  /** Expandir / Recolher de uma tabela só: qual = "produto" (Por produto) ou "centro" (Por centro de custo); as duas usam ids "E|". */
  expandir(abrir, qual) {
    const m = this.dados ? this.montar() : null;
    const lista = m ? (qual === "produto" ? m.produtos : qual === "centro" ? m.centros : (m.empreendimentos || []).concat(m.empresas)) || [] : [];
    const ids = new Set();
    const junta = (l) => l.forEach((x) => { ids.add(x.id); junta(x.filhos || []); });
    junta(lista);
    Object.keys(this.abertos).forEach((k) => { if (!qual || ids.has(k)) delete this.abertos[k]; });
    if (abrir && m) {
      const marca = (l) => l.forEach((x) => { if (x.filhos && x.filhos.length) { this.abertos[x.id] = true; marca(x.filhos); } });
      marca(lista);
    }
    if (this.renderParado) this.renderParado(); else this.render();
  },

  corteAtual() { return this.corte != null ? Number(this.corte) : this.C().corteForecast(this.fechamento || [], this.ano); },

  /** Acesso por departamento (decisão do Marcelo, 10/12/2026): cada pessoa vê só os departamentos em que o e-mail dela
   * está no cadastro de Departamentos (lista "usuarios"); quem está em todos os departamentos de uma diretoria vê a
   * diretoria; administrador vê todos. Devolve null = todos, [] = nenhum, senão os ids. Só na tela por área.
   * _emailTeste (só pelo console) simula outro usuário para conferir a trava; ele só restringe, nunca libera. */
  deptsPermitidos() {
    if (!cfg.grupoPermitido || !this.cadDep) return null;
    if (!this._emailTeste && this.ehAdmin()) return null;
    const email = String(this._emailTeste || (window.OrionStore && OrionStore.usuario && OrionStore.usuario()) || "").trim().toLowerCase();
    if (!email) return [];
    return (this.cadDep.departamentos || []).filter((d) => d.ativo !== false && (d.usuarios || []).map((u) => String(u).trim().toLowerCase()).indexOf(email) >= 0).map((d) => String(d.id));
  },
  /** Diretorias que a pessoa pode escolher: as que têm todos os departamentos ativos na lista dela (null = todas). */
  diretoriasPermitidas() {
    const perm = this.deptsPermitidos();
    const lista = ((this.cadDep && this.cadDep.departamentos) || []).filter((d) => d.ativo !== false);
    const todas = [...new Set(lista.map((x) => x.diretoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    if (!perm) return todas;
    return todas.filter((dir) => lista.filter((d) => d.diretoria === dir).every((d) => perm.indexOf(String(d.id)) >= 0));
  },

  /** Todos os departamentos do cadastro (leitura por departamento com "Todos"). */
  idsDeptsCad() { const l = ((this.cadDep && this.cadDep.departamentos) || []).map((x) => String(x.id)); return l.length ? l : null; },
  /** Departamentos do filtro: um, ou os da diretoria, ou todos — sempre cortados pelo acesso da pessoa (deptsPermitidos). */
  deptsFiltro() {
    const l = this.deptsFiltroBruto(), perm = this.deptsPermitidos();
    if (!perm) return l;
    return l ? l.filter((id) => perm.indexOf(String(id)) >= 0) : perm.slice();
  },
  deptsFiltroBruto() {
    if (this.dept && this.dept !== "TODOS") return [String(this.dept)];
    const dirs = (this.diretorias || []).filter((x) => x !== "__nenhum__");
    if ((this.diretorias || []).length && this.cadDep) return (this.cadDep.departamentos || []).filter((d) => dirs.indexOf(String(d.diretoria || "")) >= 0).map((d) => String(d.id));
    if (!this.diretoria || !this.cadDep) return null;
    return (this.cadDep.departamentos || []).filter((d) => String(d.diretoria || "") === this.diretoria).map((d) => String(d.id));
  },

  /** Regra de 2026 (decisão do Marcelo, 10/12/2026): o orçado e o forecast de 2026 estão no Corporativo e são divididos
   * linha a linha: 1) exceções por conta; 2) grupo da Visão DFC; 3) conta liberada na matriz para um departamento só
   * (sem contar Controladoria, Financeiro, Tesouraria e o residual, que têm quase todas); 4) o resto fica na Controladoria. */
  REGRA_2026: {
    contas: {
      "2030124": "Pessoas", // Contratos Pessoas Jurídicas
      "2030224": "Conselho",
      "2030302": "Controladoria", "2030405": "Controladoria", "2030214": "Controladoria", "2030215": "Controladoria", // softwares, consultorias, viagens, refeição
      "2030602": "Controladoria", "2030606": "Controladoria", "2030603": "Controladoria", "2030403": "Controladoria", // veículos, combustíveis, cobrança
      "2030210": "Controladoria", "2030211": "Controladoria", "2030218": "Controladoria", "2030702": "Controladoria"
    },
    grupos: { "04.01": "Tesouraria", "04.05": "Tesouraria", "05.06": "Tesouraria", "11.01": "Tesouraria", "11.03": "Tesouraria", "01.04": "Gestão de Contratos", "05.11": "Engenharia Obras", "04.03": "Engenharia Obras", "04.02": "Projetos planejamento", "05.01": "Vendas", "05.02": "Marketing", "05.03": "Serviços", "05.04": "Pessoas" },
    amplos: ["Controladoria", "Financeiro", "Tesouraria"],
    resto: "Controladoria"
  },

  regra2026() {
    const RG = this.REGRA_2026, R = this.R();
    const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
    const lista = (this.cadDep && this.cadDep.departamentos) || [];
    const porNome = {};
    lista.forEach((d) => { porNome[norm(d.nome)] = String(d.id); });
    const residual = new Set(lista.filter((d) => d.residual || norm(d.nome) === "corporativo").map((d) => String(d.id)));
    const faltam = new Set();
    const id = (nome) => { const k = porNome[norm(nome)]; if (!k) faltam.add(nome); return k || ""; };
    const resto = id(RG.resto);
    const fora = new Set(RG.amplos.map((n) => porNome[norm(n)]).filter(Boolean).concat([...residual]));
    const donos = {};
    lista.forEach((d) => { if (d.ativo === false || fora.has(String(d.id))) return; (d.planos || []).forEach((p) => { const k = String(p).replace(/\D/g, ""); (donos[k] = donos[k] || new Set()).add(String(d.id)); }); });
    const grupos = {};
    ((R && R.grupos()) || []).forEach((g) => { if (g && g.id) grupos[g.id] = g; });
    const chaves = Object.keys(RG.grupos);
    const doGrupo = (pl) => {
      let g = R ? R.grupoDe(pl) : null, n = 0;
      while (g && n++ < 20) {
        const x = grupos[g] || {};
        // código do grupo: campo code/codigo; na Visão DFC do Integra ele vem no nome ("05.04 PESSOAL") e no id ("g_05_04")
        const cod = String(x.code || x.codigo || (String(x.name || x.nome || "").match(/^\d+(\.\d+)*/) || [""])[0] || String(g).replace(/^g_/, "").replace(/_/g, ".")).trim();
        const k = chaves.find((c) => cod === c || cod.indexOf(c + ".") === 0);
        if (k) return RG.grupos[k];
        g = x.parentId;
      }
      return "";
    };
    const cache = {};
    const dept = (plano) => {
      const pl = String(plano == null ? "" : plano).replace(/\D/g, "");
      if (pl in cache) return cache[pl];
      let d = RG.contas[pl] ? id(RG.contas[pl]) : "";
      if (!d) { const nome = doGrupo(pl); if (nome) d = id(nome); }
      if (!d && donos[pl] && donos[pl].size === 1) d = [...donos[pl]][0];
      return (cache[pl] = d || resto);
    };
    // contas comuns que a regra mandou para a Controladoria: rateadas pelo realizado de cada departamento (calcular)
    const rateadas = new Set(Object.keys(RG.contas).filter((c) => norm(RG.contas[c]) === norm(RG.resto)));
    return { dept, residual, faltam: [...faltam], rateadas };
  },

  /** Realizado por departamento (decisão do Marcelo, 10/12/2026): o departamento do título que vem no movimento bancário
   * do Sienge (maior rateio), pelo de-para do cadastro de Departamentos (id do Sienge, senão o nome); sem departamento
   * ou fora do de-para → Controladoria. Devolve (movimento) → id do departamento do Integra. */
  deptDoRealizado() {
    const R = this.R();
    const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
    const lista = (this.cadDep && this.cadDep.departamentos) || [];
    const porNome = {};
    lista.forEach((d) => { porNome[norm(d.nome)] = String(d.id); });
    const resto = porNome[norm(this.REGRA_2026.resto)] || "";
    const porSienge = {}, porNomeSienge = {};
    ((this.cadDep && this.cadDep.depara) || []).forEach((r) => {
      const alvo = r.departamento == null || r.departamento === "" ? resto : String(r.departamento);
      if (r.sienge_department_id != null && r.sienge_department_id !== "") porSienge[String(r.sienge_department_id)] = alvo;
      if (r.nome_sienge) porNomeSienge[norm(r.nome_sienge)] = alvo;
    });
    // recebe o departamento do Sienge ({id, nome}, do resumo gravado) ou o próprio movimento
    return (x) => {
      const s = x && x.nome != null && x.departamentCosts == null && x.authorizations == null ? x : (R && typeof R.departamentoSienge === "function" ? R.departamentoSienge(x) : null);
      if (!s) return resto;
      return porSienge[s.id] || porNomeSienge[norm(s.nome)] || porNome[norm(s.nome)] || resto;
    };
  },

  ehAdmin() {
    try { return typeof window.isCrmSuperAdmin === "function" && !!window.isCrmSuperAdmin(); } catch (e) { return false; }
  },

  /** Centros "TIME | X" do orçamento 2027 → departamento X (decisão do Marcelo, 10/12/2026): na V2 cada departamento
   * ganhou o seu centro TIME com os valores que orçou na compilação (antes no 70116, o "pote" de todos). */
  TIMES_2027: { "70114": "Tesouraria", "70115": "Vendas", "70116": "Controladoria", "70119": "Marketing", "70120": "Engenharia Obras", "70121": "Pessoas", "70122": "Projetos planejamento", "70123": "Atendimento ao Cliente", "70125": "Serviços", "70126": "Engenharia Obras", "70127": "Conselho", "70130": "Novos Negócios" },
  /** Centros dos diretores: o que não tem par na compilação (viagens, refeições) → Controladoria. */
  DIRETORES_2027: ["70104", "70105", "70106", "70107"],

  /** De-para dos departamentos da planilha de compilação para o cadastro (decisão do Marcelo, 10/12/2026). */
  DEPARA_PLANILHA_2027: { engenharia: "Engenharia Obras", pagadoria: "Tesouraria", relacionamento: "Atendimento ao Cliente", projetos: "Projetos planejamento" },

  /** Monta os pares centro de custo × conta → { idDepto: fração } a partir das linhas da aba Importação da compilação
   * (colunas CÓDIGO, CONTA, Departamento e Valor Ajustado/Valor). Só despesas; não guarda valores em reais. */
  montarDep2027(linhas) {
    const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
    const porNome = {};
    ((this.cadDep && this.cadDep.departamentos) || []).forEach((d) => { porNome[norm(d.nome)] = String(d.id); });
    const cab = (linhas[0] || []).map(norm);
    const col = (nomes) => cab.findIndex((c) => nomes.indexOf(c) >= 0);
    const iCc = col(["codigo"]), iConta = col(["conta"]), iDep = col(["departamento"]), iVa = col(["valor ajustado"]), iV = col(["valor"]);
    if (iCc < 0 || iConta < 0 || iDep < 0 || (iVa < 0 && iV < 0)) throw new Error("A planilha precisa da aba Importação com as colunas CÓDIGO, CONTA, Departamento e Valor.");
    const soma = {}, semCadastro = new Set();
    linhas.slice(1).forEach((r) => {
      const cc = String(r[iCc] == null ? "" : r[iCc]).replace(/\D/g, ""), conta = String(r[iConta] == null ? "" : r[iConta]).replace(/\D/g, "");
      if (!cc || !conta || conta.charAt(0) === "1") return; // receitas não têm departamento
      const nome = String(r[iDep] || "").trim(); if (!nome) return;
      const id = porNome[norm(this.DEPARA_PLANILHA_2027[norm(nome)] || nome)];
      if (!id) { semCadastro.add(nome); return; }
      const v = Math.abs(Number(iVa >= 0 && r[iVa] !== "" && r[iVa] != null ? r[iVa] : r[iV]) || 0);
      const k = `${cc}|${conta}`, x = soma[k] = soma[k] || {};
      x[id] = (x[id] || 0) + v;
    });
    if (semCadastro.size) throw new Error(`Departamento(s) da planilha sem par no cadastro: ${[...semCadastro].join(", ")}.`);
    const pares = [];
    Object.keys(soma).sort().forEach((k) => {
      const [cc, conta] = k.split("|"), x = soma[k], t = Object.values(x).reduce((s, v) => s + v, 0), ids = Object.keys(x);
      const deptos = {};
      if (t > 0) ids.filter((d) => x[d] > 0).forEach((d) => { deptos[d] = Math.round((x[d] / t) * 1e6) / 1e6; });
      else if (ids.length === 1) deptos[ids[0]] = 1;
      if (Object.keys(deptos).length) pares.push({ cc, conta, deptos });
    });
    return pares;
  },

  /** Sem botão na tela desde 10/12/2026 (pedido do Marcelo): se a compilação mudar, recolocar o botão ao lado do Calcular. */
  async carregarDep2027(arquivo) {
    if (!arquivo) return;
    try {
      if (!this.ehAdmin()) throw new Error("Só administrador carrega os departamentos do orçado.");
      if (!window.XLSX) throw new Error("Leitor de planilhas não carregou. Recarregue a página.");
      const wb = window.XLSX.read(await arquivo.arrayBuffer(), { type: "array" });
      const aba = wb.SheetNames.find((n) => /^importa/i.test(String(n).normalize("NFD").replace(/[\u0300-\u036f]/g, "")));
      if (!aba) throw new Error("A planilha não tem a aba Importação.");
      const pares = this.montarDep2027(window.XLSX.utils.sheet_to_json(wb.Sheets[aba], { header: 1, raw: true, defval: "" }));
      if (!pares.length) throw new Error("Nenhuma linha de despesa com departamento na aba Importação.");
      const atual = await window.OrionStore.ler("departamento_orcamento_2027", null);
      if (!window.confirm(`Gravar o departamento de ${pares.length} pares centro de custo × conta do orçado 2027 (arquivo ${arquivo.name})? Os valores do orçamento não mudam.`)) return;
      await window.OrionStore.gravar("departamento_orcamento_2027", { origem: arquivo.name, pares }, atual.versao);
      this.dep2027 = await window.OrionStore.ler("departamento_orcamento_2027", null);
      this.erro = ""; this.render();
      window.alert(`Departamentos do orçado 2027 gravados (${pares.length} pares). Clique em Calcular.`);
    } catch (e) { this.erro = e.message || String(e); this.render(); }
  },

  async lerLinhas(col, cab) {
    const fc = this.fc(), blocos = [];
    for (let b = 0; b < (cab.blocos || 1); b++) {
      const s = await fc.getDoc(fc.doc(window.OrionBanco.db, this.COL[col].itens, `${cab._id}_${b}`));
      if (s.exists()) blocos.push(s.data());
    }
    return this.C().juntarBlocos(blocos).itens;
  },

  /** Regras que dividem o orçado e o forecast por departamento (2026: regra da Controladoria + rateio das contas comuns
   * pelos pesos do realizado; 2027: compilação). Separado do calcular (15/12/2026) para a aba Por área montar todos os
   * departamentos de uma leitura só: filtra(ano, cabeçalho, linhas, [departamentos]) usa os mesmos pesos. */
  /** Contas comuns de 2026: peso de cada departamento = o que ele pagou da conta ÷ o total pago da conta (jan até o corte). */
  pesosRateio(alocacoes, r26, dDo, pesos) {
    const soma = {};
    alocacoes.forEach((a) => {
      const pl = String(a.plano == null ? "" : a.plano).replace(/\D/g, "");
      if (!r26.rateadas.has(pl)) return;
      const d = dDo(a), x = soma[pl] = soma[pl] || {};
      x[d] = (x[d] || 0) - (Number(a.valor) || 0);
    });
    Object.keys(soma).forEach((pl) => {
      const pos = Object.entries(soma[pl]).filter(([, v]) => v > 0), t = pos.reduce((s, [, v]) => s + v, 0);
      if (t > 0) { pesos[pl] = {}; pos.forEach(([d, v]) => { pesos[pl][d] = v / t; }); }
    });
    return pesos;
  },
  regrasDivisao(depts, op) {
    const C = this.C();
    // foto aprovada da divisão (16/12/2026, item 3 aprovado pelo Marcelo): com foto gravada para o ano, a linha usa a divisão
    // da foto (centro|plano → { departamento: fração }); linha que não está na foto segue a regra. op.semFoto = só a regra
    const fotoDe = (a) => (!op || !op.semFoto) && cfg.grupoPermitido && this.fotos && this.fotos[a] && this.fotos[a].chaves ? this.fotos[a].chaves : null;
    // 2026: orçado e forecast estão no Corporativo; divide linha a linha pela regra da Controladoria (REGRA_2026)
    const r26 = depts && this.cadDep ? this.regra2026() : null;
    // 2027: o orçamento do Integra (V2) também está num documento só ("Orçamento do Integra"); o departamento de cada
    // linha vem do cadastro departamento_orcamento_2027 (planilha de compilação com departamentos), senão da regra de 2026
    const porLinha = (a) => !!r26 && (a === 2026 || a === 2027);
    const mapa27 = {};
    const deptosDoCc27 = {}; // centro de custo → departamentos que ele tem na compilação
    (((this.dep2027 && this.dep2027.itens) || {}).pares || []).forEach((x) => {
      const cc = String(x.cc).replace(/\D/g, "");
      mapa27[`${cc}|${String(x.conta).replace(/\D/g, "")}`] = x.deptos || {};
      const s = deptosDoCc27[cc] = deptosDoCc27[cc] || new Set();
      Object.keys(x.deptos || {}).forEach((d) => s.add(String(d)));
    });
    const idsCad = new Set(((this.cadDep && this.cadDep.departamentos) || []).map((d) => String(d.id)));
    const nomeId = {};
    ((this.cadDep && this.cadDep.departamentos) || []).forEach((d) => { nomeId[String(d.nome || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase()] = String(d.id); });
    const idDe = (n) => nomeId[String(n || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase()] || "";
    const time27 = {}, dir27 = {};
    Object.keys(this.TIMES_2027).forEach((cc) => { const id = idDe(this.TIMES_2027[cc]); if (id) time27[cc] = id; });
    this.DIRETORES_2027.forEach((cc) => { const id = idDe(this.REGRA_2026.resto); if (id) dir27[cc] = id; });
    // documento de um departamento (não Corporativo) fica inteiro nele; o do Corporativo vai pela regra
    // pesos[conta] = { depto: fração } do realizado de 2026 (contas comuns rateadas, decisão do Marcelo de 10/12/2026)
    const pesos = {};
    const escala = (l, w) => { const n = Object.assign({}, l); if (Array.isArray(l.m)) n.m = l.m.map((v) => (Number(v) || 0) * w); ["total", "total_orion"].forEach((k) => { if (typeof l[k] === "number") n[k] = l[k] * w; }); return n; };
    const filtra = (a, c, ls, dl) => {
      dl = dl || depts;
      if (!porLinha(a)) return ls;
      const dd = String(c.departamento ? c.departamento.id : "");
      // documento de um departamento do cadastro fica inteiro nele; o residual e o do Integra (departamento fora do cadastro) vão linha a linha
      if (dd && !r26.residual.has(dd) && !c.integra && idsCad.has(dd)) return dl.indexOf(dd) >= 0 ? ls : [];
      const out = [], foto = fotoDe(a);
      ls.forEach((l) => {
        const pl = String(l.plano == null ? "" : l.plano).replace(/\D/g, "");
        const cc27 = String(l.cc).replace(/\D/g, "");
        const fr = foto && foto[`${cc27}|${pl}`];
        if (fr) { const w = dl.reduce((s, d) => s + (Number(fr[d]) || 0), 0); if (w > 0) out.push(w >= 0.999999 ? l : escala(l, w)); return; }
        if (a === 2027) {
          // orçado 2027 (decisões do Marcelo, 10/12/2026); os valores são sempre os da V2, só o departamento muda
          const m27 = mapa27[`${cc27}|${pl}`];
          const so = (d) => { if (d && dl.indexOf(d) >= 0) out.push(l); };
          const ids27 = m27 ? Object.keys(m27).filter((d) => Number(m27[d]) > 0) : [];
          if (ids27.length === 1) return so(ids27[0]); // 1) par da compilação com um departamento
          if (time27[cc27]) return so(time27[cc27]); // 2) centro "TIME | X" → X (o 70116 era o pote de todos na compilação)
          if (ids27.length > 1) { const w = dl.reduce((s, d) => s + (Number(m27[d]) || 0), 0); if (w > 0) out.push(w >= 0.999999 ? l : escala(l, w)); return; } // 3) proporção da compilação
          if (deptosDoCc27[cc27] && deptosDoCc27[cc27].size === 1) return so([...deptosDoCc27[cc27]][0]); // 4) centro de um só departamento
          if (dir27[cc27]) return so(dir27[cc27]); // 5) diretores → Controladoria
          return so(r26.dept(l.plano)); // 6) regra de 2026, sem o rateio pelo realizado (contas comuns → Controladoria)
        }
        const p = r26.rateadas.has(pl) ? pesos[pl] : null;
        if (p) { const w = dl.reduce((s, d) => s + (p[d] || 0), 0); if (w > 0) out.push(w >= 0.999999 ? l : escala(l, w)); return; }
        if (dl.indexOf(r26.dept(l.plano)) >= 0) out.push(l);
      });
      return out;
    };
    return { r26, porLinha, filtra, pesos, escala };
  },

  async calcular() {
    const C = this.C(), R = this.R();
    const req = ++this._req; // vale o último pedido (a tela por área recalcula a cada escolha)
    if (cfg.grupoPermitido) {
      // acesso por departamento (10/12/2026): sem departamento no cadastro, nada é lido nem mostrado
      const perm = this.deptsPermitidos();
      this.semAcesso = !!(perm && !perm.length);
      if (this.semAcesso) { this.carregando = false; this.dados = null; this.render(); return; }
      if (perm && (this.dept === "TODOS" ? perm.length === 1 : perm.indexOf(String(this.dept)) < 0)) this.dept = perm.length === 1 ? perm[0] : "TODOS";
      if (perm) { const okDir = this.diretoriasPermitidas(); this.diretorias = (this.diretorias || []).filter((x) => okDir.indexOf(x) >= 0); }
    }
    this.carregando = true; this.erro = ""; this.dados = null; this.render();
    try {
      if (!R) throw new Error("Arquivo do realizado não carregou. Recarregue a página.");
      if (cfg.grupoPermitido) {
        // remodelagem (12/12/2026): um ano só; lê sempre realizado + forecast (versão mais recente) × orçado do ano.
        // Orçado ou Forecast é só o jeito de mostrar (modoA); o ano anterior entra à parte (antL), sem variação.
        this.anos = [String(this.ano)]; this.ver = "real_fc"; this.versao = "";
        this.base = "orcamento_ano"; this.anoRefSel = Number(this.ano);
      }
      const base = ["forecast", "orcamento_ano", "realizado_ant"].indexOf(this.base) >= 0 ? this.base : "orcamento";
      // o que ver (tela por área): realizado + forecast (padrão), o forecast inteiro ou o orçado do ano
      const modo = cfg.grupoPermitido && ["forecast", "orcamento"].indexOf(this.ver) >= 0 ? this.ver : "real_fc";
      const ano = Number(this.ano), anoRef = cfg.grupoPermitido && this.anoRefSel ? Number(this.anoRefSel) : base === "orcamento_ano" ? ano : base === "realizado_ant" ? ano - 1 : ano + 1, tipo = this.tipo === "RECEITAS" ? "RECEITAS" : "DESPESAS", nomeT = tipo === "RECEITAS" ? "receitas" : "despesas";
      const depts = this.deptsFiltro();
      const doDept = (c) => !depts || depts.indexOf(String(c.departamento ? c.departamento.id : "")) >= 0;
      const RG = this.regrasDivisao(depts), r26 = RG.r26, porLinha = RG.porLinha, filtra = RG.filtra, pesos = RG.pesos;
      const fcN = C.documentosVigentes((this.cabs.forecasts || []).filter(porLinha(ano) ? () => true : doDept), { ano, base: "forecast", versao: this.versao, tipos: [tipo] });
      // versão anterior do forecast escolhida na tela por área (14/12/2026): lida à parte, só para o modo Forecast
      const vsA = cfg.grupoPermitido && this.versaoA ? C.versoesForecast(this.cabs.forecasts || [], ano, [tipo]) : [];
      const vEsc = vsA.length && vsA[0].descricao !== this.versaoA ? vsA.find((v) => v.descricao === this.versaoA) : null;
      if (cfg.grupoPermitido && !vEsc) this.versaoA = "";
      const fcVd = vEsc ? C.documentosVigentes((this.cabs.forecasts || []).filter(porLinha(ano) ? () => true : doDept), { ano, base: "forecast", versao: vEsc.descricao, tipos: [tipo] }) : null;
      const principal = modo === "orcamento" ? C.documentosVigentes((this.cabs.orcamentos || []).filter(porLinha(ano) ? () => true : doDept), { ano, base: "orcamento", tipos: [tipo] }) : fcN;
      let ref, refDesc;
      if (base === "realizado_ant") { ref = { docs: [] }; refDesc = `realizado ${anoRef}`; }
      else if (base === "forecast") { ref = C.documentosVigentes((this.cabs.forecasts || []).filter(porLinha(anoRef) ? () => true : doDept), { ano: anoRef, base: "forecast", versao: fcN.versao, tipos: [tipo] }); refDesc = `forecast ${anoRef} (${ref.versao || "—"})`; }
      else { ref = C.documentosVigentes((this.cabs.orcamentos || []).filter(porLinha(anoRef) ? () => true : doDept), { ano: anoRef, base: "orcamento", tipos: [tipo] }); refDesc = `orçado ${anoRef}${base === "orcamento_ano" ? " (mesmo ano)" : ""}`; }
      const avisos = [];
      if (r26 && r26.faltam.length && (porLinha(ano) || porLinha(anoRef))) avisos.push(`Departamento(s) da regra de 2026 não achado(s) no cadastro: ${r26.faltam.join(", ")} — as contas deles ficam na Controladoria.`);
      if (!fcN.docs.length) avisos.push(`Não há forecast de ${nomeT} de ${ano} — o YTG fica zerado.`);
      if (!ref.docs.length && !cfg.grupoPermitido && base !== "realizado_ant") avisos.push(base === "forecast" ? `Não há forecast de ${nomeT} em ${anoRef} com a descrição «${fcN.versao}».` : `Não há orçamento de ${nomeT} de ${anoRef} — a referência fica zerada.`);
      this.passo = "Lendo forecast e referência…"; this.render();
      // lê as linhas sem filtrar; a divisão por departamento vem depois do realizado (pesos das contas comuns)
      const brutoFc = [], brutoRef = [];
      for (const c of principal.docs) brutoFc.push({ c, ls: await this.lerLinhas(modo === "orcamento" ? "orcamentos" : "forecasts", c) });
      const brutoV = [];
      if (fcVd) for (const c of fcVd.docs) brutoV.push({ c, ls: await this.lerLinhas("forecasts", c) });
      for (const c of ref.docs) brutoRef.push({ c, ls: await this.lerLinhas(base === "forecast" ? "forecasts" : "orcamentos", c) });
      const corte = this.corteAtual();
      // empresas: as de todos os documentos lidos (com departamento, o realizado dele pode estar em centros sem orçado
      // dele) e as dos centros de todos os departamentos do cadastro — o mesmo conjunto para qualquer departamento:
      // uma leitura só do Sienge (fica guardada) e o mesmo rateio das contas comuns
      const ccs = [];
      brutoFc.concat(brutoRef).forEach((x) => x.ls.forEach((l) => ccs.push(String(l.cc).replace(/\D/g, ""))));
      // na tela por área vale também para "Todos", para Todos = soma dos departamentos
      if (depts || cfg.grupoPermitido) ((this.cadDep && this.cadDep.departamentos) || []).forEach((d) => (d.ccs || []).forEach((c) => ccs.push(String(c).replace(/\D/g, ""))));
      // aviso de leitura incompleta (16/12/2026, item 2 aprovado pelo Marcelo): na tela por área entram também todas as empresas
      // com centro de custo no cadastro do Integra (hoje são as mesmas 20 já lidas); as que têm centros fora de todos os
      // departamentos são listadas embaixo do Por área
      const catCc = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || [];
      if (cfg.grupoPermitido) catCc.forEach((c) => ccs.push(String(c.id).replace(/\D/g, "")));
      const empresas = R.empresasDosCcs([...new Set(ccs)]);
      let real = { alocacoes: [], movimentos: 0 }, realDept = false;
      // forecast ou orçado: o realizado só é lido para o rateio das contas comuns de 2026 (com departamento)
      const precisaReal = modo === "real_fc" || (!!r26 && ano === 2026);
      if (precisaReal && corte >= 1 && empresas.length) {
        const comDept = !!(depts && this.cadDep && typeof R.buscarRapidoDept === "function");
        const gravadoDept = comDept && typeof R.temResumoDept === "function" ? await R.temResumoDept(ano, empresas) : false;
        this.passo = `Lendo o realizado de jan a ${this.MESES[corte - 1].toLowerCase()}/${ano} (${empresas.length} empresa(s))${comDept ? (gravadoDept ? " com o departamento de cada título" : " com o departamento de cada título — na primeira vez pode levar alguns minutos; depois fica gravado") : ""}…`; this.render();
        if (comDept) {
          // resumo gravado com o departamento do Sienge de cada título (10/12/2026); só os meses que faltam vão ao Sienge
          const r = await R.buscarRapidoDept(ano, corte, empresas);
          const deptDe = this.deptDoRealizado(), memo = new Map();
          const dDo = (a) => { const k = a.dep ? a.dep.id + "|" + a.dep.nome : ""; if (!memo.has(k)) memo.set(k, deptDe(a.dep)); return memo.get(k); };
          if (r26 && ano === 2026) this.pesosRateio(r.alocacoes, r26, dDo, pesos);
          const al = r.alocacoes.filter((a) => {
            const d = dDo(a);
            return depts.indexOf(d) >= 0;
          });
          real = Object.assign({}, r, { alocacoes: al });
          realDept = true;
        } else {
          real = typeof R.buscarRapido === "function" ? await R.buscarRapido(ano, corte, empresas) : await R.buscar(ano, corte, empresas); // meses fechados gravados
        }
      }
      if (modo !== "real_fc") { real = { alocacoes: [], movimentos: 0 }; realDept = false; }
      const nfc = [], refL = [];
      brutoFc.forEach((x) => nfc.push(...filtra(ano, x.c, x.ls)));
      let fcV = null;
      if (fcVd) { const nv = []; brutoV.forEach((x) => nv.push(...filtra(ano, x.c, x.ls))); const mN = String(vEsc.descricao).match(/(\d+)\s*\+\s*(\d+)/); // "3+9" = realizado até mar; o mês da versão é o 1º do forecast
        fcV = { versao: fcVd.versao, corte: Math.min(mN ? Number(mN[1]) : Math.max(0, (Number(vEsc.corte) || 1) - 1), corte), nfc: nv }; }
      if (base === "realizado_ant") {
        // referência = realizado do ano anterior (pedido do Marcelo, 10/12/2026), pela mesma regra do realizado da tela;
        // com departamento, pelo departamento do título no Sienge (resumo gravado)
        refL.push(...(await this.lerRealizadoAno(anoRef, empresas, depts, tipo)));
      } else brutoRef.forEach((x) => refL.push(...filtra(anoRef, x.c, x.ls)));
      // tela por área com "Comparar com o ano anterior" ligado: o realizado do ano anterior só como valor (antL)
      let antL = null;
      if (cfg.grupoPermitido && this.comAnt && req === this._req) antL = await this.lerRealizadoAno(ano - 1, empresas, depts || this.idsDeptsCad(), tipo, true); // por departamento: o recorte de áreas usa (16/12/2026)
      // FY no modo Orçado (pedido do Marcelo, 14/12/2026): o realizado é tudo o que já foi pago no ano, inclusive os meses
      // ainda não fechados (mesma regra do realizado do ano anterior); só no ano com meses fechados e abertos
      let pagoL = null;
      let pagoPorDept = null;
      if (cfg.grupoPermitido && corte < 12 && ano <= new Date().getFullYear() && req === this._req) {
        // sempre pelo departamento de cada título (15/12/2026): em "Todos" com todos os departamentos do cadastro, para
        // Todos = soma das áreas (a leitura sem departamento vinha R$ 42 mil diferente em out e nov/26) e a aba Por área
        // reaproveitar as mesmas linhas separadas por departamento
        const idsP = depts || ((this.cadDep && this.cadDep.departamentos) || []).map((x) => String(x.id));
        pagoL = await this.lerRealizadoAno(ano, empresas, idsP.length ? idsP : depts, tipo, true);
        pagoPorDept = pagoL.porDept || null;
      }
      if (cfg.grupoPermitido) { for (let i = avisos.length - 1; i >= 0; i--) if (/^Não há forecast/.test(avisos[i])) avisos.splice(i, 1); } // o botão Forecast já avisa
      if (req !== this._req) return; // outro cálculo começou depois deste
      const lei = cfg.grupoPermitido ? this.leituraIncompleta(catCc, corte) : { incompleto: "", empFora: [] };
      this.dados = { base, modo, tipo, nfc, refL, real, realDept, corte, empresas, incompleto: lei.incompleto, empFora: lei.empFora, versao: modo === "orcamento" ? "" : fcN.versao, fcV, refDesc, anoRef, avisos, antL, pagoL, anoAnt: antL ? ano - 1 : null,
        // linhas lidas sem divisão (abas da tela por área, 15/12/2026: Por área e versões do forecast sem ler de novo)
        brutos: { fc: brutoFc, ref: brutoRef }, regras: RG, depts, ano, pagoPorDept };
      this.calcEm = new Date();
    } catch (e) { if (req !== this._req) return; this.erro = e.message || String(e); }
    if (req !== this._req) return;
    this.carregando = false; this.passo = "";
    this.render();
  },

  /* ---------- Foto aprovada da divisão 2026/2027 (16/12/2026, item 3 aprovado pelo Marcelo) ----------
     orion_config/orion_novo_divisao_foto_<ano>: itens = { atual: { ano, em, por, motivo, chaves: {"centro|plano": {dep: fração}},
     totais: {dep: centavos do orçado}, cadVersao, dep27Versao, corte }, historico: [ { em, por, motivo, totais, ... } ] }.
     Gravada na Central da Controladoria › Divisão 2026 e 2027 (orion-novo-divisao.js). */
  FOTO_ANOS: [2026, 2027],
  async lerFotos() {
    this.fotos = {};
    for (const a of this.FOTO_ANOS) {
      try { const r = await window.OrionStore.ler(`orion_novo_divisao_foto_${a}`, null); if (r.itens && r.itens.atual) this.fotos[a] = r.itens.atual; } catch (e) { /* sem foto: segue a regra */ }
    }
  },
  /** Foto do ano e se o cadastro mudou depois dela (Departamentos; em 2027 também a compilação). */
  fotoAno(a) {
    const f = this.fotos && this.fotos[Number(a)];
    if (!f) return null;
    const mudou = (f.cadVersao != null && this.cadDepVersao != null && Number(f.cadVersao) !== Number(this.cadDepVersao))
      || (Number(a) === 2027 && f.dep27Versao != null && this.dep2027 && Number(f.dep27Versao) !== Number(this.dep2027.versao));
    return { f, mudou, data: f.em ? new Date(f.em).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "" };
  },
  /** Calcula a divisão do ano pela regra de hoje (sem foto), numa cópia da tela (não mexe no que está aberto).
   * Devolve { ano, chaves, totais, totaisFoto (com a foto atual, mesmas linhas), nomes, cadVersao, dep27Versao, corte, linhas }. */
  async calcularFoto(ano, aviso) {
    const X = Object.create(this), C = this.C(), R = this.R(), fc = this.fc(), avisa = (t) => { if (typeof aviso === "function") aviso(t); };
    X.render = () => {}; X.dados = null; X.ano = String(ano); X.corte = null;
    avisa("Lendo os documentos e os cadastros…");
    // Visão DFC e caixa/bancos: na página que ainda não abriu o Orçamento a 1ª carga pode não terminar a tempo (teste de 16/12/2026)
    for (let t = 0; t < 3; t++) { await R.garantirModulos(); try { R.modulos(); break; } catch (e) { if (t === 2) throw e; await new Promise((ok) => setTimeout(ok, 1500)); } }
    X.cabs = {};
    for (const k of ["orcamentos", "forecasts"]) { const snap = await fc.getDocs(fc.collection(window.OrionBanco.db, this.COL[k].cab)); const l = []; snap.forEach((d) => l.push(d.data())); X.cabs[k] = l; }
    X.fechamento = (await window.OrionStore.ler("fechamento_meses", [])).itens || [];
    const rDep = await window.OrionStore.ler("departamentos", null);
    X.cadDep = rDep.itens || null; X.cadDepVersao = rDep.versao;
    X.dep2027 = await window.OrionStore.ler("departamento_orcamento_2027", null);
    await X.lerFotos();
    const deps = ((X.cadDep && X.cadDep.departamentos) || []).filter((d) => d.ativo !== false), ids = deps.map((d) => String(d.id));
    if (!ids.length) throw new Error("O cadastro de Departamentos não carregou.");
    const RG = X.regrasDivisao(ids, { semFoto: true });
    if (!RG.porLinha(Number(ano))) throw new Error(`O ano ${ano} não é dividido linha a linha (só 2026 e 2027).`);
    const tp = ["DESPESAS"], docs = new Map();
    C.documentosVigentes(X.cabs.orcamentos || [], { ano: Number(ano), base: "orcamento", tipos: tp }).docs.forEach((c) => docs.set("o|" + c._id, { c, orc: true }));
    C.versoesForecast(X.cabs.forecasts || [], Number(ano), tp).forEach((v) => C.documentosVigentes(X.cabs.forecasts || [], { ano: Number(ano), base: "forecast", versao: v.descricao, tipos: tp }).docs.forEach((c) => { if (!docs.has("f|" + c._id)) docs.set("f|" + c._id, { c, orc: false }); }));
    const lidos = []; let i = 0;
    for (const x of docs.values()) { i++; avisa(`Lendo as linhas: documento ${i} de ${docs.size}…`); lidos.push(Object.assign({}, x, { ls: await X.lerLinhas(x.orc ? "orcamentos" : "forecasts", x.c) })); }
    let corte = 0;
    if (Number(ano) === 2026) {
      // contas comuns de 2026: pesos pelo realizado de jan até o último mês fechado, como na tela
      corte = X.corteAtual();
      if (corte >= 1) {
        avisa(`Lendo o realizado de jan a ${this.MESES[corte - 1].toLowerCase()}/2026 para o rateio das contas comuns…`);
        const ccs = [];
        lidos.forEach((x) => x.ls.forEach((l) => ccs.push(String(l.cc).replace(/\D/g, ""))));
        deps.forEach((d) => (d.ccs || []).forEach((c) => ccs.push(String(c).replace(/\D/g, ""))));
        ((window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || []).forEach((c) => ccs.push(String(c.id).replace(/\D/g, "")));
        const r = await R.buscarRapidoDept(2026, corte, R.empresasDosCcs([...new Set(ccs)]));
        const deptDe = X.deptDoRealizado(), memo = new Map();
        const dDo = (a) => { const k = a.dep ? a.dep.id + "|" + a.dep.nome : ""; if (!memo.has(k)) memo.set(k, deptDe(a.dep)); return memo.get(k); };
        X.pesosRateio(r.alocacoes || [], RG.r26, dDo, RG.pesos);
      }
    }
    avisa("Dividindo as linhas…");
    const idsCad = new Set(((X.cadDep && X.cadDep.departamentos) || []).map((d) => String(d.id)));
    const inteiro = (c) => { const dd = String(c.departamento ? c.departamento.id : ""); return dd && !RG.r26.residual.has(dd) && !c.integra && idsCad.has(dd) ? dd : ""; };
    const chaves = {}, totais = {}, totaisFoto = {}, fAnt = (X.fotos && X.fotos[Number(ano)] && X.fotos[Number(ano)].chaves) || null;
    const soma = (l) => (l.m || []).reduce((s, v) => s + (Number(v) || 0), 0);
    const add = (o, d, v) => { o[d] = (o[d] || 0) + v; };
    // os totais por área só com os planos que a tela mostra (grupos 04, 05 e 01.04, sem os planosFora); as chaves, de todos
    await R.garantirModulos();
    const gOk = new Set(this.gruposDaTela(R.grupos() || []).map((g) => String(g.id))), fora = new Set((cfg.planosFora || []).map(String));
    const naTela = (pl) => !fora.has(pl) && gOk.has(String(R.grupoDe(pl) || ""));
    lidos.forEach((x) => x.ls.forEach((l) => {
      const dd = inteiro(x.c), pl0 = String(l.plano == null ? "" : l.plano).replace(/\D/g, ""), v = naTela(pl0) ? soma(l) : 0;
      if (dd) { if (x.orc) { add(totais, dd, v); add(totaisFoto, dd, v); } return; }
      const k = `${String(l.cc).replace(/\D/g, "")}|${String(l.plano == null ? "" : l.plano).replace(/\D/g, "")}`;
      if (!chaves[k]) {
        const probe = Object.assign({}, l, { m: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }), fr = {};
        ids.forEach((id) => { const o = RG.filtra(Number(ano), {}, [probe], [id]); if (o.length) { const w = o[0] === probe ? 1 : Number(o[0].m[0]) || 0; if (w > 0) fr[id] = Math.round(w * 1e6) / 1e6; } });
        chaves[k] = fr;
      }
      if (!x.orc) return;
      Object.keys(chaves[k]).forEach((d) => add(totais, d, v * chaves[k][d]));
      const fa = (fAnt && fAnt[k]) || chaves[k];
      Object.keys(fa).forEach((d) => add(totaisFoto, d, v * fa[d]));
    }));
    const nomes = {};
    ((X.cadDep && X.cadDep.departamentos) || []).forEach((d) => { nomes[String(d.id)] = d.nome; });
    return { ano: Number(ano), chaves, totais, totaisFoto: fAnt ? totaisFoto : null, nomes, cadVersao: rDep.versao, dep27Versao: X.dep2027 ? X.dep2027.versao : null, corte, linhas: Object.keys(chaves).length, docs: docs.size, fotoAtual: (X.fotos && X.fotos[Number(ano)]) || null };
  },
  /** Leitura incompleta (16/12/2026): sem cadastro de centros, sem cadastro de Departamentos ou sem a Visão DFC o realizado
   * sai zerado ou com partes faltando; a tela mostra "–" e avisa no topo. empFora = empresas com centro no cadastro e nenhum
   * centro em departamento (o realizado delas vai para a Controladoria pelo título, mas o orçado não tem dono). */
  leituraIncompleta(catCc, corte) {
    let incompleto = "";
    if (corte >= 1) {
      if (!catCc.length) incompleto = "centros de custo não carregaram";
      else if (!this.cadDep || !(this.cadDep.departamentos || []).length) incompleto = "cadastro de Departamentos não carregou";
      else { let g = []; try { g = this.R().grupos() || []; } catch (e) { g = []; } if (!g.length) incompleto = "Visão DFC não carregou"; }
    }
    const noDep = new Set();
    ((this.cadDep && this.cadDep.departamentos) || []).filter((d) => d.ativo !== false).forEach((d) => (d.ccs || []).forEach((c) => noDep.add(String(c).replace(/\D/g, ""))));
    const porEmp = {};
    catCc.forEach((c) => { const e = String(c.idCompany != null ? c.idCompany : c.companyId || ""); if (!e) return; porEmp[e] = porEmp[e] || noDep.has(String(c.id).replace(/\D/g, "")); });
    let nomes = {};
    try { (window.FluxoCaixaApp && FluxoCaixaApp.allCompanies ? FluxoCaixaApp.allCompanies() : []).forEach((x) => { nomes[String(x.id)] = x.usual || x.fullName || x.name; }); } catch (e) { nomes = {}; }
    const empFora = noDep.size ? Object.keys(porEmp).filter((e) => !porEmp[e]).sort((a, b) => Number(a) - Number(b)).map((e) => ({ id: e, nome: nomes[e] || ("Empresa " + e) })) : [];
    return { incompleto, empFora };
  },
  /** Realizado de um ano inteiro em linhas { cc, plano, m[12] } (centavos, valor positivo), pela mesma regra do realizado
   * da tela (Sienge, Visão DFC, contas que começam com 2); com departamento, pelo departamento do título (resumo gravado). */
  async lerRealizadoAno(anoRef, empresas, depts, tipo, porDept) {
    const R = this.R(), out = [];
    if (!empresas || !empresas.length) return out;
    const comDept = !!(depts && this.cadDep && typeof R.buscarRapidoDept === "function");
    this.passo = `Lendo o realizado de ${anoRef} (${empresas.length} empresa(s))${comDept ? " com o departamento de cada título — na primeira vez pode levar alguns minutos; depois fica gravado" : ""}…`; this.render();
    let al;
    if (comDept) {
      const r = await R.buscarRapidoDept(anoRef, 12, empresas), deptDe = this.deptDoRealizado(), memo = new Map();
      const dDe = (a) => { const k = a.dep ? a.dep.id + "|" + a.dep.nome : ""; if (!memo.has(k)) memo.set(k, deptDe(a.dep)); return memo.get(k); };
      al = r.alocacoes.filter((a) => depts.indexOf(dDe(a)) >= 0);
      // aba Por área (15/12/2026): as mesmas linhas separadas por departamento, numa leitura só
      if (porDept) { const m = {}; al.forEach((a) => { const d = dDe(a); (m[d] = m[d] || []).push(a); }); out.porDept = {}; Object.keys(m).forEach((d) => { out.porDept[d] = this.linhasRealizado(m[d], tipo); }); }
    } else al = (await (typeof R.buscarRapido === "function" ? R.buscarRapido(anoRef, 12, empresas) : R.buscar(anoRef, 12, empresas))).alocacoes;
    this.linhasRealizado(al, tipo).forEach((l) => out.push(l));
    return out;
  },
  /** Alocações do realizado → linhas { cc, plano, m[12] } (centavos, valor positivo). */
  linhasRealizado(al, tipo) {
    const out = [];
    const sinal = tipo === "RECEITAS" ? 1 : -1, contaOk = tipo === "RECEITAS" ? /^1/ : /^2/, mapaRef = new Map();
    al.forEach((a) => {
      const cc = String(a.cc).replace(/\D/g, ""), pl = String(a.plano).replace(/\D/g, ""), m = Number(a.mes);
      if (!contaOk.test(pl) || !(m >= 1 && m <= 12)) return;
      const k = cc + "|" + pl;
      if (!mapaRef.has(k)) mapaRef.set(k, { cc, plano: pl, plano_nome: a.nome || "", m: new Array(12).fill(0) });
      mapaRef.get(k).m[m - 1] += Math.round(sinal * (Number(a.valor) || 0) * 100);
    });
    mapaRef.forEach((l) => out.push(l));
    return out;
  },

  fatorMldu(empresaId) {
    const fx = window.FluxoCaixaApp;
    const lista = fx && typeof fx.allCompanies === "function" ? fx.allCompanies() : [];
    const c = lista.find((x) => String(x.id) === String(empresaId));
    return c && c.consolidacao ? (Number(c.pct) || 0) / 100 : 0;
  },

  montar() {
    const C = this.C(), R = this.R(), F = window.OrionFiltros;
    const d = this.dados;
    const fv = this.fcVelha();
    let nfc = fv ? fv.nfc : d.nfc, refL = d.refL, al = d.real.alocacoes;
    let antL = cfg.grupoPermitido && this.comAnt && d.antL ? d.antL : null; // realizado do ano anterior (só valor)
    let pagoL = cfg.grupoPermitido && d.pagoL ? d.pagoL : null; // tudo o que já foi pago no ano (FY do modo Orçado)
    if (this.empresas.length) { const a = F.filtrarEmpresas(this, nfc, al); nfc = a.linhas; al = a.alocacoes; refL = F.filtrarEmpresas(this, refL, []).linhas; if (antL) antL = F.filtrarEmpresas(this, antL, []).linhas; if (pagoL) pagoL = F.filtrarEmpresas(this, pagoL, []).linhas; }
    // filtro de empreendimentos (vários): vazio = todos
    const ccSel = this.ccs.length ? this.ccs.map(String) : (this.cc ? [String(this.cc)] : []);
    if (ccSel.length) { const k = new Set(ccSel); nfc = nfc.filter((l) => k.has(String(l.cc).replace(/\D/g, ""))); refL = refL.filter((l) => k.has(String(l.cc).replace(/\D/g, ""))); if (antL) antL = antL.filter((l) => k.has(String(l.cc).replace(/\D/g, ""))); if (pagoL) pagoL = pagoL.filter((l) => k.has(String(l.cc).replace(/\D/g, ""))); }
    // Repasse e Distribuição de lucro ficam fora da tela por área (decisão do Marcelo, 15/12/2026): cfg.planosFora
    if (cfg.planosFora && cfg.planosFora.length) {
      const fora = new Set(cfg.planosFora.map(String)), okf = (x) => !fora.has(String(x.plano == null ? "" : x.plano).replace(/\D/g, ""));
      nfc = nfc.filter(okf); refL = refL.filter(okf); al = al.filter(okf); if (antL) antL = antL.filter(okf); if (pagoL) pagoL = pagoL.filter(okf);
    }
    // filtro de planos financeiros (vários; tela por área): vazio = todos
    if ((this.planos || []).length) {
      const k = new Set(this.planos.map(String)), okp = (x) => k.has(String(x.plano == null ? "" : x.plano).replace(/\D/g, ""));
      nfc = nfc.filter(okp); refL = refL.filter(okp); al = al.filter(okp); if (antL) antL = antL.filter(okp); if (pagoL) pagoL = pagoL.filter(okp);
    }
    // ver o forecast inteiro ou o orçado do ano: os meses até o corte vêm da própria linha (YTD/YTG continuam pelo período)
    if (d.modo && d.modo !== "real_fc") {
      const mapaE = F.mapaCcEmpresa(), sg = d.tipo === "RECEITAS" ? 1 : -1;
      al = [];
      nfc.forEach((l) => (l.m || []).forEach((v, i) => {
        if (i >= d.corte || !Number(v)) return;
        const cc = String(l.cc).replace(/\D/g, "");
        al.push({ cc, plano: String(l.plano == null ? "" : l.plano).replace(/\D/g, ""), mes: i + 1, valor: (sg * Number(v)) / 100, empresa: mapaE[cc] || "" });
      }));
    }
    // versão anterior do forecast (ex.: 3+9 com o corte em nov): realizado até o corte dela; do mês seguinte até o
    // último mês fechado entra o forecast dela (como foi feito), e depois o forecast dela também. Orçado não muda.
    if (fv && d.modo === "real_fc" && fv.corte < d.corte) {
      const mapaE = F.mapaCcEmpresa(), sg = d.tipo === "RECEITAS" ? 1 : -1;
      al = al.filter((a) => Number(a.mes) <= fv.corte);
      nfc.forEach((l) => (l.m || []).forEach((v, i) => {
        if (i < fv.corte || i >= d.corte || !Number(v)) return;
        const cc = String(l.cc).replace(/\D/g, "");
        al.push({ cc, plano: String(l.plano == null ? "" : l.plano).replace(/\D/g, ""), mes: i + 1, valor: (sg * Number(v)) / 100, empresa: mapaE[cc] || "" });
      }));
    }
    const grupos = {};
    (R.grupos() || []).forEach((g) => { if (g && g.id) grupos[g.id] = g; });
    // filtro de grupos (vários): escolher um grupo-pai (ex.: 05 DESPESAS) traz todos os filhos (05.01, 05.02…).
    // O cálculo é o mesmo de "Todos"; o filtro só escolhe quais grupos aparecem (as partes somam o total).
    let manterGrupo = null;
    const permitidos = typeof cfg.grupoPermitido === "function" ? this.gruposDaTela(Object.values(grupos)).map((g) => String(g.id)) : null;
    if (this.grupos.length || permitidos) {
      // tela por Área: sem escolha vale "todos os grupos 04, 05 e 01.04"; com escolha, só os escolhidos dentro deles
      const escolhidos = this.grupos.length ? this.grupos.map(String) : permitidos;
      const sel = new Set(permitidos ? escolhidos.filter((x) => permitidos.indexOf(x) >= 0) : escolhidos), cache = {};
      manterGrupo = (gid) => {
        if (gid in cache) return cache[gid];
        let g = gid, n = 0, ok = false;
        while (g && n++ < 20) { if (sel.has(String(g))) { ok = true; break; } g = (grupos[g] || {}).parentId; }
        return (cache[gid] = ok);
      };
    }
    const mapa = F.mapaCcEmpresa();
    const calc = (refLinhas) => C.analiseOrcamentoAnual({
      n_fc: nfc, ref: refLinhas, n_real: al, corte: d.corte, meses: this.mesesSel() || undefined, realSemRef: !!d.realDept || !!cfg.grupoPermitido, realPlanoOk: d.tipo === "RECEITAS" ? null : (pl) => /^2/.test(String(pl)), sinal: d.tipo === "RECEITAS" ? 1 : -1, manterGrupo, mostrarSemGrupo: !permitidos,
      grupoDe: (p) => { const gid = R.grupoDe(p); if (!gid) return null; const g = grupos[gid] || {}; return { id: gid, nome: g.name || g.nome || gid, codigo: g.code || g.codigo || "" }; },
      nomeCc: (cc) => this.nomeCc(cc),
      ehProduto: (cc) => this.ehProduto(cc),
      empresaDe: (cc) => { const id = mapa[cc] || "_sem"; return { id, nome: id === "_sem" ? "SEM EMPRESA NO CADASTRO" : String(F.nomeEmpresa(id) || "Empresa " + id).toUpperCase(), fator: this.fatorMldu(id) }; }
    });
    const A = calc(refL);
    // mesma conta com outro realizado no lugar do orçado: cada linha ganha <campo>[12] e per.*.<campo> (cheio e MLDU).
    // ant = realizado do ano anterior; pago = tudo o que já foi pago no ano (FY do modo Orçado)
    const extras = [["ant", antL], ["pago", pagoL]].filter((e) => e[1]).map(([campo, L]) => [campo, calc(L)]);
    if (extras.length) {
      const z = () => new Array(12).fill(0);
      // itens só com esse realizado (sem orçado nem realizado no ano; ex.: Rescisões em Pessoas 2027) entram com
      // zero no ano, para as linhas somarem o total (antes só o total trazia esses valores; correção de 14/12/2026)
      const soAnt = (y) => Object.assign({}, y, { n: z(), ref: z(), n_mldu: z(), ref_mldu: z(), filhos: (y.filhos || []).map(soAnt),
        per: { ytd: { n: 0, ref: 0, n_mldu: 0, ref_mldu: 0 }, ytg: { n: 0, ref: 0, n_mldu: 0, ref_mldu: 0 }, fy: { n: 0, ref: 0, n_mldu: 0, ref_mldu: 0 } } });
      const junta = (la, lb) => (lb || []).forEach((y) => {
        if (!y || y.id == null) return;
        const x = la.find((q) => q && q.id === y.id);
        if (x) { if (!x.filhos) x.filhos = []; junta(x.filhos, y.filhos); } else la.push(soAnt(y));
      });
      extras.forEach(([, B]) => ["empresas", "produtos", "centros"].forEach((k) => { if (Array.isArray(A[k])) junta(A[k], B[k]); }));
      extras.forEach(([campo, B]) => {
        const porId = new Map(), cM = campo + "_mldu";
        const guarda = (l) => (l || []).forEach((x) => { if (x && x.id != null && !porId.has(x.id)) porId.set(x.id, x); guarda(x && x.filhos); });
        guarda(B.empresas); guarda(B.produtos); guarda(B.centros);
        const liga = (x, y) => {
          x[campo] = y ? (y.ref || []).slice() : z(); x[cM] = y ? (y.ref_mldu || []).slice() : z();
          ["ytd", "ytg", "fy"].forEach((k) => { const p = x.per && x.per[k]; if (!p) return; const q = y && y.per ? y.per[k] || {} : {}; p[campo] = q.ref || 0; p[cM] = q.ref_mldu || 0; });
        };
        const anda = (l) => (l || []).forEach((x) => { liga(x, porId.get(x.id)); anda(x.filhos); });
        anda(A.empresas); anda(A.produtos); anda(A.centros);
        liga(A.total, B.total);
        if (A.total_produtos) liga(A.total_produtos, B.total_produtos);
        if (A.total_centros) liga(A.total_centros, B.total_centros);
      });
    }
    return this.aplicarCorteTela(A);
  },
  /** Modo Orçado com o corte da tela depois do último mês fechado: nos meses entre os dois, o realizado de cada nó é o
   * pago no Sienge (campo pago, mesma regra do realizado: departamento do título), e YTD/YTG/FY são somados de novo com
   * o corte da tela (respeitando os meses escolhidos). O modo Forecast não passa por aqui. */
  aplicarCorteTela(A) {
    const d = this.dados, c = Number(d && d.corte) || 0, cT = this.corteTela();
    if (!(cT > c) || !A) return A;
    const ms = this.mesesSel(), dentro = (m) => !ms || ms.indexOf(m) >= 0;
    const SS = ["n", "ref", "n_mldu", "ref_mldu", "ant", "ant_mldu"];
    const fix = (x) => {
      if (!x || !Array.isArray(x.n)) return;
      for (let i = c; i < cT; i++) { x.n[i] = (x.pago || [])[i] || 0; if (Array.isArray(x.n_mldu)) x.n_mldu[i] = (x.pago_mldu || [])[i] || 0; }
      if (x.per) ["ytd", "ytg", "fy"].forEach((k) => {
        const p = x.per[k] || (x.per[k] = {});
        SS.forEach((sk) => { if (!Array.isArray(x[sk])) return; let t = 0; for (let m = 1; m <= 12; m++) { if (!dentro(m) || (k === "ytd" && m > cT) || (k === "ytg" && m <= cT)) continue; t += x[sk][m - 1] || 0; } p[sk] = t; });
      });
      (x.filhos || []).forEach(fix);
    };
    [A.total, A.total_produtos, A.total_centros].forEach(fix);
    ["empresas", "produtos", "centros"].forEach((k) => (A[k] || []).forEach(fix));
    return A;
  },

  /** Títulos pagos (realizado) de um centro × plano, com os mesmos filtros da tabela: meses até o corte e marcados,
   * departamento do título e sinal da tela. Lê os movimentos do caixa só das empresas desse centro no realizado
   * (OrionRealizado.buscar fica guardado na memória). Devolve as linhas de OrionRealizado.detalhe. */
  async titulosDoPlano(cc, plano, ref) {
    const d = this.dados, R = this.R();
    // ref = títulos do realizado do ano de referência (comparação "ano anterior"), o ano inteiro (11/12/2026)
    const ano = Number(ref ? (cfg.grupoPermitido ? Number(this.ano) - 1 : d.anoRef) : this.ano), corte = ref ? 12 : this.corteTela();
    const empresas = ref ? R.empresasDosCcs([cc]) : [...new Set((d.real.alocacoes || []).filter((a) => String(a.cc) === cc && String(a.plano) === plano).map((a) => String(a.empresa)).filter(Boolean))];
    if (!empresas.length || !(corte >= 1)) return [];
    const res = await R.buscar(ano, corte, empresas);
    const ms = this.mesesSel(), depts = ref ? (this.cadDep ? d._recorte || this.deptsFiltro() : null) : d.realDept ? d._recorte || this.deptsFiltro() : null, deptDe = depts ? this.deptDoRealizado() : null;
    const lista = res.lista || [];
    const sinal = d.tipo === "RECEITAS" ? 1 : -1;
    // rateio proporcional (16/12/2026, item 1 aprovado): o título rateado entra só com a parte das áreas escolhidas
    const fracDe = (m) => {
      const l = typeof R.departamentosSienge === "function" ? R.departamentosSienge(m) : [];
      if (!l.length) return depts.indexOf(deptDe(m || {})) >= 0 ? 1 : 0;
      return l.reduce((s, x) => s + (depts.indexOf(deptDe({ id: x.id, nome: x.nome })) >= 0 ? x.frac : 0), 0);
    };
    const fr = new Map();
    const out = R.detalhe(res, (a) => {
      if (!(String(a.cc) === cc && String(a.plano) === plano && a.mes >= 1 && a.mes <= corte && (!ms || ms.indexOf(a.mes) >= 0))) return false;
      if (!depts) return true;
      if (!fr.has(a.i)) fr.set(a.i, fracDe(lista[a.i] || {}));
      return fr.get(a.i) > 0.000001;
    }, sinal);
    if (depts) out.forEach((t) => { const f = fr.get(t.i); if (f != null && f < 0.999999) { t.valor = Math.round(t.valor * f * 100) / 100; t.parte = f; } });
    return out;
  },

  /** Clique no plano (Por produto / Por centro de custo): janela no centro com os meses (se houver mais de um),
   * os títulos do mês e o título com parcelas e anexos (pedido do Marcelo, 10/12/2026). */
  abrirPlano(id, nomePlano) {
    if (!window.MlDetalhe || !this.dados) return;
    if (this.dados.modo !== "real_fc" || !window.MlTituloPagar) {
      // Forecast ou Orçado: sem títulos; abre os meses do plano com os valores da tela (o ano todo, respeitando o filtro de meses)
      const a = this.montar();
      let no = null;
      const anda = (y) => { if (no || !y) return; if (String(y.id) === String(id)) { no = y; return; } (y.filhos || []).forEach(anda); };
      [].concat(a.empresas || [], a.produtos || [], a.centros || []).forEach(anda);
      if (!no) return;
      const D = Object.assign({}, this.desviosResumo(a), { per: "fy" });
      const cc = String(id).split("|")[1] || "";
      MlDetalhe.abrir(this.nivelMesesRapido(D, `${no.codigo || ""} ${nomePlano || no.nome || ""} · ${cc}`.trim(), no, cc, String(id).split("|")[3] || "", nomePlano || no.nome), { centro: true });
      return;
    }
    if (cfg.grupoPermitido) {
      // Fase 4: meses no mesmo formato da janela rápida, no período da tela
      const a = this.montar();
      let no = null;
      const anda = (y) => { if (no || !y) return; if (String(y.id) === String(id)) { no = y; return; } (y.filhos || []).forEach(anda); };
      [].concat(a.empresas || [], a.produtos || [], a.centros || []).forEach(anda);
      const D = Object.assign({}, this.desviosResumo(a), { per: this.perK() });
      return MlDetalhe.abrir(this.nivelPlano(id, nomePlano, no ? { no, D } : null), { centro: true });
    }
    MlDetalhe.abrir(this.nivelPlano(id, nomePlano), { centro: true });
  },

  /** 1º nível dos títulos de um plano × centro (meses → títulos → título), para a janela do plano (abrirPlano) e para a
   * janela de análise rápida do Resumo (MlDetalhe.descer). id = "E|centro|grupo|plano". */
  nivelPlano(id, nomePlano, opts) {
    const op = opts || {};
    const p = String(id).split("|"), cc = p[1], plano = p[3];
    const nomeCc = this.nomeCc(cc) || "";
    const R = this.R(), esc = (x) => this.esc(x);
    const rs = (v) => "R$ " + Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const dt = (s) => (s ? String(s).slice(0, 10).split("-").reverse().join("/") : "—");
    const mm = this.MESES.map((m) => m.toLowerCase());
    const ano = op.ref ? (cfg.grupoPermitido ? Number(this.ano) - 1 : this.dados.anoRef) : this.ano;
    const nomesPl = new Map(this.planosDaTela().map((x) => [x.id, String(x.label || "").replace(/^\d+\s*-\s*/, "")]));
    const nomePl = (cod) => nomesPl.get(String(cod)) || "";
    const titPlano = `${plano} ${nomePlano || nomePl(plano)} · ${cc}${nomeCc ? " - " + nomeCc : ""}`;
    let promessa = null;
    const titulos = () => (promessa = promessa || this.titulosDoPlano(cc, plano, !!op.ref));
    const nivelTitulos = (mes, rot) => ({
      titulo: rot,
      carregar: async () => {
        const l = (await titulos()).filter((t) => mes == null || t.mes === mes);
        const tot = l.reduce((s, t) => s + t.valor, 0), semR = l.filter((t) => t.semRateio).length;
        return {
          aviso: esc(titPlano) + (semR ? `<br><span style="color:#b45309">${semR} título${semR > 1 ? "s" : ""} veio do Sienge sem rateio por departamento: fica inteiro no departamento da autorização.</span>` : ""),
          colunas: [{ rot: "Pagamento", cls: "is-center", larg: "100px" }, { rot: "Credor" }, { rot: "Documento", larg: "150px" }, { rot: "Título / parcela", cls: "is-center", larg: "120px" }, { rot: "Departamento", larg: "170px" }, { rot: "Valor", cls: "is-right", larg: "130px" }],
          linhas: l.map((t) => ({
            cels: [dt(t.data), esc(t.credor || "—"), esc(t.documento || "—"), esc(t.titulo ? t.titulo + (t.parcela ? " / " + t.parcela : "") : "—"), esc(t.autorizacao || "—"), rs(t.valor)],
            abrir: t.titulo ? () => MlDetalhe.descer(MlTituloPagar.nivel(t.titulo, { titulo: "Título " + t.titulo, credor: t.credor, nomePlano: nomePl })) : null,
            title: t.titulo ? "" : "Pagamento sem título no Sienge"
          })),
          total: l.length ? ["Total", "", "", "", "", rs(tot)] : null,
          vazio: op.ref ? `Nenhum título pago em ${rot}.` : "Nenhum título pago neste período.",
          excel: `Titulos ${plano} ${cc} ${rot}`
        };
      }
    });
    if (op.mes) return nivelTitulos(op.mes, `Títulos ${mm[op.mes - 1]}/${ano}`);
    return {
      titulo: `${plano} ${nomePlano || nomePl(plano)}`.trim(),
      carregar: async () => {
        const pilha = MlDetalhe.pilha, n = pilha[pilha.length - 1]; // este nível (pode estar dentro da janela rápida)
        const l = await titulos();
        if (cfg.grupoPermitido && op.no && op.D) return this.mesesPlanoArea(op.D, op.no, l, titPlano, (m) => nivelTitulos(m, `${mm[m - 1]}/${ano}`), (m) => this.nivelPlano(id, nomePlano, { ref: true, mes: m }));
        const porMes = {};
        l.forEach((t) => { const k = t.mes; (porMes[k] = porMes[k] || { n: 0, v: 0 }); porMes[k].n++; porMes[k].v += t.valor; });
        const meses = Object.keys(porMes).map(Number).sort((a, b) => a - b);
        if (meses.length === 1) {
          // um mês só: vai direto para os títulos (se o usuário ainda estiver neste nível)
          setTimeout(() => { const pl = MlDetalhe.pilha; if (pl[pl.length - 1] === n) MlDetalhe.descer(nivelTitulos(meses[0], `${mm[meses[0] - 1]}/${ano}`)); }, 0);
        }
        const tot = l.reduce((s, t) => s + t.valor, 0);
        return {
          aviso: esc(titPlano) + " · realizado pago no Sienge, até o último mês fechado",
          colunas: [{ rot: "Mês" }, { rot: "Títulos", cls: "is-right", larg: "100px" }, { rot: "Realizado", cls: "is-right", larg: "160px" }],
          linhas: meses.map((m) => ({ cels: [`${mm[m - 1]}/${ano}`, String(porMes[m].n), rs(porMes[m].v)], abrir: () => MlDetalhe.descer(nivelTitulos(m, `${mm[m - 1]}/${ano}`)) })),
          total: meses.length ? ["Total", String(l.length), rs(tot)] : null,
          vazio: "Nenhum título pago neste plano no período (os meses de forecast não têm títulos).",
          excel: `Meses ${plano} ${cc}`
        };
      }
    };
  },

  /** Meses do plano × centro na tela por área (Fase 4, 14/12/2026, aprovado em imagem): o mesmo formato dos outros níveis
   * (Real · Orç · Real aa · Var · % · Títulos), os meses do período da tela; mês sem realizado mostra o orçado e "–".
   * Clicar no mês com títulos abre os títulos; clicar no Real do ano anterior abre os títulos pagos daquele mês do ano anterior. */
  mesesPlanoArea(D, no, tits, titPlano, abrirMes, abrirAnt) {
    const mm = this.MESES.map((m) => m.toLowerCase()), aa = String(this.ano).slice(2), aaA = String(Number(this.ano) - 1).slice(2);
    const qt = {}, cFc = this.modoOrc() ? 12 : this.corteFc();
    (tits || []).forEach((t) => { if (t.mes <= cFc) qt[t.mes] = (qt[t.mes] || 0) + 1; });
    const ls = this.listaMesesPeriodo(D).map((m) => Object.assign({ m }, this.valMes(no, m - 1, D.mld)))
      .filter((y) => this.fmMil(y.n) !== "–" || this.fmMil(y.ref) !== "–" || (D.comA && this.fmMil(y.ant) !== "–") || qt[y.m]);
    this._antMes = {};
    const linhas = ls.map((y) => {
      const c = this.celsRapida(D, y, `${mm[y.m - 1]}/${aa}`);
      if (D.comA && this.fmMil(y.ant) !== "–") { this._antMes[y.m] = () => MlDetalhe.descer(abrirAnt(y.m)); c[3] = `<span class="oan-ant oan-jan-ant" role="button" tabindex="0" title="Ver os títulos pagos de ${mm[y.m - 1]}/${aaA}" onclick="event.stopPropagation(); ${NOME}._antMes[${y.m}]()">${this.fmMil(y.ant)}</span>`; }
      c.push(qt[y.m] ? String(qt[y.m]) : "–");
      return { cels: c, abrir: qt[y.m] ? () => MlDetalhe.descer(abrirMes(y.m)) : null, title: qt[y.m] ? "" : this.modoOrc() && y.n == null ? "Mês sem realizado" : "Sem título pago neste mês" };
    });
    const comV = ls.filter((y) => y.v != null);
    const tot = { n: ls.some((y) => y.n != null) ? ls.reduce((t, y) => t + (y.n || 0), 0) : null, ref: ls.reduce((t, y) => t + (y.ref || 0), 0), ant: ls.reduce((t, y) => t + (y.ant || 0), 0), rb: comV.reduce((t, y) => t + (y.rb || 0), 0), v: comV.length ? comV.reduce((t, y) => t + y.v, 0) : null };
    if (comV.some((y) => y.c != null)) tot.c = comV.reduce((t, y) => t + (y.c != null ? y.c : y.n || 0), 0);
    const totC = this.celsRapida(D, tot, "Total"); totC.push(String((tits || []).filter((t) => t.mes <= cFc && ls.some((y) => y.m === t.mes)).length));
    const cols = this.colunasRapida(D, "Mês", false); cols.push({ rot: "Títulos", cls: "is-right", larg: "80px" });
    const dica = "Clique num mês com realizado para ver os títulos pagos" + (D.comA ? ` · clique no ${D.colA} para ver os títulos de 20${aaA}` : "") + (this.modoOrc() ? " · meses sem realizado mostram o orçado e \"–\"" : "");
    return {
      aviso: this.avisoJanela(`${this.esc(titPlano)} · ${this.esc(this.rotPeriodoRapida(D))}`, dica),
      colunas: cols, linhas, total: ls.length ? totC : null,
      vazio: "Nada para mostrar neste período.",
      excel: "Meses " + titPlano
    };
  },

  /** Produto = centro de custo do tipo Loteamento (Aberto ou Fechado) ou Incorporação no cadastro de Centros de Custo. */
  ehProduto(cc) { return /loteamento|incorpora/i.test(this.tipoCc(cc)); },

  /** Tipo do centro de custo no cadastro de Centros de Custo do Integra (Loteamento Aberto, Loteamento Fechado, Corporativo…). */
  tipoCc(cc) {
    const k = String(cc || "").replace(/\D/g, "");
    try {
      if (typeof window.nexCcConfig === "function") { const c = window.nexCcConfig(k, ""); if (c && c.tipo_cc) return String(c.tipo_cc); }
      const mem = window.CentrosCustoState && CentrosCustoState.customFields;
      if (mem && mem[k] && mem[k].tipo_cc) return String(mem[k].tipo_cc);
      const map = JSON.parse(localStorage.getItem("crm_centros_custo_custom") || "{}") || {};
      return String((map[k] || {}).tipo_cc || "");
    } catch (e) { return ""; }
  },

  /** Nome do centro de custo: cadastro de Departamentos do Órion ou cadastro de Centros de Custo do Integra. */
  nomeCc(cc) {
    const k = String(cc || "").replace(/\D/g, "");
    const cad = (this.cadDep && this.cadDep.nomesCc) || {};
    if (cad[k]) return cad[k];
    const l = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || [];
    const c = l.find((x) => String(x.id).replace(/\D/g, "") === k);
    return c ? c.name || c.description || "" : "";
  },
  farol(n, ref) {
    const s = this.C().semaforo(n, ref, (this.dados && this.dados.tipo) || this.tipo);
    const cores = { azul: "#0ea5e9", cinza: "#cbd5e1", verde: "#10b981", amarelo: "#fbbf24", vermelho: "#ef4444" };
    return `<span class="oan-dot" style="background:${cores[s.cor]}" title="${this.esc(s.titulo)}"></span>`;
  },
  R$(c) { const C = this.C(); const v = C.reais(c); const t = Math.abs(v).toLocaleString("pt-BR", { maximumFractionDigits: 0 }); return `${v < -0.5 ? "-" : ""}R$ ${t}`; },

  /** Nomes curtos do que se vê e da referência (cartões e cabeçalho da tabela). */
  rotRef(d) { return (d.base === "forecast" ? "FCST " : d.base === "realizado_ant" ? "REAL " : "ORÇ ") + d.anoRef; },
  rotN(d) { return d.modo === "forecast" ? "FCST " + this.ano : d.modo === "orcamento" ? "ORÇ " + this.ano : "REAL " + this.ano; },

  /** Rótulo do período da tela: "YTD jan a jul", "FY jan a dez" ou os meses escolhidos ("mai a jul"). */
  rotPerTela() {
    const ms = this.mesesSel(), c = this.corteTela();
    if (ms) return this.rotMeses(ms, "nenhum mês");
    const k = this.perK();
    const l = k === "ytd" ? (c ? this.rotMeses(Array.from({ length: c }, (_, i) => i + 1)) : "nenhum mês fechado") : k === "ytg" ? (c < 12 ? this.rotMeses(Array.from({ length: 12 - c }, (_, i) => c + i + 1)) : "nenhum mês") : "jan a dez";
    return `${k.toUpperCase()} ${l}`;
  },
  /** Meses fechados dentro do período da tela. */
  mesesFechadosTela() {
    const c = this.corteTela(), ms = this.mesesSel(), k = this.perK();
    const todos = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].filter((m) => !ms || ms.indexOf(m) >= 0);
    return k === "ytg" ? [] : todos.filter((m) => m <= c);
  },
  /** Cartões da tela por área (remodelagem, 12/12/2026, decisão P6): o período escolhido em três cartões —
   * Orçado: Orçado · Realizado · Variação; Forecast: Forecast · Orçado · Variação; com o botão, o realizado do ano anterior. */
  htmlCardsArea(a) {
    const d = this.dados, C = this.C(), mld = this.visao === "consolidada", k = this.perK();
    const x = this.valPer(a.total, k, mld);
    const vR = (c) => { const t = this.fmU(c); return t == null ? "–" : `R$ ${t.replace(/^-/, "")} ${this.uCurto()}`; };
    const aa = String(this.ano), ant = Number(this.ano) - 1, perT = this.rotPerTela(), mfT = this.rotMeses(this.mesesFechadosTela());
    const despesa = d.tipo !== "RECEITAS";
    const oxa = this.orcXant(), refN = oxa ? String(ant) : "orçado", fyp = this.fyPago(k);
    const selo = (n, rb) => {
      const s = C.semaforo(n, rb, d.tipo), v = n - rb;
      const t = s.cor === "verde" ? ((despesa ? v <= 0 : v >= 0) ? (oxa ? (despesa ? "Abaixo de " : "Acima de ") + ant : despesa ? "Abaixo do orçado" : "Acima do orçado") : "Dentro da tolerância") : s.titulo;
      return `<span class="oan-selo ${s.cor}">${this.esc(t)}</span>`;
    };
    const pct = (v, rb) => this.orcXant() && Math.abs(C.reais(rb || 0)) < 500 ? (v ? "novo" : "–") : rb ? `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs((v / Math.abs(rb)) * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%` : (v ? "novo" : "–");
    // ano anterior nos mesmos meses (no cartão Realizado do modo Orçado: os mesmos meses fechados do realizado)
    const somaAnt = (ms) => ms.reduce((t, m) => t + (((a.total[mld ? "ant_mldu" : "ant"]) || [])[m - 1] || 0), 0);
    const antTxt = (ms, rot) => !this.comAnt ? "" : `<span class="oan-ant">${ant} (${this.esc(rot)}): ${d.antL ? vR(ms ? somaAnt(ms) : x.ant) : "lendo…"}</span>`;
    const rotAntPer = this.mesesSel() ? this.rotMeses(this.mesesSel()) : perT.replace(/^\w+ /, "");
    const card = (tit, sub, seloH, val, linhas, cls) => `<div class="oan-card2"><div class="t"><span><b>${tit}</b><span class="p">${this.esc(sub)}</span></span>${seloH || ""}</div><div class="v${cls ? " " + cls : ""}">${val}</div>${linhas}</div>`;
    const varCard = (sub) => {
      if (x.v == null) return card("Variação", "", "", "–", `<div class="r">${this.modoOrc() ? "sem realizado para comparar" : ""}</div>`);
      const cn = x.c != null ? x.c : x.n, s = C.semaforo(cn, x.rb, d.tipo);
      if (oxa) sub = `orçado × realizado ${ant}`;
      return card("Variação", sub, selo(cn, x.rb), `${x.v > 0 ? "▲" : x.v < 0 ? "▼" : ""} ${vR(Math.abs(x.v))}`, `<div class="r oan-c-${s.cor}">${pct(x.v, x.rb)} sobre o ${oxa ? "realizado " + ant : "orçado"}${this.modoOrc() && k !== "ytd" && !oxa && !fyp ? ` de ${this.esc(this.rotMeses(this.mesesFechadosTela()))}` : ""}</div>`, `oan-c-${s.cor}`);
    };
    let h;
    if (this.modoOrc()) {
      const mf = this.mesesFechadosTela();
      const pcto = x.n != null && x.rb ? `${Math.round((x.n / x.rb) * 100).toLocaleString("pt-BR")}% do orçado${mf.length && k !== "ytd" && !this.comAnt && !fyp ? ` de ${this.esc(mfT)}` : ""}` : "";
      // corte da tela (14/12/2026): fechados × pagos ainda não fechados, e o fechamento estimado do período
      const nfM = this.mesesNaoFechados().filter((m) => mf.indexOf(m) >= 0), cOf = Number(d.corte) || 0;
      const dicaR = nfM.length ? `${cOf ? this.rotMeses(mf.filter((m) => m <= cOf)) + " fechados em Configurações › Fechamento de meses; " : ""}${this.rotMeses(nfM)} pelo pago no Sienge, ainda não fechados (podem mudar)` : "";
      const abP = this.mesesAbertosTela(), estim = x.n != null && abP.length && k !== "ytd" ? x.n + abP.reduce((t, m) => t + (((a.total[mld ? "ref_mldu" : "ref"]) || [])[m - 1] || 0), 0) : null;
      // FY com mês aberto: tudo o que já foi pago no período, inclusive os meses ainda não fechados
      const abT = fyp ? this.rotMeses([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].filter((m) => m > (Number(d.corte) || 0) && (!this.mesesSel() || this.mesesSel().indexOf(m) >= 0))) : "";
      h = card(`Orçado ${aa}`, perT, "", vR(x.ref), `<div class="r">${mf.length && k !== "ytd" && (x.ref !== x.rb) ? `orçado de ${this.esc(mfT)}: ${vR(x.rb)}` : !mf.length && this.comAnt ? antTxt(null, rotAntPer) : "&nbsp;"}</div>`)
        + card("Realizado", fyp ? `${rotAntPer} · pago até hoje` : mf.length ? mfT : "sem mês fechado", "", x.n == null ? "–" : vR(x.n), `<div class="r" title="${fyp ? this.esc(`Inclui o que já foi pago em ${abT}, meses ainda não fechados`) : this.esc(dicaR)}">${x.n == null ? "os meses do período ainda não fecharam" : pcto}${nfM.length ? ` <span class="oan-nf-tag" title="${this.esc(dicaR)}">${this.esc(this.rotMeses(nfM))} não fechados</span>` : ""}${fyp && !this.comAnt ? ` · inclui ${this.esc(abT)} (abertos)` : ""}${this.comAnt && mf.length ? " · " + (fyp ? antTxt(null, rotAntPer) : antTxt(mf, mfT)) : ""}${estim != null ? `<br><span class="oan-estim" title="${this.esc(`Realizado de ${mfT} + orçado de ${this.rotMeses(abP)}`)}">Fechamento estimado: <b>${vR(estim)}</b> se ${this.esc(this.rotMeses(abP))} sair${abP.length > 1 ? "em" : ""} como orçado</span>` : ""}</div>`)
        + varCard(fyp ? "pago no ano × orçado" : mf.length ? mfT : "");
    } else {
      const real = this.valPer(a.total, "ytd", mld);
      const fv = this.fcVelha();
      // versão anterior: o realizado vai só até o corte dela (o resto é o forecast dela)
      const mf = fv ? this.mesesFechadosTela().filter((m) => m <= fv.corte) : this.mesesFechadosTela();
      const mfV = fv ? (mf.length ? this.rotMeses(mf) : "") : mfT;
      const somaMf = mf.reduce((t, m) => t + ((a.total[mld ? "n_mldu" : "n"] || [])[m - 1] || 0), 0);
      h = card(`Forecast ${this.esc(this.rotForecast())}`, perT, selo(x.n, x.rb), vR(x.n), `<div class="r">${this.comAnt ? antTxt(null, rotAntPer) : fv ? `realizado até ${this.MESES[fv.corte - 1] ? this.MESES[fv.corte - 1].slice(0, 3).toLowerCase() : "–"} + forecast ${this.esc(this.rotForecast())} depois` : "realizado nos meses fechados + forecast nos seguintes"}</div>`)
        + card(`Orçado ${aa}`, perT, "", vR(x.ref), `<div class="r">${mf.length && k !== "ytg" ? `realizado (${this.esc(mfV)}): ${vR(this.mesesSel() || fv ? somaMf : real.n)}` : "sem mês fechado no período"}</div>`)
        + varCard("forecast × orçado");
    }
    return `<div class="oan-cards">${h}</div>`;
  },

  htmlCards(a) {
    if (cfg.grupoPermitido) return this.topoResumo(this.htmlCardsArea(a), a);
    const d = this.dados;
    const mld = cfg.grupoPermitido && this.visao === "consolidada";
    const C = this.C();
    const mi = (c) => {
      const v = C.reais(c), a = Math.abs(v), s = v < -0.5 ? "-" : "";
      if (a >= 1e6) return `${s}R$ ${(a / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi`;
      if (a >= 1e3) return `${s}R$ ${(a / 1e3).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil`;
      return `${s}R$ ${a.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;
    };
    const card = (t, sub, p0) => {
      const p = mld ? { n: p0.n_mldu, ref: p0.ref_mldu } : p0;
      if (mld) t += " MLDU";
      const v = p.n - p.ref;
      if (cfg.grupoPermitido) {
        // tela por área (10/12/2026): selo em palavras, número em R$ mi, referência e variação com seta e cor
        const s = C.semaforo(p.n, p.ref, d.tipo);
        const despesa = d.tipo !== "RECEITAS";
        const refNome = d.base === "realizado_ant" ? "ano anterior" : d.base === "forecast" ? "forecast" : "orçado";
        const selo = s.cor === "verde" ? ((despesa ? v <= 0 : v >= 0) ? (despesa ? "Abaixo do " : "Acima do ") + refNome : "Dentro da tolerância") : s.titulo;
        const pct = p.ref ? ` · ${Math.round((p.n / p.ref) * 100).toLocaleString("pt-BR")}% do ${refNome}` : "";
        const pv = p.ref ? `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs((v / Math.abs(p.ref)) * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%` : "novo";
        const rot = d.modo && d.modo !== "real_fc" ? this.rotN(d) : this.ano;
        return `<div class="oan-card2"><div class="t"><span><b>${t}</b><span class="p">${this.esc(sub)}${d.modo && d.modo !== "real_fc" ? " · " + this.esc(rot) : ""}</span></span><span class="oan-selo ${s.cor}">${this.esc(selo)}</span></div>
          <div class="v" title="${this.R$(p.n)}">${mi(p.n)}</div>
          <div class="r" title="${this.R$(p.ref)}">${this.esc(this.rotRef(d))} ${mi(p.ref)}${this.esc(pct)}</div>
          <div class="d oan-c-${s.cor}" title="${this.R$(v)}">${v > 0 ? "▲" : v < 0 ? "▼" : ""} ${mi(Math.abs(v))} · ${pv}</div></div>`;
      }
      return `<div class="oan-card"><div style="display:flex;justify-content:space-between"><div><b>${t}</b><div style="color:#64748b">${sub}</div></div>${this.farol(p.n, p.ref)}</div>
        <div class="l"><span>${d.modo && d.modo !== "real_fc" ? this.esc(this.rotN(d)) : this.esc(this.ano)}</span><span class="big">${this.R$(p.n)}</span></div>
        <div class="l"><span>${this.esc(this.rotRef(d))}</span><span>${this.R$(p.ref)}</span></div>
        <div class="l"><span>VAR</span><span class="${(d.tipo === "RECEITAS" ? v < 0 : v > 0) ? "oan-neg" : ""}">${this.R$(v)} ${p.ref ? ((v / Math.abs(p.ref)) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%" : "100,0%"}</span></div></div>`;
    };
    const t = a.total.per, c = d.corte, ms = this.mesesSel();
    if (cfg.grupoPermitido && !ms) return this.topoResumo(`<div class="oan-cards">${card("YTD", c ? `jan a ${this.MESES[c - 1].toLowerCase()}` : "—", t.ytd)}${card("YTG", c < 12 ? `${this.MESES[c].toLowerCase()} a dez` : "—", t.ytg)}${card("FY", "ano inteiro", t.fy)}</div>`, a);
    if (ms) {
      const ate = ms.filter((m) => m <= c), dep = ms.filter((m) => m > c);
      return this.topoResumo(`<div class="oan-cards">${card("YTD", this.rotMeses(ate), t.ytd)}${card("YTG", this.rotMeses(dep), t.ytg)}${card("Período", this.rotMeses(ms, "nenhum mês"), t.fy)}</div>`, a);
    }
    return this.topoResumo(`<div class="oan-cards">${card("YTD", c ? `jan–${this.MESES[c - 1].toLowerCase()}` : "—", t.ytd)}${card("YTG", c < 12 ? `${this.MESES[c].toLowerCase()}–dez` : "—", t.ytg)}${card("FY", "YTD + YTG", t.fy)}</div>`, a);
  },

  /** Aba Resumo (11/12/2026, pedido do Marcelo): faixa de cima com os cartões YTD/YTG/FY empilhados à esquerda e o
   * gráfico de evolução mensal (jan a dez, ano cheio) à direita. Fora do Resumo, os cartões ficam como sempre. */
  topoResumo(html, a) {
    if (!(cfg.grupoPermitido && this.aba === "resumo")) return html;
    this._grafA = a;
    return `<div class="oan-res-topo">${html}<div class="oan-res-gf"><div class="oan-res-gf-h"><b>Evolução mensal · jan a dez/${String(this.ano).slice(2)}</b>
      <span class="oan-res-gf-l">${this.legendaGrafico()}<button type="button" class="oan-res-gf-x" title="Ampliar o gráfico" onclick="${NOME}.ampliarGrafico()">⤢</button></span></div><div class="oan-res-gf-c"><canvas id="${NOME}-graf" role="img" aria-label="Colunas mensais de janeiro a dezembro"></canvas></div></div></div>`;
  },
  legendaGrafico() {
    const s = this.seriesMensal(this._grafA);
    const leg = (cor, t, tr) => `<span><i style="background:${cor}${tr ? ";outline:1px dashed #1b8253;outline-offset:-1px" : ""}"></i>${this.esc(t)}</span>`;
    return s.legs.map((x) => leg(x.leg, x.label, x.tracejado)).join("") + `<span>${this.uTxt()}</span>`;
  },
  /** Séries do gráfico mensal (remodelagem, 12/12/2026): sempre jan a dez; não muda com o período nem com os meses
   * (eles só clareiam os meses de fora). Orçado: Orçado × Realizado (só os meses fechados). Forecast: realizado até o
   * corte + forecast depois × Orçado, com a linha do corte. Com o botão, o realizado do ano anterior em cinza. */
  seriesMensal(a) {
    const d = this.dados, C = this.C(), mld = this.visao === "consolidada";
    const t = (a && a.total) || {};
    const kN = mld ? "n_mldu" : "n", kR = mld ? "ref_mldu" : "ref", kA = mld ? "ant_mldu" : "ant";
    const reais = (v) => C.reais(v || 0);
    const yy = (x) => String(x).slice(2);
    const ms = this.mesesSel(), corte = this.modoOrc() ? this.corteTela() : this.corteFc();
    const z = (arr, f) => Array.from({ length: 12 }, (_, i) => f(i, reais((t[arr] || [])[i])));
    const orc = { label: "Orçado " + yy(this.ano), data: z(kR, (i, v) => v || null), cor: () => "#c9c7bf", leg: "#c9c7bf", corRot: "#78716c" };
    const ds = [];
    if (this.modoOrc()) {
      ds.push(orc);
      ds.push({ label: "Realizado " + yy(this.ano), data: z(kN, (i, v) => (i < corte && v ? v : null)), cor: () => "#1b8253", leg: "#1b8253", corRot: "#105436", forte: true });
    } else {
      ds.push({ label: "Realizado", data: z(kN, (i, v) => v || null), cor: (i) => (i < corte ? "#1b8253" : "#9fd3b8"), borda: (i) => (i < corte ? 0 : 1), leg: "#1b8253", corRot: "#105436", forte: true, fc: true });
      ds.push(orc);
    }
    if (this.comAnt && d.antL) ds.push({ label: "Realizado " + yy(Number(this.ano) - 1), data: z(kA, (i, v) => v || null), cor: () => "#8d99a8", leg: "#8d99a8", corRot: "#64748b" });
    // legenda: no Forecast, "Realizado" e "Forecast" são a mesma coluna (cheia até o corte, clara depois)
    const legs = ds.map((x) => ({ label: x.label, leg: x.leg }));
    if (!this.modoOrc()) legs.splice(1, 0, { label: "Forecast " + this.rotForecast(), leg: "#9fd3b8", tracejado: true });
    return { ds, legs, corte, linhaCorte: !this.modoOrc() && corte > 0 && corte < 12, dentro: (i) => !ms || ms.indexOf(i + 1) >= 0 };
  },
  /** Abre o gráfico ampliado (mesmos dados e interações); fecha no X, no Esc ou clicando fora. */
  ampliarGrafico() {
    this.fecharGrafico();
    const o = document.createElement("div");
    o.className = "oan-gmodal"; o.id = NOME + "-gmodal";
    const dep = (this.nomeAreasTela && this.nomeAreasTela()) || (this.dept && this.dept !== "TODOS" ? (((this.cadDep && this.cadDep.departamentos) || []).find((x) => String(x.id) === String(this.dept)) || {}).nome || "" : "Todos os departamentos");
    o.innerHTML = `<div class="oan-gmodal-c" role="dialog" aria-label="Gráfico ampliado"><div class="oan-gmodal-h"><b>Evolução mensal · jan a dez/${String(this.ano).slice(2)}${dep ? " · " + this.esc(dep) : ""}</b><span class="oan-res-gf-l">${this.legendaGrafico()}</span><button type="button" title="Fechar (Esc)" onclick="${NOME}.fecharGrafico()">✕</button></div><div class="oan-gmodal-g"><canvas id="${NOME}-graf-g"></canvas></div></div>`;
    o.addEventListener("click", (e) => { if (e.target === o) this.fecharGrafico(); });
    this._escG = (e) => { if (e.key === "Escape") this.fecharGrafico(); };
    document.addEventListener("keydown", this._escG);
    document.body.appendChild(o);
    this._grafG = this.criarGrafico(document.getElementById(NOME + "-graf-g"), true);
  },
  fecharGrafico() {
    if (this._grafG) { try { this._grafG.destroy(); } catch (e) { /* já saiu */ } this._grafG = null; }
    const o = document.getElementById(NOME + "-gmodal"); if (o) o.remove();
    if (this._escG) { document.removeEventListener("keydown", this._escG); this._escG = null; }
  },
  desenharGraficoMensal() {
    if (this._graf) { try { this._graf.destroy(); } catch (e) { /* já saiu da tela */ } this._graf = null; }
    const cv = document.getElementById(NOME + "-graf");
    if (!cv || !window.Chart || !this._grafA || !this.dados) return;
    this._graf = this.criarGrafico(cv, false);
  },
  criarGrafico(cv, grande) {
    if (!cv || !window.Chart || !this._grafA || !this.dados) return null;
    const s = this.seriesMensal(this._grafA);
    const M = this.MESES.map((m) => m.charAt(0) + m.slice(1, 3).toLowerCase());
    const claro = (cor, i) => (s.dentro(i) ? cor : cor + "59");
    const mi = this.unid === "mi";
    const rot = (v) => mi ? (Math.abs(v) / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : Math.round(Math.abs(v) / 1000).toLocaleString("pt-BR");
    const fmt = (v) => `R$ ${mi ? (Math.abs(v) / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 }) : Math.round(Math.abs(v) / 1000).toLocaleString("pt-BR")} ${this.uCurto()}`;
    const despesa = this.dados.tipo !== "RECEITAS";
    const corte = s.corte;
    // rótulo do valor em cima de cada coluna, na unidade da tela; se não couber deitado, fica em pé (remodelagem, 12/12/2026)
    const rotulos = {
      id: "oanRotulos",
      afterDatasetsDraw: (ch) => {
        const ctx = ch.ctx;
        ctx.save();
        ch.data.datasets.forEach((ds, k) => {
          const meta = ch.getDatasetMeta(k);
          if (meta.hidden) return;
          const sd = s.ds[k];
          meta.data.forEach((bar, i) => {
            const v = ds.data[i];
            if (v == null || !Math.round(Math.abs(v) / (mi ? 10000 : 1000))) return;
            const t = rot(v);
            ctx.font = (sd.forte ? "600 " : "") + (grande ? 11 : 10) + "px sans-serif";
            ctx.fillStyle = s.dentro(i) ? sd.corRot : sd.corRot + "80";
            const w = ctx.measureText(t).width;
            if (w + 2 <= bar.width) { ctx.textAlign = "center"; ctx.textBaseline = "bottom"; ctx.fillText(t, bar.x, bar.y - 2); }
            else { ctx.save(); ctx.translate(bar.x, bar.y - 3); ctx.rotate(-Math.PI / 2); ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillText(t, 0, 0); ctx.restore(); }
          });
        });
        // Forecast: linha no corte (último mês fechado)
        if (s.linhaCorte) {
          const x = ch.scales.x, xm = (x.getPixelForValue(corte - 1) + x.getPixelForValue(corte)) / 2;
          ctx.strokeStyle = "#475569"; ctx.setLineDash([4, 3]); ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(xm, ch.chartArea.top - 4); ctx.lineTo(xm, ch.chartArea.bottom); ctx.stroke(); ctx.setLineDash([]);
          ctx.fillStyle = "#475569"; ctx.font = (grande ? 11 : 10) + "px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "top";
          ctx.fillText("◂ realizado   |   previsto ▸", xm, Math.max(0, ch.chartArea.top - 22));
        }
        ctx.restore();
      }
    };
    const maxV = Math.max(1, ...s.ds.flatMap((x) => x.data.filter((v) => v != null).map((v) => Math.abs(v))));
    return new window.Chart(cv, {
      type: "bar",
      plugins: [rotulos],
      data: {
        labels: M,
        datasets: s.ds.map((x) => ({
          label: x.label, data: x.data,
          backgroundColor: x.data.map((_, i) => claro(x.cor(i), i)),
          borderColor: "#1b8253", borderWidth: x.borda ? x.data.map((_, i) => x.borda(i)) : 0, borderDash: [3, 2],
          borderRadius: 4, categoryPercentage: s.ds.length > 2 ? 0.84 : 0.78, barPercentage: 0.94
        }))
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, layout: { padding: { top: s.linhaCorte ? 24 : 14 } },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: {
            title: (it) => this.MESES[it[0].dataIndex].charAt(0) + this.MESES[it[0].dataIndex].slice(1).toLowerCase() + "/" + String(this.ano).slice(2),
            label: (c) => { const sd = s.ds[c.datasetIndex]; return (sd.fc ? (c.dataIndex < corte ? "Realizado" : "Forecast " + this.rotForecast()) : sd.label) + ": " + fmt(c.raw); },
            afterBody: (it) => {
              const i = it[0].dataIndex, n = s.ds.find((x) => x.forte), o = s.ds.find((x) => /^Orçado/.test(x.label));
              const vn = n && n.data[i], vo = o && o.data[i];
              if (vn == null || vo == null) return "";
              const v = vn - vo;
              return v ? `Diferença: ${v > 0 ? "▲" : "▼"} ${fmt(v)}${(despesa ? v > 0 : v < 0) ? " (acima do orçado)" : ""}` : "";
            }
          } }
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: "#64748b", autoSkip: false, font: { size: 11 } } },
          y: { display: false, beginAtZero: true, suggestedMax: maxV * (s.ds.length > 2 ? 1.22 : 1.14), grid: { color: "#eef2f6" }, border: { display: false } }
        }
      }
    });
  },

  htmlTabela(a) {
    const d = this.dados;
    const S = this.series;
    const refT = this.rotRef(d);
    const blocos = [];
    // tela por área (remodelagem, 12/12/2026): Real (Orçado) ou Real+FCST (Forecast) × Orç e, com o botão, Real do ano anterior
    const yy2 = String(this.ano).slice(2), yyA = String(Number(this.ano) - 1).slice(2);
    const comA = !!cfg.grupoPermitido && this.comAnt && !!d.antL;
    const tnA = this.modoOrc() ? "Real " + yy2 : "Real+FCST " + yy2;
    if (S.n || S.ref) blocos.push(cfg.grupoPermitido ? { n: "n", r: "ref", a: "ant", tn: tnA, tr: "Orç " + yy2, tv: "Var", ta: "Real " + yyA } : { n: "n", r: "ref", tn: this.rotN(d), tr: refT, tv: "VAR" });
    if (S.n_mldu || S.ref_mldu) blocos.push(cfg.grupoPermitido ? { n: "n_mldu", r: "ref_mldu", a: "ant_mldu", tn: "MLDU " + tnA, tr: "MLDU Orç " + yy2, tv: "Var MLDU", ta: "MLDU Real " + yyA } : { n: "n_mldu", r: "ref_mldu", tn: "MLDU " + this.rotN(d), tr: "MLDU " + refT, tv: "VAR MLDU" });
    const colsMes = blocos.reduce((s, b) => s + (S[b.n] ? 1 : 0) + (S[b.r] ? 1 : 0) + 1 + (comA ? 1 : 0), 0);
    const c = this.corteTela(), ms = this.mesesSel();
    const per = ms
      ? (this.colunas === "acumulado"
        ? [{ t: `YTD (${this.rotMeses(ms.filter((m) => m <= c))})`, k: "ytd" }, { t: `YTG (${this.rotMeses(ms.filter((m) => m > c))})`, k: "ytg" }, { t: `PERÍODO (${this.rotMeses(ms, "nenhum mês")})`, k: "fy" }]
        : this.MESES.map((m, i) => ({ t: m, i })).filter((p) => ms.indexOf(p.i + 1) >= 0).concat([{ t: "PERÍODO", k: "fy" }]))
      : this.colunas === "acumulado"
      ? [{ t: c ? `YTD (jan–${this.MESES[c - 1].toLowerCase()})` : "YTD", k: "ytd" }, { t: c < 12 ? `YTG (${this.MESES[c].toLowerCase()}–dez)` : "YTG", k: "ytg" }, { t: "FY", k: "fy" }]
      : this.MESES.map((m, i) => ({ t: m, i })).concat([{ t: "FY", k: "fy" }]);
    const areaCab = !!cfg.grupoPermitido;
    // tela por área (10/12/2026): "Real 26 / Orç 27 / Var" e meses "Jan", como na imagem aprovada
    const curto = (t) => !areaCab ? t : String(t).replace(/\b(\d{2})(\d{2})\b/g, "$2").toLowerCase().replace(/(^|\s)(\S)/g, (m, a, c) => a + c.toUpperCase()).replace(/Mldu/g, "MLDU").replace(/\bFc\b/g, "FCST");
    // Detalhamento (14/12/2026, pedido do Marcelo): no período da tela, "Orç fech." (orçado dos meses fechados, a base da
    // variação, quando difere do orçado do período) e "Peso" (parte da variação total); meses abertos do Orçado em cinza
    const mldT = this.visao === "consolidada";
    const extraP = (p) => !!(areaCab && p.k && (this.colunas === "acumulado" ? p.k === this.perK() : true));
    const totP = {};
    per.forEach((p) => { if (extraP(p)) totP[p.k] = this.valPer(a.total, p.k, mldT); });
    const comFech = (p) => extraP(p) && this.modoOrc() && !this.orcXant() && totP[p.k].n != null && totP[p.k].ref !== totP[p.k].rb;
    const comPeso = (p) => extraP(p) && totP[p.k].v != null && !!totP[p.k].v;
    const nExtra = (p) => (comFech(p) ? 1 : 0) + (comPeso(p) ? 1 : 0);
    const aberto = (p) => !!(areaCab && p.i != null && this.modoOrc() && !this.orcXant() && p.i >= this.corteTela());
    const naoFech = (p) => !!(areaCab && p.i != null && this.modoOrc() && p.i >= (Number(d.corte) || 0) && p.i < this.corteTela());
    const rotAb = (p) => p.i === this.mesAndamento() ? "em andamento" : "só orçado";
    const cab1 = per.map((p) => `<th class="oan-mes${aberto(p) ? " oan-ab" : naoFech(p) ? " oan-nf" : ""}" colspan="${colsMes + nExtra(p)}"${aberto(p) ? ` title="${p.i === this.mesAndamento() ? "Mês em andamento: só o orçado (o pago parcial não entra na variação)" : "Mês ainda não aconteceu: só o orçado"}"` : naoFech(p) ? ' title="Mês já pago e ainda não fechado em Configurações › Fechamento de meses: realizado pelo pago no Sienge (pode mudar)"' : ""}>${areaCab && p.i != null ? p.t.charAt(0) + p.t.slice(1).toLowerCase() : p.t}${aberto(p) ? ` <small style="font-weight:400;opacity:.8">· ${rotAb(p)}</small>` : naoFech(p) ? ' <small style="font-weight:400;opacity:.8">· não fechado</small>' : ""}</th>`).join("");
    const lab = (t) => (areaCab ? t : curto(t));
    // Análise livre (16/12/2026): clicar no título da coluna ordena as linhas (1º maior → menor, 2º o contrário, 3º volta)
    const ordOk = !!(cfg.grupoPermitido && this.ordenarTab), stO = ordOk ? (this.ordTab || {}).livre : null;
    const thO = (key, txt, cls, extra) => {
      if (!ordOk) return `<th class="${cls}"${extra || ""}>${txt}</th>`;
      const on = !!(stO && stO.col === key);
      return `<th class="${cls} oan-ord${on ? " on" : ""}"${extra || ""} style="cursor:pointer" title="Clique para ordenar" onclick="event.stopPropagation();${NOME}.ordenarTab('livre', ${key === 0 ? 0 : `'${key}'`})">${txt}${on ? `<span style="font-size:10px;margin-left:3px">${stO.dir < 0 ? "▼" : "▲"}</span>` : ""}</th>`;
    };
    const subP = (pi) => blocos.map((b, bi) => `${S[b.n] ? thO(`${pi}|${bi}|n`, lab(b.tn), "is-right") : ""}${S[b.r] ? thO(`${pi}|${bi}|ref`, lab(b.tr), "is-right") : ""}${thO(`${pi}|${bi}|v`, lab(b.tv), "is-right")}${comA ? thO(`${pi}|${bi}|ant`, lab(b.ta), "is-right oan-ant", ` title="Realizado de ${Number(this.ano) - 1}, só o valor"`) : ""}`).join("");
    const cab2 = per.map((p, pi) => { const sub = subP(pi); return (aberto(p) ? sub.replace(/<th class="is-right/g, '<th class="is-right oan-ab') : naoFech(p) ? sub.replace(/<th class="is-right/g, '<th class="is-right oan-nf') : sub)
      + (comFech(p) ? `<th class="is-right oan-ext" title="${this.esc(`Orçado dos meses fechados (${this.rotMeses(this.mesesFechadosTela())}), a base da variação`)}">Orç fech.</th>` : "")
      + (comPeso(p) ? `<th class="is-right oan-ext" title="Quanto a linha pesa na variação total (só no mesmo sentido)">Peso</th>` : ""); }).join("");
    const area = !!cfg.grupoPermitido, C = this.C();
    // tela por área (10/12/2026): zero vira "–", R$ mil opcional, VAR com seta e a cor do semáforo, meses alternados
    const fm = (c) => this.fmU(c); // unidade da tela (Mil | Milhões)
    const val = (x, p, k) => (p.k ? x.per[p.k][k] : x[k][p.i]) || 0;
    // linha zerada: sem valor em nenhuma coluna mostrada (visto, orçado e, com o botão, o ano anterior)
    // (15/12/2026) zerada = tudo aparece como "–" na tela (menos de R$ 500 em cada coluna), não só valor exatamente zero
    const zero = (x) => per.every((p) => blocos.every((b) => Math.abs(C.reais(val(x, p, b.n))) < 500 && Math.abs(C.reais(val(x, p, b.r))) < 500 && (!comA || Math.abs(C.reais(val(x, p, b.a))) < 500)));
    const celulasArea = (x) => {
      let h = "";
      per.forEach((p, pi) => {
        const alt = (pi % 2 ? " oan-alt" : "") + (aberto(p) ? " oan-ab" : naoFech(p) ? " oan-nf" : "");
        blocos.forEach((b, bi) => {
          const mld = b.n === "n_mldu";
          // regra do modo (Orçado: realizado e variação só nos meses fechados; FY = orçado do ano × tudo o que já foi pago)
          const y = p.k ? this.valPer(x, p.k, mld) : this.valMes(x, p.i, mld);
          let ini = bi === 0 ? " oan-ini" : "";
          const td = (v, ext) => { const c = ini; ini = ""; const t = v == null ? null : fm(v); return t == null ? `<td class="is-right oan-z${c}${alt}${ext || ""}">–</td>` : `<td class="is-right${c}${alt}${ext || ""}${C.reais(v) < -0.5 ? " oan-neg" : ""}">${t}</td>`; };
          if (S[b.n]) h += td(y.n);
          if (S[b.r]) h += td(y.ref);
          const t = y.v == null ? null : fm(y.v);
          if (t == null) h += `<td class="is-right oan-z${ini}${alt}">–</td>`;
          else { const sm = C.semaforo(y.c != null ? y.c : y.n, y.rb, d.tipo); h += `<td class="is-right oan-var oan-c-${sm.cor}${ini}${alt}" title="${this.esc(sm.titulo)}">${y.v > 0 ? "▲" : "▼"} ${t.replace(/^-/, "")}</td>`; }
          ini = "";
          if (comA) h += td(y.ant, " oan-ant");
          if (bi === 0 && comFech(p)) h += td(y.n == null ? null : y.rb, " oan-ext");
          if (bi === 0 && comPeso(p)) {
            const tv = totP[p.k].v, w = y.v != null && Math.sign(y.v) === Math.sign(tv) ? y.v / tv : null;
            h += w == null ? `<td class="is-right oan-z oan-ext${alt}">–</td>` : `<td class="is-right oan-ext${alt}">${Math.round(w * 100)}%</td>`;
          }
        });
      });
      return h;
    };
    const celulas = (x) => {
      if (area) return celulasArea(x);
      let h = "";
      for (const p of per) {
        blocos.forEach((b, bi) => {
          const n = p.k ? x.per[p.k][b.n] : x[b.n][p.i], r = p.k ? x.per[p.k][b.r] : x[b.r][p.i];
          const ini = bi === 0 ? " oan-ini" : "";
          let first = true;
          const td = (v) => { const c = first ? ini : ""; first = false; return `<td class="is-right${c}${v < -0.5 ? " oan-neg" : ""}">${this.R$(v)}</td>`; };
          if (S[b.n]) h += td(n);
          if (S[b.r]) h += td(r);
          h += `<td class="is-right${first ? ini : ""}">${this.farol(n, r)}${this.R$(n - r)}</td>`;
        });
      }
      return h;
    };
    // ctx (tela por área): busca (q, casa, vis), linhas zeradas escondidas (conta) e "dentro" de um achado da busca
    // etiquetas e filtros do período da tela (14/12/2026): 3m = acima do orçado nos 3 últimos meses fechados; novo = sem orçado
    const kNt = mldT ? "n_mldu" : "n", kRt = mldT ? "ref_mldu" : "ref", cT = this.corteTela(), LIMt = C.SEMAFORO_IMATERIAL || 500000;
    const com3mT = area && d.modo === "real_fc" && cT >= 3;
    const yT = (x) => this.valPer(x, this.perK(), mldT);
    const m3T = (x) => com3mT && [cT - 3, cT - 2, cT - 1].every((i) => ((x[kNt] || [])[i] || 0) - ((x[kRt] || [])[i] || 0) > 0);
    const novoT = (y) => y.v != null && y.v >= LIMt && Math.abs(C.reais(y.rb || 0)) < 500;
    const filtroOn = area && (this.soAcima || this.so3m || this.soNovo);
    const passa = (x) => { const y = yT(x); return (!this.soAcima || (y.v != null && y.v >= LIMt)) && (!this.so3m || (m3T(x) && y.v > 0)) && (!this.soNovo || novoT(y)); };
    const chaveO = (x) => {
      if (stO.col === 0) return String(nomeLinha(x) || "");
      const [pi, bi, f] = String(stO.col).split("|"), pp = per[+pi], b = blocos[+bi];
      if (!pp || !b) return null;
      const mld = b.n === "n_mldu", y = pp.k ? this.valPer(x, pp.k, mld) : this.valMes(x, pp.i, mld);
      return y[f];
    };
    const ordena = (l) => {
      if (area && stO) return l.slice().sort((p, q) => { const a1 = chaveO(p), b1 = chaveO(q); return stO.col === 0 ? stO.dir * a1.localeCompare(b1, "pt-BR") : stO.dir * ((a1 == null ? -Infinity : a1) - (b1 == null ? -Infinity : b1)) || 0; });
      return !(area && this.ordVar) ? l : l.slice().sort((p, q) => Math.abs(yT(q).v || 0) - Math.abs(yT(p).v || 0));
    };
    // plano financeiro com o nome, não só o número (15/12/2026)
    const nomesPlT = area ? new Map(this.planosDaTela().map((z) => [String(z.id), String(z.label || "").replace(/^\d+\s*-\s*/, "")])) : null;
    const nomeLinha = (x) => (nomesPlT && x.tipo === "plano" && String(x.nome) === String(x.codigo) ? nomesPlT.get(String(x.codigo)) || x.nome : x.nome);
    const linha = (x, nivel, soRaiz, ctx) => {
      ctx = ctx || {};
      if (area && this.escondeZero && zero(x)) { if (ctx.conta) ctx.conta.esc++; return ""; }
      if (ctx.visF && !ctx.visF.has(x.id)) return "";
      if (area && ctx.q && !ctx.dentro && !ctx.vis.has(x.id)) return "";
      const proprio = !!(area && ctx.q && !ctx.dentro && ctx.casa(x));
      const tem = !soRaiz && x.filhos && x.filhos.length;
      const ab = !!this.abertos[x.id] || !!(area && ctx.q && !ctx.dentro && !proprio && tem);
      const cls = nivel === 0 && x.tipo !== "total" ? "oan-empresa" : ({ empresa: "oan-empresa", grupo: "oan-grupo", centro: "oan-centro" }[x.tipo] || "");
      // plano (tela por área, com realizado): clicar abre os meses e os títulos do Sienge (10/12/2026)
      const clicPlano = !tem && x.tipo === "plano" && cfg.grupoPermitido && /^E\|/.test(String(x.id || ""));
      const acao = tem ? `onclick="${NOME}.alternar('${this.esc(x.id)}')"` : clicPlano ? `onclick="${NOME}.abrirPlano(${this.esc(JSON.stringify(String(x.id)))}, ${this.esc(JSON.stringify(String(x.nome || "")))})" title="${d.modo === "real_fc" ? "Ver os títulos pagos" : "Ver os meses"}"` : "";
      // com atalho de filtro: a linha que só está aí porque tem filhos que passam fica apagada
      const fora = !!(ctx.visF && !passa(x));
      let out = `<tr class="${cls}${clicPlano ? " oan-plano-clic" : ""}${fora ? " oan-fora" : ""}" ${acao}${fora ? ' title="Esta linha não passa no filtro: aparece porque tem linhas dentro dela que passam"' : ""}><td style="position:sticky;left:0;background:inherit;z-index:1;padding-left:${8 + nivel * 16}px">${tem ? (ab ? "▾ " : "▸ ") : ""}${area && x.tipo === "plano" ? "" : `<span class="oan-cod">${this.esc(x.codigo)}</span>`}${this.esc(nomeLinha(x))}${area && x.tipo !== "total" ? (() => { const y = yT(x); return (m3T(x) && y.v > 0 ? `<span class="oan-res-3m" title="Acima do orçado nos 3 últimos meses fechados">3m</span>` : "") + (novoT(y) ? `<span class="oan-res-3m" style="background:#e0f2fe;color:#075985" title="Sem orçado no período">novo</span>` : ""); })() : ""}${clicPlano ? `<span class="oan-lupa" aria-hidden="true">↗</span>` : ""}</td>${celulas(x)}</tr>`;
      // com filtro: se a linha passa sozinha e nenhum filho passa, mostra todos os filhos dela
      const visF = ctx.visF && tem && !x.filhos.some((y) => ctx.visF.has(y.id)) ? null : ctx.visF;
      if (tem && ab) ordena(x.filhos).forEach((y) => { out += linha(y, nivel + 1, soRaiz, Object.assign({}, ctx, { dentro: ctx.dentro || proprio, conta: null, visF })); });
      return out;
    };
    const btnS = (k, t) => `<button type="button" class="btn ${S[k] ? "btn-primary" : "btn-secondary"}" style="height:28px;padding:0 10px;font-size:0.7rem" onclick="${NOME}.alternarSerie('${k}')">${t}</button>`;
    const exib = `<div class="oan-nav" style="display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:6px 0 10px;padding:8px 12px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc"><b style="font-size:0.78rem;color:#105436;margin-right:6px">EXIBIÇÃO</b><span style="font-size:0.7rem;color:#64748b">vale para as duas tabelas</span>
        <span style="margin-left:auto"></span><span style="font-size:0.7rem;color:#64748b">COLUNAS</span><button type="button" class="btn ${this.colunas === "mensal" ? "btn-primary" : "btn-secondary"}" style="height:28px;padding:0 10px;font-size:0.7rem" onclick="${NOME}.set('colunas', 'mensal')">Mês a mês</button><button type="button" class="btn ${this.colunas === "acumulado" ? "btn-primary" : "btn-secondary"}" style="height:28px;padding:0 10px;font-size:0.7rem" onclick="${NOME}.set('colunas', 'acumulado')">YTD · YTG · FY</button>
        ${cfg.grupoPermitido ? "" : `<span style="margin-left:10px;font-size:0.7rem;color:#64748b">SÉRIES</span>${btnS("n", this.ano + " cheio")}${btnS("ref", refT + " cheio")}${btnS("n_mldu", this.ano + " MLDU")}${btnS("ref_mldu", refT + " MLDU")}`}</div>`;
    const tit = (titulo, sub, qual) => `<div class="oan-nav" style="display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:14px 0 6px"><b>${titulo}</b><span style="font-size:0.7rem;color:#64748b">${sub}</span>
        <span style="margin-left:auto"></span>${qual ? `<button type="button" class="btn btn-secondary" style="height:28px;font-size:0.7rem" onclick="${NOME}.expandir(true, '${qual}')">Expandir</button><button type="button" class="btn btn-secondary" style="height:28px;font-size:0.7rem" onclick="${NOME}.expandir(false, '${qual}')">Recolher</button>` : ""}</div>`;
    const tabela = (itens, cab, soRaiz, total) => `<div class="cc-scroll" style="max-height:68vh"><table class="cc-table oan-tab or-larga">
        <thead><tr><th rowspan="2" style="position:sticky;left:0;z-index:3;min-width:300px">${cab}</th>${cab1}</tr><tr>${cab2}</tr></thead>
        <tbody>${itens.map((e) => linha(e, 0, soRaiz)).join("") || `<tr><td colspan="99" style="text-align:center;padding:30px">Sem ${d.tipo === "RECEITAS" ? "receitas" : "despesas"} para os filtros.</td></tr>`}
          <tr class="oan-total"><td style="position:sticky;left:0;background:#105436">TOTAL</td>${celulas(total || a.total)}</tr></tbody></table></div>`;
    if (area) {
      const dd = this.dados, ms2 = this.mesesSel();
      const info = `Referência: ${dd.refDesc || "—"} · forecast ${dd.versao || "—"} · ${dd.real.movimentos} movimentos do caixa`;
      const chave = (k, t) => `<label class="moura-switch"><input type="checkbox" ${this[k] ? "checked" : ""} onchange="${NOME}.setOpcao('${k}', this.checked)"><span class="moura-switch-track" aria-hidden="true"></span><span class="moura-switch-text">${t}</span></label>`;
      const barra = `<div class="oan-barra"><span class="oan-seg"><button type="button" class="${this.colunas === "mensal" ? "on" : ""}" onclick="${NOME}.set('colunas', 'mensal')">Mês a mês</button><button type="button" class="${this.colunas === "acumulado" ? "on" : ""}" onclick="${NOME}.set('colunas', 'acumulado')">YTD · YTG · ${ms2 ? "Período" : "FY"}</button></span>
        ${chave("escondeZero", "Esconder linhas zeradas")}
        <span class="oan-atalhos" title="Valem para o período da tela (${this.esc(this.rotPerTela())}) e para as três tabelas">${chave("soAcima", "Só acima do orçado")}${chave("soNovo", "Só sem orçado")}</span>
        <span class="oan-leg">Cores da variação: <span class="oan-c-verde">favorável</span>·<span class="oan-c-amarelo">atenção (até 10%)</span>·<span class="oan-c-vermelho">acima do limite</span>·<span class="oan-c-azul">novo</span>·<span class="oan-c-cinza">imaterial (menos de R$ 5 mil)</span><span class="oan-info" title="${this.esc(info)}">i</span></span></div>`;
      const nomes = { empresa: ["empresa", "empresas"], produto: ["produto", "produtos"], centro: ["centro", "centros"] };
      const secao = (titulo, sub, qual, itens, cab, soRaiz, total) => {
        const rec = !!this.recolhidas[qual];
        const q = soRaiz ? "" : String(this.busca[qual] || "").trim().toLowerCase();
        const ctx = { conta: { esc: 0 } };
        if (q) {
          ctx.q = q;
          ctx.casa = (x) => (String(x.codigo || "") + " " + String(x.nome || "")).toLowerCase().indexOf(q) >= 0;
          ctx.vis = new Set();
          const anda = (x) => { let ok = ctx.casa(x); (x.filhos || []).forEach((y) => { if (anda(y)) ok = true; }); if (ok) ctx.vis.add(x.id); return ok; };
          itens.forEach(anda);
        }
        if (filtroOn) {
          ctx.visF = new Set();
          const andaF = (x) => { let ok = passa(x); if (!soRaiz) (x.filhos || []).forEach((y) => { if (andaF(y)) ok = true; }); if (ok) ctx.visF.add(x.id); return ok; };
          itens.forEach(andaF);
        }
        const corpo = rec ? "" : ordena(itens).map((e) => linha(e, 0, soRaiz, ctx)).join("");
        const nm = nomes[qual];
        const cont = `${itens.length} ${itens.length === 1 ? nm[0] : nm[1]}${ctx.conta.esc ? ` · ${ctx.conta.esc} sem valor escondido${ctx.conta.esc > 1 ? "s" : ""}` : ""}`;
        const vazio = filtroOn && !q ? "Nenhuma linha passa nos atalhos escolhidos." : q ? `Nada encontrado para "${this.esc(this.busca[qual])}".` : itens.length ? "Todas as linhas estão zeradas nos meses mostrados." : `Sem ${d.tipo === "RECEITAS" ? "receitas" : "despesas"} para os filtros.`;
        const topo = `<div class="oan-sec"><button type="button" class="oan-sec-t" onclick="${NOME}.recolherTabela('${qual}')" title="${rec ? "Mostrar" : "Esconder"} a tabela">${rec ? "▸" : "▾"} <b>${titulo}</b></button><span class="oan-sec-s">${cont} · ${sub}</span><span style="margin-left:auto"></span>
          ${!rec && !soRaiz ? `<input id="oan-busca-${qual}" class="oan-busca" type="search" placeholder="Buscar ${qual === "produto" ? "produto" : "centro"} ou plano" value="${this.esc(this.busca[qual] || "")}" oninput="${NOME}.buscar('${qual}', this.value)">
          <button type="button" class="btn btn-outline oan-mini" onclick="${NOME}.expandir(true, '${qual}')">⤢ Expandir</button><button type="button" class="btn btn-outline oan-mini" onclick="${NOME}.expandir(false, '${qual}')">⤡ Recolher</button>` : ""}</div>`;
        if (rec) return `<div class="oan-bloco" id="oan-sec-${qual}">${topo}</div>`;
        return `<div class="oan-bloco" id="oan-sec-${qual}">` + topo + `<div class="cc-scroll" style="max-height:68vh"><table class="cc-table oan-tab or-larga oan-area">
          <thead><tr>${thO(0, `${cab} <small style="font-weight:400;opacity:.85">· ${this.uTxt()}</small>`, "", ' rowspan="2" style="position:sticky;left:0;z-index:3;min-width:300px"')}${cab1}</tr><tr>${cab2}</tr></thead>
          <tbody>${corpo || `<tr><td colspan="99" style="text-align:center;padding:30px;white-space:normal">${vazio}</td></tr>`}
            <tr class="oan-total"><td style="position:sticky;left:0;background:#105436">TOTAL</td>${celulas(total || a.total)}</tr></tbody></table></div></div>`;
      };
      return barra + secao("Por empresa", "total de cada empresa", "empresa", a.empresas, "EMPRESA", true)
        + secao("Por produto", "centros de custo do tipo Loteamento ou Incorporação · produto › grupo › plano", "produto", a.produtos || [], "PRODUTO / GRUPO", false, a.total_produtos)
        + secao("Por centro de custo", "demais centros (Corporativo, Sócios, Frota, Diretoria…) · centro › grupo › plano", "centro", a.centros || [], "CENTRO DE CUSTO / GRUPO", false, a.total_centros)
        + this.htmlConferencia(a);
    }
    // Por empresa: só o total de cada empresa (o detalhe por grupo e plano fica na tabela Por empreendimento)
    return exib + tit("Por empresa", "total de cada empresa", "") + tabela(a.empresas, "EMPRESA", true)
      + tit("Por produto", "centros de custo do tipo Loteamento ou Incorporação no cadastro de Centros de Custo · PRODUTO › GRUPO › PLANO", "produto")
      + tabela(a.produtos || [], "PRODUTO / GRUPO", false, a.total_produtos)
      + tit("Por centro de custo", "demais centros de custo (Corporativo, Sócios, Frota, Diretoria…) · CENTRO › GRUPO › PLANO", "centro")
      + tabela(a.centros || [], "CENTRO DE CUSTO / GRUPO", false, a.total_centros)
      + this.htmlConferencia(a);
  },

  /** Abas da tela por área (11/12/2026, pedido do Marcelo): Resumo (painel executivo, abre primeiro) e Detalhamento
   * (as tabelas de sempre). À direita, até quando vai o realizado e a hora do último cálculo. */
  htmlAbasArea() {
    const d = this.dados;
    const b = (k, t) => `<button type="button" class="${this.aba === k ? "on" : ""}" onclick="${NOME}.setAba('${k}')">${t}</button>`;
    let info = "";
    if (d && !this.carregando) {
      const c = this.corteTela(), cOf = Number(d.corte) || 0, aa = String(this.ano).slice(2);
      const fonte = d.modo && d.modo !== "real_fc" ? this.rotN(d) : c ? `Realizado até ${this.MESES[c - 1].toLowerCase()}/${aa}${c > cOf ? ` (pago no Sienge) · fechado até ${cOf ? this.MESES[cOf - 1].toLowerCase() + "/" + aa : "nenhum mês"}` : ""}` : "Sem mês fechado no ano";
      const h = this.calcEm ? this.calcEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";
      info = this.esc(fonte) + (h ? ` · atualizado às ${h}` : "");
    }
    return `<div class="oan-abas">${b("resumo", "Resumo")}${b("detalhe", "Detalhamento")}<span class="oan-abas-i">${info}</span></div>`;
  },
  setAba(k, ancora) {
    this.aba = k === "detalhe" ? "detalhe" : "resumo";
    this.guardarPrefs();
    this.render();
    const el = ancora ? document.getElementById(ancora) : null;
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    else window.scrollTo(0, 0);
  },
  setResPer(p) { this.resPer = ["ytd", "ytg", "fy"].indexOf(p) >= 0 ? p : "ytd"; this.guardarPrefs(); this.render(); },
  /** Do Resumo para o Detalhamento: abre a tabela (empresa, produto ou centro) e, com termo, já filtra pela busca dela.
   * Plano financeiro não tem tabela própria: a busca vai nas tabelas Por produto e Por centro de custo. */
  irDetalhe(qual, termo) {
    const sec = qual === "plano" ? "produto" : qual;
    if (termo != null && qual !== "empresa") {
      const b = Object.assign({}, this.busca);
      if (qual === "plano") { b.produto = termo; b.centro = termo; } else b[qual] = termo;
      this.busca = b;
    }
    this.recolhidas = Object.assign({}, this.recolhidas, { [sec]: false });
    this.setAba("detalhe", "oan-sec-" + sec);
  },

  /** Aba Resumo (11/12/2026, imagem aprovada pelo Marcelo): 4 tabelas com os maiores desvios do período escolhido
   * (YTD, YTG ou FY) por empresa, produto, centro de custo e plano financeiro. Só entra diferença a partir de R$ 5 mil
   * (o "imaterial" do semáforo); os maiores acima e abaixo da referência (quantos: RES_QTD). "3m" = acima da referência nos 3 últimos meses
   * fechados seguidos. Os números são os mesmos do Detalhamento (mesmo montar(), mesma Visão e mesmos filtros). */
  /** Desvios do Resumo: os maiores itens acima e abaixo (RES_QTD) da referência em cada dimensão, no período e na Visão escolhidos.
   * A tabela do Resumo e a janela de análise rápida usam esta mesma conta (são sempre os mesmos itens). */
  /** Quantos itens acima e abaixo cada tabela do Resumo mostra (11/12/2026, pedido do Marcelo): o bloco "Maiores desvios"
   * inteiro cabe em 768 px de altura (notebook) quando o usuário rola até ele; a tabela mais alta (plano, 10 + 10) dá ~650 px. */
  RES_QTD: { empresa: 3, produto: 7, centro: 7, plano: 10 },
  desviosResumo(a) {
    const d = this.dados, C = this.C();
    const mld = this.visao === "consolidada";
    const kN = mld ? "n_mldu" : "n", kR = mld ? "ref_mldu" : "ref";
    const ms = this.mesesSel(), c = this.corteTela();
    // remodelagem (12/12/2026): o período é o da tela toda (YTD/YTG/FY ou os meses escolhidos)
    const per = cfg.grupoPermitido ? this.perK() : (["ytd", "ytg", "fy"].indexOf(this.resPer) >= 0 ? this.resPer : "ytd");
    const rotP = { ytd: "YTD", ytg: "YTG", fy: ms ? "Período" : "FY" };
    const refNome = this.orcXant() ? this.rotAnt(false) : d.base === "realizado_ant" ? "ano anterior" : d.base === "forecast" ? "forecast" : "orçado";
    const LIM = C.SEMAFORO_IMATERIAL || 500000;
    const yy = (x) => String(x).slice(2);
    const colN = cfg.grupoPermitido ? (this.modoOrc() ? "Real " + yy(this.ano) : "Real+FCST") : d.modo === "forecast" ? "FCST " + yy(this.ano) : d.modo === "orcamento" ? "Orç " + yy(this.ano) : "Real+FCST";
    const colR = (d.base === "realizado_ant" ? "Real " : d.base === "forecast" ? "FCST " : "Orç ") + yy(d.anoRef);
    const colA = this.rotAnt(true), comA = !!cfg.grupoPermitido && this.comAnt && !!d.antL;
    const com3m = d.modo === "real_fc" && c >= 3;
    const mesesTxt = com3m ? [c - 3, c - 2, c - 1].map((i) => this.MESES[i].toLowerCase()).join(", ") : "";
    // plano financeiro: soma das folhas "plano" das tabelas Por produto e Por centro de custo, pelo código
    // (a folha sem nome traz o código no lugar: o nome vem da lista de planos da tela, a mesma do filtro)
    const planos = new Map();
    let nomesPl = null;
    const nomePl = (k, n) => {
      if (n && String(n) !== k) return n;
      if (!nomesPl) nomesPl = new Map(this.planosDaTela().map((p) => [p.id, String(p.label || "").replace(/^\d+\s*-\s*/, "")]));
      return nomesPl.get(k) || n || k;
    };
    const juntaPlano = (x) => {
      if (x.tipo !== "plano") return (x.filhos || []).forEach(juntaPlano);
      const k = String(x.codigo);
      const SS = ["n", "ref", "n_mldu", "ref_mldu", "ant", "ant_mldu", "pago", "pago_mldu"]; // pago: FY do Orçado (14/12/2026)
      if (!planos.has(k)) planos.set(k, Object.assign({ tipo: "plano_total", codigo: k, nome: nomePl(k, x.nome), folhas: [], per: { ytd: {}, ytg: {}, fy: {} } }, ...SS.map((q) => ({ [q]: new Array(12).fill(0) }))));
      const p = planos.get(k);
      p.folhas.push(x); // folha "E|centro|grupo|plano": a janela rápida desce por ela até os títulos
      ["ytd", "ytg", "fy"].forEach((q) => SS.forEach((s) => { p.per[q][s] = (p.per[q][s] || 0) + (x.per[q][s] || 0); }));
      SS.forEach((s) => (x[s] || []).forEach((v, i) => { p[s][i] += v || 0; }));
    };
    (a.produtos || []).concat(a.centros || []).forEach(juntaPlano);
    // Grupo do DFC (16/12/2026): soma o primeiro nível de grupo de cada centro e produto; a janela desce grupo → planos → centros
    const grupos = new Map();
    const juntaGrupo = (x) => {
      if (x.tipo === "plano") return;
      if (x.tipo !== "grupo") return (x.filhos || []).forEach(juntaGrupo);
      const k = String(x.nome), SS = ["n", "ref", "n_mldu", "ref_mldu", "ant", "ant_mldu", "pago", "pago_mldu"];
      if (!grupos.has(k)) grupos.set(k, Object.assign({ tipo: "grupo_total", codigo: "", nome: k, folhas: [], per: { ytd: {}, ytg: {}, fy: {} } }, ...SS.map((q) => ({ [q]: new Array(12).fill(0) }))));
      const g = grupos.get(k);
      g.folhas.push(x);
      ["ytd", "ytg", "fy"].forEach((q) => SS.forEach((s) => { g.per[q][s] = (g.per[q][s] || 0) + ((x.per && x.per[q] || {})[s] || 0); }));
      SS.forEach((s) => (x[s] || []).forEach((v, i) => { g[s][i] += v || 0; }));
    };
    (a.produtos || []).concat(a.centros || []).forEach(juntaGrupo);
    const conv = (x) => {
      const m3 = com3m && [c - 3, c - 2, c - 1].every((i) => (x[kN][i] || 0) - (x[kR][i] || 0) > 0);
      const nome = x.tipo === "plano" ? nomePl(String(x.codigo), x.nome) : x.nome;
      if (cfg.grupoPermitido) {
        // regra do modo: no Orçado, sem realizado (YTG ou mês aberto) não há variação (v = null) e o item não entra nos desvios
        const y = this.valPer(x, per, mld);
        return { nome, codigo: x.codigo, n: y.n, ref: y.ref, rb: y.rb, v: y.v, c: y.c, ant: y.ant, m3, no: x };
      }
      const n = x.per[per][kN] || 0, ref = x.per[per][kR] || 0;
      return { nome, codigo: x.codigo, n, ref, rb: ref, v: n - ref, m3, no: x };
    };
    // centro → planos (14/12/2026): os 2 planos que mais pesam no centro, no mesmo sentido da variação dele
    const planosDo = (cx) => {
      const g = new Map();
      const anda = (x) => { if (x.tipo !== "plano") return (x.filhos || []).forEach(anda); const y = conv(x); if (y.v == null) return; const k = String(x.codigo); const o = g.get(k) || { nome: y.nome, codigo: k, v: 0 }; o.v += y.v; g.set(k, o); };
      (cx.no.filhos || []).forEach(anda);
      return [...g.values()].filter((p) => Math.sign(p.v) === Math.sign(cx.v) && Math.abs(p.v) >= LIM).sort((p, q) => Math.abs(q.v) - Math.abs(p.v)).slice(0, 2);
    };
    // itens (21/12/2026): todos os itens com algum valor, mesmo sem variação (ano sem mês realizado no Orçado). A janela
    // rápida acha o item por aqui; todos/acima/abaixo (maiores desvios, Pede atenção) continuam exigindo variação.
    const temValor = (x) => [x.n, x.ref, x.rb, x.ant].some((v) => this.fmMil(v || 0) !== "–");
    const dim = (titulo, qual, itens) => {
      const N = this.RES_QTD[qual] || 3;
      const lista = itens.map(conv);
      const r = { titulo, qual, todos: lista.filter((x) => x.v != null), itens: lista.filter((x) => x.v != null || temValor(x)), acima: lista.filter((x) => x.v != null && x.v >= LIM).sort((p, q) => q.v - p.v).slice(0, N), abaixo: lista.filter((x) => x.v != null && x.v <= -LIM).sort((p, q) => p.v - q.v).slice(0, N) };
      if (qual === "centro") r.acima.concat(r.abaixo).forEach((x) => { x.pl = planosDo(x); });
      return r;
    };
    const t = a.total.per[per], tv = cfg.grupoPermitido ? this.valPer(a.total, per, mld).v : (t[kN] || 0) - (t[kR] || 0);
    return { a, per, rotP, refNome, colN, colR, colA, comA, com3m, mesesTxt, mld, conv, totalV: tv, semVar: tv == null, LIM,
      tot: cfg.grupoPermitido ? this.valPer(a.total, per, mld) : { n: t[kN] || 0, ref: t[kR] || 0, rb: t[kR] || 0, v: tv },
      dims: { empresa: dim("Empresas", "empresa", a.empresas || []), produto: dim("Produtos", "produto", a.produtos || []), centro: dim("Centros de custo", "centro", a.centros || []), plano: dim("Plano financeiro", "plano", [...planos.values()]), grupo: dim("Grupo do DFC", "grupo", [...grupos.values()]) } };
  },
  /** R$ mil sem sinal, "–" abaixo de R$ 500 (tabelas do Resumo e janela rápida). */
  fmMil(v) {
    if (v == null) return "–";
    if (cfg.grupoPermitido) { const t = this.fmU(v); return t == null ? "–" : t.replace(/^-/, ""); } // unidade da tela (Mil | Milhões)
    const r = Math.abs(this.C().reais(v || 0)) / 1000; return r < 0.5 ? "–" : Math.round(r).toLocaleString("pt-BR");
  },
  pctVar(x) {
    if (x.v == null) return "–";
    const rb = x.rb != null ? x.rb : x.ref;
    // base quase zero (menos de R$ 500): "novo" em vez de % sem sentido, como +66.743% (14/12/2026, antes só no orçado × ano anterior)
    if (Math.abs(this.C().reais(rb || 0)) < 500) return x.v ? "novo" : "–";
    if (rb && !Math.round(Math.abs(x.v / rb) * 100)) return "0%"; // igual ao orçado: "0%", sem sinal (Fase 4, 14/12/2026)
    return rb ? `${x.v > 0 ? "+" : "−"}${Math.round(Math.abs(x.v / rb) * 100).toLocaleString("pt-BR")}%` : (x.v ? "novo" : "–");
  },
  /** Nome curto da empresa (só no Resumo; o nome completo fica na dica da linha, na janela rápida e no Detalhamento):
   * sem "SPE", "LTDA", "S/A", "EMPREENDIMENTO(S) IMOBILIÁRIO(S)", "INCORPORADORA E CONSTRUTORA", "& PARTICIPAÇÕES". */
  curtoEmpresa(n) {
    const c = String(n || "")
      .replace(/\s*&\s*PARTICIPA[CÇ][OÕ]ES\b/gi, "")
      .replace(/\b(EMPREENDIMENTOS?|EMPREENDEDORA)\s+IMOBILI[AÁ]RI[OA]S?\b/gi, "")
      .replace(/\bINCORPORADORA\s+E\s+CONSTRUTORA\b/gi, "")
      .replace(/(^|\s)(SPE|LTDA\.?|S\.?\/?A\.?|EIRELI)(?=\s|$)/gi, " ")
      .replace(/\s+(EMPREENDIMENTOS?|EMPREENDEDORA)\s*$/i, "")
      .replace(/[\s-]+$/, "").replace(/\s{2,}/g, " ").trim();
    return c || String(n || "");
  },

  /** Meses abertos (depois do último mês fechado) dentro do período da tela. */
  mesesAbertosTela() {
    const c = this.corteTela(), ms = this.mesesSel(), k = this.perK();
    if (k === "ytd" && !ms) return [];
    return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].filter((m) => (!ms || ms.indexOf(m) >= 0) && m > c);
  },
  /** R$ com a unidade da tela, sem sinal ("R$ 5.532 mil"). */
  rsTela(c) { const t = this.fmU(Math.abs(c || 0)); return t == null ? "–" : `R$ ${t.replace(/^-/, "")} ${this.uCurto()}`; },
  /** Valor com sinal para o texto ("−304", "+65"). */
  sinTela(c) { const t = this.fmMil(c); return t === "–" ? "0" : `${c < 0 ? "−" : "+"}${t}`; },
  /** Leitura do período (14/12/2026, pedido do Marcelo depois do teste do assistente): 3 a 4 frases montadas pela tela,
   * só com contas fixas sobre os mesmos números dos cartões e das tabelas (sem IA): resultado, onde está a diferença,
   * o que se repete (3m) ou não tinha orçado, e quanto do orçado ainda falta nos meses abertos. */
  leituraResumo(D) {
    if (!cfg.grupoPermitido || D.semVar || D.totalV == null) return "";
    const C = this.C(), d = this.dados, a = D.a, t = D.tot, mld = D.mld, per = D.per;
    const kN = mld ? "n_mldu" : "n", kR = mld ? "ref_mldu" : "ref";
    const rs = (c) => this.rsTela(c), sg = (c) => this.sinTela(c);
    const pc = (v, b) => b ? `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs((v / Math.abs(b)) * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%` : "novo";
    const lado = (v) => v < 0 ? "abaixo" : "acima";
    const cor = (v) => (d.tipo === "RECEITAS" ? v >= 0 : v <= 0) ? "oan-c-verde" : "oan-c-vermelho";
    const mf = this.mesesFechadosTela(), ab = this.mesesAbertosTela(), ant = Number(this.ano) - 1;
    const fr = [];
    if (this.orcXant()) fr.push(`Orçado ${rs(t.ref)} contra ${rs(t.ant)} realizados em ${ant}: <b class="${cor(t.v)}">${rs(t.v)} ${lado(t.v)} (${pc(t.v, t.rb)})</b>.`);
    else if (!this.modoOrc()) fr.push(`Forecast do período ${rs(t.n)} contra ${rs(t.ref)} orçados: <b class="${cor(t.v)}">${rs(t.v)} ${lado(t.v)} (${pc(t.v, t.rb)})</b>.`);
    else if (this.fyPago(per)) {
      fr.push(`Pago até hoje ${rs(t.n)} de ${rs(t.ref)} orçados no período (${t.ref ? Math.round((t.n / t.ref) * 100).toLocaleString("pt-BR") : "–"}%).`);
      const y = this.valPer(a.total, "ytd", mld);
      if (mf.length && y.v != null) fr.push(`Nos meses fechados (${this.esc(this.rotMeses(mf))}): realizado ${rs(y.n)} contra ${rs(y.rb)} orçados, <b class="${cor(y.v)}">${rs(y.v)} ${lado(y.v)} (${pc(y.v, y.rb)})</b>.`);
    } else {
      const nf = this.mesesNaoFechados().filter((m) => mf.indexOf(m) >= 0);
      fr.push(`Realizado ${mf.length ? "de " + this.esc(this.rotMeses(mf)) + " " : ""}${rs(t.n)} contra ${rs(t.rb)} orçados: <b class="${cor(t.v)}">${rs(t.v)} ${lado(t.v)} (${pc(t.v, t.rb)})</b>${nf.length ? ` (${this.esc(this.rotMeses(nf))} pelo pago no Sienge, ainda não fechados)` : ""}.`);
    }
    // onde está a diferença: os 2 planos que mais pesam no mesmo sentido da variação total
    const tv = D.totalV, L = D.dims.plano.todos.filter((x) => tv && Math.sign(x.v) === Math.sign(tv) && Math.abs(x.v) >= D.LIM).sort((p, q) => Math.abs(q.v) - Math.abs(p.v)).slice(0, 2);
    if (L.length) {
      const soma = L.reduce((s, x) => s + x.v, 0), parte = soma / tv;
      const nomes = L.map((x) => `${this.esc(x.nome)} (${sg(x.v)})`).join(" e ");
      const daVar = `da variação ${this.fyPago(per) ? "pago × orçado do período" : "do período"} (${sg(tv)})`;
      fr.push(parte <= 1.0001 ? `${nomes} ${L.length > 1 ? "explicam" : "explica"} ${Math.round(parte * 100)}% ${daVar}.` : `Os maiores ${daVar}: ${nomes}, juntos ${sg(soma)}; outros itens vão no sentido contrário.`);
    }
    // o que se repete e o que não tinha orçado
    const LIM = D.LIM, todos = D.dims.plano.todos;
    const n3 = D.com3m ? todos.filter((x) => x.m3 && x.v > 0).length : 0;
    const nNovo = todos.filter((x) => x.v >= LIM && Math.abs(C.reais(x.rb || 0)) < 500).length;
    const pz = [];
    if (n3) pz.push(`<b class="oan-c-vermelho">${n3} ${n3 > 1 ? "planos" : "plano"} acima do ${this.esc(D.refNome)} há 3 meses</b> (${this.esc(D.mesesTxt)})`);
    if (nNovo) pz.push(`${nNovo} ${nNovo > 1 ? "gastos" : "gasto"} sem ${this.esc(D.refNome)}`);
    if (pz.length) fr.push(pz.join("; ") + ".");
    // meses abertos: quanto do orçado ainda falta e onde o período fecha se sair como orçado
    if (this.modoOrc() && !this.orcXant() && mf.length && ab.length) {
      const soma = (k, ms) => ms.reduce((s, m) => s + ((a.total[k] || [])[m - 1] || 0), 0);
      const orcAb = soma(kR, ab), realF = soma(kN, mf);
      fr.push(`Faltam ${rs(orcAb)} de orçado em ${this.esc(this.rotMeses(ab))}; se ${ab.length > 1 ? "saírem" : "sair"} como orçado, o período fecha em ${rs(realF + orcAb)} (orçado ${rs(t.ref)}).`);
    }
    if (!fr.length) return "";
    return `<div class="oan-res-lei"><b>Leitura do período</b><span>${fr.join(" ")}</span><i title="Montada pela tela com os números dos cartões e das tabelas (sem IA). Os nomes e valores são os mesmos do Resumo.">contas da tela, sem IA</i></div>`;
  },

  /** Quadros "Pede atenção" e "O que ainda vem" do Resumo (14/12/2026, pedido do Marcelo depois do teste do assistente).
   * Pede atenção: planos acima da referência há 3 meses, gastos sem orçado e estouros grandes em %. O que ainda vem:
   * orçado (ou forecast) dos meses abertos do período e os planos com mais valor neles. Clicar leva ao Detalhamento. */
  /** onde (opcional, abas novas): texto com a empresa e o produto/centro do desvio, embaixo do nome do plano. */
  htmlAtencao(D, onde) {
    if (!cfg.grupoPermitido || D.semVar) return "";
    const C = this.C(), LIM = D.LIM, todos = D.dims.plano.todos, mld = D.mld, fm = (v) => this.fmMil(v);
    const kN = mld ? "n_mldu" : "n", kR = mld ? "ref_mldu" : "ref";
    const base0 = (x) => Math.abs(C.reais(x.rb || 0)) < 500;
    const item = (x, val, extra) => `<tr class="r2" onclick="${NOME}.irDetalhe('plano', ${this.esc(JSON.stringify(String(x.nome)))})" title="${this.esc(`${x.codigo} - ${x.nome} · abrir no Detalhamento`)}"><td><div class="oan-res-nm"><span class="oan-res-n">${this.esc(x.nome)}</span>${extra || ""}</div>${onde ? (() => { const t = onde(x); return t ? `<div class="oan-res-pl">${this.esc(t)}</div>` : ""; })() : ""}</td><td class="oan-res-v">${val}</td></tr>`;
    const grupo = (tit, l, cls, fmt, tag) => {
      if (!l.length) return "";
      const soma = l.reduce((s, x) => s + x.v, 0);
      return `<tr class="fx up"><td colspan="2"><span>${this.esc(tit)}</span><span class="oan-res-sm" style="float:right">+${fm(soma)}</span></td></tr>` + l.slice(0, 6).map((x) => item(x, fmt(x), tag ? tag(x) : "")).join("") + (l.length > 6 ? `<tr class="vz"><td colspan="2">mais ${l.length - 6}</td></tr>` : "");
    };
    const novo = `<span class="oan-res-3m" style="background:#e0f2fe;color:#075985">novo</span>`;
    const l3 = D.com3m ? todos.filter((x) => x.m3 && x.v > 0).sort((p, q) => q.v - p.v) : [];
    const lN = todos.filter((x) => x.v >= LIM && base0(x)).sort((p, q) => q.v - p.v);
    const lP = todos.filter((x) => x.v >= LIM && !base0(x) && !x.m3 && x.v / Math.abs(x.rb) >= 0.5).sort((p, q) => q.v / Math.abs(q.rb) - p.v / Math.abs(p.rb)).slice(0, 4);
    const corpoA = grupo(`Acima do ${D.refNome} há 3 meses (${D.mesesTxt})`, l3, "", (x) => `▲ ${fm(x.v)}`, (x) => base0(x) ? novo : "")
      + grupo(`Sem ${D.refNome}`, lN.filter((x) => l3.indexOf(x) < 0), "", (x) => `▲ ${fm(x.v)}`)
      + grupo("Estouro alto em %", lP, "", (x) => `▲ ${fm(x.v)} · ${this.pctVar(x)}`);
    const atencao = corpoA ? `<div class="oan-res-t"><div class="oan-res-cap"><b>Pede atenção</b><span class="oan-res-s">${onde ? "empresa e produto onde está a maior parte · clique para a análise rápida" : "clique para abrir no Detalhamento"}</span></div><table><colgroup><col><col style="width:38%"></colgroup><tbody>${corpoA}</tbody></table></div>` : "";
    // o que ainda vem: meses abertos do período (Orçado: orçado sem realizado; Forecast: o forecast desses meses)
    const ab = this.mesesAbertosTela(), mf = this.mesesFechadosTela();
    let vem = "";
    if (ab.length && !this.orcXant() && (this.modoOrc() ? mf.length > 0 : true)) {
      const k = this.modoOrc() ? kR : kN, rot = this.modoOrc() ? "de orçado" : "de forecast";
      const soma = (no) => ab.reduce((s, m) => s + ((no[k] || [])[m - 1] || 0), 0);
      const tot = soma(D.a.total);
      const top = todos.map((x) => ({ x, s: soma(x.no) })).filter((y) => Math.abs(C.reais(y.s)) >= 500).sort((p, q) => q.s - p.s);
      const meses = this.rotMeses(ab);
      vem = `<div class="oan-res-t"><div class="oan-res-cap"><b>O que ainda vem<span class="oan-res-top">${this.esc(meses)}</span></b><span class="oan-res-s">${this.uTxt()}</span></div>
        <div class="oan-res-vem"><b>R$ ${fm(tot)} ${this.uCurto()}</b> ${rot} no que falta do período</div>
        <table><colgroup><col><col style="width:30%"></colgroup><tbody>${top.slice(0, 5).map((y) => item(y.x, fm(y.s))).join("")}${top.length > 5 ? `<tr class="vz"><td colspan="2">mais ${top.length - 5} planos</td></tr>` : ""}
        <tr class="ft"><td colspan="2">${this.modoOrc() ? "Orçado de meses que ainda não aconteceram (ou estão em andamento): é gasto que ainda vai acontecer, não economia." : "Forecast dos meses ainda não fechados."}</td></tr></tbody></table></div>`;
    }
    return atencao || vem ? `<div class="oan-res-x">${atencao}${vem}</div>` : "";
  },

  htmlResumo(a) {
    const D = this.desviosResumo(a), C = this.C(), d = this.dados;
    const { per, rotP, refNome, colN, colR, colA, comA, com3m, mesesTxt, mld } = D;
    const fm = (v) => this.fmMil(v);
    // clique na linha ou na faixa: janela de análise rápida sobre o Resumo (pedido do Marcelo, 11/12/2026)
    const mfR = this.mesesFechadosTela();
    const orcComp = !!cfg.grupoPermitido && this.modoOrc() && !this.orcXant() && D.tot && D.tot.n != null && D.tot.ref !== D.tot.rb && mfR.length > 0;
    const colRc = orcComp ? `${colR.replace(/\s*\d+$/, "")} ${this.MESES[mfR[0] - 1].slice(0, 3).toLowerCase()}${mfR.length > 1 ? "–" + this.MESES[mfR[mfR.length - 1] - 1].slice(0, 3).toLowerCase() : ""}` : colR;
    const linha = (qual, lado, x, i) => {
      const s = C.semaforo(x.c != null ? x.c : x.n, x.rb != null ? x.rb : x.ref, d.tipo);
      const tit = (qual === "empresa" ? "" : x.codigo + " - ") + x.nome;
      const tag = x.m3 && x.v > 0 ? `<span class="oan-res-3m" title="Acima do ${this.esc(refNome)} em ${this.esc(mesesTxt)}">3m</span>` : "";
      // orçado comparável (14/12/2026): com meses fechados e abertos no período, a coluna mostra o orçado dos meses fechados
      // (a base da variação); o do período inteiro fica na dica. Peso = parte da variação total (mesmo sentido), na barrinha.
      const orcV = orcComp ? x.rb : x.ref;
      const peso = D.totalV && Math.sign(x.v) === Math.sign(D.totalV) ? x.v / D.totalV : null;
      const pesoTxt = peso != null ? ` · ${Math.round(peso * 100)}% da variação total` : "";
      const barra = peso != null ? ` style="background:linear-gradient(to left, rgba(100,116,139,0.16) ${Math.min(100, Math.round(peso * 100))}%, transparent 0)"` : "";
      return `<tr class="r" onclick="${NOME}.abrirRapida('${qual}', '${lado}', ${i})" title="${this.esc(`${tit} · ${colN} ${fm(x.n)} · ${colRc} ${fm(orcV)}${orcComp ? ` · ${colR} do período ${fm(x.ref)}` : ""}${comA ? ` · ${colA} ${fm(x.ant)}` : ""} (${this.uTxt()})${pesoTxt} · clique para a análise rápida`)}"><td><div class="oan-res-nm"><span class="oan-res-n">${this.esc(qual === "empresa" ? this.curtoEmpresa(x.nome) : x.nome)}</span>${tag}</div>${x.pl && x.pl.length ? `<div class="oan-res-pl">${x.pl.map((p) => `${this.esc(p.nome)} ${this.sinTela(p.v)}`).join(" · ")}</div>` : ""}</td><td>${fm(x.n)}</td><td>${fm(orcV)}</td>${comA ? `<td>${fm(x.ant)}</td>` : ""}<td class="oan-res-v oan-c-${s.cor}"${barra}>${x.v > 0 ? "▲" : "▼"} ${fm(x.v)}</td><td class="oan-res-v oan-c-${s.cor}">${this.pctVar(x)}</td></tr>`;
    };
    // faixa = botão da janela rápida; à direita, a soma dos itens da faixa (o "desvio" do Top N, pedido do Marcelo 11/12/2026)
    const faixa = (qual, lado, l) => {
      const rot = `${lado === "acima" ? "▲ Acima" : "▼ Abaixo"} do ${this.esc(refNome)}`;
      const s = l.reduce((t, x) => t + x.v, 0);
      const soma = l.length ? `<span class="oan-res-sm" title="Soma dos ${l.length} ${lado === "acima" ? "acima" : "abaixo"} (${this.uTxt()})">${lado === "acima" ? "+" : "−"}${fm(s)}</span>` : "";
      return `<tr class="fx ${lado === "acima" ? "up" : "dn"}"><td colspan="${comA ? 6 : 5}">${l.length ? `<button type="button" class="oan-res-fx" onclick="${NOME}.abrirRapida('${qual}', '${lado}')" title="Abrir a análise rápida">${rot}${soma}</button>` : rot}</td></tr>`;
    };
    const tabela = (dm) => {
      const { qual, titulo, acima, abaixo } = dm;
      const vazio = `<tr class="vz"><td colspan="${comA ? 6 : 5}">Nenhuma diferença relevante</td></tr>`;
      const N = this.RES_QTD[qual] || 3;
      return `<div class="oan-res-t${comA ? " oan-res-a" : ""}"><div class="oan-res-cap"><b>${titulo}<span class="oan-res-top" title="Até ${N} acima e ${N} abaixo do ${this.esc(refNome)}">Top ${N}</span></b><button type="button" onclick="${NOME}.irDetalhe('${qual}', null)">ver todas ›</button></div>
        <table><colgroup><col><col class="cn"><col class="cr">${comA ? `<col class="ca">` : ""}<col class="cv"><col class="cp"></colgroup>
        <thead><tr><th></th><th>${this.esc(colN)}</th><th${orcComp ? ` title="${this.esc(`Orçado dos meses fechados (${this.rotMeses(mfR)}), a base da variação; o orçado do período inteiro fica na dica da linha`)}"` : ""}>${this.esc(colRc)}</th>${comA ? `<th>${this.esc(colA)}</th>` : ""}<th title="A barrinha cinza mostra quanto o item pesa na variação total (mesmo sentido)">Var</th><th>%</th></tr></thead>
        <tbody>${faixa(qual, "acima", acima)}${acima.map((x, i) => linha(qual, "acima", x, i)).join("") || vazio}
        ${faixa(qual, "abaixo", abaixo)}${abaixo.map((x, i) => linha(qual, "abaixo", x, i)).join("") || vazio}</tbody></table></div>`;
    };
    const T = D.dims;
    // pílula com os meses do período (pedido do Marcelo, 11/12/2026); o período vem dos filtros (remodelagem, 12/12/2026)
    const mp = this.mesesPeriodo(D), real = this.dados.modo === "real_fc";
    const ms = this.mesesSel();
    const tipo = this.modoOrc() ? (this.orcXant() ? ` · orçado × ${this.rotAnt(false)}` : D.semVar ? " · só orçado (sem mês fechado)" : this.fyPago(per) ? " · orçado × pago até hoje" : " · orçado × realizado") : per === "ytd" && !ms ? " · realizado" : per === "ytg" ? " · forecast" : " · realizado + forecast";
    const rotPil = ms ? "" : rotP[per] + " · ";
    // de onde vem o corte (pedido do Marcelo, 11/12/2026): o YTD vai até o último mês fechado em Fechamento de meses
    const cMes = this.corteTela(), cOf = Number(this.dados.corte) || 0, aa2 = String(this.ano).slice(2);
    const dicaCorte = (cMes > cOf
      ? `YTD = janeiro até o último mês completo (${this.MESES[cMes - 1].toLowerCase()}/${aa2}); ${cOf ? `fechado até ${this.MESES[cOf - 1].toLowerCase()}/${aa2} em Configurações gerais › Fechamento de meses e ` : ""}os meses seguintes pelo pago no Sienge, ainda não fechados (podem mudar); YTG = o que falta do ano, só o orçado`
      : (cMes >= 1 ? `YTD = janeiro até o último mês fechado (${this.MESES[cMes - 1].toLowerCase()}/${aa2})` : "YTD = nenhum mês fechado ainda")
      + " em Configurações gerais › Fechamento de meses; YTG = os meses seguintes" + (real ? ", com o forecast" : "") + ". Para avançar o YTD, feche o mês nessa tela.")
      + (this.mesesSel() ? " · filtrado pelos meses escolhidos" : "");
    const pilula = `<span class="oan-res-mes" title="${this.esc(dicaCorte)}">${mp ? `<b>${rotPil}${mp}/${String(this.ano).slice(2)}</b>${tipo}` : "sem meses no período"}</span><span class="oan-res-nota" title="${this.esc(dicaCorte)}">ⓘ ${cMes > cOf ? `YTD até ${this.MESES[cMes - 1].toLowerCase()} · fechado até ${cOf ? this.MESES[cOf - 1].toLowerCase() : "–"}` : "YTD até o último mês fechado"}</span>`;
    // Orçado sem mês fechado no período (YTG ou ano futuro): sem realizado, sem desvios (decisão P2)
    const corpo = D.semVar
      ? `<div class="oan-res-vz2">– &nbsp;Sem realizado em ${this.esc(mp || "—")}/${String(this.ano).slice(2)}: os desvios aparecem só nos meses fechados${cMes >= 1 ? ` (até ${this.MESES[cMes - 1].toLowerCase()}/${aa2})` : ""}.${this.temForecast() ? `<br><span style="font-size:0.78rem">Para ver para onde o ano vai, escolha <b>Forecast</b>.</span>` : ""}</div>`
      : `<div class="oan-res-g"><div class="oan-res-col">${tabela(T.empresa)}${tabela(T.centro)}</div>${tabela(T.produto)}${tabela(T.plano)}</div>${this.htmlAtencao(D)}`;
    return `${this.leituraResumo(D)}<div class="oan-res-h"><b>Maiores desvios</b>${pilula}
        <span class="oan-res-s" style="margin-left:auto">${this.uTxt()} · só diferenças a partir de R$ 5 mil${mld ? " · visão consolidada (MLDU)" : ""}</span></div>
      ${corpo}
      <div class="oan-res-pe"><span>${com3m ? `<span class="oan-res-3m" style="margin:0 4px 0 0">3m</span>acima do ${this.esc(refNome)} em ${this.esc(mesesTxt)} · ` : ""}clique numa faixa ou numa linha para a análise rápida</span><button type="button" onclick="${NOME}.setAba('detalhe')">Abrir o detalhamento ›</button></div>`;
  },

  /** Janela de análise rápida (11/12/2026, pedido do Marcelo): abre sobre o Resumo, sem ir ao Detalhamento. 1º nível = só os
   * itens que aparecem no Resumo naquela faixa (decisão do Marcelo); depois desce por todos os filhos até o título:
   * empresa → centros/produtos → planos → meses → títulos → título; produto/centro → planos → …; plano → centros → ….
   * idx (opcional) = já abre no item clicado. Usa a janela de níveis MlDetalhe (trilha, Voltar, Excel). */
  abrirRapida(qual, lado, idx) {
    if (!window.MlDetalhe || !this.dados) return;
    const D = this.desviosResumo(this.montar());
    const dm = D.dims[qual];
    if (!dm) return;
    const l = this.listaRapida(D, qual, lado === "abaixo" ? "abaixo" : "acima");
    MlDetalhe.abrir(this.nivelRapido(D, qual, lado === "abaixo" ? "abaixo" : "acima"), { centro: true });
    const x = idx != null ? l[idx] : null;
    if (x) MlDetalhe.descer(this.nivelItemRapido(D, qual, x, lado));
  },
  /** Linhas da janela rápida: nome · referência · Var · % (e "Do desvio" no 1º nível), com a cor do semáforo. */
  celsRapida(D, x, nome, soma) {
    const s = this.C().semaforo((x.c != null ? x.c : x.n) || 0, x.rb != null ? x.rb : x.ref, this.dados.tipo), fm = (v) => this.fmMil(v);
    const cels = [nome, fm(x.n), fm(x.ref), x.v == null ? "–" : `<i class="oan-c-${s.cor}" style="font-style:normal;font-weight:700">${x.v > 0 ? "▲" : x.v < 0 ? "▼" : ""} ${fm(x.v)}</i>`, x.v == null ? "–" : `<i class="oan-c-${s.cor}" style="font-style:normal;font-weight:700">${this.pctVar(x)}</i>`];
    if (soma != null) cels.push(soma && x.v != null ? Math.round((x.v / soma) * 100) + "%" : "–");
    // "Comparar com o ano anterior" ligado: Real do ano anterior depois do orçado, só valor (Fase 4, 14/12/2026)
    if (D.comA) cels.splice(3, 0, `<span class="oan-ant">${fm(x.ant)}</span>`);
    if (this.orcXant()) cels.splice(1, 1); // ano sem realizado comparado com o ano anterior: a coluna do realizado ficaria vazia
    return cels;
  },
  colunasRapida(D, nomeCol, comDesvio) {
    const c = [{ rot: nomeCol }, { rot: D.colN, cls: "is-right", larg: "110px" }, { rot: D.colR, cls: "is-right", larg: "110px" }, { rot: "Var", cls: "is-right", larg: "110px" }, { rot: "%", cls: "is-right", larg: "80px" }];
    if (comDesvio) c.push({ rot: "Do desvio", cls: "is-right", larg: "90px" });
    if (D.comA) c.splice(3, 0, { rot: D.colA, cls: "is-right", larg: "100px" });
    if (this.orcXant()) c.splice(1, 1);
    return c;
  },
  /** Cabeçalho da janela em duas linhas: os filtros em cima e, menor, a dica do clique (Fase 4, 14/12/2026). */
  avisoJanela(l1, dica) {
    return `<span class="oan-jan-l1">${l1}</span>${dica ? `<span class="oan-jan-l2">${dica}</span>` : ""}`;
  },
  /** Meses do período escolhido em "Maiores desvios" (YTD, YTG ou FY), respeitando o filtro de meses: "jan a nov", "dez"... */
  mesesPeriodo(D) {
    const l = this.listaMesesPeriodo(D);
    return l.length ? this.rotMeses(l) : "";
  },
  listaMesesPeriodo(D) {
    const c = this.corteTela(), ms = this.mesesSel();
    const todos = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].filter((m) => !ms || ms.indexOf(m) >= 0);
    return D.per === "ytd" ? todos.filter((m) => m <= c) : D.per === "ytg" ? todos.filter((m) => m > c) : todos;
  },
  /** Fora do "Realizado + forecast" não há títulos: a janela rápida desce para os meses do período, com os valores da
   * tela (pedido do Marcelo, 11/12/2026: no modo Orçado a janela parava no centro/plano). ag = nó somado (12 meses). */
  nivelMesesRapido(D, titulo, ag, cc, plano, nomePlano) {
    const d = this.dados, comRef = d.base === "realizado_ant" && !!window.MlTituloPagar && !!cc && !!plano, aaR = String(d.anoRef).slice(2);
    const kN = D.mld ? "n_mldu" : "n", kR = D.mld ? "ref_mldu" : "ref";
    const mm = this.MESES.map((m) => m.toLowerCase()), aa = String(this.ano).slice(2);
    const ls = this.listaMesesPeriodo(D).map((m) => {
      if (cfg.grupoPermitido) { const y = this.valMes(ag, m - 1, D.mld); return { m, n: y.n, ref: y.ref, rb: y.rb, v: y.v, c: y.c, ant: y.ant }; } // Orçado: mês sem realizado = "–"
      const n = (ag[kN] || [])[m - 1] || 0, ref = (ag[kR] || [])[m - 1] || 0; return { m, n, ref, v: n - ref };
    }).filter((y) => this.fmMil(y.n) !== "–" || this.fmMil(y.ref) !== "–" || (comRef && y.ref));
    const tn = ls.reduce((t, y) => t + (y.n || 0), 0), tr = ls.reduce((t, y) => t + y.ref, 0);
    const comV = ls.filter((y) => y.v != null), tvb = comV.reduce((t, y) => t + (y.rb != null ? y.rb : y.ref), 0), tv = comV.reduce((t, y) => t + y.v, 0);
    const tc = comV.some((y) => y.c != null) ? comV.reduce((t, y) => t + (y.c != null ? y.c : y.n || 0), 0) : undefined;
    return {
      titulo,
      conteudo: {
        aviso: `${this.esc(titulo)} · ${this.esc(this.rotPeriodoRapida(D))}` + (comRef ? ` · clique num mês para ver os títulos pagos de ${D.colR} (mesmo mês de ${d.anoRef})` : " · os títulos pagos só aparecem com \"Realizado + forecast\" ou comparando com o ano anterior"),
        colunas: this.colunasRapida(D, "Mês", false),
        linhas: ls.map((y) => ({ cels: this.celsRapida(D, y, `${mm[y.m - 1]}/${aa}`),
          abrir: comRef && y.ref ? () => MlDetalhe.descer(this.nivelPlano(`E|${cc}||${plano}`, nomePlano, { ref: true, mes: y.m })) : null,
          title: comRef ? (y.ref ? `Ver os títulos pagos de ${mm[y.m - 1]}/${aaR}` : `Sem realizado em ${mm[y.m - 1]}/${aaR}`) : "" })),
        total: ls.length ? this.celsRapida(D, { n: ls.some((y) => y.n != null) ? tn : null, ref: tr, rb: tvb, v: comV.length ? tv : null, c: tc, ant: ls.reduce((t, y) => t + (y.ant || 0), 0) }, "Total") : null,
        vazio: "Nada para mostrar neste período.",
        excel: "Meses " + titulo
      }
    };
  },
  rotPeriodoRapida(D) {
    const de = this.mesesPeriodo(D) || "—";
    const dep = (this.nomeAreasTela && this.nomeAreasTela()) || (this.dept && this.dept !== "TODOS" ? (((this.cadDep && this.cadDep.departamentos) || []).find((x) => String(x.id) === String(this.dept)) || {}).nome || "" : "Todos os departamentos");
    if (cfg.grupoPermitido) {
      // remodelagem (12/12/2026): a janela recebe os filtros novos (modo, período, unidade, ano anterior)
      const modo = this.orcXant() ? `Orçado ${this.ano} × ${this.rotAnt(false).replace(/^realizado/, "Realizado")}` : this.modoOrc() ? `Orçado ${this.ano} × Realizado` : `Forecast ${this.rotForecast()} × Orçado ${this.ano}`;
      return `${modo} · ${this.mesesSel() ? "" : D.rotP[D.per] + " "}${de}/${String(this.ano).slice(2)}${dep ? " · " + dep : ""} · ${D.mld ? "Consolidada (MLDU)" : "Individual"} · ${this.uTxt()}${this.comAnt && !this.orcXant() ? ` · com Realizado ${Number(this.ano) - 1}` : ""}`;
    }
    return `${D.rotP[D.per]} ${de}/${String(this.ano).slice(2)}${dep ? " · " + dep : ""}${D.mld ? " · consolidada (MLDU)" : ""} · R$ mil`;
  },
  /** Itens da lista da janela rápida: os maiores desvios do lado; sem variação no período (ano sem mês realizado, sem
   * comparar com o ano anterior), todos os itens com valor, do maior orçado para o menor (21/12/2026). */
  semVarRapida(D, qual) { const dm = D.dims[qual]; return !!(D.semVar && dm && !(dm.acima || []).length && !(dm.abaixo || []).length); },
  listaRapida(D, qual, lado) {
    const dm = D.dims[qual];
    if (!dm) return [];
    if (this.semVarRapida(D, qual)) return (dm.itens || []).slice().sort((p, q) => Math.abs(q.ref || 0) - Math.abs(p.ref || 0));
    return dm[lado] || [];
  },
  nivelRapido(D, qual, lado) {
    const l = this.listaRapida(D, qual, lado), semV = this.semVarRapida(D, qual);
    const nomeD = { empresa: "Empresas", produto: "Produtos", centro: "Centros de custo", plano: "Planos financeiros" }[qual];
    const nomeCol = { empresa: "Empresa", produto: "Produto", centro: "Centro de custo", plano: "Plano financeiro" }[qual];
    const tit = semV ? `${nomeD || "Itens"} · ${D.refNome} ${this.ano}` : `${nomeD} ${lado} do ${D.refNome}`;
    const soma = semV ? null : l.reduce((t, x) => t + x.v, 0), fm = (v) => this.fmMil(v);
    const btn = (k, t) => `<button type="button" class="oan-rap-bt ${k === lado ? "on " + (k === "acima" ? "up" : "dn") : ""}" onclick="${NOME}.abrirRapida('${qual}', '${k}')">${t}</button>`;
    const aviso = `<span class="oan-rap-av">${semV ? "" : `<span class="oan-rap-seg">${btn("acima", "▲ Acima")}${btn("abaixo", "▼ Abaixo")}</span>`}<span class="oan-jan-tx">${cfg.grupoPermitido ? this.avisoJanela(this.esc(this.rotPeriodoRapida(D)), semV ? "Sem mês realizado: todos os itens com valor, do maior orçado para o menor · clique numa linha para abrir" : "Os mesmos itens do Resumo · clique numa linha para descer até o título") : `${this.esc(this.rotPeriodoRapida(D))} · os mesmos do Resumo; clique para descer até o título`}</span><button type="button" class="oan-rap-det" onclick="MlDetalhe.fechar(); ${NOME}.irDetalhe('${qual}', null)">Ver no Detalhamento ›</button></span>`;
    return {
      titulo: tit,
      conteudo: {
        resumo: semV ? [{ rot: `${l.length} ${l.length === 1 ? "item" : "itens"}`, val: `R$ ${fm(l.reduce((t, x) => t + (x.ref || 0), 0))} ${this.uCurto()}` }] : [
          { rot: l.length > 1 ? `Soma dos ${l.length}` : "Diferença", val: `<i style="font-style:normal" class="oan-c-${lado === "acima" ? "vermelho" : "verde"}">${lado === "acima" ? "▲" : "▼"} R$ ${fm(soma)} ${this.uCurto()}</i>` },
          { rot: "Variação total do período", val: D.totalV == null ? "–" : `${D.totalV > 0 ? "▲" : D.totalV < 0 ? "▼" : ""} R$ ${fm(D.totalV)} ${this.uCurto()}` }
        ],
        aviso,
        colunas: this.colunasRapida(D, nomeCol, !semV),
        linhas: l.map((x) => ({
          cels: this.celsRapida(D, x, `${this.esc((qual === "empresa" ? "" : x.codigo + " - ") + x.nome)}${x.m3 && x.v > 0 ? ` <span class="oan-res-3m" title="Acima do ${this.esc(D.refNome)} em ${this.esc(D.mesesTxt)}">3m</span>` : ""}`, soma),
          abrir: () => MlDetalhe.descer(this.nivelItemRapido(D, qual, x, lado))
        })),
        vazio: semV ? "Nada para mostrar neste período." : `Nenhum item ${lado} do ${D.refNome} (diferença a partir de R$ 5 mil).`,
        excel: tit
      }
    };
  },
  /** Nível de um item da janela rápida (todos os filhos, do maior desvio para o menor, no mesmo período e Visão):
   * empresa → centros de custo/produtos da empresa → planos; produto/centro → planos; plano → centros/produtos.
   * O plano × centro abre nivelPlano (meses → títulos → título), só em "Realizado + forecast". */
  nivelItemRapido(D, qual, x, lado) {
    const real = this.dados.modo === "real_fc" && !!window.MlTituloPagar;
    const S = ["n", "ref", "n_mldu", "ref_mldu", "ant", "ant_mldu"];
    // soma nós (folhas "plano" ou centros) pela chave: per e meses somados, folhas guardadas para descer
    const somar = (nos, chave, base) => {
      const m = new Map();
      nos.forEach((no) => {
        const k = chave(no);
        if (!m.has(k)) m.set(k, Object.assign({ folhas: [], per: { ytd: {}, ytg: {}, fy: {} } }, base(no), ...S.map((s) => ({ [s]: new Array(12).fill(0) }))));
        const t = m.get(k);
        t.folhas.push(no);
        ["ytd", "ytg", "fy"].forEach((q) => S.forEach((s) => { t.per[q][s] = (t.per[q][s] || 0) + ((no.per[q] || {})[s] || 0); }));
        S.forEach((s) => (no[s] || []).forEach((v, i) => { t[s][i] += v || 0; }));
      });
      return [...m.values()];
    };
    const folhasDe = (no) => { const out = []; const anda = (y) => { if (y.tipo === "plano") out.push(y); else (y.filhos || []).forEach(anda); }; anda(no); return out; };
    // só os que têm valor no período (Real+FCST, a partir de R$ 500); os só com orçado ficam de fora (pedido do Marcelo, 11/12/2026)
    // tela por área (Fase 4, 14/12/2026): os só com orçado aparecem no fim, em cinza, numa faixa própria
    let semReal = 0;
    const soOrc = [];
    const oxa = this.orcXant(); // Orçado × Real aa: sem realizado do ano, todos os itens entram pela variação
    const ord = (l) => l.filter((y) => { const tem = oxa ? this.fmMil(y.ref) !== "–" || this.fmMil(y.ant) !== "–" : this.fmMil(y.n) !== "–"; if (!tem && this.fmMil(y.ref) !== "–") { semReal++; soOrc.push(y); } return tem; }).sort((p, q) => (lado === "abaixo" ? p.v - q.v : q.v - p.v));
    const ccDe = (f) => { const p = String(f.id).split("|"); return p.length >= 4 ? p[p.length - 3] : ""; }; // ".|cc|grupo|plano"
    const planoDe = (f) => { const p = String(f.id).split("|"); return p[p.length - 1]; };
    const abrirPl = (cc, plano, nome, y) => (real && cc && plano ? () => MlDetalhe.descer(this.nivelPlano(`E|${cc}||${plano}`, nome, y && y.no ? { no: y.no, D } : null))
      : y && y.no ? () => MlDetalhe.descer(this.nivelMesesRapido(D, `${plano} ${nome || ""} · ${cc}`.trim(), y.no, String(cc), String(plano), nome)) : null);
    let nomeCol, filhos, abrir;
    const no = x.no;
    if (qual === "empresa") {
      // centros de custo da própria empresa (empresa › grupo › centro), somados quando o centro está em mais de um grupo
      const ccs = []; const anda = (y) => { if (y.tipo === "centro") ccs.push(y); else (y.filhos || []).forEach(anda); }; anda(no);
      nomeCol = "Centro de custo / produto";
      filhos = ord(somar(ccs, (y) => String(y.codigo), (y) => ({ tipo: "centro_emp", codigo: String(y.codigo), nome: y.nome || this.nomeCc(y.codigo) || y.codigo })).map(D.conv));
      abrir = (y) => () => MlDetalhe.descer(this.nivelItemRapido(D, "centro_emp", y, lado));
    } else if (qual === "plano") {
      nomeCol = "Centro de custo / produto";
      filhos = ord(somar(no.folhas || [], ccDe, (f) => ({ tipo: "cc_plano", codigo: ccDe(f), nome: this.nomeCc(ccDe(f)) || ccDe(f) })).map(D.conv));
      abrir = (y) => abrirPl(y.codigo, String(x.codigo), x.nome, y);
    } else if (qual === "grupo") {
      // Grupo do DFC (16/12/2026): os planos do grupo; clicar num plano abre os centros/produtos dele, e daí os títulos
      nomeCol = "Plano financeiro";
      const fs = [].concat(...(no.folhas || []).map(folhasDe));
      filhos = ord(somar(fs, planoDe, (f) => ({ tipo: "plano", codigo: planoDe(f), nome: f.nome })).map(D.conv));
      abrir = (y) => () => MlDetalhe.descer(this.nivelItemRapido(D, "plano", y, lado));
    } else {
      // produto, centro de custo ou centro dentro da empresa: os planos dele
      nomeCol = "Plano financeiro";
      const fs = qual === "centro_emp" ? [].concat(...(no.folhas || []).map(folhasDe)) : folhasDe(no);
      filhos = ord(somar(fs, planoDe, (f) => ({ tipo: "plano", codigo: planoDe(f), nome: f.nome })).map(D.conv));
      abrir = (y) => abrirPl(String(x.codigo), String(y.codigo), y.nome, y);
    }
    const titulo = qual === "empresa" || qual === "grupo" ? x.nome : `${x.codigo} - ${x.nome}`;
    const fim = qual === "empresa" ? " · clique num centro para ver os planos" : qual === "grupo" ? " · clique num plano para ver os centros de custo e produtos" : real ? ` · clique num ${qual === "plano" ? "centro" : "plano"} para ver os meses e os títulos pagos` : ` · clique num ${qual === "plano" ? "centro" : "plano"} para ver os meses (títulos só com "Realizado + forecast")`;
    const varTxt = this.celsRapida(D, x, "")[(D.comA ? 4 : 3) - (this.orcXant() ? 1 : 0)];
    const area = !!cfg.grupoPermitido;
    soOrc.sort((p, q) => (q.ref || 0) - (p.ref || 0));
    const nCol = this.colunasRapida(D, nomeCol, false).length;
    const cinza = (c) => `<span class="oan-jan-so">${String(c).replace(/<[^>]+>/g, "")}</span>`;
    const linhasSo = area && soOrc.length ? [{ cels: [`<span class="oan-jan-faixa">▾ Só com ${this.esc(D.colR.replace(/ \d+$/, "").toLowerCase() === "orç" ? "orçado" : D.colR)}, sem ${this.modoOrc() ? "realizado" : this.esc(D.colN)} no período (${soOrc.length})</span>`].concat(new Array(nCol - 1).fill("")), cls: "oan-jan-faixa-l" }]
      .concat(soOrc.map((y) => ({ cels: this.celsRapida(D, y, this.esc(`${y.codigo} - ${y.nome}`)).map(cinza), abrir: abrir(y) }))) : [];
    return {
      titulo: qual === "empresa" ? this.curtoEmpresa(x.nome) : titulo,
      conteudo: {
        resumo: [{ rot: D.colN, val: this.fmMil(x.n) === "–" ? "–" : `R$ ${this.fmMil(x.n)} ${this.uCurto()}` }, { rot: D.colR, val: this.fmMil(x.ref) === "–" ? "–" : `R$ ${this.fmMil(x.ref)} ${this.uCurto()}` }, { rot: "Diferença", val: x.v == null ? "–" : `${varTxt} <small style="font-size:.8rem">${this.uCurto()} · ${this.pctVar(x)}</small>` }]
          .concat(D.comA ? [{ rot: D.colA, val: `<span class="oan-ant">${this.fmMil(x.ant) === "–" ? "–" : `R$ ${this.fmMil(x.ant)} ${this.uCurto()}`}</span>` }] : []),
        aviso: area ? this.avisoJanela(`${this.esc(titulo)} · ${this.esc(this.rotPeriodoRapida(D))}`, fim.replace(/^ · /, "").replace(/^./, (c) => c.toUpperCase()))
          : `${this.esc(titulo)} · ${this.esc(this.rotPeriodoRapida(D))}${fim}${semReal ? ` · ${semReal} só com ${this.esc(D.colR)} (sem ${this.esc(D.colN)}) não aparece${semReal > 1 ? "m" : ""}` : ""}`,
        colunas: this.colunasRapida(D, nomeCol, false),
        linhas: filhos.map((y) => ({ cels: this.celsRapida(D, y, this.esc(`${y.codigo} - ${y.nome}`)), abrir: abrir(y) })).concat(linhasSo),
        vazio: "Nada para mostrar neste período.",
        excel: titulo
      }
    };
  },

  /** Produto + centro de custo = total de cada empresa (ano inteiro), para o usuário ver que nada ficou de fora. */
  htmlConferencia(a) {
    const l = a.conferencia || [];
    if (!l.length) return "";
    const ruins = l.filter((x) => !x.ok);
    const lin = (x) => `<tr><td>${this.esc(x.nome)}</td><td class="is-right">${this.R$(x.produto_n)}</td><td class="is-right">${this.R$(x.centro_n)}</td><td class="is-right"><b>${this.R$(x.produto_n + x.centro_n)}</b></td><td class="is-right">${this.R$(x.empresa_n)}</td><td class="is-center">${x.ok ? "✓" : "✗"}</td></tr>`;
    return `<details style="margin:12px 0 4px"><summary style="cursor:pointer;font-size:0.78rem;color:${ruins.length ? "#b91c1c" : "#105436"};font-weight:700">${ruins.length ? `Conferência: ${ruins.length} empresa(s) sem bater — abrir` : "Conferência: produto + centro de custo = total de cada empresa ✓ (abrir)"}</summary>
      <div class="cc-scroll" style="margin-top:6px"><table class="cc-table" style="font-size:0.78rem"><thead><tr><th>Empresa</th><th class="is-right">Por produto (${this.esc(this.ano)} FY)</th><th class="is-right">Por centro de custo</th><th class="is-right">Soma</th><th class="is-right">Por empresa</th><th class="is-center">Bate</th></tr></thead><tbody>${l.map(lin).join("")}</tbody></table></div></details>`;
  },

  // Busca do filtro: a tela é repintada a cada tecla; devolve o cursor ao fim do texto (09/12/2026).
  focarBusca(id) {
    const inp = document.querySelector("#" + id + " .ml-emp-filter-search input");
    if (!inp) return;
    inp.focus();
    const n = String(inp.value || "").length;
    try { inp.setSelectionRange(n, n); } catch (e) {}
  },

  /** Planos financeiros que a tela oferece: os do cálculo (orçado, forecast, referência e realizado), dentro dos grupos
   * da tela (e dos grupos escolhidos, quando houver). Devolve [{ id, label }] por código. */
  planosDaTela() {
    const d = this.dados, R = this.R();
    if (!d || !R) return [];
    const nomes = new Map();
    const add = (pl, n) => { const k = String(pl == null ? "" : pl).replace(/\D/g, ""); if (!k || (cfg.planosFora && cfg.planosFora.indexOf(k) >= 0)) return; if (!nomes.has(k) || (!nomes.get(k) && n)) nomes.set(k, n || ""); };
    d.nfc.concat(d.refL).forEach((l) => add(l.plano, l.plano_nome));
    (d.real.alocacoes || []).forEach((a) => add(a.plano, a.nome));
    const grupos = {};
    (R.grupos() || []).forEach((g) => { if (g && g.id) grupos[g.id] = g; });
    const permitidos = this.gruposDaTela(Object.values(grupos)).map((g) => String(g.id));
    const escolhidos = (this.grupos || []).filter((x) => x !== "__nenhum__");
    const sel = new Set(escolhidos.length ? escolhidos.filter((x) => permitidos.indexOf(x) >= 0) : permitidos);
    const dentro = (gid) => { let g = gid, n = 0; while (g && n++ < 20) { if (sel.has(String(g))) return true; g = (grupos[g] || {}).parentId; } return false; };
    const contaOk = (this.dados.tipo === "RECEITAS") ? /^1/ : /^2/;
    return [...nomes.entries()].filter(([pl]) => contaOk.test(pl) && dentro(R.grupoDe(pl)))
      .sort((x, y) => x[0].localeCompare(y[0], "pt-BR", { numeric: true }))
      .map(([pl, n]) => ({ id: pl, label: `${pl} - ${n || ""}`.trim() }));
  },

  /** Troca o texto do botão de um MlEmpresaFilter (ex.: "Todos" → "Todos os planos"). */
  rotuloFiltro(html, texto) {
    return html.replace(/(<button type="button" class="ml-emp-filter-btn"[^>]*>\s*<span title=")[^"]*(">)[^<]*(<\/span>)/, (m, a, b, c) => a + this.esc(texto) + b + this.esc(texto) + c);
  },

  /** Barra de filtros da tela por área (10/12/2026, pedido do Marcelo): uma frase com departamento, período, plano,
   * o que ver e com o que comparar; Diretoria, Empresa, Grupo e Empreendimento numa sanfona; etiquetas com ×. */
  htmlFiltrosArea(o) {
    const C = this.C(), ano = Number(this.ano), d = this.dados;
    const esc = (x) => this.esc(x);
    const mesesMin = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    const curto = (v) => { const m = String(v || "").match(/(\d+)\s*\+\s*(\d+)/); return m ? `${m[1]}+${m[2]}` : C.rotuloVersao(v, "forecast"); };
    // departamento (uma escolha, com busca)
    // acesso por departamento (10/12/2026): a lista só traz os departamentos da pessoa; com um só, o campo fica travado
    const perm = this.deptsPermitidos();
    const depsAtivos = (this.cadDep && this.cadDep.departamentos || []).filter((x) => x.ativo !== false && (!perm || perm.indexOf(String(x.id)) >= 0)).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    const rotTodos = perm ? "Todos os meus" : "Todos os departamentos";
    const nomeDep = this.dept && this.dept !== "TODOS" ? ((depsAtivos.find((x) => String(x.id) === String(this.dept)) || {}).nome || rotTodos) : rotTodos;
    const depHtml = perm && depsAtivos.length === 1
      ? `<span class="oaf-fake" style="color:#0f172a;background:#f1f5f9" title="Você vê só o seu departamento (cadastro de Departamentos)">${esc(depsAtivos[0].nome)}</span>`
      : window.MlSelectUnico ? window.MlSelectUnico.html({ id: NOME + "-dep", items: depsAtivos.map((x) => ({ id: String(x.id), label: x.nome })), selectedId: this.dept && this.dept !== "TODOS" ? String(this.dept) : "TODOS", todos: { id: "TODOS", label: rotTodos }, semId: true, semSeta: true, placeholder: "Digite o departamento", largura: `calc(${Math.max(12, nomeDep.length)}ch + 48px)` }) : "";
    // remodelagem (12/12/2026, imagens aprovadas pelo Marcelo): ano único; período YTD/YTG/FY ou meses (um tira o outro)
    const anoSel = `<select class="oaf-sel" title="Ano" onchange="${NOME}.setAno(this.value)">${this.anosLista().map((x) => `<option value="${x}" ${String(x) === String(this.ano) ? "selected" : ""}>${x}</option>`).join("")}</select>`;
    const msSel = this.mesesSel();
    let mesHtml = "";
    if (window.MlEmpresaFilter) {
      mesHtml = window.MlEmpresaFilter.html({ id: NOME + "-mes", label: "Mês", items: mesesMin.map((m, i) => ({ id: String(i + 1), label: `${m}/${String(ano).slice(2)}${i + 1 <= (this.dados ? Number(this.dados.corte) || 0 : 0) ? " · fechado" : i + 1 <= (this.dados ? this.corteTela() : 0) ? " · pago, não fechado" : ""}` })), keepOrder: true, selectedIds: msSel ? msSel.map(String) : [], open: !!this.mesAberto, query: "", emptyMeansAll: false });
      mesHtml = this.rotuloFiltro(mesHtml, msSel ? (msSel.length ? this.rotMeses(msSel) : "Nenhum mês") : "Mês");
      if (msSel) mesHtml = `<span class="oaf-mes-on">${mesHtml}</span>`;
    }
    const segB = (on, t, js, extra) => `<button type="button" class="${on ? "on" : ""}" ${extra || ""} onclick="${js}">${t}</button>`;
    const perSeg = `<span class="oan-seg oaf-seg" title="YTD = janeiro até o último mês fechado; YTG = os meses seguintes; FY = o ano inteiro">${["ytd", "ytg", "fy"].map((p) => segB(!msSel && this.per === p, p.toUpperCase(), `${NOME}.setPer('${p}')`)).join("")}</span>`;
    const temFc = this.temForecast(), rotFc = this.rotForecast();
    const modoSeg = `<span class="oan-seg oaf-seg">${segB(this.modoA !== "forecast", "Orçado", `${NOME}.setModoA('orcado')`, `title="Orçado × Realizado: o realizado e a variação só nos meses fechados"`)}${segB(this.modoA === "forecast", `Forecast${rotFc ? ` <small>${esc(rotFc)}</small>` : ""}`, `${NOME}.setModoA('forecast')`, temFc ? `title="Forecast ${esc(rotFc)} (a ${this.versaoA ? "versão escolhida" : "versão mais recente do ano"}): meses fechados = realizado, meses seguintes = forecast; comparado com o orçado"` : `disabled title="Ainda não há forecast de ${ano}"`)}</span>`;
    const vsA = this.C().versoesForecast(this.cabs.forecasts || [], ano, [this.tipo]);
    const verSel = this.modoA === "forecast" && vsA.length > 1 ? `<select class="oaf-sel oaf-ver" title="Versão do forecast: a mais recente ou uma anterior, para ver os cenários do ano. Numa versão anterior, o realizado vai até o corte dela e, depois, o forecast dela." onchange="${NOME}.setVersaoA(this.value)">${vsA.map((v, i) => `<option value="${esc(v.descricao)}" ${(this.versaoA || vsA[0].descricao) === v.descricao ? "selected" : ""}>${esc(this.C().rotuloVersao(v.descricao, "forecast").replace(/^Forecast\s*[-—]\s*/, ""))}${i === 0 ? " (atual)" : ""}</option>`).join("")}</select>` : "";
    const unidSeg = `<span class="oan-seg oaf-seg" title="Só muda a exibição dos valores">${segB(this.unid !== "mi", "Mil", `${NOME}.setUnid('mil')`)}${segB(this.unid === "mi", "Milhões", `${NOME}.setUnid('mi')`)}</span>`;
    const antSw = `<label class="moura-switch oaf-ant" title="Mostra o realizado de ${ano - 1} nos mesmos meses do período, só como valor (sem variação)"><input type="checkbox" ${this.comAnt ? "checked" : ""} onchange="${NOME}.setComAnt(this.checked)"><span class="moura-switch-track" aria-hidden="true"></span><span class="moura-switch-text">Comparar com ${ano - 1}${this.carregandoAnt ? " · lendo…" : ""}</span></label>`;
    // plano financeiro (vários, com busca, Marcar todos e Limpar)
    let plHtml = `<span class="oaf-fake">Todos os planos</span>`;
    if (d && window.MlEmpresaFilter) {
      const itens = this.planosDaTela(), sel = (this.planos || []).filter((x) => x !== "__nenhum__");
      plHtml = window.MlEmpresaFilter.html({ id: NOME + "-pl", label: "Plano financeiro", items: itens, keepOrder: true, selectedIds: this.planos.length ? this.planos : itens.map((x) => x.id), open: !!this.plAberto, query: this.plBusca || "", emptyMeansAll: true, nouns: { singular: "plano", plural: "planos", noMatch: "Nenhum plano com esse código ou nome." } });
      const txt = !this.planos.length ? "Todos os planos" : this.planos[0] === "__nenhum__" ? "Nenhum plano" : sel.length === 1 ? ((itens.find((x) => x.id === sel[0]) || { label: sel[0] }).label) : `${sel.length} planos`;
      plHtml = this.rotuloFiltro(plHtml, txt);
    }
    // sanfona: diretoria, empresa, grupo, empreendimento
    const diretorias = this.diretoriasPermitidas();
    const dirHtml = window.MlEmpresaFilter ? this.rotuloFiltro(window.MlEmpresaFilter.html({ id: NOME + "-dir", label: "Diretoria", items: diretorias.map((x) => ({ id: x, label: x })), keepOrder: true, selectedIds: this.diretorias.length ? this.diretorias : diretorias.slice(), open: !!this.dirAberto, query: this.dirBusca || "", emptyMeansAll: true, nouns: { singular: "diretoria", plural: "diretorias", noMatch: "Nenhuma diretoria com esse nome." } }),
      !this.diretorias.length ? "Todas" : this.diretorias[0] === "__nenhum__" ? "Nenhuma" : this.diretorias.length === 1 ? this.diretorias[0] : `${this.diretorias.length} diretorias`) : "";
    const fake = (rot) => `<div class="ml-emp-filter-label">${rot}</div><div class="oaf-fake oaf-fake-larga">Todos</div>`;
    // etiquetas dos filtros ativos
    const chips = [];
    const chip = (campo, id, txt) => chips.push(`<button type="button" class="oaf-chip" title="Tirar este filtro" onclick="${NOME}.tirarFiltro('${campo}', ${esc(JSON.stringify(String(id)))})">${esc(txt)} <span aria-hidden="true">×</span></button>`);
    const ok = (l) => (l || []).filter((x) => x !== "__nenhum__" && x !== "__nenhuma__");
    if (d) {
      const pls = this.planosDaTela();
      ok(this.planos).forEach((id) => chip("planos", id, "Plano: " + ((pls.find((x) => x.id === id) || { label: id }).label)));
    }
    ok(this.diretorias).forEach((id) => chip("diretorias", id, "Diretoria: " + id));
    ok(this.empresas).forEach((id) => chip("empresas", id, `Empresa: ${id} - ${String((window.OrionFiltros && window.OrionFiltros.nomeEmpresa(id)) || "").toUpperCase()}`));
    if (d) {
      const R = this.R(), gr = {};
      (R.grupos() || []).forEach((g) => { if (g && g.id) gr[g.id] = g; });
      ok(this.grupos).forEach((id) => { const g = gr[id] || {}; chip("grupos", id, "Grupo: " + `${g.code || g.codigo || ""} ${g.name || g.nome || id}`.trim()); });
    }
    const nomesCc = (this.cadDep && this.cadDep.nomesCc) || {};
    ok(this.ccs).forEach((id) => chip("ccs", id, `Empreendimento: ${id} - ${nomesCc[id] || this.nomeCc(id) || ""}`.trim()));
    const nMais = ok(this.diretorias).length + ok(this.empresas).length + ok(this.grupos).length + ok(this.ccs).length;
    const atualizar = `<button type="button" class="btn btn-primary cc-atualizar oaf-atualizar" title="Ler de novo" ${this.carregando ? "disabled" : ""} onclick="${NOME}.calcular()"><i data-lucide="refresh-cw"></i> ${this.carregando ? "Atualizando…" : "Atualizar"}</button>`;
    // Resumo (11/12/2026): com a sanfona fechada, "Mais filtros" vira um botão ao lado de Atualizar (tela mais baixa)
    const maisCompacto = this.aba === "resumo" && !this.maisAberto;
    const maisBtn = maisCompacto ? `<button type="button" class="btn btn-outline oaf-mais" onclick="${NOME}.alternarMais()" title="${this.ehAdmin() ? "Diretoria · " : ""}Empresa · Grupo · Empreendimento">▸ Mais filtros${nMais ? ` <span class="oaf-badge">${nMais}</span>` : ""}</button>` : "";
    return `<div class="oaf">
      <div class="oaf-topo">
        <div class="oaf-frase">
          <div class="oaf-linha"><span class="oaf-w">Área</span>${this.htmlAreaLivre ? this.htmlAreaLivre() : depHtml}<span class="oaf-w">Ano</span>${anoSel}<span class="oaf-w">Plano financeiro</span>${plHtml}<span class="oaf-w">·</span>${modoSeg}${verSel}</div>
          <div class="oaf-linha"><span class="oaf-w">Visão</span><select class="oaf-sel" title="Individual = cheio (100% da empresa); Consolidada = MLDU (% de consolidação do cadastro de Empresas)" onchange="${NOME}.setVisao(this.value)"><option value="individual" ${this.visao !== "consolidada" ? "selected" : ""}>Individual</option><option value="consolidada" ${this.visao === "consolidada" ? "selected" : ""}>Consolidada</option></select><span class="oaf-w">·</span>${unidSeg}<span class="oaf-w">·</span>${antSw}</div>
        </div>
        <div class="oaf-acao">${window.OrionAnaliseIA && d ? window.OrionAnaliseIA.botao() : ""}${maisBtn}${atualizar}</div>
      </div>
      ${maisCompacto ? "" : `<div class="oaf-sanf">
        <button type="button" class="oaf-sanf-cab" onclick="${NOME}.alternarMais()" aria-expanded="${this.maisAberto ? "true" : "false"}"><span class="oaf-seta">${this.maisAberto ? "▾" : "▸"}</span><b>Mais filtros</b><span>${this.ehAdmin() ? "Diretoria · " : ""}Empresa · Grupo · Empreendimento</span>${nMais ? `<span class="oaf-badge">${nMais} ativo${nMais > 1 ? "s" : ""}</span>` : ""}</button>
        ${this.maisAberto ? `<div class="oaf-sanf-corpo">
          ${this.ehAdmin() ? `<div class="oaf-campo">${dirHtml}</div>` : ""}
          <div class="oaf-campo" id="oan-emp">${o.empSlot || fake("Empresa")}</div>
          <div class="oaf-campo">${d ? o.grpHtml : fake("Grupo")}</div>
          <div class="oaf-campo">${d ? o.ccHtml : fake("Empreendimento")}</div>
        </div>` : ""}
      </div>`}
      ${chips.length ? `<div class="oaf-chips"><span class="oaf-chips-t">Filtros ativos:</span>${chips.join("")}<button type="button" class="oaf-limpar" onclick="${NOME}.limparFiltros()">Limpar filtros</button></div>` : ""}
    </div>`;
  },

  /** Liga os campos da barra da tela por área depois de cada render. */
  ligarFiltrosArea() {
    if (window.lucide && typeof window.lucide.createIcons === "function") { try { window.lucide.createIcons(); } catch (e) { /* sem ícone */ } }
    if (window.MlSelectUnico && document.getElementById(NOME + "-dep")) {
      window.MlSelectUnico.bind(NOME + "-dep", { onSelect: (id) => { if (String(id) !== String(this.dept)) this.set("dept", String(id)); } });
    }
    if (this.ligarAreaLivre) this.ligarAreaLivre(); // tela por área: Área com várias escolhas (16/12/2026)
    const multi = (sufixo, campo, aberto, busca, todos, aoMudar) => {
      if (!window.MlEmpresaFilter || !document.getElementById(NOME + sufixo)) return;
      const atuais = () => (this[campo].length ? this[campo].slice() : todos.slice());
      const fixa = (l) => { const v = l.length >= todos.length ? [] : l; if (aoMudar) return aoMudar(v); this[campo] = v; this.abertos = {}; this.render(); };
      window.MlEmpresaFilter.bind(NOME + sufixo, {
        toggleOpen: () => { this[aberto] = !this[aberto]; this.render(); },
        close: () => { this[aberto] = false; setTimeout(() => this.render(), 0); },
        setQuery: (q) => { this[busca] = q; this.render(); this.focarBusca(NOME + sufixo); },
        toggleId: (id, on) => {
          const l = atuais().filter((x) => x !== "__nenhum__" && x !== String(id));
          if (on) l.push(String(id));
          fixa(l.length ? l : ["__nenhum__"]);
        },
        selectAll: () => fixa(todos.slice()),
        selectNone: () => fixa(["__nenhum__"])
      });
    };
    if (window.MlEmpresaFilter && document.getElementById(NOME + "-ano")) {
      const todosAnos = this.anosLista().map(String);
      const muda = (l) => { this.anos = l; this.guardarPrefs(); this.calcular(); };
      window.MlEmpresaFilter.bind(NOME + "-ano", {
        toggleOpen: () => { this.anoAberto = !this.anoAberto; this.render(); },
        close: () => { this.anoAberto = false; setTimeout(() => this.render(), 0); },
        setQuery: (q) => { this.anoBusca = q; this.render(); this.focarBusca(NOME + "-ano"); },
        toggleId: (id, on) => {
          const l = this.resolverAnos().sel.map(String).filter((x) => x !== String(id));
          if (on) l.push(String(id));
          muda(l); // nenhum marcado = ano atual sozinho
        },
        selectAll: () => muda(todosAnos.slice()),
        selectNone: () => muda([])
      });
    }
    // Mês (remodelagem, 12/12/2026): escolher meses tira o YTD/YTG/FY; nenhum mês escolhido = volta ao período
    if (window.MlEmpresaFilter && document.getElementById(NOME + "-mes")) {
      const fixaM = (l) => { const u = [...new Set(l.map(String))].filter((x) => Number(x) >= 1 && Number(x) <= 12).sort((a, b) => a - b); this.meses = u.length >= 12 ? [] : u; if (u.length >= 12) this.per = "fy"; this.abertos = {}; this.render(); };
      window.MlEmpresaFilter.bind(NOME + "-mes", {
        toggleOpen: () => { this.mesAberto = !this.mesAberto; this.render(); },
        close: () => { this.mesAberto = false; setTimeout(() => this.render(), 0); },
        setQuery: () => {},
        toggleId: (id, on) => { const l = (this.mesesSel() || []).map(String).filter((x) => x !== String(id)); if (on) l.push(String(id)); fixaM(l); },
        selectAll: () => fixaM(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"]),
        selectNone: () => fixaM([])
      });
    }
    if (this.dados) multi("-pl", "planos", "plAberto", "plBusca", this.planosDaTela().map((x) => x.id));
    const diretorias = this.diretoriasPermitidas();
    multi("-dir", "diretorias", "dirAberto", "dirBusca", diretorias, (v) => this.set("diretorias", v));
  },

  render() {
    const root = this.root();
    if (!root) return;
    if (window.OrionFiltros) window.OrionFiltros.estilosGrade();
    if (!this.C()) { root.innerHTML = `<div style="padding:12px;color:#991b1b">Arquivo de cálculo não carregou. Recarregue a página.</div>`; return; }
    if (cfg.grupoPermitido && this.semAcesso) {
      root.innerHTML = `<div style="padding:18px 20px;border:1px solid #fde68a;background:#fffbeb;color:#92400e;border-radius:12px;font-size:0.9rem"><b>Seu usuário não está em nenhum departamento.</b><br>Peça à Controladoria para incluir seu e-mail no cadastro de Departamentos. Esta tela mostra só os números do seu departamento.</div>`;
      return;
    }
    // abas novas (15/12/2026, orion-analise-abas.js): Resumo, Por área… desenham sozinhas; a Análise livre segue aqui
    if (cfg.grupoPermitido && typeof this.renderAbas === "function" && this.renderAbas(root)) return;
    const C = this.C();
    const todos = (this.cabs.orcamentos || []).concat(this.cabs.forecasts || []);
    const anos = [...new Set(todos.map((c) => c.ano))].sort((a, b) => b - a);
    if (!anos.length) anos.push(Number(this.ano));
    const cad = this.cadDep || {};
    const diretorias = [...new Set((cad.departamentos || []).map((d) => d.diretoria).filter(Boolean))].sort();
    const deps = (cad.departamentos || []).filter((d) => !this.diretoria || d.diretoria === this.diretoria).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    const vs = C.versoesForecast(this.cabs.forecasts || [], this.ano, [this.tipo]);
    const corte = this.corteAtual();
    const op = (v, t, sel) => `<option value="${this.esc(v)}" ${String(v) === String(sel) ? "selected" : ""}>${this.esc(t)}</option>`;
    const R = this.R();
    const grupos = this.dados && R ? this.gruposDaTela(R.grupos() || []).filter((g) => g && g.id && g.type !== "formula").slice().sort((a, b) => `${a.code || ""} ${a.name || ""}`.trim().localeCompare(`${b.code || ""} ${b.name || ""}`.trim(), "pt-BR", { numeric: true })) : [];
    const ccsDados = this.dados ? [...new Set(this.dados.nfc.concat(this.dados.refL).map((l) => String(l.cc).replace(/\D/g, "")))].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })) : [];
    const nomesCc = cad.nomesCc || {};
    const empSlot = this.dados && window.MlEmpresaFilter ? window.MlEmpresaFilter.html({ id: NOME + "-emp", label: "Empresa", items: this.dados.empresas.map((id) => ({ id: String(id), label: `${id} - ${String(window.OrionFiltros.nomeEmpresa(id) || "").toUpperCase()}` })), selectedIds: this.empresas.length ? this.empresas : this.dados.empresas.map(String), open: !!this.empAberto, query: this.empBusca || "", emptyMeansAll: true }) : "";
    const seg = (campo, v, t, atual) => `<button type="button" class="btn ${atual === v ? "btn-primary" : "btn-secondary"}" onclick="${NOME}.set('${campo}', '${v}')">${t}</button>`;
    const nomeT = this.tipo === "RECEITAS" ? "Receita" : "Despesa";
    const a = this.dados ? this.montar() : null;
    const grpHtml = `${this.dados && window.MlEmpresaFilter ? window.MlEmpresaFilter.html({ id: NOME + "-grp", label: "Grupo", items: grupos.map((g) => ({ id: String(g.id), label: `${g.code || g.codigo || ""} ${g.name || g.nome || g.id}`.trim() })), selectedIds: this.grupos.length ? this.grupos : grupos.map((g) => String(g.id)), open: !!this.grpAberto, query: this.grpBusca || "", emptyMeansAll: true }) : `<label class="ml-emp-filter-label">Grupo</label><div class="ofg-fake">Todos · calcule para filtrar</div>`}`;
    const ccHtml = `${this.dados && window.MlEmpresaFilter ? window.MlEmpresaFilter.html({ id: NOME + "-cc", label: "Empreendimento", items: ccsDados.map((c) => ({ id: c, label: `${c} - ${nomesCc[c] || this.nomeCc(c) || ""}` })), selectedIds: this.ccs.length ? this.ccs : ccsDados.slice(), open: !!this.ccAberto, query: this.ccBusca || "", emptyMeansAll: true, nouns: { singular: "empreendimento", plural: "empreendimentos", noMatch: "Nenhum empreendimento com esse nome." } }) : this.dados ? `<label class="ml-emp-filter-label">Empreendimento</label><select class="idx-select" onchange="${NOME}.set('ccs', this.value ? [this.value] : [])">${op("", "Todos", this.ccs[0] || "")}${ccsDados.map((c) => op(c, `${c} - ${nomesCc[c] || ""}`, this.ccs[0] || "")).join("")}</select>` : `<label class="ml-emp-filter-label">Empreendimento</label><div class="ofg-fake">Todos · calcule para filtrar</div>`}`;
    root.innerHTML = `
      ${cfg.grupoPermitido ? this.htmlAbasArea() : ""}
      ${cfg.grupoPermitido ? "" : `<div style="font-size:0.8rem;color:#475569;margin-bottom:10px">YTD real ${this.esc(this.ano)}, YTG forecast, FY contra ${this.base === "forecast" ? "forecast " + (Number(this.ano) + 1) : this.base === "orcamento_ano" ? "orçado " + this.esc(this.ano) + " (mesmo ano: realizado × orçado de jan até o corte; forecast × orçado no restante)" : "orçado " + (Number(this.ano) + 1)}. Cheio e MLDU lado a lado. ${nomeT} positiva.${cfg.grupoPermitido ? " Só os grupos 04 Custos e 05 Despesas da Visão DFC." : ""}</div>`}
      ${cfg.grupoPermitido ? this.htmlFiltrosArea({ anos, deps, vs, corte, grupos, ccsDados, empSlot, grpHtml, ccHtml }) : `
      <div class="ofg">
        <div class="ofg-sec">O que analisar</div>
        ${cfg.tipoFixo ? "" : `<div class="ofg-f"><label class="ml-emp-filter-label">Tipo</label><select class="idx-select" onchange="${NOME}.set('tipo', this.value)">${op("DESPESAS", "Despesas", this.tipo)}${op("RECEITAS", "Receitas", this.tipo)}</select></div>`}
        <div class="ofg-f"><label class="ml-emp-filter-label">Diretoria</label><select class="idx-select" onchange="${NOME}.set('diretoria', this.value)">${op("", "Todas", this.diretoria)}${diretorias.map((x) => op(x, x, this.diretoria)).join("")}</select></div>
        <div class="ofg-f"><label class="ml-emp-filter-label">Departamento</label><select class="idx-select" onchange="${NOME}.set('dept', this.value)">${op("TODOS", "Todos", this.dept)}${deps.map((d) => op(d.id, d.nome, this.dept)).join("")}</select></div>
        <div class="ofg-f" id="oan-emp">${empSlot || `<label class="ml-emp-filter-label">Empresa</label><div class="ofg-fake" title="A lista de empresas aparece depois de calcular">Todas · calcule para filtrar</div>`}</div>
        <div class="ofg-f">${grpHtml}</div>
        <div class="ofg-f">${ccHtml}</div>
        <div class="ofg-sec">Período e comparação</div>
        <div class="ofg-f"><label class="ml-emp-filter-label">Ano</label><select class="idx-select" onchange="${NOME}.set('ano', this.value)">${anos.map((x) => op(x, x, this.ano)).join("")}</select></div>
        <div class="ofg-f"><label class="ml-emp-filter-label">Corte YTD</label><select class="idx-select" onchange="${NOME}.set('corte', this.value)">${this.MESES.map((m, i) => op(i + 1, m.charAt(0) + m.slice(1).toLowerCase(), corte)).join("")}</select></div>
        <div class="ofg-f"><label class="ml-emp-filter-label">Comparar com</label><select class="idx-select" onchange="${NOME}.set('base', this.value)">${op("orcamento", "Orçado " + (Number(this.ano) + 1) + " (próximo ano)", this.base)}${op("forecast", "Forecast " + (Number(this.ano) + 1) + " (mesma versão)", this.base)}${op("orcamento_ano", "Orçado " + this.ano + " (mesmo ano)", this.base)}</select></div>
        <div class="ofg-f"><label class="ml-emp-filter-label">Versão do forecast</label><select class="idx-select" onchange="${NOME}.set('versao', this.value)">${vs.map((v, i) => op(v.descricao, this.C().rotuloVersao(v.descricao, "forecast"), this.versao || (i === 0 ? v.descricao : ""))).join("") || "<option>sem forecast</option>"}</select></div>
        <div class="ofg-acao"><button type="button" class="btn btn-primary" ${this.carregando || !this.cabs.forecasts ? "disabled" : ""} onclick="${NOME}.calcular()">${this.carregando ? "Calculando..." : "Calcular"}</button></div>
      </div>
      `}
      ${this.erro ? `<div style="padding:10px 14px;border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:8px;margin-bottom:12px">${this.esc(this.erro)}</div>` : ""}
      ${this.dados && this.dados.avisos.length ? `<div style="padding:8px 12px;border:1px solid #fde68a;background:#fffbeb;color:#92400e;border-radius:8px;margin-bottom:10px;font-size:0.78rem">${this.dados.avisos.map((x) => this.esc(x)).join("<br>")}</div>` : ""}
      ${this.carregando ? `<div style="text-align:center;padding:30px;color:#64748b;"><div class="spinner" style="margin:0 auto 15px;"></div><p>${this.esc(this.passo || "Calculando…")}</p></div>` : ""}
      ${a ? this.htmlCards(a) + (cfg.grupoPermitido ? "" : `<div style="font-size:0.7rem;color:#64748b;margin:-4px 0 8px">SEMÁFORO <span class="oan-dot" style="background:#cbd5e1"></span>Imaterial (&lt; R$ 5 mil) <span class="oan-dot" style="background:#10b981"></span>Favorável ou ≤ 5% <span class="oan-dot" style="background:#fbbf24"></span>Atenção (≤ 10%) <span class="oan-dot" style="background:#ef4444"></span>Acima do limite <span class="oan-dot" style="background:#0ea5e9"></span>Novo · Referência: ${this.esc(this.dados.refDesc)} · forecast ${this.esc(this.dados.versao || "—")} · ${this.dados.real.movimentos} movimentos do caixa${a.semGrupo && !cfg.grupoPermitido ? ` · <b style="color:#92400e">${a.semGrupo} linha(s) com conta sem grupo na Visão DFC: aparecem no grupo "99 FORA DA VISÃO DFC" (ajuste em Configurações gerais › Plano Financeiro e Visões)</b>` : ""}</div>`) + (cfg.grupoPermitido && this.aba === "resumo" ? this.htmlResumo(a) : this.htmlTabela(a)) : (this.carregando || cfg.grupoPermitido ? "" : `<div style="font-size:0.8rem;color:#64748b">Escolha os filtros e clique em Calcular. O realizado é lido do Sienge na hora (até o corte).</div>`)}`;
    if (this.dados && window.OrionFiltros) window.OrionFiltros.bind(this, NOME, this.dados.empresas);
    if (cfg.grupoPermitido) this.ligarFiltrosArea();
    root.classList.toggle("oan-res-on", !!cfg.grupoPermitido && this.aba === "resumo"); // cartões mais baixos no Resumo
    this.desenharGraficoMensal(); // gráfico mensal do Resumo (só desenha se o canvas estiver na tela)
    if (this.dados && window.MlEmpresaFilter && document.getElementById(NOME + "-cc")) {
      const todosCc = ccsDados.slice();
      const atuaisCc = () => (this.ccs.length ? this.ccs.slice() : todosCc.slice());
      const fixaCc = (l) => { this.ccs = l.length >= todosCc.length ? [] : l; this.cc = ""; this.abertos = {}; this.render(); };
      window.MlEmpresaFilter.bind(NOME + "-cc", {
        toggleOpen: () => { this.ccAberto = !this.ccAberto; this.render(); },
        close: () => { this.ccAberto = false; setTimeout(() => this.render(), 0); },
        setQuery: (q) => { this.ccBusca = q; this.render(); this.focarBusca(NOME + "-cc"); },
        toggleId: (id, on) => {
          const l = atuaisCc().filter((x) => x !== "__nenhum__" && x !== String(id));
          if (on) l.push(String(id));
          if (!l.length) { this.ccs = ["__nenhum__"]; this.abertos = {}; return this.render(); }
          fixaCc(l);
        },
        selectAll: () => fixaCc(todosCc.slice()),
        selectNone: () => { this.ccs = ["__nenhum__"]; this.abertos = {}; this.render(); }
      });
    }
    if (this.dados && window.MlEmpresaFilter && document.getElementById(NOME + "-grp")) {
      const todos = grupos.map((g) => String(g.id));
      const atuais = () => (this.grupos.length ? this.grupos.slice() : todos.slice());
      const fixa = (l) => { this.grupos = l.length >= todos.length ? [] : l; this.abertos = {}; this.render(); };
      window.MlEmpresaFilter.bind(NOME + "-grp", {
        toggleOpen: () => { this.grpAberto = !this.grpAberto; this.render(); },
        close: () => { this.grpAberto = false; setTimeout(() => this.render(), 0); },
        setQuery: (q) => { this.grpBusca = q; this.render(); this.focarBusca(NOME + "-grp"); },
        // marcar/desmarcar um grupo-pai marca/desmarca junto os filhos (05 DESPESAS › 05.01, 05.02…)
        toggleId: (id, on) => {
          const fam = new Set([String(id)]);
          let cresceu = true;
          while (cresceu) { cresceu = false; grupos.forEach((g) => { if (g.parentId != null && fam.has(String(g.parentId)) && !fam.has(String(g.id))) { fam.add(String(g.id)); cresceu = true; } }); }
          // desmarcar um filho tira também o pai (senão o pai continuaria trazendo o filho)
          const pais = new Set(); if (!on) { const by = {}; grupos.forEach((g) => { by[String(g.id)] = g; }); let pg = (by[String(id)] || {}).parentId, n = 0; while (pg != null && n++ < 20) { pais.add(String(pg)); pg = (by[String(pg)] || {}).parentId; } }
          const l = atuais().filter((x) => x !== "__nenhum__" && !fam.has(x) && !pais.has(x));
          if (on) fam.forEach((x) => l.push(x));
          if (!l.length) { this.grupos = ["__nenhum__"]; this.abertos = {}; return this.render(); }
          fixa(l);
        },
        selectAll: () => fixa(todos.slice()),
        selectNone: () => { this.grupos = ["__nenhum__"]; this.abertos = {}; this.render(); }
      });
    }
  }
};
}

window.criarOrionAnalise = criarOrionAnalise;
window.OrionAnaliseApp = criarOrionAnalise({ nome: "OrionAnaliseApp", root: "orion-analise-root" });
// Acompanhamento de orçamento por Área: a mesma tela, só com os grupos 04 (Custos) e 05 (Despesas) e o tipo fixo em Despesas
window.OrionAnaliseAreaApp = criarOrionAnalise({ nome: "OrionAnaliseAreaApp", root: "orion-analise-area-root", tipoFixo: "DESPESAS", grupoPermitido: (rotulo) => /^(0[45]|01\.04)(\.|\s|$)/.test(String(rotulo || "").trim()), planosFora: ["20708", "2020401", "21103"] }); // planosFora: grupo 04.01 Repasses terrenistas inteiro (Distribuição Lucro - Repasse, Repasses, Adiantamento a Parceiros) // 04 Custos, 05 Despesas, e 01.04 Distratos (11.01 Dividendos e 11.03 Aportes ficam fora, pedido do Marcelo)
