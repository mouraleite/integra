/* Órion › Modelagem Financeira › Cenários de lançamento gravados e comparativo (08/12/2026).
 * - Guarda cenários com nome (datas de lançamento por produto, produtos desligados e o deslocamento geral), com quem
 *   gravou e quando: orion_config/modelagem_cenarios (lista; "arquivar" esconde, não apaga).
 * - Dois cenários fixos, sem gravar: "Atual (0+12)" (os vínculos da aba Vendas novas) e "Cenário 1 – sem Zarif"
 *   (o mesmo, com Zarif I e II desligados).
 * - "Sugerir datas" (menor exposição; refeito em 22/12/2026): só adia (nada antecipado), nada em dez/jan/fev, até 1 lançamento
 *   por mês, nenhum ano que tinha 2 ou mais lançamentos fica com menos de 2, e as fases do mesmo empreendimento guardam pelo
 *   menos o intervalo das datas atuais (FASES; decisão do Marcelo, 22/12/2026). Adia, um a um, o lançamento que mais melhora
 *   o menor caixa da Moura Leite, até não melhorar mais. Mostra a comparação antes; só muda a tabela em "Usar estas datas".
 * - Comparativo da Moura Leite (mesma simulação do Caixa projetado), de 2027 a dez/2035: menor caixa, meses negativos (2028 a 2035),
 *   caixa em dez/2030, dez/2032 e dez/2035, captação máxima sem juros (o quanto o caixa fica abaixo de zero no pior
 *   mês), lançamentos por ano e lançamentos adiados.
 * - window.OrionModelagemCenarios: os mesmos números para o Book de resultados (apresentação de cenários). */
