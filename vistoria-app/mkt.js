/*
 * Integra no celular › MKT (10/12/2026).
 * Budget de marketing por empreendimento, calculado no servidor todo dia às 7h com a mesma conta da tela
 * Marketing › Budget do computador (lib/marketing-budget-core.js): verba = VGV × %, realizado, comprometido
 * (em aberto + previsão), verba disponível, custo ao longo do tempo e gasto por conta com os pagamentos e as notas.
 * Período: desde a primeira despesa de marketing do empreendimento.
 * Fica em configuracoes "marketing/budget_celular"; aqui só lê. Atualizar pede ao servidor para refazer a conta.
 */
(function () {
  "use strict";

  const est = { raiz: null, carregando: false, recalculando: false, dados: null, erro: "", emp: "", graficos: [], catAberta: "", mostrarTudo: false, notas: {}, zip: "", zipTxt: "", gv: null, autoRefeito: false };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const rs = (n) => num(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const mi = (n) => {
    const v = num(n), a = Math.abs(v);
    if (a >= 1e6) return "R$ " + (v / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " mi";
    if (a >= 1e3) return "R$ " + Math.round(v / 1e3).toLocaleString("pt-BR") + " mil";
    return rs(v);
  };
  const pct = (v) => num(v).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const ym = (k) => MESES[+String(k).slice(5, 7) - 1] + "/" + String(k).slice(2, 4);

  async function carregar() {
    est.carregando = true; est.erro = "";
    if (!est.dados) pintar();
    try {
      const s = await window.DadosNucleo.lerConfig("budget_celular", "marketing");
      est.dados = s && s.exists() ? s.data() : null;
    } catch (e) {
      est.erro = (e && e.message) || String(e);
    }
    est.carregando = false;
    pintar();
    vigiar();
    if (formatoAntigo(est.dados) && !est.autoRefeito && !est.recalculando) { est.autoRefeito = true; recalcular(true); }
  }

  // Documento gravado antes de 10/12/2026: contas só com {nome, valor}, sem a lista de pagamentos.
  function formatoAntigo(D) {
    return !!(D && (D.empreendimentos || []).some((e) => (e.categorias || []).some((c) => !Array.isArray(c.pagamentos))));
  }

  async function recalcular(silencioso) {
    if (est.recalculando) return;
    est.recalculando = true; pintar();
    try {
      const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
      const r = await fetch("/api/marketing-budget-celular?refazer=1", { method: "POST", headers: token ? { "X-Integra-Token": token } : {} });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) throw new Error(j.error || ("Servidor respondeu " + r.status));
    } catch (e) {
      if (silencioso !== true) alert("Não foi possível atualizar agora: " + ((e && e.message) || e));
    }
    est.recalculando = false;
    await carregar();
  }

  // O servidor faz os empreendimentos em partes; enquanto faltar algum, lê de novo a cada 20 s.
  function vigiar() {
    clearTimeout(est.timer);
    if (est.dados && est.dados.faltam && est.dados.faltam.length) {
      est.timer = setTimeout(() => { if (est.raiz && document.body.contains(est.raiz) && !est.zip) carregar(); else vigiar(); }, 20000);
    }
  }

  function limparGraficos() {
    est.graficos.forEach((g) => { try { g.destroy(); } catch (e) {} });
    est.graficos = [];
  }

  const CHAVE_EMP = "integra-celular-mkt-emp";
  const listaEmp = (D) => (D.empreendimentos || []).filter((e) => !e.erro || e.verba != null).slice().sort((a, b) => String(a.cc).localeCompare(String(b.cc), "pt-BR", { numeric: true }));
  const nomeCurto = (n) => String(n || "").replace(/^[^-]*-\s*/, "").trim() || String(n || "");
  const dataBr = (d) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(8, 10) + "/" + d.slice(5, 7) + "/" + d.slice(2, 4) : "—");
  const pctVgv = (v) => num(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%";

  // Um empreendimento por vez: caixa com o nome (abre a lista do celular) e setas para o anterior / seguinte.
  function htmlSeletor(l, atual) {
    const i = l.findIndex((e) => e.cc === atual), e = l[i];
    return `<div class="mk-sel">
        <button type="button" class="mk-sel-seta" id="mk-ant" aria-label="Anterior" ${i <= 0 ? "disabled" : ""}>‹</button>
        <label class="mk-sel-box"><small>Empreendimento · ${i + 1} de ${l.length}</small>
          <span class="mk-sel-nome"><b>${esc(e.cc)}</b>${esc(e.nome || "")}</span>
          <select id="mk-emp" aria-label="Empreendimento">${l.map((x) => `<option value="${esc(x.cc)}"${x.cc === atual ? " selected" : ""}>${esc(x.cc)} · ${esc(nomeCurto(x.nome))}</option>`).join("")}</select>
        </label>
        <button type="button" class="mk-sel-seta" id="mk-prox" aria-label="Seguinte" ${i >= l.length - 1 ? "disabled" : ""}>›</button>
      </div>`;
  }

  function htmlVerba(e) {
    const verba = num(e.verba), real = num(e.realizado), comp = num(e.comprometido), disp = num(e.saldo);
    const base = Math.max(verba, real + comp, 1);
    const wR = real / base * 100, wC = comp / base * 100;
    const estourou = real + comp > verba && verba > 0;
    return `<div class="card mk-verba">
        <small>Verba de marketing</small>
        <b class="mk-verba-num">${mi(verba)}</b>
        <span class="mk-verba-sub">${pct(e.pct)} de ${mi(e.vgv)} de VGV${e.inicioMkt ? " · desde " + ym(e.inicioMkt) : ""}</span>
        <div class="mk-enche${estourou ? " estourou" : ""}"><i class="r" style="width:${wR.toFixed(2)}%"></i><i class="c" style="left:${wR.toFixed(2)}%;width:${wC.toFixed(2)}%"></i>${estourou ? `<em style="left:${(verba / base * 100).toFixed(2)}%"></em>` : ""}</div>
        <div class="mk-verba-leg">
          <span><i class="r"></i>Realizado <b>${mi(real)}</b></span>
          <span><i class="c"></i>Comprometido <b>${mi(comp)}</b></span>
          <span>Disponível <b class="${disp < 0 ? "neg" : "pos"}">${mi(disp)}</b></span>
        </div>
      </div>`;
  }

  const CHAVE_GV = "integra-celular-mkt-gv";
  function selGv() {
    if (!est.gv) {
      est.gv = { r: true, c: true };
      try { const x = JSON.parse(localStorage.getItem(CHAVE_GV) || "null"); if (x && (x.r || x.c)) est.gv = { r: !!x.r, c: !!x.c }; } catch (z) {}
    }
    return est.gv;
  }

  // Velocímetro: o que estiver marcado (realizado e/ou comprometido) em % do VGV, de 0 até o limite de marketing.
  function htmlGauge(e) {
    const G = window.IntegraCelularGraf;
    if (!G || !(num(e.vgv) > 0) || !(num(e.pct) > 0)) return "";
    const s = selGv();
    const real = num(e.realizado), comp = num(e.comprometido);
    const valor = (s.r ? real : 0) + (s.c ? comp : 0);
    const pVgv = valor / num(e.vgv) * 100;
    const escala = (v) => v / num(e.vgv) * 100 / num(e.pct) * 100;
    const daVerba = escala(valor);
    const sobra = num(e.verba) - valor;
    const partes = [];
    if (s.r) partes.push({ v: escala(real), cor: daVerba > 100 ? "#dc2626" : "#1b8253" });
    if (s.c) partes.push({ v: escala(comp), cor: daVerba > 100 ? "#ef4444" : "#f59e0b", listra: true });
    const botao = (k, rot, v) => `<button type="button" class="${k}${s[k] ? " on" : ""}" data-gv="${k}" aria-pressed="${s[k]}"><i>${s[k] ? "✓" : ""}</i>${rot}</button>`;
    return `<div class="card mk-gv">
        <div class="mk-gv-tit"><div class="vd-tit" style="margin:0">Uso do VGV</div></div>
        <div class="mk-tg">${botao("r", "Realizado")}${botao("c", "Comprometido")}</div>
        ${G.velocimetro(daVerba, { texto: pctVgv(pVgv) + " do VGV", grande: true, partes, extremos: ["0%", pct(e.pct)] })}
        <div class="mk-gv-kpis">
          <div><span>Marcado</span><b>${mi(valor)}</b></div>
          <div><span>Verba</span><b>${mi(e.verba)}</b></div>
          <div><span>${sobra < 0 ? "Acima" : "Sobra"}</span><b class="${sobra < 0 ? "neg" : "pos"}">${mi(Math.abs(sobra))}</b></div>
        </div>
        <small class="ob-nota">Marque Realizado e/ou Comprometido para ver quanto do VGV já foi usado.</small>
      </div>`;
  }

  function htmlCategorias(e) {
    const cats = (e.categorias || []).map((c) => (Array.isArray(c.pagamentos) || c.realizado != null ? c : { nome: c.nome, realizado: c.valor, comprometido: 0, antigo: true }))
      .filter((c) => num(c.realizado) > 0 || num(c.comprometido) > 0);
    if (!cats.length) return "";
    const total = cats.reduce((t, c) => t + num(c.realizado), 0) || 1;
    const maior = Math.max(1, ...cats.map((c) => num(c.realizado)));
    const visiveis = est.mostrarTudo ? cats : cats.slice(0, 5);
    const linha = (c) => {
      const aberta = est.catAberta === c.nome;
      return `<div class="mk-conta${aberta ? " aberta" : ""}">
        <button type="button" class="mk-conta-btn" data-cat="${esc(c.nome)}">
          <div class="mk-conta-top"><span>${esc(c.nome)}</span><b>${mi(c.realizado)}</b></div>
          <div class="mk-conta-barra"><i style="width:${(num(c.realizado) / maior * 100).toFixed(1)}%"></i></div>
          <small>${pct(num(c.realizado) / total * 100)} do gasto${num(c.comprometido) ? " · + " + mi(c.comprometido) + " comprometido" : ""} · ${c.antigo ? "pagamentos" : (c.pagamentos || []).length + " pagamento(s)"} ${aberta ? "▴" : "▾"}</small>
        </button>
        ${aberta ? htmlPagamentos(c) : ""}
      </div>`;
    };
    return `<div class="card"><div class="vd-tit">Gasto por plano financeiro</div>
      ${visiveis.map(linha).join("")}
      ${cats.length > 5 ? `<button type="button" class="mk-mais" id="mk-mais">${est.mostrarTudo ? "Mostrar só as 5 maiores" : "Mostrar mais (" + (cats.length - 5) + ")"}</button>` : ""}
      <small class="ob-nota">Toque numa conta para ver os pagamentos e baixar as notas.</small></div>`;
  }

  function htmlPagamentos(c) {
    if (c.antigo) return `<p class="mk-pag-vazio">${est.recalculando ? "Atualizando a lista de pagamentos no servidor…" : "A lista de pagamentos chega na próxima atualização. Toque em Atualizar lá em cima."}</p>`;
    const pags = c.pagamentos || [];
    if (!pags.length) return `<p class="mk-pag-vazio">Nenhum pagamento ainda; só valores comprometidos.</p>`;
    const st = (t) => est.notas[t] || "";
    return `<div class="mk-pags">
      <button type="button" class="mk-zip" data-zip="${esc(c.nome)}">${est.zip === c.nome ? esc(est.zipTxt || "Baixando…") : "⬇ Baixar todas as notas (.zip)"}</button>
      ${pags.map((p) => `<div class="mk-pag">
        <div class="mk-pag-top"><b>${esc(p[3] || "Sem fornecedor")}</b><b>${rs2(p[6])}</b></div>
        <div class="mk-pag-inf"><span>Pago ${dataBr(p[2])} · Título ${esc(p[0])}${p[1] ? "/" + esc(p[1]) : ""} · ${esc([p[4], p[5]].filter(Boolean).join(" ") || "sem documento")}</span>
          <button type="button" class="mk-nota" data-nota="${esc(p[0])}" data-nome="${esc(nomeArquivo(p))}" ${st(p[0]) === "baixando" ? "disabled" : ""}>${st(p[0]) === "baixando" ? "…" : st(p[0]) === "sem" ? "sem nota" : st(p[0]) === "erro" ? "tentar de novo" : "Nota"}</button></div>
      </div>`).join("")}
    </div>`;
  }
  const rs2 = (n) => num(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  // Sem acento: o Chrome do Android perde o nome do arquivo baixado quando ele tem acento.
  const limpa = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  // Mesmo padrão do zip do computador: "NFS 129 - FORNECEDOR".
  const nomeArquivo = (p) => (limpa([p[4], p[5]].filter(Boolean).join(" ")) || "Título " + p[0]) + " - " + limpa(p[3] || "sem credor");

  /* ---------- Notas: anexos do título no Sienge, pelo proxy do Integra (as credenciais ficam no servidor). ---------- */
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  async function chamarSienge(path) {
    const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
    const esperas = [1500, 4000, 9000];
    for (let t = 0; ; t++) {
      let res = null;
      try { res = await fetch("/api/sienge-proxy" + path, { headers: token ? { "X-Integra-Token": token } : {} }); } catch (e) { res = null; }
      const st = res ? res.status : 0;
      const tipo = res ? String(res.headers.get("content-type") || "") : "";
      const htmlNoArquivo = res && res.ok && /\/attachments\/[^/]+$/.test(path) && /json|text\/html/i.test(tipo);
      if (res && res.ok && !htmlNoArquivo) return res;
      if (res && !(st === 429 || st === 408 || st >= 500) && !htmlNoArquivo) return res;
      if (t >= esperas.length) return res;
      await espera(esperas[t]);
    }
  }
  /** Arquivos da nota de um título: [{ nome, blob }]; [] = sem anexo; null = falhou. */
  async function arquivosDoTitulo(titulo, nomeBase) {
    const lr = await chamarSienge("/bills/" + encodeURIComponent(titulo) + "/attachments");
    if (lr && lr.status === 404) return [];
    if (!lr || !lr.ok) return null;
    const data = await lr.json().catch(() => null);
    if (!data) return null;
    const anexos = ((data && data.results) || []).map((a) => ({ id: a.attachmentid != null ? a.attachmentid : a.attachmentId, name: String(a.name || "anexo.pdf"), description: String(a.description || "").trim() }))
      .filter((a) => a.id != null && a.id !== "");
    const out = [];
    for (const a of anexos) {
      const res = await chamarSienge("/bills/" + encodeURIComponent(titulo) + "/attachments/" + encodeURIComponent(a.id));
      const tipo = res ? String(res.headers.get("content-type") || "") : "";
      if (!res || !res.ok || /json|text\/html/i.test(tipo)) return null;
      const ext = ((a.name.match(/\.([a-z0-9]{2,5})$/i) || [, "pdf"])[1]).toLowerCase();
      const extra = anexos.length > 1 && a.description && !/^pdf$/i.test(a.description) ? " - " + limpa(a.description) : "";
      out.push({ nome: (nomeBase + extra).slice(0, 150) + "." + ext, blob: await res.blob() });
    }
    return out;
  }
  // 10/12/2026: baixa direto (sem a janela de compartilhar do celular).
  function entregar(arquivos) {
    const files = arquivos.map((a) => new File([a.blob], a.nome, { type: a.blob.type || "application/octet-stream" }));
    files.forEach((f) => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(f); a.download = f.name;
      document.body.appendChild(a); a.click();
      setTimeout(() => { a.remove(); URL.revokeObjectURL(a.href); }, 60000);
    });
  }
  /* 10/12/2026: a nota abre como PDF numa aba nova (antes pedia para compartilhar). A aba é aberta já no toque,
     senão o celular bloqueia; quando o arquivo chega, ela vai para o PDF. Mais de um anexo: o 1º abre, os outros baixam. */
  async function baixarNota(titulo, nome) {
    let aba = null;
    try {
      aba = window.open("", "_blank");
      if (aba) aba.document.write('<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Nota</title><p style="font:16px sans-serif;padding:24px;color:#334155">Abrindo a nota…</p>');
    } catch (e) { aba = null; }
    est.notas[titulo] = "baixando"; pintarContas();
    const arq = await arquivosDoTitulo(titulo, nome).catch(() => null);
    est.notas[titulo] = arq == null ? "erro" : !arq.length ? "sem" : "";
    pintarContas();
    if (!arq || !arq.length) { if (aba) aba.close(); return; }
    const [primeiro, ...resto] = arq;
    const tipo = /\.pdf$/i.test(primeiro.nome) ? "application/pdf" : (primeiro.blob.type || "application/octet-stream");
    const url = URL.createObjectURL(new File([primeiro.blob], primeiro.nome, { type: tipo }));
    setTimeout(() => URL.revokeObjectURL(url), 10 * 60000);
    if (aba && !aba.closed) aba.location.href = url;
    else entregar([primeiro]);
    if (resto.length) entregar(resto);
  }
  function carregarJsZip() {
    if (window.JSZip) return Promise.resolve();
    return new Promise((ok, falha) => {
      const s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js";
      s.onload = ok; s.onerror = () => falha(new Error("Não foi possível carregar o compactador."));
      document.head.appendChild(s);
    });
  }
  async function baixarZip(cat) {
    if (est.zip) return;
    const e = empAtual();
    const c = e && (e.categorias || []).find((x) => x.nome === cat);
    if (!c) return;
    const porTitulo = new Map();
    (c.pagamentos || []).forEach((p) => { if (!porTitulo.has(String(p[0]))) porTitulo.set(String(p[0]), p); });
    const lista = [...porTitulo.values()];
    if (lista.length > 60 && !confirm(lista.length + " títulos: o download pode demorar alguns minutos. Continuar?")) return;
    est.zip = cat; est.zipTxt = "Preparando…"; pintarContas();
    try {
      await carregarJsZip();
      const zip = new window.JSZip();
      const usados = new Set();
      let feitos = 0, sem = 0, falhas = 0;
      for (const p of lista) {
        est.zipTxt = `Baixando… ${feitos} de ${lista.length}`; pintarContas();
        const arq = await arquivosDoTitulo(p[0], nomeArquivo(p)).catch(() => null);
        if (arq == null) falhas++; else if (!arq.length) sem++;
        (arq || []).forEach((a) => {
          let n = a.nome, i = 2;
          while (usados.has(n.toLowerCase())) n = a.nome.replace(/(\.[^.]+)$/, ` (${i++})$1`);
          usados.add(n.toLowerCase());
          zip.file(n, a.blob);
        });
        feitos++;
        await espera(400);
      }
      if (!Object.keys(zip.files).length) { alert("Nenhuma nota anexada nesses títulos."); return; }
      const blob = await zip.generateAsync({ type: "blob" });
      await entregar([{ nome: limpa("Notas " + e.cc + " - " + cat) + ".zip", blob }]);
      if (sem || falhas) alert((sem ? sem + " título(s) sem nota anexada. " : "") + (falhas ? falhas + " não baixaram (Sienge ocupado); tente de novo." : ""));
    } catch (err) {
      alert("Não foi possível baixar as notas: " + ((err && err.message) || err));
    } finally {
      est.zip = ""; est.zipTxt = ""; pintarContas();
    }
  }

  function htmlEmp(e, D) {
    const faltaEste = (D.faltam || []).some((x) => String(x.cc || x) === String(e.cc));
    return `${faltaEste ? `<p class="mk-aviso">Ainda calculando este empreendimento. Os números se completam em instantes.</p>` : ""}
      ${e.consumoPct == null ? `<p class="mk-aviso">Sem VGV ou % de marketing cadastrado: a verba fica zerada.</p>` : ""}
      ${htmlVerba(e)}
      ${htmlGauge(e)}
      <div id="mk-contas">${htmlCategorias(e)}</div>
      <div class="card"><div class="vd-tit">Custo ao longo do tempo</div><div class="mk-graf-box"><canvas id="mk-tempo"></canvas></div>
        <small class="ob-nota">Barras: pago no mês. Linha: acumulado × verba.</small></div>
      <details class="rk-regra"><summary>Como a conta é feita</summary>
        Verba = VGV × % de marketing (Marketing › Configurações), contada desde a primeira despesa de marketing do empreendimento. Realizado = tudo o que foi pago desde então, com os impostos retidos. Comprometido = títulos em aberto e previsões; PPC e PCT que já viraram nota saem, porque o gasto passa a ser a nota. Disponível = verba − realizado − comprometido. Centro de custo de MARKETING entra inteiro; nos demais, só as contas do grupo 2.03.05 Marketing.
      </details>
      <p class="ob-rodape">${e.inicioMkt ? "Desde " + ym(e.inicioMkt) + " · " : ""}calculado ${new Date(e.calculadoEm || D.calculadoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</p>`;
  }

  function graficos(e) {
    if (typeof window.Chart !== "function") return;
    const hojeYm = new Date().toISOString().slice(0, 7);
    const meses = (e.meses || []).filter((m) => m.ym <= hojeYm);
    const fmt = (v) => (!v ? "0" : Math.abs(v) >= 1e6 ? (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mi" : Math.round(v / 1e3) + " mil");
    let acc = 0;
    const acumulado = meses.map((m) => (acc += num(m.realizado)));
    const cv1 = est.raiz.querySelector("#mk-tempo");
    if (cv1) est.graficos.push(new window.Chart(cv1.getContext("2d"), {
      data: {
        labels: meses.map((m) => ym(m.ym)),
        datasets: [
          { type: "bar", label: "Pago no mês", data: meses.map((m) => m.realizado), backgroundColor: "#105436", borderRadius: 3, yAxisID: "y" },
          { type: "line", label: "Acumulado", data: acumulado, borderColor: "#1b8253", backgroundColor: "#1b8253", pointRadius: 0, borderWidth: 2, yAxisID: "y2" },
          { type: "line", label: "Verba", data: meses.map(() => e.verba), borderColor: "#dc2626", borderDash: [5, 4], pointRadius: 0, borderWidth: 1.5, yAxisID: "y2" }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
        plugins: { legend: { position: "bottom", labels: { boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${rs(c.raw)}` } } },
        scales: {
          x: { grid: { display: false }, ticks: { font: { size: 10 }, maxRotation: 0, autoSkip: true } },
          y: { beginAtZero: true, position: "left", ticks: { font: { size: 10 }, callback: fmt } },
          y2: { beginAtZero: true, position: "right", grid: { display: false }, ticks: { font: { size: 10 }, callback: fmt } }
        }
      }
    }));
  }

  function empAtual() {
    const D = est.dados;
    return D && listaEmp(D).find((x) => x.cc === est.emp);
  }

  // Redesenha só a lista de contas (não refaz o gráfico).
  function pintarContas() {
    const box = est.raiz && est.raiz.querySelector("#mk-contas");
    const e = empAtual();
    if (!box || !e) return;
    box.innerHTML = htmlCategorias(e);
    ligarContas();
  }
  function ligarContas() {
    const r = est.raiz;
    r.querySelectorAll("[data-cat]").forEach((b) => { b.onclick = () => { const n = b.getAttribute("data-cat"); est.catAberta = est.catAberta === n ? "" : n; pintarContas(); }; });
    const mais = r.querySelector("#mk-mais");
    if (mais) mais.onclick = () => { est.mostrarTudo = !est.mostrarTudo; pintarContas(); };
    r.querySelectorAll("[data-nota]").forEach((b) => { b.onclick = () => baixarNota(b.getAttribute("data-nota"), b.getAttribute("data-nome")); });
    r.querySelectorAll("[data-zip]").forEach((b) => { b.onclick = () => baixarZip(b.getAttribute("data-zip")); });
  }

  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    limparGraficos();
    if (!est.dados) {
      raiz.innerHTML = est.carregando
        ? `<div class="carregando"><div class="giro"></div>Buscando o budget de marketing…</div>`
        : `<div class="aviso"><b>${est.erro ? "Não foi possível carregar" : "Budget ainda não calculado"}</b>${esc(est.erro || "Ele é calculado todo dia às 7h. Toque em Atualizar para calcular agora (leva cerca de 1 minuto).")}<br><br><button type="button" class="btn" id="mk-recalc">${est.recalculando ? "Calculando…" : "Atualizar"}</button></div>`;
      const b = raiz.querySelector("#mk-recalc");
      if (b) b.onclick = recalcular;
      return;
    }
    const D = est.dados;
    const em = new Date(D.calculadoEm);
    const hojeTxt = new Date().toDateString() === em.toDateString() ? "hoje" : em.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
    const topo = `<div class="vd-barra"><span>Atualizado ${hojeTxt} às ${em.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span><button type="button" id="mk-recalc">${est.recalculando ? "Calculando…" : "Atualizar"}</button></div>`;
    const l = listaEmp(D);
    if (!est.emp) { try { est.emp = localStorage.getItem(CHAVE_EMP) || ""; } catch (x) {} }
    const e = l.find((x) => x.cc === est.emp) || l[0];
    if (!e) {
      raiz.innerHTML = topo + `<div class="aviso"><b>Nenhum empreendimento</b>Cadastre o % de marketing em Marketing › Configurações no computador.</div>`;
    } else {
      est.emp = e.cc;
      raiz.innerHTML = topo + htmlSeletor(l, e.cc) + htmlEmp(e, D);
      const ir = (cc) => {
        if (!cc || cc === est.emp) return;
        est.emp = cc;
        est.catAberta = ""; est.mostrarTudo = false;
        try { localStorage.setItem(CHAVE_EMP, est.emp); } catch (x) {}
        pintar();
      };
      const i = l.findIndex((x) => x.cc === e.cc);
      raiz.querySelector("#mk-emp").onchange = (ev) => ir(ev.target.value);
      raiz.querySelector("#mk-ant").onclick = () => l[i - 1] && ir(l[i - 1].cc);
      raiz.querySelector("#mk-prox").onclick = () => l[i + 1] && ir(l[i + 1].cc);
      const ligarGv = () => raiz.querySelectorAll("[data-gv]").forEach((b) => {
        b.onclick = () => {
          const s = selGv(), k = b.getAttribute("data-gv");
          if (s[k] && !s[k === "r" ? "c" : "r"]) return; // sempre fica um marcado
          s[k] = !s[k];
          try { localStorage.setItem(CHAVE_GV, JSON.stringify(s)); } catch (x) {}
          const card = raiz.querySelector(".mk-gv");
          const novo = document.createElement("div");
          novo.innerHTML = htmlGauge(e);
          card.replaceWith(novo.firstElementChild);
          ligarGv();
        };
      });
      ligarGv();
      graficos(e);
      ligarContas();
    }
    raiz.querySelector("#mk-recalc").onclick = recalcular;
  }

  function abrir(raiz) {
    est.raiz = raiz;
    if (!window.DadosNucleo) { est.erro = "Banco do Integra não carregou. Atualize o app."; pintar(); return; }
    pintar();
    carregar();
  }

  window.IntegraCelularMkt = { abrir, _est: est };
})();
