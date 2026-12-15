// 15/12/2026: Compras › Configurações › "Painel semanal de pagamentos" (só ADM). Quem recebe (gerentes e diretores)
// e de quais departamentos do Sienge; envio oficial às terças (desligado até o OK); "Enviar teste agora para mim".
// Grava em configuracoes "compras/painel_semanal" pela rota /api/painel-pagamentos (o servidor confere o ADM).
(function () {
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const st = { cfg: null, deptos: [], usuarios: [], erro: "", msg: "" };
  async function api(corpo) {
    const r = await fetch("/api/painel-pagamentos", corpo ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) } : {});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || ("Erro " + r.status));
    return j;
  }
  function host() {
    const root = document.getElementById("compras-config-root");
    if (!root) return null;
    let h = document.getElementById("painel-semanal-cfg");
    if (!h) { h = document.createElement("div"); h.id = "painel-semanal-cfg"; root.parentNode.appendChild(h); }
    return h;
  }
  const admin = () => typeof window.isCrmAdministrator === "function" ? window.isCrmAdministrator() : (typeof window.crmAdminCadastrado === "function" ? window.crmAdminCadastrado() : true);
  async function abrir() {
    const h = host(); if (!h) return;
    if (!admin()) { h.innerHTML = ""; return; }
    h.innerHTML = `<div style="margin-top:18px;padding:16px;border:1px solid #e2e8f0;border-radius:12px;background:#fff;">Carregando o painel semanal…</div>`;
    try {
      const j = await api();
      st.cfg = j.cfg || { ativo: false, destinatarios: {} }; st.cfg.destinatarios = st.cfg.destinatarios || {};
      st.deptos = j.deptos || []; st.erro = "";
      try { const r = await window.sb.from("usuarios").select("nome,email,ativo").order("nome"); st.usuarios = (r.data || []).filter((u) => u.ativo !== false && u.email); } catch (e) { st.usuarios = []; }
    } catch (e) { st.erro = e.message; }
    pintar();
  }
  function pintar() {
    const h = host(); if (!h) return;
    if (st.erro) { h.innerHTML = `<div style="margin-top:18px;padding:12px;border:1px solid #fecaca;background:#fef2f2;color:#b91c1c;border-radius:10px;">${esc(st.erro)}</div>`; return; }
    const c = st.cfg, D = c.destinatarios;
    const chip = (on) => `border:1px solid ${on ? "#1b8253" : "#cbd5e1"};background:${on ? "#1b8253" : "#fff"};color:${on ? "#fff" : "#334155"};border-radius:999px;padding:4px 10px;font-size:.78rem;cursor:pointer;margin:0 6px 6px 0;`;
    h.innerHTML = `<div style="margin-top:18px;padding:16px;border:1px solid #e2e8f0;border-radius:12px;background:#fff;">
      <div style="display:flex;gap:12px;align-items:flex-start;flex-wrap:wrap;">
        <div style="flex:1;min-width:260px;"><h3 style="margin:0;color:#105436;">Painel semanal de pagamentos</h3>
          <p style="margin:4px 0 0;color:#64748b;font-size:.85rem;">Toda terça às 8h20 cada pessoa abaixo recebe por e-mail o resumo das áreas marcadas (PMP, pagos antes do mínimo, 12 meses) e, em anexo, os pedidos e contratos sem nota.</p></div>
        <label style="display:flex;align-items:center;gap:8px;font-weight:700;color:${c.ativo ? "#15803d" : "#64748b"};"><input type="checkbox" data-ps-ativo ${c.ativo ? "checked" : ""}> Envio oficial às terças ${c.ativo ? "ligado" : "desligado"}</label>
      </div>
      ${c.piloto && c.piloto.dia ? `<p style="font-size:.8rem;color:#334155;background:#f8fafc;border-radius:8px;padding:6px 10px;">Piloto: ${esc(c.piloto.dia.split("-").reverse().join("/"))} para ${esc(c.piloto.para || "")} ${c.piloto.enviadoEm ? "· enviado" : "· agendado (8h20)"}</p>` : ""}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0;">
        <select class="form-control" data-ps-novo style="max-width:340px;"><option value="">+ Adicionar gerente ou diretor…</option>${st.usuarios.filter((u) => !D[String(u.email).toLowerCase()]).map((u) => `<option value="${esc(String(u.email).toLowerCase())}" data-nome="${esc(u.nome || "")}">${esc(u.nome || u.email)}</option>`).join("")}</select>
        <span style="flex:1"></span>
        <button class="btn btn-outline" data-ps-teste>Enviar teste agora para mim</button><button class="btn btn-primary" data-ps-salvar>Salvar</button>
      </div>
      ${st.msg ? `<div style="font-size:.85rem;color:#15803d;margin-bottom:8px;">${esc(st.msg)}</div>` : ""}
      ${Object.keys(D).length ? Object.keys(D).sort().map((e) => { const d = D[e]; const set = new Set(d.deptos || []);
        return `<div data-ps-d="${esc(e)}" style="border:1px solid #e2e8f0;border-radius:10px;padding:10px 12px;margin-bottom:8px;">
          <div style="display:flex;gap:10px;align-items:center;margin-bottom:8px;"><b>${esc(d.nome || e)}</b><small style="color:#64748b;">${esc(e)}</small><span style="flex:1"></span><small style="color:#64748b;">${set.size} área(s)</small><button class="btn btn-outline" data-ps-tirar>Remover</button></div>
          <div>${st.deptos.map((x) => `<button type="button" data-ps-dep="${esc(x)}" style="${chip(set.has(x))}">${esc(x)}</button>`).join("")}</div></div>`; }).join("")
        : `<div style="padding:18px;text-align:center;color:#64748b;border:1px dashed #cbd5e1;border-radius:10px;">Ninguém cadastrado ainda. Adicione os gerentes e diretores e marque as áreas de cada um.</div>`}
    </div>`;
    h.querySelector("[data-ps-ativo]").onchange = (e) => { c.ativo = e.target.checked; pintar(); };
    h.querySelector("[data-ps-novo]").onchange = (e) => { const v = e.target.value; if (!v) return; const op = e.target.selectedOptions[0]; D[v] = { nome: op.getAttribute("data-nome") || "", deptos: [] }; pintar(); };
    h.querySelectorAll("[data-ps-d]").forEach((box) => {
      const e = box.getAttribute("data-ps-d");
      box.querySelector("[data-ps-tirar]").onclick = () => { delete D[e]; pintar(); };
      box.querySelectorAll("[data-ps-dep]").forEach((b) => { b.onclick = () => { const x = b.getAttribute("data-ps-dep"); const L = D[e].deptos || (D[e].deptos = []); const i = L.indexOf(x); if (i >= 0) L.splice(i, 1); else L.push(x); pintar(); }; });
    });
    h.querySelector("[data-ps-salvar]").onclick = async (ev) => {
      ev.target.disabled = true;
      try { await api({ acao: "salvar", ativo: !!c.ativo, destinatarios: D }); st.msg = "Salvo."; } catch (e) { st.msg = ""; alert(e.message); }
      pintar();
    };
    h.querySelector("[data-ps-teste]").onclick = async (ev) => {
      ev.target.disabled = true; ev.target.textContent = "Enviando… (até 1 min)";
      try { const r = await api({ acao: "teste" }); st.msg = "Teste enviado para o seu e-mail (" + ((r.enviados || [])[0] || {}).areas + " áreas, " + r.previsoes + " previsões)."; } catch (e) { alert(e.message); }
      pintar();
    };
  }
  window.PainelSemanalConfig = { abrir };
  document.addEventListener("tabChanged", (e) => { if (e.detail === "compras-config") setTimeout(abrir, 50); });
})();
