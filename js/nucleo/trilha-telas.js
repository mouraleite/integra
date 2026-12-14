/* 14/12/2026: Ctrl+F5 volta exatamente onde a pessoa estava.
   Guarda (nesta aba do navegador) os cliques de navegação dentro da tela aberta: abas, sub-abas, abas da ficha,
   "Renegociar Dívida", "Simular Distrato". Depois do F5, o app.js reabre a tela e a ficha e chama
   TrilhaTelas.reproduzir(), que repete esses cliques na ordem, por baixo da capa "Abrindo o Integra…".
   Só entram elementos de navegação (nunca botões de ação como gravar, gerar, enviar). */
(function () {
  "use strict";
  const CHAVE = "crm_trilha";
  const MAX = 14;
  const NAV = [
    '[role="tab"]', ".ml-tab", ".customer-tab-btn", ".ficha-tab-btn", ".operator-tab-btn",
    "#btn-renegotiate-page", "#btn-distrato-page",
    ".cdash-seg button", ".cdash-card[data-grupo]", ".cdash-mes[data-mes]"
  ].join(",");
  const ESTADO = /^(active|on|sel|selected|is-active|ativo|is-on|current|is-selected)$/;
  let reproduzindo = false;

  const ler = () => { try { return JSON.parse(sessionStorage.getItem(CHAVE) || "null"); } catch (e) { return null; } };
  const gravar = (t) => { try { sessionStorage.setItem(CHAVE, JSON.stringify(t)); } catch (e) {} };
  const telaAtual = () => { try { return (JSON.parse(sessionStorage.getItem("crm_ultima_tela") || "null") || {}).tab || ""; } catch (e) { return ""; } };
  const fichaAtual = () => { try { return String((JSON.parse(sessionStorage.getItem("crm_ficha_aberta") || "null") || {}).c || ""); } catch (e) { return ""; } };
  const visivel = (el) => !!(el && el.isConnected && el.offsetParent !== null && !el.disabled);
  const texto = (el) => String(el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80);
  const classes = (el) => [...el.classList].filter((c) => !ESTADO.test(c));
  const dados = (el) => { const d = {}; [...el.attributes].forEach((a) => { if (/^data-/.test(a.name) && a.value.length < 80) d[a.name] = a.value; }); return d; };
  const ancId = (el) => { const a = el.parentElement && el.parentElement.closest("[id]"); return a ? a.id : ""; };

  function localizador(el) {
    if (el.id) return { id: el.id };
    return { tag: el.tagName.toLowerCase(), cls: classes(el), txt: texto(el), data: dados(el), anc: ancId(el) };
  }
  // Mesma "barra de abas": só o último clique dela conta.
  function grupo(el) {
    const pai = el.parentElement;
    return ancId(el) + "|" + (pai ? pai.tagName + "." + classes(pai).join(".") : "");
  }

  function achar(loc) {
    if (loc.id) { const el = document.getElementById(loc.id); return visivel(el) ? el : null; }
    const raiz = (loc.anc && document.getElementById(loc.anc)) || document;
    const sel = loc.tag + (loc.cls || []).map((c) => "." + CSS.escape(c)).join("");
    let cand = [];
    try { cand = [...raiz.querySelectorAll(sel)].filter(visivel); } catch (e) { return null; }
    const dataIgual = (el) => Object.keys(loc.data || {}).every((k) => el.getAttribute(k) === loc.data[k]);
    return cand.find((el) => dataIgual(el) && texto(el) === loc.txt)
      || (Object.keys(loc.data || {}).length ? cand.find(dataIgual) : null)
      || cand.find((el) => texto(el) === loc.txt) || null;
  }

  document.addEventListener("click", (ev) => {
    if (reproduzindo || !ev.isTrusted) return;
    const el = ev.target && ev.target.closest && ev.target.closest(NAV);
    if (!el || el.closest(".sidebar") || el.closest("#login-modal-overlay")) return;
    const tela = telaAtual(), ficha = fichaAtual();
    let t = ler();
    if (!t || t.tela !== tela || String(t.ficha || "") !== ficha) t = { tela, ficha, passos: [] };
    const g = grupo(el);
    t.passos = t.passos.filter((p) => p.g !== g);
    t.passos.push({ g, loc: localizador(el) });
    if (t.passos.length > MAX) t.passos = t.passos.slice(-MAX);
    gravar(t);
  }, true);

  // Lido no carregamento, antes de qualquer tela mudar o sessionStorage.
  const salva = ler();

  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  async function reproduzir() {
    const t = salva;
    if (!t || !t.passos || !t.passos.length) return;
    if (t.tela !== telaAtual() || String(t.ficha || "") !== fichaAtual()) return;
    reproduzindo = true;
    const fim = Date.now() + 20000;
    try {
      for (const p of t.passos) {
        let el = null;
        const ate = Math.min(fim, Date.now() + 5000);
        while (!(el = achar(p.loc)) && Date.now() < ate) await espera(150);
        if (!el) continue;
        try { el.click(); } catch (e) {}
        await espera(350);
        if (Date.now() > fim) break;
      }
    } finally {
      reproduzindo = false;
      gravar(t); // os cliques repetidos não mudam a trilha
    }
  }

  window.TrilhaTelas = { reproduzir, temPassos: () => !!(salva && salva.passos && salva.passos.length) };
})();
