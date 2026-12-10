/*
 * Integra no celular › Jurídico (10/12/2026). Principais números do jurídico, só leitura:
 *   - Cobrança judicial (sub judice): valor, títulos e clientes do último retrato do Sienge
 *     (inadimplencia_snapshots.subjudice_*), por empreendimento;
 *   - Fase judicial de cada cliente sub judice: última nota "Judicial" (jud_notes), com prazo vencido ou não,
 *     mesma regra de getClientJudicialPhaseInfo no computador (prazo da nota ou entrada + dias da fase);
 *   - Processos contra / movidos pela empresa (processos_contra): em andamento, etapas vencidas, valor da causa;
 *   - Custas judiciais (custas_judiciais): total do ano, reembolsos programados e pagos.
 */
(function () {
  "use strict";

  const ACORDO = "Acordo Realizado";
  const est = { raiz: null, carregando: false, erro: "", dados: null, fase: "", aberto: "", mostrar: 30, verClientes: false };

  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const curto = (n) => {
    const v = num(n), a = Math.abs(v);
    if (a >= 1e6) return "R$ " + (v / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " mi";
    if (a >= 1e3) return "R$ " + Math.round(v / 1e3).toLocaleString("pt-BR") + " mil";
    return "R$ " + v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };
  const dataBr = (s) => (s && String(s).length >= 10 ? String(s).slice(8, 10) + "/" + String(s).slice(5, 7) + "/" + String(s).slice(2, 4) : "—");
  const hojeIso = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const somaDias = (iso, n) => { const d = new Date(String(iso).slice(0, 10) + "T12:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const entre = (a, b) => Math.round((new Date(String(b).slice(0, 10) + "T12:00:00") - new Date(String(a).slice(0, 10) + "T12:00:00")) / 864e5);
  const json = (v) => { if (typeof v === "string") { try { return JSON.parse(v); } catch (e) { return null; } } return v; };
  const sem = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();

  async function supa() {
    if (!window.sb) await new Promise((ok) => window.addEventListener("supabase-pronto", ok, { once: true }));
    return window.sb;
  }

  // Fases judiciais (configuracoes crm_moura_judiciais): folhas da árvore, com o nome do pai na frente quando houver.
  function catalogo(lista) {
    const l = (Array.isArray(lista) ? lista : []).filter((x) => x && x.id);
    const por = {}, filhos = {};
    l.forEach((x) => { por[x.id] = x; const k = x.parentId || ""; (filhos[k] = filhos[k] || []).push(x); });
    Object.keys(filhos).forEach((k) => filhos[k].sort((a, b) => num(a.order) - num(b.order)));
    const out = [];
    const anda = (pai, ordem) => (filhos[pai] || []).forEach((x) => {
      if (filhos[x.id] && filhos[x.id].length) anda(x.id, ordem);
      else out.push({ id: String(x.id), nome: String(x.nome || ""), pai: x.parentId && por[x.parentId] ? String(por[x.parentId].nome || "") : "", dias: parseInt(x.dias, 10) || 0, ordem: out.length });
    });
    anda("");
    return out;
  }
  function faseDe(cat, nota) {
    if (nota.fase_id) { const f = cat.find((s) => s.id === String(nota.fase_id)); if (f) return f; }
    const n = sem(nota.fase);
    if (!n) return null;
    return cat.find((s) => sem(s.nome) === n) || cat.find((s) => n.endsWith(" - " + sem(s.nome))) || null;
  }

  async function carregar() {
    est.carregando = true; est.erro = "";
    pintar();
    try {
      const sb = await supa();
      const hoje = hojeIso(), ano = hoje.slice(0, 4);
      const [snapR, cfgR, pcR, flR, cuR] = await Promise.all([
        sb.from("inadimplencia_snapshots").select("date, subjudice_value, subjudice_count, subjudice_customers, subjudice_detail, total_value").order("date", { ascending: false }).limit(1),
        sb.from("configuracoes").select("chave, valor").in("chave", ["crm_moura_judiciais"]),
        sb.from("processos_contra").select("id, polo_empresa, autor_nome, reu_nome, valor_causa, motivo, motivo_id, processo, created_at, extra"),
        sb.from("fluxos_processo").select("id, nome, etapas"),
        sb.from("custas_judiciais").select("id, data, valor, bill_id, reem_pago, pago_em, cost_center_id").gte("data", ano + "-01-01")
      ]);
      [snapR, cfgR, pcR, flR, cuR].forEach((r) => { if (r.error) throw new Error(r.error.message); });

      // Sub judice
      const snap = (snapR.data || [])[0] || {};
      const det = json(snap.subjudice_detail) || {};
      const clientes = (det.clients || []).map((c) => ({ id: String(c.id), nome: c.name || "Cliente " + c.id, cc: String(c.cc || ""), valor: num(c.value), titulos: num(c.titles) }));
      const ccs = (det.cost_centers || []).map((c) => ({ id: String(c.id), valor: num(c.value), titulos: num(c.titles), clientes: num(c.clients) })).sort((a, b) => b.valor - a.valor);

      // Fase judicial atual de cada cliente sub judice
      const cfg = (cfgR.data || []).find((x) => x.chave === "crm_moura_judiciais");
      const cat = catalogo(json(cfg && cfg.valor));
      const ids = clientes.map((c) => c.id);
      const notas = {};
      for (let i = 0; i < ids.length; i += 150) {
        const r = await sb.from("jud_notes").select("customer_id, date, fase, fase_id, prazo, sem_alteracao, etapa_inicio, extra").eq("type", "Judicial").in("customer_id", ids.slice(i, i + 150));
        if (r.error) throw new Error(r.error.message);
        (r.data || []).forEach((n) => {
          if (!n.fase || n.fase === "Nota Interna" || n.fase === ACORDO || (n.extra && n.extra.status === "Cancelada")) return;
          const k = String(n.customer_id), a = notas[k];
          if (!a || String(n.date) > String(a.date)) notas[k] = n;
        });
      }
      clientes.forEach((c) => {
        const n = notas[c.id];
        if (!n) { c.fase = "Sem fase"; c.status = "SEM"; return; }
        const f = faseDe(cat, n);
        c.fase = f ? f.nome : String(n.fase);
        c.faseOrdem = f ? f.ordem : 999;
        const entrada = String((n.sem_alteracao && n.etapa_inicio) || n.date || "").slice(0, 10);
        let prazo = n.prazo ? String(n.prazo).slice(0, 10) : "";
        if (!prazo && entrada && f && f.dias > 0) prazo = somaDias(entrada, f.dias);
        c.entrada = entrada; c.prazo = prazo;
        c.restam = prazo ? entre(hoje, prazo) : null;
        c.status = c.restam == null ? "SEM" : c.restam < 0 ? "VENCIDO" : "NO_PRAZO";
      });

      // Nome dos empreendimentos (centro de custo = empreendimento do Sienge).
      const nomes = {};
      const ccIds = [...new Set(clientes.map((c) => c.cc).concat(ccs.map((c) => c.id)).filter(Boolean))];
      if (ccIds.length) {
        const r = await sb.from("estoque_comercial").select("enterprise_id, enterprise_name").in("enterprise_id", ccIds).eq("rel_fin", "inadimplente").limit(2000);
        (r.data || []).forEach((x) => { if (x.enterprise_name) nomes[String(x.enterprise_id)] = x.enterprise_name; });
      }

      // Processos contra / movidos pela empresa
      const fluxos = {};
      (flR.data || []).forEach((f) => { fluxos[String(f.id)] = catalogo(json(f.etapas)); });
      const processos = (pcR.data || []).map((p) => {
        const x = json(p.extra) || {};
        const encerrado = x.status === "encerrado" || !!x.encerradoEm;
        const etapas = fluxos[String(p.motivo_id || "")] || [];
        const et = etapas.find((e) => e.id === String(x.etapaAtualId || "")) || null;
        const ini = String(x.etapaInicioEm || p.created_at || "").slice(0, 10);
        const limite = et && et.dias > 0 && ini ? somaDias(ini, et.dias) : "";
        return { id: p.id, polo: p.polo_empresa === "autor" ? "autor" : "reu", autor: p.autor_nome || "", reu: p.reu_nome || "", valor: num(p.valor_causa), motivo: p.motivo || "", numero: p.processo || "",
          encerrado, etapa: et ? et.nome : "", limite, vencida: !!limite && limite < hoje };
      });

      // Custas judiciais do ano
      const custas = (cuR.data || []);
      const cu = { total: 0, n: custas.length, prog: 0, progN: 0, pago: 0, pagoN: 0, semTit: 0, semTitN: 0 };
      custas.forEach((c) => {
        const v = num(c.valor);
        cu.total += v;
        if (!String(c.bill_id || "").trim()) { cu.semTit += v; cu.semTitN++; } else if (c.reem_pago) { cu.pago += v; cu.pagoN++; } else { cu.prog += v; cu.progN++; }
      });

      est.dados = { em: new Date().toISOString(), snapData: snap.date || "", sj: { valor: num(snap.subjudice_value), titulos: num(snap.subjudice_count), clientes: num(snap.subjudice_customers), atrasoTotal: num(snap.total_value) },
        clientes, ccs, processos, custas: cu, ano, nomes };
    } catch (e) {
      est.erro = (e && e.message) || String(e);
    }
    est.carregando = false;
    pintar();
  }

  const prazoTxt = (c) => c.restam == null ? "sem prazo" : c.restam < 0 ? `vencido há ${-c.restam} dia${c.restam === -1 ? "" : "s"}` : c.restam === 0 ? "vence hoje" : `vence em ${c.restam} dia${c.restam === 1 ? "" : "s"}`;

  function htmlSubjudice(D) {
    const venc = D.clientes.filter((c) => c.status === "VENCIDO");
    const fases = {};
    D.clientes.forEach((c) => { const o = fases[c.fase] || (fases[c.fase] = { nome: c.fase, ordem: c.faseOrdem == null ? 999 : c.faseOrdem, n: 0, v: 0, venc: 0 }); o.n++; o.v += c.valor; if (c.status === "VENCIDO") o.venc++; });
    const lf = Object.keys(fases).map((k) => fases[k]).sort((a, b) => a.ordem - b.ordem || b.n - a.n);
    const maior = Math.max(1, ...lf.map((f) => f.n));
    const nomeCc = (id) => (D.nomes[id] ? id + " · " + D.nomes[id] : id);
    const sel = est.fase;
    const lista = D.clientes.filter((c) => (sel === "__venc" ? c.status === "VENCIDO" : !sel || c.fase === sel))
      .sort((a, b) => (a.restam == null ? 1e9 : a.restam) - (b.restam == null ? 1e9 : b.restam) || b.valor - a.valor);
    return `<div class="card cb-total">
        <small>Cobrança judicial (sub judice)</small>
        <b class="cb-total-num">${curto(D.sj.valor)}</b>
        <span class="mk-verba-sub">${D.sj.clientes} cliente${D.sj.clientes === 1 ? "" : "s"} · ${D.sj.titulos} título${D.sj.titulos === 1 ? "" : "s"}${D.sj.atrasoTotal ? " · " + (D.sj.valor / D.sj.atrasoTotal * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "% do total em atraso" : ""}</span>
        <div class="m2-kpis tres">
          <button type="button" class="m2-kpi${sel === "" && est.verClientes ? " on" : ""}" data-fase=""><b>${D.clientes.length}</b><span>Clientes</span></button>
          <button type="button" class="m2-kpi${venc.length ? " ruim" : ""}${sel === "__venc" ? " on" : ""}" data-fase="__venc"><b>${venc.length}</b><span>Prazo da fase vencido</span></button>
          <div class="m2-kpi"><b>${lf.filter((f) => f.nome !== "Sem fase").length}</b><span>Fases com clientes</span></div>
        </div>
      </div>
      <div class="card"><div class="vd-tit">Clientes por fase judicial</div>
        ${lf.map((f) => `<button type="button" class="m2-etapa btn-linha${sel === f.nome ? " on" : ""}" data-fase="${esc(f.nome)}">
          <div class="m2-etapa-top"><span>${esc(f.nome)}</span><b>${f.n}${f.venc ? ` <i class="m2-chip ruim">${f.venc} vencido${f.venc > 1 ? "s" : ""}</i>` : ""}</b></div>
          <div class="m2-barra"><i style="width:${(f.n / maior * 100).toFixed(1)}%"></i>${f.venc ? `<i class="v" style="width:${(f.venc / maior * 100).toFixed(1)}%"></i>` : ""}</div>
          <small>${curto(f.v)}</small>
        </button>`).join("")}
        <small class="ob-nota">Toque numa fase para ver os clientes.</small>
      </div>
      ${sel || est.verClientes ? `<div class="card m2-lista"><div class="m2-lista-tit"><b>${esc(sel === "__venc" ? "Prazo da fase vencido" : sel || "Todos os clientes sub judice")}</b><span>${lista.length}</span><button type="button" id="jr-fechar">Fechar</button></div>
        ${lista.slice(0, est.mostrar).map((c) => `<div class="m2-item"><div class="m2-lin estatico">
          <span class="m2-sinal ${c.status === "VENCIDO" ? "ruim" : c.status === "NO_PRAZO" && c.restam <= 5 ? "aviso" : c.status === "SEM" ? "" : "ok"}"></span>
          <span class="m2-tx"><b>${esc(c.nome)}</b><small>${esc(nomeCc(c.cc))} · ${c.titulos} título${c.titulos === 1 ? "" : "s"} · ${curto(c.valor)}</small>
            <span class="m2-et">${esc(c.fase)}</span>
            <span class="m2-prazo ${c.status === "VENCIDO" ? "ruim" : ""}">${c.prazo ? "Prazo " + dataBr(c.prazo) + " · " : ""}${esc(prazoTxt(c))}</span></span>
        </div></div>`).join("") || `<p class="m2-vazio">Nenhum cliente aqui.</p>`}
        ${lista.length > est.mostrar ? `<button type="button" class="mk-mais" id="jr-mais">Mostrar mais (${lista.length - est.mostrar})</button>` : ""}
      </div>` : ""}
      ${D.ccs.length ? `<div class="card"><div class="vd-tit">Sub judice por empreendimento</div>
        ${D.ccs.slice(0, 12).map((c) => `<div class="m2-det-lin"><span>${esc(D.nomes[c.id] || c.id)} · ${c.clientes} cliente${c.clientes === 1 ? "" : "s"}</span><b>${curto(c.valor)}</b></div>`).join("")}
      </div>` : ""}`;
  }

  function htmlProcessos(D) {
    const ab = D.processos.filter((p) => !p.encerrado);
    const venc = ab.filter((p) => p.vencida);
    const reu = ab.filter((p) => p.polo === "reu"), autor = ab.filter((p) => p.polo === "autor");
    const soma = (l) => l.reduce((t, p) => t + p.valor, 0);
    return `<div class="card"><div class="vd-tit">Processos contra e movidos pela empresa</div>
        ${!D.processos.length ? `<p class="m2-vazio">Nenhum processo cadastrado em Jurídico › Processo contra.</p>` : `
        <div class="m2-kpis tres">
          <div class="m2-kpi"><b>${ab.length}</b><span>Em andamento</span></div>
          <div class="m2-kpi${venc.length ? " ruim" : ""}"><b>${venc.length}</b><span>Etapa vencida</span></div>
          <div class="m2-kpi"><b>${curto(soma(ab))}</b><span>Valor da causa</span></div>
        </div>
        <div class="m2-det-lin"><span>Empresa é ré</span><b>${reu.length} · ${curto(soma(reu))}</b></div>
        <div class="m2-det-lin"><span>Empresa é autora</span><b>${autor.length} · ${curto(soma(autor))}</b></div>
        ${venc.map((p) => `<div class="m2-mini"><span><b>${esc(p.polo === "reu" ? p.autor : p.reu)}</b><small>${esc(p.motivo)}${p.numero ? " · " + esc(p.numero) : ""} · ${esc(p.etapa)}</small></span><i class="m2-chip ruim">venceu ${dataBr(p.limite)}</i></div>`).join("")}`}
      </div>`;
  }

  function htmlCustas(D) {
    const c = D.custas;
    return `<div class="card"><div class="vd-tit">Custas judiciais em ${esc(D.ano)}</div>
        ${!c.n ? `<p class="m2-vazio">Nenhuma custa lançada no ano.</p>` : `
        <div class="m2-kpis tres">
          <div class="m2-kpi"><b>${curto(c.total)}</b><span>${c.n} lançamento${c.n === 1 ? "" : "s"}</span></div>
          <div class="m2-kpi"><b>${curto(c.prog)}</b><span>${c.progN} reembolso${c.progN === 1 ? "" : "s"} programado${c.progN === 1 ? "" : "s"}</span></div>
          <div class="m2-kpi"><b>${curto(c.pago)}</b><span>${c.pagoN} pago${c.pagoN === 1 ? "" : "s"}</span></div>
        </div>
        ${c.semTitN ? `<small class="ob-nota">${c.semTitN} custa${c.semTitN === 1 ? "" : "s"} (${curto(c.semTit)}) ainda sem título de reembolso.</small>` : ""}`}
      </div>`;
  }

  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    const D = est.dados;
    if (!D) {
      raiz.innerHTML = est.erro
        ? `<div class="aviso"><b>Não foi possível carregar</b>${esc(est.erro)}<br><br><button type="button" class="btn" id="jr-atu">Tentar de novo</button></div>`
        : `<div class="carregando"><div class="giro"></div>Buscando os dados do jurídico…</div>`;
      const b = raiz.querySelector("#jr-atu");
      if (b) b.onclick = carregar;
      return;
    }
    raiz.innerHTML = `<div class="vd-barra"><span>Sienge de ${dataBr(D.snapData)}</span><button type="button" id="jr-atu">${est.carregando ? "Buscando…" : "Atualizar"}</button></div>
      ${est.erro ? `<p class="cp-erro">${esc(est.erro)}</p>` : ""}
      ${htmlSubjudice(D)}
      ${htmlProcessos(D)}
      ${htmlCustas(D)}
      <details class="rk-regra"><summary>De onde vêm os números</summary>
        Sub judice: clientes em cobrança judicial no Sienge, no retrato diário do Dashboard de inadimplência. Fase: a última nota judicial do cliente (Mapa jurídico); o prazo é o da nota ou a entrada na fase + os dias da fase. Processos: Jurídico › Processo contra. Custas: Jurídico › Custas judiciais (programado = título de reembolso criado e ainda não pago).
      </details>`;
    raiz.querySelector("#jr-atu").onclick = carregar;
    raiz.querySelectorAll("[data-fase]").forEach((b) => {
      b.onclick = () => {
        const f = b.getAttribute("data-fase");
        if (f === "") { est.verClientes = !(est.verClientes && est.fase === ""); est.fase = ""; }
        else { est.fase = est.fase === f ? "" : f; est.verClientes = false; }
        est.mostrar = 30; pintar();
      };
    });
    const fe = raiz.querySelector("#jr-fechar"); if (fe) fe.onclick = () => { est.fase = ""; est.verClientes = false; pintar(); };
    const mais = raiz.querySelector("#jr-mais"); if (mais) mais.onclick = () => { est.mostrar += 30; pintar(); };
  }

  function abrir(raiz) {
    est.raiz = raiz;
    pintar();
    if (!est.dados || Date.now() - new Date(est.dados.em).getTime() > 5 * 60000) carregar();
  }

  window.IntegraCelularJuridico = { abrir, _est: est, _catalogo: catalogo };
})();
