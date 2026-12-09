/* Dashboard Comercial — janela de detalhe com níveis (09/12/2026).
 * Cartão / barra do gráfico / produto → produtos → contratos (contrato, título, cliente) → título no Sienge
 * (venda: título a receber; distrato: título a pagar da devolução). 09/12/2026: deixou de abrir a Ficha do cliente.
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

    /** Nível "contratos": cada linha mostra contrato, título e cliente; abre o título (a receber na venda, a pagar da devolução no distrato). */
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
            { rot: 'Título', cls: 'is-right', larg: temD ? '120px' : '72px' },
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
            const pb = it.tipo === 'distrato' ? c.cancellationPayableBillId : null;
            const titNum = it.tipo === 'distrato' ? pb : (d && d.rb);
            const podeAbrir = it.tipo === 'distrato' ? !!(pb || (d && d.rb)) : !!(d && d.rb && cli && cli.id != null);
            if (!podeAbrir) semFicha++;
            const contratoTxt = String(c.number || c.id || '');
            const cels = [
              tipoTxt,
              this.detData(data(it)),
              ...(produto ? [] : [this.detProdTxt(enterpriseId, name)]),
              this.esc(unid),
              `<span title="${this.esc(c.number || '')}">${this.esc(String(c.number || c.id || '').replace(/^CVMOURALEI/i, 'CV…'))}</span>`,
              it.tipo === 'distrato' ? (d && d.rb ? this.esc(d.rb) : '—') + (pb ? ` <span class="com-det-fraco">· RD ${this.esc(pb)}</span>` : '') : (titNum ? this.esc(titNum) : '<span class="com-det-fraco">—</span>'),
              cliTxt,
              this.detRs(valor),
              ...(temD ? [x ? `<span title="${this.esc(x.mot.texto)}">${this.esc(x.mot.descricao)}</span>` : '', x ? this.fPc(x.pp * 100) : '', x && x.restit ? this.detRs(x.restit) : (x ? '—' : '')] : [this.parcelasTodas ? (this.parcelasTodas(c) ? this.parcelasTodas(c) + 'x' : '—') : ''])
            ];
            const abrir = !podeAbrir ? null : it.tipo === 'distrato'
              ? () => MlDetalhe.descer(this.nivelDistrato(c, d, cli, x))
              : () => MlDetalhe.descer(this.nivelTituloReceber(d.rb, cli.id, contratoTxt, { cliNome: cli.nome, cancel: c.cancellationDate, cc: enterpriseId }));
            return { cels, abrir, title: podeAbrir ? (it.tipo === 'distrato' ? 'Abrir o distrato: título a receber e título da devolução' : 'Abrir o título a receber da venda') : '' };
          });
          const resumo = [];
          if (temV) resumo.push({ rot: 'Vendas', val: this.fmtInt(itens.filter((i) => i.tipo === 'venda').length) }, { rot: 'VGV vendido', val: this.detRs(vgvV) });
          if (temD) resumo.push({ rot: 'Distratos', val: this.fmtInt(itens.filter((i) => i.tipo === 'distrato').length) }, { rot: 'VGV distratado', val: this.detRs(vgvD) });
          const avisos = [temV && temD ? 'Clique na linha para abrir o título: na venda, o título a receber; no distrato, o título a receber e o da devolução.'
            : temD ? 'Clique na linha para abrir o distrato: o título a receber do contrato e o título a pagar da devolução.' : 'Clique na linha para abrir o título a receber da venda.'];
          if (sobra > 0) avisos.push(`Título e cliente lidos no Sienge para os ${LIMITE_SIENGE} primeiros distratos; filtre o período para ver os demais.`);
          if (semFicha) avisos.push(`${this.fmtInt(semFicha)} contrato(s) sem título no Sienge (ex.: MEGA) não abrem.`);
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

    /* ---------- título (09/12/2026) ---------- */
    detHoje() { const h = new Date(); return h.getFullYear() + '-' + String(h.getMonth() + 1).padStart(2, '0') + '-' + String(h.getDate()).padStart(2, '0'); },
    detRs2(v) { return v == null || !Number.isFinite(Number(v)) ? '—' : 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); },
    detSelo(sit) {
      const rot = { paga: 'Paga', aberto: 'A vencer', vencida: 'Vencida', parcial: 'Parcialmente paga' }[sit] || sit;
      return `<span class="com-tit-selo is-${sit}">${rot}</span>`;
    },
    /* ---- blocos do título (09/12/2026, pedido do Marcelo: tela própria com o cadastro do Sienge e as parcelas) ---- */
    detCcNome(id) {
      if (!this._ccNomes) { try { const l = JSON.parse(localStorage.getItem('crm_cost_centers_data') || '[]'); this._ccNomes = {}; (Array.isArray(l) ? l : []).forEach((c) => { if (c && c.id != null) this._ccNomes[String(c.id)] = c.name || ''; }); } catch (e) { this._ccNomes = {}; } }
      const n = this._ccNomes[String(id)];
      return this.esc(String(id) + (n ? ' - ' + n : ''));
    },
    async detEmpresaNome(id) {
      if (id == null || id === '') return '';
      if (!this._empNomes) this._empNomes = {};
      const k = String(id);
      if (!this._empNomes[k]) this._empNomes[k] = window.siengeFetchWithRetry('/companies/' + encodeURIComponent(k), 1).then((r) => (r && (r.name || r.tradeName)) || '', () => '');
      const nome = await this._empNomes[k];
      return k + (nome ? ' - ' + nome : '');
    },
    detCampos(pares) {
      return `<div class="com-tit-grade">${pares.filter(Boolean).map(([rot, val, largo]) => `<div class="com-tit-campo${largo ? ' is-largo' : ''}"><span>${rot}</span><b>${val == null || val === '' ? '—' : val}</b></div>`).join('')}</div>`;
    },
    detMiniTabela(cab, linhas, larg) {
      return `<div class="cc-scroll com-tit-mini"><table class="cc-table"><colgroup>${(larg || []).map((w) => (w ? `<col style="width:${w}">` : '<col>')).join('')}</colgroup>
        <thead><tr>${cab.map(([t, cls]) => `<th class="${cls || ''}">${t}</th>`).join('')}</tr></thead>
        <tbody>${linhas.map((l) => `<tr>${l.map(([v, cls]) => `<td class="${cls || ''}">${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    },
    /** O Sienge não envia pela API a apropriação do título a receber: usa o % do cadastro de centros de custo do Integra
     *  (empresa no centro do empreendimento; o resto no centro da parceria, que é o código seguinte). */
    apropriacaoReceber(cc, valor) {
      let o = {};
      try { o = JSON.parse(localStorage.getItem('crm_centros_custo_custom') || '{}') || {}; } catch (e) { o = {}; }
      const x = o[String(cc)];
      const pml = x ? Number(x.perc_ml) : NaN;
      if (!(pml > 0 && pml < 100)) return [{ cc: String(cc), pct: 100, v: valor }];
      const par = String(Number(cc) + 1);
      return [{ cc: String(cc), pct: pml, v: (valor * pml) / 100 }, { cc: par, pct: 100 - pml, v: (valor * (100 - pml)) / 100 }];
    },
    detPct(v) { return Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%'; },
    detPlano(cod) { const s = String(cod || ''); return /^\d{5}$/.test(s) ? s[0] + '.' + s.slice(1, 3) + '.' + s.slice(3) : this.esc(s || '—'); },
    detBaixaDistrato(r) {
      if (typeof window.isWriteOffReceipt === 'function') { try { return !!window.isWriteOffReceipt(r); } catch (e) { /* segue */ } }
      return /distrat|cancel/i.test(String((r && (r.receiptType || r.type)) || ''));
    },
    /** Título a receber: cadastro (/receivable-bills) + parcelas do extrato do cliente (mesma fonte da Ficha do cliente). */
    async detLerReceber(rb, customerId) {
      const get = window.siengeFetchWithRetry, svc = window.SiengeApiService;
      const [bill, ext] = await Promise.all([
        get('/accounts-receivable/receivable-bills/' + encodeURIComponent(rb), 1).catch(() => null),
        customerId != null && svc && typeof svc.getCustomerFinancialStatements === 'function' ? svc.getCustomerFinancialStatements(customerId).catch(() => null) : Promise.resolve(null)
      ]);
      const titulos = ((ext && ext.results) || []).flatMap((x) => x.billsReceivable || []);
      const t = titulos.find((x) => String(x.billReceivableId || x.receivableBillId) === String(rb));
      const parc = ((t && t.installments) || []).slice();
      parc.sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')) || (Number(a.installmentId) || 0) - (Number(b.installmentId) || 0));
      const hoje = this.detHoje();
      const R = { bill, achou: !!t, parc, valor: 0, recebido: 0, saldo: 0, nPaga: 0, nAberto: 0, nVenc: 0, saldoVenc: 0, linhas: [] };
      parc.forEach((p) => {
        const orig = Number(p.originalValue) || 0;
        const sal = Number(p.currentBalance != null ? p.currentBalance : p.balanceDue) || 0;
        const recs = (p.receipts || []).filter((r) => !this.detBaixaDistrato(r));
        const rec = recs.reduce((s, r) => s + (Number(r.netReceiptValue != null ? r.netReceiptValue : r.receiptValue) || 0), 0);
        const ult = recs.map((r) => r.receiptDate).filter(Boolean).sort().pop();
        const tipos = [...new Set((p.receipts || []).map((r) => r.receiptType).filter(Boolean))].join(', ');
        const sit = sal <= 0.01 ? 'paga' : (String(p.dueDate || '') < hoje ? 'vencida' : 'aberto');
        R.valor += orig; R.recebido += rec; R.saldo += sal > 0.01 ? sal : 0;
        if (sit === 'paga') R.nPaga++; else if (sit === 'vencida') { R.nVenc++; R.saldoVenc += sal; } else R.nAberto++;
        R.linhas.push({
          alerta: sit === 'vencida',
          title: tipos ? 'Baixas: ' + tipos : '',
          cels: [this.esc(p.installmentNumber || p.installmentId || '—'), this.esc(p.conditionType || ''), this.detData(p.dueDate), this.detRs2(orig), rec ? this.detRs2(rec) : '—', ult ? this.detData(ult) : '—', this.detRs2(sal > 0.01 ? sal : 0), this.detSelo(sit)]
        });
      });
      R.empresa = bill ? await this.detEmpresaNome(bill.companyId) : '';
      return R;
    },
    detColsReceber() {
      return [{ rot: 'Parcela', cls: 'is-center', larg: '64px' }, { rot: 'Tipo', cls: 'is-center', larg: '56px' }, { rot: 'Vencimento', cls: 'is-center', larg: '96px' }, { rot: 'Valor', cls: 'is-right' }, { rot: 'Recebido', cls: 'is-right' }, { rot: 'Recebido em', cls: 'is-center', larg: '100px' }, { rot: 'Saldo', cls: 'is-right' }, { rot: 'Situação', larg: '120px' }];
    },
    /** Bloco "Título a receber": cadastro como no Sienge e apropriação de receitas por centro de custo. */
    detBlocoReceber(rb, R, info) {
      const b = R.bill || {};
      const valor = Number(b.receivableBillValue) || R.valor;
      const cc = b.enterpriseCode || info.cc;
      const aprop = cc ? this.apropriacaoReceber(cc, valor) : [];
      const aviso = info.cancel ? `<div class="com-tit-aviso">Título distratado em ${this.detData(info.cancel)} (contrato cancelado no Sienge).</div>` : '';
      const campos = this.detCampos([
        ['Título', this.esc(rb)],
        ['Empresa', this.esc(R.empresa || b.companyId || '')],
        ['Cliente', this.esc(info.cliNome || '') + (b.customerId ? ` <small>(${this.esc(b.customerId)})</small>` : '')],
        ['Documento', this.esc(b.documentId === 'CT' ? 'CT - Contrato' : (b.documentId || ''))],
        ['Número do documento', this.esc(b.documentNumber || info.contrato || '')],
        ['Data de emissão', this.detData(b.issueDate)],
        ['Empreendimento e unidade', this.esc([b.enterpriseCode ? b.enterpriseCode + ' - ' + (b.enterpriseName || '') : '', b.unityName].filter(Boolean).join(' · '))],
        ['Valor total', this.detRs2(valor)],
        ['Parcelas', this.fmtInt(R.parc.length || 0)],
        b.note ? ['Observação', this.esc(b.note), true] : null
      ]);
      const ap = aprop.length ? `<h5>Apropriação de receitas por centro de custo</h5>${this.detMiniTabela([['Centro de custo'], ['Plano financeiro'], ['Valor', 'is-right'], ['Percentual', 'is-right']],
        aprop.map((a) => [[this.detCcNome(a.cc)], ['1.01.01 - Receita de venda de lotes'], [this.detRs2(a.v), 'is-right'], [this.detPct(a.pct), 'is-right']]), ['', '230px', '130px', '90px'])}
        <p class="com-tit-nota">O Sienge não envia a apropriação do título a receber pela API: os percentuais vêm do cadastro de centros de custo do Integra.</p>` : '';
      return `<section class="com-tit-bloco"><h4>Título a receber ${this.esc(rb)} <small>cadastro</small></h4>${aviso}${campos}${ap}</section>`;
    },
    /** Título a receber da venda: cadastro + apropriação em cima e as parcelas na tabela. */
    nivelTituloReceber(rb, customerId, contrato, info) {
      info = Object.assign({ contrato }, info || {});
      return {
        titulo: 'Título a receber ' + rb,
        carregar: async () => {
          if (typeof window.currentUserCanViewCustomer === 'function' && !window.currentUserCanViewCustomer(customerId)) {
            return { aviso: 'Você só pode ver títulos de clientes da sua carteira.', vazio: '' };
          }
          if (typeof window.siengeFetchWithRetry !== 'function') return { aviso: 'Conexão com o Sienge não carregada.', vazio: '' };
          const R = await this.detLerReceber(rb, customerId);
          return {
            resumo: [
              { rot: 'Valor do título', val: this.detRs((R.bill && Number(R.bill.receivableBillValue)) || R.valor) },
              { rot: 'Recebido', val: this.detRs(R.recebido) },
              { rot: 'Saldo', val: this.detRs(R.saldo) },
              { rot: 'Parcelas', val: `${this.fmtInt(R.nPaga)} pagas · ${this.fmtInt(R.nAberto)} a vencer · ${this.fmtInt(R.nVenc)} vencidas` }
            ],
            html: this.detBlocoReceber(rb, R, info) + `<h4 class="com-tit-h">Parcelas <small>extrato do cliente no Sienge${R.nVenc ? ' · vencido em aberto ' + this.detRs(R.saldoVenc) : ''}</small></h4>`,
            colunas: this.detColsReceber(),
            linhas: R.linhas,
            total: R.parc.length ? ['Total', '', '', this.detRs2(R.valor), this.detRs2(R.recebido), '', this.detRs2(R.saldo), ''] : null,
            compacto: true,
            vazio: R.achou ? 'Título sem parcelas.' : 'O Sienge não trouxe as parcelas deste título no extrato do cliente.'
          };
        }
      };
    },
    /** Distrato: título a receber do contrato (cadastro) + título a pagar da devolução (cadastro, apropriação e parcelas). */
    nivelDistrato(c, d, cli, x) {
      const contrato = String(c.number || c.id || '');
      const rb = d && d.rb, pb = c.cancellationPayableBillId;
      return {
        titulo: 'Distrato do contrato ' + contrato.replace(/^CVMOURALEI/i, 'CV…'),
        carregar: async () => {
          const get = window.siengeFetchWithRetry;
          if (typeof get !== 'function') return { aviso: 'Conexão com o Sienge não carregada.', vazio: '' };
          const podeCli = !(cli && typeof window.currentUserCanViewCustomer === 'function' && !window.currentUserCanViewCustomer(cli.id));
          const encP = pb ? encodeURIComponent(pb) : '';
          const [R, bill, inst, aprop] = await Promise.all([
            rb ? this.detLerReceber(rb, podeCli && cli ? cli.id : null) : Promise.resolve(null),
            pb ? get('/bills/' + encP, 1).catch(() => null) : Promise.resolve(null),
            pb ? get('/bills/' + encP + '/installments?limit=200', 1).catch(() => null) : Promise.resolve(null),
            pb ? get('/bills/' + encP + '/budget-categories', 1).catch(() => null) : Promise.resolve(null)
          ]);
          const blocoR = R ? this.detBlocoReceber(rb, R, { cliNome: cli && cli.nome, cancel: c.cancellationDate, contrato, cc: this.resolveEnterprise(c).enterpriseId }) : '';
          const restit = x && x.restit ? x.restit : 0;
          const cardsBase = [{ rot: 'Valor do contrato', val: this.detRs(this.detValor(c)) }, { rot: 'Recebido do cliente', val: R && R.achou ? this.detRs(R.recebido) : '—' }];
          if (!pb || !bill) {
            const semRD = `<section class="com-tit-bloco is-vazio"><h4>Título a pagar da devolução</h4><p>${pb ? `O Sienge não trouxe o título ${this.esc(pb)}.` : `Sem título de devolução: a restituição deste distrato é ${this.detRs(restit)}${x ? ` (${this.fPc(x.pp * 100)} pago do contrato).` : '.'}`}</p></section>`;
            return {
              resumo: cardsBase.concat([{ rot: 'Restituição', val: this.detRs(restit) }, { rot: 'Distratado em', val: this.detData(c.cancellationDate) }]),
              html: blocoR + semRD + (R ? '<h4 class="com-tit-h">Parcelas do título a receber <small>extrato do cliente no Sienge</small></h4>' : ''),
              colunas: R ? this.detColsReceber() : [],
              linhas: R ? R.linhas : [],
              total: R && R.parc.length ? ['Total', '', '', this.detRs2(R.valor), this.detRs2(R.recebido), '', this.detRs2(R.saldo), ''] : null,
              compacto: true,
              vazio: rb ? 'O Sienge não trouxe as parcelas deste título no extrato do cliente.' : 'Contrato sem título no Sienge.'
            };
          }
          const parc = ((inst && inst.results) || (Array.isArray(inst) ? inst : [])).slice();
          parc.sort((a, b) => (Number(a.installmentNumber) || 0) - (Number(b.installmentNumber) || 0));
          const hoje = this.detHoje();
          const semAcento = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
          let valor = 0, pago = 0, saldo = 0, nPaga = 0, nVenc = 0;
          const linhas = parc.map((p) => {
            const v = Number(p.amount) || 0;
            const s = semAcento(p.situation);
            const sit = /parcial/.test(s) ? 'parcial' : (!/nao pag|aberto/.test(s) && /pag/.test(s) ? 'paga' : (String(p.dueDate || '') < hoje ? 'vencida' : 'aberto'));
            valor += v;
            if (sit === 'paga') { pago += v; nPaga++; } else { saldo += v; if (sit === 'vencida') nVenc++; }
            return { alerta: sit === 'vencida', title: p.situation ? 'Sienge: ' + p.situation : '',
              cels: [this.esc(p.installmentNumber || '—'), this.detData(p.baseDate), this.detData(p.dueDate), this.detRs2(v), this.esc(p.paymentType || '—'), this.detSelo(sit)] };
          });
          const total = Number(bill.totalInvoiceAmount) || valor;
          const [empresa, credor] = await Promise.all([
            this.detEmpresaNome(bill.debtorId),
            bill.creditorId != null ? get('/creditors/' + encodeURIComponent(bill.creditorId), 1).then((r) => (r && (r.name || r.tradeName)) || '', () => '') : Promise.resolve('')
          ]);
          const tipoDoc = String(bill.documentIdentificationId || '').trim();
          const campos = this.detCampos([
            ['Título', this.esc(pb)],
            ['Documento', this.esc(tipoDoc === 'RD' ? 'RD - Restituição distrato' : tipoDoc)],
            ['Número do documento', this.esc(bill.documentNumber || '')],
            ['Empresa', this.esc(empresa)],
            ['Credor', this.esc(credor || '') + (bill.creditorId != null ? ` <small>(${this.esc(bill.creditorId)})</small>` : '')],
            ['Data de emissão', this.detData(bill.issueDate)],
            ['Valor total', this.detRs2(total)],
            ['Desconto', this.detRs2(Number(bill.discount) || 0)],
            ['Parcelas', this.fmtInt(bill.installmentsNumber || parc.length)],
            bill.notes ? ['Observação', this.esc(bill.notes), true] : null
          ]);
          const ap = ((aprop && aprop.results) || []);
          const apHtml = ap.length ? `<h5>Apropriação de despesas por centro de custo</h5>${this.detMiniTabela([['Centro de custo'], ['Plano financeiro'], ['Valor', 'is-right'], ['Percentual', 'is-right']],
            ap.map((a) => [[this.detCcNome(a.costCenterId)], [this.detPlano(a.paymentCategoriesId)], [this.detRs2((total * (Number(a.percentage) || 0)) / 100), 'is-right'], [this.detPct(a.percentage), 'is-right']]), ['', '160px', '130px', '90px'])}` : '';
          const li = document.querySelector('li[data-tab="consultar-titulo"]');
          const link = li && li.style.display !== 'none' ? `<p class="com-tit-nota"><button type="button" class="com-link" onclick="ComercialApp.abrirConsultarTitulo('${String(pb).replace(/\D/g, '')}')">Abrir em Contas a Pagar › Consultar título →</button></p>` : '';
          const blocoP = `<section class="com-tit-bloco"><h4>Título a pagar ${this.esc(pb)} <small>restituição do distrato</small></h4>${campos}${apHtml}${link}</section>`;
          return {
            resumo: cardsBase.concat([{ rot: 'Restituição', val: this.detRs(total) }, { rot: 'Devolução paga', val: this.detRs(pago) }, { rot: 'A pagar', val: this.detRs(saldo) + (nVenc ? ` <small class="mf-neg">${this.fmtInt(nVenc)} vencida(s)</small>` : '') }]),
            html: blocoR + blocoP + '<h4 class="com-tit-h">Parcelas da devolução</h4>',
            colunas: [{ rot: 'Parcela', cls: 'is-center', larg: '70px' }, { rot: 'Data base', cls: 'is-center', larg: '100px' }, { rot: 'Vencimento', cls: 'is-center', larg: '100px' }, { rot: 'Valor', cls: 'is-right' }, { rot: 'Forma de pagamento', larg: '160px' }, { rot: 'Situação', larg: '140px' }],
            linhas,
            total: parc.length ? ['Total', '', '', this.detRs2(valor), '', ''] : null,
            compacto: true,
            vazio: 'Título sem parcelas.'
          };
        }
      };
    },
    /** Título a pagar da devolução do distrato: o mesmo da tela Contas a Pagar › Consultar título. */
    nivelTituloPagar(pb, contrato, restit) {
      return {
        titulo: 'Título a pagar ' + pb + ' (devolução)',
        carregar: async () => {
          const get = window.siengeFetchWithRetry;
          if (typeof get !== 'function') return { aviso: 'Conexão com o Sienge não carregada.', vazio: '' };
          const enc = encodeURIComponent(pb);
          const [bill, inst] = await Promise.all([
            get('/bills/' + enc, 1).catch(() => null),
            get('/bills/' + enc + '/installments?limit=200', 1).catch(() => null)
          ]);
          if (!bill) return { aviso: `O Sienge não trouxe o título ${this.esc(pb)}.`, vazio: '' };
          const parc = ((inst && inst.results) || (Array.isArray(inst) ? inst : [])).slice();
          parc.sort((a, b) => (Number(a.installmentNumber) || 0) - (Number(b.installmentNumber) || 0));
          const hoje = this.detHoje();
          const semAcento = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
          let valor = 0, pago = 0, saldo = 0, nPaga = 0, nAberto = 0, nVenc = 0, nParcial = 0;
          const linhas = parc.map((p) => {
            const v = Number(p.amount) || 0;
            const s = semAcento(p.situation);
            const sit = /parcial/.test(s) ? 'parcial' : (!/nao pag|aberto/.test(s) && /pag/.test(s) ? 'paga' : (String(p.dueDate || '') < hoje ? 'vencida' : 'aberto'));
            valor += v;
            if (sit === 'paga') { pago += v; nPaga++; } else { saldo += v; if (sit === 'vencida') nVenc++; else if (sit === 'parcial') nParcial++; else nAberto++; }
            return {
              alerta: sit === 'vencida',
              title: p.situation ? 'Sienge: ' + p.situation : '',
              cels: [this.esc(p.installmentNumber || '—'), this.detData(p.dueDate), this.detRs2(v), this.esc(p.paymentType || '—'), this.detSelo(sit)]
            };
          });
          const total = Number(bill.totalInvoiceAmount) || valor;
          const li = document.querySelector('li[data-tab="consultar-titulo"]');
          const podeConsultar = !!(li && li.style.display !== 'none');
          const link = podeConsultar ? ` <button type="button" class="com-link" onclick="ComercialApp.abrirConsultarTitulo('${String(pb).replace(/\D/g, '')}')">Abrir em Contas a Pagar › Consultar título →</button>` : '';
          const difer = restit && Math.abs(restit - total) > 1 ? ` A restituição no distrato é ${this.detRs(restit)}.` : '';
          return {
            resumo: [
              { rot: 'Valor do título', val: this.detRs(total) },
              { rot: 'Pago', val: this.detRs(pago) },
              { rot: 'A pagar', val: this.detRs(saldo) },
              { rot: 'Parcelas', val: `${this.fmtInt(nPaga)} pagas · ${this.fmtInt(nAberto + nParcial)} a vencer · ${this.fmtInt(nVenc)} vencidas` }
            ],
            aviso: `Contrato ${this.esc(contrato)} · título emitido em ${this.detData(bill.issueDate)}.${nParcial ? ' Parcela parcialmente paga conta inteira em "A pagar".' : ''}${difer}${link}`,
            colunas: [{ rot: 'Parcela', cls: 'is-center', larg: '70px' }, { rot: 'Vencimento', cls: 'is-center', larg: '110px' }, { rot: 'Valor', cls: 'is-right' }, { rot: 'Forma de pagamento', larg: '170px' }, { rot: 'Situação', larg: '150px' }],
            linhas,
            total: parc.length ? ['Total', '', this.detRs2(valor), '', ''] : null,
            compacto: true,
            vazio: 'Título sem parcelas.'
          };
        }
      };
    },
    /** Abre o título em Contas a Pagar › Consultar título (o botão só aparece para quem tem a permissão). */
    abrirConsultarTitulo(id) {
      const ir = () => {
        if (window.MlDetalhe) MlDetalhe.esconder();
        if (typeof switchTab === 'function') switchTab('consultar-titulo', 'Consultar título');
        if (window.ConsultarTituloApp) window.ConsultarTituloApp.buscar(id);
      };
      if (!window.ConsultarTituloApp && typeof window.crmCarregarGrupoSobDemanda === 'function') {
        window.crmCarregarGrupoSobDemanda('consultar-titulo').then(ir, () => alert('Não foi possível abrir o Consultar título agora.'));
      } else ir();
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
