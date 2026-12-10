/*
 * Integra no celular › Cobrança (10/12/2026).
 * Total em atraso, aging e % de atraso por empreendimento, a partir de estoque_comercial (batimento diário com o
 * Sienge, o mesmo total do Dashboard de inadimplência). Um contrato conta uma vez (título, nº ou id do contrato).
 *   atraso    = soma de kpi_vencidas dos contratos inadimplentes (com encargos);
 *   recebido  = soma de received_amount (recebido líquido) da carteira: contratos adimplentes e inadimplentes,
 *               e, se marcado, também os quitados;
 *   % atraso  = atraso ÷ (recebido + atraso). Ex.: recebeu 100 e tem 10 em atraso → 10 ÷ 110 = 9,1%.
 * Aging pelos dias da parcela vencida mais antiga (open_parcelas), nas faixas da tela Vendas.
 */
(function () {
  "use strict";

  const FAIXAS = [
    { id: "f1", nome: "1 a 30", de: 1, ate: 30, cor: "#facc15" },
    { id: "f2", nome: "31 a 60", de: 31, ate: 60, cor: "#f59e0b" },
    { id: "f3", nome: "61 a 90", de: 61, ate: 90, cor: "#f97316" },
    { id: "f4", nome: "91 a 180", de: 91, ate: 180, cor: "#dc2626" },
    { id: "f5", nome: "Mais de 180", de: 181, ate: 1e9, cor: "#7f1d1d" }
  ];
  const CHAVE = "integra-celular-cobranca-v1";
  const CHAVE_QUIT = "integra-celular-cobranca-quitados";
  const est = { raiz: null, carregando: false, erro: "", dados: null, ordem: "pct", aberto: "", mostrar: 15, quitados: false };
  try { est.quitados = localStorage.getItem(CHAVE_QUIT) === "1"; } catch (e) {}

  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const curto = (n) => {
    const v = num(n), a = Math.abs(v);
    if (a >= 1e6) return "R$ " + (v / 1e6).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " mi";
    if (a >= 1e3) return "R$ " + Math.round(v / 1e3).toLocaleString("pt-BR") + " mil";
    return "R$ " + Math.round(v).toLocaleString("pt-BR");
  };
  const pct = (v) => (v == null ? "—" : num(v).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%");
  const hojeIso = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const chaveContrato = (r) => String(r.receivable_bill_id || r.contract_number || r.contract_id || "");
  const nomeCurto = (n) => String(n || "");

  async function supa() {
    if (!window.sb) await new Promise((ok) => window.addEventListener("supabase-pronto", ok, { once: true }));
    return window.sb;
  }

  // Lê tudo em páginas de 1000 (limite do Supabase por consulta).
  async function todas(montar) {
    const out = [];
    for (let de = 0; de < 50000; de += 1000) {
      const r = await montar().range(de, de + 999);
      if (r.error) throw new Error(r.error.message);
      out.push(...(r.data || []));
      if (!r.data || r.data.length < 1000) break;
    }
    return out;
  }

  function faixaDe(dias) { return (FAIXAS.find((f) => dias >= f.de && dias <= f.ate) || null); }

  async function carregar(forcar) {
    if (!forcar) {
      try {
        const c = JSON.parse(localStorage.getItem(CHAVE) || "null");
        if (c && Date.now() - c.lidoEm < 30 * 60000) { est.dados = c; pintar(); return; }
      } catch (e) {}
    }
    est.carregando = true; est.erro = "";
    pintar();
    try {
      const sb = await supa();
      const cols = "id, enterprise_id, enterprise_name, rel_fin, received_amount, kpi_vencidas, receivable_bill_id, contract_number, contract_id, atualizado_em";
      const [ativos, quit, inad] = await Promise.all([
        todas(() => sb.from("estoque_comercial").select(cols).in("rel_fin", ["adimplente", "inadimplente"]).order("id")),
        todas(() => sb.from("estoque_comercial").select("id, enterprise_id, enterprise_name, received_amount, receivable_bill_id, contract_number, contract_id").eq("rel_fin", "quitado").order("id")),
        todas(() => sb.from("estoque_comercial").select("id, enterprise_id, receivable_bill_id, contract_number, contract_id, kpi_vencidas, open_parcelas").eq("rel_fin", "inadimplente").order("id"))
      ]);
      const hoje = hojeIso();
      const emp = {};
      const E = (id, nome) => emp[id] || (emp[id] = { id, nome: nome || "Empreendimento " + id, contratos: 0, inad: 0, recebido: 0, recebidoQuit: 0, atraso: 0, faixas: {} });
      let em = "";
      const vistos = new Set();
      ativos.forEach((r) => {
        const k = chaveContrato(r);
        if (!k || vistos.has(k)) return;
        vistos.add(k);
        if (r.atualizado_em && r.atualizado_em > em) em = r.atualizado_em;
        const e = E(String(r.enterprise_id), r.enterprise_name);
        e.contratos++;
        e.recebido += num(r.received_amount);
        if (r.rel_fin === "inadimplente") { e.inad++; e.atraso += num(r.kpi_vencidas); }
      });
      const vq = new Set();
      quit.forEach((r) => {
        const k = chaveContrato(r);
        if (!k || vq.has(k) || vistos.has(k)) return;
        vq.add(k);
        E(String(r.enterprise_id), r.enterprise_name).recebidoQuit += num(r.received_amount);
      });
      const vi = new Set();
      inad.forEach((r) => {
        const k = chaveContrato(r);
        if (!k || vi.has(k)) return;
        vi.add(k);
        let mais = "";
        (Array.isArray(r.open_parcelas) ? r.open_parcelas : []).forEach((o) => {
          const d = String(o && o.due || "").slice(0, 10);
          if (d && (o.overdue === true || d < hoje) && (!mais || d < mais)) mais = d;
        });
        const dias = mais ? Math.round((new Date(hoje + "T12:00:00") - new Date(mais + "T12:00:00")) / 864e5) : 0;
        const f = faixaDe(dias);
        const id = f ? f.id : "sd";
        const e = E(String(r.enterprise_id));
        const o = e.faixas[id] || (e.faixas[id] = { n: 0, v: 0 });
        o.n++; o.v += num(r.kpi_vencidas);
      });
      const lista = Object.keys(emp).map((k) => emp[k]).filter((e) => e.contratos || e.recebidoQuit);
      lista.forEach((e) => { e.recebido = Math.round(e.recebido); e.recebidoQuit = Math.round(e.recebidoQuit); e.atraso = Math.round(e.atraso * 100) / 100; });
      est.dados = { lidoEm: Date.now(), em, emp: lista };
      try { localStorage.setItem(CHAVE, JSON.stringify(est.dados)); } catch (e) {}
    } catch (e) {
      est.erro = (e && e.message) || String(e);
    }
    est.carregando = false;
    pintar();
  }

  const recebidoDe = (e) => e.recebido + (est.quitados ? e.recebidoQuit : 0);
  const pctDe = (e) => { const base = recebidoDe(e) + e.atraso; return base > 0 ? e.atraso / base * 100 : null; };

  function htmlAging(faixas, total) {
    const linhas = FAIXAS.map((f) => ({ f, o: faixas[f.id] || { n: 0, v: 0 } }));
    if (faixas.sd && faixas.sd.n) linhas.push({ f: { id: "sd", nome: "Sem data", cor: "#94a3b8" }, o: faixas.sd });
    const maior = Math.max(1, ...linhas.map((x) => x.o.v));
    return `<div class="cb-aging">${linhas.map((x) => `<div class="cb-ag">
        <span class="cb-ag-nome">${esc(x.f.nome)}${x.f.id !== "sd" ? " dias" : ""}</span>
        <span class="cb-ag-barra"><i style="width:${(x.o.v / maior * 100).toFixed(1)}%;background:${x.f.cor}"></i></span>
        <span class="cb-ag-val"><b>${curto(x.o.v)}</b><small>${x.o.n} contrato${x.o.n === 1 ? "" : "s"} · ${pct(total > 0 ? x.o.v / total * 100 : 0)}</small></span>
      </div>`).join("")}</div>`;
  }

  function pintar() {
    const raiz = est.raiz;
    if (!raiz) return;
    const D = est.dados;
    if (!D) {
      raiz.innerHTML = est.erro
        ? `<div class="aviso"><b>Não foi possível carregar</b>${esc(est.erro)}<br><br><button type="button" class="btn" id="cb-atu">Tentar de novo</button></div>`
        : `<div class="carregando"><div class="giro"></div>Somando a carteira dos empreendimentos…</div>`;
      const b = raiz.querySelector("#cb-atu");
      if (b) b.onclick = () => carregar(true);
      return;
    }
    const L = D.emp;
    const atraso = L.reduce((t, e) => t + e.atraso, 0);
    const recebido = L.reduce((t, e) => t + recebidoDe(e), 0);
    const contratos = L.reduce((t, e) => t + e.contratos, 0), inad = L.reduce((t, e) => t + e.inad, 0);
    const pTot = recebido + atraso > 0 ? atraso / (recebido + atraso) * 100 : null;
    const faixas = {};
    L.forEach((e) => Object.keys(e.faixas).forEach((k) => { const o = faixas[k] || (faixas[k] = { n: 0, v: 0 }); o.n += e.faixas[k].n; o.v += e.faixas[k].v; }));
    const ord = L.filter((e) => e.atraso > 0 || e.contratos > 0).slice().sort((a, b) => est.ordem === "valor" ? b.atraso - a.atraso : est.ordem === "nome" ? a.nome.localeCompare(b.nome, "pt-BR") : (pctDe(b) || 0) - (pctDe(a) || 0));
    const maiorPct = Math.max(1, ...ord.map((e) => pctDe(e) || 0));
    const linha = (e) => {
      const ab = est.aberto === e.id, p = pctDe(e);
      return `<div class="m2-item${ab ? " aberto" : ""}">
        <button type="button" class="cb-emp" data-emp="${esc(e.id)}">
          <span class="cb-emp-top"><span><b>${esc(nomeCurto(e.nome))}</b><small>${esc(e.id)} · ${e.inad} de ${e.contratos} contrato${e.contratos === 1 ? "" : "s"} em atraso</small></span><b class="cb-emp-pct ${p >= 5 ? "ruim" : p >= 2 ? "aviso" : ""}">${pct(p)}</b></span>
          <span class="m2-barra"><i class="v" style="width:${((p || 0) / maiorPct * 100).toFixed(1)}%"></i></span>
          <span class="cb-emp-inf"><span>Atraso <b>${curto(e.atraso)}</b></span><span>Recebido <b>${curto(recebidoDe(e))}</b></span></span>
        </button>
        ${ab ? `<div class="m2-det">${e.atraso > 0 ? htmlAging(e.faixas, e.atraso) : `<p class="m2-sub ok">Nenhum contrato em atraso.</p>`}
          <div class="m2-det-lin"><span>Conta</span><b>${curto(e.atraso)} ÷ (${curto(recebidoDe(e))} + ${curto(e.atraso)}) = ${pct(p)}</b></div></div>` : ""}
      </div>`;
    };
    const ordBtn = (k, t) => `<button type="button" class="${est.ordem === k ? "on" : ""}" data-ordem="${k}">${t}</button>`;
    raiz.innerHTML = `<div class="vd-barra"><span>Sienge lido ${D.em ? new Date(D.em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—"}</span><button type="button" id="cb-atu">${est.carregando ? "Somando…" : "Atualizar"}</button></div>
      ${est.erro ? `<p class="cp-erro">${esc(est.erro)}</p>` : ""}
      <div class="card cb-total">
        <small>Total em atraso</small>
        <b class="cb-total-num">${curto(atraso)}</b>
        <div class="cb-pct"><span class="cb-pct-num ${pTot >= 5 ? "ruim" : pTot >= 2 ? "aviso" : ""}">${pct(pTot)}</span><span>da carteira em atraso<br><small>${curto(atraso)} ÷ (${curto(recebido)} recebido + ${curto(atraso)})</small></span></div>
        <div class="m2-kpis tres">
          <div class="m2-kpi"><b>${curto(recebido)}</b><span>Recebido</span></div>
          <div class="m2-kpi ruim"><b>${inad.toLocaleString("pt-BR")}</b><span>Contratos em atraso</span></div>
          <div class="m2-kpi"><b>${pct(contratos ? inad / contratos * 100 : 0)}</b><span>dos ${contratos.toLocaleString("pt-BR")} contratos</span></div>
        </div>
        <label class="cb-quit"><input type="checkbox" id="cb-quit" ${est.quitados ? "checked" : ""}> Somar os contratos quitados no recebido</label>
      </div>
      <div class="card"><div class="vd-tit">Aging do atraso</div>${htmlAging(faixas, atraso)}
        <small class="ob-nota">Dias da parcela vencida mais antiga de cada contrato.</small></div>
      <div class="card m2-lista">
        <div class="m2-lista-tit"><b>% de atraso por empreendimento</b><span>${ord.length}</span></div>
        <div class="cb-ordem">Ordenar: ${ordBtn("pct", "% atraso")}${ordBtn("valor", "Valor")}${ordBtn("nome", "Nome")}</div>
        ${ord.slice(0, est.mostrar).map(linha).join("")}
        ${ord.length > est.mostrar ? `<button type="button" class="mk-mais" id="cb-mais">Mostrar mais (${ord.length - est.mostrar})</button>` : ""}
      </div>
      <details class="rk-regra"><summary>Como a conta é feita</summary>
        Atraso: valor vencido dos contratos inadimplentes, com encargos (mesmo total do Dashboard de inadimplência). Recebido: o que os clientes da carteira já pagaram (contratos em dia e em atraso${est.quitados ? ", mais os quitados" : ""}). % de atraso = atraso ÷ (recebido + atraso). Ex.: recebeu 100 e tem 10 em atraso → 10 ÷ 110 = 9,1%. Distratos ficam de fora. Toque num empreendimento para ver o aging dele.
      </details>`;
    raiz.querySelector("#cb-atu").onclick = () => carregar(true);
    raiz.querySelector("#cb-quit").onchange = (ev) => { est.quitados = ev.target.checked; try { localStorage.setItem(CHAVE_QUIT, est.quitados ? "1" : "0"); } catch (e) {} pintar(); };
    raiz.querySelectorAll("[data-ordem]").forEach((b) => { b.onclick = () => { est.ordem = b.getAttribute("data-ordem"); pintar(); }; });
    raiz.querySelectorAll("[data-emp]").forEach((b) => { b.onclick = () => { const k = b.getAttribute("data-emp"); est.aberto = est.aberto === k ? "" : k; pintar(); }; });
    const mais = raiz.querySelector("#cb-mais"); if (mais) mais.onclick = () => { est.mostrar += 15; pintar(); };
  }

  function abrir(raiz) {
    est.raiz = raiz;
    pintar();
    carregar(false);
  }

  window.IntegraCelularCobranca = { abrir, _est: est, _faixaDe: faixaDe };
})();
