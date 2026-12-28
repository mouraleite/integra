/* Viabilidade › Viabilidades › Resumo › "Gerar Relatório" (15/12/2026, pedido do Marcelo: trazer do ML Órion).
 * Igual ao Órion (ReportModal + ViabilityReport):
 * 1) janela "Configurar relatório de viabilidade": visões a incluir (Global, Empreendedor e cada parceiro), seções
 *    (capa/ficha técnica e indicadores/DRE sempre; fluxo de caixa e comparativo de cenários opcionais), granularidade
 *    do fluxo (mensal, trimestral, semestral, anual) e orientação da página (retrato ou paisagem);
 * 2) prévia em tela cheia, folha a folha, com zoom, "Ajustar à página" e "Imprimir / Salvar PDF";
 * 3) documento no padrão do Órion, por visão: capa (foto e logo), parecer executivo ("Análise crítica e sugestões de
 *    melhoria"), ficha técnica e marcos, dados gerais e físicos, quadro da parceria, premissas (preços, despesas, vendas e
 *    planos), DRE do negócio, resumo financeiro comparativo, comparativo de cenários e demonstrativo de fluxo de caixa
 *    detalhado por cenário (gráfico + tabela).
 * Colunas = as do Resumo: cenário aberto + os outros cenários da família e as fotos que estão marcados em "Selecionar
 * cenários" (quando "Comparar cenários" está ligado). Os números são os do motor da viabilidade do Integra, na visão
 * escolhida (fluxo e indicadores do empreendedor/parceiro, não um percentual sobre o global); DRE e indicadores são as
 * mesmas linhas do Resumo. Fotos só guardam os números do Resumo: nas outras tabelas aparecem com "–".
 * Não grava nada. */
