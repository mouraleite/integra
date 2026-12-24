/* Premissas do Órion, em dois lugares (modo):
 *  - "viab": Viabilidade › Configurações › Premissas — só o que apenas a viabilidade usa
 *    (Cenários, Curvas padrão, Regimes tributários, Critérios de avaliação).
 *  - "geral": Configurações gerais › Premissas compartilhadas — o que outros módulos também leem
 *    (Planos de pagamento → Orçamentos; Índices projetados → Modelagem; Taxas de funding → Book e Modelagem)
 *    e o Importar do Órion (grava todas as premissas e o fechamento de meses).
 * Vindas do ML Órion (Apoio).
 * Abas: Cenários, Curvas padrão, Regimes tributários, Planos de pagamento, Índices projetados, Taxas de funding e
 * Critérios de avaliação (Land Bank: limites da aba CRITÉRIOS do PAINEL_LANDBANK, usados na Ficha do Acompanhamento).
 * Grava em orion_config/<cadastro> (coleção nova, ver orion-store.js). Nada do que já existia no Integra é alterado.
 * Editar exige sub_viab_geral_config_editar no modo "viab" e sub_cfg_apoio_premissas_viabilidade_editar no modo "geral"
 * (administrador sempre pode). */
const OrionPremissasApp = {
  aba: "cenarios",
  modo: "geral",   // "geral" (Configurações gerais) ou "viab" (Viabilidade › Configurações)
  estado: {},      // chave -> { itens, versao, atualizadoEm, atualizadoPor, alterado }
  carregando: false,
  salvando: false,
  erros: [],
  aviso: "",
  carga: null,     // pré-visualização da importação do Órion

  P() { return window.OrionPremissasCalc; },

  ABAS: [
    { id: "cenarios", rotulo: "Cenários", viab: true },
    { id: "curvas", rotulo: "Curvas padrão", viab: true },
    { id: "regimes", rotulo: "Regimes tributários", viab: true },
    { id: "planos_pagamento", rotulo: "Planos de pagamento" },
    { id: "indices_projetados", rotulo: "Índices projetados" },
    { id: "taxas_funding", rotulo: "Taxas de funding" },
    { id: "criterios_landbank", rotulo: "Critérios de avaliação", viab: true }
  ],

  /** Abas do modo atual: na viabilidade só as dela; nas gerais só as compartilhadas. */
  abasDoModo() { return this.ABAS.filter((a) => (this.modo === "viab") === !!a.viab); },

  /* Valores iniciais de funding iguais aos que o Órion mostra antes de alguém salvar. */
  FUNDING_PADRAO: {
    CVM: { ICVM_400: 0.0005, ICVM_476: 0.0003, "Mínimo": 809.16 },
    ANBIMA: { Taxa_Registro: 0.000044, Min_400: 15700, Max_400: 109910, Min_476: 1568, Max_476: 3136 },
    B3: { Registro: [], Custodia: [] },
    Securitizadoras: {
      "Vórtx (Não Guarda-Chuva)": { Agente_Fiduciario_Implantacao: 16000, Agente_Fiduciario_Recorrente: 10000, Instituicao_Custodiante: 5000, Registro_Lastro: 5000, Liquidante: 500 },
      "Oliveira Trust (Guarda-Chuva)": { Agente_Fiduciario_Implantacao: 15000, Agente_Fiduciario_Recorrente: 4000, Instituicao_Custodiante: 5000, Registro_Lastro: 5000, Liquidante: 500 },
      "Vórtx (Guarda-Chuva)": { Agente_Fiduciario_Implantacao: 16000, Agente_Fiduciario_Recorrente: 10000, Instituicao_Custodiante: 0, Registro_Lastro: 0, Liquidante: 500 }
    },
    Prestador_GrossUp: { "Opea - Estruturação": 0.0965, "Opea - Administração": 0.1953, "Oliveira Trust": 0.1633, "Vórtx": 0.1633 }
  },

  esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  /** Texto seguro dentro de onclick="...('aqui')" */
  jsq(s) {
    return this.esc(String(s == null ? "" : s).replace(/\\/g, "\\\\").replace(/'/g, "\\'"));
  },

  podeEditar() {
    if (typeof window.isCrmSuperAdmin === "function" && window.isCrmSuperAdmin()) return true;
    if (typeof window.hasCrmPerm !== "function") return false;
    if (this.modo === "viab") return window.hasCrmPerm("sub_viab_geral_config_editar") || window.hasCrmPerm("sub_cfg_apoio_premissas_viabilidade_editar");
    return window.hasCrmPerm("sub_cfg_apoio_premissas_viabilidade_editar");
  },

  root() { return document.getElementById(this.modo === "viab" ? "viab-config-premissas-root" : "orion-premissas-root"); },

  /** opts: { modo: "geral" | "viab", aba } */
  init(opts) {
    const o = opts || {};
    this.modo = o.modo === "viab" ? "viab" : "geral";
    const ids = this.abasDoModo().map((a) => a.id);
    if (o.aba && ids.indexOf(o.aba) >= 0) this.aba = o.aba;
    else if (ids.indexOf(this.aba) < 0) this.aba = ids[0];
    if (this.modo === "viab") this.carga = null;
    this.erros = [];
    this.aviso = "";
    this.estilos();
    this.render();
    if (!this.estado[this.aba]) this.carregar(this.aba);
  },

  estilos() {
    if (document.getElementById("op-estilos")) return;
    const st = document.createElement("style");
    st.id = "op-estilos";
    st.textContent = `
      .op-barra { display:flex; align-items:flex-end; justify-content:space-between; gap:12px; flex-wrap:wrap; margin-bottom:12px; }
      .op-abas { display:flex; gap:6px; flex-wrap:wrap; }
      .op-acoes { display:flex; gap:8px; flex-wrap:wrap; }
      .op-barra .btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; height:40px; box-sizing:border-box; padding:0 16px; margin:0; line-height:1; white-space:nowrap; }
      .op-barra .btn svg { width:16px; height:16px; flex-shrink:0; }
      .op-aba { background:#fff; color:#1c2e24; border:1px solid #cfe0d6; border-radius:8px; font-weight:700; cursor:pointer; }
      .op-aba.is-ativa { background:#1b8253; color:#fff; border-color:#1b8253; }
      .op-table td { overflow:visible; }
      .op-table input, .op-table select { width:100%; box-sizing:border-box; height:28px; border:1px solid #d6e2db; border-radius:5px; padding:0 6px; font-size:0.72rem; background:#fff; }
      .op-table input.is-num { text-align:right; font-variant-numeric:tabular-nums; }
      .op-table input:disabled, .op-table select:disabled { background:#f7faf8; color:#1c2e24; border-color:transparent; }
      .op-table td.op-ok { color:#105436; font-weight:700; }
      .op-table td.op-ruim { color:#b91c1c; font-weight:700; }
      .op-del { border:none; background:none; color:#b91c1c; cursor:pointer; font-size:0.9rem; padding:0 4px; }
      .op-msg { padding:10px 14px; border-radius:8px; margin-bottom:12px; font-size:0.8rem; }
      .op-msg.is-erro { border:1px solid #fecaca; background:#fef2f2; color:#991b1b; }
      .op-msg.is-info { border:1px solid #cfe0d6; background:#f7faf8; color:#1c2e24; }
      .op-msg.is-ok { border:1px solid #bbf7d0; background:#f0fdf4; color:#166534; }
      .op-msg ul { margin:4px 0 0 18px; padding:0; }
      .op-rodape { margin-top:8px; font-size:0.72rem; color:#64748b; }
      .op-sub { margin:16px 0 6px; font-size:0.8rem; font-weight:800; color:#105436; }
    `;
    document.head.appendChild(st);
  },

  /* ---------- dados ---------- */

  padraoDe(chave) {
    if (chave === "criterios_landbank") return window.OrionLandbankCalc ? JSON.parse(JSON.stringify(window.OrionLandbankCalc.CRITERIOS_PADRAO)) : {};
    return chave === "taxas_funding" ? JSON.parse(JSON.stringify(this.FUNDING_PADRAO)) : [];
  },

  async carregar(chave, forcar) {
    if (this.estado[chave] && this.estado[chave].alterado && !forcar) return;
    this.carregando = true;
    this.erros = [];
    this.render();
    try {
      const r = await window.OrionStore.ler(chave, this.padraoDe(chave));
      this.estado[chave] = Object.assign(r, { alterado: false });
    } catch (e) {
      this.erros = [e.message || String(e)];
    }
    this.carregando = false;
    this.render();
  },

  itens() {
    const s = this.estado[this.aba];
    return s ? s.itens : null;
  },

  marcar() {
    const s = this.estado[this.aba];
    if (s) s.alterado = true;
    this.aviso = "";
  },

  setAba(id) {
    this.aba = id;
    this.erros = [];
    this.aviso = "";
    this.render();
    if (!this.estado[id]) this.carregar(id);
  },

  /** Alteração de um campo vindo da tela. caminho: "3.nome" ou, em funding, "CVM.ICVM_400". */
  set(caminho, valor) {
    const P = this.P();
    const itens = this.itens();
    if (!itens) return;
    const partes = String(caminho).split(".");
    if (this.aba === "taxas_funding") return this.setFunding(partes, valor);
    if (this.aba === "criterios_landbank") {
      const v = P.num(valor);
      if (partes.length === 2 && itens[partes[0]]) itens[partes[0]][partes[1]] = v;
      else if (partes.length === 1) itens[partes[0]] = v;
      this.marcar();
      return this.renderMantendoFoco();
    }
    const i = Number(partes[0]);
    const campo = partes[1];
    const it = itens[i];
    if (!it) return;
    if (campo === "mes") { it.meses = (it.meses || []).slice(); it.meses[Number(partes[2])] = P.num(valor) || 0; }
    else if (campo === "cond") {
      const j = Number(partes[2]), k = partes[3];
      it.condicoes = (it.condicoes || []).map((c) => Object.assign({}, c));
      if (it.condicoes[j]) it.condicoes[j][k] = k === "perc" ? P.num(valor) || 0 : (k === "aplica_juros" || k === "aplica_correcao") ? !!valor : String(valor);
    }
    else if (campo === "meses") it.meses = P.listaDeNumeros(valor);
    else if (campo === "condicoes") it.condicoes = P.mesclarCondicoes(it.condicoes, P.listaDeCondicoes(valor));
    else if (campo === "ativo") it.ativo = !!valor;
    else if (campo === "vgv_pct" || campo === "custo_pct" || campo === "velocidade_pct") it[{ vgv_pct: "vgv_multiplier", custo_pct: "construction_cost_multiplier", velocidade_pct: "sales_speed_multiplier" }[campo]] = Math.round((1 + (P.num(valor) || 0) / 100) * 10000) / 10000;
    else if (["vgv_multiplier", "construction_cost_multiplier", "sales_speed_multiplier", "pis", "cofins", "irpj", "csll", "outros", "valor"].indexOf(campo) >= 0) it[campo] = P.num(valor);
    else it[campo] = String(valor);
    this.marcar();
    this.renderMantendoFoco();
  },

  /** Redesenha depois que o cursor já foi para o próximo campo (Tab ou clique) e devolve o cursor para ele. */
  renderMantendoFoco() {
    setTimeout(() => {
      const el = document.activeElement;
      const k = el && el.getAttribute && el.getAttribute("data-k");
      this.render();
      if (k) { const n = document.querySelector(`#orion-premissas-root [data-k="${(window.CSS && CSS.escape) ? CSS.escape(k) : k}"]`); if (n) { n.focus(); if (n.select) n.select(); } }
    }, 0);
  },

  setFunding(partes, valor) {
    const P = this.P();
    const f = this.itens();
    const [grupo, a, b] = partes;
    if (grupo === "B3") {
      const lista = f.B3[a] || (f.B3[a] = []);
      if (lista[Number(b)]) lista[Number(b)][partes[3]] = P.num(valor);
    } else if (grupo === "Securitizadoras") {
      if (f.Securitizadoras[a]) f.Securitizadoras[a][b] = P.num(valor);
    } else if (f[grupo]) {
      f[grupo][a] = P.num(valor);
    }
    this.marcar();
    this.renderMantendoFoco();
  },

  abertos: {},
  alternarAberto(i) { const k = this.aba + ":" + i; this.abertos[k] = !this.abertos[k]; this.render(); },
  estaAberto(i) { return !!this.abertos[this.aba + ":" + i]; },

  /** Curvas: incluir/remover mês, gerar curva padrão (S, sino, linear) e ajustar para 100%. */
  curvaAcao(i, acao, j) {
    const P = this.P(), it = (this.itens() || [])[i];
    if (!it || !this.podeEditar()) return;
    const meses = (it.meses || []).slice();
    if (acao === "mais") meses.push(0);
    else if (acao === "menos") meses.splice(j, 1);
    else if (acao === "ajustar") it.meses = P.ajustarPara100(meses);
    else if (acao === "gerar") {
      const modelo = (document.getElementById(`op-gm-${i}`) || {}).value || "s-curve";
      const n = (document.getElementById(`op-gn-${i}`) || {}).value || meses.length || 12;
      if (meses.some((x) => x) && !window.confirm("Substituir os percentuais desta curva pela curva gerada?")) return;
      it.meses = P.gerarCurva(modelo, n);
    }
    if (acao === "mais" || acao === "menos") it.meses = meses;
    this.marcar();
    this.render();
  },

  /** Planos de pagamento: incluir/remover condição e ajustar para 100%. */
  planoAcao(i, acao, j) {
    const P = this.P(), it = (this.itens() || [])[i];
    if (!it || !this.podeEditar()) return;
    const c = (it.condicoes || []).map((x) => Object.assign({}, x));
    if (acao === "mais") c.push({ nome: "", perc: 0, aplica_juros: true, aplica_correcao: true });
    else if (acao === "menos") c.splice(j, 1);
    else if (acao === "ajustar") { const v = P.ajustarPara100(c.map((x) => x.perc)); c.forEach((x, k) => { x.perc = v[k]; }); }
    it.condicoes = c;
    this.marcar();
    this.render();
  },

  NOVO: {
    cenarios: () => ({ nome: "", vgv_multiplier: 1, construction_cost_multiplier: 1, sales_speed_multiplier: 1 }),
    curvas: () => { const A = window.OrionPremissasApp, g = A && (A.TIPOS_GRUPO || []).find((x) => x.k === A.curvaTipo); return { nome: "", tipo: g ? g.tipo : "obras", classificacao: g ? g.cl : "Custo", meses: [100] }; },
    regimes: () => ({ nome: "", pis: 0, cofins: 0, irpj: 0, csll: 0, outros: 0, ativo: true }),
    planos_pagamento: () => ({ nome: "", condicoes: [{ nome: "A VISTA", perc: 100 }] }),
    indices_projetados: () => ({ nome: "", index_type: "IPCA", valor: 0, tipo_unidade: "% a.a." })
  },

  adicionar() {
    const itens = this.itens();
    if (!itens || !this.NOVO[this.aba]) return;
    itens.push(this.NOVO[this.aba]());
    this.marcar();
    this.render();
  },

  remover(i) {
    const itens = this.itens();
    if (!itens) return;
    itens.splice(i, 1);
    this.marcar();
    this.render();
  },

  adicionarFunding(grupo, sub) {
    const f = this.itens();
    if (grupo === "B3") {
      (f.B3[sub] || (f.B3[sub] = [])).push({ max: 0, rate: 0 });
    } else {
      const nome = (window.prompt(grupo === "Securitizadoras" ? "Nome da nova securitizadora:" : "Nome do novo prestador:") || "").trim();
      if (!nome) return;
      if (f[grupo][nome]) { this.erros = [`"${nome}" já existe.`]; return this.render(); }
      f[grupo][nome] = grupo === "Securitizadoras"
        ? { Agente_Fiduciario_Implantacao: 0, Agente_Fiduciario_Recorrente: 0, Instituicao_Custodiante: 0, Registro_Lastro: 0, Liquidante: 0 }
        : 0;
    }
    this.marcar();
    this.render();
  },

  removerFunding(grupo, chave) {
    const f = this.itens();
    if (grupo === "B3") {
      const [sub, i] = String(chave).split(".");
      (f.B3[sub] || []).splice(Number(i), 1);
    } else {
      delete f[grupo][chave];
    }
    this.marcar();
    this.render();
  },

  validar() {
    const P = this.P();
    const itens = this.itens() || [];
    switch (this.aba) {
      case "cenarios": return P.validarCenarios(itens);
      case "curvas": return P.validarCurvas(itens);
      case "regimes": return P.validarRegimes(itens);
      case "planos_pagamento": return P.validarPlanos(itens);
      case "indices_projetados": return P.validarIndicesProjetados(itens);
      case "criterios_landbank": return this.validarCriterios(itens);
      default: return [];
    }
  },

  async salvar() {
    if (!this.podeEditar()) return;
    const s = this.estado[this.aba];
    if (!s) return;
    this.erros = this.validar();
    this.aviso = "";
    if (this.erros.length) return this.render();
    this.salvando = true;
    this.render();
    try {
      s.versao = await window.OrionStore.gravar(this.aba, s.itens, s.versao);
      s.alterado = false;
      s.atualizadoEm = new Date();
      s.atualizadoPor = window.OrionStore.usuario();
      this.aviso = "Salvo.";
    } catch (e) {
      this.erros = [e.message || String(e)];
    }
    this.salvando = false;
    this.render();
  },

  descartar() {
    this.carregar(this.aba, true);
  },

  /* ---------- carga inicial do Órion (só administrador) ---------- */

  ehAdmin() {
    return typeof window.isCrmSuperAdmin === "function" && window.isCrmSuperAdmin();
  },

  escolherArquivos() {
    const inp = document.getElementById("op-arquivos");
    if (inp) inp.click();
  },

  async lerArquivos(lista) {
    const arquivos = [];
    for (const f of Array.from(lista || [])) {
      try { arquivos.push(JSON.parse(await f.text())); } catch (e) { this.erros = [`Arquivo ${f.name} não é um JSON válido.`]; }
    }
    const cadastros = this.P().prepararCarga(arquivos);
    if (!cadastros.length) {
      this.erros = ["Nenhum arquivo reconhecido. Escolha os arquivos .json da pasta .carga_orion (ex.: payment_plans.json, scenarios.json, fechamento_meses.json, system_settings.json e users.json)."];
      return this.render();
    }
    for (const c of cadastros) {
      try {
        const atual = await window.OrionStore.ler(c.chave, null);
        c.versaoAtual = atual.versao;
        c.temDados = atual.versao > 0 && (Array.isArray(atual.itens) ? atual.itens.length > 0 : !!atual.itens);
      } catch (e) {
        c.erro = e.message || String(e);
      }
      c.substituir = false;
      c.resultado = "";
    }
    this.carga = cadastros;
    this.erros = [];
    this.render();
  },

  marcarSubstituir(i, v) {
    if (this.carga && this.carga[i]) this.carga[i].substituir = !!v;
  },

  async confirmarCarga() {
    if (!this.ehAdmin() || !this.carga) return;
    this.salvando = true;
    this.render();
    for (const c of this.carga) {
      if (c.erro) { c.resultado = "não importado: " + c.erro; continue; }
      if (c.temDados && !c.substituir) { c.resultado = "mantido (já tinha dados no Integra)"; continue; }
      try {
        await window.OrionStore.gravar(c.chave, c.itens, c.versaoAtual);
        const n = Array.isArray(c.itens) ? c.itens.length : Object.keys(c.itens || {}).length;
        c.resultado = `importado (${n} ${Array.isArray(c.itens) ? "itens" : "grupos"})`;
        delete this.estado[c.chave];
      } catch (e) {
        c.resultado = "não importado: " + (e.message || String(e));
      }
    }
    this.salvando = false;
    this.render();
    if (!this.estado[this.aba]) this.carregar(this.aba);
  },

  fecharCarga() {
    this.carga = null;
    this.render();
  },

  htmlCarga() {
    if (!this.carga) return "";
    const feito = this.carga.some((c) => c.resultado);
    const linhas = this.carga.map((c, i) => {
      const n = Array.isArray(c.itens) ? c.itens.length : Object.keys(c.itens || {}).length;
      return `<tr>
        <td>${this.esc(c.rotulo)}</td>
        <td class="is-right">${n}</td>
        <td style="white-space:normal">${c.avisos && c.avisos.length ? `<span class="op-ruim">${c.avisos.length} aviso(s)</span>: ${this.esc(c.avisos[0])}${c.avisos.length > 1 ? " …" : ""}` : "ok"}</td>
        <td style="white-space:normal">${c.erro ? this.esc(c.erro) : c.temDados ? `já tem dados <label style="white-space:nowrap"><input type="checkbox" style="width:auto;height:auto" ${c.substituir ? "checked" : ""} ${feito ? "disabled" : ""} onchange="OrionPremissasApp.marcarSubstituir(${i}, this.checked)"> substituir</label>` : "vazio"}</td>
        <td style="white-space:normal">${this.esc(c.resultado || "")}</td>
      </tr>`;
    }).join("");
    return `
      <div class="op-msg is-ok" style="color:#1c2e24">
        <b>Importar do Órion</b> — confira antes de gravar. Cadastros que já têm dados no Integra só são substituídos se você marcar. Avisos não impedem a importação; os itens com aviso ficam para ajustar na tela.
        <div class="cc-scroll" style="margin-top:8px">
          <table class="cc-table"><colgroup><col style="width:160px"><col style="width:60px"><col><col style="width:170px"><col style="width:190px"></colgroup>
            <thead><tr><th>Cadastro</th><th class="is-right">Itens</th><th>Conferência</th><th>No Integra</th><th>Resultado</th></tr></thead>
            <tbody>${linhas}</tbody></table>
        </div>
        <div style="display:flex;gap:8px;margin-top:8px">
          ${feito ? "" : `<button type="button" class="btn btn-primary" ${this.salvando ? "disabled" : ""} onclick="OrionPremissasApp.confirmarCarga()">${this.salvando ? "Importando..." : "Confirmar importação"}</button>`}
          <button type="button" class="btn btn-secondary" onclick="OrionPremissasApp.fecharCarga()">${feito ? "Fechar" : "Cancelar"}</button>
        </div>
      </div>`;
  },

  /* ---------- tela ---------- */

  inp(caminho, valor, opts) {
    const o = opts || {};
    const dis = this.podeEditar() ? "" : " disabled";
    const cls = o.num ? ' class="is-num"' : "";
    const lst = o.lista ? ` list="${o.lista}"` : "";
    return `<input${cls}${lst} data-k="${this.esc(caminho)}" value="${this.esc(valor)}"${dis} onchange="OrionPremissasApp.set('${this.jsq(caminho)}', this.value)">`;
  },

  sel(caminho, valor, opcoes) {
    const dis = this.podeEditar() ? "" : " disabled";
    return `<select data-k="${this.esc(caminho)}"${dis} onchange="OrionPremissasApp.set('${this.jsq(caminho)}', this.value)">${opcoes.map((o) => `<option ${o === valor ? "selected" : ""}>${this.esc(o)}</option>`).join("")}</select>`;
  },

  del(i) {
    return this.podeEditar() ? `<button type="button" class="op-del" title="Remover" onclick="OrionPremissasApp.remover(${i})"><span class="ico-lixeira" aria-hidden="true"></span></button>` : "";
  },

  tabela(cols, linhas, vazio) {
    const corpo = linhas.length ? linhas.join("") : `<tr><td colspan="${cols.length}" style="text-align:center;padding:30px;">${vazio}</td></tr>`;
    return `
      <div class="cc-scroll">
        <table class="cc-table op-table">
          <colgroup>${cols.map((c) => `<col${c.w ? ` style="width:${c.w}"` : ""}>`).join("")}</colgroup>
          <thead><tr>${cols.map((c) => `<th${c.r ? ' class="is-right"' : ""}>${c.t}</th>`).join("")}</tr></thead>
          <tbody>${corpo}</tbody>
        </table>
      </div>`;
  },

  htmlCenarios(itens) {
    const P = this.P();
    const pct = (m) => P.fmt(((Number(m) || 1) - 1) * 100, 2);
    return this.tabela(
      [{ t: "Cenário" }, { t: "Variação do VGV (%)", r: 1, w: "170px" }, { t: "Variação do custo de obra (%)", r: 1, w: "210px" }, { t: "Variação da velocidade de vendas (%)", r: 1, w: "250px" }, { t: "", w: "34px" }],
      itens.map((c, i) => `<tr>
        <td>${this.inp(i + ".nome", c.nome)}</td>
        <td>${this.inp(i + ".vgv_pct", pct(c.vgv_multiplier), { num: 1 })}</td>
        <td>${this.inp(i + ".custo_pct", pct(c.construction_cost_multiplier), { num: 1 })}</td>
        <td>${this.inp(i + ".velocidade_pct", pct(c.sales_speed_multiplier), { num: 1 })}</td>
        <td class="is-center">${this.del(i)}</td></tr>`),
      "Nenhum cenário cadastrado.") + `<div class="op-rodape">Como no Órion: 0% = sem ajuste. Ex.: −10 no VGV reduz o preço de venda em 10%; +15 no custo de obra aumenta a obra em 15%; −25 na velocidade deixa as vendas 25% mais lentas. Todos os cenários vieram do Órion com 0% (sem ajuste).</div>`;
  },

  /* 16/12/2026 (pedido do Marcelo): Curvas padrão separadas por tipo (botões) e, dentro do tipo, em blocos: Gerais e um por
   * empreendimento. Só a tela agrupa: o tipo gravado em cada curva não muda; maiúscula e acento não contam ("comercial" = "Comercial"). */
  TIPOS_GRUPO: [
    { k: "vendas", t: "Vendas", tipo: "vendas", cl: "Receita", f: (n) => /^venda/.test(n) },
    { k: "terreno", t: "Terreno", tipo: "Aquisição de Área", cl: "Custo", f: (n) => /aquisi|terreno/.test(n) },
    { k: "projetos", t: "Projetos", tipo: "Projetos", cl: "Custo", f: (n) => /projeto/.test(n) },
    { k: "adm_obras", t: "Adm. de obras", tipo: "Administração de Obras", cl: "Custo", f: (n) => /administracao de obra/.test(n) },
    { k: "obras", t: "Obras", tipo: "Obras de Infraestrutura", cl: "Custo", f: (n) => /obra/.test(n) },
    { k: "comercial", t: "Comercial", tipo: "Comercial", cl: "Despesa", f: (n) => /comercial/.test(n) },
    { k: "marketing", t: "Marketing", tipo: "Marketing", cl: "Despesa", f: (n) => /marketing|mkt/.test(n) },
    { k: "adm", t: "Administração", tipo: "Administração", cl: "Despesa", f: (n) => /administra/.test(n) },
    { k: "captacao", t: "Captação", tipo: "Captação Interna", cl: "Custo", f: (n) => /capta/.test(n) },
  ],
  curvaTipo: "vendas", curvaBusca: "", curvaBlocos: {},
  normCurva(x) { return String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim(); },
  grupoDaCurva(c) { const n = this.normCurva(c && c.tipo); const g = this.TIPOS_GRUPO.find((x) => x.f(n)); return g ? g.k : "outros"; },
  setCurvaTipo(k) { this.curvaTipo = k; this.render(); },
  setCurvaBusca(v) {
    this.curvaBusca = v; this.render();
    const el = document.getElementById("op-curva-busca"); if (el) { el.focus(); el.setSelectionRange(v.length, v.length); }
  },
  alternarBlocoCurva(k) { this.curvaBlocos[k] = !this.blocoCurvaAberto(k); this.render(); },
  blocoCurvaAberto(k) { return k in this.curvaBlocos ? !!this.curvaBlocos[k] : k === ""; },

  htmlCurvas(itens) {
    const P = this.P();
    const ed = this.podeEditar();
    const dis = ed ? "" : " disabled";
    const tipoSel = this.curvaTipo || "vendas", todas = tipoSel === "todas", mostraTipo = todas || tipoSel === "outros";
    const cont = {}; itens.forEach((c) => { const g = this.grupoDaCurva(c); cont[g] = (cont[g] || 0) + 1; });
    const botoes = this.TIPOS_GRUPO.map((g) => [g.k, g.t]).concat(cont.outros ? [["outros", "Outros"]] : []).concat([["todas", "Todas"]]);
    const chips = `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:0 0 10px">${botoes.map(([k, t]) => { const n = k === "todas" ? itens.length : cont[k] || 0, on = k === tipoSel;
      return `<button type="button" class="btn ${on ? "btn-primary" : "btn-outline"}" style="height:32px;padding:0 12px;font-size:0.78rem" onclick="OrionPremissasApp.setCurvaTipo('${k}')">${t} <span style="opacity:.75;margin-left:4px">${n}</span></button>`; }).join("")}
      <input id="op-curva-busca" class="idx-select" style="height:32px;margin-left:auto;width:240px" placeholder="Buscar curva pelo nome" value="${this.esc(this.curvaBusca || "")}" oninput="OrionPremissasApp.setCurvaBusca(this.value)"></div>`;
    const busca = this.normCurva(this.curvaBusca);
    const lista = itens.map((c, i) => ({ c, i })).filter(({ c }) => (todas || this.grupoDaCurva(c) === tipoSel) && (!busca || this.normCurva(c.nome).indexOf(busca) >= 0));
    const blocos = {}; lista.forEach((x) => { const e = String(x.c.empreendimento || ""); (blocos[e] = blocos[e] || []).push(x); });
    const ordem = Object.keys(blocos).sort((a, b) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b, "pt-BR", { sensitivity: "base" })));
    const cols = [{ t: "", w: "28px" }, { t: "Curva" }].concat(mostraTipo ? [{ t: "Tipo", w: "140px" }] : []).concat([{ t: "Classificação", w: "130px" }, { t: "Meses", r: 1, w: "70px" }, { t: "Soma", r: 1, w: "90px" }, { t: "", w: "34px" }]);
    const linha = (c, i) => {
        const s = P.soma(c.meses);
        const ok = Math.abs(s - 100) <= P.TOL;
        const ab = this.estaAberto(i);
        const grade = ab ? `<tr><td></td><td colspan="${cols.length - 1}" style="background:#f8fafc">
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 8px">${(c.meses || []).map((v, j) => `<div style="width:66px;position:relative"><div style="font-size:0.62rem;color:#64748b;text-align:center">Mês ${j + 1}</div><input class="is-num" data-k="${i}.mes.${j}" style="text-align:center" value="${this.esc(P.fmt(v, 2))}"${dis} onchange="OrionPremissasApp.set('${i}.mes.${j}', this.value)" onfocus="this.select()">${ed ? `<button type="button" tabindex="-1" title="Remover mês" style="position:absolute;top:-2px;right:-4px;border:none;background:none;color:#b91c1c;cursor:pointer;font-size:10px" onclick="OrionPremissasApp.curvaAcao(${i}, 'menos', ${j})"><span class="ico-lixeira" aria-hidden="true"></span></button>` : ""}</div>`).join("")}</div>
            ${ed ? `<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:0.75rem">
              <button type="button" class="btn btn-secondary" style="height:30px" onclick="OrionPremissasApp.curvaAcao(${i}, 'mais')">+ mês</button>
              <button type="button" class="btn btn-secondary" style="height:30px" onclick="OrionPremissasApp.curvaAcao(${i}, 'ajustar')">Ajustar para 100%</button>
              <span style="margin-left:12px">Gerar curva:</span>
              <select id="op-gm-${i}" style="height:30px"><option value="s-curve">Curva S (obras / evolução)</option><option value="sino">Sino (lançamentos / vendas)</option><option value="linear">Linear (igual por mês)</option></select>
              <input id="op-gn-${i}" class="is-num" style="width:60px;height:30px" value="${(c.meses || []).length || 12}" title="meses"> meses
              <button type="button" class="btn btn-secondary" style="height:30px" onclick="OrionPremissasApp.curvaAcao(${i}, 'gerar')">Gerar</button></div>` : ""}
          </td></tr>` : "";
        return `<tr>
          <td class="is-center"><button type="button" class="op-del" style="color:#105436" title="${ab ? "Fechar" : "Editar os meses"}" onclick="OrionPremissasApp.alternarAberto(${i})">${ab ? "▾" : "▸"}</button></td>
          <td>${this.inp(i + ".nome", c.nome)}</td>
          ${mostraTipo ? `<td>${this.inp(i + ".tipo", c.tipo, { lista: "op-tipos-curva" })}</td>` : ""}
          <td>${this.sel(i + ".classificacao", c.classificacao, P.CLASSES_CURVA)}</td>
          <td class="is-right">${(c.meses || []).length}</td>
          <td class="is-right ${ok ? "op-ok" : "op-ruim"}">${P.fmt(s, 2)}%</td>
          <td class="is-center">${this.del(i)}</td></tr>${grade}`;
    };
    const linhas = [];
    ordem.forEach((e) => {
      const ab = busca ? true : this.blocoCurvaAberto(e);
      linhas.push(`<tr style="cursor:pointer" onclick="OrionPremissasApp.alternarBlocoCurva('${this.jsq(e)}')"><td class="is-center" style="background:#eef4f0;color:#105436;font-weight:700">${ab ? "▾" : "▸"}</td><td colspan="${cols.length - 1}" style="background:#eef4f0;color:#105436;font-weight:700">${e ? this.esc(e) : "Gerais"} <span style="font-weight:600;color:#64748b">· ${blocos[e].length}</span></td></tr>`);
      if (ab) blocos[e].forEach(({ c, i }) => linhas.push(linha(c, i)));
    });
    return chips + this.tabela(cols, linhas, busca ? "Nenhuma curva com esse nome neste tipo." : "Nenhuma curva deste tipo.") + `<datalist id="op-tipos-curva">${[...new Set(P.TIPOS_CURVA.concat(itens.map((c) => c.tipo).filter(Boolean)))].map((x) => `<option value="${this.esc(x)}">`).join("")}</datalist><div class="op-rodape">Clique na seta para editar os percentuais mês a mês, gerar uma curva padrão (S, sino ou linear) ou ajustar para 100%. A soma precisa ser exatamente 100%, como no Órion. O tipo é livre (sugestões ao digitar).</div>`;
  },

  htmlRegimes(itens) {
    const P = this.P();
    const dis = this.podeEditar() ? "" : " disabled";
    return this.tabela(
      [{ t: "Regime" }, ...P.ALIQUOTAS.map((k) => ({ t: k === "outros" ? "Outros" : k.toUpperCase(), r: 1, w: "90px" })), { t: "Total", r: 1, w: "90px" }, { t: "Ativo", w: "60px" }, { t: "", w: "34px" }],
      itens.map((r, i) => `<tr>
        <td>${this.inp(i + ".nome", r.nome)}</td>
        ${P.ALIQUOTAS.map((k) => `<td>${this.inp(i + "." + k, P.fmt(r[k], 2), { num: 1 })}</td>`).join("")}
        <td class="is-right op-ok">${P.fmt(P.totalRegime(r), 2)}%</td>
        <td class="is-center"><input type="checkbox" style="width:auto;height:auto"${r.ativo !== false ? " checked" : ""}${dis} onchange="OrionPremissasApp.set('${i}.ativo', this.checked)"></td>
        <td class="is-center">${this.del(i)}</td></tr>`),
      "Nenhum regime cadastrado.") + `<div class="op-rodape">Alíquotas em % sobre a receita.</div>`;
  },

  htmlPlanos(itens) {
    const P = this.P();
    const ed = this.podeEditar();
    const dis = ed ? "" : " disabled";
    return this.tabela(
      [{ t: "", w: "28px" }, { t: "Plano" }, { t: "Condições" }, { t: "Soma", r: 1, w: "90px" }, { t: "", w: "34px" }],
      itens.map((p, i) => {
        const s = P.soma((p.condicoes || []).map((c) => c.perc));
        const ok = Math.abs(s - 100) <= P.TOL;
        const ab = this.estaAberto(i);
        const resumo = (p.condicoes || []).map((c) => `${c.nome || "?"} ${P.fmt(c.perc, 2)}%`).join(" · ");
        const det = ab ? `<tr><td></td><td colspan="4" style="background:#f8fafc">
            <table class="cc-table" style="margin:4px 0"><colgroup><col><col style="width:110px"><col style="width:120px"><col style="width:130px"><col style="width:34px"></colgroup>
              <thead><tr><th>Condição (ex.: A VISTA, 24, 36)</th><th class="is-right">%</th><th class="is-center">Aplica juros</th><th class="is-center">Aplica correção</th><th></th></tr></thead>
              <tbody>${(p.condicoes || []).map((c, j) => `<tr>
                <td><input data-k="${i}.cond.${j}.nome" value="${this.esc(c.nome)}"${dis} onchange="OrionPremissasApp.set('${i}.cond.${j}.nome', this.value)"></td>
                <td><input class="is-num" data-k="${i}.cond.${j}.perc" value="${this.esc(P.fmt(c.perc, 2))}"${dis} onchange="OrionPremissasApp.set('${i}.cond.${j}.perc', this.value)" onfocus="this.select()"></td>
                <td class="is-center"><input type="checkbox" data-k="${i}.cond.${j}.aplica_juros" style="width:auto;height:auto"${c.aplica_juros !== false ? " checked" : ""}${dis} onchange="OrionPremissasApp.set('${i}.cond.${j}.aplica_juros', this.checked)"></td>
                <td class="is-center"><input type="checkbox" data-k="${i}.cond.${j}.aplica_correcao" style="width:auto;height:auto"${c.aplica_correcao !== false ? " checked" : ""}${dis} onchange="OrionPremissasApp.set('${i}.cond.${j}.aplica_correcao', this.checked)"></td>
                <td class="is-center">${ed ? `<button type="button" class="op-del" title="Remover condição" onclick="OrionPremissasApp.planoAcao(${i}, 'menos', ${j})"><span class="ico-lixeira" aria-hidden="true"></span></button>` : ""}</td></tr>`).join("")}</tbody></table>
            ${ed ? `<div style="display:flex;gap:6px;margin-bottom:6px"><button type="button" class="btn btn-secondary" style="height:30px" onclick="OrionPremissasApp.planoAcao(${i}, 'mais')">+ condição</button><button type="button" class="btn btn-secondary" style="height:30px" onclick="OrionPremissasApp.planoAcao(${i}, 'ajustar')">Ajustar para 100%</button></div>` : ""}
          </td></tr>` : "";
        return `<tr>
          <td class="is-center"><button type="button" class="op-del" style="color:#105436" title="${ab ? "Fechar" : "Editar as condições"}" onclick="OrionPremissasApp.alternarAberto(${i})">${ab ? "▾" : "▸"}</button></td>
          <td>${this.inp(i + ".nome", p.nome)}</td>
          <td style="white-space:normal;font-size:0.75rem;color:#334155;cursor:pointer" onclick="OrionPremissasApp.alternarAberto(${i})">${this.esc(resumo) || "<i>sem condições</i>"}</td>
          <td class="is-right ${ok ? "op-ok" : "op-ruim"}">${P.fmt(s, 2)}%</td>
          <td class="is-center">${this.del(i)}</td></tr>${det}`;
      }),
      "Nenhum plano cadastrado.") + `<div class="op-rodape">Clique na seta (ou nas condições) para editar: nome, %, se aplica juros e se aplica correção, como no Órion. A soma precisa ser exatamente 100%.</div>`;
  },

  htmlIndices(itens) {
    const P = this.P();
    return this.tabela(
      [{ t: "Índice", w: "110px" }, { t: "Cenário" }, { t: "Valor", r: 1, w: "110px" }, { t: "Unidade", w: "110px" }, { t: "Equivalente", r: 1, w: "140px" }, { t: "", w: "34px" }],
      itens.map((x, i) => {
        const eq = x.tipo_unidade === "% a.a." ? P.anualParaMensal(x.valor) : P.mensalParaAnual(x.valor);
        const eqTxt = eq == null ? "" : P.fmt(eq, 4) + (x.tipo_unidade === "% a.a." ? "% a.m." : "% a.a.");
        return `<tr>
          <td>${this.sel(i + ".index_type", x.index_type, P.TIPOS_INDICE)}</td>
          <td>${this.inp(i + ".nome", x.nome)}</td>
          <td>${this.inp(i + ".valor", P.fmt(x.valor, 2), { num: 1 })}</td>
          <td>${this.sel(i + ".tipo_unidade", x.tipo_unidade, P.UNIDADES)}</td>
          <td class="is-right">${eqTxt}</td>
          <td class="is-center">${this.del(i)}</td></tr>`;
      }),
      "Nenhum índice projetado cadastrado.") + `<div class="op-rodape">Opções que aparecem na viabilidade para corrigir receitas (IPCA) e obras (INCC), ex.: Otimista, Padrão, Pessimista.</div>`;
  },

  htmlFunding(f) {
    const P = this.P();
    const ed = this.podeEditar();
    const chaveValor = (grupo, casas) => {
      const obj = f[grupo] || {};
      const linhas = Object.keys(obj).map((k) => `<tr>
        <td>${this.esc(k.replace(/_/g, " "))}</td>
        <td>${this.inp(grupo + "." + k, P.fmt(obj[k], casas), { num: 1 })}</td>
        <td class="is-center">${ed && grupo === "Prestador_GrossUp" ? `<button type="button" class="op-del" onclick="OrionPremissasApp.removerFunding('${grupo}', '${this.jsq(k)}')" title="Excluir"><span class="ico-lixeira" aria-hidden="true"></span></button>` : ""}</td></tr>`);
      return this.tabela([{ t: "Item" }, { t: "Valor", r: 1, w: "160px" }, { t: "", w: "34px" }], linhas, "Nenhum item.");
    };
    const sec = f.Securitizadoras || {};
    const campos = ["Agente_Fiduciario_Implantacao", "Agente_Fiduciario_Recorrente", "Instituicao_Custodiante", "Registro_Lastro", "Liquidante"];
    const linhasSec = Object.keys(sec).map((n) => `<tr>
      <td>${this.esc(n)}</td>
      ${campos.map((c) => `<td>${this.inp("Securitizadoras." + n + "." + c, P.fmt(sec[n][c], 2), { num: 1 })}</td>`).join("")}
      <td class="is-center">${ed ? `<button type="button" class="op-del" onclick="OrionPremissasApp.removerFunding('Securitizadoras', '${this.jsq(n)}')" title="Excluir"><span class="ico-lixeira" aria-hidden="true"></span></button>` : ""}</td></tr>`);
    const faixas = (sub) => {
      const lista = (f.B3 && f.B3[sub]) || [];
      return this.tabela([{ t: "Até (R$)", r: 1 }, { t: "Taxa", r: 1, w: "160px" }, { t: "", w: "34px" }],
        lista.map((x, i) => `<tr>
          <td>${this.inp(`B3.${sub}.${i}.max`, P.fmt(x.max, 2), { num: 1 })}</td>
          <td>${this.inp(`B3.${sub}.${i}.rate`, P.fmt(x.rate, 2), { num: 1 })}</td>
          <td class="is-center">${ed ? `<button type="button" class="op-del" onclick="OrionPremissasApp.removerFunding('B3', '${sub}.${i}')" title="Excluir"><span class="ico-lixeira" aria-hidden="true"></span></button>` : ""}</td></tr>`),
        "Nenhuma faixa.") + (ed ? `<button type="button" class="btn btn-secondary" style="margin-top:6px" onclick="OrionPremissasApp.adicionarFunding('B3', '${sub}')">+ Faixa</button>` : "");
    };
    return `
      <div class="op-sub">CVM</div>${chaveValor("CVM", 2)}
      <div class="op-sub">ANBIMA</div>${chaveValor("ANBIMA", 2)}
      <div class="op-sub">B3 — Registro</div>${faixas("Registro")}
      <div class="op-sub">B3 — Custódia</div>${faixas("Custodia")}
      <div class="op-sub">Securitizadoras (R$)</div>
      ${this.tabela([{ t: "Securitizadora" }, ...campos.map((c) => ({ t: c.replace(/_/g, " "), r: 1, w: "130px" })), { t: "", w: "34px" }], linhasSec, "Nenhuma securitizadora cadastrada.")}
      ${ed ? `<button type="button" class="btn btn-secondary" style="margin-top:6px" onclick="OrionPremissasApp.adicionarFunding('Securitizadoras')">+ Securitizadora</button>` : ""}
      <div class="op-sub">Prestador — gross-up</div>${chaveValor("Prestador_GrossUp", 2)}
      ${ed ? `<button type="button" class="btn btn-secondary" style="margin-top:6px" onclick="OrionPremissasApp.adicionarFunding('Prestador_GrossUp')">+ Prestador</button>` : ""}
      <div class="op-rodape">Taxas usadas no cálculo do custo de funding (CRI) da viabilidade, como no Órion.</div>`;
  },

  /* ---------- Critérios de avaliação (Land Bank) ---------- */
  CRITERIOS_LINHAS: ["tir", "lucro_vgv", "exposicao_vgv", "payback"],
  validarCriterios(c) {
    const erros = [];
    const ok = (v) => typeof v === "number" && isFinite(v);
    this.CRITERIOS_LINHAS.forEach((k) => {
      const x = c && c[k];
      if (!x || !ok(x.vermelho) || !ok(x.amarelo)) { erros.push(`${(x && x.rotulo) || k}: preencha os dois limites.`); return; }
      if (x.sentido === "menor" && x.amarelo < x.vermelho) erros.push(`${x.rotulo}: o limite amarelo deve ser maior ou igual ao vermelho (fica vermelho abaixo de ${x.vermelho}).`);
      if (x.sentido === "maior" && x.amarelo > x.vermelho) erros.push(`${x.rotulo}: o limite amarelo deve ser menor ou igual ao vermelho (fica vermelho acima de ${x.vermelho}).`);
    });
    if (!ok(c.pontos_ruim) || !ok(c.pontos_atencao)) erros.push("Avaliação final: preencha os pontos de Ruim e de Atenção.");
    else if (c.pontos_atencao > c.pontos_ruim) erros.push("Avaliação final: os pontos de Atenção devem ser menores ou iguais aos de Ruim.");
    return erros;
  },
  htmlCriterios(c) {
    const P = this.P();
    const un = { tir: "%", lucro_vgv: "%", exposicao_vgv: "%", payback: "meses" };
    const linhas = this.CRITERIOS_LINHAS.map((k) => {
      const x = (c && c[k]) || {};
      const s = x.sentido === "menor" ? "menor que" : "maior que";
      return `<tr><td>${this.esc(x.rotulo || k)}</td><td>${s}</td><td>${this.inp(k + ".vermelho", P.fmt(x.vermelho, 2), { num: 1 })}</td><td>${s}</td><td>${this.inp(k + ".amarelo", P.fmt(x.amarelo, 2), { num: 1 })}</td><td>${un[k]}</td></tr>`;
    });
    return `
      <div class="op-sub">Indicadores (2 pontos no vermelho, 1 no amarelo)</div>
      ${this.tabela([{ t: "Indicador" }, { t: "Vermelho", w: "110px" }, { t: "Limite", r: 1, w: "120px" }, { t: "Amarelo", w: "110px" }, { t: "Limite", r: 1, w: "120px" }, { t: "Unidade", w: "90px" }], linhas, "")}
      <div class="op-sub">Avaliação final</div>
      ${this.tabela([{ t: "Regra" }, { t: "Pontos", r: 1, w: "120px" }], [
        `<tr><td>Ruim quando os pontos somam pelo menos</td><td>${this.inp("pontos_ruim", P.fmt(c.pontos_ruim, 0), { num: 1 })}</td></tr>`,
        `<tr><td>Atenção quando os pontos somam pelo menos</td><td>${this.inp("pontos_atencao", P.fmt(c.pontos_atencao, 0), { num: 1 })}</td></tr>`], "")}
      <div class="op-rodape">Os valores iniciais são os da aba CRITÉRIOS do 26_11_26_PAINEL_LANDBANK_v3. TIR, lucro líquido / VGV e payback usam a visão dos sócios; a exposição usa o empreendimento. Valem para a Ficha do Land Bank em Viabilidade › Acompanhamento de empreendimentos.</div>`;
  },

  render() {
    const root = this.root();
    if (!root) return;
    if (!this.P() || !window.OrionStore) {
      root.innerHTML = `<div class="op-msg is-erro">Arquivos da tela não carregaram. Recarregue a página.</div>`;
      return;
    }
    const s = this.estado[this.aba];
    const ed = this.podeEditar();
    const abas = this.abasDoModo().map((a) => `<button type="button" class="btn op-aba ${a.id === this.aba ? "is-ativa" : ""}" onclick="OrionPremissasApp.setAba('${a.id}')">${a.rotulo}${this.estado[a.id] && this.estado[a.id].alterado ? " •" : ""}</button>`).join("");

    let corpo = "";
    if (!s) {
      corpo = `<div style="text-align:center;padding:40px;color:#64748b;"><div class="spinner" style="margin:0 auto 15px;"></div><p>Carregando...</p></div>`;
    } else {
      const it = s.itens;
      corpo = {
        cenarios: () => this.htmlCenarios(it),
        curvas: () => this.htmlCurvas(it),
        regimes: () => this.htmlRegimes(it),
        planos_pagamento: () => this.htmlPlanos(it),
        indices_projetados: () => this.htmlIndices(it),
        taxas_funding: () => this.htmlFunding(it),
        criterios_landbank: () => this.htmlCriterios(it)
      }[this.aba]();
      const quando = s.atualizadoEm ? s.atualizadoEm.toLocaleString("pt-BR") : "";
      corpo += `<div class="op-rodape">${s.versao ? `Última alteração: ${this.esc(quando)}${s.atualizadoPor ? " por " + this.esc(s.atualizadoPor) : ""}.` : "Ainda não salvo no Integra."}${ed ? "" : " Você pode consultar; para alterar, peça a permissão de edição."}</div>`;
    }

    const acoes = [];
    if (ed && s && this.aba !== "taxas_funding" && this.aba !== "criterios_landbank") acoes.push(`<button type="button" class="btn btn-secondary" onclick="OrionPremissasApp.adicionar()"><i data-lucide="plus"></i> ${this.aba === "curvas" && (this.TIPOS_GRUPO.find((x) => x.k === this.curvaTipo) || null) ? "Incluir curva de " + this.TIPOS_GRUPO.find((x) => x.k === this.curvaTipo).t.toLowerCase() : "Incluir"}</button>`);
    if (ed && s && s.alterado) acoes.push(`<button type="button" class="btn btn-secondary" onclick="OrionPremissasApp.descartar()">Descartar</button>`);
    if (ed && s) acoes.push(`<button type="button" class="btn btn-primary" ${this.salvando || !s.alterado ? "disabled" : ""} onclick="OrionPremissasApp.salvar()"><i data-lucide="save"></i> ${this.salvando ? "Salvando..." : "Salvar"}</button>`);
    if (this.modo !== "viab" && this.ehAdmin()) acoes.push(`<button type="button" class="btn btn-secondary" title="Carga inicial: escolha os arquivos .json exportados do Órion" onclick="OrionPremissasApp.escolherArquivos()"><i data-lucide="upload"></i> Importar do Órion</button><input type="file" id="op-arquivos" accept=".json,application/json" multiple style="display:none" onchange="OrionPremissasApp.lerArquivos(this.files)">`);
    acoes.push(`<button type="button" class="btn btn-primary cc-atualizar" ${this.carregando ? "disabled" : ""} onclick="OrionPremissasApp.carregar('${this.aba}', true)"><i data-lucide="refresh-cw"></i> Atualizar</button>`);

    root.innerHTML = `
      <div class="op-barra"><div class="op-abas">${abas}</div><div class="op-acoes">${acoes.join("")}</div></div>
      ${this.erros.length ? `<div class="op-msg is-erro">Não foi possível salvar:<ul>${this.erros.map((e) => `<li>${this.esc(e)}</li>`).join("")}</ul></div>` : ""}
      ${this.aviso ? `<div class="op-msg is-ok">${this.esc(this.aviso)}</div>` : ""}
      ${this.modo === "viab" ? `<div class="op-msg is-info">Planos de pagamento, Índices projetados e Taxas de funding também são usados por Orçamentos, Modelagem e Book: ficam em Configurações gerais › Premissas compartilhadas (aba Compartilhadas).</div>` : this.htmlCarga()}
      ${corpo}`;
    if (window.lucide) window.lucide.createIcons();
  }
};

window.OrionPremissasApp = OrionPremissasApp;
