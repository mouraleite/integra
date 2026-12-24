/* 08/12/2026: Documentos Padrões
   - menu de modelos agrupado por assunto, com busca;
   - em cada modelo, um cartão "Assinatura digital (Clicksign)" para ligar ou desligar o envio para assinatura.
   A escolha fica em configuracoes/docpadrao_assinatura ({ tipo: { ativo, por, em } }).
   As telas que geram o documento consultam DocPadraoAssinatura.ativo(tipo) para mostrar o botão da Clicksign. */
(function () {
  const GRUPOS = [
    { titulo: "Cobrança", tipos: ["carta", "suspensao", "cec", "reneg"] },
    { titulo: "Contrato", tipos: ["distrato", "aditamento", "permuta", "cessao", "vencimento"] },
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
  const UNICOS = { "Cliente": 1, "Cônjuge": 1, "Cedente": 1, "Cessionário": 1, "Anuente": 1 };
  // 19/12/2026: de onde vem cada assinante "da ficha" (mostrado no quadro Quem assina).
  const ORIGEM = {
    "Cedente": "Da tela da cessão: quem cede (e cônjuge). E-mail do cadastro do cliente",
    "Cessionário": "Da tela da cessão: quem recebe (cônjuge e representante). E-mail do cadastro do cliente",
    "Anuente": "Do preâmbulo do centro de custo (sócio/procurador). E-mail do cadastro de usuários"
  };
  const semNome = (papel) => DA_FICHA[papel] || NA_GERACAO[papel];
  // Prazo final do envelope na Clicksign é em dias corridos: converte a soma dos dias úteis das etapas, com folga de fim de semana.
  const corridosDeUteis = (u) => (u > 0 ? Math.ceil(u * 7 / 5) + 1 : 0);
  const txtUteis = (n) => n + (n === 1 ? " dia útil" : " dias úteis");
  const LEMBRETES = [0, 1, 2, 3, 7, 14];
  const TAGS = { distrato: "DISTRATO", aditamento: "ADITAMENTO", vencimento: "ALTERACAO VENCIMENTO", terceiros: "AUTORIZACAO", cessao: "CESSAO", quitacao: "QUITACAO", escritura: "ESCRITURA", permuta: "PERMUTA", reneg: "CONFISSAO DE DIVIDA", cec: "CANCELAMENTO",
    // 19/12/2026: modelos ainda sem envio já com a tag do Sienge sugerida (pode trocar no painel).
    carta: "TERMO", suspensao: "CANCELAMENTO", simiq: "DECLARACAO", deciq: "DECLARACAO", quifin: "DECLARACAO" };
  const ASSIN_PADRAO = {
    distrato: [["Cliente", 1, 5], ["Representante da empresa", 2, 3], ["Testemunha", 3, 2], ["Testemunha", 3, 2]],
    aditamento: [["Cliente", 1, 5], ["Representante da empresa", 2, 3], ["Testemunha", 3, 2], ["Testemunha", 3, 2]],
    // 19/12/2026: o Anuente já assina pela empresa; as 2 testemunhas (escolhidas ao gerar) assinam por último.
    // 20/12/2026: 3 grupos: cedente e cessionário, depois o anuente, por último as testemunhas.
    cessao: [["Cedente", 1, 5], ["Cessionário", 1, 5], ["Anuente", 2, 3], ["Testemunha", 3, 2], ["Testemunha", 3, 2]],
    // 19/12/2026: padrões dos demais modelos (valem quando o modelo for ligado; podem ser editados no painel).
    permuta: [["Cliente", 1, 5], ["Representante da empresa", 2, 3], ["Testemunha", 3, 2], ["Testemunha", 3, 2]],
    escritura: [["Cliente", 1, 5], ["Representante da empresa", 2, 3]],
    carta: [["Cliente", 1, 5]],
    suspensao: [["Cliente", 1, 5]],
    cec: [["Cliente", 1, 5]],
    simiq: [["Cliente", 1, 5], ["Representante da empresa", 2, 3]],
    deciq: [["Cliente", 1, 5], ["Representante da empresa", 2, 3]],
    quifin: [["Cliente", 1, 5], ["Representante da empresa", 2, 3]]
  };
  /* 12/12/2026: "Cliente" já traz o cônjuge e os demais compradores do documento (e os cônjuges deles).
     A linha "Cônjuge" só aparece em configurações antigas que já a tinham. Tag do Sienge escolhida numa lista. */
  const PAPEL_TXT = { "Cliente": "Cliente e cônjuge" };
  const LISTA_TAGS = [...new Set(Object.values(TAGS).concat(["TERMO", "DECLARACAO", "DOC"]))].sort();
  /* 13/12/2026 (Z64): o que o assistente da Área do cliente pode gerar sozinho, por modelo (mapa[tipo].app =
     { modo: "nao" | "entrega" | "assinatura", conferir, testemunhas: [{nome, email}] }). A regra de quando pode é fixa
     no servidor (api/_lib/cliente-docpadrao.js); os demais modelos dependem de dados que só a equipe tem. */
  const APP_REGRA = {
    quitacao: "Só para contrato quitado e fora do jurídico. Preenche a qualificação do cliente, o preâmbulo, a matrícula e o valor pago.",
    terceiros: "Só para contrato ativo. O app pede nome, CPF, RG e telefone da pessoa autorizada.",
    vencimento: "Já tem fluxo próprio no app (Trocar vencimento): o cliente escolhe o dia e o termo vai para assinatura."
  };
  const APP_LIBERA = { quitacao: 1, terceiros: 1 };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  const App = {
    mapa: {},
    carregado: false,

    /* 18/12/2026: grava só o modelo alterado. Antes cada Salvar gravava o mapa inteiro que estava na tela: uma aba
       aberta antes (ou outra pessoa) salvando outro modelo apagava o representante legal que tinha acabado de ser salvo.
       Agora relê a nuvem na hora, troca só mapa[tipo] e guarda as últimas 10 gravações em mapa[tipo].historico.
       mudar(v) recebe o modelo como está na nuvem e altera o que for dele. Devolve o mapa gravado. */
    async gravarTipo(tipo, mudar, oQue) {
      const user = (window.AppState && AppState.currentUser) || {};
      let atual = {};
      if (window.DadosNucleo && typeof DadosNucleo.gravarSetting === "function") {
        let snap;
        try {
          snap = typeof DadosNucleo.lerSetting === "function" ? await DadosNucleo.lerSetting(CHAVE) : null;
        } catch (e) {
          throw new Error("Não consegui ler a configuração atual. Recarregue a página e salve de novo.");
        }
        atual = (snap && snap.exists && snap.exists() && snap.data()) || {};
      } else {
        atual = JSON.parse(JSON.stringify(this.mapa || {}));
      }
      const v = Object.assign({ ativo: false }, atual[tipo] || {});
      mudar(v);
      const reps = ((v.cfg && v.cfg.assinantes) || []).filter((a) => !NA_GERACAO[a.papel] && !DA_FICHA[a.papel])
        .map((a) => ({ papel: a.papel, nome: a.nome || "", email: a.email || "" }));
      v.historico = [{ em: new Date().toISOString(), por: user.name || user.nome || user.email || "", oQue: oQue || "", ativo: !!v.ativo, representantes: reps }]
        .concat(Array.isArray(v.historico) ? v.historico : []).slice(0, 10);
      atual[tipo] = v;
      if (window.DadosNucleo && typeof DadosNucleo.gravarSetting === "function") await DadosNucleo.gravarSetting(CHAVE, atual);
      this.mapa = atual;
      try { localStorage.setItem(LOCAL, JSON.stringify(this.mapa)); } catch (e) {}
      return atual;
    },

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
      this.mapa[tipo] = Object.assign({}, antes || {}, { ativo: !!ligado });
      this.pintar(tipo);
      try {
        await this.gravarTipo(tipo, (v) => { v.ativo = !!ligado; v.por = user.name || user.nome || user.email || ""; v.em = new Date().toISOString(); }, ligado ? "ligou" : "desligou");
        this.pintarTudo();
      } catch (e) {
        if (antes) this.mapa[tipo] = antes; else delete this.mapa[tipo];
        this.pintar(tipo);
        alert((e && e.message && /Recarregue/.test(e.message)) ? e.message : "Não foi possível salvar a assinatura digital deste modelo. Tente de novo.");
      }
    },

    cfg(tipo) {
      const v = (this._draft && this._draft[tipo]) || (this.mapa[tipo] && this.mapa[tipo].cfg) || {};
      const padrao = (ASSIN_PADRAO[tipo] || [["Cliente", 1, 5], ["Representante da empresa", 2, 3]]).map(([papel, etapa, prazoDias]) => ({ papel, etapa, prazoDias, nome: "", email: "" }));
      const arr = this.arrumar(Array.isArray(v.assinantes) && v.assinantes.length ? v.assinantes : padrao);
      const assinantes = arr.lista;
      this._avisos = this._avisos || {};
      this._avisos[tipo] = arr.avisos;
      const prazoMin = this.prazoMinimo(assinantes);
      return {
        assinantes,
        prazoDias: this._draft && this._draft[tipo] ? (Number(v.prazoDias) || 15) : Math.max(Number(v.prazoDias) || 15, prazoMin),
        lembrete: LEMBRETES.indexOf(Number(v.lembrete)) >= 0 ? Number(v.lembrete) : 3,
        tagSienge: String(v.tagSienge || TAGS[tipo] || "DOC"),
        // 14/12/2026 (Z14): troca de vencimento pelo app: prazos do fluxo (lib/vencimento-fluxo-core.js).
        prazoAssinatura: Math.max(1, Math.min(30, parseInt(v.prazoAssinatura, 10) || 2)),
        prazoResolucao: Math.max(1, Math.min(30, parseInt(v.prazoResolucao, 10) || 3))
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

    /* 14/12/2026 (Z84): cada pessoa assina uma vez só no fluxo. Compradores e cônjuges, Cedente, Cessionário e Anuente
       aparecem no máximo uma vez; representante da empresa não repete e-mail; as testemunhas são sempre um par (2),
       no mesmo passo e lado a lado. Devolve a lista arrumada e o que foi ajustado. */
    arrumar(assinantes) {
      const avisos = [];
      const vistos = {}, emails = {};
      let tests = [];
      const fora = [];
      (assinantes || []).forEach((a0) => {
        const a = Object.assign({}, a0);
        if (NA_GERACAO[a.papel]) { tests.push(a); return; }
        if (UNICOS[a.papel]) { if (vistos[a.papel]) { avisos.push("tirei " + (PAPEL_TXT[a.papel] || a.papel) + " repetido"); return; } vistos[a.papel] = 1; }
        const em = String(a.email || "").trim().toLowerCase();
        if (em) { if (emails[em]) { avisos.push("tirei " + em + " repetido"); return; } emails[em] = 1; }
        fora.push(a);
      });
      let lista = fora;
      if (tests.length) {
        const et = Number(tests[0].etapa) || 1, pz = Number(tests[0].prazoDias) || PRAZO_TESTEMUNHA;
        if (tests.length > 2) avisos.push("tirei " + (tests.length - 2) + (tests.length - 2 > 1 ? " testemunhas a mais" : " testemunha a mais"));
        else if (tests.length === 1) avisos.push("completei a 2ª testemunha");
        if (tests.slice(0, 2).some((t) => (Number(t.etapa) || 1) !== et)) avisos.push("juntei as testemunhas no mesmo passo");
        const par = [0, 1].map(() => ({ papel: "Testemunha", etapa: et, prazoDias: pz, nome: "", email: "" }));
        lista = lista.concat(par);
      }
      return { lista: this.normalizar(lista), avisos };
    },
    qtdTestemunhas(assinantes) { return (assinantes || []).filter((a) => NA_GERACAO[a.papel]).length; },

    // Ordena por passo (etapa) mantendo a ordem de cada um e renumera os passos 1, 2, 3...
    normalizar(assinantes) {
      const lista = (assinantes || []).map((a, k) => [a, k]).sort((x, y) => (Number(x[0].etapa) || 1) - (Number(y[0].etapa) || 1) || x[1] - y[1]).map((x) => Object.assign({}, x[0]));
      const ets = [...new Set(lista.map((a) => Number(a.etapa) || 1))];
      lista.forEach((a) => { a.etapa = ets.indexOf(Number(a.etapa) || 1) + 1; });
      return lista;
    },

    // "Cliente e Cônjuge → Representante da empresa → 2 testemunhas"
    resumoQuem(assinantes) {
      const n = Math.max(0, ...assinantes.map((a) => a.etapa));
      const partes = [];
      for (let e = 1; e <= n; e++) {
        const cont = {};
        assinantes.filter((a) => a.etapa === e).forEach((a) => { cont[a.papel] = (cont[a.papel] || 0) + 1; });
        partes.push(Object.keys(cont).map((k) => (k === "Cliente" ? "Compradores e cônjuges" : cont[k] > 1 ? cont[k] + " " + k.replace(/^(\S+)/, "$1s").toLowerCase() : k)).join(" e "));
      }
      return partes.map(esc).join(' <i class="dpa-res-seta">→</i> ');
    },

    cfgHtml(tipo) {
      const c = this.cfg(tipo);
      const lista = this.normalizar(c.assinantes);
      const n = Math.max(0, ...lista.map((a) => a.etapa));
      const min = this.prazoMinimo(lista);
      const prazoTotal = Math.max(Number(c.prazoDias) || 0, min);
      const OPC = [1, 2, 3, 5, 7, 10, 15, 20, 30];
      const usados = {}; lista.forEach((x) => { if (UNICOS[x.papel]) usados[x.papel] = 1; });
      const temTest = this.qtdTestemunhas(lista) > 0;
      const pessoa = (a, i) => {
        if (NA_GERACAO[a.papel]) {
          const pz = Number(a.prazoDias) || PRAZO_TESTEMUNHA;
          const opc = [...new Set(OPC.concat(pz))].sort((x, y) => x - y);
          return `<div class="dpa-pes dpa-pes-test" data-i="${i}" data-test="1" data-etapa="${a.etapa}">
            <div class="dpa-pes-test-t">👥 <b>2 testemunhas</b></div>
            <div class="dpa-pes-quem"><span class="dpa-pes-auto">Escolhidas ao gerar o documento (usuários que assinam como testemunha)</span></div>
            <label class="dpa-pes-prazo">Prazo <select class="dpa-cfg-prazo">${opc.map((d) => `<option value="${d}"${d === pz ? " selected" : ""}>${txtUteis(d)}</option>`).join("")}</select></label>
            <span class="dpa-pes-acoes"><button type="button" data-m="-1" title="As duas assinam um passo antes">↑</button><button type="button" data-m="1" title="As duas assinam um passo depois">↓</button><button type="button" data-x="1" title="Tirar as testemunhas"><span class="ico-lixeira" aria-hidden="true"></span></button></span>
          </div>`;
        }
        const ficha = !!DA_FICHA[a.papel], ger = !!NA_GERACAO[a.papel];
        const pz = Number(a.prazoDias) || (ger ? PRAZO_TESTEMUNHA : 5);
        const opc = [...new Set(OPC.concat(pz))].sort((x, y) => x - y);
        const quem = a.papel === "Cliente" ? `<span class="dpa-pes-auto">Automático: o cliente, o cônjuge e os demais compradores do documento, com os cônjuges deles</span>`
          : a.papel === "Anuente" ? `<span class="dpa-pes-auto">${a.nome && a.email ? "Assina sempre o representante legal abaixo (no lugar do preâmbulo)" : esc(ORIGEM[a.papel]) + ". Ou informe o representante legal:"}</span><span class="dpa-pes-rep"><input class="dpa-cfg-nome" placeholder="Representante legal (opcional)" value="${esc(a.nome)}"><input class="dpa-cfg-email" type="email" placeholder="E-mail do representante" value="${esc(a.email)}"></span>`
          : ficha ? `<span class="dpa-pes-auto">${esc(ORIGEM[a.papel] || "Do cadastro do cliente")}</span>`
          : ger ? `<span class="dpa-pes-auto">Escolhida ao gerar o documento</span>`
          : `<input class="dpa-cfg-nome" placeholder="Nome de quem assina" value="${esc(a.nome)}"><input class="dpa-cfg-email" type="email" placeholder="E-mail" value="${esc(a.email)}">`;
        return `<div class="dpa-pes" data-i="${i}" data-etapa="${a.etapa}">
            <select class="dpa-cfg-papel" aria-label="Quem assina">${PAPEIS.filter((p) => p === a.papel || (p !== "Cônjuge" && !usados[p] && !(NA_GERACAO[p] && temTest))).map((p) => `<option value="${p}"${p === a.papel ? " selected" : ""}>${NA_GERACAO[p] ? "Testemunhas (2)" : PAPEL_TXT[p] || p}</option>`).join("")}</select>
            <div class="dpa-pes-quem">${quem}</div>
            <label class="dpa-pes-prazo">Prazo <select class="dpa-cfg-prazo">${opc.map((d) => `<option value="${d}"${d === pz ? " selected" : ""}>${txtUteis(d)}</option>`).join("")}</select></label>
            <span class="dpa-pes-acoes"><button type="button" data-m="-1" title="Assinar um passo antes">↑</button><button type="button" data-m="1" title="Assinar um passo depois">↓</button><button type="button" data-x="1" title="Tirar da assinatura"><span class="ico-lixeira" aria-hidden="true"></span></button></span>
          </div>`;
      };
      let passos = "";
      for (let e = 1; e <= n; e++) {
        const doPasso = lista.map((a, i) => [a, i]).filter((x) => x[0].etapa === e);
        const maior = Math.max(...doPasso.map((x) => Number(x[0].prazoDias) || 0));
        const tit = e === 1 ? "Assinam primeiro" : e === n ? "Assinam por último" : "Depois assinam";
        passos += `<div class="dpa-passo">
            <div class="dpa-passo-n">${e}</div>
            <div class="dpa-passo-corpo">
              <div class="dpa-passo-tit"><b>${tit}</b><small>${doPasso.length > 1 ? "ao mesmo tempo · " : ""}até ${txtUteis(maior)}</small></div>
              ${doPasso.filter((x, k) => !(NA_GERACAO[x[0].papel] && doPasso.slice(0, k).some((y) => NA_GERACAO[y[0].papel]))).map((x) => pessoa(x[0], x[1])).join("")}
              <button type="button" class="dpa-passo-add" data-add="${e}">+ Pessoa neste passo</button>
            </div>
          </div>${e < n ? `<div class="dpa-seta">↓ quando todos acima assinarem</div>` : ""}`;
      }
      const lemb = c.lembrete ? "a cada " + c.lembrete + " dia" + (c.lembrete > 1 ? "s" : "") : "sem lembrete";
      const aberto = this._mais && this._mais[tipo];
      const av = (this._avisos && this._avisos[tipo]) || [];
      return `${av.length ? `<div class="dpa-cfg-ajuste">⚠️ Ajustei o fluxo: ${esc(av.join("; "))}. Cada pessoa assina uma vez só. Confira e salve.</div>` : ""}<div class="dpa-cfg-resumo"><div><b>Quem assina</b><span>${this.resumoQuem(lista) || "Ninguém ainda"}</span></div><em>Prazo total: ${prazoTotal} dias</em></div>
        <p class="dpa-cfg-dica">Cada passo só recebe o pedido quando todos do passo anterior assinarem. O prazo de cada pessoa começa quando chega a vez dela; se passar, quem gerou o documento é avisado.</p>
        <div class="dpa-passos">${passos}</div>
        <div class="dpa-cfg-adds"><button type="button" class="dpa-cfg-add">+ Novo grupo de assinatura</button>${temTest ? "" : `<button type="button" class="dpa-cfg-add-test">+ Testemunhas (2)</button>`}</div>
        <details class="dpa-cfg-mais"${aberto ? " open" : ""}><summary>Mais opções <small>lembrete ${esc(lemb)} · prazo total ${prazoTotal} dias · tag ${esc(c.tagSienge)}</small></summary>
          <div class="dpa-cfg-geral">
            <label>Lembrete automático <select class="dpa-cfg-lembrete">${LEMBRETES.map((d) => `<option value="${d}"${d === c.lembrete ? " selected" : ""}>${d ? "A cada " + d + " dia" + (d > 1 ? "s" : "") : "Sem lembrete"}</option>`).join("")}</select><small>A Clicksign lembra quem ainda não assinou.</small></label>
            <label>Prazo total <span><input type="number" class="dpa-cfg-prazo-geral" min="${min}" max="90" value="${prazoTotal}"> dias corridos</span><small>Calculado pelos passos (mínimo ${min}). Depois disso a Clicksign encerra o pedido.</small></label>
            ${tipo === "vencimento" ? `<label>Fluxo pelo app (Área do cliente) <span>assinar em <input type="number" class="dpa-cfg-pz-ass" min="1" max="30" value="${c.prazoAssinatura}"> dias úteis · equipe resolve em <input type="number" class="dpa-cfg-pz-res" min="1" max="30" value="${c.prazoResolucao}"> dias úteis</span><small>Prazo do cliente para assinar o termo e da equipe para validar, lançar no Sienge e finalizar (Relacionamento › Pedidos do app).</small></label>` : ""}
            <label>Tag no Sienge <select class="dpa-cfg-tag">${[...new Set(LISTA_TAGS.concat(c.tagSienge ? [c.tagSienge] : []))].map((t) => `<option value="${esc(t)}"${t === c.tagSienge ? " selected" : ""}>${esc(t)}</option>`).join("")}</select><small>Nome do anexo ao salvar o documento assinado no Sienge.</small></label>
          </div>
        </details>
        <div class="dpa-cfg-rodape"><span class="dpa-cfg-msg"></span><button type="button" class="btn btn-primary btn-sm dpa-cfg-salvar">Salvar</button></div>`;
    },

    lerCfgDaTela(box) {
      const assinantes = [].concat(...[...box.querySelectorAll(".dpa-pes")].map((el) => {
        if (el.dataset.test) {
          const t = { etapa: Math.max(1, Math.min(9, parseInt(el.dataset.etapa, 10) || 1)), papel: "Testemunha", nome: "", email: "", prazoDias: Math.max(1, Math.min(60, parseInt(el.querySelector(".dpa-cfg-prazo").value, 10) || PRAZO_TESTEMUNHA)) };
          return [t, Object.assign({}, t)];
        }
        const papel = el.querySelector(".dpa-cfg-papel").value;
        return {
          etapa: Math.max(1, Math.min(9, parseInt(el.dataset.etapa, 10) || 1)),
          papel,
          nome: ((el.querySelector(".dpa-cfg-nome") || {}).value || "").trim(),
          email: ((el.querySelector(".dpa-cfg-email") || {}).value || "").trim().toLowerCase(),
          prazoDias: Math.max(1, Math.min(60, parseInt(el.querySelector(".dpa-cfg-prazo").value, 10) || (NA_GERACAO[papel] ? PRAZO_TESTEMUNHA : 5)))
        };
      }));
      return {
        assinantes,
        prazoDias: parseInt(box.querySelector(".dpa-cfg-prazo-geral").value, 10) || 15,
        lembrete: Number(box.querySelector(".dpa-cfg-lembrete").value) || 0,
        tagSienge: box.querySelector(".dpa-cfg-tag").value.trim().toUpperCase(),
        prazoAssinatura: parseInt((box.querySelector(".dpa-cfg-pz-ass") || {}).value, 10) || 2,
        prazoResolucao: parseInt((box.querySelector(".dpa-cfg-pz-res") || {}).value, 10) || 3
      };
    },

    validarCfg(c) {
      if (!c.assinantes.length) return "Inclua pelo menos uma pessoa para assinar.";
      const vist = {}, ems = {};
      for (const a of c.assinantes) {
        if (UNICOS[a.papel]) { if (vist[a.papel]) return (PAPEL_TXT[a.papel] || a.papel) + " já assina neste fluxo: cada pessoa assina uma vez só."; vist[a.papel] = 1; }
        const em = String(a.email || "").toLowerCase();
        if (em && !NA_GERACAO[a.papel]) { if (ems[em]) return em + " aparece duas vezes: cada pessoa assina uma vez só."; ems[em] = 1; }
      }
      const ts = c.assinantes.filter((a) => NA_GERACAO[a.papel]);
      if (ts.length && (ts.length !== 2 || ts[0].etapa !== ts[1].etapa)) return "As testemunhas são sempre 2, no mesmo passo.";
      for (const a of c.assinantes) {
        // 21/12/2026: Anuente com representante legal informado no modelo: nome e e-mail têm de vir juntos.
        if (a.papel === "Anuente" && (a.nome || a.email) && (!a.nome || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a.email))) return "Informe o nome e o e-mail do representante legal do Anuente (ou deixe os dois em branco para usar o preâmbulo).";
        if (semNome(a.papel)) continue;
        if (!a.nome || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a.email)) return "Informe o nome e o e-mail de " + a.papel + ".";
      }
      if (c.prazoDias > 90) return "O prazo total pode ser de até 90 dias.";
      return "";
    },

    ligarCfg(tipo, box) {
      this._draft = this._draft || {};
      this._mais = this._mais || {};
      const mexer = (fn) => {
        const c = this.lerCfgDaTela(box);
        fn(c);
        c.assinantes = this.arrumar(c.assinantes).lista;
        c.prazoDias = Math.max(c.prazoDias, this.prazoMinimo(c.assinantes));
        this._draft[tipo] = c;
        box.innerHTML = this.cfgHtml(tipo);
        this.ligarCfg(tipo, box);
        box.querySelector(".dpa-cfg-msg").textContent = "Alterações ainda não salvas.";
      };
      const ultimo = (c) => Math.max(0, ...c.assinantes.map((a) => a.etapa));
      box.querySelectorAll(".dpa-pes").forEach((el) => {
        const i = Number(el.dataset.i), par = !!el.dataset.test;
        el.querySelectorAll("button[data-m]").forEach((b) => { b.onclick = () => mexer((c) => {
          const grupo = par ? c.assinantes.slice(i, i + 2) : [c.assinantes[i]];
          const a = grupo[0];
          const m = Number(b.dataset.m);
          let et;
          if (m < 0 && a.etapa === 1) { c.assinantes.forEach((x) => { x.etapa += 1; }); et = 1; }
          else et = a.etapa + m;
          grupo.forEach((x) => { x.etapa = et; });
          // Sozinho no último passo e descendo: continua sendo o último.
          const outros = c.assinantes.filter((x) => grupo.indexOf(x) < 0);
          const ult = Math.max(0, ...outros.map((x) => x.etapa));
          if (et > ult + 1) grupo.forEach((x) => { x.etapa = ult + 1; });
        }); });
        el.querySelector("button[data-x]").onclick = () => mexer((c) => c.assinantes.splice(i, par ? 2 : 1));
        const sp = el.querySelector(".dpa-cfg-papel");
        if (sp) sp.onchange = () => mexer((c) => {
          const a = c.assinantes[i];
          if (NA_GERACAO[a.papel]) { a.prazoDias = PRAZO_TESTEMUNHA; a.nome = ""; a.email = ""; c.assinantes.splice(i + 1, 0, Object.assign({}, a)); }
        });
        el.querySelector(".dpa-cfg-prazo").onchange = () => mexer(() => {});
      });
      // 19/12/2026: pessoa nova (no passo ou num grupo novo) entra com o 1º papel ainda não usado; dá para trocar na caixa.
      const papelLivre = (c) => {
        const usados = {}; c.assinantes.forEach((a) => { usados[a.papel] = 1; });
        const ordem = tipo === "cessao" ? ["Cedente", "Cessionário", "Anuente"] : ["Cliente", "Anuente"];
        return ordem.find((p) => !usados[p]) || "Representante da empresa";
      };
      const novaPessoa = (papel, etapa) => ({ papel, etapa, prazoDias: DA_FICHA[papel] ? 5 : 3, nome: "", email: "" });
      box.querySelectorAll(".dpa-passo-add").forEach((b) => { b.onclick = () => mexer((c) => {
        c.assinantes.push(novaPessoa(papelLivre(c), Number(b.dataset.add)));
      }); });
      box.querySelectorAll("input, select").forEach((el) => { el.addEventListener("input", () => { this._draft[tipo] = this.lerCfgDaTela(box); }); });
      box.querySelector(".dpa-cfg-add").onclick = () => mexer((c) => {
        c.assinantes.push(novaPessoa(papelLivre(c), ultimo(c) + 1));
      });
      const addTest = box.querySelector(".dpa-cfg-add-test");
      if (addTest) addTest.onclick = () => mexer((c) => {
        const e = ultimo(c) + 1;
        c.assinantes.push({ papel: "Testemunha", etapa: e, prazoDias: PRAZO_TESTEMUNHA, nome: "", email: "" }, { papel: "Testemunha", etapa: e, prazoDias: PRAZO_TESTEMUNHA, nome: "", email: "" });
      });
      const det = box.querySelector(".dpa-cfg-mais");
      det.addEventListener("toggle", () => { this._mais[tipo] = det.open; });
      box.querySelector(".dpa-cfg-salvar").onclick = () => this.salvarCfg(tipo, box);
    },

    async salvarCfg(tipo, box) {
      const c = this.lerCfgDaTela(box);
      c.assinantes.forEach((a) => { if (NA_GERACAO[a.papel]) { a.nome = ""; a.email = ""; } });
      const erroAntes = this.validarCfg(c);
      if (erroAntes) { const m0 = box.querySelector(".dpa-cfg-msg"); m0.textContent = erroAntes; m0.className = "dpa-cfg-msg is-erro"; return; }
      c.assinantes = this.normalizar(c.assinantes);
      c.prazoDias = Math.max(c.prazoDias, this.prazoMinimo(c.assinantes));
      const msg = box.querySelector(".dpa-cfg-msg");
      const erro = this.validarCfg(c);
      if (erro) { msg.textContent = erro; msg.className = "dpa-cfg-msg is-erro"; return; }
      const user = (window.AppState && AppState.currentUser) || {};
      const nova = Object.assign(c, { por: user.name || user.nome || user.email || "", em: new Date().toISOString() });
      try {
        await this.gravarTipo(tipo, (v) => { v.cfg = nova; }, "configuração");
        if (this._draft) delete this._draft[tipo];
        box.innerHTML = this.cfgHtml(tipo); this.ligarCfg(tipo, box);
        const m2 = box.querySelector(".dpa-cfg-msg"); m2.textContent = "✓ Configuração salva."; m2.className = "dpa-cfg-msg is-ok";
      } catch (e) {
        msg.textContent = (e && e.message && /Recarregue/.test(e.message)) ? e.message : "Não foi possível salvar. Tente de novo."; msg.className = "dpa-cfg-msg is-erro";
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
      // o.pessoas (window.legalDocAssinantes): titular, cônjuge, secundários e cônjuges, na ordem do documento.
      // Entram todos de uma vez no lugar da 1ª linha "da ficha", cada um com a etapa e o prazo da linha do seu papel.
      // 21/12/2026: representante legal fixo do Anuente (preenchido no modelo) entra no lugar dos nomes do preâmbulo.
      const anuFixo = c.assinantes.find((a) => a.papel === "Anuente" && a.nome && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(a.email || "")));
      let pessoas = Array.isArray(o.pessoas) ? o.pessoas.filter((p) => p && p.nome) : null;
      if (pessoas && anuFixo) pessoas = pessoas.filter((p) => p.papel !== "Anuente").concat([{ papel: "Anuente", nome: anuFixo.nome, email: anuFixo.email }]);
      let pessoasPostas = false;
      for (const a of c.assinantes) {
        if (pessoas && DA_FICHA[a.papel]) {
          if (pessoasPostas) continue;
          pessoasPostas = true;
          pessoas.forEach((p) => {
            const linha = c.assinantes.find((x) => x.papel === p.papel) || a;
            lista.push({ papel: p.papel, etapa: Number(linha.etapa) || 1, prazoDias: Number(linha.prazoDias) || 5,
              nome: p.nome, email: String(p.email || "").trim().toLowerCase(), cpf: p.cpf || "", de: p.de || "" });
          });
          continue;
        }
        const base = { papel: a.papel, etapa: Number(a.etapa) || 1, prazoDias: Number(a.prazoDias) || (NA_GERACAO[a.papel] ? PRAZO_TESTEMUNHA : 5) };
        if (NA_GERACAO[a.papel]) {
          const t = testemunhas[k++];
          if (!t || !t.nome || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t.email)) throw new Error("Escolha a " + k + "ª testemunha (com e-mail no cadastro de usuários).");
          if (usadas[t.email] && !o.permitirRepetido) throw new Error("As testemunhas não podem ser a mesma pessoa.");
          usadas[t.email] = 1;
          lista.push(Object.assign(base, t));
        } else if (DA_FICHA[a.papel]) {
          let v = a.papel === "Anuente" && anuFixo ? { nome: anuFixo.nome, email: anuFixo.email } : (o.ficha || {})[a.papel];
          if (a.papel === "Cliente" && !c.assinantes.some((x) => x.papel === "Cônjuge")) v = [].concat(v || [], (o.ficha || {})["Cônjuge"] || []);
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

    appDe(tipo) {
      const a = (this.mapa[tipo] && this.mapa[tipo].app) || {};
      return { modo: ["entrega", "assinatura"].includes(a.modo) ? a.modo : "nao", conferir: !!a.conferir, testemunhas: Array.isArray(a.testemunhas) ? a.testemunhas : [] };
    },

    testemunhasDisponiveis() {
      let users = [];
      try { users = JSON.parse(localStorage.getItem("crm_users") || "[]"); } catch (e) {}
      if ((!users || !users.length) && window.ConfigUsersApp && Array.isArray(ConfigUsersApp.users)) users = ConfigUsersApp.users;
      return (users || []).filter((u) => u && u.assina_testemunha && String(u.status || "").toUpperCase() !== "INATIVO" && /@/.test(String(u.email || "")))
        .map((u) => ({ nome: u.name || u.nome || u.email, email: String(u.email).trim().toLowerCase() }));
    },

    appHtml(tipo, rasc) {
      const a = rasc || this.appDe(tipo);
      const libera = !!APP_LIBERA[tipo];
      const regra = APP_REGRA[tipo];
      const cab = `<div class="dpa-app-cab"><span class="dpa-app-ic">🤖</span><div><strong>Pelo assistente do app</strong>
        <span>O assistente da Área do cliente gera este documento sozinho quando o cliente pede.</span></div></div>`;
      if (!libera) {
        return cab + `<p class="dpa-app-trava">${regra ? esc(regra) : "🔒 Precisa de dados que só a equipe tem: este documento continua só pela equipe."}</p>`;
      }
      const assOk = this.ativo(tipo);
      const op = (v, t, sub, off) => `<label class="dpa-app-op${a.modo === v ? " on" : ""}${off ? " off" : ""}"><input type="radio" name="dpa-app-${tipo}" value="${v}"${a.modo === v ? " checked" : ""}${off ? " disabled" : ""}><b>${t}</b><small>${sub}</small></label>`;
      const ts = this.testemunhasDisponiveis();
      const sel = (k) => {
        const atual = (a.testemunhas[k] && a.testemunhas[k].email) || "";
        return `<select class="dpa-app-test" data-k="${k}"><option value="">Escolha…</option>${ts.map((t) => `<option value="${esc(t.email)}"${t.email === atual ? " selected" : ""}>${esc(t.nome)}</option>`).join("")}${atual && !ts.some((t) => t.email === atual) ? `<option value="${esc(atual)}" selected>${esc(a.testemunhas[k].nome || atual)}</option>` : ""}</select>`;
      };
      const temTest = this.cfg(tipo).assinantes.some((x) => x.papel === "Testemunha");
      return cab + `<p class="dpa-app-regra"><b>Quando pode:</b> ${esc(regra)}</p>
        <p class="dpa-app-regra">Este é o padrão. Num fluxo da Base de conhecimento › Assuntos e processos, a etapa <b>Documento gerado</b> pode definir outra forma (Clicksign, anexo na unidade, validação humana), e ela vale para aquele assunto.</p>
        <div class="dpa-app-ops">
          ${op("nao", "Não", "Só a equipe gera")}
          ${op("entrega", "Entrega direto", "O cliente baixa o PDF no app")}
          ${op("assinatura", "Gera e manda para assinar", assOk ? "Vai pela Clicksign com quem assina pela empresa" : "Ligue a assinatura digital acima para usar", !assOk)}
        </div>
        ${a.modo === "assinatura" && !assOk ? `<p class="dpa-app-regra"><b>Atenção:</b> com a assinatura digital desligada, o assistente entrega o PDF direto ao cliente.</p>` : ""}
        <label class="dpa-app-conf"><input type="checkbox" class="dpa-app-conferir"${a.conferir ? " checked" : ""}> A equipe confere antes de liberar <small>(o documento entra em Relacionamento › Pedidos do app e só chega ao cliente depois do OK)</small></label>
        ${a.modo === "assinatura" && temTest ? `<div class="dpa-app-tests"><span>Testemunhas fixas do fluxo do app</span>${sel(0)}${sel(1)}</div>` : ""}
        <div class="dpa-cfg-rodape"><span class="dpa-app-msg"></span><button type="button" class="btn btn-primary btn-sm dpa-app-salvar">Salvar</button></div>`;
    },

    ligarApp(tipo, box) {
      box.querySelectorAll(`input[name="dpa-app-${tipo}"]`).forEach((r) => (r.onchange = () => {
        const salvo = this.appDe(tipo);
        const rasc = { modo: r.value, conferir: !!(box.querySelector(".dpa-app-conferir") || {}).checked, testemunhas: salvo.testemunhas };
        box.innerHTML = this.appHtml(tipo, rasc); this.ligarApp(tipo, box);
        const m = box.querySelector(".dpa-app-msg"); if (m) { m.textContent = "Não salvo"; m.className = "dpa-app-msg"; }
      }));
      // 14/12/2026: a mesma pessoa não pode ser as duas testemunhas: quem está num seletor some do outro.
      const sels = [...box.querySelectorAll(".dpa-app-test")];
      const travar = () => sels.forEach((x) => { const outro = sels.filter((y) => y !== x).map((y) => y.value); [...x.options].forEach((o) => { o.hidden = !!o.value && outro.indexOf(o.value) >= 0; o.disabled = o.hidden; }); });
      sels.forEach((x) => x.addEventListener("change", travar)); travar();
      const b = box.querySelector(".dpa-app-salvar");
      if (b) b.onclick = () => this.salvarApp(tipo, box);
    },

    async salvarApp(tipo, box) {
      const msg = box.querySelector(".dpa-app-msg");
      const modo = (box.querySelector(`input[name="dpa-app-${tipo}"]:checked`) || {}).value || "nao";
      const ts = this.testemunhasDisponiveis();
      const testemunhas = [...box.querySelectorAll(".dpa-app-test")].map((s) => s.value).filter(Boolean)
        .map((e) => ts.find((t) => t.email === e) || ((this.appDe(tipo).testemunhas || []).find((t) => t.email === e)) || { nome: e, email: e });
      if (testemunhas.length === 2 && testemunhas[0].email === testemunhas[1].email) { msg.textContent = "As testemunhas não podem ser a mesma pessoa."; msg.className = "dpa-app-msg is-erro"; return; }
      if (modo === "assinatura" && box.querySelector(".dpa-app-test") && testemunhas.length < 2) { msg.textContent = "Escolha as 2 testemunhas."; msg.className = "dpa-app-msg is-erro"; return; }
      const user = (window.AppState && AppState.currentUser) || {};
      const novoApp = { modo, conferir: !!(box.querySelector(".dpa-app-conferir") || {}).checked, testemunhas: modo === "assinatura" ? testemunhas : [], por: user.name || user.nome || user.email || "", em: new Date().toISOString() };
      try {
        await this.gravarTipo(tipo, (v) => { v.app = novoApp; }, "app");
        if (document.activeElement && box.contains(document.activeElement)) document.activeElement.blur();
        this.pintar(tipo);
        const novo = document.querySelector("#editor-" + tipo + " .dpa-app") || box;
        if (!novo.innerHTML) { novo.innerHTML = this.appHtml(tipo); this.ligarApp(tipo, novo); }
        const m2 = novo.querySelector(".dpa-app-msg");
        if (m2) { m2.textContent = "✓ Salvo."; m2.className = "dpa-app-msg is-ok"; }
      } catch (e) {
        msg.textContent = (e && e.message && /Recarregue/.test(e.message)) ? e.message : "Não foi possível salvar. Tente de novo."; msg.className = "dpa-app-msg is-erro";
      }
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
          <div class="dpa-sim-topo"><strong>Simular envio para assinatura</strong><button type="button" class="btn btn-fechar dpa-sim-x">Fechar</button></div>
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
        // 14/12/2026: o documento fica em cima (título, subtítulo e texto) e as configurações vêm depois, em blocos
        // separados: 1) assinatura digital (Clicksign) e 2) assistente do app.
        let wrap = form.querySelector(":scope > .dpa-cfgs");
        if (!wrap) {
          wrap = document.createElement("div");
          wrap.className = "dpa-cfgs";
          wrap.id = "dpa-cfgs-" + tipo;
          wrap.innerHTML = `<div class="dpa-sec dpa-sec-cfg"><span>⚙️ Configurações do documento</span><small>Assinatura digital e assistente do app</small></div>
            <section class="dpa-bloco dpa-bloco-cs"><div class="dpa-bloco-t"><span class="dpa-bloco-n">1</span><b>Assinatura digital (Clicksign)</b></div><div class="dpa-bloco-c"></div></section>
            <section class="dpa-bloco dpa-bloco-app"><div class="dpa-bloco-t"><span class="dpa-bloco-n">2</span><b>Assistente do app</b></div><div class="dpa-bloco-c"></div></section>`;
          const fim = form.lastElementChild;
          if (fim && fim.tagName === "DIV" && !fim.classList.contains("form-group") && fim.querySelector("button")) form.insertBefore(wrap, fim); else form.appendChild(wrap);
          // cabeçalho do documento logo abaixo do título, com atalho para as configurações
          const h3 = form.querySelector(":scope > h3");
          const sec = document.createElement("div");
          sec.className = "dpa-sec dpa-sec-doc";
          sec.innerHTML = `<span>📄 Documento</span><small>Título, subtítulo e texto padrão</small><button type="button" class="dpa-ir-cfg">Configurações ↓</button>`;
          if (h3) h3.after(sec); else form.prepend(sec);
          sec.querySelector(".dpa-ir-cfg").onclick = () => wrap.scrollIntoView({ behavior: "smooth", block: "start" });
          form.querySelectorAll(":scope > .dpa-card, :scope > .dpa-cfg, :scope > .dpa-app").forEach((x) => x.remove());
        }
        const csBox = wrap.querySelector(".dpa-bloco-cs .dpa-bloco-c"), apBox = wrap.querySelector(".dpa-bloco-app .dpa-bloco-c");
        let card = csBox.querySelector(":scope > .dpa-card");
        if (!card) { card = document.createElement("div"); card.className = "dpa-card"; csBox.prepend(card); }
        card.classList.toggle("is-on", this.ativo(tipo));
        card.innerHTML = this.cartaoHtml(tipo);
        let cfg = csBox.querySelector(":scope > .dpa-cfg");
        if (this.ativo(tipo)) {
          if (!cfg) { cfg = document.createElement("div"); cfg.className = "dpa-cfg"; card.after(cfg); }
          if (!cfg.contains(document.activeElement)) { cfg.innerHTML = this.cfgHtml(tipo); this.ligarCfg(tipo, cfg); }
        } else if (cfg) cfg.remove();
        let ap = apBox.querySelector(":scope > .dpa-app");
        if (!ap) { ap = document.createElement("div"); ap.className = "dpa-app"; apBox.appendChild(ap); }
        ap.classList.toggle("is-on", !!(APP_LIBERA[tipo] && this.appDe(tipo).modo !== "nao"));
        if (!ap.contains(document.activeElement)) { ap.innerHTML = this.appHtml(tipo); this.ligarApp(tipo, ap); }
        wrap.querySelector(".dpa-bloco-cs").classList.toggle("is-on", this.ativo(tipo));
        wrap.querySelector(".dpa-bloco-app").classList.toggle("is-on", ap.classList.contains("is-on"));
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
        let robo = menu.querySelector(".dpa-selo-app");
        const noApp = APP_LIBERA[tipo] && this.appDe(tipo).modo !== "nao";
        if (noApp && !robo) { robo = document.createElement("span"); robo.className = "dpa-selo-app"; robo.title = "O assistente do app gera este documento"; robo.textContent = "🤖"; menu.appendChild(robo); }
        else if (!noApp && robo) robo.remove();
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
