/* Órion › Orçamento e Forecast › Premissas de pessoal (16/12/2026; decisão do Marcelo: a premissa começa pela folha).
 *
 * Quem preenche é o departamento de Pessoas (o Marcelo não tem esses números). O Marcelo informou: o dissídio normalmente é
 * em maio (vem sugerido) e a folha é lançada nos planos financeiros do grupo de Pessoal da Visão DFC (05.04).
 * A lista de planos sai da Visão DFC (OrionRealizado.grupoDe + grupos(), código "05.04" no nome do grupo), não de lista fixa.
 * Para cada plano do grupo, Pessoas diz o papel:
 *   - salario   : o plano do salário (exatamente um), base do cálculo;
 *   - encargo   : % sobre o salário (INSS, FGTS, provisões de férias e 13º… o que Pessoas decidir);
 *   - beneficio : valor mensal por pessoa (R$);
 *   - fora      : não entra no cálculo (padrão).
 * Mais: mês e % do dissídio (vale do mês do dissídio em diante, sobre o salário), observação.
 * Uma premissa por ciclo em orion_config/orion_novo_premissas_folha (OrionStore, confere a versão):
 *   { itens: { <cicloId>: { dissidioMes, dissidioPct, planos: { <plano>: { papel, pct, valor (centavos) } }, obs, por, em, historico } } }.
 * Edita: quem está no departamento "Pessoas" do cadastro, ou administrador; os outros só leem. Ciclo fechado: só leitura.
 * O cálculo com o quadro de cada área fica em orion-novo-folha.js.
 */
