/* Financeiro › Parametrização de parceiro › Caixa mínimo e dividendos (08/12/2026).
 * Cadastro, por empresa, da regra de caixa usada na Modelagem Financeira (Caixa projetado e Cenários):
 *  - regra: "dividendos" (mantém o caixa mínimo e a reserva; distribui o excedente) ou "aportes" (abaixo do mínimo os
 *    sócios aportam; acima, devolve aportes e distribui);
 *  - caixa mínimo (R$), a partir de quando a regra vale e, se houver, um segundo caixa mínimo a partir de outro mês.
 * Com VERSÕES por mês de vigência, como os Percentuais: gravar cria uma versão nova e a anterior fica guardada.
 * A primeira versão parte dos arquivos M_ da Controladoria de 07/12/2026 (abas Dividendos e Aportes).
 * O % de cada sócio NÃO fica aqui: vem das prestações de contas (sócios) desta mesma tela.
 * Grava em orion_config/caixa_minimo_empresas. Para outras telas: OrionCaixaMinimo.regraEm(empresa, 'AAAA-MM'). */
(function () {
  const CHAVE = 'caixa_minimo_empresas';
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  // Valores dos arquivos M_ de 07/12/2026 (proposta da primeira versão)
  const SEMENTE = [
    { emp: '6', nome: 'Aracari', tipo: 'div', min: 35000, desde: '2028-01' },
    { emp: '12', nome: 'Ellenco & Moura Leite', tipo: 'div', min: 9000, desde: '2028-01' },
    { emp: '5', nome: 'MLES', tipo: 'aporte', min: 0, desde: '2028-01' },
    { emp: '32', nome: 'Novo Horizonte', tipo: 'div', min: 80000, desde: '2028-01', min2: 30000, min2desde: '2028-03' },
    { emp: '17', nome: 'Parque Cidade II', tipo: 'aporte', min: 1355000, desde: '2026-11' },
    { emp: '14', nome: 'Pirapitingui', tipo: 'aporte', min: 5000, desde: '2028-01' },
    { emp: '28', nome: 'Reserva dos Ramos', tipo: 'aporte', min: 444000, desde: '2028-01' },
    { emp: '36', nome: 'Taguaí - Jardim dos Ipês III', tipo: 'div', min: 783000, desde: '2028-01' },
    { emp: '4', nome: 'Terras de Itu', tipo: 'aporte', min: 1000000, desde: '2028-01' },
    { emp: '13', nome: 'Vercellino', tipo: 'div', min: 182000, desde: '2028-01' }
  ];

  const App = {
    versoes: null, ver: 0, sel: '', draft: null, erro: '', msg: '', gravando: false,
    esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },
    rotYm(ym) { return ym ? MES[Number(ym.slice(5, 7)) - 1] + '/' + ym.slice(0, 4) : '—'; },
    hojeYm() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); },
    rs(v) { return v == null || v === '' ? '' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 }); },
    lerRs(t) { const s = String(t || '').replace(/[R$\s.]/g, '').replace(',', '.'); const n = Number(s); return s && Number.isFinite(n) ? n : null; },
    ordenadas() { return (this.versoes || []).slice().sort((a, b) => String(a.vigencia).localeCompare(String(b.vigencia)) || String(a.gravadoEm).localeCompare(String(b.gravadoEm))); },
    versaoEm(ym) { const l = this.ordenadas().filter((v) => String(v.vigencia) <= ym); return l.length ? l[l.length - 1] : null; },
    async carregar() {
      const r = await window.OrionStore.ler(CHAVE, []);
      this.versoes = Array.isArray(r.itens) ? r.itens : []; this.ver = r.versao || 0;
      return this.versoes;
    },
    atual() { return this.draft || (this.versoes || []).find((v) => v.id === this.sel) || null; },
    novaVersao() {
      const base = this.atual();
      this.draft = JSON.parse(JSON.stringify(base || { linhas: SEMENTE }));
      this.draft.id = 'c' + Date.now(); this.draft.vigencia = base ? this.hojeYm() : '2026-12'; this.draft.nome = base ? '' : 'Valores dos arquivos M_ de 07/12/2026';
      delete this.draft.gravadoEm; delete this.draft.gravadoPor;
      this.msg = ''; this.erro = ''; this.redesenhar();
    },
    cancelar() { this.draft = null; this.redesenhar(); },
    set(i, campo, valor) {
      const l = this.draft.linhas[i]; if (!l) return;
      if (campo === 'min' || campo === 'min2') l[campo] = this.lerRs(valor);
      else l[campo] = String(valor || '').trim();
      this.redesenhar();
    },
    incluir() { this.draft.linhas.push({ emp: '', nome: '', tipo: 'div', min: 0, desde: '2028-01' }); this.redesenhar(); },
    tirar(i) { this.draft.linhas.splice(i, 1); this.redesenhar(); },
    async salvar() {
      const d = this.draft;
      if (!d || this.gravando) return;
      if (!/^\d{4}-\d{2}$/.test(String(d.vigencia || ''))) { this.erro = 'Informe o mês de vigência.'; this.redesenhar(); return; }
      const ruim = d.linhas.find((l) => !/^\d+$/.test(String(l.emp || '')) || !(l.min >= 0) || !/^\d{4}-\d{2}$/.test(String(l.desde || '')));
      if (ruim) { this.erro = 'Confira as linhas: empresa (código do Sienge), caixa mínimo e "a partir de" são obrigatórios.'; this.redesenhar(); return; }
      this.gravando = true; this.erro = ''; this.redesenhar();
      try {
        const r = await window.OrionStore.ler(CHAVE, []);
        const v = Object.assign({}, d, { nome: d.nome || 'Vigência ' + this.rotYm(d.vigencia), gravadoEm: new Date().toISOString(), gravadoPor: window.OrionStore.usuario() });
        const lista = (r.itens || []).concat([v]);
        this.ver = await window.OrionStore.gravar(CHAVE, lista, r.versao || 0);
        this.versoes = lista; this.sel = v.id; this.draft = null; this.msg = 'Versão gravada. A anterior continua guardada.';
      } catch (e) { this.erro = 'Não foi possível gravar: ' + (e.message || e); }
      this.gravando = false; this.redesenhar();
    },
    async abrir() {
      try { if (!this.versoes) await this.carregar(); const v = this.versaoEm(this.hojeYm()) || this.ordenadas().slice(-1)[0]; this.sel = v ? v.id : ''; } catch (e) { this.erro = e.message || String(e); }
      this.redesenhar();
    },
    redesenhar() { const el = document.getElementById('pp-caixa-minimo'); if (el) el.innerHTML = this.html(); if (window.lucide) window.lucide.createIcons(); },
    html() {
      if (!this.versoes) return '<div class="crm-card" style="padding:20px">Lendo o cadastro…</div>';
      const v = this.atual(), ed = !!this.draft, hoje = this.versaoEm(this.hojeYm());
      const ops = this.ordenadas().slice().reverse().map((x) => `<option value="${this.esc(x.id)}" ${x.id === this.sel && !ed ? 'selected' : ''}>${this.esc(this.rotYm(x.vigencia))} · ${this.esc(x.nome || '')}${hoje && x.id === hoje.id ? ' (vigente)' : ''}</option>`).join('');
      const linhas = v ? v.linhas : SEMENTE;
      const inp = (i, campo, val, w, tipo) => `<input class="idx-input" style="height:36px;width:${w}" ${tipo ? 'type="' + tipo + '"' : ''} value="${this.esc(val == null ? '' : val)}" onchange="CaixaMinimoApp.set(${i},'${campo}',this.value)">`;
      const corpo = linhas.map((l, i) => ed ? `<tr>
          <td>${inp(i, 'emp', l.emp, '70px')}</td><td class="l">${inp(i, 'nome', l.nome, '220px')}</td>
          <td><select class="idx-select" style="height:36px" onchange="CaixaMinimoApp.set(${i},'tipo',this.value)"><option value="div" ${l.tipo !== 'aporte' ? 'selected' : ''}>Dividendos</option><option value="aporte" ${l.tipo === 'aporte' ? 'selected' : ''}>Aportes e dividendos</option></select></td>
          <td>${inp(i, 'min', this.rs(l.min), '130px')}</td><td>${inp(i, 'desde', l.desde, '140px', 'month')}</td>
          <td>${inp(i, 'min2', this.rs(l.min2), '120px')}</td><td>${inp(i, 'min2desde', l.min2desde || '', '140px', 'month')}</td>
          <td><button type="button" class="com-link" onclick="CaixaMinimoApp.tirar(${i})">tirar</button></td></tr>`
        : `<tr><td><b>${this.esc(l.emp)}</b></td><td class="l">${this.esc(l.nome)}</td><td>${l.tipo === 'aporte' ? 'Aportes e dividendos' : 'Dividendos'}</td><td>R$ ${this.rs(l.min)}</td><td>${this.rotYm(l.desde)}</td><td>${l.min2 != null && l.min2desde ? 'R$ ' + this.rs(l.min2) : '—'}</td><td>${l.min2desde ? this.rotYm(l.min2desde) : '—'}</td><td></td></tr>`).join('');
      return `<div class="crm-card" style="padding:20px;min-width:0">
        <h3 style="margin:0 0 6px;color:var(--color-primary)">Caixa mínimo e dividendos por empresa</h3>
        <p style="margin:0 0 12px;color:#64748b;font-size:0.82rem;line-height:1.45">Regra de caixa de cada empresa, usada na Modelagem Financeira (Caixa projetado e Cenários de lançamento). <b>Dividendos</b>: mantém o caixa mínimo e a reserva para os meses sem receita e distribui o excedente. <b>Aportes e dividendos</b>: abaixo do caixa mínimo os sócios aportam a diferença; acima, devolve os aportes e distribui. O % de cada sócio vem das prestações de contas desta tela (sócios). Cada versão vale a partir do mês de vigência; gravar cria uma versão nova e a anterior fica guardada.${!this.versoes.length ? ' <b>Ainda não há versão gravada:</b> a Modelagem usa os valores dos arquivos M_ de 07/12/2026, mostrados abaixo. Clique em "Criar a primeira versão" para gravá-los aqui.' : ''}</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-bottom:12px">
          <label style="font-size:0.75rem;font-weight:700;color:#475569;display:flex;flex-direction:column;gap:4px">Versão<select class="idx-select" style="height:40px" ${ed ? 'disabled' : ''} onchange="CaixaMinimoApp.sel=this.value;CaixaMinimoApp.redesenhar()">${ed ? '<option>Nova versão (não gravada)</option>' : ops || '<option>Nenhuma versão gravada</option>'}</select></label>
          ${ed ? `<label style="font-size:0.75rem;font-weight:700;color:#475569;display:flex;flex-direction:column;gap:4px">Vale a partir de<input type="month" class="idx-input" style="height:40px" value="${this.esc(this.draft.vigencia)}" onchange="CaixaMinimoApp.draft.vigencia=this.value"></label>
            <label style="font-size:0.75rem;font-weight:700;color:#475569;display:flex;flex-direction:column;gap:4px">Nome da versão<input class="idx-input" style="height:40px;width:260px" value="${this.esc(this.draft.nome)}" oninput="CaixaMinimoApp.draft.nome=this.value"></label>
            <button type="button" class="btn btn-secondary" style="height:40px" onclick="CaixaMinimoApp.incluir()">+ Incluir empresa</button>
            <button type="button" class="btn btn-secondary" style="height:40px" onclick="CaixaMinimoApp.cancelar()">Cancelar</button>
            <button type="button" class="btn btn-primary" style="height:40px" ${this.gravando ? 'disabled' : ''} onclick="CaixaMinimoApp.salvar()">${this.gravando ? 'Gravando…' : 'Gravar versão'}</button>`
            : `${v ? `<span style="font-size:0.8rem;color:#475569;padding-bottom:10px">Vale a partir de <b>${this.rotYm(v.vigencia)}</b>${v.gravadoPor ? ' · gravada por ' + this.esc(v.gravadoPor) : ''}</span>` : ''}
            <button type="button" class="btn btn-primary" style="height:40px" onclick="CaixaMinimoApp.novaVersao()">${v ? 'Nova versão (a partir desta)' : 'Criar a primeira versão'}</button>`}
        </div>
        ${this.erro ? `<div style="color:#b91c1c;font-weight:700;margin-bottom:8px">${this.esc(this.erro)}</div>` : ''}${this.msg ? `<div style="color:#105436;font-weight:700;margin-bottom:8px">${this.esc(this.msg)}</div>` : ''}
        <div style="overflow:auto"><table class="cc-table"><thead><tr><th>Empresa (Sienge)</th><th class="l">Nome</th><th>Regra</th><th>Caixa mínimo</th><th>Regra vale a partir de</th><th>Outro caixa mínimo</th><th>A partir de</th><th></th></tr></thead><tbody>${corpo}</tbody></table></div>
      </div>`;
    }
  };
  window.CaixaMinimoApp = App;
  /** Para a Modelagem: regra da empresa no mês ('AAAA-MM'): { tipo, min, desde, minDepois }, ou null sem cadastro. */
  window.OrionCaixaMinimo = {
    async carregar() { if (!App.versoes) await App.carregar(); return App.versoes; },
    temVersao() { return !!(App.versoes && App.versoes.length); },
    regraEm(emp, ym) {
      const v = App.versaoEm(ym);
      const l = v ? v.linhas.find((x) => String(x.emp) === String(emp)) : null;
      if (!l) return null;
      return { tipo: l.tipo === 'aporte' ? 'aporte' : 'div', min: Number(l.min) || 0, desde: l.desde, minDepois: l.min2 != null && l.min2desde ? { desde: l.min2desde, v: Number(l.min2) || 0 } : null, versao: v.nome };
    }
  };
})();
