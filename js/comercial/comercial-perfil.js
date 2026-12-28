/* Comercial › Dashboard Comercial › aba "Perfil do distrato" (08/12/2026).
 * Mesmo racional da aba "Perfil da venda" do Marketing › Budget, olhando os distratos, com os filtros do Dashboard:
 *  - sexo e idade do comprador principal (cadastro do cliente: cópia do Integra e, se faltar, o Sienge), idade na data
 *    do distrato (e, nas vendas, na data da venda);
 *  - taxa de distrato por perfil = distratos do grupo ÷ vendas do grupo no período;
 *  - restituição: nº de parcelas do título de devolução (Contas a Pagar) e % de devolução sobre o valor pago pelo cliente
 *    (regra do simulador de distrato do Integra: devolução ÷ valor pago) e sobre o valor do contrato;
 *  - perfil × classificação do motivo, iniciativa, tempo de contrato, % pago e parcelas vencidas (aba Distratos).
 * Distratos do MEGA (Ypês IV) ficam fora: não há cadastro do cliente no Sienge.
 * Grava: comercial_perfil/AAAA (um documento por ano do Dashboard), por contrato só sexo, idade, nº de parcelas da
 * restituição, valor pago e parcelas vencidas. Nada de nome, CPF, e-mail ou data de nascimento. */
