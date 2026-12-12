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
 * Tela no padrão do app (12/12/2026, padrao.js): destaque com os grandes números e tópicos (etapa vencida, liberação,
 * parcelas, etapas, empreendimentos, todos os processos); cada processo abre um resumo curto.
 */
(function () {
  "use strict";

  const FECHADO = ["concluido", "concluído", "concluida", "concluída", "completed", "complete", "encerrado", "cancelado", "cancelada", "closed"];
  const est = { raiz: null, carregando: false, erro: "", dados: null, topico: "", filtro: "", emp: "", etapa: "", busca: "", aberto: "", mostrar: 30, etapaAberta: "" };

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
  const UI = () => window.IntegraUI;
  const ordemPrazo = (a, b) => (b.vencida - a.vencida) || ((a.restam == null ? 1e9 : a.restam) - (b.restam == null ? 1e9 : b.restam));

  /* 12/12/2026: tela no padrão do app: destaque com os grandes números, tópicos (cada um com o resumo numa linha)
     e páginas simples. Cada processo abre um resumo curto (prazo, parcelas e etapas). */
  function contas(D) {
    const P = D.procs;
    const venc = P.filter((p) => p.vencida);
    const lib = P.filter((p) => p.liberacao);
    const cV = P.filter((p) => p.parcVenc.length), c30 = P.filter((p) => p.parc30.length);
    const porEtapa = {};
    P.forEach((p) => { const k = p.etapa ? p.etapa.id : "?"; (porEtapa[k] = porEtapa[k] || []).push(p); });
    const porEmp = {};
    P.forEach((p) => { (porEmp[p.empK] = porEmp[p.empK] || []).push(p); });
    return { P, venc, lib, libV: lib.filter((p) => p.vencida), cV, c30, porEtapa, porEmp };
  }

  function linhaProc(p, D) {
    const ab = est.aberto === p.chave;
    return UI().linha({ sinal: sinal(p), tit: p.cliente, sub: esc([p.unidade, p.emp].filter(Boolean).join(" · ")) + (p.etapa ? ` · ${esc(p.etapa.nome)}` : ""),
      dir: esc(prazoTxt(p).replace("Vencida há ", "venc. ").replace("Vence em ", "")), dirCls: p.vencida ? "ruim" : p.restam != null && p.restam <= 3 ? "atencao" : "",
      attr: `data-proc="${esc(p.chave)}"`, aberto: ab, det: ab ? htmlDetalhe(p, D) : "" });
  }
  function htmlDetalhe(p, D) {
    const parcelas = p.parcVenc.concat(p.parc30);
    const i0 = Math.max(0, p.pos - 1), i1 = Math.min(D.etapas.length, p.pos + 3);
    const passos = D.etapas.map((e, i) => ({ e, i })).filter((x) => p.pos < 0 || (x.i >= i0 && x.i < i1)).map(({ e, i }) => {
      const feita = p.feitas[i] || "", atual = i === p.pos;
      const cls = atual ? (p.vencida ? "atual ruim" : "atual") : (i < p.pos || feita) ? "feita" : "";
      const lado = atual ? (p.limite ? "prazo " + dataBr(p.limite) : "em andamento") : feita ? dataBr(feita) : i < p.pos ? "✓" : (e.dias ? e.dias + " dias" : "");
      return `<li class="${cls}"><span>${i + 1}. ${esc(e.nome)}</span><small>${lado}</small></li>`;
    }).join("");
    return UI().grade([
      ["Etapa", p.etapa ? `${p.pos + 1} de ${D.etapas.length}` : "—"],
      ["Prazo da etapa", p.limite ? dataBr(p.limite) : "—", p.vencida ? "ruim" : ""],
      ["Início do processo", dataBr(p.inicio)],
      ["Título", esc(p.titulo || "—")],
      p.liberado ? ["Crédito liberado (CAIXA)", brl(p.liberado), "lg ok"] : null,
      parcelas.length ? ["Parcelas do cliente", (p.parcVenc.length ? `<span class="ruim">${plural(p.parcVenc.length, "vencida", "vencidas")} · ${brl(somaParc(p.parcVenc))}</span>` : "nenhuma vencida") + (p.parc30.length ? `<br><small>${p.parc30.length} a vencer em 30 dias · ${brl(somaParc(p.parc30))}</small>` : ""), "lg"] : ["Parcelas do cliente", "em dia", "lg ok"]
    ]) + (passos ? `<ol class="u-passos">${passos}</ol>` : "");
  }
  function lista(L, D, vazio) {
    const l = L.slice().sort(ordemPrazo);
    return l.length ? l.slice(0, est.mostrar).map((p) => linhaProc(p, D)).join("") + UI().mais("fi-mais", l.length - est.mostrar) : UI().vazio(vazio || "Nenhum processo aqui.");
  }

  function topicos(D, C) {
    const maisAntigo = C.venc.length ? Math.max(...C.venc.map((p) => -p.restam)) : 0;
    const etTop = D.etapas.map((e) => ({ e, n: (C.porEtapa[e.id] || []).length })).sort((a, b) => b.n - a.n)[0];
    const empTop = Object.keys(C.porEmp).sort((a, b) => C.porEmp[b].length - C.porEmp[a].length)[0];
    return [
      { grupo: "Precisa de atenção", id: "venc", ic: "⏰", tit: "Etapa vencida", alerta: !!C.venc.length,
        resumo: C.venc.length ? `<b class="ruim">${C.venc.length}</b> processo${C.venc.length === 1 ? "" : "s"} · o mais atrasado há ${plural(maisAntigo, "dia", "dias")}` : "Nenhum processo com prazo vencido" },
      { grupo: "Precisa de atenção", id: "lib", ic: "💰", tit: "Liberação dos recursos", alerta: !!C.libV.length,
        resumo: C.lib.length ? `<b>${C.lib.length}</b> aguardando o crédito${C.libV.length ? ` · <b class="ruim">${C.libV.length}</b> fora do prazo` : " · todos no prazo"}` : "Nenhum processo nessa etapa" },
      { grupo: "Precisa de atenção", id: "parc", ic: "🧾", tit: "Parcelas dos clientes", alerta: !!C.cV.length,
        resumo: `<b class="${C.cV.length ? "ruim" : ""}">${C.cV.length}</b> com parcela vencida${C.cV.length ? " (" + curto(C.cV.reduce((t, p) => t + somaParc(p.parcVenc), 0)) + ")" : ""} · <b>${C.c30.length}</b> vencem em 30 dias` },
      { grupo: "Andamento", id: "funil", ic: "🪜", tit: "Etapas do financiamento",
        resumo: etTop && etTop.n ? `Mais processos em <b>${esc(etTop.e.nome)}</b> (${etTop.n})` : `${D.etapas.length} etapas` },
      { grupo: "Andamento", id: "emp", ic: "🏘️", tit: "Por empreendimento",
        resumo: empTop ? `<b>${Object.keys(C.porEmp).length}</b> empreendimentos · mais em ${esc(empTop)} (${C.porEmp[empTop].length})` : "—" },
      { grupo: "Andamento", id: "todos", ic: "📋", tit: "Todos os processos", resumo: `<b>${C.P.length}</b> em andamento · buscar por cliente ou unidade` }
    ];
  }

  function htmlInicio(D, C) {
    const pctOk = C.P.length ? Math.round((C.P.length - C.venc.length) / C.P.length * 100) : 100;
    return UI().hero({ rotulo: "Financiamentos em andamento", valor: String(C.P.length), sub: `${plural(D.concluidosAno, "concluído", "concluídos")} em ${hojeIso().slice(0, 4)}`,
        lado: { v: pctOk + "%", r: "no prazo", cls: pctOk >= 90 ? "" : pctOk >= 70 ? "atencao" : "ruim" },
        kpis: [
          { v: C.venc.length, r: "etapa vencida", cls: C.venc.length ? "ruim" : "ok", attr: 'data-u-top="venc"' },
          { v: C.lib.length, r: "na liberação", cls: C.libV.length ? "atencao" : "", attr: 'data-u-top="lib"' },
          { v: C.cV.length, r: "c/ parcela vencida", cls: C.cV.length ? "ruim" : "ok", attr: 'data-u-top="parc"' }
        ] })
      + UI().topicos(topicos(D, C));
  }

  function htmlTopico(D, C) {
    const t = topicos(D, C).find((x) => x.id === est.topico);
    if (!t) { est.topico = ""; return htmlInicio(D, C); }
    let corpo = "";
    if (t.id === "venc") corpo = UI().secao("", lista(C.venc, D, "Nenhum processo com etapa vencida."));
    else if (t.id === "lib") corpo = (C.lib[0] ? `<p class="u-vazio" style="text-align:left;padding:0 4px 8px">${esc(C.lib[0].etapa.nome)} · prazo de ${plural(C.lib[0].etapa.dias, "dia", "dias")}. Total liberado já registrado: <b>${brl(C.lib.reduce((s, p) => s + p.liberado, 0))}</b>.</p>` : "") + UI().secao("", lista(C.lib, D, "Nenhum processo na liberação."));
    else if (t.id === "parc") {
      const v = est.filtro === "p30" ? "p30" : "pv";
      corpo = `<div class="u-chips"><button type="button" class="${v === "pv" ? "on" : ""}" data-filtro="pv">Parcela vencida <i>${C.cV.length}</i></button><button type="button" class="${v === "p30" ? "on" : ""}" data-filtro="p30">Vence em 30 dias <i>${C.c30.length}</i></button></div>`
        + UI().secao("", lista(v === "pv" ? C.cV : C.c30, D, "Nenhum cliente aqui."));
    } else if (t.id === "funil") {
      const linhas = D.etapas.map((e, i) => ({ e, i, l: C.porEtapa[e.id] || [] }));
      if (C.porEtapa["?"]) linhas.push({ e: { id: "?", nome: "Etapa não encontrada", dias: 0 }, i: -1, l: C.porEtapa["?"] });
      corpo = UI().secao("Processos em cada etapa", UI().barras(linhas.map((x) => {
        const v = x.l.filter((p) => p.vencida).length;
        return { nome: (x.i >= 0 ? x.i + 1 + ". " : "") + x.e.nome, v: x.l.length, cor: ehLiberacao(x.e) ? "#0891b2" : "#16a34a",
          txt: `${x.l.length}${v ? ` <small class="ruim">${v} venc.</small>` : ""}`, sub: x.e.dias ? `prazo de ${plural(x.e.dias, "dia", "dias")}` : "", attr: `data-etapa="${esc(x.e.id)}"` };
      })), { dir: "toque para ver" })
        + (est.etapa && C.porEtapa[est.etapa] ? UI().secao(((D.etapas.find((e) => e.id === est.etapa) || {}).nome || "Etapa não encontrada"), lista(C.porEtapa[est.etapa], D), { acao: { txt: "Fechar ✕", attr: 'data-etapa=""' } }) : "");
    } else if (t.id === "emp") {
      const emps = Object.keys(C.porEmp).sort((a, b) => C.porEmp[b].length - C.porEmp[a].length || a.localeCompare(b, "pt-BR"));
      corpo = UI().secao("Processos por empreendimento", UI().barras(emps.map((e) => {
        const l = C.porEmp[e], v = l.filter((p) => p.vencida).length;
        return { nome: e, v: l.length, txt: `${l.length}${v ? ` <small class="ruim">${v} venc.</small>` : ""}`, attr: `data-emp="${esc(e)}"` };
      })), { dir: "toque para ver" })
        + (est.emp && C.porEmp[est.emp] ? UI().secao(est.emp, lista(C.porEmp[est.emp], D), { acao: { txt: "Fechar ✕", attr: 'data-emp=""' } }) : "");
    } else if (t.id === "todos") {
      const b = dobra(est.busca).trim();
      const l = C.P.filter((p) => !b || dobra([p.cliente, p.unidade, p.emp, p.titulo].join(" ")).indexOf(b) >= 0);
      corpo = UI().busca("fi-busca", "Buscar cliente, unidade ou título", est.busca) + UI().secao(`${l.length} processo${l.length === 1 ? "" : "s"}`, lista(l, D, "Nenhum processo com essa busca."), { dir: "vencidos primeiro" });
    }
    return UI().pagina(t.tit, t.resumo) + corpo;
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
    const C = contas(D);
    const em = new Date(D.em);
    raiz.innerHTML = `<div class="vd-barra"><span>Atualizado às ${em.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span><button type="button" id="fi-atu">${est.carregando ? "Buscando…" : "Atualizar"}</button></div>
      ${est.erro ? `<p class="cp-erro">${esc(est.erro)}</p>` : ""}
      ${est.topico ? htmlTopico(D, C) : htmlInicio(D, C)}
      ${UI().regra("Como a conta é feita", `Mesmos processos de Cobrança › Financiamento no computador. Em andamento: processo sem conclusão, cancelamento ou encerramento. Etapa vencida: a data em que o processo entrou na etapa atual + os dias de prazo da etapa já passou. Liberação dos recursos: etapa "Acompanhar desbloqueio do crédito". Parcelas: parcelas em aberto do título do cliente no Sienge${D.parcEm ? ", lidas em " + new Date(D.parcEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""}.`)}`;
    ligar(raiz);
  }
  function ligar(raiz) {
    raiz.querySelector("#fi-atu").onclick = carregar;
    UI().ligar(raiz, est, pintar, () => { est.aberto = ""; est.mostrar = 30; est.etapa = ""; est.emp = ""; est.filtro = ""; });
    raiz.querySelectorAll("[data-proc]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-proc"); est.aberto = est.aberto === k ? "" : k; pintar(); }; });
    raiz.querySelectorAll("[data-filtro]").forEach((b) => { b.onclick = () => { est.filtro = b.getAttribute("data-filtro"); est.mostrar = 30; pintar(); }; });
    raiz.querySelectorAll("[data-etapa]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-etapa"); est.etapa = est.etapa === k ? "" : k; est.mostrar = 30; pintar(); if (est.etapa) { const s = raiz.querySelectorAll(".u-sec")[1]; if (s) s.scrollIntoView({ block: "start", behavior: "smooth" }); } }; });
    raiz.querySelectorAll("[data-emp]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-emp"); est.emp = est.emp === k ? "" : k; est.mostrar = 30; pintar(); if (est.emp) { const s = raiz.querySelectorAll(".u-sec")[1]; if (s) s.scrollIntoView({ block: "start", behavior: "smooth" }); } }; });
    const mais = raiz.querySelector("#fi-mais"); if (mais) mais.onclick = () => { est.mostrar += 30; pintar(); };
    UI().ligarBusca(raiz, "fi-busca", (v) => { est.busca = v; est.mostrar = 30; pintar(); }, 250);
  }
  function abrir(raiz) {
    est.raiz = raiz;
    pintar();
    if (!est.dados || Date.now() - new Date(est.dados.em).getTime() > 5 * 60000) carregar();
  }

  window.IntegraCelularFinanciamento = { abrir, _est: est, _folhas: folhas };
})();
