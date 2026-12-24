/* Órion (transição) › Orçamentos e forecasts — grade de edição mês a mês, no jeito do Órion:
 * - linhas agrupadas por empreendimento (centro de custo), com total do grupo e botão para recolher/abrir;
 * - incluir linha escolhendo empreendimento e plano por nome ou código (lista com busca), direto no grupo;
 * - "replicar para a direita" em cada mês, observação (nota) por linha, excluir linha ou o empreendimento inteiro;
 * - busca nas linhas, destaque do que mudou em relação à versão anterior;
 * - digitar não redesenha a tela (o cursor não se perde): os totais se atualizam na hora;
 *   Enter desce para a linha de baixo; colar do Excel (vários valores) preenche para a direita e para baixo.
 * Só muda a tela de edição; a gravação continua em salvarEdicao() (mesmas validações e conferência de versão). */
Object.assign(window.OrionOrcamentosApp, {
  estilosGrade() {
    if (document.getElementById("og-estilos")) return;
    const st = document.createElement("style");
    st.id = "og-estilos";
    st.textContent = `
      .cc-table td.og-cel { position:relative; padding:2px 3px !important; }
      .cc-table td.og-cel .og-rep { position:absolute; right:-6px; top:50%; transform:translateY(-50%); display:none; z-index:2; border:1px solid #bbf7d0; background:#ecfdf5; color:#105436; border-radius:50%; width:18px; height:18px; font-size:10px; line-height:16px; padding:0; cursor:pointer; }
      .cc-table td.og-cel:hover .og-rep { display:block; }
      .cc-table td.og-dif input { background:#fef9c3 !important; border-color:#facc15 !important; }
      .cc-table tr.og-grupo td { background:#e7f6ee !important; color:#105436 !important; font-weight:700; }
      .cc-table tr.og-grupo td .og-acoes button { height:24px; padding:0 8px; font-size:0.68rem; margin-left:4px; }
      .cc-table input.og-obs { width:100%; box-sizing:border-box; height:24px; border:1px solid #e2e8f0; border-radius:5px; padding:0 4px; font-size:0.68rem; }
      .og-barra input, .og-barra select, .og-barra .btn { height:40px; box-sizing:border-box; }
    `;
    document.head.appendChild(st);
  },

  /** Abre a edição já com a grade nova (busca vazia, todos os grupos abertos). */
  editar() {
    const a = this.aberto;
    if (!a || !this.podeEditarCab(a.cab)) return;
    const ehVendas = String(a.cab.tipo || "").toUpperCase() === "VENDAS";
    this.edicao = {
      modo: ehVendas ? "vendas" : "mensal",
      grade: ehVendas ? this.C().vendasParaGrade(a.vendas) : null,
      linhas: a.itens.map((l) => Object.assign({}, l, { m: l.m.slice() }))
        .sort((x, y) => String(x.cc).localeCompare(String(y.cc), "pt-BR", { numeric: true }) || String(x.plano).localeCompare(String(y.plano), "pt-BR", { numeric: true })),
      erros: [], salvando: false, busca: "", recolhidos: {}, novoCc: "", novoPlano: ""
    };
    this.render();
  },

  baseMap() {
    const a = this.aberto;
    const m = new Map();
    ((a && a.base) || []).forEach((l) => m.set(String(l.cc).replace(/\D/g, "") + "|" + String(l.plano).replace(/\D/g, ""), l));
    return m;
  },

  /** Lista de planos para escolher: os do departamento no cadastro; sem lista, todos os planos conhecidos. */
  planosParaEscolher() {
    const cad = this.cadDep || {};
    const nomes = cad.nomesPlano || {};
    const cab = this.aberto && this.aberto.cab;
    const d = cab && cab.departamento ? (cad.departamentos || []).find((x) => String(x.id) === String(cab.departamento.id)) : null;
    const lista = d && (d.planos || []).length ? d.planos : Object.keys(nomes);
    return lista.slice().sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })).map((p) => ({ id: p, nome: nomes[p] || "" }));
  },
  ccsParaEscolher() {
    const cad = this.cadDep || {};
    const nomes = cad.nomesCc || {};
    const cab = this.aberto && this.aberto.cab;
    const d = cab && cab.departamento ? (cad.departamentos || []).find((x) => String(x.id) === String(cab.departamento.id)) : null;
    const set = new Set(d && (d.ccs || []).length ? d.ccs : Object.keys(nomes));
    (this.edicao ? this.edicao.linhas : []).forEach((l) => set.add(String(l.cc)));
    return [...set].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })).map((c) => ({ id: c, nome: nomes[c] || "" }));
  },

  /** Valor digitado: atualiza a linha e os totais na tela, sem redesenhar a grade (o cursor fica onde está). */
  setValor(i, mes, valor) {
    const e = this.edicao;
    if (!e || !e.linhas[i]) return;
    const C = this.C();
    const l = e.linhas[i];
    const inp0 = document.querySelector(`#og-grade input[data-i="${i}"][data-m="${mes}"]`);
    if (C.numeroValido && !C.numeroValido(valor)) {
      // texto que não é número: mantém o valor anterior e marca a célula (antes virava zero sem aviso)
      if (inp0) { inp0.value = l.m[mes] ? C.fmtReais(l.m[mes]) : ""; inp0.style.outline = "2px solid #dc2626"; inp0.title = `"${valor}" não é um número: ficou o valor anterior.`; }
      if (typeof window.showToast === "function") window.showToast(`"${valor}" não é um número. Ficou o valor anterior.`, "error");
      return;
    }
    if (inp0) { inp0.style.outline = ""; inp0.title = ""; }
    l.m[mes] = C.centavosDigitado(valor);
    l.total = C.somaMeses(l.m);
    this.atualizarTotais(i);
    const inp = document.querySelector(`#og-grade input[data-i="${i}"][data-m="${mes}"]`);
    if (inp) inp.value = l.m[mes] ? C.fmtReais(l.m[mes]) : "";
    this.marcarDif(i, mes);
  },

  setObs(i, v) { const e = this.edicao; if (e && e.linhas[i]) e.linhas[i].obs = String(v || ""); },

  atualizarTotais(i) {
    const C = this.C(), e = this.edicao;
    const l = e.linhas[i];
    const put = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = C.fmtReais(v, true); };
    put(`og-t-${i}`, l.total);
    const doGrupo = e.linhas.filter((x) => x.cc === l.cc);
    const g = C.somarLinhas(doGrupo);
    g.m.forEach((v, m) => put(`og-g-${l.cc}-${m}`, v));
    put(`og-gt-${l.cc}`, g.total);
    const t = C.somarLinhas(e.linhas);
    t.m.forEach((v, m) => put(`og-f-${m}`, v));
    put("og-ft", t.total);
  },

  marcarDif(i, mes) {
    const l = this.edicao.linhas[i];
    const b = this.baseMap().get(String(l.cc).replace(/\D/g, "") + "|" + String(l.plano).replace(/\D/g, ""));
    const td = document.querySelector(`#og-grade td[data-c="${i}-${mes}"]`);
    if (!td || !this.aberto.base) return;
    const antes = b ? Number(b.m[mes]) || 0 : 0;
    td.classList.toggle("og-dif", antes !== (Number(l.m[mes]) || 0));
    td.title = antes !== (Number(l.m[mes]) || 0) ? `Versão anterior: ${this.C().fmtReais(antes, true)}` : "";
  },

  async replicar(i, mes) {
    const e = this.edicao;
    if (!e || !e.linhas[i]) return;
    const trav = this.mesesTravados(this.aberto.cab);
    const l = e.linhas[i];
    const alvo = [];
    for (let m = mes + 1; m < 12; m++) if (trav.indexOf(m + 1) < 0) alvo.push(m);
    if (!alvo.length) return;
    if (alvo.some((m) => l.m[m]) && !(window.MlJanela ? await MlJanela.confirmar({ titulo: "Repetir nos meses seguintes", texto: "Existem valores já preenchidos nos meses seguintes. Deseja sobrescrever?", botao: "Sobrescrever" }) : window.confirm("Existem valores já preenchidos nos meses seguintes. Deseja sobrescrever?"))) return;
    alvo.forEach((m) => this.setValor(i, m, this.C().fmtReais(l.m[mes])));
  },

  /** Colar do Excel: valores separados por tabulação (colunas = meses) e quebra de linha (linhas visíveis de baixo). */
  colar(ev, i, mes) {
    const txt = (ev.clipboardData || window.clipboardData).getData("text");
    if (!/[\t\n]/.test(String(txt || "").trim())) return; // um valor só: deixa o navegador colar normal
    ev.preventDefault();
    const trav = this.mesesTravados(this.aberto.cab);
    const visiveis = [...document.querySelectorAll("#og-grade tr[data-linha]")].map((tr) => Number(tr.getAttribute("data-linha")));
    const ini = visiveis.indexOf(i);
    String(txt).replace(/\r/g, "").replace(/\n$/, "").split("\n").forEach((linha, r) => {
      const li = visiveis[ini + r];
      if (li == null) return;
      linha.split("\t").forEach((v, c) => {
        const m = mes + c;
        if (m < 12 && trav.indexOf(m + 1) < 0) this.setValor(li, m, v);
      });
    });
  },

  /** Enter desce para a mesma coluna da linha de baixo; Shift+Enter sobe. */
  tecla(ev, i, mes) {
    if (ev.key !== "Enter") return;
    ev.preventDefault();
    ev.target.dispatchEvent(new Event("change"));
    const visiveis = [...document.querySelectorAll("#og-grade tr[data-linha]")].map((tr) => Number(tr.getAttribute("data-linha")));
    const p = visiveis.indexOf(i) + (ev.shiftKey ? -1 : 1);
    if (p < 0 || p >= visiveis.length) return;
    const prox = document.querySelector(`#og-grade input[data-i="${visiveis[p]}"][data-m="${mes}"]`);
    if (prox && !prox.disabled) { prox.focus(); prox.select(); }
  },

  setBuscaGrade(v) {
    const e = this.edicao;
    if (!e) return;
    e.busca = v;
    const q = String(v || "").trim().toLowerCase();
    document.querySelectorAll("#og-grade tr[data-linha]").forEach((tr) => {
      const l = e.linhas[Number(tr.getAttribute("data-linha"))];
      const txt = `${l.cc} ${l.cc_nome} ${l.plano} ${l.plano_nome} ${l.obs || ""}`.toLowerCase();
      tr.style.display = !q || txt.indexOf(q) >= 0 ? (e.recolhidos[l.cc] ? "none" : "") : "none";
    });
  },

  alternarGrupo(cc) { const e = this.edicao; if (!e) return; e.recolhidos[cc] = !e.recolhidos[cc]; this.render(); },
  todosGrupos(fechar) { const e = this.edicao; if (!e) return; e.recolhidos = {}; if (fechar) e.linhas.forEach((l) => { e.recolhidos[l.cc] = true; }); this.render(); },

  /** Empreendimento das barras "Incluir linha" (despesas/receitas e vendas): seletor único padrão (MlSelectUnico).
   *  O código escolhido fica num input escondido com o id antigo (oo-novo-cc / oo-nv-cc), que é o que incluirLinha e
   *  incluirVenda leem. O bind roda logo depois que o html entra na tela (o render é de outras telas). */
  ccSelGradeHtml(selId, hidId, ccs, atual, aoEscolher) {
    const items = ccs.map((c) => ({ id: String(c.id), label: c.nome || "" }));
    const sel = String(atual || "");
    if (sel && !items.some((c) => c.id === sel)) items.push({ id: sel, label: "" });
    const html = MlSelectUnico.html({ id: selId, label: "Empreendimento", items, selectedId: sel, largura: "300px", placeholder: "código ou nome" })
      + `<input type="hidden" id="${hidId}" value="${this.esc(sel)}">`;
    Promise.resolve().then(() => {
      if (!document.getElementById(selId)) return;
      MlSelectUnico.bind(selId, { onSelect: (id) => {
        const h = document.getElementById(hidId);
        if (h) h.value = String(id || "");
        if (typeof aoEscolher === "function") aoEscolher(String(id || ""));
      } });
      if (window.lucide) window.lucide.createIcons();
    });
    return html;
  },

  prepararLinhaDoGrupo(cc) {
    const e = this.edicao;
    if (!e) return;
    e.novoCc = cc;
    this.render();
    const p = document.getElementById("oo-novo-plano");
    if (p) p.focus();
  },

  incluirLinha() {
    const e = this.edicao;
    if (!e) return;
    const dig = (id) => String(((document.getElementById(id) || {}).value || "")).split(" - ")[0].replace(/\D/g, "");
    const cc = dig("oo-novo-cc"), plano = dig("oo-novo-plano");
    e.novoCc = cc;
    if (!cc || !plano) { e.erros = ["Escolha o empreendimento e o plano (digite o código ou parte do nome e escolha na lista)."]; return this.render(); }
    if (e.linhas.some((l) => String(l.cc) === cc && String(l.plano) === plano)) { e.erros = [`Esta combinação empreendimento ${cc} + plano ${plano} já está no orçamento.`]; return this.render(); }
    const cad = this.cadDep || {};
    const nova = { cc, cc_nome: (cad.nomesCc || {})[cc] || (e.linhas.find((l) => l.cc === cc) || {}).cc_nome || "", plano, plano_nome: (cad.nomesPlano || {})[plano] || "", m: new Array(12).fill(0), total: 0, obs: "" };
    // entra logo depois das linhas do mesmo empreendimento
    let pos = -1;
    e.linhas.forEach((l, k) => { if (l.cc === cc) pos = k; });
    if (pos < 0) e.linhas.push(nova); else e.linhas.splice(pos + 1, 0, nova);
    e.recolhidos[cc] = false;
    e.erros = [];
    this.render();
    const p = document.getElementById("oo-novo-plano");
    if (p) p.focus();
  },

  async removerLinha(i) {
    const e = this.edicao;
    if (!e || !e.linhas[i]) return;
    const l = e.linhas[i];
    if (l.total && !(window.MlJanela ? await MlJanela.confirmar({ titulo: "Remover linha", texto: `Remover a linha ${l.plano} ${l.plano_nome} (total ${this.C().fmtReais(l.total, true)})? Só vale depois de Salvar.`, botao: "Remover", perigo: true }) : window.confirm(`Remover a linha ${l.plano} ${l.plano_nome} (total ${this.C().fmtReais(l.total, true)})? Só vale depois de Salvar.`))) return;
    e.linhas.splice(i, 1);
    this.render();
  },

  async removerEmpreendimento(cc) {
    const e = this.edicao;
    if (!e) return;
    const n = e.linhas.filter((l) => l.cc === cc).length;
    if (!(window.MlJanela ? await MlJanela.confirmar({ titulo: "Excluir empreendimento", texto: `Excluir o empreendimento ${cc} deste documento (${n} linha(s))? Só vale depois de Salvar.`, botao: "Excluir", perigo: true }) : window.confirm(`Excluir o empreendimento ${cc} deste documento (${n} linha(s))? Só vale depois de Salvar.`))) return;
    e.linhas = e.linhas.filter((l) => l.cc !== cc);
    this.render();
  },

  /* ---------- Excel (Órion: Importação / Exportação Excel — baixar modelo, exportar, importar tudo ou nada) ---------- */
  excelAlternar() { const e = this.edicao; if (!e) return; e.excel = e.excel ? null : { erros: [], linhas: null, arquivo: "" }; this.render(); },
  excelNome(sufixo) { const a = this.aberto.cab; return `${sufixo}_${String(a.tipo || "").toLowerCase()}_${a.ano}${a.versao ? "_v" + a.versao : ""}.xlsx`; },
  excelBaixar(matriz, nome) {
    if (typeof XLSX === "undefined") { this.edicao.erros = ["O gerador de Excel não carregou. Recarregue a página."]; return this.render(); }
    const ws = XLSX.utils.aoa_to_sheet(matriz);
    ws["!cols"] = [{ wch: 40 }, { wch: 36 }].concat(new Array(12).fill({ wch: 12 })).concat([{ wch: 30 }]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Orcamento");
    XLSX.writeFile(wb, nome);
  },
  excelModelo() { this.excelBaixar(this.C().planilhaMensal([]), this.excelNome("modelo")); },
  excelExportar() { this.excelBaixar(this.C().planilhaMensal(this.edicao.linhas), this.excelNome("orcamento")); },
  /** Cadastro para validar a planilha: todos os empreendimentos e planos conhecidos; a autorização do departamento é a regra V04. */
  excelCadastro() {
    const cad = this.cadDep || {};
    const ccs = new Map(), planos = new Map();
    Object.entries(cad.nomesCc || {}).forEach(([k, n]) => ccs.set(String(k), { id: String(k), nome: n }));
    ((window.AppState && (AppState.cachedCostCenters || AppState.costCenters)) || []).forEach((c) => { const k = String(c.id); if (!ccs.has(k)) ccs.set(k, { id: k, nome: c.name || c.nome || "" }); });
    Object.entries(cad.nomesPlano || {}).forEach(([k, n]) => planos.set(String(k), { id: String(k), nome: n }));
    (this.edicao.linhas || []).concat(this.aberto.itens || []).forEach((l) => { if (!ccs.has(String(l.cc))) ccs.set(String(l.cc), { id: String(l.cc), nome: l.cc_nome || "" }); if (!planos.has(String(l.plano))) planos.set(String(l.plano), { id: String(l.plano), nome: l.plano_nome || "" }); });
    const cab = this.aberto.cab, C = this.C();
    const d = cab && cab.departamento ? (cad.departamentos || []).find((x) => String(x.id) === String(cab.departamento.id)) : null;
    const permitido = d && (d.planos || []).length ? (cc, pl) => C.lancamentoPermitido(cad, d.id, cc, pl) : null;
    return { ccs: [...ccs.values()], planos: [...planos.values()], permitido };
  },
  async excelImportar(input) {
    const e = this.edicao, f = input.files && input.files[0];
    input.value = "";
    if (!e || !f) return;
    if (typeof XLSX === "undefined") { e.excel.erros = [{ linha: "", campo: "", codigo: "", mensagem: "O leitor de Excel não carregou. Recarregue a página." }]; return this.render(); }
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
      const m = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
      const r = this.C().validarPlanilhaMensal(m, this.excelCadastro());
      e.excel = { erros: r.erros, linhas: r.erros.length ? null : r.linhas, arquivo: f.name };
    } catch (err) { e.excel = { erros: [{ linha: "", campo: "", codigo: "", mensagem: "Não consegui ler o arquivo: " + (err.message || err) }], linhas: null, arquivo: f.name }; }
    this.render();
  },
  /** O que a planilha muda na grade (proposta de orçamento, item 19): novas, alteradas (meses abertos ou observação) e que saem. */
  excelDiferencas(planilha) {
    const e = this.edicao, trav = this.mesesTravados(this.aberto.cab);
    const k = (l) => String(l.cc) + "|" + String(l.plano);
    const atual = new Map(e.linhas.map((l) => [k(l), l])), nova = new Map(planilha.map((l) => [k(l), l]));
    const novas = [], alteradas = [], saem = [];
    nova.forEach((l, key) => {
      const x = atual.get(key);
      if (!x) return novas.push(l);
      const muda = l.m.some((v, i) => trav.indexOf(i + 1) < 0 && (Number(v) || 0) !== (Number(x.m[i]) || 0)) || String(l.obs || "") !== String(x.obs || "");
      if (muda) alteradas.push({ l, x });
    });
    atual.forEach((x, key) => { if (!nova.has(key)) saem.push(x); });
    return { novas, alteradas, saem, travComValor: saem.filter((x) => x.m.some((v, i) => v && trav.indexOf(i + 1) >= 0)) };
  },
  async excelAplicar() {
    const e = this.edicao;
    if (!e || !e.excel || !e.excel.linhas) return;
    const dif = this.excelDiferencas(e.excel.linhas);
    if (dif.saem.length) {
      const C = this.C(), tot = dif.saem.reduce((t, x) => t + C.somaMeses(x.m), 0);
      const texto = `${dif.saem.length} linha(s) da grade não estão na planilha e vão sair (${C.fmtReais(tot, true)} no ano):\n${dif.saem.slice(0, 8).map((x) => `${x.cc} · ${x.plano} ${x.plano_nome || ""}: ${C.fmtReais(C.somaMeses(x.m), true)}`).join("\n")}${dif.saem.length > 8 ? `\n… e mais ${dif.saem.length - 8}` : ""}\n\nAté você clicar em Salvar, dá para voltar com "Desfazer a planilha".`;
      const ok = window.MlJanela ? await window.MlJanela.confirmar({ titulo: "Aplicar a planilha", texto, botao: "Aplicar", perigo: true }) : window.confirm(texto);
      if (!ok) return;
    }
    e.antesExcel = JSON.parse(JSON.stringify(e.linhas));
    const trav = this.mesesTravados(this.aberto.cab);
    const atual = new Map(e.linhas.map((l) => [String(l.cc) + "|" + String(l.plano), l]));
    // meses travados (fechados) continuam com o valor de hoje, como na digitação
    const novas = e.excel.linhas.map((l) => { const x = atual.get(l.cc + "|" + l.plano); const m = l.m.map((v, i) => (trav.indexOf(i + 1) >= 0 ? (x ? x.m[i] : 0) : v)); return Object.assign({}, x || {}, l, { m, total: this.C().somaMeses(m) }); });
    e.linhas = novas.sort((x, y) => String(x.cc).localeCompare(String(y.cc), "pt-BR", { numeric: true }) || String(x.plano).localeCompare(String(y.plano), "pt-BR", { numeric: true }));
    const n = novas.length;
    e.excel = null;
    e.aviso = `Planilha aplicada na grade: ${n} linha(s) (${dif.novas.length} nova(s), ${dif.alteradas.length} alterada(s), ${dif.saem.length} saíram). Confira e clique em Salvar para gravar (nada foi gravado ainda).`;
    this.render();
  },
  /** Volta a grade como estava antes de aplicar a planilha (só até salvar). */
  excelDesfazer() {
    const e = this.edicao;
    if (!e || !e.antesExcel) return;
    e.linhas = e.antesExcel; e.antesExcel = null;
    e.aviso = "A grade voltou a como estava antes da planilha. Nada foi gravado.";
    this.render();
  },
  htmlExcel() {
    const e = this.edicao, x = e.excel;
    if (!x) return "";
    const C = this.C();
    const tot = x.linhas ? C.somarLinhas(x.linhas).total : 0;
    return `<div style="border:1px solid #cbd5e1;border-radius:10px;padding:12px 14px;margin-bottom:10px;background:#f8fafc">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px"><b style="color:#105436">Importação / exportação Excel</b><button type="button" class="btn btn-secondary" style="height:30px" onclick="OrionOrcamentosApp.excelAlternar()">Fechar</button></div>
      <div style="font-size:0.75rem;color:#475569;margin-bottom:8px">1. Baixe o modelo (ou exporte a versão atual) · 2. Preencha: produto e plano por código ou nome, valores de jan a dez em reais, observação · 3. Envie o arquivo: o sistema valida sem gravar · 4. Sem erros, aplique na grade e clique em Salvar. Tudo ou nada: com qualquer erro, nenhuma linha entra.</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <button type="button" class="btn btn-secondary" style="height:36px" onclick="OrionOrcamentosApp.excelModelo()">Baixar modelo</button>
        <button type="button" class="btn btn-secondary" style="height:36px" onclick="OrionOrcamentosApp.excelExportar()">Exportar versão atual</button>
        <label class="btn btn-primary" style="height:36px;display:inline-flex;align-items:center;cursor:pointer;margin:0">Enviar planilha (.xlsx)<input type="file" accept=".xlsx,.xls" style="display:none" onchange="OrionOrcamentosApp.excelImportar(this)"></label>
        ${x.arquivo ? `<span style="font-size:0.75rem;color:#334155">${this.esc(x.arquivo)}</span>` : ""}</div>
      ${x.erros.length ? `<div style="margin-top:8px;color:#991b1b;font-size:0.78rem"><b>${x.erros.length} erro(s) — nada será importado.</b> Corrija a planilha e envie de novo.</div>
        <div class="cc-scroll" style="max-height:240px;margin-top:6px"><table class="cc-table"><colgroup><col style="width:60px"><col style="width:160px"><col style="width:60px"><col></colgroup><thead><tr><th>Linha</th><th>Campo</th><th>Código</th><th>Mensagem</th></tr></thead>
        <tbody>${x.erros.map((r) => `<tr><td>${this.esc(r.linha)}</td><td>${this.esc(r.campo)}</td><td>${this.esc(r.codigo)}</td><td style="white-space:normal">${this.esc(r.mensagem)}</td></tr>`).join("")}</tbody></table></div>` : ""}
      ${x.linhas ? this.htmlExcelPrevia(x.linhas, tot) : ""}</div>`;
  },
  htmlExcelPrevia(linhas, tot) {
    const C = this.C(), d = this.excelDiferencas(linhas), f = (v) => C.fmtReais(v, true);
    const nome = (l) => `${this.esc(l.cc)} · ${this.esc(l.plano)} ${this.esc(l.plano_nome || "")}`;
    const bloco = (tit, cor, itens, txt) => (itens.length ? `<details style="margin-top:4px"><summary style="cursor:pointer;color:${cor};font-weight:700">${itens.length} ${tit}</summary><div style="font-size:0.74rem;color:#334155;max-height:160px;overflow:auto;padding:4px 0 4px 14px">${itens.slice(0, 60).map(txt).join("<br>")}${itens.length > 60 ? `<br>… e mais ${itens.length - 60}` : ""}</div></details>` : `<div style="color:#64748b">0 ${tit}</div>`);
    return `<div style="margin-top:8px;font-size:0.8rem;color:#105436"><b>Planilha válida:</b> ${linhas.length} linha(s), total ${f(tot)}. Antes de aplicar, o que muda na grade:
      ${bloco("linha(s) nova(s)", "#166534", d.novas, (l) => `${nome(l)}: ${f(C.somaMeses(l.m))}`)}
      ${bloco("linha(s) alterada(s)", "#1d4ed8", d.alteradas, (y) => `${nome(y.l)}: ${f(C.somaMeses(y.x.m))} → ${f(C.somaMeses(y.l.m))}`)}
      ${bloco("linha(s) que vão sair (não estão na planilha)", "#b91c1c", d.saem, (l) => `${nome(l)}: ${f(C.somaMeses(l.m))}`)}
      ${d.travComValor.length ? `<div style="color:#92400e;margin-top:4px">${d.travComValor.length} das linhas que saem têm valor em mês fechado.</div>` : ""}
      <button type="button" class="btn btn-primary" style="height:34px;margin-top:8px" onclick="OrionOrcamentosApp.excelAplicar()">Aplicar na grade</button></div>`;
  },

  /* ---------- meses visíveis (Órion: seletor de meses da grade) ---------- */
  alternarMesGrade(m) { const e = this.edicao; if (!e) return; e.ocultos = e.ocultos || {}; if (m === "todos") e.ocultos = {}; else e.ocultos[m] = !e.ocultos[m]; this.render(); },

  htmlEdicao() {
    if (this.edicao && this.edicao.modo === "vendas") return this.htmlEdicaoVendas();
    this.estilosGrade();
    const C = this.C();
    const a = this.aberto;
    const e = this.edicao;
    const trav = this.mesesTravados(a.cab);
    const base = a.base ? this.baseMap() : null;
    const q = String(e.busca || "").trim().toLowerCase();
    const grupos = new Map();
    e.linhas.forEach((l, i) => { if (!grupos.has(l.cc)) grupos.set(l.cc, []); grupos.get(l.cc).push(i); });
    let corpo = "";
    grupos.forEach((idx, cc) => {
      if (this.passaFiltro && !idx.some((i) => this.passaFiltro(e.linhas[i]))) return; // painel Filtros das telas do Órion
      const g = C.somarLinhas(idx.map((i) => e.linhas[i]));
      const rec = !!e.recolhidos[cc];
      const nome = e.linhas[idx[0]].cc_nome || ((this.cadDep || {}).nomesCc || {})[cc] || "";
      corpo += `<tr class="og-grupo"><td style="cursor:pointer" onclick="OrionOrcamentosApp.alternarGrupo('${this.esc(cc)}')">${rec ? "▸" : "▾"} ${this.esc(cc)} ${this.esc(nome)} <span style="font-weight:400">(${idx.length})</span>
          <span class="og-acoes" onclick="event.stopPropagation()"><button type="button" class="btn btn-secondary" title="Incluir linha neste empreendimento" onclick="OrionOrcamentosApp.prepararLinhaDoGrupo('${this.esc(cc)}')">+ linha</button><button type="button" class="btn btn-secondary" style="color:#b91c1c" title="Excluir o empreendimento" onclick="OrionOrcamentosApp.removerEmpreendimento('${this.esc(cc)}')">excluir</button></span></td>
        ${g.m.map((v, m) => `<td class="is-right" id="og-g-${this.esc(cc)}-${m}">${C.fmtReais(v, true)}</td>`).join("")}<td class="is-right" id="og-gt-${this.esc(cc)}">${C.fmtReais(g.total, true)}</td><td></td><td></td></tr>`;
      idx.forEach((i) => {
        const l = e.linhas[i];
        const b = base ? base.get(String(l.cc).replace(/\D/g, "") + "|" + String(l.plano).replace(/\D/g, "")) : null;
        const txt = `${l.cc} ${l.cc_nome} ${l.plano} ${l.plano_nome} ${l.obs || ""}`.toLowerCase();
        const oculto = rec || (q && txt.indexOf(q) < 0) || (this.passaFiltro && !this.passaFiltro(l));
        corpo += `<tr data-linha="${i}" style="${oculto ? "display:none" : ""}">
          <td style="padding-left:18px;white-space:normal">${this.esc(l.plano)} ${this.esc(l.plano_nome)}${base && !b ? ' <span style="font-size:0.65rem;color:#a16207">(nova)</span>' : ""}</td>
          ${l.m.map((v, mi) => {
            const t = trav.indexOf(mi + 1) >= 0;
            const dif = base && (b ? Number(b.m[mi]) || 0 : 0) !== (Number(v) || 0);
            return `<td class="og-cel${dif ? " og-dif" : ""}" data-c="${i}-${mi}" ${dif ? `title="Versão anterior: ${C.fmtReais(b ? b.m[mi] : 0, true)}"` : ""}><input class="oo-num" data-i="${i}" data-m="${mi}" ${t ? 'disabled title="mês travado"' : ""} value="${v ? C.fmtReais(v) : ""}" onchange="OrionOrcamentosApp.setValor(${i}, ${mi}, this.value)" onkeydown="OrionOrcamentosApp.tecla(event, ${i}, ${mi})" onpaste="OrionOrcamentosApp.colar(event, ${i}, ${mi})" onfocus="this.select()">${!t && mi < 11 ? `<button type="button" class="og-rep" tabindex="-1" title="Replicar para a direita" onclick="OrionOrcamentosApp.replicar(${i}, ${mi})">→</button>` : ""}</td>`;
          }).join("")}
          <td class="is-right"><b id="og-t-${i}">${C.fmtReais(l.total, true)}</b></td>
          <td><input class="og-obs" placeholder="Nota..." value="${this.esc(l.obs || "")}" onchange="OrionOrcamentosApp.setObs(${i}, this.value)"></td>
          <td class="is-center"><button type="button" style="border:none;background:none;color:#b91c1c;cursor:pointer" title="Remover linha" onclick="OrionOrcamentosApp.removerLinha(${i})"><span class="ico-lixeira" aria-hidden="true"></span></button></td></tr>`;
      });
    });
    const tot = C.somarLinhas(e.linhas);
    const ccs = this.ccsParaEscolher(), planos = this.planosParaEscolher();
    const ccSel = ccs.find((c) => c.id === String(e.novoCc));
    const oc = e.ocultos || {};
    return `
      ${e.erros.length ? `<div style="padding:10px 14px;border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:8px;margin-bottom:8px">${e.erros.map((x) => this.esc(x)).join("<br>")}</div>` : ""}
      <datalist id="og-lista-cc">${ccs.map((c) => `<option value="${this.esc(c.id + " - " + c.nome)}">`).join("")}</datalist>
      <datalist id="og-lista-plano">${planos.map((p) => `<option value="${this.esc(p.id + " - " + p.nome)}">`).join("")}</datalist>
      <div class="og-barra" style="display:flex;gap:8px;align-items:flex-end;margin-bottom:8px;flex-wrap:wrap">
        <div><label class="ml-emp-filter-label">Buscar nas linhas</label><input class="idx-select" style="width:200px" placeholder="empreendimento, plano, nota" value="${this.esc(e.busca || "")}" oninput="OrionOrcamentosApp.setBuscaGrade(this.value)"></div>
        ${window.MlSelectUnico ? `<div>${this.ccSelGradeHtml("og-sel-novo-cc", "oo-novo-cc", ccs, e.novoCc, (id) => { if (this.edicao) this.edicao.novoCc = id; })}</div>` : `<div><label class="ml-emp-filter-label">Empreendimento</label><input id="oo-novo-cc" list="og-lista-cc" class="idx-select" style="width:260px" placeholder="código ou nome" value="${ccSel ? this.esc(ccSel.id + " - " + ccSel.nome) : this.esc(e.novoCc || "")}"></div>`}
        <div><label class="ml-emp-filter-label">Plano financeiro</label><input id="oo-novo-plano" list="og-lista-plano" class="idx-select" style="width:280px" placeholder="Pesquise ou selecione..." onkeydown="if(event.key==='Enter'){event.preventDefault();OrionOrcamentosApp.incluirLinha();}"></div>
        <button type="button" class="btn btn-secondary" onclick="OrionOrcamentosApp.incluirLinha()">Incluir linha</button>
        <button type="button" class="btn btn-secondary" onclick="OrionOrcamentosApp.todosGrupos(false)">Abrir todos</button>
        <button type="button" class="btn btn-secondary" onclick="OrionOrcamentosApp.todosGrupos(true)">Recolher todos</button>
        <button type="button" class="btn ${e.excel ? "btn-primary" : "btn-secondary"}" onclick="OrionOrcamentosApp.excelAlternar()">Excel</button>
        <div style="margin-left:auto;display:flex;gap:8px">
          <button type="button" class="btn btn-secondary" onclick="OrionOrcamentosApp.cancelarEdicao()">Cancelar</button>
          <button type="button" class="btn btn-primary" ${e.salvando ? "disabled" : ""} onclick="OrionOrcamentosApp.salvarEdicao()">${e.salvando ? "Salvando..." : "Salvar"}</button>
        </div>
      </div>
      ${this.htmlExcel()}
      ${e.aviso ? `<div style="padding:8px 12px;border:1px solid #bbf7d0;background:#f0fdf4;color:#105436;border-radius:8px;margin-bottom:8px;font-size:0.8rem">${this.esc(e.aviso)}${e.antesExcel ? ` <button type="button" class="btn btn-outline" style="height:30px;margin-left:8px" onclick="OrionOrcamentosApp.excelDesfazer()">Desfazer a planilha</button>` : ""}</div>` : ""}
      <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;margin-bottom:6px;font-size:0.72rem;color:#64748b">Meses na tela:
        ${C.MESES.map((m, i) => `<button type="button" class="btn ${oc[i] ? "btn-secondary" : "btn-primary"}" style="height:26px;padding:0 8px;font-size:0.68rem" onclick="OrionOrcamentosApp.alternarMesGrade(${i})">${m}</button>`).join("")}
        <button type="button" class="btn btn-secondary" style="height:26px;padding:0 8px;font-size:0.68rem" onclick="OrionOrcamentosApp.alternarMesGrade('todos')">Todos</button></div>
      <style>${C.MESES.map((m, i) => (oc[i] ? `#og-grade col.og-cm${i}{visibility:collapse}` : "")).join("")}</style>
      <div style="font-size:0.72rem;color:#64748b;margin-bottom:6px">Dicas: Enter desce para a linha de baixo; colar do Excel preenche vários meses e linhas; passe o mouse num mês e clique em → para repetir o valor nos meses seguintes.${a.base ? " Em amarelo: diferente da versão anterior." : ""}${trav.length ? ` Meses travados (fechados${this.tipo === "forecasts" && a.cab.mes_corte ? " ou antes do corte" : ""}): ${trav.map((m) => C.MESES[m - 1]).join(", ")}.` : ""}</div>
      <div class="cc-scroll" style="max-height:70vh"><table class="cc-table" id="og-grade" style="min-width:1600px">
        <colgroup><col style="width:280px">${C.MESES.map((m, i) => `<col class="og-cm${i}" style="width:88px">`).join("")}<col style="width:110px"><col style="width:150px"><col style="width:34px"></colgroup>
        <thead><tr><th>Empreendimento / plano</th>${C.MESES.map((m) => `<th class="is-right">${m}</th>`).join("")}<th class="is-right">Total</th><th>Nota</th><th></th></tr></thead>
        <tbody>${corpo || `<tr><td colspan="16" style="text-align:center;padding:30px">Sem linhas. Escolha o empreendimento e o plano acima e clique em Incluir linha.</td></tr>`}
        <tr class="oo-total" style="position:sticky;bottom:0"><td>Total</td>${tot.m.map((v, m) => `<td class="is-right" id="og-f-${m}">${C.fmtReais(v, true)}</td>`).join("")}<td class="is-right" id="og-ft">${C.fmtReais(tot.total, true)}</td><td></td><td></td></tr></tbody>
      </table></div>`;
  }
});

/* Órion (transição) › edição do orçamento/forecast de VENDAS, no jeito do Órion (orcamento/vendas/page.tsx):
 * abas Orçamento de vendas / Orçamento de distratos / Vendas líquidas; repetir valor nos meses seguintes (→);
 * IPCA em cascata no ticket médio (% a.a. ou % a.m.); escolher os meses na tela; busca; Excel (modelo, exportar, importar tudo ou nada).
 * A gravação continua em salvarEdicao() (mesmas validações e conferência de versão). */
Object.assign(window.OrionOrcamentosApp, {
  setAbaVendas(v) { if (this.edicao) { this.edicao.abaVendas = v; this.render(); } },
  /**
   * Ponte até o ano do orçamento: no orçamento de um ano futuro, o estoque de partida é o disponível hoje no Sienge mais os
   * distratos e menos as vendas que o forecast de vendas mais recente do ano anterior ("N+M" com o maior N, fora Substituído e
   * Rascunho) ainda prevê do mês atual até dezembro. Guarda { ano, versao, desde, porCc: { cc: { v, d } } } ou null.
   */
  async carregarPonteVendas() {
    const cab = this.aberto && this.aberto.cab;
    const hoje = new Date(), ay = hoje.getFullYear(), am = hoje.getMonth() + 1;
    if (!cab || Number(cab.ano) !== ay + 1) { this.ponteVendas = null; return; }
    if (this.ponteVendas && this.ponteVendas.ano === ay && this.ponteVendas.lidoEm > Date.now() - 10 * 60000) return;
    const fx = window.OrionBanco;
    try {
      const snap = await fx.getDocs(fx.collection(fx.db, "orion_forecasts"));
      const docs = [];
      snap.forEach((d) => { const c = d.data() || {}; if (c.tipo === "VENDAS" && Number(c.ano) === ay && ["Substituído", "Rascunho", "Reprovado"].indexOf(c.status) < 0) docs.push(Object.assign({ _id: d.id }, c)); });
      const nDe = (c) => { const m = /(\d+)\s*\+\s*(\d+)/.exec(String(c.descricao || "")); return m ? Number(m[1]) : -1; };
      const maior = docs.reduce((s2, c) => Math.max(s2, nDe(c)), -1);
      const usados = docs.filter((c) => nDe(c) === maior && maior >= 0);
      const porCc = {};
      for (const c of usados) {
        for (let b = 0; b < (Number(c.blocos) || 1); b++) {
          const s2 = await fx.getDoc(fx.doc(fx.db, "orion_forecast_itens", `${c._id}_${b}`));
          ((s2 && s2.exists() ? s2.data() : {}).vendas || []).forEach((x) => {
            if (Number(x.ano || c.ano) !== ay || Number(x.mes) < am) return;
            const n = Number(x.vendas) || 0, o = (porCc[String(x.cc)] = porCc[String(x.cc)] || { v: 0, d: 0 });
            if (n < 0) o.d += -n; else o.v += n;
          });
        }
      }
      this.ponteVendas = usados.length ? { ano: ay, versao: usados[0].descricao, docs: usados.map((c) => c._id), desde: am, porCc, lidoEm: Date.now() } : { ano: ay, versao: "", docs: [], desde: am, porCc: {}, lidoEm: Date.now() };
    } catch (err) { this.ponteVendas = null; }
  },
  /** Unidades disponíveis hoje no Sienge (situação comercial D) de cada empreendimento da grade: estoque inicial do Kardex. */
  async carregarEstoqueVendas() {
    const e = this.edicao; if (!e || typeof window.siengeFetchWithRetry !== "function") return;
    await this.carregarPonteVendas();
    this.estoqueVendas = this.estoqueVendas || {};
    const falta = [...new Set(e.grade.map((l) => String(l.cc)))].filter((cc) => this.estoqueVendas[cc] === undefined);
    if (!falta.length) return;
    falta.forEach((cc) => { this.estoqueVendas[cc] = null; });
    const fila = falta.slice();
    await Promise.all([0, 1, 2, 3].map(async () => {
      while (fila.length) {
        const cc = fila.shift();
        try {
          let n = 0, tot = 0;
          const porSt = {}, outras = [];
          for (let off = 0; off < 40000; off += 200) {
            const r = await window.siengeFetchWithRetry("/units?enterpriseId=" + encodeURIComponent(cc) + "&additionalData=NONE&limit=200&offset=" + off);
            const l = (r && r.results) || [];
            tot += l.length;
            l.forEach((u) => {
              const st = String(u.commercialStock || "").trim().toUpperCase() || "?";
              porSt[st] = (porSt[st] || 0) + 1;
              if (st === "D") n++;
              else if (["V", "O"].indexOf(st) < 0) outras.push({ nome: String(u.name || u.id || ""), st });
            });
            if (l.length < 200) break;
          }
          (this.situacaoVendas = this.situacaoVendas || {})[cc] = { porSt, outras: outras.sort((a, b) => a.st.localeCompare(b.st) || a.nome.localeCompare(b.nome, "pt-BR", { numeric: true })) };
          this.estoqueVendas[cc] = n;
          (this.unidadesVendas = this.unidadesVendas || {})[cc] = tot;
        } catch (err) {
          // 400/404: o empreendimento ainda não existe no Sienge (lançamento futuro) — sem unidades, não é conferido
          const stt = Number(err && err.status);
          if (stt === 400 || stt === 404) { this.estoqueVendas[cc] = 0; (this.unidadesVendas = this.unidadesVendas || {})[cc] = 0; }
          else this.estoqueVendas[cc] = "erro";
        }
      }
    }));
    if (this.edicao && ["kardex", "vendas", undefined].indexOf(this.edicao.abaVendas) >= 0) this.render();
  },
  /**
   * Preenche o orçamento de distratos (unidades) a partir da planilha "Previsão distratos" da Controladoria: na aba da tabela
   * dinâmica, a linha de cabeçalho com os meses do ano do orçamento (datas) e as linhas "código - empreendimento" com as
   * unidades previstas. Cada empreendimento fica com uma linha de distrato "sem plano" (unidades negativas, como no Órion),
   * valorizada pelo ticket médio das vendas orçadas do mesmo empreendimento no mês (sem venda no mês: a média do ano).
   * Meses travados não mudam. Nada é gravado até clicar em Salvar.
   */
  async importarDistratos(input) {
    const e = this.edicao, f = input && input.files && input.files[0];
    if (input) input.value = "";
    if (!e || !f || !e.grade) return;
    const C = this.C(), ano = Number(this.aberto && this.aberto.cab && this.aberto.cab.ano);
    const trav = this.mesesTravados(this.aberto.cab);
    try {
      if (typeof XLSX === "undefined") throw new Error("O leitor de Excel não carregou. Recarregue a página.");
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array", cellDates: true });
      const mesDe = (v) => {
        if (v instanceof Date && !isNaN(v)) { const d = new Date(v.getTime() + 12 * 3600 * 1000); return d.getFullYear() === ano ? d.getMonth() : -1; }
        if (typeof v === "number" && v > 20000 && v < 80000) { const d = new Date(Math.round((v - 25569) * 86400 * 1000) + 12 * 3600 * 1000); return d.getUTCFullYear() === ano ? d.getUTCMonth() : -1; }
        return -1;
      };
      let achou = null;
      wb.SheetNames.forEach((nome) => {
        if (achou) return;
        const m = XLSX.utils.sheet_to_json(wb.Sheets[nome], { header: 1, raw: true, defval: null });
        for (let r = 0; r < m.length && !achou; r++) {
          const cols = {};
          (m[r] || []).forEach((v, c) => { const mm = mesDe(v); if (mm >= 0 && cols[mm] == null) cols[mm] = c; });
          if (Object.keys(cols).length >= 6) achou = { m, r, cols, aba: nome };
        }
      });
      if (!achou) throw new Error(`Não achei na planilha a linha com os meses de ${ano} (datas) da previsão de distratos.`);
      const prev = new Map();
      for (let r = achou.r + 1; r < achou.m.length; r++) {
        const row = achou.m[r] || [];
        let cc = "", nome = "";
        for (let c = 0; c < 4 && !cc; c++) { const x = /^\s*(\d{4,6})\s*-\s*(.+?)\s*$/.exec(String(row[c] == null ? "" : row[c])); if (x) { cc = x[1]; nome = x[2]; } }
        if (!cc) continue;
        const un = new Array(12).fill(0);
        Object.entries(achou.cols).forEach(([mm, c]) => { const v = Number(row[c]); if (v > 0) un[Number(mm)] = Math.round(v); });
        if (un.some(Boolean)) prev.set(cc, { nome, un });
      }
      if (!prev.size) throw new Error(`A planilha não tem distratos previstos para ${ano}.`);
      const semTicket = [], doSienge = [];
      let totUn = 0, totVgv = 0;
      for (const [cc, p] of prev) {
        const vendas = e.grade.filter((l) => String(l.cc) === cc && !l.distrato);
        const tkMes = (m) => { let u = 0, v = 0; vendas.forEach((l) => { const n = Math.abs(Number(l.meses[m].vendas) || 0); u += n; v += n * (Number(l.meses[m].ticket) || 0); }); return u ? v / u : 0; };
        let ua = 0, va = 0; for (let m = 0; m < 12; m++) vendas.forEach((l) => { const n = Math.abs(Number(l.meses[m].vendas) || 0); ua += n; va += n * (Number(l.meses[m].ticket) || 0); });
        let tkAno = ua ? va / ua : 0;
        if (!tkAno) {
          // sem venda orçada: ticket médio das vendas dos últimos 6 meses em que houve venda no Sienge
          e.aviso = `Buscando no Sienge o ticket médio das últimas vendas de ${cc} ${p.nome}…`; this.render();
          const tk = await this.ticketUltimasVendas(cc);
          if (tk) { tkAno = tk.ticket; doSienge.push(`${cc} ${p.nome}: ${C.fmtReais(Math.round(tk.ticket), true)} (${tk.contratos} venda(s) de ${tk.de} a ${tk.ate})`); }
        }
        let l = e.grade.find((x) => String(x.cc) === cc && x.distrato && !x.plano_venda);
        if (!l) {
          const cad = this.cadDep || {};
          l = { cc, cc_nome: (cad.nomesCc || {})[cc] || (vendas[0] && vendas[0].cc_nome) || p.nome, plano_venda: "", distrato: true, obs: "Distrato", origem: "previsao_distratos", meses: Array.from({ length: 12 }, () => ({ vendas: 0, ticket: 0 })) };
          e.grade.push(l);
        }
        if (!tkAno) semTicket.push(`${cc} ${p.nome}`);
        for (let m = 0; m < 12; m++) {
          if (trav.indexOf(m + 1) >= 0) continue;
          const n = p.un[m], t = Math.round(tkMes(m) || tkAno);
          l.meses[m] = { vendas: n ? -n : 0, ticket: n ? t : 0 };
          totUn += n; totVgv += (n * t) / 100;
        }
      }
      e.abaVendas = "distratos";
      e.erros = [];
      e.aviso = `Distratos de ${ano} preenchidos pela planilha "${f.name}" (aba ${achou.aba}): ${prev.size} empreendimento(s), ${totUn} unidade(s), VGV distratado ${C.fmtReais(Math.round(totVgv * 100), true)}.`
        + (doSienge.length ? ` Sem venda orçada no ano: ticket médio das vendas dos últimos 6 meses com venda no Sienge — ${doSienge.join("; ")}.` : "")
        + (semTicket.length ? ` Sem venda orçada e sem venda no Sienge para tirar o ticket médio (VGV zero): ${semTicket.join("; ")} — informe o ticket na linha.` : "")
        + " Confira e clique em Salvar para gravar (nada foi gravado ainda).";
      this.render();
    } catch (err) { e.erros = ["Não consegui ler a previsão de distratos: " + (err.message || err)]; this.render(); }
  },
  /**
   * Ticket médio (centavos) das vendas do empreendimento nos últimos 6 meses em que houve venda no Sienge: contratos emitidos,
   * cancelados e distratados (todos foram venda), valor de venda ÷ unidades do contrato. { ticket, contratos, de, ate } ou null.
   */
  async ticketUltimasVendas(cc) {
    this._ticketSienge = this._ticketSienge || {};
    if (this._ticketSienge[cc] !== undefined) return this._ticketSienge[cc];
    const porMes = {};
    try {
      for (const sit of [2, 3, 4]) {
        for (let off = 0; off < 20000; off += 200) {
          const r = await window.siengeFetchWithRetry(`/sales-contracts?enterpriseId=${encodeURIComponent(cc)}&situation=${sit}&limit=200&offset=${off}`);
          const l = (r && r.results) || [];
          l.forEach((c) => {
            const mes = String(c.contractDate || c.issueDate || "").slice(0, 7);
            const valor = Math.abs(Number(c.totalSellingValue != null ? c.totalSellingValue : c.value) || 0);
            if (!/^\d{4}-\d{2}$/.test(mes) || !(valor > 0)) return;
            const un = Math.max(1, ((c.salesContractUnits || c.units || []).length) || 1);
            const x = (porMes[mes] = porMes[mes] || { valor: 0, un: 0, n: 0 });
            x.valor += valor; x.un += un; x.n += 1;
          });
          if (l.length < 200) break;
        }
      }
    } catch (err) { return (this._ticketSienge[cc] = null); }
    const meses = Object.keys(porMes).sort().slice(-6);
    if (!meses.length) return (this._ticketSienge[cc] = null);
    const v = meses.reduce((s, m) => s + porMes[m].valor, 0), u = meses.reduce((s, m) => s + porMes[m].un, 0);
    const fmt = (m) => m.slice(5) + "/" + m.slice(0, 4);
    return (this._ticketSienge[cc] = { ticket: Math.round((v / u) * 100), contratos: meses.reduce((s, m) => s + porMes[m].n, 0), de: fmt(meses[0]), ate: fmt(meses[meses.length - 1]) });
  },
  /** Situação comercial das unidades no Sienge (mesmos nomes da tela Estoque comercial do Integra). */
  SITUACAO_UNIDADE: { D: "Disponível", C: "Reservada", R: "Reserva técnica", E: "Permuta", M: "Mútuo", P: "Proposta", V: "Vendida", L: "Locado", T: "Transferida", G: "Terceiros", O: "Vendida em pré-contrato" },
  alternarSituacao(cc) { const e = this.edicao; if (!e) return; e.kxAbertos = e.kxAbertos || {}; e.kxAbertos[cc] = !e.kxAbertos[cc]; this.render(); },
  /** Kardex por empreendimento: estoque inicial, vendas e distratos orçados (unidades), vendas líquidas, estoque final e VSO. */
  kardexVendas(casa) {
    const e = this.edicao, por = new Map();
    e.grade.forEach((l) => {
      if (!casa(l)) return;
      if (!por.has(l.cc)) por.set(l.cc, { cc: l.cc, nome: l.cc_nome, v: new Array(12).fill(0), d: new Array(12).fill(0) });
      const p = por.get(l.cc);
      l.meses.forEach((m, i) => { const n = Math.abs(Number(m.vendas) || 0); if (l.distrato) p.d[i] += n; else p.v[i] += n; });
    });
    const est = this.estoqueVendas || {}, tot = this.unidadesVendas || {};
    const ponte = this.ponteVendas && this.aberto && this.aberto.cab && Number(this.ponteVendas.ano) === Number(this.aberto.cab.ano) - 1 ? this.ponteVendas : null;
    // meses travados (já realizados no forecast) ficam fora: o disponível de hoje no Sienge já desconta essas vendas
    const trav = this.aberto && this.aberto.cab ? this.mesesTravados(this.aberto.cab) : [];
    return [...por.values()].sort((x, y) => String(x.cc).localeCompare(String(y.cc), "pt-BR", { numeric: true })).map((p) => {
      const e0 = est[p.cc], semUnidades = typeof e0 === "number" && tot[p.cc] === 0, ok = typeof e0 === "number" && !semUnidades;
      // estoque de partida: disponível hoje no Sienge + distratos − vendas que o forecast do ano anterior ainda prevê até dezembro
      const pt = ponte ? ponte.porCc[String(p.cc)] || { v: 0, d: 0 } : null;
      const ini = [], fim = [];
      let sd = ok ? e0 + (pt ? pt.d - pt.v : 0) : null, primeiroNeg = -1;
      for (let m = 0; m < 12; m++) {
        if (trav.indexOf(m + 1) >= 0) { ini.push(null); fim.push(null); continue; }
        ini.push(sd);
        if (sd != null) { sd = sd - p.v[m] + p.d[m]; if (sd < 0 && primeiroNeg < 0) primeiroNeg = m; }
        fim.push(sd);
      }
      const liq = p.v.map((v, m) => v - p.d[m]);
      let ac = 0;
      const vsoM = liq.map((x, m) => (ini[m] > 0 ? x / ini[m] : null)), vsoA = liq.map((x) => { ac += x; return ok && e0 > 0 ? ac / e0 : null; });
      const prim = ini.findIndex((v) => v != null), base = prim >= 0 ? ini[prim] : null;
      ac = 0;
      // estoque negativo: o VSO acumulado passa de 100% e não diz nada; fica em branco dali em diante (18/12/2026)
      const vsoA2 = liq.map((x, m) => { if (ini[m] == null) return null; ac += x; if (primeiroNeg >= 0 && m >= primeiroNeg) return null; return base > 0 ? ac / base : null; });
      return Object.assign(p, { e0, ponte: pt, ponteInfo: ponte, partida: ok ? e0 + (pt ? pt.d - pt.v : 0) : null, semUnidades, carregando: e0 === null || e0 === undefined, erro: e0 === "erro", ini, fim, liq, vsoM, vsoA: vsoA2, primeiroNeg });
    });
  },
  /**
   * Ajusta as vendas ao estoque: para cada empreendimento, anda de janeiro a dezembro com o estoque de partida; quando um mês
   * fica negativo, tira as vendas que faltam do próprio mês e, se não bastar, dos meses anteriores (do mais tarde para o mais
   * cedo), sempre da linha (plano) com mais unidades no mês. Distratos não mudam. aplicar=false só simula.
   * Devolve [{ cc, nome, cortes: [{ mes, un }], total }].
   */
  ajustarVendasAoEstoque(aplicar) {
    const e = this.edicao; if (!e) return [];
    const kx = this.kardexVendas(() => true), trav = this.aberto && this.aberto.cab ? this.mesesTravados(this.aberto.cab) : [];
    const out = [];
    kx.forEach((p) => {
      if (p.partida == null || p.primeiroNeg < 0) return;
      const linhas = e.grade.filter((l) => String(l.cc) === String(p.cc) && !l.distrato);
      const v = p.v.slice(), cortes = new Array(12).fill(0);
      let sd = p.partida;
      for (let m = 0; m < 12; m++) {
        if (trav.indexOf(m + 1) >= 0) continue;
        sd = sd - v[m] + p.d[m];
        let falta = sd < 0 ? -sd : 0;
        for (let j = m; j >= 0 && falta > 0; j--) {
          if (trav.indexOf(j + 1) >= 0) continue;
          const k = Math.min(falta, v[j]);
          if (k > 0) { v[j] -= k; cortes[j] += k; falta -= k; sd += k; }
        }
      }
      if (aplicar) cortes.forEach((k, m) => {
        for (let x = 0; x < k; x++) {
          const l = linhas.filter((y) => (Number(y.meses[m].vendas) || 0) > 0).sort((a1, b1) => (Number(b1.meses[m].vendas) || 0) - (Number(a1.meses[m].vendas) || 0))[0];
          if (!l) break;
          l.meses[m].vendas = (Number(l.meses[m].vendas) || 0) - 1;
          if (!l.meses[m].vendas) l.meses[m].ticket = 0;
        }
      });
      const lista = cortes.map((un, mes) => ({ mes, un })).filter((x) => x.un > 0);
      if (lista.length) out.push({ cc: p.cc, nome: p.nome, cortes: lista, total: lista.reduce((s2, x) => s2 + x.un, 0) });
    });
    if (aplicar) { e.aviso = out.length ? "Vendas ajustadas ao estoque (nada foi gravado ainda): " + out.map((x) => `${x.cc} −${x.total} (${x.cortes.map((c) => this.C().MESES[c.mes] + " " + c.un).join(", ")})`).join("; ") + ". Confira e clique em Salvar." : "Nenhum empreendimento fica com estoque negativo."; e.erros = []; e.estoqueBloq = false; this.render(); }
    return out;
  },
  setBuscaVendas(v) {
    const e = this.edicao; if (!e) return;
    e.buscaVendas = v; this.render();
    const i = document.getElementById("og-busca-v"); if (i) { i.focus(); i.setSelectionRange(v.length, v.length); }
  },
  async replicarVenda(i, mi, campo) {
    const e = this.edicao; if (!e || !e.grade || !e.grade[i]) return;
    const trav = this.mesesTravados(this.aberto.cab), l = e.grade[i], v = l.meses[mi][campo];
    const alvo = []; for (let m = mi + 1; m < 12; m++) if (trav.indexOf(m + 1) < 0) alvo.push(m);
    if (!alvo.length) return;
    if (alvo.some((m) => l.meses[m][campo]) && !(window.MlJanela ? await MlJanela.confirmar({ titulo: "Repetir nos meses seguintes", texto: "Existem valores já preenchidos nos meses seguintes. Deseja sobrescrever?", botao: "Sobrescrever" }) : window.confirm("Existem valores já preenchidos nos meses seguintes. Deseja sobrescrever?"))) return;
    alvo.forEach((m) => { l.meses[m][campo] = v; });
    e.aviso = `Valor de ${this.C().MESES[mi]} repetido nos meses seguintes. Clique em Salvar para gravar.`;
    this.render();
  },
  ipcaAbrir(i, mi) { const e = this.edicao; if (!e) return; e.ipca = { i, mi, valor: (e.ipca && e.ipca.valor) || "", unidade: (e.ipca && e.ipca.unidade) || "% a.a." }; this.render(); const x = document.getElementById("og-ipca-v"); if (x) x.focus(); },
  ipcaSet(campo, v) { const e = this.edicao; if (!e || !e.ipca) return; e.ipca[campo] = v; const p = document.getElementById("og-ipca-prev"); if (p) p.textContent = this.ipcaPrevia(); },
  ipcaPrevia() {
    const x = this.edicao.ipca, t = this.C().taxaMensalIpca(x.valor, x.unidade);
    if (t == null || String(x.valor).trim() === "") return "Digite a taxa.";
    const f = (n) => n.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
    return `Equivale a ${f(t * 100)}% ao mês (${f((Math.pow(1 + t, 12) - 1) * 100)}% em 12 meses).`;
  },
  ipcaAplicar() {
    const e = this.edicao, x = e && e.ipca; if (!x) return;
    const C = this.C(), t = C.taxaMensalIpca(x.valor, x.unidade);
    if (t == null || String(x.valor).trim() === "") { e.erros = ["Digite a taxa de IPCA (ex.: 4,5)."]; return this.render(); }
    const l = e.grade[x.i];
    if (!(Number(l.meses[x.mi].ticket) > 0)) { e.erros = [`O ticket médio de ${C.MESES[x.mi]} está vazio: o IPCA em cascata parte do ticket deste mês. Preencha o ticket ou escolha outro mês.`]; e.ipca = null; return this.render(); }
    l.meses = C.aplicarIpcaTicket(l.meses, x.mi, t, this.mesesTravados(this.aberto.cab));
    e.aviso = `IPCA de ${x.valor}${x.unidade} aplicado no ticket médio de ${C.MESES[x.mi]} em diante (${l.cc} · ${l.plano_venda || "sem plano"}). Clique em Salvar para gravar.`;
    e.ipca = null; e.erros = [];
    this.render();
  },

  htmlEdicaoVendas() {
    this.estilosGrade();
    const C = this.C(), a = this.aberto, e = this.edicao;
    const trav = this.mesesTravados(a.cab);
    const dis = (mi) => (trav.indexOf(mi + 1) >= 0 ? ' disabled title="mês travado"' : "");
    const aba = e.abaVendas || "vendas", oc = e.ocultos || {};
    const q = String(e.buscaVendas || "").trim().toLowerCase();
    const casa = (l) => (!q || `${l.cc} ${l.cc_nome} ${l.plano_venda}`.toLowerCase().indexOf(q) >= 0) && (!this.passaFiltro || this.passaFiltro(l));
    const f = (c) => C.fmtReais(c, true);
    let corpo = "", avisoEstoque = "";
    const MES = C.MESES;
    if (aba === "kardex" || aba === "vendas") {
      const kx = this.kardexVendas(casa), neg = kx.filter((p) => p.primeiroNeg >= 0);
      if (neg.length) avisoEstoque = `<div style="padding:8px 12px;border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:8px;margin-bottom:8px;font-size:0.8rem"><b>Sem estoque para orçar:</b> ${neg.map((p) => `${this.esc(p.cc)} ${this.esc(p.nome)} (a partir de ${MES[p.primeiroNeg]}: vendas orçadas acima do estoque disponível)`).join("; ")}. Confira na aba Kardex. Com estoque negativo o orçamento não é salvo.</div>`;
      if (!this.estoqueVendas || kx.some((p) => p.e0 === undefined)) setTimeout(() => this.carregarEstoqueVendas(), 0);
      if (aba === "kardex") {
        const pc = (v) => (v == null ? "" : (v * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%");
        const n = (v, cls) => `<td class="is-right" style="${cls || ""}">${v == null ? "" : v.toLocaleString("pt-BR")}</td>`;
        const tot = (a) => a.reduce((s2, v) => s2 + v, 0);
        kx.forEach((p) => {
          const st = p.erro ? `<span style="color:#b45309">não consegui ler as unidades no Sienge</span>` : p.carregando ? `<span style="color:#64748b">lendo o estoque no Sienge…</span>` : p.semUnidades ? `<span style="color:#b45309">sem unidades cadastradas no Sienge (ou empreendimento ainda não criado lá): estoque não conferido</span>` : `estoque disponível hoje no Sienge: <b>${p.e0}</b>`;
          const sit = (this.situacaoVendas || {})[p.cc], SN = this.SITUACAO_UNIDADE, ab = !!(e.kxAbertos && e.kxAbertos[p.cc]);
          const ordem = ["D", "C", "R", "P", "E", "M", "L", "T", "G", "O", "V"];
          const resumo = sit ? Object.keys(sit.porSt).sort((a, b) => (ordem.indexOf(a) < 0 ? 99 : ordem.indexOf(a)) - (ordem.indexOf(b) < 0 ? 99 : ordem.indexOf(b))).map((k) => `${this.esc(SN[k] || k)} <b>${sit.porSt[k]}</b>`).join(" · ") : "";
          corpo += `<tr class="og-grupo"><td>${this.esc(p.cc)} ${this.esc(p.nome)} <span style="font-weight:500;font-size:0.7rem;margin-left:6px">${st}</span></td>${MES.map(() => "<td></td>").join("")}<td></td></tr>
            ${sit ? `<tr><td colspan="14" style="padding-left:18px;font-size:0.72rem;color:#475569;white-space:normal">Unidades no Sienge: ${resumo}${sit.outras.length ? ` <button type="button" class="btn btn-secondary" style="height:24px;padding:0 8px;font-size:0.68rem;margin-left:6px" onclick="OrionOrcamentosApp.alternarSituacao('${this.esc(p.cc)}')">${ab ? "▾ esconder" : "▸ ver"} as ${sit.outras.length} unidade(s) fora do disponível e não vendidas</button>` : ""}
              ${ab ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px">${sit.outras.map((u) => `<span style="border:1px solid #e2e8f0;border-radius:10px;padding:1px 8px;background:#f8fafc">${this.esc(u.nome)} · <b>${this.esc(SN[u.st] || u.st)}</b></span>`).join("")}</div>` : ""}</td></tr>` : ""}
            ${p.ponteInfo && typeof p.e0 === "number" ? `<tr><td colspan="14" style="padding-left:18px;font-size:0.72rem;color:#475569;white-space:normal">Estoque de partida em janeiro: disponível hoje no Sienge <b>${p.e0}</b>${p.ponteInfo.versao ? ` − vendas <b>${(p.ponte || {}).v || 0}</b> + distratos <b>${(p.ponte || {}).d || 0}</b> previstos de ${MES[p.ponteInfo.desde - 1]} a dez/${p.ponteInfo.ano} no ${this.esc(p.ponteInfo.versao)}` : ` (não há forecast de vendas de ${p.ponteInfo.ano} para somar o fim do ano)`} = <b>${p.partida}</b>.${sit && sit.porSt && sit.porSt.R ? ` Reserva técnica no Sienge: <b>${sit.porSt.R}</b> unidade(s), fora do estoque para venda.` : ""}</td></tr>` : (sit && sit.porSt && sit.porSt.R ? `<tr><td colspan="14" style="padding-left:18px;font-size:0.72rem;color:#475569">Reserva técnica no Sienge: <b>${sit.porSt.R}</b> unidade(s), fora do estoque para venda.</td></tr>` : "")}
            <tr><td style="padding-left:18px">Estoque inicial</td>${p.ini.map((v) => n(v, "color:#475569")).join("")}${n(p.ini[0], "color:#475569")}</tr>
            <tr><td style="padding-left:18px">Orçamento de vendas (un.)</td>${p.v.map((v) => n(v || null)).join("")}${n(tot(p.v))}</tr>
            <tr><td style="padding-left:18px">Orçamento de distratos (un.)</td>${p.d.map((v) => n(v || null, "color:#b91c1c")).join("")}${n(tot(p.d), "color:#b91c1c")}</tr>
            <tr><td style="padding-left:18px;font-weight:700">Vendas líquidas (un.)</td>${p.liq.map((v) => n(v || null, "font-weight:700")).join("")}${n(tot(p.liq), "font-weight:700")}</tr>
            <tr><td style="padding-left:18px;font-weight:700">Estoque final</td>${p.fim.map((v) => n(v, v != null && v < 0 ? "color:#b91c1c;font-weight:700;background:#fef2f2" : "font-weight:700")).join("")}${n(p.fim[11], p.fim[11] != null && p.fim[11] < 0 ? "color:#b91c1c;font-weight:700" : "font-weight:700")}</tr>
            <tr><td style="padding-left:18px;color:#0284c7">VSO do mês</td>${p.vsoM.map((v) => `<td class="is-right" style="color:#0284c7">${pc(v)}</td>`).join("")}<td></td></tr>
            <tr><td style="padding-left:18px;color:#0284c7">VSO acumulado</td>${p.vsoA.map((v) => `<td class="is-right" style="color:#0284c7">${pc(v)}</td>`).join("")}<td class="is-right" style="color:#0284c7">${pc(p.vsoA[11])}</td></tr>`;
        });
      }
    }
    let avisoReceita = "";
    if (aba === "receita" && typeof this.htmlReceitaVendas === "function") { const rr = this.htmlReceitaVendas(casa); corpo = rr.corpo; avisoReceita = rr.aviso; }
    if (aba === "kardex" || aba === "receita") {
      /* já montado acima */
    } else if (aba === "liquidas") {
      const por = new Map();
      e.grade.forEach((l) => { if (!casa(l)) return; if (!por.has(l.cc)) por.set(l.cc, { cc: l.cc, nome: l.cc_nome, un: new Array(12).fill(0), vgv: new Array(12).fill(0) }); const p = por.get(l.cc); l.meses.forEach((m, i) => { const n = Number(m.vendas) || 0, sg = l.distrato ? -1 : 1; p.un[i] += sg * Math.abs(n); p.vgv[i] += sg * Math.abs(n) * (Number(m.ticket) || 0); }); });
      [...por.values()].sort((x, y) => String(x.cc).localeCompare(String(y.cc), "pt-BR", { numeric: true })).forEach((p) => {
        corpo += `<tr class="og-grupo"><td>${this.esc(p.cc)} ${this.esc(p.nome)}</td>${p.vgv.map((v) => `<td class="is-right">${v ? f(v) : ""}</td>`).join("")}<td class="is-right">${f(p.vgv.reduce((s, v) => s + v, 0))}</td></tr>
          <tr><td style="padding-left:18px">unidades líquidas</td>${p.un.map((v) => `<td class="is-right">${v || ""}</td>`).join("")}<td class="is-right">${p.un.reduce((s, v) => s + v, 0)}</td></tr>`;
      });
    } else {
      e.grade.forEach((l, i) => {
        if ((aba === "distratos") !== !!l.distrato || !casa(l)) return;
        const vgv = l.meses.map((m) => (Number(m.ticket) || 0) * (Number(m.vendas) || 0));
        const tot = vgv.reduce((s, v) => s + v, 0), un = l.meses.reduce((s, m) => s + (Number(m.vendas) || 0), 0);
        const cel = (mi, campo, valor) => `<td class="og-cel"><input class="oo-num" data-k="${campo === "vendas" ? "v" : "t"}-${i}-${mi}"${dis(mi)} value="${valor}" onchange="OrionOrcamentosApp.setVenda(${i}, ${mi}, '${campo}', this.value)">${trav.indexOf(mi + 1) < 0 && mi < 11 ? `<button type="button" tabindex="-1" class="og-rep" title="Repetir nos meses seguintes" onclick="OrionOrcamentosApp.replicarVenda(${i}, ${mi}, '${campo}')">→</button>` : ""}${campo === "ticket" && trav.indexOf(mi + 1) < 0 && mi < 11 ? `<button type="button" tabindex="-1" class="og-rep" style="top:auto;bottom:-8px;transform:none" title="IPCA em cascata a partir deste mês" onclick="OrionOrcamentosApp.ipcaAbrir(${i}, ${mi})">%</button>` : ""}</td>`;
        corpo += `<tr class="og-grupo"><td>${this.esc(l.cc)} ${this.esc(l.cc_nome)} · ${this.esc(l.plano_venda || "sem plano")}${l.distrato ? " (distrato)" : ""}
            <button type="button" style="border:none;background:none;color:#b91c1c;cursor:pointer;float:right" title="Remover" onclick="OrionOrcamentosApp.removerVenda(${i})"><span class="ico-lixeira" aria-hidden="true"></span></button></td>${vgv.map((v) => `<td class="is-right">${v ? f(v) : ""}</td>`).join("")}<td class="is-right">${f(tot)}</td></tr>
          <tr><td style="padding-left:18px">unidades</td>${l.meses.map((m, mi) => cel(mi, "vendas", m.vendas || "")).join("")}<td class="is-right">${un}</td></tr>
          <tr><td style="padding-left:18px">ticket médio (R$)</td>${l.meses.map((m, mi) => cel(mi, "ticket", m.ticket ? C.fmtReais(m.ticket) : "")).join("")}<td></td></tr>`;
      });
    }
    const ccs = this.ccsParaEscolher();
    const opcoes = (this.planosVenda || []).map((n) => `<option>${this.esc(n)}</option>`).join("");
    const tab = (k, t) => `<button type="button" class="btn ${aba === k ? "btn-primary" : "btn-secondary"}" style="height:34px" onclick="OrionOrcamentosApp.setAbaVendas('${k}')">${t}</button>`;
    const ip = e.ipca;
    return `
      ${e.erros.length ? `<div style="padding:10px 14px;border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:8px;margin-bottom:8px">${e.erros.map((x) => this.esc(x)).join("<br>")}</div>` : ""}
      <datalist id="og-lista-cc">${ccs.map((c) => `<option value="${this.esc(c.id + " - " + c.nome)}">`).join("")}</datalist>
      <div class="og-barra" style="display:flex;gap:8px;align-items:flex-end;margin-bottom:8px;flex-wrap:wrap">
        <div><label class="ml-emp-filter-label">Buscar</label><input id="og-busca-v" class="idx-select" style="width:200px" placeholder="empreendimento ou plano" value="${this.esc(e.buscaVendas || "")}" oninput="OrionOrcamentosApp.setBuscaVendas(this.value)"></div>
        ${window.MlSelectUnico ? `<div>${this.ccSelGradeHtml("og-sel-nv-cc", "oo-nv-cc", ccs, e.novoCcVenda, (id) => { if (this.edicao) this.edicao.novoCcVenda = id; })}</div>` : `<div><label class="ml-emp-filter-label">Empreendimento</label><input id="oo-nv-cc" list="og-lista-cc" class="idx-select" style="width:260px" placeholder="código ou nome"></div>`}
        <div><label class="ml-emp-filter-label">Plano de venda</label><select id="oo-nv-plano" class="idx-select" style="min-width:220px"><option value="">(sem plano)</option>${opcoes}</select></div>
        <label style="display:flex;gap:6px;align-items:center;height:40px;font-size:0.8rem"><input type="checkbox" id="oo-nv-dist" ${aba === "distratos" ? "checked" : ""}> distrato</label>
        <button type="button" class="btn btn-secondary" onclick="OrionOrcamentosApp.incluirVenda()">Incluir linha</button>
        ${aba === "distratos" ? `<label class="btn btn-secondary" style="display:inline-flex;align-items:center;height:40px;cursor:pointer" title="Planilha da Controladoria com as unidades de distrato previstas por empreendimento e mês">Preencher pela previsão de distratos<input type="file" accept=".xlsx,.xls,.xlsm" style="display:none" onchange="OrionOrcamentosApp.importarDistratos(this)"></label>` : ""}
        <button type="button" class="btn ${e.excel ? "btn-primary" : "btn-secondary"}" onclick="OrionOrcamentosApp.excelAlternar()">Excel</button>
        <div style="margin-left:auto;display:flex;gap:8px">
          <button type="button" class="btn btn-secondary" onclick="OrionOrcamentosApp.cancelarEdicao()">Cancelar</button>
          <button type="button" class="btn btn-primary" ${e.salvando ? "disabled" : ""} onclick="OrionOrcamentosApp.salvarEdicao()">${e.salvando ? "Salvando..." : "Salvar orçamento"}</button>
        </div>
      </div>
      ${this.htmlExcel()}
      ${e.estoqueBloq && this.ehAdmin() ? `<div style="padding:8px 12px;border:1px solid #fde68a;background:#fffbeb;color:#92400e;border-radius:8px;margin-bottom:8px;font-size:0.8rem;display:flex;gap:10px;align-items:center;flex-wrap:wrap">A trava de estoque não deixou salvar (veja os empreendimentos acima). Como administrador, você pode gravar assim mesmo: o orçamento fica marcado com os empreendimentos que passaram do estoque, quem liberou e quando. <button type="button" class="btn btn-secondary" style="height:32px" ${e.salvando ? "disabled" : ""} onclick="OrionOrcamentosApp.salvarIgnorandoEstoque()">Salvar mesmo assim</button></div>` : ""}
      ${e.estoqueBloq ? `<div style="padding:8px 12px;border:1px solid #bbf7d0;background:#f0fdf4;color:#105436;border-radius:8px;margin-bottom:8px;font-size:0.8rem;display:flex;gap:10px;align-items:center;flex-wrap:wrap">Para não ficar negativo, o sistema pode tirar só as vendas que faltam: no mês em que o estoque fica negativo e, se não bastar, nos meses anteriores. <button type="button" class="btn btn-secondary" style="height:32px" onclick="OrionOrcamentosApp.ajustarVendasAoEstoque(true)">Ajustar vendas ao estoque</button></div>` : ""}
      ${e.aviso ? `<div style="padding:8px 12px;border:1px solid #bbf7d0;background:#f0fdf4;color:#105436;border-radius:8px;margin-bottom:8px;font-size:0.8rem">${this.esc(e.aviso)}</div>` : ""}
      ${ip ? `<div style="border:1px solid #fde68a;background:#fffbeb;border-radius:8px;padding:10px 12px;margin-bottom:8px;display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap">
          <div style="font-size:0.8rem"><b>IPCA em cascata</b> no ticket médio de ${this.esc(e.grade[ip.i].cc)} · ${this.esc(e.grade[ip.i].plano_venda || "sem plano")}, a partir de ${C.MESES[ip.mi]}</div>
          <div><label class="ml-emp-filter-label">Taxa</label><input id="og-ipca-v" class="idx-select" style="width:110px;height:36px" placeholder="Ex.: 4,5" value="${this.esc(ip.valor)}" oninput="OrionOrcamentosApp.ipcaSet('valor', this.value)" onkeydown="if(event.key==='Enter')OrionOrcamentosApp.ipcaAplicar()"></div>
          <div><label class="ml-emp-filter-label">Unidade</label><select class="idx-select" style="height:36px;min-width:110px" onchange="OrionOrcamentosApp.ipcaSet('unidade', this.value)"><option ${ip.unidade === "% a.a." ? "selected" : ""}>% a.a.</option><option ${ip.unidade === "% a.m." ? "selected" : ""}>% a.m.</option></select></div>
          <span id="og-ipca-prev" style="font-size:0.75rem;color:#92400e;padding-bottom:10px">${this.esc(this.ipcaPrevia())}</span>
          <button type="button" class="btn btn-secondary" style="height:36px" onclick="OrionOrcamentosApp.edicao.ipca=null;OrionOrcamentosApp.render()">Cancelar</button>
          <button type="button" class="btn btn-primary" style="height:36px" onclick="OrionOrcamentosApp.ipcaAplicar()">Aplicar</button></div>` : ""}
      <div style="display:flex;gap:6px;margin-bottom:8px">${tab("vendas", "Orçamento de vendas")}${tab("distratos", "Orçamento de distratos")}${tab("liquidas", "Vendas líquidas")}${tab("kardex", "Kardex")}${typeof this.htmlReceitaVendas === "function" ? tab("receita", "Receita das vendas") : ""}</div>
      ${avisoEstoque}${avisoReceita}
      ${aba === "receita" ? `<div style="font-size:0.72rem;color:#64748b;margin-bottom:6px">Receita de caixa das vendas orçadas, pela regra do Orçamento de empreendimento do Integra: a entrada entra no mês da venda e o saldo (ticket − entrada) vira parcelas pela tabela Price a partir do mês seguinte; cada distrato orçado tira uma parcela média dos meses seguintes. Condições de cada plano, nesta ordem: tabela vigente do empreendimento no mesmo prazo → contratos do Sienge dos últimos 12 meses (entrada e juros médios) → viabilidade aprovada ligada ao centro de custo → sem condição (aviso). Parcelas pelo nome do plano ("120x"); "À vista" recebe no mês da venda.${Number(this.aberto && this.aberto.cab && this.aberto.cab.ano) === 2027 ? ' Em azul, o orçamento de receitas 2027 do Integra na origem "Novas vendas", para comparar.' : ""} Só mostra: não grava nada.</div>` : ""}
      ${aba === "kardex" ? `<div style="font-size:0.72rem;color:#64748b;margin-bottom:6px">Kardex em unidades. Estoque inicial do primeiro mês aberto (janeiro no orçamento; no forecast, o mês seguinte ao realizado) = unidades disponíveis hoje no Sienge (as vendas dos meses que ainda faltam neste ano não estão nesta grade). Estoque final = inicial − vendas + distratos. VSO do mês = vendas líquidas ÷ estoque inicial do mês; VSO acumulado = vendas líquidas do primeiro mês aberto até o mês ÷ estoque inicial desse mês (em branco quando o estoque fica negativo). Estoque final negativo (vermelho) = vendas orçadas acima do estoque: ao salvar, o estoque é conferido de novo no Sienge e, se ficar negativo, o orçamento não é salvo. Meses travados (já realizados) ficam fora, porque o disponível de hoje já desconta essas vendas. Empreendimento sem unidades cadastradas no Sienge não é conferido. Só conta como estoque a unidade disponível (D); a linha "Unidades no Sienge" mostra quantas estão em cada situação e o botão lista as que estão reservadas, em proposta, permuta e outras situações (fora do disponível e não vendidas).</div>` : ""}
      <div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;margin-bottom:6px;font-size:0.72rem;color:#64748b">Meses na tela:
        ${C.MESES.map((m, i) => `<button type="button" class="btn ${oc[i] ? "btn-secondary" : "btn-primary"}" style="height:26px;padding:0 8px;font-size:0.68rem" onclick="OrionOrcamentosApp.alternarMesGrade(${i})">${m}</button>`).join("")}
        <button type="button" class="btn btn-secondary" style="height:26px;padding:0 8px;font-size:0.68rem" onclick="OrionOrcamentosApp.alternarMesGrade('todos')">Todos</button></div>
      <style>${C.MESES.map((m, i) => (oc[i] ? `#og-grade-v col.og-cm${i}{visibility:collapse}` : "")).join("")}</style>
      <div style="font-size:0.72rem;color:#64748b;margin-bottom:6px">VGV = ticket médio × unidades, como no Órion. Distrato: unidades negativas. Passe o mouse num mês: → repete o valor nos meses seguintes; % aplica IPCA em cascata no ticket.${trav.length ? ` Meses travados: ${trav.map((m) => C.MESES[m - 1]).join(", ")}.` : ""}${aba === "liquidas" ? " Vendas líquidas = vendas − distratos (só leitura)." : ""}</div>
      <div class="cc-scroll" style="max-height:66vh"><table class="cc-table" id="og-grade-v" style="min-width:1440px">
        <colgroup><col style="width:300px">${C.MESES.map((m, i) => `<col class="og-cm${i}" style="width:92px">`).join("")}<col style="width:120px"></colgroup>
        <thead><tr><th>${aba === "liquidas" || aba === "kardex" || aba === "receita" ? "Empreendimento" : "Empreendimento / plano de venda"}</th>${C.MESES.map((m) => `<th class="is-right">${m}</th>`).join("")}<th class="is-right">Total</th></tr></thead>
        <tbody>${corpo || `<tr><td colspan="14" style="text-align:center;padding:30px">${aba === "distratos" ? "Sem distratos. Marque \"distrato\" e inclua acima." : "Sem linhas. Inclua acima."}</td></tr>`}</tbody>
      </table></div>`;
  }
});

/* Trava de estoque ao salvar o orçamento/forecast de vendas (como no Orçamento de empreendimento do Integra: a venda não deixa
 * o estoque negativo). Antes de gravar, relê no Sienge as unidades disponíveis de cada empreendimento da grade e confere mês a mês
 * (estoque − vendas + distratos). Estoque negativo ou estoque que não deu para ler: não grava e diz onde. Empreendimento sem
 * nenhuma unidade cadastrada no Sienge (lançamento futuro) não é conferido. */
(function () {
  const A = window.OrionOrcamentosApp, salvar = A.salvarEdicao;
  A.salvarEdicao = async function () {
    const e = this.edicao;
    if (!e || e.modo !== "vendas" || e.salvando) return salvar.apply(this, arguments);
    if (e.conferindo) return;
    const C = this.C();
    e.conferindo = true;
    e.aviso = "Conferindo o estoque no Sienge antes de salvar…"; e.erros = []; this.render();
    const ccs = [...new Set(e.grade.map((l) => String(l.cc)))];
    this.estoqueVendas = this.estoqueVendas || {};
    ccs.forEach((cc) => { delete this.estoqueVendas[cc]; }); // sempre o estoque de agora
    try { await this.carregarEstoqueVendas(); } catch (err) { /* cada empreendimento sem leitura vira erro abaixo */ }
    const kx = this.kardexVendas(() => true);
    const erros = [];
    kx.forEach((p) => {
      if (p.erro || p.e0 == null) erros.push(`Não consegui conferir o estoque de ${p.cc} ${p.nome} no Sienge. Tente salvar de novo em instantes.`);
      else if (p.primeiroNeg >= 0) erros.push(`Sem estoque para orçar: ${p.cc} ${p.nome} — em ${C.MESES[p.primeiroNeg]} o estoque fica ${p.fim[p.primeiroNeg]} (disponível hoje no Sienge: ${p.e0}${p.ponte && (p.ponte.v || p.ponte.d) ? `; até dezembro de ${p.ponteInfo.ano} o ${p.ponteInfo.versao} prevê ${p.ponte.v} venda(s) e ${p.ponte.d} distrato(s), partida ${p.partida}` : ""}). Reduza as vendas ou inclua distratos.`);
    });
    e.aviso = ""; e.conferindo = false;
    const soEstoque = erros.length > 0 && erros.every((x) => x.indexOf("Sem estoque para orçar") === 0);
    if (erros.length && !(soEstoque && e.ignorarEstoque)) { e.erros = erros; e.estoqueBloq = soEstoque; e.ignorarEstoque = false; return this.render(); }
    // administrador liberou: grava com a marca de quem liberou e quais empreendimentos passaram do estoque (campo novo no cabeçalho)
    e.marcaCab = erros.length ? { trava_estoque_liberada: { por: this.usuarioEmail(), em: new Date().toISOString(), empreendimentos: kx.filter((p) => p.primeiroNeg >= 0).map((p) => p.cc) } } : { trava_estoque_liberada: null }; // salvo sem passar do estoque: tira a marca antiga
    e.estoqueBloq = false; e.ignorarEstoque = false; e.erros = [];
    return salvar.apply(this, arguments);
  };
  /** Só administrador: grava mesmo com empreendimento passando do estoque (a leitura do Sienge tem de ter dado certo). */
  A.salvarIgnorandoEstoque = function () {
    const e = this.edicao;
    if (!e || !this.ehAdmin()) return;
    e.ignorarEstoque = true;
    return this.salvarEdicao();
  };
})();

/* Excel também na edição de vendas: o mesmo painel escolhe o formato pelo tipo do documento. */
(function () {
  const A = window.OrionOrcamentosApp;
  const modelo = A.excelModelo, exportar = A.excelExportar, importar = A.excelImportar, aplicar = A.excelAplicar;
  const ehVendas = () => A.edicao && A.edicao.modo === "vendas";
  A.excelModelo = function () { if (!ehVendas()) return modelo.call(this); this.excelBaixar(this.C().planilhaVendas([]), this.excelNome("modelo")); };
  A.excelExportar = function () { if (!ehVendas()) return exportar.call(this); this.excelBaixar(this.C().planilhaVendas(this.edicao.grade), this.excelNome("orcamento")); };
  A.excelImportar = async function (input) {
    if (!ehVendas()) return importar.call(this, input);
    const e = this.edicao, f = input.files && input.files[0];
    input.value = "";
    if (!e || !f) return;
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
      const m = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
      const r = this.C().validarPlanilhaVendas(m, { ccs: this.excelCadastro().ccs, planosVenda: this.planosVenda || [] });
      e.excel = { erros: r.erros, linhas: null, grade: r.erros.length ? null : r.grade, arquivo: f.name };
    } catch (err) { e.excel = { erros: [{ linha: "", campo: "", codigo: "", mensagem: "Não consegui ler o arquivo: " + (err.message || err) }], linhas: null, grade: null, arquivo: f.name }; }
    this.render();
  };
  A.excelAplicar = function () {
    if (!ehVendas()) return aplicar.call(this);
    const e = this.edicao; if (!e || !e.excel || !e.excel.grade) return;
    const trav = this.mesesTravados(this.aberto.cab);
    const atual = new Map(e.grade.map((l) => [l.cc + "|" + (l.plano_venda || ""), l]));
    e.grade = e.excel.grade.map((l) => { const x = atual.get(l.cc + "|" + l.plano_venda); return Object.assign({}, x || {}, l, { meses: l.meses.map((m, i) => (trav.indexOf(i + 1) >= 0 ? (x ? Object.assign({}, x.meses[i]) : { vendas: 0, ticket: 0 }) : m)) }); });
    e.aviso = `Planilha aplicada na grade: ${e.grade.length} linha(s). Confira e clique em Salvar para gravar (nada foi gravado ainda).`;
    e.excel = null;
    this.render();
  };
  const htmlExcel = A.htmlExcel;
  A.htmlExcel = function () {
    const e = this.edicao;
    if (!ehVendas() || !e.excel || !e.excel.grade) return htmlExcel.call(this).replace("produto e plano por código ou nome, valores de jan a dez em reais, observação", ehVendas() ? "produto (código ou nome), plano de venda, mês (1 a 12), nº de vendas, ticket médio e VGV" : "produto e plano por código ou nome, valores de jan a dez em reais, observação");
    const C = this.C(), g = e.excel.grade;
    const vgv = g.reduce((s, l) => s + l.meses.reduce((s2, m) => s2 + (Number(m.vendas) || 0) * (Number(m.ticket) || 0), 0), 0);
    const base = htmlExcel.call(Object.assign(Object.create(this), { edicao: Object.assign({}, e, { excel: Object.assign({}, e.excel, { linhas: null }) }) }));
    return base.replace(/<\/div>\s*$/, `<div style="margin-top:8px;font-size:0.8rem;color:#105436"><b>Planilha válida:</b> ${g.length} linha(s) (empreendimento × plano), VGV ${C.fmtReais(vgv, true)}. Ao aplicar, a grade passa a ter exatamente as linhas da planilha.
      <button type="button" class="btn btn-primary" style="height:34px;margin-left:8px" onclick="OrionOrcamentosApp.excelAplicar()">Aplicar na grade</button></div></div>`);
  };
})();
