/*
 * Integra no celular › Gamificação (23/12/2026).
 * As funções do portal de gamificação no app, com o mesmo login: saldo de ML Coins, nível e ranking, missões
 * (botão, foto pela câmera, link ou elogio a um colega), loja de prêmios e boost, extrato e mural.
 * Tudo passa pela rota /api/gamificacao (api/_lib/gamificacao.js); as regras ficam no banco da gamificação.
 * A administração (criar missões e prêmios, aprovar e rejeitar) continua no portal.
 */
(function () {
  "use strict";
  const UI = () => window.IntegraUI;
  const est = { raiz: null, topico: "", dados: null, erro: "", carregando: false, naoConfigurada: false, aberta: "", ocupado: "", aviso: "", mostrar: 20 };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const n = (v) => (Number(v) || 0).toLocaleString("pt-BR");
  const dataHora = (iso) => { try { return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; } };
  const dia = (iso) => { try { return new Date(iso).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }); } catch (e) { return ""; } };
  const restam = (iso) => {
    const ms = new Date(iso) - Date.now();
    if (!(ms > 0)) return "encerrada";
    const h = Math.floor(ms / 36e5), m = Math.floor((ms % 36e5) / 6e4);
    return h >= 24 ? Math.floor(h / 24) + "d " + (h % 24) + "h" : h + "h " + m + "min";
  };

  function estilo() {
    if (document.getElementById("gm-estilo")) return;
    const s = document.createElement("style");
    s.id = "gm-estilo";
    s.textContent = `.gm-nivel{margin-top:8px}.gm-trilho{height:8px;border-radius:6px;background:rgba(255,255,255,.25);overflow:hidden}
.gm-trilho i{display:block;height:100%;background:#facc15}.gm-acao{display:flex;flex-direction:column;gap:8px;margin-top:6px}
.gm-acao input,.gm-acao select{width:100%;padding:10px;border:1px solid #cbd5e1;border-radius:10px;font-size:15px;box-sizing:border-box}
.gm-btn{background:#f97316;color:#fff;border:0;border-radius:10px;padding:11px 14px;font-weight:600;font-size:15px}
.gm-btn[disabled]{opacity:.5}.gm-btn.sec{background:#e2e8f0;color:#0f172a}.gm-aviso{padding:10px 12px;border-radius:10px;margin:8px 0;font-size:14px}
.gm-aviso.ok{background:#dcfce7;color:#166534}.gm-aviso.erro{background:#fee2e2;color:#991b1b}
.gm-premios{display:grid;grid-template-columns:1fr 1fr;gap:10px}.gm-premio{border:1px solid #e2e8f0;border-radius:12px;padding:10px;display:flex;flex-direction:column;gap:6px;background:#fff}
.gm-premio img{width:100%;height:90px;object-fit:cover;border-radius:8px}.gm-premio b{font-size:14px}.gm-premio small{color:#64748b}
.gm-selo{align-self:flex-start;background:#fef3c7;color:#92400e;border-radius:6px;padding:1px 6px;font-size:11px;text-transform:uppercase}
.gm-pos{display:inline-block;min-width:26px;text-align:center;font-weight:700;color:#475569}.gm-eu{background:#fff7ed}`;
    document.head.appendChild(s);
  }

  async function api(corpo) {
    const token = window.MouraAuth ? await window.MouraAuth.getIntegraToken() : "";
    const r = await fetch("/api/gamificacao", { method: "POST", headers: Object.assign({ "Content-Type": "application/json" }, token ? { "X-Integra-Token": token } : {}), body: JSON.stringify(corpo) });
    let j = {};
    try { j = await r.json(); } catch (e) {}
    if (!r.ok) throw new Error(j.error || "Falha na gamificação (" + r.status + ").");
    return j;
  }

  async function carregar() {
    est.carregando = true; est.erro = "";
    pintar();
    try {
      const nome = (window.IntegraCelular && window.IntegraCelular.usuario().nome) || "";
      const j = await api({ acao: "carregar", nome });
      est.naoConfigurada = !!j.naoConfigurada;
      est.dados = j.naoConfigurada ? null : j;
    } catch (e) { est.erro = e.message || String(e); }
    est.carregando = false;
    pintar();
  }

  async function executar(corpo, okMsg) {
    est.ocupado = corpo.missao || corpo.premio || corpo.acao; est.aviso = "";
    pintar();
    try {
      const j = await api(corpo);
      est.dados = j.dados || j;
      const g = j.resultado && j.resultado.ganhou;
      est.aviso = { ok: true, t: okMsg || (g != null ? (j.resultado.status && /pend|anál/i.test(j.resultado.status) ? "Enviado para aprovação." : "Missão concluída: +" + n(g) + " ML Coins.") : "Feito.") };
      est.aberta = "";
    } catch (e) { est.aviso = { ok: false, t: e.message || String(e) }; }
    est.ocupado = "";
    pintar();
  }

  /** Foto da câmera, reduzida para no máximo 1280 px (JPEG), como o portal. */
  function comprimir(arquivo) {
    return new Promise((ok, erro) => {
      const img = new Image();
      const url = URL.createObjectURL(arquivo);
      img.onload = () => {
        const k = Math.min(1, 1280 / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        ok(c.toDataURL("image/jpeg", 0.7));
      };
      img.onerror = () => { URL.revokeObjectURL(url); erro(new Error("Não foi possível ler a foto.")); };
      img.src = url;
    });
  }

  function aviso() {
    if (!est.aviso) return "";
    return `<div class="gm-aviso ${est.aviso.ok ? "ok" : "erro"}">${esc(est.aviso.t)}</div>`;
  }

  function formAcao(m) {
    const D = est.dados, ocup = est.ocupado === m.id ? " disabled" : "";
    if (m.validacao === "photo") return `<div class="gm-acao"><label class="gm-btn" style="text-align:center">📷 Tirar foto e enviar<input type="file" accept="image/*" capture="environment" data-gm-foto="${esc(m.id)}" hidden${ocup}></label></div>`;
    if (m.validacao === "link") return `<div class="gm-acao"><input type="url" id="gm-link" placeholder="Cole o link (https://...)" inputmode="url"><button type="button" class="gm-btn" data-gm-link="${esc(m.id)}"${ocup}>Enviar link</button></div>`;
    if (m.validacao === "praise") return `<div class="gm-acao"><select id="gm-colega"><option value="">Escolha o colega</option>${(D.colegas || []).map((c) => `<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join("")}</select><button type="button" class="gm-btn" data-gm-elogio="${esc(m.id)}"${ocup}>Enviar elogio</button></div>`;
    return `<div class="gm-acao"><button type="button" class="gm-btn" data-gm-concluir="${esc(m.id)}"${ocup}>${est.ocupado === m.id ? "Enviando..." : "Concluir missão"}</button></div>`;
  }

  function linhaMissao(m) {
    const sub = [m.frequenciaNome, m.surpresa ? "⚡ surpresa" + (m.expiraEm ? " · termina em " + restam(m.expiraEm) : "") : "", m.feita ? (m.liberaEm ? "libera " + dia(m.liberaEm) : "concluída") : m.acao].filter(Boolean).join(" · ");
    return UI().linha({
      sinal: m.feita ? "ok" : m.surpresa ? "atencao" : "#f97316", tit: (m.icone && !/^fa-/.test(m.icone) ? m.icone + " " : "") + m.nome, sub: esc(sub),
      dir: "+" + n(m.pontos), attr: m.feita ? "" : `data-gm-abrir="${esc(m.id)}"`, aberto: est.aberta === m.id,
      det: (m.descricao ? `<p style="margin:0 0 6px">${esc(m.descricao)}</p>` : "") + formAcao(m)
    });
  }

  function htmlInicio(D) {
    const nv = D.nivel || {};
    const hero = UI().hero({
      rotulo: "Seu saldo", valor: n(D.perfil.pontos) + " <small>ML Coins</small>",
      sub: esc(nv.nome || "") + (nv.multiplicador > 1 ? " · bônus ×" + String(nv.multiplicador).replace(".", ",") : ""),
      lado: D.posicao ? { v: D.posicao + "º", r: "de " + D.totalRanking } : null,
      kpis: [{ v: D.disponiveis, r: "missões disponíveis" }, { v: D.perfil.sequencia, r: "dias de acesso" }, D.boost.ativoAte ? { v: "2×", r: "boost ativo" } : null],
      nota: nv.proximo ? `<div class="gm-nivel">Faltam ${n(nv.falta)} ML Coins gastos para ${esc(nv.proximo)}<div class="gm-trilho"><i style="width:${nv.pct}%"></i></div></div>` : "Nível máximo."
    });
    const destaque = D.missoes.filter((m) => !m.feita).slice(0, 3);
    return hero + aviso()
      + (destaque.length ? UI().secao("Para fazer agora", destaque.map(linhaMissao).join(""), { dir: `<button type="button" class="u-mais" data-u-top="missoes" style="margin:0">ver todas</button>` }) : "")
      + UI().topicos([
        { id: "missoes", ic: "🎯", tit: "Missões", resumo: D.disponiveis + " disponíveis de " + D.missoes.length },
        { id: "loja", ic: "🎁", tit: "Loja de prêmios", resumo: D.premios.filter((p) => p.alcanca && !p.esgotado).length + " ao seu alcance · boost 2×" },
        { id: "ranking", ic: "🏆", tit: "Ranking", resumo: D.posicao ? "Você está em " + D.posicao + "º" : "Geral da empresa" },
        { id: "extrato", ic: "📒", tit: "Meu extrato", resumo: D.extrato.length ? "Último: " + esc(D.extrato[0].descricao).slice(0, 60) : "Sem movimentos" },
        { id: "mural", ic: "📣", tit: "Mural", resumo: D.mural.length ? esc(D.mural[0].nome + " " + D.mural[0].acao).slice(0, 70) : "Conquistas da equipe" }
      ]);
  }

  function htmlTopico(D) {
    const t = est.topico;
    if (t === "missoes") {
      const grupos = ["daily", "weekly", "monthly", "once"].map((f) => ({ f, l: D.missoes.filter((m) => m.frequencia === f) })).filter((g) => g.l.length);
      return UI().pagina("Missões", D.disponiveis + " disponíveis") + aviso()
        + grupos.map((g) => UI().secao({ daily: "Diárias", weekly: "Semanais", monthly: "Mensais", once: "Únicas" }[g.f], g.l.map(linhaMissao).join(""))).join("");
    }
    if (t === "loja") {
      const b = D.boost;
      const boost = UI().secao("Boost de pontos 2× (24h)", `<p style="margin:0 0 8px">Dobra os pontos das missões por 24 horas. Custa ${b.preco} ML Coins, uma vez por mês.</p>
        ${b.ativoAte ? `<div class="gm-aviso ok">Ativo até ${dataHora(b.ativoAte)}.</div>` : b.usadoNoMes ? `<div class="gm-aviso">Já usado neste mês.</div>`
          : `<button type="button" class="gm-btn" data-gm-boost="1"${D.perfil.pontos < b.preco || est.ocupado ? " disabled" : ""}>Ativar boost</button>`}`);
      const itens = D.premios.map((p) => `<div class="gm-premio">${p.imagem ? `<img src="${esc(p.imagem)}" alt="" loading="lazy">` : `<div style="font-size:34px">${p.icone && !/^fa-/.test(p.icone) ? esc(p.icone) : "🎁"}</div>`}
        ${p.selo ? `<span class="gm-selo">${esc(p.selo)}</span>` : ""}<b>${esc(p.nome)}</b>${p.descricao ? `<small>${esc(p.descricao)}</small>` : ""}
        <small>${n(p.pontos)} ML Coins${p.estoque > 0 ? " · restam " + p.estoque : ""}</small>
        <button type="button" class="gm-btn${p.alcanca && !p.esgotado ? "" : " sec"}" data-gm-resgatar="${esc(p.id)}"${!p.alcanca || p.esgotado || est.ocupado ? " disabled" : ""}>${p.esgotado ? "Esgotado" : p.alcanca ? (est.ocupado === p.id ? "Resgatando..." : "Resgatar") : "Faltam " + n(p.pontos - D.perfil.pontos)}</button></div>`).join("");
      return UI().pagina("Loja de prêmios", "Saldo: " + n(D.perfil.pontos) + " ML Coins") + aviso() + boost
        + UI().secao("Prêmios", itens ? `<div class="gm-premios">${itens}</div>` : UI().vazio("Nenhum prêmio disponível agora."));
    }
    if (t === "ranking") {
      return UI().pagina("Ranking", "Pontos acumulados") + UI().secao("", D.ranking.map((r, i) => `<div class="u-lin${r.id === D.perfil.id ? " gm-eu" : ""}"><div class="u-lin-b">
        <span class="gm-pos">${i < 3 ? ["🥇", "🥈", "🥉"][i] : i + 1}</span><span class="u-lin-tx"><b>${esc(r.nome)}</b><small>${esc([r.depto, r.nivel].filter(Boolean).join(" · "))}</small></span>
        <span class="u-lin-dir">${n(r.pontos)}</span></div></div>`).join("") || UI().vazio("Sem ranking."));
    }
    if (t === "extrato") {
      const l = D.extrato.slice(0, est.mostrar);
      return UI().pagina("Meu extrato", "ML Coins ganhos e gastos") + UI().secao("", l.map((x) => UI().linha({
        sinal: x.valor >= 0 ? "ok" : "ruim", tit: x.descricao, sub: esc(dataHora(x.quando) + (x.status ? " · " + x.status : "")),
        dir: (x.valor > 0 ? "+" : "") + n(x.valor), dirCls: x.valor < 0 ? "neg" : ""
      })).join("") || UI().vazio("Sem movimentos.")) + UI().mais("gm-mais", D.extrato.length - l.length);
    }
    if (t === "mural") {
      return UI().pagina("Mural", "Conquistas recentes da equipe") + UI().secao("", D.mural.map((f) => UI().linha({ sinal: "#f97316", tit: f.nome, sub: esc(f.acao + " · " + dataHora(f.quando)) })).join("") || UI().vazio("Nada no mural ainda."));
    }
    return "";
  }

  function htmlCadastro() {
    return UI().secao("Complete seu cadastro na gamificação", `<p style="margin:0 0 8px">Só na primeira vez. Depois você já pode fazer as missões.</p>${aviso()}
      <div class="gm-acao"><input id="gm-depto" placeholder="Departamento"><input id="gm-dir" placeholder="Diretoria">
      <label>Data de nascimento<input type="date" id="gm-nasc"></label><label>Data de admissão<input type="date" id="gm-adm"></label>
      <button type="button" class="gm-btn" id="gm-salvar"${est.ocupado ? " disabled" : ""}>Salvar e começar</button></div>`);
  }

  function pintar() {
    const raiz = est.raiz;
    if (!raiz || !document.body.contains(raiz)) return;
    estilo();
    const D = est.dados;
    let html;
    if (est.naoConfigurada) html = UI().vazio("Gamificação ainda não configurada no servidor. Avise o administrador.");
    else if (!D) html = est.erro ? `<div class="gm-aviso erro">${esc(est.erro)}</div><button type="button" class="gm-btn" id="gm-tentar">Tentar de novo</button>` : UI().vazio("Carregando a gamificação...");
    else if (!D.perfil.completo) html = htmlCadastro();
    else html = est.topico ? htmlTopico(D) : htmlInicio(D);
    raiz.innerHTML = html;
    ligar(raiz);
  }

  function ligar(raiz) {
    UI().ligar(raiz, est, pintar, () => { est.aviso = ""; est.aberta = ""; est.mostrar = 20; });
    const q = (s) => raiz.querySelectorAll(s);
    const t = raiz.querySelector("#gm-tentar"); if (t) t.onclick = carregar;
    q("[data-gm-abrir]").forEach((b) => { b.onclick = () => { const id = b.getAttribute("data-gm-abrir"); est.aberta = est.aberta === id ? "" : id; est.aviso = ""; pintar(); }; });
    q("[data-gm-concluir]").forEach((b) => { b.onclick = () => executar({ acao: "missao", missao: b.getAttribute("data-gm-concluir") }); });
    q("[data-gm-link]").forEach((b) => { b.onclick = () => {
      const v = (raiz.querySelector("#gm-link") || {}).value || "";
      if (!/^https?:\/\//i.test(v.trim())) { est.aviso = { ok: false, t: "Informe um link começando com http." }; pintar(); return; }
      executar({ acao: "missao", missao: b.getAttribute("data-gm-link"), link: v.trim() });
    }; });
    q("[data-gm-elogio]").forEach((b) => { b.onclick = () => {
      const c = (raiz.querySelector("#gm-colega") || {}).value || "";
      if (!c) { est.aviso = { ok: false, t: "Escolha o colega." }; pintar(); return; }
      executar({ acao: "missao", missao: b.getAttribute("data-gm-elogio"), colega: c });
    }; });
    q("[data-gm-foto]").forEach((inp) => { inp.onchange = async () => {
      const arq = inp.files && inp.files[0];
      if (!arq) return;
      const id = inp.getAttribute("data-gm-foto");
      try { const foto = await comprimir(arq); executar({ acao: "foto", missao: id, foto }); } catch (e) { est.aviso = { ok: false, t: e.message }; pintar(); }
    }; });
    q("[data-gm-resgatar]").forEach((b) => { b.onclick = () => {
      const p = (est.dados.premios || []).find((x) => x.id === b.getAttribute("data-gm-resgatar"));
      if (!p || !confirm("Resgatar \"" + p.nome + "\" por " + n(p.pontos) + " ML Coins?")) return;
      executar({ acao: "resgatar", premio: p.id }, "Prêmio resgatado. Ele aparece no seu extrato.");
    }; });
    q("[data-gm-boost]").forEach((b) => { b.onclick = () => {
      if (!confirm("Ativar o boost 2× por 24 horas por 50 ML Coins?")) return;
      executar({ acao: "boost" }, "Boost ativado: pontos em dobro por 24 horas.");
    }; });
    const m = raiz.querySelector("#gm-mais"); if (m) m.onclick = () => { est.mostrar += 20; pintar(); };
    const s = raiz.querySelector("#gm-salvar");
    if (s) s.onclick = () => {
      const v = (id) => ((raiz.querySelector(id) || {}).value || "").trim();
      if (!v("#gm-depto") || !v("#gm-dir")) { est.aviso = { ok: false, t: "Informe departamento e diretoria." }; pintar(); return; }
      executar({ acao: "cadastro", depto: v("#gm-depto"), diretoria: v("#gm-dir"), nascimento: v("#gm-nasc") || null, admissao: v("#gm-adm") || null }, "Cadastro concluído. Boas missões!");
    };
  }

  function abrir(raiz) {
    est.raiz = raiz;
    if (!window.IntegraUI) { raiz.innerHTML = "<p>Atualize o app.</p>"; return; }
    if (est.dados) pintar();
    carregar();
  }
  window.IntegraCelularGamificacao = { abrir, _est: est };
})();
