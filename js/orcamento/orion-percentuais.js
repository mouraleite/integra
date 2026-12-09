/* Percentuais dos empreendimentos (07/12/2026) — o cadastro da aba PERCENTUAIS do 26_11_26_PAINEL_LANDBANK_v3 (Controladoria),
 * com VERSÕES por mês de vigência: cada versão vale a partir do mês informado até a próxima. Gravar nunca apaga a versão
 * anterior; a alteração entra como versão nova. Por empreendimento: % empreendedor, % proprietário (terrenista) e % investidor,
 * e a abertura de cada lado entre os sócios (Moura Leite, OCA, SOMA/Beatriz, PR&F, Paulo, Fábio, Felipe, André e Outros).
 * "Outros" é o que sobra do lado (como na planilha). Moura Leite final = ML do lado empreendedor + ML do lado terrenista.
 * Nesta fase entra só o % resultante das áreas com cálculo por área (Madureira, Gastão, Parque Cidade II e Pirapitingui).
 * Grava em orion_config/percentuais_empreendimentos. Para outras telas: OrionPercentuais.vigente(cod, 'AAAA-MM'). */
(function () {
  const CHAVE = 'percentuais_empreendimentos';
  const SOCIOS = [['ML', 'Moura Leite'], ['OCA', 'OCA'], ['SOMA', 'SOMA / Beatriz'], ['PRF', 'PR&F'], ['PAULO', 'Paulo'], ['FABIO', 'Fábio'], ['FELIPE', 'Felipe'], ['ANDRE', 'André']];
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

  const App = {
    versoes: null, ver: 0, sel: '', draft: null, erro: '', msg: '', gravando: false,
    root() { return document.getElementById('orion-percentuais-root'); },
    esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },
    rotYm(ym) { return ym ? MES[Number(ym.slice(5, 7)) - 1] + '/' + ym.slice(0, 4) : '—'; },
    hojeYm() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); },
    p(v) { const n = Number(v) || 0; return n ? (n * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : ''; },
    lerP(txt) { const t = String(txt || '').replace(/%/g, '').replace(/\s/g, '').replace(',', '.').trim(); const n = Number(t); return t && Number.isFinite(n) ? n / 100 : 0; },

    /* ---------- amarração com o Integra (08/12/2026) ----------
     * % empreendedor e % proprietário vêm do par de centros de custo da obra no Integra (Cadastros › Centros de custo):
     * o centro da Moura Leite (% ML) e o do parceiro (% terrenista), como o Sienge rateia o recebimento. Só quando a obra
     * tem esse par; aí os dois campos ficam travados aqui. Se o Integra mudar, uma versão nova é criada sozinha, valendo a
     * partir do mês da mudança. Gastão e Terras de Itu I ficam fora (Integra e cadastro diferentes, decisão pendente). */
    PENDENTES: { '16400': 1, '15300': 1 },
    normN(t) { return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s*-\s*PARCERIA\s*$/, '').replace(/[^A-Z0-9]+/g, ' ').trim(); },
    doIntegra(l) {
      let pml = {}; try { pml = JSON.parse(localStorage.getItem('crm_centros_custo_custom') || '{}') || {}; } catch (e) { pml = {}; }
      const ccs = (window.AppState && (window.AppState.cachedCostCenters || window.AppState.costCenters)) || [];
      const pref = new Set();
      const d = String(l.cod || '').replace(/\D/g, '');
      if (/^\d{5}$/.test(String(l.cod || '').trim())) pref.add(d.slice(0, 3));
      const alvo = this.normN(l.projeto);
      if (alvo) ccs.forEach((c) => { const id = String(c && c.id || ''); if (id.length === 5 && this.normN(c.name || c.nome) === alvo) pref.add(id.slice(0, 3)); });
      for (const pr of pref) {
        const ids = Object.keys(pml).filter((k) => k.length === 5 && k.slice(0, 3) === pr);
        const base = ids.find((k) => Number(pml[k].perc_ml) > 0 && Number(pml[k].perc_ml) < 100);
        const parc = ids.find((k) => !(Number(pml[k].perc_ml) > 0) && Number(pml[k].perc_terrenista) > 0 && Number(pml[k].perc_terrenista) < 100);
        if (!base && !parc) continue;
        const emp = base ? Number(pml[base].perc_ml) / 100 : 1 - Number(pml[parc].perc_terrenista) / 100;
        const terr = parc ? Number(pml[parc].perc_terrenista) / 100 : 1 - emp;
        return { emp: Math.round(emp * 1e6) / 1e6, terr: Math.round(terr * 1e6) / 1e6, fonte: 'Centros de custo ' + [base, parc].filter(Boolean).join(' / '), pendente: !!this.PENDENTES[d.slice(0, 5)] };
      }
      return null;
    },
    travado(l) { const I = this.doIntegra(l); return I && !I.pendente ? I : null; },
    /** Copia os % do Integra para a linha; os sócios que eram o lado inteiro acompanham. */
    aplicarIntegra(l, I) {
      const lado = (k, velho, novo) => { const o = l[k] || {}; const ks = Object.keys(o).filter((x) => x !== 'OUTROS'); if (ks.length === 1 && Math.abs((Number(o[ks[0]]) || 0) - velho) < 1e-6) o[ks[0]] = novo; if (o.OUTROS != null) delete o.OUTROS; l[k] = o; };
      const e0 = Number(l.emp) || 0, t0 = Number(l.terr) || 0;
      lado('E', e0, I.emp); lado('T', t0, I.terr);
      l.emp = I.emp; l.terr = I.terr;
      const oE = this.outros(l, 'E'), oT = this.outros(l, 'T');
      if (oE > 0) l.E.OUTROS = oE; if (oT > 0) l.T.OUTROS = oT;
      l.mlFinal = this.mlFinal(l);
    },
    /** Confere a versão vigente com o Integra; se algum % travado mudou lá, grava uma versão nova a partir deste mês. */
    async sincronizar() {
      if (this._sinc) return this._sinc;
      this._sinc = (async () => {
        try {
          if (!this.versoes) await this.carregar();
          const hoje = this.versaoEm(this.hojeYm()) || this.ordenadas().slice(-1)[0];
          if (!hoje) return;
          const nova = JSON.parse(JSON.stringify(hoje)), mud = [];
          nova.linhas.forEach((l) => { const I = this.travado(l); if (I && (Math.abs((Number(l.emp) || 0) - I.emp) > 1e-6 || Math.abs((Number(l.terr) || 0) - I.terr) > 1e-6)) { mud.push(`${l.cod} ${l.projeto}: ${this.p(l.emp)}/${this.p(l.terr)} → ${this.p(I.emp)}/${this.p(I.terr)}`); this.aplicarIntegra(l, I); } });
          if (!mud.length) return;
          const r = await window.OrionStore.ler(CHAVE, []);
          Object.assign(nova, { id: 'p' + Date.now(), vigencia: this.hojeYm(), nome: 'Atualizada pelo Integra (centros de custo)', obs: mud.join(' · '), gravadoEm: new Date().toISOString(), gravadoPor: 'automático pelo Integra (' + window.OrionStore.usuario() + ')' });
          const lista = (r.itens || []).concat([nova]);
          this.ver = await window.OrionStore.gravar(CHAVE, lista, r.versao || 0);
          this.versoes = lista; this.sel = nova.id; this.msg = 'O Integra mudou percentuais travados; foi criada a versão nova a partir de ' + this.rotYm(nova.vigencia) + ': ' + mud.join(' · ');
        } catch (e) { console.warn('[Percentuais] não foi possível conferir com o Integra:', e); }
      })();
      return this._sinc;
    },
    ordenadas() { return (this.versoes || []).slice().sort((a, b) => String(a.vigencia).localeCompare(String(b.vigencia)) || String(a.gravadoEm).localeCompare(String(b.gravadoEm))); },
    /** Versão que vale no mês (a última com vigência <= mês). */
    versaoEm(ym) { const l = this.ordenadas().filter((v) => String(v.vigencia) <= ym); return l.length ? l[l.length - 1] : null; },
    anterior(v) { const l = this.ordenadas(); const i = l.findIndex((x) => x.id === v.id); return i > 0 ? l[i - 1] : null; },

    async carregar() {
      const r = await window.OrionStore.ler(CHAVE, []);
      this.versoes = Array.isArray(r.itens) ? r.itens : []; this.ver = r.versao || 0;
      return this.versoes;
    },
    async init() {
      this.render();
      try { await this.carregar(); this._sinc = null; await this.sincronizar(); const v = this.versaoEm(this.hojeYm()) || this.ordenadas().slice(-1)[0]; this.sel = v ? v.id : ''; } catch (e) { this.erro = e.message || String(e); }
      this.render();
    },
    atual() { return this.draft || (this.versoes || []).find((v) => v.id === this.sel) || null; },

    /* ---------- edição ---------- */
    novaVersao() {
      const base = this.atual();
      this.draft = JSON.parse(JSON.stringify(base || { societario: {}, linhas: [] }));
      this.draft.id = 'p' + Date.now(); this.draft.vigencia = this.hojeYm(); this.draft.nome = ''; this.draft.obs = '';
      delete this.draft.gravadoEm; delete this.draft.gravadoPor;
      this.msg = ''; this.render();
    },
    cancelar() { this.draft = null; this.render(); },
    set(i, campo, txt) { const l = this.draft.linhas[i]; if ((campo === 'emp' || campo === 'terr') && this.travado(l)) return; l[campo] = campo === 'cod' || campo === 'projeto' || campo === 'grupo' ? String(txt).trim() : this.lerP(txt); this.render(); },
    setSocio(i, lado, s, txt) { const l = this.draft.linhas[i]; l[lado] = l[lado] || {}; const v = this.lerP(txt); if (v) l[lado][s] = v; else delete l[lado][s]; this.render(); },
    setSoc(s, txt) { this.draft.societario[s] = this.lerP(txt); this.render(); },
    incluir(grupo) { this.draft.linhas.push({ grupo: grupo || '', cod: '', projeto: '', emp: 0, terr: 0, inv: 0, E: {}, T: {} }); this.render(); },
    tirar(i) { this.draft.linhas.splice(i, 1); this.render(); },
    outros(l, lado) { const tot = lado === 'E' ? Number(l.emp) || 0 : Number(l.terr) || 0; const soma = SOCIOS.reduce((s, [k]) => s + (Number((l[lado] || {})[k]) || 0), 0); const r = Math.round((tot - soma) * 1e8) / 1e8; return Math.abs(r) < 1e-7 ? 0 : r; },
    mlFinal(l) { return (Number((l.E || {}).ML) || 0) + (Number((l.T || {}).ML) || 0); },
    checa(l) {
      const msgs = [];
      const soma = (Number(l.emp) || 0) + (Number(l.terr) || 0) + (Number(l.inv) || 0);
      if (Math.abs(soma - 1) > 1e-6) msgs.push('empreendedor + proprietário + investidor = ' + this.p(soma) + '%');
      ['E', 'T'].forEach((lado) => { if (this.outros(l, lado) < -1e-7) msgs.push('sócios do lado ' + (lado === 'E' ? 'empreendedor' : 'terrenista') + ' passam do %'); });
      return msgs;
    },
    async salvar() {
      const d = this.draft;
      if (!d || this.gravando) return;
      if (!/^\d{4}-\d{2}$/.test(String(d.vigencia || ''))) { this.erro = 'Informe o mês de vigência.'; this.render(); return; }
      this.gravando = true; this.erro = ''; this.render();
      try {
        d.linhas.forEach((l) => { l.E = l.E || {}; l.T = l.T || {}; const oE = this.outros(l, 'E'), oT = this.outros(l, 'T'); if (oE > 0) l.E.OUTROS = oE; else delete l.E.OUTROS; if (oT > 0) l.T.OUTROS = oT; else delete l.T.OUTROS; l.mlFinal = this.mlFinal(l); });
        const r = await window.OrionStore.ler(CHAVE, []);
        const v = Object.assign({}, d, { nome: d.nome || 'Vigência ' + this.rotYm(d.vigencia), gravadoEm: new Date().toISOString(), gravadoPor: window.OrionStore.usuario() });
        const lista = (r.itens || []).concat([v]);
        this.ver = await window.OrionStore.gravar(CHAVE, lista, r.versao || 0);
        this.versoes = lista; this.sel = v.id; this.draft = null; this.msg = 'Versão gravada. A anterior continua guardada.';
      } catch (e) { this.erro = 'Não foi possível gravar: ' + (e.message || e); }
      this.gravando = false; this.render();
    },

    /* ---------- tela ---------- */
    render() {
      const el = this.root();
      if (!el) return;
      const v = this.atual(), ed = !!this.draft;
      const hoje = this.versaoEm(this.hojeYm());
      const ops = this.ordenadas().slice().reverse().map((x) => `<option value="${this.esc(x.id)}" ${x.id === this.sel && !ed ? 'selected' : ''}>${this.esc(this.rotYm(x.vigencia))} · ${this.esc(x.nome || '')}${hoje && x.id === hoje.id ? ' (vigente)' : ''}</option>`).join('');
      const ant = v && !ed ? this.anterior(v) : null;
      const antMap = {}; if (ant) ant.linhas.forEach((l) => { antMap[l.cod + '|' + l.projeto] = l; });
      const dif = (l, get) => { if (!ant) return ''; const a = antMap[l.cod + '|' + l.projeto]; if (!a) return ' mfp-novo'; return Math.abs((get(a) || 0) - (get(l) || 0)) > 1e-9 ? ' mfp-dif' : ''; };
      const tip = (l, get) => { if (!ant) return ''; const a = antMap[l.cod + '|' + l.projeto]; return a && Math.abs((get(a) || 0) - (get(l) || 0)) > 1e-9 ? ` title="antes: ${this.p(get(a)) || '0'}%"` : ''; };
      const cel = (i, l, get, campo, lado, s) => {
        const val = get(l);
        if (campo === 'emp' || campo === 'terr') {
          const I = this.doIntegra(l);
          if (I && !I.pendente) return `<td class="mfp-trava${ed ? '' : dif(l, get)}" title="Vem do Integra (${this.esc(I.fonte)}). Para mudar, altere lá: a versão nova é criada sozinha.">🔒 ${this.p(val)}</td>`;
          if (I && I.pendente && !ed) return `<td class="${dif(l, get).trim()}" title="Integra: ${this.p(campo === 'emp' ? I.emp : I.terr)}% (${this.esc(I.fonte)}). Diferente do cadastro: decisão pendente.">${this.p(val)} ⚠</td>`;
        }
        if (!ed) return `<td class="${dif(l, get).trim()}"${tip(l, get)}>${this.p(val)}</td>`;
        const on = lado ? `OrionPercentuaisApp.setSocio(${i},'${lado}','${s}',this.value)` : `OrionPercentuaisApp.set(${i},'${campo}',this.value)`;
        return `<td><input class="mfp-in" value="${this.p(val)}" onchange="${on}"></td>`;
      };
      let grupo = null, corpo = '';
      (v ? v.linhas : []).forEach((l, i) => {
        if (l.grupo !== grupo) { grupo = l.grupo; corpo += `<tr class="mfp-grupo"><td colspan="${7 + SOCIOS.length * 2 + 2}">${this.esc(grupo || 'Sem grupo')}${ed ? ` <button type="button" class="com-link" onclick="OrionPercentuaisApp.incluir('${this.esc(grupo).replace(/'/g, "\\'")}')">+ incluir neste grupo</button>` : ''}</td></tr>`; }
        const ck = this.checa(l), oE = this.outros(l, 'E'), oT = this.outros(l, 'T');
        corpo += `<tr>${ed ? `<td><input class="mfp-in mfp-cod" value="${this.esc(l.cod)}" onchange="OrionPercentuaisApp.set(${i},'cod',this.value)"></td><td class="l"><input class="mfp-in mfp-proj" value="${this.esc(l.projeto)}" onchange="OrionPercentuaisApp.set(${i},'projeto',this.value)"></td>` : `<td class="l"><b>${this.esc(l.cod)}</b></td><td class="l mfp-proj-t">${this.esc(l.projeto)}</td>`}
          ${cel(i, l, (x) => x.emp, 'emp')}${cel(i, l, (x) => x.terr, 'terr')}${cel(i, l, (x) => x.inv, 'inv')}
          ${SOCIOS.map(([s]) => cel(i, l, (x) => (x.E || {})[s], null, 'E', s)).join('')}<td class="mfp-out">${this.p(oE)}</td>
          ${SOCIOS.map(([s]) => cel(i, l, (x) => (x.T || {})[s], null, 'T', s)).join('')}<td class="mfp-out">${this.p(oT)}</td>
          <td class="mfp-final${dif(l, (x) => this.mlFinal(x))}">${this.p(this.mlFinal(l))}</td>
          <td class="l">${ck.length ? `<span class="mfp-alerta" title="${this.esc(ck.join(' · '))}">⚠ ${this.esc(ck[0])}</span>` : '<span class="mfp-ok">✓</span>'}${ed ? ` <button type="button" class="com-link" onclick="OrionPercentuaisApp.tirar(${i})">tirar</button>` : ''}</td></tr>`;
      });
      const soc = v ? v.societario || {} : {};
      const socRow = SOCIOS.filter(([s]) => s !== 'ML').map(([s, n]) => `<label>${this.esc(n)}${ed ? `<input class="mfp-in" value="${this.p(soc[s])}" onchange="OrionPercentuaisApp.setSoc('${s}',this.value)">` : `<b>${this.p(soc[s]) || '—'}%</b>`}</label>`).join('');
      const cabS = SOCIOS.map(([, n]) => `<th>${this.esc(n)}</th>`).join('') + '<th>Outros</th>';
      el.innerHTML = `<div class="mf">
        <div class="mf-head"><h2>Percentuais dos empreendimentos</h2><p>Divisão de cada projeto entre empreendedor, proprietário (terrenista) e investidor, e a abertura entre os sócios. Cada versão vale a partir do mês de vigência até a próxima; gravar cria uma versão nova e a anterior fica guardada. 🔒 = vem do Integra (par de centros de custo da obra em Cadastros › Centros de custo) e não se edita aqui; quando muda lá, a versão nova é criada sozinha, a partir do mês da mudança. ⚠ = Integra e cadastro diferentes, decisão pendente (Gastão e Terras de Itu I).</p></div>
        <div class="mf-barra">
          <label>Versão<select class="idx-select" ${ed ? 'disabled' : ''} onchange="OrionPercentuaisApp.sel=this.value;OrionPercentuaisApp.render()">${ed ? '<option>Nova versão (não gravada)</option>' : ops || '<option>Nenhuma versão</option>'}</select></label>
          ${ed ? `<label>Vale a partir de<input type="month" class="idx-input" style="height:40px" value="${this.esc(this.draft.vigencia)}" onchange="OrionPercentuaisApp.draft.vigencia=this.value"></label>
            <label>Nome da versão<input class="idx-input" style="height:40px;width:240px" placeholder="ex.: Revisão Terras de Itu" value="${this.esc(this.draft.nome)}" oninput="OrionPercentuaisApp.draft.nome=this.value"></label>` : v ? `<div class="mfp-info">Vale a partir de <b>${this.rotYm(v.vigencia)}</b>${v.gravadoPor ? ' · gravada por ' + this.esc(v.gravadoPor) : ''}${v.gravadoEm ? ' em ' + new Date(v.gravadoEm).toLocaleDateString('pt-BR') : ''}${ant ? ` · <span class="mfp-dif-leg">em amarelo</span> o que mudou desde ${this.rotYm(ant.vigencia)} (passe o mouse para ver o valor anterior)` : ''}</div>` : ''}
          <span class="mf-gap"></span>
          ${ed ? `<button type="button" class="btn btn-secondary" style="height:40px" onclick="OrionPercentuaisApp.incluir('')">+ Incluir projeto</button><button type="button" class="btn btn-secondary" style="height:40px" onclick="OrionPercentuaisApp.cancelar()">Cancelar</button><button type="button" class="btn btn-primary" style="height:40px" ${this.gravando ? 'disabled' : ''} onclick="OrionPercentuaisApp.salvar()">${this.gravando ? 'Gravando…' : 'Gravar versão'}</button>`
            : `<button type="button" class="btn btn-primary" style="height:40px" onclick="OrionPercentuaisApp.novaVersao()">${v ? 'Nova versão (a partir desta)' : 'Criar a primeira versão'}</button>`}
        </div>
        ${this.erro ? `<div class="mf-card mf-erro">${this.esc(this.erro)}</div>` : ''}${this.msg ? `<div class="mf-card" style="color:#105436">${this.esc(this.msg)}</div>` : ''}
        ${v ? `<div class="mf-card"><h3>% societário (participação de cada sócio na holding)</h3><p>Usado para abrir o lado terrenista das áreas próprias.</p><div class="mfp-soc">${socRow}</div></div>
        <div class="mf-card"><p>Percentuais em %. "Outros" é o que sobra de cada lado. Moura Leite final = Moura Leite empreendedor + Moura Leite terrenista.${ed ? ' Digite os percentuais (ex.: 57 ou 35,541).' : ''}</p>
          <div class="mf-scroll"><table class="cc-table mf-tab mfp-tab"><thead>
            <tr><th colspan="5"></th><th colspan="${SOCIOS.length + 1}" class="mfp-lado">EMPREENDEDOR</th><th colspan="${SOCIOS.length + 1}" class="mfp-lado mfp-lado-t">TERRENISTA</th><th colspan="2"></th></tr>
            <tr><th class="l">Cód.</th><th class="l">Projeto</th><th>Empreend.</th><th>Proprietário</th><th>Investidor</th>${cabS}${cabS}<th>Moura Leite final</th><th class="l">Conferência</th></tr></thead>
            <tbody>${corpo || `<tr><td colspan="30">Nenhum projeto.</td></tr>`}</tbody></table></div></div>` : '<div class="mf-card"><p>Nenhuma versão gravada.</p></div>'}
      </div>`;
    }
  };

  window.OrionPercentuaisApp = App;
  /** Para outras telas: percentuais de um projeto (código do centro de custo) no mês 'AAAA-MM' (padrão: mês atual). */
  window.OrionPercentuais = {
    async versoes() { return App.versoes || App.carregar(); },
    /** Versão inteira vigente no mês (padrão: mês atual): { vigencia, nome, linhas }. Usada só pela Modelagem Financeira. */
    async versaoVigente(ym) { await this.versoes(); await App.sincronizar(); return App.versaoEm(ym || App.hojeYm()) || null; },
    async vigente(cod, ym) {
      await this.versoes();
      const v = App.versaoEm(ym || App.hojeYm());
      return v ? v.linhas.filter((l) => String(l.cod) === String(cod)) : [];
    }
  };
  document.addEventListener('tabChanged', (e) => { if (e.detail === 'orion-percentuais') App.init(); });
})();
