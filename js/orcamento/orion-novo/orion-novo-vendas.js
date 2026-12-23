/* Órion › Orçamento e Forecast › Lançamento de VENDAS E DISTRATOS (16/12/2026, pedido do Marcelo: trazer o orçamento
 * de vendas, distratos e o Kardex para a seção nova).
 *
 * Mesmas regras e mesma tela de edição da grade de vendas do Órion atual (orion-orcamento-grade.js, orion-orcamentos.js,
 * orion-receita-vendas.js), sem copiar o código: OrionNovoVendasApp é um objeto que herda de OrionOrcamentosApp
 * (Object.create) com estado próprio. Herda: abas Orçamento de vendas / distratos / Vendas líquidas / Kardex / Receita das
 * vendas, estoque disponível hoje no Sienge e ponte até o ano do orçamento, previsão de distratos pela planilha da
 * Controladoria, ticket médio das últimas vendas, IPCA em cascata no ticket, repetir nos meses seguintes, Excel e
 * "ajustar as vendas ao estoque". Troca: onde grava (orion_novo_lancamentos/<ciclo>_<dep>_VENDAS, campo `vendas` no
 * formato do Órion: {cc, cc_nome, plano_venda, mes, vendas, ticket, vgv, obs}), meses travados (os do lançamento novo),
 * quem edita (regra do lançamento novo) e o desenho em volta (cabeçalho, enviar, reabertura).
 * A trava de estoque ao salvar é a mesma do Órion (estoque negativo não grava; administrador pode gravar marcando).
 * Os onclick do HTML herdado chamam OrionOrcamentosApp.*: o HTML é reescrito para OrionNovoVendasApp.* antes de ir à tela.
 * Nunca grava nas coleções do Órion atual. */
