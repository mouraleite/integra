/* Relatório de início de contratos: envio semanal por e-mail e texto-resumo (01/12/2026).
   - Ao gerar o PDF, o arquivo fica salvo no Integra (Supabase Storage) como o último relatório, com o texto-resumo.
   - Toda segunda-feira, no batimento das 7h, o servidor envia o último relatório salvo pela financeiro@ para os
     destinatários configurados aqui (Configurações > Régua de Cobrança).
   - O texto-resumo (estilo do sprint diário) abre num pop-up para copiar. */
const RelatorioInicioSemanal = {
  ID: "relatorio_inicio_contratos",
  COL: "config",
  PASTA: "relatorios/inicio-contratos/",
  cfg: null,

  esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  dataHora(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso).slice(0, 10).split("-").reverse().join("/");
    return d.toLocaleDateString("pt-BR") + " às " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  },

  async ler() {
    if (!window.DadosNucleo || typeof window.DadosNucleo.lerConfig !== "function") return {};
    try {
      const snap = await window.DadosNucleo.lerConfig(this.ID, this.COL);
      const ok = snap && (typeof snap.exists === "function" ? snap.exists() : snap.exists);
      this.cfg = ok ? (snap.data() || {}) : {};
    } catch (e) {
      this.cfg = this.cfg || {};
    }
    return this.cfg;
  },

  async gravar(parcial) {
    if (!window.DadosNucleo) throw new Error("Banco indisponível.");
    await window.DadosNucleo.gravarConfig(this.ID, parcial, { merge: true }, this.COL);
    this.cfg = Object.assign({}, this.cfg || {}, parcial);
  },

  /** Guarda o PDF gerado como o último relatório (usado no envio da segunda). */
  async salvar(blob, nome, texto, geradoEm) {
    const A = window.ArquivosIntegra;
    if (!A || typeof A.ref !== "function" || !blob) return;
    const caminho = this.PASTA + nome;
    const r = A.ref(window.firebaseStorage, caminho);
    await A.uploadBytes(r, blob, { contentType: "application/pdf" });
    const u = (typeof window.crmUsuarioAcesso === "function" && window.crmUsuarioAcesso()) || {};
    await this.gravar({
      arquivo: {
        chave: typeof A.chave === "function" ? A.chave(caminho) : caminho,
        caminho: caminho,
        nome: nome,
        geradoEm: geradoEm || new Date().toISOString(),
        geradoPor: String(u.name || u.nome || u.email || "")
      },
      texto: String(texto || "")
    });
    this.pintarConfig();
  },

  /** Pop-up com o texto-resumo e o botão Copiar. */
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
        <p style="margin:6px 18px 0;color:#64748b;font-size:0.8rem;">Texto pronto para colar no Teams ou no WhatsApp. O PDF foi baixado e ficou salvo para o envio de segunda-feira.</p>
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

  // ---------- Configuração (Configurações > Régua de Cobrança) ----------
  emailsDe(txt) {
    return [...new Set(String(txt || "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)))];
  },

  async alternar(on) {
    try { await this.gravar({ ativo: !!on }); } catch (e) { alert("Não consegui gravar: " + ((e && e.message) || e)); }
    this.pintarConfig();
  },

  async salvarDestinatarios() {
    const el = document.getElementById("ric-destinatarios");
    const lista = this.emailsDe(el && el.value);
    if (!lista.length) { alert("Informe ao menos um e-mail de destino."); return; }
    const btn = document.getElementById("ric-salvar");
    if (btn) { btn.disabled = true; btn.textContent = "Salvando…"; }
    try {
      await this.gravar({ destinatarios: lista });
      if (window.showToast) window.showToast("Destinatários salvos.", "success");
    } catch (e) {
      alert("Não consegui gravar: " + ((e && e.message) || e));
    }
    this.pintarConfig();
  },

  async pintarConfig() {
    const box = document.getElementById("relatorio-semanal-config");
    if (!box) return;
    const cfg = this.cfg || await this.ler();
    const ativo = !!cfg.ativo;
    const dest = Array.isArray(cfg.destinatarios) ? cfg.destinatarios : [];
    const arq = cfg.arquivo || null;
    box.innerHTML = `<div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;">
        <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;">
          <div>
            <h3 style="margin:0 0 4px;font-size:0.95rem;color:var(--color-primary);display:flex;align-items:center;gap:6px;"><i data-lucide="mail" style="width:16px;height:16px;"></i> Envio semanal do Relatório de início de contratos</h3>
            <p style="margin:0;font-size:0.78rem;color:#64748b;line-height:1.45;">Toda segunda-feira, às 7h, o último relatório gerado (PDF e texto-resumo) sai pela caixa <b>financeiro@mouraleite.com.br</b> para os e-mails abaixo (enquanto a financeiro@ não estiver liberada para o Integra enviar, sai pela caixa padrão do Integra com a financeiro@ em cópia). O relatório é salvo sempre que alguém clica em Relatório de início de contratos.</p>
          </div>
          <label class="moura-switch" style="flex-shrink:0;">
            <input type="checkbox" ${ativo ? "checked" : ""} onchange="RelatorioInicioSemanal.alternar(this.checked)" aria-label="Ligar envio semanal">
            <span class="moura-switch-track" aria-hidden="true"></span>
            <span class="moura-switch-text">${ativo ? "Ligado" : "Desligado"}</span>
          </label>
        </div>
        <label style="display:flex;flex-direction:column;gap:4px;margin-top:12px;font-size:0.72rem;font-weight:700;color:#475569;text-transform:uppercase;">E-mails de destino
          <textarea id="ric-destinatarios" rows="2" placeholder="nome@mouraleite.com.br, outro@mouraleite.com.br" style="border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;font:inherit;font-size:0.85rem;text-transform:none;font-weight:500;resize:vertical;">${this.esc(dest.join(", "))}</textarea>
        </label>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:10px;flex-wrap:wrap;">
          <div style="font-size:0.78rem;color:#475569;line-height:1.5;">
            <div>Último relatório salvo: ${arq ? `<b>${this.esc(arq.nome)}</b> · ${this.esc(this.dataHora(arq.geradoEm))}${arq.geradoPor ? " · " + this.esc(arq.geradoPor) : ""}` : "nenhum ainda"}</div>
            <div>Último envio: ${cfg.ultimoEnvio ? this.esc(this.dataHora(cfg.ultimoEnvioEm || cfg.ultimoEnvio)) + (cfg.ultimoEnvioPara ? " · para " + this.esc(cfg.ultimoEnvioPara) : "") : "nenhum ainda"}${cfg.ultimoErro ? ` · <span style="color:#b91c1c;">${this.esc(cfg.ultimoErro)}</span>` : ""}</div>
          </div>
          <button type="button" class="btn btn-primary" id="ric-salvar" onclick="RelatorioInicioSemanal.salvarDestinatarios()" style="height:38px;">Salvar destinatários</button>
        </div>
      </div>`;
    if (window.lucide) lucide.createIcons();
  }
};

window.RelatorioInicioSemanal = RelatorioInicioSemanal;
window.salvarRelatorioInicioContratos = (blob, nome, texto, geradoEm) => RelatorioInicioSemanal.salvar(blob, nome, texto, geradoEm);
window.mostrarTextoInicioContratos = (texto) => RelatorioInicioSemanal.mostrarTexto(texto);

// Pinta a configuração quando a tela de Configurações abre.
document.addEventListener("tabChanged", (e) => {
  const t = e && e.detail;
  if (t === "configuracoes" || t === "regras-cobranca" || t === "regras-negociacao") {
    RelatorioInicioSemanal.cfg = null;
    setTimeout(() => RelatorioInicioSemanal.pintarConfig(), 300);
  }
});
