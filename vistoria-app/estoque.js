/*
 * Integra no celular › Estoque (10/12/2026).
 * Lotes disponíveis, em reserva técnica e reservados, por empreendimento. Lê estoque_comercial (posição do Sienge
 * gravada todo dia pelo batimento do estoque), com a regra da tela Comercial › Posição de estoque
 * (EstoqueComercialApp.STOCK_MAP / codigoEfetivo): D disponível, R reserva técnica, C reservada; lote livre que ainda
 * tem contrato ativo (quitado, adimplente ou inadimplente) conta como vendido e não aparece.
 */
(function () {
  "use strict";

  const TIPOS = [
    { id: "D", nome: "Disponíveis", um: "Disponível", cor: "d" },
    { id: "R", nome: "Reserva técnica", um: "Reserva técnica", cor: "r" },
    { id: "C", nome: "Reservados", um: "Reservado", cor: "c" }
  ];
  const est = { raiz: null, carregando: false, erro: "", lotes: null, atualizado: "", filtro: "", busca: "", abertos: {} };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const int = (n) => Math.round(Number(n) || 0).toLocaleString("pt-BR");
  const dobra = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  const pronto = () => (window.sb ? Promise.resolve() : new Promise((ok) => window.addEventListener("supabase-pronto", ok, { once: true })));

  // Mesma ideia de codigoEfetivo: livre no Sienge mas com contrato ativo = vendido.
  function codigo(l) {
    const raw = String(l.commercial_stock || "").trim().toUpperCase();
    const rel = String(l.rel_fin || "").toLowerCase();
    if (l.quitado === true || rel === "quitado" || rel === "adimplente" || rel === "inadimplente") return "V";
    return raw;
  }

  async function carregar() {
    est.carregando = true; est.erro = ""; pintar();
    try {
      await pronto();
      const out = [];
      for (let de = 0; de < 20000; de += 1000) {
        const r = await window.sb.from("estoque_comercial")
          .select("id, enterprise_id, enterprise_name, name, commercial_stock, area, rel_fin, quitado, date")
          .in("commercial_stock", TIPOS.map((t) => t.id)).order("id").range(de, de + 999);
        if (r.error) throw r.error;
        out.push(...(r.data || []));
        if (!r.data || r.data.length < 1000) break;
      }
      est.lotes = out.map((l) => ({ id: l.id, cc: String(l.enterprise_id || ""), emp: String(l.enterprise_name || l.enterprise_id || "N/D").trim(), nome: String(l.name || l.id), area: Number(l.area) || 0, tipo: codigo(l), dia: l.date }))
        .filter((l) => TIPOS.some((t) => t.id === l.tipo));
      est.atualizado = out.reduce((m, l) => (l.date && l.date > m ? l.date : m), "");
    } catch (e) {
      est.erro = (e && e.message) || String(e);
    }
    est.carregando = false;
    pintar();
  }

  const ordemNome = (a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true });

  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    if (!est.lotes) {
      raiz.innerHTML = est.carregando ? `<div class="carregando"><div class="giro"></div>Buscando o estoque…</div>`
        : `<div class="aviso"><b>Não foi possível carregar</b>${esc(est.erro)}<br><br><button type="button" class="btn" id="es-de-novo">Tentar de novo</button></div>`;
      const b = raiz.querySelector("#es-de-novo");
      if (b) b.onclick = carregar;
      return;
    }
    const q = dobra(est.busca).trim();
    const base = q ? est.lotes.filter((l) => [l.emp, l.cc, l.nome].some((x) => dobra(x).indexOf(q) >= 0)) : est.lotes;
    const lista = est.filtro ? base.filter((l) => l.tipo === est.filtro) : base;
    const cont = (arr, t) => arr.filter((l) => l.tipo === t).length;

    const cards = TIPOS.map((t) => `<button type="button" class="es-card ${t.cor}${est.filtro === t.id ? " on" : ""}" data-f="${t.id}"><b>${int(cont(base, t.id))}</b><span>${esc(t.nome)}</span></button>`).join("");

    const grupos = {};
    lista.forEach((l) => { const k = l.cc + "|" + l.emp; (grupos[k] = grupos[k] || []).push(l); });
    const chaves = Object.keys(grupos).sort((a, b) => grupos[b].length - grupos[a].length || a.localeCompare(b, "pt-BR", { numeric: true }));
    const linhas = chaves.map((k) => {
      const l = grupos[k];
      const [cc, nome] = k.split("|");
      const aberto = !!est.abertos[k] || (q && chaves.length <= 3);
      const tags = TIPOS.map((t) => { const n = cont(l, t.id); return n ? `<i class="es-t ${t.cor}">${int(n)} ${t.id === "D" ? "disp." : t.id === "R" ? "res. técnica" : "reserv."}</i>` : ""; }).join("");
      const lotes = aberto ? TIPOS.map((t) => {
        const deste = l.filter((x) => x.tipo === t.id).sort(ordemNome);
        if (!deste.length) return "";
        return `<div class="es-sub">${esc(t.nome)} · ${int(deste.length)}</div><div class="es-lotes">${deste.map((x) => `<span class="es-lote ${t.cor}"><b>${esc(x.nome)}</b>${x.area ? `<small>${int(x.area)} m²</small>` : ""}</span>`).join("")}</div>`;
      }).join("") : "";
      return `<div class="rk-emp-box">
        <button type="button" class="rk-emp-lin" data-emp="${esc(k)}"><span class="rk-emp-nome">${esc(cc)} · ${esc(nome)}<span class="es-tags">${tags}</span></span><b class="rk-emp-n">${int(l.length)}</b><span class="rk-seta">${aberto ? "▴" : "▾"}</span></button>
        ${aberto ? `<div class="es-corpo">${lotes}</div>` : ""}
      </div>`;
    }).join("");

    const dia = est.atualizado ? est.atualizado.slice(8, 10) + "/" + est.atualizado.slice(5, 7) : "";
    raiz.innerHTML = `
      <div class="vd-barra"><span>Posição do Sienge${dia ? " de " + dia : ""}</span><button type="button" id="es-recarregar">Recarregar</button></div>
      <div class="es-cards">${cards}</div>
      <div class="vd-busca"><input type="search" id="es-busca" placeholder="Buscar empreendimento ou lote" value="${esc(est.busca)}" autocomplete="off">${est.busca ? `<button type="button" id="es-limpar" aria-label="Limpar busca">✕</button>` : ""}</div>
      <div class="card rk-emps">${linhas || `<p class="rk-vazio">Nenhum lote com esse filtro.</p>`}</div>
      <details class="rk-regra"><summary>De onde vem</summary>
        Situação comercial da unidade no Sienge, gravada todo dia às 7h (Comercial › Posição de estoque). Disponível = D; Reserva técnica = R; Reservado = C. Lote livre no Sienge que ainda tem contrato ativo conta como vendido e não aparece aqui.
      </details>`;

    raiz.querySelector("#es-recarregar").onclick = carregar;
    raiz.querySelectorAll("[data-f]").forEach((b) => { b.onclick = () => { const f = b.getAttribute("data-f"); est.filtro = est.filtro === f ? "" : f; pintar(); }; });
    raiz.querySelectorAll("[data-emp]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-emp"); est.abertos[k] = !est.abertos[k]; pintar(); }; });
    const busca = raiz.querySelector("#es-busca");
    let espera = null;
    busca.oninput = () => {
      clearTimeout(espera);
      espera = setTimeout(() => {
        const pos = busca.selectionStart;
        est.busca = busca.value;
        pintar();
        const novo = est.raiz && est.raiz.querySelector("#es-busca");
        if (novo) { novo.focus(); try { novo.setSelectionRange(pos, pos); } catch (e) {} }
      }, 300);
    };
    const limpar = raiz.querySelector("#es-limpar");
    if (limpar) limpar.onclick = () => { est.busca = ""; pintar(); };
  }

  function abrir(raiz) {
    est.raiz = raiz;
    if (est.lotes) { pintar(); return; }
    carregar();
  }

  window.IntegraCelularEstoque = { abrir, _est: est, _codigo: codigo };
})();
