/* Dashboard Comercial — janela de detalhe com níveis (09/12/2026).
 * Cartão / barra do gráfico / produto → produtos → contratos (contrato, título, cliente) → Ficha do cliente.
 * Usa os mesmos contratos e filtros da tela (ComercialApp.mesesTratados) e a janela MlDetalhe (js/nucleo/ml-detalhe.js).
 * O título e o cliente dos distratos são lidos no Sienge só para os contratos da lista aberta e ficam só na memória
 * da página (não grava nada; o nome do cliente não é guardado). */
(function () {
  const C = window.ComercialApp;
  if (!C) return;
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const LIMITE_SIENGE = 250;

  Object.assign(C, {
    /* ---------- dados ---------- */
    /** Contratos de vendas e/ou distratos dos meses que passam em `pred`, opcionalmente de um produto. */
    detContratos(pred, tipo, produto, filtro) {
      const out = [];
      const ok = (c) => (!produto || this.resolveEnterprise(c).name === produto) && (!filtro || filtro(c));
      this.mesesTratados().forEach((r) => {
        if (!pred(r)) return;
        if (tipo !== 'distrato') r.vendas.forEach((c) => { if (ok(c)) out.push({ c, tipo: 'venda', r }); });
        if (tipo !== 'venda') r.distratos.forEach((c) => { if (ok(c)) out.push({ c, tipo: 'distrato', r }); });
      });
      return out;
    },
    /** Título (receivableBillId) e clientes do contrato: do próprio dado ou, se faltar, do Sienge (guardado na página). */
    detDadosContrato(c) {
      if (!c || c._mega) return { rb: null, clientes: [] };
      const cache = (this._scDet || {})[String(c.id)];
      if (cache) return cache;
      const cl = c.salesContractCustomers || c.customers;
      if (c.receivableBillId && Array.isArray(cl) && cl.length) return { rb: c.receivableBillId, clientes: cl };
      return null;
    },
    async detEnriquecer(itens) {
      if (!this._scDet) this._scDet = {};
      const falta = itens.filter((it) => !this.detDadosContrato(it.c) && it.c && it.c.id != null).map((it) => it.c.id);
      const fila = [...new Set(falta)].slice(0, LIMITE_SIENGE);
      if (!fila.length || typeof window.siengeFetchWithRetry !== 'function') return falta.length;
      const trab = async () => {
        while (fila.length) {
          const id = fila.shift();
          try {
            const sc = await window.siengeFetchWithRetry('/sales-contracts/' + id);
            this._scDet[String(id)] = { rb: (sc && sc.receivableBillId) || null, clientes: (sc && (sc.salesContractCustomers || sc.customers)) || [] };
          } catch (e) { /* fica sem título; tenta de novo na próxima abertura */ }
        }
      };
      await Promise.all([trab(), trab(), trab(), trab()]);
      return Math.max(0, falta.length - LIMITE_SIENGE);
    },
    detCliente(d) {
      const L = (d && d.clientes) || [];
      if (!L.length) return null;
      const p = L.find((x) => x && x.main) || L[0];
      return { id: p.id != null ? p.id : p.customerId, nome: p.name || p.nome || '', mais: L.length - 1 };
    },

    /* ---------- formatação ---------- */
    detData(d) { return d ? String(d).slice(0, 10).split('-').reverse().join('/') : '—'; },
    detMesTxt(r) { return MES[r.month - 1] + '/' + String(r.year).slice(2); },
    detValor(c) { return this.vgvDe ? this.vgvDe(c) : Number((c && (c.totalSellingValue || c.value)) || 0); },
    detRs(v) { return 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 0 }); },
    detProdTxt(id, nome) { return this.esc(this.prodLabel ? this.prodLabel(id, nome) : nome); },

    /* ---------- níveis ---------- */
    /** Nível "produtos": por produto no recorte; cada linha abre os contratos do produto. */
    nivelProdutos(titulo, pred, tipo) {
      return {
        titulo,
        carregar: () => {
          const itens = this.detContratos(pred, tipo);
          const P = {};
          itens.forEach(({ c, tipo: t }) => {
            const { name, enterpriseId } = this.resolveEnterprise(c);
            const p = P[name] || (P[name] = { nome: name, id: enterpriseId, v: 0, d: 0, vgv: 0, dvgv: 0 });
            if (t === 'venda') { p.v += this.contractQty(c); p.vgv += this.detValor(c); } else { p.d += this.contractQty(c); p.dvgv += this.detValor(c); }
          });
          const L = Object.values(P).sort((a, b) => (b.v + b.d) - (a.v + a.d) || a.nome.localeCompare(b.nome, 'pt-BR'));
          const T = L.reduce((s, p) => ({ v: s.v + p.v, d: s.d + p.d, vgv: s.vgv + p.vgv, dvgv: s.dvgv + p.dvgv }), { v: 0, d: 0, vgv: 0, dvgv: 0 });
          const abrir = (p) => () => MlDetalhe.descer(this.nivelContratos(this.prodLabel(p.id, p.nome), pred, tipo, p.nome));
          const n = (x) => this.fmtInt(x);
          let colunas, linha, total, resumo;
          if (tipo === 'venda') {
            colunas = [{ rot: 'Produto' }, { rot: 'Vendas', cls: 'is-right', larg: '90px' }, { rot: 'VGV vendido', cls: 'is-right', larg: '150px' }, { rot: 'Ticket médio', cls: 'is-right', larg: '140px' }];
            linha = (p) => [this.detProdTxt(p.id, p.nome), n(p.v), this.detRs(p.vgv), this.detRs(p.v ? p.vgv / p.v : 0)];
            total = ['Total', n(T.v), this.detRs(T.vgv), this.detRs(T.v ? T.vgv / T.v : 0)];
            resumo = [{ rot: 'Vendas', val: n(T.v) }, { rot: 'VGV vendido', val: this.detRs(T.vgv) }, { rot: 'Produtos', val: n(L.length) }];
          } else if (tipo === 'distrato') {
            colunas = [{ rot: 'Produto' }, { rot: 'Distratos', cls: 'is-right', larg: '90px' }, { rot: 'VGV distratado', cls: 'is-right', larg: '160px' }];
            linha = (p) => [this.detProdTxt(p.id, p.nome), n(p.d), this.detRs(p.dvgv)];
            total = ['Total', n(T.d), this.detRs(T.dvgv)];
            resumo = [{ rot: 'Distratos', val: n(T.d) }, { rot: 'VGV distratado', val: this.detRs(T.dvgv) }, { rot: 'Produtos', val: n(L.length) }];
          } else {
            colunas = [{ rot: 'Produto' }, { rot: 'Vendas', cls: 'is-right', larg: '80px' }, { rot: 'Distratos', cls: 'is-right', larg: '80px' }, { rot: 'Saldo', cls: 'is-right', larg: '80px' }, { rot: 'VGV vendido', cls: 'is-right', larg: '140px' }, { rot: 'VGV distratado', cls: 'is-right', larg: '140px' }];
            linha = (p) => [this.detProdTxt(p.id, p.nome), n(p.v), n(p.d), n(p.v - p.d), this.detRs(p.vgv), this.detRs(p.dvgv)];
            total = ['Total', n(T.v), n(T.d), n(T.v - T.d), this.detRs(T.vgv), this.detRs(T.dvgv)];
            resumo = [{ rot: 'Vendas', val: n(T.v) }, { rot: 'Distratos', val: n(T.d) }, { rot: 'Saldo', val: n(T.v - T.d) }, { rot: 'VGV vendido', val: this.detRs(T.vgv) }];
          }
          return {
            resumo, colunas, total,
            aviso: 'Clique num produto para ver os contratos.',
            linhas: L.map((p) => ({ cels: linha(p), abrir: abrir(p) })),
            vazio: 'Nenhum contrato neste recorte.'
          };
        }
      };
    },

    /** Nível "contratos": cada linha mostra contrato, título e cliente; abre a Ficha do cliente. */
    nivelContratos(titulo, pred, tipo, produto, filtro) {
      return this.nivelItens(titulo, () => this.detContratos(pred, tipo, produto, filtro), produto);
    },
    /** Lista de contratos a partir de itens prontos [{c, tipo: 'venda'|'distrato'}] (usado também pela Velocidade). */
    nivelItens(titulo, obter, produto) {
      return {
        titulo: titulo + ' · contratos',
        carregar: async () => {
          const itens = obter();
          const sobra = await this.detEnriquecer(itens);
          const temV = itens.some((i) => i.tipo === 'venda'), temD = itens.some((i) => i.tipo === 'distrato');
          const data = (it) => (it.tipo === 'venda' ? this.diaDaVenda(it.c) : this.diaDoDistrato(it.c));
          itens.sort((a, b) => data(b).localeCompare(data(a)));
          const info = (it) => (it.tipo === 'distrato' && this.infoDistrato ? this.infoDistrato(it.c) : null);
          const colunas = [
            { rot: 'Tipo', larg: '74px' },
            { rot: it0(temV, temD), larg: '86px' },
            ...(produto ? [] : [{ rot: 'Produto', larg: '18%' }]),
            { rot: 'Unidade', larg: '80px' },
            { rot: 'Contrato', larg: '128px' },
            { rot: 'Título', cls: 'is-right', larg: '72px' },
            { rot: 'Cliente' },
            { rot: 'Valor', cls: 'is-right', larg: '110px' },
            ...(temD ? [{ rot: 'Motivo', larg: '15%' }, { rot: '% pago', cls: 'is-right', larg: '58px' }, { rot: 'Restituição', cls: 'is-right', larg: '96px' }] : [{ rot: 'Plano', cls: 'is-right', larg: '62px' }])
          ];
          let semFicha = 0, vgvV = 0, vgvD = 0;
          const linhas = itens.map((it) => {
            const { c } = it;
            const { name, enterpriseId } = this.resolveEnterprise(c);
            const d = this.detDadosContrato(c);
            const cli = this.detCliente(d);
            const x = info(it);
            const valor = this.detValor(c);
            if (it.tipo === 'venda') vgvV += valor; else vgvD += valor;
            const unid = ((c.salesContractUnits || [])[0] || {}).name || '';
            const tipoTxt = it.tipo === 'venda' ? '<span class="com-det-tipo is-venda">Venda</span>' : '<span class="com-det-tipo is-dist">Distrato</span>';
            const cliTxt = c._mega ? '<span class="com-det-fraco">contrato MEGA</span>'
              : !d ? '<span class="com-det-fraco">…</span>'
              : cli ? `${this.esc(cli.nome)}${cli.mais > 0 ? ` <span class="com-det-fraco">+${cli.mais}</span>` : ''}` : '<span class="com-det-fraco">—</span>';
            const podeAbrir = !!(cli && cli.id != null && d && d.rb);
            if (!podeAbrir) semFicha++;
            const cels = [
              tipoTxt,
              this.detData(data(it)),
              ...(produto ? [] : [this.detProdTxt(enterpriseId, name)]),
              this.esc(unid),
              `<span title="${this.esc(c.number || '')}">${this.esc(String(c.number || c.id || '').replace(/^CVMOURALEI/i, 'CV…'))}</span>`,
              d && d.rb ? this.esc(d.rb) : '—',
              cliTxt,
              this.detRs(valor),
              ...(temD ? [x ? `<span title="${this.esc(x.mot.texto)}">${this.esc(x.mot.descricao)}</span>` : '', x ? this.fPc(x.pp * 100) : '', x && x.restit ? this.detRs(x.restit) : (x ? '—' : '')] : [this.parcelasTodas ? (this.parcelasTodas(c) ? this.parcelasTodas(c) + 'x' : '—') : ''])
            ];
            return { cels, abrir: podeAbrir ? () => this.abrirFichaCliente(cli.id, d.rb) : null, title: podeAbrir ? 'Abrir a ficha do cliente neste título' : '' };
          });
          const resumo = [];
          if (temV) resumo.push({ rot: 'Vendas', val: this.fmtInt(itens.filter((i) => i.tipo === 'venda').length) }, { rot: 'VGV vendido', val: this.detRs(vgvV) });
          if (temD) resumo.push({ rot: 'Distratos', val: this.fmtInt(itens.filter((i) => i.tipo === 'distrato').length) }, { rot: 'VGV distratado', val: this.detRs(vgvD) });
          const avisos = ['Clique na linha para abrir a Ficha do cliente no título do contrato.'];
          if (sobra > 0) avisos.push(`Título e cliente lidos no Sienge para os ${LIMITE_SIENGE} primeiros distratos; filtre o período para ver os demais.`);
          if (semFicha) avisos.push(`${this.fmtInt(semFicha)} contrato(s) sem título no Sienge (ex.: MEGA) não abrem a ficha.`);
          return { resumo, colunas, linhas, compacto: true, aviso: avisos.join(' '), vazio: 'Nenhum contrato neste recorte.' };
        }
      };
      function it0(v, d) { return v && d ? 'Data' : v ? 'Venda em' : 'Cancelado em'; }
    },

    /** Nível "produto por mês": meses do ano até o último mês do filtro; cada mês abre os contratos. */
    nivelProdutoMeses(nome, id) {
      return {
        titulo: this.prodLabel(id, nome),
        carregar: () => {
          const { year, maxMonth } = this.currentPeriod();
          const L = [];
          for (let m = 1; m <= maxMonth; m++) L.push({ year, month: m, v: 0, d: 0 });
          this.mesesTratados().forEach((r) => {
            if (r.year !== year || r.month > maxMonth) return;
            const x = L[r.month - 1];
            r.vendas.forEach((c) => { if (this.resolveEnterprise(c).name === nome) x.v += this.contractQty(c); });
            r.distratos.forEach((c) => { if (this.resolveEnterprise(c).name === nome) x.d += this.contractQty(c); });
          });
          const T = L.reduce((s, x) => ({ v: s.v + x.v, d: s.d + x.d }), { v: 0, d: 0 });
          const n = (x) => this.fmtInt(x);
          return {
            resumo: [{ rot: 'Vendas ' + year, val: n(T.v) }, { rot: 'Distratos ' + year, val: n(T.d) }, { rot: 'Saldo ' + year, val: n(T.v - T.d) }],
            aviso: 'Clique num mês para ver os contratos do produto.',
            colunas: [{ rot: 'Mês' }, { rot: 'Vendas', cls: 'is-right', larg: '110px' }, { rot: 'Distratos', cls: 'is-right', larg: '110px' }, { rot: 'Saldo', cls: 'is-right', larg: '110px' }],
            linhas: L.slice().reverse().map((x) => ({
              cels: [this.detMesTxt(x), n(x.v), n(x.d), n(x.v - x.d)],
              abrir: x.v || x.d ? () => MlDetalhe.descer(this.nivelContratos(this.detMesTxt(x), (r) => r.year === x.year && r.month === x.month, 'ambos', nome)) : null
            })),
            total: ['Ano até ' + MES[maxMonth - 1], n(T.v), n(T.d), n(T.v - T.d)]
          };
        }
      };
    },

    /* ---------- pontos de entrada ---------- */
    /** Cartões do Resumo: vendas, distratos ou saldo do período do filtro. */
    detKpi(tipo) {
      if (!this.state.loaded || !window.MlDetalhe) return;
      const j = this.janelas ? this.janelas() : null;
      const { year, months } = this.currentPeriod();
      const sel = new Set(months);
      const pred = j ? j.per : (r) => r.year === year && sel.has(r.month);
      const rot = (this.periodoTexto ? this.periodoTexto() : this.periodLabel(months)) + '/' + year;
      const nome = tipo === 'venda' ? 'Vendas' : tipo === 'distrato' ? 'Distratos' : 'Vendas e distratos';
      MlDetalhe.abrir(this.nivelProdutos(nome + ' · ' + rot, pred, tipo === 'venda' || tipo === 'distrato' ? tipo : 'ambos'));
    },
    /** Barra do gráfico Vendas × Distratos (um mês). */
    detMes(year, month, tipo) {
      if (!window.MlDetalhe) return;
      const pred = (r) => r.year === year && r.month === month;
      const prod = this.state.aba === 'resumo' ? (this.state.selectedProduct || '') : '';
      const rot = MES[month - 1] + '/' + year;
      if (tipo === 'venda' || tipo === 'distrato') {
        MlDetalhe.abrir(this.nivelProdutos((tipo === 'venda' ? 'Vendas' : 'Distratos') + ' · ' + rot, pred, tipo));
      } else if (prod) {
        const id = (this.detContratos(pred, 'ambos', prod)[0] || {}).c;
        MlDetalhe.abrir(this.nivelContratos(this.prodLabel(id ? this.resolveEnterprise(id).enterpriseId : '', prod) + ' · ' + rot, pred, 'ambos', prod));
      } else {
        MlDetalhe.abrir(this.nivelProdutos('Vendas e distratos · ' + rot, pred, 'ambos'));
      }
    },
    /** Lupa da linha de produto. */
    detProduto(nome, id) {
      if (!window.MlDetalhe) return;
      MlDetalhe.abrir(this.nivelProdutoMeses(nome, id));
    },
    /** "Ver todos" da tabela por produto: todos os produtos, período e acumulado. */
    detTodosProdutos() {
      if (!window.MlDetalhe) return;
      const agg = this.aggregate();
      const L = Object.keys(agg.produtos).map((nome) => Object.assign({ nome }, agg.produtos[nome]))
        .sort((a, b) => (b.vendasYtd - b.distratosYtd) - (a.vendasYtd - a.distratosYtd) || a.nome.localeCompare(b.nome, 'pt-BR'));
      const n = (x) => this.fmtInt(x);
      const T = L.reduce((s, p) => ({ v: s.v + p.vendas, d: s.d + p.distratos, vy: s.vy + p.vendasYtd, dy: s.dy + p.distratosYtd }), { v: 0, d: 0, vy: 0, dy: 0 });
      const per = this.periodoTexto ? this.periodoTexto() : this.periodLabel(agg.months);
      const acum = 'acum. ' + this.ytdLabel(agg.maxMonth);
      MlDetalhe.abrir({
        titulo: 'Produtos · ' + per + '/' + agg.year,
        conteudo: {
          aviso: 'Clique num produto para ver os meses e os contratos.',
          colunas: [{ rot: 'Produto' }, { rot: 'Vendas ' + per, cls: 'is-right', larg: '100px' }, { rot: 'Distratos ' + per, cls: 'is-right', larg: '100px' }, { rot: 'Saldo ' + per, cls: 'is-right', larg: '100px' },
            { rot: 'Vendas ' + acum, cls: 'is-right', larg: '120px' }, { rot: 'Distratos ' + acum, cls: 'is-right', larg: '120px' }, { rot: 'Saldo ' + acum, cls: 'is-right', larg: '120px' }],
          linhas: L.map((p) => ({ cels: [this.detProdTxt(p.id, p.nome), n(p.vendas), n(p.distratos), n(p.vendas - p.distratos), n(p.vendasYtd), n(p.distratosYtd), n(p.vendasYtd - p.distratosYtd)], abrir: () => MlDetalhe.descer(this.nivelProdutoMeses(p.nome, p.id)) })),
          total: ['Total', n(T.v), n(T.d), n(T.v - T.d), n(T.vy), n(T.dy), n(T.vy - T.dy)]
        }
      });
    },

    /* ---------- peças de tela das abas ---------- */
    /** Torna um cartão (kpiCard) clicável: abre o detalhe do período. */
    kpiClic(html, tipo, rot) {
      const t = this.esc(tipo);
      return html.replace('<article class="com-kpi ', `<article tabindex="0" role="button" title="Ver o detalhe: ${this.esc(rot || 'produtos e contratos')}" onclick="ComercialApp.detKpi('${t}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();ComercialApp.detKpi('${t}');}" class="com-kpi is-clicavel `);
    },
    /** Botões de escolha (um ligado por vez). chamada = nome do método do ComercialApp que recebe a chave. */
    segHtml(chamada, opcoes, atual) {
      return `<div class="com-seg">${opcoes.map(([k, rot]) => `<button type="button" class="${k === atual ? 'is-on' : ''}" onclick="ComercialApp.${chamada}('${this.esc(k)}')">${this.esc(rot)}</button>`).join('')}</div>`;
    },
    /** Barras horizontais em que cada barra abre o detalhe: itens = [nome, n, cor, chave]. */
    barrasDet(itens, total, chamada) {
      return itens.map(([nome, n, cor, chave]) => {
        const p = total ? (n / total) * 100 : 0;
        const clic = n > 0 && chave != null;
        return `<div class="com-vel-bar com-dis-bar${clic ? ' is-clicavel' : ''}"${clic ? ` role="button" tabindex="0" title="Ver os contratos" onclick="ComercialApp.${chamada}(${this.esc(JSON.stringify(String(chave)))})" onkeydown="if(event.key==='Enter'){ComercialApp.${chamada}(${this.esc(JSON.stringify(String(chave)))});}"` : ''}><span title="${this.esc(nome)}">${this.esc(nome)}</span><i><b style="width:${p.toFixed(1)}%;background:${cor}"></b></i><em>${this.fmtInt(n)} · ${this.fPc(total ? p : null)}</em></div>`;
      }).join('') || '<p>Nada no período.</p>';
    },
    /** Rodapé de cartão com links que abrem o detalhe: [[rótulo, 'metodo()'], ...]. */
    rodapeDet(links, dica) {
      return `<div class="com-card-pe">${dica ? `<span>${dica}</span>` : '<span></span>'}<div>${links.map(([rot, cham]) => `<button type="button" class="com-link" onclick="ComercialApp.${cham}">${this.esc(rot)} →</button>`).join('')}</div></div>`;
    },

    /** Abre a Ficha do cliente (a mesma da Cobrança) no título do contrato; "Voltar" traz de volta ao detalhe. */
    async abrirFichaCliente(customerId, titulo) {
      const abrir = window.viewCustomerCard;
      if (typeof abrir !== 'function' || customerId == null) return;
      if (typeof window.currentUserCanViewCustomer === 'function' && !window.currentUserCanViewCustomer(customerId)) {
        alert('Você só pode visualizar clientes atribuídos à sua carteira.');
        return;
      }
      if (window.MlDetalhe) MlDetalhe.esconder();
      await abrir(customerId, String(titulo), String(titulo));
      const btnBack = document.getElementById('btn-back-to-list');
      const textBack = document.getElementById('text-back-to-list');
      if (textBack) textBack.innerText = 'Voltar para o Dashboard Comercial';
      if (!btnBack) return;
      btnBack.onclick = function () {
        if (textBack) textBack.innerText = 'Voltar para Lista';
        btnBack.onclick = function () { if (typeof goBackToDashboard === 'function') goBackToDashboard(); };
        const v = document.getElementById('view-customer-details');
        if (v) v.style.display = 'none';
        if (typeof switchTab === 'function') switchTab('dashboard-comercial', 'Dashboard Comercial');
        if (window.MlDetalhe && MlDetalhe.pilha.length) MlDetalhe.mostrar();
      };
    }
  });
})();
