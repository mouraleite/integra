/* Envio de relatórios da cobrança por e-mail (Configurações > Envio de relatórios), 01/12/2026.
   - Cada relatório do catálogo guarda o último arquivo gerado no Integra (Supabase Storage) e a configuração do envio
     em config/<doc>: liga/desliga, dia da semana, destinatários, template (assunto e mensagem) e o último envio.
   - O batimento das 7h (servidor) envia, no dia da semana escolhido, o último arquivo salvo de cada relatório ligado.
   - O Relatório de início de contratos também abre um texto-resumo (estilo do sprint diário) para copiar. */
const RelatorioInicioSemanal = {
  COL: "config",
  PASTA: "relatorios/",
  CATALOGO: [
    { id: "inicio_contratos", doc: "relatorio_inicio_contratos", nome: "Relatório de início de contratos", tipo: "PDF",
      origem: "salvo sempre que alguém gera o Relatório de início de contratos (0% pago e entrada Webro)", resumo: true }
  ],
  DIAS: ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"],
  ASSUNTO_PADRAO: "{relatorio} · {data}",
  MENSAGEM_PADRAO: "Bom dia,\n\nSegue o {relatorio}, gerado em {gerado_em}.\n\n{resumo}",
  cfgs: {},
  rascunho: {},

  esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  item(id) { return this.CATALOGO.find((c) => c.id === id); },

  dataHora(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso).slice(0, 10).split("-").reverse().join("/");
    return d.toLocaleDateString("pt-BR") + " às " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  },

  async ler(id) {
    const it = this.item(id);
    if (!it || !window.DadosNucleo || typeof window.DadosNucleo.lerConfig !== "function") return {};
    try {
      const snap = await window.DadosNucleo.lerConfig(it.doc, this.COL);
      const ok = snap && (typeof snap.exists === "function" ? snap.exists() : snap.exists);
      this.cfgs[id] = ok ? (snap.data() || {}) : {};
    } catch (e) {
      this.cfgs[id] = this.cfgs[id] || {};
    }
    return this.cfgs[id];
  },

  async gravar(id, parcial) {
    const it = this.item(id);
    if (!it || !window.DadosNucleo) throw new Error("Banco indisponível.");
    await window.DadosNucleo.gravarConfig(it.doc, parcial, { merge: true }, this.COL);
    this.cfgs[id] = Object.assign({}, this.cfgs[id] || {}, parcial);
  },

  /** Guarda o arquivo gerado como o último do relatório (usado no envio). */
  async salvarArquivo(id, blob, nome, texto, geradoEm) {
    const A = window.ArquivosIntegra;
    if (!A || typeof A.ref !== "function" || !blob || !this.item(id)) return;
    const caminho = this.PASTA + id + "/" + nome;
    const r = A.ref(window.firebaseStorage, caminho);
    const tipo = blob.type || (/\.pdf$/i.test(nome) ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    await A.uploadBytes(r, blob, { contentType: tipo });
    const u = (typeof window.crmUsuarioAcesso === "function" && window.crmUsuarioAcesso()) || {};
    const parcial = {
      arquivo: {
        chave: typeof A.chave === "function" ? A.chave(caminho) : caminho,
        caminho: caminho,
        nome: nome,
        contentType: tipo,
        geradoEm: geradoEm || new Date().toISOString(),
        geradoPor: String(u.name || u.nome || u.email || "")
      }
    };
    if (texto != null) parcial.texto = String(texto || "");
    await this.gravar(id, parcial);
    this.pintarConfig();
  },

  /** Chamado no clique de gerar: pede a área de transferência na hora (com o texto "a caminho"). */
  reservarCopia() {
    this._copia = null;
    try {
      if (!(navigator.clipboard && typeof navigator.clipboard.write === "function" && typeof window.ClipboardItem === "function")) return;
      let resolver, rejeitar;
      const conteudo = new Promise((res, rej) => { resolver = res; rejeitar = rej; });
      const escrita = navigator.clipboard.write([new ClipboardItem({ "text/plain": conteudo })]);
      this._copia = { resolver, rejeitar, escrita };
      escrita.catch(() => {});
    } catch (e) { this._copia = null; }
  },

  cancelarCopia() {
    if (this._copia) { try { this._copia.rejeitar(new Error("cancelado")); } catch (e) {} }
    this._copia = null;
  },

  /** Copia o texto-resumo para a área de transferência (como o Sprint diário), sem pop-up. */
  async copiarTexto(texto) {
    let ok = false;
    const reserva = this._copia;
    this._copia = null;
    if (reserva) {
      try { reserva.resolver(new Blob([texto], { type: "text/plain" })); await reserva.escrita; ok = true; } catch (e) {}
    }
    if (!ok) { try { await navigator.clipboard.writeText(texto); ok = true; } catch (e) {} }
    if (!ok) {
      const t = document.createElement("textarea");
      t.value = texto;
      t.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
      document.body.appendChild(t);
      t.select();
      try { ok = document.execCommand("copy"); } catch (e) {}
      t.remove();
    }
    if (!ok) return this.avisoCopiar(texto);
    if (window.showToast) window.showToast("Resumo copiado. Cole no Teams com Ctrl+V.", "success");
  },

  /** Último recurso (navegador recusou copiar sozinho): um aviso pequeno no canto com o botão Copiar, sem pop-up. */
  avisoCopiar(texto) {
    const antigo = document.getElementById("ric-copiar-aviso");
    if (antigo) antigo.remove();
    const el = document.createElement("div");
    el.id = "ric-copiar-aviso";
    el.style.cssText = "position:fixed;right:18px;bottom:18px;z-index:2147482975;background:#105436;color:#fff;border-radius:10px;padding:10px 12px;display:flex;align-items:center;gap:10px;box-shadow:0 10px 24px rgba(0,0,0,.2);font-size:.85rem;";
    el.innerHTML = '<span>Relatório gerado. Clique para copiar o resumo.</span><button type="button" class="btn" style="height:32px;background:#fff;color:#105436;font-weight:700;">Copiar resumo</button>';
    document.body.appendChild(el);
    el.querySelector("button").addEventListener("click", async () => {
      let ok = false;
      try { await navigator.clipboard.writeText(texto); ok = true; } catch (e) {}
      el.remove();
      if (window.showToast) window.showToast(ok ? "Resumo copiado. Cole no Teams com Ctrl+V." : "Não consegui copiar.", ok ? "success" : "error");
    });
    setTimeout(() => { if (el.parentNode) el.remove(); }, 60000);
  },

  /** Pop-up com o texto-resumo e o botão Copiar (reserva, quando não dá para copiar direto). */
  mostrarTexto(texto) {
    const antigo = document.getElementById("ric-texto-pop");
    if (antigo) antigo.remove();
    const pop = document.createElement("div");
    pop.id = "ric-texto-pop";
    pop.setAttribute("role", "dialog");
    pop.style.cssText = "position:fixed;inset:0;z-index:2147482975;display:flex;align-items:center;justify-content:center;background:rgba(12,41,29,0.55);padding:16px;";
    pop.innerHTML = `<div style="background:#fff;border-radius:12px;width:100%;max-width:680px;max-height:90vh;display:flex;flex-direction:column;box-shadow:0 18px 40px rgba(0,0,0,0.22);">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 18px 0;">
          <h2 style="margin:0;font-size:1.05rem;color:#105436;">Resumo do relatório de início de contratos</h2>
          <button type="button" class="btn btn-fechar" id="ric-texto-fechar">Fechar</button>
        </div>
        <p style="margin:6px 18px 0;color:#64748b;font-size:0.8rem;">Texto pronto para colar no Teams ou no WhatsApp. O PDF foi baixado e ficou salvo para o envio por e-mail.</p>
        <textarea id="ric-texto" readonly style="margin:10px 18px 0;min-height:340px;flex:1;border:1px solid #cbd5e1;border-radius:8px;padding:10px 12px;font-family:inherit;font-size:0.85rem;line-height:1.45;resize:vertical;color:#1e293b;">${this.esc(texto)}</textarea>
        <div style="display:flex;justify-content:flex-end;padding:12px 18px 16px;">
          <button type="button" class="btn btn-primary" id="ric-texto-copiar" style="height:38px;display:inline-flex;align-items:center;gap:6px;"><i data-lucide="copy" style="width:15px;height:15px;"></i> Copiar texto</button>
        </div>
      </div>`;
    document.body.appendChild(pop);
    if (window.lucide) lucide.createIcons();
    pop.querySelector("#ric-texto-fechar").addEventListener("click", () => pop.remove());
    pop.querySelector("#ric-texto-copiar").addEventListener("click", async () => {
      const t = pop.querySelector("#ric-texto");
      try { await navigator.clipboard.writeText(t.value); }
      catch (e) { t.select(); try { document.execCommand("copy"); } catch (e2) {} }
      if (window.showToast) window.showToast("Texto copiado.", "success");
    });
  },

  // ---------- Configuração (Configurações > Envio de relatórios) ----------
  emailValido(s) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || "").trim());
  },

  /** Estado em edição do cartão (destinatários e template) antes de salvar. */
  rasc(id) {
    if (!this.rascunho[id]) {
      const c = this.cfgs[id] || {};
      this.rascunho[id] = {
        destinatarios: Array.isArray(c.destinatarios) ? c.destinatarios.slice() : [],
        assunto: c.assunto != null ? c.assunto : this.ASSUNTO_PADRAO,
        mensagem: c.mensagem != null ? c.mensagem : this.MENSAGEM_PADRAO,
        diaSemana: c.diaSemana != null ? Number(c.diaSemana) : 1
      };
    }
    return this.rascunho[id];
  },

  adicionarEmail(id) {
    const el = document.getElementById("renv-novo-" + id);
    const lista = String((el && el.value) || "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (!lista.length) return;
    const ruins = lista.filter((e) => !this.emailValido(e));
    if (ruins.length) { alert("E-mail inválido: " + ruins.join(", ")); return; }
    const r = this.rasc(id);
    lista.forEach((e) => { if (r.destinatarios.indexOf(e) < 0) r.destinatarios.push(e); });
    this.pintarConfig().then(() => {
      const novo = document.getElementById("renv-novo-" + id);
      if (novo) novo.focus();
    });
  },

  removerEmail(id, email) {
    const r = this.rasc(id);
    r.destinatarios = r.destinatarios.filter((e) => e !== email);
    this.pintarConfig();
  },

  campo(id, nome, valor) {
    const r = this.rasc(id);
    if (nome === "diaSemana") r.diaSemana = Number(valor);
    else r[nome] = String(valor || "");
  },

  async alternar(id, on) {
    try { await this.gravar(id, { ativo: !!on }); } catch (e) { alert("Não consegui gravar: " + ((e && e.message) || e)); }
    this.pintarConfig();
  },

  async salvar(id) {
    const r = this.rasc(id);
    if (!r.destinatarios.length) { alert("Adicione ao menos um e-mail de destino."); return; }
    const btn = document.getElementById("renv-salvar-" + id);
    if (btn) { btn.disabled = true; btn.textContent = "Salvando…"; }
    try {
      await this.gravar(id, {
        destinatarios: r.destinatarios.slice(),
        assunto: String(r.assunto || "").trim() || this.ASSUNTO_PADRAO,
        mensagem: String(r.mensagem || "").trim() ? r.mensagem : this.MENSAGEM_PADRAO,
        diaSemana: Number(r.diaSemana) || 1
      });
      delete this.rascunho[id];
      if (window.showToast) window.showToast("Envio do " + this.item(id).nome + " salvo.", "success");
    } catch (e) {
      alert("Não consegui gravar: " + ((e && e.message) || e));
    }
    this.pintarConfig();
  },

  /** Variáveis que o assunto e a mensagem aceitam (trocadas no envio). */
  variaveis(it) {
    const v = [
      { chave: "{relatorio}", desc: "nome do relatório" },
      { chave: "{data}", desc: "data do envio (dd/mm/aaaa)" },
      { chave: "{gerado_em}", desc: "data e hora em que o PDF foi gerado" }
    ];
    if (it.resumo) v.push({ chave: "{resumo}", desc: "texto-resumo do relatório (o mesmo copiado para o Teams)" });
    return v;
  },

  inserirVariavel(id, chave) {
    const alvoId = this._alvo && document.getElementById(this._alvo) ? this._alvo : "renv-mensagem-" + id;
    const el = document.getElementById(alvoId);
    if (!el) return;
    const ini = el.selectionStart != null ? el.selectionStart : el.value.length;
    const fim = el.selectionEnd != null ? el.selectionEnd : ini;
    el.value = el.value.slice(0, ini) + chave + el.value.slice(fim);
    el.focus();
    el.selectionStart = el.selectionEnd = ini + chave.length;
    this.campo(id, alvoId.indexOf("assunto") >= 0 ? "assunto" : "mensagem", el.value);
  },

  /** Envia o último arquivo só para quem está logado; mostra se saiu pela financeiro@ ou pela caixa padrão. */
  async enviarTeste(id) {
    const btn = document.getElementById("renv-teste-" + id);
    if (btn) { btn.disabled = true; btn.textContent = "Enviando…"; }
    this.testeMsg = this.testeMsg || {};
    try {
      const auth = window.MouraAuth;
      const token = auth && typeof auth.getIntegraToken === "function" ? await auth.getIntegraToken() : "";
      const headers = { "Content-Type": "application/json" };
      if (token) headers["X-Integra-Token"] = token;
      const res = await fetch("/api/relatorio-envio-teste", { method: "POST", headers, body: "{}" });
      const j = await res.json().catch(() => ({}));
      if (j.pulou) this.testeMsg[id] = `<span style="color:#b45309;">Teste não enviado: ${this.esc(j.pulou)}. Gere o relatório antes.</span>`;
      else if (!res.ok || j.erro || j.error) this.testeMsg[id] = `<span style="color:#b91c1c;">Teste falhou: ${this.esc(j.erro || j.error || ("HTTP " + res.status))}</span>`;
      else if (j.financeiroLiberada) this.testeMsg[id] = `<span style="color:#105436;font-weight:700;">✓ Teste enviado para ${this.esc((j.enviado || []).join(", "))} pela financeiro@mouraleite.com.br — a caixa está liberada.</span>`;
      else this.testeMsg[id] = `<span style="color:#b45309;font-weight:700;">Teste enviado para ${this.esc((j.enviado || []).join(", "))}, mas pela caixa padrão (${this.esc(j.remetente || "")}): a financeiro@ ainda não está liberada para o Integra.</span>`;
    } catch (e) {
      this.testeMsg[id] = `<span style="color:#b91c1c;">Teste falhou: ${this.esc((e && e.message) || e)}</span>`;
    }
    this.pintarConfig();
  },

  cartaoHtml(it) {
    const cfg = this.cfgs[it.id] || {};
    const r = this.rasc(it.id);
    const ativo = !!cfg.ativo;
    const arq = cfg.arquivo || null;
    const chips = r.destinatarios.map((e) => `<span class="renv-chip">${this.esc(e)}<button type="button" title="Remover" onclick="RelatorioInicioSemanal.removerEmail('${it.id}','${this.esc(e)}')"><span class="ico-lixeira" aria-hidden="true"></span></button></span>`).join("")
      || `<span class="renv-vazio">Nenhum e-mail ainda.</span>`;
    const dias = [1, 2, 3, 4, 5].map((d) => `<option value="${d}"${Number(r.diaSemana) === d ? " selected" : ""}>${this.DIAS[d]}</option>`).join("");
    return `<div class="renv-card">
        <div class="renv-topo">
          <div>
            <h3><i data-lucide="${it.tipo === "PDF" ? "file-text" : "file-spreadsheet"}" style="width:16px;height:16px;"></i> ${this.esc(it.nome)} <span class="renv-tipo">${it.tipo}</span></h3>
            <p>Arquivo ${this.esc(it.origem)}. Sai às 7h no dia escolhido, pela <b>financeiro@mouraleite.com.br</b> (enquanto ela não estiver liberada para o Integra enviar, pela caixa padrão do Integra com a financeiro@ em cópia).</p>
          </div>
          <label class="moura-switch" style="flex-shrink:0;">
            <input type="checkbox" ${ativo ? "checked" : ""} onchange="RelatorioInicioSemanal.alternar('${it.id}', this.checked)" aria-label="Ligar envio">
            <span class="moura-switch-track" aria-hidden="true"></span>
            <span class="moura-switch-text">${ativo ? "Ligado" : "Desligado"}</span>
          </label>
        </div>
        <div class="renv-grade">
          <div class="renv-col">
            <label class="renv-rot">E-mails de destino</label>
            <div class="renv-chips">${chips}</div>
            <div class="renv-add">
              <input type="email" id="renv-novo-${it.id}" placeholder="nome@mouraleite.com.br" onkeydown="if(event.key==='Enter'){event.preventDefault();RelatorioInicioSemanal.adicionarEmail('${it.id}');}">
              <button type="button" class="btn btn-outline" onclick="RelatorioInicioSemanal.adicionarEmail('${it.id}')"><i data-lucide="plus" style="width:14px;height:14px;"></i> Adicionar</button>
            </div>
            <label class="renv-rot" style="margin-top:10px;">Dia do envio</label>
            <select onchange="RelatorioInicioSemanal.campo('${it.id}','diaSemana',this.value)">${dias}</select>
          </div>
          <div class="renv-col">
            <label class="renv-rot">Assunto do e-mail</label>
            <input type="text" id="renv-assunto-${it.id}" value="${this.esc(r.assunto)}" onfocus="RelatorioInicioSemanal._alvo='renv-assunto-${it.id}'" oninput="RelatorioInicioSemanal.campo('${it.id}','assunto',this.value)">
            <label class="renv-rot" style="margin-top:10px;">Mensagem</label>
            <textarea rows="6" id="renv-mensagem-${it.id}" onfocus="RelatorioInicioSemanal._alvo='renv-mensagem-${it.id}'" oninput="RelatorioInicioSemanal.campo('${it.id}','mensagem',this.value)">${this.esc(r.mensagem)}</textarea>
            <div class="renv-vars">
              <div class="renv-rot" style="margin:8px 0 4px;">Variáveis para o texto <span style="text-transform:none;font-weight:500;color:#64748b;">(clique para inserir onde está o cursor)</span></div>
              ${this.variaveis(it).map((v) => `<button type="button" class="renv-var" title="${this.esc(v.desc)}" onmousedown="event.preventDefault()" onclick="RelatorioInicioSemanal.inserirVariavel('${it.id}','${v.chave}')"><code>${v.chave}</code> <span>${this.esc(v.desc)}</span></button>`).join("")}
              <small class="renv-ajuda">O PDF do relatório vai anexo. Use *texto* para negrito.</small>
            </div>
          </div>
        </div>
        <div class="renv-rodape">
          <div>
            <div>Último arquivo salvo: ${arq ? `<b>${this.esc(arq.nome)}</b> · ${this.esc(this.dataHora(arq.geradoEm))}${arq.geradoPor ? " · " + this.esc(arq.geradoPor) : ""}` : "nenhum ainda"}</div>
            <div>Último envio: ${cfg.ultimoEnvio ? this.esc(this.dataHora(cfg.ultimoEnvioEm || cfg.ultimoEnvio)) + (cfg.ultimoEnvioPara ? " · para " + this.esc(cfg.ultimoEnvioPara) : "") + (cfg.ultimoRemetente ? " · saiu pela " + this.esc(cfg.ultimoRemetente) : "") : "nenhum ainda"}${cfg.ultimoErro ? ` · <span style="color:#b91c1c;">${this.esc(cfg.ultimoErro)}</span>` : ""}</div>
            ${this.testeMsg && this.testeMsg[it.id] ? `<div style="margin-top:2px;">${this.testeMsg[it.id]}</div>` : ""}
          </div>
          <div style="display:flex;gap:8px;">
            <button type="button" class="btn btn-outline" id="renv-teste-${it.id}" onclick="RelatorioInicioSemanal.enviarTeste('${it.id}')" style="height:38px;" title="Envia o último arquivo salvo só para o seu e-mail e mostra por qual caixa saiu">Enviar teste para mim</button>
            <button type="button" class="btn btn-primary" id="renv-salvar-${it.id}" onclick="RelatorioInicioSemanal.salvar('${it.id}')" style="height:38px;">Salvar envio</button>
          </div>
        </div>
      </div>`;
  },

  async pintarConfig() {
    const box = document.getElementById("relatorio-semanal-config");
    if (!box) return;
    for (const it of this.CATALOGO) { if (!this.cfgs[it.id]) await this.ler(it.id); }
    const css = `<style>
      .renv-card{background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-bottom:14px;}
      .renv-topo{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;}
      .renv-topo h3{margin:0 0 4px;font-size:0.95rem;color:var(--color-primary);display:flex;align-items:center;gap:6px;}
      .renv-topo p{margin:0;font-size:0.76rem;color:#64748b;line-height:1.45;}
      .renv-tipo{font-size:0.62rem;font-weight:800;padding:1px 7px;border-radius:999px;background:#e7f6ee;color:#105436;}
      .renv-grade{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:18px;margin-top:12px;}
      .renv-col{display:flex;flex-direction:column;min-width:0;}
      .renv-rot{font-size:0.7rem;font-weight:700;color:#475569;text-transform:uppercase;margin-bottom:5px;}
      .renv-col input,.renv-col select,.renv-col textarea{border:1px solid #cbd5e1;border-radius:8px;padding:0 10px;font:inherit;font-size:0.85rem;color:#1c2e24;background:#fff;box-sizing:border-box;width:100%;}
      .renv-col input,.renv-col select{height:38px;}
      .renv-col textarea{padding:8px 10px;resize:vertical;line-height:1.45;}
      .renv-chips{display:flex;flex-wrap:wrap;gap:6px;min-height:30px;margin-bottom:8px;}
      .renv-chip{display:inline-flex;align-items:center;gap:6px;padding:4px 6px 4px 10px;border-radius:999px;background:#e7f6ee;color:#105436;font-size:0.8rem;font-weight:600;}
      .renv-chip button{border:0;background:#cfe5d8;color:#105436;width:18px;height:18px;border-radius:50%;cursor:pointer;line-height:1;font-weight:800;}
      .renv-vazio{font-size:0.78rem;color:#94a3b8;align-self:center;}
      .renv-add{display:flex;gap:8px;}
      .renv-add .btn{height:38px;white-space:nowrap;display:inline-flex;align-items:center;gap:6px;}
      .renv-ajuda{margin-top:6px;font-size:0.72rem;color:#64748b;line-height:1.4;}
      .renv-vars{display:flex;flex-wrap:wrap;gap:6px;align-items:center;}
      .renv-vars .renv-rot,.renv-vars .renv-ajuda{flex-basis:100%;}
      .renv-var{display:inline-flex;align-items:center;gap:6px;border:1px solid #cfe0d6;background:#f6fbf8;color:#105436;border-radius:8px;padding:4px 8px;font:inherit;font-size:0.76rem;cursor:pointer;}
      .renv-var:hover{background:#e7f6ee;}
      .renv-var code{font-weight:800;font-family:inherit;}
      .renv-var span{color:#475569;}
      .renv-rodape{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:12px;padding-top:10px;border-top:1px solid #eef2f0;font-size:0.78rem;color:#475569;line-height:1.5;flex-wrap:wrap;}
      @media (max-width:900px){.renv-grade{grid-template-columns:1fr;}}
    </style>`;
    box.innerHTML = css + this.CATALOGO.map((it) => this.cartaoHtml(it)).join("");
    if (window.lucide) lucide.createIcons();
  }
};

window.RelatorioInicioSemanal = RelatorioInicioSemanal;
window.RelatoriosEnvio = RelatorioInicioSemanal;
window.salvarRelatorioParaEnvio = (id, blob, nome, texto, geradoEm) => RelatorioInicioSemanal.salvarArquivo(id, blob, nome, texto, geradoEm);
window.salvarRelatorioInicioContratos = (blob, nome, texto, geradoEm) => RelatorioInicioSemanal.salvarArquivo("inicio_contratos", blob, nome, texto, geradoEm);
window.mostrarTextoInicioContratos = (texto) => RelatorioInicioSemanal.mostrarTexto(texto);
window.copiarTextoInicioContratos = (texto) => RelatorioInicioSemanal.copiarTexto(texto);
window.reservarCopiaInicioContratos = () => RelatorioInicioSemanal.reservarCopia();
window.cancelarCopiaInicioContratos = () => RelatorioInicioSemanal.cancelarCopia();
