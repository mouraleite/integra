/* IntegrA nas telas da Viabilidade (21/12/2026, pedido do Marcelo).
 * O mesmo assistente do Acompanhamento por área (orion-analise-ia.js, que não muda) nas telas Acompanhamento de
 * empreendimentos, DFC de empreendimentos, Viabilidades e Configurações da viabilidade.
 * - ViabIntegra.botao(tela): botão "✦ <nome do assistente>" na barra da tela; abre um painel lateral.
 * - contexto(tela): só o que está na tela, como a tela mostra (cartões e tabelas visíveis, já calculados) e, quando há,
 *   os números do próprio cálculo (indicadores do detalhe, pacote do Parecer na viabilidade aberta). Nada é lido de novo.
 * - Servidor: /api/pergunte, acao "analise-viabilidade" (api/_lib/pergunte-viabilidade.js), tarefa "analise_viabilidade".
 * - PDF: mesmo desenho do Acompanhamento por área (OrionAnaliseIA.pdf/grafico), com o nome da tela. */
(function () {
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const NIVEIS = [["", "Automático (Sonnet → Opus)"], ["haiku", "Só Haiku 5.5"], ["sonnet", "Só Sonnet 5.5"], ["opus", "Só Opus 5.5"]];
  const NOME_NIVEL = { haiku: "Haiku 5.5", sonnet: "Sonnet 5.5", opus: "Opus 5.5" };
  const TELAS = {
    obras: { nome: "Acompanhamento de empreendimentos", root: "orion-obras-root" },
    dfc: { nome: "DFC de empreendimentos", root: "orion-obras-dfc-root" },
    viab: { nome: "Viabilidades", root: "orion-viabilidades-root" },
    config: { nome: "Configurações da viabilidade", root: "viabilidade-config-root" }
  };
  const MAX_LIN = 80, MAX_COL = 60, MAX_CEL = 140;

  const VI = {
    aberto: false, tela: "", msgs: {}, enviando: false, nomeBot: "", _nomeLido: false, nivel: "",
    nome() { return this.nomeBot || (window.OrionAnaliseIA && OrionAnaliseIA.nomeBot) || "IntegrA"; },
    admin() { return typeof window.isCrmSuperAdmin === "function" && !!window.isCrmSuperAdmin(); },

    /** Botão da barra da tela. */
    botao(tela) {
      this.estilos(); this.lerNome();
      return `<button type="button" class="btn btn-outline oia-btn vi-btn" style="height:40px" onclick="ViabIntegra.abrir('${tela}')" title="Pergunte sobre os números desta tela: o assistente analisa o que está na tela e pode gerar um relatório em PDF">✦ ${esc(this.nome())}</button>`;
    },
    lerNome() {
      if (this._nomeLido) return;
      this._nomeLido = true;
      fetch("/api/pergunte", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "areas" }) })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null).then((j) => {
          const n = j && j.interno && String(j.interno.nome || "").trim();
          if (n && n !== this.nomeBot) {
            this.nomeBot = n;
            document.querySelectorAll(".vi-btn").forEach((b) => { b.innerHTML = "✦ " + esc(n); });
            if (this.aberto) this.desenhar();
          }
        });
    },

    /* ---------------- O que está na tela ---------------- */
    visivel(el) { return !!(el && (el.offsetParent || el.getClientRects().length)); },
    textoCel(td) {
      const c = td.cloneNode(true);
      // campo editável: vale o valor do campo (curvas, premissas)
      const ins = td.querySelectorAll("input, select, textarea"), cIns = c.querySelectorAll("input, select, textarea");
      ins.forEach((el, i) => {
        let v = "";
        if (el.tagName === "SELECT") v = el.options[el.selectedIndex] ? el.options[el.selectedIndex].text : "";
        else if (el.type === "checkbox") v = el.checked ? "sim" : "não";
        else v = el.value;
        if (cIns[i]) cIns[i].replaceWith(document.createTextNode(" " + v + " "));
      });
      c.querySelectorAll("button, script, style").forEach((b) => b.remove());
      c.querySelectorAll("*").forEach((e) => e.append(" ")); // "12" + "VARIACAO" sem espaço entre os elementos
      return c.textContent.replace(/\s+/g, " ").trim().slice(0, MAX_CEL);
    },
    /** Título da tabela: o último título (h3/h4) antes dela, dentro do mesmo bloco da tela (no máximo 5 níveis acima). */
    titulo(tb, root) {
      let el = tb.parentElement;
      for (let n = 0; n < 5 && el && el !== root.parentElement; n++, el = el.parentElement) {
        const hs = [...el.querySelectorAll("h3, h4, .ovt-h3")].filter((h) => !h.contains(tb) && (h.compareDocumentPosition(tb) & Node.DOCUMENT_POSITION_FOLLOWING) && this.visivel(h));
        if (hs.length) return hs[hs.length - 1].textContent.replace(/\s+/g, " ").trim().slice(0, 120);
      }
      return "";
    },
    tabelas(root) {
      const out = [];
      root.querySelectorAll("table").forEach((tb) => {
        if (!this.visivel(tb) || tb.closest("#vi-painel")) return;
        const cab = [...tb.querySelectorAll("thead tr")].pop();
        const colunas = cab ? [...cab.children].map((th) => this.textoCel(th)).slice(0, MAX_COL) : [];
        const linhas = [];
        tb.querySelectorAll("tbody tr, tfoot tr").forEach((tr) => {
          if (linhas.length >= MAX_LIN || !this.visivel(tr)) return;
          const l = [...tr.children].map((td) => this.textoCel(td)).slice(0, MAX_COL);
          if (l.some((x) => x)) linhas.push(l);
        });
        if (linhas.length) out.push({ titulo: this.titulo(tb, root), colunas, linhas, linhas_cortadas: tb.querySelectorAll("tbody tr").length > MAX_LIN || undefined });
      });
      return out.slice(0, 14);
    },
    cartoes(root) {
      return [...root.querySelectorAll(".oac-kpi, .ovt-kpi, .oan-card, .kpi-card")].filter((k) => this.visivel(k) && !k.closest("#vi-painel"))
        .map((k) => k.innerText.replace(/\s*\n\s*/g, ": ").replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 30);
    },
    filtros(root) {
      const out = {};
      root.querySelectorAll("select").forEach((s) => {
        if (!this.visivel(s) || s.closest("table") || s.closest("#vi-painel")) return;
        const box = s.closest(".ofg-f, div"), lab = box && box.querySelector("label");
        const k = (lab && lab.textContent.trim()) || s.title || s.id || "Seleção";
        if (s.options[s.selectedIndex]) out[k.slice(0, 60)] = s.options[s.selectedIndex].text.trim().slice(0, 120);
      });
      root.querySelectorAll(".ml-select-unico input, .mlsu-input, input[type=search]").forEach((i) => { if (this.visivel(i) && i.value) out[(i.placeholder || "Busca").slice(0, 40)] = i.value.slice(0, 120); });
      const abas = [...root.querySelectorAll(".ml-tab.is-active, .ovt-aba.on")].filter((b) => this.visivel(b)).map((b) => b.textContent.replace(/\s+/g, " ").trim());
      if (abas.length) out.aba_aberta = abas.join(" › ");
      return out;
    },
    redondo(o) { return JSON.parse(JSON.stringify(o, (k, v) => (typeof v === "number" && isFinite(v) ? Math.round(v * 100) / 100 : v))); },

    /** Pacote da tela. */
    contexto(tela) {
      const T = TELAS[tela], root = T && document.getElementById(T.root);
      if (!root || !this.visivel(root)) return null;
      const ctx = { tela: T.nome, filtros: this.filtros(root), cartoes: this.cartoes(root), tabelas: this.tabelas(root) };
      if (tela === "obras") {
        const O = window.OrionObrasApp;
        ctx.como_ler = "Valores em reais como a tela mostra (R$, mi = milhões). Visão de parceria: Empreendedor, Parceiro ou MLDU (parte da Moura Leite dentro do empreendedor); o VGV bruto é sempre 100% do empreendimento. Na Visão Geral, a tabela 'Indicadores' tem uma coluna por empreendimento. Obras com viabilidade ligada mostram os números da viabilidade; as outras, Sienge (realizado) + projeção. '—' = sem dado.";
        if (O) {
          ctx.parte = O.editor ? "Configurar obras" : O.aberto ? "Detalhe do empreendimento" : "Visão Geral";
          ctx.visao = O.aberto ? O.visao : O.visaoVG;
          const at = O.aberto && O._detalheAtual;
          if (at && at.item && at.item.id === O.aberto) {
            const d = at.d || {};
            ctx.empreendimento = { nome: at.item.nome, tipo: at.item.tipo === "obra" ? "obra (Sienge)" : "Land Bank (viabilidade)", categoria: at.item.categoria, cidade: at.item.cidade };
            ctx.indicadores = this.redondo({ tir_mensal_pct: d.tir_mensal, tir_anual_pct: d.tir_anual, mtir_mensal_pct: d.mtir_mensal, mtir_anual_pct: d.mtir_anual, rentabilidade_investimento_pct: d.rent_inv,
              exposicao_maxima: d.exposicao_maxima, periodo_exposicao_meses: d.periodo_exposicao, payback_meses: d.sem_exposicao ? "sem exposição" : d.payback, vida_meses: d.vida, exposicao_vgv_pct: d.exposicao_caixa_vgv });
            if (Array.isArray(d.dre)) ctx.dre = d.dre.map((r) => ({ linha: r.label || r.nome || r.titulo, valor: Math.round(Number(r.value != null ? r.value : r.valor) || 0) }));
          }
        }
      } else if (tela === "dfc") {
        const D = window.OrionObrasDfcApp;
        ctx.como_ler = "DFC (demonstração do fluxo de caixa) do empreendimento, por grupo da Visão DFC, nas colunas do período da tela (ano ou mês). Valores em reais como a tela mostra; saídas negativas. A linha 12 é a variação de caixa. Produtos do Land Bank vêm da viabilidade aprovada; obras, do Sienge + projeção.";
        if (D) {
          Object.assign(ctx, { visao: D.visao, periodo: D.periodo, categoria: D.cat || "Todas" });
          const g = typeof D.todos === "function" ? (D.todos() || []).find((x) => x.id === D.id) : null;
          if (g) ctx.empreendimento = { nome: g.nome, cidade: g.cidade, categoria: g.categoria, tipo: String(g.id || "").indexOf("v-") === 0 ? "Land Bank (viabilidade aprovada)" : "obra (Sienge + projeção)" };
        }
      } else if (tela === "viab") {
        const V = window.OrionViabilidadesApp;
        ctx.como_ler = "Viabilidades de loteamentos calculadas pelo Integra. Na lista, 'viabilidades' traz cada versão com os indicadores da visão global (reais; % em pontos percentuais; payback e vida em meses). Com uma viabilidade aberta, 'dados_da_viabilidade' traz cada cenário da família com indicadores (VGV, lucro, margem, TIR, MTIR, VPL, exposição, payback), DRE e premissas; o cenário com atual=true é o aberto.";
        if (V && V.aberto && V.aberto.doc) {
          ctx.parte = "Viabilidade aberta";
          try { ctx.dados_da_viabilidade = this.redondo(V.dadosParaParecer()); } catch (e) { ctx.dados_da_viabilidade = { observacao: "A viabilidade ainda está calculando." }; }
        } else {
          ctx.parte = "Lista de viabilidades";
          // indicadores de cada versão da lista (visão global, motor do Integra), com a busca e o status da tela
          if (V && Array.isArray(V.lista)) {
            const busca = String(V.buscaListaOrion || "").toLowerCase(), st = V.statusListaOrion || "";
            const R = (v) => (v == null || !isFinite(v) ? null : Math.round(v));
            const P = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 100) / 100);
            ctx.viabilidades = V.lista.filter((d) => !d.excluido && (!st || d.status === st) && (!busca || [d.project_name, d.city].join(" ").toLowerCase().indexOf(busca) >= 0)).slice(0, 70).map((d) => {
              let t = {};
              try { const r = V.resultados(d); t = (r && (r.total || (r.fases && r.fases[0] && r.fases[0].r))) || {}; } catch (e) { t = {}; }
              return { projeto: d.project_name, cidade: d.city || "", status: d.status, status_empreendimento: d.status_landbank || "", nova_versao_de_outra: !!d.versao_de,
                vgv: R(t.vgv_total), lucro_liquido: R(t.lucro_liquido), margem_pct: P(t.margem_perc), tir_aa_pct: P(t.tir_aa), mtir_aa_pct: P(t.mtir_aa), vpl: R(t.vpl),
                exposicao_maxima: R(t.exposicao_maxima), payback_meses: t.payback, vida_meses: t.vida, custo_obras: R(t.custo_obras), terreno: R(t.valor_terreno) };
            });
          }
        }
      } else if (tela === "config") {
        ctx.como_ler = "Cadastros da viabilidade: premissas (curvas padrão em % por mês, regimes de imposto, cenários, planos de pagamento, taxas de funding, critérios de avaliação), Configurar obras e listas compartilhadas. Curvas: a soma dos meses deve ser 100%.";
        const P = window.OrionPremissasApp;
        if (P && P.aba === "curvas" && P.estado && P.estado.curvas && Array.isArray(P.estado.curvas.itens)) {
          const tipo = P.curvaTipo || "vendas", lista = P.estado.curvas.itens.filter((c) => tipo === "todas" || P.grupoDaCurva(c) === tipo).slice(0, 120);
          ctx.curvas_do_tipo = { tipo, curvas: lista.map((c) => ({ nome: c.nome, empreendimento: c.empreendimento || "Gerais", tipo: c.tipo, classificacao: c.classificacao, meses_pct: (c.meses || []).map((v) => Math.round(Number(v) * 100) / 100) })) };
        }
      }
      return ctx;
    },
    resumo(tela) {
      const c = this.contexto(tela);
      if (!c) return TELAS[tela] ? TELAS[tela].nome : "";
      const p = [c.tela];
      if (c.parte) p.push(c.parte);
      if (c.empreendimento) p.push(c.empreendimento.nome);
      if (c.dados_da_viabilidade && c.dados_da_viabilidade.projeto) p.push(c.dados_da_viabilidade.projeto);
      if (tela === "dfc" && c.filtros) { const e = Object.entries(c.filtros).find(([k]) => /empreend/i.test(k)); if (e) p.push(e[1]); }
      if (c.filtros && c.filtros.aba_aberta) p.push(c.filtros.aba_aberta);
      if (c.curvas_do_tipo) { const P = window.OrionPremissasApp, g = P && (P.TIPOS_GRUPO || []).find((x) => x.k === c.curvas_do_tipo.tipo); p.push("Curvas padrão · " + (g ? g.t : c.curvas_do_tipo.tipo === "todas" ? "Todas" : c.curvas_do_tipo.tipo)); }
      if (c.visao) p.push("visão " + ({ empreendedor: "Empreendedor", parceiro: "Parceiro", mldu: "MLDU", consolidado: "Consolidada" }[c.visao] || c.visao));
      return p.filter(Boolean).join(" · ");
    },
    sugestoes(tela) {
      const O = window.OrionObrasApp, V = window.OrionViabilidadesApp;
      if (tela === "obras") return O && O.aberto
        ? ["Explique o fluxo de caixa e a exposição deste empreendimento", "Por que a TIR e o payback estão neste nível?", "Como está a velocidade de vendas por ano?", "Monte um relatório em PDF deste empreendimento para a diretoria"]
        : ["Quais empreendimentos estão com payback e TIR piores e por quê?", "Compare margem e exposição entre os empreendimentos da tela", "Quais pontos de atenção aparecem na avaliação?", "Monte um relatório em PDF da carteira para a diretoria"];
      if (tela === "dfc") return ["Onde está a maior saída de caixa no período e de que grupo vem?", "Explique a variação de caixa ano a ano", "Quanto falta pagar de obra daqui para frente?", "Monte um relatório em PDF desta DFC"];
      if (tela === "viab") return V && V.aberto
        ? ["Quais premissas mais mexem no resultado deste cenário?", "Compare os cenários desta viabilidade", "Quais os riscos desta viabilidade (exposição, payback)?", "Monte um relatório em PDF para a diretoria"]
        : ["Compare as viabilidades da lista por margem e TIR", "Quais viabilidades têm maior exposição de caixa?", "Monte um relatório em PDF das viabilidades da lista"];
      return ["Explique as curvas que estão na tela", "Qual a diferença entre as curvas deste tipo?", "Alguma curva não soma 100%?", "Explique os regimes de imposto cadastrados"];
    },

    /* ---------------- Painel ---------------- */
    estilos() {
      if (document.getElementById("vi-css")) return;
      const s = document.createElement("style");
      s.id = "vi-css";
      s.textContent = `
.vi-btn{white-space:nowrap;border-color:#1b8253!important;color:#105436!important;font-weight:600;background:#fff}
.vi-btn:hover{background:#ecf7f1!important}
#vi-painel{position:fixed;top:0;right:0;bottom:0;width:min(460px,100vw);background:#fff;box-shadow:-8px 0 30px rgba(15,23,42,.18);z-index:9000;display:flex;flex-direction:column;font-size:.86rem}
#vi-painel .vi-h{padding:14px 16px 10px;border-bottom:1px solid #e2e8f0;display:flex;gap:10px;align-items:flex-start}
#vi-painel .vi-h b{font-size:1rem;color:#105436}
#vi-painel .vi-h small{display:block;color:#64748b;font-size:.74rem;margin-top:2px}
#vi-painel .vi-ctx{padding:6px 16px;background:#f8fafc;border-bottom:1px solid #e2e8f0;color:#475569;font-size:.74rem}
#vi-painel .vi-ctx select{font-size:.74rem;padding:2px 4px;margin-left:4px;border:1px solid #cbd5e1;border-radius:6px}
#vi-painel .vi-c{flex:1;overflow:auto;padding:14px 16px;display:flex;flex-direction:column;gap:10px}
#vi-painel .vi-m{max-width:92%;padding:9px 12px;border-radius:12px;line-height:1.45}
#vi-painel .vi-u{align-self:flex-end;background:#105436;color:#fff;border-bottom-right-radius:4px}
#vi-painel .vi-a{align-self:flex-start;background:#f1f5f9;color:#0f172a;border-bottom-left-radius:4px}
#vi-painel .vi-meta{font-size:.68rem;color:#64748b;margin-top:6px}
#vi-painel .vi-rel{margin-top:8px;border:1px solid #cfe7da;background:#fff;border-radius:10px;padding:8px 10px}
#vi-painel .vi-rel b{color:#105436}
#vi-painel .vi-kp{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}
#vi-painel .vi-kp span{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:3px 7px;font-size:.72rem}
#vi-painel .vi-sug{display:flex;flex-wrap:wrap;gap:6px}
#vi-painel .vi-sug button{border:1px solid #cfe7da;background:#f3faf6;color:#105436;border-radius:14px;padding:5px 10px;font-size:.76rem;cursor:pointer;text-align:left}
#vi-painel .vi-sug button:hover{background:#e3f3ea}
#vi-painel .vi-f{border-top:1px solid #e2e8f0;padding:10px 12px;display:flex;gap:8px;align-items:flex-end}
#vi-painel textarea{flex:1;resize:none;min-height:42px;max-height:120px;border:1px solid #cbd5e1;border-radius:10px;padding:8px 10px;font:inherit}
#vi-painel .vi-dots:after{content:"…";animation:viP 1.2s infinite}
@keyframes viP{0%{opacity:.2}50%{opacity:1}100%{opacity:.2}}`;
      document.head.appendChild(s);
    },
    lista() { return (this.msgs[this.tela] = this.msgs[this.tela] || []); },
    abrir(tela) {
      if (!TELAS[tela]) return;
      this.estilos(); this.lerNome();
      this.tela = tela; this.aberto = true;
      this.desenhar();
      setTimeout(() => { const t = document.getElementById("vi-txt"); if (t) t.focus(); }, 50);
    },
    fechar() { this.aberto = false; const el = document.getElementById("vi-painel"); if (el) el.remove(); },
    desenhar() {
      if (!this.aberto) return;
      let el = document.getElementById("vi-painel");
      if (!el) {
        el = document.createElement("div"); el.id = "vi-painel"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", this.nome());
        document.body.appendChild(el);
        document.addEventListener("keydown", this._esc = this._esc || ((e) => { if (e.key === "Escape" && this.aberto) this.fechar(); }));
      }
      const adm = this.admin(), msgs = this.lista();
      const html = msgs.map((m, i) => {
        if (m.papel === "user") return `<div class="vi-m vi-u">${esc(m.texto).replace(/\n/g, "<br>")}</div>`;
        const rel = m.relatorio ? `<div class="vi-rel"><b>${esc(m.relatorio.titulo)}</b>${(m.relatorio.kpis || []).length ? `<div class="vi-kp">${m.relatorio.kpis.slice(0, 4).map((k) => `<span>${esc(k.rotulo)}: <b>${esc(k.valor)}</b></span>`).join("")}</div>` : ""}<button type="button" class="btn btn-primary" style="height:32px;margin-top:4px" onclick="ViabIntegra.pdf(${i})">⬇ Baixar PDF</button></div>` : "";
        const meta = adm && m.degrau ? `<div class="vi-meta">${esc(NOME_NIVEL[m.degrau] || m.degrau)}${m.subiu ? ` (subiu ${m.subiu} degrau${m.subiu > 1 ? "s" : ""})` : ""} · ${String(m.segundos || 0).replace(".", ",")} s · US$ ${Number(m.custo_usd || 0).toFixed(4).replace(".", ",")}</div>` : "";
        return `<div class="vi-m vi-a" ${m.erro ? 'style="background:#fef2f2;color:#991b1b"' : ""}>${esc(m.texto).replace(/\n/g, "<br>")}${rel}${meta}</div>`;
      }).join("");
      const vazio = !msgs.length ? `<div class="vi-m vi-a">Olá! Eu analiso os números desta tela (${esc(TELAS[this.tela].nome)}), como estão na tela agora, com os filtros escolhidos. Pergunte o que quiser ou escolha uma sugestão.</div>` : "";
      el.innerHTML = `<div class="vi-h"><div style="flex:1"><b>✦ ${esc(this.nome())}</b><small>Analisa o que está na tela · os números vêm do Integra</small></div><button type="button" class="btn btn-fechar" onclick="ViabIntegra.fechar()">Fechar</button></div>
        <div class="vi-ctx">Analisando: <b>${esc(this.resumo(this.tela))}</b>${adm ? `<div style="margin-top:4px">Modelo (teste, só administrador):<select onchange="ViabIntegra.nivel=this.value">${NIVEIS.map(([v, t]) => `<option value="${v}" ${v === this.nivel ? "selected" : ""}>${t}</option>`).join("")}</select></div>` : ""}</div>
        <div class="vi-c" id="vi-c">${vazio}${html}${this.enviando ? `<div class="vi-m vi-a"><span class="vi-dots">Analisando os números da tela</span></div>` : ""}
          ${!this.enviando ? `<div class="vi-sug">${this.sugestoes(this.tela).map((s) => `<button type="button" onclick="ViabIntegra.enviar(${esc(JSON.stringify(s))})">${esc(s)}</button>`).join("")}</div>` : ""}</div>
        <div class="vi-f"><textarea id="vi-txt" placeholder="Pergunte sobre os números da tela…" ${this.enviando ? "disabled" : ""} onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();ViabIntegra.enviar(this.value)}"></textarea><button type="button" class="btn btn-primary" style="height:42px" ${this.enviando ? "disabled" : ""} onclick="ViabIntegra.enviar(document.getElementById('vi-txt').value)">Enviar</button></div>`;
      const c = document.getElementById("vi-c"); if (c) c.scrollTop = c.scrollHeight;
    },
    async enviar(texto) {
      texto = String(texto || "").trim();
      if (!texto || this.enviando) return;
      const tela = this.tela, msgs = this.lista();
      const ctx = this.contexto(tela);
      if (!ctx || (!ctx.tabelas.length && !ctx.cartoes.length && !ctx.dados_da_viabilidade && !ctx.curvas_do_tipo && !(ctx.viabilidades || []).length)) {
        msgs.push({ papel: "user", texto }, { papel: "assistant", texto: "A tela ainda não tem números para analisar. Espere carregar (ou escolha o empreendimento) e pergunte de novo.", erro: true });
        return this.desenhar();
      }
      const historico = msgs.filter((m) => !m.erro).map((m) => ({ papel: m.papel, texto: m.texto }));
      msgs.push({ papel: "user", texto });
      this.enviando = true; this.desenhar();
      let m;
      try {
        const r = await fetch("/api/pergunte", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "analise-viabilidade", tela, pergunta: texto, contexto: ctx, historico, nivel: this.nivel || undefined }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erro || "Não consegui analisar agora. Tente de novo em instantes.");
        m = { papel: "assistant", texto: j.resposta || "", relatorio: j.relatorio || null, degrau: j.degrau, subiu: j.subiu, segundos: j.segundos, custo_usd: j.custo_usd, filtros: this.resumo(tela) };
      } catch (e) {
        m = { papel: "assistant", texto: e.message || String(e), erro: true };
      }
      msgs.push(m);
      this.enviando = false; this.desenhar();
    },

    /** PDF no mesmo desenho do Acompanhamento por área (gerador do OrionAnaliseIA), com o nome desta tela no rodapé. */
    async pdf(i) {
      const m = this.lista()[i], IA = window.OrionAnaliseIA;
      if (!m || !m.relatorio) return;
      if (!IA || typeof IA.pdf !== "function") { alert("O gerador de PDF não carregou. Recarregue a página."); return; }
      const nomeTela = TELAS[this.tela].nome;
      // usa uma cópia do gerador com esta mensagem; os textos fixos "Acompanhamento por área" viram o nome da tela
      const G = Object.create(IA);
      G.msgs = [Object.assign({}, m, { filtros: m.filtros || this.resumo(this.tela) })];
      G.resumoFiltros = () => m.filtros || "";
      G.txt = function (s) { return IA.txt.call(this, String(s == null ? "" : s).replace(/Acompanhamento por área/g, "Viabilidade › " + nomeTela).replace(/Analise do orcamento/g, "Analise - " + nomeTela)); };
      await G.pdf(0);
    }
  };
  window.ViabIntegra = VI;
})();
