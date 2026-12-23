/* Contábil · Operações intercompany (23/12/2026): rotas de lucro entre empresas do grupo.
   Lê e aprova o que api/_lib/intercompany-rotas.js aprendeu dos movimentos do Sienge. Só administrador.
   Aba dentro do Societário (SocietarioApp.aba === "intercompany"). */
const IntercompanyApp = {
  dados: null,
  leitura: null,
  carregando: false,
  lendo: false,
  msg: "",
  erro: "",
  _lido: false,

  esc(v) {
    return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },
  pct(v) {
    return v == null || v === "" ? "—" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "%";
  },
  money(v) {
    return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  },
  ehAdmin() {
    return typeof window.crmAdministradorReal === "function" && window.crmAdministradorReal();
  },
  repintar() {
    if (window.SocietarioApp && SocietarioApp.aba === "intercompany") SocietarioApp.render();
  },

  async api(corpo) {
    const r = await fetch("/api/intercompany-rotas", corpo
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) }
      : { headers: { Accept: "application/json" } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || ("Erro " + r.status));
    return j;
  },

  async carregar(forcar) {
    if (this.carregando || (this._lido && !forcar)) return;
    this.carregando = true;
    this.erro = "";
    try {
      const j = await this.api();
      this.dados = j.rotas || null;
      this.leitura = j.leitura || null;
      this._lido = true;
    } catch (e) {
      this.erro = e.message;
    } finally {
      this.carregando = false;
      this.repintar();
    }
  },

  async aprender() {
    if (this.lendo) return;
    this.lendo = true;
    this.erro = "";
    this.msg = "Lendo os movimentos dos últimos 6 meses no Sienge…";
    this.repintar();
    try {
      let r = await this.api({ acao: "aprender", reiniciar: true });
      for (let i = 0; i < 30 && r.fase !== "concluido"; i++) {
        if (r.erro) throw new Error(r.erro);
        this.msg = "Lendo os movimentos: " + r.i + " de " + r.de + " empresas…";
        this.repintar();
        r = await this.api({ acao: "aprender" });
      }
      this.msg = r.fase === "concluido" ? "Rotas lidas. Confira e aprove." : "A leitura continua no servidor. Clique de novo em alguns minutos.";
      await this.carregar(true);
    } catch (e) {
      this.erro = e.message;
      this.msg = "";
    } finally {
      this.lendo = false;
      this.repintar();
    }
  },

  async aprovar(sim) {
    const texto = sim
      ? "Aprovar as rotas? A partir da próxima estimativa, a fatia de cada empresa sócia entra como Lucros Recebidos estimado no Fluxo de caixa."
      : "Desligar as rotas? As entradas estimadas entre empresas saem da próxima estimativa.";
    const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(texto) : window.confirm(texto);
    if (!ok) return;
    try {
      const j = await this.api({ acao: sim ? "aprovar" : "desaprovar" });
      this.dados = j.rotas;
      this.msg = sim ? "Rotas aprovadas." : "Rotas desligadas.";
    } catch (e) {
      this.erro = e.message;
    }
    this.repintar();
  },

  async editar(id, campo) {
    const r = ((this.dados && this.dados.rotas) || []).find((x) => x.id === id);
    if (!r) return;
    const rotulos = { pct: "Percentual da empresa sócia (ex.: 55,5)", dia: "Dia típico do mês (1 a 31)", contaEntrada: "Conta de entrada (C/C da empresa sócia)" };
    const atual = campo === "pct" ? String(r.pct).replace(".", ",") : String(r[campo] || "");
    const valor = typeof window.mouraPrompt === "function" ? await window.mouraPrompt(rotulos[campo], atual) : window.prompt(rotulos[campo], atual);
    if (valor == null || String(valor).trim() === atual) return;
    try {
      const j = await this.api({ acao: "editar", rota: { id, [campo]: String(valor).trim() } });
      this.dados = j.rotas;
      this.msg = "Rota alterada.";
    } catch (e) {
      this.erro = e.message;
    }
    this.repintar();
  },

  async alternar(id) {
    const r = ((this.dados && this.dados.rotas) || []).find((x) => x.id === id);
    if (!r) return;
    try {
      const j = await this.api({ acao: "editar", rota: { id, ativa: r.ativa === false } });
      this.dados = j.rotas;
    } catch (e) {
      this.erro = e.message;
    }
    this.repintar();
  },

  html() {
    if (!this.ehAdmin()) return `<div class="soc-ic"><p>Só o administrador vê as operações intercompany.</p></div>`;
    if (!this._lido && !this.carregando) setTimeout(() => this.carregar(), 0);
    const v = this.dados;
    const rotas = (v && v.rotas) || [];
    const editar = (id, campo, texto) => `<button type="button" class="btn btn-outline btn-sm" style="padding:1px 6px;" onclick="IntercompanyApp.editar('${this.esc(id)}','${campo}')">${texto}</button>`;
    const linhas = rotas.map((r) => {
      const alerta = !!r.aviso;
      return `<tr${r.ativa === false ? ' style="opacity:.55"' : ""}>
        <td><b>${this.esc(r.origem)}</b> ${this.esc(r.origemNome || "")}<br><span style="color:#64748b">→ <b>${this.esc(r.destino)}</b> ${this.esc(r.destinoNome || "")}</span></td>
        <td class="num">${this.pct(r.pctOrganograma)}</td>
        <td class="num"${alerta ? ' style="color:#b45309;font-weight:600"' : ""}>${this.pct(r.pctReal)}</td>
        <td class="num">${this.pct(r.pct)} ${editar(r.id, "pct", "Editar")}</td>
        <td>${this.esc(r.planoSaida || "—")} ${this.esc(r.planoSaidaNome || "")}<br><span style="color:#64748b">${this.esc(r.planoEntrada || "")} ${this.esc(r.planoEntradaNome || "")}</span></td>
        <td>${this.esc(r.contaSaida || "—")}<br><span style="color:#64748b">${this.esc(r.contaEntrada || "—")}</span> ${editar(r.id, "contaEntrada", "Editar")}</td>
        <td class="num">${r.dia || "—"} ${editar(r.id, "dia", "Editar")}</td>
        <td class="num">${r.meses || 0} · ${this.money(r.totalPago)}</td>
        <td>${alerta ? `<span style="color:#b45309">${this.esc(r.aviso)}</span>` : "OK"}</td>
        <td><button type="button" class="btn btn-outline btn-sm" onclick="IntercompanyApp.alternar('${this.esc(r.id)}')">${r.ativa === false ? "Ligar" : "Tirar"}</button></td>
      </tr>`;
    }).join("");
    const status = !v ? "Nenhuma leitura ainda."
      : (v.aprovado ? `<b style="color:#047857">Aprovadas</b>${v.aprovadoEm ? " em " + new Date(v.aprovadoEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : ""}`
        : `<b style="color:#b45309">Aguardando aprovação</b>`)
        + (v.de ? ` · movimentos de ${this.esc(v.de.split("-").reverse().join("/"))} a ${this.esc(String(v.ate || "").split("-").reverse().join("/"))}` : "");
    return `<div class="soc-ic" style="padding:14px 16px;">
      <p style="margin:0 0 6px;color:#334155;">Lucro que uma empresa do grupo passa para outra (Remessa para Controladora → Lucros Recebidos). Quem é sócio de quem vem do organograma; conta, plano, dia e % pago vêm dos movimentos do Sienge. Aprovadas, as rotas criam no Fluxo de caixa a entrada estimada na empresa sócia, no mesmo dia da saída. AFAC e aportes ficam fora.</p>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0;">
        <button type="button" class="btn btn-outline btn-sm" id="ic-aprender" ${this.lendo ? "disabled" : ""} onclick="IntercompanyApp.aprender()">Ler movimentos de novo</button>
        ${rotas.length ? (v.aprovado
          ? `<button type="button" class="btn btn-outline btn-sm" onclick="IntercompanyApp.aprovar(false)">Desligar rotas</button>`
          : `<button type="button" class="btn btn-primary btn-sm" id="ic-aprovar" onclick="IntercompanyApp.aprovar(true)">Aprovar rotas</button>`) : ""}
        <span style="color:#64748b;font-size:.85rem;">${status}</span>
      </div>
      ${this.msg ? `<p style="margin:4px 0;color:#0f766e;font-size:.85rem;">${this.esc(this.msg)}</p>` : ""}
      ${this.erro ? `<p style="margin:4px 0;color:#b91c1c;font-size:.85rem;">${this.esc(this.erro)}</p>` : ""}
      ${this.carregando ? `<p style="color:#64748b;">Carregando…</p>` : ""}
      ${rotas.length ? `<div style="overflow:auto;"><table class="cc-table">
        <thead><tr><th>Origem → sócia</th><th class="num">% organograma</th><th class="num">% pago</th><th class="num">% usado</th><th>Plano saída / entrada</th><th>C/C saída / entrada</th><th class="num">Dia típico</th><th class="num">Meses · pago</th><th>Conferência</th><th></th></tr></thead>
        <tbody>${linhas}</tbody>
      </table></div>` : (v ? `<p>Nenhum par de empresas com estimativa no organograma.</p>` : "")}
    </div>`;
  }
};
window.IntercompanyApp = IntercompanyApp;
