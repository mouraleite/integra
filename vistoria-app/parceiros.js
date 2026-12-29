/*
 * Integra no celular › Parceiros (10/12/2026).
 * Resumo de uma parceria: vendas e distratos (mês e ano), posição do estoque, fluxo de recebíveis até o fim
 * da carteira (valor nominal) e inadimplência. Tudo vem pronto do /api/parceiro (contas no servidor,
 * lib/parceiro-core.js); esta tela não lê Sienge nem banco, por isso serve também ao parceiro de fora.
 * - Parceiro (e-mail de fora, convidado no Entra ID): vê só as parcerias liberadas para ele.
 * - Interno com o menu Parceiros: escolhe qualquer parceria. ADMINISTRADOR: libera e-mails de parceiros.
 */
(function () {
  "use strict";

  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const est = { raiz: null, opts: {}, eu: null, erro: "", sel: "", dados: {}, carregando: false, graficos: [], acessos: null, msgAcesso: "", empAberto: "", aba: "inicio", obraSel: "", filtro: {}, filtroRasc: null };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const int = (n) => Math.round(Number(n) || 0).toLocaleString("pt-BR");
  const brl = (n) => "R$ " + (Number(n) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const curto = (n) => {
    const v = Number(n) || 0, a = Math.abs(v);
    if (a >= 1e6) return "R$ " + (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + " mi";
    if (a >= 1e3) return "R$ " + (v / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 0 }) + " mil";
    return brl(v);
  };
  const pc = (n, t) => (t ? (n / t * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : "0") + "%";
  const mesRot = (ym) => MESES[Number(String(ym).slice(5, 7)) - 1] + "/" + String(ym).slice(2, 4);
  const dataBr = (s) => (s && s.length >= 10 ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : "");

  async function api(caminho, corpo) {
    const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
    const r = await fetch("/api/parceiro" + caminho, {
      method: corpo ? "POST" : "GET",
      headers: Object.assign({ Accept: "application/json" }, token ? { "X-Integra-Token": token } : {}, corpo ? { "Content-Type": "application/json" } : {}),
      body: corpo ? JSON.stringify(corpo) : undefined
    });
    let j = {};
    try { j = await r.json(); } catch (e) {}
    if (!r.ok) { const er = new Error(j.error || "Erro " + r.status); er.status = r.status; throw er; }
    return j;
  }

  async function carregarEu() {
    est.carregando = true; est.erro = ""; pintar();
    try {
      est.eu = await api("?acao=eu");
      const ids = (est.eu.parcerias || []).map((p) => p.id);
      if (!est.sel || ids.indexOf(est.sel) < 0) est.sel = ids.length === 1 ? ids[0] : "";
    } catch (e) {
      est.erro = e.message; est.eu = null;
    }
    est.carregando = false;
    pintar();
    if (est.sel) carregarResumo(false);
  }

  async function carregarResumo(novo) {
    const id = est.sel;
    if (!id) return;
    est.dados[id] = Object.assign({}, est.dados[id] || {}, { carregando: true, erro: "" });
    pintar();
    try {
      const f = filtroDe(id);
      const d = await api("?acao=resumo&parceria=" + encodeURIComponent(id) + (f.length ? "&emps=" + f.map(encodeURIComponent).join(",") : "") + (novo ? "&novo=1" : ""));
      est.dados[id] = { d };
    } catch (e) {
      est.dados[id] = { erro: e.message, d: (est.dados[id] || {}).d };
    }
    pintar();
    if (est.eu && est.eu.admin && !est.opts.simular) carregarAcessos();
  }

  /* 13/12/2026: filtro de empreendimentos (seleção múltipla), guardado por parceria no aparelho. Vazio = todos. */
  const CHAVE_FILTRO = (id) => "integra-pc-filtro-" + id;
  function filtroDe(id) {
    if (!est.filtro[id]) {
      let l = [];
      try { l = JSON.parse(localStorage.getItem(CHAVE_FILTRO(id)) || "[]"); } catch (e) {}
      est.filtro[id] = Array.isArray(l) ? l.map(String) : [];
    }
    return est.filtro[id];
  }
  // "MIRANTE DOS RAMOS - COMERCIAL" → "Mirante dos Ramos - Comercial" (ocupa menos espaço; números romanos ficam).
  const nomeLegivel = (n) => { const t = String(n || ""); return t !== t.toUpperCase() ? t : t.split(" ").map((w, i) => (/^[IVX]+$/.test(w) ? w : i && /^(D[AEO]S?|E)$/.test(w) ? w.toLowerCase() : w.charAt(0) + w.slice(1).toLowerCase())).join(" "); };
  function htmlFiltroEmps(d) {
    const todos = d.empreendimentos || [];
    if (todos.length < 2) return "";
    const aplicado = d.filtro && d.filtro.length ? d.filtro.map(String) : [];
    const rasc = est.filtroRasc || aplicado;
    const nomeCurto = (x) => String(x || "").replace(/^[A-ZÀ-Ú ]+ - /, "").trim() || x;
    // 28/12/2026 (pedido do Israel): botão com o que está sendo visto; abre uma folha com os nomes completos.
    // Nome comprido não é cortado: vira "1 de N empreendimentos".
    const nome1 = aplicado.length === 1 ? nomeLegivel(nomeCurto((todos.find((e) => String(e.id) === aplicado[0]) || {}).nome)) : "";
    const resumo = !aplicado.length ? "Todos os empreendimentos" : nome1 && nome1.length <= 32 ? nome1 : aplicado.length + " de " + todos.length + " empreendimentos";
    const item = (id, on, txt) => `<button type="button" class="pc-fe-c${on ? " on" : ""}" role="checkbox" aria-checked="${on}" data-pc-fe="${esc(id)}">${esc(txt)}</button>`;
    return `<details class="pc-fe${aplicado.length ? " ativo" : ""}" id="pc-fe"${est.filtroRasc ? " open" : ""}>
      <summary><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg><b>${esc(resumo)}</b></summary>
      <div class="pc-fe-fundo" data-pc-fe-x></div>
      <div class="pc-fe-pnl">
        <div class="pc-fe-cab"><b>Empreendimentos${d.posicaoEm ? `<small>Posição de ${dataBr(d.posicaoEm)}</small>` : ""}</b><button type="button" data-pc-fe-x>Fechar</button></div>
        <div class="pc-fe-chips">
          ${item("", !rasc.length, "Todos")}
          ${todos.map((e) => item(e.id, rasc.indexOf(String(e.id)) >= 0, nomeLegivel(nomeCurto(e.nome)))).join("")}
        </div>
        <button type="button" class="btn pc-fe-ok" id="pc-fe-ok">Aplicar</button>
      </div>
    </details>`;
  }
  function ligarFiltroEmps(raiz, d) {
    const box = raiz.querySelector("#pc-fe");
    if (!box) return;
    const todos = (d.empreendimentos || []).map((e) => String(e.id));
    const aplicado = d.filtro && d.filtro.length ? d.filtro.map(String) : [];
    const mesmo = (a, b) => a.length === b.length && a.every((x) => b.indexOf(x) >= 0);
    const atualizar = () => {
      const r = est.filtroRasc || aplicado;
      box.querySelectorAll("[data-pc-fe]").forEach((b) => {
        const id = b.getAttribute("data-pc-fe");
        const on = id ? r.indexOf(id) >= 0 : !r.length;
        b.classList.toggle("on", on);
        b.setAttribute("aria-checked", String(on));
      });
    };
    box.querySelectorAll("[data-pc-fe]").forEach((b) => {
      b.onclick = () => {
        const id = b.getAttribute("data-pc-fe");
        let r = (est.filtroRasc || aplicado).slice();
        if (!id) r = [];
        else if (r.indexOf(id) >= 0) r = r.filter((x) => x !== id);
        else r.push(id);
        if (r.length === todos.length) r = [];
        est.filtroRasc = mesmo(r, aplicado) ? null : r;
        atualizar();
      };
    });
    // Fechar sem aplicar volta ao que estava valendo.
    const fechar = () => { est.filtroRasc = null; atualizar(); box.open = false; };
    box.querySelectorAll("[data-pc-fe-x]").forEach((b) => { b.onclick = fechar; });
    box.onkeydown = (ev) => { if (ev.key === "Escape" && box.open) { fechar(); box.querySelector("summary").focus(); } };
    box.querySelector("#pc-fe-ok").onclick = () => {
      if (!est.filtroRasc) { fechar(); return; }
      const r = est.filtroRasc;
      est.filtro[est.sel] = r;
      try { localStorage.setItem(CHAVE_FILTRO(est.sel), JSON.stringify(r)); } catch (e) {}
      est.filtroRasc = null;
      est.espLote = "";
      if (est.rel) est.rel.pronto = {}; // arquivo já gerado era do filtro anterior
      carregarResumo(false);
    };
  }

  async function carregarAcessos() {
    if (!est.sel) return;
    try { const j = await api("?acao=acessos&parceria=" + encodeURIComponent(est.sel)); est.acessos = j.acessos || []; est.socios = j.socios || []; }
    catch (e) { est.acessos = null; est.msgAcesso = e.message; }
    pintarAcessos();
  }

  async function gravarAcesso(email, ativo) {
    est.msgAcesso = "Gravando…"; pintarAcessos();
    try {
      await api("?acao=acesso", { email, parceria: est.sel, ativo });
      est.msgAcesso = ativo ? `Liberado. ${email} já pode entrar (precisa estar convidado no Entra ID).` : `Acesso de ${email} desligado.`;
      await carregarAcessos();
    } catch (e) { est.msgAcesso = e.message; pintarAcessos(); }
  }

  // ---------- cartões ----------
  // 13/12/2026: vendas, distratos e saldo (vendas − distratos) no mês e no ano; gráfico no padrão do Vendas do app.
  const sinal = (n) => (n > 0 ? "+" : "") + int(n);
  const sinalR = (n) => (n > 0 ? "+" : n < 0 ? "−" : "") + curto(Math.abs(n)).replace("R$ ", "R$ ");
  /* 28/12/2026 (pedido do Israel): Vendas no mesmo padrão da tela Vendas dos funcionários (vendas.js): cartão verde,
     Unidades | VGV, ano e meses, cartões do período × ano com a comparação, gráfico e tabela por empreendimento.
     Só totais que já vêm do /api/parceiro (24 meses): sem perfil de compradores. */
  const CHAVE_VD_MODO = "integra-pc-vendas-modo";
  const VD = { modo: "un", ano: 0, meses: [], fim: null, ordem: { campo: "saldo", desc: true } };
  try { if (localStorage.getItem(CHAVE_VD_MODO) === "vgv") VD.modo = "vgv"; } catch (e) {}
  const vdVgv = () => VD.modo === "vgv";
  // No VGV, uma casa nos milhões (igual à tela dos funcionários), para caber sem cortar.
  const vdR = (n) => { const v = Number(n) || 0, a = Math.abs(v), s = v < 0 ? "-" : ""; return a >= 1e6 ? s + "R$ " + (a / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " mi" : a >= 1e3 ? s + "R$ " + int(a / 1e3) + " mil" : s + "R$ " + int(a); };
  const vdF = (n) => (vdVgv() ? vdR(n) : int(n));
  const vdSemR = (n) => vdF(n).replace("R$ ", "");
  const vdS = (n) => (n > 0 ? "+" : "") + vdF(n);
  const vdV = (m) => Number(m && (vdVgv() ? m.vgv : m.vendas)) || 0;
  const vdD = (m) => Number(m && (vdVgv() ? m.valorDistratos : m.distratos)) || 0;
  const vdTodos = (v) => (v.mesesAnt || []).concat(v.meses || []);
  const vdHoje = (v) => { const t = vdTodos(v), u = t.length ? t[t.length - 1].mes : new Date().toISOString().slice(0, 7); return { ano: Number(u.slice(0, 4)), mes: Number(u.slice(5, 7)) }; };
  const vdYm = (a, m) => a + "-" + String(m).padStart(2, "0");
  function vdPeriodo(v) {
    const h = vdHoje(v);
    if (VD.ano !== h.ano && VD.ano !== h.ano - 1) { VD.ano = h.ano; VD.meses = [h.mes]; }
    const max = VD.ano === h.ano ? h.mes : 12;
    VD.meses = VD.meses.filter((m) => m <= max).sort((a, b) => a - b);
    if (!VD.meses.length) VD.meses = [max];
    return { h, max, ref: VD.meses[VD.meses.length - 1] };
  }
  // Rótulo dos meses: "dez", "jan–mar" (seguidos) ou "3 meses" (salteados).
  function vdRotulo(ms) {
    const a = ms[0], b = ms[ms.length - 1];
    return a === b ? MESES[a - 1] : b - a + 1 === ms.length ? MESES[a - 1] + "–" + MESES[b - 1] : ms.length + " meses";
  }
  function vdSerie(v) {
    const t = vdTodos(v), P = vdPeriodo(v), n = t.length;
    const sel = t.findIndex((x) => x.mes === vdYm(VD.ano, P.ref));
    // A janela de 12 meses só anda quando o mês escolhido sai dela.
    let fim = VD.fim == null || VD.fim >= n ? n - 1 : VD.fim;
    if (sel > fim) fim = sel; else if (sel >= 0 && sel < fim - 11) fim = sel + 11;
    VD.fim = fim;
    return t.slice(Math.max(0, fim - 11), fim + 1);
  }
  const vdFrase = (a, b) => (vdVgv() ? `vendas ${vdSemR(a)} · distratos ${vdSemR(b)}` : `${int(a)} ${a === 1 ? "venda" : "vendas"} · ${int(b)} ${b === 1 ? "distrato" : "distratos"}`);

  // 29/12/2026 (pedido do Israel): um placar só (vendas, distratos e saldo × período e ano) no lugar dos 3 cartões altos.
  function vdPlacar(linhas, per, rotAno, fmt, temAnt, ant) {
    // 29/12/2026 (pedido do Israel): três números grandes e coloridos do período, comparação discreta (sem %), e o ano numa faixa.
    const [V, D, S] = linhas;
    const sn = (n) => (n > 0 ? "+" : "") + fmt(n);
    const perAnt = String(per).replace(/(\d{4}|\d{2})$/, (m) => (m.length === 4 ? String(ant) : String(ant).slice(2)));
    const cmp = (v, f) => (temAnt ? `<em>${perAnt}: ${f(v)}</em>` : "");
    const ic = { v: '<svg viewBox="0 0 24 24"><path d="M4 17l6-6 4 4 6-7"/><path d="M15 8h5v5"/></svg>', d: '<svg viewBox="0 0 24 24"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>', s: '<svg viewBox="0 0 24 24"><path d="M5 12l4 4L19 6"/></svg>' };
    return `<div class="vt-cab">${per}</div><div class="vd-tiles">
      <div class="vt vt-v"><span class="vt-ic">${ic.v}</span><b>${fmt(V.p)}</b><small>${V.p === 1 ? "venda" : "vendas"}</small>${cmp(V.pa, fmt)}</div>
      <div class="vt vt-d"><span class="vt-ic">${ic.d}</span><b>${fmt(D.p)}</b><small>${D.p === 1 ? "distrato" : "distratos"}</small>${cmp(D.pa, fmt)}</div>
      <div class="vt vt-s"><span class="vt-ic">${ic.s}</span><b>${sn(S.p)}</b><small>saldo</small>${cmp(S.pa, sn)}</div></div>
      <div class="vd-ano"><span>No ano · ${rotAno}</span><div><b>${fmt(V.a)}</b><small>vendas</small></div><div><b class="neg">${fmt(D.a)}</b><small>distratos</small></div><div><b class="ok">${sn(S.a)}</b><small>saldo</small></div></div>`;
  }
  const htmlVendas = (v) => `<div class="pc-vendas" id="pc-vendas">${corpoVendas(v)}</div>`;
  function corpoVendas(v) {
    const P = vdPeriodo(v), porMes = {};
    vdTodos(v).forEach((m) => { porMes[m.mes] = m; });
    const soma = (ano, ms, f) => ms.reduce((x, m) => x + f(porMes[vdYm(ano, m)]), 0);
    const ytd = Array.from({ length: P.ref }, (_, i) => i + 1), ant = VD.ano - 1;
    // Os dados vão até janeiro do ano passado: escolhendo o ano passado não há ano anterior para comparar.
    const temAnt = ytd.every((m) => porMes[vdYm(ant, m)]);
    const N = { v: soma(VD.ano, VD.meses, vdV), d: soma(VD.ano, VD.meses, vdD), va: soma(VD.ano, ytd, vdV), da: soma(VD.ano, ytd, vdD),
      v0: soma(ant, VD.meses, vdV), d0: soma(ant, VD.meses, vdD), va0: soma(ant, ytd, vdV), da0: soma(ant, ytd, vdD) };
    const sl = N.v - N.d, sa = N.va - N.da, dif = sl - (N.v0 - N.d0);
    const per = vdRotulo(VD.meses) + "/" + String(VD.ano).slice(2), ehAtual = VD.ano === P.h.ano && VD.meses.length === 1 && VD.meses[0] === P.h.mes;
    const vari = (a, b, inv) => {
      if (!temAnt) return "sem dados de " + ant;
      const x = a - b, bom = inv ? x < 0 : x > 0;
      const p = b > 0 ? (x / b * 100).toFixed(1).replace(".", ",") + "%" : null;
      return `${p ? `<span class="var ${x === 0 ? "neutro" : bom ? "sobe" : "desce"}">${x > 0 ? "+" : ""}${p}</span> ` : ""}vs ano ant. (${vdF(b)})`;
    };
    const U = window.IntegraUI;
    const hero = U && U.hero ? U.hero({ cls: "pc-hero", rotulo: "Saldo de vendas · " + per, valor: vdS(sl), sub: vdFrase(N.v, N.d),
      lado: { v: vdS(sa), r: "saldo no ano", cls: sa < 0 ? "ruim" : "" },
      kpis: [{ v: vdF(N.va), r: "vendas no ano" }, { v: vdF(N.da), r: "distratos no ano" }, temAnt ? { v: vdS(dif), r: "saldo vs " + ant, cls: dif < 0 ? "neg" : "" } : null] }) : "";
    const cartao = (t, p, p0, a, a0, cls, inv, dest) => `<div class="vd-kpi vd-kpi2${dest ? " destaque" : ""}"><small>${t}</small><div class="vd-kpi-lados">
      <div><em>${esc(per)}</em><b class="${cls}">${vdF(p)}</b><span>${vari(p, p0, inv)}</span></div>
      <div><em>No ano · ${vdRotulo(ytd)}</em><b class="${cls}">${vdF(a)}</b><span>${vari(a, a0, inv)}</span></div></div></div>`;
    const emps = (v.empMeses || []).map((e) => ({ nome: nomeLegivel(nomeCurtoEmp(e.nome)), v: VD.meses.reduce((x, m) => x + vdV(e.meses[vdYm(VD.ano, m)]), 0), d: VD.meses.reduce((x, m) => x + vdD(e.meses[vdYm(VD.ano, m)]), 0) }))
      .filter((e) => e.v || e.d);
    const o = VD.ordem, val = (e) => (o.campo === "vendas" ? e.v : o.campo === "distratos" ? e.d : e.v - e.d);
    emps.sort((a, b) => (o.desc ? 1 : -1) * (val(b) - val(a)) || b.v - a.v);
    const th = (k, r) => `<th><button type="button" class="vd-ord${o.campo === k ? " on" : ""}" data-pcv-ord="${k}">${r}${o.campo === k ? (o.desc ? " ▼" : " ▲") : ""}</button></th>`;
    return `${hero}${v.aviso ? `<p class="pc-aviso">${esc(v.aviso)}</p>` : ""}
      <div class="vd-filtros"><select id="pcv-ano" aria-label="Ano">${[P.h.ano, P.h.ano - 1].map((y) => `<option ${y === VD.ano ? "selected" : ""}>${y}</option>`).join("")}</select>
        <button type="button" class="vd-link" id="pcv-todos">Ano todo</button><button type="button" class="vd-link" id="pcv-atual">Mês atual</button><div class="vd-modo" role="group" aria-label="Mostrar em"><button type="button" class="${vdVgv() ? "" : "on"}" data-pcv-modo="un">Lotes</button><button type="button" class="${vdVgv() ? "on" : ""}" data-pcv-modo="vgv">VGV</button></div></div>
      <div class="vd-meses">${MESES.map((n, i) => `<button type="button" class="vd-mes${VD.meses.indexOf(i + 1) >= 0 ? " on" : ""}" aria-pressed="${VD.meses.indexOf(i + 1) >= 0}" data-pcv-mes="${i + 1}" ${i + 1 > P.max ? "disabled" : ""}>${n}</button>`).join("")}</div>
      ${vdPlacar([{ t: "Vendas", p: N.v, pa: N.v0, a: N.va, aa: N.va0 }, { t: "Distratos", p: N.d, pa: N.d0, a: N.da, aa: N.da0, cls: "neg", inv: true }, { t: "Saldo", p: sl, pa: N.v0 - N.d0, a: sa, aa: N.va0 - N.da0, dest: true }], esc(per), vdRotulo(ytd), vdF, temAnt, ant)}
      <div class="card vd-graf"><div class="vd-tit">Vendas, distratos e saldo por mês</div>
        <div class="vd-nav"><button type="button" class="vd-nav-b" data-pcv-passo="-1" aria-label="Mês anterior" ${porMes[vdYm(P.ref > 1 ? VD.ano : ant, P.ref > 1 ? P.ref - 1 : 12)] && (P.ref > 1 || VD.ano === P.h.ano) ? "" : "disabled"}>‹</button><div class="vd-sel" id="pcv-sel"><b>${esc(per)}</b><span>${vdFrase(N.v, N.d)} · saldo ${sl > 0 ? "+" : ""}${vdSemR(sl)}</span></div><button type="button" class="vd-nav-b" data-pcv-passo="1" aria-label="Próximo mês" ${VD.ano === P.h.ano && P.ref === P.h.mes ? "disabled" : ""}>›</button></div>
        <div class="vd-graf-box"><canvas id="pc-g-vendas"></canvas></div></div>
      ${emps.length && ((v.empMeses || []).length > 1) ? `<div class="card"><div class="vd-tit vd-tit-per"><span>Por empreendimento · ${esc(per)}${vdVgv() ? " · R$" : ""}</span>${ehAtual ? "" : `<button type="button" class="vd-link" data-pcv-atual>Ver mês atual</button>`}</div>
        <table class="vd-tab pcv-tab"><thead><tr><th>Empreendimento</th>${th("vendas", "Vend.")}${th("distratos", "Dist.")}${th("saldo", "Saldo")}</tr></thead>
        <tbody>${emps.map((e) => `<tr><td>${esc(e.nome)}</td><td>${vdSemR(e.v)}</td><td class="neg">${vdSemR(e.d)}</td><td><b>${vdSemR(e.v - e.d)}</b></td></tr>`).join("")}</tbody>
        <tfoot><tr class="vd-total"><td>Total</td><td>${vdSemR(N.v)}</td><td class="neg">${vdSemR(N.d)}</td><td><b>${vdSemR(sl)}</b></td></tr></tfoot></table></div>` : ""}`;
  }
  // Troca só o miolo da tela de Vendas (sem repintar o portal nem perder a rolagem).
  function repintarVendas(v) {
    const box = est.raiz && est.raiz.querySelector("#pc-vendas");
    if (!box) return;
    const cv = box.querySelector("#pc-g-vendas");
    est.graficos = est.graficos.filter((g) => { if (g.canvas !== cv) return true; try { g.destroy(); } catch (e) {} return false; });
    box.innerHTML = corpoVendas(v);
    ligarVendas(v);
  }
  function ligarVendas(v) {
    const box = est.raiz && est.raiz.querySelector("#pc-vendas");
    if (!box) return;
    const P = vdPeriodo(v), q = (s) => box.querySelector(s), todos = (s, f) => box.querySelectorAll(s).forEach(f);
    const ir = (ano, meses) => { VD.ano = ano; VD.meses = meses; repintarVendas(v); };
    const ate = (ano) => Array.from({ length: ano === P.h.ano ? P.h.mes : 12 }, (_, i) => i + 1);
    q("#pcv-ano").onchange = (ev) => ir(Number(ev.target.value), VD.meses);
    q("#pcv-todos").onclick = () => ir(VD.ano, ate(VD.ano));
    q("#pcv-atual").onclick = () => ir(P.h.ano, [P.h.mes]);
    todos("[data-pcv-atual]", (b) => { b.onclick = () => ir(P.h.ano, [P.h.mes]); });
    todos("[data-pcv-modo]", (b) => { b.onclick = () => {
      VD.modo = b.getAttribute("data-pcv-modo"); try { localStorage.setItem(CHAVE_VD_MODO, VD.modo); } catch (e) {}
      repintarVendas(v);
    }; });
    todos("[data-pcv-mes]", (b) => { b.onclick = () => { const m = Number(b.getAttribute("data-pcv-mes")); ir(VD.ano, VD.meses.indexOf(m) >= 0 ? VD.meses.filter((x) => x !== m) : VD.meses.concat(m)); }; });
    todos("[data-pcv-passo]", (b) => { b.onclick = () => { const n = P.ref + Number(b.getAttribute("data-pcv-passo")); ir(VD.ano + (n < 1 ? -1 : n > 12 ? 1 : 0), [n < 1 ? 12 : n > 12 ? 1 : n]); }; });
    todos("[data-pcv-ord]", (b) => { b.onclick = () => { const k = b.getAttribute("data-pcv-ord"); VD.ordem = { campo: k, desc: VD.ordem.campo === k ? !VD.ordem.desc : true }; repintarVendas(v); }; });
    const cv = q("#pc-g-vendas");
    if (cv && typeof window.Chart === "function") graficoVendas(cv, vdSerie(v), (ym) => {
      const a = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
      // Tocar de novo no mês escolhido volta ao mês atual (igual à tela dos funcionários).
      if (VD.ano === a && VD.meses.length === 1 && VD.meses[0] === m) ir(P.h.ano, [P.h.mes]); else ir(a, [m]);
    });
  }

  // 12/12/2026: velocímetro de quanto do loteamento já foi vendido (vendidos ÷ total de lotes).
  function velVendido(t) {
    const G = window.IntegraCelularGraf;
    if (!G || !(t && t.total > 0)) return "";
    const p = t.V / t.total * 100;
    return `<div class="pc-vel">${G.velocimetro(p, { texto: p.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%", rotulo: "vendido · " + int(t.V) + " de " + int(t.total) + " lotes", cor: "#1b8253", extremos: ["0%", "100%"], grande: true })}</div>`;
  }

  // 13/12/2026: topo do estoque em 3 cartões (vendidos com em dia/atrasados/quitados, disponíveis com área, reservas); sem a barra.
  const m2 = (n) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 0 }) + " m²";
  const nomeCurtoEmp = (x) => String(x || "").replace(/^[A-ZÀ-Ú ]+ - /, "").trim() || x;
  function empsEstoque(e) { return (e.empreendimentos || []).filter((x) => Array.isArray(x.lotes) && x.lotes.length); }
  // 28/12/2026 (pedido do Israel): sem filtro próprio no Estoque; vale o filtro de empreendimentos do topo da tela.
  function empEscolhido(e) { const emps = empsEstoque(e); return emps.length === 1 ? emps[0] : null; }
  function htmlEstoque(e) {
    const t = empEscolhido(e) || e.total;
    const res = (t.R || 0) + (t.C || 0);
    return `<section class="card pc-card">
      <h3>Posição do estoque <small>${int(t.total)} lotes</small></h3>
      ${velVendido(t)}
      <div class="pc-es">
        <div class="pc-es-c v"><span class="pc-es-ic">✓</span><b>${int(t.V)}</b><span class="pc-es-n">Vendidos</span><small>${pc(t.V, t.total)} dos lotes</small></div>
        <div class="pc-es-c d${t.D ? "" : " zero"}"><span class="pc-es-ic">◻</span><b>${int(t.D)}</b><span class="pc-es-n">Disponíveis</span><small>${pc(t.D, t.total)} · ${m2(t.areaD)}</small></div>
        <div class="pc-es-c r${res ? "" : " zero"}"><span class="pc-es-ic">⏸</span><b>${int(res)}</b><span class="pc-es-n">Reservados</span><small>${int(t.C)} ${t.C === 1 ? "reservado" : "reservados"}</small><small>${int(t.R)} reserva técnica</small></div>
      </div>
    </section>
    ${htmlEspelhoPc(e)}`;
  }

  /* 12/12/2026: espelho dos lotes por quadra. 28/12/2026 (pedido do Israel): todo lote vendido em verde, sem separar
     em dia, atrasado e quitado (isso fica em Situação dos contratos e Inadimplência); tocar no lote abre um cartão com os valores do contrato (sem nada do comprador). */
  const SIT = { V: "Vendido", D: "Disponível", R: "Reserva técnica", C: "Reservado" };
  const clsLote = (t) => (t === "V" ? "v" : t === "D" ? "d" : t === "R" ? "r" : t === "C" ? "c" : "x");
  function htmlLoteDet(x) {
    if (!x) return `<p class="pc-dica">👆 Toque num lote para ver os detalhes</p>`;
    const [nome, t, det] = x;
    const d = det || {};
    if (t !== "V") return `<div class="pc-lt ${clsLote(t)}"><div class="pc-lt-top"><b>Lote ${esc(nome)}</b><span class="pc-lt-st">${esc(SIT[t] || "Outros")}</span></div>
      ${d.area ? `<div class="pc-lt-g"><div><small>Área</small><b>${m2(d.area)}</b></div></div>` : ""}</div>`;
    const pago = d.contrato > 0 ? Math.min(100, (d.recebido || 0) / d.contrato * 100) : null;
    const v$ = (n) => (Math.abs(Number(n) || 0) < 10000 ? brl(n) : curto(n));
    const cel = (rot, val, cls) => `<div${cls ? ` class="${cls}"` : ""}><small>${rot}</small><b>${val}</b></div>`;
    return `<div class="pc-lt ${clsLote(t)}">
      <div class="pc-lt-top"><b>Lote ${esc(nome)}</b><span class="pc-lt-st">${d.rel === "Q" ? "Vendido · quitado" : "Vendido"}</span><button type="button" class="pc-lt-x" data-pc-lote="${esc(est.espLote || nome)}" aria-label="Fechar">✕</button></div>
      ${d.venda || d.plano ? `<p class="pc-lt-sub">${d.venda ? "Vendido em " + dataBr(d.venda) : ""}${d.venda && d.plano ? " · " : ""}${d.plano ? esc(d.plano) : ""}</p>` : ""}
      ${pago != null ? `<div class="pc-lt-pg"><span style="width:${pago.toFixed(1)}%"></span></div><p class="pc-lt-pgt">${pago.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}% do contrato já recebido</p>` : ""}
      <div class="pc-lt-g">
        ${d.contrato ? cel("Valor do contrato", v$(d.contrato)) : ""}
        ${cel("Já recebido", v$(d.recebido))}
        ${d.rel !== "Q" ? cel("A receber", v$(d.aReceber)) : ""}
        ${d.rel !== "Q" ? cel("Vencido", d.vencido ? v$(d.vencido) : "—", d.vencido ? "ruim" : "") : ""}
        ${d.rel !== "Q" ? cel("Parcelas em atraso", d.atraso ? int(d.atraso) : "nenhuma", d.atraso ? "ruim" : "") : ""}
        ${d.prox ? cel("Próxima parcela", brl(d.prox.valor) + `<i>${dataBr(d.prox.data)}</i>`) : ""}
      </div>
    </div>`;
  }
  const LEG_ESP = `<div class="es-leg"><span><i class="v"></i>Vendido</span><span><i class="d"></i>Disponível</span><span><i class="r"></i>Reserva técnica</span><span><i class="c"></i>Reservado</span></div>`;
  function htmlEspelhoPc(e) {
    const emps = empsEstoque(e);
    if (!emps.length) return "";
    const sel0 = empEscolhido(e), lista = sel0 ? [sel0] : emps;
    const ls = est.espLote || "";
    const [selEmp, sel] = ls.indexOf("|") > 0 ? ls.split("|") : ["", ""];
    const empX = lista.find((y) => y.id === selEmp);
    const x = empX && sel && empX.lotes.find((l) => l[0] === sel);
    const grades = lista.map((emp) => (lista.length > 1 ? `<div class="pc-es-emp-tit">${esc(nomeLegivel(nomeCurtoEmp(emp.nome)))}</div>` : "") + gradeEmp(emp, selEmp === emp.id ? sel : "")).join("");
    return `<section class="card pc-card">
      <h3>Espelho dos lotes${sel0 && emps.length > 1 ? ` <small>${esc(nomeCurtoEmp(sel0.nome))}</small>` : ""}</h3>
      ${LEG_ESP}
      <div id="pc-lt-box">${htmlLoteDet(x)}</div>
      <div class="es-espelho">${grades}</div>
    </section>`;
  }
  function gradeEmp(emp, sel) {
    const quadras = {};
    emp.lotes.forEach(([nome, t, det]) => {
      const i = nome.lastIndexOf("-");
      const q = i > 0 ? nome.slice(0, i) : "", n = i > 0 ? nome.slice(i + 1) : nome;
      (quadras[q] = quadras[q] || []).push({ nome, n, t, det });
    });
    return Object.keys(quadras).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })).map((q) => `<div class="es-quadra">
        <div class="es-q-nome">${q ? "Quadra " + esc(q) : "Lotes"} <small>${int(quadras[q].filter((y) => y.t === "D").length)} disp. de ${int(quadras[q].length)}</small></div>
        <div class="es-grade">${quadras[q].map((y) => `<button type="button" class="es-u ${clsLote(y.t)}${sel === y.nome ? " sel" : ""}" data-pc-lote="${esc(emp.id + "|" + y.nome)}">${esc(y.n)}</button>`).join("")}</div>
      </div>`).join("");
  }

  function htmlRecebiveis(r) {
    return `<section class="card pc-card">
      <h3>Fluxo de recebíveis</h3>${SELO_BRUTO}
      <div class="pc-kpis">
        <div><small>Carteira bruta a receber</small><b>${curto(r.aVencer)}</b><span>${int(r.contratos)} contratos</span></div>
        <div><small>Última parcela</small><b>${ultimaTxt(r)}</b><span>${int((r.meses || []).length)} meses</span></div>
        <div class="ruim"><small>Vencido em aberto</small><b>${curto(r.vencido)}</b><span>fora do fluxo</span></div>
      </div>
      <div class="pc-graf"><canvas id="pc-g-receb"></canvas></div>
      <p class="pc-nota">Valor bruto: soma das parcelas em aberto pelo valor de face, sem correção, juros ou descontos. Não desconta inadimplência, antecipações nem distratos futuros. Não conta quitados nem distratados.</p>
    </section>`;
  }

  // 12/12/2026: indicadores de cobrança em blocos: principais, tempo de atraso (cor que escurece), concentração e empreendimentos.
  const COR_ATRASO = ["#f59e0b", "#ea580c", "#dc2626", "#7f1d1d", "#450a0a"];
  /* 13/12/2026: inadimplência no padrão das telas do app: cartão verde com o vencido, faixas de atraso em barras
     (uma linha por faixa) e ranking por empreendimento. Só totais, sem dados de clientes. */
  function htmlInad(i) {
    const fx = i.faixas || [];
    const totV = fx.reduce((a, f) => a + (Number(f.valor) || 0), 0) || Number(i.valor) || 0;
    const acima90 = fx.filter((f) => f.id === "91a180" || f.id === "mais180").reduce((a, f) => a + (Number(f.valor) || 0), 0);
    const pctTot = (v) => pc(v, totV);
    const U = window.IntegraUI;
    const hero = U ? U.hero({
      cls: "pc-hero", rotulo: "Valor vencido em aberto",
      valor: curto(i.valor),
      sub: `${pc(i.valor, i.carteira)} da carteira bruta`,
      lado: { v: int(i.lotes), r: `${i.lotes === 1 ? "contrato" : "contratos"} em atraso · ${pctTxt(i.pctLotes)}` }
    }) : "";
    const cor = (k) => COR_ATRASO[Math.min(k, COR_ATRASO.length - 1)];
    const faixas = fx.map((f, k) => `<li class="${f.valor > 0 ? "" : "zero"}"><i style="background:${cor(k)}"></i><span>${esc(f.nome)}</span><small>${int(f.lotes)} ${f.lotes === 1 ? "contrato" : "contratos"}</small><b>${curto(f.valor)}</b></li>`).join("");
    const emps = i.empreendimentos || [];
    const porEmp = emps.length > 1 ? `<section class="card pc-card"><h3>Por empreendimento</h3><ul class="pc-in-emps">${emps.map((e) => { const p = i.valor > 0 ? e.valor / i.valor * 100 : 0;
      return `<li><div><span>${esc(nomeLegivel(nomeCurtoEmp(e.nome)))}</span><b>${curto(e.valor)}</b></div>
        <i><em style="width:${Math.max(2, Math.min(100, p)).toFixed(1)}%"></em></i>
        <div><small>${int(e.lotes)} ${e.lotes === 1 ? "contrato" : "contratos"} em atraso</small><small>${p.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}% do vencido</small></div></li>`; }).join("")}</ul></section>` : "";
    return `${hero}
      <section class="card pc-card"><h3>Há quanto tempo está vencido</h3>
        ${totV > 0 ? `<div class="pc-ag-pilha" role="img" aria-label="Divisão do vencido por tempo de atraso">${fx.map((f, k) => f.valor > 0 ? `<i style="flex:${f.valor} 1 0;background:${cor(k)}">${f.valor / totV >= 0.12 ? pctTot(f.valor) : ""}</i>` : "").join("")}</div>` : ""}
        <ul class="pc-in-lista">${faixas}</ul>
        ${acima90 > 0 ? `<p class="pc-in-frase"><b>${pctTot(acima90)}</b> do vencido está há mais de 90 dias.</p>` : ""}
      </section>
      ${porEmp}
      <p class="pc-nota">Atraso = dias desde a parcela vencida mais antiga de cada contrato. Valor vencido pelo valor de face, sem juros e multa. Só totais, sem dados de clientes.</p>`;
  }

  /* 11/12/2026: o portal em tópicos, agrupados (Comercial, Financeiro, Administração). A entrada mostra cada tópico
     com o resumo numa linha; ao tocar, abre a página do tópico, com "‹ Tópicos" para voltar (o Voltar do celular também). */
  const SELO_BRUTO = `<span class="pc-selo">Valor bruto da carteira</span>`;
  const pctTxt = (n) => String(n == null ? 0 : n).replace(".", ",") + "%";
  const ultimaTxt = (r) => (r.ultima ? MESES[Number(r.ultima.slice(5, 7)) - 1] + "/" + r.ultima.slice(0, 4) : "—");
  function topicos(d) {
    const ano = new Date().getFullYear();
    const v = d.vendas, e = d.estoque.total, r = d.recebiveis, i = d.inadimplencia;
    const st = i.situacao || { emDia: 0, inadimplentes: 0, quitados: 0 };
    const tem12 = !!r.proximos12;
    const bib = (est.docs || {})[est.sel];
    const nPub = bib && bib.pastas ? bib.pastas.reduce((t, p) => t + p.docs.length, 0) : null;
    const lista = [
      { grupo: "Documentos", id: "docs", ic: "📁", tit: "Biblioteca de documentos",
        resumo: nPub == null ? "Contratos, projeto, vendas, prestação de contas, obras e reuniões" : nPub ? `<b>${int(nPub)}</b> ${nPub === 1 ? "documento publicado" : "documentos publicados"} em 7 pastas` : "7 pastas · nada publicado ainda",
        html: () => htmlDocs() },
      { grupo: "Comercial", id: "vendas", menu: "Vendas", ic: "📈", tit: "Vendas e distratos",
        resumo: `líquidas <b>${sinal((v.ano.vendas || 0) - (v.ano.distratos || 0))}</b> em ${ano} · <b>${int(e.V)}</b> de ${int(e.total)} lotes vendidos`,
        html: () => htmlVendas(Object.assign({}, v, { aviso: d.avisoVendas, est: e })) },
      { grupo: "Comercial", id: "perfil", menu: "Perfil", ic: "🧭", tit: "Perfil das vendas", se: !!(v.perfil && v.perfil.vendas),
        resumo: v.perfil && v.perfil.vendas ? v.perfil.faixas.map((f) => `${esc(f.nome)} <b>${pctTxt(f.pct)}</b>`).join(" · ") : "",
        html: () => htmlPerfis(v, ano) },
      { grupo: "Comercial", id: "estoque", menu: "Estoque", ic: "🗺️", tit: "Estoque de lotes",
        resumo: `<b>${int(e.D)}</b> disponíveis de ${int(e.total)} · <b>${pc(e.V, e.total)}</b> vendido`,
        html: () => htmlEstoque(d.estoque) },
      { grupo: "Financeiro", id: "receb", menu: "Recebíveis", aba: tem12 ? "12 meses" : "Recebíveis", ic: "📅", tit: tem12 ? "Recebimento nos próximos 12 meses" : "Fluxo de recebíveis",
        resumo: tem12 ? `<b>${curto(r.total12)}</b> brutos em 12 meses · média ${curto(r.mediaMes12)}/mês` : `<b>${curto(r.aVencer)}</b> de carteira bruta até ${ultimaTxt(r)}`,
        html: () => (tem12 ? htmlReceb12(r) : htmlRecebiveis(r)) },
      { grupo: "Financeiro", id: "anos", aba: "Por ano", ic: "🗓️", tit: "Recebíveis ao longo dos anos", se: tem12,
        resumo: `<b>${curto(r.aVencer)}</b> de carteira bruta até ${ultimaTxt(r)} · <b class="ruim">${curto(r.vencido)}</b> vencido`,
        html: () => htmlRecebAnos(r) },
      { grupo: "Financeiro", id: "carteira", menu: "Contratos", ic: "📋", tit: "Situação dos contratos",
        resumo: `<b>${int(st.emDia)}</b> em dia · <b class="ruim">${int(st.inadimplentes)}</b> inadimplentes · <b>${int(st.quitados)}</b> quitados`,
        html: () => htmlCarteira(i) },
      { grupo: "Financeiro", id: "dfc", menu: "DFC", ic: "🧾", tit: "DFC do projeto e repasses",
        resumo: (() => { const f = (est.dfc || {})[est.sel]; if (!f || !f.meses) return "Entradas, saídas e repasses de cada mês publicado";
          if (!f.meses.length) return "Aparece quando a prestação de contas for publicada";
          return f.socioLigado ? `<b>${curto(f.recebido)}</b> recebidos${f.ultimoRepasse ? " · último em " + compTxt(f.ultimoRepasse.mes) : ""}` : `${f.meses.length} ${f.meses.length === 1 ? "mês publicado" : "meses publicados"}`; })(),
        html: () => htmlDfc() },
      { grupo: "Financeiro", id: "inad", menu: "Inadimplência", ic: "⚠️", tit: "Inadimplência",
        resumo: `<b class="ruim">${curto(i.valor)}</b> vencido · ${pctTxt(i.pctLotes)} dos contratos`,
        html: () => htmlInad(i) },
      { grupo: "Marketing e comercial", id: "vmkt", menu: "Verba de marketing", aba: "Marketing", ic: "📣", tit: "Verba de marketing", se: !!(d.verbas && d.verbas.mkt),
        resumo: d.verbas && d.verbas.mkt ? resumoVerba(d.verbas.mkt) : "",
        html: () => htmlVerba(d.verbas.mkt, "Verba de marketing") },
      { grupo: "Marketing e comercial", id: "vcom", menu: "Verba comercial", aba: "Comercial", ic: "🤝", tit: "Verba comercial", se: !!(d.verbas && d.verbas.comercial),
        resumo: d.verbas && d.verbas.comercial ? resumoVerba(d.verbas.comercial) : "",
        html: () => htmlVerba(d.verbas.comercial, "Verba comercial") },
      { grupo: "Obra", id: "obras", ic: "🏗️", tit: "Andamento da obra", se: !!(d.obras && d.obras.length),
        resumo: resumoObrasTopico(d.obras),
        html: () => htmlObras(d.obras) },
      { grupo: "Relatórios", id: "rel", ic: "📑", tit: "Relatórios",
        resumo: "A receber por unidade e por mês, mapa dos lotes e despesas pagas · baixar, WhatsApp, e-mail ou agendar",
        html: () => htmlRel(d) },
      { grupo: "Administração", id: "acessos", ic: "🔐", tit: "Acessos dos parceiros", se: !!(est.eu && est.eu.admin) && !est.opts.simular,
        resumo: "Liberar e desligar os e-mails que veem esta parceria",
        html: () => htmlAcessos() }
    ];
    // 13/12/2026: tópicos ocultos pelo ADM não aparecem para o parceiro (nem na simulação); na visão interna ficam com o selo.
    const oc = new Set(d.ocultos || []);
    const comoParceiro = !(est.eu && est.eu.tipo === "interno") || est.opts.simular;
    return lista.filter((t) => t.se !== false && !(comoParceiro && oc.has(t.id)))
      .map((t) => (oc.has(t.id) ? Object.assign({}, t, { resumo: `<span class="pc-oculto">oculto para o parceiro</span> ` + t.resumo }) : t));
  }
  /* 13/12/2026: verbas de marketing e comercial (VGV × % do centro de custo), cálculo do Budget no servidor. */
  const corVerba = (p) => (p == null ? "#94a3b8" : p > 100 ? "#dc2626" : p > 85 ? "#f59e0b" : "#1b8253");
  const pctV = (n) => (n == null ? "—" : (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "%");
  const resumoVerba = (b) => `<b>${pctV(b.usadoPctVgv)}</b> usado de ${pctV(b.pctVerba)} do VGV · <b class="${b.disponivel < 0 ? "ruim" : ""}">${curto(b.disponivel)}</b> disponível`;
  function htmlVerbasInicio(d) {
    const V = d.verbas || {};
    const linha = (b, id, ic, nome) => {
      if (!b) return "";
      const p = b.consumoPct, larg = Math.min(100, Math.max(0, p || 0));
      return `<button type="button" class="pc-vb" data-pc-aba="${id}">
        <span class="pc-vb-top"><span>${ic} <b>${nome}</b></span><span><b>${curto(b.verba)}</b> de verba</span></span>
        <span class="pc-vb-bar"><i style="width:${larg}%;background:${corVerba(p)}"></i></span>
        <span class="pc-vb-pe"><span>${pctV(b.usadoPctVgv)} usado de ${pctV(b.pctVerba)} do VGV</span><span class="${b.disponivel < 0 ? "ruim" : "ok"}">${b.disponivel < 0 ? "estourou " + curto(-b.disponivel) : "disponível " + curto(b.disponivel)}</span></span>
      </button>`;
    };
    const h = linha(V.mkt, "vmkt", "📣", "Marketing") + linha(V.comercial, "vcom", "🤝", "Comercial");
    return h ? `<section class="pc-vbs"><div class="pc-vbs-t">Verbas de marketing e comercial</div>${h}</section>` : "";
  }
  /* 13/12/2026: verba no topo com VGV e disponível; o velocímetro mostra o % do VGV (verba de 4% e usado 2% → "2%",
     não "50%"); tocar num plano abre as compras e as notas dele, como no MKT do app. */
  const pct2 = (n) => (n == null ? "—" : (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "%");
  function htmlVerba(b, titulo) {
    if (!b) return `<p class="rk-vazio">Verba ainda não configurada para estes empreendimentos.</p>`;
    const G = window.IntegraCelularGraf;
    const verba = b.verba || 0, real = b.realizado || 0, comp = b.comprometido || 0, disp = b.disponivel || 0;
    const base = Math.max(verba, real + comp, 1), wR = real / base * 100, wC = comp / base * 100;
    const estourou = real + comp > verba && verba > 0;
    const topo = `<div class="card pc-vg-topo">
        <div class="pc-vg-kpis"><div><small>VGV</small><b>${curto(b.vgv)}</b></div><div><small>${esc(titulo)}${b.pctVerba != null ? " · " + pct2(b.pctVerba) + " do VGV" : ""}</small><b>${curto(verba)}</b></div></div>
        <div class="pc-vg-disp ${disp < 0 ? "neg" : ""}"><small>${disp < 0 ? "Acima da verba" : "Verba disponível"}</small><b>${curto(Math.abs(disp))}</b></div>
        <div class="mk-enche${estourou ? " estourou" : ""}"><i class="r" style="width:${wR.toFixed(2)}%"></i><i class="c" style="left:${wR.toFixed(2)}%;width:${wC.toFixed(2)}%"></i>${estourou ? `<em style="left:${(verba / base * 100).toFixed(2)}%"></em>` : ""}</div>
        <div class="mk-verba-leg"><span><i class="r"></i>Pago <b>${curto(real)}</b></span><span><i class="c"></i>Comprometido <b>${curto(comp)}</b></span></div></div>`;
    const vel = G && G.velocimetro && b.consumoPct != null && b.pctVerba ? `<div class="card pc-vb-vel">${G.velocimetro(b.consumoPct, {
      texto: pct2(b.usadoPctVgv), rotulo: "do VGV já usado (pago + comprometido), de " + pct2(b.pctVerba) + " de verba", grande: true,
      partes: [{ v: real / Math.max(verba, 1) * 100, cor: estourou ? "#dc2626" : "#105436" }, { v: comp / Math.max(verba, 1) * 100, cor: "#f59e0b", listra: true }],
      extremos: ["0%", pct2(b.pctVerba)] })}</div>` : "";
    const emps = b.empreendimentos || [];
    const empsH = emps.length > 1 ? `<section class="card pc-card"><h3>Por empreendimento</h3>${emps.map((e) => {
      const u = (e.realizado || 0) + (e.comprometido || 0), p = e.verba > 0 ? u / e.verba * 100 : 0;
      return `<div class="pc-vb-l"><div class="pc-vb-top"><span>${esc(nomeCurtoObra(e.nome))}</span><span><b>${pct2(e.usadoPctVgv)}</b> de ${pct2(e.pct)} do VGV</span></div>
        <div class="pc-vb-bar"><i style="width:${Math.min(100, p)}%;background:${corVerba(p)}"></i></div></div>`; }).join("")}</section>` : "";
    const planos = b.planos || [], maior = Math.max(1, ...planos.map((x) => (x.realizado || 0) + (x.comprometido || 0)));
    const temPago = planos.some((x) => (x.pagamentos || []).length);
    const planosH = planos.length ? `<section class="card pc-card"><div class="pc-pl-cab"><h3>Por plano financeiro</h3>${temPago ? `<button type="button" class="mk-zip" data-pc-zip="todas">⬇ Todas as notas (.zip)</button>` : ""}</div><small class="pc-nota">Toque num plano para ver as compras e baixar as notas.</small>
      ${planos.map((x, i) => { const u = (x.realizado || 0) + (x.comprometido || 0);
        return `<button type="button" class="pc-vb-l pc-pl" data-pc-pl="${i}"><div class="pc-vb-top"><span>${esc(x.nome)}</span><span><b>${curto(u)}</b> ›</span></div>
          <div class="pc-vb-bar"><i style="width:${u / maior * 100}%;background:#105436"></i></div></button><div class="pc-pl-det" id="pc-pl-${i}" hidden></div>`; }).join("")}</section>` : "";
    return topo + vel + empsH + planosH;
  }
  function htmlPlanoDet(x, i) {
    const linha = (p, pend) => `<div class="mk-pag"><div class="mk-pag-top"><b>${esc(p[3] || "Sem fornecedor")}</b><b>${brl(p[5])}</b></div>
      <div class="mk-pag-inf"><span>${pend ? (p[7] ? "Venceu " : "Vence ") : "Pago "}${dataBr(p[2])} · ${esc(nomeCurtoObra(p[6]))}<br>Título ${esc(p[0])}${p[1] ? "/" + esc(p[1]) : ""}${p[4] ? " · " + esc(p[4]) : ""}</span>
      ${pend ? `<em class="pc-pend">a pagar</em>` : `<button type="button" class="mk-nota" data-pc-nota="${esc(p[0])}">Nota</button>`}</div></div>`;
    const pg = x.pagamentos || [], pd = x.pendentes || [];
    return `${pd.length ? `<div class="pc-pl-sub">A pagar (${pd.length})</div>${pd.map((p) => linha(p, true)).join("")}` : ""}
      <div class="pc-pl-sub pc-pl-sub-z"><span>Pagos (${x.qtdPagamentos || pg.length})</span>${pg.length ? `<button type="button" class="mk-zip" data-pc-zip="${i}">⬇ Notas (.zip)</button>` : ""}</div>${pg.length ? pg.map((p) => linha(p, false)).join("") : `<p class="pc-nota">Sem pagamentos neste plano.</p>`}
      ${(x.qtdPagamentos || 0) > pg.length ? `<p class="pc-nota">Mostrando os ${pg.length} mais recentes.</p>` : ""}`;
  }
  function ligarVerba(raiz) {
    raiz.querySelectorAll("[data-pc-pl]").forEach((bt) => { bt.onclick = () => {
      const d = (est.dados[est.sel] || {}).d; if (!d) return;
      const b = est.aba === "vcom" ? d.verbas.comercial : d.verbas.mkt;
      const i = Number(bt.getAttribute("data-pc-pl")), box = raiz.querySelector("#pc-pl-" + i), x = b && b.planos[i];
      if (!box || !x) return;
      box.hidden = !box.hidden; bt.classList.toggle("on", !box.hidden);
      if (!box.hidden && !box.innerHTML) { box.innerHTML = htmlPlanoDet(x, i); ligarNotas(box); }
    }; });
    ligarZip(raiz);
  }
  /* 12/12/2026: notas da verba (MKT e Comercial) como no MKT do app: "Nota" baixa a do título e "Notas (.zip)" junta
     todas as do plano (ou de todos os planos) num arquivo só, com o nome "NFS 123 - FORNECEDOR". A rota só entrega
     título que está na verba da própria parceria. */
  const limpaArq = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\\/:*?"<>|]+/g, " ").replace(/[^\x20-\x7e]+/g, " ").replace(/\s+/g, " ").trim();
  async function notasDoTitulo(t) {
    const o = await api("?acao=nota&parceria=" + encodeURIComponent(est.sel) + "&titulo=" + encodeURIComponent(t));
    return ((o && o.arquivos) || []).map((a) => {
      const bin = atob(a.b64), u8 = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
      return { nome: a.nome, blob: new Blob([u8], { type: a.tipo }) };
    });
  }
  function salvarArquivo(nome, blob) {
    const url = URL.createObjectURL(blob);
    const l = document.createElement("a"); l.href = url; l.download = nome; document.body.appendChild(l); l.click();
    setTimeout(() => { l.remove(); URL.revokeObjectURL(url); }, 60000);
  }
  function ligarNotas(box) {
    box.querySelectorAll("[data-pc-nota]").forEach((bt) => { bt.onclick = async () => {
      const t = bt.getAttribute("data-pc-nota"); bt.disabled = true; bt.textContent = "…";
      try {
        const arq = await notasDoTitulo(t);
        if (!arq.length) { bt.textContent = "sem nota"; return; }
        arq.forEach((a) => salvarArquivo(a.nome, a.blob));
        bt.textContent = "Nota ✓"; bt.disabled = false;
      } catch (e) { bt.disabled = false; bt.textContent = "tentar de novo"; }
    }; });
    ligarZip(box);
  }
  function carregarJsZip() {
    if (window.JSZip) return Promise.resolve();
    return new Promise((ok, falha) => {
      const sc = document.createElement("script");
      sc.src = "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js";
      sc.onload = ok; sc.onerror = () => falha(new Error("Não foi possível carregar o compactador."));
      document.head.appendChild(sc);
    });
  }
  let zipOcupado = false;
  function ligarZip(raiz) {
    raiz.querySelectorAll("[data-pc-zip]").forEach((bt) => { bt.onclick = (ev) => { ev.stopPropagation(); baixarZipNotas(bt); }; });
  }
  async function baixarZipNotas(bt) {
    if (zipOcupado) return;
    const d = (est.dados[est.sel] || {}).d; if (!d) return;
    const com = est.aba === "vcom", b = com ? d.verbas.comercial : d.verbas.mkt;
    if (!b) return;
    const qual = bt.getAttribute("data-pc-zip");
    const planos = qual === "todas" ? (b.planos || []) : [(b.planos || [])[Number(qual)]].filter(Boolean);
    const porTit = new Map();
    planos.forEach((pl) => (pl.pagamentos || []).forEach((p) => { if (!porTit.has(String(p[0]))) porTit.set(String(p[0]), p); }));
    const lista = [...porTit.values()];
    if (!lista.length) return;
    if (lista.length > 60 && !confirm(lista.length + " títulos: o download pode demorar alguns minutos. Continuar?")) return;
    const txt0 = bt.textContent;
    zipOcupado = true; bt.disabled = true; bt.textContent = "Preparando…";
    try {
      await carregarJsZip();
      const zip = new window.JSZip(), usados = new Set();
      let feitos = 0, sem = 0, falhas = 0;
      for (const p of lista) {
        bt.textContent = `Baixando… ${feitos} de ${lista.length}`;
        const arq = await notasDoTitulo(p[0]).catch(() => null);
        if (arq == null) falhas++; else if (!arq.length) sem++;
        (arq || []).forEach((a, k) => {
          const ext = (/\.[a-z0-9]{2,5}$/i.exec(a.nome) || [".pdf"])[0];
          const base = (limpaArq(p[4]) || "Titulo " + p[0]) + " - " + (limpaArq(p[3]) || "sem fornecedor") + (k ? " (" + (k + 1) + ")" : "");
          let n = base + ext, i = 2;
          while (usados.has(n.toLowerCase())) n = base + " (" + i++ + ")" + ext;
          usados.add(n.toLowerCase());
          zip.file(n, a.blob);
        });
        feitos++;
        await new Promise((r) => setTimeout(r, 300));
      }
      if (!Object.keys(zip.files).length) { alert("Nenhuma nota anexada nesses títulos."); return; }
      const blob = await zip.generateAsync({ type: "blob" });
      const nomeP = (((est.eu && est.eu.parcerias) || []).find((x) => String(x.id) === String(est.sel)) || {}).nome || "";
      salvarArquivo(limpaArq("Notas " + (com ? "Comercial" : "MKT") + (nomeP ? " - " + nomeP : "") + " - " + (qual === "todas" ? "todas" : planos[0].nome)) + ".zip", blob);
      if (sem || falhas) alert((sem ? sem + " título(s) sem nota anexada. " : "") + (falhas ? falhas + " não baixaram (Sienge ocupado); tente de novo." : ""));
    } catch (e) {
      alert("Não foi possível baixar as notas: " + ((e && e.message) || e));
    } finally {
      zipOcupado = false; bt.disabled = false; bt.textContent = txt0;
    }
  }

  /* 13/12/2026: Relatórios do parceiro. Arquivos gerados no servidor (planilha e PDF; cliente e documento mascarados);
     baixar, compartilhar no WhatsApp, mandar por e-mail ou agendar todo mês. Respeita o filtro de empreendimentos. */
  const REL_CARTOES = [
    { tipo: "unidades", ic: "🏘️", curto: "Unidades", tit: "A receber por unidade", formatos: ["xlsx", "pdf"], usa: "Para conferir lote a lote quem comprou, quanto já pagou e quanto falta.", cols: ["Unidade e empreendimento", "Cliente e CPF/CNPJ mascarados", "Data da compra e plano", "Valor, recebido e a receber", "Situação: em dia, atrasado, quitado ou disponível"] },
    { tipo: "mensal", ic: "📆", curto: "Por mês", tit: "A receber por mês", formatos: ["xlsx", "pdf"], usa: "Para saber quanto deve entrar de dinheiro em cada mês e qual é a sua parte.", cols: ["Valor a receber em cada mês", "Vencido até hoje", "Divisão: carteira toda, terrenista, empreendedor ou um sócio", "Totais por ano"] },
    { tipo: "mapa", ic: "🗺️", curto: "Mapa", tit: "Mapa dos lotes", formatos: ["pdf"], usa: "Para ver de relance como está cada quadra do empreendimento.", cols: ["Quadras e lotes desenhados", "Cor por situação: em dia, inadimplente, quitado, disponível, reserva", "Totais no topo"] },
    // 15/12/2026: despesas pagas nos centros de custo da parceria, em período fechado (até o fim do mês anterior).
    { tipo: "despesas", ic: "💸", curto: "Despesas", tit: "Despesas pagas", formatos: ["xlsx", "pdf"], usa: "Para consultar o que foi gasto na parceria num período, pagamento a pagamento.", cols: ["Grupo da visão e plano financeiro", "Data, credor e nº da nota", "Valor pago, juros e acréscimos", "Data do pagamento", "Período até o fim do mês anterior"] }
  ];
  // Período das despesas: sempre fechado no último dia do mês anterior (o mês corrente ainda está em apuração).
  const DESP_AT = [["mes_anterior", "Mês passado"], ["ult3", "3 meses"], ["ano", "Ano"]];
  const isoL = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  function despLimite() { const h = new Date(); return isoL(new Date(h.getFullYear(), h.getMonth(), 0)); }
  function despPeriodo(at) {
    const lim = despLimite(), a = Number(lim.slice(0, 4)), m = Number(lim.slice(5, 7));
    if (at === "ult3") return { de: isoL(new Date(a, m - 3, 1)), ate: lim };
    if (at === "ano") return { de: a + "-01-01", ate: lim };
    return { de: isoL(new Date(a, m - 1, 1)), ate: lim };
  }
  function despEst() {
    const R = relEst();
    if (!R.desp) { const p = despPeriodo("mes_anterior"); R.desp = { at: "mes_anterior", de: p.de, ate: p.ate, grupos: null, opc: null, agPer: "mes_anterior" }; }
    return R.desp;
  }
  function htmlDespFiltros() {
    const D = despEst(), lim = despLimite();
    const opc = D.opc || [];
    const marc = (id) => !D.grupos || D.grupos.indexOf(id) >= 0;
    const nG = opc.length ? (D.grupos ? D.grupos.length : opc.length) : 0;
    return `<div class="pc-rel-op pc-desp-per"><span>Período</span>
        <div class="pc-rel-fmt" role="group" aria-label="Período">${DESP_AT.map(([k, n]) => `<button type="button" class="${D.at === k ? "on" : ""}" data-desp-at="${k}">${n}</button>`).join("")}</div>
        <div class="pc-rel-2"><label>De<input type="date" id="pc-desp-de" value="${esc(D.de)}" max="${lim}"></label><label>Até<input type="date" id="pc-desp-ate" value="${esc(D.ate)}" max="${lim}"></label></div>
        <small class="pc-nota">O mês corrente ainda está em apuração: o período vai no máximo até ${dataBr(lim)}.</small></div>
      <div class="pc-rel-emps"><span>Grupos de despesa <small>${opc.length ? (nG === opc.length ? "todos" : int(nG) + " de " + int(opc.length)) : "carregando…"}</small></span>
        <div class="f2-chips">${opc.map((g) => `<button type="button" class="f2-chip${marc(g.id) ? " on" : ""}" data-desp-g="${esc(g.id)}">${esc(String(g.nome).replace(/^\d+(\.\d+)*\s*/, ""))}</button>`).join("")}</div></div>
      ${D.erro ? `<p class="cp-erro">${esc(D.erro)}</p>` : ""}`;
  }
  async function despGrupos() {
    const D = despEst();
    if (D.opc || D.lendo) return;
    D.lendo = true;
    try { const o = await api("?acao=rel-grupos&parceria=" + encodeURIComponent(est.sel)); D.opc = o.grupos || []; D.erro = ""; }
    catch (e) { D.erro = e.message; D.opc = []; }
    D.lendo = false; relRepintar();
  }
  const FMT_NOME = { xlsx: "Excel", pdf: "PDF" };
  const relEst = () => { if (!est.rel || est.rel.sel !== est.sel) est.rel = { sel: est.sel, fmt: {}, painel: {}, msg: {}, ocupado: {}, visao: "", previa: null, previaChave: "", previaErro: "", agendas: null }; return est.rel; };
  // 28/12/2026 (pedido do Israel): um filtro só. O relatório segue o filtro de empreendimentos do topo da tela ([] = todos).
  const relEmps = () => filtroDe(est.sel);
  const empsQs = () => { const f = relEmps(); return f.length ? "&emps=" + f.map(encodeURIComponent).join(",") : ""; };
  function relPedido(tipo) {
    const R = relEst(), c = REL_CARTOES.find((x) => x.tipo === tipo);
    const formato = R.fmt[tipo] && c.formatos.indexOf(R.fmt[tipo]) >= 0 ? R.fmt[tipo] : c.formatos[0];
    const out = { parceria: est.sel, tipo, formato, visao: tipo === "mensal" ? R.visao : "", emps: relEmps() };
    if (tipo === "despesas") { const D = despEst(); Object.assign(out, { de: D.de, ate: D.ate, periodo: "", grupos: D.grupos || [] }); }
    return out;
  }
  const relDiaTxt = (a) => "todo dia " + a.dia;
  function htmlRelPrevia(R) {
    if (R.previaErro) return `<p class="cp-erro">${esc(R.previaErro)}</p>`;
    if (!R.previa) return `<p class="muted">Carregando a prévia…</p>`;
    const m = R.previa.mensal, vs = R.previa.visoes || [];
    const sel = vs.length > 1 ? `<label class="pc-rel-vis"><span>Divisão</span><select id="pc-rel-visao">${vs.map((v) => `<option value="${esc(v.id)}" ${v.id === m.visao.id ? "selected" : ""}>${esc(v.nome)} · ${pctTxt(v.pct)}</option>`).join("")}</select></label>` : "";
    const meses = m.meses.slice(0, 12), resto = m.meses.slice(12).reduce((t, x) => t + x.valor, 0);
    const temN = m.meses.some((x) => x.titulos != null);
    return `${sel}
      <div class="pc-rel-kpis"><div><small>Vencido</small><b class="ruim">${curto(m.vencido)}</b></div><div><small>A vencer</small><b>${curto(m.total)}</b></div><div><small>Em 12 meses</small><b>${curto(meses.reduce((t, x) => t + x.valor, 0))}</b></div></div>
      <details class="pc-rel-ver" ${R.verPrevia ? "open" : ""}><summary>Ver prévia mês a mês</summary>
      <table class="pc-rel-tab"><thead><tr><th>Mês</th>${temN ? "<th>Títulos</th>" : ""}<th>${esc(m.visao.nome)}</th></tr></thead><tbody>
        ${meses.map((x) => `<tr><td>${mesRot(x.mes)}</td>${temN ? `<td>${x.titulos == null ? "—" : int(x.titulos)}</td>` : ""}<td>${brl(x.valor)}</td></tr>`).join("")}
        ${resto ? `<tr class="pc-rel-resto"><td>Depois (${m.meses.length - 12} meses)</td>${temN ? "<td></td>" : ""}<td>${brl(resto)}</td></tr>` : ""}
      </tbody></table></details>
      ${m.completo === false && m.faltam && m.faltam.length ? `<p class="pc-nota">Fluxo completo de ${esc(m.faltam.join(", "))} ainda não carregado; aparece após a próxima atualização.</p>` : ""}`;
  }
  /* 13/12/2026: navegação mais simples: escolhe o relatório em cima (um por vez), depois formato e o botão principal Baixar;
     WhatsApp, e-mail e agendar ficam numa linha abaixo; os envios agendados ficam recolhidos. */
  const REL_CHAVE = "pc-rel-tipo";
  function relTipoSel() {
    const R = relEst();
    if (!R.tsel) { let v = ""; try { v = sessionStorage.getItem(REL_CHAVE) || ""; } catch (e) {} R.tsel = REL_CARTOES.some((c) => c.tipo === v) ? v : REL_CARTOES[0].tipo; }
    return R.tsel;
  }
  // 29/12/2026: parcerias de demonstração (Jardim e Reserva): selo pelo id "demo…".
  function ehDemoSel() { return /^demo/.test(String(est.sel || "")); }
  function htmlRel(d) {
    const R = relEst();
    const meuEmail = (est.eu && est.eu.email) || "";
    const ts = R.aberto || relTipoSel();
    // Trocar de relatório sem voltar à lista: as mesmas abas dos outros tópicos.
    const abas = `<nav class="pc-abas" aria-label="Relatórios">${REL_CARTOES.map((x) => `<button type="button" class="pc-aba${x.tipo === ts ? " on" : ""}" title="${esc(x.tit)}" data-rel-tipo="${x.tipo}">${esc(x.curto)}</button>`).join("")}</nav>`;
    const c = REL_CARTOES.find((x) => x.tipo === ts);
    const t = c.tipo, pn = R.painel[t] || "", fmt = relPedido(t).formato, oc = R.ocupado[t] || "";
    // 29/12/2026 (pedido do Israel): tela do relatório mais amigável: formato em dois cartões grandes (com para que serve),
    // um botão de baixar e as outras formas de receber em linhas com explicação.
    // 29/12/2026 (pedido do Israel): tela mais limpa: formato num seletor pequeno ao lado do título da ação, um botão de baixar
    // e as outras formas de receber numa linha só, sem textos extras.
    const fmts = c.formatos.length > 1
      ? `<div class="pc-rel-fmtl"><span>Formato</span><div class="pc-rel-fmt" role="group" aria-label="Formato">${c.formatos.map((f) => `<button type="button" class="${f === fmt ? "on" : ""}" data-rel-fmt="${t}:${f}">${FMT_NOME[f]}</button>`).join("")}</div></div>` : "";
    const painel = pn === "email" ? `<div class="pc-rel-pn"><label>Enviar para<input type="email" id="pc-rel-para-${t}" value="${esc(R.para || meuEmail)}" placeholder="e-mail (até 5, separados por vírgula)" autocomplete="off"></label>
        <button type="button" class="btn" data-rel-ok="email:${t}" ${oc ? "disabled" : ""}>${oc === "email" ? "Enviando…" : "Enviar por e-mail"}</button></div>`
      : pn === "agendar" ? `<div class="pc-rel-pn"><div class="pc-rel-2"><label>Todo dia<select id="pc-rel-dia-${t}">${Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}" ${i + 1 === (R.dia || 5) ? "selected" : ""}>${i + 1}</option>`).join("")}</select></label>
        <label>Para<input type="email" id="pc-rel-ag-${t}" value="${esc(R.para || meuEmail)}" placeholder="e-mail" autocomplete="off"></label></div>
        ${t === "despesas" ? `<label>Período de cada envio<select id="pc-desp-agper">${DESP_AT.map(([k]) => `<option value="${k}" ${despEst().agPer === k ? "selected" : ""}>${{ mes_anterior: "Mês anterior", ult3: "Últimos 3 meses", ano: "Ano até o mês anterior" }[k]}</option>`).join("")}</select></label>` : ""}
        <button type="button" class="btn" data-rel-ok="agendar:${t}" ${oc ? "disabled" : ""}>${oc === "agendar" ? "Agendando…" : "Agendar envio mensal"}</button>
        <small class="pc-nota">O arquivo sai por e-mail às 7h30 do dia escolhido, ${t === "despesas" ? "sempre até o fim do mês anterior, com os grupos escolhidos acima" : "com a posição do dia" + (t === "mensal" ? " e a divisão escolhida acima" : "")}.</small></div>` : "";
    const msg = R.msg[t] ? `<p class="pc-rel-msg ${R.msg[t].erro ? "erro" : ""}">${esc(R.msg[t].txt)}</p>` : "";
    const cartao = `<section class="card pc-card pc-rel" data-rel-card="${t}">
        <div class="pc-rel-cab"><span class="pc-rel-ic">${c.ic}</span><div><h3>${esc(c.tit)}</h3><small>${esc(c.usa)}</small></div></div>
        <details class="pc-rel-tem"><summary>O que vem no arquivo</summary><ul>${c.cols.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></details>
        ${t === "mensal" ? `<div class="pc-rel-previa">${htmlRelPrevia(R)}</div>` : ""}
        ${t === "despesas" ? htmlDespFiltros() : ""}
        ${fmts}
        ${R.pronto && R.pronto[t] ? `<button type="button" class="btn pc-rel-enviar" data-rel-acao="enviar:${t}">💬 Enviar agora pelo WhatsApp</button>` : ""}
        <button type="button" class="btn pc-rel-baixar" data-rel-acao="baixar:${t}" ${oc ? "disabled" : ""}>${oc === "baixar" ? "Gerando o arquivo…" : `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14"/></svg>Baixar ${FMT_NOME[fmt]}`}</button>
        ${msg}
        <div class="pc-rel-mini">
          <button type="button" data-rel-acao="whats:${t}" ${oc ? "disabled" : ""}><span>💬</span>${oc === "whats" ? "…" : "WhatsApp"}</button>
          <button type="button" class="${pn === "email" ? "on" : ""}" data-rel-acao="email:${t}"><span>✉️</span>E-mail</button>
          <button type="button" class="${pn === "agendar" ? "on" : ""}" data-rel-acao="agendar:${t}"><span>🗓️</span>Todo mês</button>
        </div>
        ${painel}
      </section>`;
    const ags = R.agendas;
    const nAg = ags ? ags.length : 0;
    const agH = `<details class="card pc-card pc-rel-agbox" id="pc-rel-ags" ${R.verAgendas ? "open" : ""}><summary><span>🗓️ ${ags === null ? "Envios agendados" : nAg ? `${nAg} envio${nAg > 1 ? "s" : ""} agendado${nAg > 1 ? "s" : ""}` : "Nenhum envio agendado"}</span></summary>
      ${ags === null ? `<p class="muted">Carregando…</p>` : !ags.length ? `<p class="pc-nota">Use "Agendar" num relatório para receber todo mês por e-mail.</p>`
        : `<ul class="pc-rel-ags">${ags.map((a) => { const c2 = REL_CARTOES.find((x) => x.tipo === a.tipo) || { tit: a.tipo, ic: "📑" };
          return `<li><span class="pc-rel-ic">${c2.ic}</span><span class="pc-rel-ag-tx"><b>${esc(c2.tit)}${a.visaoNome ? " · " + esc(a.visaoNome) : ""}${a.periodoNome ? " · " + esc(a.periodoNome) : ""}</b>
            <small>${FMT_NOME[a.formato] || ""} · ${relDiaTxt(a)} · ${esc((a.para || []).join(", "))}${a.emps && a.emps.length ? " · " + a.emps.length + " empreend." : ""}</small>
            ${a.ultimo ? `<small>último envio ${dataBr(a.ultimo)}</small>` : ""}${a.erro ? `<small class="ruim">${esc(a.erro)}</small>` : ""}</span>
            <button type="button" class="vd-link" data-rel-del="${esc(a.id)}" aria-label="Excluir agendamento">Excluir</button></li>`; }).join("")}</ul>`}
      ${R.msg.agendas ? `<p class="pc-rel-msg ${R.msg.agendas.erro ? "erro" : ""}">${esc(R.msg.agendas.txt)}</p>` : ""}
    </details>`;
    // 14/12/2026: primeiro a lista dos relatórios com o que cada um traz (como o menu de tópicos); tocar abre a
    // configuração daquele relatório.
    if (!R.aberto) {
      const lista = `<div class="pc-rel-lista">${REL_CARTOES.map((x) => `<button type="button" class="pc-rel-item" data-rel-abrir="${x.tipo}">
          <span class="pc-rel-ic">${x.ic}</span><span class="pc-rel-item-tx"><b>${esc(x.tit)}</b><small>${esc(x.usa)}</small>
          <ul>${x.cols.map((cc) => `<li>${esc(cc)}</li>`).join("")}</ul>
          <em>${x.formatos.map((f) => FMT_NOME[f]).join(" ou ")} · baixar, WhatsApp, e-mail ou agendar</em></span><span class="pc-topico-seta">›</span></button>`).join("")}</div>`;
      // 29/12/2026 (pedido do Israel): a lista volta a ser como era (com o que cada relatório traz).
      return `<p class="pc-rel-intro">Escolha o relatório. Depois você escolhe o formato e como quer receber.</p>${lista}${agH}
      <p class="pc-nota">Valores brutos (valor de face, sem correção e sem descontos), pela posição do Integra. Clientes e documentos saem mascarados.</p>`;
    }
    return `${abas}${cartao}
      <p class="pc-nota">${t === "despesas" ? "Pagamentos pela data do pagamento, valor líquido + impostos retidos, com os dados do Sienge." : "Valores brutos (valor de face, sem correção e sem descontos), pela posição do Integra. Clientes e documentos saem mascarados."}</p>`;
  }
  function relRepintar() {
    const d = (est.dados[est.sel] || {}).d;
    if (!d || est.aba !== "rel" || !est.raiz) return;
    const box = est.raiz.querySelector("#pc-corpo");
    if (!box) { pintar(); return; }
    box.innerHTML = htmlRel(d); // troca só o conteúdo do tópico (mantém a rolagem)
    ligarRel(est.raiz);
  }
  function relMsg(tipo, txt, erro) { relEst().msg[tipo] = txt ? { txt, erro: !!erro } : null; }
  async function relPrevia() {
    const R = relEst(), chave = est.sel + "|" + R.visao + "|" + relEmps().join(",");
    if (R.previaChave === chave) return;
    R.previaChave = chave; R.previa = null; R.previaErro = "";
    try {
      const o = await api("?acao=rel-previa&parceria=" + encodeURIComponent(est.sel) + "&visao=" + encodeURIComponent(R.visao || "") + empsQs());
      if (R.previaChave !== chave) return;
      R.previa = o; if (!R.visao && o.mensal && o.mensal.visao) R.visao = o.mensal.visao.id;
    } catch (e) { R.previaErro = e.message; R.previaChave = ""; }
    relRepintar();
  }
  async function relAgendas() {
    const R = relEst();
    if (R.agendas !== null || R.lendoAg) return;
    R.lendoAg = true;
    try { R.agendas = (await api("?acao=rel-agendas&parceria=" + encodeURIComponent(est.sel))).agendas || []; }
    catch (e) { R.agendas = []; relMsg("agendas", e.message, true); }
    R.lendoAg = false;
    relRepintar();
  }
  async function relArquivo(tipo) {
    const p = relPedido(tipo);
    const extra = p.tipo === "despesas" ? "&de=" + encodeURIComponent(p.de) + "&ate=" + encodeURIComponent(p.ate) + (p.grupos.length ? "&grupos=" + p.grupos.map(encodeURIComponent).join(",") : "") : "";
    const o = await api("?acao=rel&parceria=" + encodeURIComponent(p.parceria) + "&tipo=" + p.tipo + "&formato=" + p.formato + "&visao=" + encodeURIComponent(p.visao || "") + empsQs() + extra);
    const bin = atob(o.b64), u8 = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) u8[k] = bin.charCodeAt(k);
    return { nome: o.nome, mime: o.mime, titulo: o.titulo, blob: new Blob([u8], { type: o.mime }) };
  }
  function relSalvar(a) {
    const url = URL.createObjectURL(a.blob);
    const l = document.createElement("a"); l.href = url; l.download = a.nome; document.body.appendChild(l); l.click();
    setTimeout(() => { l.remove(); URL.revokeObjectURL(url); }, 60000);
  }
  function relWhatsBaixado(a, nomeP, tipo) {
    relSalvar(a);
    window.open("https://wa.me/?text=" + encodeURIComponent(a.titulo + (nomeP && nomeP.nome ? " · " + nomeP.nome : "") + " (arquivo " + a.nome + " baixado no aparelho; anexe na conversa)"), "_blank", "noopener");
    relMsg(tipo, "Este celular não deixa compartilhar este tipo de arquivo direto. O arquivo foi baixado: no WhatsApp que abriu, toque no clipe 📎 › Documento e escolha " + a.nome + ".");
  }
  /* "ok" | "cancelou" | "toque" (perdeu o toque, tentar de novo com um toque novo) | "nao" (aparelho não aceita o arquivo) */
  async function relCompartilhar(a, nomeP) {
    const f = typeof File === "function" ? new File([a.blob], a.nome, { type: a.mime }) : null;
    if (!(f && navigator.share && navigator.canShare && navigator.canShare({ files: [f] }))) return "nao";
    try { await navigator.share({ files: [f], title: a.titulo, text: a.titulo + (nomeP && nomeP.nome ? " · " + nomeP.nome : "") }); return "ok"; }
    catch (e) {
      if (e && e.name === "AbortError") return "cancelou";
      if (e && e.name === "NotAllowedError" && !a._tentou) { a._tentou = true; return "toque"; }
      return "nao";
    }
  }
  async function relAcao(acao, tipo) {
    const R = relEst();
    if (acao === "enviar") {
      const a = (R.pronto || {})[tipo];
      if (!a) return;
      const nomeP = ((est.dados[est.sel] || {}).d || {}).parceria;
      const r = await relCompartilhar(a, nomeP); // chamado direto no toque, sem esperar nada antes
      R.pronto[tipo] = null;
      if (r === "ok") relMsg(tipo, "Escolha o WhatsApp na lista para mandar o arquivo.");
      else if (r === "cancelou") relMsg(tipo, "");
      else relWhatsBaixado(a, nomeP, tipo);
      relRepintar(); return;
    }
    if (acao === "email" || acao === "agendar") { R.painel[tipo] = R.painel[tipo] === acao ? "" : acao; relMsg(tipo, ""); relRepintar(); return; }
    R.ocupado[tipo] = acao; relMsg(tipo, acao === "baixar" ? "Gerando o arquivo…" : "Preparando o arquivo…"); relRepintar();
    try {
      const a = await relArquivo(tipo);
      const nomeP = ((est.dados[est.sel] || {}).d || {}).parceria;
      if (acao === "whats") {
        // O compartilhamento exige um toque "recente": como o arquivo leva alguns segundos para ficar pronto,
        // o Android pode recusar. Nesse caso o arquivo fica guardado e o botão "Enviar agora" compartilha na hora.
        const r = await relCompartilhar(a, nomeP);
        if (r === "ok") relMsg(tipo, "Escolha o WhatsApp na lista para mandar o arquivo.");
        else if (r === "cancelou") relMsg(tipo, "");
        else if (r === "toque") { (R.pronto || (R.pronto = {}))[tipo] = a; relMsg(tipo, "Arquivo pronto. Toque em “Enviar agora pelo WhatsApp”."); }
        else relWhatsBaixado(a, nomeP, tipo);
      } else { relSalvar(a); relMsg(tipo, "Arquivo baixado: " + a.nome); }
    } catch (e) { relMsg(tipo, e.message, true); }
    R.ocupado[tipo] = ""; relRepintar();
  }
  async function relConfirmar(acao, tipo) {
    const R = relEst(), raiz = est.raiz;
    const campo = raiz.querySelector(acao === "email" ? "#pc-rel-para-" + tipo : "#pc-rel-ag-" + tipo);
    const para = String((campo && campo.value) || "").split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
    if (!para.length || para.length > 5 || !para.every((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x))) { relMsg(tipo, "Informe de 1 a 5 e-mails válidos.", true); relRepintar(); return; }
    R.para = para.join(", ");
    const corpo = Object.assign(relPedido(tipo), { para });
    if (acao === "agendar") { const ds = raiz.querySelector("#pc-rel-dia-" + tipo); corpo.dia = Number(ds && ds.value) || 5; R.dia = corpo.dia; }
    if (acao === "agendar" && tipo === "despesas") { const ap = raiz.querySelector("#pc-desp-agper"); corpo.periodo = (ap && ap.value) || "mes_anterior"; despEst().agPer = corpo.periodo; }
    R.ocupado[tipo] = acao; relMsg(tipo, ""); relRepintar();
    try {
      if (acao === "email") { await api("?acao=rel-enviar", corpo); relMsg(tipo, "Enviado para " + para.join(", ") + "."); R.painel[tipo] = ""; }
      else { const o = await api("?acao=rel-agendar", corpo); R.agendas = (R.agendas || []).concat(o.agenda ? [o.agenda] : []); relMsg(tipo, "Agendado: todo dia " + corpo.dia + " para " + para.join(", ") + "."); R.painel[tipo] = ""; }
    } catch (e) { relMsg(tipo, e.message, true); }
    R.ocupado[tipo] = ""; relRepintar();
  }
  async function relExcluir(id, bt) {
    if (!confirm("Excluir este envio agendado?")) return;
    bt.disabled = true; bt.textContent = "…";
    try { await api("?acao=rel-agenda-excluir", { id, parceria: est.sel }); const R = relEst(); R.agendas = (R.agendas || []).filter((a) => a.id !== id); }
    catch (e) { relMsg("agendas", e.message, true); }
    relRepintar();
  }
  function ligarRel(raiz) {
    if (est.aba !== "rel" || !raiz.querySelector("[data-rel-card], [data-rel-abrir]")) return;
    const R = relEst();
    raiz.querySelectorAll("[data-rel-abrir]").forEach((b) => { b.onclick = () => { R.aberto = b.getAttribute("data-rel-abrir"); R.tsel = R.aberto; try { history.pushState({ pcTopico: "rel", pcRel: 1 }, ""); } catch (e) {} try { sessionStorage.setItem(REL_CHAVE, R.tsel); } catch (e) {} relRepintar(); try { window.scrollTo({ top: 0 }); } catch (e) {} }; });
    raiz.querySelectorAll("[data-rel-tipo]").forEach((b) => { b.onclick = () => { R.aberto = R.tsel = b.getAttribute("data-rel-tipo"); try { sessionStorage.setItem(REL_CHAVE, R.tsel); } catch (e) {} relRepintar(); }; });
    const ver = raiz.querySelector(".pc-rel-ver"); if (ver) ver.ontoggle = () => { R.verPrevia = ver.open; };
    const agb = raiz.querySelector(".pc-rel-agbox"); if (agb) agb.ontoggle = () => { R.verAgendas = agb.open; };
    raiz.querySelectorAll("[data-rel-fmt]").forEach((b) => { b.onclick = () => { const [t, f] = b.getAttribute("data-rel-fmt").split(":"); R.fmt[t] = f; relRepintar(); }; });
    raiz.querySelectorAll("[data-rel-acao]").forEach((b) => { b.onclick = () => { const [a, t] = b.getAttribute("data-rel-acao").split(":"); relAcao(a, t); }; });
    raiz.querySelectorAll("[data-rel-ok]").forEach((b) => { b.onclick = () => { const [a, t] = b.getAttribute("data-rel-ok").split(":"); relConfirmar(a, t); }; });
    raiz.querySelectorAll("[data-rel-del]").forEach((b) => { b.onclick = () => relExcluir(b.getAttribute("data-rel-del"), b); });
    const vs = raiz.querySelector("#pc-rel-visao");
    if (vs) vs.onchange = () => { R.visao = vs.value; relPrevia(); };
    if (R.aberto === "mensal") relPrevia();
    if (R.aberto === "despesas") {
      const D = despEst();
      despGrupos();
      raiz.querySelectorAll("[data-desp-at]").forEach((b) => { b.onclick = () => { D.at = b.getAttribute("data-desp-at"); Object.assign(D, despPeriodo(D.at)); R.pronto = {}; relRepintar(); }; });
      const lim = despLimite();
      const de = raiz.querySelector("#pc-desp-de"), ate = raiz.querySelector("#pc-desp-ate");
      const muda = () => {
        let a = (ate && ate.value) || lim, d = (de && de.value) || "";
        if (a > lim) a = lim;
        if (!d || d > a) d = a.slice(0, 8) + "01";
        D.de = d; D.ate = a; D.at = ""; R.pronto = {}; relRepintar();
      };
      if (de) de.onchange = muda; if (ate) ate.onchange = muda;
      raiz.querySelectorAll("[data-desp-g]").forEach((b) => { b.onclick = () => {
        const id = b.getAttribute("data-desp-g"), todos = (D.opc || []).map((g) => g.id);
        const atual = D.grupos ? D.grupos.slice() : todos.slice();
        const i = atual.indexOf(id); if (i >= 0) atual.splice(i, 1); else atual.push(id);
        D.grupos = !atual.length || atual.length >= todos.length ? null : atual;
        R.pronto = {}; relRepintar();
      }; });
    }
    relAgendas();
  }

  function htmlInicio(d) {
    const ts = topicos(d), grupos = [];
    ts.forEach((t) => { if (grupos.indexOf(t.grupo) < 0) grupos.push(t.grupo); });
    // 12/12/2026: grupos fechados (menos coisa na tela); tocar abre um e fecha o que estava aberto.
    // 13/12/2026: entrada mais bonita: cartão verde com os números da parceria e grupos com ícone, cor e prévia.
    const ab = grupos.indexOf(est.grupoAberto) >= 0 ? est.grupoAberto : "";
    const GR = { "Documentos": ["📁", "#0f766e"], "Comercial": ["🏷️", "#16a34a"], "Financeiro": ["💰", "#0891b2"], "Marketing e comercial": ["🎯", "#d97706"], "Obra": ["🏗️", "#7c3aed"], "Relatórios": ["📑", "#475569"], "Administração": ["🔐", "#64748b"] };
    const U = window.IntegraUI, e = d.estoque.total, r = d.recebiveis, i = d.inadimplencia;
    const hero = U ? U.hero({ cls: "pc-hero", rotulo: "Lotes vendidos", valor: pc(e.V, e.total), sub: int(e.V) + " de " + int(e.total) + " · " + int(e.D) + " disponíveis",
      lado: { v: curto(r.aVencer), r: "carteira bruta a receber" },
      kpis: [{ v: sinal((d.vendas.ano.vendas || 0) - (d.vendas.ano.distratos || 0)), r: "saldo no ano" }, { v: curto(i.valor), r: "vencido", cls: i.valor ? "neg" : "" }, { v: pctTxt(i.pctLotes), r: "em atraso" }] }) : "";
    return hero + grupos.map((g) => { const itens = ts.filter((t) => t.grupo === g), on = g === ab, gr = GR[g] || ["•", "#105436"];
      // 14/12/2026: grupo com um tópico só abre o tópico direto (sem a lista de um item).
      if (itens.length === 1) { const t = itens[0];
        return `<div class="pc-gr pc-gr2" style="--cor:${gr[1]}"><button type="button" class="pc-gr-cab" data-pc-aba="${t.id}">
        <span class="pc-gr-ic">${gr[0]}</span><span class="pc-gr-tx"><span>${esc(g)}</span>${t.tit && t.tit !== g ? `<small>${esc(t.tit)}</small>` : ""}</span><i>›</i></button></div>`; }
      // 28/12/2026 (pedido do Israel): grupo com vários tópicos também abre direto no primeiro; os demais ficam nas abas do topo.
      // Prévia com nomes curtos (menu) numa linha só: o que não couber na tela some inteiro, sem "…".
      return `<div class="pc-gr pc-gr2" style="--cor:${gr[1]}"><button type="button" class="pc-gr-cab" data-pc-aba="${itens[0].id}">
        <span class="pc-gr-ic">${gr[0]}</span><span class="pc-gr-tx"><span>${esc(g)}</span><small class="pc-gr-it">${itens.filter((t) => t.menu).map((t) => `<em>${esc(t.menu)}</em>`).join("")}</small></span><i>›</i></button></div>`; }).join("")
      + "";
  }
  function htmlTopico(d) {
    const ts = topicos(d), t = ts.find((x) => x.id === est.aba);
    if (!t) { est.aba = "inicio"; return htmlInicio(d); }
    const doGrupo = ts.filter((x) => x.grupo === t.grupo);
    // 28/12/2026 (pedido do Israel): menos altura no topo. O voltar foi para a linha do filtro e as abas usam o nome curto.
    return `${doGrupo.length > 1 ? `<nav class="pc-abas">${doGrupo.map((x) => `<button type="button" class="pc-aba${x.id === t.id ? " on" : ""}" title="${esc(x.tit)}" data-pc-aba="${x.id}" data-pc-troca="1">${esc(x.aba || x.menu || x.tit)}</button>`).join("")}</nav>` : ""}<div id="pc-corpo">${t.html()}</div>`;
  }
  function irTopico(id, troca) {
    const antes = est.aba;
    est.aba = id;
    if (est.rel) est.rel.aberto = ""; // Relatórios abre sempre na lista
    try {
      if (id !== "inicio" && antes === "inicio") history.pushState({ pcTopico: id }, "");
      else if (id !== "inicio" && troca) history.replaceState({ pcTopico: id }, "");
    } catch (e) {}
    pintar();
    if (est.raiz && est.raiz.scrollIntoView) est.raiz.scrollIntoView({ block: "start" });
    window.scrollTo(0, 0);
  }
  window.addEventListener("popstate", () => {
    if (est.raiz && document.body.contains(est.raiz) && est.aba === "rel" && est.rel && est.rel.aberto) { est.rel.aberto = ""; pintar(); return; }
    if (est.raiz && document.body.contains(est.raiz) && est.aba !== "inicio") { est.aba = "inicio"; pintar(); }
  });

  const COR_PERFIL = { avista: "#105436", curto: "#22a06b", longo: "#93c5fd" };
  function htmlPerfilBarra(p) {
    return `<span class="pc-pbar">${p.faixas.map((f) => (f.vendas ? `<i style="width:${f.pct}%;background:${COR_PERFIL[f.id]}"></i>` : "")).join("")}</span>
      <div class="pc-pleg">${p.faixas.map((f) => `<span><i style="background:${COR_PERFIL[f.id]}"></i>${esc(f.nome)} <b>${pctTxt(f.pct)}</b></span>`).join("")}</div>`;
  }
  /* 15/12/2026: um cartão só, com o período escolhido (ano ou mês), resumo no topo e uma linha por faixa. */
  function htmlPerfis(v, ano) {
    const pers = [["ano", "Em " + ano, v.perfil], ["mes", "Este mês", v.perfilMes]].filter((x) => x[2] && x[2].vendas);
    if (!pers.length) return `<section class="card pc-card"><p class="pc-nota">Ainda não há vendas para mostrar o perfil.</p></section>`;
    if (!pers.some((x) => x[0] === est.perfilPer)) est.perfilPer = pers[0][0];
    const seg = pers.length > 1 ? `<div class="pc-pf2-seg">${pers.map(([k, n]) => `<button type="button" class="${k === est.perfilPer ? "on" : ""}" data-pc-pfper="${k}">${n}</button>`).join("")}</div>` : "";
    return `<section class="card pc-card">${seg}<div id="pc-pf2-box">${htmlPerfil((pers.find((x) => x[0] === est.perfilPer) || pers[0])[2])}</div>
      <details class="pc-pf2-como"><summary>ℹ Como é calculado</summary><p>Prazo = maior número de parcelas entre as condições de pagamento do contrato. Curto prazo: até 36 meses; longo prazo: mais de 36. VGV pelo valor do contrato.</p></details></section>`;
  }
  function ligarPerfis(raiz) {
    raiz.querySelectorAll("[data-pc-pfper]").forEach((b) => { b.onclick = () => {
      est.perfilPer = b.getAttribute("data-pc-pfper");
      const d = (est.dados[est.sel] || {}).d, v = d && d.vendas, box = raiz.querySelector("#pc-pf2-box");
      const p = v && (est.perfilPer === "mes" ? v.perfilMes : v.perfil);
      if (!p || !box) { pintar(); return; }
      raiz.querySelectorAll("[data-pc-pfper]").forEach((x) => x.classList.toggle("on", x === b));
      box.innerHTML = htmlPerfil(p);
    }; });
  }
  function htmlPerfil(p) {
    const linha = (f) => {
      if (!f.vendas) return `<div class="pc-pf2-l zero"><i style="background:${COR_PERFIL[f.id]}"></i><span><b>${esc(f.nome)}</b> · nenhuma venda no período</span></div>`;
      const det = ["VGV " + curto(f.vgv), "ticket " + curto(f.ticket)];
      if (f.id !== "avista") { if (f.prazoMedio) det.push("prazo " + int(f.prazoMedio) + " meses"); det.push(pc(f.comJuros, f.vendas) + " com juros"); }
      return `<div class="pc-pf2-l"><i style="background:${COR_PERFIL[f.id]}"></i>
        <div class="pc-pf2-nome"><b>${esc(f.nome)}</b>${f.sub ? `<small>${esc(f.sub)}</small>` : ""}</div>
        <div class="pc-pf2-n"><b>${int(f.vendas)} ${f.vendas === 1 ? "lote" : "lotes"}</b><small>${pctTxt(f.pct)}</small></div>
        <p>${det.join(" · ")}</p></div>`;
    };
    return `<div class="pc-pf2-res">
        <div><small>Lotes vendidos</small><b>${int(p.vendas)}</b></div>
        <div><small>VGV</small><b>${curto(p.vgv != null ? p.vgv : p.faixas.reduce((a, f) => a + (f.vgv || 0), 0))}</b></div>
        <div><small>Ticket médio</small><b>${curto(p.ticket)}</b></div></div>
      ${p.prazoMedio ? `<p class="pc-pf2-prazo">Prazo médio dos parcelados: <b>${int(p.prazoMedio)} meses</b></p>` : ""}
      ${htmlPerfilBarra(p)}
      <div class="pc-pf2-lista">${p.faixas.map(linha).join("")}</div>`;
  }

  function htmlReceb12(r) {
    const tot = r.aVencer || 0;
    return `<section class="card pc-card">
      <h3>Próximos 12 meses</h3>${SELO_BRUTO}
      <div class="pc-kpis">
        <div><small>Bruto a receber em 12 meses</small><b>${curto(r.total12)}</b><span>${pc(r.total12, tot)} da carteira bruta</span></div>
        <div><small>Média bruta por mês</small><b>${curto(r.mediaMes12)}</b><span>${int(r.contratos)} contratos pagando</span></div>
      </div>
      <div class="pc-graf"><canvas id="pc-g-12"></canvas></div>
      ${notaFluxo(r)}
    </section>`;
  }
  /* 13/12/2026: o fluxo vem das parcelas lançadas no Sienge (conferência do estoque); nada é estimado. Empreendimento
     ainda sem a conferência aparece com o aviso, e o fluxo dele mostra só as próximas parcelas guardadas. */
  function notaFluxo(r) {
    const em = r.fluxoEm ? " Posição de " + r.fluxoEm.split("-").reverse().join("/") + "." : "";
    const falta = r.faltam && r.faltam.length
      ? `<p class="pc-aviso">${r.semFluxo > 1 ? curto(r.semFluxo) + " da carteira ainda" : "Parte da carteira ainda"} sem as datas das parcelas carregadas${r.faltam.length ? " (" + esc(r.faltam.map(nomeCurtoObra).join(", ")) + ")" : ""}: fica fora das barras até a próxima atualização (7h). Nada é estimado.</p>` : "";
    return `${falta}<p class="pc-nota">Parcelas lançadas no Sienge, pelo valor de face, sem correção, juros ou descontos. Não conta quitados nem distratados.${em}</p>`;
  }
  function htmlRecebAnos(r) {
    const tot = r.aVencer || 0;
    const maxA = Math.max(1, ...(r.anos || []).map((a) => a.valor));
    return `<section class="card pc-card">
      <h3>Ao longo dos anos</h3>${SELO_BRUTO}
      <div class="pc-kpis">
        <div><small>Carteira bruta a receber</small><b>${curto(r.aVencer)}</b><span>última parcela ${ultimaTxt(r)}</span></div>
        <div class="ruim"><small>Vencido em aberto</small><b>${curto(r.vencido)}</b><span>fora do fluxo</span></div>
      </div>
      <div class="pc-anos">${(r.anos || []).map((a) => `<div class="pc-ano"><span>${esc(a.ano)}</span><span class="pc-fbar"><i style="width:${(a.valor / maxA * 100).toFixed(1)}%"></i></span><b>${curto(a.valor)}</b><small>${pc(a.valor, tot)}</small></div>`).join("")}</div>
      ${notaFluxo(r)}
    </section>`;
  }

  function htmlCarteira(i) {
    const st = i.situacao || { emDia: 0, inadimplentes: 0, quitados: 0 };
    const tot = st.emDia + st.inadimplentes + st.quitados;
    const ativos = st.emDia + st.inadimplentes;
    const seg = (n, cls) => (n ? `<i class="${cls}" style="width:${(n / tot * 100).toFixed(2)}%"></i>` : "");
    const G = window.IntegraCelularGraf;
    const pEmDia = ativos ? st.emDia / ativos * 100 : 0;
    const vel = G && ativos ? `<div class="pc-vel">${G.velocimetro(pEmDia, { texto: pEmDia.toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%", rotulo: "dos contratos ativos pagando em dia", cor: "#1b8253", extremos: ["0%", "100%"], grande: true })}</div>` : "";
    const cartao = (cls, ic, n, nome, sub) => `<div class="pc-st ${cls}"><span class="pc-st-ic">${ic}</span><b>${int(n)}</b><span class="pc-st-nome">${nome}</span><small>${sub}</small></div>`;
    return `<section class="card pc-card">
      <h3>Situação dos contratos</h3>
      ${vel}
      <div class="pc-sts">
        ${cartao("ok", "✓", st.emDia, "Em dia", pc(st.emDia, tot) + " do total")}
        ${cartao("atr", "!", st.inadimplentes, "Inadimplentes", pc(st.inadimplentes, tot) + " do total")}
        ${cartao("qt", "★", st.quitados, "Quitados", pc(st.quitados, tot) + " do total")}
      </div>
      <span class="pc-pbar">${seg(st.emDia, "ok")}${seg(st.inadimplentes, "atr")}${seg(st.quitados, "qt")}</span>
      <div class="pc-pleg"><span><i style="background:#16a34a"></i>Em dia</span><span><i style="background:#dc2626"></i>Inadimplentes</span><span><i style="background:#475569"></i>Quitados</span></div>
      <div class="pc-rod">
        <div><small>Contratos no total</small><b>${int(tot)}</b></div>
        <div><small>Carteira bruta a receber</small><b>${curto(i.carteira)}</b></div>
        <div><small>Vencido médio por contrato em atraso</small><b>${brl(i.ticketAtraso)}</b></div>
      </div>
    </section>`;
  }

  /* 12/12/2026: obra para o parceiro: avanço físico (real × planejado), dias para a entrega e (29/12/2026) custo da obra. */
  const mesAno = (d) => (d ? MESES[Number(d.slice(5, 7)) - 1] + "/" + d.slice(0, 4) : "—");
  /* 13/12/2026: uma aba por obra (quando tem mais de uma); só a data de entrega ao cliente (sem os outros marcos);
     etapas da obra pelo contratado de cada etapa no Sienge (só %); empreendimento sem obra em andamento = concluída. */
  const nomeCurtoObra = (n) => String(n || "").replace(/^[A-ZÇÃÁÉÍÓÚÂÊÔÕ ]+ - /, "");
  function htmlCustoObra(o) {
    const c = o.custo;
    const brl = (v) => "R$ " + Math.round(Number(v) || 0).toLocaleString("pt-BR");
    if (!c || !c.orcado) return "";
    const previsto = (c.realizado || 0) + (c.aRealizar || 0);
    const dif = previsto - c.orcado, pr = Math.min(100, Math.round((c.realizado || 0) / c.orcado * 100));
    const n = Number(o.lotes) || 0;
    return `<div class="pc-ob-custo"><div class="pc-ob-custo-cab"><b>Custo da obra</b><span>${brl(c.orcado)}</span></div>
      <div class="pc-ob-custo-bar"><i style="width:${pr}%"></i></div>
      <div class="pc-ob-custo-l"><span>Realizado<b>${brl(c.realizado)}</b></span><span class="dir">A realizar<b>${brl(c.aRealizar)}</b></span></div>
      <div class="pc-ob-custo-g">${n ? `<div><small>Por lote</small><b>${brl(c.orcado / n)}</b><em>${int(n)} lotes</em></div>` : ""}
        <div class="${dif > c.orcado * 0.01 ? "ruim" : "bom"}"><small>Previsão final</small><b>${brl(previsto)}</b><em>${dif > c.orcado * 0.01 ? brl(dif) + " acima do orçado" : dif < -c.orcado * 0.01 ? brl(-dif) + " abaixo do orçado" : "dentro do orçado"}</em></div></div></div>`;
  }
  function htmlObraUma(o) {
    const G = window.IntegraCelularGraf;
    if (o.concluida) {
      const vel = G ? `<div class="pc-vel">${G.velocimetro(100, { texto: "100%", rotulo: "obra executada", cor: "#1b8253", extremos: ["0%", "100%"], grande: true })}</div>` : "";
      return `<section class="card pc-card"><h3>${esc(o.nome)}</h3>${vel}<span class="pc-ob-st ok">Obra concluída</span><p class="pc-ob-fim">✓ Todas as etapas concluídas.</p></section>`;
    }
    const tem = o.fisReal != null;
    // 29/12/2026 (pedido do Israel): real × planejado × desvio numa linha clara, prazo de entrega e custo da obra com valor por lote.
    const pctT = (v) => String(Math.round(Number(v) * 10) / 10).replace(".", ",") + "%";
    const desv = tem && o.fisPlan != null ? Math.round((o.fisReal - o.fisPlan) * 10) / 10 : null;
    const st = !tem ? "" : `<div class="pc-ob-3"><div><small>Realizado</small><b>${pctT(o.fisReal)}</b></div><div><small>Planejado</small><b>${o.fisPlan != null ? pctT(o.fisPlan) : "—"}</b></div>
      <div class="${desv == null ? "" : desv < -2 ? "ruim" : desv < 0 ? "aten" : "bom"}"><small>Desvio</small><b>${desv == null ? "—" : (desv > 0 ? "+" : desv < 0 ? "−" : "") + String(Math.abs(desv)).replace(".", ",") + " p.p."}</b><em>${desv == null ? "" : desv < -2 ? "abaixo do planejado" : desv < 0 ? "levemente abaixo" : "no ritmo"}</em></div></div>`;
    const vel = tem && G ? `<div class="pc-vel">${G.velocimetro(Math.min(100, o.fisReal), { texto: String(o.fisReal).replace(".", ",") + "%", rotulo: "obra executada", cor: "#1b8253", extremos: ["0%", "100%"], grande: true })}</div>` : "";
    const dias = o.diasEntrega;
    const et = o.etapas || [];
    const feitas = et.filter((e) => e.sit === "ok").length;
    const etapas = et.length ? `<div class="pc-et-tit"><b>Etapas da obra</b><span>${int(feitas)} de ${int(et.length)} concluídas</span></div>
      <ul class="pc-ets">${et.map((e) => `<li class="${e.sit}"><i${e.sit === "and" ? ` style="--p:${Math.max(4, Math.min(100, Number(e.pct) || 0))}%"` : ""}>${e.sit === "ok" ? "✓" : ""}</i><span class="pc-et-n">${esc(e.nome)}</span>
        <em>${e.sit === "ok" ? "Concluída" : e.sit === "and" ? String(e.pct).replace(".", ",") + "%" : "A iniciar"}</em>
        ${e.sit === "and" ? `<span class="pc-et-bar"><b style="width:${e.pct}%"></b></span>` : ""}</li>`).join("")}</ul>`
      : `<p class="pc-nota">Detalhe por etapa ainda não disponível para esta obra.</p>`;
    return `<section class="card pc-card">
        <h3>${esc(o.nome)}${o.ref ? ` <small>medição de ${esc(mesRot(o.ref))}</small>` : ""}</h3>
        ${vel}${st}
        ${htmlCustoObra(o)}
        ${o.entrega ? `<div class="pc-ob-ent ${dias != null && dias < 0 ? "atr" : ""}"><b>${dias == null ? "—" : int(Math.abs(dias))}</b><span>${dias != null && dias < 0 ? "dias após a data de entrega" : "dias para a entrega ao cliente"}</span><small>${dataBr(o.entrega)}</small></div>` : ""}
        ${etapas}
      </section>`;
  }
  // Linha curta do tópico de obras: só contagens, % da obra em andamento e a entrega mais próxima.
  function resumoObrasTopico(obras) {
    const os = (obras || []).filter((o) => o.fisReal != null || o.concluida);
    const conc = os.filter((o) => o.concluida || Number(o.fisReal) >= 100).length;
    const and = os.filter((o) => !(o.concluida || Number(o.fisReal) >= 100));
    const ps = [];
    if (and.length === 1) ps.push(`<b>${String(and[0].fisReal).replace(".", ",")}%</b> concluída`);
    else if (and.length > 1) ps.push(`<b>${and.length}</b> em andamento`);
    if (conc) ps.push(`<b>${conc}</b> ${conc === 1 ? "concluída" : "concluídas"}`);
    const ent = and.map((o) => o.entrega).filter(Boolean).sort()[0];
    if (ent) ps.push(`entrega ${mesAno(ent)}`);
    return ps.join(" · ");
  }

  function htmlObras(obras) {
    const l = obras || [];
    if (!l.some((o) => String(o.id) === String(est.obraSel))) est.obraSel = l[0] ? String(l[0].id) : "";
    const abas = l.length > 1 ? `<div class="pc-ob-abas">${l.map((o) => `<button type="button" class="pc-ob-aba${String(o.id) === est.obraSel ? " on" : ""}" data-pc-obra="${esc(o.id)}">${esc(nomeCurtoObra(o.nome))}<small>${o.concluida ? "concluída" : o.fisReal != null ? String(o.fisReal).replace(".", ",") + "%" : ""}</small></button>`).join("")}</div>` : "";
    const sel = l.find((o) => String(o.id) === est.obraSel);
    return abas + `<div id="pc-ob-box">${sel ? htmlObraUma(sel) : ""}</div>`
      + `<p class="pc-nota">Avanço físico do último relatório de obra (RAO). Etapas pelo andamento dos contratos de cada etapa no Sienge. Empreendimento sem obra em andamento aparece como concluído.</p>`;
  }
  function ligarObras(raiz) {
    raiz.querySelectorAll("[data-pc-obra]").forEach((b) => { b.onclick = () => {
      est.obraSel = b.getAttribute("data-pc-obra");
      const d = (est.dados[est.sel] || {}).d, box = raiz.querySelector("#pc-ob-box");
      const o = d && (d.obras || []).find((x) => String(x.id) === est.obraSel);
      if (!o || !box) { pintar(); return; }
      raiz.querySelectorAll("[data-pc-obra]").forEach((x) => x.classList.toggle("on", x === b));
      box.innerHTML = htmlObraUma(o);
    }; });
  }

  /* 14/12/2026 (Z121): biblioteca de documentos (as 7 pastas do Portal do parceiro), publicada pelo Integra. */
  const ICO_PASTA = { "01": "📜", "02": "📐", "03": "🎨", "04": "📈", "05": "🧾", "06": "🏗️", "07": "🗓️" };
  const tamTxt = (b) => (b >= 1048576 ? (b / 1048576).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " MB" : b ? Math.max(1, Math.round(b / 1024)) + " KB" : "");
  const compTxt = (c) => (/^\d{4}-\d{2}/.test(c || "") ? MESES[Number(c.slice(5, 7)) - 1] + "/" + c.slice(0, 4) : esc(c || ""));
  /* 14/12/2026 (Z122): DFC do projeto, mês a mês, publicado pela Prestação de contas do Integra. */
  async function carregarDfc() {
    est.dfc = est.dfc || {};
    const id = est.sel; if (!id) return;
    est.dfc[id] = { carregando: true };
    try { est.dfc[id] = await api("?acao=dfc&parceria=" + encodeURIComponent(id)); }
    catch (e) { est.dfc[id] = { erro: e.message }; }
    if (est.aba === "dfc" || est.aba === "inicio") pintar();
  }
  function htmlDfc() {
    const f = (est.dfc || {})[est.sel];
    if (!f || f.carregando) return `<div class="carregando"><div class="giro"></div>Abrindo o DFC…</div>`;
    if (f.erro) return `<div class="aviso"><b>Não foi possível abrir o DFC</b>${esc(f.erro)}<br><br><button type="button" class="btn" id="pc-dfc-novo">Tentar de novo</button></div>`;
    const M = f.meses || [];
    if (!M.length) return `<p class="pc-dc-vazio">O DFC aparece aqui quando a prestação de contas do mês for publicada pela Moura Leite.</p>`;
    const sel = est.dfcMes === "acum" ? null : (M.find((m) => m.mes === est.dfcMes) || M[M.length - 1]);
    const v = sel || Object.assign({ mes: "", repasse: f.recebido, repasses: [] }, f.acumulado);
    const iSel = sel ? M.indexOf(sel) : -1;
    const maxR = Math.max(1, ...M.map((m) => m.repasse));
    const U = window.IntegraUI;
    const hero = f.socioLigado && U ? U.hero({ cls: "pc-hero", rotulo: "Você já recebeu de repasse", valor: brl(f.recebido),
        sub: (f.ultimoRepasse ? "último " + brl(f.ultimoRepasse.valor) + " (" + compTxt(f.ultimoRepasse.mes) + ")" : "nenhum repasse ainda"),
        kpis: [{ v: String(M.length), r: M.length === 1 ? "mês publicado" : "meses publicados" }, { v: curto(f.acumulado.resultado), r: "resultado acumulado" }, { v: curto(f.acumulado.entrada), r: "entradas acumuladas" }] })
      : `<p class="pc-nota">Seu e-mail ainda não está ligado a um sócio da parceria: o DFC mostra o projeto, sem o repasse individual.</p>`;
    const barras = f.socioLigado ? `<section class="card pc-card"><h3>Repasse por mês</h3><div class="pc-dfc-barras">${M.map((m) =>
        `<button type="button" class="pc-dfc-b${sel && m.mes === sel.mes ? " on" : ""}" data-dfc-mes="${esc(m.mes)}"><i style="height:${Math.max(2, Math.round(m.repasse / maxR * 100))}%"></i><small>${esc(compTxt(m.mes).replace(/\/\d\d(\d\d)$/, "/$1"))}</small></button>`).join("")}</div>
        <p class="pc-nota">Acumulado: ${brl(f.recebido)}. Toque no mês para ver o DFC dele.</p></section>` : "";
    const linhas = (lista, cls) => lista.map((g) => `<tr class="${cls}"><td>${esc(g.grupo)}</td><td class="n">${brl(g.valor)}</td></tr>`).join("");
    const tab = `<section class="card pc-card"><div class="pc-dfc-nav"><button type="button" class="btn" id="pc-dfc-ant" ${iSel === 0 ? "disabled" : ""}>‹</button>
        <b>${sel ? esc(compTxt(sel.mes)) : "Acumulado"}</b><button type="button" class="btn" id="pc-dfc-prox" ${!sel ? "disabled" : ""}>›</button>
        <button type="button" class="btn pc-dfc-ac${sel ? "" : " on"}" id="pc-dfc-acum">Acumulado</button></div>
      <table class="pc-dfc-t"><tbody>
        <tr class="cab"><td>Entradas</td><td class="n">${brl(v.entrada)}</td></tr>${linhas(v.entradas || [], "sub")}
        <tr class="cab"><td>Saídas</td><td class="n">${brl(-Math.abs(v.saida))}</td></tr>${linhas(v.saidas || [], "sub")}
        <tr class="tot"><td>Resultado</td><td class="n ${v.resultado < 0 ? "ruim" : "bom"}">${brl(v.resultado)}</td></tr>
        ${sel && sel.saldoFinal != null ? `<tr class="sub"><td>Saldo da conta no fim do mês</td><td class="n">${brl(sel.saldoFinal)}</td></tr>` : ""}
        ${f.socioLigado ? `<tr class="tot"><td>${sel ? "Seu repasse" : "Seus repasses"}</td><td class="n">${brl(sel ? sel.repasse : f.recebido)}</td></tr>` : ""}
      </tbody></table>
      ${sel && sel.repasses.length > 1 ? `<p class="pc-nota">${sel.repasses.map((r) => esc(r.nome) + " " + brl(r.valor)).join(" · ")}</p>` : ""}
      <p class="pc-nota">Caixa e banco do Sienge, pela visão DFC da prestação de contas${sel ? " publicada em " + dataBr(sel.publicadoEm) + (sel.versao > 1 ? " (versão " + sel.versao + ")" : "") : ""}. Mês fechado, como foi prestado.</p></section>`;
    return hero + barras + tab;
  }
  function ligarDfc(raiz) {
    if (est.sel && (est.dados[est.sel] || {}).d && !((est.dfc || {})[est.sel])) carregarDfc();
    const f = (est.dfc || {})[est.sel] || {}; const M = f.meses || [];
    const ir = (mes) => { est.dfcMes = mes; pintar(); };
    raiz.querySelectorAll("[data-dfc-mes]").forEach((b) => { b.onclick = () => ir(b.getAttribute("data-dfc-mes")); });
    const cur = () => { const i = M.findIndex((m) => m.mes === est.dfcMes); return i < 0 ? M.length - 1 : i; };
    const a = raiz.querySelector("#pc-dfc-ant"); if (a) a.onclick = () => { if (est.dfcMes === "acum") return ir(M[M.length - 1].mes); const i = cur(); if (i > 0) ir(M[i - 1].mes); };
    const p = raiz.querySelector("#pc-dfc-prox"); if (p) p.onclick = () => { const i = cur(); if (i < M.length - 1) ir(M[i + 1].mes); };
    const c = raiz.querySelector("#pc-dfc-acum"); if (c) c.onclick = () => ir("acum");
    const n = raiz.querySelector("#pc-dfc-novo"); if (n) n.onclick = carregarDfc;
  }
  async function carregarDocs() {
    est.docs = est.docs || {};
    const id = est.sel; if (!id) return;
    est.docs[id] = { carregando: true };
    try { est.docs[id] = { pastas: (await api("?acao=documentos&parceria=" + encodeURIComponent(id))).pastas || [] }; }
    catch (e) { est.docs[id] = { erro: e.message }; }
    if (est.aba === "docs" || est.aba === "inicio") pintar();
  }
  function htmlDocs() {
    const b = (est.docs || {})[est.sel];
    if (!b || b.carregando) return `<div class="carregando"><div class="giro"></div>Abrindo a biblioteca…</div>`;
    if (b.erro) return `<div class="aviso"><b>Não foi possível abrir a biblioteca</b>${esc(b.erro)}<br><br><button type="button" class="btn" id="pc-docs-novo">Tentar de novo</button></div>`;
    const ps = b.pastas || [], tot = ps.reduce((t, p) => t + p.docs.length, 0);
    const aberta = ps.find((p) => p.id === est.docPasta);
    if (aberta) {
      const pub = (nome) => aberta.docs.filter((d) => d.documento === nome);
      // 28/12/2026 (pedido do Israel): pasta mais organizada: publicados primeiro, em cartões com ícone do arquivo;
      // os que ainda faltam ficam juntos e discretos no fim.
      const extDe = (d) => (String(d.nome_arquivo || d.arquivo || "").match(/\.([a-z0-9]{2,4})$/i) || [, "pdf"])[1].toUpperCase();
      const linhaDoc = (d) => `<li class="pc-dc2"><span class="pc-dc2-ic">${esc(extDe(d))}</span>
        <span class="pc-dc2-tx"><b>${esc(d.documento)}</b><small>${[d.competencia ? compTxt(d.competencia) : "", d.data ? dataBr(d.data) : "", d.versao > 1 ? "versão " + d.versao : "", tamTxt(d.tamanho)].filter(Boolean).join(" · ")}</small>${d.individual ? `<i class="pc-dc2-ind">Só para ${esc(d.socio || "você")}</i>` : ""}${d.obs ? `<em>${esc(d.obs)}</em>` : ""}</span>
        <button type="button" class="pc-dc2-bx" data-pc-doc="${esc(d.id)}" aria-label="Baixar ${esc(d.documento)}">⬇</button></li>`;
      const publicados = aberta.esperados.flatMap((x) => pub(x.nome)).concat(aberta.docs.filter((d) => !aberta.esperados.some((x) => x.nome === d.documento)));
      const faltam = aberta.esperados.filter((x) => !pub(x.nome).length);
      const total = aberta.esperados.length, feitos = total - faltam.length;
      return `<button type="button" class="vd-link pc-dc-volta" id="pc-dc-volta">‹ Todas as pastas</button>
        <section class="card pc-card"><div class="pc-dc2-cab"><span class="pc-dc-ic">${ICO_PASTA[aberta.id] || "📁"}</span><span><h3>${esc(aberta.nome)}</h3><small>${esc(aberta.quando)}</small></span></div>
        ${total ? `<div class="pc-dc2-prog"><span style="width:${Math.round(feitos / total * 100)}%"></span></div><p class="pc-dc2-cont">${feitos} de ${total} publicados</p>` : ""}
        ${publicados.length ? `<ul class="pc-dc2-lista">${publicados.map(linhaDoc).join("")}</ul>` : `<p class="pc-dc-vazio">Nada publicado nesta pasta ainda.</p>`}
        ${faltam.length ? `<p class="pc-dc2-sub">Aguardando publicação</p><ul class="pc-dc2-lista pc-dc2-espera">${faltam.map((x) => `<li class="pc-dc2"><span class="pc-dc2-ic">···</span><span class="pc-dc2-tx"><b>${esc(x.nome)}</b><small>Publica: ${esc(aberta.area)}</small></span></li>`).join("")}</ul>` : ""}
        <p class="pc-nota">Publica: ${esc(aberta.area)}</p>
        ${est.msgDoc ? `<p class="pc-nota">${esc(est.msgDoc)}</p>` : ""}</section>`;
    }
    return `${tot ? "" : `<p class="pc-dc-vazio">Os documentos aparecem aqui assim que a Moura Leite publicar. A estrutura já está pronta.</p>`}
      <div class="pc-dc-pastas">${ps.map((p) => { const esp = p.esperados.length, feitos = p.esperados.filter((x) => x.publicados).length;
        return `<button type="button" class="pc-dc-pasta" data-pc-pasta="${esc(p.id)}"><span class="pc-dc-ic">${ICO_PASTA[p.id] || "📁"}</span>
          <span class="pc-dc-tx"><b>${esc(p.nome)}</b><small>${esc(p.quando)}</small></span><span class="pc-dc-n${p.docs.length ? " on" : ""}">${feitos} de ${esp}</span></button>`; }).join("")}</div>
      <p class="pc-nota">Documentos publicados pela Moura Leite no Portal do parceiro. Documentos individuais (ex.: memória de cálculo do repasse) só aparecem para o sócio a que pertencem.</p>`;
  }
  function ligarDocs(raiz) {
    if (est.sel && (est.dados[est.sel] || {}).d && !((est.docs || {})[est.sel])) carregarDocs();
    raiz.querySelectorAll("[data-pc-pasta]").forEach((b) => { b.onclick = () => { est.docPasta = b.getAttribute("data-pc-pasta"); est.msgDoc = ""; pintar(); window.scrollTo(0, 0); }; });
    const v = raiz.querySelector("#pc-dc-volta"); if (v) v.onclick = () => { est.docPasta = ""; pintar(); };
    const n = raiz.querySelector("#pc-docs-novo"); if (n) n.onclick = carregarDocs;
    raiz.querySelectorAll("[data-pc-doc]").forEach((b) => { b.onclick = async () => {
      b.disabled = true; const t = b.textContent; b.textContent = "…";
      try { const j = await api("?acao=documento-baixar&parceria=" + encodeURIComponent(est.sel) + "&id=" + encodeURIComponent(b.getAttribute("data-pc-doc"))); window.open(j.url, "_blank", "noopener"); }
      catch (e) { est.msgDoc = e.message; pintar(); return; }
      b.disabled = false; b.textContent = t;
    }; });
  }

  function htmlAcessos() {
    if (!(est.eu && est.eu.admin) || !est.sel) return "";
    const lista = est.acessos;
    return `<section class="card pc-card" id="pc-acessos">
      <h3>Acessos dos parceiros <small>só administrador</small></h3>
      ${lista === null ? `<p class="muted">Carregando…</p>` : lista.length ? `<ul class="pc-acs">${lista.map((a) => `<li class="${a.ativo ? "" : "off"}"><span>${esc(a.email)}<small>${a.ativo ? "liberado" : "desligado"}${a.criado_por ? " · por " + esc(a.criado_por) : ""}</small>${(est.socios || []).length ? `<label class="pc-ac-socio">Quem é<select data-ac-socio="${esc(a.email)}"><option value="">— sócio não definido —</option>${est.socios.map((x) => `<option value="${esc(x.id)}"${String(a.socio) === String(x.id) ? " selected" : ""}>${esc(x.nome)}</option>`).join("")}</select></label>` : ""}</span><button type="button" class="vd-link" data-ac="${esc(a.email)}" data-on="${a.ativo ? "0" : "1"}">${a.ativo ? "Desligar" : "Religar"}</button></li>`).join("")}</ul>` : `<p class="muted">Nenhum parceiro liberado nesta parceria.</p>`}
      ${htmlVisibilidade()}
      <div class="pc-novo"><input type="email" id="pc-email" placeholder="e-mail do parceiro" autocomplete="off"><button type="button" class="btn" id="pc-liberar">Liberar</button></div>
      ${est.msgAcesso ? `<p class="pc-nota">${esc(est.msgAcesso)}</p>` : ""}
      <p class="pc-nota">O parceiro precisa ser convidado como usuário externo no Entra ID da Moura Leite. Depois ele entra em integra-mouraleite.vercel.app/gestao com o e-mail dele e vê só esta parceria.</p>
    </section>`;
  }
  const TOPICOS_VIS = [["dfc", "DFC do projeto e repasses"], ["vendas", "Vendas e distratos"], ["perfil", "Perfil das vendas"], ["estoque", "Estoque de lotes"], ["receb", "Recebimento nos próximos 12 meses"],
    ["anos", "Recebíveis ao longo dos anos"], ["carteira", "Situação dos contratos"], ["inad", "Inadimplência"], ["vmkt", "Verba de marketing"], ["vcom", "Verba comercial"], ["obras", "Andamento da obra"], ["rel", "Relatórios"], ["docs", "Biblioteca de documentos"]];
  function htmlVisibilidade() {
    const d = (est.dados[est.sel] || {}).d;
    if (!d) return "";
    const oc = new Set(d.ocultos || []);
    return `<div class="pc-vis"><b>O que esta parceria vê</b>
      ${TOPICOS_VIS.map(([id, nome]) => `<label class="pc-vis-l"><span>${esc(nome)}</span><input type="checkbox" data-pc-vis="${id}" ${oc.has(id) ? "" : "checked"}></label>`).join("")}
      ${est.msgVis ? `<p class="pc-nota">${esc(est.msgVis)}</p>` : ""}</div>`;
  }
  async function gravarVisibilidade() {
    const r = est.raiz; if (!r) return;
    const ocultos = [...r.querySelectorAll("[data-pc-vis]")].filter((x) => !x.checked).map((x) => x.getAttribute("data-pc-vis"));
    est.msgVis = "Gravando…"; pintarAcessos();
    try {
      const o = await api("?acao=visibilidade", { parceria: est.sel, ocultos });
      const d = (est.dados[est.sel] || {}).d; if (d) d.ocultos = o.ocultos || ocultos;
      est.msgVis = "Gravado. O parceiro vê só os tópicos marcados.";
    } catch (e) { est.msgVis = e.message; }
    pintarAcessos();
  }
  function pintarAcessos() {
    const box = est.raiz && est.raiz.querySelector("#pc-acessos");
    if (!box) return;
    box.outerHTML = htmlAcessos();
    ligarAcessos();
  }
  function ligarAcessos() {
    const r = est.raiz;
    if (!r) return;
    const b = r.querySelector("#pc-liberar");
    if (b) b.onclick = () => { const e = String((r.querySelector("#pc-email") || {}).value || "").trim().toLowerCase(); if (e) gravarAcesso(e, true); };
    r.querySelectorAll("[data-pc-vis]").forEach((x) => { x.onchange = gravarVisibilidade; });
    r.querySelectorAll("[data-ac]").forEach((x) => { x.onclick = () => gravarAcesso(x.getAttribute("data-ac"), x.getAttribute("data-on") === "1"); });
    r.querySelectorAll("[data-ac-socio]").forEach((x) => { x.onchange = async () => {
      est.msgAcesso = "Gravando…"; pintarAcessos();
      try { await api("?acao=acesso-socio", { email: x.getAttribute("data-ac-socio"), parceria: est.sel, socio: x.value }); est.msgAcesso = "Sócio do acesso gravado: os documentos individuais e o repasse seguem essa escolha."; await carregarAcessos(); }
      catch (e) { est.msgAcesso = e.message; pintarAcessos(); }
    }; });
  }

  function graficos(d) {
    est.graficos.forEach((g) => { try { g.destroy(); } catch (e) {} });
    est.graficos = [];
    if (typeof window.Chart !== "function") return;
    const fmt = (v) => (!v ? "0" : Math.abs(v) >= 1e6 ? (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mi" : Math.round(v / 1e3) + " mil");
    const base = (tick) => ({
      responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
      plugins: { legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 } } } },
      scales: { x: { grid: { display: false }, ticks: { font: { size: 10 }, maxRotation: 0, autoSkip: true } }, y: { beginAtZero: true, ticks: { font: { size: 10 }, callback: tick } } }
    });
    const cv12 = est.raiz.querySelector("#pc-g-12");
    if (cv12) {
      const m = d.recebiveis.proximos12 || [];
      const o = base(fmt);
      o.plugins.legend.display = false;
      o.plugins.tooltip = { callbacks: { label: (c) => brl(c.raw) } };
      est.graficos.push(new window.Chart(cv12.getContext("2d"), {
        type: "bar",
        data: { labels: m.map((x) => mesRot(x.mes)), datasets: [{ label: "A receber", data: m.map((x) => x.valor), backgroundColor: "#1b8253", borderRadius: 4 }] },
        options: o
      }));
    }
    const cv2 = est.raiz.querySelector("#pc-g-receb");
    if (cv2) {
      const m = d.recebiveis.meses || [];
      const o = base(fmt);
      o.plugins.legend.display = false;
      o.plugins.tooltip = { callbacks: { label: (c) => brl(c.raw) } };
      est.graficos.push(new window.Chart(cv2.getContext("2d"), {
        type: "bar",
        data: { labels: m.map((x) => mesRot(x.mes)), datasets: [{ label: "A receber", data: m.map((x) => x.valor), backgroundColor: "#1b8253", borderRadius: 2 }] },
        options: o
      }));
    }
  }

  /* 13/12/2026: gráfico de vendas no padrão do Vendas do app: barras cheias com degradê, linha do saldo, faixa no
     mês escolhido e arrastar o dedo mostra o mês no quadro #pcv-sel; ao soltar (ou tocar), chama escolher("AAAA-MM"). */
  function graficoVendas(cv, s, escolher) {
    const ctx = cv.getContext("2d");
    const grad = (topo, base) => (c) => {
      const a = c.chart.chartArea;
      if (!a) return topo;
      const g = ctx.createLinearGradient(0, a.bottom, 0, a.top);
      g.addColorStop(0, base); g.addColorStop(1, topo);
      return g;
    };
    const fmt = (v) => vdF(v).replace("R$ ", "");
    const sel0 = VD.meses.map((m) => vdYm(VD.ano, m));
    let selI = -1; // mês sob o dedo; -1 = os meses escolhidos na tela
    const marcados = () => (selI >= 0 ? [selI] : s.map((x, i) => (sel0.indexOf(x.mes) >= 0 ? i : -1)).filter((i) => i >= 0));
    const faixaSel = { id: "faixaSel", beforeDatasetsDraw(ch) {
      const x = ch.scales.x, a = ch.chartArea; if (!x || !a) return;
      const w = (x.width / Math.max(1, s.length)) * 0.92, c = ch.ctx;
      c.save(); c.fillStyle = "rgba(16,84,54,.09)";
      marcados().forEach((i) => { const cx = x.getPixelForValue(i), l = cx - w / 2, t = a.top, h = a.bottom - a.top, r = 8;
      c.beginPath(); c.moveTo(l + r, t); c.arcTo(l + w, t, l + w, t + h, r); c.lineTo(l + w, t + h); c.lineTo(l, t + h); c.arcTo(l, t, l + w, t, r); c.closePath(); c.fill(); });
      c.restore(); } };
    const _vs = s.map((x) => vdV(x)).sort((a, b) => b - a);
    const _st = Math.pow(10, Math.floor(Math.log10(Math.max(1, _vs[1] * 1.7)))) / 2;
    const CAP = _vs[1] > 0 && _vs[0] > 3 * _vs[1] ? Math.ceil(_vs[1] * 1.7 / _st) * _st : 0;
    const MIND = -Math.max(0, ...s.map((x) => vdD(x))) * 1.25;
    const ESCOLHIDO = (i) => marcados().indexOf(i) >= 0, ROT = (v) => fmt(v);
    // 29/12/2026: rótulos só no mês escolhido (vendas em cima, distratos embaixo); coluna cortada (mês fora da escala) mostra o número no topo.
    const rotulosBarras = { id: "rotulosBarras", afterDatasetsDraw(ch) {
      const c = ch.ctx, a = ch.chartArea; c.save(); c.font = "800 11px system-ui, sans-serif"; c.textAlign = "center";
      ch.data.datasets.forEach((d, k) => {
        if (!ch.isDatasetVisible(k)) return;
        ch.getDatasetMeta(k).data.forEach((el, i) => {
          const v = Number(d.data[i]) || 0, cortada = CAP && v > CAP;
          if (!v || (!ESCOLHIDO(i) && !cortada)) return;
          const t = ROT(Math.abs(v));
          if (cortada) { const tt = "↑ " + t, w = c.measureText(tt).width + 12, x = Math.min(Math.max(el.x, a.left + w / 2), a.right - w / 2); c.fillStyle = "#0f5a37"; c.beginPath(); if (c.roundRect) c.roundRect(x - w / 2, a.top - 14, w, 18, 9); else c.rect(x - w / 2, a.top - 14, w, 18); c.fill(); c.fillStyle = "#fff"; c.textBaseline = "middle"; c.fillText(tt, x, a.top - 5); }
          else if (v > 0) { c.textBaseline = "bottom"; c.fillStyle = "#0f5a37"; c.fillText(t, el.x, el.y - 3); }
          else { c.textBaseline = "top"; c.fillStyle = "#be123c"; c.fillText(t, el.x, el.y + 3); }
        });
      });
      c.restore(); } };
    // 13/12/2026: valor do saldo no ponto do mês escolhido.
    const rotuloSaldo = { id: "rotuloSaldo", afterDatasetsDraw(ch) {
      const k = ch.data.datasets.findIndex((d) => d.type === "line"); const ms = marcados(); if (k < 0 || ms.length !== 1) return;
      const el = ch.getDatasetMeta(k).data[ms[0]]; if (!el) return;
      const v = Number(ch.data.datasets[k].data[ms[0]]) || 0, t = "saldo " + (v > 0 ? "+" : "") + fmt(v), c = ch.ctx;
      c.save(); c.font = "800 10px system-ui, sans-serif"; const w = c.measureText(t).width + 10, x = Math.min(Math.max(el.x, ch.chartArea.left + w / 2), ch.chartArea.right - w / 2), y = el.y - 14;
      c.fillStyle = "#0f172a"; c.beginPath(); if (c.roundRect) c.roundRect(x - w / 2, y - 8, w, 16, 8); else c.rect(x - w / 2, y - 8, w, 16); c.fill();
      c.fillStyle = "#fff"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(t, x, y); c.restore(); } };
    const barra = { borderRadius: { topLeft: 6, topRight: 6 }, borderSkipped: "bottom", categoryPercentage: 0.72, barPercentage: 0.9, maxBarThickness: 18, minBarLength: 3, order: 1 };
    const ch = new window.Chart(ctx, {
      type: "bar", plugins: [faixaSel, rotulosBarras],
      data: {
        labels: s.map((x) => mesRot(x.mes)),
        datasets: [
          Object.assign({ label: "Vendas", data: s.map((x) => vdV(x) || null), backgroundColor: grad("#146c44", "#2fa36b"), hoverBackgroundColor: "#0f5a37" }, barra),
          Object.assign({ label: "Distratos", data: s.map((x) => -vdD(x) || null), backgroundColor: grad("#e11d48", "#f43f5e"), hoverBackgroundColor: "#be123c" }, barra, { borderRadius: { bottomLeft: 6, bottomRight: 6 }, borderSkipped: "top", minBarLength: 0 })
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, layout: { padding: { top: 18 } },
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { position: "top", align: "end", onClick: null, labels: { usePointStyle: true, boxWidth: 8, boxHeight: 8, padding: 12, font: { size: 11, weight: "600" }, color: "#475569",
            generateLabels: (c) => c.data.datasets.map((d, i) => ({ text: d.label, datasetIndex: i, hidden: !c.isDatasetVisible(i), fontColor: "#475569",
              pointStyle: d.type === "line" ? "line" : "rectRounded", strokeStyle: d.type === "line" ? "#0f172a" : "transparent", lineWidth: d.type === "line" ? 2 : 0,
              fillStyle: d.label === "Vendas" ? "#1b8253" : d.label === "Distratos" ? "#e11d48" : "#0f172a" })) } },
          tooltip: { enabled: false, backgroundColor: "#0f172a", padding: 10, cornerRadius: 8, boxPadding: 4, usePointStyle: true,
            itemSort: (a, b) => (a.dataset.type === "line") - (b.dataset.type === "line"),
            callbacks: { label: (c) => ` ${c.dataset.label}: ${c.dataset.label === "Saldo" ? (c.raw > 0 ? "+" : "") + fmt(c.raw) : fmt(c.raw)}` } }
        },
        scales: {
          x: { grid: { display: false }, border: { display: false }, ticks: { font: { size: 10 }, color: "#64748b", maxRotation: 0, autoSkip: true } },
          y: { beginAtZero: true, grace: "10%", max: CAP || undefined, suggestedMin: MIND, min: MIND || 0, grid: { color: (c) => (c.tick && c.tick.value === 0 ? "#cbd5e1" : "#f1f5f9") }, border: { display: false },
            ticks: { precision: 0, font: { size: 10 }, color: "#94a3b8", maxTicksLimit: 6, callback: (v) => (v < 0 ? "" : fmt(v)) } }
        }
      }
    });
    est.graficos.push(ch);
    const mostrar = (i) => {
      if (i === selI || !s[i]) return;
      selI = i;
      ch.update("none");
      const q = est.raiz && est.raiz.querySelector("#pcv-sel"), a = vdV(s[i]), b = vdD(s[i]);
      if (q) q.innerHTML = `<b>${esc(mesRot(s[i].mes))}</b><span>${vdFrase(a, b)} · saldo ${a > b ? "+" : ""}${vdSemR(a - b)}</span>`;
      if (navigator.vibrate) { try { navigator.vibrate(8); } catch (e) {} }
    };
    const idxDe = (ev) => {
      const r = cv.getBoundingClientRect();
      const v = ch.scales && ch.scales.x ? ch.scales.x.getValueForPixel(ev.clientX - r.left) : 0;
      return Math.max(0, Math.min(s.length - 1, Math.round(Number(v) || 0)));
    };
    // 13/12/2026: arraste por eventos de toque (os de ponteiro eram cancelados pelo navegador no celular).
    cv.style.touchAction = "pan-y";
    let a = null;
    const pt = (ev) => (ev.touches && ev.touches[0]) || (ev.changedTouches && ev.changedTouches[0]) || ev;
    const inicio = (ev) => { const p = pt(ev); a = { x0: p.clientX, y0: p.clientY, ativo: false }; };
    const mover = (ev) => {
      if (!a) return;
      const p = pt(ev);
      if (!a.ativo) {
        const dx = Math.abs(p.clientX - a.x0), dy = Math.abs(p.clientY - a.y0);
        if (dy > dx && dy > 10) { a = null; return; }
        if (dx < 6) return;
        a.ativo = true;
      }
      if (ev.cancelable) ev.preventDefault();
      mostrar(idxDe(p));
    };
    const fim = (ev) => {
      if (!a) return;
      const i = a.ativo ? selI : idxDe(pt(ev)); a = null;
      if (ev.type === "touchend" && ev.cancelable) ev.preventDefault(); // senão o navegador repete como clique do mouse
      if (s[i]) escolher(s[i].mes);
    };
    cv.addEventListener("touchstart", inicio, { passive: true });
    cv.addEventListener("touchmove", mover, { passive: false });
    cv.addEventListener("touchend", fim);
    cv.addEventListener("touchcancel", () => { a = null; selI = -1; ch.update("none"); });
    cv.addEventListener("mousedown", (ev) => { if (ev.button === 0) inicio(ev); });
    cv.addEventListener("mousemove", (ev) => { if (a && ev.buttons) mover(ev); });
    cv.addEventListener("mouseup", fim);
  }

  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    if (!est.eu) {
      raiz.innerHTML = est.carregando ? `<div class="carregando"><div class="giro"></div>Abrindo o portal do parceiro…</div>`
        : `<div class="aviso"><b>${est.opts.parceiro ? "Acesso de parceiro não liberado" : "Não foi possível abrir"}</b>${esc(est.erro)}<br><br><button type="button" class="btn" id="pc-de-novo">Tentar de novo</button></div>`;
      const b = raiz.querySelector("#pc-de-novo");
      if (b) b.onclick = carregarEu;
      return;
    }
    // 12/12/2026: simulação (ADM vendo como o parceiro): faixa com a escolha da parceria; quem não é ADM volta.
    if (est.opts.simular && !est.eu.admin) {
      raiz.innerHTML = `<div class="aviso"><b>Só o administrador simula a visão do parceiro</b>Seu usuário é interno. Volte para a visão de funcionário.<br><br><button type="button" class="btn" id="pc-sim-sair">Voltar à visão de funcionário</button></div>`;
      raiz.querySelector("#pc-sim-sair").onclick = () => est.opts.aoSairSimulacao && est.opts.aoSairSimulacao();
      return;
    }
    const ps = est.eu.parcerias || [];
    if (!ps.length) { raiz.innerHTML = `<div class="aviso"><b>Nenhuma parceria</b>Não há parceria liberada para ${esc(est.eu.email)}.</div>`; return; }
    const seletor = est.opts.simular ? `<div class="pc-sim" title="Simulação: você vê exatamente o que o parceiro vê"><span class="pc-sim-ic">👁</span>
        <select id="pc-parceria" aria-label="Parceiro simulado"><option value="">Escolha o parceiro</option>${ps.map((p) => `<option value="${esc(p.id)}" ${p.id === est.sel ? "selected" : ""}>${esc(p.nome)}</option>`).join("")}</select>
        <button type="button" class="pc-sim-x" id="pc-sim-sair" aria-label="Sair da simulação">Sair</button></div>`
      : (est.eu.admin && !est.opts.parceiro ? `<div class="pc-sim-atalho"><button type="button" class="vd-link" id="pc-sim-entrar">👁 Ver como parceiro</button></div>` : "")
      + (ps.length > 1 ? `<div class="card pc-sel"><select id="pc-parceria"><option value="">Escolha a parceria</option>${ps.map((p) => `<option value="${esc(p.id)}" ${p.id === est.sel ? "selected" : ""}>${esc(p.nome)}</option>`).join("")}</select></div>` : "");
    const atual = est.dados[est.sel] || {};
    const d = atual.d;
    let corpo = "";
    if (!est.sel) corpo = `<p class="rk-vazio">Escolha uma parceria para ver o resumo.</p>`;
    else if (!d && atual.carregando !== false && !atual.erro) corpo = `<div class="carregando"><div class="giro"></div>Montando o resumo da parceria…<small>Leva até 1 minuto na primeira vez.</small></div>`;
    else if (!d) corpo = `<div class="aviso"><b>Não foi possível montar o resumo</b>${esc(atual.erro)}<br><br><button type="button" class="btn" id="pc-resumo-novo">Tentar de novo</button></div>`;
    else {
      // 12/12/2026: uma linha só (posição + atualizar); o filtro de empreendimentos aparece só na lista de tópicos.
      // 28/12/2026: uma linha só. Entrada: filtro + data da posição e atualizar. Tópico: voltar + filtro + atualizar
      // (a data fica dentro do filtro e na dica do botão), para sobrar tela para o conteúdo.
      const tp = est.aba !== "inicio" && topicos(d).find((x) => x.id === est.aba);
      if (!tp) est.aba = "inicio";
      const nomeP = est.opts.simular || tp ? "" : esc(d.parceria.nome);
      const quem = (ehDemoSel() ? `<b class="selo pc-demo">Demonstração · dados fictícios</b>` : "") + (nomeP ? `<span>${nomeP}</span>` : "");
      const pos = d.posicaoEm ? dataBr(d.posicaoEm) : "";
      corpo = `${quem ? `<div class="pc-quem">${quem}</div>` : ""}<div class="pc-barra">
        ${tp ? `<button type="button" class="u-volta" id="pc-voltar" aria-label="Voltar aos tópicos" title="Voltar aos tópicos">‹</button>` : ""}
        ${htmlFiltroEmps(d) || (tp ? `<b class="pc-barra-t">${esc(tp.grupo)}</b>` : "")}
        <button type="button" class="pc-at" id="pc-atualizar" title="${pos ? "Posição de " + pos + " · " : ""}Atualizar" aria-label="Atualizar${pos ? " (posição de " + pos + ")" : ""}">${pos && !tp ? `<span>${d.filtro && d.filtro.length ? "" : "Posição "}${pos.slice(0, 5)}</span>` : ""}<i>${atual.carregando ? "…" : "↻"}</i></button></div>
        ${atual.erro ? `<p class="cp-erro">${esc(atual.erro)}</p>` : ""}
        ${est.aba === "inicio" ? htmlInicio(d) : htmlTopico(d)}`;
    }
    raiz.innerHTML = seletor + corpo;
    const s = raiz.querySelector("#pc-parceria");
    if (s) s.onchange = () => { est.sel = s.value; est.filtroRasc = null; est.acessos = null; est.msgAcesso = ""; pintar(); if (est.sel && !(est.dados[est.sel] || {}).d) carregarResumo(false); else if (est.eu.admin && !est.opts.simular) carregarAcessos(); };
    const ss = raiz.querySelector("#pc-sim-sair");
    if (ss) ss.onclick = () => est.opts.aoSairSimulacao && est.opts.aoSairSimulacao();
    const se = raiz.querySelector("#pc-sim-entrar");
    if (se) se.onclick = () => window.IntegraCelularSimularParceiro && window.IntegraCelularSimularParceiro();
    const at = raiz.querySelector("#pc-atualizar");
    if (at) at.onclick = () => carregarResumo(true);
    const rn = raiz.querySelector("#pc-resumo-novo");
    if (rn) rn.onclick = () => carregarResumo(true);
    ligarLotes(raiz);
    ligarObras(raiz);
    ligarPerfis(raiz);
    ligarVerba(raiz);
    ligarRel(raiz);
    ligarDocs(raiz);
    ligarDfc(raiz);
    if (d) ligarFiltroEmps(raiz, d);
    raiz.querySelectorAll("[data-pc-gr] > .pc-gr-cab").forEach((b) => { b.onclick = () => {
      const gr = b.parentNode, abrir = !gr.classList.contains("on");
      raiz.querySelectorAll("[data-pc-gr]").forEach((o) => { o.classList.remove("on"); o.querySelector(".pc-topicos").hidden = true; o.querySelector(".pc-gr-cab").setAttribute("aria-expanded", "false"); });
      est.grupoAberto = abrir ? gr.getAttribute("data-pc-gr") : "";
      if (abrir) { gr.classList.add("on"); gr.querySelector(".pc-topicos").hidden = false; b.setAttribute("aria-expanded", "true");
        setTimeout(() => { try { gr.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch (e) {} }, 30); }
    }; });
    raiz.querySelectorAll("[data-pc-aba]").forEach((b) => { b.onclick = () => irTopico(b.getAttribute("data-pc-aba"), b.hasAttribute("data-pc-troca")); });
    const vt = raiz.querySelector("#pc-voltar");
    if (vt) vt.onclick = () => { if (est.aba === "rel" && est.rel && est.rel.aberto && !(history.state && history.state.pcRel)) { est.rel.aberto = ""; pintar(); } else if (history.state && history.state.pcTopico) history.back(); else { est.aba = "inicio"; pintar(); } };
    const ab = raiz.querySelector(".pc-aba.on"); if (ab && ab.scrollIntoView) ab.scrollIntoView({ block: "nearest", inline: "center" });
    ligarAcessos();
    if (d) { graficos(d); ligarVendas(d.vendas); }
    // 15/12/2026: o Integra (computador) usa esta mesma tela e acompanha a troca de tópico (abas de grupo).
    if (typeof est.opts.aoPintar === "function") { try { est.opts.aoPintar(est); } catch (e) {} }
  }

  // 13/12/2026: tocar no lote só troca o cartão do lote (sem repintar a tela, sem perder a rolagem).
  function ligarLotes(raiz) {
    raiz.querySelectorAll("[data-pc-lote]").forEach((b) => { b.onclick = () => {
      const v = b.getAttribute("data-pc-lote");
      est.espLote = est.espLote === v ? "" : v;
      const d = (est.dados[est.sel] || {}).d, box = raiz.querySelector("#pc-lt-box");
      if (!d || !box) { pintar(); return; }
      const [eid, nome] = String(est.espLote || "").split("|");
      const emp = empsEstoque(d.estoque).find((x) => x.id === eid);
      box.innerHTML = htmlLoteDet(est.espLote && emp && emp.lotes.find((l) => l[0] === nome));
      raiz.querySelectorAll(".es-u.sel").forEach((u) => u.classList.remove("sel"));
      if (est.espLote) raiz.querySelectorAll(".es-u[data-pc-lote]").forEach((u) => { if (u.getAttribute("data-pc-lote") === est.espLote) u.classList.add("sel"); });
      ligarLotes(box);
      if (est.espLote && b.classList.contains("es-u")) { const r = box.getBoundingClientRect(); if (r.top < 70) box.scrollIntoView({ block: "start", behavior: "smooth" }); }
    }; });
  }

  function abrir(raiz, opts) {
    est.raiz = raiz;
    est.opts = opts || {};
    if (est.eu) { pintar(); return; }
    carregarEu();
  }

  // 15/12/2026: irTopico, topicos, pintar e carregarResumo para o Painel do parceiro do Integra (mesma tela do app).
  window.IntegraCelularParceiros = { abrir, _est: est, irTopico, topicos, pintar, carregarResumo };
})();
