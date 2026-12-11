/* 11/12/2026: mapas dos empreendimentos no Supabase (bucket "arquivos"), mapa geral e mapa por quadra.
   Organização:
     mapas/<id>/geral.<ext>         mapa do empreendimento todo (mais de um: geral-2, geral-3…)
     mapas/<id>/quadra-<Q>.<ext>    mapa da quadra Q (A, B, A18…)
     mapas/<id>.pdf                 legado (planta antiga): vale como geral quando não há mapas/<id>/geral.*
   Configurações › Projeto Urbanístico: lista por empreendimento, envio do mapa geral e "Importar pasta de mapas"
   (a pasta MAPAS EMPREENDIMENTOS: uma subpasta por empreendimento, com o ID no começo do nome).
   Usado na ficha do cliente › Vizinhos (js/nucleo/app.js, renderVizinhosTab). O app do cliente lê pelo servidor
   (api/_lib/cliente.js, acao "mapas"). Substitui window.loadMapaList, window.deleteMapa e window.mapaPlantaEnviar
   (js/nucleo/app.js); carregado depois do app.js. */
(function (raiz, fabrica) {
  const M = fabrica();
  if (typeof module === "object" && module.exports) module.exports = M;
  if (raiz) raiz.MapasEmp = M;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";
  const EXT = ["pdf", "jpg", "jpeg", "png"];
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // Quadra normalizada: maiúsculas e sem zero à esquerda ("01" → "1", "A01" → "A1").
  const normQ = (q) => String(q || "").toUpperCase().replace(/^([A-Z]*)0+(\d)/, "$1$2");
  const semAcento = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "");

  // "14100 - BOTUCATU_PARQUE CIDADE/MAPA QUADRA A_PARQUE CIDADE.pdf" → { id: "14100", tipo: "quadra", quadra: "A", ext: "pdf" }
  function lerCaminho(caminho) {
    const partes = String(caminho || "").split("/").filter(Boolean);
    const arquivo = partes[partes.length - 1] || "";
    const pastas = partes.slice(0, -1);
    const sub = pastas.length > 1 ? pastas[pastas.length - 1] : (pastas[0] || "");
    const ext = (arquivo.match(/\.([A-Za-z0-9]+)$/) || [])[1];
    const r = { caminho, arquivo, pasta: sub, id: "", tipo: "ignorar", quadra: "", ext: ext ? ext.toLowerCase() : "" };
    if (!r.ext || EXT.indexOf(r.ext) < 0) return r;
    let m = null;
    for (let i = pastas.length - 1; i >= 0 && !m; i--) m = String(pastas[i]).trim().match(/^(\d{4,5})(?!\d)/);
    if (!m) m = semAcento(arquivo).match(/(?:^|[^\d])(\d{5})(?!\d)/);
    r.id = m ? m[1] : "";
    const base = semAcento(arquivo.replace(/\.[^.]+$/, "")).toUpperCase();
    const q = base.match(/\bQUADRA[\s_\-]*([A-Z]{1,2}\d{0,3}|\d{1,3})(?=$|[\s_\-.,])/);
    if (q) { r.tipo = "quadra"; r.quadra = normQ(q[1]); } else r.tipo = "geral";
    return r;
  }
  // Quadra do lote: "B-29" → B, "A18-429" → A18, "14100 - B-29" → B.
  function quadraDoLote(unidade) {
    let u = semAcento(unidade).toUpperCase().trim();
    u = u.replace(/^\d{4,5}\s*-\s*/, "");
    const m = u.match(/^([A-Z]{1,2}\d{0,3}|\d{1,3})\s*[-\s/]\s*\d/) || u.match(/^QUADRA\s*([A-Z0-9]{1,4})/);
    return m ? normQ(m[1]) : "";
  }

  // ---------------- navegador ----------------
  const FC = () => (typeof window !== "undefined" && window.firebaseCollections) || null;
  const ST = () => (typeof window !== "undefined" && window.firebaseStorage) || null;
  const ordQ = (a, b) => a.localeCompare(b, "pt-BR", { numeric: true });

  // { geral: [{ nome, caminho, url }], quadras: { A: { nome, caminho, url } } }
  async function mapasDoEmpreendimento(id) {
    const out = { geral: [], quadras: {} };
    const F = FC(), S = ST(); if (!F || !S || !id) return out;
    try {
      const res = await F.listAll(F.ref(S, "mapas/" + id));
      for (const it of res.items || []) {
        const nome = String(it.name || "");
        const url = await F.getDownloadURL(it).catch(() => "");
        if (!url) continue;
        const q = nome.match(/^quadra-([^.]+)\./i);
        if (q) out.quadras[normQ(q[1])] = { nome, caminho: it.fullPath, url };
        else if (/^geral/i.test(nome)) out.geral.push({ nome, caminho: it.fullPath, url });
      }
      out.geral.sort((a, b) => ordQ(a.nome, b.nome));
    } catch (e) { /* pasta vazia */ }
    if (!out.geral.length) {
      try { const r = F.ref(S, "mapas/" + id + ".pdf"); await F.getMetadata(r); out.geral.push({ nome: id + ".pdf", caminho: r.fullPath, url: await F.getDownloadURL(r), legado: true }); } catch (e) { /* sem legado */ }
    }
    return out;
  }

  async function centros() {
    try { if (typeof window.mapaPlantaCarregarCentros === "function") return await window.mapaPlantaCarregarCentros(); } catch (e) {}
    return window._mapaPlantaCentros || [];
  }
  const nomeCentro = (id) => { const c = (window._mapaPlantaCentros || []).find((x) => String(x.id) === String(id)); return c ? c.name : ""; };
  const status = (cor, txt) => { const d = document.getElementById("mapa-upload-status"); if (d) { d.style.color = cor; d.innerHTML = txt; } };

  // Lista da tela: uma linha por empreendimento.
  async function loadMapaList() {
    const body = document.getElementById("mapa-list-body"); if (!body) return;
    const F = FC(), S = ST();
    const linha = (h, cor) => { body.innerHTML = `<tr><td colspan="4" class="is-center"${cor ? ` style="color:${cor}"` : ""}>${h}</td></tr>`; };
    if (!F || !S) return linha("O armazenamento não está disponível.", "#b91c1c");
    await centros();
    try {
      const res = await F.listAll(F.ref(S, "mapas"));
      const ids = new Set();
      (res.prefixes || []).forEach((p) => { if (/^\d+$/.test(p.name)) ids.add(p.name); });
      (res.items || []).forEach((i) => { const m = String(i.name).match(/^(\d+)\.pdf$/i); if (m) ids.add(m[1]); });
      if (!ids.size) return linha("Nenhum mapa carregado. Use “Importar pasta de mapas”.");
      const L = [...ids].sort((a, b) => Number(a) - Number(b));
      const dados = await Promise.all(L.map(async (id) => ({ id, m: await mapasDoEmpreendimento(id) })));
      window._mapasEmp = {};
      body.innerHTML = dados.map(({ id, m }) => {
        window._mapasEmp[id] = m;
        const qs = Object.keys(m.quadras).sort(ordQ);
        const geral = m.geral.length ? `<button type="button" class="btn btn-outline btn-sm" onclick="MapasEmp.ver('${esc(id)}','geral',0)">🗺️ Geral${m.geral.length > 1 ? " (" + m.geral.length + ")" : ""}</button>` : `<span style="color:#94a3b8">sem mapa geral</span>`;
        const sel = qs.length ? `<select class="form-control" style="width:auto;display:inline-block;height:30px;padding:2px 6px;font-size:.8rem" onchange="if(this.value)MapasEmp.ver('${esc(id)}','quadra',this.value);this.value=''"><option value="">Quadras (${qs.length}): ${esc(qs.join(", ")).slice(0, 60)}</option>${qs.map((q) => `<option value="${esc(q)}">Quadra ${esc(q)}</option>`).join("")}</select>` : "";
        return `<tr><td><strong>${esc(id)}</strong></td><td class="cc-nome" title="${esc(nomeCentro(id))}">${esc(nomeCentro(id) || "—")}</td>
          <td class="is-center" style="white-space:nowrap">${geral} ${sel}</td>
          <td class="kmz-acoes"><button type="button" class="tvig-ico is-danger" title="Excluir os mapas" onclick="window.deleteMapa('${esc(id)}')"><i data-lucide="trash-2" style="width:15px;height:15px"></i></button></td></tr>`;
      }).join("");
      const th = document.querySelector("#tab-upload-mapa thead th:nth-child(3)"); if (th) th.textContent = "Mapas";
      if (window.lucide) window.lucide.createIcons();
    } catch (e) { linha("Erro ao carregar a lista: " + esc(e && e.message), "#b91c1c"); }
  }
  function ver(id, tipo, q) {
    const m = (window._mapasEmp || {})[id]; if (!m) return;
    const x = tipo === "geral" ? m.geral[Number(q) || 0] : m.quadras[q];
    if (x && x.url && typeof window.showProjectMap === "function") window.showProjectMap(x.url);
  }

  // Envio manual (botão "Enviar projeto"): grava como mapa geral.
  async function mapaPlantaEnviar(empId, file) {
    if (!empId) { status("var(--color-danger)", "Selecione o centro de custo."); return false; }
    if (!file) { status("var(--color-danger)", "Selecione um arquivo PDF."); return false; }
    const ext = (String(file.name).match(/\.([A-Za-z0-9]+)$/) || [])[1];
    if (!ext || EXT.indexOf(ext.toLowerCase()) < 0) { status("var(--color-danger)", "O arquivo precisa ser PDF, JPG ou PNG."); return false; }
    const F = FC(), S = ST(); if (!F || !S) { status("var(--color-danger)", "O armazenamento não está disponível."); return false; }
    status("var(--color-primary)", "Enviando o mapa de " + esc(empId) + "…");
    await F.uploadBytes(F.ref(S, "mapas/" + empId + "/geral." + ext.toLowerCase()), file);
    status("#105436", "Mapa geral de " + esc(empId) + " enviado.");
    await loadMapaList();
    return true;
  }

  async function deleteMapa(empId) {
    const msg = "Remover todos os mapas (geral e quadras) de " + empId + (nomeCentro(empId) ? " - " + nomeCentro(empId) : "") + "?";
    const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(msg) : confirm(msg);
    if (!ok) return;
    const F = FC(), S = ST(); if (!F || !S) return;
    try {
      const res = await F.listAll(F.ref(S, "mapas/" + empId)).catch(() => ({ items: [] }));
      for (const it of res.items || []) await F.deleteObject(it);
      try { await F.deleteObject(F.ref(S, "mapas/" + empId + ".pdf")); } catch (e) { /* sem legado */ }
      await loadMapaList();
    } catch (e) { alert("Erro ao remover: " + e.message); }
  }

  // ---------------- importar a pasta ----------------
  let imp = null; // { itens: [lerCaminho + file], semId: { pasta: id|"" } }
  function importarPasta(input) {
    const files = [...((input && input.files) || [])];
    if (!files.length) return;
    const itens = files.map((f) => Object.assign(lerCaminho(f.webkitRelativePath || f.name), { file: f }));
    const semId = {};
    itens.forEach((x) => { if (x.tipo !== "ignorar" && !x.id) semId[x.pasta || "(raiz)"] = ""; });
    imp = { itens, semId, enviando: false };
    centros().then(desenharPrevia);
    desenharPrevia();
    if (input) input.value = "";
  }
  function plano() {
    if (!imp) return [];
    const L = [];
    const usados = {};
    imp.itens.forEach((x) => {
      if (x.tipo === "ignorar") return;
      const id = x.id || imp.semId[x.pasta || "(raiz)"] || "";
      if (!id) return;
      let destino;
      if (x.tipo === "quadra") destino = "mapas/" + id + "/quadra-" + x.quadra + "." + x.ext;
      else { const k = id + "|geral"; usados[k] = (usados[k] || 0) + 1; destino = "mapas/" + id + "/geral" + (usados[k] > 1 ? "-" + usados[k] : "") + "." + x.ext; }
      L.push({ x, id, destino });
    });
    return L;
  }
  function desenharPrevia() {
    const box = document.getElementById("mapa-import-box"); if (!box || !imp) return;
    const P = plano();
    const porId = {};
    P.forEach((p) => { (porId[p.id] = porId[p.id] || { geral: 0, quadras: [] }); if (p.x.tipo === "quadra") porId[p.id].quadras.push(p.x.quadra); else porId[p.id].geral++; });
    const ign = imp.itens.filter((x) => x.tipo === "ignorar");
    const opts = (sel) => `<option value="">Pular</option>` + (window._mapaPlantaCentros || []).map((c) => `<option value="${esc(c.id)}"${String(sel) === String(c.id) ? " selected" : ""}>${esc(c.id + " - " + c.name)}</option>`).join("");
    const semId = Object.keys(imp.semId);
    box.innerHTML = `<div style="border:1px solid #bbf7d0;background:#f0fdf4;border-radius:10px;padding:12px;margin:10px 0">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><b>📂 Prévia da importação: ${P.length} arquivo(s) em ${Object.keys(porId).length} empreendimento(s)</b>
        <span><button type="button" class="btn btn-primary btn-sm" id="mapa-imp-enviar" ${P.length && !imp.enviando ? "" : "disabled"}>Enviar ${P.length} arquivo(s)</button>
        <button type="button" class="btn btn-outline btn-sm" id="mapa-imp-cancelar" ${imp.enviando ? "disabled" : ""}>Cancelar</button></span></div>
      <div id="mapa-imp-prog" style="font-size:.85rem;margin-top:6px"></div>
      <table class="cc-table" style="margin-top:8px"><thead><tr><th>ID</th><th>Centro de custo</th><th>Mapa geral</th><th>Quadras</th></tr></thead><tbody>
      ${Object.keys(porId).sort((a, b) => Number(a) - Number(b)).map((id) => `<tr><td><b>${esc(id)}</b></td><td>${esc(nomeCentro(id) || "⚠️ ID não encontrado nos centros de custo")}</td><td class="is-center">${porId[id].geral || "—"}</td><td>${esc(porId[id].quadras.sort(ordQ).join(", ") || "—")}</td></tr>`).join("")}
      </tbody></table>
      ${semId.length ? `<div style="margin-top:10px"><b>Pastas sem ID</b> <span style="font-size:.82rem;color:#64748b">(escolha o centro de custo ou deixe “Pular”)</span>
        ${semId.map((p) => `<div style="display:flex;gap:8px;align-items:center;margin-top:6px;flex-wrap:wrap"><span style="min-width:260px">📁 ${esc(p)} <small style="color:#64748b">(${imp.itens.filter((x) => (x.pasta || "(raiz)") === p && x.tipo !== "ignorar").length} arquivo(s))</small></span>
          <select class="form-control" data-mapa-semid="${esc(p)}" style="width:auto;max-width:420px">${opts(imp.semId[p])}</select></div>`).join("")}</div>` : ""}
      ${ign.length ? `<div style="margin-top:10px;font-size:.82rem;color:#64748b">Ignorados (não são PDF/JPG/PNG): ${esc(ign.map((x) => x.arquivo).join(", "))}</div>` : ""}
    </div>`;
    box.querySelectorAll("[data-mapa-semid]").forEach((s) => { s.onchange = () => { imp.semId[s.getAttribute("data-mapa-semid")] = s.value; desenharPrevia(); }; });
    const c = document.getElementById("mapa-imp-cancelar"); if (c) c.onclick = () => { imp = null; box.innerHTML = ""; };
    const e = document.getElementById("mapa-imp-enviar"); if (e) e.onclick = importarEnviar;
  }
  async function importarEnviar() {
    const F = FC(), S = ST(); if (!F || !S || !imp) return;
    const P = plano(); if (!P.length) return;
    imp.enviando = true; desenharPrevia();
    let ok = 0, i = 0; const falhas = [];
    const prog = () => { const d = document.getElementById("mapa-imp-prog"); if (d) d.innerHTML = `Enviando… ${ok + falhas.length} de ${P.length}` + (falhas.length ? ` · <span style="color:#b91c1c">${falhas.length} falha(s)</span>` : ""); };
    prog();
    const tipoDe = (ext) => (ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : "image/jpeg");
    const trab = async () => { while (i < P.length) { const p = P[i++]; try { await F.uploadBytes(F.ref(S, p.destino), p.x.file, { contentType: tipoDe(p.x.ext) }); ok++; } catch (e) { falhas.push(p.x.arquivo + ": " + (e.message || e)); } prog(); } };
    await Promise.all([trab(), trab(), trab()]);
    imp = null;
    const box = document.getElementById("mapa-import-box");
    if (box) box.innerHTML = `<div style="margin:10px 0;padding:10px;border-radius:8px;background:${falhas.length ? "#fef2f2" : "#f0fdf4"};font-size:.9rem">✅ ${ok} arquivo(s) enviado(s).${falhas.length ? `<br>⚠️ ${falhas.length} falha(s): ${esc(falhas.slice(0, 10).join("; "))}` : ""}</div>`;
    await loadMapaList();
  }

  if (typeof window !== "undefined") {
    window.loadMapaList = loadMapaList;
    window.deleteMapa = deleteMapa;
    window.mapaPlantaEnviar = mapaPlantaEnviar;
    window.mapasDoEmpreendimento = mapasDoEmpreendimento;
  }
  return { normQ, lerCaminho, quadraDoLote, mapasDoEmpreendimento, loadMapaList, ver, importarPasta, importarEnviar };
});
