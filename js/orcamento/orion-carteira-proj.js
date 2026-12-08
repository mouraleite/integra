/* Órion › Modelagem Financeira › Carteira de recebíveis (07/12/2026).
 * Projeta o recebimento da carteira existente de cada empresa a partir do Sienge, com a mesma regra do T_Carteira /
 * T_Macro da Controladoria:
 *  - parcelas em aberto (saldo atual > 0) de contratos (documento CT), com vencimento de hoje em diante;
 *    parcelas já vencidas e não pagas ficam fora (como no T_Carteira);
 *  - o saldo atual do Sienge já vem corrigido até hoje; daqui para frente, no mês de aniversário do contrato (mês da
 *    data-base da parcela), o fator de correção é multiplicado por (1 + soma das 12 taxas mensais do índice), com a janela
 *    terminando 2 meses antes do aniversário no IPCA e no IPC-DI e 1 mês antes no IGP-M (regra do T_Macro, aba Fatores);
 *  - taxas mensais: realizadas pelo Banco Central (SGS) até o último mês publicado; depois, a projeção anual do Focus do ano
 *    (IPCA e IGP-M) e, sem Focus, o índice projetado cadastrado em Configurações › Premissas (% a.a.), convertidos em mensal;
 *    contrato sem índice (REAL) não corrige.
 * Parte da empresa: % ML de cada centro de custo (Cadastros › Centros de custo); o resto é do parceiro (repasse). Título no
 * centro do parceiro: rateado como o Sienge rateia o recebimento (100% − % terrenista do centro).
 * Não grava nada: o resumo de cada empresa fica guardado neste navegador por 24 horas. */
