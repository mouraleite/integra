/* 11/12/2026: mapas dos empreendimentos no Supabase (bucket "arquivos"), mapa geral e mapa por quadra.
   Organização:
     mapas/<id>/geral.<ext>         mapa do empreendimento todo (mais de um: geral-2, geral-3…)
     mapas/<id>/quadra-<Q>.<ext>    mapa da quadra Q (A, B, A18…)
     mapas/<id>.pdf                 legado (planta antiga): vale como geral quando não há mapas/<id>/geral.*
   Configurações › Projeto Urbanístico: lista por empreendimento, envio do mapa geral e "Importar pasta de mapas"
   (a pasta MAPAS EMPREENDIMENTOS: uma subpasta por empreendimento, com o ID no começo do nome).
   Arquivos sem ID no padrão "NOME - CIDADE.pdf" (subpasta "Mapas empreendimentos") são conferidos um a um: cidade e
   nome contra as pastas de fora e os centros de custo, e o mapa contra o geral do mesmo ID (hash, texto e miniatura).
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

  // ---------------- arquivos sem ID: nome e cidade ----------------
  // "RESIDENCIAL LIVIA I- BOTUCATU.pdf" → { nome: "RESIDENCIAL LIVIA I", cidade: "BOTUCATU" } (último hífen).
  function lerNomeCidade(arquivo) {
    const base = String(arquivo || "").replace(/\.[^.]+$/, "").trim();
    const m = base.match(/^(.*\S)\s*-\s*([^-]+)$/);
    return m ? { nome: m[1].trim(), cidade: m[2].trim() } : { nome: base, cidade: "" };
  }
  // "13400 - BOTUCATU_LIVIA I" → { id, cidade: "BOTUCATU", nome: "LIVIA I" }; também "14305 - BOITUVA - RESERVA DOS IPÊS".
  function lerPastaComId(pasta) {
    const m = String(pasta || "").trim().match(/^(\d{4,5})\s*-\s*(.+)$/);
    if (!m) return null;
    const r = m[2].match(/^([^_]+?)\s*_\s*(.+)$/) || m[2].match(/^(.+?)\s+-\s+(.+)$/);
    return r ? { id: m[1], cidade: r[1].trim(), nome: r[2].trim() } : { id: m[1], cidade: "", nome: m[2].trim() };
  }
  // Palavras normalizadas: sem acento e pontuação, "C. CESAR" → CERQUEIRA CESAR, sem RESIDENCIAL/LOTEAMENTO/CONDOMINIO.
  function palavras(s) {
    let t = semAcento(s).toUpperCase().replace(/[^A-Z0-9]+/g, " ").replace(/\s+/g, " ").trim();
    t = t.replace(/\bC CESAR\b/g, "CERQUEIRA CESAR").replace(/\bSTA\b/g, "SANTA").replace(/\bSTO\b/g, "SANTO");
    return t.split(" ").filter((w) => w && ["RESIDENCIAL", "LOTEAMENTO", "CONDOMINIO", "EMPREENDIMENTO"].indexOf(w) < 0);
  }
  /** O texto alvo (nome de pasta ou de centro de custo) traz a cidade e, tirando a cidade, sobra exatamente o nome?
      O romano final conta: LIVIA ≠ LIVIA I ≠ LIVIA II. */
  function bateNomeCidade(nome, cidade, alvo) {
    const C = palavras(cidade);
    const N = palavras(nome);
    let T = palavras(alvo).filter((w) => !/^\d{4,5}$/.test(w));
    if (!C.length || !N.length) return false;
    const i = T.join(" ").indexOf(C.join(" "));
    if (i < 0) return false;
    const antes = T.join(" ").slice(0, i).trim();
    const depois = T.join(" ").slice(i + C.join(" ").length).trim();
    T = (antes + " " + depois).trim().split(" ").filter(Boolean);
    return T.length === N.length && T.slice().sort().join(" ") === N.slice().sort().join(" ");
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
      // geral.pdf primeiro, depois geral-2, geral-3… em ordem natural.
      out.geral.sort((a, b) => ordQ(a.nome.replace(/^geral\./i, "geral-1."), b.nome.replace(/^geral\./i, "geral-1.")));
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

  // Lista da tela: uma linha por empreendimento, que abre o mapa geral e os mapas por quadra (11/12/2026).
  let aberto = "";
  let busca = "";
  function linhaHtml(id, m) {
    const qs = Object.keys(m.quadras).sort(ordQ);
    const extras = qs.length ? 0 : Math.max(0, m.geral.length - 1);
    const semQuadra = !qs.length && m.geral.length > 1;
    const geralBt = m.geral.length
      ? `<button type="button" class="btn btn-outline btn-sm" onclick="event.stopPropagation();MapasEmp.ver('${esc(id)}','geral',0)">🗺️ Mapa geral</button>`
      : `<span class="mapa-sem">sem mapa geral</span>`;
    const resumo = qs.length
      ? `<span class="mapa-qtd">${qs.length} quadra${qs.length > 1 ? "s" : ""}</span>`
      : `<span class="mapa-sem">sem mapas por quadra</span>`;
    const aviso = semQuadra ? `<span class="mapa-aviso" title="Mapas gravados como gerais que parecem ser de quadras">⚠️ ${extras} sem quadra</span>` : (m.geral.length > 1 ? `<span class="mapa-qtd">+${m.geral.length - 1} geral</span>` : "");
    const nome = nomeCentro(id) || "—";
    const open = aberto === id;
    return `<tr class="mapa-linha${open ? " is-open" : ""}" data-id="${esc(id)}" data-busca="${esc((id + " " + nome).toUpperCase())}" onclick="MapasEmp.abrir('${esc(id)}')">
        <td><span class="mapa-seta">${open ? "▾" : "▸"}</span> <strong>${esc(id)}</strong></td>
        <td class="cc-nome" title="${esc(nome)}">${esc(nome)}</td>
        <td class="mapa-resumo">${geralBt} ${resumo} ${aviso}</td>
        <td class="kmz-acoes"><button type="button" class="tvig-ico is-danger" title="Excluir todos os mapas" onclick="event.stopPropagation();window.deleteMapa('${esc(id)}')"><i data-lucide="trash-2" style="width:15px;height:15px"></i></button></td>
      </tr>${open ? `<tr class="mapa-det-tr" data-det="${esc(id)}"><td colspan="4">${detalheHtml(id, m)}</td></tr>` : ""}`;
  }
  function detalheHtml(id, m) {
    const qs = Object.keys(m.quadras).sort(ordQ);
    const semQuadra = !qs.length && m.geral.length > 1;
    const seletor = (g) => `<select class="form-control mapa-mover" onclick="event.stopPropagation()" onchange="if(this.value)MapasEmp.moverParaQuadra('${esc(id)}','${esc(g.caminho)}',this.value)"><option value="">É da quadra…</option>${"ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").concat(Array.from({ length: 40 }, (_, i) => String(i + 1))).map((q) => `<option value="${q}">Quadra ${q}</option>`).join("")}<option value="__outra">Outra…</option></select>`;
    const gerais = m.geral.length ? m.geral.map((g, i) => `<div class="mapa-geral-card">
        <button type="button" class="mapa-geral-abrir" onclick="MapasEmp.ver('${esc(id)}','geral',${i})">🗺️ <span>${i === 0 ? "Mapa geral" : "Mapa " + (i + 1)}</span><small>${esc(g.nome)}</small></button>
        ${i > 0 || semQuadra ? seletor(g) : ""}
      </div>`).join("") : `<p class="mapa-sem">Nenhum mapa geral. Use “Enviar mapa geral”.</p>`;
    const chips = qs.length ? `<div class="mapa-chips">${qs.map((q) => `<span class="mapa-chip"><button type="button" onclick="MapasEmp.ver('${esc(id)}','quadra','${esc(q)}')" title="Abrir o mapa da quadra ${esc(q)}">${esc(q)}</button><button type="button" class="mapa-chip-x" title="Excluir o mapa da quadra ${esc(q)}" onclick="MapasEmp.excluirQuadra('${esc(id)}','${esc(q)}')"><span class="ico-lixeira" aria-hidden="true"></span></button></span>`).join("")}</div>`
      : `<p class="mapa-sem">Nenhum mapa por quadra.${semQuadra ? " Estes mapas parecem ser de quadras: escolha a quadra de cada um no mapa geral acima." : " Use “Importar pasta de mapas” (arquivos com QUADRA no nome)."}</p>`;
    return `<div class="mapa-det">
        <div class="mapa-det-col"><h4>Mapa geral</h4><div class="mapa-gerais">${gerais}</div></div>
        <div class="mapa-det-col"><h4>Mapas por quadra <small>${qs.length}</small></h4>${chips}</div>
      </div>`;
  }
  function pintarLista() {
    const body = document.getElementById("mapa-list-body"); if (!body) return;
    const L = Object.keys(window._mapasEmp || {}).sort((a, b) => Number(a) - Number(b));
    const t = busca.trim().toUpperCase();
    const vis = L.filter((id) => !t || (id + " " + (nomeCentro(id) || "")).toUpperCase().indexOf(t) >= 0);
    body.innerHTML = vis.length ? vis.map((id) => linhaHtml(id, window._mapasEmp[id])).join("")
      : `<tr><td colspan="4" class="is-center">Nenhum empreendimento com esse ID ou nome.</td></tr>`;
    if (window.lucide) window.lucide.createIcons();
  }
  function garantirBusca() {
    const tab = document.querySelector("#tab-upload-mapa .cc-scroll");
    if (!tab || document.getElementById("mapa-busca")) return;
    const d = document.createElement("div");
    d.className = "mapa-busca-box";
    d.innerHTML = `<input type="search" id="mapa-busca" class="form-control" placeholder="Buscar por ID ou nome do empreendimento" oninput="MapasEmp.buscar(this.value)">`;
    tab.parentNode.insertBefore(d, tab);
  }
  function abrir(id) { aberto = aberto === id ? "" : id; pintarLista(); }
  function buscar(q) { busca = String(q || ""); pintarLista(); }

  async function loadMapaList() {
    const body = document.getElementById("mapa-list-body"); if (!body) return;
    const F = FC(), S = ST();
    const linha = (h, cor) => { body.innerHTML = `<tr><td colspan="4" class="is-center"${cor ? ` style="color:${cor}"` : ""}>${h}</td></tr>`; };
    if (!F || !S) return linha("O armazenamento não está disponível.", "#b91c1c");
    await centros();
    garantirBusca();
    try {
      const res = await F.listAll(F.ref(S, "mapas"));
      const ids = new Set();
      (res.prefixes || []).forEach((p) => { if (/^\d+$/.test(p.name)) ids.add(p.name); });
      (res.items || []).forEach((i) => { const m = String(i.name).match(/^(\d+)\.pdf$/i); if (m) ids.add(m[1]); });
      if (!ids.size) return linha("Nenhum mapa carregado. Use “Importar pasta de mapas”.");
      const L = [...ids].sort((a, b) => Number(a) - Number(b));
      const dados = await Promise.all(L.map(async (id) => ({ id, m: await mapasDoEmpreendimento(id) })));
      window._mapasEmp = {};
      dados.forEach(({ id, m }) => { window._mapasEmp[id] = m; });
      const th = document.querySelector("#tab-upload-mapa thead th:nth-child(3)"); if (th) th.textContent = "Mapas";
      pintarLista();
    } catch (e) { linha("Erro ao carregar a lista: " + esc(e && e.message), "#b91c1c"); }
  }
  async function recarregarUm(id) {
    window._mapasEmp = window._mapasEmp || {};
    window._mapasEmp[id] = await mapasDoEmpreendimento(id);
    pintarLista();
  }
  /** Mapa gravado como geral que é de uma quadra: grava como quadra-<Q> e apaga o antigo. */
  async function moverParaQuadra(id, caminho, quadra) {
    let q = quadra;
    if (q === "__outra") q = prompt("Qual a quadra deste mapa? (ex.: A, B2, 15)") || "";
    q = normQ(String(q).trim());
    if (!q || !/^[A-Z0-9]{1,5}$/.test(q)) { pintarLista(); return; }
    const m = (window._mapasEmp || {})[id]; if (!m) return;
    const g = m.geral.find((x) => x.caminho === caminho); if (!g) return;
    const pergunta = (msg) => (typeof window.mouraConfirm === "function" ? window.mouraConfirm(msg) : Promise.resolve(confirm(msg)));
    if (m.quadras[q] && !(await pergunta("A quadra " + q + " já tem mapa. Substituir pelo arquivo " + g.nome + "?"))) { pintarLista(); return; }
    const F = FC(), S = ST(); if (!F || !S) return;
    try {
      const resp = await fetch(g.url);
      if (!resp.ok) throw new Error("não consegui baixar o arquivo");
      const blob = await resp.blob();
      const ext = ((g.nome.match(/\.([a-z0-9]+)$/i) || [])[1] || "pdf").toLowerCase();
      if (m.quadras[q] && m.quadras[q].caminho) { try { await F.deleteObject(F.ref(S, m.quadras[q].caminho)); } catch (e) {} }
      await F.uploadBytes(F.ref(S, "mapas/" + id + "/quadra-" + q + "." + ext), blob);
      await F.deleteObject(F.ref(S, caminho));
      await recarregarUm(id);
    } catch (e) { alert("Não foi possível mover o mapa: " + (e && e.message)); pintarLista(); }
  }
  async function excluirQuadra(id, q) {
    const m = (window._mapasEmp || {})[id]; if (!m || !m.quadras[q]) return;
    const msg = "Excluir o mapa da quadra " + q + " de " + id + (nomeCentro(id) ? " - " + nomeCentro(id) : "") + "?";
    const ok = typeof window.mouraConfirm === "function" ? await window.mouraConfirm(msg) : confirm(msg);
    if (!ok) return;
    const F = FC(), S = ST(); if (!F || !S) return;
    try { await F.deleteObject(F.ref(S, m.quadras[q].caminho)); await recarregarUm(id); }
    catch (e) { alert("Erro ao excluir: " + (e && e.message)); }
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
  // imp = { itens, semId: { pasta: id|"" }, conf: { caminho: conferência do arquivo sem ID }, analisando }
  let imp = null;
  const pdfjs = () => (typeof window !== "undefined" && (window["pdfjs-dist/build/pdf"] || window.pdfjsLib)) || null;

  function importarPasta(input) {
    const files = [...((input && input.files) || [])];
    if (!files.length) return;
    const itens = files.map((f) => Object.assign(lerCaminho(f.webkitRelativePath || f.name), { file: f }));
    const semId = {};
    const conf = {};
    itens.forEach((x) => {
      if (x.tipo === "ignorar" || x.id) return;
      const nc = lerNomeCidade(x.arquivo);
      // Arquivo no padrão "NOME - CIDADE": conferido um a um. Os demais seguem pela escolha da pasta.
      if (nc.cidade) conf[x.caminho] = { nc, id: "", origem: "", estado: "procurando", decisao: "", idOutro: "" };
      else semId[x.pasta || "(raiz)"] = "";
    });
    imp = { itens, semId, conf, enviando: false, analisando: Object.keys(conf).length > 0 };
    desenharPrevia();
    centros().then(() => { desenharPrevia(); return conferirSemId(); }).catch((e) => console.warn("[Mapas] conferência", e));
    if (input) input.value = "";
  }

  // ---- comparação dos mapas ----
  async function hashDe(blob) {
    try {
      const buf = await blob.arrayBuffer();
      const d = await crypto.subtle.digest("SHA-256", buf);
      return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, "0")).join("");
    } catch (e) { return ""; }
  }
  /** Texto e miniatura da 1ª página (PDF pelo pdf.js; imagem direto). */
  async function lerMapa(blob, ext) {
    const out = { texto: "", mini: "" };
    try {
      if (ext !== "pdf") { out.mini = URL.createObjectURL(blob); return out; }
      const P = pdfjs(); if (!P) return out;
      const doc = await P.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
      const pg = await doc.getPage(1);
      try { const tc = await pg.getTextContent(); out.texto = tc.items.map((i) => i.str).join(" "); } catch (e) {}
      const v0 = pg.getViewport({ scale: 1 });
      const vp = pg.getViewport({ scale: 220 / Math.max(v0.width, v0.height) });
      const cv = document.createElement("canvas");
      cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
      await pg.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
      out.mini = cv.toDataURL("image/png");
      try { doc.destroy(); } catch (e) {}
    } catch (e) { /* PDF ilegível: fica sem texto/miniatura */ }
    return out;
  }
  // Termos do mapa (palavras de 3+ letras e quadras) para medir se é o mesmo desenho.
  function termos(texto) {
    const t = semAcento(texto).toUpperCase();
    const set = new Set(t.replace(/[^A-Z0-9]+/g, " ").split(" ").filter((w) => w.length >= 3));
    (t.match(/\b(?:QUADRA|QD)\.?\s*([A-Z]{1,2}\d{0,3}|\d{1,3})\b/g) || []).forEach((q) => set.add("Q:" + normQ(q.replace(/^(QUADRA|QD)\.?\s*/, ""))));
    return set;
  }
  function semelhanca(a, b) {
    if (!a.size || !b.size) return -1;
    let n = 0; a.forEach((w) => { if (b.has(w)) n++; });
    return n / (a.size + b.size - n);
  }

  /** Mapa geral de referência do ID: o da pasta de fora (mesmo envio) ou o que já está no Supabase. */
  const refs = {};
  async function referencia(id) {
    if (refs[id]) return refs[id];
    const daPasta = imp.itens.find((x) => x.id === id && x.tipo === "geral");
    let r = null;
    if (daPasta) r = { onde: "pasta " + daPasta.pasta, blob: daPasta.file, ext: daPasta.ext, nome: daPasta.arquivo };
    else {
      const salvos = await mapasDoEmpreendimento(id);
      const g = salvos.geral[0];
      if (g) {
        try {
          const resp = await fetch(g.url);
          if (resp.ok) r = { onde: "já salvo no Integra", blob: await resp.blob(), ext: (g.nome.match(/\.([a-z0-9]+)$/i) || [])[1] || "pdf", nome: g.nome };
        } catch (e) { r = null; }
      }
    }
    if (r) {
      r.hash = await hashDe(r.blob);
      const l = await lerMapa(r.blob, String(r.ext).toLowerCase());
      r.mini = l.mini; r.termos = termos(l.texto);
    }
    refs[id] = r || { vazio: true };
    return refs[id];
  }

  async function conferirSemId() {
    if (!imp) return;
    const atual = imp;
    // Pastas de fora com ID neste envio.
    const pastas = {};
    atual.itens.forEach((x) => { const p = lerPastaComId(x.pasta); if (p && x.id) pastas[p.id] = p; });
    const ccs = window._mapaPlantaCentros || [];
    for (const caminho of Object.keys(atual.conf)) {
      if (imp !== atual) return;
      const c = atual.conf[caminho];
      const x = atual.itens.find((i) => i.caminho === caminho);
      const naPasta = Object.keys(pastas).filter((id) => bateNomeCidade(c.nc.nome, c.nc.cidade, pastas[id].cidade + " " + pastas[id].nome));
      const noCentro = naPasta.length ? [] : ccs.filter((cc) => bateNomeCidade(c.nc.nome, c.nc.cidade, cc.name)).map((cc) => String(cc.id));
      const achados = naPasta.length ? naPasta : noCentro;
      if (achados.length !== 1) {
        c.estado = achados.length > 1 ? "ambíguo" : "sem correspondência";
        c.decisao = "outro";
        c.opcoes = achados;
        desenharPrevia();
        continue;
      }
      c.id = achados[0];
      c.origem = naPasta.length ? "pasta " + (atual.itens.find((i) => i.id === c.id) || {}).pasta : "centro de custo";
      c.estado = "comparando";
      desenharPrevia();
      const [ref, h, l] = await Promise.all([referencia(c.id), hashDe(x.file), lerMapa(x.file, x.ext)]);
      c.mini = l.mini;
      if (!ref || ref.vazio) { c.estado = "sem mapa geral no ID"; c.decisao = "subir"; }
      else {
        c.refMini = ref.mini; c.refOnde = ref.onde; c.refNome = ref.nome;
        if (h && h === ref.hash) { c.estado = "idêntico"; c.decisao = "pular"; }
        else {
          const sim = semelhanca(termos(l.texto), ref.termos);
          c.sim = sim;
          if (sim >= 0.5) { c.estado = "parecido"; c.decisao = "pular"; }
          else { c.estado = "conferir"; c.decisao = ""; }
        }
      }
      desenharPrevia();
    }
    if (imp === atual) { atual.analisando = false; desenharPrevia(); }
  }

  function plano() {
    if (!imp) return [];
    const L = [];
    const usados = {};
    const trocados = {};
    Object.keys(imp.conf).forEach((k) => { const c = imp.conf[k]; if (c.decisao === "trocar" && c.id) trocados[c.id] = true; });
    const destinoDe = (x, id, primeiro) => {
      if (x.tipo === "quadra") return "mapas/" + id + "/quadra-" + x.quadra + "." + x.ext;
      const k = id + "|geral";
      if (primeiro) { usados[k] = Math.max(usados[k] || 0, 1); return "mapas/" + id + "/geral." + x.ext; }
      usados[k] = (usados[k] || 0) + 1;
      return "mapas/" + id + "/geral" + (usados[k] > 1 ? "-" + usados[k] : "") + "." + x.ext;
    };
    // Quem troca o mapa geral entra primeiro e fica com "geral"; o geral da pasta de fora sai do envio.
    imp.itens.forEach((x) => {
      const c = imp.conf[x.caminho];
      if (c && c.decisao === "trocar" && c.id) L.push({ x, id: c.id, destino: destinoDe(x, c.id, true), conf: c });
    });
    imp.itens.forEach((x) => {
      if (x.tipo === "ignorar") return;
      const c = imp.conf[x.caminho];
      if (c) {
        if (c.decisao === "trocar") return;
        const id = c.decisao === "outro" ? c.idOutro : (c.decisao === "subir" || c.decisao === "adicional") ? c.id : "";
        if (id) L.push({ x, id, destino: destinoDe(x, id), conf: c });
        return;
      }
      const id = x.id || imp.semId[x.pasta || "(raiz)"] || "";
      if (!id) return;
      if (x.tipo === "geral" && x.id && trocados[id]) return;
      L.push({ x, id, destino: destinoDe(x, id) });
    });
    return L;
  }

  const ROTULO = {
    "procurando": ["#64748b", "⏳ procurando…"], "comparando": ["#64748b", "⏳ comparando os mapas…"],
    "idêntico": ["#106b3d", "✅ mapa idêntico ao da pasta"], "parecido": ["#106b3d", "✅ parece o mesmo mapa"],
    "conferir": ["#b45309", "⚠️ mapas diferentes: conferir"], "sem mapa geral no ID": ["#1d4ed8", "➕ o ID não tem mapa geral"],
    "sem correspondência": ["#b91c1c", "❓ cidade e nome não batem com nenhum ID"], "ambíguo": ["#b91c1c", "❓ mais de um ID possível"]
  };
  function linhaConferencia(caminho, c, x, opts) {
    const r = ROTULO[c.estado] || ["#64748b", c.estado];
    const temRef = !!c.refMini || c.estado === "idêntico" || c.estado === "parecido" || c.estado === "conferir";
    const acoes = c.id && temRef
      ? [["", "Escolha…"], ["pular", "Mesmo mapa: pular"], ["adicional", "Subir como mapa adicional"], ["trocar", "Trocar o mapa geral por este"], ["outro", "É outro empreendimento"]]
      : c.id ? [["subir", "Subir como mapa geral"], ["pular", "Pular"], ["outro", "É outro empreendimento"]]
      : [["outro", "Escolher o centro de custo"]];
    const sel = `<select class="form-control" data-mapa-dec="${esc(caminho)}" style="width:auto;max-width:230px;font-size:.82rem">${acoes.map((a) => `<option value="${a[0]}"${c.decisao === a[0] ? " selected" : ""}>${esc(a[1])}</option>`).join("")}</select>`;
    const ccSel = c.decisao === "outro" ? `<select class="form-control" data-mapa-outro="${esc(caminho)}" style="width:auto;max-width:300px;font-size:.82rem;margin-top:4px">${opts(c.idOutro, c.opcoes)}</select>` : "";
    const mini = (src, leg) => src ? `<figure style="margin:0;text-align:center"><img src="${src}" style="width:110px;height:110px;object-fit:contain;border:1px solid #e2e8f0;border-radius:6px;background:#fff"><figcaption style="font-size:.7rem;color:#64748b">${esc(leg)}</figcaption></figure>` : "";
    return `<tr>
      <td><b>${esc(c.nc.nome)}</b><br><small style="color:#64748b">${esc(c.nc.cidade)} · ${esc(x.arquivo)}</small></td>
      <td>${c.id ? `<b>${esc(c.id)}</b> ${esc(nomeCentro(c.id))}<br><small style="color:#64748b">achado em: ${esc(c.origem)}</small>` : `<small style="color:#64748b">${c.opcoes && c.opcoes.length ? "possíveis: " + esc(c.opcoes.join(", ")) : "—"}</small>`}</td>
      <td style="color:${r[0]};font-weight:700;font-size:.82rem">${esc(r[1])}${c.sim != null && c.sim >= 0 && c.estado !== "idêntico" ? `<br><small style="font-weight:400">semelhança do texto: ${Math.round(c.sim * 100)}%</small>` : ""}</td>
      <td><div style="display:flex;gap:6px">${mini(c.mini, "pasta sem ID")}${mini(c.refMini, c.refOnde || "")}</div></td>
      <td>${sel}${ccSel}</td></tr>`;
  }

  function desenharPrevia() {
    const box = document.getElementById("mapa-import-box"); if (!box || !imp) return;
    const P = plano();
    const porId = {};
    P.forEach((p) => { (porId[p.id] = porId[p.id] || { geral: 0, quadras: [] }); if (p.x.tipo === "quadra") porId[p.id].quadras.push(p.x.quadra); else porId[p.id].geral++; });
    const ign = imp.itens.filter((x) => x.tipo === "ignorar");
    const opts = (sel, primeiro) => `<option value="">Pular</option>` + (window._mapaPlantaCentros || []).slice()
      .sort((a, b) => ((primeiro || []).indexOf(String(b.id)) >= 0) - ((primeiro || []).indexOf(String(a.id)) >= 0))
      .map((c) => `<option value="${esc(c.id)}"${String(sel) === String(c.id) ? " selected" : ""}>${esc(c.id + " - " + c.name)}</option>`).join("");
    const semId = Object.keys(imp.semId);
    const confs = Object.keys(imp.conf);
    const pendentes = confs.filter((k) => imp.conf[k].decisao === "").length;
    const travado = imp.enviando || imp.analisando || pendentes > 0 || !P.length;
    box.innerHTML = `<div style="border:1px solid #bbf7d0;background:#f0fdf4;border-radius:10px;padding:12px;margin:10px 0">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><b>📂 Prévia da importação: ${P.length} arquivo(s) em ${Object.keys(porId).length} empreendimento(s)</b>
        <span><button type="button" class="btn btn-primary btn-sm" id="mapa-imp-enviar" ${travado ? "disabled" : ""}>Enviar ${P.length} arquivo(s)</button>
        <button type="button" class="btn btn-outline btn-sm" id="mapa-imp-cancelar" ${imp.enviando ? "disabled" : ""}>Cancelar</button></span></div>
      <div id="mapa-imp-prog" style="font-size:.85rem;margin-top:6px">${imp.analisando ? "⏳ Conferindo os arquivos sem ID com as pastas de fora…" : pendentes ? `⚠️ Escolha o que fazer com ${pendentes} mapa(s) diferente(s) antes de enviar.` : ""}</div>
      ${confs.length ? `<div style="margin-top:10px"><b>Arquivos sem ID: conferência</b> <span style="font-size:.82rem;color:#64748b">(cidade e nome do arquivo comparados com as pastas de fora e os centros de custo; o mapa é comparado com o geral do mesmo ID)</span>
        <div class="cc-scroll" style="margin-top:6px"><table class="cc-table"><thead><tr><th>Arquivo (nome · cidade)</th><th>Empreendimento</th><th>Comparação</th><th>Mapas</th><th>O que fazer</th></tr></thead><tbody>
        ${confs.map((k) => linhaConferencia(k, imp.conf[k], imp.itens.find((i) => i.caminho === k), opts)).join("")}
        </tbody></table></div></div>` : ""}
      <table class="cc-table" style="margin-top:10px"><thead><tr><th>ID</th><th>Centro de custo</th><th>Mapa geral</th><th>Quadras</th></tr></thead><tbody>
      ${Object.keys(porId).sort((a, b) => Number(a) - Number(b)).map((id) => `<tr><td><b>${esc(id)}</b></td><td>${esc(nomeCentro(id) || "⚠️ ID não encontrado nos centros de custo")}</td><td class="is-center">${porId[id].geral || "—"}</td><td>${esc(porId[id].quadras.sort(ordQ).join(", ") || "—")}</td></tr>`).join("")}
      </tbody></table>
      ${semId.length ? `<div style="margin-top:10px"><b>Pastas sem ID</b> <span style="font-size:.82rem;color:#64748b">(escolha o centro de custo ou deixe “Pular”)</span>
        ${semId.map((p) => `<div style="display:flex;gap:8px;align-items:center;margin-top:6px;flex-wrap:wrap"><span style="min-width:260px">📁 ${esc(p)} <small style="color:#64748b">(${imp.itens.filter((x) => (x.pasta || "(raiz)") === p && x.tipo !== "ignorar" && !imp.conf[x.caminho]).length} arquivo(s))</small></span>
          <select class="form-control" data-mapa-semid="${esc(p)}" style="width:auto;max-width:420px">${opts(imp.semId[p])}</select></div>`).join("")}</div>` : ""}
      ${ign.length ? `<div style="margin-top:10px;font-size:.82rem;color:#64748b">Ignorados (não são PDF/JPG/PNG): ${esc(ign.map((x) => x.arquivo).join(", "))}</div>` : ""}
    </div>`;
    box.querySelectorAll("[data-mapa-semid]").forEach((s) => { s.onchange = () => { imp.semId[s.getAttribute("data-mapa-semid")] = s.value; desenharPrevia(); }; });
    box.querySelectorAll("[data-mapa-dec]").forEach((s) => { s.onchange = () => { imp.conf[s.getAttribute("data-mapa-dec")].decisao = s.value; desenharPrevia(); }; });
    box.querySelectorAll("[data-mapa-outro]").forEach((s) => { s.onchange = () => { imp.conf[s.getAttribute("data-mapa-outro")].idOutro = s.value; desenharPrevia(); }; });
    const c = document.getElementById("mapa-imp-cancelar"); if (c) c.onclick = () => { imp = null; box.innerHTML = ""; };
    const e = document.getElementById("mapa-imp-enviar"); if (e) e.onclick = importarEnviar;
  }
  async function importarEnviar() {
    const F = FC(), S = ST(); if (!F || !S || !imp) return;
    if (imp.analisando || Object.keys(imp.conf).some((k) => imp.conf[k].decisao === "")) return;
    const P = plano(); if (!P.length) return;
    imp.enviando = true; desenharPrevia();
    let ok = 0, i = 0; const falhas = [];
    const prog = () => { const d = document.getElementById("mapa-imp-prog"); if (d) d.innerHTML = `Enviando… ${ok + falhas.length} de ${P.length}` + (falhas.length ? ` · <span style="color:#b91c1c">${falhas.length} falha(s)</span>` : ""); };
    prog();
    const tipoDe = (ext) => (ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : "image/jpeg");
    const trab = async () => { while (i < P.length) { const p = P[i++]; try { await F.uploadBytes(F.ref(S, p.destino), p.x.file, { contentType: tipoDe(p.x.ext) }); ok++; } catch (e) { falhas.push(p.x.arquivo + ": " + (e.message || e)); } prog(); } };
    await Promise.all([trab(), trab(), trab()]);
    const pulados = Object.keys(imp.conf).filter((k) => imp.conf[k].decisao === "pular").length;
    imp = null;
    Object.keys(refs).forEach((k) => delete refs[k]);
    const box = document.getElementById("mapa-import-box");
    if (box) box.innerHTML = `<div style="margin:10px 0;padding:10px;border-radius:8px;background:${falhas.length ? "#fef2f2" : "#f0fdf4"};font-size:.9rem">✅ ${ok} arquivo(s) enviado(s).${pulados ? ` ${pulados} mapa(s) da pasta sem ID pulado(s) por já existirem.` : ""}${falhas.length ? `<br>⚠️ ${falhas.length} falha(s): ${esc(falhas.slice(0, 10).join("; "))}` : ""}</div>`;
    await loadMapaList();
  }

  if (typeof window !== "undefined") {
    window.loadMapaList = loadMapaList;
    window.deleteMapa = deleteMapa;
    window.mapaPlantaEnviar = mapaPlantaEnviar;
    window.mapasDoEmpreendimento = mapasDoEmpreendimento;
  }
  return { normQ, lerCaminho, quadraDoLote, lerNomeCidade, lerPastaComId, bateNomeCidade, mapasDoEmpreendimento, loadMapaList, ver, abrir, buscar, moverParaQuadra, excluirQuadra, importarPasta, importarEnviar };
});