(function () {
  const A = window.OrionModelagemApp;
  if (!A) return;
  const CHAVE = 'modelagem_cenarios';
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const idx = (k) => Number(k.slice(0, 4)) * 12 + Number(k.slice(5, 7)) - 1;
  const chave = (n) => Math.floor(n / 12) + '-' + String((n % 12) + 1).padStart(2, '0');
  const hojeK = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
  const rot = (k) => (k ? MES[Number(k.slice(5, 7)) - 1] + '/' + k.slice(2, 4) : '–');
  const rotLongo = (k) => (k ? MES[Number(k.slice(5, 7)) - 1] + '/' + k.slice(0, 4) : '–');
  const ehMes = (k) => /^\d{4}-\d{2}$/.test(k || '');
  const ANOS = []; for (let a = 2027; a <= 2035; a++) ANOS.push(String(a));
  const FIM = '2035-12';
  const FIXOS = [
    { id: 'atual', nome: 'Atual (0+12)', desc: 'Datas atuais de lançamento, com Zarif I e II', lanc: {}, ativo: {}, desl: 0, fixo: true },
    { id: 'c1', nome: 'Cenário 1 – sem Zarif', desc: 'Datas atuais, sem Zarif I e II', lanc: {}, ativo: { ML_ZARIF1: false, ML_ZARIF2: false }, desl: 0, fixo: true }
  ];
  /** Fases do mesmo empreendimento, em ordem (código do vínculo da aba Vendas novas). */
  const FASES = [['ML_CCESAR1', 'ML_CCESAR2'], ['RAMOS2', 'RAMOS3'], ['PIRA1', 'PIRA2', 'PIRA3'], ['ALTAVISTA1', 'ALTAVISTA2'], ['ML_ZARIF1', 'ML_ZARIF2']];
  const proibido = (k) => { const m = Number(k.slice(5, 7)); return m === 12 || m === 1 || m === 2; };
  /** Busca das datas (sem tela nem banco, para poder ser testada à parte).
   *  grupos: [{ cods, base (data atual), ini (data no cenário de partida) }] · avaliar(grupos) → { v, k } = menor caixa e o mês
   *  op: { passo(info), pausa(), parar() } · devolve { grupos com .data, passos, menor, parou } */
  async function buscarDatas(grupos, avaliar, op) {
    const ano = (k) => k.slice(0, 4);
    // cada fase aponta para a anterior que está no cenário, com o intervalo das datas atuais
    grupos.forEach((g) => { g.ant = null; g.prox = null; g.gap = 0; });
    FASES.forEach((f) => {
      let a = null;
      f.forEach((cod) => { const g = grupos.find((x) => x.cods.indexOf(cod) >= 0); if (!g) return; if (a) { g.ant = a; a.prox = g; g.gap = Math.max(1, idx(g.base) - idx(a.base)); } a = g; });
    });
    const contar = () => { const o = {}; grupos.forEach((g) => { const a = ano(g.data); o[a] = (o[a] || 0) + 1; }); return o; };
    grupos.forEach((g) => { g.data = g.ini; });
    const minAno = contar(); Object.keys(minAno).forEach((a) => { minAno[a] = Math.min(2, minAno[a]); });
    const proximoLivre = (k, g) => { let n = idx(k); for (let t = 0; t < 360; t++, n++) { const c = chave(n); if (!proibido(c) && !grupos.some((x) => x !== g && x.data === c)) return c; } return null; };
    // 1) acerta as regras sem antecipar: na ordem das datas (a fase anterior sempre primeiro), no 1º mês livre permitido
    const posto = new Set();
    const ordem = grupos.slice().sort((a, b) => a.ini.localeCompare(b.ini));
    grupos.forEach((g) => { g.data = '9999-11'; });
    const por = (g) => {
      if (posto.has(g)) return;
      if (g.ant) por(g.ant);
      const min = g.ant ? Math.max(idx(g.ini), idx(g.ant.data) + g.gap) : idx(g.ini);
      g.data = proximoLivre(chave(min), g) || chave(min); posto.add(g);
    };
    ordem.forEach(por);
    /** Muda a data de um grupo e empurra as fases seguintes o necessário; devolve quantos meses andou no total. */
    const mover = (g, novo) => {
      let d = idx(novo) - idx(g.data); g.data = novo;
      for (let a = g, x = g.prox; x; a = x, x = x.prox) {
        const min = idx(a.data) + x.gap;
        if (idx(x.data) >= min) break;
        const n = proximoLivre(chave(min), x); if (!n) return null;
        d += idx(n) - idx(x.data); x.data = n;
      }
      return d;
    };
    let atual = await avaliar(grupos), passos = 0, parou = false;
    op.passo({ passos, menor: atual });
    // 2) adia, um a um, o lançamento que mais melhora o menor caixa
    while (atual.v < -0.5 && passos < 120 && !parou) {
      let melhor = null;
      const antes = contar();
      for (const g of grupos) {
        if (op.parar()) { parou = true; break; }
        if (g.data > atual.k) continue; // lançar depois do pior mês não alivia esse mês
        const tent = []; let k = g.data;
        for (let t = 0; t < 6; t++) { const p = proximoLivre(chave(idx(k) + 1), g); if (!p) break; tent.push(p); k = p; }
        const depois = proximoLivre(chave(idx(atual.k) + 1), g);
        if (depois && tent.indexOf(depois) < 0) tent.push(depois);
        const foto = grupos.map((x) => x.data);
        for (const novo of tent) {
          const dist = mover(g, novo), agora = contar();
          const ok = dist != null && Object.keys(minAno).every((a) => (agora[a] || 0) >= minAno[a] || (agora[a] || 0) >= (antes[a] || 0));
          const m = ok ? await avaliar(grupos) : null;
          const datas = grupos.map((x) => x.data);
          grupos.forEach((x, i) => { x.data = foto[i]; });
          if (m && m.v > atual.v + 1000 && (!melhor || m.v > melhor.m.v + 0.5 || (Math.abs(m.v - melhor.m.v) <= 0.5 && dist < melhor.dist))) melhor = { datas, m, dist };
        }
        await op.pausa();
      }
      if (!melhor) break;
      if (parou) break; // parou no meio da rodada: fica com o último passo completo
      grupos.forEach((x, i) => { x.data = melhor.datas[i]; }); atual = melhor.m; passos += 1;
      op.passo({ passos, menor: atual });
    }
    return { grupos, passos, menor: atual, parou };
  }
  const mi = (v) => (v == null || !Number.isFinite(v) ? '–' : (v / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
  /** Nome curto do produto (sem a cidade do começo) e a cidade, da viabilidade ou do nome do vínculo ("Cidade - Nome"). */
  const partes = (l, doc) => {
    const emp = String(l.emp || '');
    const m = emp.match(/^([^-]+?)\s+-\s+(.+)$/);
    // nome da viabilidade do Integra (com acentos), sem a data da versão, o tipo e notas entre parênteses de planilha
    const pn = String((doc && doc.project_name) || '').replace(/^\d{2}\/\d{2}\/\d{4}\s*-\s*/, '').replace(/\s*-\s*(Loteamento|Incorpora[cç][aã]o)\s*$/i, '').replace(/\s*\(planilha[^)]*\)\s*/i, ' ').trim();
    const nome = pn || (m ? m[2] : emp).replace(/\s*\((ML|Triade)[^)]*\)\s*$/i, '').trim();
    return { nome, cidade: String((doc && doc.city) || (m ? m[1] : '') || '').trim() };
  };

  Object.assign(A, {
    cenSalvos: null, cenSel: null, cenNome: '', cenRegra: '', cenMsg: '', cenSug: null, cenCache: {}, cenAtivo: 'atual',

    async carregarCenSalvos(forcar) {
      if (this.cenSalvos && !forcar && !this.cenSalvos.erro) return;
      this.cenSalvos = { lendo: true, itens: [], versao: 0 };
      try { const r = await window.OrionStore.ler(CHAVE, []); this.cenSalvos = { itens: r.itens || [], versao: r.versao || 0 }; }
      catch (e) { this.cenSalvos = { itens: [], versao: 0, erro: e.message || String(e) }; }
      this.render();
    },
    /** Cenários que aparecem: os dois fixos e os gravados não arquivados. */
    cenLista() { return FIXOS.concat(((this.cenSalvos || {}).itens || []).filter((c) => !c.arquivado)); },
    cenPorId(id) { return this.cenLista().find((c) => c.id === id) || null; },
    /** Cenário em edição (aba) → por código do vínculo (o que se grava). */
    cenAtualPorCod() {
      const c = this.cen || { lanc: {}, ativo: {}, desl: 0 }, L = this.viab.linhas, out = { lanc: {}, ativo: {}, desl: c.desl || 0 };
      Object.entries(c.lanc || {}).forEach(([i, k]) => { if (L[i]) out.lanc[L[i].cod] = k; });
      Object.entries(c.ativo || {}).forEach(([i, a]) => { if (L[i] && !!a !== !!L[i].ativo) out.ativo[L[i].cod] = !!a; });
      return out;
    },
    /** Abre um cenário na aba (por código → posição dos vínculos de hoje). */
    abrirCen(id) {
      const s = this.cenPorId(id);
      if (!s) return;
      const L = this.viab.linhas, c = { lanc: {}, ativo: {}, desl: s.desl || 0 };
      L.forEach((l, i) => { if (s.lanc && s.lanc[l.cod]) c.lanc[i] = s.lanc[l.cod]; if (s.ativo && s.ativo[l.cod] != null) c.ativo[i] = !!s.ativo[l.cod]; });
      this.cen = c; this.cenAtivo = id; this.cenNome = s.fixo ? '' : s.nome; this.cenRegra = s.fixo ? '' : s.desc || ''; this.cenMsg = ''; this.cenSug = null;
      this.render();
    },
    async gravarCen() {
      const nome = String(this.cenNome || '').trim();
      if (!nome) { this.cenMsg = 'Dê um nome ao cenário antes de gravar.'; this.render(); return; }
      if (FIXOS.some((f) => f.nome.toLowerCase() === nome.toLowerCase())) { this.cenMsg = 'Esse nome é de um cenário fixo; escolha outro.'; this.render(); return; }
      this.cenMsg = 'Gravando…'; this.render();
      try {
        const r = await window.OrionStore.ler(CHAVE, []);
        const itens = (r.itens || []).slice(), x = this.cenAtualPorCod();
        const quem = window.OrionStore.usuario(), em = new Date().toISOString();
        const i = itens.findIndex((c) => !c.arquivado && String(c.nome).toLowerCase() === nome.toLowerCase());
        const novo = { id: i >= 0 ? itens[i].id : 'cen_' + Date.now().toString(36), nome, desc: this.cenRegra || (i >= 0 ? itens[i].desc || '' : ''), lanc: x.lanc, ativo: x.ativo, desl: x.desl, por: quem, em, criadoPor: i >= 0 ? itens[i].criadoPor || itens[i].por : quem, criadoEm: i >= 0 ? itens[i].criadoEm || itens[i].em : em };
        if (i >= 0) itens[i] = Object.assign({}, itens[i], novo); else itens.push(novo);
        const ver = await window.OrionStore.gravar(CHAVE, itens, r.versao);
        this.cenSalvos = { itens, versao: ver }; this.cenAtivo = novo.id; this.cenCache = {};
        this.cenMsg = i >= 0 ? `Cenário "${nome}" atualizado.` : `Cenário "${nome}" gravado.`;
      } catch (e) { this.cenMsg = e.message || String(e); }
      this.render();
    },
    async arquivarCen(id) {
      const s = this.cenPorId(id);
      if (!s || s.fixo) return;
      if (!window.confirm(`Arquivar o cenário "${s.nome}"? Ele sai da lista, mas continua guardado.`)) return;
      try {
        const r = await window.OrionStore.ler(CHAVE, []);
        const itens = (r.itens || []).map((c) => (c.id === id ? Object.assign({}, c, { arquivado: true, arquivadoPor: window.OrionStore.usuario(), arquivadoEm: new Date().toISOString() }) : c));
        const ver = await window.OrionStore.gravar(CHAVE, itens, r.versao);
        this.cenSalvos = { itens, versao: ver };
        if (this.cenSel) delete this.cenSel[id];
        if (this.cenAtivo === id) this.cenAtivo = '';
        this.cenMsg = `Cenário "${s.nome}" arquivado.`;
      } catch (e) { this.cenMsg = e.message || String(e); }
      this.render();
    },
    togCenSel(id, on) { this.cenSel = this.cenSel || {}; if (on) this.cenSel[id] = true; else delete this.cenSel[id]; this.render(); },

    /** Vínculos com as datas e o liga/desliga de um cenário (mesma regra da aba: só lançamento futuro muda de data). */
    linhasDe(s) {
      const hj = hojeK();
      return this.viab.linhas.map((l) => {
        const futuro = ehMes(l.lanc) && l.lanc > hj;
        let lanc = l.lanc;
        const alvo = s.lanc && s.lanc[l.cod];
        if (futuro && alvo) lanc = alvo > hj ? alvo : l.lanc;
        else if (futuro && s.desl) { const n = chave(idx(l.lanc) + s.desl); lanc = n > hj ? n : chave(idx(hj) + 1); }
        const at = s.ativo && s.ativo[l.cod] != null ? !!s.ativo[l.cod] : !!l.ativo;
        return Object.assign({}, l, { lanc, ativo: at });
      });
    },
    entML(v) { return (v.entidades || []).find((e) => /^M_MOURA_LEITE\.XLSX$/i.test(String(e.arquivo || '')) && this.dados[e.chave]) || null; },
    /** Caixa da Moura Leite num conjunto de vínculos. */
    caixaML(v, linhas) {
      const e = this.entML(v);
      if (!e) return null;
      const R = this.comLinhas(linhas, () => this.simularCaixa(v));
      return R[e.chave] || null;
    },
    /** Lançamentos (produto + mês; as duas linhas do Parque Cidade II contam uma vez). */
    lancamentos(linhas) {
      const vistos = {}, out = [];
      linhas.forEach((l) => {
        if (!l.ativo || !ehMes(l.lanc)) return;
        const doc = (this.viab.docs || []).find((d) => d._id === l.viabId);
        const p = partes(l, doc), k = p.nome.toUpperCase() + '|' + l.lanc;
        if (vistos[k]) { vistos[k].cods.push(l.cod); return; }
        vistos[k] = { nome: p.nome, cidade: p.cidade, lanc: l.lanc, cods: [l.cod] };
        out.push(vistos[k]);
      });
      return out.sort((a, b) => a.lanc.localeCompare(b.lanc));
    },
    /** Todos os números de um cenário para o comparativo e a apresentação (R$; meses 'AAAA-MM'). */
    calcularCen(v, s) {
      const ck = JSON.stringify([this.versaoId, this.viab.versao, this.ponte && this.ponte.data, this.viab.linhas.map((l) => l.viabId).join(), s.lanc || {}, s.ativo || {}, s.desl || 0]);
      if (this.cenCache[ck]) return this.cenCache[ck];
      const linhas = this.linhasDe(s), base = this.viab.linhas.map((l) => Object.assign({}, l));
      const X = this.caixaML(v, linhas);
      if (!X) return null;
      const ks = Object.keys(X.saldo).sort().filter((k) => k <= FIM); // horizonte da apresentação: até dez/2035
      let menor = { v: Infinity, k: '' };
      ks.forEach((k) => { if (X.saldo[k] < menor.v) menor = { v: X.saldo[k], k }; });
      const neg = ks.filter((k) => k >= this.ponte.kProj && X.saldo[k] < -0.5); // meses da projeção (antes, o DFC do Integra)
      const lanc = this.lancamentos(linhas), lancBase = this.lancamentos(base);
      const porAno = {}; ANOS.forEach((a) => { porAno[a] = lanc.filter((x) => x.lanc.slice(0, 4) === a).length; });
      // adiados e desligados em relação ao Atual (por produto)
      const hj = hojeK(), difs = [];
      lancBase.forEach((b) => {
        if (b.lanc <= hj) return;
        const n = lanc.find((x) => x.cods.some((c) => b.cods.indexOf(c) >= 0));
        if (!n) difs.push({ nome: b.nome, cidade: b.cidade, atual: b.lanc, novo: '', meses: null, desligado: true });
        else if (n.lanc !== b.lanc) difs.push({ nome: b.nome, cidade: b.cidade, atual: b.lanc, novo: n.lanc, meses: idx(n.lanc) - idx(b.lanc) });
      });
      difs.sort((a, b) => (b.meses == null ? -1 : b.meses) - (a.meses == null ? -1 : a.meses));
      const mantidos = lancBase.filter((b) => b.lanc > hj && !difs.some((d) => d.nome === b.nome && d.atual === b.lanc)).map((b) => b.nome);
      const serie = ks.map((k) => ({ k, v: X.saldo[k] }));
      const r = {
        id: s.id, nome: s.nome, desc: s.desc || '',
        menor: menor.k ? menor : null, negativos: neg.length, negDe: neg[0] || '', negAte: neg.length ? neg[neg.length - 1] : '',
        cx: { '2030': X.saldo['2030-12'], '2032': X.saldo['2032-12'], '2035': X.saldo['2035-12'] },
        captacao: menor.k ? Math.max(0, -menor.v) : null,
        porAno, totalLanc: ANOS.reduce((t, a) => t + porAno[a], 0), lanc, difs, mantidos, serie,
        desligados: linhas.filter((l, i) => !l.ativo && base[i].ativo).map((l) => partes(l, (this.viab.docs || []).find((d) => d._id === l.viabId)).nome)
      };
      this.cenCache[ck] = r;
      return r;
    },

    buscarDatas,
    /** Menor caixa da Moura Leite por conjunto de datas, sem refazer a simulação inteira a cada tentativa.
     *  A Moura Leite não distribui nem recebe aporte: o caixa dela = caixa com os produtos das SPEs (simulação completa, que
     *  mexe em aportes e dividendos) + a soma acumulada do fluxo de cada produto próprio. Os dois ficam guardados por data. */
    avaliadorML(v, s) {
      const L = this.linhasDe(s), kProj = this.ponte.kProj, daML = (l) => String(l.modelo).toUpperCase() === 'MOURA_LEITE';
      const cSpe = {}, cMl = {};
      const base = (linhas) => {
        const ck = linhas.filter((l) => !daML(l)).map((l) => l.cod + (l.ativo ? l.lanc : 'x')).join('|');
        if (!cSpe[ck]) { const X = this.caixaML(v, linhas.map((l) => (daML(l) ? Object.assign({}, l, { ativo: false }) : l))); const ks = Object.keys(X.saldo).sort().filter((k) => k <= FIM); cSpe[ck] = { ks, v: ks.map((k) => X.saldo[k]) }; }
        return cSpe[ck];
      };
      const proprio = (l, ks) => {
        const ck = l.cod + '|' + l.lanc;
        if (!cMl[ck]) { const m = this.viabMeses(l) || {}; let c = 0; cMl[ck] = ks.map((k) => { if (k >= kProj && m[k]) c += m[k].fl; return c; }); }
        return cMl[ck];
      };
      /** datas: { código: 'AAAA-MM' } → { ks, saldo } */
      const serie = (datas) => {
        const linhas = L.map((l) => (datas[l.cod] ? Object.assign({}, l, { lanc: datas[l.cod] }) : l));
        const B = base(linhas), t = B.v.slice();
        linhas.forEach((l) => { if (!l.ativo || !daML(l)) return; const a = proprio(l, B.ks); for (let i = 0; i < t.length; i++) t[i] += a[i]; });
        return { ks: B.ks, saldo: t };
      };
      return {
        serie,
        menor: (datas) => { const r = serie(datas); let m = { v: Infinity, k: '' }; r.saldo.forEach((x, i) => { if (x < m.v) m = { v: x, k: r.ks[i] }; }); return m; }
      };
    },
    /** Lançamentos futuros e ligados de um cenário (as duas linhas do Parque Cidade II andam juntas). */
    gruposDe(s) {
      const hj = hojeK(), L = this.viab.linhas, grupos = [];
      this.linhasDe(s).forEach((l, i) => {
        if (!l.ativo || !ehMes(l.lanc) || !(L[i].lanc > hj)) return;
        const nome = String(l.emp).toUpperCase(), g = grupos.find((x) => x.nome === nome && x.base === L[i].lanc);
        if (g) { g.cods.push(l.cod); return; }
        grupos.push({ nome, base: L[i].lanc, ini: l.lanc, cods: [l.cod], i });
      });
      return grupos;
    },
    /** Sugestão de datas de menor exposição, a partir do cenário aberto (ou da própria sugestão, em "Continuar a busca"). */
    async sugerirDatas(continuar) {
      const v = this.versaoAtual(), velha = this.cenSug;
      if (!v || !this.entML(v) || (velha && velha.rodando)) return;
      const cont = continuar && velha && velha.prop;
      const aberto = cont ? velha.aberto : this.cenAtualPorCod(), partida = cont ? velha.prop : aberto;
      const doNome = this.cenPorId(this.cenAtivo);
      const S = { rodando: true, passos: 0, antes: cont ? velha.passos : 0, menor: null, aberto, nome: cont ? velha.nome : this.cenIgual(aberto, doNome) ? doNome.nome : 'Cenário em edição' };
      this.cenSug = S; this.cenMsg = ''; this.render();
      const t0 = Date.now(), LIMITE = 120000;
      await new Promise((ok) => setTimeout(ok, 30));
      try {
        const av = this.avaliadorML(v, partida), grupos = this.gruposDe(partida);
        const datas = () => { const o = {}; grupos.forEach((g) => g.cods.forEach((c) => { o[c] = g.data; })); return o; };
        const r = await buscarDatas(grupos, () => av.menor(datas()), {
          pausa: () => new Promise((ok) => setTimeout(ok, 0)),
          parar: () => { if (this.cenSug !== S || S.pedirParar) return true; if (Date.now() - t0 > LIMITE) { S.tempoEsgotado = true; return true; } return false; },
          passo: (x) => { S.passos = S.antes + x.passos; S.menor = x.menor; const el = document.getElementById('mf-sug-and'); if (el && this.cenSug === S) el.innerHTML = this.textoSugAndando(S); }
        });
        if (this.cenSug !== S) return; // abriu outro cenário no meio
        S.prop = { lanc: Object.assign({}, partida.lanc, datas()), ativo: Object.assign({}, partida.ativo), desl: 0 };
        S.parou = r.parou; S.tempo = Math.round((Date.now() - t0) / 1000);
        // confere com a simulação completa: vale sempre a completa
        const cheia = this.calcularCen(v, Object.assign({ id: '_sug', nome: 'Sugestão' }, S.prop));
        S.divergiu = !cheia || !cheia.menor || Math.abs(cheia.menor.v - r.menor.v) > 1;
        S.rodando = false;
      } catch (e) { S.rodando = false; S.erro = e.message || String(e); }
      this.render();
    },
    cenIgual(x, s) {
      if (!s) return false;
      const a = this.linhasDe(x), b = this.linhasDe(s);
      return a.every((l, i) => l.lanc === b[i].lanc && !!l.ativo === !!b[i].ativo);
    },
    pararSug() { if (this.cenSug && this.cenSug.rodando) { this.cenSug.pedirParar = true; } },
    descartarSug() { this.cenSug = null; this.render(); },
    /** Leva a sugestão para a tabela "Lançamentos do cenário" (gravar continua sendo outro passo, com nome). */
    usarSug() {
      const S = this.cenSug;
      if (!S || !S.prop) return;
      const L = this.viab.linhas, c = { lanc: {}, ativo: {}, desl: 0 };
      L.forEach((l, i) => { if (S.prop.lanc[l.cod] && S.prop.lanc[l.cod] !== l.lanc) c.lanc[i] = S.prop.lanc[l.cod]; if (S.prop.ativo[l.cod] != null) c.ativo[i] = !!S.prop.ativo[l.cod]; });
      this.cen = c; this.cenAtivo = ''; this.cenNome = ''; this.cenSug = null;
      this.cenRegra = 'Menor exposição de caixa: nada antecipado, nada em dez/jan/fev, até 1 lançamento por mês, ao menos 2 por ano (nos anos que já tinham 2 ou mais) e o intervalo atual entre as fases do mesmo empreendimento.';
      this.cenMsg = 'Datas sugeridas levadas para a tabela "Lançamentos do cenário". Ainda não estão gravadas: dê um nome e clique em Gravar cenário.';
      this.render();
    },
    textoSugAndando(S) { return `<b>Procurando datas…</b> ${S.passos} adiamento(s)${S.menor ? `; menor caixa da Moura Leite até agora: R$ ${mi(S.menor.v)} mi (${rotLongo(S.menor.k)})` : ''}.`; },
    /** Quadro da sugestão: botão, andamento e a comparação antes de mexer na tabela. */
    htmlSugestao(v) {
      const S = this.cenSug, cod = this.cenAtualPorCod(), sel = this.cenPorId(this.cenAtivo);
      const nomeAberto = this.cenIgual(cod, sel) ? sel.nome : 'Cenário em edição';
      const cab = `<h3>Sugestão de datas (menor exposição de caixa)</h3>
        <p>Parte do cenário aberto e adia, um a um, o lançamento que mais melhora o menor caixa da Moura Leite até dez/2035. Regras: nada antecipado, nada em dez/jan/fev, até 1 lançamento por mês, ano com 2 ou mais não fica com menos de 2 e as fases do mesmo empreendimento guardam pelo menos o intervalo das datas atuais.</p>`;
      if (S && S.rodando) return `<div class="mf-card">${cab}<p id="mf-sug-and">${this.textoSugAndando(S)}</p><button type="button" class="btn btn-secondary" onclick="OrionModelagemApp.pararSug()">Parar</button></div>`;
      const botao = `<p><button type="button" class="btn btn-primary" onclick="OrionModelagemApp.sugerirDatas()">Sugerir datas</button> <small>Partindo de: <b>${this.esc(nomeAberto)}</b>. Para partir de outro, abra-o em "Cenários gravados".</small></p>`;
      if (!S) return `<div class="mf-card">${cab}${botao}</div>`;
      if (S.erro) return `<div class="mf-card">${cab}<p class="mf-erro">${this.esc(S.erro)}</p>${botao}</div>`;
      const a = this.calcularCen(v, Object.assign({ id: '_aberto', nome: S.nome }, S.aberto)), b = this.calcularCen(v, Object.assign({ id: '_sug', nome: 'Sugestão' }, S.prop));
      const la = this.linhasDe(S.aberto), vistos = {};
      const muda = this.gruposDe(S.aberto).map((g) => ({ g, l: this.viab.linhas[g.i], de: la[g.i].lanc, para: S.prop.lanc[g.cods[0]] })).filter((x) => x.para && x.para !== x.de && !vistos[x.g.cods[0]] && (vistos[x.g.cods[0]] = 1)).sort((x, y) => x.para.localeCompare(y.para));
      const n = (x) => `<td class="${x < 0 ? 'mf-neg' : ''}">${mi(x)}</td>`;
      const linha = (t, f, dif) => `<tr><td class="l">${t}</td>${f(a)}${f(b)}<td>${dif}</td></tr>`;
      const df = (x, y) => { const d = y - x; return Math.abs(d) < 5e4 ? '=' : (d > 0 ? '+' : '-') + mi(Math.abs(d)); }, di = (x, y) => (x === y ? '=' : (y > x ? '+' : '-') + Math.abs(y - x));
      const menor = (r) => `<td class="${r.menor.v < 0 ? 'mf-neg' : ''}">${mi(r.menor.v)} <small>(${rot(r.menor.k)})</small></td>`;
      const cxs = ['2030', '2032', '2035'].map((y) => linha('Caixa em dez/' + y, (r) => n(r.cx[y]), df(a.cx[y], b.cx[y]))).join('');
      const piorou = b.cx['2035'] < a.cx['2035'] - 5e4;
      return `<div class="mf-card">${cab}
        <p><b>${muda.length ? `Sugestão pronta: ${muda.length} lançamento(s) mudam de data.` : 'Não achei datas melhores que as do cenário aberto.'}</b> A tabela abaixo ainda não mudou e nada foi gravado.${S.parou ? ` <b>A busca parou antes do fim${S.tempoEsgotado ? ' (limite de 2 minutos)' : ''}</b>: dá para continuar de onde parou.` : ''}</p>
        ${S.divergiu ? '<p class="mf-erro">A conta rápida da busca não bateu com a simulação completa. Os números abaixo são os da simulação completa.</p>' : ''}
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Moura Leite, em R$ milhões</th><th>${this.esc(S.nome)}</th><th>Sugestão</th><th>Diferença</th></tr></thead><tbody>
          ${linha('Menor caixa até dez/2035', menor, df(a.menor.v, b.menor.v))}
          ${linha(`Meses com caixa negativo (${this.ponte.kProj.slice(0, 4)} a 2035)`, (r) => `<td>${r.negativos || '–'}</td>`, di(a.negativos, b.negativos))}
          ${cxs}${linha('Lançamentos de 2027 a 2035', (r) => `<td>${r.totalLanc}</td>`, di(a.totalLanc, b.totalLanc))}</tbody></table></div>
        ${piorou ? '<p><small>Adiar lançamentos alivia o pior mês, mas parte do dinheiro deles passa a entrar depois de 2035: por isso o caixa de dez/2035 fica menor.</small></p>' : ''}
        ${muda.some((x) => x.para > FIM) ? `<p><small><b>Fica para depois de 2035:</b> ${muda.filter((x) => x.para > FIM).map((x) => this.esc(x.l.emp) + ' (' + rot(x.para) + ')').join('; ')}.</small></p>` : ''}
        ${muda.length ? `<div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">Empreendimento</th><th>Data atual</th><th>${this.esc(S.nome)}</th><th>Sugestão</th><th>Meses além da data atual</th></tr></thead><tbody>${muda.map((x) => `<tr><td class="l"><b>${this.esc(x.l.emp)}</b></td><td>${rot(x.l.lanc)}</td><td>${rot(x.de)}</td><td><b>${rot(x.para)}</b></td><td>${idx(x.para) - idx(x.l.lanc)}</td></tr>`).join('')}</tbody></table></div>` : ''}
        <p style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">${muda.length ? '<button type="button" class="btn btn-primary" onclick="OrionModelagemApp.usarSug()">Usar estas datas</button>' : ''}${S.parou ? '<button type="button" class="btn btn-secondary" onclick="OrionModelagemApp.sugerirDatas(true)">Continuar a busca</button>' : ''}<button type="button" class="btn btn-secondary" onclick="OrionModelagemApp.descartarSug()">Descartar</button></p>
        <p><small>A busca adia um lançamento por vez: é uma boa solução, não a melhor garantida. O resultado depende do cenário de partida.</small></p></div>`;
    },

    /** Gráfico de linhas simples (SVG) do caixa mês a mês. */
    svgCenarios(rs) {
      const cores = ['#1f3864', '#c0504d', '#9bbb59', '#f79646', '#8064a2', '#4bacc6'];
      const W = 900, H = 260, pl = 50, pr = 10, pt = 10, pb = 24;
      const todos = rs.flatMap((r) => r.serie.map((p) => p.v));
      if (!todos.length) return '';
      const mn = Math.min(0, ...todos), mx = Math.max(0, ...todos), n = rs[0].serie.length;
      const X = (i) => pl + (W - pl - pr) * i / Math.max(1, n - 1), Y = (val) => pt + (H - pt - pb) * (mx - val) / Math.max(1, mx - mn);
      const linhas = rs.map((r, j) => `<polyline fill="none" stroke="${cores[j % cores.length]}" stroke-width="2" points="${r.serie.map((p, i) => X(i).toFixed(1) + ',' + Y(p.v).toFixed(1)).join(' ')}"/>`).join('');
      const anosX = rs[0].serie.map((p, i) => (p.k.slice(5) === '01' ? `<text x="${X(i)}" y="${H - 6}" font-size="11" text-anchor="middle" fill="#666">${p.k.slice(0, 4)}</text><line x1="${X(i)}" x2="${X(i)}" y1="${pt}" y2="${H - pb}" stroke="#eee"/>` : '')).join('');
      const ticks = [mn, (mn + mx) / 2, mx].map((t) => `<text x="${pl - 4}" y="${Y(t) + 4}" font-size="11" text-anchor="end" fill="#666">${mi(t)}</text>`).join('');
      const leg = rs.map((r, j) => `<span style="display:inline-flex;align-items:center;gap:4px;margin-right:14px"><i style="width:14px;height:3px;background:${cores[j % cores.length]};display:inline-block"></i>${this.esc(r.nome)}</span>`).join('');
      return `<div style="font-size:12px;margin:6px 0">${leg}</div><svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:${W}px;height:auto">${anosX}<line x1="${pl}" x2="${W - pr}" y1="${Y(0)}" y2="${Y(0)}" stroke="#999"/>${ticks}${linhas}</svg>`;
    },

    htmlCenGravados(v) {
      if (!this.cenSalvos) setTimeout(() => this.carregarCenSalvos(), 0);
      const lista = this.cenLista();
      const op = lista.map((c) => `<option value="${this.esc(c.id)}" ${c.id === this.cenAtivo ? 'selected' : ''}>${this.esc(c.nome)}</option>`).join('');
      const salvo = lista.find((c) => c.id === this.cenAtivo && !c.fixo);
      const quem = salvo ? `<small>Gravado por ${this.esc(salvo.por || salvo.criadoPor || '—')} em ${salvo.em ? new Date(salvo.em).toLocaleString('pt-BR').slice(0, 17) : '—'}</small>` : '';
      return `<div class="mf-card"><h3>Cenários gravados</h3>
        <p><b>Atual (0+12)</b> e <b>Cenário 1 – sem Zarif</b> são fixos. Para guardar outro, mude as datas na tabela "Lançamentos do cenário" (ou use a <b>Sugestão de datas</b>), dê um nome e grave. Arquivar só tira da lista.</p>
        <div class="mf-barra" style="align-items:flex-end;flex-wrap:wrap">
          <label>Abrir<select class="idx-select" onchange="OrionModelagemApp.abrirCen(this.value)"><option value="">—</option>${op}</select></label>
          <label>Nome para gravar<input class="idx-input" style="width:280px;height:40px" value="${this.esc(this.cenNome)}" oninput="OrionModelagemApp.cenNome=this.value"></label>
          <button type="button" class="btn btn-primary" style="height:40px" onclick="OrionModelagemApp.gravarCen()">Gravar cenário</button>
          ${salvo ? `<button type="button" class="btn btn-secondary" style="height:40px" onclick="OrionModelagemApp.arquivarCen('${this.esc(salvo.id)}')">Arquivar</button>` : ''}
          ${quem}
        </div>
        ${this.cenMsg ? `<p><b>${this.esc(this.cenMsg)}</b></p>` : ''}${(this.cenSalvos || {}).erro ? `<p class="mf-erro">${this.esc(this.cenSalvos.erro)}</p>` : ''}</div>${this.htmlSugestao(v)}`;
    },
    htmlCenComparativo(v) {
      const lista = this.cenLista();
      if (!this.cenSel) { this.cenSel = {}; lista.slice(0, 4).forEach((c) => { this.cenSel[c.id] = true; }); }
      const sel = lista.filter((c) => this.cenSel[c.id]);
      const emEdicao = Object.assign({ id: '_edicao', nome: 'Em edição (não gravado)' }, this.cenAtualPorCod());
      const mudou = Object.keys(emEdicao.lanc).length || Object.keys(emEdicao.ativo).length || emEdicao.desl;
      const alvo = sel.concat(mudou && this.cenSel._edicao ? [emEdicao] : []);
      const rs = alvo.map((s) => this.calcularCen(v, s)).filter(Boolean);
      const chk = lista.map((c) => `<label style="display:inline-flex;gap:4px;align-items:center;margin-right:14px"><input type="checkbox" ${this.cenSel[c.id] ? 'checked' : ''} onchange="OrionModelagemApp.togCenSel('${this.esc(c.id)}',this.checked)">${this.esc(c.nome)}</label>`).join('')
        + (mudou ? `<label style="display:inline-flex;gap:4px;align-items:center"><input type="checkbox" ${this.cenSel._edicao ? 'checked' : ''} onchange="OrionModelagemApp.togCenSel('_edicao',this.checked)">Em edição (não gravado)</label>` : '');
      if (!rs.length) return `<div class="mf-card"><h3>Comparativo dos cenários (Moura Leite)</h3><div>${chk}</div><p>Escolha ao menos um cenário.</p></div>`;
      const td = (x, neg) => `<td class="${neg || (x != null && x < 0) ? 'mf-neg' : ''}">${mi(x)}</td>`;
      const linha = (t, fn) => `<tr><td class="l">${t}</td>${rs.map(fn).join('')}</tr>`;
      const corpo = [
        linha('Menor caixa até dez/2035', (r) => `<td class="${r.menor && r.menor.v < 0 ? 'mf-neg' : ''}">${r.menor ? mi(r.menor.v) + ' <small>(' + rot(r.menor.k) + ')</small>' : '–'}</td>`),
        linha(`Meses com caixa negativo (${this.ponte.kProj.slice(0, 4)} a 2035)`, (r) => `<td>${r.negativos}${r.negativos ? ' <small>(' + rot(r.negDe) + ' a ' + rot(r.negAte) + ')</small>' : ''}</td>`),
        linha('Caixa em dez/2030', (r) => td(r.cx['2030'])),
        linha('Caixa em dez/2032', (r) => td(r.cx['2032'])),
        linha('Caixa em dez/2035', (r) => td(r.cx['2035'])),
        linha('Captação máxima, sem juros', (r) => `<td>${r.captacao ? mi(r.captacao) : 'sem necessidade'}</td>`)
      ].join('');
      const porAno = `<tr><td class="l">Cenário</td>${ANOS.map((a) => `<th>${a}</th>`).join('')}<th>Total</th></tr>` + rs.map((r) => `<tr><td class="l">${this.esc(r.nome)}</td>${ANOS.map((a) => `<td>${r.porAno[a]}</td>`).join('')}<td><b>${r.totalLanc}</b></td></tr>`).join('');
      const adiados = rs.filter((r) => r.difs.length).map((r) => `<h4 style="margin:12px 0 4px">${this.esc(r.nome)}: ${r.difs.filter((d) => !d.desligado).length} adiado(s)${r.difs.some((d) => d.desligado) ? ', ' + r.difs.filter((d) => d.desligado).length + ' desligado(s)' : ''}</h4>
        <table class="cc-table mf-tab"><thead><tr><th class="l">Empreendimento</th><th class="l">Cidade</th><th>Atual</th><th>Cenário</th><th>Diferença</th></tr></thead><tbody>${r.difs.map((d) => `<tr><td class="l">${this.esc(d.nome)}</td><td class="l">${this.esc(d.cidade || '–')}</td><td>${rot(d.atual)}</td><td>${d.desligado ? 'desligado' : rot(d.novo)}</td><td>${d.desligado ? '–' : (d.meses > 0 ? '+' : '') + d.meses + ' meses'}</td></tr>`).join('')}</tbody></table>`).join('');
      return `<div class="mf-card"><h3>Comparativo dos cenários (Moura Leite)</h3>
        <p>Mesma simulação do Caixa projetado, só a Moura Leite, em R$ milhões, de 2027 a 2035 (horizonte da apresentação; a aba Caixa projetado vai até 2055). ${this.esc(this.textoPonte())} <b>Captação máxima, sem juros</b>: o quanto o caixa fica abaixo de zero no pior mês (sem custo de captação). Lançamentos por ano: cada produto conta uma vez no mês em que lança (as duas linhas do Parque Cidade II contam uma). Os números seguem o Integra e podem diferir da apresentação feita fora dele.</p>
        <div style="margin-bottom:8px">${chk}</div>
        <div class="mf-scroll"><table class="cc-table mf-tab"><thead><tr><th class="l">R$ milhões</th>${rs.map((r) => `<th>${this.esc(r.nome)}</th>`).join('')}</tr></thead><tbody>${corpo}</tbody></table></div>
        <h4 style="margin:12px 0 4px">Caixa da Moura Leite no fim de cada mês (R$ milhões)</h4>${this.svgCenarios(rs)}
        <h4 style="margin:12px 0 4px">Lançamentos por ano</h4><div class="mf-scroll"><table class="cc-table mf-tab"><tbody>${porAno}</tbody></table></div>
        ${adiados}</div>`;
    }
  });

  // a aba Cenários ganha, em volta da simulação de sempre, os cenários gravados e o comparativo
  const orig = A.htmlCenarios;
  if (typeof orig === 'function') {
    A.htmlCenarios = function (v, d) {
      const h = orig.call(this, v, d);
      if (!this.viab || !this.viab.pronto || this.viab.erro || !/Lançamentos do cenário/.test(h)) return h;
      if (!this.entML(v)) return h;
      let comp = '';
      try { comp = this.htmlCenComparativo(v); } catch (e) { comp = `<div class="mf-card mf-erro">${this.esc(e.message || String(e))}</div>`; }
      return this.htmlCenGravados(v) + comp + h;
    };
  }

  /** Para o Book de resultados: carrega tudo o que o caixa projetado precisa e devolve os números dos cenários. */
  window.OrionModelagemCenarios = {
    async preparar(aviso) {
      const diga = (t) => { if (typeof aviso === 'function') aviso(t); };
      const espera = async (ok, txt, max) => { const t0 = Date.now(); while (!ok()) { diga(txt()); if (Date.now() - t0 > (max || 300000)) throw new Error('Demorou demais: ' + txt()); await new Promise((r) => setTimeout(r, 400)); } };
      diga('Abrindo a Modelagem Financeira…');
      await A.init();
      const v = A.versaoAtual();
      if (!v) throw new Error('Nenhuma versão da Modelagem Financeira gravada.');
      if (!Object.keys(A.dados).length) await A.carregarVersao();
      if (!A.viab) A.carregarViab();
      if (!A.socios) A.carregarSocios();
      A.carregarCenSalvos();
      const faltaCart = () => !A.cart || A.cart.lendo || !A.cart.tx || (v.entidades || []).some((e) => { const dd = A.dados[e.chave], c = dd && A.empresaSienge(v, dd); return c && !A.cart.emp[c]; });
      await espera(() => { const f = A.faltaCaixa(v); if (f.erro) throw new Error(f.erro); return !f.length || (A.viab && A.viab.erro); }, () => 'Lendo ' + A.faltaCaixa(v).join(' · ') + '…', 600000);
      if (A.viab.erro) throw new Error(A.viab.erro);
      await espera(() => A.cenSalvos && !A.cenSalvos.lendo, () => 'Lendo os cenários gravados…');
      if (!A.entML(v)) throw new Error('A versão da Modelagem não tem o arquivo da Moura Leite (M_MOURA_LEITE).');
      return true;
    },
    lista() { return A.cenLista().map((c) => ({ id: c.id, nome: c.nome, desc: c.desc || '', fixo: !!c.fixo })); },
    calcular(id) { const v = A.versaoAtual(), s = A.cenPorId(id); return v && s ? A.calcularCen(v, s) : null; },
    versao() { const v = A.versaoAtual(); return v ? v.nome || v.id : ''; },
    rot, rotLongo, mi
  };
})();