(function () {
  'use strict';

  const CHAVE = 'orion_novo_premissas_folha';
  const GRUPO = '05.04';
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const MES_SUGERIDO = 5; // maio (informação do Marcelo, 16/12/2026)
  const PAPEIS = { fora: 'Fora do cálculo', salario: 'Salário (base)', encargo: 'Encargo (% sobre o salário)', beneficio: 'Benefício (R$ por pessoa/mês)' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const dataHoraBr = (iso) => { const d = iso ? new Date(iso) : null; return !d || isNaN(d) ? '–' : pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  function ehAdmin() { try { return typeof window.isCrmSuperAdmin === 'function' && !!window.isCrmSuperAdmin(); } catch (e) { return false; } }
  function email() { return String((window.OrionStore && window.OrionStore.usuario && window.OrionStore.usuario()) || '').toLowerCase(); }
  function C() { return window.OrionOrcamentoCalc; }
  const norm = (x) => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
  const pct = (v) => { const t = String(v == null ? '' : v).trim().replace('%', '').replace(',', '.'); if (!t) return null; const n = Number(t); return Number.isFinite(n) ? n : NaN; };
  const pctTxt = (n) => (n == null ? '' : String(n).replace('.', ','));

  async function ler() { const r = await window.OrionStore.ler(CHAVE, {}); return { itens: r.itens && typeof r.itens === 'object' && !Array.isArray(r.itens) ? r.itens : {}, versao: r.versao }; }

  /** Planos do cadastro que estão no grupo 05.04 (ou abaixo dele) da Visão DFC. */
  async function planosDoGrupo(cad) {
    const R = window.OrionRealizado;
    if (!R) throw new Error('A Visão DFC não está nesta página.');
    await R.garantirModulos();
    const grupos = {};
    (R.grupos() || []).forEach((g) => { if (g && g.id) grupos[g.id] = g; });
    const codigo = (g, x) => String(x.code || x.codigo || (String(x.name || x.nome || '').match(/^\d+(\.\d+)*/) || [''])[0] || String(g).replace(/^g_/, '').replace(/_/g, '.')).trim();
    const noGrupo = (pl) => {
      let g = R.grupoDe(pl), n = 0;
      while (g && n++ < 20) { const x = grupos[g] || {}; const c = codigo(g, x); if (c === GRUPO || c.indexOf(GRUPO + '.') === 0) return true; g = x.parentId; }
      return false;
    };
    const nomes = (cad && cad.nomesPlano) || {};
    return Object.keys(nomes).filter(noGrupo).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true })).map((p) => ({ plano: p, nome: nomes[p] || '' }));
  }

  const P = {
    CHAVE, GRUPO, MES_SUGERIDO, PAPEIS, estado: null, planosDoGrupo,
    async doCiclo(cicloId) { return (await ler()).itens[cicloId] || null; },
    /** O que falta para calcular (lista vazia = completa). */
    faltas(p) {
      const f = [];
      if (!p) return ['Premissa ainda não preenchida por Pessoas.'];
      if (p.dissidioPct == null) f.push('% do dissídio');
      const pl = Object.entries(p.planos || {});
      const sal = pl.filter(([, x]) => x.papel === 'salario');
      if (sal.length !== 1) f.push('um (e só um) plano de salário');
      pl.forEach(([k, x]) => { if (x.papel === 'encargo' && x.pct == null) f.push(`% do encargo ${k}`); if (x.papel === 'beneficio' && !x.valor) f.push(`valor do benefício ${k}`); });
      return f;
    },
    completa(p) { return this.faltas(p).length === 0; },
    podeEditar(cad) {
      if (ehAdmin()) return true;
      const d = ((cad && cad.departamentos) || []).find((x) => norm(x.nome) === 'pessoas');
      return !!d && (d.usuarios || []).map((u) => String(u).toLowerCase()).indexOf(email()) >= 0;
    },

    async abrir(ciclo, cad) {
      const fechado = !ciclo || ciclo.situacao === 'fechado';
      this.estado = { ciclo, cad, pode: !fechado && this.podeEditar(cad), erro: '', p: null, form: null, carregando: true, planos: [] };
      let ov = document.getElementById('npf-ov');
      if (!ov) { ov = document.createElement('div'); ov.id = 'npf-ov'; ov.className = 'modal-overlay'; ov.addEventListener('mousedown', (e) => { if (e.target === ov) this.fechar(); }); document.body.appendChild(ov); }
      ov.style.display = 'flex'; ov.classList.add('active');
      this.render();
      const s = this.estado;
      try { [s.p, s.planos] = await Promise.all([this.doCiclo(ciclo.id), planosDoGrupo(cad)]); } catch (e) { s.erro = e.message || String(e); }
      const p = s.p || {};
      const planos = {};
      s.planos.forEach((x) => { const g = (p.planos || {})[x.plano] || {}; planos[x.plano] = { papel: g.papel || 'fora', pct: pctTxt(g.pct), valor: g.valor ? C().fmtReais(g.valor) : '' }; });
      Object.keys(p.planos || {}).forEach((k) => { if (!planos[k]) { const g = p.planos[k]; planos[k] = { papel: g.papel, pct: pctTxt(g.pct), valor: g.valor ? C().fmtReais(g.valor) : '', foraDoGrupo: true }; } });
      s.form = { dissidioMes: p.dissidioMes || MES_SUGERIDO, dissidioPct: pctTxt(p.dissidioPct), planos, obs: p.obs || '' };
      if (!s.planos.length && !s.erro) s.erro = `Nenhum plano do cadastro está no grupo ${GRUPO} da Visão DFC.`;
      s.carregando = false;
      this.render();
    },
    fechar() { const ov = document.getElementById('npf-ov'); if (ov) { ov.style.display = 'none'; ov.innerHTML = ''; } this.estado = null; if (window.OrionNovoLancamentoApp) window.OrionNovoLancamentoApp.render(); },
    campo(k, v) { this.estado.form[k] = v; },
    plano(pl, k, v) { this.estado.form.planos[pl][k] = v; if (k === 'papel') this.render(); },

    async gravar() {
      const s = this.estado, f = s.form;
      const dis = pct(f.dissidioPct);
      if (Number.isNaN(dis)) { s.erro = 'Dissídio inválido: use número, ex.: 5,5.'; return this.render(); }
      const planos = {};
      for (const [k, x] of Object.entries(f.planos)) {
        if (x.papel === 'fora') continue;
        const item = { papel: x.papel };
        if (x.papel === 'encargo') { const v = pct(x.pct); if (Number.isNaN(v)) { s.erro = `% inválido no plano ${k}.`; return this.render(); } item.pct = v; }
        if (x.papel === 'beneficio') { if (x.valor && !C().numeroValido(x.valor)) { s.erro = `"${x.valor}" não é um número (plano ${k}).`; return this.render(); } item.valor = x.valor ? C().centavosDigitado(x.valor) : 0; }
        planos[k] = item;
      }
      if (Object.values(planos).filter((x) => x.papel === 'salario').length > 1) { s.erro = 'Marque só um plano como salário.'; return this.render(); }
      try {
        const r = await ler(), itens = Object.assign({}, r.itens), ant = itens[s.ciclo.id], agora = new Date().toISOString(), quem = email();
        itens[s.ciclo.id] = { cicloId: s.ciclo.id, ciclo: s.ciclo.rotulo || '', dissidioMes: Number(f.dissidioMes) || MES_SUGERIDO, dissidioPct: dis, planos, obs: String(f.obs || '').trim(), por: quem, em: agora,
          historico: ((ant && ant.historico) || []).concat(ant ? [{ em: agora, por: quem, antes: { dissidioMes: ant.dissidioMes, dissidioPct: ant.dissidioPct, planos: ant.planos, obs: ant.obs } }] : []) };
        await window.OrionStore.gravar(CHAVE, itens, r.versao);
        s.p = itens[s.ciclo.id]; s.erro = '';
        if (typeof window.showToast === 'function') window.showToast('Premissas de pessoal gravadas.', 'success');
      } catch (e) { s.erro = e.message || String(e); }
      this.render();
    },

    render() {
      const ov = document.getElementById('npf-ov'), s = this.estado;
      if (!ov || !s) return;
      const f = s.form, ro = !s.pode ? ' disabled' : '';
      const nomePl = (k) => ((s.cad && s.cad.nomesPlano) || {})[k] || '';
      const linhas = f ? Object.keys(f.planos).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true })).map((k) => {
        const x = f.planos[k];
        const extra = x.papel === 'encargo' ? `<input${ro} class="npf-i" style="width:100%;text-align:right" value="${esc(x.pct)}" placeholder="% a informar" onchange="OrionNovoPremissas.plano('${esc(k)}','pct',this.value)">`
          : x.papel === 'beneficio' ? `<input${ro} class="npf-i" style="width:100%;text-align:right" value="${esc(x.valor)}" placeholder="R$ a informar" onchange="OrionNovoPremissas.plano('${esc(k)}','valor',this.value)">` : '';
        return `<tr><td title="${esc(k + ' ' + nomePl(k))}"><b>${esc(k)}</b> ${esc(nomePl(k))}${x.foraDoGrupo ? ' <span class="cc-selo-alerta">FORA DO 05.04</span>' : ''}</td>
          <td class="is-cel"><select${ro} class="npf-i" style="width:100%" onchange="OrionNovoPremissas.plano('${esc(k)}','papel',this.value)">${Object.keys(PAPEIS).map((p) => `<option value="${p}"${x.papel === p ? ' selected' : ''}>${PAPEIS[p]}</option>`).join('')}</select></td><td class="is-cel">${extra}</td></tr>`;
      }).join('') : '';
      const faltas = s.p ? this.faltas(s.p) : [];
      const corpo = s.carregando || !f ? '<p>Carregando…</p>' : `
        <p style="margin:0 0 10px;color:#475569">Preenchido pelo departamento de Pessoas. Os planos são os do grupo ${GRUPO} (Pessoal) da Visão DFC. Nenhum valor é sugerido, só o mês do dissídio (maio).</p>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px">
          <label class="npf-l">Mês do dissídio<select${ro} onchange="OrionNovoPremissas.campo('dissidioMes', this.value)">${MESES.map((m, i) => `<option value="${i + 1}"${Number(f.dissidioMes) === i + 1 ? ' selected' : ''}>${m}${i + 1 === MES_SUGERIDO ? ' (sugerido)' : ''}</option>`).join('')}</select></label>
          <label class="npf-l">Dissídio (% sobre o salário, do mês do dissídio em diante)<input${ro} value="${esc(f.dissidioPct)}" placeholder="a informar" onchange="OrionNovoPremissas.campo('dissidioPct', this.value)"></label>
        </div>
        <div class="cc-scroll" style="max-height:46vh"><table class="cc-table is-confortavel"><colgroup><col><col style="width:240px"><col style="width:150px"></colgroup>
          <thead><tr><th>Plano financeiro (grupo ${GRUPO})</th><th>Entra na folha como</th><th class="is-right">% ou R$</th></tr></thead><tbody>${linhas || '<tr><td colspan="3" style="text-align:center;padding:20px">Nenhum plano no grupo.</td></tr>'}</tbody></table></div>
        <label class="npf-l" style="margin-top:12px">Observação<input${ro} value="${esc(f.obs)}" onchange="OrionNovoPremissas.campo('obs', this.value)"></label>
        ${s.p ? `<div class="onc-mini" style="margin-top:8px;font-size:0.74rem">Última gravação: ${esc(s.p.por)} em ${esc(dataHoraBr(s.p.em))}${faltas.length ? ` · falta: ${esc(faltas.join(', '))}` : ' · completa'}.</div>` : '<div class="onc-mini" style="margin-top:8px;font-size:0.74rem">Ainda não preenchida por Pessoas.</div>'}
        ${!s.pode ? `<div class="onc-aviso is-info" style="margin-top:10px">${s.ciclo && s.ciclo.situacao === 'fechado' ? 'Ciclo fechado: só leitura.' : 'Só o departamento de Pessoas (ou um administrador) preenche.'}</div>` : ''}`;
      ov.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true" style="width:min(820px,96vw);max-width:96vw;max-height:94vh;padding:0;display:flex;flex-direction:column">
        <style>.npf-l{display:flex;flex-direction:column;gap:4px;font-size:.72rem;font-weight:700;color:#475569}.npf-l input,.npf-l select{height:40px;box-sizing:border-box;padding:0 10px;border:1px solid #cbd5e1;border-radius:8px;font:inherit;font-weight:400;background:#fff}.npf-i{height:30px;box-sizing:border-box;padding:0 8px;border:1px solid #cbd5e1;border-radius:6px;font:inherit;background:#fff}</style>
        <div class="modal-header" style="display:flex;justify-content:space-between;align-items:center;padding:16px 20px 10px;margin:0"><h3 style="margin:0;font-size:1.05rem">Premissas de pessoal · ${esc(s.ciclo ? s.ciclo.rotulo || '' : '')}</h3><button type="button" class="btn btn-fechar" onclick="OrionNovoPremissas.fechar()">Fechar</button></div>
        <div style="padding:4px 20px 12px;overflow:auto;font-size:0.84rem">${s.erro ? `<div class="onc-aviso is-erro">${esc(s.erro)}</div>` : ''}${corpo}</div>
        ${s.pode && f ? `<div style="display:flex;justify-content:flex-end;gap:8px;padding:10px 20px 16px"><button type="button" class="btn btn-outline" style="height:40px" onclick="OrionNovoPremissas.fechar()">Cancelar</button><button type="button" class="btn btn-primary" style="height:40px" onclick="OrionNovoPremissas.gravar()">Gravar</button></div>` : ''}
      </div>`;
    }
  };

  window.OrionNovoPremissas = P;
})();
