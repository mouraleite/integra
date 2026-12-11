/*
 * Compras › Configurações › Tipos de documento e prazos da política (11/12/2026).
 * Guarda em configuracoes (coleção "compras", doc "politica_documentos"):
 *  - prazo recomendado de pagamento por grupo (NFE 30, NFS 15, NFJ 15 dias após a emissão);
 *  - por tipo de documento do Sienge: entra no dashboard, grupo e prazo próprio (vazio = o do grupo);
 *  - perfis que veem todos os departamentos no dashboard e no app (diretoria).
 * Lido por js/compras/compras-indicadores.js (Integra e app).
 */
(function () {
  "use strict";
  const I = () => window.ComprasIndicadores;
  const est = { pol: null, tipos: [], carregando: false, salvando: false, msg: "", perfis: [] };
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  /** Tipos: os já configurados + os que aparecem nos títulos do dashboard + a lista do Sienge (se a API responder). */
  async function carregarTipos() {
    const mapa = new Map();
    const add = (cod, nome) => {
      const c = I().codigo(cod);
      if (!c) return;
      const a = mapa.get(c);
      if (!a) mapa.set(c, { cod: c, nome: String(nome || "").trim() });
      else if (!a.nome && nome) a.nome = String(nome).trim();
    };
    Object.keys(est.pol.tipos).forEach((c) => add(c, est.pol.tipos[c].nome));
    const dash = window.ComprasDashboardApp;
    ((dash && dash.state && dash.state.titles) || []).forEach((r) => add(r.doc, r.docNome));
    if (typeof window.siengeFetchWithRetry === "function") {
      for (const ep of ["/documents-identification?limit=200", "/document-identifications?limit=200"]) {
        try {
          const r = await window.siengeFetchWithRetry(ep, 1);
          const l = Array.isArray(r) ? r : (r && (r.results || r.data)) || [];
          l.forEach((t) => add(t.id || t.documentIdentificationId || t.code, t.name || t.description));
          if (l.length) break;
        } catch (e) { /* versão da API sem essa rota: fica com os tipos dos títulos */ }
      }
    }
    ["NFE", "NFSE", "NFJ"].forEach((c) => add(c, ""));
    est.tipos = [...mapa.values()].sort((a, b) => {
      const ga = I().grupoAutomatico(a.cod, a.nome) ? 0 : 1, gb = I().grupoAutomatico(b.cod, b.nome) ? 0 : 1;
      return ga - gb || a.cod.localeCompare(b.cod, "pt-BR");
    });
  }

  async function carregarPerfis() {
    try {
      const r = window.sb ? await window.sb.from("perfis").select("nome").limit(300) : null;
      const l = (r && r.data) || [];
      est.perfis = [...new Set(l.map((p) => String(p.nome || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    } catch (e) { est.perfis = []; }
  }

  async function abrir() {
    if (est.carregando) return;
    est.carregando = true;
    pintar();
    let raw = {};
    try {
      const snap = await window.DadosNucleo.lerConfig(I().DOC, I().COLECAO);
      if (snap && snap.exists()) raw = snap.data() || {};
    } catch (e) { raw = {}; }
    est.pol = I().lerPolitica(raw);
    await Promise.all([carregarTipos(), carregarPerfis()]);
    est.carregando = false;
    pintar();
  }

  function regraTela(t) {
    const cfg = est.pol.tipos[t.cod];
    const auto = I().grupoAutomatico(t.cod, t.nome);
    return {
      incluir: cfg ? cfg.incluir : !!auto,
      grupo: (cfg && cfg.grupo) || auto || "OUTRO",
      prazo: cfg && cfg.prazo != null ? cfg.prazo : ""
    };
  }

  function pintar() {
    const root = document.getElementById("cpol-root");
    if (!root) return;
    if (!est.pol) {
      root.innerHTML = '<div class="crm-card cprev-config-card"><p class="cpol-muted">' + (est.carregando ? "Carregando a política de documentos…" : "") + "</p></div>";
      return;
    }
    const g = est.pol.grupos;
    const opt = (v, atual, rot) => '<option value="' + v + '"' + (v === atual ? " selected" : "") + ">" + (rot || v) + "</option>";
    const linhas = est.tipos.map((t) => {
      const r = regraTela(t);
      return '<tr data-cod="' + esc(t.cod) + '"><td><b>' + esc(t.cod) + "</b>" + (t.nome ? '<small>' + esc(t.nome) + "</small>" : "") + "</td>"
        + '<td class="c"><input type="checkbox" data-f="incluir"' + (r.incluir ? " checked" : "") + ' aria-label="Entra no dashboard"></td>'
        + '<td><select data-f="grupo">' + opt("NFE", r.grupo) + opt("NFS", r.grupo) + opt("NFJ", r.grupo) + opt("OUTRO", r.grupo, "Outro") + "</select></td>"
        + '<td><input type="number" min="0" max="365" step="1" data-f="prazo" value="' + esc(r.prazo) + '" placeholder="do grupo"> dias</td></tr>';
    }).join("");
    const marcados = new Set(est.pol.perfisTodos);
    const perfis = est.perfis.length ? est.perfis : est.pol.perfisTodos;
    root.innerHTML = '<div class="crm-card cprev-config-card cpol">'
      + '<h3 class="cpol-tit">Tipos de documento e prazos da política</h3>'
      + '<div class="cprev-config-help"><i data-lucide="info"></i><p>Prazo recomendado para pagar, contado da <strong>emissão</strong> da nota. É a régua do Dashboard de Compras e do app. O mínimo de 7 dias úteis após o lançamento continua vindo do calendário acima.</p></div>'
      + '<div class="cpol-grupos">'
      + ["NFE", "NFS", "NFJ"].map((k) => '<label><span>' + k + '</span><input type="number" min="0" max="365" step="1" data-grupo="' + k + '" value="' + esc(g[k].prazo) + '"> dias</label>').join("")
      + "</div>"
      + '<div class="cpol-tab"><table><thead><tr><th>Tipo de documento do Sienge</th><th class="c">Entra no dashboard</th><th>Grupo</th><th>Prazo próprio</th></tr></thead><tbody>' + linhas + "</tbody></table></div>"
      + '<div class="cpol-perfis"><span>Perfis que veem <strong>todos os departamentos</strong> (os demais veem só os seus):</span><div>'
      + perfis.map((p) => '<label><input type="checkbox" data-perfil="' + esc(I().fold(p)) + '"' + (marcados.has(I().fold(p)) ? " checked" : "") + "> " + esc(p) + "</label>").join("")
      + "</div><small>Administrador e pagadoria já veem todos.</small></div>"
      + '<div class="cprev-config-actions">' + (est.msg ? '<span class="cpol-msg">' + esc(est.msg) + "</span>" : "")
      + '<button type="button" class="btn btn-outline" id="cpol-padrao">Restaurar padrão</button>'
      + '<button type="button" class="btn btn-primary" id="cpol-salvar"' + (est.salvando ? " disabled" : "") + ">" + (est.salvando ? "Salvando…" : "Salvar política") + "</button></div></div>";
    root.querySelector("#cpol-salvar").onclick = salvar;
    root.querySelector("#cpol-padrao").onclick = () => {
      est.pol = I().lerPolitica({});
      est.msg = "Padrão carregado. Clique em Salvar para gravar.";
      pintar();
    };
    if (window.lucide) window.lucide.createIcons();
  }

  async function salvar() {
    const root = document.getElementById("cpol-root");
    if (!root) return;
    const grupos = {};
    root.querySelectorAll("[data-grupo]").forEach((el) => { grupos[el.getAttribute("data-grupo")] = { prazo: Number(el.value) }; });
    const tipos = {};
    root.querySelectorAll("tr[data-cod]").forEach((tr) => {
      const cod = tr.getAttribute("data-cod");
      const t = est.tipos.find((x) => x.cod === cod) || {};
      const prazo = tr.querySelector('[data-f="prazo"]').value;
      tipos[cod] = {
        nome: t.nome || "",
        incluir: tr.querySelector('[data-f="incluir"]').checked,
        grupo: tr.querySelector('[data-f="grupo"]').value,
        prazo: prazo === "" ? null : Number(prazo)
      };
    });
    const perfisTodos = [...root.querySelectorAll("[data-perfil]")].filter((el) => el.checked).map((el) => el.getAttribute("data-perfil"));
    const dados = { grupos, tipos, perfisTodos, atualizadoEm: new Date().toISOString() };
    est.salvando = true; est.msg = ""; pintar();
    try {
      await window.DadosNucleo.gravarConfig(I().DOC, dados, {}, I().COLECAO);
      est.pol = I().lerPolitica(dados);
      est.msg = "Política salva.";
      const dash = window.ComprasDashboardApp;
      if (dash && dash.state) { dash.state.politica = est.pol; if (dash.state.inited) dash.render(); }
    } catch (e) {
      est.msg = "Não foi possível salvar: " + ((e && e.message) || e);
    }
    est.salvando = false;
    pintar();
  }

  window.ComprasPoliticaConfig = { abrir, pintar, _est: est };
})();
