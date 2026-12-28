/* Órion › Orçamento e Forecast › Simulação para a apresentação (17/12/2026, pedido do Marcelo).
 * A simulação de 2028 (Vendas, Marketing e Pessoas) grava só dados novos, todos marcados com simulacao: true e
 * simulacao_lote: "apresentacao-2028": ciclos (nome "SIMULAÇÃO"), lançamentos, premissas e quadro de pessoas, justificativas,
 * reclassificações e relatórios guardados.
 * - Faixa laranja "SIMULAÇÃO" no topo de cada tela da seção enquanto houver ciclo simulado (lida uma vez por página).
 * - Aba "Simulação" do Painel da Controladoria (só administrador): lista o que está marcado e "Limpar simulação"
 *   apaga só isso (documentos marcados de orion_novo_lancamentos, PDFs marcados e os itens marcados das listas,
 *   gravando a lista sem eles com a conferência de versão do OrionStore). Nada sem a marca é tocado. */
(function () {
  'use strict';

  const LOTE = 'apresentacao-2028';
  const LISTAS = [['orion_novo_ciclos', 'Calendário e ciclos'], ['orion_novo_justificativas', 'Justificar desvios'], ['orion_novo_reclassificacoes', 'Reclassificações'], ['orion_novo_relatorios', 'Relatórios guardados']];
  const PREMISSAS = 'orion_novo_premissas_folha';
  const QUADRO = 'orion_novo_quadro_pessoas_';
  const RESULT = 'orion_novo_resultado_';
  const COL = 'orion_novo_lancamentos';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ehSim = (x) => !!(x && x.simulacao);
  function ehAdmin() { try { return typeof window.isCrmSuperAdmin === 'function' && !!window.isCrmSuperAdmin(); } catch (e) { return false; } }
  function B() { return window.OrionBanco; }
  function toast(m, t) { if (typeof window.showToast === 'function') window.showToast(m, t || 'success'); }

  const Sim = {
    LOTE,
    existe: null, // null = ainda não lido
    estado: null,
    trabalhando: false,

    /** Lê uma vez se há ciclo simulado (para a faixa do topo). */
    async conferir() {
      if (this.existe !== null || this._lendo || !window.OrionStore || !window.OrionStore.pronto()) return;
      this._lendo = true;
      try { const r = await window.OrionStore.ler('orion_novo_ciclos', []); this.existe = (r.itens || []).some((c) => ehSim(c) && !c.excluido); } catch (e) { /* sem faixa */ }
      this._lendo = false;
      if (this.existe) this.faixas();
    },
    /** Põe a faixa depois do "Órion › Orçamento e Forecast" de cada tela desenhada. */
    faixas() {
      if (!this.existe) return;
      document.querySelectorAll('.onc-trilha').forEach((t) => {
        if (t.nextElementSibling && t.nextElementSibling.classList && t.nextElementSibling.classList.contains('nsim-faixa')) return;
        const f = document.createElement('div');
        f.className = 'nsim-faixa';
        f.style.cssText = 'display:inline-block;margin:2px 0 6px;padding:3px 10px;border-radius:6px;background:#fff7ed;border:1px solid #fdba74;color:#c2410c;font-size:0.74rem;font-weight:700';
        f.textContent = 'SIMULAÇÃO 2028 · Vendas, Marketing e Pessoas com valores fictícios para a apresentação (ciclos com o nome "SIMULAÇÃO")';
        t.insertAdjacentElement('afterend', f);
      });
    },

    // ---------- aba do Painel da Controladoria ----------
    async carregar() {
      this.estado = { carregando: true }; this.redesenhar();
      try {
        const listas = {};
        for (const [k] of LISTAS) { const r = await window.OrionStore.ler(k, []); listas[k] = { itens: Array.isArray(r.itens) ? r.itens : [], versao: r.versao }; }
        const p = await window.OrionStore.ler(PREMISSAS, {});
        const prem = p.itens && typeof p.itens === 'object' && !Array.isArray(p.itens) ? p.itens : {};
        const s = await B().getDocs(B().collection(B().db, COL));
        const docs = []; let reais = 0;
        s.forEach((d) => { const x = d.data(); if (ehSim(x)) docs.push(Object.assign({ _id: d.id }, x)); else reais++; });
        // quadro de pessoas (18/12/2026): um documento orion_config/orion_novo_quadro_pessoas_<ciclo> por ciclo
        const quadros = []; let quadrosReais = 0;
        for (const c of listas.orion_novo_ciclos.itens) {
          // a principal e as versões do quadro (__v2, __v3… até a primeira que falta)
          for (let n = 1; n < 30; n++) {
            const id = c.id + (n > 1 ? '__v' + n : '');
            const r = await window.OrionStore.ler(QUADRO + id, null);
            if (!r.versao) { if (n > 1) break; continue; }
            if (ehSim(r.itens) || ehSim(c)) quadros.push(id); else quadrosReais++;
          }
          // premissas de Receitas e resultado (18/12/2026): orion_config/orion_novo_resultado_<ciclo>
          const rr = await window.OrionStore.ler(RESULT + c.id, null);
          if (rr.versao && (ehSim(rr.itens) || ehSim(c))) quadros.push('#res#' + c.id);
        }
        this.estado = { listas, prem, premVersao: p.versao, docs, docsReais: reais, quadros, quadrosReais };
      } catch (e) { this.estado = { erro: e.message || String(e) }; }
      this.redesenhar();
    },
    redesenhar() { const A = window.OrionNovoCentralApp; if (A && A.aba === 'sim') A.render(); },
    html() {
      if (!ehAdmin()) return '<div class="onc-aviso is-erro">Só administrador vê a simulação.</div>';
      const s = this.estado;
      if (!s) { setTimeout(() => this.carregar(), 0); return '<p>Lendo a simulação…</p>'; }
      if (s.carregando) return '<p>Lendo a simulação…</p>';
      if (s.erro) return `<div class="onc-aviso is-erro">${esc(s.erro)}</div>`;
      const linhas = LISTAS.map(([k, nome]) => { const it = s.listas[k].itens; const n = it.filter(ehSim).length; return [nome, n, it.length - n]; });
      const nPrem = Object.values(s.prem).filter(ehSim).length;
      linhas.splice(1, 0, ['Elaborar (documentos)', s.docs.length, s.docsReais], ['Premissas de pessoal (ciclos)', nPrem, Object.keys(s.prem).length - nPrem], ['Quadro de pessoas e premissas de Receitas e resultado', s.quadros.length, s.quadrosReais]);
      const total = linhas.reduce((a, l) => a + l[1], 0);
      const tab = linhas.map(([n, sim, real]) => `<tr><td>${esc(n)}</td><td class="is-right">${sim}</td><td class="is-right">${real}</td></tr>`).join('');
      const docs = s.docs.map((d) => `<tr><td>${esc(d.ciclo || d.cicloId)}</td><td>${esc(d.departamento && d.departamento.nome)}</td><td>${esc(d.tipo)}</td><td>${esc(d.status)}</td></tr>`).join('');
      return `<div class="onc-aviso is-info" style="margin-bottom:10px">Dados de <b>simulação</b> para a apresentação (lote "${LOTE}"): ciclos de 2028 com o nome "SIMULAÇÃO", Vendas, Marketing e Pessoas, valores fictícios. "Limpar simulação" apaga <b>só</b> o que tem a marca de simulação; os dados reais (coluna da direita) não são tocados.</div>
        <div class="cc-scroll" style="max-height:none;margin-bottom:12px"><table class="cc-table"><colgroup><col><col style="width:140px"><col style="width:140px"></colgroup>
          <thead><tr><th>Onde</th><th class="is-right">Simulação</th><th class="is-right">Reais (ficam)</th></tr></thead><tbody>${tab}</tbody></table></div>
        ${docs ? `<div class="cc-scroll" style="max-height:260px;margin-bottom:12px"><table class="cc-table"><thead><tr><th>Ciclo</th><th>Departamento</th><th>Tipo</th><th>Situação</th></tr></thead><tbody>${docs}</tbody></table></div>` : ''}
        <button type="button" class="btn btn-outline" onclick="OrionNovoSimulacao.carregar()">Atualizar</button>
        <button type="button" class="btn btn-primary" style="background:#c2410c;border-color:#c2410c" ${total && !this.trabalhando ? '' : 'disabled'} onclick="OrionNovoSimulacao.limpar()">${this.trabalhando ? 'Limpando…' : `Limpar simulação (${total} itens)`}</button>`;
    },

    async limpar() {
      const s = this.estado;
      if (!s || !s.listas || this.trabalhando) return;
      const ok = window.MlJanela
        ? await window.MlJanela.confirmar({ titulo: 'Limpar simulação', texto: `Apagar ${s.docs.length} documento(s) do Elaborar e os itens marcados como simulação (ciclos, premissas e quadros de pessoas, justificativas, reclassificações e relatórios)?\n\nSó o que tem a marca de simulação sai. Não dá para desfazer.`, botao: 'Limpar', perigo: true })
        : window.confirm('Limpar a simulação?');
      if (!ok) return;
      this.trabalhando = true; this.redesenhar();
      const erros = [];
      try {
        for (const d of s.docs) {
          const atual = await B().getDoc(B().doc(B().db, COL, d._id));
          if (atual.exists() && ehSim(atual.data())) await B().deleteDoc(B().doc(B().db, COL, d._id));
        }
        // quadros de pessoas simulados (antes dos ciclos, que dizem quais são simulados)
        for (const id of s.quadros || []) {
          if (String(id).indexOf('#res#') === 0) { const cid = String(id).slice(5), cr = (s.listas.orion_novo_ciclos.itens || []).find((c) => c.id === cid), rr = await window.OrionStore.ler(RESULT + cid, null); if (rr.versao && (ehSim(rr.itens) || ehSim(cr))) await B().deleteDoc(B().doc(B().db, window.OrionStore.COLECAO, RESULT + cid)); continue; }
          const r = await window.OrionStore.ler(QUADRO + id, null);
          const cic = (s.listas.orion_novo_ciclos.itens || []).find((c) => c.id === String(id).split('__v')[0]);
          if (r.versao && (ehSim(r.itens) || ehSim(cic))) await B().deleteDoc(B().doc(B().db, window.OrionStore.COLECAO, QUADRO + id));
        }
        for (const [k] of LISTAS) {
          const r = await window.OrionStore.ler(k, []);
          const it = Array.isArray(r.itens) ? r.itens : [];
          const sims = it.filter(ehSim);
          if (!sims.length) continue;
          if (k === 'orion_novo_relatorios' && window.ArquivosIntegra) {
            for (const x of sims) { try { if (x.caminho) await window.ArquivosIntegra.deleteObject(window.ArquivosIntegra.ref(window.firebaseStorage, x.caminho)); } catch (e) { erros.push('PDF ' + x.nome + ': ' + (e.message || e)); } }
          }
          await window.OrionStore.gravar(k, it.filter((x) => !ehSim(x)), r.versao);
        }
        const p = await window.OrionStore.ler(PREMISSAS, {});
        const prem = p.itens && typeof p.itens === 'object' && !Array.isArray(p.itens) ? Object.assign({}, p.itens) : {};
        const chaves = Object.keys(prem).filter((c) => ehSim(prem[c]));
        if (chaves.length) { chaves.forEach((c) => delete prem[c]); await window.OrionStore.gravar(PREMISSAS, prem, p.versao); }
        this.existe = false;
        document.querySelectorAll('.nsim-faixa').forEach((f) => f.remove());
        toast(erros.length ? 'Simulação limpa, com avisos: ' + erros.join(' · ') : 'Simulação limpa.', erros.length ? 'warning' : 'success');
      } catch (e) { toast('Parou no meio: ' + (e.message || e) + '. Clique em Atualizar e limpe de novo (só o que sobrou sai).', 'error'); }
      this.trabalhando = false;
      this.carregar();
    }
  };

  window.OrionNovoSimulacao = Sim;
  // A faixa: confere quando uma tela da seção é desenhada.
  const obs = new MutationObserver(() => { if (!document.querySelector('.onc-trilha')) return; if (Sim.existe === null) Sim.conferir(); else Sim.faixas(); });
  const iniciar = () => obs.observe(document.body, { childList: true, subtree: true });
  if (document.body) iniciar(); else document.addEventListener('DOMContentLoaded', iniciar);
})();
