/* 22/12/2026: SDR › reserva do lote no Integra (nada vai para o CV). Tabela sdr_lote_reservas; gravação pelo servidor
   (/api/sdr-lote-reserva, que confere o CV ao vivo).
   - Painel do SDR › Lotes que podem cair: clique na linha → fila de espera daquele lote (interesse). Quando o lote volta
     ao estoque, quem reservou recebe o pop-up (e o e-mail, mandado pela rotina); sem decisão em 2 dias, todo o SDR vê.
   - Painel do SDR › lote disponível: "Separar para um interessado" (separado por 3 dias; um só por lote).
   Interessado: cliente do Sienge (nome, CPF/CNPJ ou código) ou lead do CV (#nº, e-mail ou telefone). */
(function () {
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const so = (v) => String(v || "").replace(/\D/g, "");
  const chaveUn = (u) => String(u || "").replace(/^Quadra-Lote:\s*/i, "").replace(/[\s-]+/g, "").toUpperCase();
  const dataBr = (v) => { const m = String(v || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; };
  const usuario = () => { const u = (window.AppState && AppState.currentUser) || {}; return { nome: u.name || u.nome || u.email || "", email: String(u.email || "").toLowerCase() }; };
  const ehAdmin = () => { try { return typeof window.isCrmSuperAdmin === "function" && !!window.isCrmSuperAdmin(); } catch (e) { return false; } };
  const temPerm = () => { if (ehAdmin()) return true; const p = (window.AppState && AppState.currentUser && AppState.currentUser.permissions) || []; return Array.isArray(p) && p.includes("sub_sdr_geral_fila_acessar"); };
  const toast = (t, tipo) => (typeof window.showToast === "function" ? window.showToast(t, tipo || "info") : alert(t));
  const hojeIso = () => { const d = new Date(Date.now() - 3 * 3600e3); return d.toISOString().slice(0, 10); };
  const somaDias = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const DIAS_TODOS = 2;
  const idTag = (tipo, id) => tipo === "cv" ? `<span class="lr-id cv">ID CV ${esc(id)}</span>` : `<span class="lr-id">ID Sienge ${esc(id)}</span>`;

  const CSS = `
.lr-ov{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:10050;display:flex;align-items:center;justify-content:center;padding:16px}
.lr-pop{background:#fff;border-radius:14px;width:min(620px,100%);max-height:90vh;display:flex;flex-direction:column;box-shadow:0 20px 50px rgba(0,0,0,.25)}
.lr-cab{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;padding:16px 18px;border-bottom:1px solid #e2e8f0}
.lr-cab strong{color:#105436;font-size:1.05rem}.lr-cab p{margin:3px 0 0;color:#64748b;font-size:.82rem}
.lr-corpo{padding:14px 18px;overflow:auto;display:flex;flex-direction:column;gap:10px}
.lr-rod{display:flex;justify-content:flex-end;gap:8px;padding:12px 18px;border-top:1px solid #e2e8f0}
.lr-lbl{font-size:.72rem;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.03em;margin-bottom:4px}
.lr-busca{display:flex;gap:8px}.lr-busca input{flex:1}
.lr-sug{display:flex;flex-direction:column;border:1px solid #e2e8f0;border-radius:8px;max-height:180px;overflow:auto}
.lr-sug button{text-align:left;border:0;background:#fff;padding:7px 10px;cursor:pointer;font-size:.85rem;border-bottom:1px solid #f1f5f9}.lr-sug button:hover{background:#f0fdf4}
.lr-msg{font-size:.78rem;color:#64748b}.lr-erro{color:#b91c1c;font-size:.82rem;font-weight:600}
.lr-cli{display:flex;justify-content:space-between;align-items:center;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:8px 10px;font-size:.88rem}
.lr-id{display:inline-flex;font-size:.7rem;font-weight:700;padding:1px 7px;border-radius:10px;background:#e0f2fe;color:#075985;margin-left:4px;white-space:nowrap}.lr-id.cv{background:#ede9fe;color:#5b21b6}
.lr-fila{border:1px solid #e2e8f0;border-radius:8px}.lr-fila div{display:flex;justify-content:space-between;gap:8px;align-items:center;padding:7px 10px;border-bottom:1px solid #f1f5f9;font-size:.84rem}.lr-fila div:last-child{border-bottom:0}
.lr-fila small{color:#64748b}.lr-x{border:1px solid #fecaca;background:#fff;color:#b91c1c;border-radius:6px;font-size:.75rem;padding:2px 8px;cursor:pointer}
.lr-dois{display:grid;grid-template-columns:1fr 170px;gap:10px}
.lr-selo{display:inline-flex;align-items:center;gap:3px;font-size:.7rem;font-weight:700;padding:1px 7px;border-radius:10px;background:#ede9fe;color:#5b21b6;white-space:nowrap}
.lr-selo.sep{background:#fef3c7;color:#92400e}
.lr-al{border:1px solid #bbf7d0;background:#f0fdf4;border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:6px}
.lr-al-lote{font-weight:700;color:#105436}.lr-al-btns{display:flex;gap:6px;flex-wrap:wrap}
.lr-al-btns button{border:1px solid #cbd5e1;background:#fff;border-radius:7px;padding:5px 10px;font-size:.8rem;cursor:pointer;font-weight:600}
.lr-al-btns .ok{background:#105436;border-color:#105436;color:#fff}.lr-al-btns .no{color:#b91c1c;border-color:#fecaca}
`;
  const css = () => { if (!document.getElementById("lr-css")) { const s = document.createElement("style"); s.id = "lr-css"; s.textContent = CSS; document.head.appendChild(s); } };

  async function api(corpo) {
    const r = await fetch("/api/sdr-lote-reserva", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify(corpo) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || ("Erro " + r.status));
    return j;
  }

  const R = {
    lista: [],
    /** Reservas ativas e avisadas (a tela usa para os selos). */
    async carregar() {
      if (!window.sb) return this.lista;
      try {
        const r = await window.sb.from("sdr_lote_reservas").select("*").in("status", ["ativo", "avisado"]).order("criado_em").limit(1000);
        if (!r.error) this.lista = r.data || [];
      } catch (e) {}
      return this.lista;
    },
    doLote(empId, unidade) { const k = chaveUn(unidade); return this.lista.filter((x) => String(x.enterprise_id) === String(empId) && x.unidade_chave === k); },
    separado(empId, unidade) { return this.doLote(empId, unidade).find((x) => x.tipo === "separado" && x.status === "ativo") || null; },
    /** Selo para a linha / o lote. */
    selo(empId, unidade) {
      const L = this.doLote(empId, unidade); if (!L.length) return "";
      const sep = L.find((x) => x.tipo === "separado");
      if (sep) return `<span class="lr-selo sep" title="Separado para ${esc(sep.interessado_nome || "")} até ${esc(dataBr(sep.ate))}">Separado · ${esc(String(sep.operador_nome || sep.operador_email).split(" ")[0])} · até ${esc(dataBr(sep.ate).slice(0, 5))}</span>`;
      return `<span class="lr-selo" title="${esc(L.map((x) => (x.interessado_nome || "") + " (" + (x.operador_nome || x.operador_email) + ")").join("\n"))}">👤 ${L.length} na espera</span>`;
    },

    /** ctx: { tipo: "interesse"|"separado", enterprise_id, empreendimento, unidade, data_cair, aoMudar } */
    abrir(ctx) {
      if (!temPerm()) return toast("Sem acesso à fila de espera do SDR.", "warning");
      css();
      this.ctx = ctx; this.form = { q: "", sug: [], cli: null, msg: "", erro: "" };
      const ate = ctx.tipo === "separado" ? somaDias(hojeIso(), 3) : somaDias(ctx.data_cair && ctx.data_cair >= hojeIso() ? ctx.data_cair : somaDias(hojeIso(), 15), 15);
      this.form.ate = ate;
      this.pintar();
    },
    fechar() { const o = document.getElementById("lr-ov"); if (o) o.remove(); },
    pintar() {
      const c = this.ctx, F = this.form; if (!c) return;
      let ov = document.getElementById("lr-ov");
      if (!ov) { ov = document.createElement("div"); ov.id = "lr-ov"; ov.className = "lr-ov"; document.body.appendChild(ov); }
      const L = this.doLote(c.enterprise_id, c.unidade), eu = usuario().email;
      const sep = c.tipo === "separado";
      const filaHtml = L.length ? `<div><div class="lr-lbl">${sep ? "Reservas deste lote" : "Já na fila de espera deste lote"}</div><div class="lr-fila">${L.map((x) => `<div><span><b>${esc(x.interessado_nome || "")}</b>${idTag(x.interessado_tipo, x.interessado_id)}<br><small>${x.tipo === "separado" ? "Separado" : "Interesse"} · ${esc(x.operador_nome || x.operador_email)} · até ${esc(dataBr(x.ate))}${x.status === "avisado" ? " · <b style='color:#166534'>lote voltou</b>" : ""}</small></span>${String(x.operador_email).toLowerCase() === eu || ehAdmin() ? `<button type="button" class="lr-x" data-lrcanc="${esc(x.id)}">Cancelar</button>` : ""}</div>`).join("")}</div></div>` : "";
      const sugHtml = F.sug.length ? `<div class="lr-sug">${F.sug.map((s, i) => `<button type="button" data-lrsug="${i}">${s.lead ? idTag("cv", s.idlead) : idTag("sienge", s.id)} ${esc(s.lead ? s.nome : s.name)}</button>`).join("")}</div>` : "";
      ov.innerHTML = `<div class="lr-pop" role="dialog" aria-modal="true">
        <div class="lr-cab"><div><strong>${sep ? "Separar o lote " : "Fila de espera do lote "}${esc(c.unidade)}</strong>
          <p>${esc(c.empreendimento || c.enterprise_id)}${!sep && c.data_cair ? " · pode cair em " + esc(dataBr(c.data_cair)) : ""}. ${sep ? "O lote fica separado no Integra para o interessado (nada vai para o CV)." : "Quando o lote voltar ao estoque, você recebe um aviso na tela e por e-mail."}</p></div>
          <button type="button" class="btn btn-fechar" data-lrfechar>Fechar</button></div>
        <div class="lr-corpo">${filaHtml}
          <div><div class="lr-lbl">Interessado</div>
            ${F.cli ? `<div class="lr-cli"><span><b>${esc(F.cli.nome)}</b>${idTag(F.cli.tipo, F.cli.id)}</span><button type="button" class="lr-x" data-lrtroca>Trocar</button></div>`
              : `<div class="lr-busca"><input id="lr-q" class="form-control" placeholder="Cliente do Sienge: nome, CPF/CNPJ ou código · Lead do CV: #nº, e-mail ou telefone" value="${esc(F.q)}"><button type="button" class="btn btn-primary" data-lrbusca>Buscar</button></div>${sugHtml}${F.msg ? `<div class="lr-msg">${esc(F.msg)}</div>` : ""}`}</div>
          <div class="lr-dois"><div><div class="lr-lbl">Observação</div><input id="lr-obs" class="form-control" maxlength="300" placeholder="Ex.: quer esquina, vai pagar à vista" value="${esc(F.obs || "")}"></div>
            <div><div class="lr-lbl">${sep ? "Separado até" : "Interesse até"}</div><input id="lr-ate" type="date" class="form-control" value="${esc(F.ate)}" min="${hojeIso()}"></div></div>
          ${F.erro ? `<div class="lr-erro">${esc(F.erro)}</div>` : ""}
        </div>
        <div class="lr-rod"><button type="button" class="btn btn-primary" data-lrsalva ${F.cli && !F.salvando ? "" : "disabled"}>${F.salvando ? "Gravando…" : sep ? "Separar o lote" : "Colocar na fila de espera"}</button></div></div>`;
      const q = ov.querySelector("#lr-q");
      if (q) { q.oninput = () => { F.q = q.value; }; q.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); this.buscar(); } }; setTimeout(() => q.focus(), 0); }
      const obs = ov.querySelector("#lr-obs"); if (obs) obs.oninput = () => { F.obs = obs.value; };
      const ate = ov.querySelector("#lr-ate"); if (ate) ate.onchange = () => { F.ate = ate.value; };
      ov.onclick = async (ev) => {
        if (ev.target === ov) return this.fechar();
        const b = ev.target.closest("button"); if (!b) return;
        if (b.hasAttribute("data-lrfechar")) return this.fechar();
        if (b.hasAttribute("data-lrbusca")) return this.buscar();
        if (b.hasAttribute("data-lrtroca")) { F.cli = null; return this.pintar(); }
        if (b.dataset.lrsug != null) { const s = F.sug[Number(b.dataset.lrsug)]; F.cli = s.lead ? { tipo: "cv", id: String(s.idlead), nome: s.nome } : { tipo: "sienge", id: String(s.id), nome: s.name }; F.sug = []; F.msg = ""; return this.pintar(); }
        if (b.dataset.lrcanc) {
          b.disabled = true;
          try { await api({ acao: "cancelar", id: b.dataset.lrcanc }); await this.carregar(); this.pintar(); this.mudou(); toast("Reserva cancelada.", "success"); }
          catch (e) { b.disabled = false; toast(e.message, "error"); }
          return;
        }
        if (b.hasAttribute("data-lrsalva")) return this.salvar();
      };
    },
    async buscar() {
      const F = this.form, t = String(F.q || "").trim(), d = so(t);
      if (t.replace(/[\s#]+/g, "").length < 3 && !/^#?\d+$/.test(t)) { F.erro = "Digite o nome (3 letras), o CPF/CNPJ, o código ou o nº do lead."; return this.pintar(); }
      F.erro = ""; F.msg = "Buscando no Sienge e no CV…"; F.sug = []; this.pintar();
      const leadsP = d.length === 14 ? Promise.resolve([]) : fetch("/api/sdr-cliente?acao=buscar-lead&q=" + encodeURIComponent(t), { credentials: "same-origin" })
        .then((r) => r.ok ? r.json() : { itens: [] }).then((j) => (j && j.itens) || []).catch(() => []);
      let L = [];
      try {
        if (!/^#\d+$/.test(t) && window.sb) {
          let q = window.sb.from("sienge_customers").select("id, name");
          if (d.length === 11 || d.length === 14) q = q.or(`cpf.eq.${d},cnpj.eq.${d}`);
          else if (/^\d{1,9}$/.test(t)) q = q.eq("id", Number(t));
          else q = q.ilike("name", "%" + t.replace(/[%_,()]/g, " ").trim().replace(/\s+/g, "%") + "%").order("name").limit(12);
          const r = await q; if (!r.error) L = (r.data || []).slice(0, 12);
        }
      } catch (e) {}
      const leads = await leadsP;
      L = L.concat(leads.map((l) => Object.assign({ lead: true }, l)));
      F.msg = !L.length ? "Nada encontrado. Lead do CV: busque pelo #nº, e-mail ou telefone (o CV não busca por nome)." : "";
      if (L.length === 1) { const s = L[0]; F.cli = s.lead ? { tipo: "cv", id: String(s.idlead), nome: s.nome } : { tipo: "sienge", id: String(s.id), nome: s.name }; }
      else F.sug = L;
      this.pintar();
    },
    async salvar() {
      const c = this.ctx, F = this.form; if (!F.cli) return;
      F.salvando = true; F.erro = ""; this.pintar();
      try {
        await api({ acao: "criar", tipo: c.tipo, enterprise_id: c.enterprise_id, empreendimento: c.empreendimento, unidade: c.unidade, data_cair: c.data_cair || null,
          interessado_tipo: F.cli.tipo, interessado_id: F.cli.id, interessado_nome: F.cli.nome, obs: F.obs || "", ate: F.ate });
        await this.carregar();
        this.fechar(); this.mudou();
        toast(c.tipo === "separado" ? "Lote separado para " + F.cli.nome + "." : F.cli.nome + " está na fila de espera do lote " + c.unidade + ".", "success");
      } catch (e) { F.salvando = false; F.erro = e.message; this.pintar(); }
    },
    mudou() { try { if (this.ctx && typeof this.ctx.aoMudar === "function") this.ctx.aoMudar(); } catch (e) {} },

    /* ---------- aviso: o lote voltou ---------- */
    adiados: new Set(),
    async verificar() {
      if (!window.sb || !temPerm()) return;
      if (typeof window.PopupAtivo === "function" && window.PopupAtivo("sdr-lote-reserva") === false) return;
      if (document.getElementById("lr-aviso") || document.getElementById("lr-ov")) return;
      let r; try { r = await window.sb.from("sdr_lote_reservas").select("*").eq("status", "avisado").order("avisado_em").limit(100); } catch (e) { return; }
      if (!r || r.error) return;
      const eu = usuario().email, corte = Date.now() - DIAS_TODOS * 864e5;
      const lista = (r.data || []).filter((a) => !this.adiados.has(a.id) && (String(a.operador_email).toLowerCase() === eu || new Date(a.avisado_em || a.atualizado_em).getTime() <= corte));
      if (lista.length) { this.avisos = lista; this.pintarAviso(); }
    },
    pintarAviso() {
      css();
      const lista = this.avisos || [];
      let ov = document.getElementById("lr-aviso");
      if (!lista.length) { if (ov) ov.remove(); return; }
      if (!ov) { ov = document.createElement("div"); ov.id = "lr-aviso"; ov.className = "lr-ov"; document.body.appendChild(ov); }
      const eu = usuario().email;
      ov.innerHTML = `<div class="lr-pop" role="dialog" aria-modal="true">
        <div class="lr-cab"><div><strong>🔔 Lote voltou ao estoque</strong><p>${lista.length === 1 ? "O lote que você reservou está disponível de novo." : lista.length + " lotes reservados estão disponíveis de novo."} Fale com o interessado.</p></div>
          <button type="button" class="btn btn-fechar" data-lrdep>Fechar</button></div>
        <div class="lr-corpo">${lista.map((a) => `<div class="lr-al">
          <div class="lr-al-lote">🏡 ${esc(a.empreendimento || a.enterprise_id)} · lote ${esc(a.unidade)}</div>
          <div><b>${esc(a.interessado_nome || "")}</b>${idTag(a.interessado_tipo, a.interessado_id)}${a.obs ? ` <small style="color:#475569">· ${esc(a.obs)}</small>` : ""}</div>
          <small style="color:#64748b">Reservado por ${esc(a.operador_nome || a.operador_email)} em ${esc(dataBr(a.criado_em))}${String(a.operador_email).toLowerCase() !== eu ? ` · <b style="color:#92400e">sem decisão há mais de ${DIAS_TODOS} dias</b>` : ""}</small>
          <div class="lr-al-btns"><button type="button" class="ok" data-lrseg="${esc(a.id)}">Vou seguir com o interessado</button><button type="button" class="no" data-lrdesc="${esc(a.id)}">Não tenho mais interesse</button></div></div>`).join("")}</div>
        <div class="lr-rod"><button type="button" class="btn btn-outline" data-lrdep>Decidir depois</button></div></div>`;
      ov.onclick = async (ev) => {
        const b = ev.target.closest("button"); if (!b) return;
        if (b.hasAttribute("data-lrdep")) { lista.forEach((a) => this.adiados.add(a.id)); ov.remove(); return; }
        const id = b.dataset.lrseg || b.dataset.lrdesc; if (!id) return;
        b.disabled = true;
        try {
          await api({ acao: b.dataset.lrseg ? "seguir" : "descartar", id });
          toast(b.dataset.lrseg ? "Lote separado por 3 dias para o interessado." : "Aviso encerrado.", "success");
          this.avisos = lista.filter((a) => a.id !== id); this.pintarAviso();
          await this.carregar();
          if (window.SdrPainelApp && typeof window.SdrPainelApp.render === "function") window.SdrPainelApp.render();
        } catch (e) { b.disabled = false; toast(e.message, "error"); }
      };
    },
    iniciar() {
      if (this._iniciado) return; this._iniciado = true;
      let n = 0;
      const tentar = () => {
        n++;
        if (!(window.AppState && AppState.currentUser && window.sb)) { if (n < 30) setTimeout(tentar, 1000); return; }
        this.verificar();
        setInterval(() => this.verificar(), 10 * 60 * 1000);
      };
      setTimeout(tentar, 5000);
    }
  };

  window.SdrLoteReserva = R;
  window.PopupPrevias = window.PopupPrevias || {};
  window.PopupPrevias["sdr-lote-reserva"] = function () {
    R.avisos = [{ id: "previa", empreendimento: "17701 - TAGUAI - JARDIM DOS IPES III", enterprise_id: "17701", unidade: "D-169", interessado_tipo: "cv", interessado_id: "0", interessado_nome: "INTERESSADO EXEMPLO", obs: "quer esquina", operador_nome: usuario().nome, operador_email: usuario().email, criado_em: new Date().toISOString() }];
    R.pintarAviso();
    const ov = document.getElementById("lr-aviso"); if (ov) ov.onclick = (e) => { if (e.target.closest("button")) ov.remove(); };
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => R.iniciar()); else R.iniciar();
})();
