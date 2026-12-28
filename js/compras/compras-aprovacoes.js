// 15/12/2026: Compras › Aprovações. O gestor vê os pedidos de compra e as medições que aguardam autorização no
// Sienge (só das obras liberadas para ele) e aprova ou reprova. Tudo passa pela rota /api/aprovacoes, que confere
// o aprovador de novo no servidor e registra quem aprovou. A aba "Quem aprova" (só ADM) define os aprovadores.
const ComprasAprovacoesApp = (function () {
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const num = (v) => (Number(v) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 4 });
  const dt = (iso) => { const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ""; };
  const st = { aba: "pedido", dados: null, erro: "", carregando: false, busca: "", obra: "", sel: {}, cfg: null };
  const root = () => document.getElementById("compras-aprovacoes-root");

  async function api(qs, corpo) {
    const r = await fetch("/api/aprovacoes" + (qs || ""), corpo ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) } : {});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || ("Erro " + r.status));
    return j;
  }
  const chave = (x) => x.tipo === "pedido" ? "p" + x.id : x.tipo === "contrato" ? ["c", x.doc, x.contrato].join("|") : ["m", x.doc, x.contrato, x.obra, x.num].join("|");
  const qsItem = (x) => x.tipo === "pedido" ? `&tipo=pedido&id=${encodeURIComponent(x.id)}`
    : x.tipo === "contrato" ? `&tipo=contrato&doc=${encodeURIComponent(x.doc)}&contrato=${encodeURIComponent(x.contrato)}`
    : `&tipo=medicao&doc=${encodeURIComponent(x.doc)}&contrato=${encodeURIComponent(x.contrato)}&obra=${encodeURIComponent(x.obra)}&num=${encodeURIComponent(x.num)}`;

  async function carregar(novo) {
    st.carregando = true; st.erro = ""; pintar();
    try { st.dados = await api("?acao=lista" + (novo ? "&novo=1" : "")); }
    catch (e) { st.erro = e.message; }
    st.carregando = false; st.sel = {}; pintar();
  }

  function itensVisiveis() {
    const d = st.dados || {};
    const L = (st.aba === "pedido" ? d.pedidos : st.aba === "contrato" ? d.contratos : d.medicoes) || [];
    const b = st.busca.trim().toUpperCase();
    return L.filter((x) => (!st.obra || String(x.obra) === st.obra || (x.obras || []).indexOf(st.obra) >= 0)
      && (!b || [x.credor, x.obraNome, x.num, x.contrato, x.quem].join(" ").toUpperCase().includes(b)));
  }

  function pintar() {
    const el = root(); if (!el) return;
    if (st.aba === "cfg") { pintarCfg(el); return; }
    const d = st.dados || {};
    const P = d.pedidos || [], M = d.medicoes || [], K = d.contratos || [];
    const soma = (L) => L.reduce((s, x) => s + (Number(x.valor) || 0), 0);
    const L = itensVisiveis();
    const obras = {};
    [...P, ...M].forEach((x) => { obras[String(x.obra)] = x.obraNome || ("Obra " + x.obra); });
    K.forEach((x) => (x.obras || []).forEach((o) => { if (!obras[o]) obras[o] = "Obra " + o; }));
    const nsel = Object.keys(st.sel).length;
    el.innerHTML = `<div class="capr">
      <div class="capr-topo"><div><h2>Aprovações</h2><p>Pedidos de compra e medições aguardando autorização no Sienge${d.pode && !d.pode.admin ? " · só das obras liberadas para você" : ""}.</p></div>
        <div class="capr-acoes">${d.em ? `<small>Atualizado ${new Date(d.em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</small>` : ""}
        <button class="btn btn-outline" data-ca-atual>↻ Atualizar</button>${d.pode && d.pode.admin ? `<button class="btn btn-outline" data-ca-aba="cfg">Quem aprova</button>` : ""}</div></div>
      <div class="capr-kpis">
        <button class="capr-kpi${st.aba === "pedido" ? " on" : ""}" data-ca-aba="pedido"><span>Pedidos de compra</span><b>${P.length}</b><em>${brl(soma(P))}</em></button>
        <button class="capr-kpi${st.aba === "medicao" ? " on" : ""}" data-ca-aba="medicao"><span>Medições de contrato</span><b>${M.length}</b><em>${brl(soma(M))}</em></button>
        <button class="capr-kpi${st.aba === "contrato" ? " on" : ""}" data-ca-aba="contrato"><span>Contratos de suprimento</span><b>${K.length}</b><em>${brl(soma(K))}</em></button>
      </div>
      ${st.erro ? `<div class="capr-erro">${esc(st.erro)}</div>` : ""}
      ${(d.erros || []).length ? `<div class="capr-erro">O Sienge não respondeu: ${esc(d.erros.join(" · "))}</div>` : ""}
      <div class="capr-filtros"><input class="form-control" placeholder="Buscar fornecedor, obra, número…" value="${esc(st.busca)}" data-ca-busca>
        <select class="form-control" data-ca-obra><option value="">Todas as obras</option>${Object.keys(obras).sort((a, b) => obras[a].localeCompare(obras[b])).map((k) => `<option value="${esc(k)}"${st.obra === k ? " selected" : ""}>${esc(obras[k])}</option>`).join("")}</select>
        ${nsel ? `<button class="btn btn-primary" data-ca-lote>Aprovar ${nsel} selecionado(s)</button>` : ""}</div>
      ${st.carregando ? `<div class="ml-load"><div class="loading-spinner"></div><span>Consultando o Sienge…</span></div>` : L.length ? tabela(L) : `<div class="capr-vazio">✓ Nada aguardando aprovação${st.busca || st.obra ? " com esse filtro" : ""}.</div>`}
    </div>`;
    ligar(el, L);
  }

  function tabela(L) {
    const ped = st.aba === "pedido";
    return `<div class="cc-scroll"><table class="cc-table"><colgroup><col style="width:4%"><col style="width:${ped ? 9 : 12}%"><col style="width:26%"><col style="width:22%"><col style="width:10%"><col style="width:12%"><col style="width:${ped ? 11 : 8}%"><col style="width:6%"></colgroup>
      <thead><tr><th><input type="checkbox" data-ca-todos${L.length && L.every((x) => st.sel[chave(x)]) ? " checked" : ""}></th><th>${ped ? "Pedido" : st.aba === "contrato" ? "Contrato" : "Contrato / med."}</th><th>Fornecedor</th><th>Obra</th><th>Data</th><th class="is-right">Valor</th><th>${ped ? "Comprador" : "Responsável"}</th><th class="is-center">Dias</th></tr></thead>
      <tbody>${L.map((x) => `<tr class="is-clicavel" data-ca-k="${esc(chave(x))}">
        <td data-ca-nao><input type="checkbox" data-ca-sel="${esc(chave(x))}"${st.sel[chave(x)] ? " checked" : ""}></td>
        <td>${ped ? esc(x.num) : x.tipo === "contrato" ? `${esc(x.doc)} ${esc(x.contrato)}` : `${esc(x.doc)} ${esc(x.contrato)} · nº ${esc(x.num)}`}${x.consistente ? "" : ` <span class="capr-selo">inconsistente</span>`}</td>
        <td title="${esc(x.credor)}">${esc(x.credor || ("Fornecedor " + (x.credorId || "")))}</td>
        <td title="${esc(x.obraNome)}">${esc(x.obraNome || ("Obra " + x.obra))}</td>
        <td>${dt(x.data)}</td><td class="is-right"><b>${brl(x.valor)}</b></td>
        <td title="${esc(x.quem)}">${esc(x.quem)}</td>
        <td class="is-center"><span class="capr-dias${(x.dias || 0) > 7 ? " alto" : ""}">${x.dias == null ? "—" : x.dias}</span></td></tr>`).join("")}</tbody></table></div>`;
  }

  function ligar(el, L) {
    const $ = (s) => el.querySelector(s);
    el.querySelectorAll("[data-ca-aba]").forEach((b) => { b.onclick = () => { st.aba = b.getAttribute("data-ca-aba"); st.sel = {}; if (st.aba === "cfg") abrirCfg(); else pintar(); }; });
    if ($("[data-ca-atual]")) $("[data-ca-atual]").onclick = () => carregar(true);
    const bu = $("[data-ca-busca]");
    if (bu) bu.oninput = () => { st.busca = bu.value; const p = bu.selectionStart; pintar(); const n = root().querySelector("[data-ca-busca]"); n.focus(); n.setSelectionRange(p, p); };
    if ($("[data-ca-obra]")) $("[data-ca-obra]").onchange = (e) => { st.obra = e.target.value; pintar(); };
    el.querySelectorAll("[data-ca-nao]").forEach((td) => { td.onclick = (e) => e.stopPropagation(); });
    el.querySelectorAll("[data-ca-sel]").forEach((c) => { c.onchange = () => { const k = c.getAttribute("data-ca-sel"); if (c.checked) st.sel[k] = 1; else delete st.sel[k]; pintar(); }; });
    if ($("[data-ca-todos]")) $("[data-ca-todos]").onchange = (e) => { st.sel = {}; if (e.target.checked) L.forEach((x) => { st.sel[chave(x)] = 1; }); pintar(); };
    el.querySelectorAll("[data-ca-k]").forEach((tr) => { tr.onclick = () => { const x = L.find((y) => chave(y) === tr.getAttribute("data-ca-k")); if (x) abrir(x); }; });
    if ($("[data-ca-lote]")) $("[data-ca-lote]").onclick = () => aprovarLote(L.filter((x) => st.sel[chave(x)]));
  }

  async function aprovarLote(itens) {
    if (!itens.length) return;
    const total = itens.reduce((s, x) => s + (Number(x.valor) || 0), 0);
    const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(`Aprovar ${itens.length} item(ns), total ${brl(total)}, no Sienge?`) : confirm("Aprovar?");
    if (!ok) return;
    let feitos = 0; const falhas = [];
    for (const x of itens) {
      try { await api("", Object.assign({ acao: "aprovar" }, x)); feitos++; }
      catch (e) { falhas.push((x.num || x.contrato) + ": " + e.message); }
    }
    alert(`${feitos} aprovado(s) no Sienge.` + (falhas.length ? "\n\nNão aprovados:\n" + falhas.join("\n") : ""));
    carregar(true);
  }

  async function abrir(x) {
    const m = document.createElement("div");
    m.className = "pl-ov";
    const ped = x.tipo === "pedido";
    m.innerHTML = `<div class="pl-box capr-box" role="dialog" aria-modal="true">
      <div class="pl-cab"><div style="flex:1;min-width:0"><h3>${ped ? "Pedido de compra " + esc(x.num) : x.tipo === "contrato" ? "Contrato de suprimento " + esc(x.doc + " " + x.contrato) : "Medição nº " + esc(x.num) + " · contrato " + esc(x.doc + " " + x.contrato)}</h3>
        <div class="pl-sub">${esc(x.credor)} · ${esc(x.obraNome || ("Obra " + x.obra))}</div></div>
        <button type="button" class="btn btn-fechar" data-cx>Fechar</button></div>
      <div class="pl-corpo">
        <div class="capr-res">
          <div><span>Valor</span><b>${brl(x.valor)}</b></div>
          <div><span>${ped ? "Data do pedido" : x.tipo === "contrato" ? "Data do contrato" : "Data da medição"}</span><b>${dt(x.data)}</b></div>
          ${ped ? `<div><span>Condição</span><b>${esc(x.condicao || "—")}</b></div>` : `<div><span>${x.tipo === "contrato" ? "Término" : "Vencimento"}</span><b>${dt(x.venc) || "—"}</b></div>`}
          <div><span>${ped ? "Comprador" : "Responsável"}</span><b>${esc(x.quem || "—")}</b></div>
          ${ped ? "" : `<div><span>Mão de obra</span><b>${brl(x.maoObra)}</b></div><div><span>Material</span><b>${brl(x.material)}</b></div>`}
        </div>
        ${x.obs ? `<div class="capr-obs"><b>Observação:</b> ${esc(x.obs)}</div>` : ""}
        <div id="capr-det"><div class="ml-load"><div class="loading-spinner"></div><span>Buscando itens e anexos…</span></div></div>
        <label class="pl-rot" for="capr-mot">Observação / motivo <span>obrigatório para reprovar</span></label>
        <textarea id="capr-mot" class="form-control" rows="2" maxlength="250"></textarea>
        <div id="capr-err" class="pl-erro" hidden></div>
      </div>
      <div class="pl-rod"><button type="button" class="btn btn-outline capr-repr" data-cr>Reprovar</button><span style="flex:1"></span><button type="button" class="btn btn-primary" data-ca>Aprovar</button></div></div>`;
    document.body.appendChild(m);
    const $ = (s) => m.querySelector(s);
    $("[data-cx]").onclick = () => m.remove();
    const erro = (t) => { const e = $("#capr-err"); e.textContent = t; e.hidden = !t; };
    const decidir = async (acao) => {
      const motivo = $("#capr-mot").value.trim();
      if (acao === "reprovar" && motivo.length < 3) { erro("Escreva o motivo da reprovação."); return; }
      const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(`${acao === "aprovar" ? "Aprovar" : "Reprovar"} no Sienge: ${ped ? "pedido " + x.num : x.tipo === "contrato" ? "contrato " + x.contrato : "medição " + x.num} de ${brl(x.valor)}?`) : true;
      if (!ok) return;
      m.querySelectorAll(".pl-rod .btn").forEach((b) => { b.disabled = true; });
      try {
        await api("", Object.assign({ acao, motivo }, x));
        m.remove();
        if (typeof window.showToast === "function") window.showToast(acao === "aprovar" ? "Aprovado no Sienge." : "Reprovado no Sienge.", "success");
        carregar(true);
      } catch (e) { erro(e.message); m.querySelectorAll(".pl-rod .btn").forEach((b) => { b.disabled = false; }); }
    };
    $("[data-ca]").onclick = () => decidir("aprovar");
    $("[data-cr]").onclick = () => decidir("reprovar");
    try {
      const d = await api("?acao=detalhe" + qsItem(x));
      const itens = d.itens || [];
      $("#capr-det").innerHTML = `${itens.length ? `<div class="pl-rot">Itens (${itens.length})</div><div class="cc-scroll capr-itens"><table class="cc-table"><thead><tr><th>Descrição</th><th class="is-right">${ped ? "Qtd." : "Medido"}</th><th class="is-right">${ped ? "Unitário" : "% medido"}</th><th class="is-right">Total</th></tr></thead><tbody>
        ${itens.map((i) => `<tr><td title="${esc(i.desc)}">${esc(i.desc)}${i.un ? ` <small>(${esc(i.un)})</small>` : ""}</td><td class="is-right">${num(i.qtd)}</td><td class="is-right">${ped ? brl(i.unit) : num(i.pct) + "%"}</td><td class="is-right">${brl(ped ? i.qtd * i.unit : i.valor)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="capr-obs">Sem itens retornados pelo Sienge.</div>`}
        ${(d.anexos || []).length ? `<div class="pl-rot">Anexos</div><div class="capr-anexos">${d.anexos.map((a) => `<button type="button" class="btn btn-outline" data-anx="${esc(a.n)}">📎 ${esc(a.nome)}</button>`).join("")}</div>` : ""}`;
      m.querySelectorAll("[data-anx]").forEach((b) => { b.onclick = async () => {
        b.disabled = true;
        try {
          const a = await api("?acao=anexo" + qsItem(x) + "&n=" + encodeURIComponent(b.getAttribute("data-anx")));
          const bin = atob(a.base64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
          window.open(URL.createObjectURL(new Blob([u], { type: a.tipo })), "_blank");
        } catch (e) { erro(e.message); }
        b.disabled = false;
      }; });
    } catch (e) { $("#capr-det").innerHTML = `<div class="pl-erro">${esc(e.message)}</div>`; }
  }

  // ---------- Quem aprova (ADM) ----------
  async function abrirCfg() {
    const el = root(); if (!el) return;
    el.innerHTML = `<div class="ml-load"><div class="loading-spinner"></div><span>Carregando aprovadores…</span></div>`;
    try {
      const c = await api("?acao=aprovadores");
      let usuarios = [];
      try { const r = await window.sb.from("usuarios").select("nome,email,ativo").order("nome"); usuarios = (r.data || []).filter((u) => u.ativo !== false && u.email); } catch (e) {}
      st.cfg = { mapa: c.mapa || {}, obras: c.obras || {}, usuarios };
    } catch (e) { el.innerHTML = `<div class="capr-erro">${esc(e.message)}</div>`; return; }
    pintarCfg(el);
  }
  function pintarCfg(el) {
    const c = st.cfg; if (!c) { abrirCfg(); return; }
    const emails = Object.keys(c.mapa).sort();
    const nomeDe = (e) => (c.usuarios.find((u) => String(u.email).toLowerCase() === e) || {}).nome || e;
    const obras = Object.keys(c.obras).sort((a, b) => String(c.obras[a]).localeCompare(String(c.obras[b])));
    el.innerHTML = `<div class="capr">
      <div class="capr-topo"><div><h2>Quem aprova</h2><p>Cada gestor aprova só as obras marcadas. O administrador aprova tudo.</p></div>
        <div class="capr-acoes"><button class="btn btn-outline" data-ca-volta>‹ Voltar às aprovações</button><button class="btn btn-primary" data-ca-salvar>Salvar</button></div></div>
      <div class="capr-add"><select class="form-control" data-ca-novo><option value="">+ Adicionar aprovador…</option>${c.usuarios.filter((u) => !c.mapa[String(u.email).toLowerCase()]).map((u) => `<option value="${esc(String(u.email).toLowerCase())}">${esc(u.nome || u.email)}</option>`).join("")}</select></div>
      ${emails.length ? emails.map((e) => { const a = c.mapa[e]; const todas = a.obras === "todas"; const set = new Set(todas ? [] : (a.obras || []).map(String));
        return `<div class="capr-ap" data-ap="${esc(e)}"><div class="capr-ap-cab"><b>${esc(nomeDe(e))}</b><small>${esc(e)}</small><span style="flex:1"></span>
          <label><input type="checkbox" data-ap-p${a.pedidos !== false ? " checked" : ""}> Pedidos</label><label><input type="checkbox" data-ap-m${a.medicoes !== false ? " checked" : ""}> Medições</label>
          <label><input type="checkbox" data-ap-todas${todas ? " checked" : ""}> Todas as obras</label><button class="btn btn-outline" data-ap-tirar>Remover</button></div>
          <div class="capr-chips"${todas ? " hidden" : ""}>${obras.map((o) => `<button type="button" class="capr-chip${set.has(o) ? " on" : ""}" data-ap-o="${esc(o)}">${esc(c.obras[o] || o)}</button>`).join("")}</div></div>`; }).join("")
        : `<div class="capr-vazio">Nenhum aprovador ainda. Escolha um usuário acima.</div>`}</div>`;
    const lerTela = () => { el.querySelectorAll("[data-ap]").forEach((d) => {
      const e = d.getAttribute("data-ap");
      c.mapa[e] = { pedidos: d.querySelector("[data-ap-p]").checked, medicoes: d.querySelector("[data-ap-m]").checked,
        obras: d.querySelector("[data-ap-todas]").checked ? "todas" : [...d.querySelectorAll("[data-ap-o].on")].map((b) => b.getAttribute("data-ap-o")) };
    }); };
    el.querySelector("[data-ca-volta]").onclick = () => { st.aba = "pedido"; pintar(); };
    el.querySelector("[data-ca-novo]").onchange = (ev) => { lerTela(); const e = ev.target.value; if (e) c.mapa[e] = { pedidos: true, medicoes: true, obras: [] }; pintarCfg(el); };
    el.querySelectorAll("[data-ap-o]").forEach((b) => { b.onclick = () => b.classList.toggle("on"); });
    el.querySelectorAll("[data-ap-todas]").forEach((cb) => { cb.onchange = () => { cb.closest("[data-ap]").querySelector(".capr-chips").hidden = cb.checked; }; });
    el.querySelectorAll("[data-ap-tirar]").forEach((b) => { b.onclick = () => { lerTela(); delete c.mapa[b.closest("[data-ap]").getAttribute("data-ap")]; pintarCfg(el); }; });
    el.querySelector("[data-ca-salvar]").onclick = async (ev) => {
      lerTela(); ev.target.disabled = true;
      try { await api("", { acao: "aprovadores", mapa: c.mapa }); if (typeof window.showToast === "function") window.showToast("Aprovadores salvos.", "success"); }
      catch (e) { alert(e.message); }
      ev.target.disabled = false;
    };
  }

  function init() { if (st.aba === "cfg") st.aba = "pedido"; if (!st.dados && !st.carregando) carregar(false); else pintar(); }
  return { init, _st: st };
})();
window.ComprasAprovacoesApp = ComprasAprovacoesApp;

document.addEventListener("tabChanged", function (e) {
  if (e.detail === "compras-aprovacoes") ComprasAprovacoesApp.init();
});
