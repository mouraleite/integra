/* Órion › Book de resultados › números dos slides detalhados do modelo de apresentação (08/12/2026).
 * Monta, a partir do que o Book já lê (Dashboard Comercial, orçamento e forecast de vendas, Posição de estoque,
 * Resultado de caixa, balancete do Sienge, fotos da Cobrança e viabilidades), as tabelas ({{tabela:...}}),
 * os gráficos ({{bloco:...}}) e os marcadores de cada slide. Não grava nada. */
(function () {
  const A = window.OrionBookApp;
  if (!A) return;
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const MES_NOME = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const k2 = (a, m) => a + '-' + String(m).padStart(2, '0');
  const idx = (k) => Number(k.slice(0, 4)) * 12 + Number(k.slice(5, 7)) - 1;
  const SPES = [['6', 'Araçari SPE'], ['13', 'Vercellino'], ['12', 'Ellenco & Moura Leite']];
  const POS = '15803D', NEG = 'B91C1C';
  const PEQ = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em']);
  const titulo = (s) => String(s || '').toLowerCase().split(/\s+/).map((w, i) => (i && PEQ.has(w) ? w : w.replace(/^([("']?)(.)/, (m, a, b) => a + b.toUpperCase()))).join(' ').replace(/\b(Ii|Iii|Iv|Vi|Mrv|Cva|Btu|Avr|Ita|Cc|Ccs|Tag|Spe|Ml)\b/gi, (m) => m.toUpperCase());

  Object.assign(A, {
    /** "AVARÉ - CENTRAL PARQUE II" → "Central Parque II (Avaré)". */
    nomeBonito(s) {
      const t = String(s || '').trim(); const p = t.split(/\s+-\s+/);
      if (p.length < 2) return titulo(t);
      return titulo(p.slice(1).join(' – ')) + ' (' + titulo(p[0]) + ')';
    },
    nomeCc(id) { const c = ((window.AppState && (window.AppState.cachedCostCenters || window.AppState.costCenters)) || []).find((x) => String(x.id) === String(id)); return c ? c.name : String(id); },
    estoqueEm(y, m) {
      const CA = window.ComercialApp; if (!CA || !CA.aggEstoque || !CA.state.estoquePorEmp) return null;
      const cp = CA.currentPeriod, st = CA.state, f = [st.fCidade, st.fEmpresa, st.fOrigem];
      try {
        st.fCidade = ''; st.fEmpresa = ''; st.fOrigem = ''; CA._mesesTr = null; CA.currentPeriod = () => ({ year: y, months: [m], maxMonth: m });
        return CA.aggEstoque().linhas.map((x) => ({ nome: x.nome, ini: x.ofIni, fim: Math.max(0, x.ofIni - x.pv + x.pd), pv: x.pv, pd: x.pd, aIni: x.aofIni, apv: x.apv, apd: x.apd }));
      } catch (e) { return null; } finally { CA.currentPeriod = cp; [st.fCidade, st.fEmpresa, st.fOrigem] = f; CA._mesesTr = null; }
    },
    /** O que os slides detalhados pedem além das abas: estoque, trimestres do balancete e os textos do período. */
    async carregarExtras(cols) {
      const P = cols[0], ano = Number(P.fim.slice(0, 4)), m = Number(P.fim.slice(5, 7)), CA = window.ComercialApp;
      try { if (CA && !CA.state.estoquePorEmp && CA.carregarUnidadesEstoque) { this.lendo = 'Lendo a Posição de estoque…'; this.pintar(); await CA.carregarUnidadesEstoque(); } } catch (e) { /* sem estoque */ }
      this._est = { a: this.estoqueEm(ano, m), b: this.estoqueEm(ano - 1, m) };
      const tri = Math.ceil(m / 3), q = (a, t, ate) => [k2(a, t * 3 - 2), k2(a, Math.min(t * 3, ate || t * 3))];
      const tarefas = [['1', ...q(ano, tri, m), true], ['1', ...q(ano - 1, tri, m), true]];
      SPES.forEach(([e]) => { for (let t = 1; t <= tri; t++) tarefas.push([e, ...q(ano, t, t === tri ? m : 0), true]); });
      const fila = tarefas.slice(); let feitas = 0;
      const w = async () => { while (fila.length) { const t = fila.shift(); try { this._res[[t[0], t[1], t[2], 'o'].join('|')] = await this.balancete(...t); } catch (e) { /* "–" */ } feitas += 1; this.lendo = `Lendo os trimestres no Sienge: ${feitas} de ${tarefas.length}…`; this.pintar(); } };
      await Promise.all([w(), w(), w()]);
      this._tri = { tri, q, ano, m };
      await this.garantirFotos();
      const ch = this.chaveFoto(this.tipo, this.ano, this.n);
      if (this._textosDe !== ch) { this.textos = Object.assign({}, ((this.fotos || {})[ch] || {}).rascunho || {}); this._textosDe = ch; }
    },

    dadosSlides(cols) {
      const v = {}, T = {}, S = {};
      const P = cols[0], Y = cols.find((c) => c.id === 'ytd') || P, PY = cols.find((c) => c.id === 'py'), YY = cols.find((c) => c.id === 'ytdy') || PY;
      const ano = Number(P.fim.slice(0, 4)), mesN = Number(P.fim.slice(5, 7)), fimI = idx(P.fim), aa = String(ano).slice(2), aaA = String(ano - 1).slice(2), mesT = MES[mesN - 1];
      const n0 = (x) => this.f1(x, 0), n1 = (x) => this.f1(x, 1), m1 = (x) => (x == null ? '–' : this.f1(x / 1e6, 1)), m2 = (x) => (x == null ? '–' : this.f1(x / 1e6, 2)), m3 = (x) => (x == null ? '–' : this.f1(x / 1e6, 3)), mil = (x) => (x == null || !Number.isFinite(x) ? '–' : this.f1(x / 1000, 0));
      const pct = (x, d) => (x == null || !Number.isFinite(x) ? '–' : this.f1(x * 100, d == null ? 0 : d) + '%');
      const cor = (x, inv) => (!x ? null : (inv ? x < 0 : x > 0) ? POS : NEG);
      const dif = (x, d, inv) => ({ t: this.sinal(x, d), cor: cor(Math.round(x * Math.pow(10, d || 0)), inv) });
      const B = (s) => this.nomeBonito(s), cap = (s) => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);
      const lista = (arr) => (arr.length <= 1 ? arr.join('') : arr.slice(0, -1).join(', ') + ' e ' + arr[arr.length - 1]);
      v.mes_ref_maiusc = MES_NOME[mesN - 1].toUpperCase(); v.mes_ref_nome_cap = cap(MES_NOME[mesN - 1]); v.aa_ant = aaA;
      const CA = window.ComercialApp;

      /* ---------- comercial por produto ---------- */
      if (this.com && CA) {
        const anoM = MES.map((_, i) => k2(ano, i + 1)), antM = MES.map((_, i) => k2(ano - 1, i + 1));
        const ytgM = anoM.filter((k) => idx(k) > fimI), ytgA = antM.filter((k, i) => idx(anoM[i]) > fimI);
        const oY = this.opDe(Y.meses), oYY = this.opDe(YY.meses), oP = this.opDe(P.meses), oPY = this.opDe(PY.meses), oAnt = this.opDe(antM), oYtgA = this.opDe(ytgA);
        const O = this.orc && this.orc[ano], lf = O && O.versao ? O.lf[O.versao] || [] : [];
        const por = (o) => { const m = {}; Object.entries(o.prod).forEach(([nm, x]) => { m[String(x.eid || nm)] = Object.assign({ nome: nm }, x); }); return m; };
        const R = { Y: por(oY), YY: por(oYY), P: por(oP), ANT: por(oAnt), YTGA: por(oYtgA) };
        const nomes = {}; Object.values(R).forEach((m) => Object.entries(m).forEach(([k, x]) => { if (!nomes[k]) nomes[k] = x.nome; }));
        const chave = (cc, nome) => {
          if (nomes[cc]) return cc;
          const n = this.normP(nome); if (!n) return cc;
          const ks = Object.keys(nomes), sem = (t) => this.normP(t).replace(/^[A-Z ]+? - /, '');
          const ig = ks.find((k) => this.normP(nomes[k]) === n || sem(nomes[k]) === n); if (ig) return ig;
          // contém o nome: fica com o mais parecido no tamanho (evita "Ipês II" dentro de "Ipês III")
          const cand = ks.filter((k) => { const q = this.normP(nomes[k]); return q.indexOf(n) >= 0 || n.indexOf(q) >= 0; }).filter((k) => { const q = this.normP(nomes[k]), resto = q.indexOf(n) >= 0 ? q.slice(q.indexOf(n) + n.length) : n.slice(n.indexOf(q) + q.length); return !/^\s*[IVX0-9]/.test(resto); });
          return cand.sort((a, b2) => Math.abs(this.normP(nomes[a]).length - n.length) - Math.abs(this.normP(nomes[b2]).length - n.length))[0] || cc;
        };
        const plan = (L, ms) => {
          const set = new Set(ms), m = {};
          (L || []).forEach((x) => {
            const k = k2(Number(x.ano) || ano, Number(x.mes)); if (!set.has(k)) return;
            const cc = String(x.cc || ''), u = Number(x.vendas) || 0, g = (Number(x.vgv) || 0) / 100, dist = u < 0 || /distrato/i.test(String(x.obs || ''));
            const emp = this.empresaDoCc(cc, x.cc_nome), pm = emp ? this.pctML(cc, emp) : null, ch = chave(cc, x.cc_nome);
            if (!nomes[ch]) nomes[ch] = x.cc_nome || cc;
            const o = m[ch] || (m[ch] = { vb: 0, d: 0, vgvB: 0, mlB: 0 });
            if (dist) o.d += Math.abs(u); else { o.vb += u; o.vgvB += g; if (pm) o.mlB += g * pm.p; }
          });
          return m;
        };
        const pY = O ? plan(O.lo, Y.meses) : {}, pA = O ? plan(O.lo, anoM) : {}, pYtg = O ? plan(O.lo, ytgM) : {}, fYtg = plan(lf, ytgM);
        const g = (m, k, f) => (m[k] ? Number(m[k][f]) || 0 : 0);
        this._vgvmlAno = oY.mlB + Object.values(fYtg).reduce((t, x) => t + (x.mlB || 0), 0);
        const nomeDe = (k) => B(nomes[k] || k);
        // slide 8: vendas brutas por produto × orçado
        {
          const ks = [...new Set(Object.keys(R.Y).concat(Object.keys(pY)))].filter((k) => g(R.Y, k, 'vb') || g(pY, k, 'vb'));
          const L = ks.map((k) => ({ k, o: g(pY, k, 'vb'), r: g(R.Y, k, 'vb') })).map((x) => Object.assign(x, { d: x.r - x.o }));
          const tO = L.reduce((t, x) => t + x.o, 0), tR = L.reduce((t, x) => t + x.r, 0);
          T.vb_produto_orc = {
            corpo: (capN) => { const s = L.slice().sort((a, b) => Math.abs(b.d) - Math.abs(a.d)); const ok = L.length > capN ? s.slice(0, capN - 1) : s, resto = L.length > capN ? s.slice(capN - 1) : []; const rows = ok.sort((a, b) => b.d - a.d).map((x) => [nomeDe(x.k), n0(x.o), n0(x.r), dif(x.d, 0)]); if (resto.length) { const o = resto.reduce((t, x) => t + x.o, 0), r = resto.reduce((t, x) => t + x.r, 0); rows.push(['Outros (' + resto.length + ' produtos)', n0(o), n0(r), dif(r - o, 0)]); } return rows; },
            totais: [['Total', n0(tO), n0(tR), dif(tR - tO, 0)]]
          };
          const alt = L.filter((x) => x.d > 0).sort((a, b) => b.d - a.d), qd = L.filter((x) => x.d < 0).sort((a, b) => a.d - b.d);
          v.frase_vb_produto = (alt.length ? 'Maiores altas: ' + lista(alt.slice(0, 2).map((x) => nomeDe(x.k) + ' (' + this.sinal(x.d, 0) + ')')) : 'Sem altas sobre o orçado') + (qd.length ? '; maior queda: ' + nomeDe(qd[0].k) + ' (' + this.sinal(qd[0].d, 0) + ')' : '');
        }
        // slide 10: VGV da Moura Leite por produto
        {
          const ks = [...new Set([].concat(Object.keys(R.Y), Object.keys(pA), Object.keys(fYtg), Object.keys(R.ANT)))];
          const L = ks.map((k) => { const x = { k, ya: g(R.YTGA, k, 'mlB'), yo: g(pYtg, k, 'mlB'), yf: g(fYtg, k, 'mlB'), fa: g(R.ANT, k, 'mlB'), fo: g(pA, k, 'mlB') }; x.fr = g(R.Y, k, 'mlB') + x.yf; x.d = x.fr - x.fo; return x; }).filter((x) => x.ya || x.yo || x.yf || x.fa || x.fo || x.fr);
          const soma = (arr, f) => arr.reduce((t, x) => t + x[f], 0), linha = (nome, arr) => [nome, m1(soma(arr, 'ya')), m1(soma(arr, 'yo')), m1(soma(arr, 'yf')), m1(soma(arr, 'fa')), m1(soma(arr, 'fo')), m1(soma(arr, 'fr')), dif((soma(arr, 'fr') - soma(arr, 'fo')) / 1e6, 1)];
          T.vgvml_produto = {
            cab: [['Produto', 'YTG ' + aaA, 'YTG Orç', 'YTG Fcst', 'FY ' + aaA, 'FY Orç', 'FY R+F', 'Var.']],
            corpo: (capN) => { const s = L.slice().sort((a, b) => Math.abs(b.d) - Math.abs(a.d)); const ok = L.length > capN ? s.slice(0, capN - 1) : s, resto = L.length > capN ? s.slice(capN - 1) : []; const rows = ok.sort((a, b) => b.d - a.d).map((x) => linha(nomeDe(x.k), [x])); if (resto.length) rows.push(linha('Demais (' + resto.length + ' produtos)', resto)); return rows; },
            totais: [linha('Total', L)]
          };
          v.vgvml_top2 = lista(L.slice().sort((a, b) => b.fr - a.fr).slice(0, 2).map((x) => nomeDe(x.k)));
        }
        // slide 12 e 13: vendas × distratos por produto
        {
          const ks = [...new Set(Object.keys(R.Y).concat(Object.keys(R.P)))];
          const L = ks.map((k) => ({ k, vp: g(R.P, k, 'vb'), dp: g(R.P, k, 'd'), va: g(R.Y, k, 'vb'), da: g(R.Y, k, 'd') })).filter((x) => x.va || x.da || x.vp || x.dp);
          const linha = (nome, arr) => { const s = (f) => arr.reduce((t, x) => t + x[f], 0), va = s('va'), da = s('da'), vp = s('vp'), dp = s('dp'); return [nome, n0(vp), n0(dp), dif(vp - dp, 0), n0(va), n0(da), dif(va - da, 0), da ? this.f1(va / da, 1) + '×' : '–']; };
          T.vendas_distratos_produto = {
            cab: [['Produto', 'Vendas ' + mesT, 'Distr. ' + mesT, 'Líq. ' + mesT, 'Vendas acum.', 'Distr. acum.', 'Líq. acum.', 'Vendas/distr.']],
            corpo: (capN) => { const s = L.slice().sort((a, b) => b.va - a.va); const ok = L.length > capN ? s.slice(0, capN - 1) : s, resto = L.length > capN ? s.slice(capN - 1) : []; const rows = ok.map((x) => linha(nomeDe(x.k), [x])); if (resto.length) rows.push(linha('Demais (' + resto.length + ' produtos)', resto)); return rows; },
            totais: [linha('Total ' + ano, L), (() => { const r = [{ vp: oPY.vb, dp: oPY.d, va: oYY.vb, da: oYY.d }]; return linha('Total ' + (ano - 1), r); })()]
          };
          v.vpd_ytd = oY.d ? this.f1(oY.vb / oY.d, 1) : '–'; v.vpd_p = oP.d ? this.f1(oP.vb / oP.d, 1) : '–'; v.d_p = n0(oP.d);
          const pd = L.slice().sort((a, b) => b.da - a.da);
          v.frase_dist_produto = pd.length >= 2 ? `${nomeDe(pd[0].k)} e ${nomeDe(pd[1].k)} lideram os distratos do ano — ${n0(pd[0].da)} e ${n0(pd[1].da)} unidades` : '';
          const top3 = pd.slice(0, 3);
          v.dist_top3_pct = oY.d ? pct(top3.reduce((t, x) => t + x.da, 0) / oY.d) : '–';
          v.dist_top3_txt = lista(top3.map((x) => nomeDe(x.k) + ' ' + n0(x.da)));
          const antigos = L.filter((x) => g(R.ANT, x.k, 'vb') > 0);
          v.dist_antigos_vxd = n0(antigos.reduce((t, x) => t + x.va, 0)) + ' × ' + n0(antigos.reduce((t, x) => t + x.da, 0)); v.dist_antigos_n = n0(antigos.length);
          const lanc = L.filter((x) => !g(R.ANT, x.k, 'vb') && x.va >= 30).map((x) => Object.assign({ tx: x.da / x.va }, x)).sort((a, b) => b.tx - a.tx);
          if (lanc.length >= 2) { const a = lanc[0], z = lanc[lanc.length - 1]; v.dist_taxa_lanc_txt = pct(a.tx) + ' × ' + pct(z.tx); v.dist_taxa_max_nome = nomeDe(a.k) + ` (${n0(a.da)} de ${n0(a.va)})`; v.dist_taxa_min_nome = pct(z.tx) + ' no ' + nomeDe(z.k); }
          else { v.dist_taxa_lanc_txt = '–'; v.dist_taxa_max_nome = '–'; v.dist_taxa_min_nome = '–'; }
          // distratos com até 5% pago (valor pago do Perfil do distrato ou extrato ÷ valor do contrato)
          let n5 = 0, nT = 0; const set = new Set(Y.meses), vgv = (c) => (CA.vgvDe ? CA.vgvDe(c) : Number(c.totalSellingValue || c.value) || 0);
          this.com.M.forEach((r) => { if (!set.has(r.k)) return; r.distratos.forEach((c) => { const pf = (this._perfil || {})['d' + c.id], rec = pf && pf.pg != null ? Number(pf.pg) || 0 : (c.paymentConditions || []).reduce((t, x) => t + (Number(x.amountPaid) || 0), 0), val = vgv(c); nT += 1; if (val > 0 && rec <= 0.05 * val) n5 += 1; }); });
          v.dist_ate5_n = n0(n5); v.dist_ate5_pct = nT ? pct(n5 / nT) : '–';
        }
        // slide 14: valores dos distratos
        {
          const ret = (o) => o.dRec - o.dDev + o.dPerm, pr = (o) => (o.dRec ? pct(ret(o) / o.dRec) : '–');
          v.dist_rec = m2(oY.dRec); v.dist_rec_ant = m2(oYY.dRec); v.dist_dev = m2(oY.dDev); v.dist_dev_ant = m2(oYY.dDev); v.dist_dev_x = oYY.dDev ? this.f1(oY.dDev / oYY.dDev, 1) + '×' : '–';
          v.dist_ret = m2(ret(oY)); v.dist_ret_pct = pr(oY); v.dist_ret_pct_ant = pr(oYY); v.dist_ret_p = m2(ret(oP)); v.dist_ret_pct_p = pr(oP); v.dist_ret_pct_py = pr(oPY);
          const L = Object.entries(R.Y).filter(([, x]) => x.d).map(([k, x]) => ({ k, d: x.d, rec: x.dRec || 0, dev: x.dDev || 0, perm: x.dPerm || 0 }));
          const linha = (nome, arr) => { const s = (f) => arr.reduce((t, x) => t + x[f], 0); return [nome, n0(s('d')), m3(s('rec')), m3(s('dev')), m3(s('perm')), m3(s('rec') - s('dev') + s('perm'))]; };
          T.distratos_valores = {
            corpo: (capN) => { const s = L.slice().sort((a, b) => b.rec - a.rec); const ok = L.length > capN ? s.slice(0, capN - 1) : s, resto = L.length > capN ? s.slice(capN - 1) : []; const rows = ok.map((x) => linha(nomeDe(x.k), [x])); if (resto.length) rows.push(linha('Demais (' + resto.length + ' produtos)', resto)); return rows; },
            totais: [linha('Total', L)]
          };
        }
        // slides 16 e 17: ticket
        {
          const tk = (u, gg) => (u ? gg / u : null);
          v.tk_ytd = mil(tk(oY.tkU, oY.tkG)); v.tk_fora_n = n0(oY.foraTk); const plY = O && O.lo.length ? this.planDe(O.lo, Y.meses) : null; v.tk_orc_ytd = plY ? mil(tk(plY.vb, plY.vgvB)) : '–';
          v.tk_ext_ytd = this.f1(tk(oY.vExt, oY.vgvExt) == null ? null : tk(oY.vExt, oY.vgvExt) / 1000, 1); v.tk_ext_ytd_ant = this.f1(tk(oYY.vExt, oYY.vgvExt) == null ? null : tk(oYY.vExt, oYY.vgvExt) / 1000, 1);
          v.tk_ext_ytd_var_ant = this.pctTxt(tk(oY.vExt, oY.vgvExt), tk(oYY.vExt, oYY.vgvExt)); v.tk_int_ytd_var_ant = this.pctTxt(tk(oY.vInt, oY.vgvInt), tk(oYY.vInt, oYY.vgvInt));
          const ks = Object.keys(R.Y).filter((k) => g(R.Y, k, 'vb') > 0 && g(pA, k, 'vb') > 0).sort((a, b) => g(R.Y, b, 'vb') - g(R.Y, a, 'vb')).slice(0, 13).sort((a, b) => g(R.Y, b, 'tkG') / Math.max(1, g(R.Y, b, 'tkU')) - g(R.Y, a, 'tkG') / Math.max(1, g(R.Y, a, 'tkU')));
          S.ticket_produto = { cats: ks.map(nomeDe), series: [{ nome: 'Realizado', vals: ks.map((k) => (g(R.Y, k, 'tkU') ? Math.round(g(R.Y, k, 'tkG') / g(R.Y, k, 'tkU') / 1000) : null)) }, { nome: 'Previsto', vals: ks.map((k) => Math.round(g(pA, k, 'vgvB') / g(pA, k, 'vb') / 1000)) }] };
          const lim = this.limitePopular || 70000;
          const an = (o) => { let un = 0, vg = 0, unPop = 0, unSem = 0, vgSem = 0; Object.values(o.prod).forEach((x) => { const u = x.vInt || 0, gg = x.vgvInt || 0; if (!u) return; un += u; vg += gg; if (gg / u < lim) unPop += u; else { unSem += u; vgSem += gg; } }); return { un, tk: un ? vg / un : null, pop: un ? unPop / un : null, tkSem: unSem ? vgSem / unSem : null }; };
          const a = an(oY), b = an(oYY);
          v.lim_pop = this.f1(lim / 1000, 0); v.pop_pct = pct(a.pop); v.pop_pct_ant = pct(b.pop); v.tk_sem_pop = mil(a.tkSem); v.tk_sem_pop_var = this.pctTxt(a.tkSem, b.tk);
          let acima = 0, com = 0; Object.keys(R.Y).forEach((k) => { const u = g(R.Y, k, 'vInt'); if (!u || !g(pA, k, 'vb')) return; com += 1; if (g(R.Y, k, 'vgvInt') / u > g(pA, k, 'vgvB') / g(pA, k, 'vb')) acima += 1; });
          v.preco_acima_txt = com ? acima + ' de ' + com : '–';
          const L = Object.keys(R.Y).filter((k) => g(R.Y, k, 'vInt') > 0 || g(R.YY, k, 'vInt') > 0).map((k) => ({ k, a: g(R.YY, k, 'vInt'), u: g(R.Y, k, 'vInt'), gg: g(R.Y, k, 'vgvInt') }));
          T.ticket_mix = {
            cab: [['Vendas internas (unidades)', String(ano - 1), String(ano), 'Ticket ' + ano]],
            corpo: (capN) => { const s = L.slice().sort((x, y) => y.u - x.u); const ok = L.length > capN ? s.slice(0, capN - 1) : s, resto = L.length > capN ? s.slice(capN - 1) : []; const rows = ok.map((x) => [nomeDe(x.k), n0(x.a), n0(x.u), x.u ? { t: mil(x.gg / x.u), cor: x.gg / x.u < lim ? 'EA580C' : null } : 'n.d.']); if (resto.length) rows.push(['Demais', n0(resto.reduce((t, x) => t + x.a, 0)), n0(resto.reduce((t, x) => t + x.u, 0)), '–']); return rows; },
            totais: [['Total interno', n0(b.un), n0(a.un), this.f1(a.tk == null ? null : a.tk / 1000, 1)]]
          };
        }
        // slide 5: cronograma
        {
          const rot = (k) => (k ? MES[Number(k.slice(5, 7)) - 1] + '/' + k.slice(2, 4) : '–');
          const cr = (this._crono || []).slice();
          T.cronograma = {
            corpo: (capN) => cr.slice(0, capN).map((c) => {
              const nmCc = this.nomeCc(c.cc), p = String(nmCc).split(/\s+-\s+/), cid = p.length > 1 ? titulo(p[0]) : '', nome = p.length > 1 ? titulo(p.slice(1).join(' – ')) : titulo(c.nome);
              const d = c.novo && c.orc ? idx(c.novo) - idx(c.orc) : null;
              const desv = d == null ? '–' : d > 0 ? { t: '+' + d + (d === 1 ? ' mês' : ' meses'), cor: NEG } : d < 0 ? { t: 'antecipado ' + -d + (d === -1 ? ' mês' : ' meses'), cor: POS } : { t: 'Mantido', cor: POS };
              const obs = c.fonte === 'real' ? 'Lançado (' + n0(c.ate || 0) + ' vendas no ano)' : c.fonte === 'forecast' ? 'Previsto no forecast' : c.fonte === 'viabilidade' ? 'Data da viabilidade' : 'Sem data';
              return [cid, nome, rot(c.orc), rot(c.novo), desv, obs];
            })
          };
        }
      }

      /* ---------- estoque e VSO ---------- */
      if (this._est && this._est.a) {
        const L = this._est.a, Lb = this._est.b || [];
        const soma = (arr, f) => arr.reduce((t, x) => t + (x[f] || 0), 0);
        const vb = (arr) => { const i = soma(arr, 'ini'), d = soma(arr, 'pd'); return i + d > 0 ? soma(arr, 'pv') / (i + d) : null; }, vl = (arr) => { const i = soma(arr, 'ini'); return i > 0 ? (soma(arr, 'pv') - soma(arr, 'pd')) / i : null; };
        const vbA = (arr) => { const i = soma(arr, 'aIni'), d = soma(arr, 'apd'); return i + d > 0 ? soma(arr, 'apv') / (i + d) : null; }, vlA = (arr) => { const i = soma(arr, 'aIni'); return i > 0 ? (soma(arr, 'apv') - soma(arr, 'apd')) / i : null; };
        const s = L.slice().sort((a, b) => b.fim - a.fim || b.ini - a.ini), top = s.slice(0, 7), resto = s.slice(7), fim = soma(L, 'fim');
        S.estoque_produto = { cats: top.map((x) => B(x.nome)).concat(resto.length ? ['Outros'] : []), series: [{ nome: 'Início ' + mesT, vals: top.map((x) => x.ini).concat(resto.length ? [soma(resto, 'ini')] : []) }, { nome: 'Fim ' + mesT, vals: top.map((x) => x.fim).concat(resto.length ? [soma(resto, 'fim')] : []) }] };
        v.est_fim = n0(fim); v.est_top_nome = s[0] ? B(s[0].nome) : '–'; v.est_top_pct = s[0] && fim ? pct(s[0].fim / fim) : '–';
        v.vso_b_p = pct(vb(L), 1); v.vso_l_p = pct(vl(L), 1); v.vso_b_ytd = pct(vbA(L), 1); v.vso_l_ytd = pct(vlA(L), 1);
        v.vso_b_p_ant = pct(vb(Lb), 1); v.vso_l_p_ant = pct(vl(Lb), 1); v.vso_b_ytd_ant = pct(vbA(Lb), 1); v.vso_l_ytd_ant = pct(vlA(Lb), 1);
        v.vso_b_p_sem_top = pct(vb(s.slice(1)), 1);
      }

      /* ---------- caixa ---------- */
      const X = (this.cx || {})[P.fim];
      if (X && !X.erro) {
        const tab = (D, inv) => {
          const linha = (r) => [titulo(r.nome), m2(r.mensal.ant), m2(r.mensal.orc), m2(r.mensal.real), dif((r.mensal.real - r.mensal.orc) / 1e6, 2, inv), m2(r.acum.ant), m2(r.acum.orc), m2(r.acum.real), dif((r.acum.real - r.acum.orc) / 1e6, 2, inv)];
          const rows = D.rows.slice();
          return {
            cab: [['R$ milhões', cap(mesT) + ' ' + aaA, cap(mesT) + ' Orç', cap(mesT) + ' Real', 'Var.', 'Acum ' + aaA, 'Acum Orç', 'Acum Real', 'Var.']],
            corpo: (capN) => { const lim = D.outros ? capN - 1 : capN, ok = rows.slice(0, lim), resto = rows.slice(lim); const out = ok.map(linha); const extra = (D.outros ? [D.outros] : []).concat(resto); if (extra.length) { const sm = (b, k) => extra.reduce((t, r) => t + (Number(r[b][k]) || 0), 0); out.push(linha({ nome: 'Outros', mensal: { ant: sm('mensal', 'ant'), orc: sm('mensal', 'orc'), real: sm('mensal', 'real') }, acum: { ant: sm('acum', 'ant'), orc: sm('acum', 'orc'), real: sm('acum', 'real') } })); } return out; },
            totais: [linha({ nome: 'Total', mensal: D.total, acum: D.totalA })]
          };
        };
        T.entradas = tab(X.ent, false); T.saidas = tab(X.sai, true);
        v.ent_ytd_frase_orc = this.frase(X.ent.totalA.real, X.ent.totalA.orc, 'orçado'); v.ent_p = m2(X.ent.total.real); v.ent_p_orc = m2(X.ent.total.orc); v.ent_p_frase_orc = this.frase(X.ent.total.real, X.ent.total.orc, 'orçado');
        v.sai_ytd = m1(X.sai.totalA.real); v.sai_ytd_frase_orc = this.frase(X.sai.totalA.real, X.sai.totalA.orc, 'orçado'); v.sai_p = m2(X.sai.total.real); v.sai_p_orc = m2(X.sai.total.orc); v.sai_p_frase_orc = this.frase(X.sai.total.real, X.sai.total.orc, 'orçado');
        if (X.M) {
          const M = X.M, si = (k, b, m) => M.slots.findIndex((s) => s.k === k && s.b === b && (m == null || s.m === m));
          const aO = si('o', 'acum'), aR = si('r', 'acum'), mO = si('o', 'mes'), mR = si('r', 'mes'), tO = si('to', 'ano'), tF = si('tf', 'ano');
          const futs = M.slots.map((s, i) => (s.b === 'fut' ? i : -1)).filter((i) => i >= 0);
          const ytd = (vals, k) => (k === 'o' ? (aO >= 0 ? vals[aO] : 0) + vals[mO] : (aR >= 0 ? vals[aR] : 0) + vals[mR]);
          const colsF = [];
          if (aO >= 0) colsF.push(['Jan–' + cap(MES[mesN - 2]) + ' Orç', (x) => x[aO]], ['Jan–' + cap(MES[mesN - 2]) + ' Real', (x) => x[aR]]);
          colsF.push([cap(mesT) + ' Orç', (x) => x[mO]], [cap(mesT) + ' Real', (x) => x[mR]]);
          if (aO >= 0) colsF.push(['Jan–' + cap(mesT) + ' Orç', (x, f) => (f ? x[mO] : ytd(x, 'o'))], ['Jan–' + cap(mesT) + ' Real', (x, f) => (f ? x[mR] : ytd(x, 'r'))]);
          futs.forEach((i) => colsF.push([cap(MES[M.slots[i].m - 1]) + ' Fcst', (x) => x[i]]));
          colsF.push(['Ano Orç', (x) => x[tO]], ['Ano Fcst', (x) => x[tF]]);
          const NOMES_G = { g_01: 'Receitas', g_02: 'Impostos', g_03: 'Custos e despesas', g_04: 'Custos', g_05: 'Despesas', g_06: 'Geração de caixa operacional', g_07: 'Capex', g_08: 'Fluxo de caixa livre', g_09: 'Resultado financeiro', g_10: 'Resultado após o financeiro', g_11: 'Dividendos e aportes' };
          const nomeL = (n, id) => NOMES_G[id] || cap(String(n || '').replace(/^\d+\s*/, '').toLowerCase());
          const fm = (x) => (x == null || !Number.isFinite(x) ? '–' : this.f1(x / 1e6, 1));
          const rows = M.linhas.map((x) => ({ nome: nomeL(x.linha.nome, x.linha.id), vals: x.vals, forte: /^g_(06|08|10)$/.test(x.linha.id) }));
          rows.push({ nome: 'Variação de caixa', vals: M.variacao, forte: true }, { nome: 'Saldo final', vals: M.fim, forte: true, saldo: true });
          T.fcf = { cab: [['R$ milhões'].concat(colsF.map((c) => c[0]))], semCap: true, corpo: () => rows.map((r) => [{ t: r.nome, b: r.forte }].concat(colsF.map((c) => ({ t: fm(c[1](r.vals, r.saldo)), b: r.forte })))) };
          v.saldo_ini_ano = m1(M.ini[aO >= 0 ? aO : mO]);
          const lin = (id) => M.linhas.find((x) => x.linha.id === id);
          const ponte = M.linhas.filter((x) => /^g_(01|02|04|05|07)$/.test(x.linha.id));
          const fcf = lin('g_08');
          if (fcf) {
            const pv = ponte.map((x) => Math.round((ytd(x.vals, 'r') - ytd(x.vals, 'o')) / 1e5) / 10).concat([Math.round((ytd(fcf.vals, 'r') - ytd(fcf.vals, 'o')) / 1e5) / 10]);
            S.fcf_ponte = { titulo: 'Impacto no FCF ' + 'jan–' + mesT + ', real vs. orçado (R$ milhões)', cats: ponte.map((x) => nomeL(x.linha.nome, x.linha.id)).concat(['FCF vs. orçado']), series: [{ nome: 'R$ M', vals: pv, cores: pv.map((x, q) => (q === pv.length - 1 ? '105436' : x >= 0 ? '1B8253' : 'C8412F')) }] };
            v.fcf_ano_rf = this.sinal(fcf.vals[tF] / 1e6, 1); v.fcf_ano_orc = this.sinal(fcf.vals[tO] / 1e6, 1); v.fcf_ano_dif = this.sinal((fcf.vals[tF] - fcf.vals[tO]) / 1e6, 1);
            const fy = futs.reduce((t, i) => t + fcf.vals[i], 0); v.fcf_ytg = this.sinal(fy / 1e6, 1); v.fcf_ytg_mes = futs.length ? this.sinal(fy / futs.length / 1e6, 1) : '–';
          }
          // cobertura do saldo de dezembro: meses de saídas operacionais (impostos + custos e despesas, média do ano real + forecast)
          { const imp = lin('g_02'), cd = lin('g_03'), sai = Math.abs(((imp && imp.vals[tF]) || 0) + ((cd && cd.vals[tF]) || 0)) / 12; if (sai > 0) { v.saidas_media_mes = this.f1(sai / 1e6, 1); v.cobertura_meses = this.f1(M.fim[tF] / sai, 1) + (Math.abs(M.fim[tF] / sai) >= 1.95 || Math.abs(M.fim[tF] / sai) < 0.95 ? ' meses' : ' mês'); } }
          const fin = lin('g_09'), div = lin('g_11'), d = (x) => (x ? Math.round((x.vals[tF] - x.vals[tO]) / 1e5) / 10 : null);
          const cv = [Math.round(M.fim[tO] / 1e5) / 10, d(fcf), d(fin), d(div), Math.round(M.fim[tF] / 1e5) / 10];
          S.caixa_ponte = { cats: ['Saldo final orçado', 'Fluxo de caixa livre', 'Resultado financeiro', 'Dividendos e aportes', 'Saldo final forecast'], series: [{ nome: 'R$ M', vals: cv, cores: cv.map((x, q) => (q === 0 || q === 4 ? '105436' : x >= 0 ? '1B8253' : 'C8412F')) }] };
        }
      }

      /* ---------- contábil ---------- */
      if (this._res) {
        const dre = (emp, c) => { const r = c && this._res[[emp, c.ini, c.fim, 'o'].join('|')]; return r && r.dre; };
        const tri = this._tri, Q = tri ? (() => { const [i, f] = tri.q(ano, tri.tri, mesN); return { ini: i, fim: f }; })() : null, QY = tri ? (() => { const [i, f] = tri.q(ano - 1, tri.tri, mesN); return { ini: i, fim: f }; })() : null;
        const C = [P, PY, Q, QY, Y, YY].map((c) => dre('1', c));
        const fk = (x) => (x == null || !Number.isFinite(x) ? '–' : this.f1(x / 1000, 0)), mg = (a, b) => (a && b ? pct(a / b) : '–');
        const L = [['Receita operacional líquida', (x) => fk(x.liquida)], ['Custo das unidades vendidas', (x) => fk(x.custo)], ['Lucro bruto', (x) => fk(x.bruto), true], ['Despesas com vendas', (x) => fk(x.vendas)], ['Despesas gerais e administrativas', (x) => fk(x.dga)], ['EBIT', (x) => fk(x.ebit), true], ['Equivalência patrimonial', (x) => fk(x.equiv)], ['Resultado financeiro', (x) => fk(x.financeiro)], ['IRPJ / CSLL', (x) => fk(x.imposto)], ['Lucro líquido', (x) => fk(x.liquido), true], ['Margem bruta', (x) => mg(x.bruto, x.liquida)], ['Margem líquida', (x) => mg(x.liquido, x.liquida)], ['EBITDA', (x) => fk(x.ebitda)]];
        const rotQ = (t, a) => t + 'T' + String(a).slice(2);
        T.dre = { cab: [['Moura Leite individual', P.rot, PY.rot, tri ? rotQ(tri.tri, ano) : '–', tri ? rotQ(tri.tri, ano - 1) : '–', 'Acum ' + aa, 'Acum ' + aaA]], semCap: true, corpo: () => L.map(([t, f, forte]) => [{ t, b: forte }].concat(C.map((x) => ({ t: x ? f(x) : '–', b: forte })))) };
        const y = C[4], q = C[2], qy = C[3];
        v.ml_ytd = y ? mg(y.liquido, y.liquida) : '–';
        if (tri) { v.rot_tri = rotQ(tri.tri, ano) + (Q.fim !== k2(ano, tri.tri * 3) ? ' (até ' + mesT + ')' : ''); v.rot_tri_ant = rotQ(tri.tri, ano - 1); }
        v.rl_tri = q ? m1(q.liquida) : '–'; v.ll_tri = q ? m1(q.liquido) : '–'; v.rl_tri_ant = qy ? m1(qy.liquida) : '–'; v.ll_tri_ant = qy ? m1(qy.liquido) : '–';
        const bp = (c) => { const r = c && this._res[['1', c.ini, c.fim, 'c'].join('|')]; return r && r.bp; }, b0 = bp(P), b1 = bp(PY);
        const fb = (x, f) => (x ? fk(f(x)) : '–');
        const outros = (x) => x.ativo - x.caixa - x.clientesCp - x.estoque - x.lp - x.invest;
        T.bp_ativo = { cab: [['Ativo (individual)', 'fim ' + P.rot, 'fim ' + PY.rot]], corpo: () => [['Disponível', (x) => x.caixa], ['Clientes a receber CP', (x) => x.clientesCp], ['Estoques', (x) => x.estoque], ['Realizável a longo prazo', (x) => x.lp], ['Investimentos', (x) => x.invest], ['Imobilizado e outros', outros]].map(([t, f]) => [t, fb(b0, f), fb(b1, f)]), totais: [['Total do ativo', fb(b0, (x) => x.ativo), fb(b1, (x) => x.ativo)]] };
        T.bp_passivo = { cab: [['Passivo e PL (individual)', 'fim ' + P.rot, 'fim ' + PY.rot]], corpo: () => [['Passivo circulante', (x) => x.pc], ['Passivo não circulante', (x) => x.pnc], ['Patrimônio líquido', (x) => x.pl]].map(([t, f]) => [t, fb(b0, f), fb(b1, f)]), totais: [['Total do passivo + PL', fb(b0, (x) => x.ativo), fb(b1, (x) => x.ativo)]] };
        v.bp_ativo = b0 ? m1(b0.ativo) : '–'; v.bp_carteira = b0 ? m1(b0.clientesCp + b0.lp) : '–';
        if (tri) {
          const qs = []; for (let t = 1; t <= tri.tri; t++) { const [i, f] = tri.q(ano, t, t === tri.tri ? mesN : 0); qs.push({ ini: i, fim: f, rot: rotQ(t, ano) }); }
          const spe = SPES.map(([e, nm]) => { const tr = qs.map((c) => dre(e, c)), yy = dre(e, Y), s = this._res[[e, P.ini, P.fim, 'c'].join('|')]; return { nm, tr, yy, bp: s && s.bp }; });
          T.spes = { cab: [['Lucro líquido (R$ mil)'].concat(qs.map((c) => c.rot), ['Acum ' + aa, 'Receita acum.', 'Ativo ' + mesT, 'PL ' + mesT])], semCap: true, corpo: () => spe.map((x) => [x.nm].concat(x.tr.map((d) => (d ? fk(d.liquido) : '–')), [x.yy ? fk(x.yy.liquido) : '–', x.yy ? fk(x.yy.liquida) : '–', x.bp ? fk(x.bp.ativo) : '–', x.bp ? fk(x.bp.pl) : '–'])) };
          S.spe_trimestres = { cats: qs.map((c) => c.rot), series: spe.map((x) => ({ nome: x.nm, vals: x.tr.map((d) => (d ? Math.round(d.liquido / 1000) : null)) })) };
          v.spe_lucro_ytd = m1(spe.reduce((t, x) => t + (x.yy ? x.yy.liquido : 0), 0));
        }
      }

      /* ---------- inadimplência ---------- */
      if (this.inad) {
        const f = this.fotoDoMes(P.fim), f0 = this.fotoDoMes(k2(ano - 1, mesN));
        const a = f ? this.agingDe(f) : null, a0 = f0 ? this.agingDe(f0) : null;
        v.inad_ate90 = a ? m2(a.ate90) : '–'; v.inad_ate90_n = a ? n0(a.nAte) : '–'; v.inad_acima90 = a ? m2(a.acima90) : '–'; v.inad_acima90_n = a ? n0(a.nAcima) : '–';
        v.inad_ate90_ant = a0 ? m2(a0.ate90) : '–'; v.inad_acima90_ant = a0 ? m2(a0.acima90) : '–'; v.jur_n = f ? n0(Number(f.subjudice_count)) : '–'; v.jur_pct = f && Number(f.total_value) ? pct(Number(f.subjudice_value) / Number(f.total_value)) : '–';
        const meses = []; for (let i = fimI - 12; i <= fimI; i++) meses.push(k2(Math.floor(i / 12), (i % 12) + 1));
        S.juridico_mes = { cats: meses.map((k, i) => MES[Number(k.slice(5, 7)) - 1] + (i === 0 || k.slice(5, 7) === '01' ? '/' + k.slice(2, 4) : '')), series: [{ nome: 'Valor em cobrança jurídica (R$ M)', vals: meses.map((k) => { const x = this.fotoDoMes(k); return x ? Math.round(Number(x.subjudice_value) / 1e5) / 10 : null; }) }] };
        if (f) {
          const ccs = []; (((f.data_json || {}).companies) || []).forEach((c) => (c.cost_centers || []).forEach((x) => ccs.push({ nome: B(this.nomeCc(x.id)), n: Number(x.count) || 0, v: Number(x.value) || 0 })));
          const tot = ccs.reduce((t, x) => t + x.v, 0); ccs.sort((x, y) => y.v - x.v);
          S.vencido_produto = { titulo: 'Vencido por produto (R$ M)', cats: ccs.slice(0, 7).map((x) => x.nome), series: [{ nome: 'R$ M', vals: ccs.slice(0, 7).map((x) => Math.round(x.v / 1e5) / 10) }] };
          T.vencido_produto = { cab: [['Produto (R$ milhões)', 'Parcelas vencidas', 'Valor vencido', '% do total']], corpo: (capN) => { const ok = ccs.length > capN ? ccs.slice(0, capN - 1) : ccs, resto = ccs.length > capN ? ccs.slice(capN - 1) : []; const rows = ok.map((x) => [x.nome, n0(x.n), m3(x.v), tot ? pct(x.v / tot) : '–']); if (resto.length) { const vv = resto.reduce((t, x) => t + x.v, 0); rows.push(['Demais (' + resto.length + ')', n0(resto.reduce((t, x) => t + x.n, 0)), m3(vv), tot ? pct(vv / tot) : '–']); } return rows; } };
          v.inad_top2_txt = lista(ccs.slice(0, 2).map((x) => x.nome)); v.inad_top2_pct = tot ? pct(ccs.slice(0, 2).reduce((t, x) => t + x.v, 0) / tot) : '–';
        }
      }

      /* ---------- pipeline e novos negócios ---------- */
      if (this.pipe && !this.pipe.erro) {
        const L = this.pipe.linhas.filter((l) => !/^(em andamento|lançamento|lancamento|encerrado)$/i.test(l.status) && l.etapa !== 'Descartada');
        const mlv = (l) => (l.ml != null ? (l.vgv || 0) * l.ml : 0);
        const s = L.slice().sort((a, b) => mlv(b) - mlv(a)), top = s.slice(0, 7);
        S.pipeline_terrenos = { cats: top.map((l) => (l.cidade ? titulo(l.cidade) + ' – ' : '') + l.nome), series: [{ nome: 'VGV MLDU (R$ M)', vals: top.map((l) => Math.round(mlv(l) / 1e5) / 10) }] };
        for (let i = 1; i <= 7; i++) v['pipe_temp_' + i] = top[i - 1] ? top[i - 1].temp || '–' : '';
        const porT = (t) => L.filter((l) => (t ? l.temp === t : !l.temp)).reduce((x, l) => x + mlv(l), 0);
        v.pipe_n = n0(L.length); v.pipe_quente = m1(porT('Quente')); v.pipe_morno = m1(porT('Morno')); v.pipe_frio = m1(porT('Frio')); v.pipe_semtemp = m1(porT(''));
        const etapas = ['Prospecção', 'Comitê', 'Proposta', 'Contraproposta', 'Contrato', 'PUP'];
        const cnt = (e) => L.filter((l) => l.etapa === e).length;
        S.funil_etapas = { titulo: 'Terrenos por etapa da negociação', cats: etapas.concat(['Sem etapa']), series: [{ nome: 'Terrenos', vals: etapas.map(cnt).concat([L.filter((l) => !l.etapa).length]) }] };
        v.funil_n = n0(L.length); v.funil_pup = n0(cnt('PUP')); v.funil_comite = n0(cnt('Comitê')); v.funil_prop = n0(cnt('Proposta') + cnt('Contraproposta')); v.funil_contrato = n0(cnt('Contrato'));
      }
      return { v, T, S };
    }
  });
})();
