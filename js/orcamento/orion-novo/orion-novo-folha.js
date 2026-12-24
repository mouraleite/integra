/* Órion › Orçamento e Forecast › Lançamento › Quadro de pessoal (16/12/2026).
 *
 * A área informa o quadro (centro de custo, cargo, quantidade, salário mensal por pessoa, mês de entrada e de saída) e o
 * Integra calcula os planos da folha com as Premissas de pessoal do ciclo (preenchidas por Pessoas, orion-novo-premissas.js):
 *   salário(mês)   = Σ quantidade × salário × (1 + dissídio%) do mês do dissídio em diante (sem o dissídio antes);
 *   encargo(mês)   = salário(mês) × % do encargo (cada plano marcado como encargo);
 *   benefício(mês) = Σ quantidade × valor por pessoa (cada plano marcado como benefício).
 * Só nos meses abertos (fora os fechados e os de realizado do forecast) e só entre o mês de entrada e o de saída da linha.
 * "Calcular e lançar" substitui, nos meses abertos, os valores dos planos da folha nos centros do quadro (pede confirmação e
 * mostra o total); os outros planos e centros não mudam. Combinação que o departamento não orça fica de fora e é avisada.
 * O quadro fica no próprio lançamento (campo quadro: [{cc, cargo, qtd, salario (centavos), de, ate}]) ao salvar.
 */
