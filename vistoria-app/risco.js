/*
 * Integra no celular › Risco de distrato (gerente comercial).
 * 10/12/2026: a lista é calculada no servidor todo dia às 7h, com a regra do relatório de início de contratos
 * (PDF da tela 0% pago): clientes 0% pago e devendo a entrada Webro, com NEX e cláusula suspensiva.
 * Fica em configuracoes "comercial/risco_cancelamento" (lib/risco-cancelamento-core.js). Aqui só lê; o botão
 * Atualizar pede ao servidor para refazer a conta na hora (/api/risco-cancelamento, com o login Microsoft).
 */
(function () {
  "use strict";

  const est = { raiz: null, carregando: false, recalculando: false, dados: null, erro: "", filtro: "", busca: "", abertos: {} };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const int = (n) => Math.round(Number(n) || 0).toLocaleString("pt-BR");
  const rs = (n) => (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const dm = (iso) => (iso ? String(iso).slice(8, 10) + "/" + String(iso).slice(5, 7) : "");
  const dobra = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();

  const FILTROS = [
    { id: "z", nome: "0% pago", f: (t) => t.tipo === "z" },
    { id: "w", nome: "Devendo entrada", f: (t) => t.tipo === "w" },
    { id: "nex", nome: "NEX em andamento", f: (t) => !!t.nex },
    { id: "susp", nome: "Cláusula suspensiva", f: (t) => !!t.susp },
    { id: "30", nome: "Cai em até 30 dias", f: (t) => t.dias != null && t.dias <= 30 }
  ];

  async function carregar() {
    est.carregando = true; est.erro = "";
    if (!est.dados) pintar();
    try {
      const s = await window.DadosNucleo.lerConfig("risco_cancelamento", "comercial");
      est.dados = s && s.exists() ? s.data() : null;
    } catch (e) {
      est.erro = (e && e.message) || String(e);
    }
    est.carregando = false;
    pintar();
  }

  async function recalcular() {
    if (est.recalculando) return;
    est.recalculando = true; pintar();
    try {
      const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
      const r = await fetch("/api/risco-cancelamento", { method: "POST", headers: token ? { "X-Integra-Token": token } : {} });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.ok === false) throw new Error(j.error || j.motivo || ("Servidor respondeu " + r.status));
    } catch (e) {
      alert("Não foi possível atualizar agora: " + ((e && e.message) || e));
    }
    est.recalculando = false;
    await carregar();
  }

  // Dias que faltam contados a partir de hoje (a lista pode ser de outro dia).
  function diasAte(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
    if (!m) return null;
    const h = new Date(); h.setHours(12, 0, 0, 0);
    return Math.round((new Date(+m[1], +m[2] - 1, +m[3], 12) - h) / 864e5);
  }

  function linhaLote(t) {
    const tag = t.tipo === "z" ? `<i class="rk-t z">0% pago</i>` : `<i class="rk-t w">Entrada</i>`;
    const extra = t.susp ? `<i class="rk-t susp">Cláusula</i>`
      : t.nex === "entregue" ? `<i class="rk-t nex">NEX entregue ${dm(t.nexData)}</i>`
      : t.nex === "enviada" ? `<i class="rk-t nex">NEX enviada ${dm(t.nexData)}</i>` : "";
    const cls = t.dias == null ? "" : t.dias <= 0 ? "ja" : t.dias <= 30 ? "d30" : "";
    const quando = t.dias == null ? "—" : t.dias <= 0 ? (t.susp ? "suspender já" : "prazo vencido") : `${t.estimado ? "≈ " : ""}${dm(t.cancela)}`;
    return `<div class="rk-lote ${cls}">
      <div class="rk-lote-tx"><b>${esc(t.unidade || "—")}</b><span>${esc(t.cliente || "")}</span><div>${tag}${extra}</div></div>
      <div class="rk-lote-dt"><b>${esc(quando)}</b>${t.dias != null && t.dias > 0 ? `<small>${int(t.dias)} dias</small>` : ""}</div>
    </div>`;
  }

  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    if (!est.dados) {
      raiz.innerHTML = est.carregando
        ? `<div class="carregando"><div class="giro"></div>Buscando os lotes em risco…</div>`
        : `<div class="aviso"><b>${est.erro ? "Não foi possível carregar" : "Lista ainda não calculada"}</b>${esc(est.erro || "Ela é calculada todo dia às 7h. Toque em Atualizar para calcular agora.")}<br><br><button type="button" class="btn" id="rk-recalc">${est.recalculando ? "Calculando…" : "Atualizar"}</button></div>`;
      const b = raiz.querySelector("#rk-recalc");
      if (b) b.onclick = recalcular;
      return;
    }
    const D = est.dados;
    const todos = (D.itens || []).filter((t) => !t.subj).map((t) => Object.assign({}, t, { dias: diasAte(t.cancela) }));
    const q = dobra(est.busca).trim();
    const base = q ? todos.filter((t) => [t.emp, t.unidade, t.cliente, t.empresa].some((x) => dobra(x).indexOf(q) >= 0)) : todos;
    const fAt = FILTROS.find((f) => f.id === est.filtro);
    const lista = fAt ? base.filter(fAt.f) : base;
    const ja = base.filter((t) => t.dias != null && t.dias <= 0).length;
    const d30 = base.filter((t) => t.dias != null && t.dias > 0 && t.dias <= 30).length;
    const valor = base.reduce((s, t) => s + (Number(t.valor) || 0), 0);

    const em = new Date(D.calculadoEm);
    const hojeTxt = new Date().toDateString() === em.toDateString() ? "hoje" : em.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
    const quando = `Atualizado ${hojeTxt} às ${em.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;

    const chips = FILTROS.map((f) => `<button type="button" class="rk-chip${est.filtro === f.id ? " on" : ""}" data-f="${f.id}">${esc(f.nome)} <b>${int(base.filter(f.f).length)}</b></button>`).join("");

    const grupos = {};
    lista.forEach((t) => { const k = t.emp || t.cc || "N/D"; (grupos[k] = grupos[k] || []).push(t); });
    const ord = (t) => (t.dias == null ? 9e9 : t.dias);
    const emps = Object.keys(grupos).sort((a, b) => grupos[b].length - grupos[a].length || a.localeCompare(b, "pt-BR"));
    const linhas = emps.map((k) => {
      const l = grupos[k].sort((a, b) => ord(a) - ord(b));
      const nJa = l.filter((t) => t.dias != null && t.dias <= 0).length;
      const n30 = l.filter((t) => t.dias != null && t.dias > 0 && t.dias <= 30).length;
      const aberto = !!est.abertos[k] || (q && emps.length <= 3);
      const sinal = nJa ? "ja" : n30 ? "d30" : "";
      return `<div class="rk-emp-box">
        <button type="button" class="rk-emp-lin" data-emp="${esc(k)}"><span class="rk-bola ${sinal}"></span><span class="rk-emp-nome">${esc(k)}</span><b class="rk-emp-n">${int(l.length)}</b><span class="rk-seta">${aberto ? "▴" : "▾"}</span></button>
        ${aberto ? `<div class="rk-lotes">${l.map(linhaLote).join("")}</div>` : ""}
      </div>`;
    }).join("");

    raiz.innerHTML = `
      <div class="vd-barra"><span>${esc(quando)}</span><button type="button" id="rk-recalc">${est.recalculando ? "Calculando…" : "Atualizar"}</button></div>
      <div class="card rk-resumo">
        <div><small>Lotes em risco de distrato</small><b>${int(base.length)}</b><span>${rs(valor)} em atraso</span></div>
        <div class="rk-resumo-d"><div class="ja"><b>${int(ja)}</b>prazo vencido</div><div class="d30"><b>${int(d30)}</b>em até 30 dias</div></div>
      </div>
      <div class="rk-chips">${chips}</div>
      <div class="vd-busca"><input type="search" id="rk-busca" placeholder="Buscar empreendimento, cliente ou lote" value="${esc(est.busca)}" autocomplete="off">${est.busca ? `<button type="button" id="rk-limpar" aria-label="Limpar busca">✕</button>` : ""}</div>
      <div class="card rk-emps">${linhas || `<p class="rk-vazio">Nenhum lote com esse filtro.</p>`}</div>
      <details class="rk-regra"><summary>Como a data é prevista</summary>
        0% pago = sinal não pago. Entrada = parcela de entrada Webro em atraso. NEX entregue: cai 30 dias depois da entrega; NEX enviada: ≈ 45 dias depois do envio; sem NEX: a carta sai aos 31 dias de atraso e cai ≈ 45 dias depois. Cláusula suspensiva: suspende quando o atraso do sinal chega ao prazo do contrato. Sub judice fica fora. Mesma regra do relatório de início de contratos.
      </details>`;

    raiz.querySelector("#rk-recalc").onclick = recalcular;
    raiz.querySelectorAll("[data-f]").forEach((b) => { b.onclick = () => { const f = b.getAttribute("data-f"); est.filtro = est.filtro === f ? "" : f; pintar(); }; });
    raiz.querySelectorAll("[data-emp]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-emp"); est.abertos[k] = !est.abertos[k]; pintar(); }; });
    const busca = raiz.querySelector("#rk-busca");
    let espera = null;
    busca.oninput = () => {
      clearTimeout(espera);
      espera = setTimeout(() => {
        const pos = busca.selectionStart;
        est.busca = busca.value;
        pintar();
        const novo = est.raiz && est.raiz.querySelector("#rk-busca");
        if (novo) { novo.focus(); try { novo.setSelectionRange(pos, pos); } catch (e) {} }
      }, 300);
    };
    const limpar = raiz.querySelector("#rk-limpar");
    if (limpar) limpar.onclick = () => { est.busca = ""; pintar(); };
  }

  function abrir(raiz) {
    est.raiz = raiz;
    if (!window.DadosNucleo) { est.erro = "Banco do Integra não carregou. Atualize o app."; pintar(); return; }
    pintar();
    carregar();
  }

  window.IntegraCelularRisco = { abrir, _est: est };
})();
