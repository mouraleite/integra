/* Órion › Modelagem Financeira › Premissas do caixa (21/12/2026).
 * Os valores que o Caixa projetado usava digitados nos arquivos M_ de 07/12/2026 passam a ser um cadastro com versões,
 * para a Modelagem não depender de planilha nova:
 *  - dividendos pagos pela Moura Leite à OCA e à SOMA (a PR&F recebe o mesmo valor da SOMA);
 *  - dividendos recebidos das investidas sem modelo (Loteadora Ypês IV e Mirante dos Ramos);
 *  - % do repasse do Taguaí que fica com a Moura Leite;
 *  - correção anual das despesas na projeção (vazio = a de cada arquivo M_).
 * Cada versão vale a partir do mês informado ("desde") até a próxima; gravar nunca apaga a anterior.
 * Grava em orion_config/modelagem_premissas (OrionStore): itens = [{ id, nome, desde, em, por, motivo, corr, taguai,
 * series: { oca: { 'AAAA-MM': centavos }, soma, ypes, mirante } }]. Sem versão gravada valem os números dos arquivos M_. */
(function () {
  const A = window.OrionModelagemApp;
  if (!A) return;
  const CHAVE = 'modelagem_premissas';
  const SERIES = [
    ['oca', 'Dividendos pagos à OCA', -1],
    ['soma', 'Dividendos pagos à SOMA (a PR&F recebe o mesmo valor)', -1],
    ['ypes', 'Dividendos recebidos da Loteadora Ypês IV', 1],
    ['mirante', 'Dividendos recebidos do Mirante dos Ramos', 1]
  ];
  const pad = (n) => String(n).padStart(2, '0');
  const hojeYm = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  /** Versão inicial: os valores dos arquivos M_ de 07/12/2026 (em reais), como o caixa usava. */
  const doArquivo = () => {
    const P = A.PAR_ML || {}, series = {};
    SERIES.forEach(([k]) => { series[k] = Object.assign({}, P[k] || {}); });
    return { id: 'arquivo', nome: 'Valores dos arquivos M_ de 07/12/2026', desde: '2026-12', corr: null, taguai: P.taguaiRepasse == null ? 0.25 : P.taguaiRepasse, series, arquivo: true };
  };
  const paraReais = (it) => { const series = {}; SERIES.forEach(([k]) => { series[k] = {}; Object.entries((it.series || {})[k] || {}).forEach(([m, c]) => { series[k][m] = (Number(c) || 0) / 100; }); }); return Object.assign({}, it, { series }); };

  Object.assign(A, {
    prem: null,
    premEd: null,
    async carregarPremissas() {
      if (this.prem && (this.prem.lendo || this.prem.pronto)) return;
      this.prem = { lendo: true };
      try {
        const r = await window.OrionStore.ler(CHAVE, []);
        const itens = (r.itens || []).filter((x) => x && !x.excluido).map(paraReais).sort((a, b) => String(a.desde).localeCompare(String(b.desde)) || String(a.em || '').localeCompare(String(b.em || '')));
        this.prem = { pronto: true, itens, versao: r.versao || 0, bruto: r.itens || [] };
      } catch (e) { this.prem = { pronto: true, erro: e.message || String(e) }; }
      this.render();
    },
    /** Versão que vale no mês (a de "desde" mais recente até o mês); sem versão gravada, a dos arquivos M_. */
    premissaEm(k) {
      const L = (this.prem && this.prem.itens) || [];
      let v = null;
      L.forEach((x) => { if (String(x.desde) <= k) v = x; });
      if (!v && L.length && k >= L[0].desde) v = L[0];
      return v || doArquivo();
    },
    mlValor(serie, k) { const v = this.premissaEm(k); return Number(((v.series || {})[serie] || {})[k]) || 0; },
    taguaiRepasse(k) { const v = this.premissaEm(k); return v.taguai == null ? 0.25 : Number(v.taguai); },
    /** Correção das despesas: a da premissa vigente no início da projeção; vazia = a do arquivo M_ da empresa. */
    corrDespesas(doArq) { const k = this.ponte && this.ponte.kProj ? this.ponte.kProj : hojeYm(); const v = this.premissaEm(k); return v.corr == null || v.corr === '' ? doArq : Number(v.corr); },

    /* ---------- tela (no alto da aba Caixa projetado) ---------- */
    htmlPremCaixa() {
      const P = this.prem;
      if (!P || !P.pronto) return '';
      if (P.erro) return `<div class="mf-card mf-erro">Premissas do caixa: ${this.esc(P.erro)}</div>`;
      if (this.premEd) return this.htmlPremCaixaEd();
      const adm = this.ehAdmin();
      const k0 = this.ponte && this.ponte.kProj ? this.ponte.kProj : hojeYm();
      const vig = this.premissaEm(k0);
      const anos = []; for (let a = Number(k0.slice(0, 4)); a <= 2043; a++) anos.push(String(a));
      const somaAno = (serie, a) => { let t = 0; for (let m = 1; m <= 12; m++) { const k = a + '-' + pad(m); t += this.mlValor(serie, k); } return t; };
      const linhas = SERIES.map(([k, t, s]) => `<tr><td class="l">${t}</td>${anos.map((a) => { const x = somaAno(k, a) * s; return `<td class="${x < 0 ? 'mf-neg' : ''}">${x ? this.fv(x) : '–'}</td>`; }).join('')}</tr>`).join('');
      const hist = P.itens.slice().reverse().map((x) => `<li><b>${this.esc(x.nome || 'Versão')}</b> · vale desde ${this.esc(MESES[Number(x.desde.slice(5)) - 1] + '/' + x.desde.slice(0, 4))} · gravada por ${this.esc(x.por || '–')} em ${this.esc(String(x.em || '').slice(0, 10).split('-').reverse().join('/'))}${x.motivo ? ' · ' + this.esc(x.motivo) : ''}</li>`).join('');
      return `<div class="mf-card"><details ${this._premAberto ? 'open' : ''} ontoggle="OrionModelagemApp._premAberto=this.open"><summary><b>Premissas do caixa</b> · em uso: ${this.esc(vig.nome)}${vig.arquivo ? ' (ainda não gravada no cadastro)' : ''} · repasse do Taguaí para a Moura Leite ${(this.taguaiRepasse(k0) * 100).toLocaleString('pt-BR')}% · correção das despesas: ${vig.corr == null || vig.corr === '' ? 'a de cada arquivo M_' : (Number(vig.corr) * 100).toLocaleString('pt-BR') + '% a.a.'}</summary>
        <p>Valores que a projeção usa na Moura Leite e que não vêm do Sienge nem das viabilidades. Cada versão vale a partir do mês informado; gravar nunca apaga a anterior. Soma por ano, em ${this.unid === 'mi' ? 'R$ milhões' : 'R$ mil'} (saída com sinal negativo).</p>
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Premissa</th>${anos.map((a) => `<th>${a}</th>`).join('')}</tr></thead><tbody>${linhas}</tbody></table></div>
        ${hist ? `<p style="margin-top:8px">Versões gravadas:</p><ul>${hist}</ul>` : '<p style="margin-top:8px">Nenhuma versão gravada: valem os números dos arquivos M_ de 07/12/2026.</p>'}
        ${adm ? `<p><button type="button" class="btn btn-secondary mf-btn" onclick="OrionModelagemApp.premEditar()"><i data-lucide="pencil"></i> Nova versão das premissas</button></p>` : ''}
      </details></div>`;
    },
    premEditar() {
      const k0 = this.ponte && this.ponte.kProj ? this.ponte.kProj : hojeYm();
      const base = this.premissaEm(k0), series = {};
      SERIES.forEach(([k]) => { series[k] = Object.assign({}, (base.series || {})[k] || {}); });
      this.premEd = { serie: 'oca', ano: k0.slice(0, 4), desde: hojeYm(), nome: '', motivo: '', corr: base.corr == null ? '' : String(Number(base.corr) * 100).replace('.', ','), taguai: String(Number(base.taguai == null ? 0.25 : base.taguai) * 100).replace('.', ','), series, msg: '' };
      this._premAberto = true;
      this.render();
    },
    premSet(campo, valor) { if (!this.premEd) return; this.premEd[campo] = valor; if (campo === 'serie' || campo === 'ano') this.render(); },
    premValor(k, valor) {
      const E = this.premEd; if (!E) return;
      const t = String(valor || '').trim().replace(/\./g, '').replace(',', '.');
      const n = t === '' ? 0 : Number(t);
      if (!Number.isFinite(n)) { E.msg = 'Valor inválido em ' + k + ': digite só números.'; this.render(); return; }
      E.series[E.serie][k] = Math.abs(n);
      E.msg = '';
    },
    premCancelar() { this.premEd = null; this.render(); },
    htmlPremCaixaEd() {
      const E = this.premEd;
      const anos = []; for (let a = Number(hojeYm().slice(0, 4)); a <= 2043; a++) anos.push(String(a));
      const fmt = (x) => (x ? Number(x).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');
      const grade = anos.map((a) => `<tr><td class="l"><b>${a}</b></td>${MESES.map((m, i) => { const k = a + '-' + pad(i + 1); return `<td><input class="mfp-in" style="width:96px;text-align:right" value="${fmt(E.series[E.serie][k])}" onchange="OrionModelagemApp.premValor('${k}',this.value)"></td>`; }).join('')}</tr>`).join('');
      return `<div class="mf-card"><h3>Nova versão das premissas do caixa</h3>
        <p>Parte da versão em uso. Valores em R$ (positivos; a tela já sabe o que é saída e o que é entrada). Nada é gravado até clicar em Gravar.</p>
        <div class="mf-barra" style="flex-wrap:wrap">
          <label>Vale a partir de<input type="month" class="mfp-in" value="${this.esc(E.desde)}" onchange="OrionModelagemApp.premSet('desde',this.value)"></label>
          <label>Nome da versão<input class="mfp-in" style="width:260px" value="${this.esc(E.nome)}" placeholder="ex.: Dividendos revistos em jan/27" oninput="OrionModelagemApp.premSet('nome',this.value)"></label>
          <label>Repasse do Taguaí para a Moura Leite (%)<input class="mfp-in" style="width:90px" value="${this.esc(E.taguai)}" oninput="OrionModelagemApp.premSet('taguai',this.value)"></label>
          <label>Correção anual das despesas (%; vazio = a de cada arquivo M_)<input class="mfp-in" style="width:90px" value="${this.esc(E.corr)}" oninput="OrionModelagemApp.premSet('corr',this.value)"></label>
        </div>
        <div class="mf-barra"><label>Premissa<select class="idx-select" onchange="OrionModelagemApp.premSet('serie',this.value)">${SERIES.map(([k, t]) => `<option value="${k}" ${k === E.serie ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Ano</th>${MESES.map((m) => `<th>${m}</th>`).join('')}</tr></thead><tbody>${grade}</tbody></table></div>
        <div class="mf-barra" style="margin-top:8px"><label>Motivo (obrigatório)<input class="mfp-in" style="width:420px" value="${this.esc(E.motivo)}" oninput="OrionModelagemApp.premSet('motivo',this.value)"></label>
          <button type="button" class="btn btn-primary mf-btn" onclick="OrionModelagemApp.premGravar()"><i data-lucide="save"></i> Gravar nova versão</button>
          <button type="button" class="btn btn-outline mf-btn" onclick="OrionModelagemApp.premCancelar()">Cancelar</button>
          ${E.msg ? `<b class="mf-neg">${this.esc(E.msg)}</b>` : ''}</div></div>`;
    },
    async premGravar() {
      const E = this.premEd; if (!E) return;
      if (!this.ehAdmin()) { E.msg = 'Só administrador grava as premissas.'; this.render(); return; }
      const num = (t) => { const s = String(t == null ? '' : t).trim().replace(',', '.'); return s === '' ? null : Number(s); };
      const tg = num(E.taguai), cr = num(E.corr);
      if (!/^\d{4}-\d{2}$/.test(E.desde || '')) E.msg = 'Informe o mês em que a versão passa a valer.';
      else if (!String(E.motivo || '').trim()) E.msg = 'Informe o motivo.';
      else if (tg == null || !Number.isFinite(tg) || tg < 0 || tg > 100) E.msg = 'O % do repasse do Taguaí deve ficar entre 0 e 100.';
      else if (cr != null && (!Number.isFinite(cr) || cr < 0 || cr >= 100)) E.msg = 'A correção das despesas deve ficar entre 0 e 100%.';
      if (E.msg) { this.render(); return; }
      const series = {};
      SERIES.forEach(([k]) => { series[k] = {}; Object.entries(E.series[k] || {}).forEach(([m, x]) => { const c = Math.round((Number(x) || 0) * 100); if (c) series[k][m] = c; }); });
      const it = { id: 'p' + Date.now(), nome: String(E.nome || '').trim() || 'Versão de ' + new Date().toLocaleDateString('pt-BR'), desde: E.desde, em: new Date().toISOString(), por: window.OrionStore.usuario(), motivo: String(E.motivo).trim(), corr: cr == null ? null : cr / 100, taguai: tg / 100, series };
      try {
        const r = await window.OrionStore.ler(CHAVE, []);
        await window.OrionStore.gravar(CHAVE, (r.itens || []).concat([it]), r.versao || 0);
        this.premEd = null; this.prem = null; this.cenCache = {};
        await this.carregarPremissas();
      } catch (e) { E.msg = 'Não foi possível gravar: ' + (e.message || e); this.render(); }
    }
  });

  // a aba Caixa projetado mostra as premissas no alto
  const orig = A.htmlCaixa;
  if (typeof orig === 'function') A.htmlCaixa = function (v, d) { const h = orig.call(this, v, d); return /Montando o caixa projetado|Não foi possível montar/.test(h) ? h : this.htmlPremCaixa() + h; };
})();
