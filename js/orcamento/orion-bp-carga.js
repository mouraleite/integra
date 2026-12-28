/* Órion › Balanço Patrimonial — carga do histórico (09/12/2026).
 * O histórico (jan/2017 até o último mês fechado no Power BI) vem de uma planilha gerada a partir do
 * painel "BALANÇO PATRIMONIAL" do Power BI, com os números lidos do próprio modelo (mesmas fórmulas).
 * Cada carga é uma VERSÃO nova: nada é apagado nem sobrescrito; a tela usa a versão marcada como ativa
 * e dá para voltar a uma anterior. A carga vale só até o último mês dela; meses fechados pelo Integra não mudam.
 * Grava: orion_config/bp_cargas ({ versoes:[...], ativa }) e bp_cargas_dados/<id>_<parte> (o conteúdo, em partes).
 * Só administrador sobe ou troca a versão. */
(function () {
  const TAM = 500000;
  const ITENS = ['A_Areas', 'A_Estoque', 'A_Carteira', 'A_Atraso', 'A_Disp', 'A_Particip', 'A_Benf',
    'P_Areas', 'P_Estoque', 'P_Carteira', 'P_Atraso', 'P_Obras', 'P_Pagar'];
  const CCV = ['A_Areas', 'A_Estoque', 'CVP_A', 'CVF_A', 'A_Atraso', 'P_Areas', 'P_Estoque', 'CVP_P', 'CVF_P', 'P_Atraso', 'P_Pagar', 'Lotes', 'Tam', 'M2', 'TamA', 'M2A'];
  const n = (v) => { const x = Number(v); return Number.isFinite(x) ? Math.round(x * 100) / 100 : 0; };
  const s = (v) => (v == null ? '' : String(v).trim());
  const mesDe = (v) => { const t = s(v); return /^\d{4}-\d{2}/.test(t) ? t.slice(0, 7) : ''; };
  const dataDe = (v) => { if (v instanceof Date) return v.toISOString().slice(0, 10); const t = s(v); return /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : t; };
  const tipo = (v) => (s(v) === 'Consolidado' ? 1 : 0);
  const cod = (v) => s(v).replace(/\.0+$/, '');

  const Carga = {
    cfg: null, versaoCfg: 0, dados: null, dadosId: '', previa: null, msg: '', ocupado: false,

    isAdm() { try { return typeof window.isCrmAdministrator === 'function' && !!window.isCrmAdministrator(window.AppState && window.AppState.currentUser); } catch (e) { return false; } },

    async lerCfg() {
      const r = await window.OrionStore.ler('bp_cargas', { versoes: [], ativa: '' });
      this.cfg = r.itens && r.itens.versoes ? r.itens : { versoes: [], ativa: '' };
      this.versaoCfg = r.versao;
      return this.cfg;
    },

    /** Conteúdo da versão ativa (ou da id pedida). Fica em memória. */
    async carregar(id) {
      if (!this.cfg) await this.lerCfg();
      const alvo = id || this.cfg.ativa;
      if (!alvo) return null;
      if (this.dados && this.dadosId === alvo) return this.dados;
      const v = this.cfg.versoes.find((x) => x.id === alvo);
      if (!v) return null;
      const B = window.OrionBanco;
      let txt = '';
      for (let p = 0; p < (Number(v.partes) || 1); p++) {
        const sp = await B.getDoc(B.doc(B.db, 'bp_cargas_dados', alvo + '_' + p));
        if (!sp || !sp.exists()) throw new Error('Falta uma parte da carga do histórico (' + (p + 1) + ' de ' + v.partes + ').');
        txt += sp.data().txt || '';
      }
      const d = JSON.parse(txt);
      if (!id || id === this.cfg.ativa) { this.dados = d; this.dadosId = alvo; }
      return d;
    },

    /** Lê a planilha "BP histórico.xlsx" e monta o conteúdo compacto. */
    ler(buf, nomeArq) {
      if (!window.XLSX) throw new Error('A biblioteca de planilhas ainda não carregou. Tente de novo em alguns segundos.');
      const wb = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: true });
      const aba = (nome, obrig) => {
        const ws = wb.Sheets[nome];
        if (!ws) { if (obrig) throw new Error('A planilha não tem a aba "' + nome + '". Use o arquivo "BP histórico.xlsx".'); return []; }
        return XLSX.utils.sheet_to_json(ws, { defval: null });
      };
      const res = aba('Resumo', true);
      if (!res.length || !('A_Areas' in res[0])) throw new Error('A aba Resumo não está no formato da carga.');
      const D = { v: 1, arquivo: nomeArq, empresas: [], cad: {}, res: [], cc: [], ob: [], cx: [], cp: [], dist: [], notas: [] };
      aba('Empresas').forEach((r) => D.empresas.push([cod(r.Id), s(r.Nome), n(r.Perc)]));
      aba('Centros de custo').forEach((r) => { const id = cod(r.Id); if (id) D.cad[id] = [s(r.Nome), cod(r.Empresa), s(r.Projeto), s(r.Categoria), r.Rateio == null ? null : n(r.Rateio), cod(r.Obra)]; });
      res.forEach((r) => { const m = mesDe(r.Mes); if (!m) return; D.res.push([m, tipo(r.Tipo), s(r.Carteira) === 'VF' ? 1 : 0, cod(r.Empresa)].concat(ITENS.map((k) => n(r[k])), [n(r.Dist), n(r.Lotes)])); });
      aba('Empreendimentos').forEach((r) => { const m = mesDe(r.Mes); if (!m) return; D.cc.push([m, tipo(r.Tipo), cod(r.Empresa), cod(r.CC)].concat(CCV.map((k) => n(r[k])))); });
      aba('Obras').forEach((r) => { const m = mesDe(r.Mes); if (m) D.ob.push([m, tipo(r.Tipo), cod(r.Empresa), cod(r.Obra), s(r.Produto), n(r.P_Obras)]); });
      // 16/12/2026: contas a pagar por tipo (Distratos, Obras, Repasse, Aquisição de áreas), como a tela Contas a Pagar do Power BI
      aba('ContasPagar').forEach((r) => { const m = mesDe(r.Mes); if (m) D.cp.push([m, tipo(r.Tipo), cod(r.Empresa), cod(r.CC), s(r.Descricao), n(r.P_Pagar)]); });
      aba('Contas').forEach((r) => { const m = mesDe(r.Mes); if (m) D.cx.push([m, tipo(r.Tipo), cod(r.Empresa), s(r.Banco), s(r.Conta), s(r.TipoConta), n(r.A_Disp)]); });
      aba('Distribuicoes').forEach((r) => D.dist.push([dataDe(r.Data), cod(r.Empresa), s(r.Plano), s(r.Credor), s(r.Documento), s(r.Titulo), s(r.Observacao), n(r.Valor), s(r.Socio)]));
      aba('Notas').forEach((r) => D.notas.push([cod(r.CC), dataDe(r.Data), s(r.Ocorrencia), s(r.Ativo), s(r.Impacto), s(r.Passivo)]));
      const meses = D.res.map((r) => r[0]).sort();
      D.de = meses[0]; D.ate = meses[meses.length - 1];
      return D;
    },

    /** Totais por mês (Individual, valor presente, todas as empresas): { 'AAAA-MM': [ativo, passivo, saldo] }. */
    totais(D) {
      const t = {};
      (D.res || []).forEach((r) => {
        if (r[1] !== 0 || r[2] !== 0) return;
        const a = r.slice(4, 11).reduce((x, y) => x + y, 0), p = r.slice(11, 17).reduce((x, y) => x + y, 0);
        const o = t[r[0]] || (t[r[0]] = [0, 0, 0]); o[0] += a; o[1] += p; o[2] += a + p;
      });
      return t;
    },

    /** Compara o arquivo novo com a versão ativa: meses com Ativo, Passivo ou Saldo diferentes (mais de R$ 1). */
    comparar(novo, atual) {
      const tn = this.totais(novo), ta = atual ? this.totais(atual) : {};
      const meses = [...new Set(Object.keys(tn).concat(Object.keys(ta)))].sort();
      return meses.map((m) => ({ m, novo: tn[m] || [0, 0, 0], atual: ta[m] || null }))
        .filter((x) => !x.atual || x.novo.some((v, i) => Math.abs(v - x.atual[i]) > 1));
    },

    async escolherArquivo(input) {
      const f = input.files && input.files[0];
      input.value = '';
      if (!f) return;
      if (!this.isAdm()) { this.msg = 'Só um administrador sobe a carga do histórico.'; return this.render(); }
      this.ocupado = true; this.msg = 'Lendo a planilha…'; this.render();
      try {
        const D = this.ler(await f.arrayBuffer(), f.name);
        const atual = await this.carregar();
        this.previa = { D, difs: this.comparar(D, atual), temAtual: !!atual };
        this.msg = '';
      } catch (e) { this.previa = null; this.msg = 'Não foi possível ler a planilha: ' + (e.message || e); }
      this.ocupado = false; this.render();
    },

    async confirmar() {
      if (!this.previa || !this.isAdm()) return;
      this.ocupado = true; this.msg = 'Gravando a nova versão…'; this.render();
      try {
        const D = this.previa.D, id = 'c' + Date.now(), txt = JSON.stringify(D), partes = Math.ceil(txt.length / TAM), B = window.OrionBanco;
        for (let p = 0; p < partes; p++) await B.setDoc(B.doc(B.db, 'bp_cargas_dados', id + '_' + p), { txt: txt.slice(p * TAM, (p + 1) * TAM) });
        await this.lerCfg();
        const quem = window.OrionStore.usuario();
        const cfg = { versoes: this.cfg.versoes.concat([{ id, arquivo: D.arquivo, de: D.de, ate: D.ate, partes, linhas: D.res.length, por: quem, em: new Date().toISOString(), mesesMudados: this.previa.difs.length }]), ativa: id };
        this.versaoCfg = await window.OrionStore.gravar('bp_cargas', cfg, this.versaoCfg);
        this.cfg = cfg; this.dados = D; this.dadosId = id; this.previa = null;
        this.msg = 'Carga gravada como versão nova. A tela já usa os números dela.';
        if (window.OrionBPApp) window.OrionBPApp.aoTrocarCarga();
      } catch (e) { this.msg = 'Não gravou: ' + (e.message || e); }
      this.ocupado = false; this.render();
    },

    cancelar() { this.previa = null; this.msg = ''; this.render(); },

    async usarVersao(id) {
      if (!this.isAdm()) return;
      const v = this.cfg.versoes.find((x) => x.id === id);
      if (!v || !confirm('Usar a versão de ' + new Date(v.em).toLocaleString('pt-BR') + ' (' + v.arquivo + ')? A versão em uso continua guardada.')) return;
      this.ocupado = true; this.msg = 'Trocando a versão…'; this.render();
      try {
        await this.lerCfg();
        const cfg = { versoes: this.cfg.versoes, ativa: id };
        this.versaoCfg = await window.OrionStore.gravar('bp_cargas', cfg, this.versaoCfg);
        this.cfg = cfg; this.dados = null; this.dadosId = '';
        await this.carregar();
        this.msg = 'A tela passou a usar a versão escolhida.';
        if (window.OrionBPApp) window.OrionBPApp.aoTrocarCarga();
      } catch (e) { this.msg = 'Não trocou: ' + (e.message || e); }
      this.ocupado = false; this.render();
    },

    render() { if (window.OrionBPApp) window.OrionBPApp.render(); },

    /** Bloco da aba "Fechamentos e carga". */
    html(esc, fmt) {
      const adm = this.isAdm(), cfg = this.cfg || { versoes: [], ativa: '' };
      const rotM = (m) => (m ? ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][Number(m.slice(5, 7)) - 1] + '/' + m.slice(2, 4) : '–');
      const vers = cfg.versoes.slice().reverse();
      const pv = this.previa;
      let previa = '';
      if (pv) {
        const linhas = pv.difs.slice(0, 400).map((x) => `<tr><td class="is-center">${rotM(x.m)}</td>${[0, 1, 2].map((i) => `<td class="is-right">${x.atual ? fmt(x.atual[i]) : '–'}</td><td class="is-right">${fmt(x.novo[i])}</td>`).join('')}</tr>`).join('');
        previa = `<div class="bp-card bp-previa">
          <h4>Conferência antes de gravar · ${esc(pv.D.arquivo)}</h4>
          <p>Período do arquivo: <b>${rotM(pv.D.de)} a ${rotM(pv.D.ate)}</b> · ${pv.D.res.length.toLocaleString('pt-BR')} linhas no resumo, ${pv.D.cc.length.toLocaleString('pt-BR')} por empreendimento, ${pv.D.dist.length.toLocaleString('pt-BR')} distribuições${pv.D.cp.length ? `, ${pv.D.cp.length.toLocaleString('pt-BR')} de contas a pagar por tipo` : ' (sem as contas a pagar por tipo: gere o arquivo de novo)'}.</p>
          <p>${!pv.temAtual ? 'Primeira carga: todos os meses entram.' : pv.difs.length ? `<b>${pv.difs.length} ${pv.difs.length === 1 ? 'mês muda' : 'meses mudam'}</b> em relação à versão em uso (Individual, valor presente, todas as empresas).` : '<b>Nada muda</b> em relação à versão em uso.'}</p>
          ${pv.difs.length ? `<div class="cc-scroll" style="max-height:320px;"><table class="cc-table bp-tab"><colgroup><col style="width:70px"></colgroup>
            <thead><tr><th class="is-center">Mês</th><th class="is-right">Ativo em uso</th><th class="is-right">Ativo novo</th><th class="is-right">Passivo em uso</th><th class="is-right">Passivo novo</th><th class="is-right">Saldo em uso</th><th class="is-right">Saldo novo</th></tr></thead>
            <tbody>${linhas}</tbody></table></div>` : ''}
          <div class="bp-barra"><button type="button" class="btn btn-primary" ${this.ocupado ? 'disabled' : ''} onclick="OrionBPCarga.confirmar()"><i data-lucide="check"></i> Gravar como versão nova</button>
          <button type="button" class="btn btn-outline" onclick="OrionBPCarga.cancelar()">Cancelar</button></div>
        </div>`;
      }
      const lista = vers.length ? vers.map((v) => `<tr class="${v.id === cfg.ativa ? 'bp-ativa' : ''}">
          <td class="is-center">${new Date(v.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td>
          <td title="${esc(v.arquivo)}">${esc(v.arquivo)}</td>
          <td class="is-center">${rotM(v.de)} a ${rotM(v.ate)}</td>
          <td class="is-center">${v.mesesMudados == null ? '–' : v.mesesMudados}</td>
          <td title="${esc(v.por)}">${esc(v.por)}</td>
          <td class="is-center">${v.id === cfg.ativa ? '<span class="bp-selo">Em uso</span>' : adm ? `<button type="button" class="btn btn-outline bp-mini" onclick="OrionBPCarga.usarVersao('${v.id}')">Usar esta</button>` : ''}</td></tr>`).join('')
        : '<tr><td colspan="6" style="text-align:center;padding:30px;white-space:normal;">Nenhuma carga do histórico ainda. Um administrador sobe o arquivo "BP histórico.xlsx".</td></tr>';
      return `<div class="bp-card">
          <h4>Carga do histórico (Power BI)</h4>
          <p>O histórico vem do painel do Power BI, mês a mês, por empresa e empreendimento, com as mesmas fórmulas. Pode ser subido <b>de novo</b> sempre que o painel for ajustado: cada carga vira uma versão nova, a anterior fica guardada e dá para voltar a ela. A carga só vale até o último mês dela; os meses fechados pelo Integra não mudam.</p>
          ${adm ? `<div class="bp-barra"><label class="btn btn-primary ${this.ocupado ? 'is-off' : ''}"><i data-lucide="upload"></i> Subir "BP histórico.xlsx"<input type="file" accept=".xlsx" style="display:none" onchange="OrionBPCarga.escolherArquivo(this)"></label></div>` : '<p class="bp-nota">Só um administrador sobe a carga.</p>'}
          ${this.msg ? `<p class="bp-msg">${esc(this.msg)}</p>` : ''}
        </div>
        ${previa}
        <div class="bp-card"><h4>Versões da carga</h4>
          <div class="cc-scroll"><table class="cc-table bp-tab"><colgroup><col style="width:120px"><col><col style="width:140px"><col style="width:110px"><col style="width:220px"><col style="width:110px"></colgroup>
          <thead><tr><th class="is-center">Subida em</th><th>Arquivo</th><th class="is-center">Período</th><th class="is-center">Meses mudados</th><th>Por</th><th class="is-center"></th></tr></thead>
          <tbody>${lista}</tbody></table></div></div>`;
    }
  };

  Carga.ITENS = ITENS; Carga.CCV = CCV;
  window.OrionBPCarga = Carga;
})();
