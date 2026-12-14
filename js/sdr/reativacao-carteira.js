/* SDR › Reativação de carteira (14/12/2026).
   O SDR escolhe um empreendimento com lotes disponíveis hoje, um raio em km e a faixa de score, e o Integra traz os
   clientes que já compraram da Moura Leite e moram nas cidades dentro desse raio: são os clientes em potencial
   para aquele produto.
   - Localização: pela cidade do endereço do cliente no Sienge (centro da cidade, geocodificado uma vez e guardado
     em settings/sdr_cidades_geo). A distância é em linha reta entre a cidade do cliente e a cidade do empreendimento.
   - Score e veredito: a mesma conta da Black list (BlackListApp.diagnosticoRapido), com o mesmo cache de 7 dias por
     cidade (settings/black_list_cidade_*). Quem já foi consultado lá aparece na hora; o resto é consultado no Sienge.
   - Nunca entra quem é "Não vender" (black list, sub judice, atraso hoje, score abaixo de 450). */
(function () {
  const ROOT = "sdr-reativacao-root";
  const CH_REGRAS = "integra-sdr-reativacao-regras-v1";
  const GEO = "sdr_cidades_geo";
  const BL = () => window.BlackListApp;
  const U = () => (BL() && BL().util) || {};
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (x) => String(x || "").toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
  const toast = (t, tipo) => (U().toast ? U().toast(t, tipo) : alert(t));
  const km = (a, b) => {
    const R = 6371, rad = (g) => g * Math.PI / 180;
    const dLa = rad(b[0] - a[0]), dLo = rad(b[1] - a[1]);
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  const UFS = { AC: "Acre", AL: "Alagoas", AP: "Amapá", AM: "Amazonas", BA: "Bahia", CE: "Ceará", DF: "Distrito Federal", ES: "Espírito Santo", GO: "Goiás", MA: "Maranhão", MT: "Mato Grosso", MS: "Mato Grosso do Sul", MG: "Minas Gerais", PA: "Pará", PB: "Paraíba", PR: "Paraná", PE: "Pernambuco", PI: "Piauí", RJ: "Rio de Janeiro", RN: "Rio Grande do Norte", RS: "Rio Grande do Sul", RO: "Rondônia", RR: "Roraima", SC: "Santa Catarina", SP: "São Paulo", SE: "Sergipe", TO: "Tocantins" };
  const fone = (p) => {
    const l = Array.isArray(p) ? p : [];
    const ok = l.find((x) => x && (x.main === true || x.main === "true")) || l[0];
    const n = ok ? String(ok.number || ok.phoneNumber || ok.phone || "").replace(/\D/g, "") : "";
    if (!n) return "";
    const d = n.length > 11 ? n.slice(-11) : n;
    return d.length === 11 ? d.replace(/(\d{2})(\d{5})(\d{4})/, "($1) $2-$3") : d.length === 10 ? d.replace(/(\d{2})(\d{4})(\d{4})/, "($1) $2-$3") : d;
  };

  const CSS = `
#${ROOT} { display: flex; flex-direction: column; gap: 14px; }
#${ROOT} .rc-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px 18px; box-shadow: 0 1px 3px rgba(15,23,42,.05); }
#${ROOT} .rc-card h3 { margin: 0 0 4px; font-size: 1rem; color: #105436; display: flex; align-items: center; gap: 8px; }
#${ROOT} .rc-card h3 b { display: inline-flex; width: 22px; height: 22px; border-radius: 50%; background: #105436; color: #fff; font-size: .75rem; align-items: center; justify-content: center; }
#${ROOT} .rc-sub { color: #64748b; font-size: .82rem; margin: 0 0 12px; }
#${ROOT} .rc-grid { display: grid; grid-template-columns: minmax(280px, 1.2fr) repeat(2, minmax(220px, 1fr)); gap: 18px; align-items: end; }
#${ROOT} .rc-campo label { display: block; font-weight: 700; font-size: .82rem; color: #334155; margin-bottom: 6px; }
#${ROOT} .rc-campo .rc-val { float: right; color: #105436; font-weight: 800; }
#${ROOT} .rc-campo input[type=range] { width: 100%; accent-color: #105436; }
#${ROOT} .rc-escala { display: flex; justify-content: space-between; color: #94a3b8; font-size: .7rem; }
#${ROOT} .rc-chips { display: flex; gap: 6px; flex-wrap: wrap; }
#${ROOT} .rc-chip { border: 1px solid #cbd5e1; background: #fff; border-radius: 999px; padding: 5px 12px; font-size: .8rem; cursor: pointer; color: #334155; }
#${ROOT} .rc-chip.on { background: #105436; border-color: #105436; color: #fff; }
#${ROOT} .rc-acoes { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-top: 14px; }
#${ROOT} .rc-kpis { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
#${ROOT} .rc-kpi { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 12px; }
#${ROOT} .rc-kpi span { display: block; font-size: .72rem; color: #64748b; text-transform: uppercase; font-weight: 700; letter-spacing: .02em; }
#${ROOT} .rc-kpi strong { font-size: 1.35rem; color: #105436; }
#${ROOT} .rc-hero { background: linear-gradient(135deg, #105436, #1b8253); color: #fff; border-radius: 12px; padding: 16px 18px; display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; align-items: center; }
#${ROOT} .rc-hero h2 { margin: 0; font-size: 1.15rem; }
#${ROOT} .rc-hero p { margin: 4px 0 0; opacity: .9; font-size: .85rem; }
#${ROOT} .rc-hero .rc-n { font-size: 2rem; font-weight: 800; line-height: 1; text-align: right; }
#${ROOT} .rc-hero .rc-n small { display: block; font-size: .75rem; font-weight: 600; opacity: .85; }
#${ROOT} .rc-cids { display: flex; gap: 6px; flex-wrap: wrap; }
#${ROOT} .rc-cid { background: #f1f5f9; border-radius: 8px; padding: 4px 9px; font-size: .78rem; color: #334155; }
#${ROOT} .rc-cid.ok { background: #e8f5ee; color: #105436; }
#${ROOT} .rc-cid.run { background: #fff7ed; color: #b45309; }
#${ROOT} .rc-bar { font-family: monospace; letter-spacing: -1px; }
#${ROOT} .rc-nome { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#${ROOT} .rc-nome small { display: block; color: #64748b; font-size: .74rem; }
#${ROOT} .rc-vazio { color: #64748b; padding: 14px; text-align: center; }
#${ROOT} .rc-aviso { background: #fffbeb; border: 1px solid #fde68a; color: #92400e; border-radius: 10px; padding: 9px 12px; font-size: .82rem; }
@media (max-width: 1100px) { #${ROOT} .rc-grid { grid-template-columns: 1fr; } #${ROOT} .rc-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
`;

  const App = {
    emps: null, empsErro: "", cidades: null, geo: null,
    regras: { emp: "", raio: 50, scMin: 650, scMax: 1000, publico: "todos" },
    rodando: false, cancelar: false, rel: null, alvo: null, prog: { cid: 0, cids: 0, feitos: 0, total: 0, atual: "" },

    raiz() { return document.getElementById(ROOT); },
    lerRegras() { try { const g = JSON.parse(localStorage.getItem(CH_REGRAS) || "null"); if (g) Object.assign(this.regras, g); } catch (e) {} },
    salvarRegras() { try { localStorage.setItem(CH_REGRAS, JSON.stringify(this.regras)); } catch (e) {} },

    /* Empreendimentos com lote disponível hoje (mesma regra da Home: D sem contrato, sem área bruta). */
    async carregarEmps() {
      const por = {};
      for (let de = 0; de < 40000; de += 1000) {
        const r = await window.sb.from("estoque_comercial").select("enterprise_name, enterprise_id, commercial_stock, area, rel_fin, quitado").order("id").range(de, de + 999);
        if (r.error) throw r.error;
        (r.data || []).forEach((l) => {
          if ((Number(l.area) || 0) >= 20000) return;
          const raw = String(l.commercial_stock || "").trim().toUpperCase();
          const rel = String(l.rel_fin || "").toLowerCase();
          const vendido = l.quitado === true || ["quitado", "adimplente", "inadimplente"].includes(rel) || raw === "T" || raw === "O";
          const id = String(l.enterprise_id || "");
          if (!id) return;
          const e = por[id] || (por[id] = { id, nome: String(l.enterprise_name || id).replace(/\s+/g, " ").trim(), d: 0, total: 0 });
          e.total++;
          if (!vendido && raw === "D") e.d++;
        });
        if (!r.data || r.data.length < 1000) break;
      }
      this.emps = Object.values(por).filter((e) => e.d > 0).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    },
    cidadeDoEmp(e) {
      const p = String((e && e.nome) || "").split(" - ");
      return p.length > 1 ? p[0].trim() : "";
    },

    /* Cidades dos clientes (cidade + UF do 1º endereço) com a contagem. */
    async carregarCidades() {
      const cont = {};
      const h = await window.sb.from("sienge_customers").select("id", { count: "exact", head: true });
      const total = Math.min(60000, (h && h.count) || 60000), pags = [];
      for (let de = 0; de < total; de += 1000) pags.push(de);
      const ler = async (de) => {
        const r = await window.sb.from("sienge_customers").select("cidade:addresses->0->>city, uf:addresses->0->>state").order("id").range(de, de + 999);
        if (r.error) throw r.error;
        (r.data || []).forEach((x) => { const c = norm(x.cidade); if (!c) return; const k = c + "|" + norm(x.uf).slice(0, 2); cont[k] = (cont[k] || 0) + 1; });
      };
      for (let i = 0; i < pags.length; i += 6) await Promise.all(pags.slice(i, i + 6).map(ler));
      this.cidades = Object.keys(cont).map((k) => ({ k, c: k.split("|")[0], uf: k.split("|")[1], n: cont[k] }));
    },

    /* Centro de cada cidade (Open-Meteo), guardado para todos em settings/sdr_cidades_geo. */
    async lerGeo() {
      if (this.geo) return this.geo;
      try { const s = await DadosNucleo.lerSetting(GEO); const d = s && s.exists && s.exists() && s.data(); this.geo = (d && d.cidades) || {}; } catch (e) { this.geo = {}; }
      return this.geo;
    },
    async geocodificar(cidade, uf) {
      const r = await fetch("https://geocoding-api.open-meteo.com/v1/search?count=10&language=pt&countryCode=BR&name=" + encodeURIComponent(cidade));
      if (!r.ok) throw new Error("HTTP " + r.status);
      const j = await r.json();
      const lst = ((j && j.results) || []).filter((x) => norm(x.name) === norm(cidade));
      const est = UFS[uf] ? norm(UFS[uf]) : "";
      const g = (est && lst.find((x) => norm(x.admin1) === est)) || lst.find((x) => /PAULO/.test(norm(x.admin1))) || lst[0];
      return g ? [Math.round(g.latitude * 1e4) / 1e4, Math.round(g.longitude * 1e4) / 1e4] : null;
    },
    async garantirGeo(chaves, aoAndar) {
      const geo = await this.lerGeo();
      const falta = chaves.filter((k) => !(k in geo));
      if (!falta.length) return geo;
      let i = 0, feitos = 0;
      const trab = async () => {
        while (i < falta.length) {
          const k = falta[i++];
          const [c, uf] = k.split("|");
          try { geo[k] = await this.geocodificar(c, uf); } catch (e) { /* tenta de novo na próxima vez */ }
          feitos++; if (aoAndar) aoAndar(feitos, falta.length);
        }
      };
      await Promise.all([trab(), trab(), trab(), trab()]);
      try { await DadosNucleo.gravarSetting(GEO, { cidades: geo, em: new Date().toISOString() }); } catch (e) { console.warn("[Reativação] geo", e); }
      return geo;
    },

    empAtual() { return (this.emps || []).find((e) => e.id === this.regras.emp) || null; },

    /* Busca: cidades no raio → clientes que já compraram → score (cache da Black list ou Sienge). */
    async buscar() {
      if (this.rodando) return;
      const B = BL();
      if (!B || typeof B.diagnosticoRapido !== "function") return toast("A Black list ainda não carregou. Atualize a página.", "error");
      const e = this.empAtual();
      if (!e) return toast("Escolha um empreendimento.", "error");
      const cidEmp = this.cidadeDoEmp(e);
      if (!cidEmp) return toast("Não achei a cidade do empreendimento pelo nome (" + e.nome + ").", "error");
      this.salvarRegras();
      this.rodando = true; this.cancelar = false; this.rel = []; this.alvo = null;
      this.prog = { cid: 0, cids: 0, feitos: 0, total: 0, atual: "Localizando as cidades…" };
      this.render();
      try {
        if (!B.lista || !B.lista.em) { try { await B.carregarLista(); } catch (x) {} }
        if (!this.cidades) { this.prog.atual = "Lendo as cidades dos clientes…"; this.pintarProg(); await this.carregarCidades(); }
        const kEmp = norm(cidEmp) + "|SP";
        const geo = await this.garantirGeo([kEmp].concat(this.cidades.map((x) => x.k)), (f, t) => { this.prog.atual = "Localizando as cidades no mapa (" + f + " de " + t + ", só na primeira vez)…"; this.pintarProg(); });
        const centro = geo[kEmp];
        if (!centro) throw new Error("não localizei a cidade " + cidEmp + " no mapa");
        const raio = Number(this.regras.raio) || 50;
        const cids = this.cidades.filter((x) => geo[x.k]).map((x) => Object.assign({}, x, { km: km(centro, geo[x.k]) }))
          .filter((x) => x.km <= raio).sort((a, b) => a.km - b.km);
        const semGeo = this.cidades.filter((x) => !geo[x.k]).length;
        this.alvo = { emp: e, cidade: cidEmp, raio, cids, semGeo };
        this.prog.cids = cids.length;
        for (const cx of cids) {
          if (this.cancelar) break;
          cx.st = "run"; this.prog.cid++; this.prog.atual = cx.c + " (" + Math.round(cx.km) + " km)";
          this.render();
          await this.processarCidade(cx);
          cx.st = "ok";
        }
      } catch (err) { toast("Não consegui buscar: " + (err.message || err), "error"); }
      this.rodando = false;
      this.render();
    },

    async processarCidade(cx) {
      const B = BL(), u = U();
      const pad = "%" + cx.c.replace(/[AEIOUC]/g, "_") + "%";
      const clientes = [];
      for (let de = 0; de < 60000; de += 1000) {
        const r = await window.sb.from("sienge_customers").select("id, name, cpf, cnpj, is_subjudice, phones, cidade:addresses->0->>city, uf:addresses->0->>state").ilike("addresses->0->>city", pad).order("id").range(de, de + 999);
        if (r.error) throw r.error;
        (r.data || []).forEach((x) => { if (norm(x.cidade) === cx.c && norm(x.uf).slice(0, 2) === cx.uf) clientes.push(x); });
        if (!r.data || r.data.length < 1000) break;
      }
      const E = {};
      const ids = clientes.map((x) => String(x.id));
      for (let i = 0; i < ids.length; i += 300) {
        const r = await window.sb.from("estoque_comercial").select("customer_id, kpi_vencidas, rel_fin, quitado").in("customer_id", ids.slice(i, i + 300)).limit(5000);
        if (r.error) throw r.error;
        (r.data || []).forEach((l) => {
          const k = E[String(l.customer_id)] || (E[String(l.customer_id)] = { q: 0, a: 0, v: 0, d: 0 });
          const rf = String(l.rel_fin || "");
          if (/distrat/i.test(rf)) k.d++;
          else if (l.quitado === true || /quitado/i.test(rf)) k.q++;
          else if (Number(l.kpi_vencidas) > 0) k.v++;
          else k.a++;
        });
      }
      const salvo = await B.lerCacheCidade(cx.c);
      const lim = Date.now() - 7 * 864e5;
      const fila = [];
      clientes.forEach((x) => {
        const id = String(x.id), e = E[id];
        if (!e) return; // só quem já comprou
        // Não vender direto: fica de fora sem consultar o Sienge.
        if (B.naLista(id) || x.is_subjudice || e.v) return;
        const row = { id, name: x.name, cpf: x.cpf, cnpj: x.cnpj, fone: fone(x.phones), cidade: cx.c, uf: cx.uf, km: cx.km, quitados: e.q, emDia: e.a, atraso: e.v, distratos: e.d };
        const s = salvo[id];
        if (s && s.t >= lim && s.nv && s.nv !== "?") { Object.assign(row, B.deCache(s)); this.rel.push(row); return; }
        row.nivel = "?"; this.rel.push(row); fila.push(row);
      });
      this.prog.total += fila.length;
      this.renderSemFoco();
      const novos = Object.assign({}, salvo);
      let i = 0, mudou = 0;
      const trab = async () => {
        while (i < fila.length && !this.cancelar) {
          const row = fila[i++];
          try {
            const d = await B.diagnosticoRapido(row.id);
            if (u.guardarScore) u.guardarScore(row.id, row.name, d.score, d.nivel);
            Object.assign(row, d);
            if (d.nivel && d.nivel !== "?") { novos[row.id] = B.paraCache(d); mudou++; }
          } catch (e) { row.erro = String(e.message || e); }
          this.prog.feitos++;
          if (this.prog.feitos % 8 === 0) this.renderSemFoco(); else this.pintarProg();
        }
      };
      await Promise.all([trab(), trab(), trab(), trab(), trab()]);
      if (mudou) await B.salvarCacheCidade(cx.c, novos);
    },

    /* Filtro das regras sobre o que já foi consultado (mexer na régua não consulta de novo). */
    filtrados() {
      const g = this.regras;
      return (this.rel || []).filter((x) => {
        if (x.nivel === "nao") return false;
        if (x.km > g.raio) return false;
        if (g.publico === "quitaram" && !(x.quitados > 0)) return false;
        if (g.publico === "emdia" && !(x.emDia > 0)) return false;
        if (g.publico === "semlote" && (x.emDia > 0 || x.atraso > 0)) return false;
        if (x.nivel === "?") return false;
        if (x.score == null) return false;
        return x.score >= g.scMin && x.score <= g.scMax;
      }).sort((a, b) => (b.score - a.score) || (a.km - b.km));
    },

    exportar() {
      if (typeof XLSX === "undefined") return toast("A exportação para Excel não carregou. Atualize a página.", "error");
      const u = U(), L = this.filtrados(), a = this.alvo || {};
      if (!L.length) return;
      const linhas = L.map((x) => ({ Cliente: x.name, "CPF/CNPJ": u.doc ? u.doc(x) : "", Telefone: x.fone || "", Cidade: x.cidade + (x.uf ? "/" + x.uf : ""), "Distância (km)": Math.round(x.km),
        "Score interno ML": x.score, Faixa: x.faixa && x.faixa.nome ? x.faixa.nome : (u.faixaSc && u.faixaSc(x.score) ? u.faixaSc(x.score).nome : ""), Veredito: x.veredito || "",
        Histórico: u.lotesTxt ? u.lotesTxt(x) : "", Observações: (x.obs || []).concat(x.pendencias || []).join(" | ") }));
      const ws = XLSX.utils.json_to_sheet(linhas, { origin: "A3" });
      XLSX.utils.sheet_add_aoa(ws, [["Reativação de carteira · " + ((a.emp && a.emp.nome) || "") + " · raio de " + this.regras.raio + " km · score " + this.regras.scMin + " a " + this.regras.scMax + " · " + new Date().toLocaleDateString("pt-BR")]], { origin: "A1" });
      ws["!cols"] = [34, 18, 16, 22, 12, 12, 12, 16, 30, 50].map((w) => ({ wch: w }));
      ws["!autofilter"] = { ref: "A3:J" + (L.length + 3) };
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Reativação");
      XLSX.writeFile(wb, "Reativacao-carteira-" + String((a.emp && a.emp.nome) || "").replace(/[^\w]+/g, "-").slice(0, 40) + "-" + new Date().toISOString().slice(0, 10) + ".xlsx");
    },

    diagnostico(id) {
      const x = (this.rel || []).find((r) => r.id === String(id));
      const B = BL();
      if (!x || !B) return;
      if (typeof window.switchTab === "function") window.switchTab("comercial-black-list", "Black list");
      setTimeout(() => { B.aba = "cliente"; B.abrir({ id: x.id, name: x.name, cpf: x.cpf, cnpj: x.cnpj }); }, 300);
    },

    pintarProg() {
      const u = U(), p = this.prog;
      if (!u.progresso) return;
      const pct = p.total ? (p.feitos / p.total) * 100 : (p.cids ? (p.cid / p.cids) * 100 : 8);
      u.progresso("rc-load", "Cidade " + p.cid + " de " + (p.cids || "?") + " · " + p.atual + (p.total ? " · Sienge " + p.feitos + " de " + p.total + " clientes" : ""), pct);
    },
    renderSemFoco() {
      const a = document.activeElement;
      if (a && a.closest && a.closest("#" + ROOT) && /INPUT|SELECT/.test(a.tagName)) { this.pintarProg(); return; }
      this.render();
    },

    render() {
      const r = this.raiz(); if (!r) return;
      const u = U(), g = this.regras;
      if (!document.getElementById("rc-css")) { const st = document.createElement("style"); st.id = "rc-css"; st.textContent = CSS; document.head.appendChild(st); }
      const emps = this.emps;
      const e = this.empAtual();
      const L = this.rel ? this.filtrados() : [];
      const a = this.alvo;
      const aguard = (this.rel || []).filter((x) => x.nivel === "?").length;
      const cor = u.COR || {};
      const linha = (x) => {
        const c = cor[x.nivel] || ["#334155", "#f8fafc", ""];
        const f = u.faixaSc ? u.faixaSc(x.score) : null;
        return `<tr class="is-clicavel" onclick="SdrReativacaoApp.diagnostico('${esc(x.id)}')" title="Abrir o diagnóstico na Black list">
          <td><div class="rc-nome" title="${esc(x.name)}">${esc(x.name)}<small>${esc(u.doc ? u.doc(x) : "")}</small></div></td>
          <td>${esc(x.fone || "—")}</td>
          <td>${esc(x.cidade)}${x.uf ? "/" + esc(x.uf) : ""}</td>
          <td class="is-right">${Math.round(x.km)} km</td>
          <td><b>${esc(x.score)}</b> <span class="rc-bar" style="color:${f ? f.cor : "#334155"}">${esc(u.barraSc ? u.barraSc(x.score) : "")}</span></td>
          <td><span style="color:${c[0]};font-weight:700;">${c[2] || ""} ${esc(x.veredito || "")}</span></td>
          <td title="${esc((x.obs || []).concat(x.pendencias || []).join(" · "))}">${esc(u.lotesTxt ? u.lotesTxt(x) : "")}</td></tr>`;
      };
      r.innerHTML = `
        <div class="rc-card">
          <h3>Reativação de carteira</h3>
          <p class="rc-sub">Escolha um empreendimento com lotes disponíveis e o raio: o Integra traz os clientes que já compraram da Moura Leite, moram na região e têm o score na faixa escolhida. Quem está na black list, no sub judice ou com atraso hoje nunca entra.</p>
          <div class="rc-grid">
            <div class="rc-campo"><label for="rc-emp">1. Empreendimento com estoque</label>
              ${emps === null ? `<div class="rc-sub">Carregando os empreendimentos…</div>` : this.empsErro ? `<div class="rc-aviso">${esc(this.empsErro)}</div>`
                : `<select id="rc-emp" class="form-control"><option value="">Escolha…</option>${emps.map((x) => `<option value="${esc(x.id)}"${x.id === g.emp ? " selected" : ""}>${esc(x.nome)} · ${x.d} disponíve${x.d === 1 ? "l" : "is"}</option>`).join("")}</select>`}
              ${e ? `<div class="rc-sub" style="margin:6px 0 0;">Cidade: <b>${esc(this.cidadeDoEmp(e) || "não identificada")}</b> · ${e.d} lote(s) disponível(is) de ${e.total}</div>` : ""}</div>
            <div class="rc-campo"><label for="rc-raio">2. Raio <span class="rc-val" id="rc-raio-v">${g.raio} km</span></label>
              <input type="range" id="rc-raio" min="5" max="300" step="5" value="${g.raio}"><div class="rc-escala"><span>5 km</span><span>300 km</span></div></div>
            <div class="rc-campo"><label>3. Score interno ML <span class="rc-val" id="rc-sc-v">${g.scMin} a ${g.scMax}</span></label>
              <input type="range" id="rc-scmin" min="0" max="1000" step="10" value="${g.scMin}" title="Score mínimo">
              <input type="range" id="rc-scmax" min="0" max="1000" step="10" value="${g.scMax}" title="Score máximo"><div class="rc-escala"><span>mínimo / máximo</span><span>0 a 1000</span></div></div>
          </div>
          <div class="rc-acoes">
            <span class="rc-sub" style="margin:0;">Quem:</span>
            <div class="rc-chips">${[["todos", "Todos com histórico"], ["quitaram", "Já quitaram"], ["emdia", "Com lote em dia"], ["semlote", "Sem lote ativo hoje"]].map(([k, n]) => `<button type="button" class="rc-chip${g.publico === k ? " on" : ""}" data-pub="${k}">${n}</button>`).join("")}</div>
            <span style="flex:1"></span>
            ${this.rodando ? `<button type="button" class="btn btn-outline" id="rc-parar">Parar</button>` : ""}
            <button type="button" class="btn btn-primary" id="rc-buscar" ${this.rodando || !e ? "disabled" : ""}>🔎 Buscar clientes na região</button>
          </div>
        </div>
        ${this.rodando ? (u.carregando ? u.carregando("rc-load", "Preparando…", 6) : "") : ""}
        ${a ? `
        <div class="rc-hero"><div><h2>${esc(a.emp.nome)}</h2><p>Clientes em até ${g.raio} km de ${esc(a.cidade)} · score ${g.scMin} a ${g.scMax}${aguard ? " · " + aguard + " ainda sendo consultados no Sienge" : ""}</p></div>
          <div class="rc-n">${L.length}<small>clientes em potencial</small></div></div>
        <div class="rc-kpis">
          <div class="rc-kpi"><span>Cidades no raio</span><strong>${a.cids.filter((x) => x.km <= g.raio).length}</strong></div>
          <div class="rc-kpi"><span>Já compraram (região)</span><strong>${(this.rel || []).filter((x) => x.km <= g.raio).length}</strong></div>
          <div class="rc-kpi"><span>Pode vender</span><strong>${L.filter((x) => x.nivel === "sim").length}</strong></div>
          <div class="rc-kpi"><span>Cautela</span><strong>${L.filter((x) => x.nivel === "cautela").length}</strong></div>
          <div class="rc-kpi"><span>Já quitaram</span><strong>${L.filter((x) => x.quitados > 0).length}</strong></div>
        </div>
        <div class="rc-card"><h3>Cidades no raio</h3>
          ${a.cids.length ? `<div class="rc-cids">${a.cids.filter((x) => x.km <= g.raio).map((x) => `<span class="rc-cid ${x.st || ""}">${esc(x.c)} · ${Math.round(x.km)} km</span>`).join("")}</div>` : `<div class="rc-vazio">Nenhuma cidade de cliente dentro de ${g.raio} km. Aumente o raio.</div>`}
          ${a.semGeo ? `<p class="rc-sub" style="margin:8px 0 0;">${a.semGeo} cidade(s) de clientes não foram localizadas no mapa e ficaram de fora.</p>` : ""}
          ${a.raio < g.raio ? `<div class="rc-aviso" style="margin-top:8px;">O raio aumentou depois da busca: toque em Buscar de novo para incluir as cidades novas.</div>` : ""}</div>
        <div class="rc-card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
            <h3 style="margin:0;">Clientes em potencial (${L.length})</h3>
            <button type="button" class="btn btn-outline" id="rc-excel" ${L.length ? "" : "disabled"}>⬇ Exportar para Excel</button></div>
          ${L.length ? `<div class="cc-scroll"><table class="cc-table">
            <colgroup><col style="width:26%"><col style="width:12%"><col style="width:14%"><col style="width:8%"><col style="width:16%"><col style="width:10%"><col style="width:14%"></colgroup>
            <thead><tr><th>Cliente</th><th>Telefone</th><th>Cidade</th><th class="is-right">Distância</th><th>Score ML</th><th>Veredito</th><th>Histórico</th></tr></thead>
            <tbody>${L.slice(0, 500).map(linha).join("")}</tbody></table></div>${L.length > 500 ? `<p class="rc-sub">Mostrando 500 de ${L.length}: o Excel leva todos.</p>` : ""}`
            : `<div class="rc-vazio">${this.rodando ? "Consultando…" : "Nenhum cliente nessa faixa de score e raio. Ajuste as réguas."}</div>`}
        </div>` : ""}`;
      this.ligar();
      if (this.rodando) this.pintarProg();
    },

    ligar() {
      const r = this.raiz(); if (!r) return;
      const g = this.regras;
      const sel = r.querySelector("#rc-emp");
      if (sel) sel.onchange = () => { g.emp = sel.value; this.salvarRegras(); this.render(); };
      const raio = r.querySelector("#rc-raio");
      if (raio) {
        raio.oninput = () => { r.querySelector("#rc-raio-v").textContent = raio.value + " km"; };
        raio.onchange = () => { g.raio = Number(raio.value); this.salvarRegras(); this.render(); };
      }
      const mn = r.querySelector("#rc-scmin"), mx = r.querySelector("#rc-scmax");
      const sc = () => { let a = Number(mn.value), b = Number(mx.value); if (a > b) [a, b] = [b, a]; return [a, b]; };
      if (mn && mx) {
        const vivo = () => { const [a, b] = sc(); r.querySelector("#rc-sc-v").textContent = a + " a " + b; };
        mn.oninput = vivo; mx.oninput = vivo;
        mn.onchange = mx.onchange = () => { const [a, b] = sc(); g.scMin = a; g.scMax = b; this.salvarRegras(); this.render(); };
      }
      r.querySelectorAll("[data-pub]").forEach((b) => { b.onclick = () => { g.publico = b.dataset.pub; this.salvarRegras(); this.render(); }; });
      const bb = r.querySelector("#rc-buscar"); if (bb) bb.onclick = () => this.buscar();
      const bp = r.querySelector("#rc-parar"); if (bp) bp.onclick = () => { this.cancelar = true; bp.disabled = true; bp.textContent = "Parando…"; };
      const bx = r.querySelector("#rc-excel"); if (bx) bx.onclick = () => this.exportar();
    },

    async init() {
      if (!this.raiz()) return;
      this.lerRegras();
      this.render();
      if (this.emps === null || this.empsErro) {
        this.empsErro = "";
        try { await this.carregarEmps(); } catch (e) { this.emps = []; this.empsErro = "Não consegui ler o estoque: " + (e.message || e); }
        this.render();
      }
    }
  };

  window.SdrReativacaoApp = App;
  document.addEventListener("tabChanged", (e) => { if (e.detail === "sdr-reativacao") App.init(); });
})();
