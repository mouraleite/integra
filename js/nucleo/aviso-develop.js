// Ambientes de teste do Integra (cada desenvolvedor tem a sua branch e o seu endereço na Vercel).
// - Para o administrador: bolha "Produção | Testes" no topo; ao clicar em Testes abre a lista dos ambientes,
//   com o que cada um tem fora da produção. Na produção, uma faixa laranja única resume as alterações pendentes.
// - Para todos: faixa azul quando a página aberta é um ambiente de teste.
// Lê o repositório público mouraleite/integra pela API do GitHub (sem senha, limite de 60 consultas/hora por rede).
// A cada 5 minutos faz 1 consulta (lista de branches); a comparação com a main só é refeita quando uma branch muda.
// Para um novo desenvolvedor: acrescentar uma linha em AMBIENTES, cadastrar o endereço no Entra ID (SPA) e no deploy.bat.
(function () {
  const REPO = "mouraleite/integra";
  const URL_PRODUCAO = "https://integra-mouraleite.vercel.app/";
  const AMBIENTES = [
    { chave: "dani", nome: "Teste Dani", pessoa: "da Dani", branch: "develop", cor: "#2563eb" },
    { chave: "marcelo", nome: "Teste Marcelo", pessoa: "do Marcelo", branch: "Marcelo", cor: "#7c3aed" },
    { chave: "lucelia", nome: "Teste Lucélia", pessoa: "da Lucélia", branch: "lucelia", cor: "#0891b2" },
    { chave: "isabella", nome: "Teste Isabella", pessoa: "da Isabella", branch: "isabella_garcia", slug: "isabellagarcia", cor: "#ea580c" },
    { chave: "israel", nome: "Teste Israel", pessoa: "do Israel", branch: "israel", cor: "#db2777" }
  ].map((a) => {
    // A Vercel tira o sublinhado do nome da branch (isabella_garcia vira isabellagarcia); slug fixo quando precisa.
    const slug = a.slug || a.branch.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    // Bolhas no projeto novo da Vercel (time mouraleite): integra-git-<branch>-mouraleite1.vercel.app.
    return Object.assign(a, { host: "integra-git-" + slug + "-", url: "https://integra-git-" + slug + "-mouraleite1.vercel.app/" });
  });
  const DISPENSADO = "integra_testes_dispensado";
  const INTERVALO = 5 * 60 * 1000;
  const API = "https://api.github.com/repos/" + REPO;
  const dados = {}; // chave do ambiente -> comparação com a main; null = branch não existe
  let versaoProducao = 0;
  let menuAberto = false;
  let iniciou = false;

  function esc(v) {
    return String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function ler(chave, store) {
    try { return (store || localStorage).getItem(chave); } catch (e) { return null; }
  }

  function gravar(chave, valor, store) {
    try { (store || localStorage).setItem(chave, valor); } catch (e) {}
  }

  function ambienteAtual() {
    const host = String(location.hostname || "").toLowerCase();
    return AMBIENTES.find((a) => host.indexOf(a.host) === 0) || null;
  }

  function ehAdmin() {
    // Administrador de verdade ou quem ligou "Ver como administrador".
    try {
      if (typeof window.crmAdministradorReal === "function" && window.crmAdministradorReal()) return true;
      if (typeof window.crmVerComoAdmin === "function" && window.crmVerComoAdmin()) return true;
      return typeof window.isCrmSuperAdmin === "function" && !!window.isCrmSuperAdmin();
    } catch (e) {
      return false;
    }
  }

  function alteracoesUteis(cmp) {
    return ((cmp && cmp.commits) || []).filter((c) => !(c.parents && c.parents.length > 1));
  }

  function pendentesDe(amb) {
    return alteracoesUteis(dados[amb.chave]).length;
  }

  function comPendencia() {
    return AMBIENTES.filter((a) => pendentesDe(a) > 0);
  }

  function fmtData(iso) {
    try {
      return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    } catch (e) {
      return "";
    }
  }

  function caminhoAtual() {
    return location.pathname.replace(/^\//, "") + location.search + location.hash;
  }

  function estilo() {
    if (document.getElementById("avdev-style")) return;
    const st = document.createElement("style");
    st.id = "avdev-style";
    st.textContent = [
      ".avdev-barra{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;padding:9px 14px;margin:0 0 12px;border-radius:8px;font-size:.84rem;}",
      ".avdev-barra.alteracoes{background:#fff7ed;border:1px solid #fdba74;color:#7c2d12;}",
      ".avdev-barra.teste{background:#eff6ff;border:1px solid #93c5fd;color:#1e3a8a;}",
      ".avdev-barra strong{font-weight:700;}",
      ".avdev-barra .avdev-acoes{display:flex;gap:6px;margin-left:auto;flex-wrap:wrap;}",
      ".avdev-btn{border:1px solid currentColor;background:#fff;color:inherit;border-radius:6px;padding:4px 10px;font-size:.78rem;font-weight:600;cursor:pointer;text-decoration:none;white-space:nowrap;}",
      ".avdev-btn.forte{background:#c2410c;border-color:#c2410c;color:#fff;}",
      ".avdev-fundo{position:fixed;inset:0;background:rgba(15,23,42,.45);z-index:10000;display:flex;align-items:flex-start;justify-content:center;padding:40px 16px;overflow:auto;}",
      ".avdev-modal{background:#fff;border-radius:10px;max-width:820px;width:100%;box-shadow:0 20px 50px rgba(0,0,0,.25);display:flex;flex-direction:column;max-height:calc(100vh - 80px);}",
      ".avdev-modal header{display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid #e2e8f0;}",
      ".avdev-modal header h2{margin:0;font-size:1.05rem;color:#105436;}",
      ".avdev-corpo{padding:14px 18px;overflow:auto;display:flex;flex-direction:column;gap:12px;font-size:.86rem;color:#1e293b;}",
      ".avdev-amb{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px;padding-bottom:6px;border-bottom:2px solid currentColor;}",
      ".avdev-amb h3{margin:0;font-size:.98rem;}",
      ".avdev-amb span{font-size:.76rem;color:#64748b;}",
      ".avdev-item{border:1px solid #e2e8f0;border-radius:8px;padding:10px 12px;}",
      ".avdev-item h4{margin:0 0 4px;font-size:.9rem;color:#0f172a;}",
      ".avdev-item .avdev-meta{font-size:.74rem;color:#64748b;margin-bottom:6px;}",
      ".avdev-item pre{white-space:pre-wrap;font-family:inherit;margin:0;color:#334155;}",
      ".avdev-arqs{margin:0;padding-left:18px;font-size:.78rem;color:#475569;columns:2;}",
      ".avdev-passos{background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:10px 12px;}",
      ".avdev-passos ol{margin:6px 0 0;padding-left:18px;}",
      ".avdev-alt{position:relative;display:inline-flex;align-items:center;background:#f1f5f9;border:1px solid #e2e8f0;border-radius:99px;padding:2px;gap:2px;flex-shrink:0;}",
      ".avdev-alt>a,.avdev-alt>button{position:relative;display:inline-flex;align-items:center;gap:5px;padding:5px 11px;border:0;background:transparent;border-radius:99px;font-size:.76rem;font-weight:700;color:#475569;text-decoration:none;white-space:nowrap;cursor:pointer;font-family:inherit;}",
      ".avdev-alt>a:hover,.avdev-alt>button:hover{background:#e2e8f0;}",
      ".avdev-alt>.on{color:#fff;}",
      ".avdev-alt>a.on.prod{background:#105436;cursor:default;}",
      ".avdev-alt .avdev-ponto{width:8px;height:8px;border-radius:50%;background:#f97316;box-shadow:0 0 0 2px #fff;}",
      ".avdev-menu{position:absolute;top:calc(100% + 6px);right:0;min-width:340px;background:#fff;border:1px solid #e2e8f0;border-radius:10px;box-shadow:0 12px 28px rgba(15,23,42,.16);z-index:1300;padding:6px;}",
      ".avdev-menu-tit{font-size:.7rem;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.03em;padding:6px 8px 4px;}",
      ".avdev-linha{display:flex;align-items:center;gap:10px;padding:8px;border-radius:8px;}",
      ".avdev-linha:hover{background:#f8fafc;}",
      ".avdev-linha.aqui{background:#f1f5f9;}",
      ".avdev-linha .avdev-txt{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;}",
      ".avdev-linha .avdev-nome{font-size:.84rem;font-weight:700;color:#0f172a;white-space:nowrap;}",
      ".avdev-linha .avdev-sub{font-size:.74rem;color:#64748b;white-space:nowrap;}",
      ".avdev-linha .avdev-sub.pend{color:#c2410c;font-weight:600;}",
      ".avdev-linha .avdev-btn{padding:4px 8px;font-size:.74rem;color:#105436;}",
      "@media (max-width:640px){.avdev-arqs{columns:1;}.avdev-alt>a,.avdev-alt>button{padding:5px 8px;}.avdev-menu{min-width:280px;}}"
    ].join("");
    document.head.appendChild(st);
  }

  function lugar() {
    const main = document.querySelector("main.main-content");
    if (!main) return null;
    let box = document.getElementById("avdev-box");
    if (!box) {
      box = document.createElement("div");
      box.id = "avdev-box";
      main.insertBefore(box, main.firstChild);
    }
    return box;
  }

  // Resumo das alterações; sem chave = todos os ambientes com pendência.
  function abrirResumo(chave) {
    const lista = chave ? AMBIENTES.filter((a) => a.chave === chave) : comPendencia();
    if (!lista.length) return;
    estilo();
    estiloSolic();
    const status = { added: "novo", removed: "removido", modified: "alterado", renamed: "renomeado" };
    const blocos = lista.map((amb) => {
      const d = dados[amb.chave];
      const commits = alteracoesUteis(d).slice().reverse();
      const pedido = solicPendentes.find((x) => x.ambiente === amb.chave) || (minhaSolic && minhaSolic.ambiente === amb.chave ? minhaSolic : null);
      const prints = (pedido && pedido.prints) || {};
      const itens = commits.map((c) => {
        const msg = String((c.commit && c.commit.message) || "").trim();
        const autor = (c.commit && c.commit.author && c.commit.author.name) || (c.author && c.author.login) || "";
        const quando = c.commit && c.commit.author && c.commit.author.date;
        const item = { sha: String(c.sha || "").slice(0, 12), titulo: msg.split("\n")[0], corpo: msg.split("\n").slice(1).join("\n").trim() };
        return `<div class="avdev-item">${htmlCommit(item, { prints, meta: esc(autor) + (quando ? " • " + esc(fmtData(quando)) : "") })}</div>`;
      }).join("");
      const arqs = ((d && d.files) || []).map((f) => `<li>${esc(f.filename)} <span style="color:#94a3b8;">(${esc(status[f.status] || f.status)})</span></li>`).join("");
      return `<div class="avdev-amb" style="color:${amb.cor};"><h3>${esc(amb.nome)}</h3><span>branch ${esc(amb.branch)}</span>
          <a class="avdev-btn" style="margin-left:auto;" href="${esc(amb.url + caminhoAtual())}" target="_blank" rel="noopener">Abrir o ${esc(amb.nome)}</a></div>
        ${itens || "<p>Nenhuma alteração fora da produção.</p>"}
        ${arqs ? `<div><strong>Arquivos mexidos (${d.files.length})</strong><ul class="avdev-arqs">${arqs}</ul></div>` : ""}`;
    }).join("");
    const juntar = lista.map((a) => `"juntar ${esc(a.branch)} na main"`).join(" ou ");
    const fundo = document.createElement("div");
    fundo.className = "avdev-fundo";
    fundo.innerHTML = `<div class="avdev-modal" role="dialog" aria-modal="true">
      <header><h2>Alterações nos ambientes de teste (ainda fora da produção)</h2><button type="button" class="btn btn-fechar" data-fechar>Fechar</button></header>
      <div class="avdev-corpo">
        ${blocos}
        <div class="avdev-passos">
          <strong>Como levar para a produção</strong>
          <ol>
            <li>Teste no ambiente de teste (usa os dados reais).</li>
            <li>Se estiver tudo certo, peça ao Claude: <b>${juntar}</b>.</li>
            <li>Rode o <b>deploy.bat</b>.</li>
          </ol>
        </div>
      </div>
    </div>`;
    fundo.addEventListener("click", (e) => {
      if (e.target === fundo || (e.target && e.target.hasAttribute && e.target.hasAttribute("data-fechar"))) fundo.remove();
    });
    document.body.appendChild(fundo);
  }

  function linhaMenu(amb, atual) {
    const d = dados[amb.chave];
    const aqui = atual && atual.chave === amb.chave;
    const pend = pendentesDe(amb);
    let sub;
    if (d === null) sub = "branch ainda não existe";
    else if (!d) sub = "consultando…";
    else if (pend) sub = pend + (pend === 1 ? " alteração" : " alterações") + " fora da produção";
    else if (d.atrasadoPor) sub = "sem alterações • falta atualizar com a produção";
    else sub = "igual à produção";
    const versao = d && d.versaoBase ? "v" + d.versaoBase + " • " : "";
    return `<div class="avdev-linha${aqui ? " aqui" : ""}">
      <i data-lucide="flask-conical" style="width:16px;height:16px;color:${amb.cor};flex-shrink:0;"></i>
      <div class="avdev-txt"><span class="avdev-nome">${esc(amb.nome)}${aqui ? " (você está aqui)" : ""}</span>
        <span class="avdev-sub${pend ? " pend" : ""}">${esc(versao + sub)}</span></div>
      ${pend ? `<button type="button" class="avdev-btn" data-avdev="resumo" data-amb="${esc(amb.chave)}">O que mudou</button>` : ""}
      ${aqui || d === null ? "" : `<a class="avdev-btn" href="${esc(amb.url + caminhoAtual())}" title="Abrir esta tela no ${esc(amb.nome)}">Abrir</a>`}
    </div>`;
  }

  // Bolha "Produção | Testes" na barra do topo, só para administradores.
  function pintarAlternador() {
    const barra = document.querySelector(".topbar-actions.topbar-support-wrap") || document.querySelector(".topbar-actions");
    let alt = document.getElementById("avdev-alt");
    if (barra && !ehAdmin() && ambientesDoDev().length) {
      pintarAlternadorDev(barra);
      return;
    }
    if (!barra || !ehAdmin()) {
      if (alt) alt.remove();
      menuAberto = false;
      return;
    }
    if (!alt) {
      alt = document.createElement("div");
      alt.id = "avdev-alt";
      alt.className = "avdev-alt";
      barra.insertBefore(alt, barra.firstChild);
    }
    const atual = ambienteAtual();
    const naProd = !atual;
    const totalPend = AMBIENTES.reduce((s, a) => s + pendentesDe(a), 0);
    const rotuloTeste = atual ? atual.nome : "Testes" + (totalPend ? " +" + totalPend : "");
    const tituloTeste = totalPend
      ? comPendencia().map((a) => a.nome + ": " + pendentesDe(a)).join(" • ") + " fora da produção"
      : "Ambientes de teste sem alterações fora da produção";
    alt.innerHTML = `<a class="prod${naProd ? " on" : ""}" ${naProd ? "" : `href="${URL_PRODUCAO + esc(caminhoAtual())}"`} title="${naProd ? "Você está na produção" : "Abrir esta tela na produção"}"><i data-lucide="globe" style="width:13px;height:13px;"></i>Produção${versaoProducao ? " v" + versaoProducao : ""}</a>`
      + `<button type="button" class="${atual ? "on" : ""}" style="${atual ? "background:" + atual.cor + ";" : ""}" data-avdev="menu" title="${esc(tituloTeste)}" aria-expanded="${menuAberto}">`
      + `<i data-lucide="flask-conical" style="width:13px;height:13px;"></i>${esc(rotuloTeste)}${totalPend && !atual ? '<span class="avdev-ponto"></span>' : ""}<i data-lucide="chevron-down" style="width:13px;height:13px;"></i></button>`
      + (menuAberto ? `<div class="avdev-menu" role="menu"><div class="avdev-menu-tit">Ambientes de teste</div>${AMBIENTES.map((a) => linhaMenu(a, atual)).join("")}</div>` : "");
    alt.querySelectorAll("[data-avdev]").forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        const acao = b.getAttribute("data-avdev");
        if (acao === "menu") { menuAberto = !menuAberto; pintarAlternador(); }
        if (acao === "resumo") { menuAberto = false; pintarAlternador(); abrirResumo(b.getAttribute("data-amb")); }
      };
    });
    if (typeof window.crmCriarIcones === "function") window.crmCriarIcones(alt);
    else if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
  }

  // ===== Alternador para os desenvolvedores (não administradores) =====
  // Quem entra numa bolha fica registrado no Supabase (ambientes_dev: uma linha por e-mail e bolha). Assim, na produção,
  // essa pessoa também vê a bolha "Produção | Teste X" para ir e voltar na mesma tela.
  const DEV_COLECAO = "ambientes_dev";
  let meusAmbientes = null; // lista de chaves; null = ainda não consultado
  let registrouDev = false;

  function emailReal() {
    const u = window.AppState && window.AppState.currentUser;
    return String((u && u.email) || "").trim().toLowerCase();
  }

  function ambientesDoDev() {
    const chaves = new Set(meusAmbientes || []);
    const atual = ambienteAtual();
    if (atual) chaves.add(atual.chave);
    return AMBIENTES.filter((a) => chaves.has(a.chave));
  }

  async function sincronizarDev() {
    const email = emailReal();
    if (!email || !window.DadosNucleo) return;
    await window.DadosNucleo.pronto;
    const sb = window.sb;
    if (!sb) return;
    const atual = ambienteAtual();
    if (atual && !registrouDev) {
      registrouDev = true;
      try {
        const r = await sb.from(DEV_COLECAO).upsert(
          { email, ambiente: atual.chave, acessado_em: new Date().toISOString() },
          { onConflict: "email,ambiente" }
        );
        if (r.error) throw r.error;
      } catch (e) {
        console.warn("[Ambientes de teste] Não foi possível registrar o acesso à bolha:", e);
      }
    }
    if (meusAmbientes !== null) return;
    const cache = ler("integra_meus_ambientes", sessionStorage);
    if (cache) {
      try { meusAmbientes = JSON.parse(cache); return; } catch (e) {}
    }
    try {
      const r = await sb.from(DEV_COLECAO).select("ambiente").eq("email", email);
      if (r.error) throw r.error;
      meusAmbientes = (r.data || []).map((l) => l.ambiente).filter((k) => AMBIENTES.some((a) => a.chave === k));
      gravar("integra_meus_ambientes", JSON.stringify(meusAmbientes), sessionStorage);
    } catch (e) {
      meusAmbientes = [];
    }
  }

  function pintarAlternadorDev(barra) {
    let alt = document.getElementById("avdev-alt");
    if (!alt) {
      alt = document.createElement("div");
      alt.id = "avdev-alt";
      alt.className = "avdev-alt";
      barra.insertBefore(alt, barra.firstChild);
    }
    const atual = ambienteAtual();
    const naProd = !atual;
    alt.innerHTML = `<a class="prod${naProd ? " on" : ""}" ${naProd ? "" : `href="${URL_PRODUCAO + esc(caminhoAtual())}"`} title="${naProd ? "Você está na produção" : "Abrir esta tela na produção"}"><i data-lucide="globe" style="width:13px;height:13px;"></i>Produção</a>`
      + ambientesDoDev().map((a) => {
        const aqui = atual && atual.chave === a.chave;
        return `<a class="${aqui ? "on" : ""}" style="${aqui ? "background:" + a.cor + ";cursor:default;" : ""}" ${aqui ? "" : `href="${esc(a.url + caminhoAtual())}"`} title="${aqui ? "Você está no " + esc(a.nome) : "Abrir esta tela no " + esc(a.nome)}"><i data-lucide="flask-conical" style="width:13px;height:13px;"></i>${esc(a.nome)}</a>`;
      }).join("");
    if (typeof window.crmCriarIcones === "function") window.crmCriarIcones(alt);
    else if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
  }

  function assinaturaPendencias() {
    return comPendencia().map((a) => {
      const c = dados[a.chave].commits;
      return a.chave + ":" + (c.length ? c[c.length - 1].sha : "");
    }).join("|");
  }

  function pintar() {
    pintarAlternador();
    const box = lugar();
    if (!box) return;
    estilo();
    const atual = ambienteAtual();
    let html = "";
    if (atual) {
      const situacao = textoMinha();
      const pendente = minhaSolic && minhaSolic.status === "pendente";
      html += `<div class="avdev-barra teste" style="border-color:${atual.cor};"><span><strong>Ambiente de teste ${esc(atual.pessoa)}</strong> (branch ${esc(atual.branch)}). Esta não é a produção, mas os dados são reais (Sienge e banco do Integra): o que for gravado aqui vale de verdade.${situacao ? `<br><strong>${situacao}</strong>` : ""}</span>
        <span class="avdev-acoes"><button type="button" class="avdev-btn verde" data-avdev="encaminhar" title="Pede ao administrador para levar as alterações deste ambiente para a produção">${pendente ? "Atualizar solicitação" : "Encaminhar para produção"}</button></span></div>`;
    }
    if (adminReal() && solicPendentes.length) {
      const n = solicPendentes.length;
      const quem = solicPendentes.map((s) => esc(s.ambienteNome || ambientePorChave(s.ambiente).nome)).join(", ");
      html += `<div class="avdev-barra solic">
        <span><strong>${n === 1 ? "1 solicitação" : n + " solicitações"} de envio para a produção</strong> aguardando você: ${quem}.</span>
        <span class="avdev-acoes"><button type="button" class="avdev-btn verde" data-avdev="solicitacoes">Ver solicitações</button></span>
      </div>`;
    }
    const pend = comPendencia();
    const assinatura = assinaturaPendencias();
    if (!atual && ehAdmin() && pend.length && ler(DISPENSADO) !== assinatura) {
      const total = pend.reduce((s, a) => s + pendentesDe(a), 0);
      const quem = pend.map((a) => esc(a.nome) + " (" + pendentesDe(a) + ")").join(", ");
      html += `<div class="avdev-barra alteracoes">
        <span><strong>Há ${total} ${total === 1 ? "alteração" : "alterações"} nos ambientes de teste</strong> que ainda não ${total === 1 ? "está" : "estão"} na produção: ${quem}. Quer ver antes de levar para a produção?</span>
        <span class="avdev-acoes">
          <button type="button" class="avdev-btn forte" data-avdev="resumo">Ver o que mudou</button>
          <button type="button" class="avdev-btn" data-avdev="dispensar">Dispensar</button>
        </span>
      </div>`;
    }
    box.innerHTML = html;
    box.querySelectorAll("[data-avdev]").forEach((b) => {
      b.onclick = () => {
        const acao = b.getAttribute("data-avdev");
        if (acao === "resumo") abrirResumo();
        if (acao === "dispensar") { gravar(DISPENSADO, assinatura); pintar(); }
        if (acao === "encaminhar") abrirEncaminhar();
        if (acao === "solicitacoes") abrirSolicitacoes();
      };
    });
  }

  // Leitura do GitHub: pelo servidor do Integra (/api/github-leitura, com a chave da Vercel, funciona com o
  // repositório privado). Se a chave ainda não foi cadastrada (503 semToken), lê direto do GitHub, como antes.
  let leituraDireta = false;
  async function lerGithub(caminho, headers) {
    if (!leituraDireta) {
      try {
        const r = await fetch("/api/github-leitura?c=" + encodeURIComponent(caminho), { headers, cache: "no-store" });
        if (r.status !== 503) return r;
        leituraDireta = true;
      } catch (e) {
        leituraDireta = true;
      }
    }
    return fetch(API + "/" + caminho, { headers, cache: "no-store" });
  }

  // Consulta condicional (ETag): se nada mudou, o GitHub responde 304.
  async function pedir(url) {
    const chave = "integra_gh_" + url;
    let salvo = null;
    try { salvo = JSON.parse(ler(chave, sessionStorage) || "null"); } catch (e) { salvo = null; }
    const headers = { Accept: "application/vnd.github+json" };
    if (salvo && salvo.etag) headers["If-None-Match"] = salvo.etag;
    const res = await lerGithub(String(url).replace(API + "/", ""), headers);
    if (res.status === 304 && salvo) return salvo.corpo;
    if (!res.ok) return salvo ? salvo.corpo : null;
    const corpo = await res.json();
    gravar(chave, JSON.stringify({ etag: res.headers.get("ETag") || "", corpo }), sessionStorage);
    return corpo;
  }

  // Telas citadas nas linhas alteradas (data-tab="x", id="tab-x", switchTab('x')).
  function abasDoPatch(files) {
    const achadas = new Set();
    const re = /(?:data-tab=["']|id=["']tab-|switchTab\(\s*["'])([a-z0-9_][a-z0-9_-]*)/gi;
    (files || []).forEach((f) => {
      String(f.patch || "").split("\n").forEach((linha) => {
        if (!/^[+-]/.test(linha) || /^(\+\+\+|---)/.test(linha)) return;
        let m;
        re.lastIndex = 0;
        while ((m = re.exec(linha))) achadas.add(m[1]);
      });
    });
    return Array.from(achadas).slice(0, 40);
  }

  // Comparação entre dois commits nunca muda: guarda pelo par de SHAs e não pergunta de novo.
  async function comparar(shaMain, shaBranch) {
    const chave = "integra_cmp3_" + shaMain.slice(0, 12) + "_" + shaBranch.slice(0, 12);
    try { const s = JSON.parse(ler(chave, sessionStorage) || "null"); if (s) return s; } catch (e) {}
    const res = await lerGithub("compare/" + shaMain + "..." + shaBranch, { Accept: "application/vnd.github+json" });
    if (!res.ok) return null;
    const j = await res.json();
    const corpo = {
      commits: (j.commits || []).map((c) => ({ sha: c.sha, parents: (c.parents || []).map((p) => ({ sha: p.sha })), commit: { message: c.commit && c.commit.message, author: c.commit && c.commit.author }, author: c.author ? { login: c.author.login } : null })),
      files: (j.files || []).map((f) => ({ filename: f.filename, status: f.status, additions: Number(f.additions) || 0, deletions: Number(f.deletions) || 0 })),
      abas: abasDoPatch(j.files || []),
      baseMsg: j.merge_base_commit && j.merge_base_commit.commit && j.merge_base_commit.commit.message,
      atrasadoPor: Number(j.behind_by) || 0
    };
    gravar(chave, JSON.stringify(corpo), sessionStorage);
    return corpo;
  }

  async function mensagemDoCommit(sha) {
    const chave = "integra_msg_" + sha.slice(0, 12);
    const s = ler(chave, sessionStorage);
    if (s != null) return s;
    const res = await lerGithub("commits/" + sha, { Accept: "application/vnd.github+json" });
    if (!res.ok) return "";
    const j = await res.json();
    const msg = String((j.commit && j.commit.message) || "");
    gravar(chave, msg, sessionStorage);
    return msg;
  }

  function versaoDe(msg) {
    const m = /v1\.0\.(\d+)/.exec(String(msg || ""));
    return m ? Number(m[1]) : 0;
  }

  function versaoDaPagina() {
    const spans = document.querySelectorAll(".sidebar span, aside span, span");
    for (let i = 0; i < spans.length; i++) {
      const m = /^\s*v1\.0\.(\d+)/.exec(spans[i].textContent || "");
      if (m) return Number(m[1]);
    }
    return 0;
  }

  async function consultar() {
    const branches = await pedir(API + "/branches?per_page=100");
    if (!Array.isArray(branches)) return;
    const sha = {};
    branches.forEach((b) => { if (b && b.name && b.commit) sha[b.name] = b.commit.sha; });
    const shaMain = sha.main;
    if (!shaMain) return;
    for (const amb of AMBIENTES) {
      if (!sha[amb.branch]) { dados[amb.chave] = null; continue; }
      try {
        const cmp = await comparar(shaMain, sha[amb.branch]);
        if (!cmp) continue; // falha temporária: mantém o que já tinha
        dados[amb.chave] = { commits: cmp.commits, files: cmp.files, versaoBase: versaoDe(cmp.baseMsg), atrasadoPor: cmp.atrasadoPor, sha: sha[amb.branch] };
      } catch (e) {}
    }
    // Na produção, a versão é a da própria página (rodapé do menu). No teste, lê a mensagem do último commit da main.
    let vp = ambienteAtual() ? 0 : versaoDaPagina();
    if (!vp) vp = versaoDe(await mensagemDoCommit(shaMain).catch(() => ""));
    if (vp) versaoProducao = vp;
  }

  // ===== Solicitações de envio para a produção =====
  // O desenvolvedor, no ambiente de teste, clica em "Encaminhar para produção": grava um pedido em
  // Supabase (tabela solicitacoes_producao) com o resumo do que mudou. O administrador de verdade
  // (não quem está em "Ver como administrador") recebe um pop-up com o pedido e aprova ou recusa.
  // Aprovar só registra a decisão: a publicação continua sendo "juntar <branch> na main" + deploy.bat.
  const SOLIC = "solicitacoes_producao";
  const VISTAS = "integra_solic_vistas";
  let solicPendentes = [];
  let minhaSolic = null;
  let ouvindoSolic = false;

  // Solicitações no Supabase (tabela solicitacoes_producao, via window.DadosEngenharia). solicitante {email, nome}
  // é achatado em solicitante_email / solicitante_nome (filtros usam o nome da coluna).
  function fb() {
    const DE = window.DadosEngenharia;
    return DE ? { tab: DE.tabela(SOLIC) } : null;
  }

  function adminReal() {
    try { return typeof window.crmAdministradorReal === "function" && !!window.crmAdministradorReal(); } catch (e) { return false; }
  }

  function usuarioReal() {
    const u = (window.AppState && window.AppState.currentUser) || {};
    const nome = (typeof window.crmNomeReal === "function" && window.crmNomeReal()) || u.name || "";
    return { nome: String(nome), email: String(u.email || "").toLowerCase() };
  }

  function ambientePorChave(chave) {
    return AMBIENTES.find((a) => a.chave === chave) || { chave, nome: chave, branch: chave, cor: "#475569", url: URL_PRODUCAO };
  }

  async function compararAmbiente(amb) {
    const branches = await pedir(API + "/branches?per_page=100");
    if (!Array.isArray(branches)) return null;
    const m = branches.find((b) => b && b.name === "main");
    const b = branches.find((x) => x && x.name === amb.branch);
    if (!m || !b) return null;
    const cmp = await comparar(m.commit.sha, b.commit.sha);
    if (!cmp) return null;
    return { commits: cmp.commits, files: cmp.files, abas: cmp.abas || [], sha: b.commit.sha, shaMain: m.commit.sha, versaoBase: versaoDe(cmp.baseMsg) };
  }

  function resumoDe(d) {
    const commits = alteracoesUteis(d).slice().reverse().map((c) => {
      const msg = String((c.commit && c.commit.message) || "").trim();
      return {
        sha: String(c.sha || "").slice(0, 12),
        shaCompleto: /^[0-9a-f]{40}$/.test(String(c.sha || "")) ? String(c.sha) : "",
        titulo: msg.split("\n")[0].slice(0, 300),
        corpo: msg.split("\n").slice(1).join("\n").trim().slice(0, 2000),
        autor: (c.commit && c.commit.author && c.commit.author.name) || (c.author && c.author.login) || "",
        data: (c.commit && c.commit.author && c.commit.author.date) || ""
      };
    });
    const arquivos = ((d && d.files) || []).slice(0, 300).map((f) => ({
      nome: f.filename, status: f.status, mais: Number(f.additions) || 0, menos: Number(f.deletions) || 0
    }));
    const totais = {
      commits: commits.length,
      arquivos: arquivos.length,
      mais: arquivos.reduce((s, f) => s + f.mais, 0),
      menos: arquivos.reduce((s, f) => s + f.menos, 0)
    };
    return { commits, arquivos, totais, abas: (d && d.abas) || [] };
  }

  function num(n) {
    return Number(n || 0).toLocaleString("pt-BR");
  }

  // ---- Telas do menu: dizem ONDE mudou ----
  let menuCache = null;
  function menuTelas() {
    if (menuCache && menuCache.length) return menuCache;
    const lista = [];
    document.querySelectorAll("li[data-tab]").forEach((li) => {
      const tab = li.getAttribute("data-tab");
      if (!tab || lista.some((x) => x.tab === tab)) return;
      const a = li.querySelector("a");
      const nome = a ? a.textContent.trim().replace(/\s+/g, " ") : tab;
      const partes = [];
      let ul = li.parentElement;
      while (ul && ul.tagName === "UL") {
        const pai = ul.parentElement;
        if (!pai || pai.tagName !== "LI") break;
        const t = pai.querySelector(":scope > a span") || pai.querySelector(":scope > a");
        const txt = t ? t.textContent.trim().replace(/\s+/g, " ") : "";
        if (txt) partes.unshift(txt);
        ul = pai.parentElement;
      }
      lista.push({ tab, nome, caminho: partes.concat(nome).join(" › ") });
    });
    menuCache = lista;
    return lista;
  }

  function telaPorTab(tab) {
    return menuTelas().find((t) => t.tab === tab) || null;
  }

  function semAcento(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }

  // Nome da tela como frase comparável: sem acento, sem o que está entre parênteses, só letras e números.
  function fraseTela(s) {
    return " " + semAcento(String(s || "").replace(/\([^)]*\)/g, " ")).replace(/[^a-z0-9%]+/g, " ").trim() + " ";
  }

  // Telas cujo nome inteiro aparece no texto. Se um nome está dentro de outro que também apareceu
  // ("Fluxo de caixa" dentro de "Fluxo de caixa diário"), fica só o mais longo.
  function telasNoTexto(menu, texto, exigirCaminho) {
    const t = fraseTela(texto);
    if (t.trim().length < 3) return [];
    const genericos = ["configuracoes", "dashboard", "acompanhamento", "relatorios", "registro", "geral", "configuracao"];
    const achadas = menu.filter((m) => {
      const nome = fraseTela(m.nome);
      const palavras = nome.trim().split(" ").filter(Boolean);
      if (!palavras.length) return false;
      // Nome de uma palavra só e genérico ("Configurações") não identifica tela nenhuma.
      if (palavras.length < 2 && genericos.indexOf(palavras[0]) >= 0) return false;
      if (t.indexOf(nome) < 0) return false;
      if (!exigirCaminho) return true;
      // Na linha "Onde:", nome genérico só vale com o menu pai junto ("Caixa e Banco > Configurações").
      const partes = String(m.caminho || "").split("›").map(fraseTela);
      return palavras.length >= 2 || partes.length < 2 || t.indexOf(partes[partes.length - 2]) >= 0;
    });
    return achadas.filter((m) => !achadas.some((o) => o !== m
      && fraseTela(o.nome).length > fraseTela(m.nome).length
      && fraseTela(o.nome).indexOf(fraseTela(m.nome)) >= 0)).map((m) => m.tab);
  }

  // Linhas "Onde:" / "Onde fica:" dos commits (aceita "- Onde fica: ..." também).
  function textoOnde(r) {
    const linhas = [];
    ((r && r.commits) || []).forEach((c) => {
      String(c.corpo || "").split("\n").forEach((l) => {
        const m = /^[\s\-•*]*onde( fica)?\s*:\s*(.+)$/i.exec(l);
        if (m) linhas.push(m[2]);
      });
    });
    return linhas.join(" \n ");
  }

  // Arquivo alterado -> aba. Igual ao id da aba vence; senão o id termina com o nome do arquivo
  // (caixa-diario.js -> fluxo-caixa-diario) ou o arquivo começa com o id ("orcamento-dfc" -> "orcamento").
  function telasDoArquivo(menu, nomeArquivo) {
    const base = semAcento(String(nomeArquivo || "").split("/").pop().replace(/\.(js|css|html)$/i, "")).replace(/_/g, "-");
    if (!base || ["app", "index", "style", "data", "firebase-config", "aviso-develop", "config", "utils"].indexOf(base) >= 0) return [];
    const ids = menu.map((t) => ({ tab: t.tab, tb: semAcento(t.tab).replace(/_/g, "-") }));
    const iguais = ids.filter((x) => x.tb === base);
    if (iguais.length) return iguais.map((x) => x.tab);
    const fim = ids.filter((x) => x.tb.endsWith("-" + base));
    if (fim.length) return fim.map((x) => x.tab);
    return ids.filter((x) => base.indexOf(x.tb + "-") === 0).map((x) => x.tab);
  }

  // Sugestão automática de "Onde mudou", da mais confiável para a menos:
  // 1) linha "Onde:" do commit; 2) telas citadas nas linhas alteradas; 3) nome do arquivo alterado.
  // Só sem nada disso entra o texto (título e descrição), exigindo o nome inteiro da tela.
  function sugerirTelas(r, descricao) {
    const menu = menuTelas();
    const achadas = new Set();
    telasNoTexto(menu, textoOnde(r), true).forEach((t) => achadas.add(t));
    ((r && r.abas) || []).forEach((t) => { if (telaPorTab(t)) achadas.add(t); });
    ((r && r.arquivos) || []).forEach((f) => telasDoArquivo(menu, f.nome).forEach((t) => achadas.add(t)));
    if (!achadas.size) {
      const texto = [descricao || ""].concat(((r && r.commits) || []).map((c) => c.titulo || "")).join(" \n ");
      telasNoTexto(menu, texto, false).forEach((t) => achadas.add(t));
    }
    return Array.from(achadas).slice(0, 8);
  }

  // Tira o jargão das mensagens de commit ("feat:", "Co-authored-by"...).
  function frase(t) {
    const s = String(t || "").replace(/^\s*(feat|fix|chore|refactor|style|docs|test|perf|build|ci|hotfix)(\([^)]*\))?!?\s*:\s*/i, "").trim();
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
  }

  function corpoSimples(c) {
    return String(c || "").split("\n").map((l) => l.trim())
      .filter((l) => l && !/^(co-authored-by|signed-off-by|reviewed-by)\s*:/i.test(l)).join("\n");
  }

  // Tópicos que o commit pode trazer no corpo, um por linha:
  //   Novo: ...  /  Como funciona: ...  /  Onde: ...  /  Parecido na produção: ...
  const TOPICOS = [
    ["novo", /^(novo|nova|novidade)\s*:\s*/i, "O que é novo"],
    ["como", /^como funciona\s*:\s*/i, "Como funciona"],
    ["onde", /^onde( fica)?\s*:\s*/i, "Onde fica"],
    ["parecido", /^(parecido|j[aá] existe)[^:]*:\s*/i, "Já existe parecido na produção?"]
  ];

  function topicosDe(corpo) {
    const topicos = {};
    const resto = [];
    corpoSimples(corpo).split("\n").forEach((l) => {
      const t = TOPICOS.find((x) => x[1].test(l));
      if (t) topicos[t[0]] = (topicos[t[0]] ? topicos[t[0]] + " " : "") + l.replace(t[1], "").trim();
      else if (l) resto.push(l);
    });
    return { topicos, resto: resto.join("\n") };
  }

  // Só mostra imagem guardada no Storage do Integra (link /arquivo?p=...; o link antigo do Firebase ainda vale até a virada).
  function printSeguro(u) {
    const s = String(u || "");
    return /^\/arquivo\?p=[^"'<>\s]+$/.test(s)
      || /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/crm-gestao-mldu\.firebasestorage\.app\/o\//.test(s);
  }

  function htmlPrints(lista, editavel, sha) {
    const urls = (lista || []).filter(printSeguro);
    if (!urls.length && !editavel) return "";
    return `<div class="avsol-prints">${urls.map((u, i) => `<span class="avsol-print"><a href="${esc(u)}" target="_blank" rel="noopener" title="Abrir o print"><img src="${esc(u)}" alt="Print da alteração" loading="lazy"></a>${editavel ? `<button type="button" class="avsol-print-x" data-tirar="${esc(sha)}" data-i="${i}" title="Tirar este print"><span class="ico-lixeira" aria-hidden="true"></span></button>` : ""}</span>`).join("")}
      ${editavel && urls.length < 3 ? `<label class="avsol-anexar"><input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden data-print="${esc(sha)}"><i data-lucide="image-plus" style="width:14px;height:14px;"></i> Anexar print</label>` : ""}</div>`;
  }

  /** Uma alteração: título, tópicos (novo, como funciona, onde, parecido), prints e, para o administrador, "publicar até aqui". */
  function htmlCommit(c, opts) {
    const o = opts || {};
    const { topicos, resto } = topicosDe(c.corpo);
    const tops = TOPICOS.filter((t) => topicos[t[0]]).map((t) => `<div class="avsol-top"><b>${esc(t[2])}</b><span>${esc(topicos[t[0]])}</span></div>`).join("");
    const radio = o.escolher && c.shaCompleto
      ? `<label class="avsol-ate"><input type="radio" name="avsol-ate-${esc(o.id)}" value="${esc(c.shaCompleto)}" ${o.marcado === c.shaCompleto ? "checked" : ""}> Publicar até aqui</label>`
      : "";
    return `<div class="avsol-ci-cab"><strong>${esc(frase(c.titulo))}</strong>${radio}</div>
      ${o.meta ? `<div class="avdev-meta">${o.meta}</div>` : ""}
      ${tops ? `<div class="avsol-tops">${tops}</div>` : ""}
      ${resto ? `<span class="avsol-det">${esc(resto)}</span>` : ""}
      ${htmlPrints((o.prints || {})[c.sha], !!o.upload, c.sha)}`;
  }

  function tamanhoDe(t) {
    const n = (Number(t && t.mais) || 0) + (Number(t && t.menos) || 0);
    if (n < 80) return ["pequena", "peq"];
    if (n < 400) return ["média", "med"];
    return ["grande", "gde"];
  }

  function htmlTelas(tabs, amb, automatico) {
    if (!tabs || !tabs.length) return `<div class="avsol-semtela">Tela não informada.</div>`;
    return `<div class="avsol-telas">${tabs.map((tab) => {
      const t = telaPorTab(tab);
      const link = amb && amb.url ? `<a href="${esc(amb.url + "?tela=" + encodeURIComponent(tab))}" target="_blank" rel="noopener" title="Abrir esta tela na bolha">ver na bolha ›</a>` : "";
      return `<span class="avsol-tela"><i data-lucide="map-pin" style="width:13px;height:13px;"></i>${esc(t ? t.caminho : tab)}${link}</span>`;
    }).join("")}</div>${automatico ? `<div class="avsol-meta2">Identificado automaticamente pelo que foi alterado.</div>` : ""}`;
  }

  // Resumo em linguagem simples + detalhes técnicos recolhidos.
  // 08/12/2026: assunto da alteração = o caminho da linha "Onde fica" (até dois níveis do menu, ex. "Órion › Book de resultados").
  function assuntoDe(c) {
    let onde = "";
    String((c && c.corpo) || "").split("\n").some((l) => { const m = /^[\s\-•*]*onde( fica)?\s*:\s*(.+)$/i.exec(l); if (m) onde = m[2]; return !!m; });
    let t = String(onde || "").split(/\s+e\s+|;|\(|\.(\s|$)/)[0] || "";
    const partes = t.split(/\s*[›>]\s*/).map((x) => x.split(",")[0].trim()).filter(Boolean);
    if (!partes.length) {
      // Sem "Onde fica": o começo do título antes dos dois pontos ("Book de resultados: …" → "Book de resultados").
      const m = /^([^:]{3,60}):\s/.exec(frase((c && c.titulo) || ""));
      return m ? m[1].trim() : "Outros assuntos";
    }
    return partes.slice(0, 2).join(" › ");
  }
  // 11/12/2026: módulo e item do menu de cada alteração (para o administrador ler o pedido agrupado).
  // 1) assunto ("Onde fica" ou prefixo do título) achado no menu do Integra -> caminho completo do menu;
  // 2) senão, o próprio assunto ("Módulo › Item"); 3) senão, "Outros".
  function moduloItemDe(c) {
    const assunto = assuntoDe(c);
    if (assunto && assunto !== "Outros assuntos") {
      const menu = menuTelas();
      const ultimo = assunto.split(/\s*›\s*/).pop();
      const tabs = telasNoTexto(menu, ultimo, false);
      const t = tabs.length ? telaPorTab(tabs[0]) : null;
      const partes = String((t && t.caminho) || assunto).split(/\s*›\s*/).filter(Boolean);
      if (partes.length > 1) return { modulo: partes[0], item: partes.slice(1).join(" › ") };
      return { modulo: t ? partes[0] : "Outros", item: partes[0] };
    }
    return { modulo: "Outros", item: "Outros assuntos" };
  }
  function gruposMenu(lista) {
    const mods = [], porMod = {};
    (lista || []).forEach((c, i) => {
      const { modulo, item } = moduloItemDe(c);
      if (!porMod[modulo]) { porMod[modulo] = { modulo, itens: [], porItem: {} }; mods.push(porMod[modulo]); }
      const m = porMod[modulo];
      if (!m.porItem[item]) { m.porItem[item] = { item, lista: [], manut: [] }; m.itens.push(m.porItem[item]); }
      (ehManutencao(c) ? m.porItem[item].manut : m.porItem[item].lista).push([c, i]);
    });
    mods.sort((a, b) => (a.modulo === "Outros") - (b.modulo === "Outros"));
    return mods;
  }
  // Frases do resumo sem IA: títulos sem o prefixo do assunto, sem repetição.
  function frasesSimples(item, pares) {
    const vistos = new Set(), out = [];
    pares.forEach(([c]) => {
      const t = frase(c.titulo).replace(/^[^:]{3,60}:\s*/, "");
      const k = t.toLowerCase();
      if (t && !vistos.has(k)) { vistos.add(k); out.push(t.charAt(0).toUpperCase() + t.slice(1)); }
    });
    return out;
  }
  function htmlResumoMenu(lista, ia) {
    const mods = gruposMenu(lista);
    if (!mods.length) return "";
    const porChave = {};
    ((ia && ia.grupos) || []).forEach((g) => { porChave[g.modulo + "|" + g.item] = g.frases || []; });
    return `<div class="avsol-resumo"><div class="avsol-tit">Resumo para o administrador${ia ? "" : ` <span class="avsol-meta2 avsol-resumo-st">${ia === null ? "" : "resumindo com a IA…"}</span>`}</div>
      ${mods.map((m) => `<div class="avsol-res-mod"><b class="avsol-res-modnome">${esc(m.modulo)}</b>
        ${m.itens.map((it) => {
          const n = it.lista.length + it.manut.length;
          const fr = porChave[m.modulo + "|" + it.item];
          const simples = frasesSimples(it.item, it.lista);
          const linhas = fr && fr.length ? fr : simples.slice(0, 5);
          const resto = fr && fr.length ? 0 : Math.max(0, simples.length - 5);
          return `<div class="avsol-res-item"><div><b>${esc(it.item)}</b> <span class="avsol-meta2">${n} ${n === 1 ? "alteração" : "alterações"}</span></div>
            <ul>${linhas.map((l) => `<li>${esc(l)}</li>`).join("")}${resto ? `<li class="avsol-meta2">e mais ${resto} ${resto === 1 ? "ajuste" : "ajustes"} (veja a lista abaixo)</li>` : ""}</ul></div>`;
        }).join("")}</div>`).join("")}
    </div>`;
  }

  // Alteração de manutenção (trazer a produção, corrigir conflito, só versão): não muda nada para quem usa.
  function ehManutencao(c) {
    return /^(traz as novidades da main|corrige marcas de conflito|merge\b)/i.test(String((c && c.titulo) || "").trim());
  }
  function htmlCobertas(itens, n, manut) {
    if (!n) return "";
    return `<details class="avsol-cobertas"><summary>${n} ${n === 1 ? "alteração recolhida" : "alterações recolhidas"} (${manut ? "manutenção ou já cobertas por outras mais novas" : "já cobertas por outras mais novas"}; continuam indo junto)</summary>
      <ul class="avsol-lista avsol-cis">${itens}</ul></details>`;
  }
  /** Liga os botões "Por assunto / Em ordem" de uma lista de alterações. */
  function ligarVisoes(caixa) {
    if (!caixa) return;
    caixa.querySelectorAll(".avsol-visao").forEach((b) => {
      b.onclick = () => {
        const v = b.getAttribute("data-visao");
        const area = b.closest(".avsol-alteracoes") || caixa;
        area.querySelectorAll(".avsol-visao").forEach((x) => x.classList.toggle("on", x === b));
        area.querySelectorAll("[data-visao-lista]").forEach((ul) => { ul.style.display = ul.getAttribute("data-visao-lista") === v ? "" : "none"; });
      };
    });
  }
  /** Com a análise dos blocos: recolhe, em cada assunto, as alterações que só trocam versão ou que outras mais novas
   *  substituíram por inteiro (todas as linhas delas foram mexidas de novo). Elas continuam no pedido. */
  function marcarCobertas(caixa, a) {
    if (!caixa || !a || !Array.isArray(a.blocos)) return;
    const info = {};
    a.blocos.forEach((b) => (b.commits || []).forEach((c) => {
      if (c.soVersao) info[String(c.sha).slice(0, 12)] = "só troca a versão dos arquivos";
      else if (c.coberto) info[String(c.sha).slice(0, 12)] = c.cobertoPor ? "substituída por: " + frase(c.cobertoPor) : "substituída por alterações mais novas";
    }));
    const area = caixa.querySelector('[data-visao-lista="assunto"]');
    if (!area) return;
    area.querySelectorAll(".avsol-grupo > details").forEach((g) => {
      const vivos = g.querySelector(":scope > ul.avsol-cis");
      if (!vivos) return;
      const mover = Array.from(vivos.querySelectorAll(":scope > li.avsol-ci")).filter((x) => info[x.getAttribute("data-sha")]);
      if (!mover.length) return;
      let cob = g.querySelector(":scope > details.avsol-cobertas");
      if (!cob) { g.insertAdjacentHTML("beforeend", htmlCobertas("", 1, false)); cob = g.querySelector(":scope > details.avsol-cobertas"); cob.querySelector("ul").innerHTML = ""; }
      const ul = cob.querySelector("ul");
      mover.forEach((x) => {
        x.classList.add("coberta");
        const cab = x.querySelector(".avsol-ci-cab strong");
        if (cab && !x.querySelector(".avsol-motivo-cob")) cab.insertAdjacentHTML("afterend", `<span class="avsol-motivo-cob">${esc(info[x.getAttribute("data-sha")])}</span>`);
        ul.appendChild(x);
      });
      const n = ul.querySelectorAll(":scope > li").length;
      cob.querySelector("summary").textContent = n + (n === 1 ? " alteração recolhida" : " alterações recolhidas") + " (manutenção ou já cobertas por outras mais novas; continuam indo junto)";
      if (!vivos.children.length) vivos.style.display = "none";
    });
  }

  function htmlVisual(r, extraTecnico, opts) {
    const t = (r && r.totais) || { commits: 0, arquivos: 0, mais: 0, menos: 0 };
    const tam = tamanhoDe(t);
    const lista = (r && r.commits) || [];
    // 08/12/2026: duas formas de ver a mesma lista: por assunto (padrão) e em ordem. Cada item guarda a posição (data-i)
    // para o "Publicar até aqui" continuar valendo pela ordem das alterações.
    const li = (c, i, extra) => `<li class="avsol-ci${extra || ""}" data-sha="${esc(c.sha)}" data-i="${i}">${htmlCommit(c, opts)}</li>`;
    const itensOrdem = lista.map((c, i) => li(c, i)).join("");
    // 11/12/2026: agrupado por módulo e, dentro dele, pelo item do menu.
    const itensAssunto = gruposMenu(lista).map((m) => `<li class="avsol-modulo"><div class="avsol-modnome">${esc(m.modulo)}</div>
      <ul class="avsol-lista avsol-assuntos">${m.itens.map((g) => {
        const n = g.lista.length + g.manut.length;
        return `<li class="avsol-grupo"><details data-assunto="${esc(m.modulo + " › " + g.item)}"><summary><b>${esc(g.item)}</b> <span class="avsol-meta2">${n} ${n === 1 ? "alteração" : "alterações"}</span></summary>
          <ul class="avsol-lista avsol-cis">${g.lista.map(([c, i]) => li(c, i)).join("")}</ul>
          ${htmlCobertas(g.manut.map(([c, i]) => li(c, i, " coberta")).join(""), g.manut.length, true)}
        </details></li>`;
      }).join("")}</ul></li>`).join("");
    const resumoBox = lista.length ? `<div class="avsol-resumo-area">${htmlResumoMenu(lista, opts && opts.id ? undefined : null)}</div>` : "";
    const itens = lista.length ? `<div class="avsol-visoes"><button type="button" class="avsol-visao on" data-visao="assunto">Por módulo e menu</button><button type="button" class="avsol-visao" data-visao="ordem">Em ordem</button>
      <span class="avsol-meta2">Os grupos são só para leitura: "Publicar até aqui" segue a ordem das alterações, e as alterações recolhidas continuam indo junto.</span></div>
      <ul class="avsol-lista avsol-assuntos" data-visao-lista="assunto">${itensAssunto}</ul>
      <ul class="avsol-lista avsol-cis" data-visao-lista="ordem" style="display:none">${itensOrdem}</ul>` : "";
    const rotulo = { added: ["novo", "novo"], removed: ["removido", "rem"], modified: ["alterado", "alt"], renamed: ["renomeado", "ren"] };
    const maior = Math.max(1, ...((r && r.arquivos) || []).map((f) => f.mais + f.menos));
    const arqs = ((r && r.arquivos) || []).slice().sort((a, b) => (b.mais + b.menos) - (a.mais + a.menos)).map((f) => {
      const rt = rotulo[f.status] || [f.status, "alt"];
      const total = f.mais + f.menos;
      const larg = Math.max(4, Math.round((total / maior) * 100));
      const pv = total ? Math.round((f.mais / total) * 100) : 0;
      return `<div class="avsol-arq">
        <span class="avsol-chip ${rt[1]}">${esc(rt[0])}</span>
        <span class="avsol-nomearq" title="${esc(f.nome)}">${esc(f.nome)}</span>
        <span class="avsol-barra"><span style="width:${larg}%;background:linear-gradient(90deg,#16a34a ${pv}%,#dc2626 ${pv}%);"></span></span>
        <span class="avsol-linhas"><b class="mais">+${num(f.mais)}</b> <b class="menos">−${num(f.menos)}</b></span>
      </div>`;
    }).join("");
    return `
      ${resumoBox}
      ${itens ? `<div class="avsol-alteracoes"><div class="avsol-tit">${opts && opts.escolher ? "Alterações (da mais nova para a mais antiga): marque até onde publicar" : "Passo a passo do que foi feito"}</div>${itens}</div>` : ""}
      <div class="avsol-rodape">
        <span class="avsol-tam ${tam[1]}">Mudança ${tam[0]}</span>
        <span class="avsol-meta2">${num(t.commits)} ${t.commits === 1 ? "envio" : "envios"} • ${num(t.arquivos)} ${t.arquivos === 1 ? "arquivo" : "arquivos"} do sistema</span>
      </div>
      <details class="avsol-tecnico"><summary>Ver detalhes técnicos</summary>
        <div class="avsol-cards">
          <div class="avsol-card"><span>${num(t.commits)}</span>${t.commits === 1 ? "alteração" : "alterações"}</div>
          <div class="avsol-card"><span>${num(t.arquivos)}</span>${t.arquivos === 1 ? "arquivo" : "arquivos"}</div>
          <div class="avsol-card mais"><span>+${num(t.mais)}</span>linhas novas</div>
          <div class="avsol-card menos"><span>−${num(t.menos)}</span>linhas removidas</div>
        </div>
        ${arqs ? `<div class="avsol-arqs">${arqs}</div>` : ""}
        ${extraTecnico || ""}
      </details>`;
  }

  function estiloSolic() {
    if (document.getElementById("avsol-style")) return;
    const st = document.createElement("style");
    st.id = "avsol-style";
    st.textContent = [
      ".avsol-cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;}",
      ".avsol-card{border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;font-size:.74rem;color:#64748b;display:flex;flex-direction:column;gap:2px;}",
      ".avsol-card span{font-size:1.25rem;font-weight:700;color:#0f172a;line-height:1.1;}",
      ".avsol-card.mais span{color:#15803d;}.avsol-card.menos span{color:#b91c1c;}",
      ".avsol-tit{font-size:.74rem;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:.03em;margin:2px 0 6px;}",
      ".avsol-commits{margin:0;padding-left:20px;display:flex;flex-direction:column;gap:6px;}",
      ".avsol-commits pre{white-space:pre-wrap;font-family:inherit;margin:2px 0 0;color:#475569;font-size:.8rem;}",
      ".avsol-meta{display:block;font-size:.72rem;color:#94a3b8;}",
      ".avsol-arqs{display:flex;flex-direction:column;gap:4px;max-height:260px;overflow:auto;}",
      ".avsol-arq{display:grid;grid-template-columns:76px minmax(0,1fr) 120px 96px;align-items:center;gap:8px;font-size:.78rem;}",
      ".avsol-nomearq{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#1e293b;}",
      ".avsol-barra{height:8px;background:#f1f5f9;border-radius:99px;overflow:hidden;display:block;}",
      ".avsol-barra span{display:block;height:100%;border-radius:99px;}",
      ".avsol-linhas{text-align:right;white-space:nowrap;}.avsol-linhas .mais{color:#15803d;}.avsol-linhas .menos{color:#b91c1c;}",
      ".avsol-chip{display:inline-block;text-align:center;border-radius:99px;padding:1px 8px;font-size:.7rem;font-weight:700;}",
      ".avsol-chip.novo{background:#dcfce7;color:#166534;}.avsol-chip.alt{background:#dbeafe;color:#1e40af;}",
      ".avsol-chip.rem{background:#fee2e2;color:#991b1b;}.avsol-chip.ren{background:#f1f5f9;color:#475569;}",
      ".avsol-pedido{border:1px solid #e2e8f0;border-left:4px solid currentColor;border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:10px;}",
      ".avsol-cab{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}",
      ".avsol-cab h3{margin:0;font-size:1rem;}",
      ".avsol-cab .avsol-quem{font-size:.78rem;color:#64748b;}",
      ".avsol-desc{background:#f8fafc;border-radius:8px;padding:8px 10px;color:#1e293b;white-space:pre-wrap;font-size:.84rem;}",
      ".avsol-aviso{background:#fff7ed;border:1px solid #fdba74;color:#7c2d12;border-radius:8px;padding:6px 10px;font-size:.78rem;}",
      ".avsol-acoes{display:flex;gap:6px;flex-wrap:wrap;align-items:center;}",
      ".avsol-acoes .avdev-btn{padding:6px 12px;font-size:.8rem;color:#105436;}",
      ".avsol-acoes .avdev-btn.ok{background:#105436;border-color:#105436;color:#fff;}",
      ".avsol-acoes .avdev-btn.nao{color:#b91c1c;}",
      ".avsol-recusa{display:none;flex-direction:column;gap:6px;}",
      ".avsol-recusa.on{display:flex;}",
      ".avsol-texto{width:100%;min-height:70px;border:1px solid #cbd5e1;border-radius:8px;padding:8px;font:inherit;font-size:.84rem;resize:vertical;box-sizing:border-box;}",
      ".avsol-feito{border-radius:8px;padding:8px 10px;font-size:.84rem;}",
      ".avsol-feito.ok{background:#f0fdf4;border:1px solid #bbf7d0;color:#14532d;}",
      ".avsol-feito.nao{background:#fef2f2;border:1px solid #fecaca;color:#7f1d1d;}",
      ".avsol-conteudo{color:#1e293b;display:flex;flex-direction:column;gap:12px;}",
      ".avsol-telas{display:flex;flex-wrap:wrap;gap:6px;}",
      ".avsol-tela{display:inline-flex;align-items:center;gap:6px;background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;border-radius:99px;padding:4px 10px;font-size:.8rem;font-weight:600;}",
      ".avsol-tela a{color:#047857;font-weight:700;text-decoration:none;margin-left:4px;font-size:.74rem;}",
      ".avsol-tela a:hover{text-decoration:underline;}",
      ".avsol-semtela{font-size:.8rem;color:#94a3b8;}",
      ".avsol-meta2{font-size:.74rem;color:#94a3b8;margin-top:4px;}",
      ".avsol-desc{font-size:.92rem;line-height:1.45;}",
      ".avsol-desc.teste{background:#eff6ff;}",
      ".avsol-lista{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px;font-size:.86rem;}",
      ".avsol-det{display:block;font-size:.78rem;color:#64748b;white-space:pre-wrap;}",
      ".avsol-rodape{display:flex;align-items:center;gap:10px;flex-wrap:wrap;}",
      ".avsol-rodape .avsol-meta2{margin:0;}",
      ".avsol-tam{border-radius:99px;padding:3px 10px;font-size:.74rem;font-weight:700;}",
      ".avsol-tam.peq{background:#dcfce7;color:#166534;}.avsol-tam.med{background:#fef9c3;color:#854d0e;}.avsol-tam.gde{background:#fee2e2;color:#991b1b;}",
      ".avsol-tecnico{border-top:1px dashed #e2e8f0;padding-top:6px;}",
      ".avsol-tecnico summary{cursor:pointer;font-size:.76rem;color:#64748b;font-weight:600;}",
      ".avsol-tecnico[open]{display:flex;flex-direction:column;gap:8px;}",
      ".avsol-escolha{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px;}",
      ".avsol-op{display:inline-flex;align-items:center;gap:6px;border:1px solid #cbd5e1;border-radius:99px;padding:4px 10px;font-size:.8rem;cursor:pointer;}",
      ".avsol-op:has(input:checked){background:#ecfdf5;border-color:#34d399;color:#065f46;font-weight:600;}",
      ".avsol-campo{width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:8px;padding:7px 9px;font:inherit;font-size:.84rem;}",
      ".avsol-texto.curto{min-height:48px;}",
      ".avsol-pub{border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:10px;}",
      ".avsol-pub.ok{background:#f0fdf4;border:1px solid #86efac;}",
      ".avsol-pub.nao{background:#fef2f2;border:1px solid #fecaca;}",
      ".avsol-pub-cab{display:flex;gap:10px;align-items:flex-start;}",
      ".avsol-pub.ok .avsol-pub-cab{color:#14532d;}.avsol-pub.nao .avsol-pub-cab{color:#7f1d1d;}",
      ".avsol-pub-cab strong{display:block;font-size:1rem;}",
      ".avsol-pub-cab span{display:block;font-size:.78rem;opacity:.85;}",
      ".avdev-barra.solic{background:#f0fdf4;border:1px solid #86efac;color:#14532d;}",
      ".avdev-btn.verde{background:#105436;border-color:#105436;color:#fff;}",
      ".avsol-cis{list-style:none;padding-left:0;gap:8px;}",
      ".avsol-visoes{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:4px 0 8px;}",
      ".avsol-visao{border:1px solid #cbd5e1;background:#fff;border-radius:999px;padding:3px 12px;font-size:.78rem;font-weight:700;color:#475569;cursor:pointer;}",
      ".avsol-visao.on{background:#105436;border-color:#105436;color:#fff;}",
      ".avsol-assuntos{list-style:none;padding-left:0;display:flex;flex-direction:column;gap:8px;}",
      ".avsol-modulo{list-style:none;display:flex;flex-direction:column;gap:6px;}",
      ".avsol-modnome{font-weight:800;color:#14532d;font-size:.8rem;text-transform:uppercase;letter-spacing:.04em;}",
      ".avsol-resumo{border:1px solid #bbf7d0;background:#f0fdf4;border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:8px;color:#0f172a;}",
      ".avsol-res-modnome{display:block;font-size:.78rem;text-transform:uppercase;letter-spacing:.04em;color:#14532d;margin-bottom:2px;}",
      ".avsol-res-item{margin:2px 0 6px 0;font-size:.84rem;}",
      ".avsol-res-item ul{margin:3px 0 0;padding-left:18px;}",
      ".avsol-res-item li{margin:1px 0;}",
      ".avsol-grupo > details{border:1px solid #d1fae5;border-radius:10px;padding:6px 10px;background:#f8fffb;}",
      ".avsol-grupo > details > summary{cursor:pointer;padding:4px 0;color:#105436;}",
      ".avsol-cobertas{margin-top:6px;}",
      ".avsol-cobertas > summary{cursor:pointer;font-size:.78rem;color:#64748b;}",
      ".avsol-ci.coberta{opacity:.7;background:#f8fafc;}",
      ".avsol-motivo-cob{display:block;font-size:.74rem;color:#64748b;font-weight:600;}",
      ".avsol-ci{border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;display:flex;flex-direction:column;gap:6px;}",
      ".avsol-ci.fica{opacity:.55;background:#f8fafc;}",
      ".avsol-ci.fica .avsol-ci-cab strong::after{content:' · fica para depois';font-weight:600;color:#94a3b8;font-size:.76rem;}",
      ".avsol-ci-cab{display:flex;align-items:flex-start;gap:10px;justify-content:space-between;}",
      ".avsol-ci-cab strong{font-size:.86rem;color:#0f172a;}",
      ".avsol-ate{display:inline-flex;align-items:center;gap:5px;white-space:nowrap;font-size:.76rem;font-weight:700;color:#105436;cursor:pointer;border:1px solid #a7f3d0;border-radius:99px;padding:2px 9px;background:#ecfdf5;}",
      ".avsol-tops{display:flex;flex-direction:column;gap:4px;}",
      ".avsol-top{display:grid;grid-template-columns:170px minmax(0,1fr);gap:8px;font-size:.8rem;}",
      ".avsol-top b{color:#105436;}",
      ".avsol-top span{color:#334155;}",
      ".avsol-prints{display:flex;flex-wrap:wrap;gap:8px;align-items:center;}",
      ".avsol-print{position:relative;display:inline-block;}",
      ".avsol-print img{display:block;width:160px;height:100px;object-fit:cover;border:1px solid #cbd5e1;border-radius:6px;}",
      ".avsol-print-x{position:absolute;top:-7px;right:-7px;width:20px;height:20px;border-radius:50%;border:0;background:#b91c1c;color:#fff;cursor:pointer;line-height:18px;font-weight:700;}",
      ".avsol-anexar{display:inline-flex;align-items:center;gap:6px;border:1px dashed #94a3b8;border-radius:6px;padding:6px 10px;font-size:.76rem;font-weight:700;color:#105436;cursor:pointer;}",
      ".avsol-anexar.carregando{opacity:.6;pointer-events:none;}",
      ".avblk-caixa{display:flex;flex-direction:column;gap:8px;}",
      ".avblk-lista{display:flex;flex-direction:column;gap:8px;}",
      ".avblk{display:flex;gap:10px;align-items:flex-start;border:1px solid #cbd5e1;border-radius:10px;padding:10px 12px;cursor:pointer;background:#fff;}",
      ".avblk:has(input:checked){border-color:#34d399;background:#f0fdf4;}",
      ".avblk.so{cursor:default;}",
      ".avblk input{margin-top:3px;width:16px;height:16px;flex-shrink:0;accent-color:#105436;}",
      ".avblk-corpo{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1;}",
      ".avblk-corpo strong{font-size:.88rem;color:#0f172a;}",
      ".avblk-corpo ul{margin:0;padding-left:18px;font-size:.82rem;color:#1e293b;display:flex;flex-direction:column;gap:2px;}",
      ".avblk-info{font-size:.76rem;color:#64748b;overflow:hidden;text-overflow:ellipsis;}",
      ".avblk-aviso{font-size:.76rem;color:#9a3412;background:#fff7ed;border:1px solid #fdba74;border-radius:6px;padding:4px 8px;}",
      ".avblk-fora{opacity:.55;}",
      "@media (max-width:640px){.avsol-top{grid-template-columns:1fr;}}",
      "@media (max-width:640px){.avsol-cards{grid-template-columns:repeat(2,minmax(0,1fr));}.avsol-arq{grid-template-columns:70px minmax(0,1fr) 84px;}.avsol-barra{display:none;}}"
    ].join("");
    document.head.appendChild(st);
  }

  function abrirModal(titulo, corpo) {
    estilo();
    estiloSolic();
    const fundo = document.createElement("div");
    fundo.className = "avdev-fundo";
    fundo.innerHTML = `<div class="avdev-modal" role="dialog" aria-modal="true">
      <header><h2>${esc(titulo)}</h2><button type="button" class="btn btn-fechar" data-fechar>Fechar</button></header>
      <div class="avdev-corpo">${corpo}</div></div>`;
    fundo.addEventListener("click", (e) => {
      if (e.target === fundo || (e.target && e.target.hasAttribute && e.target.hasAttribute("data-fechar"))) fundo.remove();
    });
    document.body.appendChild(fundo);
    return fundo;
  }

  // ---- Blocos interligados (o que pode ir para a produção separado) ----
  // A análise roda na produção (/api/envio-blocos, lib/blocos-envio.js): alterações que mexem nas mesmas linhas
  // ou que usam uma função/arquivo criado por outra ficam no mesmo bloco e só vão juntas.
  const cacheBlocos = {};

  function buscarBlocos(sha) {
    if (!/^[0-9a-f]{40}$/.test(String(sha || ""))) return Promise.reject(new Error("Versão sem código completo."));
    if (cacheBlocos[sha]) return cacheBlocos[sha];
    const p = (async () => {
      const auth = window.MouraAuth;
      let token = "";
      try { token = auth && typeof auth.getIntegraToken === "function" ? await auth.getIntegraToken() : ""; } catch (e) { token = ""; }
      if (!token) throw new Error("Não consegui confirmar seu login Microsoft.");
      const url = (naProducao() ? "/" : URL_PRODUCAO) + "api/envio-blocos?sha=" + sha;
      const res = await fetch(url, { headers: { "X-Integra-Token": token }, cache: "no-store" });
      let j = {};
      try { j = await res.json(); } catch (e) { j = {}; }
      if (!res.ok) throw new Error(j.error || "A produção respondeu " + res.status + ".");
      return j;
    })();
    cacheBlocos[sha] = p;
    p.catch(() => { delete cacheBlocos[sha]; });
    return p;
  }

  /** Alterações (sha completo) que um bloco leva, contando as que vieram dentro de uma junção própria. */
  function shasDoBloco(b) {
    const out = [];
    (b.commits || b.lista || []).forEach((c) => { out.push(c.sha); (c.incluiShas || []).forEach((x) => out.push(x)); });
    return out;
  }

  function motivosDoBloco(b) {
    const vistos = [];
    (b.ligacoes || []).forEach((l) => { if (vistos.indexOf(l.motivo) < 0) vistos.push(l.motivo); });
    return vistos;
  }

  /** Lista de blocos com caixas de seleção. opts: { nome, marcados(Set de ids) | null = todos, permitidos(Set de ids) | null }. */
  function htmlBlocos(a, opts) {
    const o = opts || {};
    const blocos = (a && a.blocos) || [];
    const visiveis = o.permitidos ? blocos.filter((b) => o.permitidos.has(b.id)) : blocos;
    const fora = blocos.length - visiveis.length;
    const so = visiveis.length < 2;
    const cards = visiveis.map((b, i) => {
      const cs = b.commits || [];
      const titulos = cs.slice(0, 8).map((c) => `<li>${esc(frase(c.titulo))}${c.soVersao ? " <span class=\"avblk-info\">(só versão)</span>" : ""}${(c.inclui || []).length ? ` <span class="avblk-info">(traz ${c.inclui.length} de outra cópia)</span>` : ""}</li>`).join("")
        + (cs.length > 8 ? `<li class="avblk-info">e mais ${cs.length - 8} alteração(ões)</li>` : "");
      const motivos = motivosDoBloco(b);
      const marcado = !o.marcados || o.marcados.has(b.id);
      return `<label class="avblk${so ? " so" : ""}">
        ${so ? "" : `<input type="checkbox" data-bloco="${esc(b.id)}" ${marcado ? "checked" : ""}>`}
        <span class="avblk-corpo">
          <strong>Bloco ${i + 1} · ${cs.length} ${cs.length === 1 ? "alteração" : "alterações interligadas"}</strong>
          <ul>${titulos}</ul>
          ${(b.arquivos || []).length ? `<span class="avblk-info" title="${esc(b.arquivos.join(", "))}">Arquivos: ${esc(b.arquivos.slice(0, 6).map((n) => n.split("/").pop()).join(", "))}${b.arquivos.length > 6 ? " e mais " + (b.arquivos.length - 6) : ""}</span>` : ""}
          ${cs.length > 1 && motivos.length ? `<span class="avblk-info">Ligadas porque: ${esc(motivos.slice(0, 4).join(" · "))}${motivos.length > 4 ? " …" : ""}</span>` : ""}
          ${b.encaixa === false ? `<span class="avblk-aviso">Este bloco não entra sozinho na produção: ${esc(b.erroEncaixe || "")}</span>` : ""}
        </span>
      </label>`;
    }).join("");
    const topo = so
      ? (visiveis.length ? "Todas as alterações estão interligadas: vão juntas." : "")
      : "Marque os blocos que vão agora. Alterações do mesmo bloco dependem umas das outras e só vão juntas; os blocos desmarcados ficam para depois.";
    return `<div class="avblk-caixa">
      <div class="avsol-tit">Blocos interligados</div>
      ${topo ? `<div class="avsol-meta2" style="margin:0;">${esc(topo)}</div>` : ""}
      <div class="avblk-lista">${cards}</div>
      ${fora ? `<div class="avsol-meta2 avblk-fora">${fora} ${fora === 1 ? "bloco ficou" : "blocos ficaram"} fora deste pedido (o desenvolvedor não incluiu).</div>` : ""}
      ${a && a.jaNaProducao && a.jaNaProducao.length ? `<div class="avsol-meta2">${a.jaNaProducao.length} ${a.jaNaProducao.length === 1 ? "alteração desta branch já está" : "alterações desta branch já estão"} na produção.</div>` : ""}
    </div>`;
  }

  function blocosMarcados(caixa, a, permitidos) {
    const ids = new Set();
    const caixas = caixa.querySelectorAll("input[data-bloco]");
    if (!caixas.length) ((a && a.blocos) || []).forEach((b) => { if (!permitidos || permitidos.has(b.id)) ids.add(b.id); });
    caixas.forEach((cb) => { if (cb.checked) ids.add(cb.getAttribute("data-bloco")); });
    return ids;
  }

  // ---- Lado do desenvolvedor (ambiente de teste) ----
  async function carregarMinha() {
    const amb = ambienteAtual();
    const f = fb();
    if (!amb || !f) return;
    try {
      const lista = await f.tab.listar({ filtros: [["ambiente", "eq", amb.chave]] });
      let ultima = null;
      lista.forEach((v) => {
        if (!ultima || Number(v.criadoEm) > Number(ultima.criadoEm)) ultima = v;
      });
      minhaSolic = ultima;
    } catch (e) {
      console.warn("[Encaminhar para produção] Não foi possível ler as solicitações:", e);
    }
  }

  function textoMinha() {
    const s = minhaSolic;
    if (!s) return "";
    const quando = fmtData(s.criadoEm);
    if (s.status === "pendente") return `Solicitação de envio feita em ${esc(quando)}: aguardando o administrador.`;
    const dias = (Date.now() - Number(s.decididoEm || 0)) / 86400000;
    if (dias > 7) return "";
    if (s.status === "publicado") return `Sua alteração foi publicada na produção${s.versao ? " (v" + esc(s.versao) + ")" : ""} em ${esc(fmtData(s.publicadoEm || s.decididoEm))}.`;
    if (s.status === "aprovado") {
      if (s.semAlteracoesCodigo) return `Solicitação manual aprovada por ${esc(s.decididoPor || "administrador")} em ${esc(fmtData(s.decididoEm))}. O atendimento depende de ação fora do fluxo automático de publicação.`;
      return `Envio aprovado por ${esc(s.decididoPor || "administrador")} em ${esc(fmtData(s.decididoEm))}. Entra na produção na próxima publicação.`;
    }
    if (s.status === "recusado") return `Envio recusado por ${esc(s.decididoPor || "administrador")} em ${esc(fmtData(s.decididoEm))}${s.motivo ? ": " + esc(s.motivo) : "."}`;
    return "";
  }

  async function abrirEncaminhar() {
    const amb = ambienteAtual();
    if (!amb) return;
    const fundo = abrirModal("Encaminhar para produção: " + amb.nome, "<p>Conferindo o que este ambiente tem de diferente da produção…</p>");
    const corpo = fundo.querySelector(".avdev-corpo");
    let d = null;
    try { d = await compararAmbiente(amb); } catch (e) { d = null; }
    if (!d) {
      corpo.innerHTML = "<p>Não consegui consultar o GitHub agora. Tente de novo em alguns minutos.</p>";
      return;
    }
    const r = resumoDe(d);
    const semAlteracoesCodigo = !r.totais.commits && !r.totais.arquivos;
    const atualizando = minhaSolic && minhaSolic.status === "pendente";
    const anterior = atualizando ? minhaSolic : null;
    // Sem campos para preencher: as telas e o resumo saem das próprias alterações (commits com Novo/Como funciona/Onde).
    const telas = sugerirTelas(r, "").slice(0, 20);
    corpo.innerHTML = `
      ${semAlteracoesCodigo ? `<div class="avsol-aviso"><strong>Não há commits pendentes nesta branch.</strong> Você pode encaminhar uma solicitação manual para o administrador; ela não fará publicação automática.</div>` : ""}
      ${atualizando ? `<div class="avsol-aviso">Já existe uma solicitação aguardando o administrador (feita em ${esc(fmtData(minhaSolic.criadoEm))}). Ao enviar, ela é atualizada com as alterações abaixo.</div>` : ""}
      <div><div class="avsol-tit">Onde mudou</div>${htmlTelas(telas, amb, true)}</div>
      ${semAlteracoesCodigo ? "" : `<div id="avsol-blocos"><div class="avsol-meta2">Separando as alterações em blocos interligados… (pode levar alguns segundos)</div></div>`}
      ${semAlteracoesCodigo ? "" : htmlVisual(r, "")}
      <div class="avsol-acoes">
        <button type="button" class="avdev-btn ok" id="avsol-enviar">${atualizando ? "Atualizar solicitação" : "Enviar para o administrador"}</button>
        <button type="button" class="avdev-btn" data-fechar>Cancelar</button>
      </div>`;
    ligarVisoes(corpo);
    // Blocos interligados: o dev escolhe o que vai agora. Sem a análise, o pedido vai com tudo (como antes).
    let analise = null;
    const areaBlocos = corpo.querySelector("#avsol-blocos");
    const btnEnviar = corpo.querySelector("#avsol-enviar");
    const rotuloEnviar = () => {
      if (!analise || !btnEnviar || btnEnviar.disabled) return;
      const ids = blocosMarcados(areaBlocos, analise);
      const total = analise.blocos.length;
      const base = atualizando ? "Atualizar solicitação" : "Enviar para o administrador";
      btnEnviar.textContent = total > 1 && ids.size < total ? base + " (" + ids.size + " de " + total + " blocos)" : base;
    };
    if (areaBlocos) {
      buscarBlocos(d.sha).then((a) => {
        if (!areaBlocos.isConnected) return;
        if (!a || a.naoSeparavel || !Array.isArray(a.blocos) || !a.blocos.length) {
          areaBlocos.innerHTML = `<div class="avsol-meta2">${esc((a && a.motivo) || "Não deu para separar em blocos: o pedido vai com todas as alterações.")}</div>`;
          return;
        }
        analise = a;
        marcarCobertas(corpo, a);
        areaBlocos.innerHTML = htmlBlocos(a, {});
        areaBlocos.querySelectorAll("input[data-bloco]").forEach((cb) => { cb.onchange = rotuloEnviar; });
        rotuloEnviar();
      }).catch((e) => {
        if (!areaBlocos.isConnected) return;
        areaBlocos.innerHTML = `<div class="avsol-meta2">Não consegui separar em blocos agora (${esc(e && e.message)}). O pedido vai com todas as alterações.</div>`;
      });
    }
    corpo.querySelector("#avsol-enviar").onclick = async (ev) => {
      const btn = ev.currentTarget;
      const f = fb();
      if (!f) { alert("O banco do Integra ainda não carregou. Tente de novo."); return; }
      let escolha = null;
      if (analise && analise.blocos.length > 1) {
        const ids = blocosMarcados(areaBlocos, analise);
        if (!ids.size) { alert("Marque pelo menos um bloco para enviar."); return; }
        const vao = analise.blocos.filter((b) => ids.has(b.id));
        if (vao.some((b) => b.encaixa === false) && !confirm("Um dos blocos marcados não entra sozinho na produção (veja o aviso no bloco). Enviar mesmo assim?")) return;
        if (vao.length < analise.blocos.length) escolha = vao;
      }
      btn.disabled = true;
      btn.textContent = "Enviando…";
      // Só os blocos escolhidos: o pedido leva só essas alterações (e os arquivos delas).
      let rPedido = r;
      if (escolha) {
        const leva = new Set([].concat(...escolha.map(shasDoBloco)));
        const arqs = new Set([].concat(...escolha.map((b) => b.arquivos || [])));
        const commits = r.commits.filter((c) => leva.has(c.shaCompleto));
        const arquivos = r.arquivos.filter((x) => arqs.has(x.nome));
        rPedido = Object.assign({}, r, {
          commits,
          arquivos,
          totais: { commits: commits.length, arquivos: arquivos.length, mais: arquivos.reduce((s, x) => s + x.mais, 0), menos: arquivos.reduce((s, x) => s + x.menos, 0) }
        });
      }
      const infoBlocos = analise ? {
        blocos: (escolha || analise.blocos).map((b) => ({ id: b.id, commits: b.commits.map((c) => ({ sha: c.sha, titulo: c.titulo, incluiShas: c.incluiShas || [] })), arquivos: (b.arquivos || []).slice(0, 30) })),
        escolhidos: escolha ? [].concat(...escolha.map((b) => b.commits.map((c) => c.sha))) : [],
        blocosTotal: analise.blocos.length
      } : { blocos: [], escolhidos: [], blocosTotal: 0 };
      const pedido = Object.assign({
        ambiente: amb.chave,
        ambienteNome: amb.nome,
        branch: amb.branch,
        sha: d.sha,
        shaMain: d.shaMain,
        versaoBase: d.versaoBase || 0,
        descricao: "",
        comoTestar: "",
        telas,
        telasNomes: telas.map((tab) => { const t = telaPorTab(tab); return t ? t.caminho : tab; }),
        solicitante: usuarioReal(),
        criadoEm: Date.now(),
        status: "pendente",
        avisoVisto: false,
        semAlteracoesCodigo,
        prints: {}
      }, rPedido, infoBlocos);
      try {
        if (atualizando) await f.tab.gravar(minhaSolic.id, pedido, { merge: true });
        else await f.tab.criar(pedido);
      } catch (e) {
        console.warn("[Encaminhar para produção] Falha ao gravar:", e);
        alert("Não foi possível enviar a solicitação. Tente de novo; se continuar, avise o administrador.");
        btn.disabled = false;
        btn.textContent = atualizando ? "Atualizar solicitação" : "Enviar para o administrador";
        return;
      }
      corpo.innerHTML = `<div class="avsol-feito ok"><strong>Solicitação ${semAlteracoesCodigo ? "manual " : ""}enviada.</strong> ${semAlteracoesCodigo ? "O administrador vai analisar a solicitação; não há commits para publicar automaticamente." : "O administrador vai receber um aviso. Quando aprovar, a produção será atualizada automaticamente e você receberá um aviso aqui e na produção."}</div>
        <div class="avsol-acoes"><button type="button" class="avdev-btn" data-fechar>Fechar</button></div>`;
      await carregarMinha();
      pintar();
    };
    if (typeof window.crmCriarIcones === "function") window.crmCriarIcones(fundo);
  }

  // ---- Aviso ao desenvolvedor (na bolha E na produção) quando o pedido é decidido ----
  let ouvindoMinhas = false;
  const AVISO_FECHADO = "integra_aviso_dev_fechado";

  function ouvirMinhasDecisoes() {
    const email = emailReal();
    const f = fb();
    if (ouvindoMinhas || !email || !f) return;
    ouvindoMinhas = true;
    try {
      f.tab.ouvir(({ docs }) => {
        const novas = [];
        let ultima = null;
        docs.forEach((v) => {
          if (v.status !== "pendente" && v.avisoVisto === false) novas.push(v);
          const amb = ambienteAtual();
          if (amb && v.ambiente === amb.chave && (!ultima || Number(v.criadoEm) > Number(ultima.criadoEm))) ultima = v;
        });
        if (ultima) { minhaSolic = ultima; pintar(); }
        if (ultima && ultima.status === "pendente") conferirJuntadas([ultima]).catch(() => {});
        let fechadas = [];
        try { fechadas = JSON.parse(ler(AVISO_FECHADO, sessionStorage) || "[]"); } catch (e) { fechadas = []; }
        const mostrar = novas.filter((v) => fechadas.indexOf(v.id + ":" + v.status) < 0);
        if (mostrar.length && !document.getElementById("avsol-dev-aviso")) avisarDev(mostrar);
      }, {
        filtros: [["solicitante_email", "eq", email]],
        aoErro: (e) => {
          console.warn("[Encaminhar para produção] Não foi possível acompanhar as respostas:", e);
          ouvindoMinhas = false;
        }
      });
    } catch (e) {
      ouvindoMinhas = false;
    }
  }

  function avisarDev(lista) {
    const blocos = lista.map((s) => {
      const amb = ambientePorChave(s.ambiente);
      const nomes = Array.isArray(s.telasNomes) && s.telasNomes.length ? s.telasNomes : (Array.isArray(s.telas) ? s.telas : []);
      const telas = nomes.length ? `<div class="avsol-telas">${nomes.map((n) => `<span class="avsol-tela"><i data-lucide="map-pin" style="width:13px;height:13px;"></i>${esc(n)}</span>`).join("")}</div>` : "";
      const tela1 = Array.isArray(s.telas) && s.telas[0] ? "?tela=" + encodeURIComponent(s.telas[0]) : "";
      const quem = esc(s.decididoPor || "administrador");
      if (s.status === "publicado") {
        return `<div class="avsol-pub ok">
          <div class="avsol-pub-cab"><i data-lucide="party-popper" style="width:22px;height:22px;"></i><div><strong>Sua alteração está na produção!</strong>
          <span>${s.versao ? "Versão v" + esc(s.versao) + " • " : ""}aprovada por ${quem} em ${esc(fmtData(s.publicadoEm || s.decididoEm))}${s.motivo ? " • " + esc(s.motivo) : ""}</span></div></div>
          ${telas}
          ${s.descricao ? `<div class="avsol-desc">${esc(s.descricao)}</div>` : ""}
          <div class="avsol-acoes"><a class="avdev-btn ok" href="${esc(URL_PRODUCAO + tela1)}" target="_blank" rel="noopener">Ver na produção</a></div>
        </div>`;
      }
      if (s.status === "recusado") {
        return `<div class="avsol-pub nao">
          <div class="avsol-pub-cab"><i data-lucide="circle-x" style="width:22px;height:22px;"></i><div><strong>Envio para produção recusado</strong>
          <span>${esc(amb.nome)} • por ${quem} em ${esc(fmtData(s.decididoEm))}</span></div></div>
          ${telas}
          ${s.motivo ? `<div class="avsol-desc"><b>Motivo:</b> ${esc(s.motivo)}</div>` : ""}
          <div class="avsol-meta2">Ajuste na sua bolha e clique de novo em "Encaminhar para produção".</div>
        </div>`;
      }
      return `<div class="avsol-pub ok">
        <div class="avsol-pub-cab"><i data-lucide="check-circle-2" style="width:22px;height:22px;"></i><div><strong>Envio aprovado</strong>
        <span>${esc(amb.nome)} • por ${quem} em ${esc(fmtData(s.decididoEm))}. Entra na produção na próxima publicação.</span></div></div>
        ${telas}
      </div>`;
    }).join("");
    const fundo = abrirModal(lista.length === 1 ? "Resposta do seu pedido de envio" : "Respostas dos seus pedidos de envio", blocos
      + `<div class="avsol-acoes"><button type="button" class="avdev-btn ok" id="avsol-entendi">Entendi</button></div>`);
    fundo.id = "avsol-dev-aviso";
    const marcarFechado = () => {
      let fechadas = [];
      try { fechadas = JSON.parse(ler(AVISO_FECHADO, sessionStorage) || "[]"); } catch (e) { fechadas = []; }
      gravar(AVISO_FECHADO, JSON.stringify(fechadas.concat(lista.map((s) => s.id + ":" + s.status)).slice(-100)), sessionStorage);
    };
    fundo.addEventListener("click", (e) => {
      if (e.target === fundo || (e.target && e.target.hasAttribute && e.target.hasAttribute("data-fechar"))) marcarFechado();
    });
    fundo.querySelector("#avsol-entendi").onclick = async () => {
      marcarFechado();
      fundo.remove();
      const f = fb();
      if (!f) return;
      for (const s of lista) {
        try { await f.tab.gravar(s.id, { avisoVisto: true, avisoVistoEm: Date.now() }, { merge: true }); } catch (e) {}
      }
    };
    if (typeof window.crmCriarIcones === "function") window.crmCriarIcones(fundo);
    else if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
  }

  // Link com ?tela=<aba> abre direto aquela tela (se a pessoa tiver acesso a ela no menu).
  function abrirTelaDaUrl() {
    let tela = "";
    try { tela = new URLSearchParams(location.search).get("tela") || ""; } catch (e) { tela = ""; }
    if (!/^[a-z0-9_-]{2,60}$/i.test(tela)) return;
    let n = 0;
    const tentar = () => {
      n++;
      const li = document.querySelector('li[data-tab="' + tela + '"]');
      const a = li && li.querySelector("a");
      const escondida = !li || li.hidden || li.style.display === "none" || getComputedStyle(li).display === "none";
      if (a && !escondida && typeof window.switchTab === "function") {
        a.click();
        try {
          const u = new URL(location.href);
          u.searchParams.delete("tela");
          history.replaceState(null, "", u.pathname + u.search + u.hash);
        } catch (e) {}
        return;
      }
      if (n < 20) setTimeout(tentar, 1000);
    };
    setTimeout(tentar, 1500);
  }

  // ---- Lado do administrador ----
  function vistas() {
    try { return JSON.parse(ler(VISTAS, sessionStorage) || "[]"); } catch (e) { return []; }
  }

  function ouvirPendentes() {
    if (ouvindoSolic || !adminReal()) return;
    const f = fb();
    if (!f) return;
    ouvindoSolic = true;
    try {
      f.tab.ouvir(({ docs }) => {
        const lista = docs.slice();
        lista.sort((a, b) => Number(a.criadoEm) - Number(b.criadoEm));
        solicPendentes = lista;
        pintar();
        conferirJuntadas(lista).then(() => pintar()).catch(() => {});
        const vistos = vistas();
        const novas = lista.filter((s) => vistos.indexOf(s.id + ":" + s.criadoEm) < 0);
        if (novas.length && adminReal() && !document.getElementById("avsol-admin")) abrirSolicitacoes();
      }, {
        filtros: [["status", "eq", "pendente"]],
        aoErro: (e) => {
          console.warn("[Solicitações de envio] Não foi possível acompanhar:", e);
          ouvindoSolic = false;
        }
      });
    } catch (e) {
      ouvindoSolic = false;
    }
  }

  function htmlPedido(s) {
    const amb = ambientePorChave(s.ambiente);
    const d = dados[s.ambiente];
    const mudouDepois = d && d.sha && s.sha && d.sha !== s.sha;
    const quem = (s.solicitante && (s.solicitante.nome || s.solicitante.email)) || "desenvolvedor";
    // As telas são sempre automáticas: recalcula com a regra atual (pedido antigo pode ter falso positivo gravado).
    const recalculadas = s.semAlteracoesCodigo ? [] : sugerirTelas(s, s.descricao);
    const informadas = !recalculadas.length && Array.isArray(s.telas) && s.telas.length;
    const telas = recalculadas.length ? recalculadas : (informadas ? s.telas : []);
    const github = s.semAlteracoesCodigo ? "" : `<p style="margin:8px 0 0;"><a class="avdev-btn" href="https://github.com/${REPO}/compare/main...${encodeURIComponent(s.branch || amb.branch)}" target="_blank" rel="noopener">Ver no GitHub</a></p>`;
    return `<div class="avsol-pedido" style="color:${esc(amb.cor)};" data-id="${esc(s.id)}">
      <div class="avsol-cab">
        <i data-lucide="send" style="width:16px;height:16px;"></i>
        <h3>${esc(s.ambienteNome || amb.nome)}</h3>
        <span class="avsol-quem">pedido por ${esc(quem)} em ${esc(fmtData(s.criadoEm))}</span>
      </div>
      <div class="avsol-conteudo">
        <div><div class="avsol-tit">Onde mudou</div>${htmlTelas(telas, amb, !informadas)}</div>
        ${s.descricao ? `<div><div class="avsol-tit">O que muda para quem usa</div><div class="avsol-desc">${esc(s.descricao)}</div></div>` : ""}
        ${s.comoTestar ? `<div><div class="avsol-tit">Como testar</div><div class="avsol-desc teste">${esc(s.comoTestar)}</div></div>` : ""}
        ${s.semAlteracoesCodigo ? `<div class="avsol-aviso"><strong>Solicitação manual:</strong> não havia commits pendentes na branch. A aprovação não publica código automaticamente.</div>` : ""}
        ${mudouDepois ? `<div class="avsol-aviso">Depois deste pedido, subiram mais alterações nesse ambiente. Só o que foi pedido será publicado.</div>` : ""}
        ${(s.escolhidos || []).length ? `<div class="avsol-aviso">Este pedido vai por blocos${(s.publicacoesParciais || []).length ? " (parte dele já foi publicada)" : " (o desenvolvedor escolheu enviar só parte da branch)"}. Só os blocos dele podem ser publicados.</div>` : ""}
        ${s.semAlteracoesCodigo ? "" : `<div class="avsol-blocos-adm"><div class="avsol-meta2">Separando as alterações em blocos interligados… (pode levar alguns segundos)</div></div>`}
        ${s.semAlteracoesCodigo ? "" : htmlVisual(s, github, { prints: s.prints || {}, escolher: escolhivel(s), id: s.id, marcado: (s.commits && s.commits[0] && s.commits[0].shaCompleto) || "" })}
        <div class="avsol-acoes">
          <button type="button" class="avdev-btn ok" data-sol="aprovar">${s.semAlteracoesCodigo ? "Aprovar solicitação manual" : "Aprovar e publicar"}</button>
          <button type="button" class="avdev-btn nao" data-sol="recusar">Recusar</button>
          <a class="avdev-btn" href="${esc(amb.url + (telas[0] ? "?tela=" + encodeURIComponent(telas[0]) : ""))}" target="_blank" rel="noopener">Testar na bolha</a>
        </div>
        <div class="avsol-recusa">
          <textarea class="avsol-texto" placeholder="Motivo da recusa (o desenvolvedor vai ver)."></textarea>
          <div class="avsol-acoes"><button type="button" class="avdev-btn nao" data-sol="confirmar-recusa">Confirmar recusa</button></div>
        </div>
      </div>
    </div>`;
  }

  /** O pedido tem o código completo de cada alteração e mais de uma alteração: dá para publicar só até um ponto. */
  function escolhivel(s) {
    const cs = (s && s.commits) || [];
    if ((s && s.escolhidos || []).length) return false; // pedido por blocos: escolhe-se por bloco, não "até aqui"
    return cs.length > 1 && cs.every((c) => /^[0-9a-f]{40}$/.test(String(c.shaCompleto || "")));
  }

  /** Resumo do pedido pela IA (só na produção, onde está a chave): agrupa pelo menu e pede as frases ao servidor. */
  const cacheResumo = {};
  function ligarResumoIA(caixa, s) {
    const area = caixa.querySelector(".avsol-resumo-area");
    if (!area) return;
    const lista = (s && s.commits) || [];
    const st = () => area.querySelector(".avsol-resumo-st");
    if (!naProducao()) { if (st()) st().textContent = ""; return; }
    const grupos = [];
    gruposMenu(lista).forEach((m) => m.itens.forEach((it) => grupos.push({ modulo: m.modulo, item: it.item, shas: it.lista.concat(it.manut).map(([c]) => String(c.sha || "").slice(0, 12)) })));
    const chave = s.id + "|" + s.sha;
    const p = cacheResumo[chave] || (cacheResumo[chave] = (async () => {
      const auth = window.MouraAuth;
      let token = "";
      try { token = auth && typeof auth.getIntegraToken === "function" ? await auth.getIntegraToken() : ""; } catch (e) { token = ""; }
      if (!token) throw new Error("sem login");
      const res = await fetch("/api/resumo-envio", { method: "POST", headers: { "Content-Type": "application/json", "X-Integra-Token": token }, body: JSON.stringify({ solicitacao: s.id, grupos }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.resumo) throw new Error(j.error || "HTTP " + res.status);
      return j.resumo;
    })());
    p.then((resumo) => { if (area.isConnected) area.innerHTML = htmlResumoMenu(lista, resumo); })
      .catch(() => { delete cacheResumo[chave]; const e = st(); if (e) e.textContent = "(sem a IA agora: títulos das alterações)"; });
  }

  /** Administrador: carrega os blocos do pedido. Com blocos, eles substituem o "Publicar até aqui". */
  function ligarBlocosAdmin(caixa, s) {
    const area = caixa.querySelector(".avsol-blocos-adm");
    if (!area) return;
    const pedidos = new Set(s.escolhidos || []);
    buscarBlocos(s.sha).then((a) => {
      if (!area.isConnected) return;
      if (!a || a.naoSeparavel || !Array.isArray(a.blocos) || !a.blocos.length) {
        area.innerHTML = `<div class="avsol-meta2">${esc((a && a.motivo) || "Não deu para separar em blocos.")}${pedidos.size ? "" : " Dá para publicar tudo ou até um ponto."}</div>`;
        return;
      }
      // Pedido com blocos escolhidos: só os blocos que têm alterações do pedido.
      const permitidos = pedidos.size ? new Set(a.blocos.filter((b) => b.commits.some((c) => pedidos.has(c.sha))).map((b) => b.id)) : null;
      const avisos = [];
      if (permitidos) {
        a.blocos.forEach((b) => {
          if (permitidos.has(b.id) && b.commits.some((c) => !pedidos.has(c.sha))) avisos.push(b.id);
        });
      }
      area.innerHTML = htmlBlocos(a, { permitidos })
        + (avisos.length ? `<div class="avsol-aviso">A produção mudou depois do pedido e ${avisos.length === 1 ? "um bloco agora depende" : "alguns blocos agora dependem"} de alterações que ficaram fora dele. Peça ao desenvolvedor para encaminhar de novo.</div>` : "");
      caixa._blocos = { a, area, permitidos };
      marcarCobertas(caixa, a);
      caixa.querySelectorAll(".avsol-ate").forEach((el) => { el.style.display = "none"; });
      caixa.querySelectorAll(".avsol-ci.fica").forEach((el) => el.classList.remove("fica"));
      const rotulo = () => {
        const btn = caixa.querySelector('[data-sol="aprovar"]');
        if (!btn || btn.disabled) return;
        const total = permitidos ? permitidos.size : a.blocos.length;
        const ids = blocosMarcados(area, a, permitidos);
        btn.textContent = total > 1 && ids.size < total ? "Aprovar e publicar " + ids.size + " de " + total + " blocos" : "Aprovar e publicar";
      };
      area.querySelectorAll("input[data-bloco]").forEach((cb) => { cb.onchange = rotulo; });
      rotulo();
    }).catch((e) => {
      if (!area.isConnected) return;
      area.innerHTML = `<div class="avsol-meta2">Não consegui separar em blocos agora (${esc(e && e.message)}).${pedidos.size ? " Ao aprovar, vão os blocos que o desenvolvedor escolheu." : " Dá para publicar tudo ou até um ponto."}</div>`;
    });
  }

  /** Marca, na lista do pedido, o que vai agora e o que fica para depois, e ajusta o botão. */
  function pintarEscolha(caixa, s) {
    const cs = (s && s.commits) || [];
    const marcado = caixa.querySelector('input[name="avsol-ate-' + s.id + '"]:checked');
    const ate = marcado ? marcado.value : (cs[0] && cs[0].shaCompleto) || "";
    const k = Math.max(0, cs.findIndex((c) => c.shaCompleto === ate));
    caixa.querySelectorAll(".avsol-ci").forEach((li, i) => { const n = li.hasAttribute("data-i") ? Number(li.getAttribute("data-i")) : i; li.classList.toggle("fica", n < k); });
    const btn = caixa.querySelector('[data-sol="aprovar"]');
    if (btn && !btn.disabled) btn.textContent = k > 0 ? "Aprovar e publicar " + (cs.length - k) + " de " + cs.length : "Aprovar e publicar";
    return { ate, k, parcial: k > 0 };
  }

  async function chamarPublicar(id, ate, shas) {
    // Pede o token já no clique: se não houver um pronto, abre a janela da Microsoft para confirmar.
    const auth = window.MouraAuth;
    let pedidoToken = Promise.resolve("");
    try {
      if (auth && typeof auth.getIntegraTokenInterativo === "function") pedidoToken = auth.getIntegraTokenInterativo();
      else if (auth && typeof auth.getIntegraToken === "function") pedidoToken = auth.getIntegraToken();
    } catch (e) {}
    let token = "";
    try { token = await pedidoToken; } catch (e) { token = ""; }
    if (!token) return { error: "Não consegui confirmar seu login Microsoft. Se abriu uma janela da Microsoft, escolha sua conta da Moura Leite; se não abriu, libere pop-ups para este site e tente de novo." };
    const res = await fetch("/api/publicar", {
      method: "POST",
      headers: Object.assign({ "Content-Type": "application/json" }, token ? { "X-Integra-Token": token } : {}),
      body: JSON.stringify(shas ? { solicitacao: id, shas } : (ate ? { solicitacao: id, ate } : { solicitacao: id }))
    });
    let j = {};
    try { j = await res.json(); } catch (e) { j = {}; }
    return Object.assign({ httpStatus: res.status }, j);
  }

  // A chave que publica no GitHub só existe na produção (por segurança, as bolhas de teste não a têm).
  // Aprovar dentro de uma bolha de teste chamava a API da bolha e caía em "publicação não ligada".
  function naProducao() {
    const host = String(location.hostname || "").toLowerCase();
    return host === "integra-mouraleite.vercel.app" || host === "integra-sooty.vercel.app" || /^integra-[a-z0-9]+-mouraleite1\.vercel\.app$/.test(host);
  }

  async function decidir(caixa, s, status, motivo) {
    const f = fb();
    if (!f) return;
    if (status === "aprovado" && !s.semAlteracoesCodigo && !naProducao()) {
      alert("Para aprovar e publicar, abra o Integra da produção (" + URL_PRODUCAO + ") e aprove por lá.\n\n"
        + "Você está num ambiente de teste, que não tem permissão para publicar. A solicitação continua aguardando.");
      return;
    }
    // Por blocos: as alterações dos blocos marcados (inteiros). Pedido que já veio com blocos escolhidos
    // nunca vai inteiro, mesmo sem a análise na tela (o servidor confere de novo).
    let porBlocos = null;
    if (status === "aprovado" && !s.semAlteracoesCodigo) {
      const blk = caixa._blocos;
      if (blk) {
        const ids = blocosMarcados(blk.area, blk.a, blk.permitidos);
        if (!ids.size) { alert("Marque pelo menos um bloco para publicar."); return; }
        const vao = blk.a.blocos.filter((b) => ids.has(b.id));
        const shas = [].concat(...vao.map((b) => b.commits.map((c) => c.sha)));
        if (shas.length < blk.a.commits.length || (s.escolhidos || []).length) {
          porBlocos = { shas, leva: new Set([].concat(...vao.map(shasDoBloco))), vao, a: blk.a };
        }
      } else if ((s.escolhidos || []).length) {
        porBlocos = { shas: s.escolhidos.slice(), leva: new Set([].concat(...(s.blocos || []).map(shasDoBloco), s.escolhidos)), vao: s.blocos || [], a: null };
      }
    }
    const quem = usuarioReal();
    const botoes = caixa.querySelectorAll("button");
    botoes.forEach((b) => { b.disabled = true; });
    const branch = s.branch || ambientePorChave(s.ambiente).branch;
    const alvo = caixa.querySelector(".avsol-conteudo");
    const registro = { motivo: motivo || "", decididoPor: quem.nome || quem.email, decididoPorEmail: quem.email, decididoEm: Date.now(), avisoVisto: false };
    const escolha = !caixa._blocos && escolhivel(s) ? pintarEscolha(caixa, s) : { parcial: false };
    if (status === "aprovado" && !s.semAlteracoesCodigo) {
      const btn = caixa.querySelector('[data-sol="aprovar"]');
      if (btn) btn.textContent = "Publicando… (até 1 minuto)";
      let resultado = null;
      try { resultado = await chamarPublicar(s.id, escolha.parcial ? escolha.ate : "", porBlocos ? porBlocos.shas : null); } catch (e) { resultado = { error: "Sem resposta do servidor." }; }
      if (resultado && resultado.publicado && porBlocos) {
        // Publicou blocos: o que sobrou do pedido continua aguardando; sem sobra, o pedido está publicado.
        const restoCommits = (s.commits || []).filter((c) => !porBlocos.leva.has(c.shaCompleto));
        const fonteBlocos = (s.blocos || []).length ? s.blocos
          : (porBlocos.a ? porBlocos.a.blocos.map((b) => ({ id: b.id, commits: b.commits.map((c) => ({ sha: c.sha, titulo: c.titulo, incluiShas: c.incluiShas || [] })), arquivos: (b.arquivos || []).slice(0, 30) })) : []);
        const restoBlocos = fonteBlocos.filter((b) => !b.commits.some((c) => porBlocos.leva.has(c.sha)));
        const doPedido = (s.escolhidos || []).length ? s.escolhidos : (porBlocos.a ? porBlocos.a.commits : []);
        const restoEscolhidos = doPedido.filter((x) => !porBlocos.leva.has(x));
        delete cacheBlocos[s.sha];
        if (restoEscolhidos.length) {
          const parte = { versao: resultado.versao, blocos: porBlocos.vao.length, em: Date.now(), por: quem.nome || quem.email, quantas: porBlocos.shas.length };
          try {
            await f.tab.gravar(s.id, {
              commits: restoCommits,
              totais: Object.assign({}, s.totais || {}, { commits: restoCommits.length }),
              escolhidos: restoEscolhidos,
              blocos: restoBlocos,
              publicacoesParciais: (s.publicacoesParciais || []).concat(parte)
            }, { merge: true });
          } catch (e) {
            console.warn("[Solicitações de envio] Falha ao gravar a publicação por blocos:", e);
          }
          Object.assign(s, { commits: restoCommits, escolhidos: restoEscolhidos, blocos: restoBlocos });
          alvo.innerHTML = `<div class="avsol-feito ok"><strong>Publicado na produção: v${esc(resultado.versao)}.</strong> Foram ${porBlocos.vao.length} bloco(s), com ${porBlocos.shas.length} alteração(ões). O restante continua neste pedido, aguardando.
            <br><span style="font-size:.8rem;">A Vercel termina de publicar em cerca de 1 minuto.</span></div>`;
          return;
        }
      }
      if (resultado && resultado.publicado && escolha.parcial && resultado.parcial) {
        // Publicou só uma parte: o resto continua no mesmo pedido, aguardando.
        const resto = (s.commits || []).slice(0, escolha.k);
        const parte = { versao: resultado.versao, ate: escolha.ate, em: Date.now(), por: quem.nome || quem.email, quantas: (s.commits || []).length - escolha.k };
        try {
          await f.tab.gravar(s.id, {
            commits: resto,
            totais: Object.assign({}, s.totais || {}, { commits: resto.length }),
            publicacoesParciais: (s.publicacoesParciais || []).concat(parte)
          }, { merge: true });
        } catch (e) {
          console.warn("[Solicitações de envio] Falha ao gravar a publicação parcial:", e);
        }
        s.commits = resto;
        alvo.innerHTML = `<div class="avsol-feito ok"><strong>Publicado na produção: v${esc(resultado.versao)}.</strong> Foram ${parte.quantas} alteração(ões). As outras ${resto.length} continuam neste pedido, aguardando.
          <br><span style="font-size:.8rem;">A Vercel termina de publicar em cerca de 1 minuto.</span></div>`;
        return;
      }
      if (resultado && resultado.publicado) {
        status = "publicado";
        Object.assign(registro, { versao: resultado.versao, publicadoEm: Date.now(), testes: resultado.testes || {} });
      } else if (resultado && resultado.naoConfigurado) {
        status = "aprovado"; // publicação automática ainda não configurada: segue o caminho manual
      } else if (resultado && resultado.juntou) {
        status = "aprovado";
        registro.motivo = "Juntado na produção; falta subir a versão (deploy.bat).";
        alert("Juntei na produção, mas faltou um passo: " + (resultado.error || "") );
      } else {
        botoes.forEach((b) => { b.disabled = false; });
        if (btn) btn.textContent = "Aprovar e publicar";
        alert("Não publiquei: " + ((resultado && resultado.error) || "erro desconhecido") + "\n\nA solicitação continua aguardando.");
        return;
      }
    }
    try {
      await f.tab.gravar(s.id, Object.assign({ status }, registro), { merge: true });
    } catch (e) {
      console.warn("[Solicitações de envio] Falha ao gravar a decisão:", e);
      if (status !== "publicado") {
        alert("Não foi possível gravar a decisão. Tente de novo.");
        botoes.forEach((b) => { b.disabled = false; });
        return;
      }
    }
    if (status === "publicado") {
      const pend = Object.keys(registro.testes || {}).filter((k) => registro.testes[k] !== "atualizada");
      alvo.innerHTML = `<div class="avsol-feito ok"><strong>Publicado na produção: v${esc(registro.versao)}.</strong> A Vercel termina de publicar em cerca de 1 minuto. O desenvolvedor foi avisado.
        ${pend.length ? `<br><span style="font-size:.8rem;">Bolhas não atualizadas (têm outras alterações em andamento): ${esc(pend.join(", "))}.</span>` : ""}
        <br><span style="font-size:.8rem;">No seu computador, o próximo deploy.bat já traz esta versão sozinho.</span></div>`;
    } else if (status === "aprovado") {
      alvo.innerHTML = s.semAlteracoesCodigo
        ? `<div class="avsol-feito ok"><strong>Solicitação manual aprovada.</strong> Não há commits para publicar automaticamente; o atendimento depende de ação administrativa.</div>`
        : `<div class="avsol-feito ok"><strong>Aprovado.</strong> ${registro.motivo ? esc(registro.motivo) + " " : "A publicação automática ainda não está ligada: "}peça ao Claude <b>"juntar ${esc(branch)} na main"</b> e rode o <b>deploy.bat</b>.</div>`;
    } else {
      alvo.innerHTML = `<div class="avsol-feito nao"><strong>Recusado.</strong> O desenvolvedor verá o motivo.</div>`;
    }
  }

  function abrirSolicitacoes() {
    if (!adminReal() || !solicPendentes.length) return;
    const antigo = document.getElementById("avsol-admin");
    if (antigo) antigo.remove();
    const lista = solicPendentes.slice();
    const total = lista.length;
    const fundo = abrirModal(
      total === 1 ? "Nova solicitação de envio para a produção" : total + " solicitações de envio para a produção",
      lista.map(htmlPedido).join("")
    );
    fundo.id = "avsol-admin";
    gravar(VISTAS, JSON.stringify(vistas().concat(lista.map((s) => s.id + ":" + s.criadoEm)).slice(-200)), sessionStorage);
    fundo.querySelectorAll(".avsol-pedido").forEach((caixa) => {
      const s = lista.find((x) => x.id === caixa.getAttribute("data-id"));
      if (!s) return;
      ligarVisoes(caixa);
      if (!s.semAlteracoesCodigo) ligarBlocosAdmin(caixa, s);
      if (!s.semAlteracoesCodigo) ligarResumoIA(caixa, s);
      if (escolhivel(s)) {
        caixa.querySelectorAll('input[name="avsol-ate-' + s.id + '"]').forEach((rd) => { rd.onchange = () => pintarEscolha(caixa, s); });
        pintarEscolha(caixa, s);
      }
      caixa.querySelectorAll("[data-sol]").forEach((b) => {
        b.onclick = () => {
          const acao = b.getAttribute("data-sol");
          if (acao === "aprovar") decidir(caixa, s, "aprovado", "");
          if (acao === "recusar") {
            const area = caixa.querySelector(".avsol-recusa");
            area.classList.toggle("on");
            if (area.classList.contains("on")) area.querySelector("textarea").focus();
          }
          if (acao === "confirmar-recusa") {
            const motivo = String(caixa.querySelector(".avsol-recusa textarea").value || "").trim();
            if (!motivo) { alert("Escreva o motivo da recusa."); return; }
            decidir(caixa, s, "recusado", motivo.slice(0, 2000));
          }
        };
      });
    });
    if (typeof window.crmCriarIcones === "function") window.crmCriarIcones(fundo);
    else if (window.lucide && typeof window.lucide.createIcons === "function") window.lucide.createIcons();
  }

  // Pedido que já entrou na main por fora do botão "Aprovar" (ex.: "juntar <branch> na main"):
  // se o commit do pedido já está contido na main, marca como publicado e o desenvolvedor é avisado.
  const juntadasVistas = new Set();
  let conferindoJuntadas = false;

  async function versaoQueLevou(sha, shaMain) {
    const res = await lerGithub("compare/" + sha + "..." + shaMain, { Accept: "application/vnd.github+json" });
    if (!res.ok) return "";
    const j = await res.json();
    for (const c of (j.commits || [])) {
      const n = versaoDe(c.commit && c.commit.message);
      if (n) return "1.0." + n;
    }
    return "";
  }

  async function conferirJuntadas(lista) {
    const f = fb();
    const pend = (lista || []).filter((s) => s && s.id && s.status === "pendente" && s.sha && !s.semAlteracoesCodigo && !juntadasVistas.has(s.id + ":" + s.sha));
    if (conferindoJuntadas || !f || !pend.length) return;
    conferindoJuntadas = true;
    try {
      const branches = await pedir(API + "/branches?per_page=100");
      const m = Array.isArray(branches) && branches.find((b) => b && b.name === "main");
      if (!m || !m.commit) return;
      const quem = usuarioReal();
      for (const s of pend) {
        const cmp = await comparar(m.commit.sha, s.sha).catch(() => null);
        if (!cmp) continue; // GitHub fora do ar ou commit sumiu: tenta no próximo ciclo
        juntadasVistas.add(s.id + ":" + s.sha);
        if ((cmp.commits || []).length) continue; // ainda tem coisa fora da main
        const versao = await versaoQueLevou(s.sha, m.commit.sha).catch(() => "");
        const agora = Date.now();
        try {
          await f.tab.gravar(s.id, {
            status: "publicado", versao, publicadoEm: agora, decididoEm: agora,
            decididoPor: adminReal() ? (quem.nome || quem.email) : "administrador",
            decididoPorEmail: adminReal() ? quem.email : "",
            motivo: "Juntado na main manualmente", avisoVisto: false
          }, { merge: true });
          s.status = "publicado";
        } catch (e) {
          console.warn("[Solicitações de envio] Não foi possível marcar como publicado:", e);
        }
      }
      solicPendentes = solicPendentes.filter((s) => s.status === "pendente");
    } finally {
      conferindoJuntadas = false;
    }
  }

  let ultimaConsulta = 0;

  async function ciclo() {
    try {
      if (ehAdmin() && document.visibilityState !== "hidden") {
        ultimaConsulta = Date.now();
        await consultar();
      }
    } catch (e) {}
    try {
      if (ambienteAtual()) await carregarMinha();
      ouvirPendentes();
      ouvirMinhasDecisoes();
      await conferirJuntadas(adminReal() ? solicPendentes : [minhaSolic]);
    } catch (e) {}
    try { await sincronizarDev(); } catch (e) {}
    pintar();
  }

  function iniciar() {
    if (iniciou) return;
    iniciou = true;
    abrirTelaDaUrl();
    ciclo();
    setInterval(ciclo, INTERVALO);
    // Ao voltar para a aba do Integra, confere na hora (no máximo 1 vez a cada 2 min).
    const aoVoltar = () => {
      if (document.visibilityState === "hidden" || Date.now() - ultimaConsulta < 120000) return;
      ciclo();
    };
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener("focus", aoVoltar);
    // Fecha a lista de ambientes ao clicar fora dela.
    document.addEventListener("click", (e) => {
      if (!menuAberto) return;
      const alt = document.getElementById("avdev-alt");
      if (alt && alt.contains(e.target)) return;
      menuAberto = false;
      pintarAlternador();
    });
    // Liga/desliga na hora quando a pessoa ativa ou sai do "Ver como administrador".
    let eraAdmin = ehAdmin();
    setInterval(() => {
      const agora = ehAdmin();
      if (agora !== eraAdmin) {
        eraAdmin = agora;
        ciclo();
      }
    }, 2000);
  }

  // Espera o login carregar (o perfil de administrador só é conhecido depois dele).
  let tentativas = 0;
  const espera = setInterval(() => {
    tentativas++;
    const logado = typeof window.crmUsuarioAcesso === "function" && window.crmUsuarioAcesso();
    if (logado || tentativas > 60) {
      clearInterval(espera);
      iniciar();
    }
  }, 2000);

  window.IntegraAvisoDevelop = { atualizar: () => ciclo(), abrirResumo, abrirEncaminhar, abrirSolicitacoes };
})();
