/* SDR › Painel do SDR (14/12/2026).
   - Empreendimentos com lote disponível hoje (estoque_comercial: D sem contrato, sem área bruta).
   - Toque no empreendimento: todos os lotes disponíveis, com o preço de tabela do CV (cvdw/unidades, a mesma leitura
     do Dashboard Comercial: ComercialApp.carregarUnidadesCV, guardada por dia).
   - Toque no lote: a tabela de preço vigente na competência e os planos do CV. Como a API do CV não tem endereço
     documentado para as tabelas, o Integra tenta os caminhos conhecidos (/api/cvcrm-proxy) e guarda o que respondeu;
     sem resposta, mostra as séries de pagamento do CV (seriestabeladepreco) e a tabela cadastrada no Integra
     (Comercial › Tabelas vigentes) para a competência.
   - Busca de cliente (CPF/CNPJ ou nome): score, veredito e histórico (mesma conta da Black list) e se o produto
     faz sentido para ele agora. */
(function () {
  const ROOT = "sdr-painel-root";
  const CH_CV = "integra-sdr-cv-tabelas-caminho";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // 15/12/2026: nome do empreendimento com as iniciais maiúsculas, mas II, III, IV… continuam em algarismo romano.
  const nomeEmp = (t) => String(t || "").toLowerCase().split(/(\s+|-)/).map((w, i) => {
    if (/^(i{1,3}|iv|vi{0,3}|ix|x{1,3})$/.test(w)) return w.toUpperCase();
    if (i > 0 && /^(da|das|de|do|dos|e)$/.test(w)) return w;
    return w.charAt(0).toUpperCase() + w.slice(1);
  }).join("");
  const so = (v) => String(v || "").replace(/\D/g, "");
  const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const num = (v, d) => (Number(v) || 0).toLocaleString("pt-BR", { maximumFractionDigits: d == null ? 2 : d });
  const norm = (x) => String(x || "").toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
  const BL = () => window.BlackListApp;
  const U = () => (BL() && BL().util) || {};
  const toast = (t, tipo) => (U().toast ? U().toast(t, tipo) : alert(t));
  const hojeYm = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); };
  const ymBr = (ym) => { const m = String(ym || "").match(/^(\d{4})-(\d{2})/); return m ? ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][Number(m[2]) - 1] + "/" + m[1] : String(ym || "—"); };
  const dataBr = (v) => { const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : String(v || ""); };
  const rotulo = (k) => String(k).replace(/_/g, " ").replace(/\bid\b/i, "id").replace(/^\w/, (c) => c.toUpperCase());
  const fone = (c) => {
    const l = Array.isArray(c && c.phones) ? c.phones : [];
    const ok = l.find((x) => x && (x.main === true || x.main === "true")) || l[0];
    const n = ok ? so(String(ok.areaCode || "") + String(ok.number || ok.phoneNumber || "")) : "";
    const d = n.length > 11 ? n.slice(-11) : n;
    return d.length === 11 ? d.replace(/(\d{2})(\d{5})(\d{4})/, "($1) $2-$3") : d.length === 10 ? d.replace(/(\d{2})(\d{4})(\d{4})/, "($1) $2-$3") : d;
  };
  // Mesma chave de unidade da leitura do CV (lib/cv-sienge-core.js chaveUnidade).
  const chaveUn = (u) => String(u || "").replace(/^Quadra-Lote:\s*/i, "").replace(/[\s-]+/g, "").toUpperCase();
  const ordemLote = (a, b) => String(a.nome).localeCompare(String(b.nome), "pt-BR", { numeric: true });

  // Caminhos tentados para as tabelas de preço do CV (o primeiro que devolver uma lista fica guardado).
  const CAMINHOS_CV = [
    "/v1/comercial/tabelasdepreco", "/v1/comercial/tabelas-de-preco", "/v1/comercial/tabelas_de_preco", "/v1/comercial/tabelas",
    "/v1/cadastros/tabelasdepreco", "/v1/cadastros/tabelas-de-preco", "/v1/cvdw/tabelas-de-preco", "/v1/cvdw/tabelas_de_preco", "/v1/cvdw/tabelasdepreco"
  ];

  // Centros de custo do tipo Incorporação (Financeiro › Centros de custo), lidos uma vez.
  let _incorp = null;
  const incorporacoes = async () => {
    if (_incorp) return _incorp;
    try { const r = await window.sb.from("centros_custo").select("id, tipo_cc").ilike("tipo_cc", "incorpora%"); _incorp = new Set(((r && r.data) || []).map((x) => String(x.id))); }
    catch (e) { _incorp = new Set(); }
    return _incorp;
  };
  const CSS = `
#${ROOT} { display: flex; flex-direction: column; gap: 14px; }
#${ROOT} .sp-cair-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(380px, 1fr)); gap: 12px; align-items: stretch; }
#${ROOT} .sp-cair-emp { border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; background: #f8fafc; }
#${ROOT} .sp-cair-cab { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 8px; min-height: 22px; }
#${ROOT} .sp-cair-cab b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
#${ROOT} .sp-cair-cab b { color: #0f172a; font-size: .9rem; }
#${ROOT} .sp-cair-cab small { color: #64748b; font-size: .75rem; white-space: nowrap; }
#${ROOT} .sp-cair-int { display: inline-block; margin: 0; font-size: .72rem; font-weight: 700; color: #105436; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 999px; padding: 1px 8px; }
#${ROOT} .sp-cair-emp table { width: 100%; }
#${ROOT} .sp-cair-tr { cursor: pointer; }
#${ROOT} .sp-topo2 { display: flex; flex-direction: column; gap: 12px; }
#${ROOT} .sp-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
#${ROOT} .sp-kpi { text-align: left; border: 1px solid #d1e7dc; background: #f0f9f4; border-radius: 10px; padding: 10px 14px; cursor: pointer; display: flex; flex-direction: column; gap: 2px; }
#${ROOT} .sp-kpi:hover { border-color: #1b8253; }
#${ROOT} .sp-kpi b { font-size: 1.5rem; color: #105436; line-height: 1.1; }
#${ROOT} .sp-kpi span { font-size: .78rem; color: #475569; }
#${ROOT} .sp-kpi.urg { background: #fff7ed; border-color: #fed7aa; } #${ROOT} .sp-kpi.urg b { color: #c2410c; }
#${ROOT} .sp-kpi.esp { background: #f5f3ff; border-color: #ddd6fe; } #${ROOT} .sp-kpi.esp b { color: #5b21b6; }
#${ROOT} .sp-cidrow { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
#${ROOT} .sp-cidrow > span { font-size: .72rem; font-weight: 800; letter-spacing: .05em; text-transform: uppercase; color: #64748b; }
#${ROOT} .sp-topo2 .sp-fonte { margin: 0; font-size: .76rem; }
#${ROOT} .sp-cont { font-size: .78rem; font-weight: 600; color: #64748b; margin-left: 4px; }
#${ROOT} .sp-dica { font-size: .78rem; color: #64748b; }
#${ROOT} .sp-info { display: inline-flex; align-items: center; justify-content: center; width: 17px; height: 17px; border-radius: 50%; background: #e2e8f0; color: #334155; font-size: .7rem; font-weight: 800; cursor: help; vertical-align: middle; margin-left: 4px; }
#${ROOT} .sp-emp-cair { display: inline-block; margin-top: 7px; font-size: .7rem; font-weight: 700; color: #9a3412; background: #ffedd5; border-radius: 999px; padding: 1px 8px; }
#${ROOT} .sp-lotes-cab { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 8px; }
#${ROOT} .sp-lotes-cab h3 { margin: 0; }
#${ROOT} .sp-fechar-emp { padding: 3px 12px; font-size: .78rem; }
#${ROOT} .sp-cair-emp { min-width: 0; display: flex; flex-direction: column; }
#${ROOT} .sp-cair-tab td { vertical-align: middle; height: 34px; line-height: 20px; }
#${ROOT} .sp-cair-tab .sp-mot { display: block; width: fit-content; line-height: 20px; padding: 0 7px; transform: translateY(-2px); }
#${ROOT} .sp-vermais { align-self: flex-start; }
#${ROOT} .sp-cair-tab td:first-child { line-height: 1.2; }
#${ROOT} .sp-cair-tab { table-layout: fixed; width: 100%; }
#${ROOT} .sp-cair-tab th, #${ROOT} .sp-cair-tab td { padding: 6px 6px; overflow: hidden; }
#${ROOT} .sp-cair-tab th:nth-child(1) { width: 26%; } #${ROOT} .sp-cair-tab th:nth-child(2) { width: 27%; } #${ROOT} .sp-cair-tab th:nth-child(3) { width: 23%; } #${ROOT} .sp-cair-tab th:nth-child(4) { width: 24%; }
#${ROOT} .sp-cair-tab td { font-size: .8rem; white-space: nowrap; text-overflow: ellipsis; }
#${ROOT} .sp-cair-tab td:first-child { white-space: normal; }
#${ROOT} .sp-cair-tab .lr-selo { font-size: .66rem; margin-top: 2px; }
#${ROOT} .sp-mot { display: inline-block; vertical-align: middle; line-height: 1.5; max-width: 100%; overflow: hidden; text-overflow: ellipsis; font-size: .7rem; font-weight: 700; color: #334155; background: #f1f5f9; border-radius: 6px; padding: 1px 6px; }
#${ROOT} .sp-cair-fim { white-space: nowrap; text-align: right; }
#${ROOT} .sp-mais-int { display: inline-flex; align-items: center; justify-content: center; width: 17px; height: 17px; margin-left: 4px; border-radius: 50%; background: #105436; color: #fff; font-size: .8rem; font-weight: 800; opacity: .25; }
#${ROOT} .sp-cair-tr:hover .sp-mais-int { opacity: 1; }
#${ROOT} .sp-vermais { margin-top: 6px; border: 0; background: none; color: #105436; font-weight: 700; font-size: .8rem; cursor: pointer; padding: 2px 0; }
#${ROOT} .sp-vermais:hover { text-decoration: underline; }
@media (max-width: 1100px) { #${ROOT} .sp-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } #${ROOT} .sp-dois { grid-template-columns: minmax(0, 1fr); } }
#${ROOT} .sp-cair-tr:hover td { background: #f0fdf4; }
#${ROOT} .sp-lr-btn { margin-top: 10px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
#${ROOT} .sp-selo { display: inline-block; border-radius: 999px; padding: 1px 8px; font-size: .72rem; font-weight: 700; white-space: nowrap; }
#${ROOT} .sp-selo.v { background: #fee2e2; color: #991b1b; }
#${ROOT} .sp-selo.s { background: #ffedd5; color: #9a3412; }
#${ROOT} .sp-selo.t { background: #fef9c3; color: #854d0e; }
#${ROOT} .sp-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px 18px; box-shadow: 0 1px 3px rgba(15,23,42,.05); }
#${ROOT} .sp-card h3 { margin: 0 0 8px; font-size: 1rem; color: #105436; }
#${ROOT} .sp-sub { color: #64748b; font-size: .82rem; margin: 0 0 10px; }
#${ROOT} .sp-busca { display: flex; gap: 8px; position: relative; }
#${ROOT} .sp-busca input { flex: 1; }
#${ROOT} .sp-lista { position: absolute; top: 100%; left: 0; right: 120px; background: #fff; border: 1px solid #ccc; border-radius: 4px; box-shadow: 0 6px 16px rgba(0,0,0,.08); max-height: 240px; overflow: auto; z-index: 20; }
#${ROOT} .sp-lista div { padding: 8px 12px; font-size: .85rem; border-bottom: 1px solid #f3f4f6; cursor: pointer; }
#${ROOT} .sp-lista div:hover, #${ROOT} .sp-lista div.on { background: #f3f4f6; }
#${ROOT} .sp-topo { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; }
#${ROOT} .sp-topo > div:first-child { flex: 1 1 320px; } #${ROOT} .sp-topo .sp-busca { flex: 1 1 420px; }
#${ROOT} .sp-topo h3 { margin: 0; } #${ROOT} .sp-topo .sp-sub { margin: 2px 0 0; }
#${ROOT} .sp-cab { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
#${ROOT} .sp-cab h3 { margin: 0; }
#${ROOT} .sp-chips { display: flex; gap: 6px; flex-wrap: wrap; }
#${ROOT} .sp-chip { border: 1px solid #cbd5e1; background: #fff; border-radius: 999px; padding: 4px 11px; font-size: .78rem; cursor: pointer; color: #334155; }
#${ROOT} .sp-chip.on { background: #105436; border-color: #105436; color: #fff; }
#${ROOT} .sp-chip em { font-style: normal; font-weight: 800; margin-left: 3px; }
#${ROOT} .sp-emps { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 10px; }
#${ROOT} .sp-emp .sp-cid { display: block; font-size: .68rem; letter-spacing: .04em; text-transform: uppercase; color: #64748b; font-weight: 700; margin-top: 4px; }
#${ROOT} .sp-emp .sp-nome { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: .86rem; font-weight: 700; color: #0f172a; line-height: 1.25; min-height: 2.5em; }
#${ROOT} .sp-emp .sp-ft { margin-top: auto; padding-top: 6px; }
#${ROOT} .sp-emp .sp-cid b { display: inline; font-size: inherit; color: #105436; }
#${ROOT} .sp-emp .sp-emp-cair { align-self: flex-start; }
#${ROOT} .sp-emp .sp-emp-cair.vazio { visibility: hidden; }
#${ROOT} .sp-emp .sp-pb { height: 5px; border-radius: 99px; background: #e2e8f0; margin-top: 8px; overflow: hidden; }
#${ROOT} .sp-emp .sp-pb i { display: block; height: 100%; background: #1b8253; }
#${ROOT} .sp-emp .sp-ft { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; }
#${ROOT} .sp-dhero { background: linear-gradient(135deg, #105436, #1b8253); color: #fff; border-radius: 10px; padding: 12px 14px; margin: -2px 0 10px; }
#${ROOT} .sp-dhero h3 { color: #fff; margin: 0; font-size: 1.15rem; } #${ROOT} .sp-dhero small { opacity: .85; font-size: .78rem; }
#${ROOT} .sp-dhero .sp-kv { margin: 10px 0 0; } #${ROOT} .sp-dhero .sp-kv div span { color: #d1fae5; } #${ROOT} .sp-dhero .sp-kv div strong { color: #fff; font-size: 1.05rem; }
#${ROOT} .sp-dtopo { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
#${ROOT} .sp-mapa { display: inline-flex; align-items: center; gap: 5px; background: #fff; color: #105436; border: none; border-radius: 999px; padding: 4px 11px; font-size: .76rem; font-weight: 800; cursor: pointer; white-space: nowrap; }
#${ROOT} .sp-mapa:hover { background: #dcfce7; } #${ROOT} .sp-mapa svg { width: 14px; height: 14px; }
#${ROOT} .sp-mapa-info { font-size: .72rem; color: #d1fae5; white-space: nowrap; }
#${ROOT} .sp-lote b { display: flex; align-items: center; justify-content: space-between; gap: 4px; }
#${ROOT} .sp-lote .sp-lote-geo, #${ROOT} .sp-lote svg.sp-lote-geo { position: absolute; top: 7px; right: 7px; width: 10px; height: 10px; color: #94a3b8; opacity: .75; flex: none; }
#${ROOT} .sp-nota { background: #f8fafc; border: 1px solid #e2e8f0; color: #475569; border-radius: 8px; padding: 7px 10px; font-size: .78rem; }
#${ROOT} details.sp-mais summary { cursor: pointer; color: #105436; font-size: .8rem; font-weight: 700; margin-top: 8px; }
#${ROOT} .sp-lote span.sp-preco { display: inline-block; margin-top: 3px; background: #105436; color: #fff; border-radius: 999px; padding: 0 7px; font-size: .7rem; }
#${ROOT} .sp-lote.sem { background: #f8fafc; border-color: #e2e8f0; }
#${ROOT} .sp-emp { text-align: left; border: 1px solid #e2e8f0; background: #fff; border-radius: 10px; padding: 12px 14px; cursor: pointer; display: flex; flex-direction: column; justify-content: flex-start; align-items: stretch; min-height: 132px; }
#${ROOT} .sp-emp:hover { border-color: #1b8253; }
#${ROOT} .sp-emp.on { border: 2px solid #105436; background: #f0f9f4; }
#${ROOT} .sp-emp b { display: block; color: #0f172a; font-size: .9rem; }
#${ROOT} .sp-emp small { color: #64748b; }
#${ROOT} .sp-emp .sp-n { font-size: 1.4rem; font-weight: 800; color: #105436; }
#${ROOT} .sp-dois { display: grid; grid-template-columns: minmax(0, 1fr) minmax(360px, 460px); gap: 14px; align-items: start; }
#${ROOT} .sp-lotes { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 8px; max-height: 560px; overflow: auto; padding: 2px; }
#${ROOT} .sp-lote { position: relative; border: 1px solid #cfe3d8; background: #f0fdf4; border-radius: 8px; padding: 8px 10px; text-align: left; cursor: pointer; }
#${ROOT} .sp-lote b { display: block; font-size: .88rem; color: #0f172a; }
#${ROOT} .sp-lote small { display: block; color: #475569; font-size: .74rem; }
#${ROOT} .sp-lote.on { border: 2px solid #105436; background: #dcfce7; }
#${ROOT} .sp-lote .sp-preco { color: #105436; font-weight: 700; }
#${ROOT} .sp-det { position: sticky; top: 8px; }
#${ROOT} .sp-kv { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 14px; margin-bottom: 10px; }
#${ROOT} .sp-kv div span { display: block; font-size: .72rem; color: #64748b; text-transform: uppercase; font-weight: 700; }
#${ROOT} .sp-kv div strong { font-size: .98rem; color: #0f172a; }
#${ROOT} .sp-sec { border-top: 1px solid #e2e8f0; padding-top: 10px; margin-top: 10px; }
#${ROOT} .sp-sec h4 { margin: 0 0 6px; font-size: .88rem; color: #105436; }
#${ROOT} .sp-aviso { background: #fffbeb; border: 1px solid #fde68a; color: #92400e; border-radius: 8px; padding: 8px 10px; font-size: .8rem; }
#${ROOT} .sp-cli { display: grid; grid-template-columns: 220px 1fr; gap: 16px; }
#${ROOT} .sp-score { text-align: center; border-radius: 12px; padding: 14px; color: #fff; }
#${ROOT} .sp-score strong { display: block; font-size: 2.2rem; line-height: 1; }
#${ROOT} .sp-fit { border-radius: 10px; padding: 10px 12px; font-weight: 700; margin-bottom: 8px; }
#${ROOT} .sp-fit small { display: block; font-weight: 400; margin-top: 3px; }
#${ROOT} .sp-mot { margin: 4px 0 0; padding-left: 18px; font-size: .84rem; color: #334155; }
#${ROOT} .sp-filtro { display: flex; gap: 8px; align-items: center; margin-bottom: 10px; flex-wrap: wrap; }
#${ROOT} .sp-filtro input { max-width: 260px; }
@media (max-width: 1200px) { #${ROOT} .sp-dois, #${ROOT} .sp-cli { grid-template-columns: 1fr; } }
`;

  const App = {
    emps: null, empsErro: "", empSel: "", lotes: null, loteSel: "", qLote: "", kmz: {},
    tabCv: {}, tabInt: null, cli: null, cliRes: null, cliCarregando: false, sug: [], sugI: -1,

    raiz() { return document.getElementById(ROOT); },

    /* 22/12/2026: opcoes.aoVivo lê o estoque do CV agora (/api/cv-estoque?acao=ao-vivo); sem ele usa a última foto
       (rápida). As linhas do Sienge ficam guardadas: a atualização ao vivo não relê o estoque_comercial. */
    async carregarEmps(opcoes) {
      const op = opcoes || {};
      const por = {};
      if (!this._linhasSienge || op.releSienge) {
        const linhas = [];
        for (let de = 0; de < 40000; de += 1000) {
          const r = await window.sb.from("estoque_comercial").select("id, enterprise_name, enterprise_id, name, commercial_stock, area, rel_fin, quitado").order("id").range(de, de + 999);
          if (r.error) throw r.error;
          linhas.push(...(r.data || []));
          if (!r.data || r.data.length < 1000) break;
        }
        this._linhasSienge = linhas;
      }
      {
        const r = { data: this._linhasSienge };
        (r.data || []).forEach((l) => {
          if ((Number(l.area) || 0) >= 20000) return;
          const raw = String(l.commercial_stock || "").trim().toUpperCase();
          const rel = String(l.rel_fin || "").toLowerCase();
          const vendido = l.quitado === true || ["quitado", "adimplente", "inadimplente"].includes(rel) || raw === "T" || raw === "O";
          const id = String(l.enterprise_id || ""); if (!id) return;
          const e = por[id] || (por[id] = { id, nome: String(l.enterprise_name || id).replace(/\s+/g, " ").trim(), total: 0, lotes: [] });
          e.total++;
          if (!vendido && raw === "D") e.lotes.push({ id: String(l.id), nome: String(l.name || "").trim(), area: Number(l.area) || 0 });
        });
      }
      // 15/12/2026: o estoque vem do CV (unidades à venda na leitura do dia) e sai todo lote com reserva em andamento
      // no CV, para o SDR não oferecer lote que já está reservado. Empreendimento que não está no CV fica com o Sienge
      // (também sem os lotes reservados no CV).
      const [disp, res] = await Promise.all([
        fetch("/api/cv-estoque?acao=" + (op.aoVivo ? "ao-vivo" + (op.forcar ? "&forcar=1" : "") : "disponiveis"), { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch("/api/cv-estoque?acao=reservas", { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      ]);
      const resL = (res && Array.isArray(res.l)) ? res.l : [];
      const reserv = new Set(resL.map((x) => String(x[6] || "") + "|" + chaveUn(x[8])));
      // Reserva cujo código do empreendimento não é o do Sienge: casa pelo nome do empreendimento.
      const ids = new Set(Object.keys(por));
      const semId = resL.filter((x) => !ids.has(String(x[6] || ""))).map((x) => [norm(x[7]).replace(/[^A-Z0-9]+/g, " ").trim(), chaveUn(x[8])]).filter((x) => x[0].length > 4);
      const reservadoPorNome = (e, k) => { const n = norm(e.nome).replace(/[^A-Z0-9]+/g, " "); return semId.some(([en, uk]) => uk === k && (n.indexOf(en) >= 0 || en.indexOf(n.split(" ").slice(-3).join(" ")) >= 0)); };
      // 22/12/2026: leitura do CV sem nenhum lote à venda em nenhum empreendimento é leitura com defeito: fica o Sienge.
      const cvE = disp && disp.e && !disp.vazio && Object.values(disp.e).some((x) => x && Array.isArray(x.d) && x.d.length) ? disp.e : null;
      this.fonteCv = { disponiveis: cvE ? disp.em : null, aoVivo: !!(cvE && disp.aoVivo), lendo: !op.aoVivo, reservas: res && res.em ? res.em : null };
      Object.values(por).forEach((e) => {
        const c = cvE && cvE[e.id];
        if (c) {
          const siengeId = {}; e.lotes.forEach((l) => { siengeId[chaveUn(l.nome)] = l; });
          e.lotes = c.d.map(([k, nome]) => { const s0 = siengeId[k]; return { id: s0 ? s0.id : e.id + "|" + k, nome: nome || (s0 && s0.nome) || k, area: s0 ? s0.area : 0, cv: true }; });
          e.total = Math.max(e.total, c.t || 0);
        }
        e.lotes = e.lotes.filter((l) => { const k = chaveUn(l.nome); return !reserv.has(e.id + "|" + k) && !reservadoPorNome(e, k); });
        e.fonte = c ? "CV" : "Sienge";
      });
      // 14/12/2026: incorporação (tipo do centro de custo) não entra: o SDR só oferece lotes de loteamento.
      const incorp = await incorporacoes();
      this.emps = Object.values(por).filter((e) => e.lotes.length && !incorp.has(e.id)).sort((a, b) => b.lotes.length - a.lotes.length || a.nome.localeCompare(b.nome, "pt-BR"));
      this.emps.forEach((e) => e.lotes.sort(ordemLote));
      // 15/12/2026: loteamentos sem nenhum lote disponível (esgotados): são os que vão para a Fila de espera.
      // 22/12/2026: nome de todo empreendimento (centro de custo) para os cartões de "Lotes que podem cair".
      this.nomesEmp = {}; Object.values(por).forEach((e) => { this.nomesEmp[e.id] = e.nome; });
      this.empsEsgotados = Object.values(por).filter((e) => !e.lotes.length && !incorp.has(e.id)).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    },
    /* Nome do empreendimento no cartão: o da base de estoque pelo centro de custo; sem ele, "Centro de custo NNNNN". */
    nomeCair(g) {
      const id = String((g && g.empId) || "");
      const n = (this.nomesEmp && this.nomesEmp[id]) || (g && g.emp !== "Sem empreendimento" ? g.emp : "");
      return n ? (id && !String(n).includes(id) ? id + " · " : "") + nomeEmp(n) : (id ? "Centro de custo " + id : "Sem empreendimento");
    },
    empAtual() { return (this.emps || []).find((e) => e.id === this.empSel) || null; },
    cidadeDoEmp(e) { const p = String((e && e.nome) || "").split(" - "); return p.length > 1 ? p[0].trim() : ""; },

    /* Preço de tabela do CV por unidade (mesma leitura do Dashboard Comercial). */
    async precosCv() {
      const C = window.ComercialApp;
      if (!C || typeof C.carregarUnidadesCV !== "function") return null;
      if (!C.state.cvUnidades && !C._lendoUnCV) { try { await C.carregarUnidadesCV(); } catch (e) {} }
      for (let i = 0; i < 240 && C._lendoUnCV; i++) { await new Promise((ok) => setTimeout(ok, 500)); this.pintarCvProg(C.state.cvUnProg); }
      return C.state.cvUnidades || null;
    },
    pintarCvProg(p) { const el = document.getElementById("sp-cvprog"); if (el) el.textContent = "Lendo os preços no CV" + (p ? " (" + p + ")" : "") + "…"; },
    precoDe(e, l) {
      const m = this._cv; if (!m) return null;
      const x = m[e.id + "|" + norm(l.nome)];
      return x ? { valor: x[0], bloqueio: x[1] } : null;
    },

    /* KMZ do empreendimento (Cadastros › Mapas): lotes com coordenadas abrem no mapa, como o "Abrir Lote" da ficha. */
    async carregarKmz(id) {
      if (this.kmz[id] !== undefined) return;
      this.kmz[id] = null; // lendo
      let marcas = [];
      try { if (typeof window.loadKmzPlacemarks === "function") marcas = await window.loadKmzPlacemarks(id); } catch (e) { marcas = []; }
      this.kmz[id] = Array.isArray(marcas) ? marcas : [];
      if (this.empSel === id) this.render();
    },
    kmzDoLote(e, l) {
      const marcas = this.kmz[e.id];
      if (!marcas || !marcas.length || !l) return null;
      const memo = this._kmzMemo || (this._kmzMemo = {});
      const chave = e.id + "|" + l.id;
      if (chave in memo) return memo[chave];
      return (memo[chave] = this.kmzAcharLote(marcas, e, l));
    },
    kmzAcharLote(marcas, e, l) {
      const nk =window.normKmzLotKey || ((v) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, ""));
      const alvo = nk(l.nome), emp = nk(e.id);
      const exato = marcas.find((p) => { const k = nk(p.lot_name); return k === alvo || k === emp + alvo; });
      if (exato) return exato;
      return typeof window.kmzLotMatches === "function" ? (marcas.find((p) => window.kmzLotMatches(p.lot_name, l.nome, e.id)) || null) : null;
    },
    abrirLoteMapa(id) {
      const e = this.empAtual(); if (!e) return;
      const l = e.lotes.find((x) => x.id === id);
      const p = this.kmzDoLote(e, l);
      if (!p || typeof window.abrirLoteGoogleEarth !== "function") { toast("Este lote não está no mapa (KMZ) do empreendimento.", "warning"); return; }
      window.abrirLoteGoogleEarth(e.id + " - " + l.nome, p.coordinates, e.id);
    },

    async abrirEmp(id) {
      this.empSel = id; this.loteSel = ""; this.qLote = ""; this._tabsLote = null;
      this.carregarKmz(id);
      this.render();
      if (this._cv === undefined) {
        this._cv = null;
        const m = await this.precosCv();
        this._cv = m || null;
        this.render();
      }
    },

    /* Tabelas de preço do CV: tenta os caminhos conhecidos e guarda o que respondeu. */
    async lerJson(caminho, q) {
      const qs = Object.keys(q || {}).filter((k) => q[k] != null && q[k] !== "").map((k) => k + "=" + encodeURIComponent(q[k])).join("&");
      const r = await fetch("/api/cvcrm-proxy" + caminho + (qs ? "?" + qs : ""));
      let j = null; try { j = await r.json(); } catch (e) {}
      return { ok: r.ok, status: r.status, j };
    },
    listaDe(j) {
      if (!j) return null;
      if (Array.isArray(j)) return j;
      for (const k of ["dados", "data", "tabelas", "tabelasdepreco", "resultados", "itens"]) if (Array.isArray(j[k])) return j[k];
      return null;
    },
    doEmp(item, e) {
      const s = JSON.stringify(item || {}).toUpperCase();
      const ids = ["idempreendimento_int", "idempreendimento", "empreendimento_id", "codigointerno", "codigo_interno"].map((k) => item && item[k]).filter((v) => v != null).map(String);
      if (ids.includes(e.id)) return true;
      const nomeCurto = norm(String(e.nome).split(" - ").slice(1, -1).join(" - ") || e.nome);
      return nomeCurto.length > 4 && s.indexOf(nomeCurto) >= 0;
    },
    async tabelasCv(e) {
      if (this.tabCv[e.id]) return this.tabCv[e.id];
      const out = { tabelas: [], series: [], caminho: "", tentativas: [] };
      this.tabCv[e.id] = out;
      let caminhos = CAMINHOS_CV.slice();
      try { const g = localStorage.getItem(CH_CV); if (g) caminhos = [g].concat(caminhos.filter((c) => c !== g)); } catch (x) {}
      for (const c of caminhos) {
        try {
          const r = await this.lerJson(c, { idempreendimento_int: e.id, pagina: 1, registros_por_pagina: 500 });
          const l = r.ok ? this.listaDe(r.j) : null;
          out.tentativas.push(c + " → " + r.status + (l ? " (" + l.length + ")" : ""));
          if (l && l.length) {
            out.caminho = c;
            try { localStorage.setItem(CH_CV, c); } catch (x) {}
            const doEmp = l.filter((x) => this.doEmp(x, e));
            out.tabelas = this.vigentes(doEmp.length ? doEmp : []);
            out.total = l.length;
            break;
          }
        } catch (x) { out.tentativas.push(c + " → erro"); }
      }
      if (!out.tabelas.length) {
        try {
          const r = await this.lerJson("/v1/comercial/seriestabeladepreco", { pagina: 1, registros_por_pagina: 500 });
          out.series = (r.ok && this.listaDe(r.j)) || [];
        } catch (x) {}
      }
      console.info("[Painel SDR] tabelas do CV", out.caminho || "nenhum caminho respondeu", out.tentativas);
      return out;
    },
    /* Fica com as tabelas que valem hoje quando o CV manda as datas; sem datas, todas as ativas. */
    vigentes(l) {
      const hoje = new Date().toISOString().slice(0, 10);
      const data = (o, re) => { const k = Object.keys(o || {}).find((x) => re.test(x) && /^\d{4}-\d{2}-\d{2}/.test(String(o[x] || ""))); return k ? String(o[k]).slice(0, 10) : ""; };
      return l.filter((t) => {
        if (t && (t.ativo === false || t.ativo === "N" || t.ativa === "N" || /inativ/i.test(String(t.situacao || "")))) return false;
        const ini = data(t, /inicio|vigencia|validade_de|data_de/i), fim = data(t, /fim|validade_ate|data_ate|termino/i);
        return (!ini || ini <= hoje) && (!fim || fim >= hoje);
      });
    },

    /* Tabela vigente cadastrada no Integra (Comercial › Tabelas vigentes) para a competência. */
    async tabelaIntegra(e) {
      if (!this.tabInt) {
        try { this.tabInt = (await window.DadosEngenharia.tabela("tabelas_vigentes").listar()).filter((d) => d && d.id && String(d.id).charAt(0) !== "_"); } catch (x) { this.tabInt = []; }
      }
      const comp = hojeYm();
      const doEmp = this.tabInt.filter((t) => String(t.enterpriseId || "") === e.id);
      const doMes = doEmp.find((t) => String(t.competencia || "") === comp);
      if (doMes) return { t: doMes, mes: true };
      const ult = doEmp.filter((t) => String(t.competencia || "") <= comp).sort((a, b) => String(b.competencia).localeCompare(String(a.competencia)))[0];
      return ult ? { t: ult, mes: false } : null;
    },

    /** 16/12/2026: uma frase só sobre a origem dos lotes. */
    fonteTxt() {
      const f = this.fonteCv || {}, em = (d) => esc(new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }));
      const n = { CV: 0, Sienge: 0 }; (this.emps || []).forEach((e) => { n[e.fonte === "CV" ? "CV" : "Sienge"]++; });
      // 22/12/2026: estoque do CV ao vivo; enquanto lê, mostra a última foto.
      const quando = f.disponiveis ? (f.aoVivo ? ` · <b style="color:#166534">ao vivo</b> às ${esc(new Date(f.disponiveis).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }))}` : " (foto de " + em(f.disponiveis) + ")") : "";
      const lendo = f.lendo ? ` <span style="color:#64748b">· lendo o CV agora…</span>` : ` <a href="#" id="sp-atualizar-cv" style="font-weight:600">Atualizar</a>`;
      const origem = !n.Sienge ? `Lotes do <b>CV</b>${quando}`
        : !n.CV ? `Lotes do <b>Sienge</b> (${f.lendo ? "o CV ainda está sendo lido" : "o CV não respondeu agora"})`
        : `Lotes do <b>CV</b>${quando}; os marcados “Sienge” vêm do Sienge`;
      return origem + ", " + (f.reservas ? `já sem os lotes com reserva em andamento no CV` : `<b style="color:#b45309">reservas do CV não lidas: pode haver lote reservado na lista</b>`) + "." + lendo;

    },

    async abrirLote(id) {
      this.loteSel = id; this._tabsLote = null;
      const e = this.empAtual(); if (!e) return;
      // 16/12/2026: sem as tabelas vigentes (CV e Integra) no lote: o preço vem da unidade no CV.
      this.render();
    },

    /* ---------- Cliente ---------- */
    async sugerir(t) {
      const B = BL();
      if (!B || String(t || "").replace(/\s+/g, "").length < 3) { this.sug = []; this.pintarSug(); return; }
      try { this.sug = (await B.buscarNaBase(t)).slice(0, 12); } catch (e) { this.sug = []; }
      this.sugI = -1; this.pintarSug();
    },
    pintarSug() {
      const box = document.getElementById("sp-sug"); if (!box) return;
      const u = U();
      if (!this.sug.length) { box.hidden = true; box.innerHTML = ""; return; }
      box.hidden = false;
      box.innerHTML = this.sug.map((c, i) => `<div data-i="${i}" class="${i === this.sugI ? "on" : ""}">${esc(c.id)} - ${esc(c.name)}${u.doc && u.doc(c) ? " - " + esc(u.doc(c)) : ""}</div>`).join("");
      box.querySelectorAll("[data-i]").forEach((d) => { d.onmousedown = (ev) => { ev.preventDefault(); this.abrirCliente(this.sug[Number(d.dataset.i)]); }; });
    },
    async buscarCliente(t) {
      const d = so(t);
      if (d.length < 11 && String(t || "").replace(/\s+/g, "").length < 3) return toast("Digite o CPF/CNPJ ou pelo menos 3 letras do nome.", "warning");
      const B = BL();
      let L = [];
      try { if (B) L = await B.buscarNaBase(t); } catch (e) {}
      if (!L.length) {
        try {
          let q = window.sb.from("sienge_customers").select("id, name, cpf, cnpj");
          if (d.length === 11 || d.length === 14) q = q.or(`cpf.eq.${d},cnpj.eq.${d}`);
          else q = q.ilike("name", "%" + String(t).replace(/[%_,()]/g, " ").trim().replace(/\s+/g, "%") + "%").order("name").limit(12);
          const r = await q; if (r.error) throw r.error; L = r.data || [];
        } catch (e) { return toast("Não foi possível buscar: " + (e.message || e), "error"); }
      }
      if (!L.length) return toast("Nenhum cliente encontrado.", "warning");
      if (L.length === 1) return this.abrirCliente(L[0]);
      this.sug = L.slice(0, 12); this.sugI = 0; this.pintarSug();
    },
    async abrirCliente(c) {
      const B = BL();
      this.sug = []; this.pintarSug();
      if (!B) return toast("A Black list ainda não carregou. Atualize a página.", "error");
      this.cli = { id: String(c.id), name: c.name, cpf: c.cpf, cnpj: c.cnpj };
      this.cliRes = null; this.cliCarregando = true; this.render();
      try {
        if (!B.lista || !B.lista.em) { try { await B.carregarLista(); } catch (x) {} }
        const [d, cad] = await Promise.all([
          B.diagnosticoRapido(this.cli.id),
          window.sb.from("sienge_customers").select("phones, email, is_subjudice, cidade:addresses->0->>city, uf:addresses->0->>state").eq("id", this.cli.id).maybeSingle()
        ]);
        const k = (cad && cad.data) || {};
        this.cliRes = Object.assign({}, d, { fone: fone(k), email: k.email || "", cidade: k.cidade || "", uf: k.uf || "", subjudice: !!k.is_subjudice });
        if (U().guardarScore) U().guardarScore(this.cli.id, this.cli.name, d.score, d.nivel);
        await this.distanciaCliente();
      } catch (e) { this.cliRes = { erro: String(e.message || e) }; }
      this.cliCarregando = false; this.render();
    },
    /* Distância da cidade do cliente até a cidade do empreendimento escolhido (mesmo mapa da Reativação). */
    async distanciaCliente() {
      const R = window.SdrReativacaoApp, e = this.empAtual(), x = this.cliRes;
      if (!R || !e || !x || !x.cidade) { if (x) x.km = null; return; }
      try {
        const kC = norm(x.cidade) + "|" + norm(x.uf).slice(0, 2), kE = norm(this.cidadeDoEmp(e)) + "|SP";
        const g = await R.garantirGeo([kC, kE]);
        if (g[kC] && g[kE]) {
          const rad = (v) => v * Math.PI / 180, a = g[kC], b = g[kE];
          const h = Math.sin(rad(b[0] - a[0]) / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(rad(b[1] - a[1]) / 2) ** 2;
          x.km = 2 * 6371 * Math.asin(Math.sqrt(h));
        } else x.km = null;
      } catch (err) { x.km = null; }
    },
    /* Faz sentido oferecer agora? */
    encaixe() {
      const x = this.cliRes; if (!x || x.erro) return null;
      const e = this.empAtual();
      const lote = e && e.lotes.find((l) => l.id === this.loteSel);
      const preco = lote ? this.precoDe(e, lote) : null;
      if (x.nivel === "nao") return { cor: ["#b91c1c", "#fef2f2"], t: "Não oferecer agora", s: (x.principais || [])[0] || "Venda não recomendada pela regra da Black list." };
      const extra = [];
      if (x.km != null) extra.push("mora a " + Math.round(x.km) + " km de " + this.cidadeDoEmp(e));
      if (x.quitados) extra.push("já quitou " + x.quitados + " lote(s)");
      if (preco && preco.valor) extra.push("lote " + lote.nome + " por " + brl(preco.valor) + " na tabela do CV");
      if (x.nivel === "cautela") return { cor: ["#b45309", "#fffbeb"], t: "Oferecer com cautela", s: ((x.principais || [])[0] || "") + (extra.length ? " · " + extra.join(" · ") : "") };
      if (x.nivel === "novo") return { cor: ["#1d4ed8", "#eff6ff"], t: "Sem histórico de compra", s: "Não há contrato anterior para medir o score." + (extra.length ? " · " + extra.join(" · ") : "") };
      return { cor: ["#15803d", "#f0fdf4"], t: e ? "Faz sentido oferecer" + (lote ? " o lote " + lote.nome : " " + e.nome) : "Pode vender", s: extra.join(" · ") || "Score e histórico permitem a venda." };
    },

    /* ---------- Tela ---------- */
    htmlCliente() {
      const u = U(), c = this.cli, x = this.cliRes;
      if (!c) return "";
      if (this.cliCarregando) return `<div class="sp-card">${u.carregando ? u.carregando("sp-cload", "Consultando " + c.name + " no Sienge…", 40) : "Consultando…"}</div>`;
      if (!x || x.erro) return `<div class="sp-card"><div class="sp-aviso">Não consegui consultar o cliente: ${esc((x && x.erro) || "")}</div></div>`;
      const f = u.faixaSc ? u.faixaSc(x.score) : null;
      const cor = (u.COR || {})[x.nivel] || ["#334155", "#f8fafc", ""];
      const enc = this.encaixe();
      return `<div class="sp-card"><div style="display:flex;justify-content:space-between;gap:8px;align-items:center;"><h3 style="margin:0;">${esc(c.name)}</h3>
          <button type="button" class="btn btn-outline" onclick="SdrPainelApp.fecharCliente()">Limpar cliente</button></div>
        <p class="sp-sub">${esc(u.doc ? u.doc(c) : "")} · cód. ${esc(c.id)}${x.fone ? " · " + esc(x.fone) : ""}${x.email ? " · " + esc(x.email) : ""}${x.cidade ? " · " + esc(x.cidade) + (x.uf ? "/" + esc(x.uf) : "") : ""}</p>
        <div class="sp-cli">
          <div class="sp-score" style="background:${f ? f.cor : "#64748b"}"><span>Score interno ML</span><strong>${x.score == null ? "—" : esc(x.score)}</strong><span>${esc(f ? f.nome : "sem histórico")}</span></div>
          <div>
            ${enc ? `<div class="sp-fit" style="color:${enc.cor[0]};background:${enc.cor[1]};">${esc(enc.t)}<small>${esc(enc.s)}</small></div>` : ""}
            <div><b style="color:${cor[0]}">${cor[2] || ""} ${esc(x.veredito || "")}</b> · ${esc(u.lotesTxt ? u.lotesTxt(x) : "")}</div>
            ${(x.principais || []).length || (x.obs || []).length ? `<ul class="sp-mot">${(x.principais || []).concat(x.obs || []).concat(x.pendencias || []).slice(0, 6).map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : ""}
            ${!this.empSel ? `<p class="sp-sub" style="margin:8px 0 0;">Escolha um empreendimento e um lote abaixo para ver se o produto faz sentido para este cliente.</p>` : ""}
            <p class="sp-sub" style="margin:8px 0 0;"><a href="#" onclick="SdrPainelApp.abrirBlackList();return false;">Ver o diagnóstico completo ›</a></p>
          </div></div></div>`;
    },
    fecharCliente() { this.cli = null; this.cliRes = null; this.render(); },
    abrirBlackList() {
      const B = BL(), c = this.cli; if (!B || !c) return;
      // 15/12/2026: abre o diagnóstico completo num pop-up, sem sair do painel.
      if (typeof B.abrirPopup === "function") return B.abrirPopup(c);
      if (typeof window.switchTab === "function") window.switchTab("comercial-black-list", "Black list");
      setTimeout(() => { B.aba = "cliente"; B.abrir(c); }, 300);
    },

    htmlTabelaCv(cv) {
      if (!cv) return `<p class="sp-sub">Buscando a tabela no CV…</p>`;
      const prim = (o) => Object.keys(o || {}).filter((k) => o[k] != null && o[k] !== "" && typeof o[k] !== "object" && !/^(id|cpf|email|telefone)/i.test(k)).slice(0, 14);
      const arr = (o) => Object.keys(o || {}).find((k) => Array.isArray(o[k]) && o[k].length && typeof o[k][0] === "object");
      const val = (v, k) => (/valor|preco|taxa|juros|percent|desconto|entrada/i.test(k) && !isNaN(Number(v)) && String(v).trim() !== "") ? (/(taxa|juros|percent)/i.test(k) ? num(v) + "%" : brl(v)) : /^\d{4}-\d{2}-\d{2}/.test(String(v)) ? dataBr(v) : String(v);
      if (cv.tabelas.length) {
        return cv.tabelas.slice(0, 5).map((t) => {
          const nome = t.nome || t.titulo || t.tabela || t.descricao || "Tabela";
          const ks = prim(t).filter((k) => !/^(nome|titulo|tabela|descricao)$/i.test(k));
          const a = arr(t);
          const planos = a ? t[a] : [];
          const cols = planos.length ? Object.keys(planos[0]).filter((k) => typeof planos[0][k] !== "object").slice(0, 7) : [];
          return `<div style="margin-bottom:10px;"><b>${esc(nome)}</b>
            <div class="sp-sub" style="margin:2px 0 6px;">${ks.map((k) => esc(rotulo(k)) + ": " + esc(val(t[k], k))).join(" · ")}</div>
            ${planos.length ? `<div class="cc-scroll"><table class="cc-table"><thead><tr>${cols.map((k) => `<th>${esc(rotulo(k))}</th>`).join("")}</tr></thead>
              <tbody>${planos.slice(0, 30).map((p) => `<tr>${cols.map((k) => `<td>${esc(val(p[k], k))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : ""}</div>`;
        }).join("") + `<p class="sp-sub">Fonte: CV (${esc(cv.caminho)}).</p>`;
      }
      return `<div class="sp-nota">ℹ️ O CV não tem tabela vigente para este empreendimento: vale a tabela do Integra abaixo.</div>
        ${cv.series && cv.series.length ? `<details class="sp-mais"><summary>Séries de pagamento cadastradas no CV (${cv.series.length})</summary>
          <div class="cc-scroll"><table class="cc-table"><thead><tr><th>Série</th><th>Sigla</th></tr></thead><tbody>${cv.series.slice(0, 30).map((s) => `<tr><td>${esc(s.nome || s.descricao || "—")}</td><td>${esc(s.sigla || "—")}</td></tr>`).join("")}</tbody></table></div></details>` : ""}`;
    },
    htmlTabelaIntegra(ti) {
      if (ti === undefined) return "";
      if (!ti) return `<p class="sp-sub">Nenhuma tabela cadastrada no Integra para este empreendimento (Comercial › Tabelas vigentes).</p>`;
      const t = ti.t, P = Array.isArray(t.planos) ? t.planos : [];
      return `<p class="sp-sub" style="margin:0 0 6px;">Competência <b>${esc(ymBr(t.competencia))}</b>${ti.mes ? "" : " · <span style=\"color:#b45309\">última cadastrada: não há tabela para " + esc(ymBr(hojeYm())) + "</span>"}</p>
        ${P.length ? `<div class="cc-scroll"><table class="cc-table"><thead><tr><th>Plano</th><th>Entrada mín.</th><th>Parc. entrada</th><th class="is-right">Juros</th><th>Reajuste</th><th class="is-right">Desconto</th></tr></thead>
          <tbody>${P.map((p) => `<tr><td>${esc(/^\d+$/.test(String(p.plano)) ? p.plano + "x" : p.plano)}${p.intermediarias ? " + interm." : ""}</td><td>${esc(p.entradaMin || "—")}</td><td>${esc(p.parcelamentoEntrada || "—")}</td><td class="is-right">${esc(p.taxaJuros || "—")}</td><td>${esc(p.reajuste || "—")}</td><td class="is-right">${p.descontoOn ? esc(p.descontoPct || "") + "%" : "—"}</td></tr>`).join("")}</tbody></table></div>` : `<p class="sp-sub">Tabela sem planos preenchidos.</p>`}`;
    },
    htmlLote(e) {
      const l = e.lotes.find((x) => x.id === this.loteSel);
      if (!l) return `<div class="sp-card sp-det"><h3>Lote</h3><p class="sp-sub">Toque num lote para ver a área e o preço.</p></div>`;
      const p = this.precoDe(e, l);
      const marcas = this.kmz[e.id];
      const noMapa = this.kmzDoLote(e, l);
      const mapaHtml = noMapa
        ? `<button type="button" class="sp-mapa" data-mapa="${esc(l.id)}" title="Ver o lote no mapa do empreendimento (KMZ)"><i data-lucide="globe"></i> Ver no mapa</button>`
        : marcas === null ? `<span class="sp-mapa-info">Lendo o mapa…</span>`
        : marcas && marcas.length ? `<span class="sp-mapa-info">Fora do mapa (KMZ)</span>` : "";
      return `<div class="sp-card sp-det"><div class="sp-dhero"><div class="sp-dtopo"><h3>Lote ${esc(l.nome)}</h3>${mapaHtml}</div><small>${esc(e.nome)}</small>
        <div class="sp-kv">
          <div><span>Área</span><strong>${l.area ? num(l.area) + " m²" : "—"}</strong></div>
          <div><span>Preço de tabela (CV)</span><strong>${p && p.valor ? brl(p.valor) : "sem preço no CV"}</strong></div>
          <div><span>R$ por m²</span><strong>${p && p.valor && l.area ? brl(p.valor / l.area) : "—"}</strong></div>
          <div><span>Competência</span><strong>${esc(ymBr(hojeYm()))}</strong></div>
        </div></div>
        ${p && p.bloqueio ? `<div class="sp-aviso">Bloqueado no CV: ${esc(p.bloqueio)}</div>` : ""}
        ${window.SdrLoteReserva ? (() => { const LR = window.SdrLoteReserva, sep = LR.separado(e.id, l.nome); return `<div class="sp-lr-btn">${LR.selo(e.id, l.nome)}<button type="button" class="btn ${sep ? "btn-outline" : "btn-primary"}" data-lrsep="${esc(l.nome)}">${sep ? "Ver reserva" : "Separar para um interessado"}</button></div>`; })() : ""}
      </div>`;
    },

    /* 22/12/2026: lotes que podem cair nos próximos 30 dias (js/sdr/lotes-cair.js), por empreendimento. */
    async carregarLotesCair() {
      if (!window.SdrLotesCair) { this.cair = { erro: "Módulo de lotes a cair não carregou." }; return; }
      try {
        const r = await window.SdrLotesCair.carregar();
        let fila = [];
        try { const q = await window.sb.from("sdr_fila_espera").select("empreendimentos").eq("status", "ativo"); if (!q.error) fila = q.data || []; } catch (e) {}
        const interesse = {};
        fila.forEach((f) => (f.empreendimentos || []).forEach((id) => { interesse[String(id)] = (interesse[String(id)] || 0) + 1; }));
        this.cair = { grupos: r.grupos, semDados: r.semDados, interesse: interesse };
      } catch (e) { this.cair = { erro: "Não consegui montar a lista: " + ((e && e.message) || e) }; }
    },
    htmlLotesCair() {
      const C = this.cair;
      const ajuda = `<span class="sp-info" title="Suspensiva: contrato 0% pago chegando ao limite da cláusula. NEX: início de contrato (até 10% pago) com a notificação entregue e válida, perto do fim do prazo de 30 dias. A data é quando o lote pode voltar ao estoque.">?</span>`;
      const cab = (extra) => `<div class="sp-cab"><h3>Lotes que podem cair · próximos 30 dias${extra || ""} ${ajuda}</h3><span class="sp-dica">Clique num lote para pôr um interessado na fila de espera dele. Quando o lote voltar, você recebe o aviso na tela e por e-mail.</span></div>`;
      const card = (corpo, extra) => `<div class="sp-card" id="sp-sec-cair">${cab(extra)}${corpo}</div>`;
      if (C === undefined || C === null) return card(`<p class="sp-sub">Carregando…</p>`);
      if (C.erro) return card(`<div class="sp-aviso">${esc(C.erro)}</div>`);
      if (C.semDados) return card(`<p class="sp-sub">Dados de hoje ainda não carregados (a fila de cobrança do dia ainda não está pronta).</p>`);
      const grupos = C.grupos.filter((g) => !this.cidF || norm(this.cidadeCair(g)) === norm(this.cidF));
      if (!grupos.length) return card(`<p class="sp-sub">${C.grupos.length ? "Nenhum lote pode cair nesta cidade nos próximos 30 dias." : "Nenhum lote deve cair nos próximos 30 dias."}</p>`);
      const total = grupos.reduce((t, g) => t + g.itens.length, 0);
      const br = (d) => d ? d.split("-").reverse().join("/") : "";
      const selo = (f) => f <= 0 ? `<span class="sp-selo v">já pode cair</span>` : f <= 7 ? `<span class="sp-selo s">${f} dia${f > 1 ? "s" : ""}</span>` : `<span class="sp-selo t">${f} dias</span>`;
      const LR = window.SdrLoteReserva;
      const abertos = this._cairAbertos || (this._cairAbertos = {});
      const MAX = 5;
      const ord = grupos.slice().sort((a, b) => Math.min(...a.itens.map((i) => i.faltam)) - Math.min(...b.itens.map((i) => i.faltam)));
      return card(`<div class="sp-cair-grid">${ord.map((g) => {
        const k = String(g.empId), n = C.interesse[k] || 0, todos = !!abertos[k];
        const itens = g.itens.slice().sort((a, b) => a.faltam - b.faltam);
        const vis = todos ? itens : itens.slice(0, MAX);
        return `<div class="sp-cair-emp">
          <div class="sp-cair-cab"><b>${esc(this.nomeCair(g))}</b><small>${n ? `<span class="sp-cair-int" title="Interessados na fila de espera do empreendimento">👤 ${n} na fila</span> · ` : ""}${g.itens.length} lote${g.itens.length > 1 ? "s" : ""}</small></div>
          <table class="cc-table sp-cair-tab"><thead><tr><th>Unidade</th><th>Motivo</th><th>Cai em</th><th></th></tr></thead><tbody>
          ${vis.map((it) => { const sr = LR ? LR.selo(g.empId, it.unidade) : ""; return `<tr class="sp-cair-tr" data-lrcair="${esc(g.empId)}" data-lrun="${esc(it.unidade)}" data-lrdt="${esc(it.data || "")}" data-lremp="${esc(this.nomeCair(g))}" title="Clique para colocar um interessado na fila de espera deste lote"><td><b>${esc(it.unidade)}</b>${sr ? "<br>" + sr : ""}</td><td><span class="sp-mot">${esc(it.motivos.join(" + "))}</span></td><td>${br(it.data)}</td><td class="sp-cair-fim">${selo(it.faltam)}<span class="sp-mais-int" title="Pôr um interessado na fila de espera">＋</span></td></tr>`; }).join("")}
          </tbody></table>
          ${itens.length > MAX ? `<button type="button" class="sp-vermais" data-cairmais="${esc(k)}">${todos ? "Mostrar menos" : "Ver mais " + (itens.length - MAX)}</button>` : ""}</div>`; }).join("")}</div>`, ` <small class="sp-cont">${total} lote${total > 1 ? "s" : ""}</small>`);
    },
    /* Cidade do grupo de "podem cair": a do empreendimento do estoque; senão, a do nome do centro de custo. */
    cidadeCair(g) {
      const e = (this.emps || []).find((x) => String(x.id) === String(g.empId));
      if (e) return this.cidadeDoEmp(e) || "Outros";
      const n = String((this.nomesEmp && this.nomesEmp[String(g.empId)]) || g.emp || "").replace(/^\s*\d+\s*[-·]\s*/, "");
      const p = n.split(" - "); return p.length > 1 ? p[0].trim() : "Outros";
    },

    render() {
      const r = this.raiz(); if (!r) return;
      if (!document.getElementById("sp-css")) { const st = document.createElement("style"); st.id = "sp-css"; st.textContent = CSS; document.head.appendChild(st); }
      const e = this.empAtual();
      const q = norm(this.qLote);
      const lotes = e ? e.lotes.filter((l) => !q || norm(l.nome).indexOf(q) >= 0) : [];
      const partes = (n) => { const i = String(n).indexOf(" - "); return i > 0 ? [n.slice(0, i), n.slice(i + 3)] : ["", n]; };
      const misto = (this.emps || []).some((x) => x.fonte === "CV") && (this.emps || []).some((x) => x.fonte !== "CV");
      const contaC = {}; (this.emps || []).forEach((x) => { const c = partes(x.nome)[0] || "Outros"; contaC[c] = (contaC[c] || 0) + 1; });
      const cids = Object.entries(contaC).sort((a, b) => a[0].localeCompare(b[0], "pt-BR"));
      const empsV = (this.emps || []).filter((x) => !this.cidF || (partes(x.nome)[0] || "Outros") === this.cidF);
      // 22/12/2026: página única reorganizada: topo (busca + resumo + cidade), estoque, lotes que podem cair.
      const cidLotes = {}; (this.emps || []).forEach((x) => { const c = partes(x.nome)[0] || "Outros"; cidLotes[c] = (cidLotes[c] || 0) + x.lotes.length; });
      const totDisp = (this.emps || []).reduce((t, x) => t + x.lotes.length, 0);
      const C = this.cair && this.cair.grupos ? this.cair : null;
      const itensCair = C ? C.grupos.reduce((t, g) => t.concat(g.itens), []) : [];
      const cairPorEmp = {}; if (C) C.grupos.forEach((g) => { cairPorEmp[String(g.empId)] = g.itens.length; });
      const LR = window.SdrLoteReserva;
      const espera = LR ? LR.lista.filter((x) => x.tipo === "interesse" && x.status === "ativo").length : 0;
      const kpi = (id, n, t, cls) => `<button type="button" class="sp-kpi${cls ? " " + cls : ""}" data-spir="${id}"><b>${n == null ? "…" : num(n, 0)}</b><span>${t}</span></button>`;
      r.innerHTML = `
        <div class="sp-card sp-topo2">
          <div class="sp-topo"><div><h3>Painel do SDR</h3><p class="sp-sub">Estoque ao vivo, lotes que podem voltar e o cliente com score.</p></div>
            <div class="sp-busca"><input type="search" id="sp-cli" class="form-control" placeholder="Consultar cliente: CPF/CNPJ, nome ou código" autocomplete="off">
              <button type="button" class="btn btn-primary" id="sp-cli-btn">Consultar</button><div class="sp-lista" id="sp-sug" hidden></div></div></div>
          <div class="sp-kpis">
            ${kpi("sp-sec-estoque", this.emps ? totDisp : null, "lotes disponíveis")}
            ${kpi("sp-sec-cair", C ? itensCair.length : null, "podem cair em 30 dias")}
            ${kpi("sp-sec-cair", C ? itensCair.filter((i) => i.faltam <= 7).length : null, "caem em até 7 dias", "urg")}
            ${kpi("sp-sec-cair", LR ? espera : null, "interessados esperando lote", "esp")}
          </div>
          ${cids.length > 1 ? `<div class="sp-cidrow"><span>Cidade</span><div class="sp-chips"><button type="button" class="sp-chip${!this.cidF ? " on" : ""}" data-cidf="">Todas<em>${num(totDisp, 0)}</em></button>${cids.map(([c]) => `<button type="button" class="sp-chip${this.cidF === c ? " on" : ""}" data-cidf="${esc(c)}">${esc(c)}<em>${num(cidLotes[c] || 0, 0)}</em></button>`).join("")}</div></div>` : ""}
          ${this.emps ? `<p class="sp-sub sp-fonte">${this.fonteTxt()}</p>` : ""}
        </div>
        ${this.htmlCliente()}
        <div class="sp-card" id="sp-sec-estoque"><div class="sp-cab"><h3>Estoque disponível${this.cidF ? " · " + esc(this.cidF) : ""}${this.emps && this.emps.length ? ` <small class="sp-cont">${num(empsV.reduce((t, x) => t + x.lotes.length, 0), 0)} lotes em ${empsV.length} empreendimento${empsV.length === 1 ? "" : "s"}</small>` : ""}</h3>
            <span class="sp-dica">Escolha o empreendimento para ver os lotes, o preço e separar para um interessado.</span></div>
          ${this.emps === null ? `<p class="sp-sub">Carregando o estoque…</p>` : this.empsErro ? `<div class="sp-aviso">${esc(this.empsErro)}</div>`
            : !this.emps.length ? `<p class="sp-sub">Nenhum empreendimento com lote disponível.</p>`
            : `<div class="sp-emps">${empsV.map((x) => { const [cid, nome] = partes(x.nome); const nc = cairPorEmp[String(x.id)] || 0; return `<button type="button" class="sp-emp${x.id === this.empSel ? " on" : ""}" data-emp="${esc(x.id)}" title="${esc(x.nome)}">
                <span class="sp-cid">${esc(cid)}${misto && x.fonte === "Sienge" ? ` · <b title="Este empreendimento não tem unidades no CV: os lotes vêm do Sienge">Sienge</b>` : ""}</span><span class="sp-nome">${esc(nomeEmp(nome))}</span>
                <div class="sp-ft"><span class="sp-n">${x.lotes.length}</span><small>de ${x.total}</small></div>
                <div class="sp-pb"><i style="width:${x.total ? Math.max(2, Math.round(x.lotes.length / x.total * 100)) : 0}%"></i></div>
                ${nc ? `<span class="sp-emp-cair" title="Lotes deste empreendimento que podem voltar ao estoque em 30 dias">⚠ ${nc} pode${nc === 1 ? "" : "m"} cair</span>` : `<span class="sp-emp-cair vazio" aria-hidden="true">·</span>`}</button>`; }).join("")}</div>`}
        </div>
        ${e ? `<div class="sp-dois">
          <div class="sp-card sp-lotes-card"><div class="sp-lotes-cab"><h3>${esc(e.nome)} <small class="sp-cont">${e.lotes.length} disponíve${e.lotes.length === 1 ? "l" : "is"}</small></h3><button type="button" class="btn btn-outline sp-fechar-emp" data-empfechar>Fechar</button></div>
            <div class="sp-filtro"><input type="search" id="sp-qlote" class="form-control" placeholder="Buscar lote (ex.: A7-99)" value="${esc(this.qLote)}">
              ${this._cv === null ? `<span class="sp-sub" id="sp-cvprog" style="margin:0;">Lendo os preços no CV…</span>` : ""}</div>
            <div class="sp-lotes">${lotes.map((l) => { const p = this.precoDe(e, l); return `<button type="button" class="sp-lote${l.id === this.loteSel ? " on" : ""}${p && p.valor ? "" : " sem"}" data-lote="${esc(l.id)}"><b>${esc(l.nome)}${this.kmzDoLote(e, l) ? `<i data-lucide="map-pin" class="sp-lote-geo" title="Tem no mapa (KMZ)"></i>` : ""}</b><small>${l.area ? num(l.area, 0) + " m²" : "—"}</small>${p && p.valor ? `<span class="sp-preco">${brl(p.valor)}</span>` : ""}</button>`; }).join("") || `<p class="sp-sub">Nenhum lote com esse nome.</p>`}</div>
          </div>
          ${this.htmlLote(e)}
        </div>` : ""}
        ${this.htmlLotesCair()}`;
      this.ligar();
    },

    ligar() {
      const r = this.raiz(); if (!r) return;
      const inp = r.querySelector("#sp-cli");
      if (inp) {
        let tm = null;
        inp.oninput = () => { clearTimeout(tm); tm = setTimeout(() => this.sugerir(inp.value), 250); };
        inp.onkeydown = (ev) => {
          if (ev.key === "ArrowDown" && this.sug.length) { ev.preventDefault(); this.sugI = Math.min(this.sug.length - 1, this.sugI + 1); this.pintarSug(); }
          else if (ev.key === "ArrowUp" && this.sug.length) { ev.preventDefault(); this.sugI = Math.max(0, this.sugI - 1); this.pintarSug(); }
          else if (ev.key === "Enter") { ev.preventDefault(); if (this.sug.length && this.sugI >= 0) this.abrirCliente(this.sug[this.sugI]); else this.buscarCliente(inp.value); }
          else if (ev.key === "Escape") { this.sug = []; this.pintarSug(); }
        };
        inp.onblur = () => setTimeout(() => { this.sug = []; this.pintarSug(); }, 150);
      }
      const ac = r.querySelector("#sp-atualizar-cv"); if (ac) ac.onclick = (ev) => { ev.preventDefault(); this.lerAoVivo(true); };
      const bc = r.querySelector("#sp-cli-btn"); if (bc) bc.onclick = () => this.buscarCliente(inp ? inp.value : "");
      r.querySelectorAll("[data-cidf]").forEach((b) => { b.onclick = () => { this.cidF = b.dataset.cidf; this.render(); }; });
      r.querySelectorAll("[data-emp]").forEach((b) => { b.onclick = async () => { await this.abrirEmp(b.dataset.emp); if (this.cliRes && !this.cliRes.erro) { await this.distanciaCliente(); this.render(); } }; });
      r.querySelectorAll("[data-lote]").forEach((b) => { b.onclick = () => this.abrirLote(b.dataset.lote); });
      r.querySelectorAll("[data-mapa]").forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); this.abrirLoteMapa(b.dataset.mapa); }; });
      // 22/12/2026: resumo do topo rola até a seção; "Ver mais" dos lotes que podem cair; fechar o empreendimento.
      r.querySelectorAll("[data-spir]").forEach((b) => { b.onclick = () => { const el = document.getElementById(b.dataset.spir); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }; });
      r.querySelectorAll("[data-cairmais]").forEach((b) => { b.onclick = () => { const k = b.dataset.cairmais; this._cairAbertos = this._cairAbertos || {}; this._cairAbertos[k] = !this._cairAbertos[k]; this.render(); }; });
      r.querySelectorAll("[data-empfechar]").forEach((b) => { b.onclick = () => { this.empSel = null; this.loteSel = null; this.render(); const el = document.getElementById("sp-sec-estoque"); if (el) el.scrollIntoView({ block: "start" }); }; });
      // 22/12/2026: reserva do lote (js/sdr/lote-reserva.js): fila de espera do lote que pode cair / separar o lote disponível.
      const recarregar = () => { const LR = window.SdrLoteReserva; if (LR) LR.carregar().then(() => this.render()); };
      r.querySelectorAll("[data-lrcair]").forEach((tr) => { tr.onclick = () => { if (!window.SdrLoteReserva) return; window.SdrLoteReserva.abrir({ tipo: "interesse", enterprise_id: tr.dataset.lrcair, empreendimento: tr.dataset.lremp, unidade: tr.dataset.lrun, data_cair: tr.dataset.lrdt, aoMudar: () => this.render() }); }; });
      r.querySelectorAll("[data-lrsep]").forEach((b) => { b.onclick = () => { const e = this.empAtual(); if (!e || !window.SdrLoteReserva) return; window.SdrLoteReserva.abrir({ tipo: "separado", enterprise_id: e.id, empreendimento: e.nome, unidade: b.dataset.lrsep, aoMudar: () => this.render() }); }; });
      if (window.SdrLoteReserva && !this._lrLido) { this._lrLido = true; recarregar(); }
      if (window.lucide) { try { window.lucide.createIcons({ root: r }); } catch (e) {} }
      const ql = r.querySelector("#sp-qlote");
      if (ql) ql.oninput = () => { this.qLote = ql.value; const pos = ql.selectionStart; this.render(); const n = this.raiz().querySelector("#sp-qlote"); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} } };
    },

    async init() {
      if (!this.raiz()) return;
      this.render();
      if (!this.cair || this.cair.erro || this.cair.semDados) { this.cair = null; this.carregarLotesCair().then(() => this.render()); }
      if (this.emps === null || this.empsErro) {
        this.empsErro = "";
        try { await this.carregarEmps(); } catch (e) { this.emps = []; this.empsErro = "Não consegui ler o estoque: " + (e.message || e); }
        this.render();
      }
      this.lerAoVivo(false);
      // 22/12/2026: relê o CV a cada 2 min enquanto o painel estiver na tela.
      if (!this._timerVivo) this._timerVivo = setInterval(() => {
        const r = this.raiz();
        const digitando = document.activeElement && r && r.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
        if (r && r.offsetParent !== null && document.visibilityState === "visible" && !digitando) this.lerAoVivo(false);
      }, 120000);
    },

    /** 22/12/2026: troca a foto pelo estoque do CV lido agora. forcar = botão Atualizar (ignora o cache de 60 s). */
    async lerAoVivo(forcar) {
      if (this._lendoVivo || !this._linhasSienge) return;
      this._lendoVivo = true;
      if (this.fonteCv) { this.fonteCv.lendo = true; this.render(); }
      try { await this.carregarEmps({ aoVivo: true, forcar }); }
      catch (e) { if (this.fonteCv) this.fonteCv.lendo = false; }
      this._lendoVivo = false;
      this.render();
    }
  };

  window.SdrPainelApp = App;
  document.addEventListener("tabChanged", (e) => { if (e.detail === "sdr-painel") App.init(); });
})();
