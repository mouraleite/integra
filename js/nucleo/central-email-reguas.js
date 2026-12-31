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
    { id: "eventos", nome: "Eventos e avulsos", icone: "zap", cor: "#1b8253", dica: "Saem quando algo acontece no contrato (CEC, suspensão, compra, quitação) ou numa campanha manual.", situacao: "inadimplentes", gatilho: "manual" }
  ];

  /** Régua do template (pura). app: funções publicoDe e gatilhoDe da Central. */
  function classificarRegua(t, app) {
    if (typeof app.ehEvento === "function" && app.ehEvento(t)) return "eventos";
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
  // 30/12/2026 (Israel): NEX e boleto vão na coluna Anexos; Canais fica só com e-mail, WhatsApp e Conecta.
  const ANEXO = { nex: true, boleto: true };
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
.crg-sit { display:flex; justify-content:center; align-items:center; }
.crg-sem-anexo { color:#94a3b8; }
.crg-topo { display:flex; gap:12px; align-items:flex-start; justify-content:space-between; flex-wrap:wrap; margin-bottom:14px; }
.crg-topo p { margin:4px 0 0; color:#64748b; font-size:.84rem; }
.crg-prio { border:1px solid #cbd5e1; border-radius:12px; background:#fff; padding:16px 18px; margin-bottom:16px; }
.crg-prio-cab { display:flex; gap:16px; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; }
.crg-prio-cab h3 { margin:0; font-size:1rem; color:#105436; }
.crg-prio-cab p { margin:6px 0 0; color:#334155; font-size:.84rem; max-width:640px; line-height:1.45; }
.crg-prio-kpis { display:flex; gap:10px; flex-wrap:wrap; }
.crg-prio-kpi { min-width:130px; border:1px solid #cbd5e1; border-radius:10px; padding:8px 12px; background:#f8fafc; }
.crg-prio-kpi strong { display:block; font-size:1.35rem; color:#1e293b; }
.crg-prio-kpi span { font-size:.74rem; color:#475569; }
.crg-prio-kpi.is-ok strong { color:#1b8253; }
.crg-prio-kpi.is-alerta { border-color:#f37021; background:#fff7ed; }
.crg-prio-kpi.is-alerta strong { color:#c2410c; }
.crg-prio-iv { display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin:14px 0 10px; font-size:.86rem; color:#1e293b; }
.crg-prio-iv label { font-weight:700; }
.crg-prio-iv input { width:70px; padding:5px 8px; border:1px solid #94a3b8; border-radius:8px; font-size:.9rem; }
.crg-prio-iv input:focus { outline:none; border-color:#1b8253; box-shadow:0 0 0 3px rgba(27,130,83,.18); }
.crg-prio-tab tr[draggable="true"] { cursor:grab; }
.crg-prio-tab td { white-space:nowrap; overflow:visible; max-width:none; }
.crg-prio-tab { table-layout:auto; }
.crg-prio-n { font-weight:800; color:#105436; }
.crg-prio-grip { vertical-align:-2px; margin-right:4px; color:#94a3b8; }
.crg-prio-rod { display:flex; justify-content:space-between; align-items:center; gap:10px; margin-top:10px; flex-wrap:wrap; }
.crg-prio-rod small { color:#475569; }
.crg-resumo { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; margin-bottom:16px; }
.crg-res { border:1px solid #e2e8f0; border-radius:12px; padding:12px 14px; background:#fff; cursor:pointer; text-align:left; font:inherit; }
.crg-res:hover { border-color:#94a3b8; }
.crg-res.is-sel { border-width:2px; padding:11px 13px; box-shadow:0 2px 8px rgba(15,23,42,.08); }
.crg-escolha { padding:22px 16px; border:1px dashed #cbd5e1; border-radius:12px; color:#64748b; font-size:.88rem; text-align:center; background:#f8fafc; }
.crg-res span { display:flex; gap:6px; align-items:center; font-size:.74rem; font-weight:800; text-transform:uppercase; letter-spacing:.03em; }
.crg-res strong { display:block; font-size:1.5rem; color:#0f172a; margin-top:4px; }
.crg-res small { color:#64748b; font-size:.76rem; }
.crg-grupo td { background:#fff; border-top:1px solid #e2e8f0; box-shadow:inset 3px 0 0 #f37021; padding:14px 14px 6px !important; white-space:nowrap; }
.crg-grupo b { color:#105436; font-size:.7rem; font-weight:800; text-transform:uppercase; letter-spacing:.06em; }
.crg-grupo small { color:#94a3b8; font-size:.74rem; font-weight:400; margin-left:8px; }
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
.crg-selo.k-conecta { background:#e6f2ec; color:#1b8253; } .crg-selo.k-boleto { background:#fef3c7; color:#92400e; }
.crg-pub { font-size:.76rem; color:#475569; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:1px; }
.crg-nome strong { display:block; } .crg-nome small { color:#64748b; font-size:.72rem; }
.crgw-ov { position:fixed; inset:0; background:rgba(15,23,42,.45); z-index:10050; display:flex; align-items:center; justify-content:center; padding:16px; }
.crgw-box { background:#fff; border-radius:16px; width:min(980px,100%); max-height:92vh; display:flex; flex-direction:column; box-shadow:0 20px 50px rgba(15,23,42,.3); }
.crgw-cab { display:flex; justify-content:space-between; align-items:center; padding:14px 18px; border-bottom:1px solid #f1f5f9; }
.crgw-cab h3 { margin:0; font-size:1.05rem; }
.crgw-passos { display:flex; gap:6px; padding:10px 18px; border-bottom:1px solid #f1f5f9; flex-wrap:wrap; }
.crgw-passo { font-size:.74rem; font-weight:700; padding:4px 10px; border-radius:999px; background:#f1f5f9; color:#64748b; }
.crgw-passo.is-on { background:#105436; color:#fff; } .crgw-passo.is-ok { background:#dcfce7; color:#166534; }
.crgw-corpo { padding:16px 18px; overflow:auto; flex:1; }
.crgw-opcoes { display:grid; grid-template-columns:repeat(auto-fill,minmax(200px,1fr)); gap:10px; }
.crgw-op { text-align:left; border:1px solid #e2e8f0; border-radius:12px; padding:12px 14px; background:#fff; cursor:pointer; font:inherit; }
.crgw-op:hover { border-color:#94a3b8; } .crgw-op.is-sel { border:2px solid #105436; padding:11px 13px; background:#f0f7f3; }
.crgw-op b { display:flex; gap:6px; align-items:center; font-size:.9rem; color:#0f172a; } .crgw-op small { display:block; margin-top:4px; color:#64748b; font-size:.76rem; line-height:1.35; }
.crgw-campo { display:flex; flex-direction:column; gap:4px; font-size:.8rem; font-weight:700; color:#334155; margin-top:12px; }
.crgw-campo textarea, .crgw-campo input { font:inherit; font-weight:400; border:1px solid #cbd5e1; border-radius:10px; padding:8px 10px; }
.crgw-campo textarea { min-height:90px; resize:vertical; }
.crgw-ia { display:grid; grid-template-columns:minmax(0,340px) minmax(0,1fr); gap:14px; margin-top:12px; }
.crgw-previa { border:1px solid #e2e8f0; border-radius:12px; min-height:320px; background:#f8fafc; overflow:hidden; }
.crgw-previa iframe { width:100%; height:520px; border:0; background:#fff; }
.crgw-previa p { padding:18px; color:#64748b; font-size:.84rem; margin:0; }
.crgw-nota { color:#64748b; font-size:.78rem; margin:8px 0 0; } .crgw-erro { color:#b91c1c; font-size:.8rem; margin:8px 0 0; }
.crgw-rod { display:flex; justify-content:space-between; gap:8px; padding:12px 18px; border-top:1px solid #f1f5f9; }
@media (max-width: 760px) { .crgw-ia { grid-template-columns:1fr; } }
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
      if (app.ehSuspensao(t)) return "ao suspender (CEC suspensiva)";
      if (app.ehCec && app.ehCec(t)) return "ao gerar a CEC (NEX)";
      if (typeof app.ehEvento === "function" && app.ehEvento(t)) return app.rotuloEvento(t.gatilho).toLowerCase() + (app.diasEventoDe(t) ? " + " + app.diasEventoDe(t) + "d" : "");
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
        return `<button type="button" class="crg-pt is-${st} ${p.cima ? "em-cima" : "em-baixo"}" style="left:${p.x}%" title="${esc(nomes.join("\n"))}" onclick="CentralReguas.focar('${esc(p.itens.map((t) => t.id).join(","))}')">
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
      // 30/12/2026 (Israel): Aprovação e Régua numa coluna só. Antes de aprovar, só o botão; depois, o interruptor.
      const situacao = (t) => t.status === "aprovado" ? regua(t) : aprov(t);
      const ehEv = r.id === "eventos";
      const freq = (t) => (app.ehSuspensao(t) || (app.ehCec && app.ehCec(t)) || (app.ehEvento && app.ehEvento(t)) ? "No evento" : app.frequenciaDe(t) === "unico" ? "Único" : app.intervaloDe(t) > 1 ? "A cada " + app.intervaloDe(t) + " dias" : "Recorrente");
      const linha = (t) => `<tr id="crg-l-${esc(t.id)}" class="${estado(t) === "desligado" ? "cem-desligada" : ""}">
        <td class="crg-nome"><strong>${esc(t.nome)}</strong><small>${ehEv ? "Sai " + esc(this.rotuloQuando(app, t)) : t.criadoPorNome ? "Criado por " + esc(t.criadoPorNome) : ""}</small></td>
        ${ehEv ? "" : `<td><b>${esc(this.rotuloQuando(app, t))}</b></td>`}
        <td class="crg-pub" title="${esc(this.publicoTxt(app, t))}">${esc(this.publicoTxt(app, t))}</td>
        ${ehEv ? "" : `<td>${esc(freq(t))}</td>`}
        <td><div class="crg-selos">${canais(t).filter((c) => !ANEXO[c.k]).map((c) => `<span class="crg-selo k-${c.k}">${esc(c.t)}</span>`).join("")}</div></td>
        <td><div class="crg-selos">${canais(t).filter((c) => ANEXO[c.k]).map((c) => `<span class="crg-selo k-${c.k}">${esc(c.t)}</span>`).join("") || `<span class="crg-sem-anexo">—</span>`}</div></td>
        <td class="is-center"><div class="crg-sit">${situacao(t)}</div></td>
        <td class="is-center">${app.state.envios ? this.enviosHoje(app, t) : "—"}</td>
        <td class="is-center cem-acoes">
          <button type="button" class="tvig-ico" title="Ver" onclick="CentralEmailApp.verTemplate('${esc(t.id)}')"><i data-lucide="eye" style="width:15px;height:15px;"></i></button>
          ${admin && t.status === "aprovado" && !app.ehSuspensao(t) && !(app.ehCec && app.ehCec(t)) ? `<button type="button" class="tvig-ico" title="${app.gatilhoDe(t) === "manual" ? "Disparar agora para o público do template" : "Forçar envio agora"}" onclick="CentralEmailApp.forcarEnvio('${esc(t.id)}')"><i data-lucide="send" style="width:15px;height:15px;"></i></button>` : ""}
          ${pode ? `<button type="button" class="tvig-ico" title="Editar" onclick="CentralEmailApp.editar('${esc(t.id)}')"><i data-lucide="pencil" style="width:15px;height:15px;"></i></button>` : ""}
        </td></tr>`;
      const nCol = ehEv ? 7 : 9;
      // 29/12/2026: em Eventos, a NEX (CEC) e a suspensão por cláusula aparecem como comunicações separadas.
      let linhas;
      if (r.id === "eventos") {
        const ehCec = (t) => !!(app.ehCec && app.ehCec(t));
        const grupos = [
          { nome: "Cancelamento pela NEX (CEC)", dica: "Sai ao gerar a CEC na ficha ou ao cancelar no Sienge (NEX cumprida, sem construção, até 10% pago), com a CEC anexa. O cancelamento também avisa o Teams Comunicação Distratos.", l: lista.filter(ehCec) },
          { nome: "Suspensão por cláusula suspensiva", dica: "Sai ao efetivar a suspensão, com a carta anexa.", l: lista.filter((t) => app.ehSuspensao(t)) },
          { nome: "Outros eventos e campanhas", dica: "", l: lista.filter((t) => !ehCec(t) && !app.ehSuspensao(t)) }
        ];
        // 30/12/2026 (Israel): sem as faixas de grupo, só a ordem (CEC, suspensão, outros); o "quando sai" fica na linha.
        linhas = grupos.map((g) => g.l.map(linha).join("")).join("");
      } else linhas = lista.map(linha).join("");
      return `<div class="cc-scroll"><table class="cc-table is-confortavel cem-tabela crg-tab">
        ${ehEv
          ? `<colgroup><col style="width:32%"><col><col style="width:150px"><col style="width:110px"><col style="width:160px"><col style="width:90px"><col style="width:120px"></colgroup>
        <thead><tr><th>Aviso</th><th>Público</th><th>Canais</th><th>Anexos</th><th class="is-center">Situação</th><th class="is-center">Envios hoje</th><th class="is-center">Ações</th></tr></thead>`
          : `<colgroup><col style="width:23%"><col style="width:110px"><col><col style="width:120px"><col style="width:140px"><col style="width:110px"><col style="width:160px"><col style="width:90px"><col style="width:120px"></colgroup>
        <thead><tr><th>Aviso</th><th>Quando</th><th>Público</th><th>Frequência</th><th>Canais</th><th>Anexos</th><th class="is-center">Situação</th><th class="is-center">Envios hoje</th><th class="is-center">Ações</th></tr></thead>`}
        <tbody>${linhas || `<tr><td colspan="${nCol}" class="crg-sem">Nenhum aviso nesta régua.</td></tr>`}</tbody></table></div>`;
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
            <div class="crg-cont"><b class="${c.pend ? "is-pend" : c.on ? "is-on" : ""}">${c.n} ${c.n === 1 ? "aviso" : "avisos"} · ${c.on} ${c.on === 1 ? "ligado" : "ligados"}${c.pend ? ` · ${c.pend} aguardando aprovação` : ""}</b>
              ${pode ? (r.id === "eventos"
                ? `<button type="button" class="btn btn-primary btn-sm" onclick="CentralReguas.criarEvento()"><i data-lucide="sparkles" style="width:14px;height:14px;"></i> Criar evento</button>`
                : `<button type="button" class="btn btn-outline btn-sm" onclick="CentralReguas.novo('${r.id}')"><i data-lucide="plus" style="width:14px;height:14px;"></i> Novo aviso</button>`) : ""}</div></div>
          ${al.length ? `<div class="crg-alertas">${al.map((a) => `<div>⚠ ${esc(a)}</div>`).join("")}</div>` : ""}
          ${r.id === "eventos" ? "" : this.linhaHtml(app, r, l)}
          ${l.length && r.id !== "eventos" ? `<div class="crg-leg"><span><i style="background:#16a34a"></i>Ligado</span><span><i style="background:#94a3b8"></i>Desligado</span><span><i style="background:#f97316"></i>Aguardando aprovação</span></div>` : ""}
          ${this.tabelaHtml(app, r, l)}
          ${r.id === "eventos" ? this.avisoInternoHtml(app) + this.boletoAvulsoHtml(app) : ""}
        </section>`;
      }).join("");
      return `<div class="crg-topo"><div><h3 style="margin:0;font-size:1.1rem;">Réguas de comunicação</h3><p>Escolha a régua para ver a linha do tempo e os avisos. Clique no ponto da linha do tempo para achar o aviso na tabela.</p></div>
          <button type="button" class="btn ${this._prioAberta ? "btn-primary" : "btn-outline"} btn-sm" onclick="CentralReguas.abrirPrioridade()"><i data-lucide="list-ordered" style="width:14px;height:14px;"></i> Prioridade e intervalo</button></div>
        ${this._prioAberta ? this.prioridadeHtml(app) : ""}
        <div class="crg-resumo">${resumo}</div>${cards || `<div class="crg-escolha">Escolha uma régua acima para ver a linha do tempo e os avisos.</div>`}`;
    },

    /* 31/12/2026 (Israel): ordem de prioridade das réguas de cobrança (arrastar ou setas) e intervalo mínimo entre
       comunicados ao mesmo cliente. Regra em central-email-prioridade.js; vale na régua automática, no Forçar envio
       e no servidor. Grava em configuracoes "config/central_email_regua". Só o administrador altera. */
    abrirPrioridade() {
      const app = window.CentralEmailApp; if (!app) return;
      this._prioAberta = !this._prioAberta;
      if (this._prioAberta) {
        this._prio = null;
        app.lerConfigRegua(true).then((cfg) => {
          const P = window.CentralEmailPrioridade;
          this._prio = { cfg, ordem: P.ordenar(this.templatesPrioridade(app), cfg.ordem).map((t) => String(t.id)), intervalo: cfg.intervaloMinimoDias, mudou: false };
          app.render();
        }).catch(() => { this._prio = { erro: true }; app.render(); });
        this.carregarConflitos(app);
      }
      app.render();
    },
    templatesPrioridade(app) {
      return (app.state.templates || []).filter((t) => t && app.gatilhoDe(t) === "dias_vencido" && app.publicoDe(t).situacao === "inadimplentes" && t.destino !== "fixo" && t.status === "aprovado");
    },
    carregarConflitos(app) {
      const P = window.CentralEmailPrioridade;
      this._prioConf = null;
      app.historicoCobranca(30).then((h) => {
        const envios = [];
        Object.keys(h || {}).forEach((cid) => (h[cid] || []).forEach((v) => envios.push({ customerId: cid, dia: v.dia })));
        const iv = (this._prio && this._prio.intervalo) || P.PADRAO.intervaloMinimoDias;
        this._prioConf = { clientes: Object.keys(h || {}).length, conflitos: P.clientesComConflito(envios, iv), intervalo: iv };
      }).catch(() => { this._prioConf = { erro: true }; }).finally(() => { if (document.getElementById("crg-prio")) app.render(); });
    },
    prioridadeHtml(app) {
      const esc = (x) => app.esc(x), admin = app.souAdmin();
      const p = this._prio;
      if (!p) return `<section class="crg-prio" id="crg-prio"><p>Carregando…</p></section>`;
      if (p.erro) return `<section class="crg-prio" id="crg-prio"><p>Não consegui ler a configuração. Feche e abra de novo.</p></section>`;
      const porId = {};
      this.templatesPrioridade(app).forEach((t) => { porId[String(t.id)] = t; });
      const ids = p.ordem.filter((id) => porId[id]);
      const linhas = ids.map((id, i) => {
        const t = porId[id];
        return `<tr data-id="${esc(id)}"${admin ? ` draggable="true" ondragstart="CentralReguas.prioArrastar(event,'${esc(id)}')" ondragover="event.preventDefault()" ondrop="CentralReguas.prioSoltar(event,'${esc(id)}')"` : ""}>
          <td class="is-center crg-prio-n">${admin ? `<i data-lucide="grip-vertical" class="crg-prio-grip" style="width:14px;height:14px;"></i>` : ""}${i + 1}º</td>
          <td><strong>${esc(t.nome)}</strong></td>
          <td class="is-center">${t.tag === "todas" ? "Todas" : esc(app.rotuloTag(t.tag))}</td>
          <td class="is-center">${esc(t.diasVencido)} dias</td>
          <td class="is-center">${t.ativo ? `<span class="cem-sit is-on">Ligada</span>` : `<span class="cem-sit is-off">Desligada</span>`}</td>
          ${admin ? `<td class="is-center cem-acoes"><button type="button" class="tvig-ico" title="Subir" ${i === 0 ? "disabled" : ""} onclick="CentralReguas.prioMover('${esc(id)}',-1)"><i data-lucide="arrow-up" style="width:15px;height:15px;"></i></button><button type="button" class="tvig-ico" title="Descer" ${i === ids.length - 1 ? "disabled" : ""} onclick="CentralReguas.prioMover('${esc(id)}',1)"><i data-lucide="arrow-down" style="width:15px;height:15px;"></i></button></td>` : ""}
        </tr>`;
      }).join("");
      const ad = app.state.adiadosHoje && app.state.adiadosHoje.dia === app.hojeIso() ? Object.values(app.state.adiadosHoje.mapa || {}) : null;
      const c = this._prioConf;
      const kpi = (rot, val, dica, cls) => `<div class="crg-prio-kpi${cls ? " " + cls : ""}" title="${esc(dica)}"><strong>${val}</strong><span>${esc(rot)}</span></div>`;
      const quem = p.cfg.atualizadoPor ? `Salvo por ${esc(p.cfg.atualizadoPor)}${p.cfg.atualizadoEm ? " em " + esc(new Date(p.cfg.atualizadoEm).toLocaleString("pt-BR").slice(0, 17)) : ""}.` : "Ainda na ordem padrão (notificação extrajudicial, jurídico e depois o resto, mais dias primeiro).";
      return `<section class="crg-prio" id="crg-prio">
        <div class="crg-prio-cab">
          <div><h3>Prioridade e intervalo entre comunicados</h3>
            <p>O cliente não recebe dois comunicados de cobrança com menos de <b>${esc(p.intervalo)} dias</b> entre eles. Se no mesmo dia ele se encaixar em mais de uma régua, recebe só a primeira desta lista; a outra fica adiada e sai depois, se ele ainda estiver no critério. Eventos (suspensão, CEC), testes e reenvio do administrador não entram nesta regra.</p></div>
          <div class="crg-prio-kpis">
            ${kpi("conflitos nos últimos 30 dias", c ? (c.erro ? "—" : c.conflitos) : "…", "Clientes que receberam 2 comunicados de cobrança com menos do intervalo entre eles nos últimos 30 dias.", c && !c.erro && c.conflitos ? "is-alerta" : "is-ok")}
            ${kpi("adiados hoje por prioridade", ad ? ad.filter((m) => m === "prioridade").length : "—", "Comunicados da régua de hoje que ficaram para depois porque o cliente recebe outro de maior prioridade. Aparece depois que a régua roda nesta sessão.")}
            ${kpi("adiados hoje por intervalo", ad ? ad.filter((m) => m === "intervalo").length : "—", "Comunicados da régua de hoje que ficaram para depois porque o cliente recebeu outro há poucos dias.")}
          </div>
        </div>
        <div class="crg-prio-iv">
          <label>Intervalo mínimo entre comunicados de cobrança ao mesmo cliente</label>
          ${admin ? `<input type="number" min="0" max="60" value="${esc(p.intervalo)}" oninput="CentralReguas.prioIntervalo(this.value)"> <span>dias</span>` : `<b>${esc(p.intervalo)} dias</b>`}
        </div>
        <div class="cc-scroll"><table class="cc-table is-confortavel cem-tabela crg-prio-tab">
          <thead><tr><th class="is-center">Prioridade</th><th>Aviso</th><th class="is-center">Tag</th><th class="is-center">Atraso</th><th class="is-center">Situação</th>${admin ? `<th class="is-center">Mover</th>` : ""}</tr></thead>
          <tbody>${linhas || `<tr><td colspan="6" class="crg-sem">Nenhum aviso de cobrança aprovado.</td></tr>`}</tbody></table></div>
        <div class="crg-prio-rod"><small>${quem}${admin ? " Arraste a linha ou use as setas." : ""}</small>
          ${admin ? `<button type="button" class="btn btn-primary btn-sm" ${p.mudou ? "" : "disabled"} onclick="CentralReguas.salvarPrioridade()"><i data-lucide="save" style="width:14px;height:14px;"></i> Salvar</button>` : ""}</div>
      </section>`;
    },
    prioMover(id, delta) {
      const p = this._prio; if (!p) return;
      const i = p.ordem.indexOf(String(id)), j = i + delta;
      if (i < 0 || j < 0 || j >= p.ordem.length) return;
      [p.ordem[i], p.ordem[j]] = [p.ordem[j], p.ordem[i]];
      p.mudou = true;
      window.CentralEmailApp.render();
    },
    prioArrastar(ev, id) {
      this._prioDrag = String(id);
      try { ev.dataTransfer.effectAllowed = "move"; ev.dataTransfer.setData("text/plain", String(id)); } catch (e) {}
    },
    prioSoltar(ev, alvo) {
      ev.preventDefault();
      const p = this._prio, de = this._prioDrag; this._prioDrag = null;
      if (!p || !de || de === String(alvo)) return;
      const ordem = p.ordem.filter((x) => x !== de);
      ordem.splice(ordem.indexOf(String(alvo)) + (p.ordem.indexOf(de) < p.ordem.indexOf(String(alvo)) ? 1 : 0), 0, de);
      p.ordem = ordem;
      p.mudou = true;
      window.CentralEmailApp.render();
    },
    prioIntervalo(v) {
      const p = this._prio; if (!p) return;
      const n = Math.round(Number(v));
      if (!Number.isFinite(n) || n < 0 || n > 60) return;
      p.intervalo = n;
      p.mudou = true;
      const b = document.querySelector("#crg-prio .crg-prio-rod button");
      if (b) b.disabled = false;
    },
    async salvarPrioridade() {
      const app = window.CentralEmailApp, p = this._prio;
      if (!app || !p || !app.souAdmin()) return;
      const avisar = (m) => (typeof window.mouraAlert === "function" ? window.mouraAlert(m) : alert(m));
      if (p.intervalo < 3) {
        const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm("Intervalo de " + p.intervalo + " dia(s) deixa o cliente receber comunicados quase seguidos. Deseja continuar?") : confirm("Intervalo curto. Continuar?");
        if (!ok) return;
      }
      const eu = typeof app.eu === "function" ? app.eu() : {};
      const quem = (eu && (eu.nome || eu.email)) || "";
      const valor = { intervaloMinimoDias: p.intervalo, janelaAlcanceDias: p.cfg.janelaAlcanceDias, ordem: p.ordem.slice(), atualizadoPor: String(quem || ""), atualizadoEm: new Date().toISOString() };
      try {
        await window.DadosNucleo.gravarConfig("central_email_regua", valor);
      } catch (e) {
        return avisar("Não consegui salvar: " + ((e && e.message) || e));
      }
      const cfg = await app.lerConfigRegua(true);
      this._prio = { cfg, ordem: valor.ordem, intervalo: cfg.intervaloMinimoDias, mudou: false };
      this.carregarConflitos(app);
      app.render();
      avisar("Prioridade e intervalo salvos. Valem a partir da próxima rodada da régua.");
    },
    /* 30/12/2026 (Israel): aviso interno (equipe) do distrato por cláusula suspensiva, como evento avulso.
       Estado vem da rota distrato-aviso; o envio sai sozinho ao efetivar a suspensão. */
    avisoInternoHtml(app) {
      const esc = (x) => app.esc(x);
      const e = this._avInt;
      if (!e && !this._avIntCarregando) {
        this._avIntCarregando = true;
        this.chamarAvisoInterno({ acao: "estado" }).then((j) => { this._avInt = j && !j.error ? j : { erro: (j && j.error) || "não carregou" }; })
          .finally(() => { this._avIntCarregando = false; if (document.getElementById("crg-av-int")) app.render(); });
      }
      const admin = typeof app.souAdmin === "function" && app.souAdmin();
      if (!e) return `<div id="crg-av-int" class="crg-av-int"><b>Aviso interno da equipe</b><span>Carregando…</span></div>`;
      if (e.erro) return `<div id="crg-av-int" class="crg-av-int"><b>Aviso interno da equipe</b><span>Não consegui ler: ${esc(e.erro)}</span></div>`;
      const sit = e.ligado ? `<span class="crg-av-tag is-on">Ligado</span>` : `<span class="crg-av-tag">Desligado</span>`;
      return `<div id="crg-av-int" class="cc-scroll" style="margin-top:12px"><table class="cc-table is-confortavel cem-tabela crg-tab">
        <colgroup><col style="width:34%"><col><col style="width:190px"><col style="width:160px"><col style="width:90px"><col style="width:120px"></colgroup>
        <thead><tr><th>Aviso interno (equipe)</th><th>Para quem</th><th>Canais</th><th class="is-center">Situação</th><th class="is-center">Envios hoje</th><th class="is-center">Ações</th></tr></thead>
        <tbody><tr>
          <td><b>Distrato realizado por cláusula suspensiva</b><div style="font-size:.74rem;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Sai sozinho ao efetivar a suspensão, uma vez por título</div></td>
          <td style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="${esc(e.fixos.join(", "))} + perfil SDR">${esc(e.fixos.join(", "))} + perfil SDR (${e.totalDestinatarios} e-mails)</td>
          <td style="white-space:nowrap;">E-mail · Teams${e.teamsConfigurado ? "" : ` <span title="Falta o webhook do grupo Comunicação Distratos (TEAMS_DISTRATOS_WEBHOOK na Vercel)" style="color:#c2410c;font-weight:700;">(sem webhook)</span>`}${e.teamsPendentes && admin ? ` <button type="button" class="crg-av-tag" style="border:1px solid #f37021;color:#c2410c;background:#fff7ed;cursor:pointer;" title="O Teams recusou a mensagem destes avisos. Reenvia só o Teams (o e-mail não repete)." onclick="CentralReguas.reenviarTeamsAviso()">Reenviar Teams (${e.teamsPendentes})</button>` : ""}</td>
          <td class="is-center">${admin ? `<button type="button" class="tvig-ico" title="${e.ligado ? "Desligar" : "Ligar"}" onclick="CentralReguas.ligarAvisoInterno(${e.ligado ? "false" : "true"})">${sit}</button>` : sit}</td>
          <td class="is-center">${e.hoje}</td>
          <td class="is-center"><button type="button" class="tvig-ico" title="Ver prévia" onclick="CentralReguas.previaAvisoInterno()"><i data-lucide="eye" style="width:15px;height:15px;"></i></button>${admin ? `<button type="button" class="tvig-ico" title="Editar" onclick="CentralReguas.editarAvisoInterno()"><i data-lucide="pencil" style="width:15px;height:15px;"></i></button>` : ""}</td>
        </tr></tbody></table></div>`;
    },
    /* 30/12/2026 (Israel): e-mails do boleto avulso (Remessa boleto avulso) como eventos avulsos: boleto do mês
       (sai sozinho às 7h) e parcela em aberto (sai com o OK do administrador). Texto em configuracoes/remessa_avulsa_email. */
    boletoAvulsoHtml(app) {
      const R = window.RemessaAvulsaApp;
      if (!R || (typeof app.podeRemessa === "function" && !app.podeRemessa())) return "";
      const esc = (x) => app.esc(x);
      const c = R.state.cfg;
      if (!c) {
        if (!this._bavCarregando) {
          this._bavCarregando = true;
          Promise.resolve(R.carregarConfig()).finally(() => { this._bavCarregando = false; if (document.getElementById("crg-bav")) app.render(); });
        }
        return `<div id="crg-bav" class="crg-av-int"><b>Boleto avulso (cliente)</b><span>Carregando…</span></div>`;
      }
      const admin = typeof app.souAdmin === "function" && app.souAdmin();
      const anexos = (corpo) => `<div class="crg-selos"><span class="crg-selo k-boleto">Boleto</span>${/<extrato>/.test(String(corpo || "")) ? `<span class="crg-selo k-boleto">Extrato</span>` : ""}</div>`;
      const caixa = c.remetente || "caixa padrão do Integra";
      const sw = c.autoEnvio !== false
        ? `<span class="cem-switch is-on"><span class="cem-switch-trilho"><span class="cem-switch-bola"></span></span><span class="cem-switch-txt">Ligada</span></span>`
        : `<span class="cem-switch"><span class="cem-switch-trilho"><span class="cem-switch-bola"></span></span><span class="cem-switch-txt">Desligada</span></span>`;
      const situacaoMes = admin ? `<button type="button" role="switch" aria-checked="${c.autoEnvio !== false}" class="cem-switch${c.autoEnvio !== false ? " is-on" : ""}" title="Envio automático no batimento das 7h" onclick="CentralReguas.ligarBoletoMes(${c.autoEnvio !== false ? "false" : "true"})"><span class="cem-switch-trilho"><span class="cem-switch-bola"></span></span><span class="cem-switch-txt">${c.autoEnvio !== false ? "Ligada" : "Desligada"}</span></button>` : sw;
      const acoes = (m) => `<button type="button" class="tvig-ico" title="Ver prévia" onclick="CentralReguas.previaBoletoAvulso('${m}')"><i data-lucide="eye" style="width:15px;height:15px;"></i></button>${admin ? `<button type="button" class="tvig-ico" title="Editar" onclick="CentralReguas.editarBoletoAvulso('${m}')"><i data-lucide="pencil" style="width:15px;height:15px;"></i></button>` : ""}`;
      const linha = (nome, quando, para, corpo, sit, m) => `<tr>
          <td><b>${nome}</b><div style="font-size:.74rem;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${quando}</div></td>
          <td style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="De ${esc(caixa)}${c.cc ? " · CC " + esc(c.cc) : ""}">${para}</td>
          <td><div class="crg-selos"><span class="crg-selo k-email">E-mail</span></div></td>
          <td>${anexos(corpo)}</td>
          <td class="is-center"><div class="crg-sit">${sit}</div></td>
          <td class="is-center">—</td>
          <td class="is-center">${acoes(m)}</td></tr>`;
      return `<div id="crg-bav" class="cc-scroll" style="margin-top:12px"><table class="cc-table is-confortavel cem-tabela crg-tab">
        <colgroup><col style="width:32%"><col><col style="width:150px"><col style="width:110px"><col style="width:160px"><col style="width:90px"><col style="width:120px"></colgroup>
        <thead><tr><th>Boleto avulso (cliente)</th><th>Para quem</th><th>Canais</th><th>Anexos</th><th class="is-center">Situação</th><th class="is-center">Envios hoje</th><th class="is-center">Ações</th></tr></thead>
        <tbody>
          ${linha("E-mail do boleto do mês", "Sai sozinho no batimento das 7h, em dia útil (menos o 1º dia útil do mês)", "Cliente da parcela a vencer", c.corpo, situacaoMes, "mes")}
          ${linha("E-mail da parcela em aberto", "Sai depois do OK do administrador no pop-up do boleto da parcela em aberto", "Cliente com parcela vencida", c.corpoVencida, `<span class="crg-av-tag">Com OK do administrador</span>`, "venc")}
        </tbody></table></div>`;
    },
    async ligarBoletoMes(ligar) {
      const R = window.RemessaAvulsaApp, app = window.CentralEmailApp;
      if (!R) return;
      try { await R.gravarCfgEmail({ autoEnvio: !!ligar }); } catch (e) { (window.mouraAlert || alert)("Não consegui salvar: " + ((e && e.message) || e)); }
      if (app) app.render();
    },
    editarBoletoAvulso(modelo, padrao) {
      const R = window.RemessaAvulsaApp;
      if (!R || !R.state.cfg) return;
      const venc = modelo === "venc";
      const c = R.state.cfg, P = R.CFG_PADRAO;
      const assunto = padrao ? (venc ? P.assuntoVencida : P.assunto) : (venc ? (c.assuntoVencida || P.assuntoVencida) : c.assunto);
      const corpo = padrao ? (venc ? P.corpoVencida : P.corpo) : (venc ? (c.corpoVencida || P.corpoVencida) : c.corpo);
      const envio = [
        { id: "crg-bav-de", rot: "Enviar de", tipo: "select", val: c.remetente || "", opcoes: R.CAIXAS.map((x) => ({ valor: x.valor, rotulo: x.rotulo })) },
        { id: "crg-bav-cc", rot: "Cópia (CC)", val: c.cc || "", placeholder: "Separe por vírgula" }
      ];
      if (!venc) envio.push({ id: "crg-bav-auto", tipo: "check", rot: "Enviar automaticamente no batimento das 7h", val: c.autoEnvio !== false, dica: "Em dia útil, menos o primeiro dia útil do mês." });
      this.editorEmail({
        id: "crg-bav-ed",
        titulo: venc ? "Editar e-mail: boleto da parcela em aberto" : "Editar e-mail: boleto do mês",
        subtitulo: venc ? "Vai para o cliente com parcela vencida, com o boleto da parcela em aberto, depois do OK do administrador."
          : "Vai para o cliente com a parcela a vencer, com o boleto em anexo (PDF com senha do CPF/CNPJ).",
        blocos: [
          { titulo: "Envio", icone: "send", grade: true, campos: envio },
          { titulo: "E-mail", icone: "mail", campos: [
            { id: "crg-bav-assunto", rot: "Assunto", val: assunto },
            { id: "crg-bav-corpo", rot: "Corpo", val: corpo, linhas: 18, dica: "O boleto vai em anexo, em PDF. Com a variável do extrato, o extrato do contrato também vai em anexo." }] }
        ],
        vars: R.VARS_EMAIL.map((v) => ({ token: v.token, desc: v.label })),
        previa: true,
        onInput: "CentralReguas.previaEditorBoleto('" + (venc ? "venc" : "mes") + "')",
        botoesEsq: [{ rot: "Restaurar texto do Sienge", onclick: "CentralReguas.editarBoletoAvulso('" + (venc ? "venc" : "mes") + "', true)" }],
        rodapeTxt: c.atualizadoPor ? "Última alteração: " + c.atualizadoPor + (c.atualizadoEm ? " · " + new Date(c.atualizadoEm).toLocaleString("pt-BR") : "") : "",
        salvar: "CentralReguas.salvarBoletoAvulso('" + (venc ? "venc" : "mes") + "')"
      });
      this.previaEditorBoleto(venc ? "venc" : "mes");
    },
    previaEditorBoleto(modelo) {
      const R = window.RemessaAvulsaApp, box = document.getElementById("crg-bav-ed-previa");
      if (!R || !box) return;
      const v = (id) => (document.getElementById(id) || {}).value || "";
      box.innerHTML = R.previaHtml(modelo, v("crg-bav-assunto"), v("crg-bav-corpo"));
    },
    async salvarBoletoAvulso(modelo) {
      const R = window.RemessaAvulsaApp, app = window.CentralEmailApp;
      if (!R) return;
      const v = (id) => String((document.getElementById(id) || {}).value || "");
      const assunto = v("crg-bav-assunto").trim(), corpo = v("crg-bav-corpo");
      if (!assunto || !corpo.trim()) return (window.mouraAlert || alert)("Informe o assunto e o corpo do e-mail.");
      const campos = { remetente: v("crg-bav-de"), cc: v("crg-bav-cc") };
      if (modelo === "venc") Object.assign(campos, { assuntoVencida: assunto, corpoVencida: corpo });
      else Object.assign(campos, { assunto, corpo, autoEnvio: !!((document.getElementById("crg-bav-auto") || {}).checked) });
      const btn = document.getElementById("crg-bav-ed-salvar");
      if (btn) { btn.disabled = true; btn.textContent = "Salvando…"; }
      try {
        await R.gravarCfgEmail(campos);
      } catch (e) {
        if (btn) { btn.disabled = false; btn.textContent = "Salvar"; }
        return (window.mouraAlert || alert)((e && e.message) || String(e));
      }
      document.getElementById("crg-bav-ed")?.remove();
      if (typeof window.showToast === "function") window.showToast("E-mail do boleto avulso salvo.", "success");
      if (app) app.render();
    },
    previaBoletoAvulso(modelo) {
      const R = window.RemessaAvulsaApp;
      if (!R || !R.state.cfg) return;
      const c = R.state.cfg, P = R.CFG_PADRAO, venc = modelo === "venc";
      document.getElementById("crg-bav-prev")?.remove();
      const div = document.createElement("div");
      div.id = "crg-bav-prev";
      div.className = "crg-ed-fundo";
      div.innerHTML = `<div style="background:#fff;border-radius:14px;max-width:760px;width:100%;max-height:90vh;overflow:auto;padding:18px 20px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;"><h3 style="margin:0;color:#105436;font-size:1.05rem;">Prévia: ${venc ? "boleto da parcela em aberto" : "boleto do mês"} (dados de exemplo)</h3>
          <button type="button" class="btn" style="background:#f37021;color:#fff;border:0;" onclick="document.getElementById('crg-bav-prev').remove()">Fechar</button></div>
        <div class="crg-ed-previa">${R.previaHtml(modelo, venc ? (c.assuntoVencida || P.assuntoVencida) : c.assunto, venc ? (c.corpoVencida || P.corpoVencida) : c.corpo)}</div></div>`;
      document.body.appendChild(div);
    },
    async chamarAvisoInterno(corpo) {
      const auth = window.MouraAuth;
      const token = auth && typeof auth.getIntegraToken === "function" ? await auth.getIntegraToken() : "";
      const headers = { "Content-Type": "application/json" };
      if (token) headers["X-Integra-Token"] = token;
      const r = await fetch("/api/distrato-aviso", { method: "POST", headers, body: JSON.stringify(corpo) });
      return r.json().catch(() => ({ error: "HTTP " + r.status }));
    },
    async reenviarTeamsAviso() {
      const app = window.CentralEmailApp;
      const j = await this.chamarAvisoInterno({ acao: "reenviarTeams" });
      const msg = j && j.error ? j.error : (j.enviados + " de " + j.tentados + " mensagem(ns) publicada(s) no Teams" + (j.erros && j.erros.length ? ". Não foram: " + j.erros.join("; ") : "."));
      (window.mouraAlert || alert)(msg);
      this._avInt = null;
      if (app) app.render();
    },
    async ligarAvisoInterno(ligado) {
      const app = window.CentralEmailApp;
      const j = await this.chamarAvisoInterno({ acao: "config", ligado });
      if (j && j.error) { (window.mouraAlert || alert)(j.error); return; }
      this._avInt = null;
      if (app) app.render();
    },
    /* 30/12/2026 (Israel): edição do aviso interno (destinatários fixos, assunto, Teams, e-mail e assinatura). */
    /* 30/12/2026 (Israel): editor padrão dos e-mails da Central (aviso interno, boleto avulso...): tela grande,
       blocos, variáveis à direita (clique insere no campo onde está o cursor), prévia opcional e rodapé fixo.
       o: { id, titulo, subtitulo, blocos: [{ titulo, icone, campos: [{ id, rot, tipo, val, linhas, dica, opcoes }] }],
            vars: [{ token, desc }], previa: bool, onInput: "js", botoesEsq: [{ rot, onclick }], salvar: "js" } */
    editorEmail(o) {
      const app = window.CentralEmailApp;
      const esc = (x) => (app ? app.esc(x) : String(x == null ? "" : x));
      const oninput = o.onInput ? ` oninput="${esc(o.onInput)}"` : "";
      const campo = (c) => {
        const foco = `onfocus="CentralReguas._edFoco=this"`;
        let ctl;
        if (c.tipo === "select") ctl = `<select id="${c.id}" class="form-control"${oninput}>${(c.opcoes || []).map((op) => `<option value="${esc(op.valor)}"${String(c.val || "") === String(op.valor) ? " selected" : ""}>${esc(op.rotulo)}</option>`).join("")}</select>`;
        else if (c.tipo === "check") return `<label class="crg-ed-check"><input type="checkbox" id="${c.id}"${c.val ? " checked" : ""}> <span>${c.rot}</span>${c.dica ? `<small>${c.dica}</small>` : ""}</label>`;
        else if ((c.linhas || 1) > 1) ctl = `<textarea id="${c.id}" rows="${c.linhas}" class="form-control" ${foco}${oninput}>${esc(c.val)}</textarea>`;
        else ctl = `<input id="${c.id}" class="form-control" value="${esc(c.val)}" ${foco}${oninput}${c.placeholder ? ` placeholder="${esc(c.placeholder)}"` : ""}>`;
        return `<label class="crg-ed-campo"><span>${c.rot}</span>${ctl}${c.dica ? `<small>${c.dica}</small>` : ""}</label>`;
      };
      const blocos = (o.blocos || []).map((b) => `<section class="crg-ed-bloco"><h4>${b.icone ? `<i data-lucide="${b.icone}"></i> ` : ""}${b.titulo}</h4>${b.grade ? `<div class="crg-ed-grade">` : ""}${(b.campos || []).map(campo).join("")}${b.grade ? `</div>` : ""}</section>`).join("");
      const vars = (o.vars || []).map((v) => `<button type="button" class="crg-ed-var" data-token="${esc(v.token)}" onclick="CentralReguas.inserirVar(this.dataset.token)" title="Inserir no campo selecionado"><code>${esc(v.token)}</code><small>${esc(v.desc || "")}</small></button>`).join("");
      document.getElementById(o.id)?.remove();
      const div = document.createElement("div");
      div.id = o.id;
      div.className = "crg-ed-fundo";
      div.innerHTML = `<div class="crg-ed-caixa" role="dialog" aria-label="${esc(o.titulo)}">
        <div class="crg-ed-topo"><div><h3>${esc(o.titulo)}</h3>${o.subtitulo ? `<p>${esc(o.subtitulo)}</p>` : ""}</div>
          <button type="button" class="btn" style="background:#f37021;color:#fff;border:0;" onclick="document.getElementById('${o.id}').remove()">Fechar</button></div>
        <div class="crg-ed-corpo">
          <div class="crg-ed-form">${blocos}</div>
          <aside class="crg-ed-lado"><h4>Variáveis</h4><p>Clique para inserir no campo onde está o cursor.</p>${vars}
            ${o.previa ? `<h4 style="margin-top:14px;">Prévia</h4><div id="${o.id}-previa" class="crg-ed-previa"></div>` : ""}</aside>
        </div>
        <div class="crg-ed-rodape">
          <div style="display:flex;gap:8px;align-items:center;">${(o.botoesEsq || []).map((b) => `<button type="button" class="btn btn-outline" onclick="${esc(b.onclick)}">${esc(b.rot)}</button>`).join("")}${o.rodapeTxt ? `<small style="color:#64748b;">${esc(o.rodapeTxt)}</small>` : ""}</div>
          <button type="button" class="btn btn-primary" id="${o.id}-salvar" onclick="${esc(o.salvar)}">Salvar</button>
        </div></div>`;
      document.body.appendChild(div);
      this._edFoco = null;
      if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
      return div;
    },
    inserirVar(token) {
      const el = this._edFoco && document.body.contains(this._edFoco) ? this._edFoco : document.querySelector(".crg-ed-form textarea");
      if (!el || !token) return;
      const ini = el.selectionStart != null ? el.selectionStart : el.value.length;
      const fim = el.selectionEnd != null ? el.selectionEnd : ini;
      el.value = el.value.slice(0, ini) + token + el.value.slice(fim);
      el.focus();
      el.selectionStart = el.selectionEnd = ini + token.length;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    },
    /* 30/12/2026 (Israel): edição do aviso interno (destinatários fixos, assunto, Teams, e-mail e assinatura). */
    editarAvisoInterno(padrao) {
      const e = this._avInt;
      if (!e || e.erro) return;
      const t = padrao ? e.padrao : e.textos;
      const emails = (padrao ? e.emailsPadrao : e.fixos).join("\n");
      const DESC = { saudacao: "Bom dia, Boa tarde ou Boa noite, pelo horário", empreendimento: "Nome do empreendimento", centro_custo: "Centro de custo (ex.: 14100)", unidade: "Quadra e lote", titulo: "Número do título no Sienge", cliente: "Nome do cliente" };
      this.editorEmail({
        id: "crg-av-ed",
        titulo: "Editar aviso: distrato por cláusula suspensiva",
        subtitulo: "Quem recebe e o que vai no e-mail e no Teams quando um distrato por cláusula suspensiva é feito.",
        blocos: [
          { titulo: "Destinatários", icone: "users", campos: [{ id: "crg-av-emails", rot: "E-mails fixos (um por linha)", val: emails, linhas: 4, dica: "Os usuários com perfil SDR no Integra entram sempre, além destes." }] },
          { titulo: "E-mail", icone: "mail", campos: [
            { id: "crg-av-assunto", rot: "Assunto", val: t.assunto },
            { id: "crg-av-abertura", rot: "Texto antes do quadro", val: t.abertura, linhas: 3, dica: "O quadro com empreendimento, unidade, cliente e título entra logo depois deste texto." },
            { id: "crg-av-fechamento", rot: "Texto depois do quadro", val: t.fechamento, linhas: 3 },
            { id: "crg-av-assinatura", rot: "Assinatura", val: t.assinatura, linhas: 2 }] },
          { titulo: "Teams (grupo Comunicação Distratos)", icone: "message-square", campos: [{ id: "crg-av-teams", rot: "Mensagem", val: t.teams, linhas: 9, dica: "Escreva *texto* para sair em negrito no Teams." }] }
        ],
        vars: (e.variaveis || []).map((v) => ({ token: "{{" + v + "}}", desc: DESC[v] || "" })),
        botoesEsq: [{ rot: "Voltar ao padrão", onclick: "CentralReguas.editarAvisoInterno(true)" }],
        salvar: "CentralReguas.salvarAvisoInterno()"
      });
    },
    async salvarAvisoInterno() {
      const app = window.CentralEmailApp;
      const val = (id) => (document.getElementById(id) || {}).value || "";
      const btn = document.getElementById("crg-av-ed-salvar");
      if (btn) { btn.disabled = true; btn.textContent = "Salvando…"; }
      const j = await this.chamarAvisoInterno({ acao: "config",
        emails: val("crg-av-emails").split(/[\s,;]+/).filter(Boolean),
        textos: { assunto: val("crg-av-assunto"), teams: val("crg-av-teams"), abertura: val("crg-av-abertura"), fechamento: val("crg-av-fechamento"), assinatura: val("crg-av-assinatura") } });
      if (j && j.error) { if (btn) { btn.disabled = false; btn.textContent = "Salvar"; } (window.mouraAlert || alert)(j.error); return; }
      document.getElementById("crg-av-ed")?.remove();
      this._avInt = null;
      if (app) app.render();
    },
    previaAvisoInterno() {
      const app = window.CentralEmailApp, e = this._avInt;
      if (!app || !e || e.erro) return;
      const esc = (x) => app.esc(x);
      const teams = esc(e.previaTeams).replace(/\*([^*\n]+)\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
      document.getElementById("crg-av-prev")?.remove();
      const div = document.createElement("div");
      div.id = "crg-av-prev";
      div.style.cssText = "position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:10050;display:flex;align-items:center;justify-content:center;padding:20px;";
      div.innerHTML = `<div style="background:#fff;border-radius:14px;max-width:1000px;width:100%;max-height:90vh;overflow:auto;padding:18px 20px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;"><h3 style="margin:0;color:#105436;font-size:1.05rem;">Prévia: distrato por cláusula suspensiva (dados de exemplo)</h3>
          <button type="button" class="btn" style="background:#f37021;color:#fff;border:0;" onclick="document.getElementById('crg-av-prev').remove()">Fechar</button></div>
        <div style="display:grid;grid-template-columns:1fr 1.4fr;gap:16px;">
          <div><div style="font-size:.78rem;font-weight:700;color:#475569;margin-bottom:6px;">Teams · grupo Comunicação Distratos</div><div style="border:1px solid #bfdccb;border-radius:10px;padding:12px 14px;background:#f3f8f5;font-size:.9rem;line-height:1.5;">${teams}</div></div>
          <div><div style="font-size:.78rem;font-weight:700;color:#475569;margin-bottom:6px;">E-mail · ${esc(e.previaAssunto)}</div><div style="border:1px solid #e2e8f0;border-radius:10px;padding:14px;">${e.previaHtml}</div></div>
        </div></div>`;
      div.addEventListener("click", (ev) => { if (ev.target === div) div.remove(); });
      document.body.appendChild(div);
    },
    // 30/12/2026 (Israel): a bolinha com mais de um aviso no mesmo dia destaca todos eles na tabela.
    focar(ids) {
      const trs = String(ids || "").split(",").map((id) => document.getElementById("crg-l-" + id)).filter(Boolean);
      if (!trs.length) return;
      trs[0].scrollIntoView({ behavior: "smooth", block: "center" });
      trs.forEach((tr) => { tr.classList.add("crg-foco"); setTimeout(() => tr.classList.remove("crg-foco"), 2400); });
    },
    /* ---------- Criar evento em 4 passos (18/12/2026) ----------
       1. Do que se trata; 2. Disparo; 3. Template (modelo pronto ou IA); 4. Público. No fim abre o editor da
       Central já preenchido (salva como pendente de aprovação, como qualquer template). */
    TIPOS_EVENTO: [
      { id: "compra", icone: "home", nome: "Compra (boas-vindas)", dica: "Sai quando o contrato é emitido no Sienge. Linha do tempo com as próximas etapas." },
      { id: "quitacao", icone: "party-popper", nome: "Quitação (parabéns)", dica: "Sai quando o cliente paga a última parcela. Linha do tempo completa e próximos passos." },
      { id: "campanha", icone: "megaphone", nome: "Campanha", dica: "Comunicado ou promoção (ex.: Black Friday), por disparo manual para o público escolhido." },
      { id: "suspensao", icone: "file-warning", nome: "Suspensão de contrato", dica: "Sai ao efetivar a suspensão, pela WeSend, com a carta anexa." }
    ],
    TEXTOS_EVENTO: {
      compra: { nome: "Boas-vindas na compra", assunto: "Bem-vindo à Moura Leite, {{primeiro_nome}}!", corpo: "{{saudacao}}, {{primeiro_nome}}.\n\nSeja muito bem-vindo! Seu lote {{unidade}} no {{empreendimento}} é seu desde {{data_compra}}.\n\nVeja abaixo as próximas etapas até a escritura. Mantenha as parcelas em dia: o boleto chega por e-mail e também fica no app da Moura Leite.\n\nQualquer dúvida, fale com a gente.\n\nMoura Leite Loteamentos" },
      quitacao: { nome: "Parabéns pela quitação", assunto: "Parabéns, {{primeiro_nome}}: seu lote está quitado!", corpo: "{{saudacao}}, {{primeiro_nome}}.\n\nParabéns! Em {{data_quitacao}} você pagou a última parcela do lote {{unidade}} no {{empreendimento}}.\n\nAgora é hora do termo de quitação e da escritura. Nossa equipe vai orientar você em cada passo.\n\nObrigado pela confiança.\n\nMoura Leite Loteamentos" },
      campanha: { nome: "", assunto: "", corpo: "" },
      suspensao: { nome: "Suspensão de contrato", assunto: "Suspensão do contrato {{titulo}}", corpo: "{{saudacao}}, {{primeiro_nome}}.\n\nInformamos a suspensão do contrato da unidade {{unidade}} no {{empreendimento}}. A carta de suspensão segue anexa.\n\nMoura Leite Loteamentos" }
    },
    criarEvento() {
      const app = window.CentralEmailApp; if (!app || !app.podeEditar()) return;
      this.css();
      this.wz = { passo: 1, tipo: "", dias: 0, origem: "modelo", descricao: "", cores: "", ajuste: "", ia: null, gerando: false, erro: "", situacao: "ativos" };
      this.pintarWizard();
    },
    fecharWizard() { document.getElementById("crgw")?.remove(); this.wz = null; },
    pintarWizard() {
      const app = window.CentralEmailApp, w = this.wz; if (!app || !w) return;
      const esc = (s) => app.esc(s);
      const nomes = ["Do que se trata", "Disparo", "Template", "Público"];
      let corpo = "";
      if (w.passo === 1) {
        corpo = `<p class="crgw-nota" style="margin:0 0 10px">Escolha o tipo de comunicado.</p><div class="crgw-opcoes">${this.TIPOS_EVENTO.map((t) => `<button type="button" class="crgw-op${w.tipo === t.id ? " is-sel" : ""}" onclick="CentralReguas.wzSet('tipo','${t.id}')"><b><i data-lucide="${t.icone}" style="width:16px;height:16px;"></i>${esc(t.nome)}</b><small>${esc(t.dica)}</small></button>`).join("")}</div>`;
      } else if (w.passo === 2) {
        if (w.tipo === "compra" || w.tipo === "quitacao") {
          corpo = `<p class="crgw-nota" style="margin:0">Automático: sai uma vez por contrato, ${w.tipo === "compra" ? "a partir da data de emissão do contrato no Sienge" : "a partir do dia em que a última parcela foi paga"}. Só valem os eventos depois que a régua for ligada (a base antiga não recebe).</p>
            <label class="crgw-campo" style="max-width:320px">Dias depois do evento (0 = no mesmo dia)<input id="crgw-dias" type="number" min="0" max="365" value="${Number(w.dias) || 0}" oninput="CentralReguas.wz.dias=this.value"></label>`;
        } else if (w.tipo === "suspensao") {
          corpo = `<p class="crgw-nota" style="margin:0">Automático: sai quando alguém clica em <b>Efetivar suspensão</b> no contrato, pela WeSend, com a carta de suspensão anexa.</p>`;
        } else {
          corpo = `<p class="crgw-nota" style="margin:0">Campanha: disparo manual. Depois de aprovado, o administrador clica em <b>Disparar agora</b> na régua e o e-mail sai para o público escolhido no passo 4.</p>`;
        }
      } else if (w.passo === 3) {
        const pronto = w.tipo === "compra" ? "Linha do tempo da compra" : w.tipo === "quitacao" ? "Linha do tempo da quitação" : "Modelos da Central";
        const admin = app.souAdmin();
        corpo = `<div class="crgw-opcoes">
            <button type="button" class="crgw-op${w.origem === "modelo" ? " is-sel" : ""}" onclick="CentralReguas.wzSet('origem','modelo')"><b><i data-lucide="layout-template" style="width:16px;height:16px;"></i>Modelo pronto</b><small>${esc(pronto)}: texto sugerido que você ajusta no editor.</small></button>
            <button type="button" class="crgw-op${w.origem === "ia" ? " is-sel" : ""}"${admin ? "" : " disabled title=\"Só o administrador cria com IA.\""} onclick="CentralReguas.wzSet('origem','ia')"><b><i data-lucide="sparkles" style="width:16px;height:16px;"></i>Criar com IA</b><small>Descreva a campanha e a IA monta o e-mail em HTML, nas cores da Moura Leite ou nas que você pedir.</small></button>
          </div>
          ${w.origem === "ia" ? `<div class="crgw-ia"><div>
            <label class="crgw-campo">O que o e-mail deve dizer<textarea id="crgw-desc" placeholder="Ex.: Black Friday: 10% de desconto na antecipação de parcelas até 30/11. Tom alegre, botão para falar no WhatsApp." oninput="CentralReguas.wz.descricao=this.value">${esc(w.descricao)}</textarea></label>
            <label class="crgw-campo">Cores (opcional)<input id="crgw-cores" placeholder="Padrão: verde Moura Leite. Ex.: preto e dourado" value="${esc(w.cores)}" oninput="CentralReguas.wz.cores=this.value"></label>
            ${w.ia ? `<label class="crgw-campo">Ajuste (opcional)<input id="crgw-ajuste" placeholder="Ex.: mais curto, botão maior, trocar a cor do topo" value="${esc(w.ajuste)}" oninput="CentralReguas.wz.ajuste=this.value"></label>` : ""}
            <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
              <button type="button" class="btn btn-primary" ${w.gerando ? "disabled" : ""} onclick="CentralReguas.wzGerar(false)">${w.gerando ? "Criando…" : w.ia ? "Refazer" : "Criar e-mail"}</button>
              ${w.ia && !w.gerando ? `<button type="button" class="btn btn-outline" onclick="CentralReguas.wzGerar(true)">Aplicar ajuste</button>` : ""}
            </div>
            ${w.erro ? `<p class="crgw-erro">${esc(w.erro)}</p>` : ""}
            ${w.ia ? `<p class="crgw-nota"><b>Título:</b> ${esc(w.ia.assunto)}</p>` : ""}
            <p class="crgw-nota">A IA não recebe dados de cliente. Na prévia, as variáveis aparecem com um cliente de exemplo.</p>
          </div><div class="crgw-previa" id="crgw-previa">${w.ia ? `<iframe title="Prévia do e-mail"></iframe>` : `<p>${w.gerando ? "A IA está montando o e-mail (pode levar até 1 minuto)…" : "A prévia aparece aqui."}</p>`}</div></div>` : ""}`;
      } else {
        const ev = w.tipo === "compra" || w.tipo === "quitacao";
        const sits = w.tipo === "suspensao" ? [] : (app.SITUACOES_PUBLICO || []).filter((s) => !ev || s.id !== "inadimplentes");
        corpo = w.tipo === "suspensao"
          ? `<p class="crgw-nota" style="margin:0">Público: o contrato que está sendo suspenso. No editor você confere os canais e o texto.</p>`
          : `<p class="crgw-nota" style="margin:0 0 10px">${ev ? "Quem tiver o evento e estiver nesta situação. Empresa, empreendimento e cidade você recorta no editor (etapa 1), com a contagem." : "Quem recebe a campanha. Empresa, empreendimento e cidade você recorta no editor (etapa 1), com a contagem de clientes."}</p>
            <div class="crgw-opcoes">${sits.map((s) => `<button type="button" class="crgw-op${w.situacao === s.id ? " is-sel" : ""}" onclick="CentralReguas.wzSet('situacao','${s.id}')"><b>${esc(s.rotulo)}</b><small>${esc(s.dica)}</small></button>`).join("")}</div>`;
      }
      const podeAvancar = w.passo === 1 ? !!w.tipo : w.passo === 3 ? (w.origem !== "ia" || !!w.ia) : true;
      document.getElementById("crgw")?.remove();
      const ov = document.createElement("div");
      ov.id = "crgw"; ov.className = "crgw-ov";
      ov.innerHTML = `<div class="crgw-box" role="dialog" aria-modal="true">
        <div class="crgw-cab"><h3>Criar evento</h3><button type="button" class="btn btn-fechar" onclick="CentralReguas.fecharWizard()">Fechar</button></div>
        <div class="crgw-passos">${nomes.map((n, i) => `<span class="crgw-passo${w.passo === i + 1 ? " is-on" : w.passo > i + 1 ? " is-ok" : ""}">${i + 1}. ${esc(n)}</span>`).join("")}</div>
        <div class="crgw-corpo">${corpo}</div>
        <div class="crgw-rod"><button type="button" class="btn btn-outline"${w.passo === 1 ? " hidden" : ""} onclick="CentralReguas.wzPasso(-1)">← Anterior</button><span></span>
          <button type="button" class="btn btn-primary"${podeAvancar && !w.gerando ? "" : " disabled"} onclick="CentralReguas.wzPasso(1)">${w.passo === 4 ? "Abrir no editor" : "Avançar"}</button></div>
      </div>`;
      document.body.appendChild(ov);
      if (window.lucide && lucide.createIcons) lucide.createIcons({ root: ov });
      const fr = ov.querySelector("#crgw-previa iframe");
      if (fr && w.ia) {
        const M = app.modelos();
        const ctx = { primeiro_nome: "Maria", nome: "Maria da Silva", unidade: "Quadra 3 Lote 12", empreendimento: "Residencial Exemplo", cidade: "Avaré", titulo: "1234", data_compra: app.dataBr(app.hojeIso()), data_quitacao: app.dataBr(app.hojeIso()) };
        fr.srcdoc = "<!DOCTYPE html><html><head><meta charset=\"utf-8\"></head><body style=\"margin:0;\">" + (M.htmlLivre ? M.htmlLivre(w.ia.html, ctx) : "") + "</body></html>";
      }
    },
    wzSet(campo, v) {
      const w = this.wz; if (!w) return;
      w[campo] = v;
      if (campo === "tipo") w.situacao = v === "campanha" ? "adimplentes" : "ativos";
      this.pintarWizard();
    },
    wzPasso(n) {
      const w = this.wz; if (!w) return;
      if (n > 0 && w.passo === 4) return this.wzConcluir();
      // Suspensão não tem passo de público; compra/quitação/campanha seguem os 4 passos.
      w.passo = Math.min(4, Math.max(1, w.passo + n));
      this.pintarWizard();
    },
    async wzGerar(soAjuste) {
      const app = window.CentralEmailApp, w = this.wz; if (!app || !w || w.gerando) return;
      if (!String(w.descricao || "").trim() && !w.ia) { w.erro = "Descreva o que o e-mail deve dizer."; return this.pintarWizard(); }
      if (soAjuste && !String(w.ajuste || "").trim()) { w.erro = "Escreva o ajuste que você quer."; return this.pintarWizard(); }
      w.gerando = true; w.erro = ""; this.pintarWizard();
      try {
        const r = await app.chamarRota("/api/central-email-ia", { tipo: w.tipo, descricao: w.descricao, cores: w.cores, htmlAnterior: soAjuste && w.ia ? w.ia.html : "", ajuste: soAjuste ? w.ajuste : "" });
        if (!r.ok || !r.body || !r.body.html) throw new Error((r.body && r.body.error) || ("HTTP " + r.status));
        w.ia = { assunto: r.body.assunto || "", html: r.body.html, corpo: r.body.corpo || "" };
        if (soAjuste) w.ajuste = "";
      } catch (e) {
        w.erro = "Não consegui criar o e-mail: " + ((e && e.message) || e);
      } finally {
        w.gerando = false;
        if (this.wz === w) this.pintarWizard();
      }
    },
    wzConcluir() {
      const app = window.CentralEmailApp, w = this.wz; if (!app || !w) return;
      const base = this.TEXTOS_EVENTO[w.tipo] || this.TEXTOS_EVENTO.campanha;
      const ev = w.tipo === "compra" || w.tipo === "quitacao";
      const preset = {
        nome: base.nome,
        assunto: w.origem === "ia" && w.ia ? w.ia.assunto : base.assunto,
        corpo: w.origem === "ia" && w.ia ? w.ia.corpo : base.corpo,
        layout: w.origem === "modelo" && ev ? "jornada-" + w.tipo : "",
        htmlLivre: w.origem === "ia" && w.ia ? w.ia.html : "",
        diasEvento: ev ? Math.min(365, Math.max(0, Math.round(Number(w.dias) || 0))) : 0,
        gatilho: ev ? w.tipo : w.tipo === "suspensao" ? "suspensao" : "manual",
        frequencia: ev || w.tipo === "campanha" ? "unico" : "recorrente",
        publico: { situacao: w.tipo === "suspensao" ? "inadimplentes" : (w.situacao || "ativos") }
      };
      this.fecharWizard();
      app._preset = preset;
      app.editar("");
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
