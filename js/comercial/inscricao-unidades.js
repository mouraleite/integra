/* Localização -> Inscrição imobiliária no Sienge, pelo robô local (05/12/2026).
   O código do imóvel (ex.: 02.0341.0017) foi cadastrado em "Localização" e o certo é "Inscrição imobiliária".
   Não há API para gravar isso, então o robô do Sienge deste computador abre cada unidade e copia o valor.
   A Localização não é alterada. Inscrição já preenchida com outro valor não é mexida (fica como conflito).
   Usa o mesmo robô, pareamento e instalador de Gerar Pagamento (GerarPagamentoApp). */
window.InscricaoUnidades = {
  st: { emps: [], emp: "", unidades: [], filtro: "", rodando: false, andamento: null, msg: "", res: {}, retrato: null, gravando: false, gravacao: null, gravMsg: "" },

  esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  },

  VERSAO_ROBO: 14,

  podeUsar() {
    return typeof window.isCrmSuperAdmin === "function" && window.isCrmSuperAdmin();
  },

  gp() {
    return window.GerarPagamentoApp || null;
  },

  STATUS: {
    alterada: ["Copiada", "ok"],
    ja_estava: ["Já estava certa", "ok"],
    lida: ["Lida (sem gravar)", "lida"],
    conflito: ["Conflito: inscrição diferente", "diverge"],
    sem_localizacao: ["Localização vazia", "neutro"],
    erro: ["Erro", "nao"]
  },

  async abrir() {
    if (!this.podeUsar()) return alert("Só administrador pode usar esta ferramenta.");
    const antigo = document.getElementById("insu-modal");
    if (antigo) antigo.remove();
    const ov = document.createElement("div");
    ov.id = "insu-modal";
    ov.className = "cxr-overlay";
    ov.innerHTML = `<div class="cxr-modal" style="width:min(1100px,96vw);max-height:92vh;display:flex;flex-direction:column">
      <div class="cxr-head"><b>Inscrição imobiliária no Sienge</b><span class="cxr-sub">copia a Localização para a Inscrição imobiliária, pelo robô do Sienge deste computador</span>
        <button type="button" class="tvig-ico" style="margin-left:auto" data-x>✕</button></div>
      <div class="cxr-mcorpo" id="insu-corpo" style="overflow:auto;flex:1"></div>
    </div>`;
    document.body.appendChild(ov);
    ov.querySelector("[data-x]").addEventListener("click", () => {
      if (this.st.rodando && !confirm("O robô continua trabalhando no Sienge. Fechar só esta janela?")) return;
      ov.remove();
    });
    this.pintar();
    this.recuperarGravacao();
    if (!this.st.emps.length) {
      try {
        const lista = await window.SiengeApiService.getEnterprises();
        this.st.emps = (lista || []).map((e) => ({ id: String(e.id), nome: String(e.name || e.commercialName || e.id) }))
          .sort((a, b) => Number(a.id) - Number(b.id));
      } catch (e) {
        this.st.msg = "Não consegui ler os empreendimentos do Sienge: " + ((e && e.message) || e);
      }
      this.pintar();
    }
  },

  async carregarUnidades(id) {
    this.st.emp = id;
    this.st.unidades = [];
    this.st.res = {};
    this.st.teste = "";
    this.st.retrato = null;
    this.st.msg = id ? "Lendo as unidades no Sienge…" : "";
    this.pintar();
    if (!id) return;
    try {
      const todas = [];
      for (let offset = 0, total = 1; offset < total; offset += 200) {
        const r = await window.siengeFetchWithRetry(`/units?enterpriseId=${encodeURIComponent(id)}&limit=200&offset=${offset}`);
        const l = (r && r.results) || [];
        todas.push(...l);
        total = (r && r.resultSetMetadata && r.resultSetMetadata.count) || todas.length;
        if (!l.length) break;
      }
      this.st.unidades = todas.map((u) => ({ id: String(u.id), nome: String(u.name || "").trim(), inscricao: String(u.realEstateRegistration || "").trim() }))
        .filter((u) => u.nome)
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt", { numeric: true }));
      this.st.msg = "";
    } catch (e) {
      this.st.msg = "Não consegui ler as unidades: " + ((e && e.message) || e);
    }
    this.pintar();
  },

  // Teste: a unidade digitada no campo (padrão A-01).
  unidadeTeste() {
    const el = document.getElementById("insu-teste");
    const nome = String((el && el.value) || "").trim();
    const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, "");
    if (el) this.st.teste = nome;
    const u = this.st.unidades.find((x) => norm(x.nome) === norm(nome));
    if (!u && nome) alert(`A unidade ${nome} não existe neste empreendimento. Use um nome da lista (ex.: ${(this.st.unidades[0] || {}).nome || "01-01"}).`);
    return u || null;
  },

  async rodar(modo) {
    const gp = this.gp();
    if (!gp) return alert("O robô do Sienge não está disponível nesta tela.");
    if (this.st.rodando) return;
    const emp = this.st.emps.find((e) => e.id === this.st.emp) || { id: this.st.emp, nome: "" };
    if (!emp.id) return alert("Escolha o empreendimento.");
    let unidades;
    let gravar = false;
    if (modo === "ler1" || modo === "gravar1") {
      const u = this.unidadeTeste();
      if (!u) return document.getElementById("insu-teste") && !document.getElementById("insu-teste").value.trim() ? alert("Digite a unidade do teste.") : undefined;
      unidades = [u];
      gravar = modo === "gravar1";
    } else if (modo === "ler") {
      unidades = this.st.unidades;
    } else {
      // Copiar: só as que a API mostra sem inscrição e que ainda não foram copiadas nesta tela.
      unidades = this.st.unidades.filter((u) => !u.inscricao && !["alterada", "ja_estava"].includes((this.st.res[u.nome] || {}).status));
      gravar = true;
    }
    if (!unidades.length) return alert("Nenhuma unidade para processar (todas já têm inscrição imobiliária).");
    if (gravar && !confirm(`Gravar a Inscrição imobiliária de ${unidades.length} unidade(s) de ${emp.id} ${emp.nome} no Sienge?\n\nO valor vem do campo Localização, que fica como está. Inscrição já preenchida com outro valor não é alterada.`)) return;

    this.st.msg = "Chamando o robô do Sienge deste computador…";
    this.st.retrato = null;
    this.pintar();
    const ok = await this.roboPronto();
    if (!ok) return;
    const r = await gp.roboChamar("/unidades/inscricao", {
      empreendimento: { id: emp.id, nome: emp.nome },
      unidades: unidades.map((u) => ({ id: u.id, nome: u.nome })),
      gravar
    });
    if (!r || !r.ok) {
      this.st.msg = (r && r.erro) || "O robô não aceitou o pedido.";
      this.pintar();
      return;
    }
    this.st.rodando = true;
    this.st.andamento = { total: unidades.length, feitos: [], msg: "Abrindo o Sienge…" };
    this.st.msg = "";
    this.pintar();
    this.acompanhar();
  },

  // Robô ligado e com o passo de unidades. Robô antigo: baixa a atualização.
  async roboPronto() {
    const gp = this.gp();
    let status = null;
    const ler = async () => {
      try {
        const resp = await fetch(gp.ROBO_URL + "/status");
        status = resp.ok ? await resp.json() : null;
      } catch (e) {
        status = null;
      }
      return status;
    };
    if (!(await ler())) {
      gp.abrirProtocoloRobo("ligar");
      for (let i = 0; i < 16 && !status; i++) {
        await new Promise((r) => setTimeout(r, 500));
        await ler();
      }
    }
    if (!status) {
      gp.baixarInstaladorRobo();
      this.st.msg = "O robô do Sienge não está ligado neste computador. Abra o arquivo \"Ligar robo do Sienge\" que foi baixado, espere aparecer LIGADO e clique de novo.";
      this.pintar();
      return false;
    }
    // Versão 7: Unidade escolhida pelo código Sienge na Consulta (opções "4540 - 01-01") (05/12/2026).
    if (!status.unidades || Number(status.versaoUnidades || 0) < this.VERSAO_ROBO) {
      gp.baixarInstaladorRobo();
      this.st.msg = "O robô deste computador ainda não sabe mexer nas unidades. A atualização foi baixada: abra o arquivo \"Ligar robo do Sienge\" (barra de downloads), espere aparecer LIGADO e clique de novo.";
      this.pintar();
      return false;
    }
    return true;
  },

  async acompanhar() {
    const gp = this.gp();
    let token = "";
    try { token = localStorage.getItem(gp.ROBO_TOKEN_KEY) || ""; } catch (e) {}
    let falhas = 0;
    while (this.st.rodando) {
      await new Promise((r) => setTimeout(r, 1500));
      try {
        const resp = await fetch(gp.ROBO_URL + "/andamento", { headers: { "X-Robo-Token": token } });
        if (!resp.ok) throw new Error("HTTP " + resp.status);
        const a = await resp.json();
        falhas = 0;
        if (a.tipo !== "unidades") continue;
        this.st.andamento = a;
        (a.feitos || []).forEach((f) => { this.st.res[f.nome] = f; });
        if (a.fim) {
          this.st.rodando = false;
          this.st.retrato = a.retrato || null;
          this.st.msg = a.erro ? "O robô parou: " + a.erro : "";
          // Copiadas: a inscrição da tela passa a ser a nova.
          this.st.unidades.forEach((u) => {
            const f = this.st.res[u.nome];
            if (f && f.status === "alterada") u.inscricao = f.inscricaoDepois;
          });
        }
      } catch (e) {
        falhas += 1;
        if (falhas >= 20) {
          this.st.rodando = false;
          this.st.msg = "Perdi o contato com o robô do Sienge. Veja a janela do robô e tente de novo.";
        }
      }
      this.pintar();
    }
  },

  /* ---------- Gravar como fazer: a pessoa faz à mão no navegador do robô e cada passo é anotado ---------- */
  CHAVE_GRAVACAO: "robo/gravacao_unidades",

  async gravarComoFazer() {
    const gp = this.gp();
    if (!gp) return alert("O robô do Sienge não está disponível nesta tela.");
    if (this.st.rodando || this.st.gravando) return;
    if (!confirm("Gravar como fazer\n\nO robô abre o Sienge numa janela própria, já com o seu usuário, e grava a tela e cada passo.\n\n1. Abra a unidade (ex.: 10100 / 01-01) pelo lápis.\n2. Copie a Localização (Ctrl+C) e cole na Inscrição imobiliária (Ctrl+V).\n3. Clique em Salvar.\n4. Feche a janela do robô.\n\nTudo o que fizer é real no Sienge. Não digite senha durante a gravação.")) return;
    this.st.gravMsg = "Chamando o robô do Sienge deste computador…";
    this.st.gravacao = null;
    this.pintar();
    if (!(await this.roboPronto())) { this.st.gravMsg = ""; this.pintar(); return; }
    const r = await gp.roboChamar("/gravacao/iniciar", {});
    if (!r || !r.ok) {
      this.st.gravMsg = "";
      this.st.msg = (r && r.erro) || "O robô não abriu a gravação.";
      this.pintar();
      return;
    }
    this.st.gravando = true;
    this.st.gravMsg = "Gravando… faça o processo na janela do robô e feche a janela ao terminar.";
    this.pintar();
    this.acompanharGravacao();
  },

  async acompanharGravacao() {
    const gp = this.gp();
    let token = "";
    try { token = localStorage.getItem(gp.ROBO_TOKEN_KEY) || ""; } catch (e) {}
    let falhas = 0;
    while (this.st.gravando) {
      await new Promise((r) => setTimeout(r, 2000));
      try {
        const resp = await fetch(gp.ROBO_URL + "/gravacao", { headers: { "X-Robo-Token": token } });
        if (!resp.ok) throw new Error("HTTP " + resp.status);
        const g = await resp.json();
        falhas = 0;
        this.st.gravacao = g;
        const n = (g.passos || []).length;
        if (g.erro) this.st.gravMsg = "Erro ao abrir a gravação: " + g.erro;
        else if (g.aberta) this.st.gravMsg = `Gravando… ${n} passo(s) anotado(s). Feche a janela do robô ao terminar.`;
        if (!g.aberta) {
          this.st.gravando = false;
          this.st.gravMsg = `Gravação terminada: ${n} passo(s). Salvando para o ajuste do robô…`;
          this.pintar();
          await this.salvarGravacao(g);
        }
      } catch (e) {
        falhas += 1;
        if (falhas >= 30) {
          this.st.gravando = false;
          this.st.gravMsg = "Perdi o contato com o robô do Sienge durante a gravação.";
        }
      }
      this.pintar();
    }
  },

  // Ao abrir: se o robô tem uma gravação terminada que ainda não chegou ao banco, envia sozinho.
  async recuperarGravacao() {
    const gp = this.gp();
    if (!gp || this.st.gravando) return;
    let token = "";
    try { token = localStorage.getItem(gp.ROBO_TOKEN_KEY) || ""; } catch (e) {}
    if (!token) return;
    try {
      const resp = await fetch(gp.ROBO_URL + "/gravacao", { headers: { "X-Robo-Token": token } });
      if (!resp.ok) return;
      const g = await resp.json();
      if (!g || g.aberta || !(g.passos || []).length) return;
      let enviada = "";
      try { enviada = localStorage.getItem("insu-gravacao-enviada") || ""; } catch (e) {}
      if (enviada && enviada === String(g.inicio || "")) return;
      this.st.gravacao = g;
      this.st.gravMsg = `Achei no robô uma gravação de ${(g.passos || []).length} passo(s) que ainda não tinha sido salva. Salvando…`;
      this.pintar();
      await this.salvarGravacao(g);
      this.pintar();
    } catch (e) {}
  },

  async salvarGravacao(g) {
    const gp = this.gp();
    const dados = {
      gravadoEm: new Date().toISOString(),
      gravadoPor: (gp && gp.emailAtual && gp.emailAtual()) || "",
      empreendimento: this.st.emp,
      unidadeTeste: (document.getElementById("insu-teste") || {}).value || "",
      arquivoNoComputador: g.arquivo || "",
      videoNoComputador: g.video || "",
      inicio: g.inicio || "",
      passos: (g.passos || []).slice(0, 800)
    };
    try {
      if (!window.DadosNucleo || !window.DadosNucleo.trocarConfiguracao) throw new Error("banco indisponível");
      await window.DadosNucleo.trocarConfiguracao(this.CHAVE_GRAVACAO, () => dados);
      try { localStorage.setItem("insu-gravacao-enviada", String(g.inicio || "")); } catch (e) {}
      this.st.gravMsg = `Gravação salva (${dados.passos.length} passo(s)). Avise no chat: "gravei" e eu ajusto o robô a partir dela.` + (g.video ? ` O vídeo ficou neste computador: ${g.video}` : "");
    } catch (e) {
      this.st.gravMsg = "A gravação terminou, mas não consegui salvar no banco (" + ((e && e.message) || e) + "). Use Baixar gravação e mande o arquivo.";
    }
  },

  baixarGravacao() {
    const g = this.st.gravacao;
    if (!g) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(g, null, 2)], { type: "application/json" }));
    a.download = "gravacao-unidades.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
  },

  // Resumo legível de cada passo: "clique em SALVAR", "colou (Ctrl+V) em Inscrição imobiliária: 15-01-01-00".
  passoTexto(p) {
    const a = p.alvo || {};
    const nome = a.rotulo || a.texto || a.ariaLabel || a.title || a.name || a.id || a.tag || "";
    let t = `${p.acao} em ${nome}`;
    if (p.texto) t += `: ${p.texto}`;
    else if (a.valor && /mudou|entrou|colou/.test(p.acao)) t += ` (${a.valor})`;
    return t;
  },

  async parar() {
    const gp = this.gp();
    if (gp) await gp.roboChamar("/unidades/parar", {});
    this.st.msg = "Pedido para parar enviado: o robô termina a unidade atual e para.";
    this.pintar();
  },

  exportar() {
    if (typeof XLSX === "undefined") return alert("A biblioteca do Excel ainda não carregou. Tente de novo.");
    const emp = this.st.emps.find((e) => e.id === this.st.emp) || { id: this.st.emp, nome: "" };
    const rows = this.st.unidades.map((u) => {
      const f = this.st.res[u.nome] || {};
      return {
        "Centro de custo": emp.id,
        Empreendimento: emp.nome,
        Unidade: u.nome,
        "Id Sienge": u.id,
        "Inscrição (API)": u.inscricao,
        "Localização (tela)": f.localizacao || "",
        "Inscrição antes": f.inscricaoAntes || "",
        "Inscrição depois": f.inscricaoDepois || "",
        Situação: f.status ? (this.STATUS[f.status] || [f.status])[0] : "",
        Erro: f.erro || ""
      };
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Unidades");
    XLSX.writeFile(wb, `inscricao-imobiliaria-${emp.id}.xlsx`);
  },

  baixarRetrato() {
    if (!this.st.retrato) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(this.st.retrato, null, 2)], { type: "application/json" }));
    a.download = "robo-tela-unidades.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
  },

  linhasHtml() {
    const s = this.st;
    const termo = String(s.filtro || "").toLowerCase();
    const lista = s.unidades.filter((u) => !termo || u.nome.toLowerCase().includes(termo) || u.inscricao.toLowerCase().includes(termo));
    return lista.slice(0, 1500).map((u) => {
      const f = s.res[u.nome];
      const st = f ? (this.STATUS[f.status] || [f.status, ""]) : null;
      return `<tr><td>${this.esc(u.nome)}</td><td>${this.esc(u.inscricao) || '<span class="insu-muted">vazia</span>'}</td>
        <td>${f ? this.esc(f.localizacao) : ""}</td>
        <td>${st ? `<span class="insu-tag ${st[1]}">${this.esc(st[0])}</span>` : ""}${f && f.status === "conflito" ? ` <span class="insu-muted">(está ${this.esc(f.inscricaoAntes)})</span>` : ""}${f && f.erro ? ` <span class="insu-muted">${this.esc(f.erro)}</span>` : ""}</td></tr>`;
    }).join("");
  },

  filtrar(v) {
    this.st.filtro = v;
    const tb = document.getElementById("insu-tbody");
    if (tb) tb.innerHTML = this.linhasHtml();
  },

  pintar() {
    const box = document.getElementById("insu-corpo");
    if (!box) return;
    const s = this.st;
    const a = s.andamento;
    const feitos = a && a.feitos ? a.feitos.length : 0;
    const pct = a && a.total ? Math.round((feitos / a.total) * 100) : 0;
    const cont = {};
    Object.values(s.res).forEach((f) => { cont[f.status] = (cont[f.status] || 0) + 1; });
    const semInsc = s.unidades.filter((u) => !u.inscricao).length;
    const dis = s.rodando || !s.emp || !s.unidades.length ? "disabled" : "";
    box.innerHTML = `
      <style>
        #insu-modal .insu-tag { display:inline-block; padding:2px 8px; border-radius:999px; font-size:.7rem; font-weight:700; white-space:nowrap; }
        #insu-modal .ok { background:#dcfce7; color:#166534; } #insu-modal .diverge { background:#ffedd5; color:#c2410c; }
        #insu-modal .nao { background:#fee2e2; color:#b91c1c; } #insu-modal .lida { background:#dbeafe; color:#1d4ed8; }
        #insu-modal .neutro { background:#e2e8f0; color:#334155; } #insu-modal .insu-muted { color:#64748b; font-size:.72rem; }
      </style>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-bottom:10px">
        <label class="dmw-rot" style="min-width:320px;flex:1">Empreendimento
          <select class="cem-campo" ${s.rodando ? "disabled" : ""} onchange="InscricaoUnidades.carregarUnidades(this.value)">
            <option value="">${s.emps.length ? "Escolha o empreendimento" : "Carregando…"}</option>
            ${s.emps.map((e) => `<option value="${this.esc(e.id)}"${e.id === s.emp ? " selected" : ""}>${this.esc(e.id)} - ${this.esc(e.nome)}</option>`).join("")}
          </select></label>
        <label class="dmw-rot" style="width:120px">Unidade teste<input id="insu-teste" class="cem-campo" value="${this.esc(s.teste || (s.unidades[0] && s.unidades[0].nome) || "")}"></label>
        <button type="button" class="btn btn-secondary btn-sm" ${dis} onclick="InscricaoUnidades.rodar('ler1')" title="Abre a unidade no Sienge e só lê a Localização e a Inscrição">Ler 1 unidade</button>
        <button type="button" class="btn btn-secondary btn-sm" ${dis} onclick="InscricaoUnidades.rodar('gravar1')">Testar gravação em 1</button>
        <button type="button" class="btn btn-sm" style="background:#dc2626;color:#fff;border-color:#dc2626" ${s.rodando || s.gravando ? "disabled" : ""} onclick="InscricaoUnidades.gravarComoFazer()" title="Você faz o processo à mão na janela do robô e ele grava a tela e cada passo, para o robô repetir igual">● Gravar como fazer</button>
        <button type="button" class="btn btn-secondary btn-sm" ${dis} onclick="InscricaoUnidades.rodar('ler')" title="Só lê todas, sem gravar">Ler todas</button>
        <button type="button" class="btn btn-primary btn-sm" ${dis} onclick="InscricaoUnidades.rodar('copiar')">Copiar nas ${semInsc} sem inscrição</button>
        ${s.rodando ? `<button type="button" class="btn btn-cancel btn-sm" onclick="InscricaoUnidades.parar()">Parar</button>` : ""}
        <button type="button" class="btn btn-excel btn-sm" ${s.unidades.length ? "" : "disabled"} onclick="InscricaoUnidades.exportar()">Excel</button>
      </div>
      <p class="cxr-sub" style="margin:0 0 8px">Comece por <b>Ler 1 unidade</b> e <b>Testar gravação em 1</b> e confira no Sienge. O robô entra no Sienge com o seu usuário (se a Microsoft pedir a senha, digite na janela do robô) e abre cada unidade direto no Cadastro. A Localização não é alterada; inscrição já preenchida com outro valor fica como conflito.</p>
      ${s.msg ? `<div style="background:#fef2f2;border:1px solid #fecaca;color:#b91c1c;border-radius:6px;padding:6px 10px;font-size:.8rem;margin-bottom:8px">${this.esc(s.msg)}</div>` : ""}
      ${s.rodando || (a && a.fim) ? `<div class="ml-load" style="padding:8px 0">
          ${s.rodando ? '<div class="loading-spinner"></div>' : ""}
          <div class="loading-status-text">${this.esc((a && a.msg) || "")}</div>
          <div class="ml-load-track"><div class="loading-progress-bar" style="width:${pct}%"></div></div>
          <div class="loading-time-text">${feitos} de ${(a && a.total) || 0} · ${pct}%</div>
        </div>
        ${a && a.log && a.log.length ? `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:6px 10px;margin-bottom:8px;font:12px/1.45 Consolas,monospace;color:#334155;max-height:120px;overflow:auto">${a.log.slice(-8).map((l) => this.esc(l)).join("<br>")}</div>` : ""}` : ""}
      ${Object.keys(cont).length ? `<div class="cxr-sub" style="margin:4px 0 8px">${Object.entries(cont).map(([k, n]) => `${this.esc((this.STATUS[k] || [k])[0])}: <b>${n}</b>`).join(" · ")}</div>` : ""}
      ${s.gravMsg || s.gravacao ? `<div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:6px;padding:8px 10px;margin-bottom:8px;font-size:.8rem;color:#7c2d12">
          ${s.gravando ? '<span style="color:#dc2626;font-weight:800">● </span>' : ""}${this.esc(s.gravMsg || "")}
          ${s.gravacao && (s.gravacao.passos || []).length ? `${s.gravando ? "" : ` <button type="button" class="btn btn-secondary btn-sm" onclick="InscricaoUnidades.baixarGravacao()">Baixar gravação</button>`}
            <ol style="margin:6px 0 0 18px;max-height:160px;overflow:auto;font:12px/1.45 Consolas,monospace;color:#334155">${s.gravacao.passos.slice(-40).map((p) => `<li>${this.esc(this.passoTexto(p))}</li>`).join("")}</ol>` : ""}
        </div>` : ""}
      ${s.retrato ? `<div class="cxr-sub" style="margin-bottom:8px">O robô guardou um retrato da tela do Sienge onde travou (${this.esc(s.retrato.arquivo || "")}). <button type="button" class="btn btn-secondary btn-sm" onclick="InscricaoUnidades.baixarRetrato()">Baixar retrato</button> e mande para ajustar o passo.</div>` : ""}
      ${s.unidades.length ? `<input type="search" class="cem-campo" placeholder="Filtrar unidade ou inscrição" value="${this.esc(s.filtro)}" oninput="InscricaoUnidades.filtrar(this.value)" style="margin-bottom:6px;width:280px">
        <div class="cxr-sub" style="margin-bottom:4px">${s.unidades.length} unidade(s) · ${semInsc} sem inscrição imobiliária na API</div>
        <table class="data-table" style="width:100%;font-size:.8rem"><thead><tr><th>Unidade</th><th>Inscrição imobiliária (API)</th><th>Localização (lida pelo robô)</th><th>Situação</th></tr></thead><tbody id="insu-tbody">${this.linhasHtml()}</tbody></table>` : ""}`;
  }
};
