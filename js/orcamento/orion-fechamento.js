/* Configurações gerais › Fechamento de meses — vindo do ML Órion (Apoio › Fechamento).
 * Mês fechado = realizado oficial daquele mês, usado pelo orçamento/forecast (regra do Órion).
 * Grava em orion_config/fechamento_meses: itens = [{ ano, mes, por, em }].
 * Fechar e reabrir exige sub_cfg_apoio_fechamento_meses_editar (administrador sempre pode).
 * Tela 8 da proposta de orçamento (16/12/2026, decisão do Marcelo: refazer no lugar, sem mudar o que já é gravado):
 * os 12 meses como selos (o próximo a fechar em destaque), quadro "o que o fechamento muda", motivo obrigatório para
 * reabrir e histórico. O histórico fica num documento novo, orion_config/fechamento_meses_historico
 * (itens = [{ ano, mes, acao: "fechar"|"reabrir", por, em, motivo, antes: { por, em } }]); fechamento_meses não muda de formato. */
const OrionFechamentoApp = {
  ano: new Date().getFullYear(),
  dados: null,
  hist: null,
  carregando: false,
  salvando: false,
  erro: "",
  MESES: ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"],

  P() { return window.OrionPremissasCalc; },
  root() { return document.getElementById("orion-fechamento-root"); },

  esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  podeEditar() {
    if (typeof window.isCrmSuperAdmin === "function" && window.isCrmSuperAdmin()) return true;
    if (typeof window.hasCrmPerm !== "function") return false;
    return window.hasCrmPerm("sub_cfg_apoio_fechamento_meses_editar");
  },

  init() {
    this.render();
    if (!this.dados) this.carregar();
  },

  async carregar() {
    this.carregando = true;
    this.erro = "";
    this.render();
    try {
      const [d, h] = await Promise.all([window.OrionStore.ler("fechamento_meses", []), window.OrionStore.ler("fechamento_meses_historico", []).catch(() => ({ itens: [], versao: 0 }))]);
      this.dados = d;
      this.hist = { itens: Array.isArray(h.itens) ? h.itens : [], versao: h.versao };
    } catch (e) {
      this.erro = e.message || String(e);
    }
    this.carregando = false;
    this.render();
  },

  setAno(v) {
    this.ano = Number(v) || this.ano;
    this.render();
  },

  /** Acrescenta no histórico (documento próprio). Se falhar, o fechamento já valeu: só avisa. */
  async registrar(regs) {
    try {
      const h = await window.OrionStore.ler("fechamento_meses_historico", []);
      const itens = (Array.isArray(h.itens) ? h.itens : []).concat(regs);
      const v = await window.OrionStore.gravar("fechamento_meses_historico", itens, h.versao);
      this.hist = { itens, versao: v };
    } catch (e) { this.erro = "O mês foi gravado, mas o histórico não: " + (e.message || String(e)); }
  },

  async alternar(mes) {
    if (!this.podeEditar() || !this.dados || this.salvando) return;
    const P = this.P();
    const r = P.mapaFechados(this.dados.itens)[this.ano + "-" + String(mes).padStart(2, "0")];
    const fechado = !!r;
    const nome = `${this.MESES[mes - 1]}/${this.ano}`;
    let motivo = "";
    if (fechado) {
      motivo = window.MlJanela ? await MlJanela.pedirTexto({ titulo: "Reabrir mês", texto: `Reabrir ${nome}? O mês volta a aceitar alterações nos orçamentos e forecasts, o forecast volta a projetar esse mês e quem fechou (${r.por || "–"}) fica só no histórico.`, rotulo: "Motivo da reabertura", botao: "Reabrir", obrigatorio: true }) : window.prompt("Motivo da reabertura:");
      if (!motivo || !String(motivo).trim()) return;
    } else if (!(window.MlJanela ? await MlJanela.confirmar({ titulo: "Fechar mês", texto: `Fechar ${nome}? O mês passa a ser realizado oficial: fica travado nos orçamentos e forecasts e o corte do forecast avança.`, botao: "Fechar mês" }) : window.confirm(`Fechar ${nome}?`))) return;
    const quem = window.OrionStore.usuario(), agora = new Date().toISOString();
    const novos = P.alternarMes(this.dados.itens, this.ano, mes, quem, agora);
    this.salvando = true;
    this.erro = "";
    this.render();
    try {
      this.dados.versao = await window.OrionStore.gravar("fechamento_meses", novos, this.dados.versao);
      this.dados.itens = novos;
      await this.registrar([{ ano: this.ano, mes, acao: fechado ? "reabrir" : "fechar", por: quem, em: agora, motivo: String(motivo || "").trim(), antes: r ? { por: r.por || "", em: r.em || "" } : null }]);
    } catch (e) {
      this.erro = e.message || String(e);
      if (e.conflito) this.dados = null;
    }
    this.salvando = false;
    if (!this.dados) return this.carregar();
    this.render();
  },

  /** Fecha de uma vez todos os meses abertos de janeiro até o mês escolhido (uma gravação só). */
  async fecharAte(mes) {
    mes = Number(mes);
    if (!this.podeEditar() || !this.dados || this.salvando || !(mes >= 1 && mes <= 12)) return;
    const P = this.P();
    const mapa = P.mapaFechados(this.dados.itens);
    const abrir = [];
    for (let m = 1; m <= mes; m++) if (!mapa[this.ano + "-" + String(m).padStart(2, "0")]) abrir.push(m);
    if (!abrir.length) { this.erro = `Jan a ${this.MESES[mes - 1]}/${this.ano} já estão fechados.`; return this.render(); }
    if (!(window.MlJanela ? await MlJanela.confirmar({ titulo: "Fechar meses", texto: `Fechar ${abrir.map((m) => this.MESES[m - 1]).join(", ")}/${this.ano}? Esses meses ficam travados nos orçamentos e forecasts.`, botao: "Fechar meses" }) : window.confirm(`Fechar ${abrir.map((m) => this.MESES[m - 1]).join(", ")}/${this.ano}? Esses meses ficam travados nos orçamentos e forecasts.`))) return;
    let novos = this.dados.itens;
    const quem = window.OrionStore.usuario(), agora = new Date().toISOString();
    abrir.forEach((m) => { novos = P.alternarMes(novos, this.ano, m, quem, agora); });
    this.salvando = true;
    this.erro = "";
    this.render();
    try {
      this.dados.versao = await window.OrionStore.gravar("fechamento_meses", novos, this.dados.versao);
      this.dados.itens = novos;
      await this.registrar(abrir.map((m) => ({ ano: this.ano, mes: m, acao: "fechar", por: quem, em: agora, motivo: "", antes: null })));
    } catch (e) {
      this.erro = e.message || String(e);
      if (e.conflito) this.dados = null;
    }
    this.salvando = false;
    if (!this.dados) return this.carregar();
    this.render();
  },

  render() {
    const root = this.root();
    if (!root) return;
    const P = this.P();
    if (!P || !window.OrionStore) {
      root.innerHTML = `<div style="padding:12px;color:#991b1b">Arquivos da tela não carregaram. Recarregue a página.</div>`;
      return;
    }
    const ed = this.podeEditar();
    const atual = new Date().getFullYear();
    const anos = [];
    for (let a = atual - 3; a <= atual + 2; a++) anos.push(a);
    const mapa = this.dados ? P.mapaFechados(this.dados.itens) : {};

    const hoje = new Date(), mesAtual = this.ano < atual ? 13 : this.ano > atual ? 0 : hoje.getMonth() + 1;
    let ultimo = 0; for (let m = 1; m <= 12; m++) if (mapa[this.ano + "-" + String(m).padStart(2, "0")]) ultimo = m;
    const proximo = ultimo < 12 && ultimo + 1 < mesAtual ? ultimo + 1 : 0; // mês já terminado e ainda aberto
    const dt = (iso) => { const d = iso ? new Date(iso) : null; return d && !isNaN(d) ? d.toLocaleDateString("pt-BR") + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : ""; };
    const selos = this.MESES.map((nome, i) => {
      const m = i + 1, r = mapa[this.ano + "-" + String(m).padStart(2, "0")];
      const cls = r ? "is-fechado" : m === proximo ? "is-proximo" : m >= mesAtual ? "is-futuro" : "is-aberto";
      const sub = r ? `${this.esc(String(r.por || "").split("@")[0])}<br>${this.esc(dt(r.em))}` : m === proximo ? "Próximo a fechar" : m === mesAtual ? "Em andamento" : m > mesAtual ? "A vir" : "Aberto";
      return `<div class="ofe-selo ${cls}"><div class="ofe-mes">${nome}</div><div class="ofe-sit">${r ? "Fechado" : "Aberto"}</div><div class="ofe-sub">${sub}</div>
        ${ed && this.dados && (r || m < mesAtual || m === mesAtual) ? `<button type="button" class="btn ${r ? "btn-outline" : "btn-primary"}" ${this.salvando ? "disabled" : ""} onclick="OrionFechamentoApp.alternar(${m})">${r ? "Reabrir" : "Fechar"}</button>` : ""}</div>`;
    }).join("");
    const hist = ((this.hist && this.hist.itens) || []).filter((h) => Number(h.ano) === this.ano).slice().reverse();
    const linhasH = hist.map((h) => `<tr${h.acao === "reabrir" ? ' class="is-alerta"' : ""}><td>${this.esc(dt(h.em))}</td><td>${this.MESES[h.mes - 1]}/${h.ano}</td><td>${h.acao === "reabrir" ? "Reaberto" : "Fechado"}</td><td>${this.esc(h.por)}</td><td class="ofe-txt">${this.esc(h.motivo || "")}${h.antes && h.antes.por ? ` <span style="color:#64748b">(estava fechado por ${this.esc(h.antes.por)} em ${this.esc(dt(h.antes.em))})</span>` : ""}</td></tr>`).join("");
    const css = `<style id="ofe-css">.ofe-grade{display:grid;grid-template-columns:repeat(6,minmax(120px,1fr));gap:8px;margin-bottom:12px}@media(max-width:900px){.ofe-grade{grid-template-columns:repeat(3,1fr)}}
      .ofe-selo{border:1px solid #e2e8f0;border-radius:10px;padding:8px 10px;background:#fff;display:flex;flex-direction:column;gap:2px;min-height:96px}
      .ofe-selo .ofe-mes{font-weight:800;color:#1c2e24}.ofe-selo .ofe-sit{font-size:.72rem;font-weight:700}.ofe-selo .ofe-sub{font-size:.68rem;color:#64748b;flex:1;line-height:1.25}
      .ofe-selo .btn{height:28px;padding:0 10px;font-size:.74rem;align-self:flex-start}
      .ofe-selo.is-fechado{background:#ecfdf3;border-color:#bbf7d0}.ofe-selo.is-fechado .ofe-sit{color:#105436}
      .ofe-selo.is-aberto .ofe-sit,.ofe-selo.is-futuro .ofe-sit{color:#64748b}.ofe-selo.is-futuro{opacity:.65}
      .ofe-selo.is-proximo{border:2px solid #f59e0b;background:#fffbeb}.ofe-selo.is-proximo .ofe-sit,.ofe-selo.is-proximo .ofe-sub{color:#92400e;font-weight:700}
      .ofe-quadro{border:1px solid #e2e8f0;border-radius:10px;padding:10px 14px;background:#f8fafc;font-size:.78rem;color:#334155;margin-bottom:12px}.ofe-quadro ul{margin:4px 0 0 18px;padding:0}
      td.ofe-txt{white-space:normal}</style>`;
    root.innerHTML = `
      ${window.OrionFiltros.grade([{ campos: [
        window.OrionFiltros.campo("Ano", `<select id="ofech-ano" class="idx-select" onchange="OrionFechamentoApp.setAno(this.value)">${anos.map((a) => `<option ${a === this.ano ? "selected" : ""}>${a}</option>`).join("")}</select>`),
        ed && this.dados ? window.OrionFiltros.campo("Fechar de uma vez", `<select id="ofech-ate" class="idx-select">${this.MESES.map((m, i) => `<option value="${i + 1}">jan a ${m}</option>`).join("")}</select>`) : ""] }],
        `${ed && this.dados ? `<button type="button" class="btn btn-secondary" ${this.salvando ? "disabled" : ""} onclick="OrionFechamentoApp.fecharAte(document.getElementById('ofech-ate').value)">Fechar meses</button>` : ""}
          <button type="button" class="btn btn-primary" ${this.carregando ? "disabled" : ""} onclick="OrionFechamentoApp.carregar()"><i data-lucide="refresh-cw"></i> Atualizar</button>`)}
      ${this.erro ? `<div style="padding:10px 14px;border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:8px;margin-bottom:12px;">${this.esc(this.erro)}</div>` : ""}
      ${!this.dados ? `<div style="text-align:center;padding:40px;color:#64748b;"><div class="spinner" style="margin:0 auto 15px;"></div><p>Carregando...</p></div>` : `${css}
      <div class="ofe-grade">${selos}</div>
      <div class="ofe-quadro"><b style="color:#105436">O que o fechamento muda</b><ul>
        <li>O mês passa a ser o realizado oficial: fica travado nos orçamentos e forecasts (Órion atual e lançamentos novos).</li>
        <li>O corte do forecast avança: na tela por área, o modo Forecast mostra o realizado até o último mês fechado.</li>
        <li>Reabrir pede motivo e fica no histórico abaixo, com quem tinha fechado.</li></ul>${ed ? "" : '<div style="margin-top:4px;color:#64748b">Para fechar ou reabrir, peça a permissão de edição.</div>'}</div>
      <div style="font-weight:800;color:#105436;font-size:0.84rem;margin-bottom:6px">Histórico de ${this.ano}</div>
      <div class="cc-scroll" style="max-height:260px"><table class="cc-table is-confortavel"><colgroup><col style="width:150px"><col style="width:90px"><col style="width:100px"><col style="width:240px"><col></colgroup>
        <thead><tr><th>Quando</th><th>Mês</th><th>O quê</th><th>Quem</th><th>Motivo</th></tr></thead>
        <tbody>${linhasH || '<tr><td colspan="5" style="text-align:center;padding:20px;white-space:normal">Sem registro neste ano. O histórico começa a contar a partir de 16/12/2026; antes disso, só quem fechou cada mês (nos selos).</td></tr>'}</tbody></table></div>`}`;
    if (window.lucide) window.lucide.createIcons();
  }
};

window.OrionFechamentoApp = OrionFechamentoApp;
