// 15/12/2026: Carteira de recebíveis (contratos CT), lida dos agregados que a rotina diária grava
// (api/_lib/carteira-rotina.js → configuracoes "contabil/carteira_resumo" e "contabil/carteira/<cc>").
// Duas telas: Contábil › Mapa societário (carteira) e Financeiro › Carteira de recebíveis.
(function () {
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const mi = (v) => { const n = Number(v) || 0; return Math.abs(n) >= 1e6 ? "R$ " + (n / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + " mi" : Math.abs(n) >= 1e3 ? "R$ " + (n / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 0 }) + " mil" : brl(n); };
  const pct = (v) => (Number(v) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";
  const dt = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ""; };
  const nomeMes = (m) => { const [a, b] = m.split("-"); return ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][Number(b) - 1] + "/" + a.slice(2); };
  const hojeYm = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 7);
  const carregando = (t) => `<div class="ml-load"><div class="loading-spinner"></div><span>${esc(t)}</span></div>`;

  async function lerCfg(chave) {
    let v;
    if (window.DadosNucleo && typeof window.DadosNucleo.lerConfiguracao === "function") {
      // 19/12/2026: a versão pública já devolve o valor (texto JSON ou objeto), sem o envelope { valor }.
      v = await window.DadosNucleo.lerConfiguracao(chave);
      if (v && typeof v === "object" && !Array.isArray(v) && "valor" in v && "atualizado_em" in v) v = v.valor;
    } else {
      const r = await window.sb.from("configuracoes").select("valor").eq("chave", chave).maybeSingle();
      if (r.error) throw new Error(r.error.message);
      v = r.data ? r.data.valor : null;
    }
    if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) {} }
    return v;
  }
  const semPosicao = `<div class="crb-vazio"><b>A carteira ainda não foi calculada.</b><br>A rotina diária roda às 9h10 (com repetição até 10h10) e grava a posição de cada centro de custo.</div>`;

  function baixarXlsx(nome, aoa, larguras) {
    if (!window.XLSX) { alert("Exportação indisponível agora."); return; }
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws["!cols"] = (larguras || []).map((w) => ({ wch: w }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Carteira");
    XLSX.writeFile(wb, nome);
  }

  // ---------------- Contábil › Mapa societário (carteira) ----------------
  const Societaria = {
    st: { dados: null, erro: "", carregando: false },
    async init() {
      const el = document.getElementById("carteira-societaria-root"); if (!el) return;
      if (this.st.carregando) return;
      this.st.carregando = true; el.innerHTML = carregando("Lendo a carteira…");
      try { this.st.dados = await lerCfg("contabil/carteira_resumo"); this.st.erro = ""; } catch (e) { this.st.erro = e.message; }
      this.st.carregando = false; this.render();
    },
    linhas() {
      const d = this.st.dados || {};
      return (d.centros || []).map((c) => {
        const pcp = (c.cp.vf || 0) - (c.cp.juros || 0), plp = (c.lp.vf || 0) - (c.lp.juros || 0);
        return { empresa: (c.empresa && c.empresa.nome) || "—", cc: c.cc, nome: c.nome, pcp, plp, jcp: c.cp.juros || 0, jlp: c.lp.juros || 0,
          total: (c.cp.vf || 0) + (c.lp.vf || 0), vencido: c.vencido || 0, contratos: (c.contratos && c.contratos.ativos) || 0 };
      }).sort((a, b) => a.empresa.localeCompare(b.empresa) || String(a.cc).localeCompare(String(b.cc)));
    },
    render() {
      const el = document.getElementById("carteira-societaria-root"); if (!el) return;
      const d = this.st.dados;
      if (this.st.erro) { el.innerHTML = `<div class="crb-erro">${esc(this.st.erro)}</div>`; return; }
      if (!d || !(d.centros || []).length) { el.innerHTML = semPosicao; return; }
      const L = this.linhas();
      const soma = (arr, k) => arr.reduce((s, x) => s + x[k], 0);
      const cols = ["pcp", "plp", "jcp", "jlp", "total", "vencido"];
      const linha = (x) => `<tr><td title="${esc(x.nome)}">${esc(x.cc)} · ${esc(x.nome)}</td>${cols.map((k) => `<td class="is-right">${brl(x[k])}</td>`).join("")}<td class="is-center">${x.contratos}</td></tr>`;
      const empresas = [...new Set(L.map((x) => x.empresa))];
      const T = {}; cols.forEach((k) => { T[k] = soma(L, k); });
      el.innerHTML = `<div class="crb">
        <div class="crb-topo"><div><h2>Mapa societário · carteira</h2><p>Contratos (CT) por centro de custo: principal e juros, curto prazo (até 12 meses) e longo prazo. Posição de ${dt(d.posicao)}.</p></div>
          <button class="btn btn-outline" data-crb-xls>⬇ Exportar Excel</button></div>
        <div class="crb-kpis">
          <div><span>Principal curto prazo</span><b>${mi(T.pcp)}</b></div><div><span>Principal longo prazo</span><b>${mi(T.plp)}</b></div>
          <div><span>Juros curto prazo</span><b>${mi(T.jcp)}</b></div><div><span>Juros longo prazo</span><b>${mi(T.jlp)}</b></div>
          <div class="crb-kpi-tot"><span>Carteira total</span><b>${mi(T.total)}</b></div></div>
        <div class="cc-scroll"><table class="cc-table"><colgroup><col style="width:26%">${cols.map(() => `<col style="width:11%">`).join("")}<col style="width:8%"></colgroup>
          <thead><tr><th>Centro de custo</th><th class="is-right">Principal CP</th><th class="is-right">Principal LP</th><th class="is-right">Juros CP</th><th class="is-right">Juros LP</th><th class="is-right">Total</th><th class="is-right">Vencido</th><th class="is-center">Contratos</th></tr></thead>
          <tbody>${empresas.map((e) => { const G = L.filter((x) => x.empresa === e);
            return `<tr class="crb-emp"><td colspan="8">${esc(e)}</td></tr>${G.map(linha).join("")}${empresas.length > 1 ? `<tr class="crb-sub"><td>Subtotal ${esc(e)}</td>${cols.map((k) => `<td class="is-right">${brl(soma(G, k))}</td>`).join("")}<td class="is-center">${soma(G, "contratos")}</td></tr>` : ""}`; }).join("")}
          <tr class="crb-tot"><td>Total geral</td>${cols.map((k) => `<td class="is-right">${brl(T[k])}</td>`).join("")}<td class="is-center">${soma(L, "contratos")}</td></tr></tbody></table></div>
        <p class="crb-nota">Valores nominais (saldo atual das parcelas em aberto). Juros = juros contratuais da parcela, proporcional ao saldo; principal = saldo − juros. Vencido entra no curto prazo.${(d.pulados || []).length ? ` · ${d.pulados.length} centro(s) não lido(s) hoje pelo Sienge.` : ""}</p></div>`;
      el.querySelector("[data-crb-xls]").onclick = () => {
        const aoa = [["Mapa societário · carteira (posição " + dt(d.posicao) + ")"], [], ["Empresa", "Centro de custo", "Nome", "Principal CP", "Principal LP", "Juros CP", "Juros LP", "Total", "Vencido", "Contratos ativos"]];
        L.forEach((x) => aoa.push([x.empresa, x.cc, x.nome, x.pcp, x.plp, x.jcp, x.jlp, x.total, x.vencido, x.contratos]));
        aoa.push(["Total", "", "", T.pcp, T.plp, T.jcp, T.jlp, T.total, T.vencido, soma(L, "contratos")]);
        baixarXlsx("Mapa-societario-carteira-" + d.posicao + ".xlsx", aoa, [28, 10, 36, 16, 16, 16, 16, 16, 16, 10]);
      };
    }
  };

  // ---------------- Financeiro › Carteira de recebíveis ----------------
  const METRICAS = { vf: ["Valor futuro", 0], vp: ["Valor presente", 1], principal: ["Principal", -1], juros: ["Juros", 2] };
  const valorMes = (x, met) => met === "principal" ? (x[0] - x[2]) : x[METRICAS[met][1]];
  const Recebiveis = {
    st: { resumo: null, porCc: {}, porEmp: {}, emp: "", cc: "", met: "vf", visao: "ano", erro: "", recalc: "", carregando: false },
    charts: [],
    async init() {
      const el = document.getElementById("carteira-recebiveis-root"); if (!el) return;
      if (this.st.carregando) return;
      this.st.carregando = true; el.innerHTML = carregando("Lendo a carteira…");
      try { this.st.resumo = await lerCfg("contabil/carteira_resumo"); this.st.erro = ""; } catch (e) { this.st.erro = e.message; }
      try { this.st.repHist = await lerCfg("contabil/carteira_repact_hist"); } catch (e) { this.st.repHist = null; }
      this.st.carregando = false; this.render();
    },
    // 19/12/2026: visão por empresa. Resumo antigo (sem "empresas") monta a lista pelos centros.
    empresas() {
      const r = this.st.resumo || {};
      if (Array.isArray(r.empresas) && r.empresas.length) return r.empresas;
      const m = {};
      (r.centros || []).forEach((c) => { const id = c.empresa && c.empresa.id != null ? String(c.empresa.id) : "0"; const e = m[id] || (m[id] = { id, nome: (c.empresa && c.empresa.nome) || "Sem empresa", ccs: [], cp: { vf: 0, vp: 0 }, lp: { vf: 0, vp: 0 }, vencido: 0, contratos: { ativos: 0 }, parcelas: 0, semDetalhe: true });
        e.ccs.push(c.cc); e.cp.vf += (c.cp && c.cp.vf) || 0; e.cp.vp += (c.cp && c.cp.vp) || 0; e.lp.vf += (c.lp && c.lp.vf) || 0; e.lp.vp += (c.lp && c.lp.vp) || 0; e.vencido += c.vencido || 0; e.contratos.ativos += (c.contratos && c.contratos.ativos) || 0; e.parcelas += c.parcelas || 0; });
      return Object.values(m);
    },
    async dados() {
      const s = this.st;
      if (!s.cc && s.emp) {
        if (!(s.emp in s.porEmp)) s.porEmp[s.emp] = await lerCfg("contabil/carteira_emp/" + s.emp);
        return s.porEmp[s.emp];
      }
      if (!s.cc) return s.resumo.total;
      if (!s.porCc[s.cc]) s.porCc[s.cc] = await lerCfg("contabil/carteira/" + s.cc);
      return s.porCc[s.cc];
    },
    async render() {
      const el = document.getElementById("carteira-recebiveis-root"); if (!el) return;
      const s = this.st;
      if (s.erro) { el.innerHTML = `<div class="crb-erro">${esc(s.erro)}</div>`; return; }
      if (!s.resumo || !s.resumo.total) { el.innerHTML = semPosicao; return; }
      let A;
      try { A = await this.dados(); } catch (e) { el.innerHTML = `<div class="crb-erro">${esc(e.message)}</div>`; return; }
      if (!A && s.emp && !s.cc) { el.innerHTML = `<div class="crb-vazio"><b>A visão desta empresa sai na próxima rodada da rotina (9h10).</b><br><button class="btn btn-outline" data-crb-limpa>Ver todas as empresas</button></div>`; el.querySelector("[data-crb-limpa]").onclick = () => { s.emp = ""; this.render(); }; return; }
      if (!A) { el.innerHTML = semPosicao; return; }
      const hm = hojeYm();
      const meses = Object.keys(A.meses || {}).sort();
      const futuros = meses.filter((m) => m >= hm);
      const vencidoVF = meses.filter((m) => m < hm).reduce((t, m) => t + A.meses[m][0], 0) || ((A.venc.interna.valor || 0) + (A.venc.juridico.valor || 0));
      const totalMet = meses.reduce((t, m) => t + valorMes(A.meses[m], s.met), 0);
      const recMes = A.receb[hm] ? A.receb[hm].interna + A.receb[hm].juridico : 0;
      const c = A.contratos || {};
      const inadPct = c.ativos ? c.inad30 / c.ativos * 100 : 0;
      const totalVF = (A.cp.vf || 0) + (A.lp.vf || 0);
      const centros = (s.resumo.centros || []).filter((x) => !s.emp || String((x.empresa && x.empresa.id) != null ? x.empresa.id : "0") === s.emp).sort((a, b) => String(a.cc).localeCompare(String(b.cc), "pt", { numeric: true }));
      const emps = this.empresas().slice().sort((a, b) => ((b.cp.vf + b.lp.vf) - (a.cp.vf + a.lp.vf)));
      const somaE = emps.reduce((t, e) => { t.vf += e.cp.vf + e.lp.vf; t.vp += e.cp.vp + e.lp.vp; t.venc += e.vencido || 0; t.cp += e.cp.vf; t.lp += e.lp.vf; t.parc += e.parcelas || 0; t.ct += (e.contratos && e.contratos.ativos) || 0; return t; }, { vf: 0, vp: 0, venc: 0, cp: 0, lp: 0, parc: 0, ct: 0 });
      const anos = {};
      meses.forEach((m) => { const a = m < hm ? "Vencido" : m.slice(0, 4); const x = anos[a] || (anos[a] = [0, 0, 0, 0]); A.meses[m].forEach((v, i) => { x[i] += v; }); });
      const anosOrd = Object.keys(anos).sort((a, b) => (a === "Vencido" ? -1 : b === "Vencido" ? 1 : a.localeCompare(b)));
      const totAno = anosOrd.reduce((t, a) => { t[0] += anos[a][0]; t[1] += anos[a][1]; t[3] += anos[a][3]; return t; }, [0, 0, 0, 0]);
      const ehAdm = typeof window.crmAdminPrincipal === "function" && !!window.crmAdminPrincipal();
      const ultimoAno = anosOrd.filter((a) => a !== "Vencido").slice(-1)[0] || "";
      el.innerHTML = `<div class="crb">
        <div class="crb-topo"><div><h2>Carteira de recebíveis</h2><p>Contratos (CT). Posição de ${dt(s.resumo.posicao)}.${ehAdm ? ` <button type="button" class="btn btn-outline" data-crb-recalc style="margin-left:8px;padding:2px 10px;font-size:0.75rem;"${s.recalc ? " disabled" : ""}>${s.recalc ? esc(s.recalc) : "↻ Recalcular agora"}</button>` : ""}</p></div>
          <div class="crb-filtros">
            <select class="form-control" data-crb-emp><option value="">Todas as empresas</option>${emps.slice().sort((a, b) => String(a.nome).localeCompare(String(b.nome))).map((e) => `<option value="${esc(e.id)}"${s.emp === String(e.id) ? " selected" : ""}>${esc(e.nome)}</option>`).join("")}</select>
            <select class="form-control" data-crb-cc><option value="">${s.emp ? "Todos os empreendimentos da empresa" : "Todos os empreendimentos"}</option>${centros.map((x) => `<option value="${esc(x.cc)}"${s.cc === String(x.cc) ? " selected" : ""}>${esc(x.cc)} · ${esc(x.nome)}</option>`).join("")}</select>
            <div class="crb-seg">${Object.keys(METRICAS).map((k) => `<button type="button" class="${s.met === k ? "on" : ""}" data-crb-met="${k}">${METRICAS[k][0]}</button>`).join("")}</div>
          </div></div>
        <div class="crb-hero">
          <div class="crb-hero-p"><span>A receber · ${esc(METRICAS[s.met][0].toLowerCase())}</span><b>${mi(totalMet)}</b><small>${(A.parcelasAbertas || 0).toLocaleString("pt-BR")} parcelas em aberto · ${c.ativos || 0} contratos ativos</small></div>
          <div><span>Vencido</span><b>${mi(vencidoVF)}</b><small>${pct(totalVF ? vencidoVF / totalVF * 100 : 0)} da carteira</small></div>
          <div><span>Recebido em ${nomeMes(hm)}</span><b>${mi(recMes)}</b></div>
          <div><span>Inadimplência oficial</span><b>${pct(inadPct)}</b><small>${c.inad30 || 0} contratos com atraso > 30 dias</small></div>
          <div><span>Curto × longo prazo</span><b>${mi(A.cp.vf)} · ${mi(A.lp.vf)}</b><small>até 12 meses · depois</small></div>
        </div>
        <div class="crb-grade">
          <section class="crb-card crb-larga"><div class="crb-card-h"><b>A receber por ano de vencimento${ultimoAno ? ` <small style="color:#64748b;font-weight:600">· até ${esc(ultimoAno)}</small>` : ""}</b><button class="btn btn-outline" data-crb-xls-ano>⬇ Excel</button></div>
            <div class="cc-scroll"><table class="cc-table"><thead><tr><th>Ano de vencimento</th><th class="is-right">Valor futuro</th><th class="is-right">Valor presente</th><th class="is-center">Parcelas</th><th class="is-right">% da carteira</th></tr></thead>
            <tbody>${anosOrd.map((a) => { const x = anos[a]; return `<tr${a === "Vencido" ? ' style="color:#b91c1c;font-weight:600"' : ""}><td>${esc(a)}</td><td class="is-right">${brl(x[0])}</td><td class="is-right">${brl(x[1])}</td><td class="is-center">${x[3].toLocaleString("pt-BR")}</td><td class="is-right">${pct(totAno[0] ? x[0] / totAno[0] * 100 : 0)}</td></tr>`; }).join("")}</tbody>
            <tfoot><tr><th>Total</th><th class="is-right">${brl(totAno[0])}</th><th class="is-right">${brl(totAno[1])}</th><th class="is-center">${totAno[3].toLocaleString("pt-BR")}</th><th class="is-right">${pct(totAno[0] ? 100 : 0)}</th></tr></tfoot></table></div></section>
          <section class="crb-card crb-larga"><div class="crb-card-h"><b>Por empresa · parcelas em aberto</b><button class="btn btn-outline" data-crb-xls-emp>⬇ Excel</button></div>
            <div class="cc-scroll"><table class="cc-table"><thead><tr><th>Empresa</th><th class="is-right">A receber (valor futuro)</th><th class="is-right">Valor presente</th><th class="is-right">Vencido</th><th class="is-right">Até 12 meses</th><th class="is-right">Depois de 12 meses</th><th class="is-center">Parcelas</th><th class="is-center">Contratos</th></tr></thead>
            <tbody>${emps.map((e) => `<tr data-crb-emp-linha="${esc(e.id)}" style="cursor:pointer;${s.emp === String(e.id) ? "background:#ecfdf5;font-weight:600;" : ""}"><td>${esc(e.nome)} <small style="color:#64748b">· ${e.ccs.length} cc</small></td><td class="is-right">${brl(e.cp.vf + e.lp.vf)}</td><td class="is-right">${brl(e.cp.vp + e.lp.vp)}</td><td class="is-right">${brl(e.vencido || 0)}</td><td class="is-right">${brl(e.cp.vf)}</td><td class="is-right">${brl(e.lp.vf)}</td><td class="is-center">${(e.parcelas || 0).toLocaleString("pt-BR")}</td><td class="is-center">${((e.contratos && e.contratos.ativos) || 0).toLocaleString("pt-BR")}</td></tr>`).join("")}</tbody>
            <tfoot><tr><th>Total</th><th class="is-right">${brl(somaE.vf)}</th><th class="is-right">${brl(somaE.vp)}</th><th class="is-right">${brl(somaE.venc)}</th><th class="is-right">${brl(somaE.cp)}</th><th class="is-right">${brl(somaE.lp)}</th><th class="is-center">${somaE.parc.toLocaleString("pt-BR")}</th><th class="is-center">${somaE.ct.toLocaleString("pt-BR")}</th></tr></tfoot></table></div></section>
          <section class="crb-card crb-larga" id="crb-repact"></section>
          <section class="crb-card crb-larga"><div class="crb-card-h"><b>A receber ${s.visao === "mes" ? "mês a mês" : "por ano"} do início ao fim da carteira</b>
            <div style="display:flex;gap:8px;align-items:center"><div class="crb-seg">${[["ano", "Por ano"], ["mes", "Mês a mês"]].map(([k, t]) => `<button type="button" class="${s.visao === k ? "on" : ""}" data-crb-vis="${k}">${t}</button>`).join("")}</div><button class="btn btn-outline" data-crb-xls title="Excel mês a mês">⬇ Excel</button></div></div>
            <div class="crb-graf"><canvas id="crb-g1"></canvas></div></section>
          <section class="crb-card"><div class="crb-card-h"><b>Vencido por tempo de atraso</b></div><div class="crb-graf"><canvas id="crb-g2"></canvas></div>
            <div class="crb-cart"><span>Carteira interna <b>${mi(A.venc.interna.valor)}</b> · ${A.venc.interna.contratos} contratos</span><span>Jurídico / sub judice <b>${mi(A.venc.juridico.valor)}</b> · ${A.venc.juridico.contratos} contratos</span></div></section>
          <section class="crb-card"><div class="crb-card-h"><b>Recebido por mês · por carteira</b></div><div class="crb-graf"><canvas id="crb-g3"></canvas></div></section>
          <section class="crb-card crb-larga"><div class="crb-card-h"><b>Lotes ativos e distratos por mês</b></div><div class="crb-graf"><canvas id="crb-g4"></canvas></div></section>
        </div>
        <p class="crb-nota">Valor futuro = saldo nominal das parcelas; valor presente = calculado pelo Sienge na posição; juros = juros contratuais da parcela, proporcional ao saldo. Inadimplência oficial = contratos ativos com parcela vencida há mais de 30 dias ÷ contratos ativos. Jurídico = cliente sub judice.</p></div>`;
      el.querySelector("[data-crb-cc]").onchange = (e) => { s.cc = e.target.value; this.render(); };
      el.querySelector("[data-crb-emp]").onchange = (e) => { s.emp = e.target.value; s.cc = ""; this.render(); };
      el.querySelectorAll("[data-crb-emp-linha]").forEach((tr) => { tr.onclick = () => { const id = tr.getAttribute("data-crb-emp-linha"); s.emp = s.emp === id ? "" : id; s.cc = ""; this.render(); }; });
      el.querySelector("[data-crb-xls-emp]").onclick = () => {
        const aoa = [["Carteira de recebíveis por empresa (posição " + dt(s.resumo.posicao) + ")"], [], ["Empresa", "A receber (valor futuro)", "Valor presente", "Vencido", "Até 12 meses", "Depois de 12 meses", "Parcelas", "Contratos"]];
        emps.forEach((e) => aoa.push([e.nome, e.cp.vf + e.lp.vf, e.cp.vp + e.lp.vp, e.vencido || 0, e.cp.vf, e.lp.vf, e.parcelas || 0, (e.contratos && e.contratos.ativos) || 0]));
        aoa.push(["Total", somaE.vf, somaE.vp, somaE.venc, somaE.cp, somaE.lp, somaE.parc, somaE.ct]);
        baixarXlsx("Carteira-por-empresa-" + s.resumo.posicao + ".xlsx", aoa, [40, 18, 18, 16, 16, 18, 10, 10]);
      };
      el.querySelectorAll("[data-crb-met]").forEach((b) => { b.onclick = () => { s.met = b.getAttribute("data-crb-met"); this.render(); }; });
      el.querySelectorAll("[data-crb-vis]").forEach((b) => { b.onclick = () => { s.visao = b.getAttribute("data-crb-vis"); this.render(); }; });
      el.querySelector("[data-crb-xls-ano]").onclick = () => {
        const aoa = [["Carteira de recebíveis por ano de vencimento (posição " + dt(s.resumo.posicao) + ")" + (s.emp ? " · empresa " + s.emp : "") + (s.cc ? " · cc " + s.cc : "")], [], ["Ano de vencimento", "Valor futuro", "Valor presente", "Parcelas", "% da carteira"]];
        anosOrd.forEach((a) => { const x = anos[a]; aoa.push([a, x[0], x[1], x[3], totAno[0] ? x[0] / totAno[0] : 0]); });
        aoa.push(["Total", totAno[0], totAno[1], totAno[3], totAno[0] ? 1 : 0]);
        baixarXlsx("Carteira-por-ano-" + s.resumo.posicao + ".xlsx", aoa, [18, 18, 18, 10, 12]);
      };
      const rb = el.querySelector("[data-crb-recalc]");
      if (rb) rb.onclick = () => this.recalcular();
      this.pintarRepact(ehAdm);
      el.querySelector("[data-crb-xls]").onclick = () => {
        const aoa = [["Carteira de recebíveis (posição " + dt(s.resumo.posicao) + ")" + (s.emp ? " · empresa " + s.emp : "") + (s.cc ? " · cc " + s.cc : "")], [], ["Mês", "Valor futuro", "Valor presente", "Principal", "Juros", "Parcelas"]];
        meses.forEach((m) => { const x = A.meses[m]; aoa.push([m, x[0], x[1], x[0] - x[2], x[2], x[3]]); });
        baixarXlsx("Carteira-recebiveis-" + s.resumo.posicao + ".xlsx", aoa, [10, 16, 16, 16, 16, 10]);
      };
      this.graficos(A, meses, hm);
    },
    // 19/12/2026: ADMINISTRADOR PRINCIPAL refaz a rodada do dia sem esperar as 9h10. Cada chamada roda ~40 s.
    /* 29/12/2026: batimento mensal da repactuação (api/_lib/carteira-repactuacao.js): 1º dia útil, 9h10 × 18h. */
    async pintarRepact(ehAdm) {
      const box = document.getElementById("crb-repact"); if (!box) return;
      const s = this.st;
      const meses = (s.repHist && s.repHist.meses) || [];
      const sinal = (v) => (v > 0 ? "+" : "") + brl(v);
      const linhaTab = (x, attr) => `<tr${attr || ""}><td>${esc(x.rot)}</td><td class="is-right">${brl(x.antes)}</td><td class="is-right">${brl(x.depois)}</td><td class="is-right" style="font-weight:700;color:${x.crescimento >= 0 ? "#15803d" : "#b91c1c"}">${sinal(x.crescimento)}</td><td class="is-right">${pct(x.pct)}</td><td class="is-center">${(x.reajustadas || 0).toLocaleString("pt-BR")}</td><td class="is-center">${(x.comparadas || 0).toLocaleString("pt-BR")}</td></tr>`;
      const cab = (t) => `<thead><tr><th>${t}</th><th class="is-right">Carteira antes</th><th class="is-right">Carteira depois</th><th class="is-right">Crescimento</th><th class="is-right">%</th><th class="is-center">Parcelas reajustadas</th><th class="is-center">Parcelas comparadas</th></tr></thead>`;
      let det = "";
      if (s.repMes) {
        if (!s.repDoc || s.repDoc.mes !== s.repMes) { try { s.repDoc = await lerCfg("contabil/carteira_repact/" + s.repMes); } catch (e) { s.repDoc = null; } }
        const d = s.repDoc;
        if (d) {
          const bases = Object.keys(d.bases || {}).filter((k) => k && k !== d.dia);
          det = `<div style="margin-top:12px"><b>${esc(nomeMes(d.mes))} · por empresa e empreendimento</b>${bases.length ? ` <small style="color:#b45309">· em ${bases.reduce((t, k) => t + d.bases[k], 0)} centro(s) a repactuação já estava aplicada às 9h10; a base foi ${bases.map(dt).join(", ")}</small>` : ""}
            <div class="cc-scroll"><table class="cc-table">${cab("Empresa / empreendimento")}<tbody>${(d.empresas || []).map((e) => linhaTab(Object.assign({ rot: e.nome }, e), ' style="background:#f8fafc;font-weight:700"')
              + (d.centros || []).filter((c) => (c.empresa ? c.empresa.id : "0") === e.id).map((c) => linhaTab(Object.assign({}, c, { rot: "  " + c.cc + " · " + c.nome }))).join("")).join("")}</tbody>
            <tfoot>${linhaTab(Object.assign({ rot: "Total" }, d.total)).replace(/<td/g, "<th").replace(/<\/td>/g, "</th>")}</tfoot></table></div>
            ${(d.pulados || []).length || (d.semBase || []).length ? `<p class="crb-nota">${(d.pulados || []).length ? (d.pulados.length + " centro(s) não lidos no Sienge: " + d.pulados.map((p) => esc(p.cc)).join(", ") + ". ") : ""}${(d.semBase || []).length ? (d.semBase.length + " centro(s) sem a leitura da manhã para comparar: " + d.semBase.map(esc).join(", ") + ".") : ""}</p>` : ""}</div>`;
        }
      }
      box.innerHTML = `<div class="crb-card-h"><b>Repactuação mensal <small style="color:#64748b;font-weight:600">· 1º dia útil, leitura das 9h10 × 18h</small></b>
          <div style="display:flex;gap:8px">${ehAdm ? `<button class="btn btn-outline" data-crb-rep-refazer${s.repRef ? " disabled" : ""}>${esc(s.repRef || "Refazer batimento")}</button>` : ""}${meses.length ? `<button class="btn btn-outline" data-crb-rep-xls>⬇ Excel</button>` : ""}</div></div>
        ${meses.length ? `<div class="cc-scroll"><table class="cc-table">${cab("Mês")}<tbody>${meses.map((m) => linhaTab(Object.assign({ rot: nomeMes(m.mes) + " · " + dt(m.dia) }, m), ` data-crb-rep-mes="${esc(m.mes)}" style="cursor:pointer;${s.repMes === m.mes ? "background:#ecfdf5;" : ""}"`)).join("")}</tbody></table></div>`
          : `<div class="crb-vazio">Ainda não há batimento. Ele roda no 1º dia útil de cada mês, às 18h, comparando as mesmas parcelas em aberto com a leitura das 9h10.</div>`}
        ${det}
        <p class="crb-nota">Crescimento = diferença de valor das mesmas parcelas em aberto entre a leitura das 9h10 e a das 18h do 1º dia útil; parcelas pagas, canceladas ou novas no dia ficam fora. Clique no mês para ver por empresa e empreendimento.</p>`;
      box.querySelectorAll("[data-crb-rep-mes]").forEach((tr) => { tr.onclick = () => { const m = tr.getAttribute("data-crb-rep-mes"); s.repMes = s.repMes === m ? "" : m; this.pintarRepact(ehAdm); }; });
      const bx = box.querySelector("[data-crb-rep-xls]");
      if (bx) bx.onclick = () => {
        const aoa = [["Repactuação mensal da carteira"], [], ["Mês", "Dia", "Carteira antes", "Carteira depois", "Crescimento", "%", "Parcelas reajustadas", "Parcelas comparadas"]];
        meses.forEach((m) => aoa.push([m.mes, dt(m.dia), m.antes, m.depois, m.crescimento, (m.pct || 0) / 100, m.reajustadas, m.comparadas]));
        if (s.repDoc && s.repMes) {
          aoa.push([], ["Detalhe " + s.repMes], ["Empresa", "Centro de custo", "Carteira antes", "Carteira depois", "Crescimento", "%", "Parcelas reajustadas", "Parcelas comparadas"]);
          (s.repDoc.centros || []).forEach((c) => aoa.push([(c.empresa && c.empresa.nome) || "", c.cc + " · " + c.nome, c.antes, c.depois, c.crescimento, (c.pct || 0) / 100, c.reajustadas, c.comparadas]));
        }
        baixarXlsx("Repactuacao-mensal.xlsx", aoa, [10, 40, 18, 18, 16, 8, 12, 12]);
      };
      const br = box.querySelector("[data-crb-rep-refazer]");
      if (br) br.onclick = () => this.refazerRepact(ehAdm);
    },
    async refazerRepact(ehAdm) {
      const s = this.st;
      if (s.repRef) return;
      const msg = "Refazer o batimento da repactuação agora? Lê todos os centros de custo no Sienge (só leitura) e compara com a leitura das 9h10. Só funciona no 1º dia útil do mês.";
      const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(msg) : confirm(msg);
      if (!ok) return;
      let primeira = true, erro = "";
      s.repRef = "Refazendo…"; this.pintarRepact(ehAdm);
      try {
        for (let volta = 0; volta < 80; volta++) {
          const r = await fetch("/api/carteira-repactuacao-refazer" + (primeira ? "?refazer=1" : ""), { method: "POST", headers: { Accept: "application/json" } });
          const d = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(d.error || "Falha ao refazer (" + r.status + ").");
          primeira = false;
          if (d.fase === "concluido") break;
          s.repRef = d.ocupado ? "Aguardando a rodada em andamento…" : "Refazendo… " + d.cc + " de " + d.de;
          this.pintarRepact(ehAdm);
          if (d.ocupado) await new Promise((ok2) => setTimeout(ok2, 15000));
        }
      } catch (e) { erro = (e && e.message) || "Falha ao refazer."; }
      s.repRef = ""; s.repDoc = null;
      try { s.repHist = await lerCfg("contabil/carteira_repact_hist"); } catch (e) {}
      if (erro) { if (window.showToast) window.showToast(erro, "error"); else alert(erro); }
      else if (window.showToast) window.showToast("Batimento da repactuação refeito.", "success");
      this.pintarRepact(ehAdm);
    },
    async recalcular() {
      const s = this.st;
      if (s.recalc) return;
      if (!confirm("Recalcular a carteira agora? Lê todos os centros de custo no Sienge (só leitura) e pode levar alguns minutos.")) return;
      s.recalc = "Recalculando…"; this.render();
      let primeira = true, erro = "";
      try {
        for (let volta = 0; volta < 80; volta++) {
          const r = await fetch("/api/carteira-recalcular" + (primeira ? "?refazer=1" : ""), { method: "POST", headers: { Accept: "application/json" } });
          const d = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(d.error || "Falha ao recalcular (" + r.status + ").");
          primeira = false;
          if (d.fase === "concluido") break;
          s.recalc = d.ocupado ? "Aguardando a rodada em andamento…" : "Recalculando… " + d.cc + " de " + d.de + " centros de custo";
          this.render();
          if (d.ocupado) await new Promise((ok) => setTimeout(ok, 15000));
        }
      } catch (e) { erro = (e && e.message) || "Falha ao recalcular."; }
      s.recalc = ""; s.porCc = {}; s.porEmp = {};
      if (erro) { if (window.showToast) window.showToast(erro, "error"); else alert(erro); }
      else if (window.showToast) window.showToast("Carteira recalculada.", "success");
      await this.init();
    },
    graficos(A, meses, hm) {
      this.charts.forEach((c) => { try { c.destroy(); } catch (e) {} }); this.charts = [];
      if (!window.Chart) return;
      const s = this.st;
      const verde = "#1b8253", vermelho = "#dc2626", azul = "#2563eb", ambar = "#f59e0b";
      const op = (extra) => Object.assign({ responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } } }, scales: { x: { grid: { display: false }, ticks: { font: { size: 10 } } }, y: { ticks: { font: { size: 10 }, callback: (v) => mi(v).replace("R$ ", "") } } } }, extra || {});
      const c1 = document.getElementById("crb-g1");
      // 19/12/2026: do início ao fim da carteira — todos os meses com parcela em aberto; vencido (antes do mês atual) em vermelho.
      const chave = (m) => (s.visao === "mes" ? m : m.slice(0, 4));
      const grupos = {};
      meses.forEach((m) => { const k = chave(m); const g = grupos[k] || (grupos[k] = { v: 0, a: 0 }); const v = valorMes(A.meses[m], s.met); if (m < hm) g.v += v; else g.a += v; });
      const lab1 = Object.keys(grupos).sort();
      this.charts.push(new Chart(c1, { type: "bar", data: { labels: s.visao === "mes" ? lab1.map(nomeMes) : lab1, datasets: [
        { label: "Vencido", data: lab1.map((k) => grupos[k].v), backgroundColor: vermelho, stack: "c", borderRadius: 2 },
        { label: "A vencer", data: lab1.map((k) => grupos[k].a), backgroundColor: verde, stack: "c", borderRadius: 2 }] },
        options: op({ plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { label: (x) => x.dataset.label + ": " + brl(x.raw) } } }, scales: { x: { stacked: true, grid: { display: false }, ticks: { font: { size: 10 } } }, y: { stacked: true, ticks: { font: { size: 10 }, callback: (v) => mi(v).replace("R$ ", "") } } } }) }));
      const faixas = ["1-30", "31-60", "61-90", "91-180", "181-360", "360+"];
      this.charts.push(new Chart(document.getElementById("crb-g2"), { type: "bar", data: { labels: faixas.map((f) => f + " d"), datasets: [{ label: "Vencido", data: faixas.map((f) => (A.venc.faixas[f] || {}).valor || 0), backgroundColor: ["#fcd34d", ambar, "#f97316", "#ef4444", vermelho, "#991b1b"], borderRadius: 3 }] }, options: op({ plugins: { legend: { display: false }, tooltip: { callbacks: { label: (x) => brl(x.raw) + " · " + ((A.venc.faixas[faixas[x.dataIndex]] || {}).contratos || 0) + " contratos" } } } }) }));
      const recM = Object.keys(A.receb || {}).sort().filter((m) => m <= hm).slice(-24);
      this.charts.push(new Chart(document.getElementById("crb-g3"), { type: "bar", data: { labels: recM.map(nomeMes), datasets: [{ label: "Interna", data: recM.map((m) => A.receb[m].interna), backgroundColor: verde, stack: "r" }, { label: "Jurídico", data: recM.map((m) => A.receb[m].juridico), backgroundColor: vermelho, stack: "r" }] }, options: op({ scales: { x: { stacked: true, grid: { display: false }, ticks: { font: { size: 10 } } }, y: { stacked: true, ticks: { font: { size: 10 }, callback: (v) => mi(v).replace("R$ ", "") } } } }) }));
      const atM = Object.keys(A.ativos || {}).sort().slice(-36);
      this.charts.push(new Chart(document.getElementById("crb-g4"), { data: { labels: atM.map(nomeMes), datasets: [
        { type: "line", label: "Lotes ativos", data: atM.map((m) => A.ativos[m] || 0), borderColor: azul, backgroundColor: azul, yAxisID: "y", tension: .25, pointRadius: 2 },
        { type: "bar", label: "Distratos", data: atM.map((m) => (A.distratos || {})[m] || 0), backgroundColor: vermelho, yAxisID: "y2", borderRadius: 3 }] },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } } }, scales: { x: { grid: { display: false }, ticks: { font: { size: 10 } } }, y: { position: "left", ticks: { font: { size: 10 } } }, y2: { position: "right", grid: { display: false }, beginAtZero: true, ticks: { font: { size: 10 }, precision: 0 } } } } }));
    }
  };

  window.CarteiraSocietariaApp = Societaria;
  window.CarteiraRecebiveisApp = Recebiveis;
  document.addEventListener("tabChanged", function (e) {
    if (e.detail === "carteira-societaria") Societaria.init();
    if (e.detail === "carteira-recebiveis") Recebiveis.init();
  });
})();