(function () {
  const A = window.ComercialApp;
  if (!A) return;
  if (A.ABAS_EXTRA && A.ABAS_EXTRA.indexOf('perfil') < 0) A.ABAS_EXTRA.push('perfil');

  const FAIXAS = ['Até 25', '26 a 35', '36 a 45', '46 a 55', '56 a 65', 'Acima de 65', 'Pessoa jurídica', 'Sem dados'];
  const SEXOS = { F: 'Mulheres', M: 'Homens', PJ: 'Pessoa jurídica', '?': 'Sem dados' };
  const ORDEM_SEXO = ['Mulheres', 'Homens', 'Pessoa jurídica', 'Sem dados'];
  const F_PARC = ['Sem restituição', 'À vista', '2 a 3', '4 a 6', '7 a 12', 'Acima de 12'];
  const F_DEV = ['Até 50%', '50% a 65%', '65% a 80%', 'Acima de 80%'];
  const CLASSES = ['Financeiros', 'Plano Pessoal', 'Produto', 'Saúde', 'Outros'];
  const idade = (nasc, data) => {
    if (!nasc || !data) return null;
    let a = Number(data.slice(0, 4)) - Number(nasc.slice(0, 4));
    if (data.slice(5, 10) < nasc.slice(5, 10)) a -= 1;
    return a >= 14 && a <= 110 ? a : null;
  };
  const faixa = (r) => (!r ? 'Sem dados' : r.s === 'PJ' ? 'Pessoa jurídica' : r.i == null ? 'Sem dados' : r.i <= 25 ? 'Até 25' : r.i <= 35 ? '26 a 35' : r.i <= 45 ? '36 a 45' : r.i <= 55 ? '46 a 55' : r.i <= 65 ? '56 a 65' : 'Acima de 65');
  const sexoDe = (r) => SEXOS[(r && r.s) || '?'] || 'Sem dados';
  const fParc = (n) => (n == null ? null : n <= 0 ? 'Sem restituição' : n === 1 ? 'À vista' : n <= 3 ? '2 a 3' : n <= 6 ? '4 a 6' : n <= 12 ? '7 a 12' : 'Acima de 12');
  const fDev = (p) => (p == null ? null : p <= 0.5 ? 'Até 50%' : p <= 0.65 ? '50% a 65%' : p <= 0.8 ? '65% a 80%' : 'Acima de 80%');

  Object.assign(A, {
    /** Cadastro do cliente → { s: 'F'|'M'|'PJ'|'?', nasc } (a data de nascimento só é usada para a idade, não é guardada). */
    perfilDoCadastro(c) {
      if (!c || typeof c !== 'object') return null;
      const doc = String(c.cnpj || '').replace(/\D/g, '');
      const pj = /jur/i.test(String(c.personType || '')) || doc.length === 14;
      const sx = String(c.sex || c.gender || '').trim().toUpperCase();
      const s = pj ? 'PJ' : (sx === 'F' || sx.startsWith('FEM') ? 'F' : (sx === 'M' || sx.startsWith('MASC') ? 'M' : '?'));
      const nasc = /^\d{4}-\d{2}-\d{2}/.test(String(c.birthDate || '')) ? String(c.birthDate).slice(0, 10) : '';
      return { s, nasc: pj ? '' : nasc };
    },
    async lerCliente(id) {
      let p = null;
      try { if (window.DadosCobranca) { const c = await window.DadosCobranca.tabela('sienge_customers').obter(String(id)); if (c) p = this.perfilDoCadastro(c); } } catch (e) { /* tenta no Sienge */ }
      if (!p || p.s === '?' || (p.s !== 'PJ' && !p.nasc)) {
        try { const q = this.perfilDoCadastro(await window.siengeFetchWithRetry('/customers/' + encodeURIComponent(id))); if (q) p = { s: q.s !== '?' ? q.s : ((p && p.s) || '?'), nasc: q.nasc || (p && p.nasc) || '' }; } catch (e) { /* fica sem dados */ }
      }
      return p;
    },
    clientePrincipal(sc) {
      const L = (sc && (sc.salesContractCustomers || sc.customers)) || [];
      const m = L.find((x) => x && (x.main === true || x.mainCustomer === true || x.isMain === true)) || L[0];
      return m ? (m.id || m.customerId || null) : null;
    },
    /** Um contrato → registro do perfil. Distrato: também parcelas da restituição, valor pago e parcelas vencidas. */
    async perfilContrato(c, tipo) {
      const sc = await window.siengeFetchWithRetry('/sales-contracts/' + c.id);
      const cli = this.clientePrincipal(sc);
      const data = String(tipo === 'd' ? c.cancellationDate : (c.contractDate || c.issueDate) || '').slice(0, 10);
      const p = cli ? await this.lerCliente(cli) : null;
      const r = { s: p ? p.s : '?', i: p && p.s !== 'PJ' ? idade(p.nasc, data) : null };
      if (tipo === 'v') return r;
      const rb = sc && sc.receivableBillId;
      if (rb) {
        const ex = await window.siengeFetchWithRetry(`/bulk-data/v1/customer-extract-history?startDueDate=1996-01-01&endDueDate=2099-12-31&billReceivableId=${rb}&documentsId=CT&includeRemadeInstallments=false&includeCanceledInstallments=true&includeRevokedInstallments=true&includeRenegotiatedDischarge=false`);
        let pg = 0, nv = 0;
        ((ex && ex.data) || []).forEach((b) => (b.installments || []).forEach((i) => {
          const due = String(i.dueDate || '').slice(0, 10);
          let baixa = '';
          (i.receipts || []).forEach((x) => {
            if (!x || !x.date) return;
            if (/distrato/i.test(String(x.type || ''))) { const d = String(x.date).slice(0, 10); if (!baixa || d < baixa) baixa = d; }
            else pg += Number(x.value) || 0;
          });
          if (baixa && due && due <= baixa) nv++;
        }));
        r.pg = Math.round(pg * 100) / 100; r.nv = nv;
        if (!this.state.vencidas) this.state.vencidas = {};
        this.state.vencidas[String(c.id)] = nv;
      }
      const tit = c.cancellationPayableBillId;
      if (tit) {
        try { const inst = await window.siengeFetchWithRetry(`/bills/${encodeURIComponent(tit)}/installments`); r.pr = ((inst && inst.results) || []).length || null; } catch (e) { r.pr = null; }
      } else r.pr = 0;
      return r;
    },
    async carregarPerfil() {
      const st = this.state, B = window.OrionBanco;
      const ano = String(st.year);
      const P = st.perfil && st.perfil.ano === ano ? st.perfil : (st.perfil = { ano, m: {}, lido: false, lendo: false, feitos: 0, total: 0, erro: '' });
      if (P.lendo) return;
      P.lendo = true;
      try {
        if (!P.lido && B && B.db) { try { const sd = await B.getDoc(B.doc(B.db, 'comercial_perfil', ano)); if (sd && sd.exists()) Object.assign(P.m, (sd.data() || {}).m || {}); } catch (e) { /* lê do Sienge */ } P.lido = true; }
        const j = this.janelas(), fila = [];
        this.mesesTratados().forEach((r) => {
          if (!j.per(r)) return;
          r.distratos.forEach((c) => { if (!c._mega && c.id != null && !P.m['d' + c.id]) fila.push([c, 'd']); });
          r.vendas.forEach((c) => { if (!c._mega && c.id != null && !P.m['v' + c.id]) fila.push([c, 'v']); });
        });
        fila.sort((a, b) => (a[1] === b[1] ? 0 : a[1] === 'd' ? -1 : 1)); // distratos primeiro
        P.total = fila.length; P.feitos = 0;
        if (fila.length && st.aba === 'perfil') this.renderExtra();
        let novos = 0, ult = Date.now();
        const gravar = async () => { if (!novos || !B || !B.db) return; try { await B.setDoc(B.doc(B.db, 'comercial_perfil', ano), { m: P.m, atualizadoEm: new Date().toISOString() }); novos = 0; } catch (e) { /* tenta de novo no fim */ } };
        const trab = async () => {
          while (fila.length) {
            const [c, t] = fila.shift();
            try { P.m[t + c.id] = await this.perfilContrato(c, t); novos++; } catch (e) { /* volta na próxima abertura */ }
            P.feitos++;
            const el = document.getElementById('com-perfil-prog');
            if (el) el.textContent = `Lendo o cadastro dos clientes no Sienge · ${this.fmtInt(P.feitos)} de ${this.fmtInt(P.total)}`;
            if (novos >= 60) await gravar();
            if (st.aba === 'perfil' && Date.now() - ult > 15000) { ult = Date.now(); this.renderExtra(); }
          }
        };
        await Promise.all([trab(), trab(), trab(), trab()]);
        await gravar();
      } catch (e) { P.erro = e.message || String(e); }
      P.lendo = false;
      if (st.aba === 'perfil') this.renderExtra();
    },

    aggPerfil() {
      const st = this.state, P = st.perfil || { m: {} }, j = this.janelas();
      const D = [], V = [];
      let mega = 0, faltam = 0;
      this.mesesTratados().forEach((r) => {
        if (!j.per(r)) return;
        r.distratos.forEach((c) => {
          if (c._mega) { mega++; return; }
          const p = P.m['d' + c.id]; if (!p) faltam++;
          const x = this.infoDistrato(c);
          const vgv = x.vgv;
          const pctPago = p && p.pg > 0 ? x.restit / p.pg : null;
          D.push({ c, x, p, faixa: faixa(p), sexo: sexoDe(p), parc: p ? fParc(x.tipo === 'Sem restituição' ? 0 : p.pr) : null, devPg: x.restit > 0 ? pctPago : null, devCt: x.restit > 0 && vgv > 0 ? x.restit / vgv : null, meses: x.dias != null ? x.dias / 30.44 : null });
        });
        r.vendas.forEach((c) => { if (c._mega) return; const p = P.m['v' + c.id]; if (!p) faltam++; V.push({ c, p, faixa: faixa(p), sexo: sexoDe(p) }); });
      });
      return { D, V, mega, faltam, j };
    },
    htmlPerfil() {
      const st = this.state;
      const chave = [st.year, (st.months || []).join(','), st.fCidade || '', st.fEmpresa || '', st.fOrigem || ''].join('|');
      if (!st.perfil || st.perfil.ano !== String(st.year) || (!st.perfil.lendo && st.perfil.chave !== chave)) {
        if (st.perfil && st.perfil.ano === String(st.year)) st.perfil.chave = chave;
        setTimeout(() => this.carregarPerfil().then(() => { if (this.state.perfil) this.state.perfil.chave = chave; }), 0);
      }
      const P = st.perfil || { lendo: true, feitos: 0, total: 0 };
      const { D, V, mega, faltam, j } = this.aggPerfil();
      const fN = (v) => this.fmtInt(v), pc = (a, b) => this.fPc(b ? (a / b) * 100 : null);
      const media = (arr) => (arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : null);
      const aviso = P.lendo || faltam ? `<div class="com-vel-card com-perfil-aviso"><b id="com-perfil-prog">${P.lendo ? `Lendo o cadastro dos clientes no Sienge · ${fN(P.feitos)} de ${fN(P.total)}` : `${fN(faltam)} contrato(s) ainda sem cadastro lido`}</b> <small>A primeira abertura de cada ano leva alguns minutos; depois abre do banco.</small></div>` : '';
      const alertaMega = mega ? `<div class="com-vel-card com-perfil-mega">⚠ ${fN(mega)} distrato(s) do MEGA (Ypês IV) não entram no perfil: não há cadastro do cliente no Sienge.</div>` : '';
      if (!D.length) return `${aviso}${alertaMega}<div class="com-vel-card"><p>Nenhum distrato no período.</p></div>`;
      const comP = D.filter((x) => x.p);
      const pf = comP.filter((x) => x.p.s === 'F' || x.p.s === 'M'), mul = pf.filter((x) => x.p.s === 'F').length;
      const pj = comP.filter((x) => x.p.s === 'PJ').length;
      const ida = comP.map((x) => x.p.i).filter((v) => v != null);
      const mesesM = media(D.map((x) => x.meses).filter((v) => v != null));
      const devs = D.map((x) => x.devPg).filter((v) => v != null), devC = D.map((x) => x.devCt).filter((v) => v != null);
      const card = (cls, t, v, nota) => `<article class="com-kpi ${cls}"><h4>${t}</h4><div class="com-kpi-val">${v}</div><div class="com-kpi-avg">${nota}</div></article>`;
      const kpis = `<div class="com-dash-kpis com-dash-kpis--5">
        ${card('com-kpi--distrato', 'Distratos analisados', fN(D.length), `${this.esc(j.rotP)} · ${j.year}${mega ? ' · sem os ' + fN(mega) + ' do MEGA' : ''}`)}
        ${card('com-kpi--neutro', 'Mulheres · Homens', `${pc(mul, pf.length)} · ${pc(pf.length - mul, pf.length)}`, `${fN(pf.length)} pessoa(s) física(s) com sexo no cadastro${pj ? ' · ' + fN(pj) + ' PJ' : ''}`)}
        ${card('com-kpi--neutro', 'Idade média no distrato', ida.length ? Math.round(media(ida)) + ' anos' : '—', `${fN(ida.length)} cliente(s) com data de nascimento`)}
        ${card('com-kpi--neutro', 'Tempo até distratar', mesesM == null ? '—' : this.fDec(mesesM, 1) + ' meses', 'média entre a venda e o cancelamento')}
        ${card('com-kpi--neutro', 'Devolução média', devs.length ? this.fPc(media(devs) * 100) : '—', `sobre o valor pago · ${devC.length ? this.fPc(media(devC) * 100) : '—'} sobre o contrato`)}
      </div>`;
      // 1. quem distratou
      const cnt = (arr, key, ordem) => ordem.map((k) => [k, arr.filter((x) => x[key] === k).length]);
      // 08/12/2026: paleta do Integra — barras em verde escuro e a maior faixa em laranja
      const destaque = (lista) => { const mx = Math.max(0, ...lista.map((x) => x[1])); return lista.map(([k, n]) => [k, n, mx > 0 && n === mx ? '#f37021' : '#105436']); };
      const bFaixa = destaque(cnt(D, 'faixa', FAIXAS));
      const bSexo = cnt(D, 'sexo', ORDEM_SEXO).map(([k, n], i) => [k, n, ['#105436', '#f37021', '#6b8474', '#cbd5e1'][i]]);
      // 2. taxa por perfil
      const taxaLinhas = (key, ordem) => ordem.map((k) => { const d = D.filter((x) => x[key] === k).length, v = V.filter((x) => x[key] === k).length; return (d || v) ? `<tr><td class="l">${this.esc(k)}</td><td>${fN(v)}</td><td>${fN(d)}</td><td><b style="color:${d ? '#b91c1c' : '#64748b'}">${v ? this.fPc((d / v) * 100) : '—'}</b></td></tr>` : ''; }).join('');
      const tTot = `<tr class="mf-forte"><td class="l">Total</td><td>${fN(V.length)}</td><td>${fN(D.length)}</td><td><b>${V.length ? this.fPc((D.length / V.length) * 100) : '—'}</b></td></tr>`;
      // 3. restituição e devolução
      const bParc = destaque(cnt(D.filter((x) => x.parc), 'parc', F_PARC));
      const comDev = D.filter((x) => x.devPg != null).map((x) => Object.assign({}, x, { fdev: fDev(x.devPg) }));
      const bDev = cnt(comDev, 'fdev', F_DEV).map(([k, n], i) => [k, n, ['#105436', '#1b8253', '#7fb89a', '#f37021'][i]]);
      // 4. perfil × distrato
      const linhaX = (k, arr) => {
        if (!arr.length) return '';
        const cl = CLASSES.map((c) => arr.filter((x) => x.x.mot.classificacao === c).length);
        const cli = arr.filter((x) => x.x.mot.iniciativa === 'Cliente').length;
        const tm = media(arr.map((x) => x.meses).filter((v) => v != null));
        const pp = media(arr.map((x) => x.x.pp));
        const nv = media(arr.map((x) => (x.p && x.p.nv != null ? x.p.nv : null)).filter((v) => v != null));
        const pr = media(arr.map((x) => (x.p && x.p.pr > 0 ? x.p.pr : null)).filter((v) => v != null));
        const dv = media(arr.map((x) => x.devPg).filter((v) => v != null));
        return `<tr><td class="l">${this.esc(k)}</td><td>${fN(arr.length)}</td>${cl.map((n) => `<td>${n ? fN(n) + ' <small>' + pc(n, arr.length) + '</small>' : '—'}</td>`).join('')}<td>${pc(cli, arr.length)}</td><td>${tm == null ? '—' : this.fDec(tm, 1)}</td><td>${this.fPc(pp * 100)}</td><td>${nv == null ? '—' : this.fDec(nv, 1)}</td><td>${pr == null ? '—' : this.fDec(pr, 1)}</td><td>${dv == null ? '—' : this.fPc(dv * 100)}</td></tr>`;
      };
      const grp = (t) => `<tr class="mfp-grupo"><td colspan="13">${t}</td></tr>`;
      let kpisPerf = '';
      const cruz = grp('Por sexo') + ORDEM_SEXO.map((k) => linhaX(k, D.filter((x) => x.sexo === k))).join('') + grp('Por faixa etária (idade no distrato)') + FAIXAS.map((k) => linhaX(k, D.filter((x) => x.faixa === k))).join('');
      // 09/12/2026: uma tela — barras com seletor · taxa por perfil; "Perfil × distrato" na janela de detalhe
      const dim = st.perfDim || 'faixa';
      const DIMS = {
        faixa: { rot: 'Faixa etária', nota: 'Idade do comprador principal na data do distrato.', itens: bFaixa, total: D.length },
        sexo: { rot: 'Sexo', nota: 'Cadastro do cliente no Sienge.', itens: bSexo, total: D.length },
        parc: { rot: 'Restituição', nota: 'Parcelas do título de devolução no Contas a Pagar.', itens: bParc, total: D.length },
        fdev: { rot: '% devolução', nota: 'Restituição ÷ valor pago pelo cliente até o distrato (como no simulador de distrato). Só os com restituição.', itens: bDev, total: comDev.length }
      };
      const Dd = DIMS[dim] || DIMS.faixa;
      this._perf = { D: D.map((x) => Object.assign({}, x, { fdev: fDev(x.devPg) })), j, cruz, CLASSES };
      kpisPerf = kpis.replace(/<article class="com-kpi /g, '<article tabindex="0" role="button" title="Ver os distratos" onclick="ComercialApp.detPerfil()" class="com-kpi is-clicavel ');
      return `${aviso}${alertaMega}${kpisPerf}
        <div class="com-tela3 com-tela3--2">
          <div class="com-vel-card"><div class="com-dash-card-head"><h3>Quem distratou por</h3></div>
            ${this.segHtml('setDimPerfil', Object.keys(DIMS).map((k) => [k, DIMS[k].rot]), dim)}
            <p class="com-dis-dim-nota">${Dd.nota}</p>
            <div class="com-vel-planos">${this.barrasDet(Dd.itens.map(([k, n, cor]) => [k, n, cor, k]), Dd.total, 'detPerfil')}</div>
            ${this.rodapeDet([['Perfil × distrato', 'detPerfilCruz()']], 'Clique numa barra para ver os contratos.')}</div>
          <div class="com-vel-card"><h3>Taxa de distrato por perfil</h3><p>Distratos do grupo ÷ vendas do grupo no período (${this.esc(j.rotP)} · ${j.year}).${V.length < 50 ? ` <b>Só ${fN(V.length)} venda(s) no período: a taxa por grupo fica distorcida; marque mais meses.</b>` : ''}${P.lendo ? ' <b>Ainda lendo o cadastro dos clientes das vendas.</b>' : ''}</p>
            <div class="com-vel-scroll com-tela3-tab"><table class="cc-table com-vnd-table com-tela3-t"><colgroup><col><col style="width:70px"><col style="width:74px"><col style="width:70px"></colgroup><thead><tr><th class="l">Grupo</th><th>Vendas</th><th>Distratos</th><th>Taxa</th></tr></thead><tbody>
            ${grp('Por sexo').replace('13', '4')}${taxaLinhas('sexo', ORDEM_SEXO)}${grp('Por faixa etária').replace('13', '4')}${taxaLinhas('faixa', FAIXAS)}${tTot}</tbody></table></div></div>
        </div>`;
    },
    setDimPerfil(d) { this.state.perfDim = d; this.renderExtra(); },
    /** Clique numa barra do perfil (ou num cartão): contratos distratados daquele grupo. */
    detPerfil(chave) {
      const P = this._perf; if (!P || !window.MlDetalhe) return;
      const dim = this.state.perfDim || 'faixa';
      const L = chave == null ? P.D : P.D.filter((x) => x[dim] === chave);
      const ids = new Set(L.map((x) => String(x.c.id)));
      MlDetalhe.abrir(this.nivelContratos((chave == null ? 'Distratos analisados' : 'Distratos: ' + chave) + ' · ' + P.j.rotP + '/' + P.j.year, P.j.per, 'distrato', null, (c) => ids.has(String(c.id))));
    },
    detPerfilCruz() {
      const P = this._perf; if (!P || !window.MlDetalhe) return;
      MlDetalhe.abrir({ titulo: 'Perfil × distrato · ' + P.j.rotP + '/' + P.j.year, conteudo: { html: `<p class="com-dash-dica" style="margin:0 0 8px">Classificação do motivo, iniciativa do cliente, tempo de contrato (meses), % pago, parcelas vencidas no cancelamento, parcelas da restituição e % de devolução sobre o valor pago, em média por grupo.</p>
        <div class="cc-scroll"><table class="cc-table com-vnd-table"><thead><tr><th class="l">Grupo</th><th>Distratos</th>${P.CLASSES.map((c) => `<th>${c}</th>`).join('')}<th>Iniciativa do cliente</th><th>Tempo (meses)</th><th>% pago</th><th>Parcelas vencidas</th><th>Parcelas da restituição</th><th>% devolução</th></tr></thead><tbody>${P.cruz}</tbody></table></div>` } });
    }
  });

  // liga a aba no desenho das abas extras
  const orig = A.renderExtra;
  A.renderExtra = function () {
    if (this.state.aba === 'perfil') {
      const box = document.getElementById('comercial-aba-extra');
      if (!box) return;
      if (!this.state.loaded) { box.innerHTML = ''; return; }
      this.destroyCharts();
      box.innerHTML = this.htmlPerfil();
      if (window.lucide) window.lucide.createIcons();
      return;
    }
    return orig.apply(this, arguments);
  };
})();
