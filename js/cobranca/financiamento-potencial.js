/*
 * Financiamento › Financiamentos em potencial (11/12/2026).
 * Clientes ativos (adimplentes e inadimplentes) em lotes SEM construção, de empreendimentos onde já pode construir
 * (sem obra em andamento ou com TVO entregue) e com KMZ. O servidor (/api/financiamento-potencial) analisa a imagem
 * de satélite no raio de 5 m do ponto do lote (verde/arenoso, terraplanagem, terra revolvida, telha/cobertura).
 * - Terraplanagem = potencial quente (vai construir); terra revolvida e indefinido = confirmar no mapa;
 *   telhado/laje/obra = tem construção (sai da lista). Ordem: vistoria de campo > marcação manual > satélite.
 * - 👁 abre a imagem analisada (Esri) e o mapa de satélite (Google) com o círculo de 5 m.
 */
(function () {
  "use strict";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const dataBr = (d) => d ? String(d).slice(0, 10).split("-").reverse().join("/") : "";
  const toast = (t, tipo) => { if (typeof window.showToast === "function") window.showToast(t, tipo || "success"); else alert(t); };
  // 13/12/2026: o potencial de financiamento conta só os lotes sem casa: sem construção e terraplanagem.
  const POTENCIAL = ["quente", "sem_construcao"];
  // Já conferido por uma pessoa: marcação manual ou "Validado".
  // 13/12/2026: foto nova da Esri que mudou a leitura ("revisar") volta para "a validar".
  const precisaNao = (x) => !!(x && x.analise && (x.analise.manual || x.analise.validado) && !x.analise.revisar);
  const GRUPOS = {
    quente: { rot: "🔥 Terraplanagem", cor: "#c2410c", fundo: "#ffedd5", texto: "Potencial quente: terreno preparado" },
    sem_construcao: { rot: "🌱 Sem construção", cor: "#15803d", fundo: "#dcfce7", texto: "Verde ou arenoso" },
    confirmar: { rot: "❓ Confirmar", cor: "#a16207", fundo: "#fef9c3", texto: "Terra revolvida, imagem incerta ou sem imagem" },
    pendente: { rot: "⏳ Sem análise", cor: "#475569", fundo: "#f1f5f9", texto: "Ainda não analisado" },
    construcao: { rot: "🏠 Com construção", cor: "#b91c1c", fundo: "#fee2e2", texto: "Telhado, laje ou obra" }
  };
  const CLASSE = {
    vegetacao: "Vegetação", solo_arenoso: "Solo arenoso", terraplanagem: "Terraplanagem", terra_revolvida: "Terra revolvida",
    telhado_ceramica: "Telhado cerâmico", cobertura_laje_metalica: "Laje/fibrocimento/metálica", construcao_em_andamento: "Construção em andamento", indefinido: "Indefinido"
  };
  // 11/12/2026: KPIs no padrão do Integra (.kpi-card): ícone Lucide, rótulo, número e valor presente.
  const KPI = {
    quente: { ic: "flame", rot: "Terraplanagem" }, sem_construcao: { ic: "sprout", rot: "Sem construção" },
    confirmar: { ic: "help-circle", rot: "Confirmar" }, pendente: { ic: "hourglass", rot: "Sem análise" }, construcao: { ic: "home", rot: "Com construção" }
  };
  // 13/12/2026: motivos de quem contraria o satélite (as mesmas chaves de MOTIVOS_MANUAL no servidor).
  const MOTIVOS = {
    sem: [["verde", "🌿 Predominantemente verde"], ["so_terraplanagem", "🚜 Somente terraplanagem, sem obra"], ["vizinho", "🏘️ O raio pegou a construção vizinha"], ["outro", "✏️ Outro"]],
    com: [["foto_antiga", "📅 Foto do satélite antiga"], ["telhado", "🏠 Telhado/laje dentro do círculo"], ["maquina", "🚜 Máquina/corte de terra no lote"], ["outro", "✏️ Outro"]]
  };
  const MOTIVO_ROT = { verde: "predominantemente verde", so_terraplanagem: "somente terraplanagem, sem obra", vizinho: "o raio pegou a construção vizinha", foto_antiga: "foto do satélite antiga", telhado: "telhado/laje dentro do círculo", maquina: "máquina/corte de terra no lote", outro: "outro" };
  const ORDEM = { quente: 0, sem_construcao: 1, confirmar: 2, pendente: 3, construcao: 4 };
  const LADO_M = 24, RAIO_M = 5;
  async function api(corpo) {
    const r = await fetch("/api/financiamento-potencial", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
    let j = {}; try { j = await r.json(); } catch (e) {}
    if (!r.ok) throw new Error(j.erro || "Erro " + r.status);
    return j;
  }

  const App = {
    dados: null, erro: "", carregando: false, analisando: null, calculandoVp: null, parar: false, regras: false,
    filtro: { emp: [], sit: "", grupo: "potenciais", busca: "", aValidar: false },
    // 17/12/2026 (Israel): ordenar por Lote, Valor presente ou Vencido (1º clique: maior → menor; 2º: menor → maior).
    ord: { k: "", desc: true },
    raiz() { return document.getElementById("financiamento-potencial-root"); },

    async carregar() {
      this.carregando = true; this.erro = ""; this.render();
      try { this.dados = await api({ acao: "lista" }); }
      catch (e) { this.erro = e.message || String(e); }
      this.carregando = false; this.render();
    },

    // 14/12/2026: empreendimento, situação e busca valem para os cartões e para a tabela.
    passaBase(l) {
      const f = this.filtro, b = f.busca.trim().toLowerCase();
      if (f.emp.length && f.emp.indexOf(String(l.cc)) < 0) return false;
      if (f.sit && l.situacao !== f.sit) return false;
      if (b && !(String(l.cliente).toLowerCase().includes(b) || String(l.lote).toLowerCase().includes(b) || String(l.titulo).includes(b))) return false;
      return true;
    },
    linhasBase() { return ((this.dados && this.dados.linhas) || []).filter((l) => this.passaBase(l)); },
    filtroBaseAtivo() { const f = this.filtro; return !!(f.emp.length || f.sit || f.busca.trim()); },
    linhasFiltradas() {
      const f = this.filtro;
      return this.linhasBase().filter((l) => {
        if (f.grupo === "potenciais" && !POTENCIAL.includes(l.grupo)) return false;
        if (f.grupo && f.grupo !== "potenciais" && l.grupo !== f.grupo) return false;
        if (f.aValidar && precisaNao(l)) return false;
        return true;
      }).sort((a, z) => (ORDEM[a.grupo] - ORDEM[z.grupo]) || (z.valorPresente - a.valorPresente));
    },

    htmlCartoes() {
      const d = this.dados || {}, base = this.filtroBaseAtivo() ? this.linhasBase() : null;
      let t = d.totais || {};
      if (base) { t = {}; base.forEach((l) => { const x = t[l.grupo] || (t[l.grupo] = { qtd: 0, valorPresente: 0 }); x.qtd++; x.valorPresente += Number(l.valorPresente) || 0; }); }
      const linhasCard = base || d.linhas || [];
      const pot = POTENCIAL.reduce((s, g) => { const x = t[g] || {}; s.qtd += x.qtd || 0; s.v += x.valorPresente || 0; return s; }, { qtd: 0, v: 0 });
      const totalLinhas = (d.linhas || []).length, comVp = d.vpCalculados || 0;
      // 13/12/2026: % validado por humano (marcação manual ou "✓ Validado") em cada cartão; "N a validar" filtra a tabela.
      const val = (gs) => { const ls = linhasCard.filter((l) => gs.includes(l.grupo)), ok = ls.filter(precisaNao).length, n = ls.length, pc = n ? Math.round(100 * ok / n) : 0, falta = n - ok, g = gs.length > 1 ? "potenciais" : gs[0];
        return n ? `<span class="fp-val"><span class="fp-val-l"><b>${pc}%</b> validado por humano</span><span class="fp-val-b"><i style="width:${pc}%"></i></span>${falta ? `<span class="fp-val-f${this.filtro.aValidar && this.filtro.grupo === g ? " on" : ""}" role="button" tabindex="0" data-fpaval="${g}" title="Mostrar na tabela só os ${falta} lote(s) ainda não validados">${falta} a validar ›</span>` : `<span class="fp-val-ok">✓ todos validados</span>`}</span>` : ""; };
      const c = (g) => { const x = t[g] || { qtd: 0, valorPresente: 0 }, G = GRUPOS[g], K = KPI[g];
        const extra = g === "confirmar" && d.semImagem ? `<em>${d.semImagem} sem imagem</em>` : "";
        return `<button type="button" class="kpi-card fp-kpi${this.filtro.grupo === g ? " on" : ""}" data-fpgrupo="${g}" style="--fp-cor:${G.cor};--fp-fundo:${G.fundo}">
          <div class="kpi-info"><h3>${K.rot}</h3><div class="kpi-value">${x.qtd}</div><span class="fp-kpi-vp">${brl(x.valorPresente)}</span>${extra}${val([g])}</div>
          <div class="kpi-icon-wrapper"><i data-lucide="${K.ic}"></i></div></button>`; };
      return `<div class="fp-kpis">
        <button type="button" class="kpi-card fp-kpi fp-kpi-pri${this.filtro.grupo === "potenciais" ? " on" : ""}" data-fpgrupo="potenciais" style="--fp-cor:#004E33;--fp-fundo:#e6f2ec">
          <div class="kpi-info"><h3>Potencial total</h3><div class="kpi-value">${pot.qtd} <small>lotes</small></div><span class="fp-kpi-vp">${brl(pot.v)}</span>
            <em>${base ? "<b>com o filtro abaixo</b> · " : ""}só lotes sem construção e com terraplanagem · valor presente da quitação · ${totalLinhas ? Math.round(100 * comVp / totalLinhas) : 0}% calculado no Sienge</em>${val(POTENCIAL)}</div>
          <div class="kpi-icon-wrapper"><i data-lucide="landmark"></i></div></button>
        ${c("quente")}${c("sem_construcao")}${c("confirmar")}${c("pendente")}${c("construcao")}</div>`;
    },

    htmlAnalise() {
      const d = this.dados || {}, A = this.analisando, V = this.calculandoVp, pode = d.podeEditar;
      const total = (d.linhas || []).length;
      // 12/12/2026: texto numa linha só (números com largura fixa) e a barra embaixo, na largura toda: não salta a cada lote.
      const barra = (X, rot, ic) => { const pc = X.total ? Math.min(100, Math.round(100 * X.feitos / X.total)) : 0;
        return `<div class="fp-st-item fp-st-prog"><i data-lucide="${ic}"></i><div class="fp-st-tx"><div class="fp-prog-l"><span><b>${rot}</b> ${X.feitos} de ${X.total || X.feitos + X.falta} · faltam ${X.falta}${X.erros ? ` · ${X.erros} com erro` : ""}</span><em>${pc}%</em></div>
        <div class="fp-barra"><i style="width:${pc}%"></i></div></div><button type="button" class="fp-bt" data-fpparar>Parar</button></div>`; };
      const sat = A ? barra(A, "Analisando o satélite…", "satellite") : `<div class="fp-st-item"><i data-lucide="satellite"></i><div class="fp-st-tx"><b>Satélite</b> ${d.analisados || 0} de ${total} analisados${d.pendentes ? ` · <b>${d.pendentes}</b> na fila` : ""}${d.semImagem ? ` · ${d.semImagem} sem imagem` : ""}
          ${d.atualizadoEm ? `<span class="fp-meta">Última análise ${new Date(d.atualizadoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} · vale 180 dias</span>` : ""}${d.rotina && d.rotina.conferidoEm ? `<span class="fp-meta">Esri: versão de ${dataBr(d.rotina.waybackData)} · conferido ${new Date(d.rotina.conferidoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}${d.rotina.varrendo ? " · conferindo fotos novas" : ""}</span>` : ""}</div>
        ${pode && d.pendentes ? `<button type="button" class="fp-bt fp-pri" data-fpanalisar>Analisar lotes</button>` : ""}</div>`;
      const vp = V ? barra(V, "Consultando o Sienge…", "calculator") : `<div class="fp-st-item"><i data-lucide="calculator"></i><div class="fp-st-tx"><b>Valor presente</b> ${d.vpCalculados || 0} de ${total} calculados no Sienge${d.vpPendentes ? ` · <b>${d.vpPendentes}</b> a calcular` : ""}
          <span class="fp-meta">Quitação (VP), o mesmo da ficha do cliente · vale 30 dias</span></div>
        ${pode && d.vpPendentes ? `<button type="button" class="fp-bt fp-pri" data-fpvp>Atualizar valores</button>` : ""}</div>`;
      return `<div class="fp-status">${sat}${vp}</div>`;
    },

    htmlRegras() {
      const d = this.dados || {}, bloq = (d.empreendimentos || []).filter((e) => !e.pode);
      return `<div class="fp-regras">
        <p>Clientes ativos (adimplentes e inadimplentes) em lotes sem construção, nos empreendimentos onde já pode construir (sem obra em andamento ou com TVO entregue) e com KMZ. A análise usa a imagem de satélite no raio de ${RAIO_M} m do ponto do lote; vale primeiro a vistoria de campo, depois a marcação manual e por último o satélite.</p>
        ${bloq.length ? `<p><b>Com KMZ, mas ainda sem liberação para construir:</b> ${bloq.map((e) => esc(e.cc) + " (" + esc(e.motivo) + ")").join(" · ")}.</p>` : ""}
        ${d.semPonto ? `<p><b>${d.semPonto}</b> lote(s) ativo(s) sem ponto no KMZ ficaram de fora.</p>` : ""}</div>`;
    },

    render() {
      const r = this.raiz(); if (!r) return;
      if (!document.getElementById("fp-estilo")) {
        const st = document.createElement("style"); st.id = "fp-estilo";
        st.textContent = `.fp{font-size:.9rem;color:var(--color-text-dark,#0f172a);display:flex;flex-direction:column;gap:14px}
.fp-topo{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}.fp-topo h3{margin:0;color:var(--color-primary,#004E33);font-size:1.2rem;display:flex;align-items:center;gap:8px}
.fp-topo h3 svg{width:22px;height:22px}.fp-acoes{display:flex;gap:8px;align-items:center}
.fp-info{border:1px solid #cbd5e1;background:#fff;border-radius:50%;width:30px;height:30px;cursor:pointer;color:#475569;display:grid;place-items:center;padding:0}.fp-info svg{width:16px;height:16px}.fp-info.on{background:#e6f2ec;color:var(--color-primary,#004E33)}
.fp-regras{background:#f8fafc;border:1px solid #e2e8f0;border-radius:var(--border-radius-md,10px);padding:10px 14px;font-size:.8rem;color:#475569}.fp-regras p{margin:4px 0}
.fp-kpis{display:grid;grid-template-columns:1.6fr repeat(5,minmax(150px,1fr));gap:12px}@media(max-width:1300px){.fp-kpis{grid-template-columns:repeat(3,1fr)}.fp-kpi-pri{grid-column:1/-1}}
.fp-kpi .kpi-info{min-width:0;flex:1}.fp-kpi .kpi-info h3{overflow-wrap:anywhere;line-height:1.25}.fp-kpi{cursor:pointer;text-align:left;font:inherit;padding:14px 16px;border-left:4px solid var(--fp-cor);gap:10px;align-items:flex-start}
.fp-kpi .kpi-info{min-width:0}.fp-kpi .kpi-info h3{font-size:.72rem;margin-bottom:4px}.fp-kpi .kpi-value{font-size:1.5rem;color:var(--fp-cor);line-height:1.1}.fp-kpi .kpi-value small{font-size:.8rem;font-weight:600;color:#64748b}
.fp-kpi-vp{display:block;font-weight:700;color:#334155;font-size:.85rem;margin-top:2px}.fp-kpi em{display:block;font-style:normal;color:#64748b;font-size:.72rem;margin-top:2px}
.fp-kpi .kpi-icon-wrapper{width:38px;height:38px;flex:none;background:var(--fp-fundo);color:var(--fp-cor)}.fp-kpi .kpi-icon-wrapper svg{width:20px;height:20px}
.fp-val{display:block;margin-top:8px}.fp-val-l{display:block;font-size:.7rem;color:#475569}.fp-val-l b{color:var(--fp-cor);font-size:.78rem}.fp-val-b{display:block;height:4px;border-radius:99px;background:#e2e8f0;margin:3px 0 5px;overflow:hidden}.fp-val-b i{display:block;height:100%;background:var(--fp-cor);border-radius:99px}.fp-val-f{display:inline-block;font-size:.7rem;font-weight:700;color:var(--fp-cor);background:#fff;border:1px solid var(--fp-cor);border-radius:999px;padding:1px 8px;cursor:pointer}.fp-val-f:hover,.fp-val-f.on{background:var(--fp-cor);color:#fff}.fp-val-ok{font-size:.7rem;color:#15803d;font-weight:700}.fp-filtro-val{display:inline-flex;align-items:center;gap:6px;background:#fef3c7;color:#92400e;border-radius:999px;padding:3px 6px 3px 10px;font-size:.76rem;font-weight:700}.fp-filtro-val button{border:0;background:#fde68a;color:#92400e;border-radius:999px;width:20px;height:20px;cursor:pointer;font-weight:800;line-height:1}
.fp-kpi.on{background:var(--fp-fundo);box-shadow:0 0 0 2px var(--fp-cor) inset}.fp-kpi-pri .kpi-value{font-size:1.9rem}.fp-kpi-pri .fp-kpi-vp{font-size:1.05rem;color:var(--color-primary,#004E33)}
.fp-status{display:grid;grid-template-columns:1fr 1fr;gap:12px}@media(max-width:1000px){.fp-status{grid-template-columns:1fr}}
.fp-st-item{display:flex;align-items:center;gap:12px;background:#fff;border:1px solid #e2e8f0;border-radius:var(--border-radius-md,10px);padding:10px 14px;box-shadow:var(--shadow-sm,none)}
.fp-st-item>svg{width:20px;height:20px;color:var(--color-primary,#004E33);flex:none}.fp-st-tx{flex:1;min-width:0;font-size:.85rem}.fp-st-tx .fp-meta{display:block;margin-top:2px}
.fp-meta{color:#64748b;font-size:.76rem}.fp-foto{margin-top:8px;font-size:.82rem;color:#334155;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:7px 10px}.fp-foto.velha{background:#fffbeb;border-color:#fcd34d;color:#78350f}.fp-st-prog .fp-st-tx{display:flex;flex-direction:column;gap:6px}.fp-prog-l{display:flex;justify-content:space-between;gap:10px;white-space:nowrap;font-variant-numeric:tabular-nums}.fp-prog-l span{overflow:hidden;text-overflow:ellipsis}.fp-prog-l em{font-style:normal;font-weight:700;color:var(--color-primary,#004E33)}.fp-st-prog .fp-barra{flex:none;width:100%;min-width:0}.fp-barra{flex:1;min-width:120px;height:8px;background:#e2e8f0;border-radius:6px;overflow:hidden}.fp-barra i{display:block;height:100%;background:var(--color-primary,#004E33);transition:width .3s}
.fp-bt{border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:7px 12px;font-weight:600;cursor:pointer;font-size:.82rem;white-space:nowrap}.fp-pri{background:var(--color-primary,#004E33);color:#fff;border-color:var(--color-primary,#004E33)}
.fp-filtros{display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;background:#fff;border-radius:var(--border-radius-md,10px);padding:10px;box-shadow:var(--shadow-sm,none);border:1px solid #eef2ef}
.fp-filtros select,.fp-filtros>input{border:1.5px solid rgba(16,84,54,.1);border-radius:8px;padding:8px 10px;font-size:.85rem;background:var(--color-bg-light,#f8fafc);font-family:inherit}.fp-filtros>input{flex:1;min-width:220px;height:40px;box-sizing:border-box}
.fp-filtros .fp-qtd{align-self:center;color:#64748b;font-size:.8rem;margin-left:auto;white-space:nowrap}
.fp-tabw{background:#fff;border-radius:var(--border-radius-md,10px);box-shadow:var(--shadow-sm,none);border:1px solid #eef2ef;overflow:auto;max-height:70vh}
.fp-tab{width:100%;border-collapse:collapse}.fp-tab th{position:sticky;top:0;z-index:2;background:#f1f5f3;text-align:left;font-size:.7rem;text-transform:uppercase;letter-spacing:.03em;color:#475569;padding:9px 10px}
.fp-tab td{padding:7px 10px;border-top:1px solid #f1f5f9;vertical-align:middle;font-size:.84rem}.fp-tab th.n,.fp-tab td.n{text-align:right;white-space:nowrap}
.fp-tab tr.fp-emp td{background:#f8fbf9;border-top:2px solid #e2ece6;padding:8px 10px;font-weight:700;color:var(--color-primary,#004E33);font-size:.82rem}.fp-tab tr.fp-emp td span{color:#64748b;font-weight:600;margin-left:8px}
.fp-tab tbody tr:not(.fp-emp):hover td{background:#fafcfb}.fp-nome{font-weight:700}.fp-sub{display:block;color:#64748b;font-size:.74rem;margin-top:1px}
.fp-cct th.n,.fp-cct td.n{text-align:right}.fp-cct th.fp-ord{cursor:pointer;user-select:none}.fp-cct .fp-sub{display:inline;margin:0;font-size:.68rem}.fp-cct .fp-nome{font-weight:700}.fp-cct .fp-selo{margin-right:6px;padding:1px 7px;font-size:.68rem;vertical-align:middle}.fp-cct .fp-desc{display:inline;margin:0;max-width:none;color:#64748b;font-size:.7rem}.fp-cct .fp-nominal{color:#64748b;display:inline;white-space:nowrap}.fp-cct .fp-nominal small{font-size:.62rem;display:inline;margin:0}.fp-cct .fp-sit{font-size:.66rem;padding:1px 7px}.fp-cct td.fp-c-ver{text-align:center;overflow:visible}.fp-cct .fp-olho{width:24px;height:20px;padding:0;border-radius:6px;margin:0 auto}.fp-cct .fp-olho svg{width:14px;height:14px}.fp-cct tr.fp-emp td{font-size:.74rem}.fp-cct tr.fp-emp td span{color:#475569;font-weight:600;margin-left:8px}.fp-ccs{max-height:70vh}
.fp-selo{display:inline-block;border-radius:999px;padding:2px 9px;font-size:.72rem;font-weight:700;white-space:nowrap}.fp-sit{display:inline-block;border-radius:6px;padding:2px 8px;font-size:.72rem;font-weight:700}
.fp-sit.inadimplente{background:#fee2e2;color:#b91c1c}.fp-sit.adimplente{background:#dcfce7;color:#15803d}.fp-desc{display:block;color:#64748b;font-size:.72rem;margin-top:2px;max-width:340px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fp-nominal{color:#94a3b8;font-weight:600}.fp-nominal small{display:block;font-size:.68rem;font-weight:500}
.fp-olho{border:none;background:#e6f2ec;border-radius:8px;width:32px;height:30px;cursor:pointer;color:var(--color-primary,#004E33);display:grid;place-items:center}.fp-olho svg{width:16px;height:16px}.fp-olho:hover{background:#cde6d8}
.fp-vazio{padding:30px;text-align:center;color:#64748b;background:#f8fafc;border-radius:10px}.fp-modal{position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:3000;display:flex;align-items:center;justify-content:center;padding:16px}
.fp-mc{background:#fff;border-radius:14px;max-width:1000px;width:100%;max-height:92vh;overflow:auto;padding:16px}.fp-mc h4{margin:0 0 4px;color:#004E33}.fp-mg{display:grid;grid-template-columns:320px 1fr;gap:14px;margin-top:10px}.fp-mg.so-google{grid-template-columns:1fr}.fp-mg.so-google .fp-mapa{height:min(600px,66vh)}.fp-esri-ver{background:none;border:0;color:#1d4ed8;cursor:pointer;font-size:.76rem;padding:0;text-decoration:underline}.fp-motivo{flex-basis:100%;border:1px solid #fcd34d;background:#fffbeb;border-radius:10px;padding:10px 12px;margin-top:4px}.fp-mot-t{font-size:.85rem;margin-bottom:8px}.fp-mot-ops{display:flex;flex-wrap:wrap;gap:6px}.fp-mot{border:1px solid #cbd5e1;background:#fff;border-radius:999px;padding:7px 12px;font-weight:600;font-size:.8rem;cursor:pointer}.fp-mot:hover{border-color:#15803d;background:#f0fdf4}.fp-mot-d{display:flex;gap:6px;margin-top:8px}.fp-mot-d input{flex:1;border:1px solid #cbd5e1;border-radius:8px;padding:7px 10px;font-size:.82rem}.fp-mot-d input.fp-mot-err{border-color:#dc2626}.fp-kbd{font-size:.7rem;color:#64748b;margin-left:auto;align-self:center}.fp-kbd kbd{border:1px solid #cbd5e1;border-bottom-width:2px;border-radius:4px;padding:0 5px;font:inherit;background:#fff}
.fp-img{position:relative;width:320px;height:320px;border-radius:10px;overflow:hidden;background:#e2e8f0;display:grid;place-items:center;color:#64748b;font-size:.8rem;text-align:center}.fp-img img{width:100%;height:100%;display:block;image-rendering:auto}
.fp-mapa{height:420px;border-radius:10px;background:#e2e8f0}.fp-mac{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}@media(max-width:800px){.fp-mg{grid-template-columns:1fr}.fp-img{width:100%;height:auto;aspect-ratio:1}}`;
        document.head.appendChild(st);
      }
      const d = this.dados;
      if (this.carregando && !d) { r.innerHTML = `<div class="fp"><div class="fp-vazio">Carregando os lotes…</div></div>`; return; }
      if (this.erro && !d) { r.innerHTML = `<div class="fp"><div class="fp-vazio">${esc(this.erro)}<br><br><button type="button" class="fp-bt" data-fprecarregar>Tentar de novo</button></div></div>`; this.ligar(); return; }
      if (!d) return;
      const L = this.linhasFiltradas();
      const emps = new Map(); (d.linhas || []).forEach((l) => emps.set(l.cc, l.empreendimento));
      // Lista agrupada por empreendimento (faixa com quantidade e VP somado); dentro, por grupo e VP.
      const porEmp = new Map();
      L.forEach((l) => { if (!porEmp.has(l.cc)) porEmp.set(l.cc, []); porEmp.get(l.cc).push(l); });
      const blocos = [...porEmp].map(([cc, ls]) => ({ cc, nome: ls[0].empreendimento, ls, vp: ls.reduce((s, x) => s + (x.valorPresente || 0), 0) })).sort((a, z) => z.vp - a.vp);
      let mostradas = 0;
      const mesBr = (ym) => ym ? String(ym).slice(5, 7) + "/" + String(ym).slice(0, 4) : "";
      const linha = (l) => { const G = GRUPOS[l.grupo] || GRUPOS.pendente, a = l.analise;
        const desc = l.fonte === "manual" && a && a.manual && a.manual.inconclusivo ? "Inconclusivo: nem a equipe nem o satélite conseguiram definir" + (a.manual.por ? " · " + String(a.manual.por).split("@")[0] : "")
          // 13/12/2026: marcado à mão mostra a avaliação do satélite (como os demais) e o selo ✓ Validado; se o satélite
          // viu outra coisa, o texto começa com "Satélite dizia".
          : l.fonte === "manual" ? (a && a.classe ? (a.grupoSat && a.grupoSat !== l.grupo ? "Satélite dizia: " : "") + (CLASSE[a.classe] || a.classe) + (a.confianca ? " · " + Math.round(a.confianca * 100) + "%" : "") + (a.descricao ? " · " + a.descricao : "") + (a.fotoEm ? " · foto de " + mesBr(a.fotoEm) : "") : "Sem análise do satélite")
          : l.fonte === "vistoria" ? "Vistoria de campo: " + (l.vistoria && l.vistoria.estagio) + (l.vistoria && l.vistoria.em ? " (" + dataBr(l.vistoria.em) + ")" : "")
          : l.fonte === "sem_imagem" ? "Sem imagem de satélite (" + (l.falha && l.falha.motivo ? l.falha.motivo : "erro") + "). Confira no mapa."
          : l.fonte === "foto_antiga" ? "Foto do satélite de " + mesBr(a && a.fotoEm) + " (antiga): " + ((a && CLASSE[a.classe]) || "lote vazio") + " na foto. Confira no mapa."
          : a && a.classe ? (CLASSE[a.classe] || a.classe) + (a.confianca ? " · " + Math.round(a.confianca * 100) + "%" : "") + (a.descricao ? " · " + a.descricao : "") + (a.fotoEm ? " · foto de " + mesBr(a.fotoEm) : "") : "";
        const selo = l.fonte === "manual" && a && a.manual && a.manual.inconclusivo ? `<span class="fp-selo" style="background:#f1f5f9;color:#475569" title="Nem a equipe nem o satélite conseguiram definir">❔ Inconclusivo</span>` : l.fonte === "foto_antiga" ? `<span class="fp-selo" style="background:${G.fundo};color:${G.cor}">${G.rot} · foto antiga</span>` : l.fonte === "sem_imagem" ? `<span class="fp-selo" style="background:#f1f5f9;color:#475569">🛰️ Sem imagem</span>` : `<span class="fp-selo" style="background:${G.fundo};color:${G.cor}">${G.rot}</span>`;
        // 12/12/2026: tabela no padrão do Centro de custo (cc-table), uma linha por lote, sem quebrar.
        const nomeTit = esc(l.cliente || "—") + (l.titulo ? " · título " + esc(l.titulo) : "");
        const vp = l.vpQuitacao ? `<b>${brl(l.valorPresente)}</b>` : `<span class="fp-nominal" title="Saldo nominal (vencidas + a vencer), até consultar o Sienge">${brl(l.valorPresente)} <small>nominal</small></span>`;
        const rv = l.analise && l.analise.revisar;
        const revSelo = rv ? ` <span class="fp-selo" style="background:#e0f2fe;color:#075985" title="Era ${esc((GRUPOS[rv.de] || {}).rot || rv.de)}; a foto de ${esc(String(rv.fotoEm || "").split("-").reverse().join("/"))} mostra ${esc((GRUPOS[rv.para] || {}).rot || rv.para)}">🛰️ Foto nova · reavaliar</span>` : "";
        const man = a && a.manual && !a.manual.inconclusivo && l.fonte === "manual" ? a.manual : null;
        const okv = l.analise && l.analise.validado && !rv ? ` <span class="fp-selo" style="background:#dcfce7;color:#166534" title="Validado por ${esc(String(l.analise.validado.por || "").split("@")[0])} em ${dataBr(l.analise.validado.em)}">✓ Validado</span>`
          : man && !rv ? ` <span class="fp-selo" style="background:#dcfce7;color:#166534" title="Marcado à mão por ${esc(String(man.por || "").split("@")[0])}${man.em ? " em " + dataBr(man.em) : ""}">✓ Validado</span>` : "";
        return `<tr class="is-clicavel" data-fpver="${esc(l.chave)}"><td title="${nomeTit}"><span class="fp-nome">${esc(l.cliente || "—")}</span>${l.titulo ? `<span class="fp-sub"> · título ${esc(l.titulo)}</span>` : ""}</td>
          <td><b>${esc(l.lote)}</b></td>
          <td><span class="fp-sit ${esc(l.situacao)}">${l.situacao === "inadimplente" ? "Inadimplente" : "Adimplente"}</span></td>
          <td class="n">${vp}</td>
          <td class="n">${l.vencido ? `<span style="color:#b91c1c;font-weight:600">${brl(l.vencido)}</span>` : "—"}</td>
          <td title="${esc(desc)}">${selo}${revSelo}${okv}${desc ? `<span class="fp-desc">${esc(desc)}</span>` : ""}</td>
          <td class="fp-c-ver"><button type="button" class="fp-olho" title="Ver no mapa"><i data-lucide="eye"></i></button></td></tr>`; };
      const o = this.ord;
      if (o.k) {
        const val = (l) => o.k === "lote" ? String(l.lote || "") : Number(o.k === "vp" ? l.valorPresente : l.vencido) || 0;
        blocos.forEach((bk) => bk.ls.sort((a, z) => {
          const va = val(a), vz = val(z);
          const c = typeof va === "number" ? va - vz : va.localeCompare(vz, "pt-BR", { numeric: true });
          return o.desc ? -c : c;
        }));
      }
      const th = (k, rot, cls) => `<th class="${cls || ""} fp-ord" data-fpord="${k}" title="Ordenar">${rot}${o.k === k ? (o.desc ? " ▼" : " ▲") : ""}</th>`;
      const corpo = blocos.map((bk) => {
        const ls = bk.ls.slice(0, Math.max(0, 600 - mostradas)); mostradas += ls.length;
        if (!ls.length) return "";
        return `<tr class="fp-emp docs-obra"><td colspan="7">${esc(bk.nome)}<span>${bk.ls.length} lote(s) · ${brl(bk.vp)}</span></td></tr>` + ls.map(linha).join("");
      }).join("");
      r.innerHTML = `<div class="fp">
        <div class="fp-topo"><h3><i data-lucide="map-pin"></i>Financiamentos em potencial
            <button type="button" class="fp-info${this.regras ? " on" : ""}" data-fpregras title="Regras e empreendimentos fora"><i data-lucide="info"></i></button></h3>
          <div class="fp-acoes"><button type="button" class="fp-bt" data-fpcsv>⬇️ Exportar CSV</button><button type="button" class="fp-bt" data-fprecarregar>↻ Atualizar</button></div></div>
        ${this.regras ? this.htmlRegras() : ""}
        ${this.htmlCartoes()}${this.htmlAnalise()}
        <div class="fp-filtros">
          ${window.MlSelectUnico ? window.MlSelectUnico.html({ id: "fp-f-emp", label: "Empreendimento", items: [...emps].sort((a, b) => String(a[1]).localeCompare(String(b[1]))).map(([cc, n]) => ({ id: cc, label: n })), multi: true, selectedIds: this.filtro.emp, todos: { id: "TODOS", label: "Todos os empreendimentos" }, largura: "340px" }) : ""}
          ${window.MlSelectUnico ? window.MlSelectUnico.html({ id: "fp-f-sit", label: "Situação", semId: true, items: [{ id: "adimplente", label: "Adimplentes" }, { id: "inadimplente", label: "Inadimplentes" }], selectedId: this.filtro.sit || "TODOS", todos: { id: "TODOS", label: "Adimplentes e inadimplentes" }, largura: "260px" }) : ""}
          <input type="search" data-fpf="busca" placeholder="Buscar cliente, lote ou título" value="${esc(this.filtro.busca)}">
          ${this.filtro.aValidar ? `<span class="fp-filtro-val">Só os não validados <button type="button" data-fpavalx title="Mostrar todos">×</button></span>` : ""}<span class="fp-qtd">${L.length} lote(s) · ${brl(L.reduce((s, x) => s + (x.valorPresente || 0), 0))}</span>
        </div>
        ${L.length ? `<div class="cc-scroll fp-ccs"><table class="cc-table fp-cct"><colgroup><col style="width:27%"><col style="width:70px"><col style="width:100px"><col style="width:130px"><col style="width:110px"><col><col style="width:44px"></colgroup><thead><tr><th>Cliente</th>${th("lote", "Lote")}<th>Situação</th>${th("vp", "Valor presente", "n")}${th("venc", "Vencido", "n")}<th>Satélite</th><th></th></tr></thead><tbody>${corpo}</tbody></table></div>
          ${L.length > 600 ? `<p class="fp-meta">Mostrando 600 de ${L.length}. Use os filtros ou exporte o CSV.</p>` : ""}`
        : `<div class="fp-vazio">Nenhum lote neste filtro.</div>`}
      </div>`;
      if (window.lucide) try { window.lucide.createIcons(); } catch (e) {}
      this.ligar();
    },

    ligar() {
      const r = this.raiz(); if (!r) return;
      const on = (sel, ev, fn) => r.querySelectorAll(sel).forEach((el) => el.addEventListener(ev, () => fn(el)));
      on("[data-fprecarregar]", "click", () => this.carregar());
      on("[data-fpord]", "click", (el) => { const k = el.getAttribute("data-fpord"); this.ord = this.ord.k === k ? { k, desc: !this.ord.desc } : { k, desc: true }; this.render(); });
      r.querySelectorAll("[data-fpgrupo]").forEach((b) => b.addEventListener("click", (ev) => {
        const av = ev.target.closest("[data-fpaval]"), g = b.getAttribute("data-fpgrupo");
        if (av) { const ja = this.filtro.aValidar && this.filtro.grupo === g; this.filtro.grupo = g; this.filtro.aValidar = !ja; }
        else { this.filtro.grupo = this.filtro.grupo === g && g !== "potenciais" ? "potenciais" : g; this.filtro.aValidar = false; }
        this.render(); }));
      on("[data-fpavalx]", "click", () => { this.filtro.aValidar = false; this.render(); });
      on("select[data-fpf]", "change", (el) => { this.filtro[el.getAttribute("data-fpf")] = el.value; this.render(); });
      // Filtros no padrão do Integra (mesmo campo do filtro de empresas: busca + seta + lista com o código).
      if (window.MlSelectUnico) {
        window.MlSelectUnico.bind("fp-f-emp", { onSelect: (ids) => { this.filtro.emp = ids; this.render(); } });
        window.MlSelectUnico.bind("fp-f-sit", { onSelect: (id) => { this.filtro.sit = id === "TODOS" ? "" : id; this.render(); } });
      }
      on("input[data-fpf=busca]", "input", (el) => { this.filtro.busca = el.value; clearTimeout(this._tb); this._tb = setTimeout(() => { this.render(); const i = this.raiz().querySelector("input[data-fpf=busca]"); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250); });
      on("[data-fpver]", "click", (b) => this.ver(b.getAttribute("data-fpver")));
      on("[data-fpanalisar]", "click", () => this.analisarTudo());
      on("[data-fpvp]", "click", () => this.calcularVp());
      on("[data-fpregras]", "click", () => { this.regras = !this.regras; this.render(); });
      on("[data-fpparar]", "click", () => { this.parar = true; });
      on("[data-fpcsv]", "click", () => this.csv());
    },

    async analisarTudo() {
      if (this.analisando) return;
      const total = (this.dados && this.dados.pendentes) || 0;
      this.parar = false; this.analisando = { feitos: 0, falta: total, total, erros: 0 }; this.render();
      try {
        for (let volta = 0; volta < 200 && !this.parar; volta++) {
          const o = await api({ acao: "analisar", limite: 12 });
          this.analisando.feitos += o.analisados; this.analisando.erros += o.erros; this.analisando.falta = o.falta;
          this.render();
          if (o.erro) this.analisando.ultimoErro = o.erro;
          if (!o.falta || (!o.analisados && !o.erros)) break;
        }
      } catch (e) { toast("Análise interrompida: " + (e.message || e), "error"); }
      const A = this.analisando; this.analisando = null;
      await this.carregar();
      if (A) toast(A.feitos + " lote(s) analisado(s)" + (A.erros ? ", " + A.erros + " sem imagem por enquanto (tentam de novo amanhã)" + (A.ultimoErro ? ". Motivo: " + A.ultimoErro : "") : "") + ".", A.erros ? "warning" : "success");
    },

    // 11/12/2026: valor presente da quitação no Sienge (mesmo número da ficha do cliente), 25 por chamada.
    async calcularVp() {
      if (this.calculandoVp || this.analisando) return;
      const total = (this.dados && this.dados.vpPendentes) || 0;
      this.parar = false; this.calculandoVp = { feitos: 0, falta: total, total, erros: 0 }; this.render();
      try {
        for (let volta = 0; volta < 100 && !this.parar; volta++) {
          const o = await api({ acao: "vp", limite: 25 });
          this.calculandoVp.feitos += o.calculados; this.calculandoVp.erros += o.erros; this.calculandoVp.falta = o.falta; if (o.erro && !this.calculandoVp.erro) this.calculandoVp.erro = o.erro;
          this.render();
          if (!o.falta || (!o.calculados && !o.erros)) break;
        }
      } catch (e) { toast("Consulta interrompida: " + (e.message || e), "error"); }
      const V = this.calculandoVp; this.calculandoVp = null;
      await this.carregar();
      if (V) toast(V.feitos + " valor(es) presente(s) atualizado(s)" + (V.erros ? ", " + V.erros + " com erro" + (V.erro ? " (ex.: " + V.erro + ")" : "") : "") + ".", V.erros ? "warning" : "success");
    },

    ver(chave) {
      const l = ((this.dados && this.dados.linhas) || []).find((x) => x.chave === chave); if (!l) return;
      const G = GRUPOS[l.grupo] || GRUPOS.pendente, a = l.analise, pode = this.dados.podeEditar;
      const wrap = document.createElement("div"); wrap.className = "fp-modal";
      wrap.innerHTML = `<div class="fp-mc"><div style="display:flex;justify-content:space-between;gap:10px"><div><h4>${esc(l.cliente || "Cliente")} · ${esc(l.lote)}</h4>
          <div class="fp-meta">${esc(l.empreendimento)} · ${l.situacao === "inadimplente" ? "Inadimplente" : "Adimplente"} · valor presente <b>${brl(l.valorPresente)}</b> · ${l.lat.toFixed(6)}, ${l.lng.toFixed(6)}</div></div>
          <button type="button" class="btn btn-fechar" style="align-self:flex-start" data-fpfechar>Fechar</button></div>
        <div style="margin-top:8px"><span class="fp-selo" style="background:${G.fundo};color:${G.cor}">${G.rot}</span>
          ${a && a.classe ? `<span class="fp-meta"> Satélite: ${esc(CLASSE[a.classe] || a.classe)}${a.confianca ? " (" + Math.round(a.confianca * 100) + "%)" : ""}${a.descricao ? " · " + esc(a.descricao) : ""}${a.em ? " · " + dataBr(a.em) : ""}</span>` : ""}
          ${l.vistoria ? `<span class="fp-meta"> · Vistoria: ${esc(l.vistoria.estagio)} ${dataBr(l.vistoria.em)}</span>` : ""}
          ${a && a.manual ? `<div class="fp-meta" style="margin-top:4px">Marcado por ${esc(String(a.manual.por || "").split("@")[0])} em ${dataBr(a.manual.em)}${a.manual.motivo ? " · motivo: " + esc(MOTIVO_ROT[a.manual.motivo] || a.manual.motivo) + (a.manual.detalhe ? " (" + esc(a.manual.detalhe) + ")" : "") : ""}</div>` : ""}
          ${a && a.validado ? `<div class="fp-meta" style="margin-top:4px;color:#166534"><b>✓ Validado</b> por ${esc(String(a.validado.por || "").split("@")[0])} em ${dataBr(a.validado.em)} · a avaliação continua a do ${a.manual ? "operador" : l.vistoria ? "vistoria/satélite" : "satélite"}; o OK é só conferência.</div>` : ""}</div>
        <!-- 12/12/2026 (pedido): o operador vê só o satélite do Google, grande; a foto da Esri (a da análise) não aparece. -->
        <div class="fp-mg so-google" id="fp-mg"><div><div class="fp-mapa" id="fp-mapa"></div><div class="fp-meta" style="margin-top:6px">Satélite do Google · quadrado = ${LADO_M} × ${LADO_M} m, círculo = raio de ${RAIO_M} m do ponto do lote<span id="fp-malha"></span>. <a href="https://www.google.com/maps/@${l.lat},${l.lng},40m/data=!3m1!1e3" target="_blank" rel="noopener">Abrir no Google Maps</a></div></div></div>
        <div class="fp-mac">
          ${pode ? `<button type="button" class="fp-bt" data-fpmarcar="sem_construcao">🌱 Sem construção</button><button type="button" class="fp-bt" data-fpmarcar="quente">🔥 Terraplanagem</button><button type="button" class="fp-bt" data-fpmarcar="construcao">🏠 Tem construção</button><button type="button" class="fp-bt${a && a.manual && a.manual.inconclusivo ? " fp-ok" : ""}" data-fpmarcar="inconclusivo" title="Nem você nem o satélite conseguem dizer se tem construção: fica em Confirmar, mas conta como conferido">❔ Inconclusivo</button>${a && a.manual ? `<button type="button" class="fp-bt" data-fpmarcar="">↺ Voltar para o satélite</button>` : ""}<button type="button" class="fp-bt" data-fpreanalisar>🛰️ Analisar de novo</button><button type="button" class="fp-bt${a && a.validado ? " fp-ok" : ""}" data-fpvalidar title="Só registra que você conferiu. Não muda a avaliação.">${a && a.validado ? "✓ Validado · desfazer" : "✓ Validado"}</button>` : ""}
          ${pode ? `<div class="fp-motivo" id="fp-motivo" hidden></div>` : ""}
          ${typeof window.viewCustomerCard === "function" && l.clienteId ? `<button type="button" class="fp-bt fp-pri" data-fpficha>Abrir ficha do cliente</button>` : ""}
        </div></div>`;
      document.body.appendChild(wrap);
      const fechar = () => { try { if (this._mapa) this._mapa.remove(); } catch (e) {} this._mapa = null; wrap.remove(); document.removeEventListener("keydown", teclas); };
      // 13/12/2026: todo lote precisa da conferência humana. Depois de marcar ou validar, abre na hora o próximo da
      // lista (na ordem e no filtro da tela) que ainda não foi conferido (sem marcação manual e sem "Validado").
      const fila = this.linhasFiltradas().map((x) => x.chave);
      const abrirProximo = () => {
        const L = (this.dados && this.dados.linhas) || [], por = {};
        L.forEach((x) => { por[x.chave] = x; });
        const i = fila.indexOf(l.chave), ordem = fila.slice(i + 1).concat(fila.slice(0, Math.max(0, i)));
        const prox = ordem.find((k) => por[k] && !precisaNao(por[k]));
        if (prox) this.ver(prox); else toast("Todos os lotes desta lista já foram conferidos.");
      };
      const teclas = (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || "")) return;
        const k = String(e.key || "").toLowerCase();
        if (k === "escape") return fechar();
        if (!pode) return;
        const b = k === "t" ? wrap.querySelector('[data-fpmarcar="construcao"]') : k === "s" ? wrap.querySelector('[data-fpmarcar="sem_construcao"]') : k === "p" ? wrap.querySelector('[data-fpmarcar="quente"]') : k === "i" ? wrap.querySelector('[data-fpmarcar="inconclusivo"]') : k === "v" ? wrap.querySelector("[data-fpvalidar]") : null;
        if (b && !b.disabled) { e.preventDefault(); b.click(); }
      };
      document.addEventListener("keydown", teclas);
      wrap.addEventListener("click", (e) => { if (e.target === wrap) fechar(); });
      wrap.querySelector("[data-fpfechar]").onclick = fechar;
      const fic = wrap.querySelector("[data-fpficha]"); if (fic) fic.onclick = () => { fechar(); window.viewCustomerCard(l.clienteId); };
      // 13/12/2026: marcar o contrário do satélite pede o motivo (chips); o motivo treina as próximas análises.
      const gravarMarca = async (grupo, motivo, detalhe, bt) => {
        if (bt) bt.disabled = true;
        try { await api({ acao: "marcar", chave: l.chave, grupo, motivo: motivo || "", detalhe: detalhe || "" }); fechar(); await this.carregar(); if (grupo) abrirProximo(); }
        catch (e) { if (bt) bt.disabled = false; toast(e.message || String(e), "error"); }
      };
      const caixaMot = wrap.querySelector("#fp-motivo");
      const pedirMotivo = (grupo) => {
        const ops = MOTIVOS[grupo === "sem_construcao" ? "sem" : "com"];
        caixaMot.hidden = false;
        caixaMot.innerHTML = `<div class="fp-mot-t">Por que mudou para <b>${esc((GRUPOS[grupo] || {}).rot || grupo)}</b>? <span class="fp-meta">O satélite viu ${esc((GRUPOS[a.grupoSat] || {}).rot || a.grupoSat)}. Seu motivo ensina as próximas análises.</span></div>
          <div class="fp-mot-ops">${ops.map(([k, r]) => `<button type="button" class="fp-mot" data-fpmot="${k}">${r}</button>`).join("")}</div>
          <div class="fp-mot-d"><input type="text" id="fp-mot-det" maxlength="200" placeholder="Detalhe (opcional; obrigatório em Outro)"><button type="button" class="fp-bt" data-fpmotcanc>Cancelar</button></div>`;
        const det = caixaMot.querySelector("#fp-mot-det");
        caixaMot.querySelectorAll("[data-fpmot]").forEach((c) => { c.onclick = () => {
          const k = c.getAttribute("data-fpmot"), d = det.value.trim();
          if (k === "outro" && d.length < 5) { det.focus(); det.classList.add("fp-mot-err"); toast("Escreva o motivo no detalhe.", "warning"); return; }
          gravarMarca(grupo, k, d, c);
        }; });
        caixaMot.querySelector("[data-fpmotcanc]").onclick = () => { caixaMot.hidden = true; caixaMot.innerHTML = ""; };
        caixaMot.scrollIntoView({ block: "nearest" });
      };
      wrap.querySelectorAll("[data-fpmarcar]").forEach((b) => { b.onclick = () => {
        const grupo = b.getAttribute("data-fpmarcar"), gs = a && a.grupoSat;
        if (grupo && grupo !== "inconclusivo" && gs && gs !== "confirmar" && gs !== grupo) return pedirMotivo(grupo);
        gravarMarca(grupo, "", "", b);
      }; });
      const va = wrap.querySelector("[data-fpvalidar]"); if (va) va.onclick = async () => {
        va.disabled = true;
        try { await api({ acao: "validar", chave: l.chave, grupo: l.grupo, desfazer: !!(a && a.validado) }); fechar(); await this.carregar(); if (!(a && a.validado)) abrirProximo(); }
        catch (e) { va.disabled = false; toast(e.message || String(e), "error"); }
      };
      const re = wrap.querySelector("[data-fpreanalisar]"); if (re) re.onclick = async () => {
        re.disabled = true; re.textContent = "Analisando…";
        try { const o = await api({ acao: "analisar", chaves: [l.chave] }); toast(o.analisados ? "Lote analisado de novo." : "Não consegui analisar agora.", o.analisados ? "success" : "warning"); fechar(); await this.carregar(); }
        catch (e) { re.disabled = false; re.textContent = "🛰️ Analisar de novo"; toast(e.message || String(e), "error"); }
      };
      if (window.L && typeof window.L.map === "function") {
        try {
          const map = window.L.map(wrap.querySelector("#fp-mapa"), { maxZoom: 22, zoomSnap: 0.1 }); // mesmo quadro de LADO_M x LADO_M m da imagem analisada
          const dLat = (LADO_M / 2) / 111320, dLng = (LADO_M / 2) / (111320 * Math.cos(l.lat * Math.PI / 180));
          const quadro = [[l.lat - dLat, l.lng - dLng], [l.lat + dLat, l.lng + dLng]];
          map.fitBounds(quadro, { padding: [8, 8], maxZoom: 22 });
          window.L.tileLayer("https://{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}", { maxZoom: 22, maxNativeZoom: 21, subdomains: ["mt0", "mt1", "mt2", "mt3"] }).addTo(map);
          window.L.circle([l.lat, l.lng], { radius: RAIO_M, color: "#facc15", weight: 2, fillOpacity: 0.05 }).addTo(map);
          window.L.circleMarker([l.lat, l.lng], { radius: 3, color: "#facc15", fillOpacity: 1 }).addTo(map);
          window.L.rectangle(quadro, { color: "#ffffff", weight: 1, dashArray: "4 4", fill: false }).addTo(map);
          // 13/12/2026: demarcação dos lotes (malha do KMZ) num raio de 50 m; a vista abre nesse raio e o lote do ponto fica em amarelo.
          const R50 = 50, dLat50 = R50 / 111320, dLng50 = R50 / (111320 * Math.cos(l.lat * Math.PI / 180));
          const vista = [[l.lat - dLat50, l.lng - dLng50], [l.lat + dLat50, l.lng + dLng50]];
          map.fitBounds(vista, { padding: [4, 4], maxZoom: 22 });
          const dentro = (pt, anel) => { let c = false; for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) { const a = anel[i], b = anel[j]; if ((a[0] > pt[0]) !== (b[0] > pt[0]) && pt[1] < (b[1] - a[1]) * (pt[0] - a[0]) / (b[0] - a[0]) + a[1]) c = !c; } return c; };
          api({ acao: "poligonos", chave: l.chave, lat: l.lat, lng: l.lng, raio: R50, todos: true }).then((o) => {
            if (this._mapa !== map) return;
            const itens = (o && o.itens) || [];
            // O lote do ponto é o menor polígono fechado que contém o ponto (a quadra também o contém, mas é maior).
            const fechadoDe = (p) => p.length >= 4 && Math.abs(p[0][0] - p[p.length - 1][0]) < 1e-6 && Math.abs(p[0][1] - p[p.length - 1][1]) < 1e-6;
            const area = (p) => { let a = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][1] + p[i][1]) * (p[j][0] - p[i][0]); return Math.abs(a); };
            let meu = null;
            itens.forEach((p) => { if (fechadoDe(p) && dentro([l.lat, l.lng], p) && (!meu || area(p) < area(meu))) meu = p; });
            itens.forEach((p) => {
              const fechado = fechadoDe(p);
              if (p === meu) return;
              (fechado ? window.L.polygon(p, { color: "#ffffff", weight: 1.5, opacity: 0.9, fill: false, interactive: false }) : window.L.polyline(p, { color: "#ffffff", weight: 1.5, opacity: 0.9, interactive: false })).addTo(map);
            });
            if (meu) window.L.polygon(meu, { color: "#facc15", weight: 3, fillColor: "#facc15", fillOpacity: 0.08, interactive: false }).addTo(map);
            const leg = wrap.querySelector("#fp-malha"); if (leg) leg.textContent = itens.length ? ` · linhas brancas = demarcação dos lotes do empreendimento${meu ? " (o lote em amarelo)" : ""}` : " · sem demarcação do KMZ para este lote";
          }).catch(() => {});
          this._mapa = map; setTimeout(() => { try { map.invalidateSize(); map.fitBounds(vista, { padding: [4, 4], maxZoom: 22 }); } catch (e) {} }, 150);
        } catch (e) { console.warn("[Financiamentos em potencial] mapa:", e); }
      }
    },

    csv() {
      const L = this.linhasFiltradas();
      const c = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
      const n = (v) => (Number(v) || 0).toFixed(2).replace(".", ",");
      const linhas = [["Cliente", "Título", "Empreendimento", "Lote", "Situação", "Valor presente", "VP calculado no Sienge", "Vencido", "Grupo", "Análise", "Confiança", "Descrição", "Fonte", "Latitude", "Longitude"].map(c).join(";")]
        .concat(L.map((l) => [l.cliente, l.titulo, l.empreendimento, l.lote, l.situacao, n(l.valorPresente), l.vpQuitacao ? "sim" : "não (nominal)", n(l.vencido), (GRUPOS[l.grupo] || {}).rot || l.grupo,
          l.analise ? CLASSE[l.analise.classe] || l.analise.classe : "", l.analise && l.analise.confianca ? Math.round(l.analise.confianca * 100) + "%" : "", l.analise ? l.analise.descricao : "", l.fonte, l.lat, l.lng].map(c).join(";")));
      const blob = new Blob(["﻿" + linhas.join("\n")], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "financiamentos-em-potencial.csv"; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },

    // 13/12/2026: pop-up do satélite (alerta-satelite.js) abre a tela já em "Só os não validados".
    abrirAValidar() { this.filtro = Object.assign({}, this.filtro, { grupo: "potenciais", aValidar: true, busca: "" }); if (this.dados) this.render(); },

    init() { if (!this.raiz()) return; if (!this.dados && !this.carregando) this.carregar(); else this.render(); }
  };

  window.FinanciamentoPotencialApp = App;
  document.addEventListener("tabChanged", (e) => { if (e.detail === "financiamento-potencial") App.init(); });
})();
