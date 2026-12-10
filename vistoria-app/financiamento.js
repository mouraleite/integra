/*
 * Integra no celular › Financiamento (reescrito em 10/12/2026).
 * Processos de financiamento bancário dos clientes (mesma base de Cobrança › Financiamento no computador):
 *   - processos: configuracoes "crm_moura_financiamentos_proc" (mapa "<cliente>:<contrato>" → processo);
 *   - etapas e prazos: configuracoes "crm_moura_financiamento" (árvore; só as folhas são etapas).
 * Em andamento, etapa vencida e prazo seguem js/cobranca/financiamento.js (isProcessoAberto, prazoEtapa):
 *   prazo da etapa = entrada na etapa (done[etapa] ou updatedAt ou startedAt) + dias da etapa.
 * Liberação dos recursos = etapa fin-10 "Acompanhar desbloqueio do crédito" (ou nome com desbloqueio/liberação).
 * Parcelas do cliente: estoque_comercial.open_parcelas pelo título do processo (receivable_bill_id): vencidas e
 * a vencer nos próximos 30 dias. Só leitura.
 * Tela em 3 abas: Resumo (números, liberação, o que precisa de atenção, por empreendimento), Processos (busca,
 * filtros e a linha do tempo de cada processo) e Etapas (funil; toque numa etapa abre os clientes dela).
 */
