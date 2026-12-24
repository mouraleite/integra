/* Configurações gerais › Departamentos do orçamento — vindo do ML Órion (Apoio › Departamentos e matriz de permissões).
 * Para cada departamento: diretoria, centros de custo e planos financeiros em que pode orçar, e usuários.
 * Regra de lançamento igual à do Órion (OrionOrcamentoCalc.lancamentoPermitido).
 * Grava em orion_config/departamentos: itens = { departamentos, produtoPlano, depara, nomesCc, nomesPlano }.
 * Editar exige sub_cfg_apoio_departamentos_orcamento_editar (administrador sempre pode).
 * Tela 7 da proposta de orçamento (16/12/2026, decisão do Marcelo: refazer no lugar, sem mudar o que já é gravado):
 * lista com busca à esquerda e detalhe à direita; diretoria escolhida numa lista (ou nova, numa janela); pessoas pelo nome
 * (tabela usuarios: nome e e-mail, só leitura); centros e planos em etiquetas com o nome; departamentos do Sienge ligados
 * (de-para); aviso de alteração não salva (departamentos alterados marcados; Atualizar e Descartar pedem confirmação). */
const OrionDepartamentosApp = {
  dados: null,
  sel: null,
  alterado: false,
  carregando: false,
  salvando: false,
  erros: [],
  aviso: "",
  carga: null,
  busca: "",
  pessoas: null,
  mudados: null,

  C() { return window.OrionOrcamentoCalc; },
  root() { return document.getElementById("orion-departamentos-root"); },
  esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); },
  ehAdmin() { return typeof window.isCrmSuperAdmin === "function" && window.isCrmSuperAdmin(); },
  podeEditar() {
    if (this.ehAdmin()) return true;
    return typeof window.hasCrmPerm === "function" && window.hasCrmPerm("sub_cfg_apoio_departamentos_orcamento_editar");
  },

  VAZIO() { return { departamentos: [], produtoPlano: [], depara: [], nomesCc: {}, nomesPlano: {} }; },

  init() {
    this.render();
    if (!this.dados) this.carregar();
  },

  async carregar(semPerguntar) {
    if (this.alterado && !semPerguntar && !(window.MlJanela ? await MlJanela.confirmar({ titulo: "Alterações não salvas", texto: "Há alterações não salvas nos departamentos. Ler de novo e perder as alterações?", botao: "Perder as alterações", perigo: true }) : window.confirm("Perder as alterações não salvas?"))) return;
    this.carregando = true;
    this.mudados = new Set();
    if (!this.pessoas) this.lerPessoas();
    this.erros = [];
    this.render();
    try {
      this.dados = await window.OrionStore.ler("departamentos", this.VAZIO());
      this.alterado = false;
    } catch (e) { this.erros = [e.message || String(e)]; }
    this.carregando = false;
    this.render();
  },

  /** Nome das pessoas pelo e-mail (tabela usuarios, só leitura; a mesma leitura das Aprovações de compras). */
  async lerPessoas() {
    this.pessoas = [];
    try { const r = await window.sb.from("usuarios").select("nome,email,ativo").order("nome"); this.pessoas = (r.data || []).filter((u) => u.email).map((u) => ({ nome: u.nome || u.email, email: String(u.email).toLowerCase(), ativo: u.ativo !== false })); } catch (e) { /* sem nomes: mostra o e-mail */ }
    this.render();
  },
  nomePessoa(email) { const p = (this.pessoas || []).find((x) => x.email === String(email).toLowerCase()); return p ? p.nome : ""; },
  diretorias() { return [...new Set(this.cad().departamentos.map((d) => String(d.diretoria || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR")); },
  marcar() { this.alterado = true; this.aviso = ""; (this.mudados || (this.mudados = new Set())).add(String(this.sel)); },
  async setDiretoria(v) {
    if (v === "__nova") {
      const n = window.MlJanela ? await MlJanela.pedirTexto({ titulo: "Nova diretoria", rotulo: "Nome da diretoria", botao: "Usar" }) : window.prompt("Nome da diretoria:");
      if (!n || !String(n).trim()) return this.render();
      const igual = this.diretorias().find((x) => x.toLowerCase() === String(n).trim().toLowerCase());
      v = igual || String(n).trim();
    }
    this.setCampo("diretoria", v);
  },
  tirar(campo, cod) { const d = this.dep(); if (!d || !this.podeEditar()) return; d[campo] = (d[campo] || []).filter((x) => String(x) !== String(cod)); this.marcar(); this.render(); },
  incluir(campo, cod) {
    const d = this.dep(); if (!d || !this.podeEditar() || !cod) return;
    const v = campo === "usuarios" ? String(cod).trim().toLowerCase() : String(cod).replace(/\D/g, "");
    if (!v || (d[campo] || []).indexOf(v) >= 0) return this.render();
    d[campo] = [...(d[campo] || []), v].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
    this.marcar(); this.render();
  },
  async colar(campo) {
    const d = this.dep(); if (!d || !this.podeEditar()) return;
    const rot = campo === "usuarios" ? "E-mails (separados por ; ou espaço)" : "Códigos do Sienge (separados por ; ou espaço)";
    const t = window.MlJanela ? await MlJanela.pedirTexto({ titulo: "Colar lista", texto: "Os itens colados entram junto com os que já estão.", rotulo: rot, botao: "Incluir" }) : window.prompt(rot);
    if (!t) return;
    const novos = campo === "usuarios" ? String(t).split(/[;,\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean) : this.codigos(t);
    d[campo] = [...new Set((d[campo] || []).concat(novos))].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
    this.marcar(); this.render();
  },

  cad() { return this.dados ? this.dados.itens : this.VAZIO(); },
  dep() { return this.cad().departamentos.find((d) => String(d.id) === String(this.sel)) || null; },
  selecionar(id) { this.sel = id; this.render(); },
  buscar(v) {
    this.busca = v;
    const q = String(v || "").trim().toLowerCase();
    document.querySelectorAll("#od-lista tr[data-busca]").forEach((tr) => { tr.style.display = !q || tr.getAttribute("data-busca").indexOf(q) >= 0 ? "" : "none"; });
  },

  /** "10100; 10200" -> ["10100","10200"] (só dígitos, sem repetidos) */
  codigos(txt) {
    const v = String(txt || "").split(/[;,\s]+/).map((s) => s.replace(/\D/g, "")).filter(Boolean);
    return [...new Set(v)].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
  },

  setCampo(campo, valor) {
    const d = this.dep();
    if (!d || !this.podeEditar()) return;
    if (campo === "ccs" || campo === "planos") d[campo] = this.codigos(valor);
    else if (campo === "usuarios") d.usuarios = [...new Set(String(valor || "").split(/[;,\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))].sort();
    else if (campo === "ativo") d.ativo = !!valor;
    else d[campo] = String(valor);
    this.marcar();
    this.render();
  },

  async novo() {
    if (!this.podeEditar()) return;
    const nome = window.MlJanela ? (await MlJanela.pedirTexto({ titulo: "Novo departamento", rotulo: "Nome do departamento", botao: "Criar" }) || "") : (window.prompt("Nome do novo departamento:") || "").trim();
    if (!nome) return;
    const cad = this.cad();
    if (cad.departamentos.some((d) => d.nome.toLowerCase() === nome.toLowerCase())) { this.erros = [`Já existe o departamento "${nome}".`]; return this.render(); }
    const id = "n" + Date.now();
    cad.departamentos.push({ id, nome, ativo: true, residual: false, diretoria: "", ccs: [], planos: [], usuarios: [] });
    cad.departamentos.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    this.sel = id;
    this.marcar();
    this.render();
  },

  async salvar() {
    if (!this.podeEditar() || !this.dados) return;
    this.salvando = true;
    this.erros = [];
    this.render();
    try {
      this.dados.versao = await window.OrionStore.gravar("departamentos", this.dados.itens, this.dados.versao);
      this.alterado = false;
      this.mudados = new Set();
      this.aviso = "Salvo.";
    } catch (e) { this.erros = [e.message || String(e)]; }
    this.salvando = false;
    this.render();
  },

  /* ----- carga inicial ----- */
  escolher() { const i = document.getElementById("od-arquivos"); if (i) i.click(); },
  async lerArquivos(files) {
    const arquivos = [];
    for (const f of Array.from(files || [])) { try { arquivos.push(JSON.parse(await f.text())); } catch (e) { /* ignora */ } }
    const tabs = new Set(arquivos.map((a) => a && a.tabela));
    if (!tabs.has("departamentos")) {
      this.erros = ["Escolha os arquivos da pasta .carga_orion: departamentos.json, departamento_cost_centers.json, departamento_planos.json, user_departamentos.json, diretorias.json, depara_autorizacao_departamento.json, produto_plano_financeiro.json, cost_centers.json, planos_financeiros.json e users.json."];
      return this.render();
    }
    const faltam = ["cost_centers", "planos_financeiros", "departamento_planos", "departamento_cost_centers", "users"].filter((t) => !tabs.has(t));
    const cad = this.C().prepararDepartamentos(arquivos);
    this.carga = { cad, faltam, resultado: "" };
    this.erros = [];
    this.render();
  },
  async confirmarCarga() {
    if (!this.ehAdmin() || !this.carga) return;
    const atual = await window.OrionStore.ler("departamentos", null);
    const temDados = atual.versao > 0 && atual.itens && (atual.itens.departamentos || []).length;
    if (temDados && !(window.MlJanela ? await MlJanela.confirmar({ titulo: "Substituir departamentos", texto: "Já existem departamentos no Integra. Substituir pelos do Órion?", botao: "Substituir", perigo: true }) : window.confirm("Já existem departamentos no Integra. Substituir pelos do Órion?"))) { this.carga.resultado = "mantido (já tinha dados)"; return this.render(); }
    try {
      await window.OrionStore.gravar("departamentos", this.carga.cad, atual.versao);
      this.carga.resultado = `importado: ${this.carga.cad.departamentos.length} departamentos`;
      this.dados = null;
      this.alterado = false;
      await this.carregar(true);
    } catch (e) { this.carga.resultado = "não importado: " + (e.message || String(e)); this.render(); }
  },
  fecharCarga() { this.carga = null; this.render(); },

  htmlCarga() {
    if (!this.carga) return "";
    const c = this.carga.cad;
    const linhas = c.departamentos.map((d) => `<tr><td>${this.esc(d.nome)}</td><td>${this.esc(d.diretoria)}</td><td class="is-center">${d.ativo ? "sim" : "não"}</td><td class="is-right">${d.ccs.length}</td><td class="is-right">${d.planos.length}</td><td class="is-right">${d.usuarios.length}</td></tr>`).join("");
    return `<div style="padding:12px;border:1px solid #bbf7d0;background:#f0fdf4;border-radius:8px;margin-bottom:12px;font-size:0.8rem">
      <b>Importar do Órion</b> — ${c.departamentos.length} departamentos, ${c.depara.length} nomes do Sienge no de-para, ${c.produtoPlano.length} vínculos centro de custo × plano.
      ${this.carga.faltam.length ? `<div style="color:#b91c1c;margin-top:4px">Faltam: ${this.carga.faltam.map((t) => t + ".json").join(", ")}.</div>` : ""}
      <div class="cc-scroll" style="margin-top:8px;max-height:300px"><table class="cc-table"><colgroup><col><col style="width:200px"><col style="width:60px"><col style="width:80px"><col style="width:80px"><col style="width:80px"></colgroup>
      <thead><tr><th>Departamento</th><th>Diretoria</th><th class="is-center">Ativo</th><th class="is-right">C. custo</th><th class="is-right">Planos</th><th class="is-right">Usuários</th></tr></thead><tbody>${linhas}</tbody></table></div>
      <div style="display:flex;gap:8px;margin-top:8px;align-items:center">
        ${this.carga.resultado ? "" : `<button type="button" class="btn btn-primary" onclick="OrionDepartamentosApp.confirmarCarga()">Confirmar importação</button>`}
        <button type="button" class="btn btn-secondary" onclick="OrionDepartamentosApp.fecharCarga()">${this.carga.resultado ? "Fechar" : "Cancelar"}</button>
        <span>${this.esc(this.carga.resultado)}</span>
      </div></div>`;
  },

  htmlLista() {
    const cad = this.cad(), q = String(this.busca || "").trim().toLowerCase();
    const linhas = cad.departamentos.map((d) => {
      const busca = `${d.nome} ${d.diretoria || ""}`.toLowerCase(), on = String(d.id) === String(this.sel), mud = this.mudados && this.mudados.has(String(d.id));
      return `<tr class="is-clicavel${on ? " od-on" : ""}" data-busca="${this.esc(busca)}"${q && busca.indexOf(q) < 0 ? ' style="display:none"' : ""} tabindex="0" onclick="OrionDepartamentosApp.selecionar('${this.esc(d.id)}')" onkeydown="if(event.key==='Enter')OrionDepartamentosApp.selecionar('${this.esc(d.id)}')">
        <td title="${this.esc(d.nome)}">${this.esc(d.nome)}${d.residual ? ' <span class="od-mini">residual</span>' : ""}${d.ativo ? "" : ' <span class="od-mini">inativo</span>'}${mud ? ' <span class="od-mud" title="Alterado e não salvo">●</span>' : ""}<div class="od-mini">${this.esc(d.diretoria || "sem diretoria")}</div></td>
        <td class="is-right">${d.usuarios.length}</td></tr>`;
    }).join("");
    return `<div class="od-esq">
      <input type="search" class="od-busca" placeholder="Buscar departamento ou diretoria" value="${this.esc(this.busca)}" oninput="OrionDepartamentosApp.buscar(this.value)">
      <div class="cc-scroll" id="od-lista" style="max-height:calc(100vh - 290px)"><table class="cc-table is-confortavel"><colgroup><col><col style="width:64px"></colgroup>
      <thead><tr><th>Departamento (${cad.departamentos.length})</th><th class="is-right" title="Pessoas">Pessoas</th></tr></thead>
      <tbody>${linhas || `<tr><td colspan="2" style="text-align:center;padding:30px;white-space:normal">Nenhum departamento. Faça a carga do Órion ou inclua um novo.</td></tr>`}</tbody></table></div></div>`;
  },

  htmlDetalhe() {
    const d = this.dep();
    if (!d) return `<div class="od-dir od-vazio">Escolha um departamento na lista para ver e editar diretoria, pessoas, centros de custo e planos.</div>`;
    const cad = this.cad(), ed = this.podeEditar(), dis = ed ? "" : " disabled";
    const etiq = (campo, cod, nome, alerta) => `<span class="od-tag${alerta ? " is-alerta" : ""}" title="${this.esc(cod + " " + (nome || ""))}"><b>${this.esc(cod)}</b> ${this.esc(nome || (alerta ? "sem nome no cadastro" : ""))}${ed ? `<button type="button" title="Tirar" onclick="OrionDepartamentosApp.tirar('${campo}','${this.esc(cod)}')"><span class="ico-lixeira" aria-hidden="true"></span></button>` : ""}</span>`;
    const pessoas = d.usuarios.map((u) => { const n = this.nomePessoa(u); return `<span class="od-tag" title="${this.esc(u)}">${n ? `<b>${this.esc(n)}</b> <span class="od-mini">${this.esc(u)}</span>` : `<b>${this.esc(u)}</b>${this.pessoas && this.pessoas.length ? ' <span class="od-mini" style="color:#b91c1c">sem cadastro de usuário</span>' : ""}`}${ed ? `<button type="button" title="Tirar" onclick="OrionDepartamentosApp.tirar('usuarios','${this.esc(u)}')"><span class="ico-lixeira" aria-hidden="true"></span></button>` : ""}</span>`; }).join("");
    const sienge = (cad.depara || []).filter((r) => String(r.departamento) === String(d.id));
    const dirs = this.diretorias();
    const bloco = (tit, n, campo, tags, add) => `<div class="od-bloco"><div class="od-bt"><span>${tit} (${n})</span>${ed ? `<span style="display:flex;gap:6px;align-items:flex-end">${add}<button type="button" class="btn btn-outline" style="height:40px" onclick="OrionDepartamentosApp.colar('${campo}')">Colar lista</button></span>` : ""}</div><div class="od-tags">${tags || '<span class="od-mini">Nenhum.</span>'}</div></div>`;
    return `<div class="od-dir">
      <div class="od-cab">
        <label class="od-l" style="flex:1;min-width:220px">Departamento<input${dis} value="${this.esc(d.nome)}" onchange="OrionDepartamentosApp.setCampo('nome', this.value)"></label>
        <label class="od-l" style="width:260px">Diretoria<select${dis} onchange="OrionDepartamentosApp.setDiretoria(this.value)"><option value="">Sem diretoria</option>${dirs.map((x) => `<option${x === d.diretoria ? " selected" : ""}>${this.esc(x)}</option>`).join("")}${ed ? '<option value="__nova">+ Nova diretoria…</option>' : ""}</select></label>
        <label style="display:flex;gap:6px;align-items:center;height:40px;font-size:0.8rem"><input type="checkbox"${dis} ${d.ativo ? "checked" : ""} onchange="OrionDepartamentosApp.setCampo('ativo', this.checked)"> Ativo</label>
      </div>
      ${bloco("Pessoas", d.usuarios.length, "usuarios", pessoas, '<div id="od-add-pes"></div>')}
      ${bloco("Centros de custo", d.ccs.length, "ccs", d.ccs.map((c) => etiq("ccs", c, (cad.nomesCc || {})[c], !(cad.nomesCc || {})[c])).join(""), '<div id="od-add-cc"></div>')}
      ${bloco("Planos financeiros", d.planos.length, "planos", d.planos.map((p) => etiq("planos", p, (cad.nomesPlano || {})[p], !(cad.nomesPlano || {})[p])).join(""), '<div id="od-add-pl"></div>')}
      <div class="od-bloco"><div class="od-bt"><span>Departamentos do Sienge ligados (${sienge.length})</span></div><div class="od-tags">${sienge.map((r) => `<span class="od-tag is-cinza"><b>${this.esc(r.sienge_department_id == null ? "" : r.sienge_department_id)}</b> ${this.esc(r.nome_sienge || "")}</span>`).join("") || '<span class="od-mini">Nenhum: os títulos do Sienge com o mesmo nome do departamento caem aqui; os outros vão para Controladoria.</span>'}</div></div>
      <div class="od-mini" style="margin-top:8px">Regra do Órion: o departamento só orça nos planos listados aqui${cad.produtoPlano.length ? " e, além disso, o plano precisa estar liberado para o centro de custo" : ""}.</div>
    </div>`;
  },

  /** Listas com busca para incluir pessoa, centro e plano (depois de o html estar na tela). */
  ligarInclusao() {
    const d = this.dep(), U = window.MlSelectUnico;
    if (!d || !U || !this.podeEditar()) return;
    const cad = this.cad();
    const por = (o) => Object.keys(o || {}).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
    const pos = [
      ["od-add-pes", "usuarios", "Incluir pessoa", (this.pessoas || []).filter((p) => p.ativo && d.usuarios.indexOf(p.email) < 0).map((p) => ({ id: p.email, label: `${p.nome} · ${p.email}` }))],
      ["od-add-cc", "ccs", "Incluir centro", por(cad.nomesCc).filter((c) => d.ccs.indexOf(c) < 0).map((c) => ({ id: c, label: cad.nomesCc[c] }))],
      ["od-add-pl", "planos", "Incluir plano", por(cad.nomesPlano).filter((p) => d.planos.indexOf(p) < 0).map((p) => ({ id: p, label: cad.nomesPlano[p] }))]
    ];
    pos.forEach(([el, campo, rot, items]) => {
      const box = document.getElementById(el);
      if (!box) return;
      box.innerHTML = U.html({ id: el + "-s", label: rot, items, selectedId: "", largura: "300px" });
      U.bind(el + "-s", { onSelect: (id) => this.incluir(campo, id) });
    });
  },

  render() {
    const root = this.root();
    if (!root) return;
    if (!this.C() || !window.OrionStore) { root.innerHTML = `<div style="padding:12px;color:#991b1b">Arquivos da tela não carregaram. Recarregue a página.</div>`; return; }
    const ed = this.podeEditar();
    const css = `<style>#orion-departamentos-root .od-corpo{display:grid;grid-template-columns:320px 1fr;gap:14px;align-items:start}@media(max-width:1000px){#orion-departamentos-root .od-corpo{grid-template-columns:1fr}}
      .od-busca{width:100%;height:40px;box-sizing:border-box;padding:0 10px;border:1px solid #cbd5e1;border-radius:8px;margin-bottom:8px;font:inherit}
      #od-lista tr.od-on td{background:#e7f6ee!important;color:#0f3d27;font-weight:700}#od-lista td{white-space:normal}
      .od-mini{font-size:.7rem;color:#64748b;font-weight:400}.od-mud{color:#d97706}
      .od-dir{border:1px solid #e2e8f0;border-radius:10px;padding:12px 14px;background:#fff}.od-vazio{color:#64748b;font-size:.82rem;padding:30px}
      .od-cab{display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;margin-bottom:6px}
      .od-l{display:flex;flex-direction:column;gap:4px;font-size:.72rem;font-weight:700;color:#475569}.od-l input,.od-l select{height:40px;box-sizing:border-box;padding:0 10px;border:1px solid #cbd5e1;border-radius:8px;font:inherit;font-weight:400;background:#fff}
      .od-bloco{border-top:1px solid #eef2f0;padding-top:10px;margin-top:10px}.od-bt{display:flex;justify-content:space-between;align-items:flex-end;gap:8px;flex-wrap:wrap;font-weight:800;color:#105436;font-size:.8rem;margin-bottom:6px}
      .od-tags{display:flex;flex-wrap:wrap;gap:6px;max-height:190px;overflow:auto}
      .od-tag{display:inline-flex;align-items:center;gap:4px;border:1px solid #bbf7d0;background:#f0fdf4;border-radius:999px;padding:2px 4px 2px 10px;font-size:.74rem;color:#1c2e24;max-width:100%}
      .od-tag b{color:#105436}.od-tag.is-alerta{border-color:#fecaca;background:#fef2f2}.od-tag.is-alerta b{color:#991b1b}.od-tag.is-cinza{border-color:#e2e8f0;background:#f8fafc;padding-right:10px}
      .od-tag button{border:0;background:none;cursor:pointer;color:#64748b;font-size:.9rem;line-height:1;padding:0 4px}.od-tag button:hover{color:#b91c1c}</style>`;
    root.innerHTML = `${css}
      ${this.alterado ? `<div style="padding:8px 12px;border:1px solid #fde68a;background:#fffbeb;color:#92400e;border-radius:8px;margin-bottom:10px;font-size:0.8rem">Há alterações não salvas${this.mudados && this.mudados.size ? ` em ${this.mudados.size} departamento(s) (marcados com ●)` : ""}. Clique em Salvar para gravar.</div>` : ""}
      <div style="display:flex;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-bottom:12px">
        ${ed ? `<button type="button" class="btn btn-secondary" style="height:40px" onclick="OrionDepartamentosApp.novo()">Incluir departamento</button>` : ""}
        ${ed && this.alterado ? `<button type="button" class="btn btn-secondary" style="height:40px" onclick="OrionDepartamentosApp.carregar()">Descartar alterações</button>` : ""}
        ${ed ? `<button type="button" class="btn btn-primary" style="height:40px" ${this.salvando || !this.alterado ? "disabled" : ""} onclick="OrionDepartamentosApp.salvar()">${this.salvando ? "Salvando..." : "Salvar"}</button>` : ""}
        ${this.ehAdmin() ? `<button type="button" class="btn btn-secondary" style="height:40px" onclick="OrionDepartamentosApp.escolher()">Importar do Órion</button><input type="file" id="od-arquivos" accept=".json" multiple style="display:none" onchange="OrionDepartamentosApp.lerArquivos(this.files)">` : ""}
        <button type="button" class="btn btn-primary cc-atualizar" style="height:40px" ${this.carregando ? "disabled" : ""} onclick="OrionDepartamentosApp.carregar()">Atualizar</button>
      </div>
      ${this.erros.length ? `<div style="padding:10px 14px;border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:8px;margin-bottom:12px">${this.erros.map((e) => this.esc(e)).join("<br>")}</div>` : ""}
      ${this.aviso ? `<div style="padding:10px 14px;border:1px solid #bbf7d0;background:#f0fdf4;color:#166534;border-radius:8px;margin-bottom:12px">${this.esc(this.aviso)}</div>` : ""}
      ${this.htmlCarga()}
      ${!this.dados ? `<div style="text-align:center;padding:40px;color:#64748b;"><div class="spinner" style="margin:0 auto 15px;"></div><p>Carregando...</p></div>` : `<div class="od-corpo">${this.htmlLista()}${this.htmlDetalhe()}</div>`}`;
    this.ligarInclusao();
    if (window.lucide) window.lucide.createIcons();
  }
};

window.OrionDepartamentosApp = OrionDepartamentosApp;
