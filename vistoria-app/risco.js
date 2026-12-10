/*
 * Integra no celular › Risco de distrato (gerente comercial), 10/12/2026.
 * Lotes cuja venda pode cair: sinal não pago (0% pago), entrada Webro em atraso, carta de cobrança (NEX) em andamento
 * e cláusula suspensiva. A conta é a dos "Cancelamentos potenciais" do Dashboard Comercial do computador
 * (Comercial › Distratos): cada vez que ela é calculada lá, o resultado é gravado em configuracoes
 * ("comercial/risco_cancelamento") e esta tela só lê. Sub judice não cancela e fica fora da conta.
 */
(function () {
  "use strict";

  const est = { raiz: null, carregando: false, dados: null, erro: "", filtro: "", prazo: "", busca: "" };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const int = (n) => Math.round(Number(n) || 0).toLocaleString("pt-BR");
  const rs = (n) => (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const dBr = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");
  const dobra = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();

  const FILTROS = [
    { id: "z", nome: "0% pago", tx: "sinal não pago", f: (t) => t.tipo === "z" },
    { id: "w", nome: "Entrada em atraso", tx: "entrada Webro", f: (t) => t.tipo === "w" },
    { id: "nex", nome: "NEX em andamento", tx: "carta de cobrança", f: (t) => !!t.nex },
    { id: "susp", nome: "Cláusula suspensiva", tx: "suspende no prazo", f: (t) => !!t.susp }
  ];

  async function carregar() {
    est.carregando = true; est.erro = "";
    pintar();
    try {
      const s = await window.DadosNucleo.lerConfig("risco_cancelamento", "comercial");
      est.dados = s && s.exists() ? s.data() : { itens: [] };
    } catch (e) {
      est.erro = (e && e.message) || String(e);
    }
    est.carregando = false;
    pintar();
  }

  function prazoDe(t) {
    if (t.dias == null) return "";
    if (t.dias <= 0) return "ja";
    if (t.dias <= 30) return "d30";
    return "";
  }

  function cartao(t) {
    const tags = [];
    tags.push(t.tipo === "z" ? `<span class="rk-tag z">0% pago</span>` : `<span class="rk-tag w">Entrada em atraso</span>`);
    if (t.nex) tags.push(`<span class="rk-tag nex">NEX: ${esc(t.nex.replace(/^carta de cobrança /, ""))}</span>`);
    if (t.susp) tags.push(`<span class="rk-tag susp">Cláusula suspensiva</span>`);
    const p = prazoDe(t);
    const quando = t.dias == null ? "sem previsão"
      : t.dias <= 0 ? `prazo vencido (${dBr(t.cancela)})`
      : `pode cair em ${dBr(t.cancela)} · ${int(t.dias)} dia${t.dias === 1 ? "" : "s"}`;
    return `<div class="rk-item ${p}">
      <div class="rk-l1"><b>${esc(t.unidade || "Unidade —")}</b><span class="rk-quando">${esc(quando)}</span></div>
      <div class="rk-cli">${esc(t.cliente || "—")}${t.contrato ? ` <small>· contrato ${esc(t.contrato)}</small>` : ""}</div>
      ${t.corretor ? `<div class="rk-cor">Corretor: ${esc(t.corretor)}</div>` : ""}
      <div class="rk-tags">${tags.join("")}${t.atraso ? `<span class="rk-atr">${int(t.atraso)} dias de atraso${t.valor ? " · " + rs(t.valor) : ""}</span>` : ""}</div>
    </div>`;
  }

  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    if (est.carregando && !est.dados) {
      raiz.innerHTML = `<div class="carregando"><div class="giro"></div>Buscando os lotes em risco…</div>`;
      return;
    }
    if (est.erro && !est.dados) {
      raiz.innerHTML = `<div class="aviso"><b>Não foi possível carregar</b>${esc(est.erro)}<br><br><button type="button" class="btn" id="rk-tentar">Tentar de novo</button></div>`;
      raiz.querySelector("#rk-tentar").onclick = carregar;
      return;
    }
    const D = est.dados || { itens: [] };
    const todos = (D.itens || []).filter((t) => !t.subj);
    const subj = (D.itens || []).length - todos.length;
    if (!D.calculadoEm) {
      raiz.innerHTML = `<div class="aviso"><b>Lista ainda não calculada</b>Ela é gerada no Integra do computador: Comercial › Distratos › <i>Calcular cancelamentos potenciais</i>. Depois disso aparece aqui.<br><br><button type="button" class="btn" id="rk-tentar">Atualizar</button></div>`;
      raiz.querySelector("#rk-tentar").onclick = carregar;
      return;
    }
    const em = new Date(D.calculadoEm);
    const horas = (Date.now() - em.getTime()) / 36e5;
    // A previsão foi calculada no dia do cálculo: corrige os dias que faltam para hoje.
    const passou = Math.floor(horas / 24);
    const hoje = new Date(); hoje.setHours(12, 0, 0, 0);
    todos.forEach((t) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(t.cancela || ""));
      if (m) t.dias = Math.round((new Date(+m[1], +m[2] - 1, +m[3], 12) - hoje) / 864e5);
    });

    const q = dobra(est.busca).trim();
    const base = q ? todos.filter((t) => [t.emp, t.unidade, t.cliente, t.corretor, t.contrato].some((x) => dobra(x).indexOf(q) >= 0)) : todos;
    const fAtivo = FILTROS.find((f) => f.id === est.filtro);
    const lista = base.filter((t) => (!fAtivo || fAtivo.f(t)) && (!est.prazo || prazoDe(t) === est.prazo));

    const ja = base.filter((t) => prazoDe(t) === "ja").length;
    const d30 = base.filter((t) => prazoDe(t) === "d30").length;
    const kpis = FILTROS.map((f) => `<button type="button" class="rk-kpi${est.filtro === f.id ? " on" : ""}" data-f="${f.id}">
        <small>${esc(f.nome)}</small><b>${int(base.filter(f.f).length)}</b><span>${esc(f.tx)}</span></button>`).join("");

    const grupos = {};
    lista.forEach((t) => { const k = t.emp || "N/D"; (grupos[k] = grupos[k] || []).push(t); });
    const ordem = (t) => (t.dias == null ? 9e9 : t.dias);
    const blocos = Object.keys(grupos).sort((a, b) => grupos[b].length - grupos[a].length || a.localeCompare(b, "pt-BR")).map((k) => {
      const l = grupos[k].sort((a, b) => ordem(a) - ordem(b));
      return `<details class="card rk-grupo"${Object.keys(grupos).length <= 3 || q ? " open" : ""}><summary><span class="rk-emp">${esc(k)}</span><span class="rk-n">${int(l.length)}</span></summary>${l.map(cartao).join("")}</details>`;
    }).join("");

    const quem = D.calculadoPor ? ` por ${esc(D.calculadoPor)}` : "";
    const velho = horas > 48 ? `<div class="rk-velho">Lista de ${int(passou)} dias atrás. Para atualizar, calcule de novo no computador: Comercial › Distratos › Cancelamentos potenciais › Recalcular.</div>` : "";
    raiz.innerHTML = `
      <div class="vd-barra"><span>Calculado em ${em.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}${quem}</span><button type="button" id="rk-atualizar">${est.carregando ? "Atualizando…" : "Atualizar"}</button></div>
      ${velho}
      <div class="card rk-total"><div><small>Lotes em risco de distrato</small><b>${int(base.length)}</b></div>
        <div class="rk-prazos">
          <button type="button" class="rk-prazo ja${est.prazo === "ja" ? " on" : ""}" data-p="ja"><b>${int(ja)}</b>prazo vencido</button>
          <button type="button" class="rk-prazo d30${est.prazo === "d30" ? " on" : ""}" data-p="d30"><b>${int(d30)}</b>em até 30 dias</button>
        </div></div>
      <div class="rk-kpis">${kpis}</div>
      <div class="vd-busca"><input type="search" id="rk-busca" placeholder="Buscar empreendimento, cliente, corretor ou lote" value="${esc(est.busca)}" autocomplete="off">${est.busca ? `<button type="button" id="rk-limpar" aria-label="Limpar busca">✕</button>` : ""}</div>
      ${est.filtro || est.prazo ? `<div class="rk-ativo">Mostrando ${int(lista.length)} de ${int(base.length)} · <button type="button" id="rk-tudo">ver todos</button></div>` : ""}
      ${blocos || `<div class="aviso"><b>Nenhum lote</b>Nada em risco com esse filtro.</div>`}
      <p class="rk-nota">Previsão: carta entregue → 30 dias; carta enviada → 45 dias; sem carta → a carta sai aos 31 dias de atraso, mais 45; cláusula suspensiva → suspensão no prazo do cadastro.${subj ? ` ${int(subj)} contrato${subj === 1 ? "" : "s"} sub judice fora da conta.` : ""}</p>`;

    raiz.querySelector("#rk-atualizar").onclick = carregar;
    raiz.querySelectorAll("[data-f]").forEach((b) => { b.onclick = () => { const f = b.getAttribute("data-f"); est.filtro = est.filtro === f ? "" : f; pintar(); }; });
    raiz.querySelectorAll("[data-p]").forEach((b) => { b.onclick = () => { const p = b.getAttribute("data-p"); est.prazo = est.prazo === p ? "" : p; pintar(); }; });
    const tudo = raiz.querySelector("#rk-tudo");
    if (tudo) tudo.onclick = () => { est.filtro = ""; est.prazo = ""; pintar(); };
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
    if (est.dados) pintar();
    carregar();
  }

  window.IntegraCelularRisco = { abrir, _est: est };
})();
