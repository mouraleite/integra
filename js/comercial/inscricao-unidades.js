/* Inscrição imobiliária das unidades a partir do Relatório de Unidades do Sienge (05/12/2026).
   O código do imóvel foi cadastrado em "Localização" no Sienge, e a API não traz a Inscrição imobiliária
   (realEstateRegistration) da maior parte das unidades. Em vez do robô, a pessoa sobe o Excel do
   Relatório de Unidades (Sienge, página 811, Seleção "por Empreendimento") e o Integra guarda, por
   empreendimento e unidade, a Localização. Onde a API não tiver a inscrição, o Integra usa esta base
   (ficha do cliente: "Inscrição municipal").
   Base no banco: configuracoes, chave "base/inscricao_imobiliaria" (com "/": não entra na carga inicial).
   { atualizadoEm, por, arquivo, total, empreendimentos: { "10400": { nome, unidades: { "A-01": "02516" } } } } */
window.InscricaoUnidades = {
  CHAVE: "base/inscricao_imobiliaria",
  LINK_RELATORIO: "https://mouraleite.sienge.com.br/sienge/8/index.html#/common/page/811",
  st: { base: null, carregando: false, msg: "", erro: "", previa: null, filtro: "" },
  _prom: null,

  esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  },

  podeUsar() {
    return typeof window.isCrmSuperAdmin === "function" && window.isCrmSuperAdmin();
  },

  chaveUnidade(u) {
    return String(u == null ? "" : u).trim().toUpperCase().replace(/\s+/g, "");
  },

  lerValor(v) {
    if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
    return v && typeof v === "object" && v.empreendimentos ? v : null;
  },

  /* ---------- Leitura da base (uma vez por sessão) ---------- */
  carregarBase(forcar) {
    if (this._prom && !forcar) return this._prom;
    this._prom = (async () => {
      const N = window.DadosNucleo;
      if (!N || typeof N.lerConfiguracao !== "function") return null;
      this.st.base = this.lerValor(await N.lerConfiguracao(this.CHAVE));
      return this.st.base;
    })().catch((e) => {
      console.warn("[Inscrição imobiliária] base", e);
      this._prom = null;
      return null;
    });
    return this._prom;
  },

  // Inscrição pela base do relatório (Localização do Sienge). "" quando não há.
  async buscar(empreendimentoId, unidade) {
    const base = await this.carregarBase();
    const emp = base && base.empreendimentos[String(empreendimentoId || "").trim()];
    if (!emp || !emp.unidades) return "";
    // Só letras, números e . - / (o valor vai para a tela da ficha).
    return String(emp.unidades[this.chaveUnidade(unidade)] || "").replace(/[^\w.\-\/ ]/g, "").trim();
  },

  /* ---------- Cruzamento com a SCOD (inscrição → empreendimento e unidade do Sienge) ---------- */
  // Compara sem pontuação, espaços e zeros à esquerda: "02516" = "2516", "27-L0-10-00" = "27L01000".
  normInscricao(v) {
    return String(v == null ? "" : v).toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^0+/, "");
  },

  // Índices montados uma vez por base: inscrição → [{ empId, empNome, unidade }] e unidades por empreendimento.
  indice() {
    const base = this.st.base;
    if (!base) return null;
    if (this._idx && this._idx.base === base) return this._idx;
    const porInscricao = new Map();
    Object.entries(base.empreendimentos || {}).forEach(([empId, emp]) => {
      Object.entries((emp && emp.unidades) || {}).forEach(([unidade, insc]) => {
        const k = this.normInscricao(insc);
        if (!k) return;
        if (!porInscricao.has(k)) porInscricao.set(k, []);
        porInscricao.get(k).push({ empId, empNome: emp.nome || "", unidade });
      });
    });
    this._idx = { base, porInscricao };
    return this._idx;
  },

  // Nome do empreendimento sem o código e sem acento, para comparar com o grupo da SCOD.
  dobrar(s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/^\s*\d+\s*-\s*/, "").replace(/[^A-Z0-9]+/g, " ").trim();
  },

  /* Acha a unidade do Sienge de um imóvel da SCOD. Primeiro pela inscrição; se não achar, pelo
     empreendimento (nome parecido com o grupo/centro de custo) + quadra e lote ("A" + "1" → "A-01").
     Devolve { empId, empNome, unidade, por: "inscrição" | "quadra/lote", ambiguo } ou null. */
  cruzarScod(im) {
    const idx = this.indice();
    if (!idx) return null;
    const k = this.normInscricao(im && im.inscricao);
    const achados = k ? idx.porInscricao.get(k) : null;
    if (achados && achados.length) return Object.assign({ por: "inscrição", ambiguo: achados.length > 1 }, achados[0]);
    const grupo = this.dobrar((im && (im.grupo || im.centro_de_custo)) || "");
    const q = String((im && im.quadra) || "").trim().toUpperCase();
    const l = String((im && im.lote) || "").trim().toUpperCase();
    if (!grupo || !l) return null;
    const emps = Object.entries(idx.base.empreendimentos || {}).filter(([, e]) => {
      const n = this.dobrar(e && e.nome);
      return n && (n === grupo || n.includes(grupo) || grupo.includes(n));
    });
    if (emps.length !== 1) return null;
    const [empId, emp] = emps[0];
    const pad = (x) => (/^\d+$/.test(x) ? x.padStart(2, "0") : x);
    const tentativas = q ? [q + "-" + pad(l), pad(q) + "-" + pad(l), q + "-" + l, q + l] : [pad(l), l];
    const unidade = tentativas.map((t) => this.chaveUnidade(t)).find((t) => emp.unidades && emp.unidades[t] != null);
    return unidade ? { empId, empNome: emp.nome || "", unidade, por: "quadra/lote", ambiguo: false } : null;
  },

  /* ---------- Leitura do Excel do Relatório de Unidades ---------- */
  // Blocos: linha "Empreendimento" (col. A) com "10400 - NOME" mais à direita; linha de cabeçalho com "Unidade"
  // e "Localização"; linhas das unidades até "Totais do Empreendimento".
  lerPlanilha(linhas) {
    const txt = (v) => String(v == null ? "" : v).trim();
    const sem = (v) => txt(v).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const emps = {};
    let emp = null;
    let colL = -1;
    let total = 0;
    for (const row of linhas) {
      if (!row || !row.length) continue;
      const a = sem(row[0]);
      if (a === "empreendimento") {
        const valor = row.slice(1).map(txt).find(Boolean) || "";
        const m = valor.match(/^(\d+)\s*-\s*(.*)$/);
        emp = m ? { id: m[1], nome: m[2].trim() } : null;
        colL = -1;
        if (emp && !emps[emp.id]) emps[emp.id] = { nome: emp.nome, unidades: {} };
        continue;
      }
      if (a === "unidade") {
        colL = row.findIndex((c) => sem(c) === "localizacao");
        continue;
      }
      if (a.indexOf("totais") === 0) { colL = -1; continue; }
      if (!emp || colL < 0 || !a) continue;
      const unidade = this.chaveUnidade(row[0]);
      const loc = txt(row[colL]);
      if (!unidade || !loc) continue;
      if (!emps[emp.id].unidades[unidade]) total += 1;
      emps[emp.id].unidades[unidade] = loc;
    }
    Object.keys(emps).forEach((k) => { if (!Object.keys(emps[k].unidades).length) delete emps[k]; });
    return { empreendimentos: emps, total };
  },

  async escolherArquivo(input) {
    const arq = input && input.files && input.files[0];
    if (!arq) return;
    if (typeof XLSX === "undefined") { alert("A biblioteca do Excel ainda não carregou. Tente de novo."); return; }
    this.st.erro = "";
    this.st.msg = "Lendo " + arq.name + "…";
    this.st.previa = null;
    this.pintar();
    try {
      const wb = XLSX.read(await arq.arrayBuffer(), { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      // raw: false mantém a Localização como o texto do Sienge (ex.: "02516", com o zero).
      const linhas = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" });
      const r = this.lerPlanilha(linhas);
      if (!r.total) throw new Error("Não achei unidades com Localização. Confira se é o Relatório de Unidades do Sienge, Seleção \"por Empreendimento\".");
      this.st.previa = { arquivo: arq.name, ...r };
      this.st.msg = "";
    } catch (e) {
      this.st.msg = "";
      this.st.erro = (e && e.message) || String(e);
    }
    input.value = "";
    this.pintar();
  },

  async salvar() {
    const p = this.st.previa;
    if (!p) return;
    const N = window.DadosNucleo;
    if (!N || typeof N.trocarConfiguracao !== "function") { this.st.erro = "Banco indisponível. Recarregue a página."; this.pintar(); return; }
    const gp = window.GerarPagamentoApp;
    const por = (gp && typeof gp.emailAtual === "function" && gp.emailAtual()) || "";
    this.st.msg = "Salvando a base…";
    this.st.erro = "";
    this.pintar();
    try {
      // Empreendimento que veio no arquivo é trocado inteiro; os outros da base ficam.
      let novo = null;
      await N.trocarConfiguracao(this.CHAVE, (atual) => {
        const a = this.lerValor(atual);
        const emps = Object.assign({}, (a && a.empreendimentos) || {}, p.empreendimentos);
        const total = Object.values(emps).reduce((s, e) => s + Object.keys(e.unidades || {}).length, 0);
        novo = { atualizadoEm: new Date().toISOString(), por, arquivo: p.arquivo, total, empreendimentos: emps };
        return novo;
      });
      this.st.base = novo;
      this._prom = Promise.resolve(novo);
      if (window.ScodApp && typeof window.ScodApp.recruzarSienge === "function") { try { window.ScodApp.recruzarSienge(); } catch (e) {} }
      this.st.previa = null;
      this.st.msg = `Base salva: ${p.total} unidade(s) de ${Object.keys(p.empreendimentos).length} empreendimento(s) do arquivo. A ficha do cliente já usa a base onde a API não tem a inscrição.`;
    } catch (e) {
      this.st.msg = "";
      this.st.erro = "Não consegui salvar: " + ((e && e.message) || e);
    }
    this.pintar();
  },

  /* ---------- Tela ---------- */
  async abrir() {
    if (!this.podeUsar()) return alert("Só administrador pode usar esta ferramenta.");
    const antigo = document.getElementById("insu-modal");
    if (antigo) antigo.remove();
    const ov = document.createElement("div");
    ov.id = "insu-modal";
    ov.className = "cxr-overlay";
    ov.innerHTML = `<div class="cxr-modal" style="width:min(980px,96vw);max-height:92vh;display:flex;flex-direction:column">
      <div class="cxr-head"><b>Inscrição imobiliária (base do Sienge)</b><span class="cxr-sub">Relatório de Unidades do Sienge, usado quando a API não traz a inscrição</span>
        <button type="button" class="tvig-ico" style="margin-left:auto" data-x>✕</button></div>
      <div class="cxr-mcorpo" id="insu-corpo" style="overflow:auto;flex:1"></div>
    </div>`;
    document.body.appendChild(ov);
    ov.querySelector("[data-x]").addEventListener("click", () => ov.remove());
    this.st.msg = "";
    this.st.erro = "";
    this.st.previa = null;
    this.st.carregando = true;
    this.pintar();
    await this.carregarBase(true);
    this.st.carregando = false;
    this.pintar();
  },

  cancelarPrevia() {
    this.st.previa = null;
    this.pintar();
  },

  filtrar(v) {
    this.st.filtro = v;
    const tb = document.getElementById("insu-tbody");
    if (tb) tb.innerHTML = this.linhasHtml();
  },

  linhasHtml() {
    const base = this.st.base;
    if (!base) return "";
    const termo = String(this.st.filtro || "").trim().toUpperCase();
    const linhas = [];
    Object.keys(base.empreendimentos).sort((a, b) => Number(a) - Number(b)).forEach((id) => {
      const e = base.empreendimentos[id];
      Object.keys(e.unidades || {}).forEach((u) => {
        if (linhas.length >= 300) return;
        if (termo && `${id} ${e.nome} ${u} ${e.unidades[u]}`.toUpperCase().indexOf(termo) < 0) return;
        linhas.push(`<tr><td>${this.esc(id)} - ${this.esc(e.nome)}</td><td>${this.esc(u)}</td><td class="ccom-td-id">${this.esc(e.unidades[u])}</td></tr>`);
      });
    });
    return linhas.join("") || `<tr><td colspan="3" class="insu-muted">Nada encontrado.</td></tr>`;
  },

  pintar() {
    const box = document.getElementById("insu-corpo");
    if (!box) return;
    const s = this.st;
    const b = s.base;
    const quando = b && b.atualizadoEm ? new Date(b.atualizadoEm).toLocaleString("pt-BR") : "";
    const p = s.previa;
    const idsPrevia = p ? Object.keys(p.empreendimentos) : [];
    box.innerHTML = `
      <style>
        #insu-modal .insu-passos { margin:0; padding:12px 14px 12px 32px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; font-size:.84rem; color:#1e293b; line-height:1.7; }
        #insu-modal .insu-passos a { color:#105436; font-weight:700; }
        #insu-modal .insu-caixa { margin-top:12px; padding:12px 14px; border:1px dashed #94bd9b; border-radius:10px; background:#f0f7f3; display:flex; gap:12px; align-items:center; flex-wrap:wrap; }
        #insu-modal .insu-muted { color:#64748b; font-size:.78rem; }
        #insu-modal .insu-ok { background:#dcfce7; border:1px solid #bbf7d0; color:#166534; border-radius:8px; padding:8px 10px; font-size:.82rem; margin-top:10px; }
        #insu-modal .insu-prev { background:#fff7ed; border:1px solid #fed7aa; color:#7c2d12; border-radius:8px; padding:10px 12px; font-size:.82rem; margin-top:10px; }
        #insu-modal .insu-erro { background:#fef2f2; border:1px solid #fecaca; color:#b91c1c; border-radius:8px; padding:8px 10px; font-size:.82rem; margin-top:10px; }
      </style>
      <h4 style="margin:0 0 8px;font-size:.9rem;color:#105436">Como gerar o arquivo no Sienge</h4>
      <ol class="insu-passos">
        <li>Abra o <a href="${this.LINK_RELATORIO}" target="_blank" rel="noopener">Relatório de Unidades no Sienge</a> (página 811).</li>
        <li>Em <b>Seleção</b>, escolha <b>por Empreendimento</b>. Deixe Empresa e Empreendimento em branco para trazer todos (ou escolha um).</li>
        <li>Deixe marcadas todas as opções de Estoque comercial, Estoque legal e Estoque de obra.</li>
        <li>Gere o relatório em <b>Excel</b> e suba o arquivo aqui embaixo.</li>
      </ol>
      <p class="insu-muted" style="margin:6px 0 0">O Integra guarda a coluna <b>Localização</b> de cada unidade e usa como inscrição imobiliária onde a API do Sienge não tiver a inscrição (ficha do cliente, campo Inscrição municipal). Subir de novo atualiza os empreendimentos que vierem no arquivo; os outros continuam como estão.</p>
      <div class="insu-caixa">
        <label class="btn btn-primary btn-sm" style="cursor:pointer;margin:0"><input type="file" accept=".xlsx,.xls" style="display:none" onchange="InscricaoUnidades.escolherArquivo(this)">Escolher o Excel do relatório</label>
        <span class="insu-muted">${s.carregando ? "Lendo a base salva…" : b ? `Base atual: <b>${this.esc(b.total)}</b> unidade(s) de <b>${Object.keys(b.empreendimentos).length}</b> empreendimento(s) · atualizada em ${this.esc(quando)}${b.por ? " por " + this.esc(b.por) : ""}${b.arquivo ? " · " + this.esc(b.arquivo) : ""}` : "Nenhuma base salva ainda."}</span>
      </div>
      ${s.msg ? `<div class="insu-ok">${this.esc(s.msg)}</div>` : ""}
      ${s.erro ? `<div class="insu-erro">${this.esc(s.erro)}</div>` : ""}
      ${p ? `<div class="insu-prev">
          <b>${this.esc(p.arquivo)}</b>: ${p.total} unidade(s) com Localização em ${idsPrevia.length} empreendimento(s)
          (${idsPrevia.slice(0, 10).map((id) => this.esc(id)).join(", ")}${idsPrevia.length > 10 ? "…" : ""}).
          <div style="margin-top:8px;display:flex;gap:8px"><button type="button" class="btn btn-primary btn-sm" onclick="InscricaoUnidades.salvar()">Salvar base</button>
          <button type="button" class="btn btn-secondary btn-sm" onclick="InscricaoUnidades.cancelarPrevia()">Cancelar</button></div>
        </div>` : ""}
      ${b ? `<div style="margin-top:14px">
          <input type="search" class="cem-campo" placeholder="Buscar empreendimento, unidade ou inscrição" value="${this.esc(s.filtro)}" oninput="InscricaoUnidades.filtrar(this.value)" style="width:320px;margin-bottom:6px">
          <span class="insu-muted">mostra até 300 linhas</span>
          <table class="data-table" style="width:100%;font-size:.8rem"><thead><tr><th>Empreendimento</th><th>Unidade</th><th>Inscrição imobiliária (Localização)</th></tr></thead><tbody id="insu-tbody">${this.linhasHtml()}</tbody></table>
        </div>` : ""}`;
  }
};
