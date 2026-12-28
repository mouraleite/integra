/* 15/12/2026: Ficha do cliente › mapas do empreendimento.
 * - Janela "Mapas do lote" (quase tela cheia): Google Maps do bairro à esquerda e o mapa do Projeto urbanístico à direita.
 *   Abre pelo botão "Ver mapas" e pelo selo "Necessário Upload do KMZ" quando o empreendimento não tem KMZ.
 * - Cartão "Mapa do empreendimento" (aba Vizinhos): lista o mapa geral e o da quadra do lote, com Visualizar e Baixar.
 * - Aba "Mapa do Empreendimento" da ficha: os dois mapas lado a lado, com Visualizar, Baixar e Abrir em nova aba.
 * Os mapas vêm de MapasEmp.mapasDoEmpreendimento (js/nucleo/mapa-empreendimentos.js). O Google Maps usa a
 * busca pública (?q=…&output=embed), sem chave.
 */
(function () {
  "use strict";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const icones = () => { if (window.lucide) window.lucide.createIcons(); };

  // "TATUÍ - JARDIM DAS FLORES" → "JARDIM DAS FLORES, TATUÍ, Brasil"
  function buscaGoogle(empNome, empId) {
    let n = String(empNome || (typeof window.knownCostCenterName === "function" ? window.knownCostCenterName(empId) : "") || "").trim();
    n = n.replace(/^\s*\d{3,6}\s*-\s*/, "").replace(/_/g, " ").trim();
    if (!n) return "";
    const partes = n.split(/\s+-\s+|\s*-\s+|\s+-\s*/).map((x) => x.trim()).filter(Boolean);
    if (partes.length >= 2) return partes.slice(1).join(" ") + ", " + partes[0] + ", Brasil";
    return n + ", Brasil";
  }
  const urlGoogle = (q, embed) => "https://www.google.com/maps?q=" + encodeURIComponent(q) + (embed ? "&output=embed" : "");
  const ehImagem = (nome) => /\.(jpe?g|png|gif|webp)$/i.test(String(nome || ""));

  // Lê os mapas do empreendimento: a quadra do lote primeiro, depois o(s) geral(is).
  async function carregar(empId, unidade, bloco, empNome) {
    const ctx = { empId: String(empId || ""), unidade: String(unidade || ""), empNome: empNome || "", itens: [], quadra: "", sel: 0, erro: "" };
    if (!ctx.empNome && typeof window.knownCostCenterName === "function") ctx.empNome = window.knownCostCenterName(ctx.empId);
    if (window.MapasEmp && ctx.empId) {
      try {
        const mp = await window.MapasEmp.mapasDoEmpreendimento(ctx.empId);
        const q = window.MapasEmp.quadraDoLote(ctx.unidade) || window.MapasEmp.normQ(String(bloco || "").trim());
        ctx.quadra = q;
        const qd = q && mp.quadras ? mp.quadras[q] : null;
        if (qd && qd.url) ctx.itens.push({ rot: "Quadra " + q, nome: qd.nome, url: qd.url });
        (mp.geral || []).forEach((g, i, arr) => { if (g.url) ctx.itens.push({ rot: "Mapa geral" + (arr.length > 1 ? " " + (i + 1) : ""), nome: g.nome, url: g.url }); });
      } catch (e) { ctx.erro = (e && e.message) || "Falha ao ler os mapas."; }
    }
    window._fichaMapasAtual = ctx;
    return ctx;
  }

  function nomeArquivo(ctx, it) {
    const ext = (String(it.nome || "").match(/\.[A-Za-z0-9]+$/) || [".pdf"])[0];
    const base = (ctx.empId + " " + (ctx.empNome || "") + " " + it.rot).replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
    return base + ext;
  }

  async function baixar(i) {
    const ctx = window._fichaMapasAtual; const it = ctx && ctx.itens[i]; if (!it) return;
    try {
      const r = await fetch(it.url);
      if (!r.ok) throw new Error("HTTP " + r.status);
      const blob = await r.blob();
      const u = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = u; a.download = nomeArquivo(ctx, it);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 4000);
    } catch (e) { window.open(it.url, "_blank", "noopener"); }
  }
  function visualizar(i) {
    const ctx = window._fichaMapasAtual; const it = ctx && ctx.itens[i]; if (!it) return;
    const v = document.createElement("div");
    v.className = "fm-modal fm-modal-cheio";
    v.innerHTML = `<div class="fm-caixa"><div class="fm-topo"><div><h3>${esc(it.rot)}</h3><p>${esc([ctx.empId, ctx.empNome].filter(Boolean).join(" - "))}</p></div>
      <button type="button" class="btn btn-fechar">Fechar</button></div><div class="fm-zoom fm-zoom-cheio"></div></div>`;
    const sair = () => { v.remove(); document.removeEventListener("keydown", tecla, true); };
    const tecla = (e) => { if (e.key === "Escape") { e.stopPropagation(); sair(); } };
    v.querySelector(".btn-fechar").onclick = sair;
    v.addEventListener("mousedown", (e) => { if (e.target === v) sair(); });
    document.addEventListener("keydown", tecla, true);
    document.body.appendChild(v);
    montarVisor(v.querySelector(".fm-zoom"), it);
  }
  function novaAba(i) {
    const ctx = window._fichaMapasAtual; const it = ctx && ctx.itens[i]; if (it) window.open(it.url, "_blank", "noopener");
  }

  // Conteúdo do visualizador do mapa do projeto (lado direito). 15/12/2026: visor próprio (pdf.js → imagem com zoom e arrastar).
  function visorHtml(ctx) {
    if (!ctx.itens.length) {
      return `<div class="fm-vazio"><i data-lucide="map-off"></i><strong>Nenhum mapa no Projeto urbanístico para este empreendimento.</strong><span>Envie em Configurações › Projeto urbanístico.</span></div>`;
    }
    return `<div class="fm-zoom" data-fmvisor="${ctx.sel}"><div class="fm-carregando">Abrindo o mapa…</div></div>`;
  }

  /* ---------- visor com zoom (roda do mouse), arrastar e "Ajustar" ---------- */
  const cacheImg = new Map(); // url → Promise<{src, w, h, escala}>
  function pdfjs() { return window.pdfjsLib || window["pdfjs-dist/build/pdf"] || null; }
  const cachePag = new Map(); // url → Promise<página 1 do PDF>
  function pagina(url) {
    if (cachePag.has(url)) return cachePag.get(url);
    const lib = pdfjs();
    if (!lib) return Promise.reject(new Error("Leitor de PDF indisponível."));
    const pr = lib.getDocument({ url }).promise.then((d) => d.getPage(1));
    cachePag.set(url, pr); pr.catch(() => cachePag.delete(url));
    return pr;
  }
  /* 15/12/2026: texto do PDF com posição (escala 1, em pixels da página, origem no canto de cima).
     Cada item: { t, x, y (centro), fh (altura da letra) }. Imagem ou PDF escaneado → lista vazia. */
  const cacheTxt = new Map();
  function textoDoPdf(url, nome) {
    if (ehImagem(nome)) return Promise.resolve([]);
    if (cacheTxt.has(url)) return cacheTxt.get(url);
    const pr = (async () => {
      const pg = await pagina(url);
      const vp = pg.getViewport({ scale: 1 });
      const tc = await pg.getTextContent();
      const lib = pdfjs();
      const mult = (a, b) => (lib.Util && lib.Util.transform) ? lib.Util.transform(a, b)
        : [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
      return (tc.items || []).filter((i) => i && typeof i.str === "string" && i.str.trim()).map((i) => {
        const m = mult(vp.transform, i.transform);
        const fh = Math.hypot(m[2], m[3]) || 1;
        const n = Math.hypot(m[0], m[1]) || 1;
        const ux = m[0] / n, uy = m[1] / n;
        const w = (i.width || 0) * (vp.scale || 1);
        return { t: i.str, x: m[4] + ux * w / 2 + uy * fh / 2, y: m[5] + uy * w / 2 - ux * fh / 2, fh, w, ux, uy };
      });
    })();
    cacheTxt.set(url, pr); pr.catch(() => cacheTxt.delete(url));
    return pr;
  }
  // Nomes de rua escritos no projeto ("RUA DAS PEROBAS"), sem repetir, até 8.
  const PARA = new Set(["QUADRA", "QD", "LOTE", "LOTES", "AREA", "SISTEMA", "LAZER", "VERDE", "INSTITUCIONAL", "APP", "RUA", "AV", "AVENIDA", "ALAMEDA", "TRAVESSA", "ESTRADA", "VIELA", "PRACA", "LARGURA", "M", "M2", "CALCADA", "LEITO", "N", "S", "E", "W"]);
  function ruasDoProjeto(itens) {
    // Junta os pedaços na ordem do PDF: letra solta com letra solta sem espaço (rótulos desenhados letra a letra).
    let txt = "", ant = "";
    (itens || []).forEach((i) => { const t = i.t.trim(); txt += (ant.length === 1 && t.length === 1 ? "" : " ") + t; ant = t; });
    const palavras = normTxt(txt).replace(/[^A-Z0-9 .']/g, " ").replace(/\s+/g, " ").split(" ");
    const KW = { RUA: "Rua", "R.": "Rua", AV: "Avenida", "AV.": "Avenida", AVENIDA: "Avenida", ALAMEDA: "Alameda", "AL.": "Alameda", TRAVESSA: "Travessa", ESTRADA: "Estrada" };
    const out = [], vistos = new Set();
    for (let k = 0; k < palavras.length && out.length < 8; k++) {
      const tipo = KW[palavras[k]]; if (!tipo) continue;
      const nome = [];
      for (let j = k + 1; j < palavras.length && nome.length < 5; j++) {
        const w = palavras[j].replace(/\.$/, "");
        if (!w || PARA.has(w) || KW[palavras[j]] || /\d/.test(w)) break;
        nome.push(w);
      }
      while (nome.length && /^D[AEO]S?$|^E$/.test(nome[nome.length - 1])) nome.pop();
      if (!nome.length || nome.some((w) => /^PROJETAD/.test(w))) continue;
      if (nome.filter((w) => !/^D[AEO]S?$/.test(w)).join("").length < 3) continue;
      const cheio = tipo + " " + nome.map((w) => /^D[AEO]S?$/.test(w) ? w.toLowerCase() : w.charAt(0) + w.slice(1).toLowerCase()).join(" ");
      const ch = normTxt(cheio);
      if (vistos.has(ch)) continue;
      vistos.add(ch); out.push(cheio);
    }
    return out;
  }
  function rasterizar(url, nome) {
    if (cacheImg.has(url)) return cacheImg.get(url);
    const pr = (async () => {
      if (ehImagem(nome)) {
        const img = new Image();
        await new Promise((ok, erro) => { img.onload = ok; img.onerror = () => erro(new Error("Não abriu a imagem.")); img.src = url; });
        return { src: url, w: img.naturalWidth, h: img.naturalHeight, escala: 1 };
      }
      const pg = await pagina(url);
      const v1 = pg.getViewport({ scale: 1 });
      // Alta resolução para dar zoom sem borrar, com teto de ~36 milhões de pixels.
      let esc_ = Math.min(8000 / Math.max(v1.width, v1.height), Math.sqrt(36e6 / (v1.width * v1.height)));
      esc_ = Math.max(1, esc_);
      const vp = pg.getViewport({ scale: esc_ });
      const cv = document.createElement("canvas");
      cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
      const c2 = cv.getContext("2d");
      c2.fillStyle = "#fff"; c2.fillRect(0, 0, cv.width, cv.height);
      await pg.render({ canvasContext: c2, viewport: vp }).promise;
      const blob = await new Promise((ok) => cv.toBlob(ok, "image/png"));
      return { src: URL.createObjectURL(blob), w: cv.width, h: cv.height, escala: vp.width / v1.width };
    })();
    cacheImg.set(url, pr);
    pr.catch(() => cacheImg.delete(url));
    return pr;
  }
  /* 15/12/2026: quadra e lote no texto do PDF. "N-355" → quadra N, lote 355. Mais de um "355": o mais perto do
     rótulo da quadra ("QUADRA N", "QD N" ou "N" sozinho). Devolve { lote:{x,y,fh}, quadra:{x,y,fh}|null } ou null. */
  function numeroDoLote(unidade) {
    const u = normTxt(unidade).replace(/^\d{4,5}\s*-\s*/, "");
    const m = u.match(/[-\s/]\s*0*(\d{1,4})\s*[A-Z]?$/) || u.match(/LOTE\s*0*(\d{1,4})/) || u.match(/^0*(\d{1,4})$/);
    return m ? m[1] : "";
  }
  /* 28/12/2026: mapas exportados do CAD gravam o número letra a letra ("3", "5", "4"). Junta os pedaços vizinhos da
     mesma linha (mesma altura de letra, lado a lado) num item só, sem tirar os originais. */
  function juntarPedacos(itens) {
    const curtos = itens.filter((i) => i.t.trim().length <= 3 && Math.abs(i.uy || 0) < 0.2);
    curtos.sort((a, b) => (a.y - b.y) || (a.x - b.x));
    const usados = new Set(), extra = [];
    curtos.forEach((c) => {
      if (usados.has(c)) return;
      const grupo = [c];
      let ult = c;
      for (;;) {
        const prox = curtos.filter((o) => !usados.has(o) && !grupo.includes(o) && Math.abs(o.fh - c.fh) < c.fh * 0.3
          && Math.abs(o.y - ult.y) < c.fh * 0.5 && o.x > ult.x && (o.x - (o.w || 0) / 2) - (ult.x + (ult.w || 0) / 2) < c.fh * 0.6)
          .sort((a, b) => a.x - b.x)[0];
        if (!prox) break;
        grupo.push(prox); ult = prox;
      }
      if (grupo.length < 2) return;
      grupo.forEach((g) => usados.add(g));
      const x0 = grupo[0].x - (grupo[0].w || 0) / 2, x1 = ult.x + (ult.w || 0) / 2;
      extra.push({ t: grupo.map((g) => g.t.trim()).join(""), x: (x0 + x1) / 2, y: grupo.reduce((s, g) => s + g.y, 0) / grupo.length, fh: c.fh, w: x1 - x0, ux: 1, uy: 0 });
    });
    return extra.length ? itens.concat(extra) : itens;
  }
  function acharLote(itens, quadra, lote) {
    if (!lote || !itens || !itens.length) return null;
    itens = juntarPedacos(itens);
    const q = normTxt(quadra), n = String(+lote);
    const limpa = (t) => normTxt(t).replace(/\s+/g, "");
    const ehLote = (t) => {
      const c = limpa(t);
      return c.replace(/^0+/, "") === n || c === "L" + n || c === "LOTE" + n || c.replace(/^LT\.?/, "").replace(/^0+/, "") === n
        || (q && (c === q + "-" + n || c === q + n || c === q + "-0" + n || c === q + "/" + n));
    };
    let lotes = itens.filter((i) => ehLote(i.t));
    let aprox = false;
    if (!lotes.length) {
      // Sem o número no texto: estima no meio dos vizinhos (n-1 e n+1) que estejam lado a lado.
      const so = (k) => itens.filter((i) => limpa(i.t).replace(/^0+/, "") === String(k));
      const ant = so(+n - 1), dep = so(+n + 1);
      let par = null, dp = Infinity;
      ant.forEach((a) => dep.forEach((d) => { const dd = Math.hypot(a.x - d.x, a.y - d.y); if (dd < dp && dd < Math.max(a.fh, d.fh) * 25) { dp = dd; par = [a, d]; } }));
      if (!par) return null;
      lotes = [{ t: n, x: (par[0].x + par[1].x) / 2, y: (par[0].y + par[1].y) / 2, fh: (par[0].fh + par[1].fh) / 2 }];
      aprox = true;
    }
    const rotQ = q ? itens.filter((i) => { const c = limpa(i.t); return c === "QUADRA" + q || c === "QD" + q || c === "QD." + q || c === "Q" + q || c === "Q-" + q || c === q; }) : [];
    // Rótulo por extenso vale mais que a letra sozinha (o "N" da rosa dos ventos).
    const fortes = rotQ.filter((i) => limpa(i.t).length > q.length);
    const rots = fortes.length ? fortes : rotQ;
    let melhor = lotes[0], quad = null, dm = Infinity;
    if (rots.length) lotes.forEach((l) => rots.forEach((r) => { const d = Math.hypot(l.x - r.x, l.y - r.y); if (d < dm) { dm = d; melhor = l; quad = r; } }));
    return { lote: melhor, quadra: quad, varios: lotes.length > 1, aprox };
  }

  async function montarVisor(el, it) {
    if (!el || !it) return;
    el.innerHTML = `<div class="fm-carregando">Abrindo o mapa…</div>`;
    // 28/12/2026: renova o acesso aos arquivos (cookie do /arquivo) antes de abrir; com ele vencido o visor mostrava
    // "Faça login no Integra para abrir este arquivo".
    try { if (typeof window.sbToken === "function") await window.sbToken(); } catch (e) {}
    let r;
    try { r = await rasterizar(it.url, it.nome); }
    catch (e) {
      el.innerHTML = `<iframe src="${esc(it.url)}#view=Fit&navpanes=0&pagemode=none" title="${esc(it.rot)}"></iframe>`;
      return;
    }
    el.innerHTML = `<img class="fm-zimg" src="${esc(r.src)}" alt="${esc(it.rot)}" draggable="false">
      <div class="fm-zbar">
        <button type="button" data-fmz="-" title="Diminuir">−</button>
        <span data-fmzp>100%</span>
        <button type="button" data-fmz="+" title="Aumentar">+</button>
        <button type="button" data-fmz="fit" title="Ver o mapa inteiro">Ajustar</button>
      </div>
      <div class="fm-zdica">Roda do mouse: zoom · arraste para mover · duplo clique: aproximar</div>`;
    const img = el.querySelector(".fm-zimg");
    const camada = document.createElement("div");
    camada.className = "fm-zcamada";
    camada.style.width = r.w + "px"; camada.style.height = r.h + "px"; camada.style.transformOrigin = "0 0";
    img.after(camada);
    const st = { k: 1, x: 0, y: 0, fit: 1 };
    const aplicar = () => {
      img.style.transform = `translate(${st.x}px, ${st.y}px) scale(${st.k})`;
      camada.style.transform = img.style.transform;
      camada.style.setProperty("--fmk", String(st.k));
      const p = el.querySelector("[data-fmzp]"); if (p) p.textContent = Math.round(st.k / st.fit * 100) + "%";
    };
    const ajustar = () => {
      const W = el.clientWidth, H = el.clientHeight;
      if (!W || !H) return;
      st.fit = Math.min(W / r.w, H / r.h) * 0.98;
      st.k = st.fit; st.x = (W - r.w * st.k) / 2; st.y = (H - r.h * st.k) / 2;
      aplicar();
    };
    const zoom = (f, cx, cy) => {
      const W = el.clientWidth, H = el.clientHeight;
      if (cx == null) { cx = W / 2; cy = H / 2; }
      const nk = Math.max(st.fit * 0.5, Math.min(st.fit * 40, st.k * f));
      const f2 = nk / st.k;
      st.x = cx - (cx - st.x) * f2; st.y = cy - (cy - st.y) * f2; st.k = nk;
      aplicar();
    };
    img.style.transformOrigin = "0 0";
    img.style.width = r.w + "px"; img.style.height = r.h + "px";
    ajustar();
    el.addEventListener("wheel", (e) => {
      e.preventDefault();
      const b = el.getBoundingClientRect();
      zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - b.left, e.clientY - b.top);
    }, { passive: false });
    el.addEventListener("dblclick", (e) => { const b = el.getBoundingClientRect(); zoom(2, e.clientX - b.left, e.clientY - b.top); });
    let arr = null;
    el.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".fm-zbar")) return;
      arr = { px: e.clientX, py: e.clientY, x: st.x, y: st.y }; el.setPointerCapture(e.pointerId); el.classList.add("is-arrastando");
    });
    el.addEventListener("pointermove", (e) => { if (!arr) return; st.x = arr.x + e.clientX - arr.px; st.y = arr.y + e.clientY - arr.py; aplicar(); });
    const solta = () => { arr = null; el.classList.remove("is-arrastando"); };
    el.addEventListener("pointerup", solta); el.addEventListener("pointercancel", solta);
    el.querySelector(".fm-zbar").addEventListener("click", (e) => {
      const b = e.target.closest("[data-fmz]"); if (!b) return;
      const v = b.dataset.fmz;
      if (v === "fit") ajustar(); else if (v === "lote") verLote(); else zoom(v === "+" ? 1.4 : 1 / 1.4);
    });
    // Quadra e lote do cliente destacados, já aproximado no lote.
    let alvo = null;
    const verLote = () => {
      if (!alvo) return;
      const W = el.clientWidth, H = el.clientHeight;
      st.k = st.fit * 3;
      st.x = W / 2 - alvo.x * r.escala * st.k; st.y = H / 2 - alvo.y * r.escala * st.k;
      aplicar();
    };
    const ctx = window._fichaMapasAtual || {};
    const lote = numeroDoLote(ctx.unidade);
    if (lote) {
      let achado = null;
      try { achado = acharLote(await textoDoPdf(it.url, it.nome), ctx.quadra, lote); } catch (e) {}
      const rotulo = (ctx.quadra ? ctx.quadra + "-" : "") + lote;
      if (achado) {
        alvo = achado.lote;
        const px = (p) => ({ x: p.x * r.escala, y: p.y * r.escala, fh: p.fh * r.escala });
        const L = px(achado.lote);
        const raio = Math.max(L.fh * 1.9, 14);
        let html = `<div class="fm-marca-lote" style="left:${L.x}px;top:${L.y}px;width:${raio * 2}px;height:${raio * 2}px"></div>
          <div class="fm-marca-rot" style="left:${L.x}px;top:${L.y - raio}px">Lote ${esc(rotulo)}${achado.aprox ? " (aprox.)" : ""}</div>`;
        if (achado.quadra) {
          const Q = px(achado.quadra);
          const rq = Math.max(Q.fh * 2.2, 16);
          html += `<div class="fm-marca-quadra" style="left:${Q.x}px;top:${Q.y}px;width:${rq * 2}px;height:${rq * 2}px"></div>`;
        }
        camada.innerHTML = html;
        el.querySelector(".fm-zbar").insertAdjacentHTML("afterbegin", `<button type="button" data-fmz="lote" class="fm-zlote" title="Centralizar no lote do cliente">Ver lote</button>`);
        verLote();
      } else {
        let semTexto = ehImagem(it.nome);
        if (!semTexto) { try { semTexto = !(await textoDoPdf(it.url, it.nome)).some((i) => /\d/.test(i.t)); } catch (e) {} }
        el.insertAdjacentHTML("beforeend", `<div class="fm-zaviso">${semTexto ? `Este mapa não tem os números como texto (é desenho ou imagem), então não consigo marcar o lote ${esc(rotulo)} sozinho.` : `Não achei o lote ${esc(rotulo)} no texto deste mapa.`}</div>`);
      }
    }
    if (window.ResizeObserver) { let w0 = el.clientWidth; new ResizeObserver(() => { if (Math.abs(el.clientWidth - w0) > 4) { w0 = el.clientWidth; ajustar(); if (alvo) verLote(); } }).observe(el); }
  }
  function montarVisores(raiz) {
    const ctx = window._fichaMapasAtual; if (!ctx) return;
    (raiz || document).querySelectorAll("[data-fmvisor]").forEach((el) => {
      if (el.dataset.fmok) return; el.dataset.fmok = "1";
      montarVisor(el, ctx.itens[+el.dataset.fmvisor] || ctx.itens[0]);
    });
  }

  /* ---------- Google Maps do bairro com o contorno (OpenStreetMap) ---------- */
  const normTxt = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
  function partesEmp(empNome, empId) {
    let n = String(empNome || (typeof window.knownCostCenterName === "function" ? window.knownCostCenterName(empId) : "") || "").trim();
    n = n.replace(/^\s*\d{3,6}\s*-\s*/, "").replace(/_/g, " ").trim();
    const p = n.split(/\s*-\s*/).map((x) => x.trim()).filter(Boolean);
    return p.length >= 2 ? { cidade: p[0], bairro: p.slice(1).join(" ") } : { cidade: "", bairro: n };
  }
  const cacheBairro = new Map();
  function acharBairro(bairro, cidade) {
    const chave = normTxt(bairro + "|" + cidade);
    if (cacheBairro.has(chave)) return cacheBairro.get(chave);
    const pr = (async () => {
      const busca = async (q) => {
        const u = "https://nominatim.openstreetmap.org/search?format=jsonv2&polygon_geojson=1&addressdetails=1&countrycodes=br&limit=8&q=" + encodeURIComponent(q);
        const r = await fetch(u, { headers: { "Accept-Language": "pt-BR" } });
        return r.ok ? r.json() : [];
      };
      const cid = normTxt(cidade);
      const daCidade = (x) => !cid || normTxt(x.display_name).includes(cid);
      // 15/12/2026: "DESMEMBRAMENTO GLEBA C" não é bairro: tira o ruído; sem nome que sobre, vai direto para a cidade.
      const limpo = normTxt(bairro).replace(/\b(DESMEMBRAMENTO|GLEBA|LOTEAMENTO|RESIDENCIAL|CONDOMINIO|FASE|ETAPA|[A-Z]|[IVX]+|\d+)\b/g, " ").replace(/\s+/g, " ").trim();
      const TIPOS = ["suburb", "neighbourhood", "quarter", "residential", "hamlet", "city_district", "borough"];
      if (limpo.length >= 3) {
        const lista = (await busca([bairro, cidade, "São Paulo", "Brasil"].filter(Boolean).join(", ")))
          .filter((x) => daCidade(x) && TIPOS.includes(x.addresstype) && normTxt(x.name) !== cid);
        const poli = lista.find((x) => x.geojson && /Polygon/.test(x.geojson.type));
        if (poli) return { tipo: "poligono", geo: poli.geojson, lat: +poli.lat, lon: +poli.lon };
        const pt = lista[0];
        if (pt) return { tipo: "ponto", lat: +pt.lat, lon: +pt.lon, bb: (pt.boundingbox || []).map(Number) };
      }
      if (cidade) {
        const cs = await busca(cidade + ", São Paulo, Brasil");
        const c = cs.find((x) => ["city", "town", "municipality", "village"].includes(x.addresstype) && normTxt(x.name) === cid) || cs[0];
        if (c) return { tipo: "cidade", lat: +c.lat, lon: +c.lon, bb: (c.boundingbox || []).map(Number) };
      }
      return null;
    })();
    cacheBairro.set(chave, pr);
    pr.catch(() => cacheBairro.delete(chave));
    return pr;
  }
  /* 15/12/2026: bairro digitado pelo usuário, gravado por empreendimento (vale para todos). */
  const CFG_BAIRRO = "mapas_bairro_emp";
  let bairrosSalvos = null;
  async function lerBairros() {
    if (bairrosSalvos) return bairrosSalvos;
    let d = {};
    try { const s = window.DadosNucleo && await window.DadosNucleo.lerSetting(CFG_BAIRRO); d = (s && s.exists && s.exists() && s.data()) || {}; } catch (e) {}
    bairrosSalvos = d;
    return d;
  }
  async function gravarBairro(empId, nome) {
    if (!empId) return;
    (bairrosSalvos = bairrosSalvos || {})[empId] = nome;
    try { if (window.DadosNucleo) await window.DadosNucleo.gravarSetting(CFG_BAIRRO, { [empId]: nome }, { merge: true }); } catch (e) {}
  }

  /* 15/12/2026: acha o loteamento pelas ruas escritas no projeto: procura cada rua na cidade (OpenStreetMap) e
     fica com o grupo de ruas que ficam juntas (a menos de 1 km). Precisa de pelo menos 2 ruas no mesmo lugar. */
  const cacheRuas = new Map();
  const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
  function acharPelasRuas(ruas, cidade, aviso) {
    const chave = normTxt(cidade + "|" + ruas.join("|"));
    if (cacheRuas.has(chave)) return cacheRuas.get(chave);
    const pr = (async () => {
      const cid = normTxt(cidade);
      const achadas = [];
      for (let k = 0; k < ruas.length; k++) {
        if (aviso) aviso("Procurando as ruas do projeto na cidade (" + (k + 1) + "/" + ruas.length + ")…");
        if (k) await espera(1100); // regra do OpenStreetMap: 1 consulta por segundo
        const u = "https://nominatim.openstreetmap.org/search?format=jsonv2&polygon_geojson=1&countrycodes=br&limit=6"
          + "&street=" + encodeURIComponent(ruas[k]) + "&city=" + encodeURIComponent(cidade) + "&state=" + encodeURIComponent("São Paulo");
        let l = [];
        try { const r = await fetch(u, { headers: { "Accept-Language": "pt-BR" } }); l = r.ok ? await r.json() : []; } catch (e) {}
        (Array.isArray(l) ? l : []).filter((x) => (!cid || normTxt(x.display_name).includes(cid)) && (x.category === "highway" || x.class === "highway" || x.addresstype === "road"))
          .forEach((x) => achadas.push({ rua: ruas[k], lat: +x.lat, lon: +x.lon, geo: x.geojson || null }));
      }
      const dist = (a, b) => { const R = 6371000, f = Math.PI / 180; const dx = (b.lon - a.lon) * f * Math.cos(((a.lat + b.lat) / 2) * f), dy = (b.lat - a.lat) * f; return Math.hypot(dx, dy) * R; };
      let melhor = [];
      achadas.forEach((a) => {
        const grupo = achadas.filter((b) => dist(a, b) <= 1000);
        const nomes = new Set(grupo.map((g) => g.rua));
        if (nomes.size > new Set(melhor.map((g) => g.rua)).size) melhor = grupo;
      });
      const nomes = Array.from(new Set(melhor.map((g) => g.rua)));
      if (nomes.length < 2) return null;
      return { tipo: "ruas", ruas: nomes, itens: melhor };
    })();
    cacheRuas.set(chave, pr);
    pr.catch(() => cacheRuas.delete(chave));
    return pr;
  }
  async function ruasDosMapas() {
    const ctx = window._fichaMapasAtual; if (!ctx || !ctx.itens.length) return [];
    const nomes = [];
    for (const it of ctx.itens.slice(0, 3)) {
      try { ruasDoProjeto(await textoDoPdf(it.url, it.nome)).forEach((n) => { if (!nomes.some((x) => normTxt(x) === normTxt(n))) nomes.push(n); }); } catch (e) {}
    }
    return nomes.slice(0, 8);
  }

  /* 15/12/2026: lote no mapa pela posição dele no projeto. No PDF, cada nome de rua é um ponto da rua com a direção
     do texto; o lote fica entre duas ruas paralelas e duas transversais (frações s e t). No mapa, as mesmas ruas
     (OpenStreetMap) dão os cantos do quarteirão; o lote vai para o mesmo lugar entre eles. Posição aproximada. */
  const TIPO_RUA = "(?:RUA|R\\.?|AVENIDA|AV\\.?|ALAMEDA|AL\\.?|TRAVESSA|ESTRADA)";
  function ruasComPosicao(itens, nomes) {
    let txt = "", ant = "";
    const pos = [];
    (itens || []).forEach((i, k) => {
      const t = normTxt(i.t).replace(/[^A-Z0-9 .']/g, " ");
      if (!t.trim()) return;
      txt += (ant.length === 1 && t.trim().length === 1 ? "" : " ");
      pos.push([txt.length, txt.length + t.length, k]);
      txt += t; ant = t.trim();
    });
    const out = [];
    (nomes || []).forEach((nome) => {
      const ws = normTxt(nome).split(" ").slice(1).filter(Boolean);
      if (!ws.length) return;
      const re = new RegExp(TIPO_RUA + "\\s*" + ws.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s*") + "(?![A-Z])", "g");
      let m;
      while ((m = re.exec(txt))) {
        const a = m.index, b = m.index + m[0].length;
        const its = pos.filter((p) => p[1] > a && p[0] < b).map((p) => itens[p[2]]);
        if (!its.length) continue;
        const x = its.reduce((t, i) => t + i.x, 0) / its.length, y = its.reduce((t, i) => t + i.y, 0) / its.length;
        const f = its[0], l = its[its.length - 1], fh = Math.max(...its.map((i) => i.fh || 1));
        let ux = f.ux == null ? 1 : f.ux, uy = f.uy == null ? 0 : f.uy;
        const dx = l.x - f.x, dy = l.y - f.y, d = Math.hypot(dx, dy);
        if (its.length > 1 && d > fh * 1.5) { ux = dx / d; uy = dy / d; }
        out.push({ rua: nome, x, y, ux, uy });
      }
    });
    return out;
  }
  const cruz = (ax, ay, bx, by) => ax * by - ay * bx;
  /** Lote entre as ruas do PDF: { A, B (paralelas), C, D (transversais), s, t } ou null. */
  function loteEntreRuas(P, rotulos) {
    const porRua = {};
    rotulos.forEach((r) => { const d = Math.hypot(r.x - P.x, r.y - P.y); if (!porRua[r.rua] || d < porRua[r.rua].d) porRua[r.rua] = Object.assign({ d }, r); });
    const ruas = Object.values(porRua);
    if (ruas.length < 3) return null;
    // Direção de referência: a rua mais perto do lote (distância perpendicular).
    const perp = (r) => Math.abs(cruz(r.ux, r.uy, P.x - r.x, P.y - r.y));
    const ref = ruas.slice().sort((a, b) => perp(a) - perp(b))[0];
    const u0 = { x: ref.ux, y: ref.uy }, n0 = { x: -u0.y, y: u0.x };
    // Distância, a partir do lote e ao longo do eixo, até a reta da rua (com sinal).
    const ate = (r, ax) => { const den = cruz(ax.x, ax.y, r.ux, r.uy); return Math.abs(den) < 0.2 ? null : cruz(r.x - P.x, r.y - P.y, r.ux, r.uy) / den; };
    const par = [], tra = [];
    ruas.forEach((r) => { const c = Math.abs(r.ux * u0.x + r.uy * u0.y); if (c > 0.82) { const l = ate(r, n0); if (l != null) par.push(Object.assign({ l }, r)); } else if (c < 0.57) { const l = ate(r, u0); if (l != null) tra.push(Object.assign({ l }, r)); } });
    // Duas de cada: uma de cada lado; sem um dos lados, as duas mais perto (o lote fica fora delas, por extrapolação).
    const par2 = (lista) => {
      const neg = lista.filter((r) => r.l < 0).sort((a, b) => b.l - a.l), pos = lista.filter((r) => r.l > 0).sort((a, b) => a.l - b.l);
      if (neg.length && pos.length) return [neg[0], pos[0]];
      const um = (neg.length ? neg : pos);
      return um.length >= 2 ? [um[0], um[1]] : um.length ? [um[0]] : null;
    };
    const p = par2(par), q = par2(tra);
    if (!p || !q || p.length + q.length < 3) return null;
    const fr = (x) => (x.length === 2 ? (0 - x[0].l) / (x[1].l - x[0].l) : null);
    return { A: p[0], B: p[1] || null, C: q[0], D: q[1] || null, s: fr(p), t: fr(q), P: { x: P.x, y: P.y } };
  }
  // Mapa: linhas das ruas em metros (projeção local) e cruzamentos.
  function projetor(lat0, lon0) {
    const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
    return { xy: (lat, lon) => ({ x: (lon - lon0) * kx, y: (lat - lat0) * ky }), ll: (p) => [lat0 + p.y / ky, lon0 + p.x / kx] };
  }
  function linhasDe(geos, pr) {
    const out = [];
    const add = (cs) => { if (cs.length >= 2) out.push(cs.map((c) => pr.xy(c[1], c[0]))); };
    geos.forEach((g) => {
      if (!g) return;
      if (g.type === "LineString") add(g.coordinates);
      else if (g.type === "MultiLineString") g.coordinates.forEach(add);
      else if (g.type === "Polygon") add(g.coordinates[0]);
    });
    // Ponta de cada linha estendida em 60 m (rua que termina um pouco antes do cruzamento no OpenStreetMap).
    return out.map((l) => {
      const ext = (a, b) => { const d = Math.hypot(a.x - b.x, a.y - b.y) || 1; return { x: a.x + (a.x - b.x) / d * 60, y: a.y + (a.y - b.y) / d * 60 }; };
      return [ext(l[0], l[1])].concat(l, [ext(l[l.length - 1], l[l.length - 2])]);
    });
  }
  function cruzamento(L1, L2, perto) {
    let melhor = null, dm = Infinity;
    L1.forEach((a) => L2.forEach((b) => {
      for (let i = 0; i < a.length - 1; i++) for (let j = 0; j < b.length - 1; j++) {
        const p = a[i], r = { x: a[i + 1].x - p.x, y: a[i + 1].y - p.y }, q = b[j], s = { x: b[j + 1].x - q.x, y: b[j + 1].y - q.y };
        const den = cruz(r.x, r.y, s.x, s.y); if (Math.abs(den) < 1e-9) continue;
        const t = cruz(q.x - p.x, q.y - p.y, s.x, s.y) / den, u = cruz(q.x - p.x, q.y - p.y, r.x, r.y) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        const X = { x: p.x + t * r.x, y: p.y + t * r.y }, d = perto ? Math.hypot(X.x - perto.x, X.y - perto.y) : 0;
        if (d < dm) { dm = d; melhor = X; }
      }
    }));
    return melhor;
  }
  /** Ponto do lote no mapa (metros): bilinear entre os 4 cantos do quarteirão. ruasMapa: { nome normalizado → [linhas] }. */
  function pontoNoMapa(sit, ruasMapa, centro) {
    const L = (r) => (r ? ruasMapa[normTxt(r.rua)] : null);
    const X = (a, b) => { const la = L(a), lb = L(b); return la && lb ? cruzamento(la, lb, centro) : null; };
    const AC = X(sit.A, sit.C), AD = X(sit.A, sit.D), BC = X(sit.B, sit.C), BD = X(sit.B, sit.D);
    const lerp = (p, q, k) => ({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k });
    if (AC && AD && BC && BD) return lerp(lerp(AC, AD, sit.t), lerp(BC, BD, sit.t), sit.s);
    // Faltou um canto (só 3 ruas): semelhança projeto → mapa pelos cruzamentos que existem (escala e giro, sem espelhar:
    // no PDF o y cresce para baixo, no mapa para o norte).
    const xp = (a, b) => { if (!a || !b) return null; const den = cruz(a.ux, a.uy, b.ux, b.uy); if (Math.abs(den) < 1e-6) return null;
      const k = cruz(b.x - a.x, b.y - a.y, b.ux, b.uy) / den; return { x: a.x + k * a.ux, y: -(a.y + k * a.uy) }; };
    const pares = [[sit.A, sit.C, AC], [sit.A, sit.D, AD], [sit.B, sit.C, BC], [sit.B, sit.D, BD]].map((c) => [xp(c[0], c[1]), c[2]]).filter((c) => c[0] && c[1]);
    if (pares.length < 2 || !sit.P) return null;
    const n = pares.length, mz = { x: 0, y: 0 }, mw = { x: 0, y: 0 };
    pares.forEach(([z, w]) => { mz.x += z.x / n; mz.y += z.y / n; mw.x += w.x / n; mw.y += w.y / n; });
    let ar = 0, ai = 0, nz = 0;
    pares.forEach(([z, w]) => { const zx = z.x - mz.x, zy = z.y - mz.y, wx = w.x - mw.x, wy = w.y - mw.y; ar += wx * zx + wy * zy; ai += wy * zx - wx * zy; nz += zx * zx + zy * zy; });
    if (nz < 1e-9) return null;
    ar /= nz; ai /= nz;
    const zx = sit.P.x - mz.x, zy = -sit.P.y - mz.y;
    return { x: mw.x + ar * zx - ai * zy, y: mw.y + ai * zx + ar * zy };
  }
  // Ruas inteiras no OpenStreetMap (Overpass) dentro da área achada; sem resposta, fica a geometria do Nominatim.
  const cacheOver = new Map();
  function ruasOverpass(bb) {
    const k = bb.map((v) => v.toFixed(4)).join(",");
    if (cacheOver.has(k)) return cacheOver.get(k);
    const q = `[out:json][timeout:20];way["highway"]["name"](${bb[0]},${bb[1]},${bb[2]},${bb[3]});out geom;`;
    const pr = fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: "data=" + encodeURIComponent(q), headers: { "Content-Type": "application/x-www-form-urlencoded" } })
      .then((r) => (r.ok ? r.json() : { elements: [] }))
      .then((j) => (j.elements || []).filter((e) => e.geometry && e.tags && e.tags.name).map((e) => ({ nome: e.tags.name, geo: { type: "LineString", coordinates: e.geometry.map((g) => [g.lon, g.lat]) } })))
      .catch(() => []);
    cacheOver.set(k, pr);
    return pr;
  }
  /** Acha o lote do cliente no mapa: { lat, lon, rotulo, ruas:{A,B,C,D} } ou { erro }. */
  async function loteNoMapa(achadoRuas) {
    const ctx = window._fichaMapasAtual || {};
    const lote = numeroDoLote(ctx.unidade);
    if (!lote || !achadoRuas || !achadoRuas.itens || !achadoRuas.itens.length) return null;
    let sit = null;
    for (const it of (ctx.itens || []).slice(0, 3)) {
      let itens = [];
      try { itens = await textoDoPdf(it.url, it.nome); } catch (e) { continue; }
      const ach = acharLote(itens, ctx.quadra, lote);
      if (!ach) continue;
      const nomes = ruasDoProjeto(itens).concat(achadoRuas.ruas || []).filter((n, i, a) => a.findIndex((x) => normTxt(x) === normTxt(n)) === i);
      sit = loteEntreRuas(ach.lote, ruasComPosicao(itens, nomes));
      if (sit) break;
    }
    if (!sit) return { erro: "não deu para posicionar o lote (o projeto não mostra as ruas em volta dele)" };
    const its = achadoRuas.itens, lat0 = its.reduce((t, g) => t + g.lat, 0) / its.length, lon0 = its.reduce((t, g) => t + g.lon, 0) / its.length;
    const pr = projetor(lat0, lon0);
    const geos = {};
    const junta = (nome, geo) => { const k = normTxt(nome); if (geo) (geos[k] = geos[k] || []).push(geo); };
    // Overpass: ruas com o mesmo nome (sem acento) dentro de ~1,5 km do centro.
    const dLat = 1500 / 110540, dLon = 1500 / (111320 * Math.cos(lat0 * Math.PI / 180));
    const over = await ruasOverpass([lat0 - dLat, lon0 - dLon, lat0 + dLat, lon0 + dLon]);
    const querem = [sit.A, sit.B, sit.C, sit.D].filter(Boolean).map((r) => normTxt(r.rua));
    over.forEach((w) => { const k = normTxt(w.nome); if (querem.indexOf(k) >= 0) junta(k, w.geo); });
    its.forEach((g) => { const k = normTxt(g.rua); if (!geos[k]) junta(k, g.geo); });
    const ruasMapa = {};
    Object.keys(geos).forEach((k) => { ruasMapa[k] = linhasDe(geos[k], pr); });
    const P = pontoNoMapa(sit, ruasMapa, { x: 0, y: 0 });
    if (!P) return { erro: "não deu para posicionar o lote (faltam ruas em volta dele no mapa)" };
    const [lat, lon] = pr.ll(P);
    return { lat, lon, rotulo: (ctx.quadra ? ctx.quadra + "-" : "") + lote, ruas: sit };
  }
  async function marcarLoteNoMapa(map, achadoRuas, legEl) {
    let r = null;
    try { r = await loteNoMapa(achadoRuas); } catch (e) { r = { erro: "não deu para posicionar o lote" }; }
    if (!r || !map._loaded) return;
    if (r.erro) { if (legEl) legEl.textContent += " · " + r.erro; return; }
    const ll = [r.lat, r.lon];
    L.circle(ll, { radius: 25, color: "#ea580c", weight: 2, fillColor: "#fb923c", fillOpacity: 0.3, dashArray: "5 4" }).addTo(map);
    L.circleMarker(ll, { radius: 6, color: "#fff", weight: 2, fillColor: "#ea580c", fillOpacity: 1 }).addTo(map)
      .bindTooltip("Lote " + r.rotulo + " (posição aproximada)", { permanent: true, direction: "top", className: "fm-glote-rot", offset: [0, -8] });
    const ver = () => { map.stop(); map.setView(ll, 18, { animate: false }); };
    const Bt = L.Control.extend({ options: { position: "bottomright" }, onAdd: () => {
      const b = L.DomUtil.create("button", "fm-glote-bt"); b.type = "button"; b.textContent = "Ver lote"; b.title = "Centralizar no lote do cliente";
      L.DomEvent.disableClickPropagation(b); L.DomEvent.on(b, "click", ver); return b; } });
    new Bt().addTo(map);
    // Zoom ainda animando (fitBounds das ruas): espera terminar, senão ele volta ao zoom anterior.
    if (map._animatingZoom) map.once("zoomend", () => setTimeout(ver, 0)); else ver();
    const S = r.ruas;
    const lista = (a, b) => (b ? a.rua + " e " + b.rua : a.rua);
    if (legEl) legEl.textContent = "Lote " + r.rotulo + " (aproximado, pela posição no projeto): " + (S.B ? "entre " : "na ") + lista(S.A, S.B) + ", perto da " + lista(S.C, S.D);
  }

  async function montarGoogle(el, opt) {
    opt = opt || {};
    const cidade = el.dataset.fmcidade || "";
    const empId = el.dataset.fmemp || "";
    const qCidade = cidade ? cidade + ", SP, Brasil" : (el.dataset.fmq || "");
    const col = el.closest(".fm-col");
    const linkGoogle = (q) => { const a = col && col.querySelector("header a.fm-glink"); if (a && q) a.href = urlGoogle(q, false); };
    const embed = (q) => { linkGoogle(q); el.innerHTML = `<iframe src="${esc(urlGoogle(q, true))}" title="Google Maps" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>`; };
    const inp = col && col.querySelector(".fm-bairro input");
    const salvos = await lerBairros();
    const digitado = opt.bairro || salvos[empId] || "";
    if (inp && digitado && !inp.value) inp.value = digitado;
    const carreg = el.querySelector(".fm-carregando");
    const aviso = (t) => { const c = el.querySelector(".fm-carregando") || carreg; if (c) c.textContent = t; else { const g = el.querySelector(".fm-gleg"); if (g) g.textContent = t; } };
    let achado = null, bairroUsado = "";
    if (window.L) {
      if (digitado) { try { const a = await acharBairro(digitado, cidade); if (a && a.tipo !== "cidade") { achado = a; bairroUsado = digitado; } } catch (e) {} }
      if (!achado) { try { achado = await acharBairro(el.dataset.fmbairro || "", cidade); if (achado && achado.tipo !== "cidade") bairroUsado = el.dataset.fmbairro || ""; } catch (e) {} }
      // Ponto aproximado ou só a cidade (e nada digitado que tenha achado): as ruas do projeto localizam melhor.
      if (cidade && !(digitado && bairroUsado === digitado) && (!achado || achado.tipo !== "poligono")) {
        try {
          const ruas = await ruasDosMapas();
          if (ruas.length >= 2) { const pr = await acharPelasRuas(ruas, cidade, aviso); if (pr) { achado = pr; bairroUsado = ""; } }
        } catch (e) {}
      }
    }
    if (!achado || !window.L) return embed(digitado ? digitado + ", " + qCidade : achado && achado.tipo !== "cidade" ? (el.dataset.fmq || qCidade) : qCidade);
    if (achado.tipo === "cidade") linkGoogle(qCidade);
    else if (achado.tipo === "ruas") linkGoogle(achado.ruas[0] + ", " + qCidade);
    else linkGoogle(bairroUsado ? bairroUsado + ", " + qCidade : el.dataset.fmq || qCidade);
    const velho = el.querySelector(".fm-gmap"); if (velho) { if (velho._fmRO) velho._fmRO.disconnect(); if (velho._fmMap) { velho._fmMap.stop(); velho._fmMap.remove(); } }
    el.innerHTML = `<div class="fm-gmap"></div><div class="fm-gleg"></div>`;
    const box = el.querySelector(".fm-gmap");
    // Zoom pela roda do mouse, sem Ctrl.
    const map = L.map(box, { zoomControl: true, attributionControl: false, scrollWheelZoom: true, wheelPxPerZoomLevel: 80 });
    const tRuas = L.tileLayer("https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}", { maxZoom: 21, subdomains: ["mt0", "mt1", "mt2", "mt3"] });
    const sat = L.tileLayer("https://{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}", { maxZoom: 21, subdomains: ["mt0", "mt1", "mt2", "mt3"] });
    box._fmMap = map;
    const c0 = achado.tipo === "ruas" ? achado.itens[0] : achado;
    map.setView([c0.lat, c0.lon], achado.tipo === "cidade" ? 13 : 15);
    tRuas.addTo(map);
    L.control.layers({ "Mapa": tRuas, "Satélite": sat }, {}, { position: "topright" }).addTo(map);
    const estilo = { color: "#dc2626", weight: 3, fillColor: "#dc2626", fillOpacity: 0.08, dashArray: "6 4" };
    let leg;
    if (achado.tipo === "ruas") {
      const grupo = L.featureGroup().addTo(map);
      achado.itens.forEach((g) => {
        if (g.geo) L.geoJSON(g.geo, { style: { color: "#dc2626", weight: 6, opacity: 0.75 } }).bindTooltip(g.rua).addTo(grupo);
        else L.circleMarker([g.lat, g.lon], { radius: 6, color: "#dc2626" }).bindTooltip(g.rua).addTo(grupo);
      });
      const b = grupo.getBounds();
      if (b.isValid()) { map.fitBounds(b.pad(0.25), { maxZoom: 17 }); L.rectangle(b.pad(0.2), Object.assign({}, estilo, { weight: 2 })).addTo(map); }
      leg = "Localizado pelas ruas do projeto: " + achado.ruas.join(", ");
    } else if (achado.tipo === "poligono") {
      const forma = L.geoJSON(achado.geo, { style: estilo }).addTo(map);
      map.fitBounds(forma.getBounds(), { padding: [30, 30] });
      leg = "Contorno do bairro" + (bairroUsado && bairroUsado === digitado ? " " + bairroUsado : "") + " (OpenStreetMap)";
    } else if (achado.tipo === "ponto") {
      let raio = 700;
      const bb = achado.bb;
      if (bb && bb.length === 4) raio = Math.max(raio, Math.min(3000, map.distance([bb[0], bb[2]], [bb[1], bb[3]]) / 2));
      const forma = L.circle([achado.lat, achado.lon], Object.assign({ radius: raio }, estilo)).addTo(map);
      map.fitBounds(forma.getBounds(), { padding: [30, 30] });
      leg = "Área aproximada do bairro" + (bairroUsado && bairroUsado === digitado ? " " + bairroUsado : "");
    } else {
      const bb = achado.bb;
      if (bb && bb.length === 4) map.fitBounds([[bb[0], bb[2]], [bb[1], bb[3]]], { padding: [10, 10], maxZoom: 14 });
      leg = "Bairro não localizado: mostrando a cidade. Digite o nome do bairro acima.";
    }
    el.querySelector(".fm-gleg").textContent = leg;
    // 15/12/2026: lote do cliente no mapa (pelas ruas em volta dele no projeto). Com o bairro achado, procura as ruas também.
    (async () => {
      let pr = achado.tipo === "ruas" ? achado : null;
      if (!pr && cidade && achado.tipo !== "cidade") { try { const ruas = await ruasDosMapas(); if (ruas.length >= 3) pr = await acharPelasRuas(ruas, cidade); } catch (e) {} }
      if (pr) await marcarLoteNoMapa(map, pr, el.querySelector(".fm-gleg"));
    })();
    if (window.ResizeObserver) { box._fmRO = new ResizeObserver(() => { if (box.isConnected) map.invalidateSize(); }); box._fmRO.observe(box); }
    return achado;
  }
  // Campo "Bairro": procura o nome digitado na cidade; achou → redesenha e grava para o empreendimento.
  async function procurarBairro(form) {
    const col = form.closest(".fm-col"); const el = col && col.querySelector(".fm-gbox");
    const inp = form.querySelector("input"); const msg = form.querySelector(".fm-bairro-msg");
    const nome = String(inp.value || "").trim();
    if (!el || nome.length < 3) { if (msg) msg.textContent = "Digite o nome do bairro."; return; }
    const cidade = el.dataset.fmcidade || "";
    const btn = form.querySelector("button"); btn.disabled = true; if (msg) msg.textContent = "Procurando…";
    let a = null;
    try { a = await acharBairro(nome, cidade); } catch (e) {}
    btn.disabled = false;
    if (!a || a.tipo === "cidade") { if (msg) msg.textContent = "Não achei esse bairro" + (cidade ? " em " + cidade : "") + "."; return; }
    if (msg) msg.textContent = "";
    await gravarBairro(el.dataset.fmemp || "", nome);
    await montarGoogle(el, { bairro: nome });
  }
  function montarGoogles(raiz) {
    (raiz || document).querySelectorAll("[data-fmq]").forEach((el) => { if (el.dataset.fmok) return; el.dataset.fmok = "1"; montarGoogle(el); });
  }
  function montar(raiz) { montarGoogles(raiz); montarVisores(raiz); icones(); }

  function chipsHtml(ctx) {
    if (!ctx.itens.length) return "";
    const i = ctx.sel;
    return `<div class="fm-chips">${ctx.itens.map((it, k) => `<button type="button" class="fm-chip${k === i ? " is-on" : ""}" onclick="FichaMapas.selecionar(${k})">${esc(it.rot)}</button>`).join("")}</div>
      <div class="fm-acoes">
        <button type="button" class="btn btn-outline btn-sm" onclick="FichaMapas.visualizar(FichaMapas.sel())" title="Ver em tela cheia"><i data-lucide="maximize-2"></i> Visualizar</button>
        <button type="button" class="btn btn-outline btn-sm" onclick="FichaMapas.baixar(FichaMapas.sel())"><i data-lucide="download"></i> Baixar</button>
        <button type="button" class="btn btn-outline btn-sm" onclick="FichaMapas.novaAba(FichaMapas.sel())"><i data-lucide="external-link"></i> Nova aba</button>
      </div>`;
  }
  // Painel lado a lado: Google Maps do bairro | mapa do projeto.
  function painelHtml(ctx) {
    const q = buscaGoogle(ctx.empNome, ctx.empId);
    const pe = partesEmp(ctx.empNome, ctx.empId);
    const google = q
      ? `<div class="fm-gbox" data-fmq="${esc(q)}" data-fmemp="${esc(ctx.empId)}" data-fmbairro="${esc(pe.bairro)}" data-fmcidade="${esc(pe.cidade)}"><div class="fm-carregando">Localizando o bairro…</div></div>`
      : `<div class="fm-vazio"><strong>Sem nome do empreendimento para buscar no Google Maps.</strong></div>`;
    return `<div class="fm-painel">
      <section class="fm-col">
        <header><span><i data-lucide="map-pinned"></i> Bairro no Google Maps</span>
          ${q ? `<form class="fm-bairro" onsubmit="event.preventDefault();FichaMapas.procurarBairro(this)"><input type="text" placeholder="Nome do bairro" aria-label="Nome do bairro"><button type="submit" class="btn btn-outline btn-sm"><i data-lucide="search"></i> Procurar</button><span class="fm-bairro-msg"></span></form>
          <a class="btn btn-outline btn-sm fm-glink" href="${esc(urlGoogle(q, false))}" target="_blank" rel="noopener"><i data-lucide="external-link"></i> Abrir no Google Maps</a>` : ""}</header>
        <div class="fm-corpo">${google}</div>
      </section>
      <section class="fm-col">
        <header><span><i data-lucide="map"></i> Projeto urbanístico${ctx.quadra ? ` <small>lote da quadra ${esc(ctx.quadra)}</small>` : ""}</span>${chipsHtml(ctx)}</header>
        <div class="fm-corpo fm-visor">${visorHtml(ctx)}</div>
      </section>
    </div>`;
  }
  function repintar() {
    const ctx = window._fichaMapasAtual; if (!ctx) return;
    document.querySelectorAll(".fm-painel").forEach((p) => {
      const cols = p.querySelectorAll(".fm-col");
      const col = cols[1]; if (!col) return;
      const ch = col.querySelector("header .fm-chips"); const ac = col.querySelector("header .fm-acoes");
      if (ch) ch.remove(); if (ac) ac.remove();
      col.querySelector("header").insertAdjacentHTML("beforeend", chipsHtml(ctx));
      col.querySelector(".fm-visor").innerHTML = visorHtml(ctx);
    });
    montar();
  }
  function selecionar(i) { const ctx = window._fichaMapasAtual; if (!ctx || !ctx.itens[i]) return; ctx.sel = i; repintar(); }

  // Janela quase cheia (96vw × 92vh).
  function fechar() {
    const m = document.getElementById("fm-modal"); if (m) m.remove();
    document.removeEventListener("keydown", teclaEsc, true);
  }
  function teclaEsc(e) { if (e.key === "Escape" && document.getElementById("fm-modal") && !document.querySelector("#map-viewer-modal.active")) { e.stopPropagation(); fechar(); } }
  async function abrirJanela(empId, unidade, empNome, bloco) {
    fechar();
    const m = document.createElement("div");
    m.id = "fm-modal"; m.className = "fm-modal";
    m.innerHTML = `<div class="fm-caixa" role="dialog" aria-modal="true" aria-label="Mapas do lote">
      <div class="fm-topo"><div><h3>Mapas do lote</h3><p>${esc([empId, empNome || (typeof window.knownCostCenterName === "function" ? window.knownCostCenterName(empId) : "")].filter(Boolean).join(" - "))}${unidade ? " · " + esc(unidade) : ""} · sem KMZ: veja o bairro e o projeto lado a lado</p></div>
        <button type="button" class="btn btn-fechar" onclick="FichaMapas.fechar()">Fechar</button></div>
      <div class="fm-miolo"><div class="fm-carregando">Carregando mapas…</div></div></div>`;
    m.addEventListener("mousedown", (e) => { if (e.target === m) fechar(); });
    document.body.appendChild(m);
    document.addEventListener("keydown", teclaEsc, true);
    const ctx = await carregar(empId, unidade, bloco, empNome);
    const miolo = m.querySelector(".fm-miolo"); if (!miolo) return;
    miolo.innerHTML = painelHtml(ctx);
    montar(miolo);
  }

  // Cartão da aba Vizinhos: lista com Visualizar e Baixar.
  async function cartaoHtml(empId, unidade, bloco, empNome) {
    const ctx = await carregar(empId, unidade, bloco, empNome);
    const linhas = ctx.itens.map((it, k) => `<tr><td><strong>${esc(it.rot)}</strong></td><td class="fm-arq">${esc(it.nome)}</td>
      <td class="fm-td-acoes"><button type="button" class="btn btn-outline btn-sm" onclick="FichaMapas.visualizar(${k})"><i data-lucide="eye"></i> Visualizar</button>
      <button type="button" class="btn btn-outline btn-sm" onclick="FichaMapas.baixar(${k})"><i data-lucide="download"></i> Baixar</button></td></tr>`).join("");
    return `<div class="fm-cartao">
      <div class="fm-cartao-topo"><strong><i data-lucide="map"></i> Mapa do empreendimento</strong>
        ${ctx.itens.length ? `<button type="button" class="btn btn-primary btn-sm" onclick="FichaMapas.visualizar(0)"><i data-lucide="map"></i> Ver mapa</button>` : ""}</div>
      ${ctx.itens.length ? `<table class="cc-table fm-tabela"><thead><tr><th>Mapa</th><th>Arquivo</th><th class="is-center">Ações</th></tr></thead><tbody>${linhas}</tbody></table>`
        : `<p class="fm-sem">Nenhum mapa no Projeto urbanístico para este empreendimento${ctx.erro ? " (" + esc(ctx.erro) + ")" : ""}.</p>`}
    </div>`;
  }

  // Aba "Mapa do Empreendimento" da ficha.
  async function renderAba() {
    const el = document.getElementById("mapa-emp-content"); if (!el) return;
    el.innerHTML = `<div class="fm-carregando">Carregando os mapas do empreendimento…</div>`;
    try {
      const lote = typeof window.fichaResolverLote === "function" ? await window.fichaResolverLote("FichaMapas.renderAba();") : { vazio: true };
      if (lote.vazio || !lote.enterpriseId) {
        el.innerHTML = `<div class="fm-sem">Este cliente não tem lote em contrato hoje. O mapa aparece quando há um lote vinculado.</div>`;
        return;
      }
      const ctx = await carregar(lote.enterpriseId, lote.unitName, lote.blocoUnidade, lote.enterpriseName);
      el.innerHTML = (lote.seletorHtml || "") + `<div class="fm-aba-info">${esc([ctx.empId, ctx.empNome].filter(Boolean).join(" - "))}${ctx.unidade ? " · lote " + esc(ctx.unidade) : ""}</div>` + painelHtml(ctx);
      montar(el);
    } catch (e) {
      el.innerHTML = `<div class="fm-sem" style="color:#b91c1c">Não foi possível carregar os mapas: ${esc(e && e.message)}</div>`;
    }
  }

  window.FichaMapas = { buscaGoogle, carregar, painelHtml, cartaoHtml, abrirJanela, fechar, selecionar, sel: () => (window._fichaMapasAtual ? window._fichaMapasAtual.sel : 0), visualizar, baixar, novaAba, renderAba, montar, procurarBairro, _ruasDoProjeto: ruasDoProjeto, _acharLote: acharLote, _numeroDoLote: numeroDoLote, _ruasComPosicao: ruasComPosicao, _loteEntreRuas: loteEntreRuas, _pontoNoMapa: pontoNoMapa, _linhasDe: linhasDe, _projetor: projetor, _textoDoPdf: textoDoPdf };
  window.fichaMapasSemKmz = abrirJanela;
  window.renderMapaEmpTab = renderAba;
})();
