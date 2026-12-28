/* Parceiros e sócios › Portal do parceiro › Painel do parceiro.
   15/12/2026: o Integra mostra A MESMA TELA do app (vistoria-app/parceiros.js), para o parceiro não se perder entre
   o celular e o computador: mesmos tópicos, nomes, cartões, cores e textos. Este arquivo só:
   - carrega as peças do app (padrao.js, graficos.js, parceiros.js) e o estilo do app (app.css) restrito a .ppn-app;
   - põe em cima a barra do Integra: abas dos grupos do app, "Ver como o parceiro vê" (administrador) e Atualizar;
   - ajusta a tela larga (conteúdo centralizado, grupos do Início lado a lado), em css/style.css (.ppn-app).
   Tudo vem pronto do /api/parceiro (contas no servidor, lib/parceiro-core.js). Nada de cliente (nome/CPF) na tela. */
(function () {
  "use strict";

  const S = { host: null, sel: "", simular: false, pronto: null };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  // Grupos do app (vistoria-app/parceiros.js › htmlInicio): mesmo ícone e mesma cor.
  const GR = { "Documentos": ["📁", "#0f766e"], "Comercial": ["🏷️", "#16a34a"], "Financeiro": ["💰", "#0891b2"], "Marketing e comercial": ["🎯", "#d97706"], "Obra": ["🏗️", "#7c3aed"], "Relatórios": ["📑", "#475569"], "Administração": ["🔐", "#64748b"] };
  const P = () => window.IntegraCelularParceiros;

  /* ---------- peças do app ---------- */
  function script(src) {
    return new Promise((ok, falha) => {
      const ja = document.querySelector(`script[data-ppn-app="${src}"]`);
      if (ja) { if (ja.dataset.ok) return ok(); ja.addEventListener("load", () => ok()); ja.addEventListener("error", () => falha(new Error("Não carregou " + src))); return; }
      const s = document.createElement("script");
      s.src = src; s.async = false; s.setAttribute("data-ppn-app", src);
      s.onload = () => { s.dataset.ok = "1"; ok(); }; s.onerror = () => { s.remove(); falha(new Error("Não carregou " + src)); };
      document.head.appendChild(s);
    });
  }
  // Base do app (o <style> do vistoria-app/index.html) que o painel usa.
  const BASE_APP = `:root { --verde: #105436; --verde2: #1b8253; --claro: #e7f6ee; --texto: #0f172a; --suave: #64748b; --borda: #e2e8f0; --fundo: #f4f7f5; --laranja: #d97706; --roxo: #7c3aed; }
    * { box-sizing: border-box; }
    body { color: var(--texto); font-family: "Segoe UI", Roboto, Arial, sans-serif; font-size: 16px; line-height: normal; }
    .grupo { margin: 16px 2px 6px; font-size: 0.75rem; font-weight: 800; color: var(--verde); text-transform: uppercase; letter-spacing: 0.03em; }
    .card { background: #fff; border: 1px solid var(--borda); border-radius: 12px; padding: 12px 14px; margin-bottom: 10px; box-shadow: none; }
    .btn { display: inline-flex; align-items: center; justify-content: center; height: 40px; padding: 0 16px; border-radius: 10px; border: 0; background: var(--verde); color: #fff; font-weight: 700; font-size: 0.92rem; text-decoration: none; cursor: pointer; }
    .selo { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 0.75rem; font-weight: 700; }
    .vazio, .aviso { text-align: center; color: var(--suave); padding: 36px 12px; font-size: 0.92rem; }
    .aviso b { color: var(--texto); display: block; margin-bottom: 6px; font-size: 1rem; }
    .erro { color: #b91c1c; font-size: 0.85rem; margin-top: 14px; white-space: pre-wrap; }
    .carregando { text-align: center; padding: 40px 0; color: var(--suave); }
    .giro { width: 28px; height: 28px; border: 3px solid var(--claro); border-top-color: var(--verde2); border-radius: 50%; margin: 0 auto 10px; animation: g 0.8s linear infinite; }
    @keyframes g { to { transform: rotate(360deg); } }
    button { cursor: pointer; font-family: inherit; }`;
  /** Põe um seletor do app dentro de .ppn-app (":root", "html" e "body" viram o próprio .ppn-app). */
  function escopo(sel) {
    const partes = []; let nivel = 0, ini = 0;
    for (let i = 0; i < sel.length; i++) {
      const c = sel[i];
      if (c === "(" || c === "[") nivel++;
      else if (c === ")" || c === "]") nivel--;
      else if (c === "," && !nivel) { partes.push(sel.slice(ini, i)); ini = i + 1; }
    }
    partes.push(sel.slice(ini));
    return partes.map((x) => {
      const t = x.trim();
      const m = /^(:root|html|body)\b\s*(.*)$/.exec(t);
      if (m) return m[2] ? ".ppn-app " + m[2] : ".ppn-app";
      return ".ppn-app " + t;
    }).join(", ");
  }
  function regras(lista) {
    let out = "";
    for (const r of lista) {
      if (r.type === 1) out += escopo(r.selectorText) + " {" + r.style.cssText + "}\n";
      else if (r.type === 4) out += "@media " + r.media.mediaText + " {\n" + regras(r.cssRules) + "}\n";
      else if (r.type === 12) out += "@supports " + r.conditionText + " {\n" + regras(r.cssRules) + "}\n";
      else if (r.type !== 3) out += r.cssText + "\n"; // @keyframes: como estão
    }
    return out;
  }
  async function estiloApp() {
    if (document.getElementById("ppn-app-css")) return;
    const r = await fetch("/vistoria-app/app.css", { cache: "no-cache" });
    if (!r.ok) throw new Error("Não carregou o estilo do app (" + r.status + ")");
    const folha = new CSSStyleSheet();
    folha.replaceSync(BASE_APP + "\n" + (await r.text()));
    const st = document.createElement("style");
    st.id = "ppn-app-css";
    st.textContent = regras(folha.cssRules);
    // Antes do style.css do Integra: os ajustes de tela larga (.ppn-app em style.css) vencem no empate.
    const primeiro = document.head.querySelector('link[rel="stylesheet"]');
    if (primeiro) document.head.insertBefore(st, primeiro); else document.head.appendChild(st);
  }
  function prontoApp() {
    if (!S.pronto) {
      S.pronto = Promise.all([estiloApp(), script("/vistoria-app/padrao.js").then(() => script("/vistoria-app/graficos.js")).then(() => script("/vistoria-app/parceiros.js?v=788234b39e"))])
        .catch((e) => { S.pronto = null; throw e; });
    }
    return S.pronto;
  }

  /* ---------- barra do Integra (fora da tela do app) ---------- */
  function pintarBarra(est) {
    const barra = S.host && S.host.querySelector(".ppn-app-barra");
    if (!barra) return;
    const atual = (est.dados || {})[est.sel] || {}, d = atual.d;
    const ts = d ? P().topicos(d) : [];
    const grupos = [];
    ts.forEach((t) => { if (grupos.indexOf(t.grupo) < 0) grupos.push(t.grupo); });
    const tA = est.aba !== "inicio" && ts.find((x) => x.id === est.aba), g0 = tA ? tA.grupo : "";
    const admin = !!(est.eu && est.eu.admin && est.eu.tipo === "interno");
    barra.innerHTML = `<nav class="ppn-app-abas" role="tablist">
        <button type="button" class="ppn-app-aba${!g0 ? " on" : ""}" data-ppn-grupo="" ${d ? "" : "disabled"}><span>🏠</span>Início</button>
        ${grupos.map((g) => { const c = GR[g] || ["•", "#105436"]; return `<button type="button" class="ppn-app-aba${g === g0 ? " on" : ""}" style="--cor:${c[1]}" data-ppn-grupo="${esc(g)}"><span>${c[0]}</span>${esc(g)}</button>`; }).join("")}
      </nav>
      <span class="ppn-app-dir">
        ${admin ? `<label class="ppn-app-sim${S.simular ? " on" : ""}" title="Esconde os tópicos desligados na visibilidade desta parceria"><input type="checkbox" data-ppn-sim ${S.simular ? "checked" : ""}> Ver como o parceiro vê</label>` : ""}
      </span>`;
    barra.querySelectorAll("[data-ppn-grupo]").forEach((b) => { b.onclick = () => {
      const g = b.getAttribute("data-ppn-grupo");
      if (!g) { est.aba = "inicio"; P().pintar(); return; }
      const t = ts.find((x) => x.grupo === g);
      if (t) P().irTopico(t.id, est.aba !== "inicio");
    }; });
    const sim = barra.querySelector("[data-ppn-sim]");
    if (sim) sim.onchange = () => { S.simular = sim.checked; est.opts.simular = S.simular; est.aba = "inicio"; P().pintar(); };
    S.host.querySelector(".ppn-app").classList.toggle("em-inicio", est.aba === "inicio");
  }

  /** Desenha o painel da parceria em rootEl (chamado pelo Portal do parceiro a cada render). */
  async function render(rootEl, parceriaId) {
    if (!rootEl) return;
    const id = String(parceriaId || "");
    if (!rootEl.querySelector(".ppn-app-corpo")) {
      rootEl.innerHTML = `<div class="ppn-app"><div class="ppn-app-barra"></div><div class="ppn-app-corpo"><div class="carregando"><div class="giro"></div>Abrindo o painel do parceiro…</div></div></div>`;
    }
    S.host = rootEl;
    try { await prontoApp(); } catch (e) {
      const c = rootEl.querySelector(".ppn-app-corpo");
      if (c) c.innerHTML = `<div class="aviso"><b>Não foi possível abrir o painel</b>${esc(e.message)}</div>`;
      return;
    }
    if (S.host !== rootEl || !P()) return;
    const est = P()._est, corpo = rootEl.querySelector(".ppn-app-corpo");
    if (id !== S.sel) {
      S.sel = id;
      Object.assign(est, { sel: id, aba: "inicio", espEmp: "", espLote: "", grupoAberto: "", filtroRasc: null, acessos: null, msgAcesso: "" });
    }
    P().abrir(corpo, { simular: S.simular, aoPintar: pintarBarra, aoSairSimulacao: () => { S.simular = false; est.opts.simular = false; P().pintar(); } });
    const a = est.dados[est.sel] || {};
    if (est.eu && est.sel && !a.d && !a.carregando && !a.erro) P().carregarResumo(false);
  }

  window.PortalPainelApp = { render, _S: S };
})();