(function () {
  const A = window.OrionViabilidadesApp;
  if (!A) return;

  const ROMANOS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const n0 = (v) => Number(v) || 0;
  const soma = (fl, c) => (fl || []).reduce((s, m) => s + n0(m[c]), 0);
  const fmtR = (v) => (v == null || isNaN(v) ? "–" : Number(Math.abs(v) < 0.005 ? 0 : v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const fmtP = (v) => (v == null || isNaN(v) ? "–" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%");
  const fmtA = (v) => (v == null || isNaN(v) ? "–" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 }));
  const fmtMil = (v) => (v == null || isNaN(v) ? "" : (Math.abs(v) < 5 ? 0 : v / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  // valor de saída entre parênteses; zero fica "–" (sem "(0,00)" nem "(-0,00)")
  const neg = (s) => (/^-?0,00$/.test(String(s)) ? "–" : `(${s})`);
  const lotesDe = (ph) => n0(ph.qtde_lotes_residenciais) + n0(ph.qtde_lotes_comerciais) + n0(ph.qtde_lotes_mistos);
  const condicoes = (rev) => {
    let c = (rev || {}).condicoes_pagamento_json;
    if (typeof c === "string") { try { c = JSON.parse(c); } catch (e) { c = []; } }
    if (!Array.isArray(c)) c = [];
    const out = [];
    c.forEach((x) => { if (x && Array.isArray(x.condicoes)) out.push(...x.condicoes); else if (x) out.push(x); });
    return out;
  };

  Object.assign(A, {
    /* ---------- 1. janela de configuração ---------- */
    relatorio() {
      const d = this.aberto && this.aberto.doc;
      if (!d) return;
      const visoes = this.relVisoesDisp();
      const ant = this.rel && this.rel.doc === d._id ? this.rel : null;
      this.rel = ant || { doc: d._id, visoes: [visoes.indexOf(this.aberto.visao) >= 0 ? this.aberto.visao : "Global"], fluxo: true, comparativo: true, gran: "year", orient: "portrait", zoom: 100, ajuste: "largura" };
      this.relConfig();
    },
    relVisoesDisp() {
      const r = this.resultados(this.aberto.doc), f = r && r.fases && r.fases[this.aberto.fase];
      const parc = Object.keys((f && f.r && f.r.indicators_parceiros) || {});
      return ["Global", "Empreendedor"].concat(parc);
    },
    relFechar() { ["ovr-config", "ovr-previa"].forEach((id) => { const el = document.getElementById(id); if (el) el.remove(); }); document.body.style.overflow = ""; },
    relConfig() {
      const g = this.rel, e = (s) => this.esc(s);
      let el = document.getElementById("ovr-config");
      if (!el) { el = document.createElement("div"); el.id = "ovr-config"; document.body.appendChild(el); }
      const prev = document.getElementById("ovr-previa"); if (prev) prev.remove();
      document.body.style.overflow = "";
      const caixa = "background:#f4f7f5;border:1px solid #dfe9e3;border-radius:10px;padding:14px 16px";
      const tit = (t) => `<div style="font-size:0.75rem;font-weight:800;color:#1c2e24;text-transform:uppercase;letter-spacing:.05em;margin-bottom:10px">${t}</div>`;
      const chk = (on, txt, acao, dis) => `<label style="display:flex;align-items:center;gap:10px;padding:4px 2px;cursor:${dis ? "not-allowed" : "pointer"};font-size:0.85rem;color:${dis ? "#6b8474" : "#1c2e24"}"><input type="checkbox" style="width:16px;height:16px;accent-color:#105436" ${on ? "checked" : ""} ${dis ? "disabled" : `onchange="${acao}"`}>${txt}</label>`;
      const rad = (on, txt, acao) => `<label style="display:flex;align-items:center;gap:10px;padding:4px 2px;cursor:pointer;font-size:0.85rem;color:#1c2e24"><input type="radio" style="width:16px;height:16px;accent-color:#105436" ${on ? "checked" : ""} onchange="${acao}">${txt}</label>`;
      const vis = this.relVisoesDisp();
      el.innerHTML = `<div style="position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:9000;display:flex;align-items:flex-start;justify-content:center;padding:5vh 16px;overflow:auto" onclick="if(event.target===this)OrionViabilidadesApp.relFechar()">
        <div role="dialog" aria-modal="true" aria-labelledby="ovr-tit" style="background:#fff;border-radius:12px;width:min(760px,100%);box-shadow:0 20px 50px rgba(0,0,0,.25)">
          <div style="display:flex;justify-content:space-between;align-items:center;padding:16px 20px;border-bottom:1px solid #e7f0ea"><h3 id="ovr-tit" style="margin:0;font-size:1.05rem;color:#105436">Configurar relatório de viabilidade</h3><button type="button" class="btn btn-fechar" onclick="OrionViabilidadesApp.relFechar()">Fechar</button></div>
          <div style="padding:16px 20px;display:flex;flex-direction:column;gap:14px">
            <div style="${caixa}">${tit("Visões a incluir")}<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px 16px">${vis.map((v) => chk(g.visoes.indexOf(v) >= 0, e(v), `OrionViabilidadesApp.relVisao('${e(v).replace(/'/g, "\\'")}')`)).join("")}</div>
              ${g.visoes.length ? "" : `<div style="color:#dc2626;font-size:0.75rem;margin-top:6px">Escolha ao menos uma visão para gerar o relatório.</div>`}</div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px">
              <div style="${caixa}">${tit("Seções do relatório")}
                ${chk(true, "Capa e ficha técnica (sempre)", "", true)}${chk(true, "Indicadores e DRE (sempre)", "", true)}
                ${chk(g.fluxo, "Fluxo de caixa (gráfico + tabela)", "OrionViabilidadesApp.rel.fluxo=this.checked")}
                ${chk(g.comparativo, "Comparativo de cenários", "OrionViabilidadesApp.rel.comparativo=this.checked")}
                <div style="font-size:0.72rem;color:#6b8474;margin-top:6px">O parecer executivo entra logo depois da capa quando estiver preenchido. As colunas são os cenários marcados no Resumo (Selecionar cenários).</div></div>
              <div style="${caixa}">${tit("Granularidade do fluxo")}
                ${[["month", "Mensal"], ["quarter", "Trimestral"], ["semester", "Semestral"], ["year", "Anual (recomendado)"]].map(([k, t]) => rad(g.gran === k, t, `OrionViabilidadesApp.rel.gran='${k}'`)).join("")}
                <div style="margin-top:12px">${tit("Orientação da página")}<div style="display:flex;gap:18px">${rad(g.orient === "portrait", "Retrato", "OrionViabilidadesApp.rel.orient='portrait'")}${rad(g.orient === "landscape", "Paisagem", "OrionViabilidadesApp.rel.orient='landscape'")}</div></div></div>
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px;padding:12px 20px;border-top:1px solid #e7f0ea"><button type="button" class="btn btn-outline" style="height:40px" onclick="OrionViabilidadesApp.relFechar()">Cancelar</button><button type="button" class="btn btn-primary" style="height:40px" ${g.visoes.length ? "" : "disabled"} onclick="OrionViabilidadesApp.relPrevia()">Gerar relatório (prévia)</button></div>
        </div></div>`;
    },
    relVisao(v) { const l = this.rel.visoes; const i = l.indexOf(v); if (i >= 0) l.splice(i, 1); else l.push(v); const ord = this.relVisoesDisp(); l.sort((a, b) => ord.indexOf(a) - ord.indexOf(b)); this.relConfig(); },

    /* ---------- 2. prévia ---------- */
    relPrevia() {
      const g = this.rel;
      if (!g || !g.visoes.length) return;
      let html;
      try { html = this.relDocumento(); } catch (err) { console.error("[Relatório]", err); window.alert("Não consegui montar o relatório: " + ((err && err.message) || err)); return; }
      const cfg = document.getElementById("ovr-config"); if (cfg) cfg.remove();
      let el = document.getElementById("ovr-previa");
      if (!el) { el = document.createElement("div"); el.id = "ovr-previa"; document.body.appendChild(el); }
      document.body.style.overflow = "hidden";
      const b = "border:none;background:rgba(255,255,255,.12);color:#fff;border-radius:6px;height:32px;min-width:32px;padding:0 10px;cursor:pointer;font-size:0.9rem";
      el.innerHTML = `<div style="position:fixed;inset:0;z-index:9000;background:#e2e8f0;display:flex;flex-direction:column">
        <div style="background:#0f2e1f;color:#fff;padding:10px 16px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
          <div style="display:flex;align-items:center;gap:14px"><button type="button" style="${b}" onclick="OrionViabilidadesApp.relConfig()">← Voltar às configurações</button><b style="font-size:1rem">Prévia do relatório</b></div>
          <div style="display:flex;align-items:center;gap:8px">
            <div style="display:flex;align-items:center;gap:4px;background:rgba(255,255,255,.08);border-radius:8px;padding:3px"><button type="button" style="${b}" title="Reduzir" onclick="OrionViabilidadesApp.relZoom(-10)">−</button><span id="ovr-zoom" style="width:48px;text-align:center;font-size:0.85rem">${g.zoom}%</span><button type="button" style="${b}" title="Ampliar" onclick="OrionViabilidadesApp.relZoom(10)">+</button><button type="button" style="${b}" id="ovr-ajuste" title="${g.ajuste === "largura" ? "Ajustar à página" : "Voltar para 100%"}" onclick="OrionViabilidadesApp.relAjustar()">⤢</button></div>
            <button type="button" class="btn btn-primary" style="height:36px" onclick="OrionViabilidadesApp.relImprimir()">🖨 Imprimir / Salvar PDF</button>
            <button type="button" class="btn btn-fechar" onclick="OrionViabilidadesApp.relFechar()">Fechar</button></div></div>
        <iframe id="ovr-doc" title="Prévia do relatório" style="flex:1;border:0;width:100%;background:#e2e8f0"></iframe></div>`;
      const fr = document.getElementById("ovr-doc");
      fr.srcdoc = html;
      fr.onload = () => this.relAplicarZoom();
    },
    relAplicarZoom() {
      const fr = document.getElementById("ovr-doc"), z = document.getElementById("ovr-zoom");
      if (!fr || !fr.contentDocument || !fr.contentDocument.body) return;
      fr.contentDocument.body.style.zoom = String(this.rel.zoom / 100);
      if (z) z.textContent = this.rel.zoom + "%";
    },
    relZoom(p) { this.rel.zoom = Math.min(200, Math.max(30, this.rel.zoom + p)); this.relAplicarZoom(); },
    relAjustar() {
      const g = this.rel;
      if (g.ajuste === "largura") { const alt = g.orient === "landscape" ? 794 : 1122; g.zoom = Math.min(200, Math.max(20, Math.floor(((window.innerHeight - 110) / alt) * 100))); g.ajuste = "pagina"; }
      else { g.zoom = 100; g.ajuste = "largura"; }
      const bt = document.getElementById("ovr-ajuste"); if (bt) bt.title = g.ajuste === "largura" ? "Ajustar à página" : "Voltar para 100%";
      this.relAplicarZoom();
    },
    relImprimir() {
      const fr = document.getElementById("ovr-doc");
      if (!fr || !fr.contentWindow) return;
      const body = fr.contentDocument.body, z = body.style.zoom;
      body.style.zoom = "1";
      fr.contentWindow.focus();
      fr.contentWindow.print();
      body.style.zoom = z;
    },

    /* ---------- 3. dados das colunas ---------- */
    relFluxoVisao(r, visao) {
      if (visao === "Empreendedor" && r.monthly_cashflow_empreendedor) return r.monthly_cashflow_empreendedor;
      if (r.monthly_cashflow_parceiros && r.monthly_cashflow_parceiros[visao]) return r.monthly_cashflow_parceiros[visao];
      return r.monthly_cashflow || [];
    },
    relIndVisao(r, visao) {
      if (visao === "Empreendedor" && r.indicators_empreendedor) return r.indicators_empreendedor;
      if (r.indicators_parceiros && r.indicators_parceiros[visao]) return r.indicators_parceiros[visao];
      return r.indicators || {};
    },
    /** Colunas do relatório numa visão: cenário aberto + família e fotos marcados no Resumo. */
    relColunas(visao) {
      const d = this.aberto.doc, a = this.aberto, V = window.OrionViabilidadeCalc;
      const comparar = this.ov && this.ov.comparar !== false, ocultas = (this.ov && this.ov.ocultas) || {};
      const viva = (doc, fx, faseIdx, atual) => {
        const fases = this.fasesDe(doc) || [];
        const fase = fases[Math.min(faseIdx, fases.length - 1)] || {};
        const fl = this.relFluxoVisao(fx.r, visao), ind = this.relIndVisao(fx.r, visao);
        const dre = {}; (V && V.dre ? V.dre(fl) : []).forEach((l) => { dre[l.nome] = l; });
        const v = this.resumoDe({ ind, dre, ph: fase.physical_data || {}, dt: fase.dates || {}, doc });
        return { nome: doc.project_name, atual, doc, fase, fl, ind, v, ph: fase.physical_data || {}, dt: fase.dates || {}, ex: fase.exchanges || {}, rev: fase.revenue || {}, exp: fase.expenses || {}, con: fase.construction || {}, tax: fase.taxes || {}, criado: String(doc.created_at || doc.criado_em || doc.importado_em || "") };
      };
      const res = this.resultados(d);
      const cols = [viva(d, res.fases[a.fase], a.fase, true)];
      if (comparar) {
        this.familiaToda(d).filter((x) => x._id !== d._id && !ocultas["f_" + x._id]).forEach((x) => { const rx = this.resultados(x); const fx = rx.fases && rx.fases[0]; if (fx && fx.r) cols.push(viva(x, fx, 0, false)); });
        (d.fotos || []).forEach((x, k) => { if (ocultas["s_" + x.id]) return; if ((x.visao || "Global") !== visao) return; cols.push({ nome: `Foto ${k + 1}${x.nome ? " – " + x.nome : ""}${x.oficial ? " (oficial)" : ""}`, foto: x, v: x.valores || {}, criado: String(x.em || "") }); });
      }
      // como no Órion: cenário aberto = I; os outros em ordem de criação
      const outros = cols.slice(1).sort((x, y) => x.criado.localeCompare(y.criado));
      return [cols[0]].concat(outros).map((c, i) => Object.assign(c, { titulo: "CENÁRIO " + (ROMANOS[i] || i + 1) }));
    },
    /** Agrupa o fluxo mensal pela granularidade, com o calendário do lançamento (sem data: Ano 1, Ano 2…). */
    relAgrupar(c, gran) {
      const fl = c.fl || [];
      const [ai, mi] = String((c.dt || {}).data_lancamento || "").split("-").map(Number);
      const tem = ai > 1900 && mi >= 1 && mi <= 12;
      const tam = { month: 1, quarter: 3, semester: 6, year: 12 }[gran] || 12;
      const grupos = new Map();
      let acc = 0;
      fl.forEach((m, i) => {
        let k, rot;
        if (tem) {
          const t = ai * 12 + (mi - 1) + i, ano = Math.floor(t / 12), mes = t % 12;
          if (tam === 1) { k = `${ano}-${String(mes + 1).padStart(2, "0")}`; rot = `${MESES[mes]}/${String(ano).slice(2)}`; }
          else if (tam === 12) { k = String(ano); rot = String(ano); }
          else { const p = Math.floor(mes / tam) + 1; k = `${ano}-${p}`; rot = `${p}${tam === 3 ? "T" : "S"}${String(ano).slice(2)}`; }
        } else {
          const p = Math.floor(i / tam) + 1;
          k = String(p).padStart(4, "0"); rot = tam === 1 ? `Mês ${p}` : tam === 12 ? `Ano ${p}` : `${tam === 3 ? "Tri" : "Sem"} ${p}`;
        }
        if (!grupos.has(k)) grupos.set(k, { k, rot, Receitas_Entrada: 0, Receitas_Parcelas: 0, Receitas_Juros: 0, Receitas: 0, Funding_Entrada: 0, Impostos: 0, Obras: 0, Obras_Proj: 0, Terreno: 0, Funding_Despesas: 0, Despesas_Mkt: 0, Despesas_Com: 0, Despesas: 0, Fluxo: 0, Acumulado: 0 });
        const g = grupos.get(k);
        ["Receitas_Entrada", "Receitas_Parcelas", "Receitas_Juros", "Receitas", "Funding_Entrada", "Impostos", "Obras", "Obras_Proj", "Terreno", "Funding_Despesas", "Despesas_Mkt", "Despesas_Com", "Despesas"].forEach((x) => { g[x] += n0(m[x]); });
        const f = m.Fluxo_de_Caixa != null ? n0(m.Fluxo_de_Caixa) : n0(m.Receitas) - n0(m.Obras) - n0(m.Despesas) - n0(m.Impostos) - n0(m.Terreno) + n0(m.Funding_Entrada) - n0(m.Funding_Despesas);
        g.Fluxo += f; acc += f; g.Acumulado = acc;
      });
      return [...grupos.values()].map((g) => Object.assign(g, { entradas: g.Receitas + g.Funding_Entrada, saidas: g.Impostos + g.Obras + g.Terreno + g.Despesas + g.Funding_Despesas }));
    },

    /* ---------- 4. documento ---------- */
    relDocumento() {
      const g = this.rel, d = this.aberto.doc, e = (s) => this.esc(s);
      const base = location.origin + "/";
      const logo = base + "assets/marca/" + encodeURIComponent("logo moura leite loteamentos.png");
      const fundo = base + "assets/viabilidade/fundo-capa.jpg";
      const pais = g.orient === "landscape";
      const W = pais ? "297mm" : "210mm", H = pais ? "210mm" : "297mm";
      const hoje = new Date().toLocaleDateString("pt-BR");
      const cab = (t, visao) => `<div class="cab"><img src="${logo}" alt="Moura Leite"><div class="cab-d"><b>${e(t || d.project_name)}</b><span>Visão: ${e(visao)}</span></div></div>`;
      const nomesCols = (cols) => cols.map((c) => `<th class="n col${c.atual ? " at" : ""}">${e(c.titulo)}<small>${e(c.nome || "")}</small></th>`).join("");
      const vazio = (cols, f) => cols.map((c) => `<td class="n${c.atual ? " at" : ""}">${c.foto ? "–" : f(c)}</td>`).join("");
      const paginas = [];

      g.visoes.forEach((visao, vi) => {
        const cols = this.relColunas(visao), at = cols[0];
        const ph = at.ph, dt = at.dt;
        const vgvBase = n0(ph.area_lotes_residenciais) * n0(ph.valor_venda_residencial_m2) + n0(ph.area_lotes_comerciais) * n0(ph.valor_venda_comercial_m2) + n0(ph.area_lotes_mistos) * n0(ph.valor_venda_misto_m2);
        const lot = lotesDe(ph);

        // 1. capa
        paginas.push(`<section class="pg capa${vi === 0 ? " primeira" : ""}" style="background-image:linear-gradient(180deg,rgba(255,255,255,.92),rgba(255,255,255,.55) 45%,rgba(255,255,255,.92)),url('${fundo}')">
          <img class="capa-logo" src="${logo}" alt="Moura Leite">
          <h1>ANÁLISE DE VIABILIDADE</h1><h1 style="margin-bottom:40px">ECONÔMICO-FINANCEIRA</h1>
          <h3>PROJETO: ${e(String(d.project_name || "").toUpperCase())}</h3><h4>LOCALIZAÇÃO: ${e(String(d.city || "Não informado").toUpperCase())}</h4><h4>DATA: ${hoje}</h4><h4>VISÃO: ${e(visao === "Global" ? "GLOBAL" : visao.toUpperCase())}</h4>
          <div class="capa-txt"><p>A análise a seguir tem o objetivo de apoiar a avaliação, pertinência e o potencial de sucesso. No contexto atual, não consideramos nenhuma estrutura de financiamento do projeto em nenhuma etapa, utilizando, portanto, recursos próprios.</p><p>Entre os principais indicadores a serem analisados, destacam-se a Taxa Interna de Retorno (TIR) e o Payback, sinalizando rentabilidade e o tempo necessário para que o projeto gere retorno sobre o investimento e exposição máxima de caixa, a fim de mitigar risco quanto à otimização dos recursos.</p></div></section>`);

        // 1.5 parecer executivo
        if (d.parecer_executivo) {
          const sim = d.parecer_original_ia && this.semelhancaIA ? this.semelhancaIA(d.parecer_original_ia, d.parecer_executivo) : null;
          paginas.push(`<section class="pg">${cab(null, visao)}<h1 class="t1">ANÁLISE CRÍTICA E SUGESTÕES DE MELHORIA</h1><h2 class="t2">Estudo de Viabilidade de Novas Áreas — ${e(d.city || d.project_name)}</h2>
            <div class="md">${this.markdown(d.parecer_executivo)}</div>${sim != null ? `<p class="nota">Nota: ${sim}% deste parecer foi gerado originalmente por inteligência artificial.</p>` : ""}</section>`);
        }

        // 2. ficha técnica, marcos, dados gerais e físicos
        const areas = [["Lotes residenciais", "area_lotes_residenciais"], ["Lotes comerciais", "area_lotes_comerciais"], ["Lotes mistos", "area_lotes_mistos"], ["Sistema viário", "area_sistema_viario"], ["Área institucional", "area_institucional"], ["Área verde / APP", "area_verde"], ["Sistema de lazer", "sistema_lazer"], ["Associação / não vendável", "area_associacao"]];
        paginas.push(`<section class="pg">${cab(null, visao)}
          <div class="g2"><div><h2 class="h">Ficha técnica</h2><table class="kv"><tr><td>Área total</td><td class="n">${fmtA(ph.area_total)} m²</td></tr><tr><td>Total de lotes</td><td class="n">${lot}</td></tr><tr><td>Ticket médio</td><td class="n">R$ ${fmtR(lot ? vgvBase / lot : 0)}</td></tr><tr><td>VGV total projetado</td><td class="n">R$ ${fmtR(vgvBase)}</td></tr></table></div>
          <div><h2 class="h">Marcos do projeto</h2><table class="kv"><tr><td>Registro (RI)</td><td class="n">${this.D(dt.data_registro)}</td></tr><tr><td>Lançamento</td><td class="n">${this.D(dt.data_lancamento)}</td></tr><tr><td>Início de obras</td><td class="n">${this.D(dt.data_inicio_obras)}</td></tr></table></div></div>
          <h3 class="h3">DADOS GERAIS</h3><table class="t"><thead><tr><th colspan="2">PROJETO URBANÍSTICO${ph.tipo_projeto ? " – " + e(String(ph.tipo_projeto).toUpperCase()) : ""}</th>${nomesCols(cols)}</tr></thead><tbody>
            <tr class="b"><td colspan="2">Área total</td>${vazio(cols, (c) => fmtA(c.ph.area_total))}</tr>
            ${areas.map(([t, k]) => `<tr><td class="sub">${t}</td><td></td>${vazio(cols, (c) => (n0(c.ph[k]) ? fmtA(c.ph[k]) : "–"))}</tr>`).join("")}</tbody></table>
          <h3 class="h3">DADOS FÍSICOS</h3><table class="t"><thead><tr><th>Descrição</th><th>Unidade</th>${nomesCols(cols)}</tr></thead><tbody>
            <tr><td>Número de lotes</td><td>unidades</td>${vazio(cols, (c) => lotesDe(c.ph))}</tr><tr><td>Área total</td><td>m²</td>${vazio(cols, (c) => fmtA(c.ph.area_total))}</tr></tbody></table></section>`);

        // 3. quadro da parceria
        const terr = [];
        cols.forEach((c) => { let l = (c.ex || {}).abertura_terrenistas_json; if (typeof l === "string") { try { l = JSON.parse(l); } catch (er) { l = []; } } (Array.isArray(l) ? l : []).forEach((t) => { const nm = `${t.nome || t.tipo || "Parceiro"} (${t.tipo || "Proprietário"})`; if (terr.indexOf(nm) < 0) terr.push(nm); }); });
        const pTerr = (c, nm) => { let l = (c.ex || {}).abertura_terrenistas_json; if (typeof l === "string") { try { l = JSON.parse(l); } catch (er) { l = []; } } const t = (Array.isArray(l) ? l : []).find((x) => `${x.nome || x.tipo || "Parceiro"} (${x.tipo || "Proprietário"})` === nm); return t ? fmtP(t.percentual || 0) : "–"; };
        const lp = (t, f) => `<tr><td class="sub">${t}</td>${vazio(cols, f)}</tr>`;
        paginas.push(`<section class="pg">${cab(null, visao)}<h3 class="h3">Quadro parceria</h3><table class="t"><thead><tr><th>Parceiro</th>${nomesCols(cols)}</tr></thead><tbody>
          <tr class="s"><td colspan="${cols.length + 1}">Composição na área</td></tr>${lp("Proprietários originais", (c) => fmtP(c.ex.perc_area_terrenista || 0))}${lp("Investidor", (c) => fmtP(c.ex.perc_area_investidor || 0))}${lp("Loteador", (c) => fmtP(c.ex.perc_area_empreendedor || 0))}
          <tr class="s"><td colspan="${cols.length + 1}">Percentual parceria (VGV ponderado)</td></tr>${lp("Proprietário (terrenista)", (c) => fmtP(c.ex.perc_parceria_terrenista || 0))}${lp("Investidor", (c) => fmtP(c.ex.perc_parceria_investidor || 0))}${lp("Empreendedor", (c) => fmtP(c.ex.perc_parceria_empreendedor || 0))}
          ${terr.length ? `<tr class="s"><td colspan="${cols.length + 1}">Abertura de parceiros detalhada</td></tr>${terr.map((nm) => lp(e(nm), (c) => pTerr(c, nm))).join("")}` : ""}</tbody></table>

        ${(() => {
          // 4. premissas (na mesma folha quando couber)
          const vgvB = (c) => { const p = n0(c.exp.comissao_corretagem_valor); const l = soma(c.fl, "Receitas"); return p < 100 ? l / (1 - p / 100) : 0; };
          const vgvL = (c) => soma(c.fl, "Receitas") - soma(c.fl, "Impostos_PIS") - soma(c.fl, "Impostos_COFINS");
          const areaV = (c) => n0(c.ph.area_lotes_residenciais) + n0(c.ph.area_lotes_comerciais) + n0(c.ph.area_lotes_mistos);
          const desp = [["PROJETO E APROVAÇÃO", "VGV", (c) => [c.con.custo_projetos, c.con.custo_projetos_tipo, soma(c.fl, "Obras_Proj")]], ["IMPOSTOS", "CARTEIRA", (c) => [c.tax.aliquota_total, "%", soma(c.fl, "Impostos")]], ["G&A – ESTRUTURA", "CARTEIRA", (c) => [c.exp.adm_valor, c.exp.adm_tipo, soma(c.fl, "Despesas_Adm")]], ["COMISSÕES", "VGV", (c) => [c.exp.comissao_corretagem_valor, "%", vgvB(c) * n0(c.exp.comissao_corretagem_valor) / 100]], ["MARKETING", "VGV", (c) => [c.exp.marketing_valor, c.exp.marketing_tipo, soma(c.fl, "Despesas_Mkt")]], ["COMERCIAL", "VGV", (c) => [c.exp.comercial_valor, c.exp.comercial_tipo, soma(c.fl, "Despesas_Com")]]];
          const conds = []; cols.forEach((c) => { if (!c.foto) condicoes(c.rev).forEach((x) => { const nm = x && x.nome; if (nm && conds.indexOf(nm) < 0) conds.push(nm); }); }); conds.sort((a, b) => a.localeCompare(b, "pt-BR"));
          const cond = (c, nm) => condicoes(c.rev).find((x) => x.nome === nm);
          const jurosM = (c) => { const a = parseFloat(String(c.rev.taxa_juros_vendas || "0").replace(",", ".")) || 0; return (Math.pow(1 + a / 100, 1 / 12) - 1) * 100; };
          return `<h3 class="h3" style="margin-top:22px">Premissas</h3><table class="t"><thead><tr><th>PREÇOS</th><th></th>${nomesCols(cols)}</tr></thead><tbody>
            <tr><td>VGV bruto</td><td>R$</td>${vazio(cols, (c) => fmtR(vgvB(c)))}</tr><tr><td>VGV líquido</td><td>R$</td>${vazio(cols, (c) => fmtR(vgvL(c)))}</tr><tr><td>Preço médio de venda</td><td>R$/m²</td>${vazio(cols, (c) => fmtR(areaV(c) ? vgvB(c) / areaV(c) : 0))}</tr></tbody></table>
            <table class="t" style="margin-top:10px"><thead><tr><th>DESPESAS</th><th>BASE</th>${cols.map((c) => `<th class="n col${c.atual ? " at" : ""}" colspan="2">${e(c.titulo)}</th>`).join("")}</tr><tr><th colspan="2"></th>${cols.map((c) => `<th class="n${c.atual ? " at" : ""}">%</th><th class="n${c.atual ? " at" : ""}">R$</th>`).join("")}</tr></thead><tbody>
            ${desp.map(([t, b, f]) => `<tr><td>${t}</td><td>${b}</td>${cols.map((c) => { if (c.foto) return `<td class="n">–</td><td class="n">–</td>`; const [p, tp, v] = f(c); return `<td class="n${c.atual ? " at" : ""}">${(tp || "%") === "%" ? fmtP(n0(p)) : "–"}</td><td class="n${c.atual ? " at" : ""}">${v > 0 ? fmtR(v) : "–"}</td>`; }).join("")}</tr>`).join("")}</tbody></table>
            ${conds.length ? `<h3 class="h3" style="margin-top:14px">Vendas e planos</h3><table class="t"><thead><tr><th></th>${nomesCols(cols)}</tr></thead><tbody>
              <tr class="s"><td colspan="${cols.length + 1}">VENDAS</td></tr>${conds.map((nm) => `<tr><td class="sub">${e(nm)}</td>${vazio(cols, (c) => { const x = cond(c, nm); return x ? fmtA(x.perc) + "%" : "–"; })}</tr>`).join("")}
              <tr class="s"><td colspan="${cols.length + 1}">TAXA DE JUROS (a.m.)</td></tr>${conds.map((nm) => `<tr><td class="sub">${e(nm)}</td>${vazio(cols, (c) => { const x = cond(c, nm); return !x ? "–" : x.aplica_juros ? jurosM(c).toLocaleString("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 4 }) + "%" : "0,0000%"; })}</tr>`).join("")}</tbody></table>` : ""}`;
        })()}</section>`);

        // 5. DRE do negócio (as linhas do Resumo do Integra)
        const L = this.LINHAS_RESUMO || [];
        let emDre = false;
        const linhasDre = L.filter(([n, , t]) => { if (t === "sec") { emDre = n === "DRE"; return false; } return emDre; });
        const valC = (c, n) => { const ANT = this.ANTIGOS_RESUMO || {}; return c.v[n] !== undefined ? c.v[n] : ANT[n] !== undefined ? c.v[ANT[n]] : null; };
        const celR = (c, n, t) => { const v = valC(c, n); if (v == null) return "–"; if (t === "%") return fmtP(v); return v < 0 ? neg(fmtR(-v)) : fmtR(v); };
        paginas.push(`<section class="pg">${cab("DRE NEGÓCIO", visao)}<table class="t"><thead><tr><th></th>${nomesCols(cols)}</tr></thead><tbody>
          ${linhasDre.map(([n, , t, peso]) => { const sub = n.indexOf("· ") === 0, nm = sub ? n.slice(2) : n; return `<tr class="${peso === 2 ? "tot" : peso === 1 ? "b" : ""}"><td class="${sub ? "sub" : ""}">${e(peso ? nm.toUpperCase() : nm)}</td>${cols.map((c) => `<td class="n${c.atual ? " at" : ""}">${celR(c, n, t)}</td>`).join("")}</tr>`; }).join("")}</tbody></table></section>`);

        // 6. resumo financeiro comparativo
        const grupos = cols.map((c) => (c.foto ? null : this.relAgrupar(c, g.gran)));
        const nomeGran = { month: "mensal", quarter: "trimestral", semester: "semestral", year: "anual" }[g.gran];
        if (g.fluxo) {
          const chaves = [];
          grupos.forEach((gr) => (gr || []).forEach((x) => { if (!chaves.some((k) => k.k === x.k)) chaves.push({ k: x.k, rot: x.rot }); }));
          chaves.sort((a, b) => a.k.localeCompare(b.k));
          const vivas = cols.map((c, i) => ({ c, gr: grupos[i] })).filter((x) => x.gr);
          paginas.push(`<section class="pg">${cab("Resumo financeiro (" + nomeGran + ")", visao)}<h3 class="h3">Detalhamento financeiro comparativo <small>(valores em R$ mil)</small></h3>
            <table class="t mini"><thead><tr><th rowspan="2">Período</th>${vivas.map(({ c }) => `<th class="n col${c.atual ? " at" : ""}" colspan="4">${e(c.titulo)}</th>`).join("")}</tr><tr>${vivas.map(({ c }) => ["Entradas", "Saídas", "Líquido", "Acumulado"].map((t) => `<th class="n${c.atual ? " at" : ""}">${t}</th>`).join("")).join("")}</tr></thead><tbody>
            ${chaves.map((k) => `<tr><td>${e(k.rot)}</td>${vivas.map(({ c, gr }) => { const x = gr.find((y) => y.k === k.k); const at2 = c.atual ? " at" : ""; return x ? `<td class="n${at2}">${fmtMil(x.entradas)}</td><td class="n${at2}">${neg(fmtMil(Math.abs(x.saidas)))}</td><td class="n${at2}${x.Fluxo < 0 ? " vm" : ""}"><b>${fmtMil(x.Fluxo)}</b></td><td class="n${at2}${x.Acumulado < 0 ? " vm" : ""}">${fmtMil(x.Acumulado)}</td>` : `<td></td><td></td><td></td><td></td>`; }).join("")}</tr>`).join("")}</tbody></table></section>`);
        }

        // 7. comparativo de cenários
        if (g.comparativo && cols.length > 1) {
          const ind = (c, k) => (c.foto ? null : n0(c.ind[k]));
          const li = (t, f) => `<tr><td class="sub">${t}</td>${cols.map((c) => `<td class="n${c.atual ? " at" : ""}">${f(c)}</td>`).join("")}</tr>`;
          const sec = (t) => `<tr class="s"><td colspan="${cols.length + 1}">${t}</td></tr>`;
          const vr = (c, n, t) => celR(c, n, t);
          paginas.push(`<section class="pg">${cab("Comparativo de cenários", visao)}<table class="t"><thead><tr><th>Indicador</th>${nomesCols(cols)}</tr></thead><tbody>
            ${sec("INDICADORES")}${li("TIR mensal", (c) => vr(c, "TIR mensal", "%"))}${li("TIR anual", (c) => vr(c, "TIR anual", "%"))}${li("MTIR anual", (c) => vr(c, "MTIR anual", "%"))}${li("VPL", (c) => vr(c, "VPL", "R$"))}${li("Exposição máxima de caixa", (c) => vr(c, "Exposição máxima de caixa", "R$"))}${li("Exposição de caixa / investimento", (c) => vr(c, "· Exposição / investimento", "%"))}${li("Mês da exposição máxima", (c) => { const v = valC(c, "Mês da exposição máxima"); return v == null ? "–" : Math.round(v); })}
            ${sec("RENTABILIDADE")}${li("(Investimento / retorno) sem juros", (c) => (c.foto ? "–" : fmtP(ind(c, "retorno_sem_juros"))))}${li("(Investimento / retorno) com juros", (c) => (c.foto ? "–" : fmtP(ind(c, "retorno_com_juros"))))}${li("Payback (meses)", (c) => { const v = valC(c, "Payback (mês)"); return v == null ? "–" : Math.round(v); })}
            ${sec("MARGEM BRUTA E LÍQUIDA")}${li("Margem bruta (R$)", (c) => vr(c, "Margem bruta", "R$"))}${li("Margem bruta (%)", (c) => vr(c, "Margem bruta (%)", "%"))}${li("Margem líquida (R$)", (c) => vr(c, "Lucro líquido", "R$"))}${li("Margem líquida (%)", (c) => vr(c, "Lucro líquido (%)", "%"))}
            ${sec("DURAÇÃO DO EMPREENDIMENTO")}${li("Meses", (c) => { const v = valC(c, "Vida (meses)"); return v == null ? "–" : Math.round(v); })}${li("Anos", (c) => { const v = valC(c, "Vida (meses)"); return v == null ? "–" : fmtA(v / 12); })}</tbody></table></section>`);
        }

        // 8. demonstrativo de fluxo de caixa detalhado, por cenário
        if (g.fluxo) {
          cols.forEach((c, i) => {
            const gr = grupos[i];
            if (!gr || !gr.length) return;
            const temTerr = gr.some((x) => Math.abs(x.Terreno) > 0.5), temCap = gr.some((x) => Math.abs(x.Funding_Entrada) > 0.5);
            const linhas = gr.map((x) => {
              const ga = x.Despesas - x.Despesas_Mkt - x.Despesas_Com, obras = x.Obras - x.Obras_Proj;
              const ini = x.Acumulado - x.Fluxo;
              return `<tr><td>${e(x.rot)}</td><td class="n">${fmtMil(x.Receitas_Entrada)}</td><td class="n">${fmtMil(x.Receitas_Parcelas)}</td><td class="n">${fmtMil(x.Receitas_Juros)}</td>${temCap ? `<td class="n">${fmtMil(x.Funding_Entrada)}</td>` : ""}<td class="n b">${fmtMil(x.entradas)}</td>
                <td class="n">${neg(fmtMil(x.Impostos))}</td><td class="n">${neg(fmtMil(obras))}</td><td class="n">${neg(fmtMil(x.Obras_Proj))}</td>${temTerr ? `<td class="n">${neg(fmtMil(x.Terreno))}</td>` : ""}<td class="n">${neg(fmtMil(x.Funding_Despesas))}</td><td class="n">${neg(fmtMil(x.Despesas_Mkt))}</td><td class="n">${neg(fmtMil(x.Despesas_Com))}</td><td class="n">${neg(fmtMil(ga))}</td><td class="n b">${neg(fmtMil(x.saidas))}</td>
                <td class="n b${x.Fluxo < 0 ? " vm" : ""}">${fmtMil(x.Fluxo)}</td><td class="n">${fmtMil(ini)}</td><td class="n${x.Acumulado < 0 ? " vm" : ""}">${fmtMil(x.Acumulado)}</td></tr>`;
            }).join("");
            const tot = gr.reduce((s, x) => { ["Receitas_Entrada", "Receitas_Parcelas", "Receitas_Juros", "Funding_Entrada", "entradas", "Impostos", "Obras", "Obras_Proj", "Terreno", "Funding_Despesas", "Despesas_Mkt", "Despesas_Com", "Despesas", "saidas", "Fluxo"].forEach((k) => { s[k] = (s[k] || 0) + x[k]; }); return s; }, {});
            paginas.push(`<section class="pg">${cab("Fluxo de caixa detalhado", visao)}
              <div class="dfc-tit">DEMONSTRATIVO DE FLUXO DE CAIXA – VISÃO ${e(visao === "Global" ? "TOTAL NEGÓCIO" : visao.toUpperCase())} <small>(valores em R$ mil)</small></div><div class="dfc-sub">${e(c.titulo)} · ${e(c.nome || "")}</div>
              ${this.relGrafico(gr, pais)}
              <table class="t mini dfc"><thead>
                <tr><th rowspan="3">${g.gran === "year" ? "ANO" : "PERÍODO"}</th><th colspan="${temCap ? 5 : 4}" class="c">ENTRADAS</th><th colspan="${temTerr ? 9 : 8}" class="c">SAÍDAS</th><th rowspan="3" class="n">FCF</th><th rowspan="3" class="n">SALDO INICIAL</th><th rowspan="3" class="n">SALDO FINAL</th></tr>
                <tr><th rowspan="2" class="n">ENTRADA</th><th rowspan="2" class="n">PARCELA</th><th rowspan="2" class="n">JUROS</th>${temCap ? `<th rowspan="2" class="n">CAPTAÇÃO</th>` : ""}<th class="n">TOTAL</th><th rowspan="2" class="n">TRIBUTOS</th><th rowspan="2" class="n">OBRAS</th><th rowspan="2" class="n">PROJETO</th>${temTerr ? `<th rowspan="2" class="n">TERRENO</th>` : ""}<th rowspan="2" class="n" title="Juros e amortização da captação">CAPTAÇÃO</th><th rowspan="2" class="n">MKT</th><th rowspan="2" class="n">COMERCIAL</th><th rowspan="2" class="n">G&amp;A</th><th class="n">TOTAL</th></tr>
                <tr><th class="n">ENTRADAS</th><th class="n">SAÍDAS</th></tr></thead><tbody>${linhas}
                <tr class="tot"><td>TOTAL</td><td class="n">${fmtMil(tot.Receitas_Entrada)}</td><td class="n">${fmtMil(tot.Receitas_Parcelas)}</td><td class="n">${fmtMil(tot.Receitas_Juros)}</td>${temCap ? `<td class="n">${fmtMil(tot.Funding_Entrada)}</td>` : ""}<td class="n">${fmtMil(tot.entradas)}</td><td class="n">${neg(fmtMil(tot.Impostos))}</td><td class="n">${neg(fmtMil(tot.Obras - tot.Obras_Proj))}</td><td class="n">${neg(fmtMil(tot.Obras_Proj))}</td>${temTerr ? `<td class="n">${neg(fmtMil(tot.Terreno))}</td>` : ""}<td class="n">${neg(fmtMil(tot.Funding_Despesas))}</td><td class="n">${neg(fmtMil(tot.Despesas_Mkt))}</td><td class="n">${neg(fmtMil(tot.Despesas_Com))}</td><td class="n">${neg(fmtMil(tot.Despesas - tot.Despesas_Mkt - tot.Despesas_Com))}</td><td class="n">${neg(fmtMil(tot.saidas))}</td><td class="n">${fmtMil(tot.Fluxo)}</td><td></td><td></td></tr></tbody></table></section>`);
          });
        }
      });

      return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Viabilidade - ${e(d.project_name)}</title><style>
        @page { size: A4 ${pais ? "landscape" : "portrait"}; margin: 0; }
        * { box-sizing: border-box; }
        body { margin: 0; background: #e2e8f0; font-family: "Segoe UI", Arial, sans-serif; color: #0f172a; font-size: ${pais ? "10.5px" : "11px"}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .pg { width: ${W}; min-height: ${H}; margin: 24px auto; background: #fff; box-shadow: 0 4px 24px rgba(0,0,0,.18); padding: ${pais ? "10mm 12mm" : "12mm 12mm"}; position: relative; }
        .capa { height: ${H}; padding: ${pais ? "14mm 24mm" : "22mm 20mm"}; background-size: cover; background-position: center; display: flex; flex-direction: column; align-items: center; text-align: center; }
        .capa-logo { height: ${pais ? "26mm" : "32mm"}; margin-bottom: ${pais ? "8mm" : "14mm"}; }
        .capa h1 { font-size: ${pais ? "30px" : "36px"}; color: #1a502e; margin: 0 0 4px; font-weight: 900; letter-spacing: -.01em; }
        .capa h3 { font-size: 18px; margin: 0 0 10px; } .capa h4 { font-size: 15px; margin: 0 0 6px; }
        .capa-txt { margin-top: auto; text-align: justify; font-size: 12px; line-height: 1.6; background: rgba(255,255,255,.7); border: 1px solid rgba(255,255,255,.6); border-radius: 12px; padding: 14px 18px; max-width: 170mm; }
        .cab { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #1b8253; padding-bottom: 8px; margin-bottom: 14px; }
        .cab img { height: 13mm; } .cab-d { text-align: right; } .cab-d b { display: block; color: #0f2e1f; font-size: 13px; } .cab-d span { color: #64748b; font-size: 11px; }
        .t1 { font-size: 22px; color: #1a502e; margin: 4px 0 6px; font-weight: 900; } .t2 { font-size: 15px; color: #f37021; margin: 0 0 14px; }
        .md p, .md li { font-size: 11.5px; } .md table { font-size: 10px !important; width: 100% !important; table-layout: fixed; } .md td, .md th { white-space: normal !important; overflow-wrap: anywhere; padding: 3px 4px !important; } .nota { margin-top: 18px; border-top: 1px solid #e2e8f0; padding-top: 8px; font-style: italic; color: #64748b; }
        .g2 { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-bottom: 8px; }
        .h { font-size: 15px; color: #0f2e1f; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin: 0 0 8px; }
        .h3 { font-size: 12.5px; color: #105436; margin: 14px 0 6px; text-transform: none; } .h3 small, .dfc-tit small { font-weight: 400; color: #64748b; }
        table { border-collapse: collapse; width: 100%; } .kv td { padding: 5px 4px; border-bottom: 1px solid #eef2f0; } .kv td:first-child { color: #475569; }
        .t th { background: #105436; color: #fff; font-weight: 700; padding: 5px 6px; text-align: left; font-size: .95em; vertical-align: bottom; }
        .t th.col small { display: block; font-weight: 400; font-size: .82em; opacity: .85; white-space: normal; } .t th.at { background: #0b3d27; } .t th.c { text-align: center; }
        .t td { padding: 4px 6px; border-bottom: 1px solid #eef2f0; } .t td.at { background: #f0fdf4; } .t .n { text-align: right; white-space: nowrap; }
        .t tr.s td { background: #e7f6ee; color: #105436; font-weight: 800; text-transform: uppercase; font-size: .9em; } .t tr.b td { font-weight: 700; } .t tr.tot td { font-weight: 800; background: #e7f6ee; }
        .t td.sub { padding-left: 16px; color: #334155; } .t td.b { font-weight: 700; } .vm { color: #b91c1c; }
        .mini { font-size: ${pais ? ".86em" : ".8em"}; } .mini td, .mini th { padding: 3px 4px; } .dfc th { font-size: .82em; white-space: normal; }
        .dfc { font-size: ${pais ? ".8em" : ".62em"}; } .dfc td, .dfc th { padding: ${pais ? "2px 3px" : "2px 2px"}; }
        .dfc-tit { font-weight: 800; color: #0f2e1f; font-size: 12px; } .dfc-sub { color: #64748b; margin: 2px 0 6px; }
        .graf { width: 100%; height: ${pais ? "62mm" : "70mm"}; margin-bottom: 8px; }
        @media print { body { background: #fff; zoom: 1 !important; } .pg { margin: 0; box-shadow: none; break-before: page; page-break-before: always; width: auto; min-height: 0; } .pg.primeira { break-before: auto; page-break-before: auto; } .capa { height: ${H}; } tr, .g2 { break-inside: avoid; } thead { display: table-header-group; } }
        </style></head><body>${paginas.join("")}</body></html>`;
    },
    /** Gráfico do fluxo (como no Órion): colunas de entradas e saídas e a linha do saldo acumulado, em SVG. */
    relGrafico(gr, pais) {
      const W = pais ? 1000 : 720, H = pais ? 230 : 260, m = { t: 14, r: 12, b: 34, l: 54 };
      const vals = gr.flatMap((x) => [x.entradas, x.saidas, x.Acumulado, 0]);
      let mx = Math.max(...vals), mn = Math.min(...vals);
      if (mx === mn) mx = mn + 1;
      const y = (v) => m.t + (H - m.t - m.b) * (1 - (v - mn) / (mx - mn));
      const n = gr.length, bw = (W - m.l - m.r) / n, larg = Math.max(2, Math.min(22, bw * 0.36));
      const xc = (i) => m.l + bw * i + bw / 2;
      const ticks = 5, tk = [];
      for (let i = 0; i <= ticks; i++) tk.push(mn + ((mx - mn) * i) / ticks);
      const passo = Math.max(1, Math.ceil(n / (pais ? 24 : 16)));
      const fM = (v) => (v / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "M";
      return `<svg class="graf" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
        ${tk.map((v) => `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="#e2e8f0" stroke-dasharray="3 3"/><text x="${m.l - 6}" y="${y(v) + 3}" font-size="10" fill="#64748b" text-anchor="end">${fM(v)}</text>`).join("")}
        <line x1="${m.l}" x2="${W - m.r}" y1="${y(0)}" y2="${y(0)}" stroke="#94a3b8"/>
        ${gr.map((x, i) => `<rect x="${xc(i) - larg - 1}" y="${Math.min(y(x.entradas), y(0))}" width="${larg}" height="${Math.abs(y(0) - y(x.entradas))}" fill="#2E864D"/><rect x="${xc(i) + 1}" y="${Math.min(y(x.saidas), y(0))}" width="${larg}" height="${Math.abs(y(0) - y(x.saidas))}" fill="#F5883A"/>${i % passo === 0 ? `<text x="${xc(i)}" y="${H - m.b + 14}" font-size="10" fill="#64748b" text-anchor="middle">${this.esc(x.rot)}</text>` : ""}`).join("")}
        <polyline fill="none" stroke="#0B1C12" stroke-width="2.5" points="${gr.map((x, i) => `${xc(i)},${y(x.Acumulado)}`).join(" ")}"/>
        <g font-size="11" fill="#334155"><rect x="${W / 2 - 150}" y="${H - 14}" width="10" height="10" fill="#2E864D"/><text x="${W / 2 - 135}" y="${H - 5}">Entradas</text><rect x="${W / 2 - 60}" y="${H - 14}" width="10" height="10" fill="#F5883A"/><text x="${W / 2 - 45}" y="${H - 5}">Saídas</text><line x1="${W / 2 + 25}" x2="${W / 2 + 45}" y1="${H - 9}" y2="${H - 9}" stroke="#0B1C12" stroke-width="2.5"/><text x="${W / 2 + 50}" y="${H - 5}">Acumulado</text></g></svg>`;
    }
  });
})();
