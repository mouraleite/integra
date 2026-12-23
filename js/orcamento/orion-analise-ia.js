/* Assistente no Acompanhamento por área (14/12/2026, pedido do Marcelo).
 * Botão ao lado de "Atualizar" (OrionAnaliseAreaApp.htmlFiltrosArea) abre um painel lateral: a pessoa pergunta e o
 * Claude analisa SÓ o que está na tela (orçado × realizado por empresa, produto, centro de custo e plano financeiro),
 * com os filtros e o acesso por departamento já aplicados. Quando vem relatório, o PDF é montado aqui no navegador.
 * - contexto(): pacote com agregados em R$ mil (nada é lido de novo; sem títulos, credores nem pessoas).
 * - Servidor: /api/pergunte, acao "analise-orcamento" (api/_lib/pergunte-orcamento.js), escada Haiku → Sonnet → Opus.
 * - Administrador escolhe o degrau no painel (teste) e vê qual modelo respondeu, o tempo e o custo. */
(function () {
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const SUGESTOES = [
    "Explique o resultado do período: onde estão os maiores desvios e por quê?",
    "Quais planos financeiros estão acima do orçado há 3 meses?",
    "Qual centro de custo mais pesa no desvio e em quais planos?",
    "Monte um relatório em PDF para a diretoria"
  ];
  const NIVEIS = [["", "Automático (Haiku → Sonnet → Opus)"], ["haiku", "Só Haiku 5.5"], ["sonnet", "Só Sonnet 5.5"], ["opus", "Só Opus 5.5"]];
  const NOME_NIVEL = { haiku: "Haiku 5.5", sonnet: "Sonnet 5.5", opus: "Opus 5.5" };

  const IA = {
    aberto: false, msgs: [], enviando: false, nomeBot: "", _nomeLido: false, nivel: "",
    app() { return window.OrionAnaliseAreaApp; },
    admin() { const A = this.app(); return !!(A && A.ehAdmin && A.ehAdmin()); },
    nome() { return this.nomeBot || "Pergunte ao Integra"; },

    /** Botão da barra de filtros. */
    botao() {
      this.lerNome();
      return `<button type="button" class="btn btn-outline oia-btn" onclick="OrionAnaliseIA.abrir()" title="Pergunte sobre os números desta tela: o assistente analisa orçado × realizado e pode gerar um relatório em PDF">✦ ${esc(this.nome())}</button>`;
    },
    /** Nome do assistente (Configurações gerais do app › Assistente interno), uma vez por sessão. */
    lerNome() {
      if (this._nomeLido) return;
      this._nomeLido = true;
      fetch("/api/pergunte", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "areas" }) })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null).then((j) => {
          const n = j && j.interno && String(j.interno.nome || "").trim();
          if (n && n !== this.nomeBot) {
            this.nomeBot = n;
            document.querySelectorAll(".oia-btn").forEach((b) => { b.innerHTML = "✦ " + esc(n); });
            if (this.aberto) this.desenhar();
          }
        });
    },

    /* ---------------- Contexto da tela (só agregados, R$ mil) ---------------- */
    /** Contexto no recorte das abas (áreas e produtos escolhidos, 21/12/2026): os números do IntegrA são os da tela. */
    contexto() {
      const A = this.app();
      if (A && A.dados && !A.carregando && !A._escopo && A.abaN !== "livre" && typeof A.dadosSel === "function") {
        const s = A.dadosSel();
        if (s && s !== A.dados) return A.comDados(s, () => this.contextoBase());
      }
      return this.contextoBase();
    },
    contextoBase() {
      const A = this.app();
      if (!A || !A.dados || A.carregando) return null;
      const a = A.montar(), C = A.C(), d = A.dados, mld = A.visao === "consolidada", k = A.perK();
      const mil = (c) => (c == null ? null : Math.round(C.reais(c) / 100) / 10);
      const pct = (v, rb) => (v == null || !rb ? null : Math.round((v / Math.abs(rb)) * 1000) / 10);
      const q = A.RES_QTD;
      let D;
      A.RES_QTD = { empresa: 10, produto: 20, centro: 20, plano: 25 }; // mais itens que a tabela do Resumo
      try { D = A.desviosResumo(a); } finally { A.RES_QTD = q; }
      const limpo = (n) => String(n == null ? "" : n).replace(/\s+/g, " ").trim(); // alguns nomes de centro vêm com tabulações
      const item = (x, qual) => {
        const o = { nome: limpo(x.nome) };
        if (qual !== "empresa" && x.codigo != null) o.codigo = String(x.codigo);
        Object.assign(o, { real: mil(x.n), orcado: mil(x.ref), var: mil(x.v), pct: pct(x.v, x.rb) });
        if (x.rb != null && x.rb !== x.ref && x.n != null) o.orcado_meses_fechados = mil(x.rb);
        if (D.comA) o.real_ano_anterior = mil(x.ant);
        if (x.m3 && x.v > 0) o.acima_3m = true;
        if (x.v && !x.rb) o.novo = true;
        return o;
      };
      const soma = (l) => Math.round(l.reduce((t, x) => t + (C.reais(x.v || 0) / 1000), 0) * 10) / 10;
      const dims = {};
      Object.keys(D.dims).forEach((qual) => {
        const dm = D.dims[qual];
        dims[qual] = { acima: dm.acima.map((x) => item(x, qual)), abaixo: dm.abaixo.map((x) => item(x, qual)), soma_acima: soma(dm.acima), soma_abaixo: soma(dm.abaixo) };
      });
      // planos agregados pelo código (soma das folhas de Por produto + Por centro, a mesma conta do Resumo)
      const SS = ["n", "ref", "n_mldu", "ref_mldu", "ant", "ant_mldu"];
      const agrega = (folhas, chave, nomeDe) => {
        const m = new Map();
        folhas.forEach((f) => {
          const kk = chave(f);
          if (!m.has(kk)) m.set(kk, Object.assign({ tipo: "plano", codigo: kk, nome: nomeDe(f), per: { ytd: {}, ytg: {}, fy: {} } }, ...SS.map((s) => ({ [s]: new Array(12).fill(0) }))));
          const t = m.get(kk);
          ["ytd", "ytg", "fy"].forEach((p) => SS.forEach((s) => { t.per[p][s] = (t.per[p][s] || 0) + (((f.per || {})[p] || {})[s] || 0); }));
          SS.forEach((s) => (f[s] || []).forEach((v, i) => { t[s][i] += v || 0; }));
        });
        return [...m.values()];
      };
      const folhasDe = (no) => { const out = []; const anda = (y) => { if (y.tipo === "plano") out.push(y); else (y.filhos || []).forEach(anda); }; anda(no); return out; };
      const todosPlanos = agrega([].concat(...(a.produtos || []).concat(a.centros || []).map(folhasDe)), (f) => String(f.codigo), (f) => f.nome).map(D.conv);
      const absV = (x) => Math.abs(x.v || 0);
      const centros = (a.centros || []).map((no) => ({ no, x: D.conv(no) })).filter((c) => c.x.v != null).sort((p, q2) => absV(q2.x) - absV(p.x)).slice(0, 10);
      const centroXPlano = centros.map((c) => ({
        centro: limpo(c.x.nome), codigo: String(c.x.codigo || ""), var_centro: mil(c.x.v),
        planos: agrega(folhasDe(c.no), (f) => String(f.codigo), (f) => f.nome).map(D.conv).filter((x) => x.v != null && Math.abs(C.reais(x.v)) >= 1000).sort((p, q2) => absV(q2) - absV(p)).slice(0, 8).map((x) => item(x, "plano"))
      }));
      // evolução mensal (mesma série do gráfico do Resumo)
      const t = a.total, kN = mld ? "n_mldu" : "n", kR = mld ? "ref_mldu" : "ref", kA = mld ? "ant_mldu" : "ant";
      const corte = A.modoOrc() ? A.corteTela() : A.corteFc(); // Orçado: corte da tela (calendário, com o pago dos meses não fechados)
      const ms = A.mesesSel();
      const mensal = MESES.map((m, i) => {
        const o = { mes: m, orcado: mil((t[kR] || [])[i] || 0) };
        if (A.modoOrc()) o.realizado = i < corte ? mil((t[kN] || [])[i] || 0) : null;
        else { o[i < corte ? "realizado" : "forecast"] = mil((t[kN] || [])[i] || 0); }
        if (D.comA) o.real_ano_anterior = mil((t[kA] || [])[i] || 0);
        if (ms && ms.indexOf(i + 1) < 0) o.fora_do_periodo = true;
        return o;
      });
      const x = A.valPer(a.total, k, mld);
      const dep = A.dept && A.dept !== "TODOS" ? ((A.cadDep && A.cadDep.departamentos || []).find((y) => String(y.id) === String(A.dept)) || {}).nome : "";
      const perm = A.deptsPermitidos && A.deptsPermitidos();
      const nomesPl = A.planosDaTela ? A.planosDaTela() : [];
      const ok = (l) => (l || []).filter((y) => y !== "__nenhum__" && y !== "__nenhuma__");
      const filtros = {
        departamento: dep || (perm ? "Todos os departamentos da pessoa" : "Todos os departamentos"),
        ano: Number(A.ano),
        modo: A.modoOrc() ? "Orçado: orçado × realizado; só os meses com realizado (até o corte da tela) têm variação; o mês em andamento e os seguintes são só orçado" : `Forecast ${A.rotForecast()}: realizado até ${MESES[corte - 1] || "–"} + forecast nos meses seguintes, comparado com o orçado`,
        periodo: A.rotPerTela(),
        ultimo_mes_fechado: (A.modoOrc() ? A.corteTela() : d.corte) ? `${MESES[(A.modoOrc() ? A.corteTela() : d.corte) - 1]}/${String(A.ano).slice(2)}` : "nenhum",
        fechado_em_configuracoes_ate: d.corte ? `${MESES[d.corte - 1]}/${String(A.ano).slice(2)}` : "nenhum",
        meses_pagos_ainda_nao_fechados: A.modoOrc() && A.mesesNaoFechados().length ? A.rotMeses(A.mesesNaoFechados()) + " (realizado pelo pago no Sienge; pode mudar até o fechamento)" : undefined,
        meses_fechados_no_periodo: A.rotMeses(A.mesesFechadosTela(), "nenhum"),
        visao: mld ? "Consolidada (MLDU, % de consolidação de cada empresa)" : "Individual (100% da empresa)",
        referencia_da_variacao: D.refNome,
        comparar_com_ano_anterior: D.comA ? Number(A.ano) - 1 : "desligado",
        grupos_da_visao_dfc: "04 Custos, 05 Despesas e 01.04 Distratos",
        planos_filtrados: ok(A.planos).map((id) => ((nomesPl.find((p) => p.id === id) || { label: id }).label)),
        diretorias: ok(A.diretorias), empresas: ok(A.empresas), empreendimentos: ok(A.ccs),
        // filtro Produto das abas (21/12/2026): os números são só destes centros; os centros gerais da área ficam fora
        recorte_da_tela: A.nomeAreasTela ? A.nomeAreasTela() || undefined : undefined,
        produtos: A.prodAtivo && A.prodAtivo() ? ok(A.prodSel).map((id) => `${id} - ${A.nomeProd(id)}`) : undefined
      };
      return {
        tela: "Orçamento › Acompanhamento por área",
        unidade: "R$ mil",
        filtros,
        cartoes: {
          orcado_do_periodo: mil(x.ref),
          realizado: x.n == null ? null : mil(x.n),
          orcado_dos_meses_fechados: A.modoOrc() && x.n != null && x.rb !== x.ref ? mil(x.rb) : undefined,
          variacao: mil(x.v), variacao_pct: pct(x.v, x.rb),
          real_ano_anterior: D.comA ? mil(x.ant) : undefined,
          // totais prontos (teste de 14/12/2026: o Haiku errou somando os meses de cabeça)
          orcado_dos_meses_ainda_abertos: A.modoOrc() && x.n != null && x.rb !== x.ref ? mil(x.ref - x.rb) : undefined,
          meses_ainda_abertos: A.modoOrc() && x.n != null && x.rb !== x.ref ? MESES.filter((_, i) => i >= A.corteTela() && (!ms || ms.indexOf(i + 1) >= 0)).join(", ") : undefined,
          real_ano_anterior_nos_meses_fechados: D.comA && A.mesesFechadosTela().length ? mil(A.mesesFechadosTela().reduce((s, m) => s + ((t[kA] || [])[m - 1] || 0), 0)) : undefined,
          observacao: x.v == null ? "Sem mês fechado no período: não há realizado nem variação; para ver para onde o ano vai, use o modo Forecast." : ""
        },
        evolucao_mensal: mensal,
        maiores_desvios: { regra: "só diferenças a partir de R$ 5 mil; acima = gastou mais que a referência", empresas: dims.empresa, produtos: dims.produto, centros_de_custo: dims.centro, planos_financeiros: dims.plano },
        centro_x_plano: centroXPlano,
        maiores_orcados_por_plano: todosPlanos.filter((y) => y.ref).sort((p, q2) => Math.abs(q2.ref) - Math.abs(p.ref)).slice(0, 15).map((y) => item(y, "plano")),
        // abas novas (15/12/2026): por área e versões do forecast, para responder "qual área" e "o que mudou no forecast"
        ...this.extrasAbas(A, mil, pct)
      };
    },
    /** Por área (todas, de uma leitura) e versões do forecast, quando a tela já leu (abas Por área e Forecast). */
    extrasAbas(A, mil, pct) {
      const d = A.dados, out = {};
      if (!d || typeof A.nums !== "function") return out;
      const ate = A.corteTela() ? `jan a ${MESES[A.corteTela() - 1]}` : "nenhum mês";
      if (d.areas) {
        out.por_area = {
          regra: `uma linha por departamento (área); orçado e pago de ${ate}; fechamento estimado = pago + orçado dos meses que faltam; saldo do ano = orçado do ano − pago`,
          areas: d.areas.slice().sort((x, y) => Math.abs(y.n.v) - Math.abs(x.n.v)).map((x) => ({
            area: x.nome, orcado_ano: mil(x.n.orcAno), forecast_atual: x.n.fc == null ? undefined : mil(x.n.fc), orcado_ate_corte: mil(x.n.orcAte), pago_ate_corte: mil(x.n.pagoAte),
            var: mil(x.n.v), pct: pct(x.n.v, x.n.orcAte), saldo_ano: mil(x.n.saldo), fechamento_estimado: mil(x.n.fech)
          }))
        };
      } else if (d._areasLendo) out.por_area = { observacao: "A tela ainda está separando por área; peça para perguntar de novo em alguns instantes." };
      if (d.versoes && d.versoes.length) {
        const vs = d.versoes, pl = (v) => (typeof A.planosVersao === "function" ? A.planosVersao(v) : {});
        const comp = (v, w) => { const a = pl(v), b = pl(w); return Object.keys(Object.assign({}, a, b)).map((k) => ({ plano: (a[k] || b[k]).nome, antes: mil((b[k] || {}).fc || 0), agora: mil((a[k] || {}).fc || 0), revisao: mil(((a[k] || {}).fc || 0) - ((b[k] || {}).fc || 0)) })).filter((x) => Math.abs(x.revisao) >= 5).sort((x, y) => Math.abs(y.revisao) - Math.abs(x.revisao)).slice(0, 10); };
        out.forecast_versoes = {
          regra: "forecast do ano (realizado até o mês da versão + previsão depois) em cada versão, no mesmo recorte de áreas da tela; a primeira é a atual",
          versoes: vs.map((v) => ({ versao: v.rot, realizado_ate: v.kReal ? MESES[v.kReal - 1] : "nenhum", forecast_ano: mil(v.tot) })),
          atual_x_anterior: vs[1] ? { atual: vs[0].rot, anterior: vs[1].rot, revisao_total: mil(vs[0].tot - vs[1].tot), maiores_revisoes_por_plano: comp(vs[0], vs[1]) } : undefined
        };
      } else out.forecast_versoes = { observacao: "As versões anteriores do forecast são lidas ao abrir a aba Forecast; sem abrir, só há o forecast atual." };
      return out;
    },
    resumoFiltros() {
      const A = this.app();
      if (!A || !A.dados) return "A tela ainda está calculando…";
      const dep = A.dept && A.dept !== "TODOS" ? ((A.cadDep && A.cadDep.departamentos || []).find((y) => String(y.id) === String(A.dept)) || {}).nome : "Todos";
      return `${dep || "Todos"} · ${A.ano} · ${A.rotPerTela()} · ${A.modoOrc() ? "Orçado" : "Forecast " + A.rotForecast()} · ${A.visao === "consolidada" ? "Consolidada" : "Individual"}${A.comAnt ? " · com " + (Number(A.ano) - 1) : ""}`;
    },

    /* ---------------- Painel ---------------- */
    estilos() {
      if (document.getElementById("oia-css")) return;
      const s = document.createElement("style");
      s.id = "oia-css";
      s.textContent = `
.oia-btn{white-space:nowrap;border-color:#1b8253!important;color:#105436!important;font-weight:600}
.oia-btn:hover{background:#ecf7f1!important}
#oia{position:fixed;top:0;right:0;bottom:0;width:min(460px,100vw);background:#fff;box-shadow:-8px 0 30px rgba(15,23,42,.18);z-index:9000;display:flex;flex-direction:column;font-size:.86rem}
#oia .oia-h{padding:14px 16px 10px;border-bottom:1px solid #e2e8f0;display:flex;gap:10px;align-items:flex-start}
#oia .oia-h b{font-size:1rem;color:#105436}
#oia .oia-h small{display:block;color:#64748b;font-size:.74rem;margin-top:2px}
#oia .oia-ctx{padding:6px 16px;background:#f8fafc;border-bottom:1px solid #e2e8f0;color:#475569;font-size:.74rem}
#oia .oia-ctx select{font-size:.74rem;padding:2px 4px;margin-left:4px;border:1px solid #cbd5e1;border-radius:6px}
#oia .oia-c{flex:1;overflow:auto;padding:14px 16px;display:flex;flex-direction:column;gap:10px}
#oia .oia-m{max-width:92%;padding:9px 12px;border-radius:12px;line-height:1.45;white-space:normal}
#oia .oia-u{align-self:flex-end;background:#105436;color:#fff;border-bottom-right-radius:4px}
#oia .oia-a{align-self:flex-start;background:#f1f5f9;color:#0f172a;border-bottom-left-radius:4px}
#oia .oia-meta{font-size:.68rem;color:#64748b;margin-top:6px}
#oia .oia-rel{margin-top:8px;border:1px solid #cfe7da;background:#fff;border-radius:10px;padding:8px 10px}
#oia .oia-rel b{color:#105436}
#oia .oia-kp{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}
#oia .oia-kp span{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:3px 7px;font-size:.72rem}
#oia .oia-sug{display:flex;flex-wrap:wrap;gap:6px}
#oia .oia-sug button{border:1px solid #cfe7da;background:#f3faf6;color:#105436;border-radius:14px;padding:5px 10px;font-size:.76rem;cursor:pointer;text-align:left}
#oia .oia-sug button:hover{background:#e3f3ea}
#oia .oia-f{border-top:1px solid #e2e8f0;padding:10px 12px;display:flex;gap:8px;align-items:flex-end}
#oia textarea{flex:1;resize:none;min-height:42px;max-height:120px;border:1px solid #cbd5e1;border-radius:10px;padding:8px 10px;font:inherit}
#oia .oia-dots{display:inline-block;color:#64748b}
#oia .oia-dots:after{content:"…";animation:oiaP 1.2s infinite}
@keyframes oiaP{0%{opacity:.2}50%{opacity:1}100%{opacity:.2}}`;
      document.head.appendChild(s);
    },
    abrir() {
      this.estilos();
      this.lerNome();
      this.aberto = true;
      this.desenhar();
      setTimeout(() => { const t = document.getElementById("oia-txt"); if (t) t.focus(); }, 50);
    },
    fechar() { this.aberto = false; const el = document.getElementById("oia"); if (el) el.remove(); },
    desenhar() {
      if (!this.aberto) return;
      let el = document.getElementById("oia");
      if (!el) {
        el = document.createElement("div"); el.id = "oia"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", this.nome());
        document.body.appendChild(el);
        document.addEventListener("keydown", this._esc = this._esc || ((e) => { if (e.key === "Escape" && this.aberto) this.fechar(); }));
      }
      const adm = this.admin();
      const msgs = this.msgs.map((m, i) => {
        if (m.papel === "user") return `<div class="oia-m oia-u">${esc(m.texto).replace(/\n/g, "<br>")}</div>`;
        const rel = m.relatorio ? `<div class="oia-rel"><b>${esc(m.relatorio.titulo)}</b>${(m.relatorio.kpis || []).length ? `<div class="oia-kp">${m.relatorio.kpis.slice(0, 4).map((k) => `<span>${esc(k.rotulo)}: <b>${esc(k.valor)}</b></span>`).join("")}</div>` : ""}<button type="button" class="btn btn-primary" style="padding:5px 12px;font-size:.78rem" onclick="OrionAnaliseIA.pdf(${i})">⬇ Baixar PDF</button></div>` : "";
        const meta = adm && m.degrau ? `<div class="oia-meta">${esc(NOME_NIVEL[m.degrau] || m.degrau)}${m.subiu ? ` (subiu ${m.subiu} degrau${m.subiu > 1 ? "s" : ""})` : ""} · ${String(m.segundos || 0).replace(".", ",")} s · US$ ${String(m.custo_usd || 0).replace(".", ",")}</div>` : "";
        return `<div class="oia-m oia-a${m.erro ? " oia-err" : ""}" ${m.erro ? 'style="background:#fef2f2;color:#991b1b"' : ""}>${esc(m.texto).replace(/\n/g, "<br>")}${rel}${meta}</div>`;
      }).join("");
      const vazio = !this.msgs.length ? `<div class="oia-m oia-a">Olá! Eu analiso os números desta tela, com os filtros que estão escolhidos: orçado × realizado por empresa, produto, centro de custo e plano financeiro. Pergunte ou toque numa sugestão.</div>` : "";
      el.innerHTML = `<div class="oia-h"><div style="flex:1"><b>✦ ${esc(this.nome())}</b><small>Analisa o que está na tela · os números vêm do Integra</small></div><button type="button" class="btn btn-fechar" onclick="OrionAnaliseIA.fechar()">Fechar</button></div>
        <div class="oia-ctx">Analisando: <b>${esc(this.resumoFiltros())}</b>${adm ? `<div style="margin-top:4px">Modelo (teste, só administrador):<select onchange="OrionAnaliseIA.nivel=this.value">${NIVEIS.map(([v, t]) => `<option value="${v}" ${this.nivel === v ? "selected" : ""}>${t}</option>`).join("")}</select></div>` : ""}</div>
        <div class="oia-c" id="oia-c">${vazio}${msgs}${this.enviando ? `<div class="oia-m oia-a"><span class="oia-dots">Analisando os números da tela</span></div>` : ""}
          ${!this.enviando ? `<div class="oia-sug">${SUGESTOES.map((s) => `<button type="button" onclick="OrionAnaliseIA.enviar(${esc(JSON.stringify(s))})">${esc(s)}</button>`).join("")}</div>` : ""}</div>
        <div class="oia-f"><textarea id="oia-txt" placeholder="Pergunte sobre os números da tela…" ${this.enviando ? "disabled" : ""} onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();OrionAnaliseIA.enviar(this.value)}"></textarea><button type="button" class="btn btn-primary" ${this.enviando ? "disabled" : ""} onclick="OrionAnaliseIA.enviar(document.getElementById('oia-txt').value)">Enviar</button></div>`;
      const c = document.getElementById("oia-c"); if (c) c.scrollTop = c.scrollHeight;
    },
    async enviar(texto) {
      texto = String(texto || "").trim();
      if (!texto || this.enviando) return;
      const ctx = this.contexto();
      if (!ctx) { this.msgs.push({ papel: "user", texto }, { papel: "assistant", texto: "A tela ainda está calculando. Espere os números aparecerem e pergunte de novo.", erro: true }); return this.desenhar(); }
      const historico = this.msgs.filter((m) => !m.erro).map((m) => ({ papel: m.papel, texto: m.texto }));
      this.msgs.push({ papel: "user", texto });
      this.enviando = true; this.desenhar();
      let m;
      try {
        const r = await fetch("/api/pergunte", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "analise-orcamento", pergunta: texto, contexto: ctx, historico, nivel: this.nivel || undefined }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erro || "Não consegui analisar agora. Tente de novo em instantes.");
        m = { papel: "assistant", texto: j.resposta || "", relatorio: j.relatorio || null, degrau: j.degrau, subiu: j.subiu, segundos: j.segundos, custo_usd: j.custo_usd, filtros: this.resumoFiltros() };
      } catch (e) {
        m = { papel: "assistant", texto: e.message || String(e), erro: true };
      }
      this.msgs.push(m);
      this.enviando = false; this.desenhar();
    },

    /* ---------------- PDF (jsPDF + autotable, no navegador) ---------------- */
    async garantirPdf() {
      const carregar = (src) => new Promise((ok, falha) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => falha(new Error("Não carregou o gerador de PDF.")); document.head.appendChild(s); });
      if (!window.jspdf || !window.jspdf.jsPDF) await carregar("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
      const t = new window.jspdf.jsPDF();
      if (typeof t.autoTable !== "function") await carregar("https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.31/jspdf.plugin.autotable.min.js");
    },
    // as fontes padrão do PDF só têm o alfabeto latino: setas e traços viram equivalentes simples
    txt(s) {
      return String(s == null ? "" : s).replace(/▲/g, "+").replace(/▼/g, "-").replace(/[−–—]/g, "-").replace(/…/g, "...").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
        .replace(/›/g, ">").replace(/[•·]/g, "·").replace(/≤/g, "<=").replace(/≥/g, ">=").replace(/✦/g, "").replace(/[^\u0000-ÿ]/g, "");
    },
    async pdf(i) {
      const m = this.msgs[i];
      if (!m || !m.relatorio) return;
      try { await this.garantirPdf(); } catch (e) { alert(e.message); return; }
      const R = m.relatorio, T = (s) => this.txt(s);
      const doc = new window.jspdf.jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const W = 210, H = 297, M = 14, LW = W - 2 * M;
      const VERDE = [16, 84, 54], CINZA = [100, 116, 139];
      let y = 0;
      // cabeçalho
      doc.setFillColor(...VERDE); doc.rect(0, 0, W, 26, "F");
      doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(15);
      doc.text(doc.splitTextToSize(T(R.titulo || "Análise do orçamento"), LW)[0], M, 11);
      doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
      doc.text(T(`Acompanhamento por área · ${m.filtros || this.resumoFiltros()}`), M, 17.5);
      doc.text(T(`Gerado em ${new Date().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })} · valores em R$ mil`), M, 22);
      y = 33;
      const novaPagina = (alt) => { if (y + alt > H - 16) { doc.addPage(); y = 16; } };
      // indicadores
      const kp = R.kpis || [];
      if (kp.length) {
        const por = Math.min(3, kp.length), gap = 4, bw = (LW - gap * (por - 1)) / por, bh = 21;
        const COR = { ruim: [185, 28, 28], bom: [21, 128, 61], destaque: VERDE, neutro: [148, 163, 184] };
        kp.forEach((k, j) => {
          const col = j % por, lin = Math.floor(j / por);
          const x = M + col * (bw + gap), yy = y + lin * (bh + gap);
          const c = COR[k.tom] || COR.neutro;
          doc.setDrawColor(...c); doc.setLineWidth(0.5);
          if (k.tom === "destaque") { doc.setFillColor(236, 247, 241); doc.roundedRect(x, yy, bw, bh, 2, 2, "FD"); } else doc.roundedRect(x, yy, bw, bh, 2, 2, "S");
          doc.setFillColor(...c); doc.rect(x, yy + 2, 1.2, bh - 4, "F");
          doc.setTextColor(...CINZA); doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.text(doc.splitTextToSize(T(k.rotulo), bw - 6)[0], x + 4, yy + 6);
          // valor longo (ex.: "Contratos PJ: -R$ 304 mil"): diminui a fonte até caber, em vez de cortar
          doc.setTextColor(15, 23, 42); doc.setFont("helvetica", "bold");
          let fs = 13; doc.setFontSize(fs);
          while (fs > 8 && doc.getTextWidth(T(k.valor)) > bw - 6) { fs -= 0.5; doc.setFontSize(fs); }
          doc.text(doc.splitTextToSize(T(k.valor), bw - 6)[0], x + 4, yy + 13);
          if (k.sub) { doc.setTextColor(...c); doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.text(doc.splitTextToSize(T(k.sub), bw - 6)[0], x + 4, yy + 18); }
        });
        y += Math.ceil(kp.length / por) * (bh + gap) + 3;
      }
      // seções
      (R.secoes || []).forEach((s) => {
        novaPagina(20);
        doc.setTextColor(...VERDE); doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.text(T(s.titulo), M, y); y += 2;
        doc.setDrawColor(207, 231, 218); doc.setLineWidth(0.3); doc.line(M, y, W - M, y); y += 4;
        if (s.texto) {
          doc.setTextColor(51, 65, 85); doc.setFont("helvetica", "normal"); doc.setFontSize(8.8);
          const l = doc.splitTextToSize(T(s.texto), LW); novaPagina(l.length * 4.2); doc.text(l, M, y); y += l.length * 4.2 + 2;
        }
        if (s.grafico) { const alt = s.grafico.tipo === "barras_horizontais" ? Math.min(90, 8 + s.grafico.rotulos.length * 7) : 62; novaPagina(alt + 4); this.grafico(doc, s.grafico, M, y, LW, alt); y += alt + 5; }
        if ((s.colunas || []).length && (s.linhas || []).length) {
          const num = (v) => /^[+\-]?[\d.,]+%?$|^R\$|^–$|^-$/.test(String(v).trim());
          const colNum = s.colunas.map((_, ci) => s.linhas.every((l) => l[ci] == null || l[ci] === "" || num(l[ci])));
          novaPagina(16);
          doc.autoTable({
            startY: y, margin: { left: M, right: M }, head: [s.colunas.map(T)], body: s.linhas.map((l) => s.colunas.map((_, ci) => T(l[ci] == null ? "" : l[ci]))),
            theme: "grid", styles: { fontSize: 7.8, cellPadding: 1.6, lineColor: [226, 232, 240], lineWidth: 0.2, textColor: [15, 23, 42] },
            headStyles: { fillColor: VERDE, textColor: 255, fontStyle: "bold" }, alternateRowStyles: { fillColor: [248, 250, 252] },
            columnStyles: Object.fromEntries(colNum.map((n, ci) => [ci, { halign: n && ci > 0 ? "right" : "left" }])),
            didParseCell: (h) => { if (h.section === "body" && /^total/i.test(String(h.row.raw[0] || ""))) h.cell.styles.fontStyle = "bold"; }
          });
          y = doc.lastAutoTable.finalY + 6;
        }
      });
      // rodapé
      const n = doc.getNumberOfPages();
      for (let p = 1; p <= n; p++) {
        doc.setPage(p); doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(...CINZA);
        doc.text(T("Integra · Acompanhamento por área · análise feita por IA com os números da tela; confira na tela antes de decidir."), M, H - 8);
        doc.text(`${p}/${n}`, W - M, H - 8, { align: "right" });
      }
      const nomeArq = T(`Analise do orcamento - ${(m.filtros || "").split(" · ").slice(0, 3).join(" - ")}`).replace(/[\\/:*?"<>|]+/g, "-").slice(0, 90);
      doc.save(nomeArq + ".pdf");
    },
    /** Gráfico simples desenhado no PDF: barras (agrupadas), linha ou barras horizontais. */
    grafico(doc, g, x, y, w, h) {
      const T = (s) => this.txt(s);
      const PAL = [[201, 199, 191], [27, 130, 83], [141, 153, 168]];
      const fmt = (v) => Math.round(v).toLocaleString("pt-BR");
      const series = g.series || [], rot = g.rotulos || [];
      doc.setFont("helvetica", "normal");
      if (series.length > 1 || g.tipo !== "barras_horizontais") {
        let lx = x; doc.setFontSize(7);
        series.forEach((s, i) => { const c = PAL[i % PAL.length]; doc.setFillColor(...c); doc.rect(lx, y, 3, 3, "F"); doc.setTextColor(71, 85, 105); doc.text(T(s.nome), lx + 4, y + 2.6); lx += 8 + doc.getTextWidth(T(s.nome)); });
        y += 6; h -= 6;
      }
      if (g.tipo === "barras_horizontais") {
        const s = series[0] || { valores: [] }, vals = rot.map((_, i) => Number(s.valores[i]) || 0);
        const lab = 62, area = w - lab - 18, max = Math.max(1, ...vals.map(Math.abs)), neg = vals.some((v) => v < 0);
        const zero = x + lab + (neg ? area / 2 : 0), esc2 = (neg ? area / 2 : area) / max, bh = Math.min(5, (h - 2) / Math.max(1, rot.length) - 1.6);
        rot.forEach((r, i) => {
          const yy = y + i * (bh + 1.6), v = vals[i], len = Math.abs(v) * esc2;
          doc.setFontSize(7); doc.setTextColor(51, 65, 85); doc.text(doc.splitTextToSize(T(r), lab - 2)[0], x, yy + bh * 0.75);
          doc.setFillColor(...(neg ? (v > 0 ? [220, 38, 38] : [22, 163, 74]) : PAL[1]));
          doc.rect(v >= 0 ? zero : zero - len, yy, Math.max(0.3, len), bh, "F");
          doc.setFontSize(6.5); doc.setTextColor(71, 85, 105);
          doc.text((v > 0 && neg ? "+" : "") + fmt(v), v >= 0 ? zero + len + 1 : zero - len - 1, yy + bh * 0.75, { align: v >= 0 ? "left" : "right" });
        });
        if (neg) { doc.setDrawColor(148, 163, 184); doc.setLineWidth(0.2); doc.line(zero, y - 1, zero, y + rot.length * (bh + 1.6)); }
        return;
      }
      const all = [].concat(...series.map((s) => s.valores.map(Number).filter((v) => isFinite(v))));
      const max = Math.max(1, ...all), min = Math.min(0, ...all), base = h - 6, escV = base / (max - min || 1), y0 = y + max * escV;
      const gw = w / Math.max(1, rot.length);
      doc.setDrawColor(203, 213, 225); doc.setLineWidth(0.2); doc.line(x, y0, x + w, y0);
      rot.forEach((r, i) => { doc.setFontSize(6.8); doc.setTextColor(100, 116, 139); doc.text(T(r).slice(0, 12), x + gw * i + gw / 2, y + h - 1, { align: "center" }); });
      if (g.tipo === "linha") {
        series.forEach((s, si) => {
          const c = PAL[si % PAL.length]; doc.setDrawColor(...c); doc.setLineWidth(0.7);
          let ant = null;
          s.valores.forEach((v, i) => { const px = x + gw * i + gw / 2, py = y0 - Number(v || 0) * escV; if (ant) doc.line(ant[0], ant[1], px, py); doc.setFillColor(...c); doc.circle(px, py, 0.7, "F"); ant = [px, py]; });
        });
        return;
      }
      const ns = Math.max(1, series.length), bw = Math.min(9, (gw * 0.8) / ns), rotular = rot.length * ns <= 40;
      series.forEach((s, si) => {
        const c = PAL[si % PAL.length];
        s.valores.forEach((v0, i) => {
          const v = Number(v0) || 0; if (!v) return;
          const bx = x + gw * i + (gw - bw * ns) / 2 + si * bw, bhh = Math.abs(v) * escV;
          doc.setFillColor(...c); doc.rect(bx, v >= 0 ? y0 - bhh : y0, bw - 0.4, Math.max(0.3, bhh), "F");
          if (rotular) { doc.setFontSize(5.4); doc.setTextColor(71, 85, 105); doc.text(fmt(v), bx + bw / 2, v >= 0 ? y0 - bhh - 0.8 : y0 + bhh + 2.2, { align: "center" }); }
        });
      });
    }
  };
  window.OrionAnaliseIA = IA;
})();