(function () {
  'use strict';
  const O = window.OrionOrcamentosApp;
  if (!O) return;
  const L = () => window.OrionNovoLancamentoApp;
  const B = () => window.OrionBanco;
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const toast = (m, t) => { if (typeof window.showToast === 'function') window.showToast(m, t || 'success'); };
  const confirmar = (o) => (window.MlJanela ? window.MlJanela.confirmar(o) : Promise.resolve(window.confirm(o.texto || o.titulo)));

  /** Soma do documento: VGV líquido (vendas − distratos), unidades vendidas e distratadas. */
  function resumo(vendas) {
    let vgv = 0, un = 0, dist = 0;
    (vendas || []).forEach((v) => { const n = Number(v.vendas) || 0; vgv += Number(v.vgv) || 0; if (n < 0) dist += -n; else un += n; });
    return { vgv, un, dist };
  }

  const V = Object.create(O);
  Object.assign(V, {
    // estado próprio (não mexe no estado da tela do Órion atual)
    _doc: null, _gravada: '', aberto: null, edicao: null, passaFiltro: null, modoTipo: null, tipo: 'orcamentos',
    estoqueVendas: null, unidadesVendas: null, situacaoVendas: null, ponteVendas: null, _ticketSienge: null, aviso: '', erro: '',

    resumo,

    async abrirDoc(doc) {
      const Lc = L(), C = this.C();
      this._doc = null; // a tela só desenha as vendas depois de tudo pronto
      this.cadDep = Lc.D.cad; this.fechamento = Lc.D.fech;
      if (!this.planosVenda) {
        try { const pp = await window.OrionStore.ler('planos_pagamento', []); this.planosVenda = (pp.itens || []).map((x) => x.nome).filter(Boolean); } catch (e) { this.planosVenda = []; }
      }
      this.aberto = { cab: { _id: doc._id, ano: Number(doc.ano), tipo: 'VENDAS', descricao: doc.ciclo, versao: '', departamento: doc.departamento, status: doc.status }, vendas: doc.vendas || [], itens: [], base: null };
      const nomes = (Lc.D.cad && Lc.D.cad.nomesCc) || {};
      const grade = C.vendasParaGrade(doc.vendas || []).map((l) => Object.assign(l, { cc_nome: l.cc_nome || nomes[l.cc] || '' }));
      this.edicao = { modo: 'vendas', grade, linhas: [], erros: [], salvando: false, abaVendas: 'vendas', recolhidos: {}, busca: '' };
      this._gravada = JSON.stringify(this.edicao.grade);
      this._doc = doc;
    },
    fecharDoc() { this._doc = null; this.aberto = null; this.edicao = null; },
    sujo() { return !!this.edicao && JSON.stringify(this.edicao.grade) !== this._gravada; },

    // ---- o que muda em relação à tela do Órion atual ----
    render() { L().render(); },
    mesesTravados() { return [...L().travados(this._doc)].sort((a, b) => a - b); },
    podeEditarCab() { return !L().motivoSemEdicao(this._doc); },
    cancelarEdicao() { return L().voltar(); },
    excelNome(sufixo) { const d = this._doc; return `${sufixo}_vendas_${d.ano}_${String(d.departamento.nome).replace(/\W+/g, '_')}.xlsx`; },
    /** O Excel de vendas do Órion decide pelo estado da tela antiga (A.edicao): roda com o estado desta tela só durante a chamada (síncrona). */
    comoVendas(nome, args) {
      const guard = O.edicao;
      O.edicao = this.edicao;
      try { return Object.getPrototypeOf(this)[nome].apply(this, args || []); } finally { O.edicao = guard; }
    },
    excelModelo() { return this.comoVendas('excelModelo'); },
    excelExportar() { return this.comoVendas('excelExportar'); },
    excelImportar(input) { return this.comoVendas('excelImportar', [input]); },
    excelAplicar() { return this.comoVendas('excelAplicar'); },
    htmlExcel() { return this.comoVendas('htmlExcel'); },

    /** Diferenças célula a célula (unidades e ticket) entre duas grades, para o histórico. */
    diferencas(de, para) {
      const k = (l) => `${l.cc}|${l.plano_venda || ''}|${l.distrato ? 'D' : ''}`;
      const a = new Map(de.map((l) => [k(l), l])), b = new Map(para.map((l) => [k(l), l])), out = [];
      new Set([...a.keys(), ...b.keys()]).forEach((key) => {
        const x = a.get(key), y = b.get(key), [cc, pv, d] = key.split('|');
        for (let m = 0; m < 12; m++) ['vendas', 'ticket'].forEach((campo) => {
          const v0 = x ? Number(x.meses[m][campo]) || 0 : 0, v1 = y ? Number(y.meses[m][campo]) || 0 : 0;
          if (v0 !== v1) out.push({ cc, plano: (pv || 'sem plano') + (d ? ' (distrato)' : ''), mes: m + 1, campo, antes: v0, depois: v1 });
        });
      });
      return out;
    },

    /** Salvar (e Enviar): valida como o Órion, confere o estoque no Sienge (mesma trava) e grava no lançamento novo. */
    async salvarEdicao(mudar) {
      const e = this.edicao, doc = this._doc, Lc = L(), C = this.C();
      if (!e || !doc || e.salvando || e.conferindo) return false;
      const motivo = Lc.motivoSemEdicao(doc);
      if (motivo) { e.erros = [motivo]; this.render(); return false; }
      e.erros = C.validarVendas(e.grade, C.vendasParaGrade(doc.vendas || []), this.mesesTravados());
      if (e.erros.length) { this.render(); return false; }
      e.conferindo = true; e.aviso = 'Conferindo o estoque no Sienge antes de salvar…'; this.render();
      const ccs = [...new Set(e.grade.map((l) => String(l.cc)))];
      this.estoqueVendas = this.estoqueVendas || {};
      ccs.forEach((cc) => { delete this.estoqueVendas[cc]; }); // sempre o estoque de agora
      try { await this.carregarEstoqueVendas(); } catch (err) { /* vira erro abaixo */ }
      const kx = this.kardexVendas(() => true), erros = [];
      kx.forEach((p) => {
        if (p.erro || p.e0 == null) erros.push(`Não consegui conferir o estoque de ${p.cc} ${p.nome} no Sienge. Tente salvar de novo em instantes.`);
        else if (p.primeiroNeg >= 0) erros.push(`Sem estoque para orçar: ${p.cc} ${p.nome} — em ${C.MESES[p.primeiroNeg]} o estoque fica ${p.fim[p.primeiroNeg]} (disponível hoje no Sienge: ${p.e0}).`);
      });
      e.aviso = ''; e.conferindo = false;
      const soEstoque = erros.length > 0 && erros.every((x) => x.indexOf('Sem estoque para orçar') === 0);
      if (erros.length && !(soEstoque && e.ignorarEstoque)) { e.erros = erros; e.estoqueBloq = soEstoque; e.ignorarEstoque = false; this.render(); return false; }
      const quem = Lc.D && window.OrionStore && window.OrionStore.usuario ? window.OrionStore.usuario() : this.usuarioEmail();
      const liberada = erros.length ? { por: quem, em: new Date().toISOString(), empreendimentos: kx.filter((p) => p.primeiroNeg >= 0).map((p) => p.cc) } : null;
      e.estoqueBloq = false; e.ignorarEstoque = false;
      const vendas = C.gradeParaVendas(e.grade, Number(doc.ano));
      e.salvando = true; this.render();
      try {
        const atual = await Lc.lerDoc(doc._id);
        if (!atual) throw new Error('O lançamento não existe mais no banco. Clique em Atualizar.');
        if (Number(atual.rev) !== Number(doc.rev)) throw new Error(`${atual.alterado_por || 'Outra pessoa'} gravou este lançamento depois que você abriu. Suas alterações não foram gravadas: volte, clique em Atualizar e refaça.`);
        if (mudar && atual.status !== doc.status) throw new Error('A situação do lançamento mudou. Clique em Atualizar.');
        const agora = new Date().toISOString();
        const cels = this.diferencas(C.vendasParaGrade(atual.vendas || []), e.grade).map((x) => Object.assign({ em: agora, por: quem }, x));
        const r = resumo(vendas);
        const novo = Object.assign({}, atual, {
          vendas, linhas: [], vgv: r.vgv, unidades: { vendas: r.un, distratos: r.dist }, trava_estoque_liberada: liberada,
          historico_celulas: (atual.historico_celulas || []).concat(cels).slice(-3000),
          rev: Number(atual.rev || 0) + 1, alterado_em: agora, alterado_por: quem,
          historico: (atual.historico || []).concat([{ em: agora, por: quem, acao: mudar ? mudar.acao : 'salvar', de: atual.status, para: mudar ? mudar.para : atual.status, motivo: '', alteradas: cels.length, linhas: e.grade.length, total: r.vgv }])
        });
        if (mudar) novo.status = mudar.para;
        delete novo._id;
        await B().setDoc(B().doc(B().db, window.OrionNovoLancamento.COL, doc._id), novo);
        const salvo = Object.assign({ _id: doc._id }, novo), i = Lc.D.docs.findIndex((x) => x._id === doc._id);
        if (i >= 0) Lc.D.docs[i] = salvo; else Lc.D.docs.push(salvo);
        Lc.aberto = salvo; this._doc = salvo;
        this.aberto.vendas = vendas; this.aberto.cab.status = salvo.status;
        this._gravada = JSON.stringify(e.grade);
        e.salvando = false; e.erros = [];
        e.aviso = liberada ? `Gravado com estoque negativo, liberado por ${quem} (fica marcado no lançamento).` : '';
        toast(mudar ? 'Enviado para aprovação.' : 'Lançamento salvo.');
        this.render();
        return true;
      } catch (err) { e.salvando = false; e.erros = [err.message || String(err)]; this.render(); return false; }
    },
    async enviar() {
      const e = this.edicao, d = this._doc;
      if (!e.grade.length) return toast('O lançamento não tem linhas.', 'error');
      const r = resumo(this.C().gradeParaVendas(e.grade, Number(d.ano)));
      if (!(await confirmar({ titulo: 'Enviar para aprovação', texto: `Enviar vendas e distratos de ${d.departamento.nome} (${r.un} venda(s), ${r.dist} distrato(s), VGV líquido ${this.C().fmtReais(r.vgv, true)}) para o diretor ou gerente aprovar? Depois de enviado, só volta a ser editado se quem aprova devolver.`, botao: 'Enviar' }))) return;
      await this.salvarEdicao({ acao: 'enviar', para: 'Em aprovação' });
    },

    // ---- desenho ----
    /** Cartões e tabela por empreendimento (só leitura): usados no Aprovar e no topo do lançamento. */
    htmlResumo(doc, comTabela) {
      const C = this.C(), M = C.MESES, f = (c) => C.fmtReais(c, true);
      const r = resumo(doc.vendas), ra = doc.anterior && doc.anterior.vendas ? resumo(doc.anterior.vendas) : null;
      const card = (tit, val, sub) => `<div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px 14px;background:#fff;min-width:200px"><div style="font-size:0.7rem;font-weight:700;color:#64748b;text-transform:uppercase">${tit}</div><div style="font-size:1.15rem;font-weight:800;color:#1c2e24">${val}</div><div style="font-size:0.72rem;color:#64748b">${sub || ''}</div></div>`;
      const dif = (a, b, fm) => `${a - b >= 0 ? '+' : ''}${fm(a - b)}`;
      let html = `<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px">
        ${card('VGV líquido do ano', f(r.vgv), 'vendas − distratos, ticket × unidades')}
        ${card('Unidades vendidas', r.un.toLocaleString('pt-BR'), `${r.dist.toLocaleString('pt-BR')} distrato(s) · líquidas ${(r.un - r.dist).toLocaleString('pt-BR')}`)}
        ${ra ? card('Contra a versão anterior', dif(r.vgv, ra.vgv, f), `${esc(doc.anterior.rotulo || '')} · unidades ${dif(r.un, ra.un, (x) => x.toLocaleString('pt-BR'))}, distratos ${dif(r.dist, ra.dist, (x) => x.toLocaleString('pt-BR'))}`) : ''}</div>`;
      if (!comTabela) return html;
      const por = new Map();
      (doc.vendas || []).forEach((v) => {
        const k = String(v.cc);
        if (!por.has(k)) por.set(k, { cc: k, nome: v.cc_nome || (this.cadDep && this.cadDep.nomesCc ? this.cadDep.nomesCc[k] : '') || '', un: new Array(12).fill(0), di: new Array(12).fill(0), vgv: new Array(12).fill(0) });
        const p = por.get(k), m = Number(v.mes) - 1, n = Number(v.vendas) || 0;
        if (m < 0 || m > 11) return;
        if (n < 0) p.di[m] += -n; else p.un[m] += n;
        p.vgv[m] += Number(v.vgv) || 0;
      });
      const soma = (a) => a.reduce((s, x) => s + x, 0), num = (x) => (x ? x.toLocaleString('pt-BR') : '–');
      const corpo = [...por.values()].sort((a, b) => a.cc.localeCompare(b.cc, 'pt-BR', { numeric: true })).map((p) => `
        <tr class="og-grupo"><td title="${esc(p.cc + ' ' + p.nome)}"><b>${esc(p.cc)}</b> ${esc(p.nome)}</td>${p.vgv.map((v) => `<td class="is-right">${v ? f(v) : '–'}</td>`).join('')}<td class="is-right"><b>${f(soma(p.vgv))}</b></td></tr>
        <tr><td style="padding-left:18px">vendas (un.)</td>${p.un.map((v) => `<td class="is-right">${num(v)}</td>`).join('')}<td class="is-right">${num(soma(p.un))}</td></tr>
        <tr><td style="padding-left:18px;color:#b91c1c">distratos (un.)</td>${p.di.map((v) => `<td class="is-right" style="color:#b91c1c">${num(v)}</td>`).join('')}<td class="is-right" style="color:#b91c1c">${num(soma(p.di))}</td></tr>`).join('');
      return html + `<div class="cc-scroll nlc-grade"><table class="cc-table"><colgroup><col style="width:260px">${M.map(() => '<col style="width:92px">').join('')}<col style="width:110px"></colgroup>
        <thead><tr><th>Empreendimento (VGV líquido)</th>${M.map((m) => `<th class="is-right">${m}</th>`).join('')}<th class="is-right">Total</th></tr></thead>
        <tbody>${corpo || `<tr><td colspan="14" style="text-align:center;padding:24px">Sem vendas.</td></tr>`}</tbody></table></div>`;
    },

    /** Tela do lançamento de vendas dentro do Lançamento novo. */
    htmlTela() {
      const Lc = L(), a = this._doc, e = this.edicao, Ci = window.OrionNovoCiclos, C = this.C();
      const motivo = Lc.motivoSemEdicao(a), pode = !motivo;
      const hist = (a.historico || []).slice(-1)[0];
      const devolvido = hist && hist.para === 'Rascunho' && hist.de === 'Em aprovação';
      const trav = this.mesesTravados();
      // o "Cancelar" de baixo fazia o mesmo que o "‹ Voltar" de cima: sai (18/12/2026, checagem das abas)
      let corpo = this.htmlEdicaoVendas().split('OrionOrcamentosApp.').join('OrionNovoVendasApp.').replace('Salvar orçamento', 'Salvar')
        .replace(/<button type="button" class="btn btn-secondary" onclick="OrionNovoVendasApp\.cancelarEdicao\(\)">Cancelar<\/button>\s*/, '');
      // Vendas líquidas, Kardex e Receita só mostram: sem a barra de incluir linha (empreendimento, plano, distrato, Incluir linha)
      if (['vendas', 'distratos'].indexOf(e.abaVendas || 'vendas') < 0) {
        const ib = corpo.indexOf('id="og-busca-v"'), i0 = ib >= 0 ? corpo.indexOf('</div>', ib) + 6 : -1, i1 = corpo.indexOf('Incluir linha</button>');
        if (i0 > 5 && i1 > i0) corpo = corpo.slice(0, i0) + corpo.slice(i1 + 'Incluir linha</button>'.length);
      } else {
        // a aba diz o que é a linha: sem a caixa "distrato" (marcada na aba de vendas, a linha sumia da tela) (18/12/2026)
        const ehDist = e.abaVendas === 'distratos';
        corpo = corpo.replace(/<label[^>]*><input type="checkbox" id="oo-nv-dist"[^>]*> distrato<\/label>/, `<input type="hidden" id="oo-nv-dist"${ehDist ? ' checked' : ''}>`)
          .replace('>Incluir linha</button>', `>${ehDist ? 'Incluir distrato' : 'Incluir venda'}</button>`);
      }
      const r = resumo(C.gradeParaVendas(e.grade, Number(a.ano)));
      return `<div class="nlc-cab"><button type="button" class="btn btn-outline" style="height:36px" onclick="OrionNovoLancamentoApp.voltar()">‹ Voltar</button>
          <span class="nlc-tit">${esc(a.departamento.nome)} · Vendas e distratos</span>${Lc.htmlVersaoCab ? Lc.htmlVersaoCab(a) : ''}<span>${esc(Lc.ciclo(a.cicloId) ? Ci.rotulo(Lc.ciclo(a.cicloId)) : a.ciclo)}</span>${Lc.seloStatus(a.status)}
          <span class="onc-mini" style="font-size:0.74rem">Atualizado ${esc(String(a.alterado_em || '').slice(0, 16).replace('T', ' '))} por ${esc(a.alterado_por || '–')}</span>
          <span class="onc-mini" style="font-size:0.74rem">Na tela: ${r.un} venda(s), ${r.dist} distrato(s), VGV líquido ${C.fmtReais(r.vgv, true)}${this.sujo() ? ' · <b style="color:#b45309">não salvo</b>' : ''}</span>
          <span class="onc-esp" style="flex:1"></span>
          ${Lc.htmlBotoesVersao ? Lc.htmlBotoesVersao(a) : ''}
          ${pode ? `<button type="button" class="btn btn-primary" style="height:36px" onclick="OrionNovoVendasApp.enviar()"${e.salvando ? ' disabled' : ''}>Enviar para aprovação</button>` : ''}
          ${a.status === 'Aprovado' && Lc.podePedirReabertura(a) ? `<button type="button" class="btn btn-outline" style="height:36px" onclick="OrionNovoLancamentoApp.pedirReabertura()">Pedir reabertura</button>` : ''}</div>
        ${devolvido ? `<div class="onc-aviso is-erro">Devolvido para ajuste por ${esc(hist.por)}${hist.motivo ? ': "' + esc(hist.motivo) + '"' : '.'}</div>` : ''}
        ${motivo ? `<div class="onc-aviso is-info">${esc(motivo)} (as abas e o Kardex continuam abertos para consulta)</div>` : ''}
        ${a.trava_estoque_liberada ? `<div class="onc-aviso is-info">Gravado com estoque negativo em ${esc((a.trava_estoque_liberada.empreendimentos || []).join(', '))}, liberado por ${esc(a.trava_estoque_liberada.por)}.</div>` : ''}
        <div class="onc-mini" style="font-size:0.74rem;margin:4px 0 8px">Mesmas regras da grade de vendas do Órion: unidades × ticket médio por empreendimento e plano de venda; distrato em linha própria; o Kardex lê o estoque disponível hoje no Sienge; ao salvar, estoque negativo não grava.${trav.length ? ` Meses travados: ${trav.map((m) => C.MESES[m - 1]).join(', ')}.` : ''}</div>
        <div id="nvd-area" class="${pode ? '' : 'nvd-ro'}">${corpo}</div>`;
    },
    /** Depois de desenhar: só leitura desliga os campos e as ações de edição (as abas continuam). */
    depois() {
      const box = document.getElementById('nvd-area');
      if (!box || !box.classList.contains('nvd-ro')) return;
      box.querySelectorAll('input, select, textarea').forEach((x) => { if (x.id !== 'og-busca-v') x.disabled = true; });
      box.querySelectorAll('.og-barra button, .og-barra label.btn, button[title="Remover"]').forEach((x) => { x.style.display = 'none'; });
    }
  });

  window.OrionNovoVendasApp = V;
})();
