/* Órion › Orçamento e forecast (novo) › Central da Controladoria › Divisão 2026 e 2027 (16/12/2026).
 *
 * Item 3 aprovado pelo Marcelo em 16/12/2026 (foto aprovada da divisão). O orçado e os forecasts de 2026 e 2027 estão em
 * documentos sem departamento; as abas do Acompanhamento por área dividem cada linha pela regra (2026: regra da Controladoria
 * + rateio das contas comuns pelo realizado; 2027: compilação). Como o rateio muda a cada mês fechado e o cadastro muda, a
 * divisão de cada área mudava sozinha. Esta tela:
 *   1) calcula a divisão pela regra de hoje (OrionAnaliseAreaApp.calcularFoto, numa cópia da tela, sem mexer no que está aberto);
 *   2) compara, por área, o orçado do ano com a foto atual × com o cálculo de hoje;
 *   3) "Gravar e aprovar a foto" (só administrador): grava orion_config/orion_novo_divisao_foto_<ano>
 *      { atual: { ano, em, por, motivo, chaves, totais, cadVersao, dep27Versao, corte }, historico: [...] }. A foto anterior vai
 *      para o histórico sem as chaves (data, quem, motivo e o orçado por área). Nada é apagado.
 * As abas passam a dividir pela foto (linha fora da foto segue a regra) e mostram "orçado: foto de dd/mm/aa".
 * Ver e calcular: quem tem a Central; gravar: administrador.
 */
