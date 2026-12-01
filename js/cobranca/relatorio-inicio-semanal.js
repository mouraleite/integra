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
      origem: "salvo sempre que alguém gera o Relatório de início de contratos (0% pago e entrada Webro)", resumo: true },
    { id: "honorarios", doc: "relatorio_envio_honorarios", nome: "Relatório de honorários", tipo: "Excel",
      origem: "salvo sempre que alguém exporta o Excel na aba Honorários dos relatórios da cobrança" },
    { id: "titulos_incompletos", doc: "relatorio_envio_titulos_incompletos", nome: "Títulos incompletos", tipo: "Excel",
      origem: "salvo sempre que alguém exporta o Excel de Títulos incompletos" }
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

  /** Copia o texto-resumo para a área de transferência (como o Sprint diário). Só abre o pop-up se o navegador não deixar copiar. */
  async copiarTexto(texto) {
    let ok = false;
    try { await navigator.clipboard.writeText(texto); ok = true; } catch (e) {}
    if (!ok) {
      const t = document.createElement("textarea");
      t.value = texto;
      t.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
      document.body.appendChild(t);
      t.select();
      try { ok = document.execCommand("copy"); } catch (e) {}
      t.remove();
    }
    if (!ok) return this.mostrarTexto(texto);
    if (window.showToast) window.showToast("Resumo copiado. Cole no Teams com Ctrl+V.", "success");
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

  cartaoHtml(it) {
    const cfg = this.cfgs[it.id] || {};
    const r = this.rasc(it.id);
    const ativo = !!cfg.ativo;
    const arq = cfg.arquivo || null;
    const chips = r.destinatarios.map((e) => `<span class="renv-chip">${this.esc(e)}<button type="button" title="Remover" onclick="RelatorioInicioSemanal.removerEmail('${it.id}','${this.esc(e)}')">×</button></span>`).join("")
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
            <input type="text" value="${this.esc(r.assunto)}" oninput="RelatorioInicioSemanal.campo('${it.id}','assunto',this.value)">
            <label class="renv-rot" style="margin-top:10px;">Mensagem</label>
            <textarea rows="5" oninput="RelatorioInicioSemanal.campo('${it.id}','mensagem',this.value)">${this.esc(r.mensagem)}</textarea>
            <small class="renv-ajuda">Campos: {relatorio} nome do relatório · {data} data do envio · {gerado_em} quando o arquivo foi gerado${it.resumo ? " · {resumo} texto-resumo do relatório" : ""}. O arquivo vai anexo.</small>
          </div>
        </div>
        <div class="renv-rodape">
          <div>
            <div>Último arquivo salvo: ${arq ? `<b>${this.esc(arq.nome)}</b> · ${this.esc(this.dataHora(arq.geradoEm))}${arq.geradoPor ? " · " + this.esc(arq.geradoPor) : ""}` : "nenhum ainda"}</div>
            <div>Último envio: ${cfg.ultimoEnvio ? this.esc(this.dataHora(cfg.ultimoEnvioEm || cfg.ultimoEnvio)) + (cfg.ultimoEnvioPara ? " · para " + this.esc(cfg.ultimoEnvioPara) : "") : "nenhum ainda"}${cfg.ultimoErro ? ` · <span style="color:#b91c1c;">${this.esc(cfg.ultimoErro)}</span>` : ""}</div>
          </div>
          <button type="button" class="btn btn-primary" id="renv-salvar-${it.id}" onclick="RelatorioInicioSemanal.salvar('${it.id}')" style="height:38px;">Salvar envio</button>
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