(function () {
  "use strict";

  const FECHADO = ["concluido", "concluído", "concluida", "concluída", "completed", "complete", "encerrado", "cancelado", "cancelada", "closed"];
  const est = { raiz: null, carregando: false, erro: "", dados: null, aba: "resumo", filtro: "", emp: "", etapa: "", busca: "", aberto: "", mostrar: 30, etapaAberta: "" };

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
  const dobra = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const plural = (n, um, varios) => n + " " + (n === 1 ? um : varios);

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
          liberado: num(p.valorLiberadoCaixa), parcelas: [],
          // Linha do tempo: data em que concluiu cada etapa (done[etapa]).
          feitas: etapas.map((e) => String((p.done && p.done[e.id]) || "").slice(0, 10))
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
      procs.forEach((p) => { p.empK = p.emp || (p.cc ? "Centro " + p.cc : "Sem empreendimento"); });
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
    if (p.restam < 0) return `Vencida há ${plural(-p.restam, "dia", "dias")}`;
    if (p.restam === 0) return "Vence hoje";
    return `Vence em ${plural(p.restam, "dia", "dias")}`;
  }
  const sinal = (p) => (p.vencida ? "ruim" : p.restam != null && p.restam <= 3 ? "atencao" : "ok");
  const somaParc = (l) => l.reduce((t, o) => t + o.val, 0);

  const FILTROS = [
    ["", "Todos"], ["venc", "Etapa vencida"], ["lib", "Liberação"], ["pv", "Parcela vencida"], ["p30", "Vence em 30 dias"]
  ];
  const passaFiltro = (p, f) => !f || (f === "venc" && p.vencida) || (f === "lib" && p.liberacao) || (f === "pv" && p.parcVenc.length) || (f === "p30" && p.parc30.length);
  function filtrados(D) {
    const b = dobra(est.busca).trim();
    return D.procs.filter((p) => passaFiltro(p, est.filtro) && (!est.emp || p.empK === est.emp) && (!est.etapa || (p.etapa ? p.etapa.id : "?") === est.etapa) &&
      (!b || dobra([p.cliente, p.unidade, p.emp, p.titulo].join(" ")).indexOf(b) >= 0));
  }
  // Vai para a aba Processos já filtrada (usado pelos números e listas do Resumo e das Etapas).
  function irProcessos(o) {
    est.aba = "processos"; est.filtro = o.filtro || ""; est.emp = o.emp || ""; est.etapa = o.etapa || ""; est.busca = ""; est.aberto = o.aberto || ""; est.mostrar = 30;
    pintar();
    window.scrollTo(0, 0);
  }

  // ---------- Resumo ----------
  function htmlResumo(D) {
    const P = D.procs;
    const venc = P.filter((p) => p.vencida);
    const lib = P.filter((p) => p.liberacao), libV = lib.filter((p) => p.vencida).length;
    const cV = P.filter((p) => p.parcVenc.length), c30 = P.filter((p) => p.parc30.length);
    const k = (f, n, rot, sub, cls) => `<button type="button" class="m2-kpi ${cls || ""}" data-ir-filtro="${f}"><b>${n}</b><span>${rot}</span>${sub ? `<small>${sub}</small>` : ""}</button>`;
    const kpis = `<div class="f2-hero">
        <div><b>${P.length}</b><span>processos em andamento</span><small>${plural(D.concluidosAno, "concluído", "concluídos")} em ${hojeIso().slice(0, 4)}</small></div>
        <div class="${venc.length ? "ruim" : "ok"}"><b>${venc.length ? Math.round(venc.length / Math.max(1, P.length) * 100) + "%" : "100%"}</b><span>${venc.length ? "com etapa vencida" : "no prazo"}</span></div>
      </div>
      <div class="m2-kpis">
        ${k("venc", venc.length, "Etapa vencida", venc.length ? "prazo passou" : "tudo no prazo", venc.length ? "ruim" : "")}
        ${k("lib", lib.length, "Na liberação", libV ? plural(libV, "vencida", "vencidas") : "no prazo", libV ? "ruim" : "")}
        ${k("pv", cV.length, "Cliente c/ parcela vencida", cV.length ? curto(cV.reduce((t, p) => t + somaParc(p.parcVenc), 0)) : "nenhum", cV.length ? "ruim" : "")}
        ${k("p30", c30.length, "Parcela em 30 dias", c30.length ? curto(c30.reduce((t, p) => t + somaParc(p.parc30), 0)) : "nenhum")}
      </div>`;
    const atencao = venc.slice().sort((a, b) => a.restam - b.restam).slice(0, 5);
    const htmlAt = atencao.length ? `<div class="card f2-bloco"><div class="f2-tit"><b>⚠️ Precisam de atenção</b>${venc.length > 5 ? `<button type="button" data-ir-filtro="venc">Ver ${venc.length}</button>` : ""}</div>
        ${atencao.map((p) => miniLinha(p, D)).join("")}</div>` : "";
    const htmlLib = lib.length ? `<div class="card f2-bloco${libV ? " ruim" : ""}"><div class="f2-tit"><b>💰 Liberação dos recursos</b><button type="button" data-ir-filtro="lib">Abrir</button></div>
        <small class="ob-nota">${esc(lib[0].etapa.nome)} · prazo de ${plural(lib[0].etapa.dias, "dia", "dias")}</small>
        ${lib.map((p) => miniLinha(p, D)).join("")}</div>` : "";
    const porEmp = {};
    P.forEach((p) => { const o = porEmp[p.empK] || (porEmp[p.empK] = { n: 0, v: 0, pv: 0 }); o.n++; if (p.vencida) o.v++; if (p.parcVenc.length) o.pv++; });
    const emps = Object.keys(porEmp).sort((a, b) => porEmp[b].n - porEmp[a].n || a.localeCompare(b, "pt-BR"));
    const htmlEmp = emps.length ? `<div class="card f2-bloco"><div class="f2-tit"><b>Por empreendimento</b></div>
        ${emps.map((e) => `<button type="button" class="f2-emp" data-ir-emp="${esc(e)}"><span>${esc(e)}</span>
          <span class="f2-emp-n">${porEmp[e].v ? `<i class="m2-chip ruim">${porEmp[e].v} venc.</i>` : ""}${porEmp[e].pv ? `<i class="m2-chip atencao">${porEmp[e].pv} c/ parcela</i>` : ""}<b>${porEmp[e].n}</b>›</span></button>`).join("")}</div>` : "";
    return kpis + htmlLib + htmlAt + htmlEmp;
  }
  function miniLinha(p) {
    return `<button type="button" class="f2-mini" data-ir-proc="${esc(p.chave)}"><span class="m2-sinal ${sinal(p)}"></span>
      <span class="f2-mini-tx"><b>${esc(p.cliente)}</b><small>${esc([p.unidade, p.emp].filter(Boolean).join(" · "))}</small></span>
      <i class="m2-chip ${p.vencida ? "ruim" : "ok"}">${esc(prazoTxt(p))}</i></button>`;
  }

  // ---------- Processos ----------
  function htmlProcessos(D) {
    const l = filtrados(D);
    const chips = FILTROS.map(([id, t]) => { const n = D.procs.filter((p) => passaFiltro(p, id) && (!est.emp || p.empK === est.emp)).length; return `<button type="button" class="f2-chip${est.filtro === id ? " on" : ""}${id && id !== "p30" && n ? " ruim" : ""}" data-filtro="${id}">${t} <i>${n}</i></button>`; }).join("");
    const etNome = est.etapa ? ((D.etapas.find((e) => e.id === est.etapa) || {}).nome || "Etapa não encontrada") : "";
    const ativos = [est.emp ? `<button type="button" class="f2-tag" data-tirar="emp">${esc(est.emp)} ✕</button>` : "", est.etapa ? `<button type="button" class="f2-tag" data-tirar="etapa">Etapa: ${esc(etNome)} ✕</button>` : ""].join("");
    return `<div class="f2-busca"><input type="search" id="fi-busca" placeholder="Buscar cliente, unidade ou empreendimento" value="${esc(est.busca)}" autocomplete="off"></div>
      <div class="f2-chips">${chips}</div>
      ${ativos ? `<div class="f2-tags">${ativos}</div>` : ""}
      <div class="card m2-lista"><div class="m2-lista-tit"><b>${l.length === 1 ? "1 processo" : l.length + " processos"}</b><span>vencidos primeiro</span></div>
        ${l.length ? l.slice(0, est.mostrar).map((p) => htmlProc(p, D)).join("") : `<p class="m2-vazio">Nenhum processo com esses filtros.</p>`}
        ${l.length > est.mostrar ? `<button type="button" class="mk-mais" id="fi-mais">Mostrar mais (${l.length - est.mostrar})</button>` : ""}
      </div>`;
  }
  function htmlProc(p, D) {
    const ab = est.aberto === p.chave;
    const total = D.etapas.length || 1;
    const chips = [];
    if (p.liberacao) chips.push(`<i class="m2-chip ok">💰 liberação</i>`);
    if (p.parcVenc.length) chips.push(`<i class="m2-chip ruim">${plural(p.parcVenc.length, "parcela vencida", "parcelas vencidas")}</i>`);
    if (p.parc30.length) chips.push(`<i class="m2-chip atencao">${p.parc30.length} vence${p.parc30.length > 1 ? "m" : ""} em 30 dias</i>`);
    const prog = p.pos >= 0 ? (p.pos / total * 100) : 0;
    return `<div class="m2-item${ab ? " aberto" : ""}" id="fi-p-${esc(p.chave).replace(/[^a-zA-Z0-9_-]/g, "_")}">
      <button type="button" class="m2-lin" data-proc="${esc(p.chave)}">
        <span class="m2-sinal ${sinal(p)}"></span>
        <span class="m2-tx"><span class="f2-lin-top"><b>${esc(p.cliente)}</b><span class="m2-prazo ${p.vencida ? "ruim" : ""}">${esc(prazoTxt(p))}</span></span>
          <small>${esc([p.unidade, p.emp].filter(Boolean).join(" · "))}</small>
          <span class="f2-prog"><span class="f2-prog-b"><i style="width:${prog.toFixed(1)}%"></i></span><small>${p.etapa ? `${p.pos + 1}/${total} · ${esc(p.etapa.nome)}` : "etapa não encontrada"}</small></span>
          ${chips.length ? `<span class="m2-chips">${chips.join("")}</span>` : ""}</span>
      </button>
      ${ab ? htmlDetalhe(p, D) : ""}
    </div>`;
  }
  function htmlDetalhe(p, D) {
    const passos = D.etapas.map((e, i) => {
      const feita = p.feitas[i] || "";
      const atual = i === p.pos;
      const cls = atual ? (p.vencida ? "atual ruim" : "atual") : (i < p.pos || feita) ? "feita" : "";
      const lado = atual ? (p.limite ? `prazo ${dataBr(p.limite)}` : "em andamento") : feita ? "✓ " + dataBr(feita) : i < p.pos ? "✓" : (e.dias ? "prazo " + e.dias + "d" : "");
      return `<li class="${cls}"><span>${esc(e.nome)}</span><small>${lado}</small></li>`;
    }).join("");
    const parcelas = p.parcVenc.concat(p.parc30);
    return `<div class="m2-det">
      <div class="f2-det-grid">
        <div><small>Início</small><b>${dataBr(p.inicio)}</b></div>
        <div><small>Na etapa desde</small><b>${dataBr(p.entrada)}</b></div>
        <div><small>Prazo da etapa</small><b class="${p.vencida ? "ruim" : ""}">${p.limite ? dataBr(p.limite) : "—"}</b></div>
        <div><small>Título</small><b>${esc(p.titulo || "—")}</b></div>
        ${p.liberado ? `<div class="f2-lg"><small>Crédito liberado (CAIXA)</small><b>${brl(p.liberado)}</b></div>` : ""}
      </div>
      <div class="m2-sub">Parcelas do cliente</div>
      ${parcelas.length ? parcelas.map((o) => `<div class="m2-det-lin"><span>${dataBr(o.due)}${o.venc ? " · vencida" : ""}</span><b class="${o.venc ? "ruim" : ""}">${brl(o.val)}</b></div>`).join("") : `<p class="m2-sub ok">Sem parcela vencida nem a vencer nos próximos 30 dias.</p>`}
      ${D.etapas.length ? `<div class="m2-sub">Etapas</div><ol class="f2-passos">${passos}</ol>` : ""}
    </div>`;
  }

  // ---------- Etapas ----------
  function htmlEtapas(D) {
    const grupos = {};
    D.procs.forEach((p) => { const k = p.etapa ? p.etapa.id : "?"; (grupos[k] = grupos[k] || []).push(p); });
    const linhas = D.etapas.map((e, i) => ({ e, i, l: grupos[e.id] || [] }));
    if (grupos["?"]) linhas.push({ e: { id: "?", nome: "Etapa não encontrada", dias: 0 }, i: -1, l: grupos["?"] });
    const maior = Math.max(1, ...linhas.map((x) => x.l.length));
    return `<div class="card f2-bloco"><div class="f2-tit"><b>Funil das etapas</b></div><small class="ob-nota">Toque numa etapa para ver os clientes dela.</small>
      ${linhas.map((x) => {
        const v = x.l.filter((p) => p.vencida).length, ab = est.etapaAberta === x.e.id && x.l.length;
        return `<div class="f2-et${ab ? " aberta" : ""}${ehLiberacao(x.e) ? " lib" : ""}${x.l.length ? "" : " vazia"}">
          <button type="button" class="m2-etapa" data-etapa="${esc(x.e.id)}" ${x.l.length ? "" : "disabled"}>
            <div class="m2-etapa-top"><span>${x.i >= 0 ? `<em>${x.i + 1}</em>` : ""}${esc(x.e.nome)}</span><b>${x.l.length}${v ? ` <i class="m2-chip ruim">${v} venc.</i>` : ""}${x.l.length ? (ab ? " ▴" : " ▾") : ""}</b></div>
            <div class="m2-barra"><i style="width:${(x.l.length / maior * 100).toFixed(1)}%"></i>${v ? `<i class="v" style="width:${(v / maior * 100).toFixed(1)}%"></i>` : ""}</div>
            ${x.e.dias ? `<small>prazo ${plural(x.e.dias, "dia", "dias")}</small>` : ""}
          </button>
          ${ab ? `<div class="f2-et-lista">${x.l.slice().sort((a, b) => (b.vencida - a.vencida) || ((a.restam == null ? 1e9 : a.restam) - (b.restam == null ? 1e9 : b.restam))).map((p) => miniLinha(p, D)).join("")}</div>` : ""}
        </div>`;
      }).join("")}</div>`;
  }

  const ABAS = [["resumo", "Resumo"], ["processos", "Processos"], ["etapas", "Etapas"]];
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
    const corpo = est.aba === "processos" ? htmlProcessos(D) : est.aba === "etapas" ? htmlEtapas(D) : htmlResumo(D);
    raiz.innerHTML = `<div class="vd-barra"><span>Atualizado às ${em.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span><button type="button" id="fi-atu">${est.carregando ? "Buscando…" : "Atualizar"}</button></div>
      ${est.erro ? `<p class="cp-erro">${esc(est.erro)}</p>` : ""}
      <div class="mk-abas" role="tablist">${ABAS.map(([k, t]) => `<button type="button" role="tab" class="${est.aba === k ? "on" : ""}" data-aba="${k}">${t}</button>`).join("")}</div>
      ${corpo}
      <details class="rk-regra"><summary>Como a conta é feita</summary>
        Mesmos processos de Cobrança › Financiamento no computador. Em andamento: processo sem conclusão, cancelamento ou encerramento. Etapa vencida: a data em que o processo entrou na etapa atual + os dias de prazo da etapa já passou. Liberação dos recursos: etapa "Acompanhar desbloqueio do crédito". Parcelas: parcelas em aberto do título do cliente no Sienge${D.parcEm ? ", lidas em " + new Date(D.parcEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""}.
      </details>`;
    ligar(raiz);
  }
  function ligar(raiz) {
    raiz.querySelector("#fi-atu").onclick = carregar;
    raiz.querySelectorAll("[data-aba]").forEach((b) => { b.onclick = () => { est.aba = b.getAttribute("data-aba"); pintar(); }; });
    raiz.querySelectorAll("[data-ir-filtro]").forEach((b) => { b.onclick = () => irProcessos({ filtro: b.getAttribute("data-ir-filtro") }); });
    raiz.querySelectorAll("[data-ir-emp]").forEach((b) => { b.onclick = () => irProcessos({ emp: b.getAttribute("data-ir-emp") }); });
    raiz.querySelectorAll("[data-ir-proc]").forEach((b) => { b.onclick = () => {
      const k = b.getAttribute("data-ir-proc");
      irProcessos({ aberto: k, etapa: est.aba === "etapas" ? est.etapaAberta : "" });
      const el = raiz.querySelector(`[data-proc="${CSS.escape(k)}"]`);
      if (el) el.scrollIntoView({ block: "start" });
    }; });
    raiz.querySelectorAll("[data-filtro]").forEach((b) => { b.onclick = () => { est.filtro = b.getAttribute("data-filtro"); est.mostrar = 30; pintar(); }; });
    raiz.querySelectorAll("[data-tirar]").forEach((b) => { b.onclick = () => { est[b.getAttribute("data-tirar")] = ""; pintar(); }; });
    raiz.querySelectorAll("[data-proc]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-proc"); est.aberto = est.aberto === k ? "" : k; pintar(); }; });
    raiz.querySelectorAll("[data-etapa]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-etapa"); est.etapaAberta = est.etapaAberta === k ? "" : k; pintar(); }; });
    const mais = raiz.querySelector("#fi-mais"); if (mais) mais.onclick = () => { est.mostrar += 30; pintar(); };
    const busca = raiz.querySelector("#fi-busca");
    let espera = null;
    if (busca) busca.oninput = () => {
      clearTimeout(espera);
      espera = setTimeout(() => {
        est.busca = busca.value; est.mostrar = 30;
        pintar();
        const n = est.raiz.querySelector("#fi-busca");
        if (n) { n.focus(); const t = n.value.length; try { n.setSelectionRange(t, t); } catch (e) {} }
      }, 250);
    };
  }

  function abrir(raiz) {
    est.raiz = raiz;
    pintar();
    if (!est.dados || Date.now() - new Date(est.dados.em).getTime() > 5 * 60000) carregar();
  }

  window.IntegraCelularFinanciamento = { abrir, _est: est, _folhas: folhas };
})();
