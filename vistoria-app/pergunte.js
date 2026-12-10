/*
 * Pergunte ao Integra (11/12/2026): botão ✨ em todas as telas do app de gestão. A pessoa escreve uma dúvida e o
 * Claude (rota /api/pergunte) procura nas telas do Integra e do app, na Base de conhecimento e nos números das áreas
 * que o perfil dela libera no Integra (conferido no servidor: sem permissão, o número não sai).
 * A resposta vem em texto curto e, quando faz sentido, num relatório com tabelas que vira PDF aqui no aparelho (jsPDF).
 */
(function () {
  "use strict";
  const CHAVE = "pergunte-integra";
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const EXEMPLOS = ["Onde vejo as notificações de cobrança?", "Quantos lotes disponíveis temos por empreendimento?", "Como trocar a data de vencimento do cliente?", "Relatório em PDF das vendas deste ano"];
  const est = { aberto: false, ocupado: false, msgs: [], areas: null, restantes: null };
  try { const o = JSON.parse(sessionStorage.getItem(CHAVE) || "null"); if (o && Array.isArray(o.msgs)) est.msgs = o.msgs; } catch (e) {}
  const guardar = () => { try { sessionStorage.setItem(CHAVE, JSON.stringify({ msgs: est.msgs.slice(-30) })); } catch (e) {} };

  async function api(corpo) {
    const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 58000);
    try {
      const r = await fetch("/api/pergunte", { method: "POST", signal: ctl.signal, headers: Object.assign({ "Content-Type": "application/json" }, token ? { "X-Integra-Token": token } : {}), body: JSON.stringify(corpo) });
      let j = {}; try { j = await r.json(); } catch (e) {}
      if (!r.ok) throw new Error(j.erro || j.error || "Não consegui responder agora.");
      return j;
    } catch (e) {
      if (e && e.name === "AbortError") throw new Error("A resposta demorou demais. Tente uma pergunta mais simples.");
      throw e;
    } finally { clearTimeout(t); }
  }

  // Texto simples com listas "- " e **negrito**.
  const texto = (t) => esc(t).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").split("\n").map((l) => /^\s*[-•]\s+/.test(l) ? `<span class="pg-li">${l.replace(/^\s*[-•]\s+/, "")}</span>` : l).join("<br>").replace(/<\/span><br>/g, "</span>");
  function htmlRel(r, i) {
    if (!r) return "";
    const s = r.secoes.find((x) => x.colunas.length && x.linhas.length);
    const tab = s ? `<div class="pg-tab"><table><thead><tr>${s.colunas.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${s.linhas.slice(0, 8).map((l) => `<tr>${l.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>${s.linhas.length > 8 ? `<small>+ ${s.linhas.length - 8} linha(s) no PDF</small>` : ""}</div>` : "";
    return `<div class="pg-rel"><b>📄 ${esc(r.titulo)}</b>${tab}<button type="button" class="btn" data-pgpdf="${i}">Baixar PDF</button></div>`;
  }
  function htmlMsgs() {
    if (!est.msgs.length) {
      return `<div class="pg-msg ia">Olá! Pergunte sobre o Integra, o app, os processos ou os números da sua área. Eu só mostro o que o seu perfil no Integra libera.${est.areas ? `<br><small class="pg-areas">Números liberados para você: ${est.areas.length ? esc(est.areas.join(", ")) : "nenhum (só telas e processos)"}.</small>` : ""}</div>
        <div class="pg-ex">${EXEMPLOS.map((t) => `<button type="button" data-pgex="${esc(t)}">${esc(t)}</button>`).join("")}</div>`;
    }
    return est.msgs.map((m, i) => m.papel === "user" ? `<div class="pg-msg eu">${esc(m.texto)}</div>`
      : `<div class="pg-msg ia${m.erro ? " erro" : ""}">${texto(m.texto)}${htmlRel(m.relatorio, i)}${m.erro ? "" : `<div class="pg-acoes"><button type="button" data-pgcopiar="${i}">Copiar</button></div>`}</div>`).join("") +
      (est.ocupado ? `<div class="pg-msg ia pg-pensando">Procurando no Integra<span>.</span><span>.</span><span>.</span></div>` : "");
  }

  function pintar() {
    const raiz = document.getElementById("pg-folha");
    if (!raiz) return;
    const lista = raiz.querySelector("#pg-lista");
    lista.innerHTML = htmlMsgs();
    lista.scrollTop = lista.scrollHeight;
    raiz.querySelector("#pg-rest").textContent = est.restantes != null && est.restantes <= 10 ? `Restam ${est.restantes} perguntas hoje.` : "";
    raiz.querySelector("#pg-env").disabled = est.ocupado;
    raiz.querySelector("#pg-limpar").hidden = !est.msgs.length;
    lista.querySelectorAll("[data-pgex]").forEach((b) => { b.onclick = () => enviar(b.getAttribute("data-pgex")); });
    lista.querySelectorAll("[data-pgpdf]").forEach((b) => { b.onclick = () => pdf(est.msgs[Number(b.getAttribute("data-pgpdf"))], b); });
    lista.querySelectorAll("[data-pgcopiar]").forEach((b) => {
      b.onclick = () => { const m = est.msgs[Number(b.getAttribute("data-pgcopiar"))]; if (navigator.clipboard) navigator.clipboard.writeText(m.texto).then(() => { b.textContent = "Copiado ✓"; }, () => {}); };
    });
  }

  async function enviar(t) {
    t = String(t || "").trim();
    if (!t || est.ocupado) return;
    const hist = est.msgs.filter((m) => !m.erro).slice(-8).map((m) => ({ papel: m.papel, texto: m.texto }));
    est.msgs.push({ papel: "user", texto: t.slice(0, 1500) });
    est.ocupado = true; guardar(); pintar();
    const txt = document.getElementById("pg-txt"); if (txt) { txt.value = ""; txt.style.height = ""; }
    try {
      const o = await api({ pergunta: t, historico: hist });
      est.msgs.push({ papel: "assistant", texto: o.resposta || "", relatorio: o.relatorio || null, pergunta: t, em: new Date().toISOString() });
      if (o.restantes != null) est.restantes = o.restantes;
    } catch (e) { est.msgs.push({ papel: "assistant", texto: (e && e.message) || "Não consegui responder agora.", erro: true }); }
    est.ocupado = false; guardar(); pintar();
  }

  /* ---------- PDF (jsPDF + autotable, os mesmos do Integra, carregados só quando pedir) ---------- */
  const carregar = (src) => new Promise((ok, erro) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => erro(new Error("Não consegui carregar o gerador de PDF. Verifique a internet.")); document.head.appendChild(s); });
  async function jsPdf() {
    if (!(window.jspdf && window.jspdf.jsPDF)) await carregar("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
    const J = window.jspdf.jsPDF;
    if (!(J.API && J.API.autoTable)) await carregar("https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.31/jspdf.plugin.autotable.min.js");
    return J;
  }
  async function pdf(m, b) {
    if (!m || !m.relatorio) return;
    const rot = b.textContent; b.disabled = true; b.textContent = "Gerando PDF…";
    try {
      const J = await jsPdf();
      const doc = new J({ unit: "pt", format: "a4" });
      const W = doc.internal.pageSize.getWidth(), M = 40, verde = [16, 84, 54];
      const u = (window.IntegraCelular && window.IntegraCelular.usuario && window.IntegraCelular.usuario()) || {};
      const quando = new Date(m.em || Date.now()).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
      doc.setFillColor(...verde); doc.rect(0, 0, W, 56, "F");
      doc.setTextColor(255); doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.text(m.relatorio.titulo, M, 34, { maxWidth: W - 2 * M });
      doc.setTextColor(100); doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
      doc.text("Moura Leite · Pergunte ao Integra · " + quando + (u.email ? " · " + u.email : ""), M, 72);
      let y = 90;
      const paragrafo = (t, tam, cor, negrito) => {
        doc.setFont("helvetica", negrito ? "bold" : "normal"); doc.setFontSize(tam); doc.setTextColor(...cor);
        doc.splitTextToSize(String(t || ""), W - 2 * M).forEach((l) => { if (y > 790) { doc.addPage(); y = 50; } doc.text(l, M, y); y += tam * 1.35; });
      };
      if (m.pergunta) { paragrafo("Pergunta: " + m.pergunta, 9.5, [71, 85, 105]); y += 4; }
      paragrafo(m.texto.replace(/\*\*/g, ""), 10.5, [15, 23, 42]); y += 8;
      m.relatorio.secoes.forEach((s) => {
        if (y > 740) { doc.addPage(); y = 50; }
        if (s.titulo) { paragrafo(s.titulo, 12, verde, true); y += 2; }
        if (s.texto) { paragrafo(s.texto, 10, [51, 65, 85]); y += 4; }
        if (s.colunas.length && s.linhas.length) {
          doc.autoTable({ startY: y, head: [s.colunas], body: s.linhas, margin: { left: M, right: M }, styles: { fontSize: 8.5, cellPadding: 4 }, headStyles: { fillColor: verde }, alternateRowStyles: { fillColor: [241, 245, 249] } });
          y = doc.lastAutoTable.finalY + 16;
        }
      });
      const n = doc.internal.getNumberOfPages();
      for (let p = 1; p <= n; p++) { doc.setPage(p); doc.setFontSize(7.5); doc.setTextColor(140); doc.text("Gerado por IA (Claude) com os dados que o seu perfil do Integra libera. Confira antes de repassar. Página " + p + " de " + n, M, 820); }
      const nome = "relatorio-" + m.relatorio.titulo.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) + ".pdf";
      doc.save(nome || "relatorio.pdf");
      b.textContent = "PDF baixado ✓";
    } catch (e) { alert((e && e.message) || "Não consegui gerar o PDF."); b.textContent = rot; }
    b.disabled = false;
  }

  function abrir() {
    if (document.getElementById("pg-folha")) return;
    const el = document.createElement("div");
    el.id = "pg-folha"; el.className = "pg-folha";
    el.innerHTML = `<div class="pg-cab"><b>✨ Pergunte ao Integra</b><button type="button" id="pg-limpar" class="pg-limpar">Nova conversa</button><button type="button" id="pg-fechar" class="pg-fechar" aria-label="Fechar">✕</button></div>
      <div class="pg-lista" id="pg-lista"></div>
      <form class="pg-form" id="pg-form"><textarea id="pg-txt" rows="1" maxlength="1500" placeholder="Escreva a sua dúvida"></textarea><button type="submit" class="btn" id="pg-env" aria-label="Enviar">➤</button></form>
      <p class="pg-nota">Resposta por IA (Claude), com os dados que o seu perfil do Integra libera. Pode errar: confira antes de repassar. <span id="pg-rest"></span></p>`;
    document.body.appendChild(el);
    document.body.classList.add("pg-aberto");
    const txt = el.querySelector("#pg-txt");
    el.querySelector("#pg-fechar").onclick = fechar;
    el.querySelector("#pg-limpar").onclick = () => { if (est.ocupado) return; est.msgs = []; guardar(); pintar(); };
    el.querySelector("#pg-form").onsubmit = (e) => { e.preventDefault(); enviar(txt.value); };
    txt.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar(txt.value); } };
    txt.oninput = () => { txt.style.height = ""; txt.style.height = Math.min(txt.scrollHeight, 120) + "px"; };
    pintar();
    if (!est.areas) api({ acao: "areas" }).then((o) => { est.areas = o.areas || []; if (o.limite != null) est.restantes = Math.max(0, o.limite - (o.usadas || 0)); pintar(); }).catch(() => {});
  }
  function fechar() { const el = document.getElementById("pg-folha"); if (el) el.remove(); document.body.classList.remove("pg-aberto"); }

  window.IntegraCelularPergunte = { abrir, fechar };
})();
