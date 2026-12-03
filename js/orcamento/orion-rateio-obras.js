/* Órion (transição) › Acompanhamento de obras › Rateio de obra entre produtos (03/12/2026).
 * Quando uma mesma obra atende dois produtos (ex.: Morada dos Ipês II e Reserva dos Ipês, em Boituva), os centros de custo da
 * obra (obra e projetos) são divididos entre os produtos pelo rateio informado pela Controladoria. Cada regra diz:
 *   - centros: os centros de custo da obra compartilhada (ex.: 14301, 14302);
 *   - produtos: o centro de venda de cada produto e o seu % (ex.: 14304 = 42,57%; 14305 = 57,43%; soma 100%).
 * No acompanhamento, cada empreendimento que tem um desses produtos passa a ter TODOS os centros da obra compartilhada, cada um
 * com o % do produto (o realizado e as contas em aberto do centro são multiplicados pelo %). Nada muda no Sienge nem no cadastro
 * de Centros de Custo do Integra: a regra fica guardada só no Órion (configuração "rateio_obras").
 * A regra pode ter também valores gastos fora do Sienge (lancamentos: { mes "AAAA-MM", valor em reais, descricao }), como os
 * gastos iniciais da Ellenco: entram como obra (04.03) já paga no mês informado, no 1º centro da regra, com o % do produto.
 * Centro incluído por uma regra nova só entra no cálculo depois de "Atualizar com o Sienge" daquele empreendimento. */
