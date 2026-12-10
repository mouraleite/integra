/*
 * Integra no celular › Financiamento (10/12/2026).
 * Processos de financiamento bancário dos clientes (mesma base de Cobrança › Financiamento no computador):
 *   - processos: configuracoes "crm_moura_financiamentos_proc" (mapa "<cliente>:<contrato>" → processo);
 *   - etapas e prazos: configuracoes "crm_moura_financiamento" (árvore; só as folhas são etapas).
 * Em andamento, etapa vencida e prazo seguem js/cobranca/financiamento.js (isProcessoAberto, prazoEtapa):
 *   prazo da etapa = entrada na etapa (done[etapa] ou updatedAt ou startedAt) + dias da etapa.
 * Liberação dos recursos = etapa fin-10 "Acompanhar desbloqueio do crédito" (ou nome com desbloqueio/liberação).
 * Parcelas do cliente: estoque_comercial.open_parcelas pelo título do processo (receivable_bill_id), atualizado
 * todo dia de manhã: vencidas e a vencer nos próximos 30 dias. Só leitura.
 */
(function () {
  "use strict";

  const FECHADO = ["concluido", "concluído", "concluida", "concluída", "completed", "complete", "encerrado", "cancelado", "cancelada", "closed"];
  const est = { raiz: null, carregando: false, erro: "", dados: null, filtro: "", aberto: "", mostrar: 40 };

  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const brl = (n) => "R$ " + num(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const curto = (n) => {
    const v = num(n), a = Math.abs(v);
    if (a >= 1e6) return "R$ " + (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + " mi";
    if (a >= 1e3) return "R$ " + (v / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mil";
    return brl(v);
  };
  const dataBr = (s) => (s && String(s).length >= 10 ? String(s).slice(8, 10) + "/" + String(s).slice(5, 7) + "/" + String(s).slice(2, 4) : "—");
  const hojeIso = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const somaDias = (iso, n) => { const d = new Date(String(iso).slice(0, 10) + "T12:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const entre = (a, b) => Math.round((new Date(String(b).slice(0, 10) + "T12:00:00") - new Date(String(a).slice(0, 10) + "T12:00:00")) / 864e5);
  const json = (v) => { if (typeof v === "string") { try { return JSON.parse(v); } catch (e) { return null; } } return v; };

  async function supa() {
    if (!window.sb) await new Promise((ok) => window.addEventListener("supabase-pronto", ok, { once: true }));
    return window.sb;
  }

  function aberto(p) {
    if (!p || typeof p !== "object") return false;
    if (p.closedAt || p.finishedAt || p.descartadoComoDuplicata) return false;
    return FECHADO.indexOf(String(p.status || "").trim().toLowerCase()) < 0;
  }
  function concluido(p) {
    const s = String(p && p.status || "").trim().toLowerCase();
    if (/cancel/.test(s)) return false;
    return ["concluido", "concluído", "concluida", "concluída", "completed", "complete", "encerrado"].indexOf(s) >= 0 || (!!p.finishedAt && !p.closedAt);
  }

  // Etapas na ordem da árvore (pai → filhos por "order"); só as folhas contam.
  function folhas(lista) {
    const l = (Array.isArray(lista) ? lista : []).filter((x) => x && x.id);
    const filhos = {};
    l.forEach((x) => { const k = x.parentId || ""; (filhos[k] = filhos[k] || []).push(x); });
    Object.keys(filhos).forEach((k) => filhos[k].sort((a, b) => num(a.order) - num(b.order)));
    const out = [];
    const anda = (pai) => (filhos[pai] || []).forEach((x) => { if (filhos[x.id] && filhos[x.id].length) anda(x.id); else out.push({ id: String(x.id), nome: String(x.nome || x.id), dias: parseInt(x.dias, 10) || 0 }); });
    anda("");
    return out;
  }
  const ehLiberacao = (et) => !!et && (et.id === "fin-10" || /desbloqueio|libera[cç][aã]o/i.test(et.nome));

  async function carregar() {
    est.carregando = true; est.erro = "";
    pintar();
    try {
      const sb = await supa();
      const r = await sb.from("configuracoes").select("chave, valor, atualizado_em").in("chave", ["crm_moura_financiamentos_proc", "crm_moura_financiamento"]);
      if (r.error) throw new Error(r.error.message);
      const por = {};
      (r.data || []).forEach((x) => { por[x.chave] = x; });
      const etapas = folhas(json((por.crm_moura_financiamento || {}).valor));
      const mapa = json((por.crm_moura_financiamentos_proc || {}).valor) || {};
      const hoje = hojeIso(), ano = hoje.slice(0, 4);

      // Um processo por título (o mais recente), como o computador faz ao listar.
      const porTitulo = {};
      let concluidosAno = 0;
      Object.keys(mapa).forEach((k) => {
        const p = mapa[k];
        if (!p || typeof p !== "object") return;
        if (concluido(p) && String(p.finishedAt || "").slice(0, 4) === ano) concluidosAno++;
        if (!aberto(p)) return;
        const t = String(p.titulo || p.contractId || k);
        const ant = porTitulo[t];
        if (!ant || String(p.updatedAt || p.startedAt || "") > String(ant.updatedAt || ant.startedAt || "")) porTitulo[t] = Object.assign({ chave: k }, p);
      });
      const procs = Object.keys(porTitulo).map((t) => porTitulo[t]).map((p) => {
        const i = etapas.findIndex((e) => e.id === String(p.currentStageId || ""));
        const et = i >= 0 ? etapas[i] : null;
        const entrada = String((p.done && et && p.done[et.id]) || p.updatedAt || p.startedAt || "").slice(0, 10);
        let limite = "", restam = null;
        if (et && et.dias > 0 && entrada) { limite = somaDias(entrada, et.dias); restam = entre(hoje, limite); }
        return {
          chave: p.chave, titulo: String(p.titulo || ""), cliente: p.customerName || "Cliente " + (p.customerId || ""),
          unidade: p.unitName || p.unit || "", emp: p.enterpriseName || "", cc: String(p.costCenterId || p.empId || ""),
          etapa: et, pos: i, entrada, limite, restam, vencida: restam != null && restam < 0,
          liberacao: ehLiberacao(et), inicio: String(p.startedAt || "").slice(0, 10),
          liberado: num(p.valorLiberadoCaixa), parcelas: []
        };
      });

      // Parcelas em aberto do cliente (estoque_comercial, pelo título).
      const titulos = [...new Set(procs.map((p) => p.titulo).filter(Boolean))];
      const parc = {};
      let parcEm = "";
      for (let i = 0; i < titulos.length; i += 100) {
        const q = await sb.from("estoque_comercial").select("receivable_bill_id, open_parcelas, atualizado_em").in("receivable_bill_id", titulos.slice(i, i + 100));
        if (q.error) throw new Error(q.error.message);
        (q.data || []).forEach((x) => {
          const k = String(x.receivable_bill_id);
          if (x.atualizado_em && x.atualizado_em > parcEm) parcEm = x.atualizado_em;
          (Array.isArray(x.open_parcelas) ? x.open_parcelas : []).forEach((o) => { (parc[k] = parc[k] || []).push(o); });
        });
      }
      const ate30 = somaDias(hoje, 30);
      procs.forEach((p) => {
        const l = (parc[p.titulo] || []).map((o) => ({ due: String(o.due || "").slice(0, 10), val: num(o.val), venc: o.overdue === true || (o.due && String(o.due).slice(0, 10) < hoje) }))
          .filter((o) => o.due).sort((a, b) => a.due.localeCompare(b.due));
        p.parcVenc = l.filter((o) => o.venc);
        p.parc30 = l.filter((o) => !o.venc && o.due <= ate30);
      });
      procs.sort((a, b) => (b.vencida - a.vencida) || ((a.restam == null ? 1e9 : a.restam) - (b.restam == null ? 1e9 : b.restam)));
      est.dados = { procs, etapas, concluidosAno, parcEm, em: new Date().toISOString(), atualizado: (por.crm_moura_financiamentos_proc || {}).atualizado_em || "" };
    } catch (e) {
      est.erro = (e && e.message) || String(e);
    }
    est.carregando = false;
    pintar();
  }

  function prazoTxt(p) {
    if (!p.etapa) return "Etapa não encontrada";
    if (p.restam == null) return "Etapa sem prazo";
    if (p.restam < 0) return `Vencida há ${-p.restam} dia${p.restam === -1 ? "" : "s"}`;
    if (p.restam === 0) return "Vence hoje";
    return `Vence em ${p.restam} dia${p.restam === 1 ? "" : "s"} (${dataBr(p.limite)})`;
  }

  function htmlKpis(D) {
    const P = D.procs;
    const venc = P.filter((p) => p.vencida).length;
    const lib = P.filter((p) => p.liberacao), libV = lib.filter((p) => p.vencida).length;
    const cV = P.filter((p) => p.parcVenc.length), c30 = P.filter((p) => p.parc30.length);
    const soma = (l, k) => l.reduce((t, p) => t + p[k].reduce((s, o) => s + o.val, 0), 0);
    const k = (id, n, rot, sub, ruim) => `<button type="button" class="m2-kpi${ruim ? " ruim" : ""}${est.filtro === id ? " on" : ""}" data-filtro="${id}"><b>${n}</b><span>${rot}</span>${sub ? `<small>${sub}</small>` : ""}</button>`;
    return `<div class="m2-kpis">
        ${k("", P.length, "Em andamento", D.concluidosAno + (D.concluidosAno === 1 ? " concluído" : " concluídos") + " no ano")}
        ${k("venc", venc, "Etapa vencida", venc ? "prazo da etapa passou" : "tudo no prazo", venc > 0)}
        ${k("lib", lib.length, "Liberação dos recursos", libV ? libV + " vencida" + (libV > 1 ? "s" : "") : "no prazo", libV > 0)}
        ${k("pv", cV.length, "Com parcela vencida", cV.length ? curto(soma(cV, "parcVenc")) : "nenhum", cV.length > 0)}
        ${k("p30", c30.length, "Parcela nos próximos 30 dias", c30.length ? curto(soma(c30, "parc30")) : "nenhum")}
      </div>`;
  }

  function htmlLiberacao(D) {
    const lib = D.procs.filter((p) => p.liberacao);
    if (!lib.length) return "";
    const et = lib[0].etapa;
    return `<div class="card m2-dest${lib.some((p) => p.vencida) ? " ruim" : ""}">
        <div class="vd-tit">💰 Liberação dos recursos</div>
        <small class="ob-nota">${esc(et.nome)} · prazo de ${et.dias} dias na etapa</small>
        ${lib.map((p) => `<div class="m2-mini"><span><b>${esc(p.cliente)}</b><small>${esc([p.unidade, p.emp].filter(Boolean).join(" · "))}</small></span><i class="m2-chip ${p.vencida ? "ruim" : "ok"}">${esc(prazoTxt(p))}</i></div>`).join("")}
      </div>`;
  }

  function htmlEtapas(D) {
    const cont = {};
    D.procs.forEach((p) => { const k = p.etapa ? p.etapa.id : "?"; const o = cont[k] || (cont[k] = { n: 0, v: 0 }); o.n++; if (p.vencida) o.v++; });
    const maior = Math.max(1, ...Object.keys(cont).map((k) => cont[k].n));
    const linhas = D.etapas.map((e, i) => ({ e, i, c: cont[e.id] })).filter((x) => x.c);
    if (cont["?"]) linhas.push({ e: { id: "?", nome: "Etapa não encontrada", dias: 0 }, i: -1, c: cont["?"] });
    if (!linhas.length) return "";
    return `<div class="card"><div class="vd-tit">Processos por etapa</div>
        ${linhas.map((x) => `<div class="m2-etapa${ehLiberacao(x.e) ? " lib" : ""}">
          <div class="m2-etapa-top"><span>${x.i >= 0 ? `<em>${x.i + 1}</em>` : ""}${esc(x.e.nome)}</span><b>${x.c.n}${x.c.v ? ` <i class="m2-chip ruim">${x.c.v} vencida${x.c.v > 1 ? "s" : ""}</i>` : ""}</b></div>
          <div class="m2-barra"><i style="width:${(x.c.n / maior * 100).toFixed(1)}%"></i>${x.c.v ? `<i class="v" style="width:${(x.c.v / maior * 100).toFixed(1)}%"></i>` : ""}</div>
          ${x.e.dias ? `<small>prazo ${x.e.dias} dia${x.e.dias > 1 ? "s" : ""}</small>` : ""}
        </div>`).join("")}
      </div>`;
  }

  function htmlLista(D) {
    const f = est.filtro;
    const l = D.procs.filter((p) => !f || (f === "venc" && p.vencida) || (f === "lib" && p.liberacao) || (f === "pv" && p.parcVenc.length) || (f === "p30" && p.parc30.length));
    const titulo = { "": "Todos os processos em andamento", venc: "Processos com etapa vencida", lib: "Na liberação dos recursos", pv: "Clientes com parcela vencida", p30: "Clientes com parcela nos próximos 30 dias" }[f];
    const linha = (p) => {
      const ab = est.aberto === p.chave;
      const chips = [];
      if (p.parcVenc.length) chips.push(`<i class="m2-chip ruim">${p.parcVenc.length} parcela${p.parcVenc.length > 1 ? "s" : ""} vencida${p.parcVenc.length > 1 ? "s" : ""}</i>`);
      if (p.parc30.length) chips.push(`<i class="m2-chip aviso">${p.parc30.length} vence${p.parc30.length > 1 ? "m" : ""} em 30 dias</i>`);
      const parcelas = p.parcVenc.concat(p.parc30);
      return `<div class="m2-item${ab ? " aberto" : ""}">
        <button type="button" class="m2-lin" data-proc="${esc(p.chave)}">
          <span class="m2-sinal ${p.vencida ? "ruim" : p.restam != null && p.restam <= 3 ? "aviso" : "ok"}"></span>
          <span class="m2-tx"><b>${esc(p.cliente)}</b><small>${esc([p.unidade, p.emp].filter(Boolean).join(" · "))}</small>
            <span class="m2-et">${p.etapa ? `Etapa ${p.pos + 1} de ${D.etapas.length} · ${esc(p.etapa.nome)}` : "Etapa não encontrada"}</span>
            <span class="m2-prazo ${p.vencida ? "ruim" : ""}">${esc(prazoTxt(p))}</span>
            ${chips.length ? `<span class="m2-chips">${chips.join("")}</span>` : ""}</span>
        </button>
        ${ab ? `<div class="m2-det">
          <div class="m2-det-lin"><span>Início do processo</span><b>${dataBr(p.inicio)}</b></div>
          <div class="m2-det-lin"><span>Entrou na etapa</span><b>${dataBr(p.entrada)}</b></div>
          ${p.limite ? `<div class="m2-det-lin"><span>Prazo da etapa</span><b class="${p.vencida ? "ruim" : ""}">${dataBr(p.limite)}</b></div>` : ""}
          ${p.liberado ? `<div class="m2-det-lin"><span>Crédito liberado (CAIXA)</span><b>${brl(p.liberado)}</b></div>` : ""}
          <div class="m2-det-lin"><span>Título</span><b>${esc(p.titulo || "—")}</b></div>
          ${parcelas.length ? `<div class="m2-sub">Parcelas vencidas e dos próximos 30 dias</div>${parcelas.map((o) => `<div class="m2-det-lin"><span>${dataBr(o.due)}${o.venc ? " · vencida" : ""}</span><b class="${o.venc ? "ruim" : ""}">${brl(o.val)}</b></div>`).join("")}` : `<div class="m2-sub ok">Sem parcela vencida nem a vencer nos próximos 30 dias.</div>`}
        </div>` : ""}
      </div>`;
    };
    return `<div class="card m2-lista"><div class="m2-lista-tit"><b>${esc(titulo)}</b><span>${l.length}</span>${f ? `<button type="button" id="fi-limpar">Ver todos</button>` : ""}</div>
        ${l.length ? l.slice(0, est.mostrar).map(linha).join("") : `<p class="m2-vazio">Nenhum processo aqui.</p>`}
        ${l.length > est.mostrar ? `<button type="button" class="mk-mais" id="fi-mais">Mostrar mais (${l.length - est.mostrar})</button>` : ""}
      </div>`;
  }

  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    const D = est.dados;
    if (!D) {
      raiz.innerHTML = est.erro
        ? `<div class="aviso"><b>Não foi possível carregar</b>${esc(est.erro)}<br><br><button type="button" class="btn" id="fi-atu">Tentar de novo</button></div>`
        : `<div class="carregando"><div class="giro"></div>Buscando os financiamentos…</div>`;
      const b = raiz.querySelector("#fi-atu");
      if (b) b.onclick = carregar;
      return;
    }
    const em = new Date(D.em);
    raiz.innerHTML = `<div class="vd-barra"><span>Atualizado às ${em.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span><button type="button" id="fi-atu">${est.carregando ? "Buscando…" : "Atualizar"}</button></div>
      ${est.erro ? `<p class="cp-erro">${esc(est.erro)}</p>` : ""}
      ${htmlKpis(D)}
      ${htmlLiberacao(D)}
      ${htmlLista(D)}
      ${htmlEtapas(D)}
      <details class="rk-regra"><summary>Como a conta é feita</summary>
        Mesmos processos de Cobrança › Financiamento no computador. Em andamento: processo sem conclusão, cancelamento ou encerramento. Etapa vencida: a data em que o processo entrou na etapa atual + os dias de prazo da etapa já passou. Liberação dos recursos: etapa "Acompanhar desbloqueio do crédito". Parcelas: parcelas em aberto do título do cliente no Sienge${D.parcEm ? ", lidas em " + new Date(D.parcEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""}.
      </details>`;
    raiz.querySelector("#fi-atu").onclick = carregar;
    raiz.querySelectorAll("[data-filtro]").forEach((b) => { b.onclick = () => { const f = b.getAttribute("data-filtro"); est.filtro = est.filtro === f ? "" : f; est.mostrar = 40; pintar(); }; });
    raiz.querySelectorAll("[data-proc]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-proc"); est.aberto = est.aberto === k ? "" : k; pintar(); }; });
    const lp = raiz.querySelector("#fi-limpar"); if (lp) lp.onclick = () => { est.filtro = ""; pintar(); };
    const mais = raiz.querySelector("#fi-mais"); if (mais) mais.onclick = () => { est.mostrar += 40; pintar(); };
  }

  function abrir(raiz) {
    est.raiz = raiz;
    pintar();
    if (!est.dados || Date.now() - new Date(est.dados.em).getTime() > 5 * 60000) carregar();
  }

  window.IntegraCelularFinanciamento = { abrir, _est: est, _folhas: folhas };
})();
