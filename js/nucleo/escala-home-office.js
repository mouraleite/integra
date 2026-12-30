/* Férias e ausências do time.
   O home office acabou na empresa: ficou só o cadastro de ausências (férias, atestado, day off, emenda, licença)
   e o calendário de feriados, que outras telas usam (EscalaHomeOffice.ehFeriado).
   Gravado em configuracoes, chave "config/escala_home_office", campo "ausencias". */
const EscalaHomeOffice = {
  MOTIVOS: [
    { id: "ferias", label: "Férias", ico: "🏖️" },
    { id: "atestado", label: "Atestado", ico: "🩺" },
    { id: "dayoff", label: "Day off", ico: "🎈" },
    { id: "emenda", label: "Emenda de feriado", ico: "📅" },
    { id: "licenca", label: "Licença", ico: "👶" },
    { id: "outro", label: "Outro", ico: "📝" }
  ],
  /* Nomes do cadastro antigo (escala), para as ausências já lançadas. */
  LEGADO: { leticia: "Letícia", michelle: "Michelle", lucelia: "Lucélia" },
  state: { ausencias: [], pronto: false },
  filtro: "proximas",

  iso(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  },

  parse(iso) {
    const p = String(iso || "").slice(0, 10).split("-");
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  },

  addDias(iso, n) {
    const d = this.parse(iso);
    d.setDate(d.getDate() + n);
    return this.iso(d);
  },

  hoje() {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    return this.iso(d);
  },

  diaSemana(iso) {
    return this.parse(iso).getDay();
  },

  segundaDaSemana(iso) {
    const d = this.diaSemana(iso);
    const volta = d === 0 ? 6 : d - 1;
    return this.addDias(iso, -volta);
  },

  dataBr(iso) {
    const p = String(iso || "").slice(0, 10).split("-");
    return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : "";
  },

  diaBr(iso) {
    return ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][this.diaSemana(iso)] || "";
  },

  pascoa(ano) {
    const a = ano % 19;
    const b = Math.floor(ano / 100);
    const c = ano % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mes = Math.floor((h + l - 7 * m + 114) / 31);
    const dia = ((h + l - 7 * m + 114) % 31) + 1;
    return this.iso(new Date(ano, mes - 1, dia));
  },

  feriados(ano) {
    const pascoa = this.pascoa(ano);
    const fixos = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"];
    const lista = fixos.map((md) => ano + "-" + md);
    lista.push(this.addDias(pascoa, -48), this.addDias(pascoa, -47), this.addDias(pascoa, -2), this.addDias(pascoa, 60));
    return lista;
  },

  ehFeriado(iso) {
    const ano = Number(String(iso).slice(0, 4));
    return this.feriados(ano).indexOf(iso) >= 0;
  },

  ehFimDeSemana(iso) {
    const d = this.diaSemana(iso);
    return d === 0 || d === 6;
  },

  rotuloMotivo(id) {
    const m = this.MOTIVOS.find((item) => item.id === id);
    return m ? m.label : "Férias";
  },

  icoMotivo(id) {
    const m = this.MOTIVOS.find((item) => item.id === id);
    return m ? m.ico : "📝";
  },

  motivoValido(id) {
    return this.MOTIVOS.some((item) => item.id === id);
  },

  esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  },

  podeEditar() {
    if (typeof window.hasFinCrAction !== "function") return true;
    return !!window.hasFinCrAction("regras_cobranca", "editar");
  },

  /* Pessoas ativas do cadastro de usuários, para escolher na ausência. */
  time() {
    const lista = typeof window.getCrmUsersCached === "function" ? window.getCrmUsersCached() : [];
    const vistos = new Set();
    return (lista || []).filter((u) => {
      const st = String(u && (u.status || u.situacao) || "ATIVO").toUpperCase();
      return u && (u.name || u.nome) && st.indexOf("INATIV") < 0;
    }).map((u) => ({ id: String(u.email || u.name || u.nome).toLowerCase(), nome: String(u.name || u.nome).trim() }))
      .filter((u) => !vistos.has(u.id) && vistos.add(u.id))
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
  },

  normalizar(lista) {
    return (Array.isArray(lista) ? lista : []).map((f) => ({
      id: String((f && f.id) || ("aus-" + Math.random().toString(36).slice(2, 10))),
      pessoa: String((f && f.pessoa) || "").toLowerCase(),
      nome: String((f && f.nome) || "").trim(),
      inicio: String((f && f.inicio) || "").slice(0, 10),
      fim: String((f && f.fim) || "").slice(0, 10),
      motivo: this.motivoValido(f && f.motivo) ? f.motivo : "ferias",
      obs: String((f && f.obs) || "").slice(0, 200)
    })).filter((f) => f.nome && /^\d{4}-\d{2}-\d{2}$/.test(f.inicio) && /^\d{4}-\d{2}-\d{2}$/.test(f.fim) && f.inicio <= f.fim);
  },

  /* Converte o formato da escala antiga ({ leticia: [{inicio, fim, motivo}] }). */
  doLegado(ferias) {
    const out = [];
    Object.keys(ferias || {}).forEach((k) => {
      (Array.isArray(ferias[k]) ? ferias[k] : []).forEach((f, i) => {
        out.push({ id: "leg-" + k + "-" + i, pessoa: k, nome: this.LEGADO[k] || k, inicio: f && f.inicio, fim: f && f.fim, motivo: f && f.motivo });
      });
    });
    return this.normalizar(out);
  },

  doDoc(data) {
    if (!data) return null;
    if (Array.isArray(data.ausencias)) return this.normalizar(data.ausencias);
    if (data.ferias) return this.doLegado(data.ferias);
    return null;
  },

  async carregar() {
    let local = null;
    try { local = this.doDoc(JSON.parse(localStorage.getItem("crm_ausencias_time") || "null")); } catch (e) {}
    let remoto = null;
    if (window.DadosNucleo) {
      try {
        const snap = await window.DadosNucleo.lerConfig("escala_home_office");
        const existe = snap && (typeof snap.exists === "function" ? snap.exists() : snap.exists);
        if (existe) remoto = this.doDoc(snap.data() || {});
      } catch (e) {
        console.warn("[Ausências] leitura", e);
      }
    }
    this.state.ausencias = remoto || local || [];
    this.state.pronto = true;
    try { localStorage.setItem("crm_ausencias_time", JSON.stringify({ ausencias: this.state.ausencias })); } catch (e) {}
  },

  async salvar() {
    const dados = { ausencias: this.state.ausencias, atualizadoEm: new Date().toISOString() };
    try { localStorage.setItem("crm_ausencias_time", JSON.stringify(dados)); } catch (e) {}
    if (!window.DadosNucleo) return;
    await window.DadosNucleo.gravarConfig("escala_home_office", dados, { merge: true });
  },

  /* Quem está fora numa data (usado na Home e por quem precisar). */
  ausenciasNoDia(iso) {
    return this.state.ausencias.filter((f) => f.inicio <= iso && iso <= f.fim);
  },

  ausente(nomeOuEmail, iso) {
    const k = String(nomeOuEmail || "").toLowerCase().trim();
    const n = this.semAcento(k);
    return this.ausenciasNoDia(iso || this.hoje()).find((f) => f.pessoa === k || this.semAcento(f.nome) === n || this.semAcento(f.nome).split(" ")[0] === n.split(" ")[0] && n.indexOf(" ") < 0) || null;
  },

  semAcento(t) {
    return String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  },

  diasEntre(a, b) {
    return Math.round((this.parse(b) - this.parse(a)) / 86400000);
  },

  diasUteis(a, b) {
    let n = 0;
    for (let d = a; d <= b; d = this.addDias(d, 1)) {
      if (!this.ehFimDeSemana(d) && !this.ehFeriado(d)) n += 1;
    }
    return n;
  },

  periodoTxt(f) {
    if (f.inicio === f.fim) return this.dataBr(f.inicio) + " (" + this.diaBr(f.inicio) + ")";
    return this.dataBr(f.inicio) + " a " + this.dataBr(f.fim);
  },

  statusDe(f, hoje) {
    if (f.fim < hoje) return { txt: "Encerrada", cls: "fim" };
    if (f.inicio <= hoje) {
      const volta = this.proximoDiaUtil(f.fim);
      return { txt: "Fora agora · volta " + this.dataBr(volta).slice(0, 5), cls: "agora" };
    }
    const d = this.diasEntre(hoje, f.inicio);
    return { txt: d === 1 ? "Começa amanhã" : "Em " + d + " dias", cls: "breve" };
  },

  proximoDiaUtil(iso) {
    let d = this.addDias(iso, 1);
    while (this.ehFimDeSemana(d) || this.ehFeriado(d)) d = this.addDias(d, 1);
    return d;
  },

  formHtml() {
    const pode = this.podeEditar();
    const dis = pode ? "" : "disabled";
    const pessoas = this.time().map((p) => `<option value="${this.esc(p.id)}">${this.esc(p.nome)}</option>`).join("");
    const motivos = this.MOTIVOS.map((m) => `<option value="${m.id}">${m.ico} ${this.esc(m.label)}</option>`).join("");
    return `<div class="aus-form">
      <label class="aus-f-pessoa">Pessoa<input list="aus-pessoas" id="aus-pessoa" placeholder="Nome de quem vai se ausentar" ${dis}><datalist id="aus-pessoas">${pessoas}</datalist></label>
      <label>Motivo<select id="aus-motivo" ${dis}>${motivos}</select></label>
      <label>Início<input type="date" id="aus-ini" ${dis} onchange="var f=document.getElementById('aus-fim');if(f&&(!f.value||f.value<this.value))f.value=this.value;"></label>
      <label>Fim<input type="date" id="aus-fim" ${dis}></label>
      <label class="aus-f-obs">Observação<input id="aus-obs" maxlength="200" placeholder="Opcional" ${dis}></label>
      <button type="button" class="btn btn-primary" ${dis} onclick="EscalaHomeOffice.adicionar()"><i data-lucide="plus"></i> Lançar</button>
    </div>
    <p id="aus-status" class="aus-status"></p>`;
  },

  calendarioHtml(hoje) {
    // Próximas 5 semanas, de segunda a sexta, com quem está fora em cada dia.
    const ini = this.segundaDaSemana(hoje);
    let html = "";
    for (let w = 0; w < 5; w += 1) {
      let cels = "";
      for (let i = 0; i < 5; i += 1) {
        const d = this.addDias(ini, w * 7 + i);
        const fora = this.ausenciasNoDia(d);
        const fer = this.ehFeriado(d);
        const cls = ["aus-dia", d === hoje ? "is-hoje" : "", d < hoje ? "is-passado" : "", fer ? "is-feriado" : ""].filter(Boolean).join(" ");
        cels += `<div class="${cls}"><span class="aus-dia-n">${this.dataBr(d).slice(0, 5)}</span>${fer ? `<span class="aus-fer">Feriado</span>` : ""}${fora.map((f) => `<span class="aus-tag aus-m-${f.motivo}" title="${this.esc(f.nome + " · " + this.rotuloMotivo(f.motivo))}">${this.icoMotivo(f.motivo)} ${this.esc(f.nome.split(/\s+/)[0])}</span>`).join("")}</div>`;
      }
      html += cels;
    }
    return `<div class="aus-cal"><div class="aus-cal-h">seg</div><div class="aus-cal-h">ter</div><div class="aus-cal-h">qua</div><div class="aus-cal-h">qui</div><div class="aus-cal-h">sex</div>${html}</div>`;
  },

  async render() {
    const root = document.getElementById("content-regra-home-office");
    if (!root) return;
    if (!this.state.pronto) await this.carregar();
    const hoje = this.hoje();
    const pode = this.podeEditar();
    const todas = this.state.ausencias.slice().sort((a, b) => a.inicio.localeCompare(b.inicio) || a.nome.localeCompare(b.nome, "pt"));
    const agora = todas.filter((f) => f.inicio <= hoje && hoje <= f.fim);
    const prox30 = todas.filter((f) => f.inicio > hoje && f.inicio <= this.addDias(hoje, 30));
    const ano = hoje.slice(0, 4);
    const feriasAno = todas.filter((f) => f.motivo === "ferias" && f.inicio.slice(0, 4) === ano);
    const diasFerias = feriasAno.reduce((s, f) => s + this.diasEntre(f.inicio, f.fim) + 1, 0);
    const lista = this.filtro === "todas" ? todas.slice().reverse() : this.filtro === "passadas" ? todas.filter((f) => f.fim < hoje).reverse() : todas.filter((f) => f.fim >= hoje);
    const linhas = lista.map((f) => {
      const st = this.statusDe(f, hoje);
      const dias = this.diasEntre(f.inicio, f.fim) + 1;
      const uteis = this.diasUteis(f.inicio, f.fim);
      return `<tr class="aus-l-${st.cls}">
        <td><div class="aus-pessoa"><span class="aus-av">${this.esc(f.nome.split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase())}</span><b>${this.esc(f.nome)}</b></div></td>
        <td><span class="aus-chip aus-m-${f.motivo}">${this.icoMotivo(f.motivo)} ${this.esc(this.rotuloMotivo(f.motivo))}</span></td>
        <td>${this.esc(this.periodoTxt(f))}</td>
        <td class="is-right">${dias} ${dias === 1 ? "dia" : "dias"}<small class="aus-uteis">${uteis} út${uteis === 1 ? "il" : "eis"}</small></td>
        <td><span class="aus-st aus-st-${st.cls}">${this.esc(st.txt)}</span></td>
        <td class="aus-obs">${this.esc(f.obs || "")}</td>
        <td class="is-center">${pode ? `<button type="button" class="tvig-ico is-danger" title="Remover" onclick="EscalaHomeOffice.remover('${this.esc(f.id)}')"><i data-lucide="trash-2"></i></button>` : ""}</td>
      </tr>`;
    }).join("");
    const kpi = (ico, n, rot, sub) => `<div class="aus-kpi"><span>${ico}</span><div><b>${n}</b><small>${rot}</small>${sub ? `<em>${sub}</em>` : ""}</div></div>`;
    const aba = (id, rot) => `<button type="button" class="aus-aba ${this.filtro === id ? "is-on" : ""}" onclick="EscalaHomeOffice.filtro='${id}';EscalaHomeOffice.render()">${rot}</button>`;
    root.innerHTML = `<div class="aus-page">
      <div class="rg-head"><div><h3 class="rg-titulo"><i data-lucide="calendar-x"></i> Férias e ausências</h3>
        <p class="rg-desc">Férias e ausências do time. Aparecem na Home e no calendário abaixo, para planejar a cobertura.</p></div></div>
      <div class="aus-kpis">
        ${kpi("🚪", agora.length, "Fora hoje", agora.map((f) => f.nome.split(/\s+/)[0]).join(", "))}
        ${kpi("📆", prox30.length, "Nos próximos 30 dias", "")}
        ${kpi("🏖️", diasFerias, "Dias de férias em " + ano, feriasAno.length + " período" + (feriasAno.length === 1 ? "" : "s"))}
      </div>
      <div class="rg-card"><div class="rg-card-h"><h4 class="rg-card-t"><i data-lucide="plus"></i> Nova ausência</h4></div><div class="rg-card-b">${this.formHtml()}</div></div>
      <div class="rg-card"><div class="rg-card-h"><h4 class="rg-card-t"><i data-lucide="calendar-days"></i> Próximas semanas</h4></div><div class="rg-card-b">${this.calendarioHtml(hoje)}</div></div>
      <div class="rg-card">
        <div class="rg-card-h"><h4 class="rg-card-t"><i data-lucide="list"></i> Ausências</h4><div class="aus-abas">${aba("proximas", "Atuais e próximas")}${aba("passadas", "Encerradas")}${aba("todas", "Todas")}</div></div>
        <div class="cc-scroll rg-card-b" style="padding:0"><table class="cc-table aus-tabela">
          <thead><tr><th>Pessoa</th><th>Motivo</th><th>Período</th><th class="is-right">Duração</th><th>Situação</th><th>Observação</th><th></th></tr></thead>
          <tbody>${linhas || `<tr><td colspan="7" class="aus-vazio">Nenhuma ausência ${this.filtro === "passadas" ? "encerrada" : "lançada"}.</td></tr>`}</tbody>
        </table></div>
      </div>
    </div>`;
    if (window.lucide) { try { window.lucide.createIcons({ root: root }); } catch (e) { try { window.lucide.createIcons(); } catch (e2) {} } }
  },

  async adicionar() {
    if (!this.podeEditar()) return;
    const v = (id) => { const el = document.getElementById(id); return el ? String(el.value || "").trim() : ""; };
    const status = document.getElementById("aus-status");
    const nomeDigitado = v("aus-pessoa");
    const inicio = v("aus-ini");
    const fim = v("aus-fim") || inicio;
    const motivo = v("aus-motivo");
    const obs = v("aus-obs");
    if (!nomeDigitado || !inicio || fim < inicio || !this.motivoValido(motivo)) {
      if (status) { status.className = "aus-status is-erro"; status.textContent = "Informe a pessoa, o motivo e o período (o fim não pode ser antes do início)."; }
      return;
    }
    const time = this.time();
    const achado = time.find((p) => p.id === nomeDigitado.toLowerCase() || this.semAcento(p.nome) === this.semAcento(nomeDigitado));
    const pessoa = achado ? achado.id : this.semAcento(nomeDigitado);
    const nome = achado ? achado.nome : nomeDigitado;
    const sobrepoe = this.state.ausencias.find((f) => f.pessoa === pessoa && f.inicio <= fim && inicio <= f.fim);
    if (sobrepoe && !window.confirm(nome + " já tem " + this.rotuloMotivo(sobrepoe.motivo).toLowerCase() + " em " + this.periodoTxt(sobrepoe) + ". Lançar mesmo assim?")) return;
    this.state.ausencias.push({ id: "aus-" + Date.now().toString(36), pessoa, nome, inicio, fim, motivo, obs });
    try {
      await this.salvar();
    } catch (e) {
      if (status) { status.className = "aus-status is-erro"; status.textContent = "Não gravou no banco. Tente de novo."; }
      return;
    }
    await this.render();
    const msg = document.getElementById("aus-status");
    if (msg) { msg.className = "aus-status is-ok"; msg.textContent = this.rotuloMotivo(motivo) + " de " + nome + " lançada: " + this.periodoTxt({ inicio, fim }) + "."; }
    if (window.HomeDashboard && typeof window.HomeDashboard.renderEscalaHome === "function") window.HomeDashboard.renderEscalaHome();
  },

  async remover(id) {
    if (!this.podeEditar()) return;
    const f = this.state.ausencias.find((x) => x.id === id);
    if (!f || !window.confirm("Remover " + this.rotuloMotivo(f.motivo).toLowerCase() + " de " + f.nome + " (" + this.periodoTxt(f) + ")?")) return;
    this.state.ausencias = this.state.ausencias.filter((x) => x.id !== id);
    await this.salvar();
    await this.render();
    if (window.HomeDashboard && typeof window.HomeDashboard.renderEscalaHome === "function") window.HomeDashboard.renderEscalaHome();
  },

  /* Card da Home: quem está fora esta semana e na próxima. */
  htmlHome(eu) {
    const hoje = this.hoje();
    const ini = this.segundaDaSemana(hoje);
    const fim = this.addDias(ini, 13);
    const lista = this.state.ausencias.filter((f) => f.fim >= hoje && f.inicio <= fim).sort((a, b) => a.inicio.localeCompare(b.inicio));
    if (!lista.length) return "";
    const n = this.semAcento(eu);
    const itens = lista.map((f) => {
      const st = this.statusDe(f, hoje);
      const minha = n && (this.semAcento(f.nome) === n || f.pessoa === n);
      return `<div class="aus-home-it ${minha ? "is-eu" : ""}"><span>${this.icoMotivo(f.motivo)}</span><b>${this.esc(f.nome)}</b><span>${this.esc(this.rotuloMotivo(f.motivo))} · ${this.esc(this.periodoTxt(f))}</span><em class="aus-st aus-st-${st.cls}">${this.esc(st.txt)}</em></div>`;
    }).join("");
    return `<div class="eho-home"><h3>Ausências do time · esta semana e a próxima</h3><div class="aus-home">${itens}</div></div>`;
  },

  /* O aviso de home office foi desligado. Mantido vazio para quem ainda chama. */
  avisar() {}
};

window.EscalaHomeOffice = EscalaHomeOffice;
window.AusenciasTime = EscalaHomeOffice;
