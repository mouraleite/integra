/* 10/12/2026: Contas a receber > Configurações > Taxa de cessão.
   Valor da taxa de cessão de direitos (transferência de titularidade) por ano, em settings/taxa_cessao
   ({ valores: { "2026": 1500 }, por, em }). Reajuste anual em dezembro pelo IPCA acumulado de 12 meses
   (dezembro a novembro), arredondado ao real, valendo de janeiro a dezembro do ano seguinte. Valor cadastrado
   num ano sempre vale no lugar do calculado. A Área do cliente usa a mesma conta (api/_lib/cliente.js, taxaDoAno). */
(function () {
  const CHAVE = "taxa_cessao";
  const brl = (v) => "R$ " + Math.round(Number(v) || 0).toLocaleString("pt-BR") + ",00";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // IPCA acumulado de dezembro de (ano − 1) a novembro de ano: base do reajuste que vale em (ano + 1).
  function ipca12(taxas, ano) {
    let mult = 1;
    for (let i = 0; i < 12; i++) {
      const m = i === 0 ? 12 : i, a = i === 0 ? ano - 1 : ano;
      const k = a + "-" + String(m).padStart(2, "0");
      if (taxas[k] === undefined) return null;
      mult *= 1 + taxas[k] / 100;
    }
    return Math.round((mult - 1) * 10000) / 100;
  }

  const App = {
    cfg: { valores: {} },
    taxas: {},
    carregado: false,

    async carregar() {
      try {
        if (window.DadosNucleo && typeof DadosNucleo.lerSetting === "function") {
          const snap = await DadosNucleo.lerSetting(CHAVE);
          if (snap && snap.exists && snap.exists()) this.cfg = Object.assign({ valores: {} }, snap.data() || {});
        }
      } catch (e) { console.warn("[Taxa de cessão]", e); }
      try {
        const ini = "01/01/" + (new Date().getFullYear() - 6);
        const r = await fetch("/api/bcb-sgs?code=433&dataInicial=" + encodeURIComponent(ini));
        const L = r.ok ? await r.json() : [];
        this.taxas = {};
        (Array.isArray(L) ? L : []).forEach((x) => { const p = String(x.data || "").split("/"); const v = parseFloat(x.valor); if (p.length === 3 && Number.isFinite(v)) this.taxas[p[2] + "-" + p[1]] = v; });
      } catch (e) { this.taxas = {}; }
      this.carregado = true;
    },

    // Linha por ano: do primeiro ano cadastrado até o ano que vem.
    linhas() {
      const val = this.cfg.valores || {};
      const anoAtual = new Date().getFullYear();
      const anos = Object.keys(val).map(Number).filter((a) => Number(val[a]) > 0);
      const ini = anos.length ? Math.min(...anos) : anoAtual;
      const out = [];
      let anterior = null;
      for (let a = ini; a <= Math.max(anoAtual + 1, ini); a++) {
        const cad = Number(val[a]) > 0 ? Math.round(Number(val[a])) : null;
        let calc = null, ipca = null, semIpca = false;
        if (anterior != null) {
          ipca = ipca12(this.taxas, a - 1);
          if (ipca == null) semIpca = true; else calc = Math.round(anterior * (1 + ipca / 100));
        }
        const vigente = cad != null ? cad : calc != null ? calc : anterior;
        out.push({ ano: a, cad, calc, ipca, semIpca, vigente });
        anterior = vigente;
      }
      return out;
    },

    podeEditar() {
      return typeof window.hasFinCrAction !== "function" || window.hasFinCrAction("regras_cobranca", "editar");
    },

    async render() {
      const box = document.getElementById("taxa-cessao-box");
      if (!box) return;
      if (!this.carregado) { box.innerHTML = `<p class="hon-internos-intro">Carregando…</p>`; await this.carregar(); }
      const anoAtual = new Date().getFullYear();
      const ed = this.podeEditar();
      const L = this.linhas();
      box.innerHTML = `
        <p class="hon-internos-intro">Taxa da cessão de direitos (transferência de titularidade). Todo mês de dezembro o valor é reajustado pelo IPCA acumulado de 12 meses (dezembro a novembro) e vale de janeiro a dezembro do ano seguinte, sempre arredondado ao real. Se você cadastrar um valor num ano, ele vale no lugar do calculado. A Área do cliente mostra o valor vigente.</p>
        <section class="alcada-card hon-internos-card">
          <table class="tabela-simples" style="width:100%;border-collapse:collapse;font-size:.9rem">
            <thead><tr style="text-align:left;color:#64748b"><th style="padding:8px">Ano</th><th style="padding:8px">IPCA do reajuste</th><th style="padding:8px">Calculado</th><th style="padding:8px">Valor cadastrado</th><th style="padding:8px">Vigente</th></tr></thead>
            <tbody>${L.map((l) => `<tr style="border-top:1px solid #e5e7eb;${l.ano === anoAtual ? "background:#f0fdf4;" : ""}">
              <td style="padding:8px"><b>${l.ano}</b>${l.ano === anoAtual ? ' <small style="color:#15803d">(ano atual)</small>' : ""}</td>
              <td style="padding:8px">${l.ipca != null ? l.ipca.toFixed(2).replace(".", ",") + "%" : l.semIpca ? '<small style="color:#b45309">IPCA de nov/' + (l.ano - 1) + " ainda não saiu</small>" : "—"}</td>
              <td style="padding:8px">${l.calc != null ? brl(l.calc) : "—"}</td>
              <td style="padding:8px"><input type="number" min="0" step="1" data-ano="${l.ano}" value="${l.cad != null ? l.cad : ""}" placeholder="—" style="width:130px" ${ed ? "" : "disabled"}></td>
              <td style="padding:8px"><b>${l.vigente != null ? brl(l.vigente) : "—"}</b></td></tr>`).join("")}</tbody>
          </table>
          ${ed ? `<div style="display:flex;gap:8px;align-items:center;margin-top:12px"><input type="number" id="taxa-cessao-novo-ano" min="2000" max="2100" placeholder="Outro ano" style="width:120px"><button type="button" class="btn btn-outline btn-sm" id="taxa-cessao-add">Adicionar ano</button><button type="button" class="btn btn-primary btn-sm" id="taxa-cessao-salvar" style="margin-left:auto">Salvar</button></div>` : ""}
        </section>
        <p id="taxa-cessao-status" class="hon-internos-status">${this.cfg.em ? "Salvo" + (this.cfg.por ? " por " + esc(this.cfg.por) : "") + " em " + new Date(this.cfg.em).toLocaleString("pt-BR") + "." : ""}</p>`;
      const add = document.getElementById("taxa-cessao-add");
      if (add) add.onclick = () => {
        const a = Number(document.getElementById("taxa-cessao-novo-ano").value);
        if (!(a >= 2000 && a <= 2100)) return alert("Informe o ano.");
        const v = prompt("Valor da taxa de cessão em " + a + " (em reais, sem centavos):");
        if (v == null) return;
        const n = Math.round(Number(String(v).replace(/\./g, "").replace(",", ".")));
        if (!(n > 0)) return alert("Valor inválido.");
        this.cfg.valores = Object.assign({}, this.cfg.valores, { [a]: n });
        this.render();
      };
      const salvar = document.getElementById("taxa-cessao-salvar");
      if (salvar) salvar.onclick = () => this.salvar();
    },

    async salvar() {
      const valores = {};
      document.querySelectorAll("#taxa-cessao-box input[data-ano]").forEach((i) => {
        const n = Math.round(Number(i.value));
        if (n > 0) valores[i.getAttribute("data-ano")] = n;
      });
      Object.keys(this.cfg.valores || {}).forEach((a) => { if (!document.querySelector(`#taxa-cessao-box input[data-ano="${a}"]`) && Number(this.cfg.valores[a]) > 0) valores[a] = Math.round(this.cfg.valores[a]); });
      const u = (window.AppState && AppState.currentUser) || {};
      const novo = { valores, por: u.name || u.nome || u.email || "", em: new Date().toISOString() };
      const st = document.getElementById("taxa-cessao-status");
      try {
        if (!window.DadosNucleo || typeof DadosNucleo.gravarSetting !== "function") throw new Error("Banco indisponível.");
        await DadosNucleo.gravarSetting(CHAVE, novo);
        this.cfg = novo;
        await this.render();
      } catch (e) {
        if (st) st.textContent = "Não foi possível salvar: " + (e.message || e);
      }
    }
  };

  window.TaxaCessao = App;
})();