(function () {
  const IDX = { 0: 'REAL', 1: 'IGP-M', 5: 'IGP-M', 6: 'IGP-M', 7: 'IGP-M', 4: 'IPC-DI', 8: 'IPC-DI', 9: 'IPCA', 14: 'IPCA', 13: 'INCC' };
  const SGS = { 'IPCA': 433, 'IGP-M': 189, 'IPC-DI': 191, 'INCC': 192 };
  const DEFASAGEM = { 'IPCA': 2, 'IPC-DI': 2, 'IGP-M': 1, 'INCC': 1, 'REAL': 0 };
  const CACHE = 'mf_carteira_v2_';
  const ATE = 2060;

  const ym = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  const addM = (k, n) => { const d = new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1 + n, 1); return ym(d); };
  const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

  const P = {
    nomeIndice(id) { return IDX[Number(id)] || 'REAL'; },

    /** Lê uma faixa de vencimentos; se o Sienge recusar por tamanho (507) ou demorar demais, divide a faixa ao meio. */
    async faixa(emp, ini, fim, prof) {
      const ep = `/bulk-data/v1/customer-extract-history?startDueDate=${ini}&endDueDate=${fim}&companyId=${encodeURIComponent(emp)}`
        + '&documentsId=CT&includeRemadeInstallments=false&includeCanceledInstallments=false&includeRevokedInstallments=false&includeRenegotiatedDischarge=false';
      for (let t = 0; t < 5; t++) {
        try { const r = await window.siengeFetchWithRetry(ep, 1); return (r && r.data) || (Array.isArray(r) ? r : []); }
        catch (e) {
          const st = Number(e && e.status);
          const grande = st === 507 || st === 504 || st === 413 || /timeout|tempo/i.test(String(e && e.message));
          if (grande && ini < fim && (prof || 0) < 8) {
            const a = new Date(ini + 'T12:00:00'), b = new Date(fim + 'T12:00:00');
            const meio = new Date(a.getTime() + Math.floor((b - a) / 2)), prox = new Date(meio.getTime() + 864e5);
            const L = await this.faixa(emp, ini, iso(meio), (prof || 0) + 1);
            const R = await this.faixa(emp, iso(prox), fim, (prof || 0) + 1);
            return L.concat(R);
          }
          if (st === 429 || st >= 500 || !st) { await new Promise((r) => setTimeout(r, 3000 * (t + 1))); continue; }
          throw e;
        }
      }
      throw new Error('o Sienge não respondeu a carteira da empresa ' + emp);
    },

    /** Resumo da carteira em aberto de uma empresa: por mês de vencimento × índice × mês de aniversário (reais). */
    async lerEmpresa(emp, forcar) {
      const chave = CACHE + emp;
      if (!forcar) {
        try { const c = JSON.parse(localStorage.getItem(chave) || 'null'); if (c && Date.now() - c.em < 864e5) return c; } catch (e) { /* lê de novo */ }
      }
      const hoje = new Date(), ini = iso(hoje);
      const blocos = [];
      for (let a = hoje.getFullYear(); a <= ATE; a += 4) blocos.push([a === hoje.getFullYear() ? ini : a + '-01-01', Math.min(a + 3, ATE) + '-12-31']);
      const meses = {}, ccs = {}; let parcelas = 0, contratos = new Set(), semAniv = 0;
      for (const [s, f] of blocos) {
        const lista = await this.faixa(emp, s, f, 0);
        lista.forEach((it) => {
          const bills = (it && (it.billsReceivable || it.bills)) || (it && it.installments ? [it] : []);
          bills.forEach((b) => {
            const cc = b && b.costCenter ? String(b.costCenter.id) : '';
            (b.installments || []).forEach((i) => {
              const due = String(i.dueDate || '').slice(0, 10), v = Number(i.currentBalance);
              if (!due || due < ini || !(v > 0.009)) return;
              const ind = i.annualCorrection === false ? 'REAL' : this.nomeIndice(i.indexerId);
              let an = Number(String(i.baseDate || '').slice(5, 7));
              if (!an) { an = Number(due.slice(5, 7)); semAniv++; }
              const k = due.slice(0, 7), g = ind + '|' + an + '|' + cc;
              const m = meses[k] || (meses[k] = {});
              m[g] = Math.round(((m[g] || 0) + v) * 100) / 100;
              ccs[cc] = (ccs[cc] || 0) + v;
              parcelas++; contratos.add(String(b.billReceivableId));
            });
          });
        });
      }
      const out = { emp: String(emp), em: Date.now(), dataBase: ini, meses, ccs, parcelas, contratos: contratos.size, semAniv };
      try { localStorage.setItem(chave, JSON.stringify(out)); } catch (e) { /* sem espaço: segue sem guardar */ }
      return out;
    },

    /** Taxas mensais por índice (fração), do mês mais antigo da janela até dez/ATE. */
    async taxas() {
      if (this._taxas) return this._taxas;
      const D = window.IndexadoresDados;
      const hoje = new Date(), ini = '01/01/' + (hoje.getFullYear() - 2);
      let prem = [];
      try { prem = ((await window.OrionStore.ler('indices_projetados', [])).itens) || []; } catch (e) { /* sem premissas */ }
      const premAA = (nome) => {
        const p = prem.find((x) => String(x.index_type).toUpperCase().replace(/\s/g, '') === nome.replace(/\s/g, '') && x.tipo_unidade === '% a.a.' && Number.isFinite(Number(x.valor)));
        return p ? { v: Number(p.valor), fonte: 'premissa "' + String(p.nome).trim() + '" (' + Number(p.valor).toLocaleString('pt-BR') + '% a.a.)' } : null;
      };
      const res = { serie: {}, fonte: {} };
      for (const nome of Object.keys(SGS)) {
        const s = {}, fonte = { real: '', proj: {} };
        let ult = '';
        try {
          const lista = (D && (await D.serie(SGS[nome], ini))) || [];
          lista.forEach((r) => { const p = String(r.data || '').split('/'); if (p.length === 3) { const k = p[2] + '-' + p[1]; s[k] = Number(String(r.valor).replace(',', '.')) / 100; if (k > ult) ult = k; } });
        } catch (e) { /* sem série realizada */ }
        fonte.real = ult ? 'Banco Central (SGS ' + SGS[nome] + ') até ' + ult.slice(5) + '/' + ult.slice(0, 4) : 'sem série do Banco Central';
        const focusDe = {};
        if (D && D.focusNome(nome)) {
          try { const j = await D.json([`/api/bcb-sgs?focus=${encodeURIComponent(D.focusNome(nome))}`]); for (let a = hoje.getFullYear(); a <= hoje.getFullYear() + 5; a++) { const f = j && D.focusDoAno(j, a); if (f) focusDe[a] = f.mediana; } } catch (e) { /* sem Focus */ }
        }
        const pm = premAA(nome) || premAA('IPCA');
        let k = addM(ult || ym(hoje), 1);
        while (k <= ATE + '-12') {
          const a = Number(k.slice(0, 4));
          const anual = focusDe[a] != null ? focusDe[a] : pm ? pm.v : null;
          if (!fonte.proj[a]) fonte.proj[a] = focusDe[a] != null ? 'Focus ' + a + ' (' + focusDe[a].toLocaleString('pt-BR') + '% a.a.)' : pm ? pm.fonte + (premAA(nome) ? '' : ', do IPCA') : 'sem projeção (zero)';
          s[k] = anual == null ? 0 : Math.pow(1 + anual / 100, 1 / 12) - 1;
          k = addM(k, 1);
        }
        res.serie[nome] = s; res.fonte[nome] = fonte;
      }
      res.serie.REAL = {};
      this._taxas = res;
      return res;
    },

    /** Fator de correção acumulado (1 no mês de hoje) por índice × aniversário, mês a mês até dez/ATE. */
    fatores(tx, grupos, desde) {
      const F = {};
      grupos.forEach((g) => {
        const [ind, an] = g.split('|'), s = tx.serie[ind] || {}, lag = DEFASAGEM[ind] || 0;
        const chave = ind + '|' + an;
        if (F[chave]) { F[g] = F[chave]; return; }
        const f = {}; let fat = 1, k = desde;
        while (k <= ATE + '-12') {
          if (ind !== 'REAL' && Number(k.slice(5, 7)) === Number(an) && k !== desde) {
            const fimJ = addM(k, -lag); let soma = 0;
            for (let i = 0; i < 12; i++) soma += s[addM(fimJ, -i)] || 0;
            fat *= 1 + soma;
          }
          f[k] = fat; k = addM(k, 1);
        }
        F[g] = f; F[chave] = f;
      });
      return F;
    },

    /** % da empresa em cada centro de custo (Cadastros › Centros de custo, campo % ML). Sem cadastro: 100%. */
    percCc(cc) {
      if (!this._pml) { try { this._pml = JSON.parse(localStorage.getItem('crm_centros_custo_custom') || '{}') || {}; } catch (e) { this._pml = {}; } }
      const x = this._pml[cc] || this._pml[String(cc)];
      const p = x && x.perc_ml !== '' && x.perc_ml != null ? Number(x.perc_ml) : NaN;
      if (!(Number.isFinite(p) && p >= 0 && p <= 100)) return { p: 1, cad: false };
      if (p > 0) return { p: p / 100, cad: true };
      // Centro de custo do parceiro (% ML 0): o título em aberto vem com o centro do parceiro, mas o Sienge reparte cada
      // recebimento entre o par pelos percentuais da parceria (ex.: Taguaí 75% no 17701 e 25% no 17702). A empresa fica
      // com 100% − % terrenista do centro; sem esse %, 100% − % ML do outro centro da mesma obra. Sem nenhum dos dois: 0%.
      let t = Number(x.perc_terrenista);
      if (!(t > 0 && t < 100)) {
        const ob = String(cc).slice(0, 3);
        const base = Object.entries(this._pml).find(([k, y]) => k.length === 5 && k.slice(0, 3) === ob && k !== String(cc) && Number(y.perc_ml) > 0 && Number(y.perc_ml) < 100);
        t = base ? 100 - Number(base[1].perc_ml) : NaN;
      }
      return t > 0 && t < 100 ? { p: 1 - t / 100, cad: true, rateio: true } : { p: 0, cad: true };
    },
    /** Projeção por ano: face (saldo de hoje), correção, total e parte da empresa (spe), em reais. */
    projetar(c, tx) {
      const grupos = [...new Set(Object.values(c.meses).flatMap((m) => Object.keys(m)))];
      const desde = c.dataBase.slice(0, 7);
      const F = this.fatores(tx, grupos, desde);
      const anos = {}, mensal = {}, porInd = {}, porCc = {};
      Object.keys(c.meses).sort().forEach((k) => {
        const a = k.slice(0, 4), A = anos[a] || (anos[a] = { face: 0, cor: 0, spe: 0 });
        const M = mensal[k] || (mensal[k] = { face: 0, cor: 0, spe: 0 });
        Object.entries(c.meses[k]).forEach(([g, v]) => {
          const fat = (F[g] && F[g][k]) || 1, cor = v * (fat - 1);
          const parts = g.split('|'), ind = parts[0], cc = parts[2] || '';
          const pc = this.percCc(cc), spe = (v + cor) * pc.p;
          A.face += v; A.cor += cor; A.spe += spe; M.face += v; M.cor += cor; M.spe += spe;
          porInd[ind] = (porInd[ind] || 0) + v;
          const o = porCc[cc] || (porCc[cc] = { v: 0, p: pc.p, cad: pc.cad }); o.v += v;
        });
      });
      return { anos, mensal, porInd, porCc };
    }
  };

  window.OrionCarteiraProj = P;
})();