(function () {
  const A = window.OrionObrasApp;
  if (!A) return;
  const num = (v) => Number(String(v == null ? "" : v).replace(/\s/g, "").replace(",", ".")) || 0;
  const dig = (v) => String(v == null ? "" : v).replace(/\D/g, "");
  const fmtPct = (v) => (Math.round(Number(v) * 100) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  Object.assign(A, {
    rateioObras: [],
    rateioVersao: 0,
    /** Lê as regras e põe, em cada empreendimento com um dos produtos, os centros da obra compartilhada com o % do produto. */
    async aplicarRateioObras() {
      try {
        const r = await window.OrionStore.ler("rateio_obras", []);
        this.rateioObras = Array.isArray(r.itens) ? r.itens : [];
        this.rateioVersao = r.versao || 0;
      } catch (e) { this.rateioObras = []; }
      const nomeCc = (cc) => {
        const o = (this.obras || []).find((x) => x.cc === cc);
        if (o) return o.nome;
        const l = (window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || [];
        const c = l.find((x) => dig(x.id) === cc);
        return c ? c.name || c.nome || cc : cc;
      };
      (this.grupos || []).forEach((g) => {
        this.rateioObras.forEach((regra) => {
          const prod = (regra.produtos || []).find((p) => g.membros.some((m) => m.cc === dig(p.cc)));
          if (!prod) return;
          g.membros = g.membros.map((m) => Object.assign({}, m));
          (regra.centros || []).map(dig).filter(Boolean).forEach((cc) => {
            let m = g.membros.find((x) => x.cc === cc);
            if (!m) {
              const base = (this.obras || []).find((o) => o.cc === cc);
              m = Object.assign({ fase: g.status, cidade: "", participacao: 0, rateio: [] }, base || {}, { cc, nome: nomeCc(cc), acompanhar: true, incluidoPeloRateio: true });
              g.membros.push(m);
            }
            m.fator = num(prod.pct) / 100;
            m.rateioProduto = dig(prod.cc);
            m.rateioLancamentos = cc === dig((regra.centros || [])[0]) ? (regra.lancamentos || []) : [];
          });
          g.rateioObra = { centros: (regra.centros || []).map(dig), produto: dig(prod.cc), pct: num(prod.pct), lancamentos: regra.lancamentos || [] };
        });
      });
      // centros unidos: tudo o que está lançado nos centros "de" entra no empreendimento dos centros "para", no centro de mesmo final
      try {
        const r2 = await window.OrionStore.ler("centros_unidos", []);
        this.centrosUnidos = Array.isArray(r2.itens) ? r2.itens : [];
      } catch (e) { this.centrosUnidos = []; }
      const todosCcs = ((window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || []).map((c) => ({ cc: dig(c.id), nome: c.name || c.nome || "" }));
      (this.grupos || []).forEach((g) => {
        this.centrosUnidos.forEach((u) => {
          const de = dig(u.de), para = dig(u.para);
          if (!de || !para || !g.membros.some((m) => m.cc.indexOf(para) === 0 && m.cc.length === para.length + 2)) return;
          const origem = todosCcs.filter((c) => c.cc.indexOf(de) === 0 && c.cc.length === de.length + 2);
          g.membros = g.membros.map((m) => Object.assign({}, m));
          origem.forEach((c) => {
            if (g.membros.some((m) => m.cc === c.cc)) return;
            const base = (this.obras || []).find((o) => o.cc === c.cc);
            g.membros.push(Object.assign({ fase: g.status, cidade: "", participacao: 0, rateio: [] }, base || {}, { cc: c.cc, nome: c.nome, acompanhar: true, incluidoPeloRateio: true, contaComo: para + c.cc.slice(de.length) }));
          });
          g.centrosUnidos = { de, para, centros: origem.map((c) => c.cc), obs: u.obs || "" };
        });
      });
    },
    /** Entrada do centro já com o % do rateio de obra deste empreendimento (sem rateio: a própria entrada). */
    entradaDe(g, c) {
      const e = c && c.entrada;
      const m = g && (g.membros || []).find((x) => x.cc === c.cc);
      const f = m && typeof m.fator === "number" ? m.fator : 1;
      if (!e || f === 1) return e;
      this._rateioMemo = this._rateioMemo || new WeakMap();
      const memo = this._rateioMemo.get(e);
      if (memo && memo.f === f) return memo.v;
      const esc = (l) => (l || []).map((r) => Object.assign({}, r, { valor: Math.round((Number(r.valor) || 0) * f * 100) / 100 }));
      // valores gastos fora do Sienge: obra já paga no mês informado
      const fora = ((m && m.rateioLancamentos) || []).filter((x) => /^\d{4}-\d{2}$/.test(String(x.mes || "")) && Number(x.valor) > 0).map((x) => ({
        tipo: "OUTCOME", gid: "g_04_03", grupo: "OBRAS", plano: "", categoria: x.descricao || "Gasto fora do Sienge (rateio de obra)", mes: x.mes, valor: Number(x.valor), foraDoSienge: true }));
      const v = Object.assign({}, e, { real: esc(e.real).concat(esc(fora)), previsto: esc(e.previsto), fatorRateioObra: f });
      this._rateioMemo.set(e, { f, v });
      return v;
    },
    /** Centros do rateio que ainda não foram lidos para este empreendimento. */
    rateioFaltaLer(g) {
      const cache = this.cache && this.cache[g.chave];
      if (!(g.rateioObra || g.centrosUnidos) || !cache) return [];
      return g.membros.filter((m) => m.incluidoPeloRateio && !(cache.centros || []).some((c) => c.cc === m.cc)).map((m) => m.cc);
    },
    htmlUniaoNota(g) {
      if (!g || !g.centrosUnidos) return "";
      const u = g.centrosUnidos, falta = this.rateioFaltaLer(g);
      return `<div style="font-size:0.75rem;color:#105436;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:6px 10px;margin-bottom:8px">Centros unidos: tudo o que está lançado nos centros ${this.esc(u.de)}xx entra neste empreendimento, no centro ${this.esc(u.para)}xx de mesmo final (${u.centros.map((c) => `${this.esc(c)} → ${this.esc(u.para + c.slice(u.de.length))}`).join(", ")}).${falta.length ? ` <b style="color:#b45309">Falta ler ${this.esc(falta.join(", "))}: clique em Atualizar com o Sienge.</b>` : ""}</div>`;
    },
    htmlRateioNota(g) {
      if (!g || !g.rateioObra) return this.htmlUniaoNota(g);
      const falta = this.rateioFaltaLer(g);
      const ccs = g.membros.filter((m) => typeof m.fator === "number").map((m) => `${this.esc(m.cc)} ${this.esc(m.nome || "")}`).join("; ");
      const lf = (g.rateioObra.lancamentos || []).filter((x) => Number(x.valor) > 0).sort((x, y) => String(x.mes).localeCompare(String(y.mes)));
      const mesBr = (m) => String(m || "").split("-").reverse().join("/");
      const fora = lf.length ? `R$ ${lf.reduce((s2, x) => s2 + Number(x.valor), 0).toLocaleString("pt-BR", { minimumFractionDigits: 2 })} de ${mesBr(lf[0].mes)} a ${mesBr(lf[lf.length - 1].mes)} (${this.esc(lf[0].descricao || "gasto fora do Sienge")}; veja "Como lemos estes números")` : "";
      return `<div style="font-size:0.75rem;color:#105436;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:6px 10px;margin-bottom:8px">Rateio de obra entre produtos: a obra é compartilhada. Este empreendimento (centro ${this.esc(g.rateioObra.produto)}) fica com <b>${fmtPct(g.rateioObra.pct)}%</b> do realizado e das contas em aberto de: ${ccs}.${fora ? ` Também com o mesmo % do que foi gasto fora do Sienge: ${fora}.` : ""}${falta.length ? ` <b style="color:#b45309">Falta ler ${this.esc(falta.join(", "))}: clique em Atualizar com o Sienge.</b>` : ""}</div>`;
    }
  });

  // detalhe do empreendimento: nota do rateio no topo
  const detOrig = A.htmlDetalhe;
  A.htmlDetalhe = function () {
    const h = detOrig.apply(this, arguments);
    try {
      const g = (this.grupos || []).find((x) => x.id === this.aberto || x.chave === this.aberto);
      const nota = this.htmlRateioNota(g);
      return nota ? nota + h : h;
    } catch (e) { return h; }
  };

  // "Como lemos estes números": seção do rateio de obra e dos gastos fora do Sienge (Acompanhamento e DFC de empreendimentos)
  const fatosOrig = A.fatosComoLemos;
  if (typeof fatosOrig === "function") A.fatosComoLemos = function (item) {
    const f = fatosOrig.apply(this, arguments);
    try {
      const u = item && item.centrosUnidos;
      if (f && u) f.rateioHtml = (f.rateioHtml || "") + `<section><h4>Centros unidos</h4><p>Neste produto, tudo o que foi lançado nos centros ${this.esc(u.de)}xx entra no empreendimento, no centro ${this.esc(u.para)}xx de mesmo final (${u.centros.map((c) => `${this.esc(c)} → ${this.esc(u.para + c.slice(u.de.length))}`).join(", ")}): o pago, o que está em aberto e as vendas. Regra da Controladoria${u.obs ? ": " + this.esc(u.obs) : ""}.</p></section>`;
      const r = item && item.rateioObra;
      if (f && r) {
        const ccs = (item.membros || []).filter((m) => typeof m.fator === "number").map((m) => this.esc(m.cc)).join(", ");
        const fora = (r.lancamentos || []).filter((x) => Number(x.valor) > 0);
        const totFora = fora.reduce((s, x) => s + Number(x.valor), 0);
        const mes = (m) => String(m || "").split("-").reverse().join("/");
        const notas = [...new Set(fora.map((x) => x.nota).filter(Boolean))];
        f.rateioHtml = (f.rateioHtml || "") + `<section><h4>Rateio de obra entre produtos</h4><p>A obra deste empreendimento foi feita junto com outro produto. Os centros da obra (${ccs}) entram aqui com <b>${fmtPct(r.pct)}%</b> (centro de venda ${this.esc(r.produto)}): o pago, o que está em aberto no Sienge e o que foi gasto fora do Sienge são multiplicados por esse %. A regra é da Controladoria e fica em Obras acompanhadas › Rateio de obra entre produtos.</p>`
          + (fora.length ? `<p><b>Gastos fora do Sienge:</b> R$ ${totFora.toLocaleString("pt-BR", { minimumFractionDigits: 2 })} no total da obra, lançados como obra já paga de ${mes(fora[0].mes)} a ${mes(fora[fora.length - 1].mes)} (${fora.length} parcela(s)); aqui entra ${fmtPct(r.pct)}% disso.${notas.length ? " " + notas.map((n) => this.esc(n)).join(" ") : ""}</p>` : "")
          + `</section>`;
      }
    } catch (e) { /* sem nota */ }
    return f;
  };
  const comoOrig = A.htmlComoLemosPara;
  if (typeof comoOrig === "function") A.htmlComoLemosPara = function (fatos, fecharJs, extra) {
    if (fatos && fatos.rateioHtml) extra = fatos.rateioHtml + (extra || "");
    return comoOrig.call(this, fatos, fecharJs, extra);
  };

  /* ---------- edição (junto das obras acompanhadas) ---------- */
  const abrirOrig = A.abrirEditor;
  A.abrirEditor = function () {
    abrirOrig.apply(this, arguments);
    if (this.editor) this.editor.rateio = (this.rateioObras || []).map((r) => ({
      centros: (r.centros || []).join(", "),
      produtos: (r.produtos || []).map((p) => `${p.cc} = ${String(p.pct).replace(".", ",")}`).join("; "),
      lancamentos: (r.lancamentos || []).map((x) => `${x.mes} = ${Number(x.valor).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}${x.descricao ? " " + x.descricao : ""}`).join("; "),
      obs: r.obs || ""
    }));
    this.render();
  };
  Object.assign(A, {
    edRateio(i, campo, v) { const e = this.editor; if (!e || !e.rateio[i]) return; e.rateio[i][campo] = v; },
    edRateioNovo() { const e = this.editor; if (!e) return; e.rateio.push({ centros: "", produtos: "", lancamentos: "", obs: "" }); this.render(); },
    edRateioTirar(i) { const e = this.editor; if (!e) return; e.rateio.splice(i, 1); this.render(); },
    /** Converte as linhas do editor em regras; erro em texto quando algo não fecha. */
    rateioDoEditor() {
      const regras = [], erros = [];
      (this.editor.rateio || []).forEach((r, i) => {
        const centros = String(r.centros || "").split(/[,;\s]+/).map(dig).filter(Boolean);
        const produtos = String(r.produtos || "").split(/[;\n]+/).map((t) => { const x = /^\s*(\d{4,6})\s*[=:]\s*([\d.,]+)\s*%?\s*$/.exec(t); return x ? { cc: x[1], pct: num(x[2]) } : null; });
        if (!centros.length && !String(r.produtos || "").trim()) return;
        if (!centros.length) erros.push(`Regra ${i + 1}: informe os centros da obra.`);
        if (!produtos.length || produtos.some((p) => !p)) erros.push(`Regra ${i + 1}: escreva os produtos como "14304 = 42,57; 14305 = 57,43".`);
        else {
          const soma = produtos.reduce((s, p) => s + p.pct, 0);
          if (Math.abs(soma - 100) > 0.01) erros.push(`Regra ${i + 1}: os % dos produtos somam ${fmtPct(soma)}%; precisam somar 100%.`);
        }
        const lancamentos = [];
        String(r.lancamentos || "").split(/[;\n]+/).map((t) => t.trim()).filter(Boolean).forEach((t) => {
          const x = /^(\d{4}-\d{2})\s*=\s*([\d.]+(?:,\d+)?)\s*(.*)$/.exec(t);
          if (!x) { erros.push(`Regra ${i + 1}: escreva os valores fora do Sienge como "2021-03 = 1.184.948,82 gastos iniciais".`); return; }
          const antigo = ((this.rateioObras[i] || {}).lancamentos || []).find((y) => y.mes === x[1]);
          lancamentos.push(Object.assign({ mes: x[1], valor: Number(x[2].replace(/\./g, "").replace(",", ".")), descricao: x[3].trim() }, antigo && antigo.nota ? { nota: antigo.nota } : {}));
        });
        const regra = { centros, produtos: produtos.filter(Boolean), obs: String(r.obs || "").trim() };
        if (lancamentos.length) regra.lancamentos = lancamentos;
        regras.push(regra);
      });
      return { regras, erros };
    },
    htmlRateioEditor() {
      const e = this.editor, N = "OrionObrasApp";
      const linhas = (e.rateio || []).map((r, i) => `<tr>
        <td><input class="idx-select" style="height:30px;width:100%" value="${this.esc(r.centros)}" placeholder="14301, 14302" onchange="${N}.edRateio(${i}, 'centros', this.value)"></td>
        <td><input class="idx-select" style="height:30px;width:100%" value="${this.esc(r.produtos)}" placeholder="14304 = 42,57; 14305 = 57,43" onchange="${N}.edRateio(${i}, 'produtos', this.value)"></td>
        <td><input class="idx-select" style="height:30px;width:100%" value="${this.esc(r.lancamentos || "")}" placeholder="2021-03 = 1.184.948,82 gastos iniciais" onchange="${N}.edRateio(${i}, 'lancamentos', this.value)"></td>
        <td><input class="idx-select" style="height:30px;width:100%" value="${this.esc(r.obs)}" placeholder="de onde vem o rateio" onchange="${N}.edRateio(${i}, 'obs', this.value)"></td>
        <td class="is-center"><button type="button" class="btn btn-secondary" style="height:30px;padding:0 10px" onclick="${N}.edRateioTirar(${i})">Tirar</button></td></tr>`).join("");
      return `<div style="margin-top:16px"><div style="display:flex;justify-content:space-between;align-items:flex-end;gap:8px;margin-bottom:6px"><div><div style="font-weight:800;color:#105436">Rateio de obra entre produtos</div><div style="font-size:0.72rem;color:#64748b">Quando a mesma obra atende mais de um produto: os centros da obra (obra e projetos) entram em cada empreendimento com o % do produto. Os % precisam somar 100%.</div></div>
        <button type="button" class="btn btn-secondary" style="height:40px" onclick="${N}.edRateioNovo()">Nova regra</button></div>
        <div class="cc-scroll"><table class="cc-table"><colgroup><col style="width:200px"><col style="width:300px"><col style="width:300px"><col><col style="width:90px"></colgroup>
        <thead><tr><th>Centros da obra</th><th>Produtos (centro de venda = %)</th><th>Gastos fora do Sienge (mês = R$)</th><th>Observação</th><th></th></tr></thead>
        <tbody>${linhas || `<tr><td colspan="5" style="text-align:center;padding:12px;color:#94a3b8">Nenhuma obra compartilhada.</td></tr>`}</tbody></table></div></div>`;
    }
  });
  const edHtmlOrig = A.htmlEditor;
  A.htmlEditor = function () {
    const h = edHtmlOrig.apply(this, arguments);
    return this.editor && this.editor.rateio ? h + this.htmlRateioEditor() : h;
  };
  const edSalvarOrig = A.edSalvar;
  A.edSalvar = async function () {
    const e = this.editor;
    if (!e || !e.rateio) return edSalvarOrig.apply(this, arguments);
    const { regras, erros } = this.rateioDoEditor();
    if (erros.length) { e.erro = erros.join(" "); return this.render(); }
    const antes = JSON.stringify((this.rateioObras || []).map((r) => Object.assign({ centros: r.centros, produtos: r.produtos, obs: r.obs || "" }, r.lancamentos && r.lancamentos.length ? { lancamentos: r.lancamentos } : {})));
    if (JSON.stringify(regras) !== antes) {
      try { await window.OrionStore.gravar("rateio_obras", regras, this.rateioVersao); }
      catch (err) { e.erro = err.conflito ? "Outra pessoa alterou o rateio agora há pouco. Feche e abra de novo." : (err.message || String(err)); return this.render(); }
    }
    return edSalvarOrig.apply(this, arguments);
  };
})();
