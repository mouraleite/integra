/* 08/12/2026: Documentos Padrões
   - menu de modelos agrupado por assunto, com busca;
   - em cada modelo, um cartão "Assinatura digital (Clicksign)" para ligar ou desligar o envio para assinatura.
   A escolha fica em configuracoes/docpadrao_assinatura ({ tipo: { ativo, por, em } }).
   As telas que geram o documento consultam DocPadraoAssinatura.ativo(tipo) para mostrar o botão da Clicksign. */
(function () {
  const GRUPOS = [
    { titulo: "Cobrança", tipos: ["carta", "suspensao", "cec", "reneg"] },
    { titulo: "Contrato", tipos: ["distrato", "aditamento", "permuta", "vencimento"] },
    { titulo: "Atendimento ao cliente", tipos: ["escritura", "quitacao", "terceiros"] },
    { titulo: "Financiamento e IQ", tipos: ["simiq", "deciq", "quifin"] }
  ];
  const CHAVE = "docpadrao_assinatura";
  const LOCAL = "crm_docpadrao_assinatura";

  /* 11/12/2026: configuração da assinatura por modelo — assinantes em ordem (etapas), prazo de cada um,
     prazo geral do envelope, lembrete automático e tag do Sienge. Fica em mapa[tipo].cfg. */
  const PAPEIS = ["Cliente", "Cônjuge", "Cedente", "Cessionário", "Anuente", "Representante da empresa", "Testemunha"];
  const DA_FICHA = { "Cliente": 1, "Cônjuge": 1, "Cedente": 1, "Cessionário": 1, "Anuente": 1 };
  /* 11/12/2026: testemunhas não ficam fixas no modelo: são as escolhidas na hora de gerar o documento
     (usuários com "Assina documentos como testemunha"). Assinam por último, com prazo padrão de 2 dias úteis. */
  const NA_GERACAO = { "Testemunha": 1 };
  const PRAZO_TESTEMUNHA = 2;
  const semNome = (papel) => DA_FICHA[papel] || NA_GERACAO[papel];
  // Prazo final do envelope na Clicksign é em dias corridos: converte a soma dos dias úteis das etapas, com folga de fim de semana.
  const corridosDeUteis = (u) => (u > 0 ? Math.ceil(u * 7 / 5) + 1 : 0);
  const txtUteis = (n) => n + (n === 1 ? " dia útil" : " dias úteis");
  const LEMBRETES = [0, 1, 2, 3, 7, 14];
  const TAGS = { distrato: "DISTRATO", aditamento: "ADITAMENTO", vencimento: "ALTERACAO VENCIMENTO", terceiros: "AUTORIZACAO", cessao: "CESSAO", quitacao: "QUITACAO", escritura: "ESCRITURA", permuta: "PERMUTA", reneg: "CONFISSAO DE DIVIDA", cec: "CANCELAMENTO" };
  const ASSIN_PADRAO = {
    distrato: [["Cliente", 1, 5], ["Cônjuge", 1, 5], ["Representante da empresa", 2, 3], ["Testemunha", 3, 2], ["Testemunha", 3, 2]],
    aditamento: [["Cliente", 1, 5], ["Cônjuge", 1, 5], ["Representante da empresa", 2, 3], ["Testemunha", 3, 2], ["Testemunha", 3, 2]],
    cessao: [["Cedente", 1, 5], ["Cessionário", 1, 5], ["Anuente", 1, 5], ["Representante da empresa", 2, 3]]
  };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  const App = {
    mapa: {},
    carregado: false,

    lerLocal() {
      try { this.mapa = JSON.parse(localStorage.getItem(LOCAL) || "{}") || {}; } catch (e) { this.mapa = {}; }
    },

    ativo(tipo) {
      if (!this.carregado) this.lerLocal();
      const v = this.mapa[tipo];
      return !!(v && v.ativo);
    },

    async carregar() {
      this.lerLocal();
      if (window.DadosNucleo && typeof DadosNucleo.lerSetting === "function") {
        try {
          const snap = await DadosNucleo.lerSetting(CHAVE);
          if (snap && snap.exists && snap.exists()) {
            this.mapa = snap.data() || {};
            localStorage.setItem(LOCAL, JSON.stringify(this.mapa));
          }
        } catch (e) {
          console.warn("[Documentos padrões] assinatura digital", e);
        }
      }
      this.carregado = true;
      this.pintarTudo();
      return this.mapa;
    },

    async alternar(tipo, ligado) {
      const user = (window.AppState && AppState.currentUser) || {};
      const antes = this.mapa[tipo];
      this.mapa[tipo] = { ativo: !!ligado, por: user.name || user.nome || user.email || "", em: new Date().toISOString() };
      this.pintar(tipo);
      try {
        if (window.DadosNucleo && typeof DadosNucleo.gravarSetting === "function") {
          await DadosNucleo.gravarSetting(CHAVE, this.mapa);
        }
        localStorage.setItem(LOCAL, JSON.stringify(this.mapa));
      } catch (e) {
        if (antes) this.mapa[tipo] = antes; else delete this.mapa[tipo];
        this.pintar(tipo);
        alert("Não foi possível salvar a assinatura digital deste modelo. Tente de novo.");
      }
    },

    cfg(tipo) {
      const v = (this._draft && this._draft[tipo]) || (this.mapa[tipo] && this.mapa[tipo].cfg) || {};
      const padrao = (ASSIN_PADRAO[tipo] || [["Cliente", 1, 5], ["Representante da empresa", 2, 3]]).map(([papel, etapa, prazoDias]) => ({ papel, etapa, prazoDias, nome: "", email: "" }));
      const assinantes = Array.isArray(v.assinantes) && v.assinantes.length ? v.assinantes : padrao;
      const prazoMin = this.prazoMinimo(assinantes);
      return {
        assinantes,
        prazoDias: this._draft && this._draft[tipo] ? (Number(v.prazoDias) || 15) : Math.max(Number(v.prazoDias) || 15, prazoMin),
        lembrete: LEMBRETES.indexOf(Number(v.lembrete)) >= 0 ? Number(v.lembrete) : 3,
        tagSienge: String(v.tagSienge || TAGS[tipo] || "DOC")
      };
    },

    // Prazo mínimo do envelope (dias corridos): não pode vencer antes da última etapa ter o seu prazo.
    prazoMinimo(assinantes) {
      return corridosDeUteis(this.somaUteis(assinantes));
    },

    // Soma do maior prazo (dias úteis) de cada etapa.
    somaUteis(assinantes) {
      const porEtapa = {};
      (assinantes || []).forEach((a) => { const e = Number(a.etapa) || 1; porEtapa[e] = Math.max(porEtapa[e] || 0, Number(a.prazoDias) || 0); });
      return Object.keys(porEtapa).reduce((t, k) => t + porEtapa[k], 0);
    },

    cfgHtml(tipo) {
      const c = this.cfg(tipo);
      const linhas = c.assinantes.map((a, i) => {
        const ficha = !!DA_FICHA[a.papel];
        const geracao = !!NA_GERACAO[a.papel];
        return `<tr data-i="${i}">
          <td><input type="number" class="dpa-cfg-etapa" min="1" max="9" value="${Number(a.etapa) || 1}" title="Etapa: quem tem a mesma etapa assina ao mesmo tempo"></td>
          <td><select class="dpa-cfg-papel">${PAPEIS.map((p) => `<option${p === a.papel ? " selected" : ""}>${p}</option>`).join("")}</select></td>
          <td>${ficha ? `<span class="dpa-cfg-ficha">Vem da ficha do cliente</span>` : geracao ? `<span class="dpa-cfg-ficha">Escolhida na hora de gerar o documento</span>` : `<input class="dpa-cfg-nome" placeholder="Nome" value="${esc(a.nome)}"><input class="dpa-cfg-email" type="email" placeholder="E-mail" value="${esc(a.email)}">`}</td>
          <td><input type="number" class="dpa-cfg-prazo" min="1" max="60" value="${Number(a.prazoDias) || (geracao ? PRAZO_TESTEMUNHA : 5)}"> dias úteis</td>
          <td class="dpa-cfg-acoes"><button type="button" title="Subir" data-m="-1">↑</button><button type="button" title="Descer" data-m="1">↓</button><button type="button" title="Remover" data-x="1">×</button></td></tr>`;
      }).join("");
      const min = this.prazoMinimo(c.assinantes);
      const uteis = this.somaUteis(c.assinantes);
      return `<div class="dpa-cfg-topo"><b>Quem assina e em que ordem</b><small>A etapa 1 assina primeiro. A etapa seguinte só recebe o pedido quando todos da etapa anterior assinarem. O prazo de cada pessoa, em dias úteis, conta a partir de quando chega a vez dela: passou do prazo, quem gerou o documento é avisado. As testemunhas assinam por último e são as escolhidas na geração do documento.</small></div>
        <table class="dpa-cfg-tab"><thead><tr><th>Etapa</th><th>Papel</th><th>Quem</th><th>Prazo da pessoa</th><th></th></tr></thead><tbody>${linhas}</tbody></table>
        <button type="button" class="dpa-cfg-add">+ Incluir assinante</button>
        <div class="dpa-cfg-geral">
          <label>Prazo final da assinatura <span><input type="number" class="dpa-cfg-prazo-geral" min="${min}" max="90" value="${c.prazoDias}"> dias</span><small>Em dias corridos. Mínimo ${min} dias (as etapas somam ${txtUteis(uteis)}). Depois disso a Clicksign encerra o envelope.</small></label>
          <label>Lembrete automático da Clicksign <select class="dpa-cfg-lembrete">${LEMBRETES.map((n) => `<option value="${n}"${n === c.lembrete ? " selected" : ""}>${n ? "A cada " + n + " dia" + (n > 1 ? "s" : "") : "Sem lembrete"}</option>`).join("")}</select><small>Para quem ainda não assinou.</small></label>
          <label>Tag no Sienge <input class="dpa-cfg-tag" value="${esc(c.tagSienge)}" maxlength="40"><small>Usada no "Salvar no Sienge" do documento assinado.</small></label>
        </div>
        <div class="dpa-cfg-rodape"><span class="dpa-cfg-msg"></span><button type="button" class="btn btn-primary btn-sm dpa-cfg-salvar">Salvar configuração</button></div>`;
    },

    lerCfgDaTela(box) {
      const assinantes = [...box.querySelectorAll(".dpa-cfg-tab tbody tr")].map((tr) => ({
        etapa: Math.max(1, Math.min(9, parseInt(tr.querySelector(".dpa-cfg-etapa").value, 10) || 1)),
        papel: tr.querySelector(".dpa-cfg-papel").value,
        nome: ((tr.querySelector(".dpa-cfg-nome") || {}).value || "").trim(),
        email: ((tr.querySelector(".dpa-cfg-email") || {}).value || "").trim().toLowerCase(),
        prazoDias: Math.max(1, Math.min(60, parseInt(tr.querySelector(".dpa-cfg-prazo").value, 10) || (NA_GERACAO[tr.querySelector(".dpa-cfg-papel").value] ? PRAZO_TESTEMUNHA : 5)))
      }));
      return {
        assinantes,
        prazoDias: parseInt(box.querySelector(".dpa-cfg-prazo-geral").value, 10) || 15,
        lembrete: Number(box.querySelector(".dpa-cfg-lembrete").value) || 0,
        tagSienge: box.querySelector(".dpa-cfg-tag").value.trim().toUpperCase()
      };
    },

    validarCfg(c) {
      if (!c.assinantes.length) return "Inclua pelo menos um assinante.";
      for (const a of c.assinantes) {
        if (semNome(a.papel)) continue;
        if (!a.nome || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a.email)) return "Informe nome e e-mail de " + a.papel + ".";
      }
      const min = this.prazoMinimo(c.assinantes);
      if (c.prazoDias < min) return "O prazo final precisa ser de pelo menos " + min + " dias corridos (as etapas somam " + txtUteis(this.somaUteis(c.assinantes)) + ").";
      if (c.prazoDias > 90) return "O prazo final pode ser de até 90 dias.";
      return "";
    },

    ligarCfg(tipo, box) {
      this._draft = this._draft || {};
      const mexer = (fn) => {
        const c = this.lerCfgDaTela(box);
        fn(c);
        this._draft[tipo] = c;
        box.innerHTML = this.cfgHtml(tipo);
        this.ligarCfg(tipo, box);
        box.querySelector(".dpa-cfg-msg").textContent = "Alterações ainda não salvas.";
      };
      box.querySelectorAll(".dpa-cfg-tab tbody tr").forEach((tr) => {
        const i = Number(tr.dataset.i);
        tr.querySelectorAll("button[data-m]").forEach((b) => { b.onclick = () => mexer((c) => {
          const j = i + Number(b.dataset.m);
          if (j < 0 || j >= c.assinantes.length) return;
          const t = c.assinantes[i]; c.assinantes[i] = c.assinantes[j]; c.assinantes[j] = t;
        }); });
        tr.querySelector("button[data-x]").onclick = () => mexer((c) => c.assinantes.splice(i, 1));
        tr.querySelector(".dpa-cfg-papel").onchange = () => mexer((c) => {
          if (NA_GERACAO[c.assinantes[i].papel]) { c.assinantes[i].prazoDias = PRAZO_TESTEMUNHA; c.assinantes[i].nome = ""; c.assinantes[i].email = ""; }
        });
        tr.querySelectorAll(".dpa-cfg-etapa, .dpa-cfg-prazo").forEach((inp) => { inp.onchange = () => mexer(() => {}); });
      });
      box.querySelectorAll("input, select").forEach((el) => { el.addEventListener("input", () => { this._draft[tipo] = this.lerCfgDaTela(box); }); });
      box.querySelector(".dpa-cfg-add").onclick = () => mexer((c) => {
        const ult = c.assinantes[c.assinantes.length - 1];
        const etapaFinal = Math.max(1, ...c.assinantes.map((a) => Number(a.etapa) || 1));
        const ultTest = c.assinantes.some((a) => NA_GERACAO[a.papel] && Number(a.etapa) === etapaFinal);
        c.assinantes.push({ papel: "Testemunha", etapa: ult ? (ultTest ? etapaFinal : Math.min(9, etapaFinal + 1)) : 1, prazoDias: PRAZO_TESTEMUNHA, nome: "", email: "" });
      });
      box.querySelector(".dpa-cfg-salvar").onclick = () => this.salvarCfg(tipo, box);
    },

    async salvarCfg(tipo, box) {
      const c = this.lerCfgDaTela(box);
      c.assinantes.forEach((a) => { if (NA_GERACAO[a.papel]) { a.nome = ""; a.email = ""; } });
      c.assinantes = c.assinantes.map((x, k) => [x, k]).sort((x, y) => x[0].etapa - y[0].etapa || x[1] - y[1]).map((x) => x[0]);
      const msg = box.querySelector(".dpa-cfg-msg");
      const erro = this.validarCfg(c);
      if (erro) { msg.textContent = erro; msg.className = "dpa-cfg-msg is-erro"; return; }
      const user = (window.AppState && AppState.currentUser) || {};
      const v = this.mapa[tipo] || (this.mapa[tipo] = { ativo: false });
      const antes = v.cfg;
      v.cfg = Object.assign(c, { por: user.name || user.nome || user.email || "", em: new Date().toISOString() });
      try {
        if (window.DadosNucleo && typeof DadosNucleo.gravarSetting === "function") await DadosNucleo.gravarSetting(CHAVE, this.mapa);
        localStorage.setItem(LOCAL, JSON.stringify(this.mapa));
        if (this._draft) delete this._draft[tipo];
        box.innerHTML = this.cfgHtml(tipo); this.ligarCfg(tipo, box);
        const m2 = box.querySelector(".dpa-cfg-msg"); m2.textContent = "✓ Configuração salva."; m2.className = "dpa-cfg-msg is-ok";
      } catch (e) {
        v.cfg = antes;
        msg.textContent = "Não foi possível salvar. Tente de novo."; msg.className = "dpa-cfg-msg is-erro";
      }
    },

    /* Monta a lista de quem assina para o envio real, na ordem do modelo:
       - papéis da ficha (Cliente, Cônjuge...) vêm de o.ficha[papel] ({ nome, email }; pode ser lista);
       - testemunhas vêm de o.testemunhas, as escolhidas na geração (dist-testemunha-1/2), na ordem;
       - os demais (Representante da empresa) usam o nome e o e-mail fixos do modelo.
       Papel da ficha sem e-mail é pulado (ex.: cliente sem cônjuge). Testemunha faltando é erro. */
    montarAssinantes(tipo, o) {
      o = o || {};
      const c = this.cfg(tipo);
      const testemunhas = (o.testemunhas || []).filter(Boolean).map((t) => ({ nome: t.nome || t.name || "", email: String(t.email || "").trim().toLowerCase() }));
      const usadas = {};
      const lista = [];
      let k = 0;
      for (const a of c.assinantes) {
        const base = { papel: a.papel, etapa: Number(a.etapa) || 1, prazoDias: Number(a.prazoDias) || (NA_GERACAO[a.papel] ? PRAZO_TESTEMUNHA : 5) };
        if (NA_GERACAO[a.papel]) {
          const t = testemunhas[k++];
          if (!t || !t.nome || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t.email)) throw new Error("Escolha a " + k + "ª testemunha (com e-mail no cadastro de usuários).");
          if (usadas[t.email]) throw new Error("As testemunhas não podem ser a mesma pessoa.");
          usadas[t.email] = 1;
          lista.push(Object.assign(base, t));
        } else if (DA_FICHA[a.papel]) {
          const v = (o.ficha || {})[a.papel];
          (Array.isArray(v) ? v : [v]).filter((p) => p && p.email).forEach((p) => lista.push(Object.assign({}, base, { nome: p.nome || p.name || "", email: String(p.email).trim().toLowerCase() })));
        } else {
          lista.push(Object.assign(base, { nome: a.nome, email: a.email }));
        }
      }
      return { assinantes: lista, prazoDias: Math.max(c.prazoDias, corridosDeUteis(this.somaUteis(lista))), lembrete: c.lembrete, tagSienge: c.tagSienge };
    },

    // Testemunhas escolhidas na tela de geração (selects dist-testemunha-1/2), no formato de montarAssinantes.
    testemunhasDaTela(ids) {
      const pega = window.getDistratoWitnessBySelect;
      return (ids || ["dist-testemunha-1", "dist-testemunha-2"]).map((id) => {
        const el = document.getElementById(id);
        if (!el || !el.value) return null;
        const users = typeof window.getDistratoWitnessUsers === "function" ? window.getDistratoWitnessUsers() : [];
        const u = users.find((x) => String(x.id) === String(el.value)) || (typeof pega === "function" ? pega(id) : null) || {};
        return { nome: u.name || u.nome || "", email: u.email || "" };
      });
    },

    tipoDoEditor(form) {
      return String(form.id || "").replace(/^editor-/, "");
    },

    cartaoHtml(tipo) {
      const v = this.mapa[tipo] || {};
      const on = !!v.ativo;
      const quando = v.em ? new Date(v.em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
      const rodape = v.em ? (on ? "Ligado" : "Desligado") + (v.por ? " por " + esc(v.por) : "") + (quando ? " em " + quando : "") + "." : "";
      return `
        <div class="dpa-icone"><i data-lucide="pen-line"></i></div>
        <div class="dpa-texto">
          <strong>Assinatura digital (Clicksign)</strong>
          <span>${on
            ? "Ao gerar este documento, a tela oferece <b>Enviar para assinatura</b>. O PDF vai para a Clicksign com o cliente e quem assina pela empresa."
            : "Desligado: o documento sai só em PDF, para assinatura no papel."}</span>
          ${rodape ? `<small>${rodape}</small>` : ""}
          <button type="button" class="dpa-simular" onclick="DocPadraoAssinatura.simular('${tipo}')" title="Manda um PDF de simulação para você assinar na Clicksign">▶ Simular envio para assinatura</button>
        </div>
        <label class="dpa-chave" title="${on ? "Desligar" : "Ligar"} o envio para a Clicksign">
          <input type="checkbox" ${on ? "checked" : ""} onchange="DocPadraoAssinatura.alternar('${tipo}', this.checked)">
          <span class="dpa-trilho"><span class="dpa-bola"></span></span>
          <em>${on ? "Ligado" : "Desligado"}</em>
        </label>`;
    },

    nomeModelo(tipo) {
      const m = document.getElementById("menu-doc-" + tipo);
      const t = m ? String(m.textContent || "").replace(/\s+/g, " ").trim() : "";
      return t || tipo;
    },

    pdfSimulacao(modelo, pessoa) {
      const J = window.jspdf && window.jspdf.jsPDF;
      if (!J) throw new Error("O gerador de PDF não carregou. Atualize a página.");
      const d = new J({ unit: "mm", format: "a4" });
      const hoje = new Date().toLocaleDateString("pt-BR");
      d.setFillColor(16, 84, 54); d.rect(0, 0, 210, 28, "F");
      d.setTextColor(255, 255, 255); d.setFont("helvetica", "bold"); d.setFontSize(16);
      d.text("Moura Leite Loteamentos", 15, 17);
      d.setTextColor(185, 28, 28); d.setFontSize(13);
      d.text("DOCUMENTO DE SIMULAÇÃO - SEM VALOR", 105, 45, { align: "center" });
      d.setTextColor(17, 24, 39); d.setFontSize(18);
      d.text(d.splitTextToSize(modelo, 180), 105, 60, { align: "center" });
      d.setFont("helvetica", "normal"); d.setFontSize(11);
      const linhas = [
        "Cliente: FULANO DE TAL (dado fictício)",
        "Empreendimento: RESIDENCIAL EXEMPLO - Quadra A, Lote 01",
        "Data: " + hoje,
        "",
        "Este arquivo foi gerado pelo Integra em Documentos padrões para mostrar como funciona",
        "o envio para assinatura digital pela Clicksign: o documento sai do Integra, a Clicksign",
        "manda o e-mail com o link, a pessoa confere a identidade e assina.",
        "",
        "Quem recebe esta simulação: " + pessoa,
        "",
        "Nenhum cliente recebeu este documento."
      ];
      d.text(linhas, 20, 82);
      d.setDrawColor(148, 163, 184); d.line(55, 200, 155, 200);
      d.setFontSize(10); d.text("Assinatura", 105, 206, { align: "center" });
      const uri = d.output("datauristring");
      return uri.slice(uri.indexOf(",") + 1);
    },

    simular(tipo) {
      const user = (window.AppState && AppState.currentUser) || {};
      const nome = user.name || user.nome || "";
      const email = user.email || "";
      const modelo = this.nomeModelo(tipo);
      const cfg = this.cfg(tipo);
      const quem = cfg.assinantes.map((a) => `<li><span class="dpa-sim-etapa">${a.etapa}</span> ${esc(a.papel)}${a.prazoDias ? ` <small>· ${txtUteis(a.prazoDias)}</small>` : ""}</li>`).join("");
      document.getElementById("dpa-sim")?.remove();
      const box = document.createElement("div");
      box.id = "dpa-sim";
      box.className = "dpa-sim-fundo";
      box.innerHTML = `
        <div class="dpa-sim" role="dialog" aria-label="Simular envio para assinatura">
          <div class="dpa-sim-topo"><strong>Simular envio para assinatura</strong><button type="button" class="dpa-sim-x" aria-label="Fechar">×</button></div>
          <ol class="dpa-sim-passos">
            <li class="is-ok"><b>Documento</b><span>PDF de simulação de <em>${esc(modelo)}</em>, com dados fictícios e a marca "sem valor".</span></li>
            <li class="is-ok"><b>Quem assina, em ordem</b><span>Os ${cfg.assinantes.length} assinantes do modelo, todos no seu e-mail (${esc(email || nome)}) com "+papel", um pedido por papel. A etapa seguinte só recebe depois que a anterior assina. Nenhum cliente recebe nada.</span><ul class="dpa-sim-quem">${quem}</ul></li>
            <li data-passo="envio"><b>Envio para a Clicksign</b><span>O Integra cria o envelope, guarda o PDF, cadastra você e ativa o pedido de assinatura.</span></li>
            <li data-passo="assinar"><b>Assinatura</b><span>A Clicksign manda o e-mail com o link. Você confirma o código recebido por e-mail e assina.</span></li>
          </ol>
          <p class="dpa-sim-aviso">Cada simulação usa 1 envelope da conta da Clicksign. Limite de 5 por dia.</p>
          <div class="dpa-sim-res" aria-live="polite"></div>
          <div class="dpa-sim-acoes">
            <button type="button" class="btn btn-outline dpa-sim-fechar">Fechar</button>
            <button type="button" class="btn btn-primary dpa-sim-ir">Enviar simulação para mim</button>
          </div>
        </div>`;
      document.body.appendChild(box);
      const fechar = () => box.remove();
      box.querySelector(".dpa-sim-x").onclick = fechar;
      box.querySelector(".dpa-sim-fechar").onclick = fechar;
      box.addEventListener("click", (e) => { if (e.target === box) fechar(); });
      const res = box.querySelector(".dpa-sim-res");
      const ir = box.querySelector(".dpa-sim-ir");
      const passo = (p, cls) => { const li = box.querySelector(`[data-passo="${p}"]`); if (li) li.className = cls; };
      ir.onclick = async () => {
        ir.disabled = true; ir.textContent = "Enviando…"; passo("envio", "is-andando"); res.innerHTML = "";
        try {
          const pdf = this.pdfSimulacao(modelo, nome || email);
          const r = await fetch("/api/clicksign", { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ acao: "simular", modelo, nomePessoa: nome, contentBase64: pdf, prazoDias: cfg.prazoDias, lembrete: cfg.lembrete,
              assinantes: cfg.assinantes.map((a) => ({ papel: a.papel, etapa: a.etapa, prazoDias: a.prazoDias })) }) });
          const d = await r.json().catch(() => ({}));
          if (!r.ok || !d.ok) throw new Error(d.error || "A Clicksign não recebeu a simulação.");
          passo("envio", "is-ok"); passo("assinar", "is-andando");
          ir.remove();
          const lista = (assinados) => {
            const feitos = new Set((assinados || []).map((x) => x.email));
            const etapaAtiva = Math.min(...(d.assinantes || []).filter((a) => !feitos.has(a.email)).map((a) => a.etapa), 99);
            return `<table class="dpa-sim-tab">${(d.assinantes || []).map((a) => {
              const ok = feitos.has(a.email);
              const st = ok ? '<b class="ok">Assinou ✓</b>' : a.etapa === etapaAtiva ? '<b class="vez">Aguardando</b>' : '<b class="fila">Na fila</b>';
              return `<tr><td>${a.etapa}</td><td>${esc(a.papel || a.nome)}<small>${esc(a.email)}</small></td><td>${st}</td></tr>`;
            }).join("")}</table>`;
          };
          res.innerHTML = `<div class="dpa-sim-ok">✓ Envelope criado na Clicksign${d.teste ? " (ambiente de teste)" : ""}, prazo até ${esc(new Date(d.prazo).toLocaleDateString("pt-BR"))}.<br>📧 O 1º pedido foi para o seu e-mail. Assine e o próximo chega em seguida.</div>
            <div class="dpa-sim-lista">${lista([])}</div>
            <div class="dpa-sim-sit"><button type="button" class="btn btn-outline btn-sm dpa-sim-ver">Ver situação</button><span></span></div>
            <small>É assim que os assinantes recebem quando o modelo está ligado.</small>`;
          const ver = res.querySelector(".dpa-sim-ver"), out = res.querySelector(".dpa-sim-sit span");
          ver.onclick = async () => {
            ver.disabled = true; out.textContent = "Consultando…";
            try {
              const r2 = await fetch("/api/clicksign", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "situacao", envelopeId: d.envelopeId, documentId: d.documentId }) });
              const s2 = await r2.json().catch(() => ({}));
              if (!r2.ok || !s2.ok) throw new Error(s2.error || "");
              const st = String(s2.status || "");
              const txt = { running: "Aguardando sua assinatura", closed: "Assinado ✓", canceled: "Cancelado", refused: "Recusado", draft: "Rascunho" }[st] || st || "Sem resposta";
              out.textContent = txt;
              res.querySelector(".dpa-sim-lista").innerHTML = lista(s2.assinados);
              if (st === "closed") passo("assinar", "is-ok");
            } catch (e) { out.textContent = "Não foi possível consultar agora."; }
            ver.disabled = false;
          };
        } catch (e) {
          passo("envio", "is-erro");
          res.innerHTML = `<div class="dpa-sim-erro">${esc(e.message || "Falha no envio.")}</div>`;
          ir.disabled = false; ir.textContent = "Tentar de novo";
        }
      };
    },

    pintar(tipo) {
      const form = document.getElementById("editor-" + tipo);
      if (form) {
        let card = form.querySelector(":scope > .dpa-card");
        if (!card) {
          card = document.createElement("div");
          card.className = "dpa-card";
          const h3 = form.querySelector(":scope > h3");
          if (h3 && h3.nextSibling) form.insertBefore(card, h3.nextSibling); else form.prepend(card);
        }
        card.classList.toggle("is-on", this.ativo(tipo));
        card.innerHTML = this.cartaoHtml(tipo);
        let cfg = form.querySelector(":scope > .dpa-cfg");
        if (this.ativo(tipo)) {
          if (!cfg) { cfg = document.createElement("div"); cfg.className = "dpa-cfg"; card.after(cfg); }
          if (!cfg.contains(document.activeElement)) { cfg.innerHTML = this.cfgHtml(tipo); this.ligarCfg(tipo, cfg); }
        } else if (cfg) cfg.remove();
      }
      const menu = document.getElementById("menu-doc-" + tipo);
      if (menu) {
        let selo = menu.querySelector(".dpa-selo");
        if (this.ativo(tipo)) {
          if (!selo) {
            selo = document.createElement("span");
            selo.className = "dpa-selo";
            selo.title = "Envio para assinatura digital ligado";
            selo.innerHTML = '<i data-lucide="pen-line"></i>';
            menu.appendChild(selo);
          }
        } else if (selo) {
          selo.remove();
        }
      }
      if (window.lucide) lucide.createIcons();
    },

    pintarTudo() {
      GRUPOS.forEach((g) => g.tipos.forEach((t) => this.pintar(t)));
    },

    organizarMenu() {
      const primeiro = document.getElementById("menu-doc-carta");
      const lateral = primeiro && primeiro.parentElement;
      if (!lateral || lateral.dataset.dpa) return;
      lateral.dataset.dpa = "1";
      lateral.classList.add("dpa-lateral");
      const titulo = lateral.querySelector(".doc-side-titulo");
      const busca = document.createElement("label");
      busca.className = "dpa-busca";
      busca.innerHTML = '<i data-lucide="search"></i><input type="search" placeholder="Buscar modelo" aria-label="Buscar modelo" oninput="DocPadraoAssinatura.filtrar(this.value)">';
      if (titulo) titulo.after(busca); else lateral.prepend(busca);
      let ancora = busca;
      const usados = new Set();
      GRUPOS.forEach((g) => {
        const h = document.createElement("div");
        h.className = "dpa-grupo";
        h.textContent = g.titulo;
        ancora.after(h);
        ancora = h;
        g.tipos.forEach((t) => {
          const el = document.getElementById("menu-doc-" + t);
          if (!el) return;
          usados.add(el);
          el.dataset.grupo = g.titulo;
          ancora.after(el);
          ancora = el;
        });
      });
      lateral.querySelectorAll(".doc-menu-item").forEach((el) => {
        if (!usados.has(el)) { ancora.after(el); ancora = el; }
      });
      const vazio = document.createElement("div");
      vazio.className = "dpa-vazio";
      vazio.textContent = "Nenhum modelo com esse nome.";
      vazio.style.display = "none";
      ancora.after(vazio);
    },

    filtrar(q) {
      const f = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
      const termo = f(q).trim();
      const lateral = document.querySelector(".dpa-lateral");
      if (!lateral) return;
      let algum = false;
      const porGrupo = {};
      lateral.querySelectorAll(".doc-menu-item").forEach((el) => {
        const ok = !termo || f(el.textContent).includes(termo);
        el.style.display = ok ? "" : "none";
        if (ok) { algum = true; porGrupo[el.dataset.grupo || ""] = true; }
      });
      lateral.querySelectorAll(".dpa-grupo").forEach((h) => { h.style.display = porGrupo[h.textContent] ? "" : "none"; });
      const vazio = lateral.querySelector(".dpa-vazio");
      if (vazio) vazio.style.display = algum ? "none" : "";
    },

    iniciar() {
      if (!document.getElementById("tab-doc-padrao")) return;
      this.organizarMenu();
      this.lerLocal();
      this.pintarTudo();
      if (!this._seletor && typeof window.selectDocTemplate === "function") {
        const orig = window.selectDocTemplate;
        window.selectDocTemplate = function (type) {
          const r = orig.apply(this, arguments);
          const area = document.getElementById("doc-editor-area");
          if (area) area.scrollTop = 0;
          return r;
        };
        this._seletor = true;
      }
      if (!this._lendo) { this._lendo = true; this.carregar(); }
    }
  };

  window.DocPadraoAssinatura = App;
  const go = () => { try { App.iniciar(); } catch (e) { console.warn("[Documentos padrões]", e); } };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
  window.addEventListener("load", () => setTimeout(go, 300));
  document.addEventListener("click", (e) => {
    const a = e.target && e.target.closest && e.target.closest("a[onclick*=\"doc-padrao\"]");
    if (a) setTimeout(() => { go(); App.carregar(); }, 50);
  });
})();
