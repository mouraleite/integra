/*
 * Integra no celular › Estoque (10/12/2026).
 * Por empreendimento: total de lotes, quanto está disponível, em reserva técnica e reservado (e o % de cada um no
 * total), e o espelho de vendas, lote a lote, por quadra. Lê estoque_comercial (posição do Sienge gravada todo dia
 * pelo batimento do estoque), com a regra da tela Comercial › Posição de estoque (EstoqueComercialApp.STOCK_MAP /
 * codigoEfetivo): D disponível, R reserva técnica, C reservada; lote livre que ainda tem contrato ativo (quitado,
 * adimplente ou inadimplente) conta como vendido. V, T (transferida) e O (pré-contrato) = vendido.
 */
(function () {
  "use strict";

  const TIPOS = [
    { id: "D", nome: "Disponíveis", um: "Disponível", cor: "d" },
    { id: "R", nome: "Reserva técnica", um: "Reserva técnica", cor: "r" },
    { id: "C", nome: "Reservados", um: "Reservado", cor: "c" }
  ];
  const SITUACAO = { V: "Vendido", D: "Disponível", R: "Reserva técnica", C: "Reservado", E: "Permuta", M: "Mútuo", P: "Proposta", L: "Locado", G: "Terceiros" };
  const est = { raiz: null, carregando: false, erro: "", lotes: null, atualizado: "", filtro: "", busca: "", abertos: {}, esgotados: false, lote: {},
    // 10/12/2026: filtros escondidos (empresa, empreendimento, cidade), como em Vendas.
    filtrosAbertos: false, fEmpresa: "", fEmp: "", fCidade: "", empresas: null,
    // 10/12/2026: observação do lote no Sienge (campo note de /units/{id}), lida só ao tocar num lote da reserva técnica.
    notas: {} };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const int = (n) => Math.round(Number(n) || 0).toLocaleString("pt-BR");
  const pc = (n, t) => (t ? (n / t * 100).toLocaleString("pt-BR", { maximumFractionDigits: n / t * 100 < 10 ? 1 : 0 }) : "0") + "%";
  const dobra = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  const pronto = () => (window.sb ? Promise.resolve() : new Promise((ok) => window.addEventListener("supabase-pronto", ok, { once: true })));

  // Mesma ideia de codigoEfetivo: livre no Sienge mas com contrato ativo = vendido. Transferida e pré-contrato = vendido.
  function codigo(l) {
    const raw = String(l.commercial_stock || "").trim().toUpperCase();
    const rel = String(l.rel_fin || "").toLowerCase();
    // 28/12/2026: contrato cancelado (distrato) deixa a marca de quitado antiga; o lote voltou ao estoque.
    const cancelado = /^cancelad/i.test(String(l.situation || "").trim());
    // 29/12/2026 (pedido do Israel): reserva técnica no Sienge prevalece, mesmo com contrato quitado.
    if (raw === "R") return "R";
    if (!cancelado && (l.quitado === true || rel === "quitado" || rel === "adimplente" || rel === "inadimplente")) return "V";
    if (raw === "T" || raw === "O") return "V";
    return raw || "?";
  }
  const AREA_BRUTA_M2 = 20000;
  const areaBruta = (l) => (Number(l.area) || 0) >= AREA_BRUTA_M2;
  const classe = (t) => (t === "V" ? "v" : t === "D" ? "d" : t === "R" ? "r" : t === "C" ? "c" : "x");

  async function carregar() {
    est.carregando = true; est.erro = ""; pintar();
    try {
      await pronto();
      const out = [];
      const pagina = (de) => window.sb.from("estoque_comercial")
        .select("id, enterprise_id, enterprise_name, name, commercial_stock, area, rel_fin, quitado, situation, date")
        .order("id").range(de, de + 999);
      // Cerca de 12 mil lotes: lê de 4 em 4 páginas em paralelo.
      for (let de = 0, fim = false; !fim && de < 60000; de += 4000) {
        const rs = await Promise.all([0, 1, 2, 3].map((i) => pagina(de + i * 1000)));
        for (const r of rs) {
          if (r.error) throw r.error;
          if (!fim) out.push(...(r.data || []));
          if (!r.data || r.data.length < 1000) fim = true;
        }
      }
      // 10/12/2026: sem as unidades de área bruta (a gleba inteira cadastrada como uma unidade, ex.: 206.110 m²).
      // Não são lotes à venda; o maior lote comercial cadastrado tem ~7.500 m². Corte: 20.000 m².
      est.lotes = out.filter((l) => !areaBruta(l)).map((l) => ({ id: String(l.id), cc: String(l.enterprise_id || ""), emp: String(l.enterprise_name || l.enterprise_id || "N/D").trim(), nome: String(l.name || l.id).replace(/\s+/g, ""), nomeSienge: String(l.name || "").trim(), area: Number(l.area) || 0, tipo: codigo(l) }));
      est.atualizado = out.reduce((m, l) => (l.date && l.date > m ? l.date : m), "");
    } catch (e) {
      est.erro = (e && e.message) || String(e);
    }
    est.carregando = false;
    pintar();
    if (est.lotes && !est.empresas) carregarEmpresas();
  }

  /* 29/12/2026 (pedido do Israel): "Recarregar" relê no Sienge a situação dos lotes (reserva técnica, disponível...)
     antes de reler o banco. Antes só relia o banco, que o Sienge atualiza uma vez por dia (7h30).
     Com empreendimento aberto ou filtrado, relê só esses (rápido); senão, todos. */
  async function recarregarDoSienge() {
    if (est.sincronizando) return;
    const ccs = [...new Set(Object.keys(est.abertos || {}).filter((k) => est.abertos[k]).concat(est.fEmp ? [est.fEmp] : [])
      .map((k) => String(k).split("|")[0]).filter(Boolean))];
    est.sincronizando = true; pintar();
    try {
      const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
      const r = await fetch("/api/estoque-situacao" + (ccs.length ? "?cc=" + encodeURIComponent(ccs.join(",")) : ""), { headers: token ? { "X-Integra-Token": token } : {} });
      if (!r.ok) console.warn("[estoque] situação no Sienge: " + r.status);
    } catch (e) { console.warn("[estoque] situação no Sienge", e); }
    est.sincronizando = false;
    await carregar();
  }

  /** Empresa de cada empreendimento: lista de empreendimentos do Sienge (companyId), guardada no aparelho por 1 dia. */
  const CHAVE_EMPRESAS = "integra-celular-estoque-empresas-v2";
  async function carregarEmpresas() {
    try {
      const c = JSON.parse(localStorage.getItem(CHAVE_EMPRESAS) || "null");
      if (c && Date.now() - c.em < 864e5 && c.porCc) { est.empresas = c; pintar(); return; }
    } catch (e) {}
    if (typeof window.siengeFetchWithRetry !== "function") return;
    try {
      const porCc = {}, nomes = {};
      for (let off = 0; off < 5000; off += 200) {
        const r = await window.siengeFetchWithRetry(`/enterprises?limit=200&offset=${off}`);
        const l = (r && r.results) || [];
        l.forEach((e) => {
          if (!e || e.id == null) return;
          const id = e.companyId != null ? e.companyId : (e.idCompany != null ? e.idCompany : (e.company && e.company.id));
          if (id == null || id === "") return;
          porCc[String(e.id)] = String(id);
          if (e.companyName && !nomes[String(id)]) nomes[String(id)] = String(e.companyName);
        });
        if (l.length < 200) break;
      }
      try {
        const r = await window.siengeFetchWithRetry("/companies?limit=200");
        // 10/12/2026: nome completo da empresa (razão social do Sienge), não o nome fantasia nem o nome que vem no empreendimento.
        ((r && r.results) || []).forEach((x) => { if (x && x.id != null) nomes[String(x.id)] = String(x.name || x.companyName || x.tradeName || nomes[String(x.id)] || "").trim(); });
      } catch (e) {}
      est.empresas = { em: Date.now(), porCc, nomes };
      try { localStorage.setItem(CHAVE_EMPRESAS, JSON.stringify(est.empresas)); } catch (e) {}
    } catch (e) {
      est.empresas = { em: Date.now(), porCc: {}, nomes: {}, erro: (e && e.message) || String(e) };
    }
    pintar();
  }
  const cidadeDe = (nome) => (String(nome || "").includes(" - ") ? String(nome).split(" - ")[0] : String(nome || "")).trim().toUpperCase() || "OUTROS";
  const empresaDoCc = (cc) => (est.empresas && est.empresas.porCc[String(cc)]) || "";

  function painelFiltros(grupos) {
    const opt = (v, rot, atual) => `<option value="${esc(v)}" ${v === atual ? "selected" : ""}>${esc(rot)}</option>`;
    const chaves = Object.keys(grupos);
    const empIds = [...new Set(chaves.map((k) => empresaDoCc(k.split("|")[0])).filter(Boolean))].sort((a, b) => (Number(a) || 9e9) - (Number(b) || 9e9));
    const cidades = [...new Set(chaves.map((k) => cidadeDe(k.split("|")[1])))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    const emps = chaves.filter((k) => (!est.fEmpresa || empresaDoCc(k.split("|")[0]) === est.fEmpresa) && (!est.fCidade || cidadeDe(k.split("|")[1]) === est.fCidade))
      .sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
    const nomeEmp = (id) => id + " - " + ((est.empresas && est.empresas.nomes[id]) || "Empresa " + id);
    return `<div class="card vd-fpainel">
      <label>Empresa${!est.empresas ? " <small>(carregando…)</small>" : est.empresas.erro ? " <small>(indisponível agora)</small>" : ""}<select id="es-f-empresa" ${empIds.length ? "" : "disabled"}>${opt("", "Todas as empresas", est.fEmpresa)}${empIds.map((id) => opt(id, nomeEmp(id), est.fEmpresa)).join("")}</select></label>
      <label>Empreendimento<select id="es-f-emp">${opt("", "Todos os empreendimentos", est.fEmp)}${emps.map((k) => opt(k, k.replace("|", " · "), est.fEmp)).join("")}</select></label>
      <label>Cidade<select id="es-f-cidade">${opt("", "Todas as cidades", est.fCidade)}${cidades.map((c) => opt(c, c, est.fCidade)).join("")}</select></label>
      <div class="vd-busca"><input type="search" id="es-busca" placeholder="Buscar empreendimento ou lote" value="${esc(est.busca)}" autocomplete="off">${est.busca ? `<button type="button" id="es-limpar" aria-label="Limpar busca">✕</button>` : ""}</div>
      ${[est.fEmpresa, est.fEmp, est.fCidade, est.busca].some(Boolean) ? `<button type="button" class="vd-link" id="es-f-limpar">Limpar filtros</button>` : ""}
    </div>`;
  }

  const ordemNome = (a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true });
  // Quadra = tudo antes do último "-" (ex.: "D-104" → D; "25-F-05" → 25-F); lote = o resto.
  function quadraDe(nome) {
    const i = nome.lastIndexOf("-");
    return i > 0 ? { q: nome.slice(0, i), n: nome.slice(i + 1) } : { q: "", n: nome };
  }

  function barraEmp(l) {
    const t = l.length;
    const n = (k) => l.filter((x) => classe(x.tipo) === k).length;
    return `<span class="es-barra">${["v", "d", "r", "c", "x"].map((k) => { const v = n(k); return v ? `<i class="${k}" style="width:${(v / t * 100).toFixed(2)}%"></i>` : ""; }).join("")}</span>`;
  }

  // Observação do lote cadastrada no Sienge. O id da unidade em estoque_comercial é o id do Sienge (batimento).
  async function buscarNota(x) {
    if (est.notas[x.id] && !est.notas[x.id].erro) { pintar(); return; }
    est.notas[x.id] = { carregando: true };
    pintar();
    try {
      if (typeof window.siengeFetchWithRetry !== "function") throw new Error("Sienge indisponível");
      // A observação (note) só vem na busca de unidades por nome (como em Vizinhos confrontantes no computador);
      // medidas e confrontações do terreno só vêm no GET /units/{id}. Lê os dois.
      const buscaNome = async (nome) => {
        if (!nome) return null;
        const r = await window.siengeFetchWithRetry(`/units?limit=10&offset=0&enterpriseId=${encodeURIComponent(x.cc)}&name=${encodeURIComponent(nome)}&additionalData=NONE`, 2);
        const l = (r && r.results) || [];
        return l.find((u) => String(u.id) === String(x.id)) || l.find((u) => String(u.name || "").replace(/\s+/g, "") === x.nome) || l[0] || null;
      };
      const [lista, cheio] = await Promise.all([
        buscaNome(x.nomeSienge || x.nome).catch(() => null),
        window.siengeFetchWithRetry("/units/" + encodeURIComponent(x.id), 2).catch(() => null)
      ]);
      if (!lista && !cheio) throw new Error("sem resposta");
      const u = Object.assign({}, cheio || {}, lista || {});
      const nota = String(u.note || u.observation || u.notes || (cheio && cheio.note) || "").replace(/\r\n?/g, "\n").trim();
      est.notas[x.id] = { texto: nota, conf: confrontacoes(Object.assign({}, lista || {}, cheio || {})) };
    } catch (e) {
      est.notas[x.id] = { erro: "Não foi possível ler a observação no Sienge." };
    }
    pintar();
  }

  /** Medidas e confrontações do terreno (frente, laterais, fundos, chanfro), como na Carta de quitação. */
  function confrontacoes(ud) {
    const src = (ud && (ud.landDetails || ud.landDetail)) || ud || {};
    const num = (v) => { const n = Number(String(v == null ? "" : v).replace(",", ".")); return Number.isFinite(n) && n > 0 ? n : 0; };
    return [[src.front, src.frontLimit, "Frente", "para"], [src.leftSide, src.leftSideLimit, "Lado esquerdo", "confronta com"],
      [src.rightSide, src.rightSideLimit, "Lado direito", "confronta com"], [src.back, src.backLimit, "Fundos", "confronta com"],
      [src.chamfer, src.chamferLimit, "Chanfro", "confronta com"]]
      .filter(([m]) => num(m))
      .map(([m, lim, lado, lig]) => ({ lado, m: num(m), lim: String(lim || "").trim(), lig }));
  }

  function htmlNota(x) {
    const n = est.notas[x.id];
    const corpo = !n || n.carregando ? `<span class="muted">Buscando a observação no Sienge…</span>`
      : n.erro ? `<span class="muted">${esc(n.erro)}</span> <button type="button" class="es-nota-de-novo" data-nota="${esc(x.id)}">Tentar de novo</button>`
      : (n.texto ? `<div class="es-nota-tit">Observação</div><div class="es-nota-txt">${esc(n.texto)}</div>` : `<span class="muted">Sem observação no Sienge.</span>`) +
        (n.conf && n.conf.length ? `<div class="es-nota-tit">Medidas e confrontações</div><ul class="es-conf">${n.conf.map((c) => `<li><b>${esc(c.lado)}</b> ${c.m.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m${c.lim ? ` · ${esc(c.lig)} ${esc(c.lim)}` : ""}</li>`).join("")}</ul>` : "");
    return `<div class="es-sel es-nota">Lote <b>${esc(x.nome)}</b>${x.area ? ` · ${int(x.area)} m²` : ""}<div class="es-nota-c">${corpo}</div></div>`;
  }

  // Reserva técnica: só os lotes R, por quadra, sem o espelho inteiro. Toque mostra a observação do Sienge.
  function htmlReserva(k, l) {
    const rs = l.filter((x) => x.tipo === "R").sort(ordemNome);
    const quadras = {};
    rs.forEach((x) => { const { q } = quadraDe(x.nome); (quadras[q] = quadras[q] || []).push(x); });
    const sel = est.lote[k] || "";
    const x = sel && rs.find((y) => y.id === sel);
    const linhas = Object.keys(quadras).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })).map((q) => `<div class="es-rt-q">
        <span class="es-rt-qn">${q ? (/^\d/.test(q) ? "Qd " : "") + esc(q) : "Lotes"}</span>
        <span class="es-rt-lotes">${quadras[q].map((y) => `<button type="button" class="es-u r${sel === y.id ? " sel" : ""}" data-lote="${esc(y.id)}" data-k="${esc(k)}">${esc(quadraDe(y.nome).n)}</button>`).join("")}</span>
      </div>`).join("");
    return `<div class="es-rt-tit"><b>${int(rs.length)}</b> em reserva técnica · ${pc(rs.length, l.length)} dos ${int(l.length)} lotes</div>
      ${linhas}
      ${x ? htmlNota(x) : `<div class="es-sel muted">Toque num lote para ver a observação do Sienge.</div>`}`;
  }

  function htmlEspelho(k, l) {
    if (est.filtro === "R") return htmlReserva(k, l);
    const t = l.length;
    const n = (tp) => l.filter((x) => x.tipo === tp).length;
    const vend = n("V");
    const outros = t - vend - n("D") - n("R") - n("C");
    const resumo = `<div class="es-resumo">
        <div><b>${int(t)}</b><span>lotes no total</span></div>
        <div class="v"><b>${int(vend)}</b><span>vendidos · ${pc(vend, t)}</span></div>
        <div class="d"><b>${int(n("D"))}</b><span>disponíveis · ${pc(n("D"), t)}</span></div>
        <div class="r"><b>${int(n("R"))}</b><span>reserva técnica · ${pc(n("R"), t)}</span></div>
        <div class="c"><b>${int(n("C"))}</b><span>reservados · ${pc(n("C"), t)}</span></div>
        ${outros ? `<div class="x"><b>${int(outros)}</b><span>outros (permuta etc.) · ${pc(outros, t)}</span></div>` : ""}
      </div>`;
    const quadras = {};
    l.slice().sort(ordemNome).forEach((x) => { const { q } = quadraDe(x.nome); (quadras[q] = quadras[q] || []).push(x); });
    const sel = est.lote[k] || "";
    const x = sel && l.find((y) => y.id === sel);
    const det = x ? `<div class="es-sel">Lote <b>${esc(x.nome)}</b> · ${esc(SITUACAO[x.tipo] || x.tipo)}${x.area ? ` · ${int(x.area)} m²` : ""}</div>`
      : `<div class="es-sel muted">Toque num lote para ver a situação e a área.</div>`;
    const grade = Object.keys(quadras).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true })).map((q) => `<div class="es-quadra">
        <div class="es-q-nome">${q ? "Quadra " + esc(q) : "Lotes"} <small>${int(quadras[q].filter((y) => y.tipo === "D").length)} disp. de ${int(quadras[q].length)}</small></div>
        <div class="es-grade">${quadras[q].map((y) => `<button type="button" class="es-u ${classe(y.tipo)}${est.filtro && y.tipo !== est.filtro ? " apagado" : ""}${sel === y.id ? " sel" : ""}" data-lote="${esc(y.id)}" data-k="${esc(k)}">${esc(quadraDe(y.nome).n)}</button>`).join("")}</div>
      </div>`).join("");
    return `${resumo}
      <div class="es-leg"><span><i class="v"></i>Vendido</span><span><i class="d"></i>Disponível</span><span><i class="r"></i>Reserva técnica</span><span><i class="c"></i>Reservado</span>${outros ? `<span><i class="x"></i>Outros</span>` : ""}</div>
      ${det}
      <div class="es-espelho"><div class="es-esp-tit">Espelho dos lotes (terrenos), por quadra</div>${grade}</div>`;
  }

  /* 13/12/2026: divergências Sienge × CV (rotina do servidor, api/_lib/cv-estoque.js), numa faixa no topo da posição. */
  const TIPOS_DIV = {
    cv_vendida: { t: "Vendida no CV, disponível no Sienge", cor: "#dc2626", faz: "Confira se houve distrato no Sienge e libere a unidade no CV, ou lance a venda no Sienge." },
    sienge_vendida: { t: "Vendida no Sienge, disponível no CV", cor: "#ea580c", faz: "Marque a unidade como vendida no CV para não ser vendida de novo." },
    outro_emp: { t: "Em outro empreendimento", cor: "#7c3aed", faz: "A unidade existe nos dois sistemas, mas em empreendimentos diferentes. Acerte o cadastro no CV." },
    so_sienge: { t: "Só no Sienge", cor: "#0891b2", faz: "A unidade não existe no CV. Cadastre no CV ou confira o nome da unidade." },
    so_cv: { t: "Só no CV", cor: "#64748b", faz: "A unidade não existe no Sienge com esse nome. Confira o nome ou apague do CV." }
  };
  const ESTADO = { vendida: "Vendida", disponivel: "Disponível", reservada: "Reservada", reserva_tecnica: "Reserva técnica", bloqueada: "Bloqueada", outro: "Outra situação" };
  const chU = (u) => String(u || "").replace(/^Quadra-Lote:\s*/i, "").replace(/[\s-]+/g, "").toUpperCase();
  /* 13/12/2026: a incorporação do 14800 só vende os lotes próprios pelo CV: o resto não é divergência. Mesma unidade
     "só no Sienge" num empreendimento e "só no CV" em outro vira "Em outro empreendimento" (lib/cv-sienge-core.js faz o mesmo). */
  function itensDiv(d) {
    const it = (d.itens || []).filter((i) => !(i.tipo === "so_sienge" && String(i.emp) === "14800")).map((i) => Object.assign({}, i));
    const soCv = {};
    it.forEach((i, n) => { if (i.tipo === "so_cv") (soCv[chU(i.unidade)] = soCv[chU(i.unidade)] || []).push(n); });
    const tirar = new Set();
    it.forEach((i) => {
      if (i.tipo !== "so_sienge") return;
      const n = (soCv[chU(i.unidade)] || []).find((k) => !tirar.has(k) && it[k].emp !== i.emp);
      if (n == null) return;
      tirar.add(n); Object.assign(i, { tipo: "outro_emp", cv: it[n].cv, empCv: it[n].emp, empCvNome: it[n].empNome });
    });
    return it.filter((x, n) => !tirar.has(n));
  }
  async function carregarDiv() {
    if (est.div !== undefined) return;
    est.div = null;
    try {
      const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
      const r = await fetch("/api/cv-estoque?acao=divergencias", { headers: token ? { "X-Integra-Token": token } : {} });
      est.div = r.ok ? await r.json() : { erro: true };
    } catch (e) { est.div = { erro: true }; }
    if (est.vista !== "check") pintar();
  }
  const nomeEmp = (i) => (i.empNome && i.empNome !== i.emp ? i.empNome : "Empreendimento " + i.emp);
  function linhaDiv(i) {
    const s = ESTADO[i.sienge] || "—", c = ESTADO[i.cv] || "—";
    const det = i.tipo === "outro_emp" ? `Sienge: ${esc(i.emp)} · CV: ${esc(i.empCv)}${i.empCvNome && i.empCvNome !== i.empCv ? " (" + esc(i.empCvNome) + ")" : ""}`
      : i.tipo === "so_sienge" ? `Sienge: ${esc(s)} · não existe no CV` : i.tipo === "so_cv" ? `CV: ${esc(c)} · não existe no Sienge` : `Sienge: ${esc(s)} · CV: ${esc(c)}`;
    return `<div class="es-dv-l" style="--cor:${TIPOS_DIV[i.tipo].cor}"><b>${esc(i.unidade)}</b><small>${det}</small></div>`;
  }
  function htmlDiv() {
    const d = est.div;
    if (!d || d.erro || d.vazio || !d.itens) return "";
    const itens = itensDiv(d);
    const tot = {}; itens.forEach((i) => { tot[i.tipo] = (tot[i.tipo] || 0) + 1; });
    const graves = (tot.cv_vendida || 0) + (tot.sienge_vendida || 0), todos = itens.length;
    const dia = d.dia ? " em " + d.dia.slice(8, 10) + "/" + d.dia.slice(5, 7) : "";
    if (!todos) return `<div class="es-div ok">✓ Sienge e CV batendo${dia}</div>`;
    const botao = `<button type="button" class="es-div${graves ? "" : " leve"}" id="es-div-btn">⚠️ <b>${int(todos)}</b> divergência${todos > 1 ? "s" : ""} com o CV${graves ? " · " + int(graves) + " de venda" : ""} <span>${est.divAberta ? "▴" : "▾"}</span></button>`;
    if (!est.divAberta) return botao;
    if (est.divTipo && !tot[est.divTipo]) est.divTipo = "";
    const chips = Object.keys(TIPOS_DIV).filter((k) => tot[k]).map((k) => `<button type="button" class="es-dv-chip${est.divTipo === k ? " on" : ""}" style="--cor:${TIPOS_DIV[k].cor}" data-dv-tipo="${k}"><b>${int(tot[k])}</b><span>${esc(TIPOS_DIV[k].t)}</span></button>`).join("");
    const vis = itens.filter((i) => !est.divTipo || i.tipo === est.divTipo);
    const g = {}; vis.forEach((i) => { (g[i.emp] = g[i.emp] || []).push(i); });
    const peso = (l) => l.reduce((t, i) => t + (i.tipo === "cv_vendida" || i.tipo === "sienge_vendida" ? 1000 : 1), 0);
    const emps = Object.keys(g).sort((a, b) => peso(g[b]) - peso(g[a]) || nomeEmp(g[a][0]).localeCompare(nomeEmp(g[b][0]), "pt"));
    if (est.divEmp && !g[est.divEmp]) est.divEmp = "";
    const blocos = emps.map((e) => {
      const l = g[e].slice().sort((a, b) => Object.keys(TIPOS_DIV).indexOf(a.tipo) - Object.keys(TIPOS_DIV).indexOf(b.tipo) || String(a.unidade).localeCompare(String(b.unidade), "pt", { numeric: true }));
      const pt = {}; l.forEach((i) => { pt[i.tipo] = (pt[i.tipo] || 0) + 1; });
      const on = est.divEmp === e;
      return `<div class="es-dv-emp${on ? " on" : ""}"><button type="button" class="es-dv-cab" data-dv-emp="${esc(e)}"><span class="es-dv-nome">${esc(nomeEmp(l[0]))}<small>${esc(e)}</small></span><span class="es-dv-n">${int(l.length)} ${on ? "▴" : "▾"}</span>
        <span class="es-dv-selos">${Object.keys(pt).map((k) => `<i style="--cor:${TIPOS_DIV[k].cor}">${int(pt[k])} ${esc(TIPOS_DIV[k].t.toLowerCase())}</i>`).join("")}</span></button>
        ${on ? `<div class="es-dv-itens">${l.slice(0, 200).map(linhaDiv).join("")}${l.length > 200 ? `<small>+ ${int(l.length - 200)} no Integra (Comercial › Estoque)</small>` : ""}</div>` : ""}</div>`;
    }).join("");
    const faz = est.divTipo ? `<p class="es-dv-faz" style="--cor:${TIPOS_DIV[est.divTipo].cor}"><b>O que fazer:</b> ${esc(TIPOS_DIV[est.divTipo].faz)}</p>` : `<p class="es-dv-faz">Toque num tipo para filtrar e ver o que fazer. Por empreendimento, os com divergência de venda primeiro.</p>`;
    return `${botao}<div class="card es-dv">
      <div class="es-dv-chips">${chips}</div>${faz}
      ${blocos}
      <p class="es-dv-nota">Comparação do Sienge com o CV${dia}. Na incorporação do 14800 só os lotes próprios estão no CV: as demais unidades não contam como divergência.</p></div>`;
  }

  /* 13/12/2026: duas vistas no Estoque: a posição (espelho) e o Check list de lotes (vistoria de rotina a cada 90 dias). */
  function abas() {
    return `<div class="es-vistas" role="tablist"><button type="button" role="tab" data-vista="posicao" class="${est.vista !== "check" ? "on" : ""}">🗺️ Posição do estoque</button><button type="button" role="tab" data-vista="check" class="${est.vista === "check" ? "on" : ""}">📋 Check list de lotes</button></div>`;
  }
  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    const temCheck = !!window.IntegraCelularChecklist;
    if (temCheck && est.vista === "check") {
      raiz.innerHTML = abas() + `<div id="es-ck"></div>`;
      ligarAbas(raiz);
      window.IntegraCelularChecklist.abrir(raiz.querySelector("#es-ck"));
      return;
    }
    pintarPosicao(raiz);
    if (est.lotes) {
      const barra = raiz.querySelector(".vd-barra");
      if (barra) barra.insertAdjacentHTML("afterend", htmlDiv());
      const db = raiz.querySelector("#es-div-btn"); if (db) db.onclick = () => { est.divAberta = !est.divAberta; pintar(); };
      raiz.querySelectorAll("[data-dv-tipo]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-dv-tipo"); est.divTipo = est.divTipo === k ? "" : k; est.divEmp = ""; pintar(); }; });
      raiz.querySelectorAll("[data-dv-emp]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-dv-emp"); est.divEmp = est.divEmp === k ? "" : k; pintar(); }; });
      carregarDiv();
    }
    if (temCheck) { raiz.insertAdjacentHTML("afterbegin", abas()); ligarAbas(raiz); }
  }
  function ligarAbas(raiz) {
    raiz.querySelectorAll("[data-vista]").forEach((b) => { b.onclick = () => {
      est.vista = b.getAttribute("data-vista");
      try { sessionStorage.setItem("integra-celular-estoque-vista", est.vista); } catch (e) {}
      if (est.vista !== "check" && !est.lotes && !est.carregando) { carregar(); return; }
      pintar();
    }; });
  }
  function pintarPosicao(raiz) {
    if (!est.lotes) {
      raiz.innerHTML = est.carregando ? `<div class="carregando"><div class="giro"></div>Buscando o estoque…</div>`
        : `<div class="aviso"><b>Não foi possível carregar</b>${esc(est.erro)}<br><br><button type="button" class="btn" id="es-de-novo">Tentar de novo</button></div>`;
      const b = raiz.querySelector("#es-de-novo");
      if (b) b.onclick = carregar;
      return;
    }
    const q = dobra(est.busca).trim();
    const grupos = {};
    est.lotes.forEach((l) => { const k = l.cc + "|" + l.emp; (grupos[k] = grupos[k] || []).push(l); });
    let chaves = Object.keys(grupos);
    if (est.fEmpresa) chaves = chaves.filter((k) => empresaDoCc(k.split("|")[0]) === est.fEmpresa);
    if (est.fCidade) chaves = chaves.filter((k) => cidadeDe(k.split("|")[1]) === est.fCidade);
    if (est.fEmp) chaves = chaves.filter((k) => k === est.fEmp);
    if (q) chaves = chaves.filter((k) => dobra(k).indexOf(q) >= 0 || grupos[k].some((l) => dobra(l.nome).indexOf(q) >= 0));
    const cont = (arr, t) => arr.filter((l) => l.tipo === t).length;
    const todos = chaves.reduce((a, k) => a.concat(grupos[k]), []);
    const total = todos.length;

    const cards = TIPOS.map((t) => `<button type="button" class="es-card ${t.cor}${est.filtro === t.id ? " on" : ""}" data-f="${t.id}"><b>${int(cont(todos, t.id))}</b><span>${esc(t.nome)}</span><small>${pc(cont(todos, t.id), total)} de ${int(total)}</small></button>`).join("");

    const temEstoque = (k) => grupos[k].some((l) => l.tipo === "D" || l.tipo === "R" || l.tipo === "C");
    const passa = (k) => (est.filtro ? cont(grupos[k], est.filtro) > 0 : temEstoque(k));
    const visiveis = chaves.filter((k) => passa(k) || (q && chaves.length <= 3) || k === est.fEmp)
      .sort((a, b) => cont(grupos[b], "D") - cont(grupos[a], "D") || a.localeCompare(b, "pt-BR", { numeric: true }));
    const esgotados = est.filtro ? [] : chaves.filter((k) => visiveis.indexOf(k) < 0).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));

    const linha = (k) => {
      const l = grupos[k];
      const [cc, nome] = k.split("|");
      const aberto = !!est.abertos[k] || (q && chaves.length <= 2) || (!!est.fEmp && chaves.length === 1);
      const d = cont(l, "D"), r = cont(l, "R"), c = cont(l, "C");
      const tags = [d ? `<i class="es-t d">${int(d)} disp. · ${pc(d, l.length)}</i>` : "", r ? `<i class="es-t r">${int(r)} res. técnica · ${pc(r, l.length)}</i>` : "", c ? `<i class="es-t c">${int(c)} reserv. · ${pc(c, l.length)}</i>` : ""].join("") || `<i class="es-t v">100% vendido</i>`;
      return `<div class="rk-emp-box">
        <button type="button" class="rk-emp-lin es-lin" data-emp="${esc(k)}"><span class="rk-emp-nome">${esc(cc)} · ${esc(nome)}<span class="es-tags">${tags}</span>${barraEmp(l)}</span><b class="rk-emp-n">${int(l.length)}<small>lotes</small></b><span class="rk-seta">${aberto ? "▴" : "▾"}</span></button>
        ${aberto ? `<div class="es-corpo">${htmlEspelho(k, l)}</div>` : ""}
      </div>`;
    };

    const nFiltros = [est.fEmpresa, est.fEmp, est.fCidade, est.busca].filter(Boolean).length;
    const dia = est.atualizado ? est.atualizado.slice(8, 10) + "/" + est.atualizado.slice(5, 7) : "";
    raiz.innerHTML = `
      <div class="vd-barra"><span>Posição do Sienge${dia ? " de " + dia : ""}</span><span class="es-acoes"><button type="button" class="vd-fbtn${nFiltros ? " on" : ""}" id="es-fbtn">Filtros${nFiltros ? " (" + nFiltros + ")" : ""} ${est.filtrosAbertos ? "▴" : "▾"}</button><button type="button" id="es-recarregar" ${est.sincronizando ? "disabled" : ""}>${est.sincronizando ? "Lendo o Sienge…" : "Recarregar"}</button></span></div>
      ${est.filtrosAbertos ? painelFiltros(grupos) : ""}
      <div class="es-cards">${cards}</div>
      <div class="card rk-emps">${visiveis.map(linha).join("") || `<p class="rk-vazio">Nenhum empreendimento com esse filtro.</p>`}
        ${esgotados.length ? (est.esgotados ? esgotados.map(linha).join("") : "") + `<button type="button" class="es-mais" id="es-esgotados">${est.esgotados ? "Esconder os 100% vendidos" : `Ver os ${int(esgotados.length)} empreendimentos 100% vendidos`}</button>` : ""}
      </div>
      <details class="rk-regra"><summary>De onde vem</summary>
        Situação comercial da unidade no Sienge, gravada todo dia às 7h (Comercial › Posição de estoque) e relida no Sienge quando você toca em Recarregar. Disponível = D; Reserva técnica = R; Reservado = C; vendido = V, transferida ou pré-contrato. Lote livre no Sienge que ainda tem contrato ativo conta como vendido. % = sobre o total de lotes do empreendimento.
      </details>`;

    raiz.querySelector("#es-recarregar").onclick = recarregarDoSienge;
    raiz.querySelectorAll("[data-f]").forEach((b) => { b.onclick = () => { const f = b.getAttribute("data-f"); est.filtro = est.filtro === f ? "" : f; pintar(); }; });
    raiz.querySelectorAll("[data-emp]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-emp"); est.abertos[k] = !est.abertos[k]; pintar(); }; });
    raiz.querySelectorAll("[data-lote]").forEach((b) => {
      b.onclick = () => { const k = b.getAttribute("data-k"), id = b.getAttribute("data-lote"); est.lote[k] = est.lote[k] === id ? "" : id;
        const x = est.filtro === "R" && est.lote[k] && est.lotes.find((y) => y.id === id);
        if (x) buscarNota(x); else pintar();
      };
    });
    raiz.querySelectorAll("[data-nota]").forEach((b) => {
      b.onclick = () => { const x = est.lotes.find((y) => y.id === b.getAttribute("data-nota")); if (x) buscarNota(x); };
    });
    const fb = raiz.querySelector("#es-fbtn");
    if (fb) fb.onclick = () => { est.filtrosAbertos = !est.filtrosAbertos; pintar(); };
    const sel = (id, campo) => { const el = raiz.querySelector(id); if (el) el.onchange = () => { est[campo] = el.value; if (campo !== "fEmp") est.fEmp = ""; if (campo === "fEmp" && el.value) est.abertos[el.value] = true; pintar(); }; };
    sel("#es-f-empresa", "fEmpresa"); sel("#es-f-emp", "fEmp"); sel("#es-f-cidade", "fCidade");
    const lf = raiz.querySelector("#es-f-limpar");
    if (lf) lf.onclick = () => { est.fEmpresa = ""; est.fEmp = ""; est.fCidade = ""; est.busca = ""; pintar(); };
    const eg = raiz.querySelector("#es-esgotados");
    if (eg) eg.onclick = () => { est.esgotados = !est.esgotados; pintar(); };
    const busca = raiz.querySelector("#es-busca");
    let espera = null;
    if (busca) busca.oninput = () => {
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

  function abrir(raiz, vista) {
    est.raiz = raiz;
    if (!est.vista) { try { est.vista = sessionStorage.getItem("integra-celular-estoque-vista") || ""; } catch (e) {} }
    if (vista) est.vista = vista;
    if (est.vista === "check" || est.lotes) { pintar(); return; }
    carregar();
  }

  window.IntegraCelularEstoque = { abrir, _est: est, _codigo: codigo, _areaBruta: areaBruta };
})();
