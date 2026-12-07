/* Engenharia › RAO da obra (07/12/2026).
   Sobe o RAO (Relatório de Acompanhamento de Obra) de cada obra, em Excel, e mostra o previsto (linha Sienge)
   x realizado/projetado mês a mês, por empresa e obra, no econômico e no financeiro.
   Leitura do arquivo: a aba de mês mais recente ("Nov-26"); os blocos são achados pelos rótulos
   (coluna B: VALOR ECONÔMICO / VALOR FINANCEIRO / AVANÇO FÍSICO; coluna C: MENSAL / ACUMULADO;
   coluna D: LB0 / Sienge / Realizado / Projetado / Real/Proj; coluna E: total) e os meses pela linha "mmm-aa".
   Banco: public.engenharia_rao (id "<obra>|<AAAA-MM>"); arquivo original no bucket arquivos. */
(function () {
  "use strict";

  const MESES_PT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const MESES_EN = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const TABELA = "engenharia_rao";

  const fold = (s) => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();
  const num = (v) => {
    if (v == null || v === "") return null;
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    const t = String(v).trim().replace(/\s/g, "");
    if (!t || t === "-") return null;
    const n = Number(/,\d{1,2}$/.test(t) || /\.\d{3}(,|$)/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  };
  const ym = (ano, mes) => ano + "-" + String(mes).padStart(2, "0");
  const anoDe2 = (aa) => { const n = Number(aa); return n < 100 ? 2000 + n : n; };

  // "nov-26", "Nov-26", "Até fev-25", data do Excel (número ou Date) -> "AAAA-MM"
  function mesDe(v) {
    if (v == null || v === "") return null;
    if (v instanceof Date && !isNaN(v)) return ym(v.getFullYear(), v.getMonth() + 1);
    if (typeof v === "number" && v > 20000 && v < 80000) {
      const d = new Date(Math.round((v - 25569) * 86400000));
      return ym(d.getUTCFullYear(), d.getUTCMonth() + 1);
    }
    const m = fold(v).toLowerCase().match(/([a-z]{3})[a-z]*[\s\/\-.]*(\d{2,4})\b/);
    if (!m) return null;
    let i = MESES_PT.indexOf(m[1]);
    if (i < 0) i = MESES_EN.indexOf(m[1]);
    if (i < 0) return null;
    return ym(anoDe2(m[2]), i + 1);
  }
  const rotuloMes = (k) => {
    if (!k) return "";
    const [a, m] = k.split("-");
    return MESES_PT[Number(m) - 1] + "/" + String(a).slice(2);
  };

  /* ------------------------------------------------------------------------------------------- */
  /* Leitura do RAO                                                                              */
  function lerAba(ws) {
    // Lê a partir de A1: sem isso o SheetJS corta as colunas/linhas vazias do início e os rótulos mudam de coluna.
    const faixa = ws["!ref"] ? XLSX.utils.decode_range(ws["!ref"]) : null;
    if (faixa) { faixa.s.c = 0; faixa.s.r = 0; }
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true, range: faixa || undefined });
    // Obra: "14800 - BOTUCATU - CVA - MRV" nas primeiras linhas.
    let obra = "", obraNome = "";
    for (let r = 0; r < Math.min(rows.length, 8) && !obra; r++) {
      (rows[r] || []).forEach((c) => {
        if (obra || typeof c !== "string") return;
        const m = c.match(/\b(\d{5})\s*-\s*(.+)$/);
        if (m) { obra = m[1]; obraNome = c.trim(); }
      });
    }
    // Linha dos meses: a que tem mais células com mês (a partir da coluna F).
    let linhaMes = -1, melhor = 0;
    for (let r = 0; r < Math.min(rows.length, 12); r++) {
      const n = (rows[r] || []).slice(5).filter((c) => mesDe(c)).length;
      if (n > melhor) { melhor = n; linhaMes = r; }
    }
    if (linhaMes < 0 || melhor < 3) throw new Error("Não achei a linha dos meses (ex.: out-26, nov-26).");
    const colMes = [];
    let colAnterior = -1;
    (rows[linhaMes] || []).forEach((c, j) => {
      if (j < 5) return;
      const k = mesDe(c);
      if (!k) return;
      if (/^\s*at[eé]/i.test(String(c))) { colAnterior = j; return; }
      colMes.push({ j, k });
    });
    // "Até fev-25" pode estar na linha de cima (número/rotulo em duas linhas).
    if (colAnterior < 0 && linhaMes > 0) {
      (rows[linhaMes - 1] || []).forEach((c, j) => { if (/^\s*at[eé]/i.test(String(c || ""))) colAnterior = j; });
      if (colAnterior >= 0) {
        const i = colMes.findIndex((x) => x.j === colAnterior);
        if (i >= 0) colMes.splice(i, 1);
      }
    }
    const meses = colMes.map((x) => x.k);

    const vazio = () => ({ lb0: [], sienge: [], realizado: [], projetado: [], anterior: {}, total: {} });
    const out = { economico: vazio(), financeiro: vazio(), fisico: { sienge: [], real: [] } };
    let bloco = "", parte = "";
    for (let r = linhaMes + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const b = fold(row[1]), c = fold(row[2]), d = fold(row[3]);
      if (b) {
        if (b.includes("ECON")) bloco = "economico";
        else if (b.includes("FINANC")) bloco = "financeiro";
        else if (b.includes("FISIC") || b.includes("AVANC")) bloco = "fisico";
      }
      if (c) {
        if (c.includes("MENSAL")) parte = "mensal";
        else if (c.includes("ACUMULADO")) parte = "acumulado";
        else if (c.includes("KPI")) parte = "kpi";
      }
      if (!bloco || !d) continue;
      const serie = () => colMes.map((x) => num(row[x.j]));
      if (bloco === "fisico") {
        if (parte === "acumulado" && d === "SIENGE") out.fisico.sienge = serie();
        if (parte === "acumulado" && (d.startsWith("REAL/PROJ") || d === "REAL/PROJ")) out.fisico.real = serie();
        continue;
      }
      if (parte !== "mensal") continue;
      const chave = d === "LB0" ? "lb0" : d === "SIENGE" ? "sienge" : d === "REALIZADO" ? "realizado" : d === "PROJETADO" ? "projetado" : "";
      if (!chave || out[bloco][chave].length) continue;
      out[bloco][chave] = serie();
      out[bloco].total[chave] = num(row[4]);
      if (colAnterior >= 0) out[bloco].anterior[chave] = num(row[colAnterior]);
    }
    if (!out.economico.sienge.length && !out.financeiro.sienge.length) throw new Error("Não achei as linhas Sienge/Realizado/Projetado do valor econômico e financeiro.");
    return { obra, obraNome, meses, dados: out };
  }

  function lerArquivo(buf) {
    if (typeof XLSX === "undefined") throw new Error("A biblioteca de Excel não carregou. Recarregue a página.");
    const wb = XLSX.read(buf, { type: "array", cellDates: true });
    // Aba de mês mais recente pelo nome ("Nov-26"); sem nome de mês, a última aba.
    const abas = wb.SheetNames.map((n, i) => ({ n, i, k: mesDe(n) }));
    const comMes = abas.filter((a) => a.k).sort((a, b) => a.k.localeCompare(b.k) || a.i - b.i);
    const escolhida = comMes.length ? comMes[comMes.length - 1] : abas[abas.length - 1];
    const lido = lerAba(wb.Sheets[escolhida.n]);
    const ref = escolhida.k || lido.meses[lido.meses.length - 1];
    return Object.assign(lido, { aba: escolhida.n, ref });
  }

  /* ------------------------------------------------------------------------------------------- */
  /* Tela                                                                                        */
  const App = {
    state: { registros: [], carregado: false, empresa: "", obras: [], visao: "economico", ref: "", anosAbertos: {}, previa: null, ccs: null },
    chart: null,

    podeEditar() { return typeof window.hasCrmPerm === "function" && window.hasCrmPerm("sub_eng_geral_rao_editar"); },
    esc(v) { return String(v == null ? "" : v).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch])); },
    money(v, dec) { return (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: dec ? 2 : 0, maximumFractionDigits: dec ? 2 : 0 }); },
    pct(v) { return v == null || !Number.isFinite(v) ? "—" : (v * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%"; },
    root() { return document.getElementById("engenharia-rao-root"); },
    usuario() { try { return String((window.AppState && AppState.currentUser && AppState.currentUser.email) || "").toLowerCase(); } catch (e) { return ""; } },

    async init() {
      this.render();
      if (!this.state.carregado) await this.carregar();
    },

    async carregar() {
      try {
        if (!window.sb) await new Promise((ok) => window.addEventListener("supabase-pronto", ok, { once: true }));
        const r = await window.sb.from(TABELA).select("*").order("obra_cc").order("ref_mes", { ascending: false });
        if (r.error) throw r.error;
        this.state.registros = r.data || [];
        this.state.erro = "";
      } catch (e) {
        this.state.erro = "Não consegui ler os RAOs: " + ((e && e.message) || e);
      }
      this.state.carregado = true;
      this.render();
    },

    async centrosDeCusto() {
      if (this.state.ccs) return this.state.ccs;
      try { this.state.ccs = (window.SiengeApiService && await SiengeApiService.getCostCenters()) || []; } catch (e) { this.state.ccs = []; }
      return this.state.ccs;
    },
    empresaNome(id) {
      if (!id) return "Empresa não identificada";
      try { return typeof getCompanyName === "function" ? getCompanyName(id) : "Empresa " + id; } catch (e) { return "Empresa " + id; }
    },

    /* ---- upload ---- */
    escolherArquivo() { const i = document.getElementById("rao-arquivo"); if (i) { i.value = ""; i.click(); } },

    empresaDoCc(cc) {
      return cc ? String(cc.companyId != null && cc.companyId !== "" ? cc.companyId : (cc.idCompany || "")) : "";
    },

    // Vários arquivos de uma vez: cada um vira uma linha da conferência (obra, empresa, mês, totais ou o erro).
    async aoArquivo(input) {
      const files = [...((input && input.files) || [])];
      if (!files.length) return;
      this.state.previa = { itens: files.map((f) => ({ arquivo: f, lendo: true })) };
      this.renderPrevia();
      const ccs = await this.centrosDeCusto();
      for (const it of this.state.previa.itens) {
        try {
          it.buf = await it.arquivo.arrayBuffer();
          it.lido = lerArquivo(it.buf);
          it.obra = it.lido.obra;
          const cc = ccs.find((x) => String(x.id) === String(it.obra));
          it.empresa = this.empresaDoCc(cc);
          it.ccNome = cc ? (cc.name || "") : "";
        } catch (e) {
          it.erro = (e && e.message) || String(e);
        }
        it.lendo = false;
      }
      this.renderPrevia();
    },
    async ajustarObraPrevia(i, v) {
      const it = this.state.previa && this.state.previa.itens[i];
      if (!it) return;
      it.obra = String(v || "").replace(/\D/g, "");
      const cc = (await this.centrosDeCusto()).find((x) => String(x.id) === it.obra);
      it.empresa = this.empresaDoCc(cc);
      it.ccNome = cc ? (cc.name || "") : "";
      this.renderPrevia();
    },
    removerPrevia(i) {
      const p = this.state.previa;
      if (!p) return;
      p.itens.splice(i, 1);
      if (!p.itens.length) this.fecharPrevia(); else this.renderPrevia();
    },
    fecharPrevia() { this.state.previa = null; document.getElementById("rao-previa")?.remove(); },

    async gravarUm(it) {
      const id = it.obra + "|" + it.lido.ref;
      let caminho = "";
      try {
        const st = window.firebaseStorage, fx = window.firebaseCollections;
        if (st && fx && fx.ref && fx.uploadBytes) {
          caminho = "engenharia/rao/" + it.obra + "/" + it.lido.ref + ".xlsx";
          const tipo = it.arquivo.type || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
          await fx.uploadBytes(fx.ref(st, caminho), new Blob([it.buf], { type: tipo }), { contentType: tipo });
        }
      } catch (e) { console.warn("RAO: arquivo original não foi guardado", e); caminho = ""; }
      const linha = {
        id, obra_cc: it.obra, obra_nome: it.lido.obraNome || it.ccNome || it.obra, empresa_id: it.empresa || null,
        ref_mes: it.lido.ref, aba: it.lido.aba, arquivo_nome: it.arquivo.name, arquivo_path: caminho || null,
        dados: Object.assign({ meses: it.lido.meses }, it.lido.dados), enviado_por: this.usuario() || null
      };
      const r = await window.sb.from(TABELA).upsert(linha, { onConflict: "id" });
      if (r.error) throw r.error;
    },

    async gravarPrevia() {
      const p = this.state.previa;
      if (!p) return;
      const validos = p.itens.filter((it) => it.lido && !it.gravado);
      const semObra = validos.filter((it) => !/^\d{5}$/.test(it.obra || ""));
      if (semObra.length) { alert("Informe o código da obra (5 dígitos) em: " + semObra.map((it) => it.arquivo.name).join(", ")); return; }
      const ids = validos.map((it) => it.obra + "|" + it.lido.ref);
      const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
      if (dup.length) { alert("Há mais de um arquivo para a mesma obra e mês: " + [...new Set(dup)].map((x) => x.replace("|", " · ")).join(", ") + ". Remova um deles."); return; }
      if (!validos.length) return;
      p.gravando = true;
      this.renderPrevia();
      let ok = 0;
      for (const it of validos) {
        it.status = "gravando"; this.renderPrevia();
        try { await this.gravarUm(it); it.gravado = true; it.status = "ok"; ok++; }
        catch (e) { it.status = "erro"; it.erroGravar = (e && e.message) || String(e); }
        this.renderPrevia();
      }
      p.gravando = false;
      const falhas = validos.length - ok;
      if (ok) {
        const ult = validos.filter((it) => it.gravado);
        const emps = [...new Set(ult.map((it) => it.empresa || ""))];
        if (emps.length === 1) this.state.empresa = emps[0];
        this.state.obras = ult.length === 1 ? [ult[0].obra] : [];
      }
      if (!falhas) { this.fecharPrevia(); await this.carregar(); return; }
      this.renderPrevia();
      await this.carregar();
      this.renderPrevia();
    },

    async baixarOriginal(path) {
      try {
        const st = window.firebaseStorage, fx = window.firebaseCollections;
        const url = await fx.getDownloadURL(fx.ref(st, path));
        window.open(url, "_blank");
      } catch (e) { alert("Não consegui abrir o arquivo: " + ((e && e.message) || e)); }
    },

    renderPrevia() {
      document.getElementById("rao-previa")?.remove();
      const p = this.state.previa;
      if (!p) return;
      const ov = document.createElement("div");
      ov.id = "rao-previa";
      ov.className = "rao-ov";
      const existentes = new Set(this.state.registros.map((x) => x.id));
      const linhas = p.itens.map((it, i) => {
        const nome = `<b>${this.esc(it.arquivo.name)}</b>`;
        const rem = p.gravando || it.gravado ? "" : `<button class="rao-x" title="Tirar da lista" onclick="RaoObraApp.removerPrevia(${i})">×</button>`;
        if (it.lendo) return `<tr><td>${nome}</td><td colspan="6" class="rao-mut">lendo…</td><td></td></tr>`;
        if (it.erro) return `<tr class="rao-lin-erro"><td>${nome}</td><td colspan="6" class="rao-erro">${this.esc(it.erro)}</td><td>${rem}</td></tr>`;
        const l = it.lido, e = l.dados.economico || { total: {} };
        const st = it.status === "ok" ? '<span class="rao-tag r">gravado</span>'
          : it.status === "gravando" ? '<span class="btn-spin"></span>'
          : it.status === "erro" ? `<span class="rao-erro" title="${this.esc(it.erroGravar)}">erro: ${this.esc(it.erroGravar)}</span>`
          : (existentes.has(it.obra + "|" + l.ref) ? '<span class="rao-aviso">substitui o já enviado</span>' : '<span class="rao-tag p">novo</span>');
        return `<tr>
          <td>${nome}<br><small class="rao-mut">aba ${this.esc(l.aba)} · ${this.esc(l.obraNome || "")}</small></td>
          <td><input class="form-control rao-obra-in" value="${this.esc(it.obra)}" ${p.gravando || it.gravado ? "disabled" : ""} onchange="RaoObraApp.ajustarObraPrevia(${i}, this.value)"></td>
          <td>${it.empresa ? this.esc(this.empresaNome(it.empresa)) : '<i class="rao-aviso">centro de custo não encontrado</i>'}</td>
          <td>${this.esc(rotuloMes(l.ref))}</td>
          <td class="n">${this.money(e.total.sienge)}</td><td class="n">${this.money(e.total.realizado)}</td>
          <td>${st}</td><td>${rem}</td></tr>`;
      }).join("");
      const validos = p.itens.filter((it) => it.lido && !it.gravado).length;
      const lendo = p.itens.some((it) => it.lendo);
      ov.innerHTML = `<div class="rao-modal rao-modal-larga"><div class="rao-modal-h"><b>Conferir antes de gravar</b><small>${p.itens.length} arquivo(s). Confira o código da obra de cada um; a empresa vem do centro de custo no Sienge.</small></div>
        <div class="rao-modal-b"><table class="rao-prev-t rao-prev-lista"><thead><tr><th>Arquivo</th><th>Obra</th><th>Empresa</th><th>Mês do RAO</th><th>Sienge (econ.)</th><th>Realizado (econ.)</th><th></th><th></th></tr></thead><tbody>${linhas}</tbody></table></div>
        <div class="rao-modal-f"><button class="btn btn-cancel" onclick="RaoObraApp.fecharPrevia()" ${p.gravando ? "disabled" : ""}>Fechar</button>
          <button class="btn btn-primary" id="rao-gravar" onclick="RaoObraApp.gravarPrevia()" ${p.gravando || lendo || !validos ? "disabled" : ""}>${p.gravando ? '<span class="btn-spin"></span> Gravando…' : "Gravar " + validos + " RAO" + (validos === 1 ? "" : "s")}</button></div></div>`;
      document.body.appendChild(ov);
      ov.addEventListener("click", (ev) => { if (ev.target === ov && !p.gravando) this.fecharPrevia(); });
    },

    /* ---- seleção e cálculo ---- */
    empresasDisponiveis() {
      const m = new Map();
      this.state.registros.forEach((r) => { const id = r.empresa_id || ""; if (!m.has(id)) m.set(id, this.empresaNome(id)); });
      return [...m.entries()].map(([id, nome]) => ({ id, nome })).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    },
    obrasDaEmpresa() {
      const m = new Map();
      this.state.registros.filter((r) => !this.state.empresa || (r.empresa_id || "") === this.state.empresa)
        .forEach((r) => { if (!m.has(r.obra_cc)) m.set(r.obra_cc, r.obra_nome || r.obra_cc); });
      return [...m.entries()].map(([cc, nome]) => ({ cc, nome })).sort((a, b) => a.cc.localeCompare(b.cc));
    },
    refsDisponiveis() {
      return [...new Set(this.state.registros.map((r) => r.ref_mes))].sort().reverse();
    },
    registrosSelecionados() {
      const obras = this.obrasDaEmpresa().map((o) => o.cc).filter((cc) => !this.state.obras.length || this.state.obras.includes(cc));
      const ref = this.state.ref;
      return obras.map((cc) => this.state.registros
        .filter((r) => r.obra_cc === cc && (!ref || r.ref_mes <= ref))
        .sort((a, b) => b.ref_mes.localeCompare(a.ref_mes))[0]).filter(Boolean);
    },

    // Série de uma obra: por mês, previsto (Sienge) e realizado/projetado (realizado até o mês do RAO; depois projetado).
    serieObra(reg, visao) {
      const d = reg.dados || {}, b = (d[visao] || {}), meses = d.meses || [];
      const out = new Map();
      meses.forEach((k, i) => {
        const real = k <= reg.ref_mes;
        const v = real ? b.realizado && b.realizado[i] : (b.projetado && b.projetado[i] != null ? b.projetado[i] : null);
        const vAlt = real && (v == null) && b.projetado ? b.projetado[i] : null;
        out.set(k, { previsto: Number((b.sienge || [])[i]) || 0, valor: Number(v != null ? v : vAlt) || 0, real });
      });
      const ant = b.anterior || {};
      return { mapa: out, anterior: { previsto: Number(ant.sienge) || 0, valor: Number(ant.realizado) || 0 }, total: b.total || {} };
    },

    calcular() {
      const regs = this.registrosSelecionados();
      const visao = this.state.visao;
      const mapa = new Map();
      const ant = { previsto: 0, valor: 0 };
      let totalSienge = 0;
      const porObra = [];
      const anoAtual = String(new Date().getFullYear());
      regs.forEach((reg) => {
        const s = this.serieObra(reg, visao);
        ant.previsto += s.anterior.previsto; ant.valor += s.anterior.valor;
        let sumPrev = s.anterior.previsto;
        const o = { reg, realizado: s.anterior.valor, ano: 0, anoPrev: 0, seguintes: 0, segPrev: 0, previstoAteRef: s.anterior.previsto, total: 0 };
        s.mapa.forEach((v, k) => {
          const x = mapa.get(k) || { previsto: 0, valor: 0, real: 0, proj: 0 };
          x.previsto += v.previsto; x.valor += v.valor;
          if (v.real) x.real += v.valor; else x.proj += v.valor;
          mapa.set(k, x);
          sumPrev += v.previsto;
          if (v.real) { o.realizado += v.valor; o.previstoAteRef += v.previsto; }
          if (k.slice(0, 4) === anoAtual) { o.ano += v.valor; o.anoPrev += v.previsto; }
          if (k.slice(0, 4) > anoAtual && !v.real) { o.seguintes += v.valor; o.segPrev += v.previsto; }
        });
        o.total = Number(s.total.sienge) || sumPrev;
        totalSienge += o.total;
        const f = (reg.dados && reg.dados.fisico) || {};
        const idx = (reg.dados.meses || []).indexOf(reg.ref_mes);
        o.fisico = idx >= 0 && f.real ? f.real[idx] : null;
        porObra.push(o);
      });
      const meses = [...mapa.keys()].sort();
      const soma = (f) => porObra.reduce((t, o) => t + (Number(f(o)) || 0), 0);
      const anosSeg = {};
      meses.forEach((k) => {
        const a = k.slice(0, 4);
        if (a <= anoAtual) return;
        const x = mapa.get(k);
        const y = anosSeg[a] = anosSeg[a] || { previsto: 0, valor: 0 };
        y.previsto += x.previsto; y.valor += x.valor;
      });
      return {
        regs, porObra, meses, mapa, ant, anoAtual, anosSeg,
        total: totalSienge,
        realizado: soma((o) => o.realizado),
        previstoAteRef: soma((o) => o.previstoAteRef),
        ano: soma((o) => o.ano), anoPrev: soma((o) => o.anoPrev),
        seguintes: soma((o) => o.seguintes), segPrev: soma((o) => o.segPrev),
        tendencia: soma((o) => o.realizado) + meses.reduce((t, k) => t + mapa.get(k).proj, 0)
      };
    },

    /* ---- render ---- */
    set(campo, v) {
      this.state[campo] = v;
      if (campo === "empresa") this.state.obras = [];
      this.render();
    },
    alternarObra(cc) {
      const s = new Set(this.state.obras);
      if (s.has(cc)) s.delete(cc); else s.add(cc);
      this.state.obras = [...s];
      this.render();
    },
    alternarAno(a) { this.state.anosAbertos[a] = !this.state.anosAbertos[a]; this.render(); },

    render() {
      const root = this.root();
      if (!root) return;
      const st = this.state;
      const edit = this.podeEditar();
      const cab = `<div class="rao-toolbar">
          <div class="rao-filtro"><label>Empresa</label><select class="form-control" onchange="RaoObraApp.set('empresa', this.value)">
            <option value="">Todas as empresas</option>
            ${this.empresasDisponiveis().map((e) => `<option value="${this.esc(e.id)}"${e.id === st.empresa ? " selected" : ""}>${this.esc(e.nome)}</option>`).join("")}
          </select></div>
          <div class="rao-filtro"><label>Mês do RAO</label><select class="form-control" onchange="RaoObraApp.set('ref', this.value)">
            <option value="">Mais recente de cada obra</option>
            ${this.refsDisponiveis().map((k) => `<option value="${k}"${k === st.ref ? " selected" : ""}>${rotuloMes(k)}</option>`).join("")}
          </select></div>
          <div class="rao-seg">
            <button class="${st.visao === "economico" ? "on" : ""}" onclick="RaoObraApp.set('visao','economico')">Econômico</button>
            <button class="${st.visao === "financeiro" ? "on" : ""}" onclick="RaoObraApp.set('visao','financeiro')">Financeiro</button>
          </div>
          <div class="rao-acoes">
            <button class="btn btn-outline" onclick="RaoObraApp.exportar()"><i data-lucide="download"></i> Exportar em Excel</button>
            ${edit ? `<button class="btn btn-primary" onclick="RaoObraApp.escolherArquivo()"><i data-lucide="upload"></i> Subir RAO</button>
            <input type="file" id="rao-arquivo" accept=".xlsx,.xlsm,.xls" multiple style="display:none" onchange="RaoObraApp.aoArquivo(this)">` : ""}
          </div>
        </div>`;
      if (this.chart) { try { this.chart.destroy(); } catch (e) {} this.chart = null; }
      if (!st.carregado) { root.innerHTML = `<div class="rao-page">${cab}<div class="rao-vazio">Carregando os RAOs…</div></div>`; this.icones(); return; }
      if (st.erro) { root.innerHTML = `<div class="rao-page">${cab}<div class="rao-vazio rao-erro">${this.esc(st.erro)}</div></div>`; this.icones(); return; }
      if (!st.registros.length) {
        root.innerHTML = `<div class="rao-page">${cab}<div class="rao-vazio">Nenhum RAO enviado ainda.${edit ? " Clique em <b>Subir RAO</b> e escolha o Excel do RAO da obra (ex.: 14800)." : ""}</div></div>`;
        this.icones(); return;
      }
      const obras = this.obrasDaEmpresa();
      const chips = `<div class="rao-obras"><span>Obras:</span>${obras.map((o) => `<button class="rao-chip${!st.obras.length || st.obras.includes(o.cc) ? " on" : ""}" onclick="RaoObraApp.alternarObra('${this.esc(o.cc)}')" title="${this.esc(o.nome)}">${this.esc(o.cc)}</button>`).join("")}
        ${st.obras.length ? `<button class="rao-chip-limpar" onclick="RaoObraApp.set('obras', [])">todas</button>` : ""}</div>`;
      const c = this.calcular();
      if (!c.regs.length) { root.innerHTML = `<div class="rao-page">${cab}${chips}<div class="rao-vazio">Nenhum RAO para este filtro.</div></div>`; this.icones(); return; }
      const dif = (v, p) => {
        const d = v - p, pc = p ? d / p : null;
        const cls = Math.abs(d) < 0.5 ? "" : (d > 0 ? "acima" : "abaixo");
        return `<span class="rao-dif ${cls}">${d > 0 ? "+" : ""}${this.money(d)}${pc != null && Math.abs(d) >= 0.5 ? ` (${d > 0 ? "+" : ""}${this.pct(pc)})` : ""}</span>`;
      };
      const refs = [...new Set(c.regs.map((r) => r.ref_mes))];
      const refTxt = refs.length === 1 ? rotuloMes(refs[0]) : "vários meses";
      const segAnos = Object.keys(c.anosSeg).sort();
      const nomeVisao = st.visao === "economico" ? "econômico" : "financeiro";
      const cards = `<div class="rao-cards">
          <div class="rao-card c1"><label>Valor total da obra · Sienge</label><strong>R$ ${this.money(c.total)}</strong>
            <small>Tendência (realizado + projetado): R$ ${this.money(c.tendencia)} ${dif(c.tendencia, c.total)}</small></div>
          <div class="rao-card c2"><label>Realizado até ${this.esc(refTxt)}</label><strong>R$ ${this.money(c.realizado)}</strong>
            <small>${this.pct(c.total ? c.realizado / c.total : null)} do total · previsto até o mês: R$ ${this.money(c.previstoAteRef)} ${dif(c.realizado, c.previstoAteRef)}</small></div>
          <div class="rao-card c3"><label>Ano ${c.anoAtual} · realizado + projetado</label><strong>R$ ${this.money(c.ano)}</strong>
            <small>Sienge no ano: R$ ${this.money(c.anoPrev)} ${dif(c.ano, c.anoPrev)}</small></div>
          <div class="rao-card c4"><label>Anos seguintes · projetado</label><strong>R$ ${this.money(c.seguintes)}</strong>
            <small>${segAnos.length ? segAnos.map((a) => `${a}: R$ ${this.money(c.anosSeg[a].valor)}`).join(" · ") : "Sem valores depois de " + c.anoAtual} · Sienge: R$ ${this.money(c.segPrev)}</small></div>
        </div>`;
      // Tabela por ano
      const anos = {};
      c.meses.forEach((k) => { (anos[k.slice(0, 4)] = anos[k.slice(0, 4)] || []).push(k); });
      let corpo = "";
      if (c.ant.previsto || c.ant.valor) {
        corpo += `<tr class="rao-ant"><td>Antes de ${rotuloMes(c.meses[0])}</td><td class="n">${this.money(c.ant.previsto)}</td><td class="n">${this.money(c.ant.valor)}</td><td class="n">${dif(c.ant.valor, c.ant.previsto)}</td><td>realizado</td></tr>`;
      }
      Object.keys(anos).sort().forEach((a) => {
        const ks = anos[a];
        const sp = ks.reduce((t, k) => t + c.mapa.get(k).previsto, 0), sv = ks.reduce((t, k) => t + c.mapa.get(k).valor, 0);
        const aberto = st.anosAbertos[a] != null ? st.anosAbertos[a] : a === c.anoAtual;
        corpo += `<tr class="rao-ano" onclick="RaoObraApp.alternarAno('${a}')"><td><i data-lucide="${aberto ? "chevron-down" : "chevron-right"}"></i> ${a}</td><td class="n">${this.money(sp)}</td><td class="n">${this.money(sv)}</td><td class="n">${dif(sv, sp)}</td><td></td></tr>`;
        if (!aberto) return;
        ks.forEach((k) => {
          const x = c.mapa.get(k);
          const tipo = x.proj && !x.real ? "projetado" : (x.real && x.proj ? "real + proj" : "realizado");
          corpo += `<tr class="rao-mes ${tipo === "projetado" ? "proj" : ""}"><td>${rotuloMes(k)}</td><td class="n">${this.money(x.previsto)}</td><td class="n">${this.money(x.valor)}</td><td class="n">${dif(x.valor, x.previsto)}</td><td><span class="rao-tag ${tipo === "projetado" ? "p" : "r"}">${tipo}</span></td></tr>`;
        });
      });
      const totP = c.ant.previsto + c.meses.reduce((t, k) => t + c.mapa.get(k).previsto, 0);
      const totV = c.ant.valor + c.meses.reduce((t, k) => t + c.mapa.get(k).valor, 0);
      corpo += `<tr class="rao-total"><td>Total</td><td class="n">${this.money(totP)}</td><td class="n">${this.money(totV)}</td><td class="n">${dif(totV, totP)}</td><td></td></tr>`;
      const tabela = `<div class="rao-box"><h3>Mês a mês · ${nomeVisao}</h3>
          <table class="rao-t"><thead><tr><th>Mês</th><th class="n">Previsto (Sienge)</th><th class="n">Realizado / projetado</th><th class="n">Diferença</th><th></th></tr></thead><tbody>${corpo}</tbody></table></div>`;
      const porObra = c.porObra.length > 1 ? `<div class="rao-box"><h3>Por obra</h3><table class="rao-t"><thead><tr><th>Obra</th><th>RAO</th><th class="n">Total (Sienge)</th><th class="n">Realizado</th><th class="n">% físico</th><th class="n">Ano ${c.anoAtual}</th><th class="n">Anos seguintes</th><th></th></tr></thead><tbody>
          ${c.porObra.map((o) => `<tr class="rao-click" onclick="RaoObraApp.set('obras', ['${this.esc(o.reg.obra_cc)}'])"><td><b>${this.esc(o.reg.obra_cc)}</b> ${this.esc(String(o.reg.obra_nome || "").replace(/^\d{5}\s*-\s*/, ""))}</td><td>${rotuloMes(o.reg.ref_mes)}</td><td class="n">${this.money(o.total)}</td><td class="n">${this.money(o.realizado)} <small>${this.pct(o.total ? o.realizado / o.total : null)}</small></td><td class="n">${o.fisico != null ? this.money(o.fisico, true) + "%" : "—"}</td><td class="n">${this.money(o.ano)}</td><td class="n">${this.money(o.seguintes)}</td><td>${o.reg.arquivo_path ? `<button class="rao-link" onclick="event.stopPropagation();RaoObraApp.baixarOriginal('${this.esc(o.reg.arquivo_path)}')">arquivo</button>` : ""}</td></tr>`).join("")}
        </tbody></table></div>` : (() => {
          const o = c.porObra[0];
          return `<div class="rao-info"><b>${this.esc(o.reg.obra_nome || o.reg.obra_cc)}</b> · RAO de ${rotuloMes(o.reg.ref_mes)} (aba ${this.esc(o.reg.aba || "")})${o.fisico != null ? ` · avanço físico ${this.money(o.fisico, true)}%` : ""}${o.reg.arquivo_path ? ` · <button class="rao-link" onclick="RaoObraApp.baixarOriginal('${this.esc(o.reg.arquivo_path)}')">baixar o arquivo</button>` : ""}</div>`;
        })();
      root.innerHTML = `<div class="rao-page">${cab}${chips}${porObra}${cards}
        <div class="rao-box"><h3>Previsto x realizado · ${nomeVisao}</h3><div class="rao-chart"><canvas id="rao-canvas"></canvas></div>
          <p class="rao-nota">Barras: previsto (Sienge) e realizado; nos meses depois do RAO, o projetado (tom mais claro). Linhas: acumulados.</p></div>
        ${tabela}</div>`;
      this.icones();
      this.desenharGrafico(c);
    },

    icones() { if (window.lucide) lucide.createIcons(); },

    desenharGrafico(c) {
      const el = document.getElementById("rao-canvas");
      if (!el || typeof Chart === "undefined") return;
      const labels = c.meses.map(rotuloMes);
      const prev = c.meses.map((k) => c.mapa.get(k).previsto);
      const val = c.meses.map((k) => c.mapa.get(k).valor);
      const proj = c.meses.map((k) => { const x = c.mapa.get(k); return !x.real && x.proj; });
      let a1 = c.ant.previsto, a2 = c.ant.valor;
      const acP = prev.map((v) => (a1 += v)), acV = val.map((v) => (a2 += v));
      this.chart = new Chart(el.getContext("2d"), {
        data: {
          labels,
          datasets: [
            { type: "bar", label: "Previsto (Sienge)", data: prev, backgroundColor: "#94a3b8", yAxisID: "y", order: 2 },
            { type: "bar", label: "Realizado / projetado", data: val, backgroundColor: proj.map((p) => (p ? "#f6b27a" : "#105436")), yAxisID: "y", order: 2 },
            { type: "line", label: "Acumulado previsto", data: acP, borderColor: "#475569", borderDash: [5, 4], pointRadius: 0, tension: 0.2, yAxisID: "y2", order: 1 },
            { type: "line", label: "Acumulado realizado / projetado", data: acV, borderColor: "#ea7a2a", pointRadius: 0, tension: 0.2, yAxisID: "y2", order: 1 }
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false, interaction: { mode: "index", intersect: false },
          plugins: {
            legend: { position: "bottom" },
            tooltip: { callbacks: { label: (ctx) => ctx.dataset.label + ": R$ " + this.money(ctx.parsed.y) } }
          },
          scales: {
            y: { position: "left", title: { display: true, text: "Mensal (R$)" }, ticks: { callback: (v) => this.money(v / 1000) + " mil" } },
            y2: { position: "right", grid: { drawOnChartArea: false }, title: { display: true, text: "Acumulado (R$)" }, ticks: { callback: (v) => this.money(v / 1e6, true) + " mi" } }
          }
        }
      });
    },

    async exportar() {
      if (typeof ExcelJS === "undefined") { alert("A biblioteca do Excel não carregou."); return; }
      const c = this.calcular();
      if (!c.regs.length) return;
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("RAO", { views: [{ state: "frozen", ySplit: 3, showGridLines: false }] });
      ws.columns = [{ width: 14 }, { width: 18 }, { width: 22 }, { width: 18 }, { width: 12 }, { width: 12 }];
      ws.getCell("A1").value = "RAO · previsto (Sienge) x realizado/projetado · " + (this.state.visao === "economico" ? "Econômico" : "Financeiro");
      ws.getCell("A1").font = { bold: true, size: 13, color: { argb: "FF105436" } };
      ws.getCell("A2").value = "Obras: " + c.regs.map((r) => r.obra_cc + " (RAO " + rotuloMes(r.ref_mes) + ")").join(", ");
      const h = ws.getRow(3);
      ["Mês", "Previsto (Sienge)", "Realizado / projetado", "Diferença", "Diferença %", "Tipo"].forEach((t, i) => {
        const cell = h.getCell(i + 1); cell.value = t; cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF105436" } };
      });
      const add = (rot, p, v, tipo, bold) => {
        const r = ws.addRow([rot, p, v, v - p, p ? (v - p) / p : null, tipo]);
        [2, 3, 4].forEach((i) => { r.getCell(i).numFmt = '#,##0'; });
        r.getCell(5).numFmt = "0.0%";
        if (bold) r.font = { bold: true };
      };
      if (c.ant.previsto || c.ant.valor) add("Antes de " + rotuloMes(c.meses[0]), c.ant.previsto, c.ant.valor, "realizado");
      c.meses.forEach((k) => { const x = c.mapa.get(k); add(rotuloMes(k), x.previsto, x.valor, !x.real && x.proj ? "projetado" : "realizado"); });
      add("Total", c.ant.previsto + c.meses.reduce((t, k) => t + c.mapa.get(k).previsto, 0), c.ant.valor + c.meses.reduce((t, k) => t + c.mapa.get(k).valor, 0), "", true);
      const buf = await wb.xlsx.writeBuffer();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      a.download = "RAO_" + c.regs.map((r) => r.obra_cc).join("-") + "_" + this.state.visao + ".xlsx";
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    }
  };

  App._lerArquivo = lerArquivo;
  window.RaoObraApp = App;
  document.addEventListener("tabChanged", (e) => { if (e && e.detail === "engenharia-rao") App.init(); });
})();
