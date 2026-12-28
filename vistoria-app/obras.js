/*
 * Integra no celular › Obras (10/12/2026).
 * Lê o que já fica no banco, sem depender de alguém abrir o computador:
 * - engenharia_rao: último RAO de cada obra (o mesmo da tela Engenharia › Custo da obra; contas de engenharia-rao.js
 *   serieObra/calcular). Econômico = custo (orçado, realizado, a realizar); financeiro = pago.
 * - engenharia_acompanhamento: datas de infraestrutura, lazer, entrega ao cliente, LO e prazo do contrato.
 * - Etapas: só a 13900 tem os dados do Sienge lidos (js/engenharia/engenharia-custo-obra-dados.js, carregado só ao
 *   abrir essa obra); mesma regra de CustoObraApp.etapas(): comprometido acumulado ÷ orçado do grupo do IDD.
 */
(function () {
  "use strict";

  const est = { raiz: null, carregando: false, erro: "", obras: null, acomp: {}, obra: "", grafico: null, etapas: {},
    // 10/12/2026: caução da obra (base diária da Gestão de caução) e seleção para liberar.
    cau: null, cauSel: {}, cauBusy: false, cauMsg: "", cauF: "", cauAb: "", cauOrig: {},
    // 10/12/2026: obra pedida pela home (abre direto o painel) e edição das datas do Acompanhamento de obra.
    pedido: "", editDatas: false, salvandoDatas: false, erroDatas: "" };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const rs = (n) => num(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const mi = (n) => {
    const v = num(n);
    if (Math.abs(v) >= 1e6) return "R$ " + (v / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " mi";
    if (Math.abs(v) >= 1e3) return "R$ " + Math.round(v / 1e3).toLocaleString("pt-BR") + " mil";
    return rs(v);
  };
  const pct = (v, c) => num(v).toLocaleString("pt-BR", { minimumFractionDigits: c == null ? 1 : c, maximumFractionDigits: c == null ? 1 : c }) + "%";
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const ym = (k) => MESES[+String(k).slice(5, 7) - 1] + "/" + String(k).slice(2, 4);
  const dataBr = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "")); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; };

  const pronto = () => (window.sb ? Promise.resolve() : new Promise((ok) => window.addEventListener("supabase-pronto", ok, { once: true })));

  async function carregar() {
    est.carregando = true; est.erro = ""; pintar();
    try {
      await pronto();
      const [r, a] = await Promise.all([
        window.sb.from("engenharia_rao").select("obra_cc, obra_nome, ref_mes, dados").order("obra_cc").order("ref_mes", { ascending: false }),
        window.sb.from("engenharia_acompanhamento").select("id, nome, infra, lazer, cliente, tvo_cliente, lo, tvo_contrato")
      ]);
      if (r.error) throw r.error;
      const ult = {};
      (r.data || []).forEach((l) => { if (!ult[l.obra_cc]) ult[l.obra_cc] = l; }); // já vem do mais novo para o mais antigo
      est.obras = Object.values(ult).map(resumo);
      est.acomp = {};
      ((a && a.data) || []).forEach((l) => { est.acomp[String(l.id)] = l; });
      lerLotes();
    } catch (e) {
      est.erro = (e && e.message) || String(e);
    }
    est.carregando = false;
    pintar();
  }

  /* 13/12/2026: nº de lotes de cada obra (estoque_comercial pelo empreendimento = centro de custo da obra, sem a
     unidade de área bruta ≥ 20.000 m², mesma regra do Estoque) para o custo por lote. Vem depois, sem travar a tela. */
  async function lerLotes() {
    try {
      const ids = (est.obras || []).map((o) => o.cc);
      if (!ids.length) return;
      const cont = {};
      for (let de = 0; de < 50000; de += 1000) {
        const r = await window.sb.from("estoque_comercial").select("enterprise_id, area").order("id").range(de, de + 999);
        if (r.error) throw r.error;
        (r.data || []).forEach((l) => { if (num(l.area) < 20000) { const k = String(l.enterprise_id); cont[k] = (cont[k] || 0) + 1; } });
        if (!r.data || r.data.length < 1000) break;
      }
      // O RAO às vezes usa o centro da obra (15312) e o estoque o do empreendimento (15300): sem lote no centro exato,
      // vale o único empreendimento com os mesmos 3 primeiros dígitos.
      est.obras.forEach((o) => {
        if (cont[o.cc]) { o.lotes = cont[o.cc]; o.lotesEmp = ""; return; }
        const irmaos = Object.keys(cont).filter((k) => k.slice(0, 3) === o.cc.slice(0, 3));
        o.lotes = irmaos.length === 1 ? cont[irmaos[0]] : 0;
        o.lotesEmp = irmaos.length === 1 ? irmaos[0] : "";
      });
      est.lotesOk = true;
      pintar();
    } catch (e) { console.warn("[obras] lotes: " + ((e && e.message) || e)); }
  }

  // Mesma conta de RaoObraApp.serieObra/calcular: até o mês do RAO vale o realizado; depois, o projetado.
  function serie(reg, visao) {
    const d = reg.dados || {}, b = d[visao] || {}, meses = d.meses || [];
    const ant = b.anterior || {};
    let realizado = num(ant.realizado), previstoAteRef = num(ant.sienge), aRealizar = 0, somaPrev = num(ant.sienge);
    const pontos = meses.map((k, i) => {
      const real = k <= reg.ref_mes;
      let v = real ? (b.realizado || [])[i] : (b.projetado || [])[i];
      if (real && v == null && b.projetado) v = b.projetado[i];
      const prev = num((b.sienge || [])[i]);
      somaPrev += prev;
      if (real) { realizado += num(v); previstoAteRef += prev; } else aRealizar += num(v);
      return { k, prev, valor: num(v), real };
    });
    const total = num((b.total || {}).sienge) || somaPrev;
    return { pontos, realizado, aRealizar, previstoAteRef, total, anterior: { prev: num(ant.sienge), valor: num(ant.realizado) } };
  }

  function resumo(reg) {
    const eco = serie(reg, "economico"), fin = serie(reg, "financeiro");
    const d = reg.dados || {}, f = d.fisico || {};
    const i = (d.meses || []).indexOf(reg.ref_mes);
    const nome = String(reg.obra_nome || reg.obra_cc).replace(/^\d+\s*-\s*/, "");
    return {
      cc: String(reg.obra_cc), nome, ref: reg.ref_mes, reg, eco, fin,
      orcado: eco.total, realizado: eco.realizado, aRealizar: eco.aRealizar, tendencia: eco.realizado + eco.aRealizar,
      pago: fin.realizado,
      fisReal: i >= 0 && f.real ? num(f.real[i]) : null, fisPlan: i >= 0 && f.sienge ? num(f.sienge[i]) : null
    };
  }

  // engenharia_acompanhamento usa o centro de custo do empreendimento (15300), o RAO às vezes o da obra (15312).
  function acompDe(o) {
    const A = est.acomp;
    if (A[o.cc]) return A[o.cc];
    const doNome = (/^(\d+)/.exec(String(o.reg.obra_nome || "")) || [])[1];
    if (doNome && A[doNome]) return A[doNome];
    const k = Object.keys(A).find((id) => id.slice(0, 3) === o.cc.slice(0, 3));
    return k ? A[k] : null;
  }

  /* ---- Etapas (só 13900) ---- */
  const ETAPAS = [
    ["TERRAPLENAGEM", "Terraplenagem"], ["DEMARCA", "Demarcação dos lotes"], ["GALERIA PLUVIAL", "Drenagem (galeria pluvial)"],
    ["REDE DE ESGOTO", "Rede de esgoto"], ["REDE DE ÁGUA", "Rede de água"], ["GUIAS E SARJETAS", "Guias e sarjetas"],
    ["SISTEMA VIÁRIO", "Pavimentação e sistema viário"], ["REDE ELÉTRICA", "Rede elétrica e iluminação"],
    ["AMBIENTAL", "Ambiental e paisagismo"], ["INFRAESTRUTURA COMPLEMENTAR", "Lazer e complementares"]
  ];
  function calcularEtapas(D) {
    const meses = D.meses || [];
    let i = meses.indexOf(D.mesPadrao);
    if (i < 0) i = meses.length - 1;
    const itens = [];
    (D.unidades || []).forEach((u) => (u.itens || []).forEach((it) => { if (it.grupo) itens.push(it); }));
    const lista = ETAPAS.map((e) => {
      const it = itens.find((x) => String(x.desc || "").toUpperCase().indexOf(e[0]) === 0);
      if (!it || !(num(it.total) > 0)) return null;
      let c = 0, pl = 0;
      // Contratado: tudo o que já foi contratado (inclui parcelas futuras dos contratos assinados).
      (it.c || []).forEach((v) => { c += num(v); });
      for (let j = 0; j <= Math.min(i, (it.p || []).length - 1); j++) pl += num(it.p[j]);
      // Economia do planejado: o que estava planejado até o mês do IDD menos o que foi contratado até lá.
      return { nome: e[1], orcado: num(it.total), comprometido: c, planejado: pl, economia: pl - c, pct: c / num(it.total) * 100 };
    }).filter(Boolean);
    const per = /(\d{2})\/(\d{2})\/(\d{4}).*?(\d{2})\/(\d{2})\/(\d{4})/.exec(String(D.periodoObra || ""));
    const tot = ((D.idt && D.idt.linhas) || []).find((l) => l.unidade === "Obra") || {};
    return { lista, mes: meses[i] || "", periodo: per ? { ini: `${per[3]}-${per[2]}-${per[1]}`, fim: `${per[6]}-${per[5]}-${per[4]}` } : null, medido: tot.medidoPct };
  }
  function carregarEtapas(cc) {
    if (cc !== "13900" || est.etapas[cc]) return;
    est.etapas[cc] = { carregando: true };
    const pronta = () => {
      const D = window.CustoObraDados;
      est.etapas[cc] = D && String(D.obra) === cc ? calcularEtapas(D) : { lista: [] };
      if (est.obra === cc) pintar();
    };
    if (window.CustoObraDados) { pronta(); return; }
    const s = document.createElement("script");
    s.src = "/js/engenharia/engenharia-custo-obra-dados.js";
    s.onload = pronta;
    s.onerror = () => { est.etapas[cc] = { lista: [], erro: true }; if (est.obra === cc) pintar(); };
    document.head.appendChild(s);
  }

  /* ---- telas ---- */
  // Economia aparece negativa (verde) e estouro positivo (vermelho): é a diferença de custo.
  const sinal = (v) => (Math.abs(v) < 0.5 ? mi(0) : (v < 0 ? "−" : "+") + mi(Math.abs(v)));

  function barra(p, cls) {
    return `<div class="ob-barra ${cls || ""}"><i style="width:${Math.max(0, Math.min(100, num(p)))}%"></i></div>`;
  }

  // 13/12/2026: custo por lote (custo total da obra ÷ lotes do empreendimento no estoque).
  const porLote = (o) => (o.lotes > 0 ? o.orcado / o.lotes : null);
  const lotesTxt = (o) => (!est.lotesOk ? "…" : o.lotes > 0 ? o.lotes.toLocaleString("pt-BR") + " lotes" + (o.lotesEmp ? " (empreend. " + o.lotesEmp + ")" : "") : "sem lotes no estoque");

  /* 15/12/2026: lista mais visual. Topo: obras, "pago de custo" com barra, lotes e custo médio por lote.
     Cada obra: anel do físico (cor pela fase), nome, "centro · lotes" e a barra do pago sobre o custo.
     Custo por lote, % realizado e a data do RAO ficam na ficha da obra. */
  function htmlResumoObras(l) {
    const UI = window.IntegraUI;
    if (!UI || !l.length) return "";
    const custo = l.reduce((t, o) => t + num(o.orcado), 0), pago = l.reduce((t, o) => t + num(o.pago), 0);
    const comLote = l.filter((o) => o.lotes > 0);
    const lotes = comLote.reduce((t, o) => t + o.lotes, 0), custoComLote = comLote.reduce((t, o) => t + num(o.orcado), 0);
    const pp = custo ? pago / custo * 100 : 0;
    return UI.hero({ rotulo: "Obras em andamento", valor: String(l.length),
      sub: `<span class="ob-h-pago"><b>${mi(pago)}</b> pagos de ${mi(custo)}</span><span class="ob-h-barra"><i style="width:${Math.max(0, Math.min(100, pp))}%"></i></span><span class="ob-h-pct">${pct(pp, 0)} do custo total</span>`,
      kpis: [
        { v: est.lotesOk ? lotes.toLocaleString("pt-BR") : "…", r: "lotes" },
        { v: est.lotesOk && lotes ? mi(custoComLote / lotes) : "…", r: "custo médio por lote" }
      ],
      nota: est.lotesOk && comLote.length < l.length ? "Custo médio por lote só das obras com lotes no estoque (" + comLote.length + " de " + l.length + ")." : "" });
  }
  const faseObra = (f) => (f == null ? "sem" : f <= 0 ? "zero" : f >= 90 ? "fim" : f >= 50 ? "meio" : "inicio");
  // Nome sem o código do centro de custo na frente.
  const nomeObra = (o) => String(o.nome || "").replace(new RegExp("^\\s*" + String(o.cc).replace(/[^0-9a-z]/gi, "") + "\\s*[-·]\\s*", "i"), "");
  function anel(f) {
    const fase = faseObra(f), v = Math.max(0, Math.min(100, num(f)));
    const txt = fase === "sem" ? "—" : fase === "zero" ? "A iniciar" : Math.round(v) + "%";
    return `<div class="ob-anel ${fase}" style="--p:${v}"><span>${txt}</span></div>`;
  }

  function htmlLista() {
    const l = est.obras.slice().sort((a, b) => a.cc.localeCompare(b.cc));
    if (!l.length) return `<div class="aviso"><b>Nenhuma obra com RAO</b>Os RAOs são enviados em Engenharia › Custo da obra no computador.</div>`;
    const refs = [...new Set(l.map((o) => o.ref).filter(Boolean))].sort();
    const raoTxt = !refs.length ? "" : refs.length === 1 ? "Custos do RAO de " + ym(refs[0]) : "RAOs de " + ym(refs[0]) + " a " + ym(refs[refs.length - 1]);
    return htmlResumoObras(l) + (raoTxt ? `<p class="ob-dica">${raoTxt} · toque numa obra para ver os detalhes</p>` : "") + `<div class="ob-lista">` + l.map((o) => {
      const pp = o.orcado ? Math.max(0, Math.min(100, o.pago / o.orcado * 100)) : 0;
      const lotes = est.lotesOk && o.lotes > 0 ? " · " + o.lotes.toLocaleString("pt-BR") + " lotes" : "";
      return `<button type="button" class="ob-cartao" data-obra="${esc(o.cc)}">
        ${anel(o.fisReal)}
        <div class="ob-cartao-tx">
          <b>${esc(nomeObra(o) || o.nome)}</b><small>${esc(o.cc)}${lotes}</small>
          <div class="ob-cartao-din"><span>Pago <b>${mi(o.pago)}</b></span><span>de ${mi(o.orcado)}</span></div>
          <div class="ob-cartao-barra"><i style="width:${pp}%"></i></div>
        </div>
        <span class="ob-cartao-seta" aria-hidden="true">›</span>
      </button>`;
    }).join("") + `</div>`;
  }

  function htmlLoteObra(o) {
    const pl = porLote(o);
    if (pl == null) return "";
    // 13/12/2026: orçado por unidade (orçamento ÷ lotes) e estimado por unidade (tendência = realizado + a realizar ÷ lotes).
    const estim = num(o.tendencia) > 0 ? o.tendencia / o.lotes : null;
    const dif = estim != null ? estim - pl : 0;
    return `<div class="card ob-lote"><div><small>Custo orçado por unidade</small><b>${mi(pl)}</b></div>
      <div><small>Custo estimado por unidade</small><b class="${estim == null ? "" : dif > 0.5 ? "ruim" : "bom"}">${estim != null ? mi(estim) : "—"}</b>${estim != null && Math.abs(dif) >= 1 ? `<small class="${dif > 0 ? "ruim" : "bom"}">${dif > 0 ? "+" : "−"}${mi(Math.abs(dif))} por unidade</small>` : ""}</div>
      <div><small>Unidades</small><b>${o.lotes.toLocaleString("pt-BR")}</b></div></div>`;
  }

  function prazoCorrido(o) {
    const a = acompDe(o);
    const ET = est.etapas[o.cc];
    const fim = (a && (a.cliente || a.tvo_cliente)) || (ET && ET.periodo && ET.periodo.fim) || "";
    const ini = (ET && ET.periodo && ET.periodo.ini) || ((o.reg.dados.meses || [])[0] ? o.reg.dados.meses[0] + "-01" : "");
    if (!(ini && fim && fim > ini)) return null;
    const hoje = new Date().toISOString().slice(0, 10);
    return { ini, fim, pct: Math.max(0, (Date.parse(hoje) - Date.parse(ini)) / (Date.parse(fim) - Date.parse(ini)) * 100) };
  }

  // Mesmas datas e rótulos do Acompanhamento de obra do Integra (engenharia-acompanhamento.js).
  const DATAS_OBRA = [["infra", "infra", "Infraestrutura"], ["lazer", "lazer", "Lazer"], ["cliente", "cliente", "Entrega ao cliente"],
    ["tvo_cliente", "tvoCliente", "TVO cliente"], ["lo", "lo", "Licença de operação (LO)"], ["tvo_contrato", "tvoContrato", "Prazo do contrato (TVO)"]];
  const podeEditarDatas = () => !!(window.IntegraCelular && window.IntegraCelular.podeAcao && window.IntegraCelular.podeAcao("sub_eng_geral_acompanhamento_editar"));

  function htmlPrazo(o) {
    const a = acompDe(o);
    const datas = a ? DATAS_OBRA.map((d) => [d[2], a[d[0]]]).filter((x) => x[1]) : [];
    const hoje = new Date().toISOString().slice(0, 10);
    const prox = datas.filter((x) => x[1] >= hoje).sort((x, y) => x[1].localeCompare(y[1]))[0];
    const editar = podeEditarDatas();
    if (est.editDatas && editar) {
      const base = a || {};
      return `<div class="card ob-datas-ed"><div class="vd-tit">Editar datas da obra</div>
        ${DATAS_OBRA.map((d) => `<label class="ob-dt-campo"><span>${esc(d[2])}</span><input type="date" data-dt="${d[0]}" value="${esc(String(base[d[0]] || "").slice(0, 10))}"></label>`).join("")}
        ${est.erroDatas ? `<p class="mk-aviso">${esc(est.erroDatas)}</p>` : ""}
        <div class="ob-cau-acoes"><button type="button" class="btn" id="ob-dt-salvar" ${est.salvandoDatas ? "disabled" : ""}>${est.salvandoDatas ? "Salvando…" : "Salvar"}</button><button type="button" class="btn sec" id="ob-dt-cancelar" ${est.salvandoDatas ? "disabled" : ""}>Cancelar</button></div>
        <small class="ob-nota">Grava no Acompanhamento de obra do Integra (a data anterior fica no histórico).</small></div>`;
    }
    const botao = editar ? `<button type="button" class="ob-dt-editar" id="ob-dt-editar">Editar datas</button>` : "";
    if (!datas.length) return `<div class="card"><div class="vd-tit">Datas da obra ${botao}</div><p class="ob-vazio">Datas ainda não cadastradas em Engenharia › Acompanhamento de obra.</p></div>`;
    return `<div class="card"><div class="vd-tit">Datas da obra ${botao}</div>
      <div class="ob-datas">${datas.map((x) => `<div class="${prox && x === prox ? "prox" : x[1] < hoje ? "passou" : ""}"><span>${esc(x[0])}${prox && x === prox ? " <i>próxima</i>" : ""}</span><b>${dataBr(x[1])}</b></div>`).join("")}</div></div>`;
  }

  /** Grava as datas na mesma linha do Integra (engenharia_acompanhamento): a versão anterior vai para o histórico,
      como o aplicarVersao do Acompanhamento de obra. */
  async function salvarDatas(o) {
    const raiz = est.raiz;
    const novas = {};
    raiz.querySelectorAll("[data-dt]").forEach((i) => { novas[i.getAttribute("data-dt")] = i.value || null; });
    const a = acompDe(o);
    const id = String((a && a.id) || o.cc);
    est.salvandoDatas = true; est.erroDatas = ""; pintar();
    try {
      const r = await window.sb.from("engenharia_acompanhamento").select("*").eq("id", id).maybeSingle();
      if (r.error) throw r.error;
      const ant = r.data;
      const linha = Object.assign({}, novas);
      if (ant) {
        const igual = DATAS_OBRA.every((d) => String(ant[d[0]] || "").slice(0, 10) === String(novas[d[0]] || ""));
        if (!igual) {
          const foto = { em: Date.parse(ant.inserido_em) || 0 };
          DATAS_OBRA.forEach((d) => { foto[d[1]] = String(ant[d[0]] || "").slice(0, 10); });
          linha.historico = (Array.isArray(ant.historico) ? ant.historico : []).concat(foto);
          linha.inserido_em = new Date().toISOString();
        }
        const u = await window.sb.from("engenharia_acompanhamento").update(linha).eq("id", id).select("id, nome, infra, lazer, cliente, tvo_cliente, lo, tvo_contrato").maybeSingle();
        if (u.error) throw u.error;
        if (u.data) est.acomp[id] = u.data;
      } else {
        const ins = await window.sb.from("engenharia_acompanhamento").insert(Object.assign({ id, nome: o.reg.obra_nome || o.nome, inserido_em: new Date().toISOString(), historico: [] }, linha)).select("id, nome, infra, lazer, cliente, tvo_cliente, lo, tvo_contrato").maybeSingle();
        if (ins.error) throw ins.error;
        if (ins.data) est.acomp[id] = ins.data;
      }
      est.editDatas = false;
      if (window.IntegraCelular && window.IntegraCelular.resumoVelho) window.IntegraCelular.resumoVelho();
    } catch (e) {
      est.erroDatas = "Não foi possível salvar: " + ((e && e.message) || e);
    }
    est.salvandoDatas = false;
    pintar();
  }

  function htmlEtapas(o) {
    const ET = est.etapas[o.cc];
    const tit = `<div class="vd-tit">Etapas: contratado × planejado</div>`;
    if (o.cc !== "13900") return `<div class="card">${tit}<p class="ob-vazio">Detalhe por etapa ainda não cadastrado para esta obra.</p></div>`;
    if (!ET || ET.carregando) return `<div class="card">${tit}<p class="ob-vazio">Carregando etapas…</p></div>`;
    if (!ET.lista || !ET.lista.length) return `<div class="card">${tit}<p class="ob-vazio">Não foi possível ler as etapas desta obra.</p></div>`;
    const feitas = ET.lista.filter((e) => e.pct >= 99.95).length;
    const l = ET.lista.slice().sort((a, b) => b.economia - a.economia);
    const linha = (e) => {
      const bom = e.economia >= 0;
      return `<div class="ob-eco2">
        <div><b>${e.pct >= 99.95 ? "✔ " : ""}${esc(e.nome)}</b>${e.pct < 90 ? ` <i>em contratação</i>` : ""}
          <small>Contratado ${mi(e.comprometido)} de ${mi(e.planejado)} planejado · ${pct(Math.min(e.pct, 999), 0)} do orçado</small></div>
        <span class="${bom ? "bom" : "ruim"}">${sinal(-e.economia)}</span>
      </div>`;
    };
    return `<div class="card">${tit}
      <p class="ob-eco-ref">${feitas} de ${ET.lista.length} etapas 100% contratadas. A economia prevista da obra é a do topo (RAO); aqui está a diferença de cada etapa entre o contratado e o planejado até ${esc(String(ET.mes).toLowerCase())}.</p>
      ${l.map(linha).join("")}
      <small class="ob-nota">Negativo (verde) = contratou abaixo do planejado. Positivo (vermelho) = gastou mais que o planejado. Planejado até ${esc(String(ET.mes).toLowerCase())}; contratado = total dos contratos já fechados (IDD do Sienge)${ET.medido != null ? ` · medido da obra: ${pct(ET.medido, 1)}` : ""}. "Em contratação": menos de 90% do orçado contratado, a economia ainda pode mudar.</small></div>`;
  }

  /* 10/12/2026: barra do prazo em blocos que vão ficando verdes (mais escuro perto da entrega), com escala de datas
     embaixo e um traço marcando hoje. */
  function corEscala(t) { // 0 = verde claro, 1 = verde escuro
    const a = [187, 247, 208], b = [21, 128, 61];
    return "rgb(" + a.map((x, i) => Math.round(x + (b[i] - x) * t)).join(",") + ")";
  }
  // 10/12/2026: mais limpo: quantos dias faltam, uma barra só (até hoje) e as duas datas nas pontas.
  function htmlPrazoBarra(o) {
    const pc = prazoCorrido(o);
    if (!pc) return `<div class="card ob-p3"><div class="vd-tit">Prazo da obra</div><p class="ob-vazio">Sem data de entrega cadastrada. Cadastre na aba Datas.</p></div>`;
    const v = pc.pct, pos = Math.max(0, Math.min(100, v));
    const dias = Math.round((Date.parse(pc.fim) - Date.now()) / 864e5);
    const cls = v > 100 ? "ruim" : v > 90 ? "alerta" : "";
    return `<div class="card ob-p3 ${cls}">
      <div class="ob-p3-top"><div><b>${Math.abs(dias).toLocaleString("pt-BR")}</b><span>${dias >= 0 ? "dias para a entrega" : "dias de atraso na entrega"}</span></div><em>${pct(v, 0)} do prazo</em></div>
      <div class="ob-p3-barra"><i style="width:${pos.toFixed(1)}%"></i></div>
      <div class="ob-p3-pe"><span>${dataBr(pc.ini)}</span><span>Entrega ${dataBr(pc.fim)}</span></div>
    </div>`;
  }

  /** Esboço de um loteamento: os lotes ficam prontos (verdes) na proporção do avanço físico do RAO. */
  function htmlLoteamento(o) {
    if (o.fisReal == null) return "";
    const COLS = 3, LINHAS = 2, POR_LADO = 6;
    const qW = 84, qH = 64, rua = 14, x0 = 12, y0 = 12;
    const total = COLS * LINHAS * POR_LADO * 2;
    const prontos = Math.round(Math.max(0, Math.min(100, o.fisReal)) / 100 * total);
    const plan = o.fisPlan != null ? Math.round(Math.max(0, Math.min(100, o.fisPlan)) / 100 * total) : 0;
    let n = 0, lotes = "", quadras = "";
    for (let r = 0; r < LINHAS; r++) for (let c = 0; c < COLS; c++) {
      const qx = x0 + c * (qW + rua), qy = y0 + r * (qH + rua);
      quadras += `<rect x="${qx - 2}" y="${qy - 2}" width="${qW + 4}" height="${qH + 4}" rx="3" fill="#cbd5e1"/>`;
      const lw = qW / POR_LADO, lh = qH / 2;
      for (let fila = 0; fila < 2; fila++) for (let k = 0; k < POR_LADO; k++) {
        const cls = n < prontos ? "ok" : n < plan ? "atr" : "falta";
        lotes += `<rect class="lt ${cls}" x="${(qx + k * lw + 0.8).toFixed(1)}" y="${(qy + fila * lh + 0.8).toFixed(1)}" width="${(lw - 1.6).toFixed(1)}" height="${(lh - 1.6).toFixed(1)}" rx="1.2"/>`;
        n++;
      }
    }
    const W = x0 * 2 + COLS * qW + (COLS - 1) * rua, H = y0 * 2 + LINHAS * qH + (LINHAS - 1) * rua;
    const atras = plan > prontos;
    return `<div class="card"><div class="vd-tit">Quanto da obra está pronto</div>
      <div class="ob-lote-num"><b>${pct(o.fisReal, 1)}</b><span>pronto${o.fisPlan != null ? ` · planejado ${pct(o.fisPlan, 1)}` : ""}</span></div>
      <svg class="ob-lote" viewBox="0 0 ${W} ${H}" role="img" aria-label="Esboço do loteamento: ${pct(o.fisReal, 1)} pronto">
        <rect x="0" y="0" width="${W}" height="${H}" rx="8" fill="#e5e7eb"/>
        ${quadras}${lotes}
      </svg>
      <div class="es-leg ob-lote-leg"><span><i class="ok"></i>Pronto</span>${atras ? `<span><i class="atr"></i>Deveria estar pronto</span>` : ""}<span><i class="falta"></i>A fazer</span></div>
      <small class="ob-nota">Desenho ilustrativo: os lotes ficam verdes na proporção do avanço físico do RAO.</small></div>`;
  }

  /* ---- Caução da obra: mesma base e mesmas regras da Gestão de caução do Integra (engenharia-caucao.js).
     Liberar: vencimento até "antes" dias de hoje é prorrogado em "dias" no Sienge e liberado; o resto é liberado
     mantendo o vencimento. A liberação vai para a mesma chave (crm_engenharia_caucao_liberados_v1), o ajuste de
     vencimento para caucao_base_ajustes e o registro para a auditoria. ---- */
  const CAU_LIB = "crm_engenharia_caucao_liberados_v1", CAU_PRORROGA = "crm_engenharia_caucao_prorrogacao_v1";
  const hojeIso = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const somaDias = (iso, n) => { const d = new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)); d.setDate(d.getDate() + Number(n || 0)); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const chaveCau = (r) => String(r.titulo || "") + "|" + String(r.parcela || "");
  const parseJ = (raw) => { if (!raw) return {}; if (typeof raw === "object") return raw; try { return JSON.parse(raw) || {}; } catch (e) { return {}; } };
  function juntarLiberados(partes) { // = window.mergedCaucaoLiberados do Integra: vale o registro mais novo (at)
    const out = {};
    partes.forEach((raw) => { const o = parseJ(raw); Object.keys(o).forEach((k) => { const n = o[k], p = out[k]; if (!p || String((n && n.at) || "") >= String((p && p.at) || "")) out[k] = n; }); });
    return out;
  }
  function prorrogacaoDe(raw) { // = parseCaucaoProrrogacao
    const o = parseJ(raw); const lim = (n, a, b, f) => { const v = Number(n); return Number.isFinite(v) ? Math.min(b, Math.max(a, Math.round(v))) : f; };
    return { antes: lim(o.antes != null ? o.antes : 10, 0, 365, 10), dias: lim(o.dias != null ? o.dias : 30, 1, 365, 30) };
  }
  const podeCaucao = () => !!(window.IntegraCelular && (window.IntegraCelular.pode("sub_eng_geral_caucao") || window.IntegraCelular.pode("sub_eng_geral_engenharia")));
  const cauDaObra = (r, cc) => String(r.ccId || r.idObra || "") === cc;
  const estaLiberada = (r) => { const h = est.cau && est.cau.lib[chaveCau(r)]; return !!(h && !h.removed); };

  async function carregarCaucao() {
    if (est.cau && est.cau.lendo) return;
    est.cau = Object.assign({}, est.cau || {}, { lendo: true, erro: "" });
    pintar();
    try {
      await pronto();
      const DE = window.DadosEngenharia, DN = window.DadosNucleo;
      if (!DE || !DN) throw new Error("Banco do Integra não carregou.");
      const meta = await DE.lerMetaCaucao();
      if (!meta || !meta.date) throw new Error("A base da caução ainda não foi gerada (rotina das 06:30).");
      const base = await DE.lerBaseCaucao(meta.date);
      const rows = (base && Array.isArray(base.rows) ? base.rows : []).filter((r) => r && !r.pago);
      const aj = (await DE.lerAjustesCaucao().catch(() => ({}))) || {};
      const desde = String(meta.geradoEm || "");
      rows.forEach((r) => { const a = aj[chaveCau(r)]; if (a && a.vencimento && String(a.at || "") > desde) r.vencimento = a.vencimento; });
      const [lib, pr] = await Promise.all([DN.lerConfiguracao(CAU_LIB).catch(() => ""), DN.lerConfiguracao(CAU_PRORROGA).catch(() => "")]);
      est.cau = { lendo: false, erro: "", rows, lib: juntarLiberados([lib]), prorroga: prorrogacaoDe(pr), data: meta.date };
    } catch (e) {
      est.cau = { lendo: false, erro: (e && e.message) || String(e), rows: [], lib: {} };
    }
    pintar();
  }

  function htmlCaucao(o, naAba) {
    if (!podeCaucao()) return "";
    const C = est.cau;
    if (naAba) {
      if (!C || C.lendo) return `<div class="carregando"><div class="giro"></div>Buscando as cauções…</div>`;
      if (C.erro) return `<div class="aviso"><b>Não foi possível carregar as cauções</b>${esc(C.erro)}</div>`;
      if (!C.rows.some((r) => cauDaObra(r, o.cc))) return `<div class="card"><p class="ob-vazio">Nenhuma caução em aberto nesta obra.</p></div>`;
    }
    // 10/12/2026: discreta. Fechada é só uma linha com o total pendente; tocar abre a lista e as liberações.
    const linhaFechada = (txt) => `<button type="button" class="ob-cau-mini" id="ob-cau-abrir"><span>Caução</span><small>${txt}</small><i>${est.cauAberto ? "▴" : "▾"}</i></button>`;
    if (!C || C.lendo) return linhaFechada("carregando…");
    if (C.erro) return linhaFechada(esc(C.erro));
    const l = C.rows.filter((r) => cauDaObra(r, o.cc)).sort((a, b) => String(a.vencimento).localeCompare(String(b.vencimento)));
    if (!l.length) return linhaFechada("nenhuma em aberto");
    const pend = l.filter((r) => !estaLiberada(r)), libs = l.filter(estaLiberada);
    const soma = (x) => x.reduce((t, r) => t + num(r.valorAjustado != null ? r.valorAjustado : r.valor), 0);
    const resumoTx = `${rs(soma(pend))} pendente${pend.length ? ` · ${pend.length} parcela${pend.length === 1 ? "" : "s"}` : ""}`;
    if (!est.cauAberto && !naAba) return linhaFechada(resumoTx);
    const tit = naAba ? "" : `<button type="button" class="ob-cau-mini aberto" id="ob-cau-abrir"><span>Caução</span><small>${resumoTx}</small><i>▴</i></button>`;
    const hoje = hojeIso(), limite = somaDias(hoje, C.prorroga.antes);
    const sel = l.filter((r) => est.cauSel[chaveCau(r)]);
    // 10/12/2026: KPIs viram filtro (pendente / já liberada) de uma tabela só; tocar na linha mostra a nota de origem.
    const f = est.cauF;
    const vis = l.filter((r) => !f || (f === "lib" ? estaLiberada(r) : !estaLiberada(r)));
    const linha = (r) => {
      const k = chaveCau(r), lib = estaLiberada(r), h = C.lib[k] || {};
      const perto = !lib && r.vencimento && r.vencimento <= limite;
      const emissaoFut = r.emissao && String(r.emissao).slice(0, 10) > hoje;
      const ab = est.cauAb === k;
      return `<div class="ob-cau-lin${lib ? " lib" : ""}${ab ? " aberta" : ""}">
        <input type="checkbox" data-cau="${esc(k)}" ${est.cauSel[k] ? "checked" : ""} ${est.cauBusy ? "disabled" : ""} aria-label="Selecionar">
        <button type="button" class="ob-cau-corpo" data-cau-ab="${esc(k)}">
          <span class="ob-cau-tx"><b>${esc(r.credor || "—")}</b>
            <small>Título ${esc(r.titulo)}/${esc(r.parcela)} · vence <b class="${perto ? "perto" : ""}">${dataBr(r.vencimento)}</b></small>
            ${lib ? `<i class="ob-cau-tag ok">Liberada ${h.at ? dataBr(String(h.at).slice(0, 10)) : ""}${h.user ? " · " + esc(h.user) : ""}</i>` : `<i class="ob-cau-tag pend">Pendente</i>`}${perto ? `<i class="ob-cau-tag alerta">prorroga ${C.prorroga.dias} dias ao liberar</i>` : ""}
            ${emissaoFut ? `<i class="ob-cau-tag alerta">Emissão ${dataBr(r.emissao)} depois de hoje: confira com o financeiro</i>` : ""}
          </span>
          <span class="ob-cau-v">${rs(r.valorAjustado != null ? r.valorAjustado : r.valor)}<i>${ab ? "▴" : "▾"}</i></span>
        </button>
        ${ab ? htmlOrigem(r) : ""}
      </div>`;
    };
    const selPend = sel.filter((r) => !estaLiberada(r)).length, selLib = sel.filter(estaLiberada).length;
    const kpi = (id, tit, lista, cls) => `<button type="button" class="${cls}${f === id ? " on" : ""}" data-cau-f="${id}"><small>${tit}</small><b class="${id === "lib" ? "ok" : ""}">${rs(soma(lista))}</b><span>${lista.length} parcela${lista.length === 1 ? "" : "s"}${f === id ? " · filtrando" : ""}</span></button>`;
    return `<div class="card ob-cau aberta">${tit}
      <div class="ob-cau-res">${kpi("pend", "Pendente de liberar", pend, "")}${kpi("lib", "Já liberada", libs, "lib")}</div>
      ${est.cauMsg ? `<p class="ob-cau-msg">${esc(est.cauMsg)}</p>` : ""}
      <div class="ob-cau-cab"><span>${f === "pend" ? "Pendentes de liberar" : f === "lib" ? "Já liberadas" : "Todas as cauções"} · ${vis.length}</span>${f ? `<button type="button" class="vd-link" data-cau-f="">Ver todas</button>` : `<small>Toque na linha para ver a nota de origem</small>`}</div>
      <div class="ob-cau-lista">${vis.map(linha).join("") || `<p class="ob-vazio">Nenhuma caução aqui.</p>`}</div>
      <div class="ob-cau-acoes">
        <button type="button" class="btn" id="ob-cau-liberar" ${selPend && !est.cauBusy ? "" : "disabled"}>${est.cauBusy ? "Gravando…" : `Liberar para pagamento${selPend ? ` (${selPend})` : ""}`}</button>
        <button type="button" class="btn sec" id="ob-cau-retirar" ${selLib && !est.cauBusy ? "" : "disabled"}>Retirar liberação${selLib ? ` (${selLib})` : ""}</button>
      </div>
      <small class="ob-nota">Mesma regra da Gestão de caução do Integra: vencimento em até ${C.prorroga.antes} dias é prorrogado em ${C.prorroga.dias} dias no Sienge e liberado; os demais são liberados com o vencimento atual. Base de ${dataBr(C.data)}.</small></div>`;
  }

  /* 10/12/2026: nota de origem da caução. A caução (CAU) nasce da medição do contrato: a nota é o título do mesmo
     credor com o mesmo contrato e a mesma medição (documento de nota, não previsão nem outra CAU). Sem medição no
     título, vale a nota do mesmo credor emitida no mesmo dia. Lido do Sienge sob demanda e guardado no aparelho. */
  const CH_ORIG = "integra-celular-caucao-origem-v1";
  const NAO_NOTA = { CAU: 1, PRV: 1, PRVC: 1, PRVR: 1, PCT: 1, PPC: 1, PRCOMC: 1, PRDIST: 1, PFATDIR: 1, PFINBAN: 1, PFPCC: 1, PFPC: 1, CT: 1 };
  const codDoc = (b) => String((b && b.documentIdentificationId) || "").trim().toUpperCase();
  const contratoDe = (b) => String((b && (b.contractNumber != null ? b.contractNumber : "")) || "").trim().replace(/^0+/, "");
  async function buscarOrigem(r) {
    const k = String(r.titulo);
    let cache = {};
    try { cache = JSON.parse(localStorage.getItem(CH_ORIG) || "{}") || {}; } catch (e) { cache = {}; }
    if (cache[k] && cache[k].v === 2) { est.cauOrig[k] = cache[k]; pintar(); return; }
    est.cauOrig[k] = { lendo: true }; pintar();
    try {
      if (typeof window.siengeFetchWithRetry !== "function") throw new Error("Sienge indisponível no app.");
      /* 15/12/2026: /bills dá 403 para o usuário da API; o título da CAU é só tentativa (contrato e medição),
         e a nota vem do bulk outcome (o mesmo do Dashboard de compras), filtrada pelo credor. */
      let cau = null;
      try { cau = await window.siengeFetchWithRetry("/bills/" + encodeURIComponent(k), 1); } catch (e) { cau = null; }
      const credor = r.creditorId != null && r.creditorId !== "" ? r.creditorId : (cau && cau.creditorId);
      const emissao = String(r.emissao || (cau && cau.issueDate) || "").slice(0, 10);
      const contrato = contratoDe(cau), medicao = cau && cau.measurementNumber != null ? String(cau.measurementNumber) : "";
      if (!emissao) throw new Error("título sem data de emissão");
      const ini = somaDias(emissao, -3), fim = somaDias(emissao, 3);
      let d;
      try {
        d = await window.siengeFetchWithRetry("/bulk-data/v1/outcome?startDate=" + encodeURIComponent(ini) + "&endDate=" + encodeURIComponent(fim)
          + "&selectionType=I&correctionIndexerId=0&correctionDate=2023-01-01&withAuthorizations=false", 2);
      } catch (e) { throw new Error("O Sienge não liberou a consulta da nota para o usuário da API"); }
      const L = (d && d.data) || (d && d.results) || (Array.isArray(d) ? d : []);
      const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      const mesmoCredor = (b) => (credor != null && b.creditorId != null) ? String(b.creditorId) === String(credor)
        : (!!r.credor && norm(b.creditorName) === norm(r.credor));
      const vistos = {};
      const cands = L.filter((b) => {
        if (!b) return false;
        const id = String(b.billId != null ? b.billId : b.id);
        if (id === k || vistos[id] || NAO_NOTA[codDoc(b)] || !mesmoCredor(b)) return false;
        vistos[id] = 1; return true;
      });
      const emiDe = (b) => String(b.issueDate || "").slice(0, 10);
      const pontos = (b) => {
        let p = 0;
        if (contrato && contratoDe(b) === contrato) p += 4;
        if (medicao && b.measurementNumber != null && String(b.measurementNumber) === medicao) p += 4;
        if (emiDe(b) === emissao) p += 2;
        return p;
      };
      const dist = (b) => Math.abs(new Date(emiDe(b) + "T12:00:00") - new Date(emissao + "T12:00:00"));
      const melhor = cands.map((b) => ({ b, p: pontos(b) })).sort((a, b) => b.p - a.p || dist(a.b) - dist(b.b))[0];
      const o = melhor ? { v: 2, id: String(melhor.b.billId != null ? melhor.b.billId : melhor.b.id), doc: codDoc(melhor.b), num: String(melhor.b.documentNumber || ""),
        valor: Number(melhor.b.originalAmount != null ? melhor.b.originalAmount : (melhor.b.amount != null ? melhor.b.amount : melhor.b.totalInvoiceAmount)) || 0,
        emissao: emiDe(melhor.b), contrato, medicao, certeza: melhor.p >= 8 ? "medicao" : "data" } : { v: 2, nada: true, contrato, medicao };
      est.cauOrig[k] = o;
      cache[k] = o;
      try { localStorage.setItem(CH_ORIG, JSON.stringify(cache)); } catch (e) {}
    } catch (e) {
      est.cauOrig[k] = { erro: (e && e.message) || String(e) };
    }
    pintar();
  }
  function htmlOrigem(r) {
    const o = est.cauOrig[String(r.titulo)];
    if (!o || o.lendo) return `<div class="ob-cau-orig"><small>Buscando a nota de origem no Sienge…</small></div>`;
    if (o.erro) return `<div class="ob-cau-orig"><small>Não foi possível buscar a nota de origem (${esc(o.erro)}).</small> <button type="button" class="vd-link" data-cau-orig-de-novo="${esc(r.titulo)}">Tentar de novo</button></div>`;
    const ctx = [o.contrato ? "contrato " + o.contrato : "", o.medicao ? "medição " + o.medicao : ""].filter(Boolean).join(" · ");
    if (o.nada) return `<div class="ob-cau-orig"><small>Nota de origem não encontrada no Sienge${ctx ? " (" + esc(ctx) + ")" : ""}.${r.documento ? " Documento da caução: " + esc(r.documento) + "." : ""}</small></div>`;
    return `<div class="ob-cau-orig">
      <div><small>Nota de origem</small><b>${esc(o.doc)} ${esc(o.num || o.id)}</b><span>Título ${esc(o.id)} · emissão ${dataBr(o.emissao)}${o.valor ? " · " + rs(o.valor) : ""}</span>
        ${ctx ? `<span>${esc(ctx)}${o.certeza === "data" ? " · ligada pela data de emissão" : ""}</span>` : o.certeza === "data" ? `<span>ligada pelo credor e pela data de emissão</span>` : ""}</div>
      <button type="button" class="ob-cau-vernota" data-cau-nota="${esc(o.id)}" data-cau-nome="${esc((o.doc + " " + (o.num || o.id) + " " + (r.credor || "")).trim())}">Ver nota</button>
    </div>`;
  }

  function auditar(r, resumo, status, extra) { // = logCaucao (auditoria_logs)
    try {
      const u = (window.IntegraCelular && window.IntegraCelular.usuario()) || {};
      const rec = { id: Date.now() + "-" + Math.random().toString(36).slice(2, 9), timestamp: new Date().toISOString(), user: u.nome || u.name || "Desconhecido",
        userEmail: String(u.email || "").toLowerCase(), action: "CAUCAO_LIBERACAO", module: "Engenharia", status: status || "ok", summary: resumo + " (app celular)",
        customerId: "", customerLabel: r.credor || "", enterpriseId: r.ccId != null ? String(r.ccId) : "", enterpriseName: r.ccNome || "", unitId: "", unitName: "",
        titleId: r.titulo != null ? String(r.titulo) : "", details: Object.assign({ parcela: r.parcela || "", documento: r.documento || "", valor: r.valorAjustado, credor: r.credor || "", empresa: r.companyId != null ? String(r.companyId) : "" }, extra || {}), endpoint: "", method: "" };
      const linha = window.DadosNucleo.tabela("auditoria_logs").paraLinha(rec, rec.id);
      window.sb.from("auditoria_logs").insert(linha).then(() => {}, () => {});
    } catch (e) { /* auditoria não trava a liberação */ }
  }
  async function gravarLiberados() {
    const mem = JSON.stringify(est.cau.lib);
    const gravado = await window.DadosNucleo.trocarConfiguracao(CAU_LIB, (atual) => JSON.stringify(juntarLiberados([mem, atual || "{}"])));
    est.cau.lib = juntarLiberados([gravado]);
  }

  async function liberarCaucao(o) {
    const C = est.cau;
    const rows = C.rows.filter((r) => cauDaObra(r, o.cc) && est.cauSel[chaveCau(r)] && !estaLiberada(r));
    if (!rows.length) return;
    const limite = somaDias(hojeIso(), C.prorroga.antes);
    const prorrogar = rows.filter((r) => r.vencimento && r.vencimento <= limite), manter = rows.filter((r) => !(r.vencimento && r.vencimento <= limite));
    const linhas = [];
    if (prorrogar.length) linhas.push(`${prorrogar.length} caução(ões) com vencimento dentro de ${C.prorroga.antes} dias serão prorrogadas em ${C.prorroga.dias} dias e liberadas.`);
    if (manter.length) linhas.push(`${manter.length} caução(ões) serão liberadas mantendo o vencimento atual.`);
    if (!confirm("Liberar as cauções selecionadas?\n\n" + linhas.join("\n"))) return;
    est.cauBusy = true; est.cauMsg = ""; pintar();
    const agora = new Date().toISOString(), u = (window.IntegraCelular && window.IntegraCelular.usuario()) || {};
    const quem = String(u.nome || u.name || u.email || "Operador").trim();
    const marcar = (r) => { C.lib[chaveCau(r)] = { at: agora, user: quem, titulo: r.titulo, parcela: r.parcela, credor: r.credor, valor: r.valorAjustado, vencimento: r.vencimento }; };
    const erros = [], ajustes = {};
    let nP = 0, nL = 0;
    const porTitulo = new Map();
    prorrogar.forEach((r) => { const id = String(r.titulo); if (!porTitulo.has(id)) porTitulo.set(id, []); porTitulo.get(id).push(r); });
    for (const [id, lista] of porTitulo.entries()) {
      const caminho = "/bills/" + encodeURIComponent(id) + "/installments";
      const novo = (r) => somaDias(r.vencimento, C.prorroga.dias);
      try {
        try { await sienge("PATCH", caminho, lista.map((r) => payload(r, novo(r)))); }
        catch (e) { if (lista.length === 1) throw e; for (const r of lista) await sienge("PATCH", caminho, payload(r, novo(r))); }
        lista.forEach((r) => {
          const ant = r.vencimento; r.vencimento = novo(r); marcar(r); nP++;
          ajustes[chaveCau(r)] = { vencimento: r.vencimento, at: agora };
          auditar(r, `Caução liberada. Vencimento prorrogado de ${dataBr(ant)} para ${dataBr(r.vencimento)}.`, "ok", { vencimentoAnterior: ant, vencimentoNovo: r.vencimento, prorrogada: true });
        });
      } catch (e) {
        const m = (e && e.message) || String(e);
        erros.push("Título " + id + ": " + m);
        lista.forEach((r) => auditar(r, "Falha ao liberar a caução. " + m, "erro", { vencimento: r.vencimento, erro: m }));
      }
    }
    manter.forEach((r) => { marcar(r); nL++; auditar(r, `Caução liberada. Vencimento mantido em ${dataBr(r.vencimento)}.`, "ok", { vencimento: r.vencimento, prorrogada: false }); });
    try { await gravarLiberados(); } catch (e) { erros.push("A liberação não ficou salva: " + ((e && e.message) || e) + ". Tente de novo."); }
    if (Object.keys(ajustes).length) window.DadosEngenharia.registrarAjustesCaucao(ajustes).catch(() => {});
    est.cauSel = {}; est.cauBusy = false;
    est.cauMsg = [nP ? `${nP} prorrogada(s) em ${C.prorroga.dias} dias e liberada(s).` : "", nL ? `${nL} liberada(s) com o vencimento atual.` : "", erros.length ? "Falhas: " + erros.slice(0, 4).join(" · ") : ""].filter(Boolean).join(" ");
    pintar();
  }

  async function retirarCaucao(o) {
    const C = est.cau;
    const rows = C.rows.filter((r) => cauDaObra(r, o.cc) && est.cauSel[chaveCau(r)] && estaLiberada(r));
    if (!rows.length || !confirm(`Retirar a liberação de ${rows.length} caução(ões)? O vencimento no Sienge permanece.`)) return;
    est.cauBusy = true; pintar();
    const agora = new Date().toISOString();
    rows.forEach((r) => { C.lib[chaveCau(r)] = { removed: true, at: agora, titulo: r.titulo, parcela: r.parcela }; auditar(r, "Liberação da caução retirada.", "ok", { removida: true }); });
    let erro = "";
    try { await gravarLiberados(); } catch (e) { erro = "Não ficou salvo: " + ((e && e.message) || e); }
    est.cauSel = {}; est.cauBusy = false; est.cauMsg = erro || `Liberação retirada de ${rows.length} caução(ões).`;
    pintar();
  }

  function htmlCusto(o) {
    const dif = o.tendencia - o.orcado; // negativo = economia
    const pcR = o.orcado ? o.realizado / o.orcado * 100 : 0, pcP = o.orcado ? o.pago / o.orcado * 100 : 0;
    return `<div class="card ob-custo2">
      <small>Custo da obra (orçado)</small><b class="ob-custo2-v">${mi(o.orcado)}</b>
      <div class="ob-custo2-dif ${dif <= 0 ? "bom" : "ruim"}"><span>${dif <= 0 ? "Economia prevista" : "Estouro previsto"}</span><b>${sinal(dif)}</b><small>tendência ${mi(o.tendencia)}</small></div>
      <div class="ob-custo2-bar"><span>Realizado <b>${mi(o.realizado)}</b> · ${pct(pcR, 0)}</span>${barra(pcR)}</div>
      <div class="ob-custo2-bar"><span>Pago <b>${mi(o.pago)}</b> · ${pct(pcP, 0)}</span>${barra(pcP, "pago")}</div>
      <div class="ob-custo2-pe">A realizar <b>${mi(o.aRealizar)}</b></div>
    </div>`;
  }

  // 10/12/2026: abas na obra: Resumo (custo, prazo, etapas), Datas (ver e editar) e Caução (quem tem a permissão).
  function abasDaObra() {
    return [["resumo", "Resumo"], ["datas", "Datas"]].concat(podeCaucao() ? [["caucao", "Caução"]] : []);
  }
  function htmlObra(o) {
    const abas = abasDaObra();
    if (!abas.some((x) => x[0] === est.aba)) est.aba = "resumo";
    const corpo = est.aba === "datas" ? htmlPrazo(o)
      : est.aba === "caucao" ? htmlCaucao(o, true)
      : htmlLoteObra(o) + htmlCusto(o) + htmlPrazoBarra(o) + htmlLoteamento(o) + htmlEtapas(o);
    return `<div class="u-cab"><button type="button" class="u-volta" id="ob-voltar" aria-label="Voltar para todas as obras">‹</button><h2 class="ob-tit">${esc(o.cc)} · ${esc(o.nome)}</h2></div>
      <div class="mk-abas" role="tablist">${abas.map(([k, t]) => `<button type="button" role="tab" class="${est.aba === k ? "on" : ""}" data-ob-aba="${k}" aria-selected="${est.aba === k}">${t}</button>`).join("")}</div>
      ${corpo}
      <p class="ob-rodape">Base: RAO de ${ym(o.ref)} (Engenharia › Custo da obra).</p>`;
  }

  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    if (est.grafico) { try { est.grafico.destroy(); } catch (e) {} est.grafico = null; }
    if (!est.obras) {
      raiz.innerHTML = est.carregando ? `<div class="carregando"><div class="giro"></div>Buscando as obras…</div>`
        : `<div class="aviso"><b>Não foi possível carregar</b>${esc(est.erro)}<br><br><button type="button" class="btn" id="ob-de-novo">Tentar de novo</button></div>`;
      const b = raiz.querySelector("#ob-de-novo");
      if (b) b.onclick = carregar;
      return;
    }
    if (est.pedido) {
      const alvo = est.obras.find((x) => x.cc === est.pedido) || est.obras.find((x) => { const a = acompDe(x); return a && String(a.id) === est.pedido; });
      est.pedido = "";
      if (alvo) { est.obra = alvo.cc; est.editDatas = false; carregarEtapas(alvo.cc); window.scrollTo(0, 0); }
    }
    const o = est.obra && est.obras.find((x) => x.cc === est.obra);
    if (!o) {
      raiz.innerHTML = htmlLista();
      raiz.querySelectorAll("[data-obra]").forEach((b) => { b.onclick = () => { est.obra = b.getAttribute("data-obra"); carregarEtapas(est.obra); pintar(); window.scrollTo(0, 0); }; });
      return;
    }
    raiz.innerHTML = htmlObra(o);
    raiz.querySelectorAll("[data-ob-aba]").forEach((b) => { b.onclick = () => { est.aba = b.getAttribute("data-ob-aba"); est.editDatas = false; pintar(); }; });
    raiz.querySelector("#ob-voltar").onclick = () => { est.obra = ""; est.cauSel = {}; est.cauMsg = ""; est.editDatas = false; est.aba = "resumo"; pintar(); };
    if (podeCaucao() && !est.cau) carregarCaucao();
    const ed = raiz.querySelector("#ob-dt-editar"); if (ed) ed.onclick = () => { est.editDatas = true; est.erroDatas = ""; pintar(); };
    const sv = raiz.querySelector("#ob-dt-salvar"); if (sv) sv.onclick = () => salvarDatas(o);
    const cn = raiz.querySelector("#ob-dt-cancelar"); if (cn) cn.onclick = () => { est.editDatas = false; pintar(); };
    raiz.querySelectorAll("[data-cau-f]").forEach((b) => { b.onclick = () => { const v = b.getAttribute("data-cau-f"); est.cauF = est.cauF === v ? "" : v; pintar(); }; });
    raiz.querySelectorAll("[data-cau-ab]").forEach((b) => { b.onclick = () => {
      const k = b.getAttribute("data-cau-ab");
      est.cauAb = est.cauAb === k ? "" : k;
      const r = est.cauAb && est.cau && est.cau.rows.find((x) => chaveCau(x) === k);
      if (r && !est.cauOrig[String(r.titulo)]) buscarOrigem(r); else pintar();
    }; });
    raiz.querySelectorAll("[data-cau-orig-de-novo]").forEach((b) => { b.onclick = () => { const t = b.getAttribute("data-cau-orig-de-novo"); const r = est.cau.rows.find((x) => String(x.titulo) === t); delete est.cauOrig[t]; if (r) buscarOrigem(r); }; });
    raiz.querySelectorAll("[data-cau-nota]").forEach((b) => { b.onclick = () => {
      const M = window.IntegraCelularMkt;
      if (M && M.verNota) M.verNota(b.getAttribute("data-cau-nota"), b.getAttribute("data-cau-nome"));
      else alert("Visualizador de notas indisponível. Atualize o app.");
    }; });
    raiz.querySelectorAll("[data-cau]").forEach((c) => { c.onchange = () => { const k = c.getAttribute("data-cau"); if (c.checked) est.cauSel[k] = true; else delete est.cauSel[k]; pintar(); }; });
    const cab = raiz.querySelector("#ob-cau-abrir"); if (cab) cab.onclick = () => { est.cauAberto = !est.cauAberto; pintar(); };
    const lib = raiz.querySelector("#ob-cau-liberar"); if (lib) lib.onclick = () => liberarCaucao(o);
    const ret = raiz.querySelector("#ob-cau-retirar"); if (ret) ret.onclick = () => retirarCaucao(o);
  }

  function abrir(raiz) {
    est.raiz = raiz;
    if (est.obras) { pintar(); return; }
    carregar();
  }

  /** Home: abre direto o painel de uma obra (id do Acompanhamento ou centro de custo). */
  function abrirObra(id) { est.pedido = String(id || ""); }

  /** Home: % concluído (físico do RAO) e TVO cliente de cada obra. Usa a mesma carga da tela. */
  async function dadosHome() {
    if (!est.obras) {
      const raiz = est.raiz; est.raiz = null; // não pintar em tela velha
      await carregar();
      if (!est.raiz) est.raiz = raiz; // a tela pode ter sido aberta enquanto lia
      if (!est.obras) throw new Error(est.erro || "sem obras");
    }
    const usados = new Set();
    const lista = est.obras.map((o) => {
      const a = acompDe(o);
      if (a) usados.add(String(a.id));
      return { id: o.cc, nome: o.nome, fis: o.fisReal, tvo: a ? a.tvo_cliente : null };
    });
    Object.keys(est.acomp).filter((id) => !usados.has(id)).forEach((id) => {
      const a = est.acomp[id];
      lista.push({ id, nome: String(a.nome || id).replace(/^[^-]+-\s*/, ""), fis: null, tvo: a.tvo_cliente });
    });
    return lista;
  }

  window.IntegraCelularObras = { abrir, abrirObra, dadosHome, _est: est, _resumo: resumo, _calcularEtapas: calcularEtapas };
})();
