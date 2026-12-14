/*
 * Integra no celular › SDR (14/12/2026).
 * Consultar um cliente por nome ou CPF/CNPJ e ver o score onde estiver: score interno (0 a 1000), faixa, veredito de
 * venda (Pode vender / Cautela / Não vender), motivos, contratos e contato. O cálculo roda no servidor
 * (api/_lib/sdr-cliente.js) com a mesma regra da Black list do Integra. Documento sempre mascarado.
 */
(function () {
  "use strict";
  const est = { raiz: null, q: "", lista: null, buscando: false, erro: "", atual: null, carregando: false, sel: -1 };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const so = (s) => String(s || "").replace(/\D/g, "");
  const CH_HIST = "integra-celular-sdr-hist";
  let tBusca = null, seq = 0;

  async function api(qs) {
    const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
    const r = await fetch("/api/sdr-cliente?" + qs, { headers: token ? { "X-Integra-Token": token } : {} });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Falha " + r.status);
    return j;
  }
  const lerHist = () => { try { return JSON.parse(localStorage.getItem(CH_HIST) || "[]") || []; } catch (e) { return []; } };
  function guardarHist(c) {
    const m = { id: c.id, nome: c.nome, doc: c.doc };
    const h = [m].concat(lerHist().filter((x) => x.id !== m.id)).slice(0, 6);
    try { localStorage.setItem(CH_HIST, JSON.stringify(h)); } catch (e) {}
  }
  const valeBuscar = (t) => { const d = so(t); return /^[\d.\-/\s]+$/.test(t.trim()) ? d.length >= 3 : t.trim().replace(/\s+/g, "").length >= 3; };

  function agendarBusca() {
    clearTimeout(tBusca);
    const t = est.q;
    if (!valeBuscar(t)) { est.lista = null; est.erro = ""; pintarLista(); return; }
    tBusca = setTimeout(async () => {
      const meu = ++seq; est.buscando = true; pintarLista();
      try { const j = await api("acao=buscar&q=" + encodeURIComponent(t)); if (meu === seq) { est.lista = j.itens || []; est.erro = ""; est.sel = -1; } }
      catch (e) { if (meu === seq) { est.lista = []; est.erro = e.message; } }
      if (meu === seq) { est.buscando = false; pintarLista(); }
    }, 300);
  }

  async function abrirCliente(c) {
    est.atual = { cli: c }; est.carregando = true; est.lista = null; pintar();
    try { est.atual = await api("acao=score&id=" + encodeURIComponent(c.id)); guardarHist(est.atual.cliente || c); }
    catch (e) { est.atual = { cli: c, erro: e.message }; }
    est.carregando = false; pintar();
  }

  const linhaCli = (c, i, tag) => `<button type="button" class="sd-it${i === est.sel ? " on" : ""}" data-sdi="${i}" data-sdk="${tag}">
      <span class="sd-it-n">${esc(c.nome)}</span>
      <span class="sd-it-s">${[c.doc, c.cidade].filter(Boolean).map(esc).join(" · ")}${c.subjudice ? ` <em class="sd-tag">Sub judice</em>` : ""}</span></button>`;

  function htmlLista() {
    if (est.buscando && !est.lista) return `<div class="sd-vazio">Buscando…</div>`;
    if (est.erro) return `<div class="sd-erro">${esc(est.erro)}</div>`;
    if (est.lista) return est.lista.length ? est.lista.map((c, i) => linhaCli(c, i, "l")).join("") : `<div class="sd-vazio">Nenhum cliente encontrado.</div>`;
    const h = lerHist();
    return h.length ? `<div class="sd-rot">Consultados por último</div>` + h.map((c, i) => linhaCli(c, i, "h")).join("")
      : `<div class="sd-vazio">Digite pelo menos 3 letras do nome ou os números do CPF/CNPJ.</div>`;
  }
  function pintarLista() { const b = est.raiz && est.raiz.querySelector("#sd-lista"); if (b) b.innerHTML = htmlLista(); }

  const NIVEL = { sim: { cls: "", ic: "✅", cor: "ok" }, cautela: { cls: "neutro", ic: "⚠️", cor: "at" }, nao: { cls: "ruim", ic: "⛔", cor: "ru" }, novo: { cls: "neutro", ic: "🆕", cor: "at" } };
  const SIT = { quitado: ["Quitado", "q"], adimplente: ["Em dia", "ok"], inadimplente: ["Em atraso", "ru"], distratado: ["Distratado", "at"] };

  function htmlResultado() {
    const a = est.atual;
    if (est.carregando) return `<div class="sd-card sd-load"><div class="sd-spin"></div>Calculando o score de ${esc((a.cli && a.cli.nome) || "")}…<small>Lendo o Sienge, o jurídico e a black list.</small></div>`;
    if (a.erro) return `<div class="sd-card"><b>${esc((a.cli && a.cli.nome) || "")}</b><div class="sd-erro">${esc(a.erro)}</div><button type="button" class="btn" data-sd="tentar">Tentar de novo</button></div>`;
    const c = a.cliente || {}, n = NIVEL[a.nivel] || NIVEL.novo, k = a.contagem || {};
    const pct = a.score == null ? 0 : Math.max(0, Math.min(100, a.score / 10));
    // 14/12/2026: a cor do cartão segue a faixa do score (cliente Excelente fica verde mesmo com "cautela");
    // o veredito vai só no selo ao lado. KPIs zerados saem.
    const sc = a.score, corFaixa = sc == null ? "neutro" : sc >= 650 ? "" : sc >= 450 ? "sd-reg" : sc >= 300 ? "sd-ate" : "ruim";
    const kp = [[k.quitados, "quitado", "quitados"], [k.emDia, "em dia", "em dia"], [k.atraso, "em atraso", "em atraso"], [k.distratos, "distrato", "distratos"]]
      .filter((x) => Number(x[0]) > 0).map((x) => ({ v: x[0], r: Number(x[0]) === 1 ? x[1] : x[2] }));
    const hero = window.IntegraUI ? window.IntegraUI.hero({
      cls: corFaixa, rotulo: "Score interno Moura Leite (0 a 1000)",
      valor: a.score == null ? "—" : String(a.score), sub: a.score == null ? "sem histórico de pagamento" : esc(a.faixa),
      lado: { v: n.ic, r: a.veredito || "", cls: n.cor === "ok" ? "" : n.cor === "ru" ? "ruim" : "atencao" },
      kpis: kp
    }) : "";
    const corMot = a.nivel === "nao" ? "sd-m-ru" : "sd-m-at";
    const motivos = (a.motivos || []).map((m) => `<li class="${corMot}">${esc(m)}</li>`).concat((a.pendencias || []).map((m) => `<li class="sd-m-in">📌 ${esc(m.texto || m)}</li>`)).concat((a.obs || []).map((m) => `<li class="sd-m-in">ℹ️ ${esc(m)}</li>`));
    const atencao = motivos.length ? `<div class="sd-card"><div class="sd-rot">${a.nivel === "nao" ? "Por que não vender" : (a.motivos || []).length ? "Pontos de atenção" : "Observações"}</div><ul class="sd-mot">${motivos.join("")}</ul></div>` : "";
    const favor = (a.bons || []).length ? `<div class="sd-card"><div class="sd-rot">A favor</div><ul class="sd-mot">${a.bons.map((m) => `<li class="sd-m-ok">✅ ${esc(m)}</li>`).join("")}</ul></div>` : "";
    const fone = so(c.fone);
    const contato = [
      fone ? `<a class="btn sec" href="tel:+55${fone}">📞 Ligar</a><a class="btn sec" target="_blank" rel="noopener" href="https://wa.me/55${fone}">💬 WhatsApp</a>` : "",
      c.email ? `<a class="btn sec" href="mailto:${esc(c.email)}">✉️ E-mail</a>` : ""
    ].join("");
    const contratos = (a.contratos || []).map((x) => { const s = SIT[x.situacao] || [x.situacao, ""]; return `<div class="sd-ct"><div><b>${esc(x.unidade || "Título " + x.titulo)}</b><small>Título ${esc(x.titulo)}${x.valor ? " · " + brl(x.valor) : ""}</small></div>
      <span class="sd-sit ${s[1]}">${esc(s[0])}${x.vencidas ? ` · ${x.vencidas} vencida${x.vencidas > 1 ? "s" : ""}` : ""}</span></div>`; }).join("");
    return `<div class="sd-cli"><b>${esc(c.nome)}</b><small>${[c.doc, c.cidade].filter(Boolean).map(esc).join(" · ")}</small>
        ${a.blackList ? `<em class="sd-tag bl">Black list</em>` : ""}${a.juridico ? `<em class="sd-tag">${a.juridico === "sub_judice" ? "Sub judice" : "Já passou pelo jurídico"}</em>` : ""}</div>
      ${hero}
      <div class="sd-pt"><span style="width:${pct}%"></span></div>
      ${a.texto ? `<div class="sd-texto ${n.cor}">${esc(a.texto)}</div>` : ""}
      ${sc != null && sc >= 650 ? favor + atencao : atencao + favor}
      ${contratos ? `<div class="sd-card"><div class="sd-rot">Contratos</div>${contratos}</div>` : ""}
      ${contato ? `<div class="sd-acoes">${contato}</div>` : ""}
      <div class="sd-nota">Score calculado agora com o Sienge, o jurídico e a black list, pela mesma regra do Integra (Comercial › Black list). Não é o score do Serasa.</div>
      <button type="button" class="btn sd-nova" data-sd="nova">🔎 Consultar outro cliente</button>`;
  }

  function pintar() {
    const r = est.raiz; if (!r) return;
    if (est.atual) { r.innerHTML = `<div class="sd">${htmlResultado()}</div>`; ligar(); return; }
    r.innerHTML = `<div class="sd">
      <div class="sd-busca"><input id="sd-q" type="search" inputmode="search" autocomplete="off" placeholder="Nome, CPF ou CNPJ do cliente" value="${esc(est.q)}"></div>
      <div id="sd-lista" class="sd-lista">${htmlLista()}</div></div>`;
    ligar();
    const i = r.querySelector("#sd-q"); if (i && !est.q) setTimeout(() => i.focus(), 50);
  }

  function ligar() {
    const r = est.raiz;
    const i = r.querySelector("#sd-q");
    if (i) {
      i.addEventListener("input", () => { est.q = i.value; agendarBusca(); });
      i.addEventListener("keydown", (ev) => {
        const L = est.lista || [];
        if (ev.key === "ArrowDown" && L.length) { est.sel = Math.min(L.length - 1, est.sel + 1); pintarLista(); ev.preventDefault(); }
        else if (ev.key === "ArrowUp" && L.length) { est.sel = Math.max(0, est.sel - 1); pintarLista(); ev.preventDefault(); }
        else if (ev.key === "Enter" && L.length) { abrirCliente(L[Math.max(0, est.sel)]); i.blur(); }
      });
    }
    r.onclick = (ev) => {
      const it = ev.target.closest("[data-sdi]");
      if (it) { const L = it.dataset.sdk === "h" ? lerHist() : est.lista || []; const c = L[Number(it.dataset.sdi)]; if (c) abrirCliente(c); return; }
      const b = ev.target.closest("[data-sd]"); if (!b) return;
      if (b.dataset.sd === "nova") { est.atual = null; est.q = ""; est.lista = null; pintar(); }
      else if (b.dataset.sd === "tentar" && est.atual && est.atual.cli) abrirCliente(est.atual.cli);
    };
  }

  function abrir(raiz) { est.raiz = raiz; pintar(); }
  window.IntegraCelularSdr = { abrir, _est: est };
})();
