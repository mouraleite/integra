/* Central de Comunicados › Réguas (16/12/2026).
   Uma régua por caso, com linha do tempo e tabela, a partir dos mesmos templates da Central de e-mail
   (config/central_email). Nada muda no envio: aprovar, ligar, forçar e editar usam as funções de CentralEmailApp.
     - Inadimplentes: público inadimplentes, por dias de atraso.
     - Adimplentes: público adimplentes ou todos os ativos (disparo manual).
     - Quitados: público quitados (disparo manual).
     - Eventos e avulsos: suspensão do contrato e disparos manuais de inadimplentes. */
(function () {
  "use strict";
  const REGUAS = [
    { id: "inadimplentes", nome: "Inadimplentes", icone: "alert-triangle", cor: "#dc2626", dica: "Clientes com parcela vencida: os avisos saem pelos dias de atraso.", situacao: "inadimplentes", gatilho: "dias_vencido" },
    { id: "adimplentes", nome: "Adimplentes", icone: "smile", cor: "#16a34a", dica: "Clientes em dia (e todos os ativos): comunicados por disparo manual.", situacao: "adimplentes", gatilho: "manual" },
    { id: "quitados", nome: "Quitados", icone: "badge-check", cor: "#2563eb", dica: "Contratos quitados: comunicados por disparo manual.", situacao: "quitados", gatilho: "manual" },
    { id: "eventos", nome: "Eventos e avulsos", icone: "zap", cor: "#7c3aed", dica: "Saem num evento (suspensão do contrato) ou por disparo manual para inadimplentes.", situacao: "inadimplentes", gatilho: "manual" }
  ];

  /** Régua do template (pura). app: funções publicoDe e gatilhoDe da Central. */
  function classificarRegua(t, app) {
    const sit = app.publicoDe(t).situacao;
    if (sit === "adimplentes" || sit === "ativos") return "adimplentes";
    if (sit === "quitados") return "quitados";
    return app.gatilhoDe(t) === "dias_vencido" ? "inadimplentes" : "eventos";
  }
  /** Canais do aviso (selos). */
  function canais(t) {
    const c = [];
    c.push(t && t.wesend ? { k: "wesend", t: "E-mail WeSend" } : { k: "email", t: "E-mail" });
    if (t && t.wesend && t.anexarNex) c.push({ k: "nex", t: "NEX" });
    if (t && t.wesendWhats) c.push({ k: "whats", t: "WhatsApp" });
    if (t && t.dommus) c.push({ k: "conecta", t: "Conecta" });
    if (t && (t.anexarBoletoValido || t.gerarBoleto)) c.push({ k: "boleto", t: "Boleto" });
    return c;
  }
  const estado = (t) => (t.status !== "aprovado" ? "pendente" : t.ativo ? "ligado" : "desligado");
  /** Avisos de controle da régua (puros). */
  function alertas(lista, app) {
    const out = [];
    const ligados = lista.filter((t) => estado(t) === "ligado" && app.gatilhoDe(t) === "dias_vencido");
    const porDia = {};
    ligados.forEach((t) => { const k = Number(t.diasVencido) + "|" + String(t.tag || "") + "|" + JSON.stringify(app.publicoDe(t)); (porDia[k] = porDia[k] || []).push(t); });
    Object.values(porDia).filter((g) => g.length > 1).forEach((g) => out.push(g.length + " avisos ligados no mesmo dia (" + Number(g[0].diasVencido) + ") e para o mesmo público: " + g.map((t) => t.nome).join(", ") + "."));
    const semana = Date.now() - 7 * 864e5;
    lista.filter((t) => estado(t) === "desligado" && t.aprovadoEm && Date.parse(t.aprovadoEm) < semana)
      .forEach((t) => out.push("“" + t.nome + "” está aprovado e desligado desde " + new Date(t.aprovadoEm).toLocaleDateString("pt-BR") + "."));
    return out;
  }

  const CSS = `
.crg-topo { display:flex; gap:12px; align-items:flex-start; justify-content:space-between; flex-wrap:wrap; margin-bottom:14px; }
.crg-topo p { margin:4px 0 0; color:#64748b; font-size:.84rem; }
.crg-resumo { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; margin-bottom:16px; }
.crg-res { border:1px solid #e2e8f0; border-radius:12px; padding:12px 14px; background:#fff; cursor:pointer; text-align:left; font:inherit; }
.crg-res:hover { border-color:#94a3b8; }
.crg-res.is-sel { border-width:2px; padding:11px 13px; box-shadow:0 2px 8px rgba(15,23,42,.08); }
.crg-escolha { padding:22px 16px; border:1px dashed #cbd5e1; border-radius:12px; color:#64748b; font-size:.88rem; text-align:center; background:#f8fafc; }
.crg-res span { display:flex; gap:6px; align-items:center; font-size:.74rem; font-weight:800; text-transform:uppercase; letter-spacing:.03em; }
.crg-res strong { display:block; font-size:1.5rem; color:#0f172a; margin-top:4px; }
.crg-res small { color:#64748b; font-size:.76rem; }
.crg-card { border:1px solid #e2e8f0; border-radius:14px; background:#fff; margin-bottom:18px; overflow:hidden; }
.crg-cab { display:flex; gap:12px; align-items:center; justify-content:space-between; padding:14px 16px; border-bottom:1px solid #f1f5f9; flex-wrap:wrap; }
.crg-cab h3 { margin:0; font-size:1.02rem; display:flex; gap:8px; align-items:center; }
.crg-cab p { margin:3px 0 0; color:#64748b; font-size:.8rem; }
.crg-cont { display:flex; gap:6px; flex-wrap:wrap; }
.crg-cont b { font-size:.74rem; padding:3px 9px; border-radius:999px; background:#f1f5f9; color:#334155; }
.crg-cont b.is-on { background:#dcfce7; color:#166534; }
.crg-cont b.is-pend { background:#ffedd5; color:#9a3412; }
.crg-alertas { margin:10px 16px 0; padding:8px 12px; border-radius:10px; background:#fff7ed; border:1px solid #fed7aa; color:#9a3412; font-size:.8rem; }
.crg-alertas div + div { margin-top:3px; }
.crg-linha { position:relative; margin:14px 26px 6px; height:150px; }
.crg-eixo { position:absolute; left:0; right:0; top:74px; height:4px; background:#e2e8f0; border-radius:2px; }
.crg-venc { position:absolute; top:52px; width:4px; height:48px; background:#dc2626; border-radius:2px; transform:translateX(-50%); }
.crg-venc-rot { position:absolute; top:24px; transform:translateX(-50%); color:#dc2626; font-size:.68rem; font-weight:800; white-space:nowrap; }
.crg-pt { position:absolute; top:62px; transform:translateX(-50%); display:flex; flex-direction:column; align-items:center; gap:4px; background:none; border:0; padding:0; cursor:pointer; font:inherit; }
.crg-bola { width:24px; height:24px; border-radius:50%; border:4px solid #fff; box-shadow:0 0 0 2px currentColor; background:currentColor; }
.crg-pt.is-ligado { color:#16a34a; } .crg-pt.is-desligado { color:#94a3b8; } .crg-pt.is-pendente { color:#f97316; }
.crg-pt-rot { position:absolute; width:150px; text-align:center; font-size:.68rem; font-weight:700; color:#334155; line-height:1.2; }
.crg-pt.em-cima .crg-pt-rot { bottom:34px; } .crg-pt.em-baixo .crg-pt-rot { top:34px; }
.crg-pt-rot em { display:block; font-style:normal; color:currentColor; font-weight:800; }
.crg-pt-n { position:absolute; top:-6px; right:-10px; background:#0f172a; color:#fff; font-size:.6rem; border-radius:999px; padding:1px 5px; }
.crg-linha.is-baixa { height:96px; } .crg-linha.is-baixa .crg-eixo { top:66px; } .crg-linha.is-baixa .crg-pt { top:54px; }
.crg-sem { padding:18px 16px; color:#64748b; font-size:.84rem; }
.crg-leg { display:flex; gap:14px; flex-wrap:wrap; padding:0 16px 8px; font-size:.72rem; color:#64748b; }
.crg-leg i { display:inline-block; width:10px; height:10px; border-radius:50%; margin-right:4px; vertical-align:-1px; }
.crg-tab td { vertical-align:middle; }
.crg-tab tr.crg-foco td { background:#fef9c3 !important; transition:background .6s; }
.crg-selos { display:flex; gap:4px; flex-wrap:wrap; }
.crg-selo { font-size:.66rem; font-weight:800; padding:2px 7px; border-radius:6px; background:#f1f5f9; color:#334155; }
.crg-selo.k-wesend, .crg-selo.k-email { background:#dbeafe; color:#1e40af; }
.crg-selo.k-nex { background:#ffedd5; color:#c2410c; } .crg-selo.k-whats { background:#dcfce7; color:#166534; }
.crg-selo.k-conecta { background:#ede9fe; color:#6d28d9; } .crg-selo.k-boleto { background:#fef3c7; color:#92400e; }
.crg-pub { font-size:.76rem; color:#475569; }
.crg-nome strong { display:block; } .crg-nome small { color:#64748b; font-size:.72rem; }
@media (max-width: 1100px) { .crg-resumo { grid-template-columns:repeat(2,minmax(0,1fr)); } }`;

  const Reguas = {
    REGUAS,
    classificarRegua,
    canais,
    alertas,
    css() {
      if (document.getElementById("crg-css")) return;
      const st = document.createElement("style"); st.id = "crg-css"; st.textContent = CSS; document.head.appendChild(st);
    },
    grupos(app) {
      const g = {}; REGUAS.forEach((r) => { g[r.id] = []; });
      (app.state.templates || []).forEach((t) => g[classificarRegua(t, app)].push(t));
      g.inadimplentes.sort((a, b) => Number(a.diasVencido) - Number(b.diasVencido) || String(a.nome).localeCompare(String(b.nome), "pt"));
      ["adimplentes", "quitados", "eventos"].forEach((k) => g[k].sort((a, b) => String(a.nome).localeCompare(String(b.nome), "pt")));
      return g;
    },
    enviosHoje(app, t) {
      const m = app.state.envios || {}, p = String(t.id) + "|";
      let n = 0; for (const k in m) if (k.indexOf(p) === 0 && m[k] && m[k].status === "enviado") n++;
      return n;
    },
    rotuloQuando(app, t) {
      if (app.ehSuspensao(t)) return "ao suspender";
      if (app.gatilhoDe(t) === "dias_vencido") return Number(t.diasVencido) + (Number(t.diasVencido) === 1 ? " dia" : " dias");
      return app.frequenciaDe(t) === "unico" ? "disparo único" : "manual";
    },
    publicoTxt(app, t) {
      const tag = app.publicoDe(t).situacao === "inadimplentes" && t.tag ? app.rotuloTag(t.tag) : "";
      return [tag, app.resumoPublico(t)].filter(Boolean).join(" · ");
    },
    /** Linha do tempo: inadimplentes em escala de dias; as outras em sequência. */
    linhaHtml(app, r, lista) {
      const esc = (s) => app.esc(s);
      if (!lista.length) return "";
      const pontos = [];
      if (r.id === "inadimplentes") {
        const max = Math.max(30, ...lista.map((t) => Number(t.diasVencido) || 0));
        const ini = -Math.max(5, Math.round(max * 0.08)), fim = max + Math.max(5, Math.round(max * 0.06));
        const x = (d) => ((d - ini) / (fim - ini)) * 100;
        const porDia = {};
        lista.forEach((t) => { const d = Number(t.diasVencido) || 0; (porDia[d] = porDia[d] || []).push(t); });
        Object.keys(porDia).map(Number).sort((a, b) => a - b).forEach((d, i) => pontos.push({ x: x(d), itens: porDia[d], rot: d + (d === 1 ? " dia" : " dias"), cima: i % 2 === 0 }));
        return `<div class="crg-linha"><div class="crg-eixo"></div><div class="crg-venc" style="left:${x(0)}%"></div><div class="crg-venc-rot" style="left:${x(0)}%">VENCIMENTO</div>${this.pontosHtml(app, r, pontos)}</div>`;
      }
      const n = lista.length;
      lista.forEach((t, i) => pontos.push({ x: n === 1 ? 50 : 6 + (88 * i) / (n - 1), itens: [t], rot: this.rotuloQuando(app, t), cima: n > 6 ? i % 2 === 0 : true }));
      return `<div class="crg-linha${n > 6 ? "" : " is-baixa"}"><div class="crg-eixo"></div>${this.pontosHtml(app, r, pontos)}</div>`;
    },
    pontosHtml(app, r, pontos) {
      const esc = (s) => app.esc(s);
      const ordem = { pendente: 0, ligado: 1, desligado: 2 };
      return pontos.map((p) => {
        const st = p.itens.map(estado).sort((a, b) => ordem[a] - ordem[b])[0];
        const nomes = p.itens.map((t) => t.nome);
        return `<button type="button" class="crg-pt is-${st} ${p.cima ? "em-cima" : "em-baixo"}" style="left:${p.x}%" title="${esc(nomes.join("\n"))}" onclick="CentralReguas.focar('${esc(p.itens[0].id)}')">
          <span class="crg-bola"></span>${p.itens.length > 1 ? `<span class="crg-pt-n">${p.itens.length}</span>` : ""}
          <span class="crg-pt-rot">${esc(nomes[0].length > 34 ? nomes[0].slice(0, 32) + "…" : nomes[0])}${p.itens.length > 1 ? ` +${p.itens.length - 1}` : ""}<em>${esc(p.rot)}</em></span></button>`;
      }).join("");
    },
    tabelaHtml(app, r, lista) {
      const esc = (s) => app.esc(s), admin = app.souAdmin(), pode = app.podeEditar();
      const aprov = (t) => t.status === "aprovado"
        ? `<span class="cem-sit is-on" title="${t.aprovadoEm ? "Aprovado em " + esc(new Date(t.aprovadoEm).toLocaleDateString("pt-BR")) : "Aprovado"}">✓ Aprovado</span>`
        : admin ? `<button type="button" class="cem-aprovar" onclick="CentralEmailApp.abrirAprovacao('${esc(t.id)}')"><i data-lucide="check" style="width:14px;height:14px;"></i> Aprovar</button>` : `<span class="cem-sit is-pendente">Aguardando</span>`;
      const regua = (t) => {
        if (t.status !== "aprovado") return `<span class="cem-switch is-travado" title="Aprove o template primeiro."><span class="cem-switch-trilho"><span class="cem-switch-bola"></span></span><span class="cem-switch-txt">Aprove primeiro</span></span>`;
        if (!admin) return `<span class="cem-sit ${t.ativo ? "is-on" : "is-off"}">${t.ativo ? "Ligada" : "Desligada"}</span>`;
        return `<button type="button" role="switch" aria-checked="${t.ativo ? "true" : "false"}" class="cem-switch${t.ativo ? " is-on" : ""}" onclick="CentralEmailApp.alternarAtivo('${esc(t.id)}')"><span class="cem-switch-trilho"><span class="cem-switch-bola"></span></span><span class="cem-switch-txt">${t.ativo ? "Ligada" : "Desligada"}</span></button>`;
      };
      const freq = (t) => (app.ehSuspensao(t) ? "No evento" : app.frequenciaDe(t) === "unico" ? "Único" : app.intervaloDe(t) > 1 ? "A cada " + app.intervaloDe(t) + " dias" : "Recorrente");
      const linhas = lista.map((t) => `<tr id="crg-l-${esc(t.id)}" class="${estado(t) === "desligado" ? "cem-desligada" : ""}">
        <td class="crg-nome"><strong>${esc(t.nome)}</strong>${t.criadoPorNome ? `<small>Criado por ${esc(t.criadoPorNome)}</small>` : ""}</td>
        <td><b>${esc(this.rotuloQuando(app, t))}</b></td>
        <td class="crg-pub cem-quebra" title="${esc(this.publicoTxt(app, t))}">${esc(this.publicoTxt(app, t))}</td>
        <td>${esc(freq(t))}</td>
        <td><div class="crg-selos">${canais(t).map((c) => `<span class="crg-selo k-${c.k}">${esc(c.t)}</span>`).join("")}</div></td>
        <td class="is-center">${aprov(t)}</td>
        <td class="is-center">${regua(t)}</td>
        <td class="is-center">${app.state.envios ? this.enviosHoje(app, t) : "—"}</td>
        <td class="is-center cem-acoes">
          <button type="button" class="tvig-ico" title="Ver" onclick="CentralEmailApp.verTemplate('${esc(t.id)}')"><i data-lucide="eye" style="width:15px;height:15px;"></i></button>
          ${admin && t.status === "aprovado" && !app.ehSuspensao(t) ? `<button type="button" class="tvig-ico" title="${app.gatilhoDe(t) === "manual" ? "Disparar agora para o público do template" : "Forçar envio agora"}" onclick="CentralEmailApp.forcarEnvio('${esc(t.id)}')"><i data-lucide="send" style="width:15px;height:15px;"></i></button>` : ""}
          ${pode ? `<button type="button" class="tvig-ico" title="Editar" onclick="CentralEmailApp.editar('${esc(t.id)}')"><i data-lucide="pencil" style="width:15px;height:15px;"></i></button>` : ""}
        </td></tr>`).join("");
      return `<div class="cc-scroll"><table class="cc-table is-confortavel cem-tabela crg-tab">
        <colgroup><col style="width:22%"><col style="width:124px"><col><col style="width:110px"><col style="width:170px"><col style="width:130px"><col style="width:160px"><col style="width:84px"><col style="width:110px"></colgroup>
        <thead><tr><th>Aviso</th><th>Quando</th><th>Público</th><th>Frequência</th><th>Canais</th><th class="is-center">Aprovação</th><th class="is-center">Régua</th><th class="is-center">Envios hoje</th><th class="is-center">Ações</th></tr></thead>
        <tbody>${linhas || `<tr><td colspan="9" class="crg-sem">Nenhum aviso nesta régua.</td></tr>`}</tbody></table></div>`;
    },
    /** 16/12/2026: régua escolhida nos cartões do topo (só ela mostra os detalhes); guardada na aba do navegador. */
    selecionada() {
      let id = "";
      try { id = sessionStorage.getItem("crg-regua") || ""; } catch (e) { id = this._sel || ""; }
      return REGUAS.some((r) => r.id === id) ? id : "";
    },
    escolher(id) {
      const novo = this.selecionada() === id ? "" : id;
      this._sel = novo;
      try { if (novo) sessionStorage.setItem("crg-regua", novo); else sessionStorage.removeItem("crg-regua"); } catch (e) {}
      if (window.CentralEmailApp && typeof window.CentralEmailApp.render === "function") window.CentralEmailApp.render();
    },
    html(app) {
      this.css();
      const sel = this.selecionada();
      const esc = (s) => app.esc(s), g = this.grupos(app), pode = app.podeEditar();
      const conta = (l) => ({ n: l.length, on: l.filter((t) => estado(t) === "ligado").length, pend: l.filter((t) => estado(t) === "pendente").length });
      const resumo = REGUAS.map((r) => { const c = conta(g[r.id]); const on = sel === r.id; return `<button type="button" class="crg-res${on ? " is-sel" : ""}" aria-pressed="${on}" title="${on ? "Fechar esta régua" : "Ver esta régua"}" style="${on ? `border-color:${r.cor};background:${r.cor}0f;` : ""}" onclick="CentralReguas.escolher('${r.id}')"><span style="color:${r.cor}"><i data-lucide="${r.icone}" style="width:14px;height:14px;"></i>${esc(r.nome)}</span><strong>${c.n}</strong><small>${c.on} ligado(s)${c.pend ? " · " + c.pend + " aguardando aprovação" : ""}</small></button>`; }).join("");
      const cards = REGUAS.filter((r) => r.id === sel).map((r) => {
        const l = g[r.id], c = conta(l), al = alertas(l, app);
        return `<section class="crg-card" id="crg-${r.id}">
          <div class="crg-cab"><div><h3 style="color:${r.cor}"><i data-lucide="${r.icone}" style="width:18px;height:18px;"></i>${esc(r.nome)}</h3><p>${esc(r.dica)}</p></div>
            <div class="crg-cont"><b>${c.n} aviso(s)</b><b class="is-on">${c.on} ligado(s)</b>${c.pend ? `<b class="is-pend">${c.pend} aguardando aprovação</b>` : ""}
              ${pode ? `<button type="button" class="btn btn-outline btn-sm" onclick="CentralReguas.novo('${r.id}')"><i data-lucide="plus" style="width:14px;height:14px;"></i> Novo aviso</button>` : ""}</div></div>
          ${r.id === "inadimplentes" ? `<div class="crg-alertas" style="background:#f8fafc;border-color:#e2e8f0;color:#475569">Acordo judicial quebrado: o e-mail sai aos 31 dias de atraso; depois do envio, a tag da fila passa a <b>Acordo Judicial - Alterar p/ Sub judice Sienge</b>. O envio sai quando o template está aprovado e a régua ligada.</div>` : ""}
          ${al.length ? `<div class="crg-alertas">${al.map((a) => `<div>⚠ ${esc(a)}</div>`).join("")}</div>` : ""}
          ${this.linhaHtml(app, r, l)}
          ${l.length ? `<div class="crg-leg"><span><i style="background:#16a34a"></i>Ligado</span><span><i style="background:#94a3b8"></i>Desligado</span><span><i style="background:#f97316"></i>Aguardando aprovação</span></div>` : ""}
          ${this.tabelaHtml(app, r, l)}
        </section>`;
      }).join("");
      return `<div class="crg-topo"><div><h3 style="margin:0;font-size:1.1rem;">Réguas de comunicação</h3><p>Escolha a régua para ver a linha do tempo e os avisos. Clique no ponto da linha do tempo para achar o aviso na tabela.</p></div></div>
        <div class="crg-resumo">${resumo}</div>${cards || `<div class="crg-escolha">Escolha uma régua acima para ver a linha do tempo e os avisos.</div>`}`;
    },
    focar(id) {
      const tr = document.getElementById("crg-l-" + id); if (!tr) return;
      tr.scrollIntoView({ behavior: "smooth", block: "center" });
      tr.classList.add("crg-foco"); setTimeout(() => tr.classList.remove("crg-foco"), 1800);
    },
    novo(id) {
      const r = REGUAS.find((x) => x.id === id) || REGUAS[0];
      const app = window.CentralEmailApp; if (!app) return;
      app._preset = { publico: { situacao: r.situacao }, gatilho: r.gatilho };
      app.editar("");
    }
  };
  window.CentralReguas = Reguas;
  if (typeof module !== "undefined" && module.exports) module.exports = Reguas;
})();