(function () {
  'use strict';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const dataHoraBr = (iso) => { const d = iso ? new Date(iso) : null; return !d || isNaN(d) ? '–' : pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  function ehAdmin() { try { return typeof window.isCrmSuperAdmin === 'function' && !!window.isCrmSuperAdmin(); } catch (e) { return false; } }
  function email() { return String((window.OrionStore && window.OrionStore.usuario && window.OrionStore.usuario()) || '').toLowerCase(); }
  function A() { return window.OrionAnaliseAreaApp; }
  const mil = (c) => Math.round((Number(c) || 0) / 100000).toLocaleString('pt-BR');
  const chave = (a) => 'orion_novo_divisao_foto_' + a;
  function toast(m, t) { if (typeof window.showToast === 'function') window.showToast(m, t || 'success'); }

  const Div = {
    ano: '2026', estado: 'parado', passo: '', erro: '', res: null, doc: null, docAno: null,

    redesenhar() { if (window.OrionNovoCentralApp && window.OrionNovoCentralApp.aba === 'div') window.OrionNovoCentralApp.render(); },
    setAno(a) { this.ano = String(a); this.res = null; this.erro = ''; this.doc = null; this.docAno = null; this.redesenhar(); },
    async lerDoc() {
      const a = this.ano;
      try { const r = await window.OrionStore.ler(chave(a), null); if (this.ano === a) { this.doc = r; this.docAno = a; } } catch (e) { this.erro = e.message || String(e); }
      this.redesenhar();
    },
    async calcular() {
      if (!A() || typeof A().calcularFoto !== 'function') { this.erro = 'A tela do Acompanhamento por área ainda não carregou. Recarregue a página.'; return this.redesenhar(); }
      this.estado = 'calculando'; this.erro = ''; this.res = null; this.redesenhar();
      try {
        this.res = await A().calcularFoto(Number(this.ano), (t) => { this.passo = t; this.redesenhar(); });
      } catch (e) { this.erro = e.message || String(e); }
      this.estado = 'parado'; this.passo = '';
      await this.lerDoc();
    },
    async gravar() {
      const r = this.res;
      if (!r || !ehAdmin()) return;
      const J = window.MlJanela;
      const motivo = J ? await J.pedirTexto({ titulo: `Gravar e aprovar a foto de ${r.ano}`, rotulo: 'Motivo (ex.: orçado aprovado, cadastro novo de departamentos)', obrigatorio: true }) : window.prompt('Motivo');
      if (!motivo) return;
      this.estado = 'gravando'; this.redesenhar();
      try {
        const lido = await window.OrionStore.ler(chave(r.ano), null), it = lido.itens || {};
        const hist = (it.historico || []).slice();
        if (it.atual) { const v = Object.assign({}, it.atual); delete v.chaves; hist.push(v); }
        const atual = { ano: r.ano, em: new Date().toISOString(), por: email(), motivo: String(motivo), chaves: r.chaves, totais: r.totais, nomes: r.nomes, cadVersao: r.cadVersao, dep27Versao: r.dep27Versao, corte: r.corte, linhas: r.linhas };
        await window.OrionStore.gravar(chave(r.ano), { atual, historico: hist }, lido.versao);
        toast(`Foto de ${r.ano} gravada. As abas do Acompanhamento por área passam a dividir o orçado por ela.`);
        this.res = null;
        const a = A();
        if (a && a.lerFotos) { await a.lerFotos(); if (a.dados && typeof a.atualizarTudo === 'function') a.atualizarTudo(); }
      } catch (e) { this.erro = e.message || String(e); }
      this.estado = 'parado';
      await this.lerDoc();
    },

    html() {
      if (this.docAno !== this.ano && this.estado === 'parado') { this.docAno = this.ano; this.lerDoc(); }
      const it = (this.doc && this.doc.itens) || {}, atual = it.atual || null, r = this.res;
      const ocupado = this.estado !== 'parado';
      const barra = `<div class="onc-barra"><label>Ano<select onchange="OrionNovoDivisao.setAno(this.value)" ${ocupado ? 'disabled' : ''}>${['2026', '2027'].map((a) => `<option${a === this.ano ? ' selected' : ''}>${a}</option>`).join('')}</select></label>
        <button type="button" class="btn btn-primary" ${ocupado ? 'disabled' : ''} onclick="OrionNovoDivisao.calcular()">${this.estado === 'calculando' ? 'Calculando…' : 'Calcular pela regra de hoje'}</button>
        ${r && ehAdmin() ? `<button type="button" class="btn btn-primary" ${ocupado ? 'disabled' : ''} onclick="OrionNovoDivisao.gravar()">${this.estado === 'gravando' ? 'Gravando…' : 'Gravar e aprovar a foto'}</button>` : ''}</div>`;
      const explica = `<div class="onc-aviso" style="margin-bottom:12px">O orçado e os forecasts de ${esc(this.ano)} estão em documentos sem departamento; as abas do Acompanhamento por área dividem cada linha pela regra${this.ano === '2026' ? ' (regra da Controladoria e rateio das contas comuns pelo realizado até o último mês fechado)' : ' (compilação de 2027 e regra da Controladoria)'}. A foto congela essa divisão: as abas passam a usar a foto e mostram “orçado: foto de dd/mm/aa”. Linha que não estiver na foto segue a regra.</div>`;
      const situ = atual ? `<p class="onc-mini" style="margin:0 0 10px">Foto em uso: <b>${esc(dataHoraBr(atual.em))}</b> por ${esc(atual.por)}${atual.motivo ? ` · ${esc(atual.motivo)}` : ''} · ${esc(atual.linhas || Object.keys(atual.chaves || {}).length)} combinações centro × plano.</p>` : `<p class="onc-mini" style="margin:0 0 10px">Ainda não há foto de ${esc(this.ano)}: as abas dividem pela regra a cada leitura.</p>`;
      const passo = this.estado === 'calculando' ? `<div class="onc-aviso">${esc(this.passo || 'Calculando…')} (na primeira vez do dia pode levar alguns minutos)</div>` : '';
      const erro = this.erro ? `<div class="onc-aviso is-erro">${esc(this.erro)}</div>` : '';
      let tab = '';
      if (r) {
        const ids = [...new Set(Object.keys(r.totais).concat(Object.keys(r.totaisFoto || {})))];
        const linhas = ids.map((id) => ({ id, nome: r.nomes[id] || ('Departamento ' + id), hoje: r.totais[id] || 0, foto: r.totaisFoto ? (r.totaisFoto[id] || 0) : null }))
          .filter((x) => Math.abs(x.hoje) >= 50000 || (x.foto != null && Math.abs(x.foto) >= 50000)).sort((a, b) => b.hoje - a.hoje);
        const tH = linhas.reduce((s, x) => s + x.hoje, 0), tF = r.totaisFoto ? linhas.reduce((s, x) => s + x.foto, 0) : null;
        const dif = (x) => x.foto == null ? '–' : (Math.round((x.hoje - x.foto) / 100000) === 0 ? '0' : `<span style="color:${x.hoje > x.foto ? '#b91c1c' : '#166534'}">${x.hoje > x.foto ? '▲ +' : '▼ '}${mil(Math.abs(x.hoje - x.foto))}</span>`);
        tab = `<p class="onc-mini" style="margin:0 0 8px">Orçado de despesas de ${esc(r.ano)} por área, em R$ mil, com os planos da tela por área: ${r.totaisFoto ? 'com a foto em uso × com a regra de hoje' : 'pela regra de hoje'}. ${esc(r.linhas)} combinações centro × plano em ${esc(r.docs)} documento(s) (orçado e versões do forecast).${r.corte ? ` Rateio das contas comuns pelo realizado de jan a ${['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][r.corte - 1]}/${r.ano}.` : ''}</p>
          <div class="cc-scroll"><table class="cc-table nct-tab"><colgroup><col><col style="width:150px"><col style="width:150px"><col style="width:150px"></colgroup>
          <thead><tr><th>Área</th><th class="is-right">${r.totaisFoto ? 'Foto em uso' : 'Foto'}</th><th class="is-right">Regra de hoje</th><th class="is-right">Diferença</th></tr></thead>
          <tbody>${linhas.map((x) => `<tr><td>${esc(x.nome)}</td><td class="is-right">${x.foto == null ? '–' : mil(x.foto)}</td><td class="is-right">${mil(x.hoje)}</td><td class="is-right">${dif(x)}</td></tr>`).join('')}
          <tr style="font-weight:700"><td>Total</td><td class="is-right">${tF == null ? '–' : mil(tF)}</td><td class="is-right">${mil(tH)}</td><td class="is-right">${dif({ hoje: tH, foto: tF })}</td></tr></tbody></table></div>
          ${ehAdmin() ? '' : '<p class="onc-mini">Só administrador grava a foto.</p>'}`;
      }
      const hist = (it.historico || []).slice().reverse();
      const htmlHist = hist.length || atual ? `<h4 style="margin:18px 0 6px;font-size:.9rem;color:#105436">Histórico das fotos de ${esc(this.ano)}</h4><div class="cc-scroll"><table class="cc-table nct-tab"><colgroup><col style="width:150px"><col style="width:240px"><col><col style="width:130px"></colgroup>
        <thead><tr><th>Quando</th><th>Quem</th><th>Motivo</th><th class="is-right">Orçado (R$ mil)</th></tr></thead><tbody>${(atual ? [Object.assign({ emUso: true }, atual)] : []).concat(hist).map((h) => `<tr><td>${esc(dataHoraBr(h.em))}${h.emUso ? ' <span class="nct-sev is-ok">em uso</span>' : ''}</td><td>${esc(h.por)}</td><td class="nct-txt">${esc(h.motivo || '')}</td><td class="is-right">${mil(Object.values(h.totais || {}).reduce((s, v) => s + (Number(v) || 0), 0))}</td></tr>`).join('')}</tbody></table></div>` : '';
      return barra + explica + situ + passo + erro + tab + htmlHist;
    }
  };

  window.OrionNovoDivisao = Div;
})();
