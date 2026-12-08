/* Órion › Book de resultados › prévia da apresentação, slide a slide (08/12/2026).
 * Antes de gerar o PowerPoint, mostra cada slide do modelo com os números do Book: título, cartões, gráfico
 * (desenhado na tela com o visual escolhido), tabela e o comentário. Na prévia só se escolhe o visual dos
 * gráficos, o texto dos comentários e quais slides entram — os números não se alteram. As escolhas ficam
 * guardadas com o período (rascunho do book), junto dos comentários. O desenho final é o do modelo. */
(function () {
  const A = window.OrionBookApp;
  if (!A) return;
  const VIS = [['original', 'Original do modelo'], ['colunas', 'Colunas'], ['barras', 'Barras (deitado)'], ['linhas', 'Linhas'], ['tabela', 'Tabela'], ['cartoes', 'Cartões']];
  const des = (t) => String(t || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const textos = (xml) => (xml.match(/<a:p>[\s\S]*?<\/a:p>/g) || []).map((p) => (p.match(/<a:t>([^<]*)<\/a:t>/g) || []).map((t) => des(t.slice(5, -6))).join('')).filter((t) => t.trim()).join('\n');

  Object.assign(A, {
    pv: null, pvFora: {},
    async montarPrevia(id) {
      const m = (this.modelos || []).find((x) => x.id === id); if (!m) return;
      const cols = this.colunas();
      try {
        this.mdMsg = 'Montando a prévia com os números do Book (a primeira vez pode levar uns minutos)…'; this.pv = null; this.render(); this.lendo = 'Montando a prévia com os números do Book…'; this.pintar();
        const ehCen = m.tipo === 'cenarios';
        let D, V, S, AU;
        if (ehCen) { const C = await this.dadosCenarios(); D = { T: C.TB }; V = C.V; S = C.S; AU = this.textosCen(V); }
        else { await this.carregarTudo(); D = this.dadosSlides ? this.dadosSlides(cols) : { v: {}, T: {}, S: {} }; V = Object.assign(this.valores(cols), D.v); S = Object.assign(this.series(cols), D.S); AU = this.textosAuto(V); }
        const L = await this.lerPptx(await this.arquivoDe(m));
        const relsDe = (arq) => arq.replace(/slides\/(slide\d+\.xml)$/, 'slides/_rels/$1.rels');
        const slides = [];
        for (let i = 0; i < L.slides.length; i++) {
          const n = i + 1;
          const x = await L.Z.file(L.slides[i].arq).async('string'), rels = L.Z.file(relsDe(L.slides[i].arq)) ? await L.Z.file(relsDe(L.slides[i].arq)).async('string') : '';
          const caixas = (x.match(/<p:sp>[\s\S]*?<\/p:sp>/g) || []).filter((sp) => !/<p:ph\b[^>]*type="(sldNum|ftr|dt)"/.test(sp)).map(textos).filter(Boolean);
          const blocos = [], tabelas = [];
          for (const fr of x.match(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/g) || []) {
            const b = /name="\{\{bloco:([a-z0-9_]+)\}\}"/i.exec(fr), t = /name="\{\{tabela:([a-z0-9_]+)\}\}"/i.exec(fr);
            if (b) {
              const rid = /<c:chart\b[^>]*r:id="([^"]+)"/.exec(fr), alvo = rid ? new RegExp('Id="' + rid[1] + '"[^>]*Target="([^"]+)"').exec(rels) || new RegExp('Target="([^"]+)"[^>]*Id="' + rid[1] + '"').exec(rels) : null;
              let tipo = 'colunas', cores = [], tit = '';
              if (alvo) { const cx = L.Z.file('ppt/' + alvo[1].replace(/^\.\.\//, '')); if (cx) { const cs = await cx.async('string'); tipo = /<c:lineChart>/.test(cs) ? 'linhas' : /<c:barDir val="bar"\/>/.test(cs) ? 'barras' : 'colunas'; cores = (cs.match(/<c:ser>[\s\S]*?<\/c:ser>/g) || []).map((s) => (/<c:spPr>[\s\S]*?<a:srgbClr val="([0-9A-Fa-f]{6})"/.exec(s) || [])[1] || '105436'); const tt = /<c:title>[\s\S]*?<\/c:title>/.exec(cs); tit = tt ? textos(tt[0]) : ''; } }
              blocos.push({ b: b[1], tipo, cores, tit });
            } else if (t) {
              const rows = fr.match(/<a:tr\b[\s\S]*?<\/a:tr>/g) || [], cel = (r) => (r.match(/<a:tc\b[\s\S]*?<\/a:tc>/g) || []).map(textos);
              const corpo = rows.slice(1).filter((r) => !/^total/i.test((cel(r)[0] || '').trim()));
              tabelas.push({ t: t[1], cab: rows[0] ? cel(rows[0]) : [], cap: Math.max(1, corpo.length) });
            }
          }
          const com = [...new Set((x.match(/\{\{texto_([a-z0-9_]+)\}\}/gi) || []).map((s) => s.slice(8, -2)))];
          slides.push({ n, caixas, blocos, tabelas, com });
        }
        const ch = this.chaveFoto(this.tipo, this.ano, this.n);
        this._auto = AU; this._autoDe = ch;
        const T = this.textos || {};
        try { if (T.__visuais) this.mdEscolhas = Object.assign({}, JSON.parse(T.__visuais)); } catch (e) { /* sem escolhas */ }
        try { this.pvFora[m.id] = T['__fora_' + m.id] ? new Set(JSON.parse(T['__fora_' + m.id])) : new Set(this.foraDe(Object.assign({}, m), L.slides.length)); } catch (e) { /* todos */ }
        this.pv = { id: m.id, ch, i: 0, slides, V, S, TB: D.T, AU, rot: ehCen ? 'cenários de lançamento' : cols[0].rot };
        this.mdMsg = '';
      } catch (e) { this.mdMsg = 'Não foi possível montar a prévia: ' + (e.message || e); }
      this.lendo = ''; this.pintar(); this.render();
    },
    /** PDF da apresentação (conversão do Microsoft 365: mesmo desenho do PowerPoint). */
    async verPdf(id) {
      try {
        this.pvPdfMsg = 'Gerando o PowerPoint e convertendo em PDF no Microsoft 365…'; this.render();
        const blob = await this.gerar(id, 'blob'); if (!blob) throw new Error(this.mdMsg || 'Não foi possível gerar a apresentação.');
        this.lendo = 'Convertendo em PDF no Microsoft 365 da empresa…'; this.pintar();
        const buf = new Uint8Array(await blob.arrayBuffer()); let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        const auth = window.MouraAuth, token = auth && typeof auth.getIntegraToken === 'function' ? await auth.getIntegraToken() : '';
        const h = { 'Content-Type': 'application/json' }; if (token) h['X-Integra-Token'] = token;
        const r = await fetch('/api/book-pdf', { method: 'POST', headers: h, body: JSON.stringify({ b64: btoa(bin) }) });
        if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.codigo === 'nao-configurado' ? 'A conversão em PDF ainda não está ligada: falta o Israel liberar a permissão do Microsoft 365. Enquanto isso, use "Gerar a apresentação" e abra o PowerPoint.' : (j.error || 'Falha na conversão (' + r.status + ').')); }
        const pdf = await r.blob();
        if (this.pvPdf) URL.revokeObjectURL(this.pvPdf);
        this.pvPdf = URL.createObjectURL(pdf); this.pvPdfBlob = pdf; this.pvPdfMsg = '';
      } catch (e) { this.pvPdfMsg = e.message || String(e); }
      this.lendo = ''; this.pintar(); this.render();
    },
    baixarPdf() { if (this.pvPdfBlob) this.baixar(this.pvPdfBlob, ((this.pv || {}).rot === 'cenários de lançamento' ? 'Cenários de lançamento 2028-2035' : 'Book de resultados ' + String((this.pv || {}).rot || '').replace('/', '-')) + '.pdf'); },
    pvIr(i) { if (!this.pv) return; this.pv.i = Math.max(0, Math.min(this.pv.slides.length - 1, i)); this.render(); },
    pvIncluir(n, on) { const id = this.pv.id, s = this.pvFora[id] || (this.pvFora[id] = new Set()); if (on) s.delete(n); else s.add(n); this.setTexto('__fora_' + id, JSON.stringify([...s])); this.render(); },
    pvVisual(b, v) { this.setEscolha(b, v); this.setTexto('__visuais', JSON.stringify(this.mdEscolhas || {})); this.render(); },
    pvTroca(s) {
      const V = this.pv.V, T = this.textos || {};
      return String(s || '').replace(/\{\{([a-z0-9_]+)\}\}/gi, (m, k) => { if (/^texto_/.test(k)) { const c = k.slice(6); return T[c] || this.pv.AU[c] || ''; } return V[k] == null || V[k] === '' ? '–' : V[k]; });
    },
    pvCel(c) { const o = c && typeof c === 'object', t = o ? c.t : c; return `<td${o && c.cor ? ` style="color:#${c.cor};font-weight:600"` : ''}${o && c.b ? ' class="mf-forte"' : ''}>${this.esc(t == null ? '' : t)}</td>`; },
    pvTabela(tb) {
      const D = this.pv.TB[tb.t]; if (!D) return `<p class="mf-neg">Tabela ${this.esc(tb.t)}: o Book não tem esses números.</p>`;
      const cab = (D.cab && D.cab[0]) || tb.cab.map((c) => this.pvTroca(c)), corpo = D.corpo(D.semCap ? 999 : tb.cap) || [];
      return `<div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr>${cab.map((c, j) => `<th class="${j ? '' : 'l'}">${this.esc(c)}</th>`).join('')}</tr></thead><tbody>${corpo.map((r) => `<tr>${r.map((c) => this.pvCel(c)).join('')}</tr>`).join('')}${(D.totais || []).map((r) => `<tr class="mf-forte">${r.map((c) => this.pvCel(c)).join('')}</tr>`).join('')}</tbody></table></div>`;
    },
    pvBloco(bl) {
      const S = this.pv.S[bl.b], vis = (this.mdEscolhas || {})[bl.b] || 'original';
      const sel = `<label>Visual<select class="idx-select" style="height:36px" onchange="OrionBookApp.pvVisual('${this.esc(bl.b)}', this.value)">${VIS.map(([v, t]) => `<option value="${v}" ${vis === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
      if (!S) return `<p class="mf-neg">Gráfico ${this.esc(bl.b)}: o Book não tem esses números.</p>`;
      const fmt = (v) => (v == null || !Number.isFinite(v) ? '–' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 }));
      let corpo;
      if (vis === 'tabela') corpo = `<div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l"></th>${S.cats.map((c) => `<th>${this.esc(c)}</th>`).join('')}<th>Total</th></tr></thead><tbody>${S.series.map((s) => `<tr><td class="l">${this.esc(s.nome)}</td>${s.vals.map((v) => `<td>${fmt(v)}</td>`).join('')}<td><b>${fmt(s.vals.reduce((t, v) => t + (Number(v) || 0), 0))}</b></td></tr>`).join('')}</tbody></table></div>`;
      else if (vis === 'cartoes') corpo = `<div class="mf-kpis">${S.series.filter((s) => s.vals.some((v) => v != null)).map((s) => `<div class="mf-kpi"><span>${this.esc(s.nome)}</span><strong>${fmt(s.vals.reduce((t, v) => t + (Number(v) || 0), 0))}</strong><small>soma do período do gráfico</small></div>`).join('')}</div>`;
      else corpo = `<div style="position:relative;height:300px"><canvas id="bkp-c-${this.esc(bl.b)}"></canvas></div>`;
      return `<div class="mf-barra" style="align-items:flex-end;justify-content:space-between"><b>${this.esc(this.pvTroca(S.titulo || bl.tit) || (this.BLOCOS && this.BLOCOS[bl.b]) || 'Gráfico')}</b>${sel}</div>${corpo}`;
    },
    htmlPrevia(sel, P) {
      const pv = this.pv && this.pv.id === sel.id && this.pv.ch === this.chaveFoto(this.tipo, this.ano, this.n) ? this.pv : null;
      const botao = `<button type="button" class="btn btn-secondary" style="height:40px" onclick="OrionBookApp.montarPrevia('${sel.id}')">${pv ? 'Atualizar a prévia' : 'Montar a prévia ' + (sel.tipo === 'cenarios' ? 'dos cenários' : 'de ' + this.esc(P.rot))}</button>`;
      if (!pv) return `<h4 class="bk-sec">Prévia da apresentação</h4><p class="bk-fonte">Mostra cada slide com os números do Book. Na prévia você escolhe o visual dos gráficos, ajusta os comentários e tira slides desta apresentação; os números não se alteram.</p><div class="mf-barra">${botao}</div>`;
      const s = pv.slides[pv.i], fora = this.pvFora[sel.id] || new Set(), dentro = !fora.has(s.n), T = this.textos || {};
      const tira = pv.slides.map((x, j) => `<button type="button" class="btn ${j === pv.i ? 'btn-primary' : 'btn-secondary'}" style="height:32px;min-width:38px;padding:0 8px;${fora.has(x.n) ? 'opacity:.45;text-decoration:line-through' : ''}" onclick="OrionBookApp.pvIr(${j})">${x.n}</button>`).join('');
      const usadas = new Set();
      const tit = s.caixas[0] || '', sub = s.caixas[1] || '';
      // título de seção logo antes de um comentário (ex.: "Leitura do mês") não é cartão: vai junto do comentário
      const ehCom = (t) => /^\{\{texto_[a-z0-9_]+\}\}$/i.test(String(t || '').trim());
      const resto = s.caixas.slice(2), titCom = new Set(resto.filter((t, j) => !ehCom(t) && ehCom(resto[j + 1])));
      const cx = resto.filter((t) => !ehCom(t) && !titCom.has(t)).map((t) => this.pvTroca(t)).filter((t) => t.trim());
      void usadas;
      // cartões do modelo: rótulo em maiúsculas, depois o valor e a nota
      const cards = [], soltos = []; let cur = null;
      cx.forEach((t) => { const so = t.replace(/[^A-Za-zÀ-ú]/g, ''); if (so.length >= 5 && so === so.toUpperCase() && t.length < 60) { cur = { rot: t, val: '', notas: [] }; cards.push(cur); } else if (cur && !cur.val && t.length < 40) cur.val = t; else if (cur && t.length < 160 && cur.notas.length < 2) cur.notas.push(t); else { soltos.push(t); cur = null; } });
      const titDe = {}; resto.forEach((t, j) => { if (titCom.has(t)) { const m2 = /\{\{texto_([a-z0-9_]+)\}\}/i.exec(resto[j + 1] || ''); if (m2) titDe[m2[1]] = t; } });
      const coms = s.com.map((k) => { const meu = T[k], au = pv.AU[k]; return `<label class="bk-txt">${titDe[k] ? this.esc(titDe[k]) + ' · ' : ''}Comentário: ${this.esc(k.replace(/_/g, ' '))} <small>${meu ? '· editado' + (au != null ? ` · <a href="javascript:void(0)" onclick="OrionBookApp.usarAuto('${this.esc(k)}')">voltar ao automático</a>` : '') : '· automático'}</small><textarea class="avsol-texto" rows="3" oninput="OrionBookApp.setTexto('${this.esc(k)}', this.value)">${this.esc(meu || au || '')}</textarea></label>`; }).join('');
      return `<h4 class="bk-sec">Prévia da apresentação · ${this.esc(pv.rot)}</h4>
        <div class="mf-barra" style="flex-wrap:wrap;gap:6px">${tira}</div>
        <div class="mf-barra" style="align-items:center;justify-content:space-between"><div><button type="button" class="btn btn-secondary" style="height:36px" onclick="OrionBookApp.pvIr(${pv.i - 1})" ${pv.i ? '' : 'disabled'}>◀ Anterior</button> <button type="button" class="btn btn-secondary" style="height:36px" onclick="OrionBookApp.pvIr(${pv.i + 1})" ${pv.i < pv.slides.length - 1 ? '' : 'disabled'}>Próximo ▶</button> <b>Slide ${s.n}</b> <small>(${pv.i + 1} de ${pv.slides.length})</small></div>
          <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" ${dentro ? 'checked' : ''} onchange="OrionBookApp.pvIncluir(${s.n}, this.checked)"> Incluir este slide nesta apresentação</label></div>
        ${this.pvPdf ? (() => { const dentroL = pv.slides.filter((x) => !fora.has(x.n)), pg = dentroL.findIndex((x) => x.n === s.n) + 1; return `<div style="display:grid;grid-template-columns:minmax(0,3fr) minmax(320px,2fr);gap:12px;align-items:start"><div>${pg ? `<iframe title="Prévia em PDF" src="${this.pvPdf}#page=${pg}&view=FitH" style="width:100%;height:560px;border:1px solid #dbe7df;border-radius:8px"></iframe>` : '<div class="mf-card"><p>Este slide está fora desta apresentação.</p></div>'}<p class="bk-fonte">PDF convertido pelo Microsoft 365: igual ao PowerPoint. Depois de mudar algo ao lado, clique em "Atualizar o PDF".</p></div><div>`; })() : ''}
        <div class="mf-card" style="border:1px solid #dbe7df;${dentro ? '' : 'opacity:.5'}">
          <h3 style="color:#105436;margin-bottom:4px">${this.esc(this.pvTroca(tit))}</h3>${sub ? `<p style="margin-top:0">${this.esc(this.pvTroca(sub))}</p>` : ''}
          ${cards.length ? `<div class="mf-kpis">${cards.map((c) => `<div class="mf-kpi"><span>${this.esc(c.rot)}</span>${c.val ? `<strong>${this.esc(c.val)}</strong>` : ''}${c.notas.map((n) => `<small style="white-space:pre-line">${this.esc(n)}</small>`).join('')}</div>`).join('')}</div>` : ''}
          ${soltos.map((t) => `<p class="${t.length > 140 ? 'bk-fonte' : ''}" style="white-space:pre-line">${this.esc(t)}</p>`).join('')}
          ${s.blocos.map((b) => this.pvBloco(b)).join('')}
          ${s.tabelas.map((t) => this.pvTabela(t)).join('')}
          ${coms}
        </div>
        ${this.pvPdf ? '</div></div>' : ''}
        <div class="mf-barra">${botao}<button type="button" class="btn btn-primary" style="height:40px" onclick="OrionBookApp.verPdf('${sel.id}')">${this.pvPdf ? 'Atualizar o PDF' : 'Ver em PDF (igual ao PowerPoint)'}</button>${this.pvPdf ? '<button type="button" class="btn btn-secondary" style="height:40px" onclick="OrionBookApp.baixarPdf()">Baixar PDF</button>' : ''}<button type="button" class="btn btn-secondary" style="height:40px" onclick="OrionBookApp.gravarRascunho()">Guardar escolhas e comentários do período</button><span>${this.esc(this.msgFech || '')}</span></div>
        ${this.pvPdfMsg ? `<p><b>${this.esc(this.pvPdfMsg)}</b></p>` : ''}
        <p class="bk-fonte">A prévia segue os números, a ordem e as cores do modelo; a posição exata das caixas e as fontes ficam como no PowerPoint gerado.</p>`;
    },
    desenharPrevia() {
      (this._pvCharts || []).forEach((c) => { try { c.destroy(); } catch (e) { /* já saiu */ } }); this._pvCharts = [];
      if (!this.pv || typeof window.Chart !== 'function') return;
      const s = this.pv.slides[this.pv.i]; if (!s) return;
      s.blocos.forEach((bl) => {
        const el = document.getElementById('bkp-c-' + bl.b), S = this.pv.S[bl.b]; if (!el || !S) return;
        let vis = (this.mdEscolhas || {})[bl.b] || 'original'; if (vis === 'original') vis = bl.tipo;
        const cor = (j) => '#' + (bl.cores[j] || bl.cores[bl.cores.length - 1] || '105436');
        const ds = S.series.map((x, j) => ({ label: x.nome, data: x.vals, backgroundColor: x.cores ? x.cores.map((c) => '#' + c) : cor(j), borderColor: cor(j), borderWidth: vis === 'linhas' ? 2 : 0, spanGaps: false, tension: 0 }));
        this._pvCharts.push(new window.Chart(el, { type: vis === 'linhas' ? 'line' : 'bar', data: { labels: S.cats, datasets: ds }, options: { indexAxis: vis === 'barras' ? 'y' : 'x', responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { display: ds.length > 1, position: 'top' } } } }));
      });
    }
  });
})();
