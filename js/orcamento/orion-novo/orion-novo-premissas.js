/* Órion › Orçamento e forecast (novo) › Premissas da folha (16/12/2026; decisão do Marcelo: a premissa começa pela folha).
 *
 * Quem preenche é o departamento de Pessoas (o Marcelo não tem esses números): encargos (%), benefícios (nome e valor
 * mensal por pessoa), mês e percentual do dissídio, observação. O único dado que veio do Marcelo é o mês do dissídio,
 * "normalmente maio": vem sugerido e Pessoas confirma. Os outros campos começam em branco; nada é inventado.
 * Uma premissa por ciclo, em orion_config/orion_novo_premissas_folha (OrionStore, confere a versão): { itens: { <cicloId>: {
 *   dissidioMes, dissidioPct, encargosPct, beneficios: [{nome, valor (centavos)}], obs, por, em, historico: [{em, por, antes}] } } }.
 * Edita: quem está no departamento "Pessoas" do cadastro de Departamentos, ou administrador; os outros só leem.
 * Ciclo fechado: só leitura. Janela aberta pelo Lançamento (botão "Premissas da folha").
 */
(function () {
  'use strict';

  const CHAVE = 'orion_novo_premissas_folha';
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const MES_SUGERIDO = 5; // maio (informação do Marcelo, 16/12/2026)
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const dataHoraBr = (iso) => { const d = iso ? new Date(iso) : null; return !d || isNaN(d) ? '–' : pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  function ehAdmin() { try { return typeof window.isCrmSuperAdmin === 'function' && !!window.isCrmSuperAdmin(); } catch (e) { return false; } }
  function email() { return String((window.OrionStore && window.OrionStore.usuario && window.OrionStore.usuario()) || '').toLowerCase(); }
  function C() { return window.OrionOrcamentoCalc; }
  const norm = (x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
  /** Percentual digitado ("68,5" ou "68.5") → número; "" → null; inválido → NaN. */
  const pct = (v) => { const t = String(v == null ? '' : v).trim().replace('%', '').replace(',', '.'); if (!t) return null; const n = Number(t); return Number.isFinite(n) ? n : NaN; };
  const pctTxt = (n) => (n == null ? '' : String(n).replace('.', ','));

  async function ler() { const r = await window.OrionStore.ler(CHAVE, {}); return { itens: r.itens && typeof r.itens === 'object' && !Array.isArray(r.itens) ? r.itens : {}, versao: r.versao }; }

  const P = {
    CHAVE, MES_SUGERIDO, estado: null,
    /** Premissa gravada do ciclo (ou null). */
    async doCiclo(cicloId) { return (await ler()).itens[cicloId] || null; },
    /** "Completa" = Pessoas preencheu encargos, dissídio (mês e %) e ao menos um benefício (ou marcou que não há). */
    completa(p) { return !!p && p.encargosPct != null && p.dissidioPct != null && p.dissidioMes >= 1 && (p.semBeneficios || (p.beneficios || []).length > 0); },
    podeEditar(cad) {
      if (ehAdmin()) return true;
      const d = ((cad && cad.departamentos) || []).find((x) => norm(x.nome) === 'pessoas');
      return !!d && (d.usuarios || []).map((u) => String(u).toLowerCase()).indexOf(email()) >= 0;
    },

    async abrir(ciclo, cad) {
      const fechado = !ciclo || ciclo.situacao === 'fechado';
      this.estado = { ciclo, pode: !fechado && this.podeEditar(cad), erro: '', p: null, form: null, carregando: true };
      let ov = document.getElementById('npf-ov');
      if (!ov) { ov = document.createElement('div'); ov.id = 'npf-ov'; ov.className = 'modal-overlay'; ov.addEventListener('mousedown', (e) => { if (e.target === ov) this.fechar(); }); document.body.appendChild(ov); }
      ov.style.display = 'flex';
      this.render();
      try { this.estado.p = await this.doCiclo(ciclo.id); } catch (e) { this.estado.erro = e.message || String(e); }
      const p = this.estado.p || {};
      this.estado.form = { dissidioMes: p.dissidioMes || MES_SUGERIDO, dissidioPct: pctTxt(p.dissidioPct), encargosPct: pctTxt(p.encargosPct), semBeneficios: !!p.semBeneficios,
        beneficios: (p.beneficios || []).map((b) => ({ nome: b.nome, valor: b.valor ? C().fmtReais(b.valor) : '' })), obs: p.obs || '' };
      this.estado.carregando = false;
      this.render();
    },
    fechar() { const ov = document.getElementById('npf-ov'); if (ov) { ov.style.display = 'none'; ov.innerHTML = ''; } this.estado = null; if (window.OrionNovoLancamentoApp) window.OrionNovoLancamentoApp.render(); },
    campo(k, v) { this.estado.form[k] = v; },
    benef(i, k, v) { this.estado.form.beneficios[i][k] = v; },
    maisBenef() { this.estado.form.beneficios.push({ nome: '', valor: '' }); this.render(); },
    tirarBenef(i) { this.estado.form.beneficios.splice(i, 1); this.render(); },

    async gravar() {
      const s = this.estado, f = s.form;
      const enc = pct(f.encargosPct), dis = pct(f.dissidioPct);
      if (Number.isNaN(enc) || Number.isNaN(dis)) { s.erro = 'Percentual inválido: use número, ex.: 68,5.'; return this.render(); }
      const bens = [];
      for (const b of f.beneficios) {
        if (!String(b.nome).trim() && !String(b.valor).trim()) continue;
        if (!String(b.nome).trim()) { s.erro = 'Há benefício sem nome.'; return this.render(); }
        if (b.valor && !C().numeroValido(b.valor)) { s.erro = `"${b.valor}" não é um número.`; return this.render(); }
        bens.push({ nome: String(b.nome).trim(), valor: b.valor ? C().centavosDigitado(b.valor) : 0 });
      }
      try {
        const r = await ler(), itens = Object.assign({}, r.itens), ant = itens[s.ciclo.id], agora = new Date().toISOString(), quem = email();
        itens[s.ciclo.id] = { cicloId: s.ciclo.id, ciclo: s.ciclo.rotulo || '', dissidioMes: Number(f.dissidioMes) || MES_SUGERIDO, dissidioPct: dis, encargosPct: enc, semBeneficios: !!f.semBeneficios, beneficios: f.semBeneficios ? [] : bens, obs: String(f.obs || '').trim(),
          por: quem, em: agora, historico: ((ant && ant.historico) || []).concat(ant ? [{ em: agora, por: quem, antes: { dissidioMes: ant.dissidioMes, dissidioPct: ant.dissidioPct, encargosPct: ant.encargosPct, beneficios: ant.beneficios, obs: ant.obs } }] : []) };
        await window.OrionStore.gravar(CHAVE, itens, r.versao);
        s.p = itens[s.ciclo.id]; s.erro = '';
        if (typeof window.showToast === 'function') window.showToast('Premissas da folha gravadas.', 'success');
      } catch (e) { s.erro = e.message || String(e); }
      this.render();
    },

    render() {
      const ov = document.getElementById('npf-ov'), s = this.estado;
      if (!ov || !s) return;
      const f = s.form, ro = !s.pode ? ' disabled' : '';
      const corpo = s.carregando || !f ? '<p>Carregando…</p>' : `
        <p style="margin:0 0 10px;color:#475569">Preenchido pelo departamento de Pessoas. Campos em branco ficam "a informar": nenhum valor é sugerido, só o mês do dissídio (maio).</p>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px">
          <label class="npf-l">Mês do dissídio<select${ro} onchange="OrionNovoPremissas.campo('dissidioMes', this.value)">${MESES.map((m, i) => `<option value="${i + 1}"${Number(f.dissidioMes) === i + 1 ? ' selected' : ''}>${m}${i + 1 === MES_SUGERIDO ? ' (sugerido)' : ''}</option>`).join('')}</select></label>
          <label class="npf-l">Dissídio (%)<input${ro} value="${esc(f.dissidioPct)}" placeholder="a informar" onchange="OrionNovoPremissas.campo('dissidioPct', this.value)"></label>
          <label class="npf-l">Encargos sobre a folha (%)<input${ro} value="${esc(f.encargosPct)}" placeholder="a informar" onchange="OrionNovoPremissas.campo('encargosPct', this.value)"></label>
        </div>
        <div style="margin:14px 0 6px;font-weight:700;font-size:0.82rem;color:#105436">Benefícios (valor mensal por pessoa)</div>
        <label style="display:flex;gap:6px;align-items:center;font-size:0.8rem;margin-bottom:6px"><input type="checkbox"${ro}${f.semBeneficios ? ' checked' : ''} onchange="OrionNovoPremissas.campo('semBeneficios', this.checked);OrionNovoPremissas.render()"> Não há benefícios a orçar</label>
        ${f.semBeneficios ? '' : `${f.beneficios.map((b, i) => `<div style="display:grid;grid-template-columns:1fr 180px 40px;gap:8px;margin-bottom:6px">
            <input${ro} class="npf-i" value="${esc(b.nome)}" placeholder="ex.: Vale-refeição" onchange="OrionNovoPremissas.benef(${i}, 'nome', this.value)">
            <input${ro} class="npf-i" value="${esc(b.valor)}" placeholder="R$ por pessoa" style="text-align:right" onchange="OrionNovoPremissas.benef(${i}, 'valor', this.value)">
            ${s.pode ? `<button type="button" class="btn btn-outline" style="height:40px;padding:0" title="Tirar" onclick="OrionNovoPremissas.tirarBenef(${i})">✕</button>` : '<span></span>'}</div>`).join('') || '<div class="onc-mini" style="font-size:0.78rem;margin-bottom:6px">Nenhum benefício informado.</div>'}
          ${s.pode ? '<button type="button" class="btn btn-outline" style="height:36px" onclick="OrionNovoPremissas.maisBenef()">+ Benefício</button>' : ''}`}
        <label class="npf-l" style="margin-top:12px">Observação<input${ro} value="${esc(f.obs)}" onchange="OrionNovoPremissas.campo('obs', this.value)"></label>
        ${s.p ? `<div class="onc-mini" style="margin-top:8px;font-size:0.74rem">Última gravação: ${esc(s.p.por)} em ${esc(dataHoraBr(s.p.em))}${this.completa(s.p) ? '' : ' · ainda incompleta'}.</div>` : '<div class="onc-mini" style="margin-top:8px;font-size:0.74rem">Ainda não preenchida por Pessoas.</div>'}
        ${!s.pode ? `<div class="onc-aviso is-info" style="margin-top:10px">${s.ciclo && s.ciclo.situacao === 'fechado' ? 'Ciclo fechado: só leitura.' : 'Só o departamento de Pessoas (ou um administrador) preenche.'}</div>` : ''}`;
      ov.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true" style="width:min(720px,96vw);max-height:92vh;padding:0;display:flex;flex-direction:column">
        <style>.npf-l{display:flex;flex-direction:column;gap:4px;font-size:.72rem;font-weight:700;color:#475569}.npf-l input,.npf-l select,.npf-i{height:40px;box-sizing:border-box;padding:0 10px;border:1px solid #cbd5e1;border-radius:8px;font:inherit;font-weight:400;background:#fff}</style>
        <div class="modal-header" style="display:flex;justify-content:space-between;align-items:center;padding:16px 20px 10px;margin:0"><h3 style="margin:0;font-size:1.05rem">Premissas da folha · ${esc(s.ciclo ? s.ciclo.rotulo || '' : '')}</h3><button type="button" class="btn btn-fechar" onclick="OrionNovoPremissas.fechar()">Fechar</button></div>
        <div style="padding:4px 20px 12px;overflow:auto;font-size:0.84rem">${s.erro ? `<div class="onc-aviso is-erro">${esc(s.erro)}</div>` : ''}${corpo}</div>
        ${s.pode && f ? `<div style="display:flex;justify-content:flex-end;gap:8px;padding:10px 20px 16px"><button type="button" class="btn btn-outline" style="height:40px" onclick="OrionNovoPremissas.fechar()">Cancelar</button><button type="button" class="btn btn-primary" style="height:40px" onclick="OrionNovoPremissas.gravar()">Gravar</button></div>` : ''}
      </div>`;
    }
  };

  window.OrionNovoPremissas = P;
})();