(function () {
  'use strict';

  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function C() { return window.OrionOrcamentoCalc; }
  function L() { return window.OrionNovoLancamentoApp; }
  function toast(m, t) { if (typeof window.showToast === 'function') window.showToast(m, t || 'success'); }

  /** Cálculo puro (testável): devolve Map "cc|plano" → m[12] centavos, só nos meses abertos. */
  function calcular(quadro, premissa, travados) {
    const out = new Map();
    const pl = Object.entries((premissa && premissa.planos) || {});
    const sal = pl.find(([, x]) => x.papel === 'salario');
    if (!sal) return out;
    const dm = Number(premissa.dissidioMes) || 5, dp = Number(premissa.dissidioPct) || 0;
    const porCc = new Map();
    (quadro || []).forEach((q) => {
      const qtd = Number(q.qtd) || 0, s = Number(q.salario) || 0, de = Math.max(1, Number(q.de) || 1), ate = Math.min(12, Number(q.ate) || 12);
      if (!q.cc || !qtd) return;
      if (!porCc.has(q.cc)) porCc.set(q.cc, { base: new Array(12).fill(0), pessoas: new Array(12).fill(0) });
      const x = porCc.get(q.cc);
      for (let m = de; m <= ate; m++) {
        if (travados.has(m)) continue;
        x.base[m - 1] += Math.round(qtd * s * (m >= dm ? 1 + dp / 100 : 1));
        x.pessoas[m - 1] += qtd;
      }
    });
    porCc.forEach((x, cc) => {
      out.set(cc + '|' + sal[0], x.base.slice());
      pl.forEach(([plano, p]) => {
        if (p.papel === 'encargo') out.set(cc + '|' + plano, x.base.map((v) => Math.round(v * (Number(p.pct) || 0) / 100)));
        if (p.papel === 'beneficio') out.set(cc + '|' + plano, x.pessoas.map((n) => Math.round(n * (Number(p.valor) || 0))));
      });
    });
    return out;
  }

  const F = {
    estado: null, calcular,

    async abrir() {
      const A = L(), a = A && A.aberto;
      if (!a || a.tipo !== 'DESPESAS') return;
      const pode = !A.motivoSemEdicao(a);
      const c = A.ciclo(a.cicloId);
      A.ed.quadro = A.ed.quadro || JSON.parse(JSON.stringify(a.quadro || []));
      this.estado = { pode, ciclo: c, premissa: null, erro: '', carregando: true, linhas: A.ed.quadro.map((q) => ({ cc: q.cc, cargo: q.cargo || '', qtd: String(q.qtd || ''), salario: q.salario ? C().fmtReais(q.salario) : '', de: q.de || 1, ate: q.ate || 12 })) };
      if (!this.estado.linhas.length) this.estado.linhas.push({ cc: '', cargo: '', qtd: '', salario: '', de: 1, ate: 12 });
      let ov = document.getElementById('nfo-ov');
      if (!ov) { ov = document.createElement('div'); ov.id = 'nfo-ov'; ov.className = 'modal-overlay'; ov.addEventListener('mousedown', (e) => { if (e.target === ov) this.fechar(); }); document.body.appendChild(ov); }
      ov.style.display = 'flex'; ov.classList.add('active');
      this.render();
      try { this.estado.premissa = window.OrionNovoPremissas ? await window.OrionNovoPremissas.doCiclo(a.cicloId) : null; } catch (e) { this.estado.erro = e.message || String(e); }
      this.estado.carregando = false;
      this.render();
    },
    fechar() { this.guardarQuadro(true); const ov = document.getElementById('nfo-ov'); if (ov) { ov.style.display = 'none'; ov.innerHTML = ''; } this.estado = null; },
    campo(i, k, v) { this.estado.linhas[i][k] = v; },
    mais() { this.estado.linhas.push({ cc: '', cargo: '', qtd: '', salario: '', de: 1, ate: 12 }); this.render(); },
    tirar(i) { this.estado.linhas.splice(i, 1); this.render(); },

    /** Valida e guarda o quadro no lançamento aberto (vai para o banco no Salvar). Devolve o quadro ou null. */
    guardarQuadro(silencioso) {
      const s = this.estado, A = L();
      if (!s || !s.pode || !A || !A.ed) return null;
      const out = [];
      for (const [i, l] of s.linhas.entries()) {
        if (!l.cc && !String(l.qtd).trim() && !String(l.salario).trim()) continue;
        const n = i + 1;
        const erro = !l.cc ? `Linha ${n}: escolha o centro de custo.` : !/^\d+([,.]\d+)?$/.test(String(l.qtd).trim()) ? `Linha ${n}: quantidade inválida.` : !C().numeroValido(l.salario) || !String(l.salario).trim() ? `Linha ${n}: salário inválido.` : Number(l.de) > Number(l.ate) ? `Linha ${n}: o mês de entrada é depois do de saída.` : '';
        if (erro) { if (!silencioso) { s.erro = erro; this.render(); } return null; }
        out.push({ cc: l.cc, cargo: String(l.cargo || '').trim(), qtd: Number(String(l.qtd).replace(',', '.')), salario: C().centavosDigitado(l.salario), de: Number(l.de), ate: Number(l.ate) });
      }
      if (JSON.stringify(out) !== JSON.stringify(A.ed.quadro || [])) { A.ed.quadro = out; A.sujo = true; }
      return out;
    },

    async lancar() {
      const s = this.estado, A = L(), a = A.aberto;
      const quadro = this.guardarQuadro(false);
      if (!quadro) return;
      const P = window.OrionNovoPremissas;
      const faltas = P ? P.faltas(s.premissa) : ['Premissas não carregadas.'];
      if (faltas.length) { s.erro = 'As premissas de pessoal ainda não estão completas (Pessoas): falta ' + faltas.join(', ') + '.'; return this.render(); }
      if (!quadro.length) { s.erro = 'Informe ao menos uma linha do quadro.'; return this.render(); }
      const trav = A.travados(a);
      const calc = calcular(quadro, s.premissa, trav);
      const fora = [], aplicar = [];
      calc.forEach((m, k) => {
        const [cc, plano] = k.split('|');
        if (!C().lancamentoPermitido(A.D.cad, a.departamento.id, cc, plano)) { if (m.some((v) => v)) fora.push(`${cc} + ${plano}`); return; }
        aplicar.push({ cc, plano, m });
      });
      const tot = aplicar.reduce((t, x) => t + x.m.reduce((y, v) => y + v, 0), 0);
      const ccs = [...new Set(quadro.map((q) => q.cc))];
      const texto = `Vai substituir, nos meses abertos, os valores dos planos da folha nos centros ${ccs.join(', ')} (${aplicar.length} combinação(ões) centro × plano).\nTotal da folha calculada no ano: ${C().fmtReais(tot)}.` + (fora.length ? `\n\nFicam de fora (o departamento não orça): ${fora.join('; ')}.` : '') + '\n\nOs outros planos e centros não mudam.';
      if (!(window.MlJanela ? await window.MlJanela.confirmar({ titulo: 'Lançar a folha', texto, botao: 'Lançar' }) : window.confirm(texto))) return;
      A.marcar();
      aplicar.forEach((x) => {
        let l = A.ed.linhas.find((y) => y.cc === x.cc && y.plano === x.plano);
        if (!l) { if (!x.m.some((v) => v)) return; l = { cc: x.cc, plano: x.plano, m: new Array(12).fill(0), obs: 'Quadro de pessoal' }; A.ed.linhas.push(l); }
        for (let i = 0; i < 12; i++) if (!trav.has(i + 1)) l.m[i] = x.m[i];
      });
      A.ed.linhas.sort((p, q) => String(p.cc).localeCompare(String(q.cc), 'pt-BR', { numeric: true }) || String(p.plano).localeCompare(String(q.plano), 'pt-BR', { numeric: true }));
      A.sujo = true;
      const ov = document.getElementById('nfo-ov'); if (ov) { ov.style.display = 'none'; ov.innerHTML = ''; } this.estado = null;
      toast('Folha lançada na grade. Confira e clique em Salvar.');
      A.render();
    },

    render() {
      const ov = document.getElementById('nfo-ov'), s = this.estado;
      if (!ov || !s) return;
      const A = L(), a = A.aberto, dep = A.depDoCad(a.departamento.id), ccs = (dep && dep.ccs) || [], ro = s.pode ? '' : ' disabled';
      const P = window.OrionNovoPremissas, faltas = s.carregando ? [] : (P ? P.faltas(s.premissa) : ['Premissas não carregadas.']);
      const pr = s.premissa;
      const resumo = !pr ? '' : (() => {
        const pl = Object.entries(pr.planos || {}), nm = (k) => A.nomePl(k) || k;
        const sal = pl.filter(([, x]) => x.papel === 'salario').map(([k]) => nm(k));
        const enc = pl.filter(([, x]) => x.papel === 'encargo').map(([k, x]) => `${nm(k)} ${String(x.pct).replace('.', ',')}%`);
        const ben = pl.filter(([, x]) => x.papel === 'beneficio').map(([k, x]) => `${nm(k)} ${C().fmtReais(x.valor)}`);
        return `<div class="onc-mini" style="font-size:0.76rem;line-height:1.4;margin-bottom:8px">Premissas (Pessoas): dissídio ${pr.dissidioPct == null ? 'a informar' : String(pr.dissidioPct).replace('.', ',') + '%'} a partir de ${MESES[(pr.dissidioMes || 5) - 1]} · salário em ${esc(sal.join(', ') || '–')} · encargos: ${esc(enc.join('; ') || '–')} · benefícios: ${esc(ben.join('; ') || '–')}.</div>`;
      })();
      const mesSel = (i, k, v) => `<select${ro} class="nfo-i" onchange="OrionNovoFolha.campo(${i},'${k}',this.value)">${MESES.map((m, j) => `<option value="${j + 1}"${Number(v) === j + 1 ? ' selected' : ''}>${m}</option>`).join('')}</select>`;
      const linhas = s.linhas.map((l, i) => `<tr>
          <td class="is-cel"><select${ro} class="nfo-i" onchange="OrionNovoFolha.campo(${i},'cc',this.value)"><option value="">Centro…</option>${ccs.map((c) => `<option value="${esc(c)}"${c === l.cc ? ' selected' : ''}>${esc(c + ' ' + (A.nomeCc(c) || ''))}</option>`).join('')}</select></td>
          <td class="is-cel"><input${ro} class="nfo-i" value="${esc(l.cargo)}" placeholder="ex.: Analista" onchange="OrionNovoFolha.campo(${i},'cargo',this.value)"></td>
          <td class="is-cel"><input${ro} class="nfo-i" style="text-align:right" value="${esc(l.qtd)}" onchange="OrionNovoFolha.campo(${i},'qtd',this.value)"></td>
          <td class="is-cel"><input${ro} class="nfo-i" style="text-align:right" value="${esc(l.salario)}" placeholder="R$ por pessoa" onchange="OrionNovoFolha.campo(${i},'salario',this.value)"></td>
          <td class="is-cel">${mesSel(i, 'de', l.de)}</td><td class="is-cel">${mesSel(i, 'ate', l.ate)}</td>
          <td class="is-x">${s.pode ? `<button type="button" title="Tirar" onclick="OrionNovoFolha.tirar(${i})"><span class="ico-lixeira" aria-hidden="true"></span></button>` : ''}</td></tr>`).join('');
      ov.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true" style="width:min(980px,96vw);max-width:96vw;max-height:94vh;padding:0;display:flex;flex-direction:column">
        <style>.nfo-i{width:100%;height:30px;box-sizing:border-box;padding:0 8px;border:1px solid #cbd5e1;border-radius:6px;font:inherit;background:#fff}#nfo-ov td.is-x{text-align:center}#nfo-ov td.is-x button{border:0;background:none;cursor:pointer;color:#64748b}</style>
        <div class="modal-header" style="display:flex;justify-content:space-between;align-items:center;padding:16px 20px 10px;margin:0"><h3 style="margin:0;font-size:1.05rem">Quadro de pessoal · ${esc(a.departamento.nome)}</h3><button type="button" class="btn btn-fechar" onclick="OrionNovoFolha.fechar()">Fechar</button></div>
        <div style="padding:4px 20px 12px;overflow:auto;font-size:0.84rem">
          ${s.erro ? `<div class="onc-aviso is-erro">${esc(s.erro)}</div>` : ''}
          ${s.carregando ? '<p>Carregando as premissas…</p>' : faltas.length ? `<div class="onc-aviso is-info">As premissas de pessoal deste ciclo ainda não estão completas (Pessoas preenche em "Premissas de pessoal"): falta ${esc(faltas.join(', '))}. Dá para montar o quadro e calcular depois.</div>` : resumo}
          <div class="cc-scroll" style="max-height:50vh"><table class="cc-table"><colgroup><col style="width:260px"><col><col style="width:80px"><col style="width:140px"><col style="width:84px"><col style="width:84px"><col style="width:40px"></colgroup>
            <thead><tr><th>Centro de custo</th><th>Cargo</th><th class="is-right">Pessoas</th><th class="is-right">Salário mensal</th><th>Entra em</th><th>Sai em</th><th></th></tr></thead><tbody>${linhas}</tbody></table></div>
          ${s.pode ? '<button type="button" class="btn btn-outline" style="height:36px;margin-top:8px" onclick="OrionNovoFolha.mais()">+ Linha</button>' : ''}
          <div class="onc-mini" style="font-size:0.72rem;margin-top:8px">O salário é por pessoa, antes do dissídio. Meses fechados e de realizado do forecast não mudam.</div>
        </div>
        ${s.pode ? `<div style="display:flex;justify-content:flex-end;gap:8px;padding:10px 20px 16px"><button type="button" class="btn btn-outline" style="height:40px" onclick="OrionNovoFolha.fechar()">Guardar o quadro e fechar</button><button type="button" class="btn btn-primary" style="height:40px" onclick="OrionNovoFolha.lancar()"${faltas.length || s.carregando ? ' disabled' : ''}>Calcular e lançar</button></div>` : ''}
      </div>`;
    }
  };

  window.OrionNovoFolha = F;
})();
