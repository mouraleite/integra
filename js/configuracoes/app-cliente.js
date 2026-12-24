/* Configurações gerais do app (11/12/2026): parâmetros da Área do cliente que antes ficavam fixos no código.
   Só administrador (menu e servidor). Lê e grava pela rota /api/cliente (config-ler / config-salvar / config-ouvir-voz);
   o servidor confere as faixas de cada número (api/_lib/cliente-config.js). */
(function () {
  "use strict";
  // 12/12/2026 (2): abas no padrão do Integra (.ml-tabs, sem ícone), numeradas na ordem em que se configura o app.
  // 12/12/2026 (3): a Base de conhecimento volta a ser uma aba só ("bc"), com as sub-abas Roteiro, Assuntos e processos e Avaliações.
  const SUBS_BC = [["roteiro", "Diretrizes", "As regras que o assistente segue em cada assunto, com as orientações que a equipe acrescenta."],
    ["assuntos", "Assuntos e processos", "Os assuntos do chat e o passo a passo (processo) que o assistente segue em cada um."],
    ["avaliacoes", "Avaliações", "As notas que os clientes dão às respostas do assistente, para corrigir o que faltou."],
    ["aprendido", "Aprendido pelos assistentes", "O caminho que o Sonnet e o Opus acharam nas perguntas difíceis. O Haiku segue essas receitas nas perguntas parecidas e resolve sozinho, mais barato. Corrija ou desative o que não servir."]];
  const PASSOS = [
    ["app-cli-seguranca", "Segurança e acesso", "Como o cliente entra no app e por quanto tempo fica conectado."],
    ["app-cli-boletos", "Boletos e antecipação", "O que o cliente gera sozinho no app: boleto das vencidas, das próximas parcelas, antecipação e quitação."],
    ["app-cli-limites", "Limites por dia", "Quanto cada cliente pode pedir por dia. Passando do limite, ele é encaminhado para um atendente."],
    ["app-cli-assistente", "Assistente e voz", "Quem conversa com o cliente no chat: nome, apresentação, foto, boas-vindas e a voz com que ele fala."],
    ["app-cli-interno", "Assistente interno", "Quem atende a equipe no Pergunte ao Integra, no app de gestão: nome, saudação e voz."],
    ["bc", "Base de conhecimento", "O que o assistente sabe e segue: as diretrizes, os assuntos com o processo de cada um e as notas dos clientes."],
    ["app-cli-tempos", "Tempos e notificações", "Quando a conversa parada é encerrada e o aviso que o cliente recebe no celular."],
    ["app-cli-cadastro", "Dados cadastrais", "Troca de endereço, telefone e e-mail pelo assistente: prazos, comprovante, assinatura do termo e a caixa que avisa o cliente."],
    ["app-cli-simulador", "Simular", "Veja o app como um cliente, um funcionário ou um parceiro, no celular ao lado, para testar e demonstrar antes de liberar."],
    ["app-cli-uso", "Uso e custos", "Quanto já gastamos com o Claude nos dois assistentes (interno e clientes), quem mais usa e os assuntos mais pedidos."]
  ];
  // 14/12/2026 (Z74): abas em 3 grupos rotulados, com ícone; a numeração continua a de PASSOS.
  const GRUPOS = [["App do cliente", ["app-cli-seguranca", "app-cli-boletos", "app-cli-limites", "app-cli-tempos", "app-cli-cadastro"]],
    ["Assistentes", ["app-cli-assistente", "app-cli-interno", "bc"]], ["Teste e custos", ["app-cli-simulador", "app-cli-uso"]]];
  const ICONE = { "app-cli-seguranca": "🔐", "app-cli-boletos": "🧾", "app-cli-limites": "🔢", "app-cli-assistente": "🤖", "app-cli-interno": "💬", bc: "📘", "app-cli-tempos": "⏱️", "app-cli-cadastro": "🪪", "app-cli-simulador": "📱", "app-cli-uso": "📊" };
  const grupoDe = (id) => (GRUPOS.find((g) => g[1].indexOf(id) >= 0) || [""])[0];
  const INFO = {}; PASSOS.forEach((p, i) => { INFO[p[0]] = { n: i + 1, nome: p[1], desc: p[2] }; });
  const ABAS = {}; PASSOS.forEach((p) => { if (p[0] !== "bc") ABAS[p[0]] = p[1]; });
  const ORDEM_ABAS = Object.keys(ABAS);
  const NOME_ABA = (id) => (INFO[id] ? INFO[id].nome : id);
  const TITULO = "Configurações gerais do app";
  const BC = () => window.BaseConhecimentoApp;
  const EXTRAS_ABA = { "app-cli-assistente": ["assistente.avatar", "voz.padrao", "voz.velocidade"], "app-cli-interno": ["interno.voz", "interno.velocidade"], "app-cli-tempos": ["calendario"] };
  // 15/12/2026: "calendario" é um grupo inteiro (sem ponto): compara o objeto todo.
  const difere = (k) => { const [g, n] = k.split("."); const a = n ? (rascunho[g] || {})[n] : rascunho[g], b = n ? ((dados.config || {})[g] || {})[n] : (dados.config || {})[g]; return JSON.stringify(a) !== JSON.stringify(b); };
  function camposDe(id) { const L = []; (SECOES[id] || []).forEach((s) => (s.itens || []).forEach((c) => { if (c.campos) c.campos.forEach((x) => L.push(x)); else if (c.g) L.push(c); })); return L; }
  function sujo(id) {
    if (!dados || !rascunho) return false;
    const ks = camposDe(id).map((c) => c.g + "." + c.k).concat(EXTRAS_ABA[id] || []);
    return ks.some(difere);
  }
  // 14/12 (Z80): barra no padrão das demais telas (.ml-tabs), sem ícones, sem números e sem rótulos de grupo.
  function barraAbas(atual) {
    const bt = (id) => `<button type="button" role="tab" class="ml-tab${id === atual ? " is-active" : ""}" aria-selected="${id === atual}" data-acfg-ir="${id}">${esc(INFO[id].nome)}<i class="acfg-ab-sujo"${sujo(id) ? "" : " hidden"} title="Alteração não salva"></i></button>`;
    return `<div class="ml-tabs acfg-tabs" role="tablist">${GRUPOS.map((g) => g[1].map(bt).join("")).join("")}</div>`;
  }

  // Campos alterados e ainda não salvos na aba.
  function nSujos(id) {
    if (!dados || !rascunho) return 0;
    const ks = camposDe(id).map((c) => c.g + "." + c.k).concat(EXTRAS_ABA[id] || []);
    return ks.filter(difere).length;
  }
  function cabecalho(aba, acoes) {
    const I = INFO[aba] || { n: "", nome: aba, desc: "" }, alt = dados && dados.alterado;
    const st = acoes ? `<small class="acfg-alt">${alt && alt.por ? "Última alteração: " + esc(alt.por) + " em " + esc(dataHora(alt.em)) + "." : "Usando os valores padrão."}</small>` : "";
    return `<div class="acfg-topo"><div><span class="acfg-passo">${esc(grupoDe(aba))} · ${I.n} de ${PASSOS.length}</span><h3>${ICONE[aba] ? ICONE[aba] + " " : ""}${esc(I.nome)}</h3><p>${esc(I.desc)}</p>${st}</div></div>`;
  }
  function pontos(el) {
    el.querySelectorAll("[data-acfg-ir]").forEach((b) => { const i = b.querySelector(".acfg-ab-sujo"); if (i) i.hidden = !sujo(b.getAttribute("data-acfg-ir")); });
    const sal = el.querySelector("#acfg-salvar"); if (sal) sal.classList.toggle("acfg-sal-on", ORDEM_ABAS.some(sujo));
    const aba = el.getAttribute("data-acfg-aba");
    // Selo de resumo de cada seção e aviso da barra de salvar.
    if (aba && dados && rascunho) (SECOES[aba] || []).forEach((sec, i) => { const r = el.querySelector('[data-acfg-res="' + i + '"]'); if (r && sec.resumo) { let t = ""; try { t = sec.resumo(rascunho) || ""; } catch (e) {} r.textContent = t; r.hidden = !t; } });
    const av = el.querySelector("#acfg-sujos");
    if (av && aba) { const n = nSujos(aba), outras = ORDEM_ABAS.filter((x) => x !== aba && sujo(x)).length; av.textContent = n ? "Alterações não salvas em " + n + (n === 1 ? " campo" : " campos") + (outras ? " (e em " + outras + (outras === 1 ? " outra aba)" : " outras abas)") : "") : outras ? "Alterações não salvas em " + outras + (outras === 1 ? " outra aba" : " outras abas") : "Tudo salvo"; av.classList.toggle("on", !!(n || outras)); }
  }
  function ir(id) {
    if (id === "bc" || id.indexOf("bc:") === 0) {
      const B = BC(); if (B) B.aba = id === "bc" ? "roteiro" : id.slice(3);
      const pane = document.getElementById("tab-app-cli-base-conhecimento");
      if (pane && pane.style.display !== "none" && B) { pintarBarraBase(); B.render(); return; }
      if (window.switchTab) window.switchTab("app-cli-base-conhecimento", TITULO);
      return;
    }
    if (window.switchTab) window.switchTab(id, TITULO);
  }
  function ligarAbas(el) { el.querySelectorAll("[data-acfg-ir]").forEach((b) => { b.onclick = () => ir(b.getAttribute("data-acfg-ir")); }); }
  function pintarBarraBase() {
    const b = document.querySelector('[data-acfg-abas="app-cli-base-conhecimento"]'); if (!b) return;
    const B = BC(), sub = (B && SUBS_BC.some((x) => x[0] === B.aba)) ? B.aba : "roteiro";
    if (B) B.aba = sub;
    const S = SUBS_BC.find((x) => x[0] === sub);
    b.innerHTML = barraAbas("bc") + `<div class="crm-card acfg acfg-bc-cab">${cabecalho("bc", false)}
      <div class="acfg-sub" role="tablist">${SUBS_BC.map(([k, nome]) => `<button type="button" role="tab" class="acfg-sub-bt${k === sub ? " is-on" : ""}" aria-selected="${k === sub}" data-acfg-ir="bc:${k}">${esc(nome)}</button>`).join("")}</div>
      <p class="acfg-sub-d">${esc(S[2])}</p></div>`;
    ligarAbas(b);
  }
  // Cada aba: seções na ordem em que se configura; cada item com uma explicação curta do que é.
  const SIMC_D = "Busque o cliente pelo nome (como em Relacionamento › Buscar Cliente), pelo título a receber ou pelo CPF/CNPJ: o app dele abre aqui, com as configurações salvas.";
  const SECOES = {
    "app-cli-seguranca": [
      { t: "Entrada no app", ic: "🫆", d: "Como o cliente prova que é ele.", resumo: (r) => (r.seguranca.digital ? "Digital ligada" : "Digital desligada") + " · código " + r.seguranca.codigoMin + " min", itens: [
        { g: "seguranca", k: "digital", rot: "Entrar com a digital (ou o rosto)", tipo: "bool", ajuda: "Depois do primeiro acesso, o cliente entra com a digital ou o rosto do celular, sem esperar o código." },
        { g: "seguranca", k: "codigoMin", rot: "Validade do código por e-mail", tipo: "num", un: "minutos", ajuda: "Tempo para usar o código de 6 números que chega no e-mail do cliente." },
        { g: "seguranca", k: "selfie", rot: "Selfie com documento no primeiro acesso", tipo: "bool", ajuda: "O cliente tira uma foto segurando o documento. Só funciona depois que a tabela de verificação for criada no banco." }
      ] },
      { t: "Tempo conectado", ic: "⏳", resumo: (r) => r.seguranca.sessaoInativaMin + " min sem uso · máx. " + r.seguranca.sessaoMaxMin + " min", d: "Por segurança, a sessão fecha sozinha, sem avisar o cliente.", itens: [
        { g: "seguranca", k: "sessaoInativaMin", rot: "Fechar sem uso depois de", tipo: "num", un: "minutos", ajuda: "Sem mexer no app por esse tempo, o cliente entra de novo pela digital ou pelo código." },
        { g: "seguranca", k: "sessaoMaxMin", rot: "Duração máxima da sessão", tipo: "num", un: "minutos", ajuda: "Mesmo usando, depois desse tempo o cliente precisa entrar de novo." }
      ] },
      { t: "Acesso da equipe", ic: "👥", resumo: (r) => r.seguranca.previaMin + " min por acesso", itens: [
        { g: "seguranca", k: "previaMin", rot: "Duração do \"Ver como cliente\" e do Simular", tipo: "num", un: "minutos", ajuda: "Quanto tempo a equipe fica dentro do app de um cliente para ver ou testar." }
      ] }
    ],
    "app-cli-boletos": [
      { t: "Boleto das parcelas vencidas", ic: "🧾", larga: true, resumo: (r) => { const L = [r.boletos.prazo1, r.boletos.prazo2, r.boletos.prazo3, r.boletos.prazo4].map(Number); return "prazo de " + Math.min.apply(null, L) + " a " + Math.max.apply(null, L) + " dias úteis" + (r.boletos.bloqueiaJuridico ? " · jurídico bloqueado" : ""); }, d: "O boleto junta as vencidas mais antigas, em sequência. O vencimento padrão é o próximo dia útil; o cliente pode escolher até o prazo máximo.", itens: [
        { tipo: "tabelaVenc", campos: [["min1", "prazo1"], ["min2", "prazo2"], ["min3", "prazo3"], [null, "prazo4"]].reduce((L, [m, p]) => L.concat(m ? [{ g: "boletos", k: m }] : [], [{ g: "boletos", k: p }]), []) },
        { g: "boletos", k: "bloqueiaJuridico", rot: "Não gerar boleto de contrato no jurídico", tipo: "bool", ajuda: "Contrato sub judice (no Sienge ou no Integra) é tratado pelo jurídico; o app mostra o contato da central." },
        { g: "boletos", k: "textoRegistro", rot: "Aviso do registro no banco", tipo: "area", max: 200, ajuda: "Aparece abaixo do botão de gerar o boleto, porque o banco leva um tempo para registrar." }
      ] },
      { t: "Próximas parcelas", ic: "📅", resumo: (r) => r.boletos.gerarAVencer ? "Cliente gera a vencer" : "Não gera a vencer", itens: [
        { g: "boletos", k: "gerarAVencer", rot: "O cliente gera o boleto da parcela a vencer", tipo: "bool", ajuda: "Quando o boleto da parcela ainda não foi emitido. Com parcela vencida no contrato, o app não gera." }
      ] },
      { t: "Alerta de atraso na tela inicial", ic: "⚠️", resumo: (r) => r.boletos.gravAtrasoDias + " / " + r.boletos.gravGraveDias + " / " + r.boletos.gravCriticoDias + " dias", d: "O nível vem da quantidade de vencidas (2 = atraso, 3 = grave, 4 ou mais = crítico) ou dos dias da parcela mais antiga, o que for pior.", itens: [
        { tipo: "trio", rot: "Dias da parcela mais antiga", ajuda: "A partir de quantos dias o alerta muda de nível.", campos: [{ g: "boletos", k: "gravAtrasoDias", un: "Atraso" }, { g: "boletos", k: "gravGraveDias", un: "Grave" }, { g: "boletos", k: "gravCriticoDias", un: "Crítico" }] }
      ] },
      { t: "Antecipação e quitação", ic: "💰", resumo: (r) => { const n = [r.boletos.antecipaBloqueia1oDiaUtil, r.boletos.antecipaBloqueiaUltimoDiaUtil].filter(Boolean).length; return n ? n + (n === 1 ? " dia bloqueado" : " dias bloqueados") : "Sem bloqueio"; }, itens: [
        { g: "boletos", k: "antecipaBloqueia1oDiaUtil", rot: "Não calcular no 1º dia útil do mês", tipo: "bool", ajuda: "Nesse dia os contratos estão sendo atualizados no Sienge e o valor pode sair errado." },
        { g: "boletos", k: "antecipaBloqueiaUltimoDiaUtil", rot: "Não gerar no último dia útil do mês", tipo: "bool", ajuda: "O valor calculado vale até o penúltimo dia útil." }
      ] }
    ],
    "app-cli-limites": [
      { t: "Por cliente, por dia", ic: "🔢", resumo: (r) => r.limites.boletosDia + " boletos · " + r.limites.pedidosDia + " pedidos · " + r.assistente.mensagensDia + " mensagens", itens: [
        { g: "limites", k: "boletosDia", rot: "Boletos novos", tipo: "num", un: "boletos", ajuda: "Boletos gerados no app: vencidas, a vencer, antecipação e quitação." },
        { g: "limites", k: "pedidosDia", rot: "Pedidos à equipe", tipo: "num", un: "pedidos", ajuda: "Atendimento, transferência, renegociação, troca de vencimento e outros pedidos." },
        { g: "assistente", k: "mensagensDia", rot: "Mensagens ao assistente", tipo: "num", un: "mensagens", ajuda: "Passando do limite, o cliente é encaminhado para um atendente." }
      ] }
    ],
    "app-cli-assistente": [
      { t: "Identidade", ic: "🪪", resumo: (r) => r.assistente.nome + (r.assistente.avatar ? " · com foto" : ""), itens: [
        { g: "assistente", k: "nome", rot: "Nome do assistente", tipo: "texto", max: 40, ajuda: "Aparece no topo da conversa e no balão. Ex.: Ana." },
        { g: "assistente", k: "apresentacao", rot: "Como se apresenta", tipo: "texto", max: 160, ajuda: "Frase que ele usa para se apresentar, por escrito e na voz. Ex.: Eu sou a Ana, daqui da Moura Leite." },
        { tipo: "avatar" }
      ] },
      { t: "Início da conversa", ic: "👋", resumo: (r) => r.assistente.sugestoes ? "Com respostas sugeridas" : "Sem respostas sugeridas", itens: [
        { g: "assistente", k: "boasVindas", rot: "Mensagem de boas-vindas", tipo: "area", max: 400, ajuda: "Primeira mensagem do chat. {nome} vira o primeiro nome do cliente; {apresentacao} vira a frase de apresentação." },
        { g: "assistente", k: "sugestoes", rot: "Respostas sugeridas", tipo: "bool", ajuda: "Depois de cada resposta, mostra botões com as próximas perguntas mais prováveis." }
      ] },
      // 12/12/2026: a antiga aba Voz entrou aqui (Assistente e voz).
      { t: "Voz do assistente", ic: "🔊", larga: true, resumo: (r) => nomeVoz(r.voz.padrao) + " · " + (r.voz.velocidade > 0 ? "+" : "") + r.voz.velocidade + "%", d: "Toque em ▶ Ouvir para escutar cada voz antes de escolher.", itens: [{ tipo: "vozes" }] },
      { t: "Áudio do cliente", ic: "🎙️", resumo: (r) => (r.voz.respostaEmAudio ? "Responde em áudio" : "Só texto") + " · até " + r.voz.maxAudioSeg + " s", itens: [
        { g: "voz", k: "respostaEmAudio", rot: "Responder em áudio", tipo: "bool", ajuda: "Quando o cliente fala no microfone, a resposta também vem falada, com o botão Ouvir." },
        { g: "voz", k: "maxAudioSeg", rot: "Tempo máximo do áudio do cliente", tipo: "num", un: "segundos", ajuda: "Quanto o cliente pode gravar de uma vez no microfone." }
      ] }
    ],
    // 12/12/2026: assistente da equipe (Pergunte ao Integra), separado do assistente dos clientes.
    "app-cli-interno": [
      { t: "Identidade", ic: "🪪", resumo: (r) => r.interno.nome, d: "Vale só para o Pergunte ao Integra, no app de gestão. O assistente dos clientes não muda.", itens: [
        { g: "interno", k: "nome", rot: "Nome do assistente interno", tipo: "texto", max: 40, ajuda: "Como ele se chama para a equipe. Ex.: Integra." },
        { g: "interno", k: "saudacao", rot: "Saudação", tipo: "area", max: 300, ajuda: "Primeira mensagem ao abrir o Pergunte, também falada em áudio. Curta e sem se apresentar: a pessoa já sabe que fala com o Integra. {nome} vira o primeiro nome de quem abriu." }
      ] },
      { t: "Voz do assistente interno", ic: "🔊", larga: true, resumo: (r) => nomeVoz(r.interno.voz) + " · " + (r.interno.velocidade > 0 ? "+" : "") + r.interno.velocidade + "%", d: "Toque em ▶ Ouvir para escutar cada voz antes de escolher.", itens: [{ tipo: "vozes", g: "interno" }] },
      { t: "Áudio", ic: "🎙️", resumo: (r) => r.interno.respostaEmAudio ? "Responde em áudio" : "Só texto", itens: [
        { g: "interno", k: "respostaEmAudio", rot: "Responder em áudio", tipo: "bool", ajuda: "Quando a pessoa fala no microfone, a resposta também vem falada." }
      ] },
      { t: "Segurança do app de gestão", ic: "🔐", resumo: (r) => "trava após " + r.interno.sessaoInativaMin + " min sem uso · " + (r.interno.digital !== false ? "digital ligada" : "digital desligada"), d: "Vale para todo o app de gestão (funcionários e parceiros), não só para o Pergunte.", itens: [
        { g: "interno", k: "sessaoInativaMin", rot: "Encerrar a sessão sem uso depois de", tipo: "num", un: "min", ajuda: "Sem tocar no app por esse tempo, ele volta para a tela de entrada e pede o login de novo. Entre 5 e 480 minutos." },
        { g: "interno", k: "digital", rot: "Destravar com a digital (ou o rosto)", tipo: "bool", ajuda: "Quem ativou a digital no celular destrava o app com ela depois do tempo sem uso, sem fazer o login da Microsoft de novo. A digital fica só no celular: o Integra não recebe nem guarda a biometria. Passadas 12 horas, o login da Microsoft volta a ser pedido." }
      ] }
    ],
    // 16/12/2026: troca de endereço, telefone e e-mail pelo assistente (api/_lib/cliente-cadastro-bot.js).
    "app-cli-cadastro": [
      { t: "Confirmação dos dados", ic: "🔁", resumo: (r) => "a cada " + r.cadastro.validadeMeses + " meses", d: "De quanto em quanto tempo o assistente pede para o cliente conferir e-mail, telefone e endereço.", itens: [
        { g: "cadastro", k: "validadeMeses", rot: "Pedir a confirmação a cada", tipo: "num", un: "meses", ajuda: "Passado esse tempo da última confirmação, o assistente pede para o cliente conferir os dados." }
      ] },
      { t: "Troca de endereço", ic: "🏠", resumo: (r) => "intervalo " + r.cadastro.intervaloEnderecoDias + " dias · comprovante até " + r.cadastro.comprovanteMaxDias + " dias", d: "O assistente lê o comprovante e confere a data e o titular.", itens: [
        { g: "cadastro", k: "intervaloEnderecoDias", rot: "Tempo mínimo entre uma troca e outra", tipo: "num", un: "dias", ajuda: "Depois de trocar o endereço, o cliente só pede outra troca passado esse tempo. Zero libera sempre." },
        { g: "cadastro", k: "comprovanteMaxDias", rot: "Idade máxima do comprovante", tipo: "num", un: "dias", ajuda: "Data de emissão do comprovante, contada até o dia do pedido." }
      ] },
      { t: "Prazo para assinar o termo", ic: "✍️", resumo: (r) => r.cadastro.prazoAssinaturaHoras + " h nas três trocas", d: "Sem assinatura no prazo, o pedido é encerrado e o cliente recebe o aviso.", itens: [
        { g: "cadastro", k: "prazoAssinaturaHoras", rot: "Endereço, telefone e e-mail", tipo: "num", un: "horas", ajuda: "Tempo para assinar o termo na Clicksign. No e-mail, conta também a autorização pelo e-mail atual." }
      ] },
      { t: "Aviso ao cliente", ic: "✉️", resumo: (r) => r.cadastro.remetente, d: "Caixa que manda os códigos, a autorização e o aviso de troca concluída.", itens: [
        { g: "cadastro", k: "remetente", rot: "Enviar de", tipo: "texto", max: 120, ajuda: "A caixa precisa estar liberada no envio de e-mails (GRAPH_MAILBOXES_EXTRAS na Vercel). Se não estiver, sai da caixa padrão." },
        { g: "cadastro", k: "emailTeste", rot: "E-mail de teste", tipo: "texto", max: 120, ajuda: "Só para os CPFs de teste: códigos, autorização, termo da Clicksign e avisos vão para este e-mail, e nada é gravado nem anexado no Sienge. Vazio: o CPF de teste não troca cadastro." }
      ] }
    ],
    "app-cli-tempos": [
      { t: "Conversa parada", ic: "💤", resumo: (r) => "encerra em " + r.tempos.chatInativoMin + " min" + (r.tempos.avisoAntesMin ? " · avisa " + r.tempos.avisoAntesMin + " min antes" : ""), d: "Quando o cliente para de responder no chat.", itens: [
        { g: "tempos", k: "chatInativoMin", rot: "Encerrar a conversa depois de", tipo: "num", un: "minutos sem interação", ajuda: "A conversa fecha e o próximo contato começa do zero." },
        { g: "tempos", k: "avisoAntesMin", rot: "Perguntar \"Ainda está por aí?\"", tipo: "num", un: "minutos antes (0 = não pergunta)", ajuda: "Uma última mensagem antes de encerrar." }
      ] },
      { t: "Calendário do time humano", ic: "🗓️", larga: true, resumo: (r) => { const a = ((r.calendario || {}).ausencias || []).length; return a ? a + " ausência(s) programada(s)" : "Horário e feriados"; }, d: "Quando a central não está atendendo, o assistente não dá a entender que vai passar para uma pessoa agora: avisa quando a equipe volta.", itens: [{ tipo: "calendario" }] },
      { t: "Aviso ao cliente", ic: "🔔", resumo: (r) => r.tempos.notificarEncerramento ? "Notifica no celular" : "Não notifica", itens: [
        { g: "tempos", k: "notificarEncerramento", rot: "Notificar quando encerrar", tipo: "bool", ajuda: "Manda uma notificação no celular dizendo que o atendimento foi encerrado por falta de interação." },
        { g: "tempos", k: "textoNotificacao", rot: "Texto da notificação", tipo: "area", max: 200, ajuda: "Curto: aparece na tela de bloqueio do celular." }
      ] }
    ],
    "app-cli-simulador": [
      { t: "Como cliente", ic: "👤", larga: true, d: "Nome, título a receber ou CPF/CNPJ. Nada é enviado ao cliente.", itens: [{ tipo: "simc" }] },
      { t: "Como funcionário", ic: "🧑‍💼", larga: true, d: "Menus do perfil escolhido, com o seu acesso de administrador.", itens: [{ tipo: "func" }] },
      { t: "Como parceiro", ic: "🤝", larga: true, d: "Portal do parceiro terrenista, como ele vê. Troque a parceria no topo do celular.", itens: [{ tipo: "parc" }] }
    ]
  };
  const nomeVoz = (id) => { const v = dados && (dados.vozes || []).find((x) => x.id === id); return v ? v.nome : String(id || "").replace(/^pt-BR-|Neural$/g, ""); };
  const esc = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  let dados = null; // { config, padrao, faixas, vozes, vozAzure, alterado }
  let rascunho = null;
  let player = null;

  async function api(acao, corpo) {
    const r = await fetch("/api/cliente", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ acao }, corpo || {})) });
    let j = {}; try { j = await r.json(); } catch (e) {}
    if (!r.ok) throw new Error(j.erro || "Não foi possível concluir agora.");
    return j;
  }
  const raiz = (aba) => document.getElementById("root-" + aba);
  const clonar = (o) => JSON.parse(JSON.stringify(o));
  const dataHora = (iso) => { try { return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }); } catch (e) { return iso; } };

  // 16/12/2026: "Editar" do perfil. Sem ele, a tela fica só para ler (o servidor também recusa gravar).
  // Usa o perfil em uso na tela (também quando o administrador está simulando outra pessoa).
  function podeEditar() {
    try { return (typeof window.isCrmSuperAdmin === "function" && window.isCrmSuperAdmin()) || (typeof window.hasCrmPerm === "function" && window.hasCrmPerm("sub_cfg_app_geral_editar")); }
    catch (e) { return false; }
  }
  window.AppClienteCfgPodeEditar = podeEditar;
  async function abrir(aba) {
    const el = raiz(aba); if (!el) return;
    // 16/12/2026: quem pode é o servidor que decide (administrador ou perfil com "Configurações gerais do app").
    if (aba === "app-cli-uso") return Uso.pintar(el); // não precisa das configurações
    if (!dados) {
      el.innerHTML = `<div class="acfg-carregando">Carregando…</div>`;
      try { dados = await api("config-ler"); rascunho = clonar(dados.config); }
      catch (e) { el.innerHTML = `<div class="acfg-aviso">${esc(e.message)}</div>`; dados = null; return; }
    }
    desenhar(aba);
  }

  function volta(g, k) {
    const v = rascunho[g][k], pad = dados.padrao[g][k];
    if (JSON.stringify(v) === JSON.stringify(pad)) return "";
    return `<button type="button" class="acfg-padrao" data-padrao="${g}.${k}" title="Voltar ao padrão">↺ padrão: ${esc(typeof pad === "boolean" ? (pad ? "ligado" : "desligado") : pad)}</button>`;
  }
  const numInput = (g, k, cls) => { const fx = dados.faixas[g + "." + k]; return `<input type="number" class="${cls || ""}" id="acfg-${g}-${k}" data-c="${g}.${k}" value="${esc(rascunho[g][k])}" ${fx ? `min="${fx[0]}" max="${fx[1]}"` : ""}>`; };
  const faixaTxt = (g, k) => { const fx = dados.faixas[g + "." + k]; return fx ? `de ${fx[0]} a ${fx[1]}` : ""; };
  const soControle = (ctrl) => `<div class="acfg-item acfg-item-larga acfg-item-so">${ctrl}</div>`;
  const item = (rot, ajuda, ctrl, id) => `<div class="acfg-item"><div class="acfg-it-t">${id ? `<label for="${id}">${esc(rot)}</label>` : `<b>${esc(rot)}</b>`}${ajuda ? `<small>${esc(ajuda)}</small>` : ""}</div><div class="acfg-it-c">${ctrl}</div></div>`;
  // 15/12/2026: calendário do time humano (horário por dia, feriados extras e ausências avulsas) em rascunho.calendario.
  const DIAS_CAL = [[1, "Segunda"], [2, "Terça"], [3, "Quarta"], [4, "Quinta"], [5, "Sexta"], [6, "Sábado"], [0, "Domingo"]];
  function htmlCalendario() {
    const cal = rascunho.calendario || (rascunho.calendario = { horario: {}, feriados: [], ausencias: [] });
    const agora = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 16);
    const aus = (cal.ausencias || []);
    return `<div class="acfg-item acfg-item-larga acfg-item-so"><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px;width:100%;">
      <div><b>Horário de atendimento</b><small style="display:block;color:#64748b;margin-bottom:6px;">Fora destes horários o assistente avisa quando a equipe volta.</small>
        ${DIAS_CAL.map(([d, n]) => { const h = cal.horario[d]; return `<div style="display:flex;align-items:center;gap:6px;margin-bottom:4px;font-size:.85rem;"><label style="width:96px;display:flex;gap:6px;align-items:center;"><input type="checkbox" data-cal-dia="${d}" ${h ? "checked" : ""}>${n}</label>
          ${h ? `<input type="time" data-cal-h="${d}|0" value="${esc(h[0])}" style="width:100px;"> às <input type="time" data-cal-h="${d}|1" value="${esc(h[1])}" style="width:100px;">` : `<span style="color:#94a3b8;">fechado</span>`}</div>`; }).join("")}</div>
      <div><b>Feriados além dos nacionais</b><small style="display:block;color:#64748b;margin-bottom:6px;">Nacionais, Carnaval (segunda e terça), Sexta-feira Santa e Corpus Christi já contam. Um por linha: MM-DD|Nome (todo ano) ou AAAA-MM-DD|Nome.</small>
        <textarea data-cal-fer rows="6" style="width:100%;font-family:monospace;font-size:.8rem;">${esc((cal.feriados || []).join("\n"))}</textarea></div>
      <div style="grid-column:1/-1;"><b>Ausências do time</b><small style="display:block;color:#64748b;margin-bottom:6px;">Períodos sem ninguém atendendo (ex.: confraternização, treinamento). Os que já passaram somem ao salvar.</small>
        ${aus.length ? aus.map((a, i) => `<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:4px;"><input type="datetime-local" data-cal-a="${i}|ini" value="${esc(a.ini)}"> até <input type="datetime-local" data-cal-a="${i}|fim" value="${esc(a.fim)}"><input type="text" data-cal-a="${i}|motivo" value="${esc(a.motivo)}" maxlength="80" placeholder="Motivo" style="flex:1;min-width:160px;"><button type="button" class="btn btn-outline" data-cal-x="${i}">Excluir</button></div>`).join("") : `<div style="color:#94a3b8;font-size:.85rem;margin-bottom:6px;">Nenhuma ausência programada.</div>`}
        <button type="button" class="btn btn-outline" data-cal-add>+ Adicionar ausência</button>
        <input type="hidden" data-cal-agora value="${agora}"></div>
    </div></div>`;
  }
  function ligarCalendario(el, aba) {
    if (aba !== "app-cli-tempos" || !el.querySelector("[data-cal-add]")) return;
    const cal = rascunho.calendario;
    const redesenhar = () => desenhar(aba);
    // 15/12/2026: mudança no calendário acende o "não salvo" como os outros campos.
    if (!el._calOuve) { el._calOuve = true;
    el.addEventListener("input", (e) => { if (e.target.closest && e.target.closest("[data-cal-h],[data-cal-fer],[data-cal-a]")) setTimeout(() => pontos(el), 0); });
    el.addEventListener("change", (e) => { if (e.target.closest && e.target.closest("[data-cal-h]")) setTimeout(() => pontos(el), 0); }); }
    el.querySelectorAll("[data-cal-dia]").forEach((c) => { c.onchange = () => { const d = c.getAttribute("data-cal-dia"); cal.horario[d] = c.checked ? ["08:00", "18:00"] : null; redesenhar(); }; });
    el.querySelectorAll("[data-cal-h]").forEach((i) => { i.onchange = () => { const [d, k] = i.getAttribute("data-cal-h").split("|"); if (cal.horario[d]) cal.horario[d][Number(k)] = i.value; }; });
    const fer = el.querySelector("[data-cal-fer]"); if (fer) fer.oninput = () => { cal.feriados = fer.value.split("\n").map((x) => x.trim()).filter(Boolean); };
    el.querySelectorAll("[data-cal-a]").forEach((i) => { i.oninput = () => { const [n, k] = i.getAttribute("data-cal-a").split("|"); cal.ausencias[Number(n)][k] = i.value; }; });
    el.querySelectorAll("[data-cal-x]").forEach((b) => { b.onclick = () => { cal.ausencias.splice(Number(b.getAttribute("data-cal-x")), 1); redesenhar(); }; });
    el.querySelector("[data-cal-add]").onclick = () => { const h = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10); (cal.ausencias || (cal.ausencias = [])).push({ ini: h + "T13:00", fim: h + "T18:00", motivo: "Ausência do time" }); redesenhar(); };
  }
  function itemHtml(c) {
    if (c.tipo === "avatar") return htmlAvatar();
    if (c.tipo === "vozes") return htmlVozes(c.g || "voz");
    if (c.tipo === "simc") return htmlSimConversa();
    if (c.tipo === "calendario") return htmlCalendario();
    if (c.tipo === "func") return htmlFuncionario();
    if (c.tipo === "parc") return soControle(`<div class="acfg-func"><button type="button" class="btn btn-primary" id="acfg-parc-abrir">Abrir o portal do parceiro</button></div>`);
    if (c.tipo === "tabelaVenc") {
      const lin = [["1 vencida", "min1", "prazo1"], ["2 vencidas", "min2", "prazo2"], ["3 vencidas", "min3", "prazo3"], ["4 ou mais", null, "prazo4"]];
      return `<div class="acfg-tab-venc"><table><thead><tr><th>Parcelas vencidas</th><th>Mínimo de parcelas no boleto</th><th>Prazo máximo do vencimento</th></tr></thead><tbody>${lin.map(([n, m, p]) => `<tr><td><b>${n}</b></td>
        <td>${m ? `<div class="acfg-num">${numInput("boletos", m)}<em>${faixaTxt("boletos", m)}</em></div>${volta("boletos", m)}` : `<span class="acfg-calc">a metade, arredondando para cima (4 → 2, 5 → 3)</span>`}</td>
        <td><div class="acfg-num">${numInput("boletos", p)}<span>dias úteis</span><em>${faixaTxt("boletos", p)}</em></div>${volta("boletos", p)}</td></tr>`).join("")}</tbody></table></div>`;
    }
    if (c.tipo === "trio") return item(c.rot, c.ajuda, `<div class="acfg-trio">${c.campos.map((x) => `<label class="acfg-trio-i"><span>${esc(x.un)}</span><div class="acfg-num">${numInput(x.g, x.k)}<em>dias</em></div>${volta(x.g, x.k)}</label>`).join("")}</div>`);
    const v = rascunho[c.g][c.k], id = "acfg-" + c.g + "-" + c.k;
    if (c.tipo === "bool") return item(c.rot, c.ajuda, `<label class="acfg-sw"><input type="checkbox" id="${id}" data-c="${c.g}.${c.k}" ${v ? "checked" : ""}><span class="acfg-sw-b"></span><span class="acfg-sw-t">${v ? "Ligado" : "Desligado"}</span></label>${volta(c.g, c.k)}`, id);
    const ctrl = c.tipo === "num" ? `<div class="acfg-num">${numInput(c.g, c.k)}<span class="acfg-un">${esc([c.un, faixaTxt(c.g, c.k)].filter(Boolean).join(" · "))}</span></div>`
      : c.tipo === "area" ? `<textarea id="${id}" data-c="${c.g}.${c.k}" rows="3" maxlength="${c.max || 200}">${esc(v)}</textarea>`
      : `<input type="text" id="${id}" data-c="${c.g}.${c.k}" value="${esc(v)}" maxlength="${c.max || 200}">`;
    return item(c.rot, c.ajuda, ctrl + volta(c.g, c.k), id);
  }
  // 14/12/2026 (Z74): cada seção é um cartão com ícone, título, descrição e um selo com o resumo do valor atual.
  const secaoHtml = (s, i) => `<section class="acfg-bloco${s.larga ? " larga" : ""}"><div class="acfg-bloco-t">${s.ic ? `<span class="acfg-bloco-ic">${s.ic}</span>` : ""}<div class="acfg-bloco-tt"><b>${esc(s.t)}</b>${s.d ? `<small>${esc(s.d)}</small>` : ""}</div>${s.resumo ? `<span class="acfg-res" data-acfg-res="${i}" hidden></span>` : ""}</div><div class="acfg-bloco-c">${(s.itens || []).map(itemHtml).join("")}</div></section>`;

  function htmlAvatar() {
    const a = rascunho.assistente.avatar;
    return item("Foto do assistente", "Aparece no balão do chat e no topo da conversa. Quadrada de preferência; é reduzida para 256 px antes de salvar.", `<div class="acfg-avatar">
        <div class="acfg-prev">
          <div class="acfg-balao ${a ? "com" : ""}">${a ? `<img src="${esc(a)}" alt="">` : "💬"}</div>
          <div class="acfg-cab">${a ? `<img src="${esc(a)}" alt="">` : ""}<b>${esc(rascunho.assistente.nome)}</b></div>
          <div class="acfg-msg">${esc(rascunho.assistente.boasVindas.replace(/\{nome\}/g, "Maria").replace(/\{apresentacao\}/g, rascunho.assistente.apresentacao || ""))}</div>
        </div>
        <div class="acfg-av-bts">
          <label class="btn btn-outline btn-sm acfg-arquivo">Escolher imagem<input type="file" accept="image/png,image/jpeg,image/webp" id="acfg-av-arq" hidden></label>
          ${a ? `<button type="button" class="btn btn-outline btn-sm" id="acfg-av-tirar">Tirar foto</button>` : ""}
        </div>
      </div>`);
  }

  // g = "voz" (assistente dos clientes) ou "interno" (Pergunte ao Integra).
  const VOZ_CAMPO = { voz: "padrao", interno: "voz" };
  function htmlVozes(g) {
    g = g || "voz";
    const atual = rascunho[g][VOZ_CAMPO[g]], vel = rascunho[g].velocidade;
    // 12/12/2026: vozes em dois grupos (femininas e masculinas), sem repetir o tipo em cada cartão.
    const cartao = (v) => `<div class="acfg-voz ${v.id === atual ? "on" : ""}">
        <label title="${esc(v.nome)}"><input type="radio" name="acfg-voz" data-vg="${g}" value="${esc(v.id)}" ${v.id === atual ? "checked" : ""}> <b>${esc(v.nome)}</b></label>
        <button type="button" class="btn btn-outline btn-sm" data-ouvir="${esc(v.id)}" data-vg="${g}" ${dados.vozAzure ? "" : "disabled"}>▶ Ouvir</button>
      </div>`;
    const tipo = (v) => /mascul/i.test(v.tipo || "") ? "m" : /femin/i.test(v.tipo || "") ? "f" : "o";
    const grupos = [["f", "Vozes femininas"], ["m", "Vozes masculinas"], ["o", "Outras vozes"]];
    const lista = grupos.map(([k, t]) => { const vs = dados.vozes.filter((v) => tipo(v) === k); return vs.length ? `<div class="acfg-vozes-g"><div class="acfg-vozes-t">${t} <small>${vs.length}</small></div><div class="acfg-vozes">${vs.map(cartao).join("")}</div></div>` : ""; }).join("");
    return `<div class="acfg-item acfg-item-larga acfg-item-so">${dados.vozAzure ? "" : `<div class="acfg-aviso">A voz da Azure ainda não está ligada (falta cadastrar AZURE_SPEECH_KEY e AZURE_SPEECH_REGION na Vercel). Enquanto isso, o app usa a voz do próprio celular.</div>`}
      ${lista}</div>` +
      item("Velocidade da fala", "Negativo deixa a fala mais lenta; positivo, mais rápida.", `<div class="acfg-vel"><input type="range" id="acfg-vel" data-vg="${g}" min="-30" max="30" step="5" value="${vel}"><b id="acfg-vel-v">${vel > 0 ? "+" : ""}${vel}%</b></div>`, "acfg-vel");
  }

  // 12/12/2026: simular a conversa direto daqui (Voz, Assistente e Simular), sem ir até Buscar Cliente.
  function htmlSimConversa() {
    return soControle(`<div class="acfg-simc-busca"><input type="search" id="acfg-simc-q" placeholder="Nome, título ou CPF/CNPJ" autocomplete="off">
        <div class="acfg-simc-lista" id="acfg-simc-lista" hidden></div></div>
      <small id="acfg-simc-st" class="acfg-st">Digite pelo menos 3 letras ou números.</small>`);
  }
  function ligarSimConversa(el) {
    const q = el.querySelector("#acfg-simc-q"), L = el.querySelector("#acfg-simc-lista"), st = el.querySelector("#acfg-simc-st");
    if (!q) return;
    const so = (x) => String(x || "").replace(/\D/g, "");
    const norm = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    let tm = null, seq = 0;
    const abrir = (id, nome) => {
      L.hidden = true;
      if (typeof window.abrirSimuladorApp !== "function") { st.textContent = "O simulador não carregou. Recarregue a página."; return; }
      const cel = document.getElementById("acfg-sim-cel");
      if (cel && document.body.contains(cel) && el.contains(cel)) { simLimpar(); window.abrirSimuladorApp(id, nome, { embutir: cel }); }
      else window.abrirSimuladorApp(id, nome);
    };
    const buscar = async () => {
      const t = q.value.trim(), d = so(t), n = ++seq;
      if (t.length < 3 && d.length < 3) { L.hidden = true; st.textContent = "Digite pelo menos 3 letras ou números."; return; }
      const G = window.GlobalCustomerCache;
      if ((!G || !Array.isArray(G.data) || !G.data.length) && typeof window.startCustomerBackgroundSync === "function") {
        st.textContent = "Carregando clientes…";
        try { await window.startCustomerBackgroundSync(false, true); } catch (e) {}
      }
      if (n !== seq) return;
      const base = (window.GlobalCustomerCache && Array.isArray(window.GlobalCustomerCache.data)) ? window.GlobalCustomerCache.data : [];
      const termos = norm(t).split(/\s+/).filter(Boolean);
      // 12/12/2026: mesma busca do Relacionamento › Buscar Cliente: número = título do Contas a Receber (estoque e, se não achar,
      // o próprio Sienge); 11 ou 14 números = CPF/CNPJ; texto = nome em qualquer ordem, sem acento.
      const numero = /^\d{3,10}$/.test(t);
      let doTitulo = null;
      if (numero) {
        st.textContent = "Procurando o título " + t + "…";
        try {
          if (window.sb) {
            const r = await window.sb.from("estoque_comercial").select("customer_id, name").eq("receivable_bill_id", Number(t)).not("customer_id", "is", null).limit(1);
            const x = r && r.data && r.data[0];
            if (x && x.customer_id) doTitulo = { id: String(x.customer_id), unidade: x.name || "" };
          }
          if (!doTitulo && typeof window.relSiengeGet === "function") {
            const b = await window.relSiengeGet("/accounts-receivable/receivable-bills/" + encodeURIComponent(t)).catch(() => null);
            const cid = b && (b.customerId || (b.customer && b.customer.id));
            if (cid) doTitulo = { id: String(cid), unidade: (b.unitName || b.unityName || "") };
          }
        } catch (e) {}
        if (n !== seq) return;
        if (doTitulo) {
          let c = base.find((y) => y && String(y.id) === doTitulo.id);
          // 14/12 (Z80): cliente fora da base carregada → nome direto do cadastro do Sienge no banco.
          if (!c && window.sb) { try { const r = await window.sb.from("sienge_customers").select("id, name, cpf, cnpj").eq("id", Number(doTitulo.id)).limit(1); c = r && r.data && r.data[0]; } catch (e) {} }
          c = c || {};
          Object.assign(doTitulo, { name: c.name || "", cpf: c.cpf, cnpj: c.cnpj, cpfCnpj: c.cpfCnpj, titulo: t });
        }
      }
      let R;
      if (numero) R = doTitulo ? [doTitulo] : base.filter((c) => c && String(c.id) === d).slice(0, 1);
      else R = base.filter((c) => {
        if (!c) return false;
        const doc = so(c.cpf) || so(c.cnpj) || so(c.cpfCnpj);
        if (d.length >= 6 && doc && doc.indexOf(d) >= 0) return true;
        if (/^[\d.\-/\s]+$/.test(t)) return false;
        const nm = norm(c.name);
        return termos.every((x) => nm.indexOf(x) >= 0);
      }).sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""))).slice(0, 30);
      const fmtDoc = (c) => { const x = so(c.cpf) || so(c.cnpj) || so(c.cpfCnpj); return x.length === 11 ? x.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : x.length === 14 ? x.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5") : ""; };
      st.textContent = base.length || doTitulo ? (R.length ? "Toque no cliente para abrir o simulador." : numero ? "Título " + t + " não encontrado." : "Nenhum cliente encontrado.") : "A base de clientes ainda não carregou.";
      L.innerHTML = R.map((c) => `<button type="button" data-simc="${esc(c.id)}" data-nome="${esc(c.name || "")}"><span>${esc(c.id)} - ${esc(c.name || "Cliente " + c.id)}${fmtDoc(c) ? " - " + esc(fmtDoc(c)) : ""}</span>${c.titulo ? `<small>título ${esc(c.titulo)}${c.unidade ? " · " + esc(c.unidade) : ""}</small>` : ""}</button>`).join("");
      L.hidden = !R.length;
      L.querySelectorAll("[data-simc]").forEach((b) => { b.onclick = () => abrir(b.getAttribute("data-simc"), b.getAttribute("data-nome")); });
    };
    q.oninput = () => { clearTimeout(tm); tm = setTimeout(buscar, 250); };
    q.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); const b = L.querySelector("[data-simc]"); if (b && !L.hidden) b.click(); else buscar(); } if (e.key === "Escape") L.hidden = true; };
  }

  function htmlFuncionario() {
    return soControle(`<div class="acfg-func"><select id="acfg-func"><option value="">Carregando funcionários…</option></select>
        <button type="button" class="btn btn-primary" id="acfg-func-abrir" disabled>Abrir o app como ele</button></div>
      <small id="acfg-func-st" class="acfg-st"></small>`);
  }

  async function ligarFuncionarios(el) {
    const sel = el.querySelector("#acfg-func"), bt = el.querySelector("#acfg-func-abrir"), st = el.querySelector("#acfg-func-st");
    if (!sel) return;
    try {
      if (!window.sb) throw new Error("Banco não carregado.");
      const r = await window.sb.from("usuarios").select("nome, email, perfil, status").order("nome");
      if (r.error) throw new Error(r.error.message);
      const L = (r.data || []).filter((u) => u.email && String(u.status || "").toUpperCase() !== "INATIVO" && /@mouraleite\.com(\.br)?$/i.test(u.email));
      sel.innerHTML = `<option value="">Escolha o funcionário (${L.length})</option>` + L.map((u) => `<option value="${esc(String(u.email).toLowerCase())}">${esc(u.nome || u.email)} · ${esc(u.perfil || "sem perfil")}</option>`).join("");
    } catch (e) { sel.innerHTML = `<option value="">Não foi possível carregar: ${esc(e.message || e)}</option>`; }
    sel.onchange = () => { bt.disabled = !sel.value; };
    bt.onclick = () => {
      if (!sel.value) return;
      const nome = (sel.options[sel.selectedIndex] || {}).text || sel.value;
      const cel = el.querySelector("#acfg-sim-cel");
      if (cel && typeof window.abrirAppEmbutido === "function") { simLimpar(); return window.abrirAppEmbutido(cel, "/gestao?como=" + encodeURIComponent(sel.value), "Funcionário · " + nome.split(" · ")[0], "App do Integra com o perfil " + (nome.split(" · ")[1] || "")); }
      if (typeof window.abrirAppFuncionario === "function") return window.abrirAppFuncionario(sel.value, nome);
      const w = window.open("/gestao?como=" + encodeURIComponent(sel.value), "integra-como-func", "width=420,height=880");
      if (!w) st.textContent = "O navegador bloqueou a janela: libere os pop-ups do Integra e toque de novo.";
    };
  }

  // 14/12/2026: o celular dos três modos fica na mesma tela (como em Assuntos e processos); antes de abrir outro modo,
  // limpa a escolha anterior guardada na aba (funcionário simulado / entrada de parceiro).
  function simLimpar() { ["integra-como", "integra-entrada"].forEach((k) => { try { sessionStorage.removeItem(k); } catch (e) {} }); }
  function ligarSimCelular(el) {
    const cel = el.querySelector("#acfg-sim-cel"); if (!cel) return;
    if (typeof window.simuladorVazio === "function") window.simuladorVazio(cel, "Escolha ao lado quem simular: um cliente, um funcionário ou o portal do parceiro.", "O app abre aqui", "Cliente, funcionário ou parceiro");
    const bp = el.querySelector("#acfg-parc-abrir");
    if (bp) bp.onclick = () => { simLimpar(); if (typeof window.abrirAppEmbutido === "function") window.abrirAppEmbutido(cel, "/gestao?entrada=parceiro", "Portal do parceiro", "Como o parceiro terrenista vê"); };
  }

  function desenhar(aba) {
    const el = raiz(aba); if (!el) return;
    if (aba === "app-cli-uso") return Uso.pintar(el);
    const salva = aba !== "app-cli-simulador";
    el.setAttribute("data-acfg-aba", aba);
    el.innerHTML = `${barraAbas(aba)}<div class="crm-card acfg">${cabecalho(aba, salva)}
      ${aba === "app-cli-simulador" ? `<div class="acfg-corpo acfg-simg"><div class="acfg-sim-esq">${(SECOES[aba] || []).map(secaoHtml).join("")}</div><div class="acfg-sim-cel" id="acfg-sim-cel"></div></div>`
        : `<div class="acfg-corpo acfg-grade">${(SECOES[aba] || []).map(secaoHtml).join("")}</div>`}
      ${salva && !podeEditar() ? `<div class="acfg-rodape acfg-so-ler-aviso"><span>🔒 Somente leitura: seu perfil não tem <b>Editar</b> nas Configurações gerais do app.</span></div>` : salva ? `<div class="acfg-rodape"><span id="acfg-sujos" class="acfg-sujos">Tudo salvo</span><span class="acfg-msg-salvo" id="acfg-st"></span>
        <div class="acfg-acoes"><button type="button" class="btn btn-outline" id="acfg-desfazer">Desfazer</button><button type="button" class="btn btn-primary" id="acfg-salvar">Salvar</button></div></div>` : ""}</div>`;
    ligarAbas(el);
    ligar(el, aba);
    if (salva && !podeEditar()) {
      el.classList.add("acfg-so-ler");
      el.querySelectorAll(".acfg-corpo input, .acfg-corpo select, .acfg-corpo textarea, .acfg-corpo button").forEach((c) => { if (!c.hasAttribute("data-ouvir")) c.disabled = true; });
      el.querySelectorAll(".acfg-padrao").forEach((b) => { b.hidden = true; });
    } else el.classList.remove("acfg-so-ler");
  }

  function ligar(el, aba) {
    if (aba === "app-cli-simulador") { ligarFuncionarios(el); ligarSimCelular(el); }
    ligarSimConversa(el);
    ligarCalendario(el, aba);
    const atu = () => setTimeout(() => pontos(el), 0);
    el.addEventListener("input", atu); el.addEventListener("change", atu); el.addEventListener("click", atu);
    pontos(el);
    el.querySelectorAll("[data-c]").forEach((i) => {
      const [g, k] = i.getAttribute("data-c").split(".");
      i.oninput = i.onchange = () => {
        rascunho[g][k] = i.type === "checkbox" ? i.checked : i.type === "number" ? Number(i.value) : i.value;
        if (i.type === "checkbox") { const s = i.parentNode.querySelector(".acfg-sw-t"); if (s) s.textContent = i.checked ? "Ligado" : "Desligado"; }
        if (aba === "app-cli-assistente" && i.type !== "checkbox" && i.type !== "number") { const p = el.querySelector(".acfg-prev"); if (p) { p.querySelector(".acfg-cab b").textContent = rascunho.assistente.nome; p.querySelector(".acfg-msg").textContent = rascunho.assistente.boasVindas.replace(/\{nome\}/g, "Maria").replace(/\{apresentacao\}/g, rascunho.assistente.apresentacao || ""); } }
      };
    });
    el.querySelectorAll("[data-padrao]").forEach((b) => { b.onclick = () => { const [g, k] = b.getAttribute("data-padrao").split("."); rascunho[g][k] = clonar(dados.padrao[g][k]); desenhar(aba); }; });
    el.querySelectorAll("input[name=acfg-voz]").forEach((r) => { r.onchange = () => { const g = r.getAttribute("data-vg") || "voz"; rascunho[g][VOZ_CAMPO[g]] = r.value; el.querySelectorAll(".acfg-voz").forEach((d) => d.classList.toggle("on", d.querySelector("input").checked)); }; });
    const vel = el.querySelector("#acfg-vel"); if (vel) vel.oninput = () => { rascunho[vel.getAttribute("data-vg") || "voz"].velocidade = Number(vel.value); el.querySelector("#acfg-vel-v").textContent = (vel.value > 0 ? "+" : "") + vel.value + "%"; };
    el.querySelectorAll("[data-ouvir]").forEach((b) => { b.onclick = () => ouvir(b); });
    const arq = el.querySelector("#acfg-av-arq"); if (arq) arq.onchange = () => { const f = arq.files && arq.files[0]; if (f) reduzirImagem(f).then((u) => { rascunho.assistente.avatar = u; desenhar(aba); }).catch((e) => alert(e.message)); };
    const tirar = el.querySelector("#acfg-av-tirar"); if (tirar) tirar.onclick = () => { rascunho.assistente.avatar = ""; desenhar(aba); };
    const des = el.querySelector("#acfg-desfazer"); if (des) des.onclick = () => { rascunho = clonar(dados.config); desenhar(aba); };
    const sal = el.querySelector("#acfg-salvar"); if (sal) sal.onclick = async () => {
      sal.disabled = true; sal.textContent = "Salvando…";
      const st = el.querySelector("#acfg-st");
      try {
        const o = await api("config-salvar", { config: rascunho });
        dados.config = o.config; dados.alterado = o.alterado; rascunho = clonar(o.config);
        desenhar(aba);
        const st2 = raiz(aba).querySelector("#acfg-st"); if (st2) { st2.textContent = "Salvo. O app dos clientes passa a usar em até 1 minuto."; st2.className = "acfg-msg-salvo ok"; }
      } catch (e) { sal.disabled = false; sal.textContent = "Salvar"; if (st) { st.textContent = e.message; st.className = "acfg-msg-salvo erro"; } }
    };
  }

  async function ouvir(b) {
    if (player) { try { player.pause(); } catch (e) {} }
    const txt = b.textContent; b.disabled = true; b.textContent = "…";
    try {
      const interno = b.getAttribute("data-vg") === "interno";
      const o = interno ? await ouvirInterno(b.getAttribute("data-ouvir"))
        : await api("config-ouvir-voz", { voz: b.getAttribute("data-ouvir"), velocidade: rascunho.voz.velocidade, nome: rascunho.assistente.nome, apresentacao: rascunho.assistente.apresentacao });
      if (o.indisponivel) throw new Error("A voz da Azure ainda não está ligada na Vercel.");
      player = new Audio("data:" + (o.tipo || "audio/mpeg") + ";base64," + o.audio);
      await player.play();
    } catch (e) { alert(e.message); }
    b.disabled = false; b.textContent = txt;
  }

  // A voz do assistente interno é testada pela rota do Pergunte (com a frase dele), não pela do cliente.
  async function ouvirInterno(voz) {
    const r = await fetch("/api/pergunte", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "voz", vozTeste: voz, velocidade: rascunho.interno.velocidade, nome: rascunho.interno.nome }) });
    let j = {}; try { j = await r.json(); } catch (e) {}
    if (!r.ok) throw new Error(j.erro || "Não foi possível ouvir agora.");
    return j;
  }

  // Reduz para 256 px (quadrado, centralizado) e devolve data URL até ~300 KB.
  function reduzirImagem(f) {
    return new Promise((ok, falha) => {
      if (f.size > 8 * 1024 * 1024) return falha(new Error("Imagem muito grande (até 8 MB)."));
      const img = new Image();
      img.onload = () => {
        const L = 256, c = document.createElement("canvas"); c.width = c.height = L;
        const ctx = c.getContext("2d"), m = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, L, L);
        let u = c.toDataURL("image/png");
        if (u.length > 290 * 1024) u = c.toDataURL("image/jpeg", 0.85);
        URL.revokeObjectURL(img.src);
        u.length > 290 * 1024 ? falha(new Error("Não deu para reduzir a imagem. Tente outra.")) : ok(u);
      };
      img.onerror = () => falha(new Error("Não consegui abrir a imagem."));
      img.src = URL.createObjectURL(f);
    });
  }

  /* 13/12/2026: Uso e custos do Claude (interno + clientes), pela rota /api/pergunte (acao uso-ia, só administrador). */
  const brlF = (v) => "R$ " + (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const usdF = (v) => "US$ " + (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const isoSP = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
  const Uso = {
    per: "mes", dados: null, erro: "",
    periodo() {
      const h = isoSP(new Date()), [a, m] = h.split("-").map(Number);
      if (this.per === "mesant") { const pa = m === 1 ? a - 1 : a, pm = m === 1 ? 12 : m - 1; const ult = new Date(pa, pm, 0).getDate(); return { de: `${pa}-${String(pm).padStart(2, "0")}-01`, ate: `${pa}-${String(pm).padStart(2, "0")}-${ult}` }; }
      if (this.per === "90") return { de: isoSP(new Date(Date.now() - 89 * 864e5)), ate: h };
      if (this.per === "ano") return { de: a + "-01-01", ate: h };
      return { de: h.slice(0, 8) + "01", ate: h };
    },
    async pintar(el) {
      this.el = el;
      el.innerHTML = `${barraAbas("app-cli-uso")}<div class="crm-card acfg">${cabecalho("app-cli-uso", false)}<div class="acfg-corpo" id="iu-corpo"><div class="ml-load"><div class="loading-spinner"></div><span>Somando o uso…</span></div></div></div>`;
      ligarAbas(el);
      try {
        const r = await fetch("/api/pergunte", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({ acao: "uso-ia" }, this.periodo())) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.erro || "Falha " + r.status);
        this.dados = j; this.erro = "";
      } catch (e) { this.dados = null; this.erro = e.message; }
      this.corpo();
    },
    corpo() {
      const c = this.el && this.el.querySelector("#iu-corpo"); if (!c) return;
      const per = [["mes", "Este mês"], ["mesant", "Mês passado"], ["90", "Últimos 90 dias"], ["ano", "Este ano"]];
      const chips = `<div class="iu-per">${per.map(([k, n]) => `<button type="button" class="rm-chip${this.per === k ? " on" : ""}" data-iuper="${k}">${n}</button>`).join("")}</div>`;
      if (!this.dados) { c.innerHTML = chips + `<div class="acfg-aviso">${esc(this.erro || "Sem dados.")}</div>`; return this.ligar(c); }
      const d = this.dados, I = d.interno, C = d.clientes, O = d.outros || { usd: 0, chamadas: 0, origens: [], dias: [] }, dol = d.dolar;
      const real = (usd) => (dol ? " · " + brlF(usd * dol.valor) : "");
      const kpi = (rot, val, sub, cls) => `<div class="iu-kpi ${cls || ""}"><small>${rot}</small><b>${val}</b><span>${sub}</span></div>`;
      const barras = (L, chave) => { const mx = Math.max(1, ...L.map((x) => x[chave])); return L.map((x) => `<div class="iu-bar"><span title="${esc(x.nome)}">${esc(x.nome)}</span><i style="width:${Math.max(4, Math.round((x[chave] / mx) * 120))}px"></i><b>${x[chave]}</b></div>`).join("") || `<p class="iu-nota">Nada no período.</p>`; };
      const dias = {}; I.dias.forEach((x) => { (dias[x.dia] = dias[x.dia] || { n: 0, c: 0 }).n += x.usd; }); C.dias.forEach((x) => { (dias[x.dia] = dias[x.dia] || { n: 0, c: 0 }).c += x.usd; }); O.dias.forEach((x) => { (dias[x.dia] = dias[x.dia] || { n: 0, c: 0 }).o = ((dias[x.dia].o) || 0) + x.usd; });
      const ks = Object.keys(dias).sort(), mx = Math.max(0.0001, ...ks.map((k) => dias[k].n + dias[k].c + (dias[k].o || 0)));
      const tab = (cab, linhas) => `<div class="table-responsive"><table class="cc-table"><thead><tr>${cab.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${linhas || `<tr><td colspan="${cab.length}" class="rm-vazio">Nada no período.</td></tr>`}</tbody></table></div>`;
      // 14/12/2026: tela organizada: resumo numa linha, gasto por dia na largura toda e o detalhe em abas.
      const tot = d.totalUsd || 0, pcT = (v) => (tot ? Math.round((v / tot) * 100) + "% do total" : "");
      const testes = C.testes.usd + I.aprender.usd;
      const tabC = (cols, cab, linhas) => `<div class="cc-scroll"><table class="cc-table"><colgroup>${cols.map((w) => `<col style="width:${w}%">`).join("")}</colgroup><thead><tr>${cab.map((h) => `<th${/^(Perguntas|Mensagens|Custo|Vezes|Chamadas|%)/.test(h) ? ' class="is-right"' : ""}>${h}</th>`).join("")}</tr></thead><tbody>${linhas || `<tr><td colspan="${cab.length}" class="rm-vazio">Nada no período.</td></tr>`}</tbody></table></div>`;
      const ell = (t) => `<div class="iu-ell" title="${esc(t)}">${esc(t)}</div>`;
      const somaN = ks.reduce((s, k) => s + dias[k].n, 0), somaC = ks.reduce((s, k) => s + dias[k].c, 0), somaO = ks.reduce((s, k) => s + (dias[k].o || 0), 0);
      const graf = ks.length ? `<div class="iu-dias2">${ks.map((k) => { const v = dias[k].n + dias[k].c + (dias[k].o || 0);
          return `<div class="iu-dia2" title="${esc(dataBr(k))}: interno ${usdF(dias[k].n)} · clientes ${usdF(dias[k].c)} · outras telas ${usdF(dias[k].o || 0)}"><span class="iu-dia-v">${v >= mx * 0.999 ? usdF(v) : ""}</span><div class="iu-dia-c"><i class="n" style="height:${(dias[k].n / mx) * 100}%"></i><i class="c" style="height:${(dias[k].c / mx) * 100}%"></i><i class="o" style="height:${((dias[k].o || 0) / mx) * 100}%"></i></div><small>${esc(String(k).slice(8, 10) + "/" + String(k).slice(5, 7))}</small></div>`; }).join("")}</div>`
        : `<p class="iu-nota">Nada no período.</p>`;
      const abas = [["interno", "🧑‍💼 Assistente interno"], ["clientes", "🙋 Assistente dos clientes"], ["outras", "🛰️ Outras telas"], ["modelos", "🧠 Modelos"]];
      const aba = abas.some((a) => a[0] === this.aba) ? this.aba : "interno";
      const custoPc = (v, base) => (base ? (v / base * 100).toFixed(0) + "%" : "");
      let conteudo = "";
      if (aba === "interno") conteudo = `${I.semResposta ? `<div class="iu-selo">⚠️ ${I.semResposta} pergunta(s) sem resposta no período: vão para o Israel e, sem nada mapeado, para o Roadmap.</div>` : ""}
        <div class="iu-g2"><div><h5>Quem mais pergunta</h5>${tabC([46, 18, 18, 18], ["Colaborador", "Perguntas", "Custo", "% custo"], I.topPessoas.map((p) => `<tr><td>${ell(p.nome || p.email)}</td><td class="is-right">${p.n}</td><td class="is-right">${usdF(p.usd)}</td><td class="is-right">${custoPc(p.usd, I.usd)}</td></tr>`).join(""))}</div>
          <div><h5>Assuntos mais citados</h5>${barras(I.assuntos, "n")}${this.degrausHtml(I.degraus)}</div></div>
        <h5>Perguntas mais feitas</h5>${tabC([85, 15], ["Pergunta", "Vezes"], I.topPerguntas.map((q) => `<tr><td style="white-space:normal">${esc(q.pergunta)}${q.semResposta ? ` <small class="rm-orig">${q.semResposta} sem resposta</small>` : ""}</td><td class="is-right">${q.n}</td></tr>`).join(""))}`;
      else if (aba === "clientes") conteudo = `<div class="iu-selo iu-selo-info">🎤 ${C.porVoz} mensagem(ns) por voz · testes da equipe (prévia e simulador) ficam fora dos clientes.</div>
        <div class="iu-g2"><div><h5>Clientes que mais conversam</h5>${tabC([34, 22, 14, 14, 16], ["Cliente", "CPF/CNPJ", "Mensagens", "Custo", "Última"], C.topClientes.map((x) => `<tr><td>${ell(x.nome || "—")}</td><td>${esc(x.doc)}</td><td class="is-right">${x.n}</td><td class="is-right">${usdF(x.usd)}</td><td>${esc(dataBr(String(x.ultima).slice(0, 10)))}</td></tr>`).join(""))}</div>
          <div><h5>Assuntos mais citados</h5>${barras(C.assuntos, "n")}${this.degrausHtml(C.degraus)}</div></div>`;
      else if (aba === "outras") conteudo = `${tabC([60, 20, 20], ["Onde", "Chamadas", "Custo"], O.origens.map((x) => `<tr><td>${ell(x.nome)}</td><td class="is-right">${x.n}</td><td class="is-right">${usdF(x.usd)}</td></tr>`).join(""))}
        <p class="iu-nota">Contado a partir de 14/12/2026. Antes disso, o satélite somou cerca de US$ 2,47 (Financiamentos em potencial), sem data por dia.</p>`;
      else conteudo = this.blocoModelos(d.modelos || []);
      c.innerHTML = `<div class="iu">
        <div class="iu-topo">${chips}<span class="iu-nota">${esc(dataBr(d.de))} a ${esc(dataBr(d.ate))}${dol ? " · dólar do BC " + brlF(dol.valor) : ""}</span></div>
        <div class="iu-kpis2">
          ${kpi("Total gasto com o Claude", usdF(tot), (d.totalBrl != null ? "≈ " + brlF(d.totalBrl) : "") , "tot")}
          ${kpi("🧑‍💼 Assistente interno", usdF(I.usd), I.perguntas + " perguntas · " + I.pessoas + " pessoas<br>" + pcT(I.usd))}
          ${kpi("🙋 Assistente dos clientes", usdF(C.usd), C.conversas + " mensagens · " + C.clientes + " clientes<br>" + pcT(C.usd))}
          ${kpi("🧪 Testes e aprendizado", usdF(testes), C.testes.n + " testes · " + I.aprender.n + " explicações<br>" + pcT(testes))}
          ${kpi("🛰️ Outras telas", usdF(O.usd), O.chamadas + " chamadas<br>" + pcT(O.usd))}
        </div>
        <div class="iu-graf"><div class="iu-graf-h"><h5>Gasto por dia (US$)</h5><div class="iu-leg"><span><i style="background:#1b8253"></i>Interno ${usdF(somaN)}</span><span><i style="background:#0ea5e9"></i>Clientes ${usdF(somaC)}</span><span><i style="background:#f59e0b"></i>Outras telas ${usdF(somaO)}</span></div></div>${graf}</div>
        <div class="iu-abas">${abas.map(([k, n]) => `<button type="button" class="iu-aba${aba === k ? " on" : ""}" data-iuaba="${k}">${n}</button>`).join("")}</div>
        <div class="iu-conteudo">${conteudo}</div>
        <p class="iu-nota">${esc(d.precos)}${dol ? " Dólar do BC de " + esc(dol.data) + ": " + brlF(dol.valor) + "." : " Sem a cotação do dólar agora: valores só em dólar."}</p>
      </div>`;
      this.ligar(c);
    },
    ligar(c) {
      c.querySelectorAll("[data-iuper]").forEach((b) => { b.onclick = () => { this.per = b.getAttribute("data-iuper"); this.pintar(this.el); }; });
      c.querySelectorAll("[data-iuaba]").forEach((b) => { b.onclick = () => { this.aba = b.getAttribute("data-iuaba"); this.corpo(); }; });
      this.ligarModelos(c);
    },
    // 14/12/2026: quem respondeu (o último degrau de cada mensagem) e quantas o Haiku resolveu com o que foi aprendido.
    degrausHtml(g) {
      if (!g) return "";
      const t = (g.h || 0) + (g.s || 0) + (g.o || 0);
      if (!t) return `<p class="iu-nota">Quem respondeu (Haiku / Sonnet / Opus) começa a contar a partir de 14/12/2026.</p>`;
      const pc = (n) => Math.round((n / t) * 100);
      return `<h5>Quem respondeu</h5><div class="iu-degr"><i class="h" style="width:${pc(g.h)}%"></i><i class="s" style="width:${pc(g.s)}%"></i><i class="o" style="width:${pc(g.o)}%"></i></div>
        <p class="iu-nota" style="margin-top:4px"><b>Haiku ${pc(g.h)}%</b> · Sonnet ${pc(g.s)}% · Opus ${pc(g.o)}% de ${t} resposta(s) · ${g.rc || 0} com o que os assistentes aprenderam.</p>`;
    },
    // 14/12/2026: Modelo por tarefa (Haiku / Sonnet / Opus). Todo administrador vê; só o ADMINISTRADOR PRINCIPAL muda.
    mod: null, modRasc: null, modMsg: "",
    nomeModelo(id) { const M = (this.mod && this.mod.modelos) || {}; const k = Object.keys(M).find((x) => M[x].id === String(id || "").replace(/-\d{8}$/, "")); return k ? M[k].nome : String(id || "—"); },
    blocoModelos(gastos) {
      const m = this.mod;
      const tabGasto = gastos.length ? `<div class="iu-mods">${gastos.map((x) => `<div class="iu-mod"><b>${esc(this.nomeModelo(x.modelo))}</b><span>${x.n} chamadas · ${usdF(x.usd)}</span></div>`).join("")}</div>`
        : `<p class="iu-nota">O gasto por modelo começa a contar a partir de 14/12/2026.</p>`;
      if (!m) return `<div class="iu-col" id="iu-modelos"><h4>🧠 Modelo por tarefa</h4>${tabGasto}<div class="ml-load"><div class="loading-spinner"></div><span>Lendo a escolha de cada tarefa…</span></div></div>`;
      const M = m.modelos, R = this.modRasc;
      const op = (t) => Object.keys(M).map((k) => `<option value="${k}"${(R[t] || m.tarefas[t].padrao) === k ? " selected" : ""}>${esc(M[k].nome)}${m.tarefas[t].padrao === k ? " (padrão)" : ""} · US$ ${String(M[k].in).replace(".", ",")} / ${String(M[k].out).replace(".", ",")}</option>`).join("");
      const grupos = {}; Object.keys(m.tarefas).forEach((t) => { (grupos[m.tarefas[t].grupo] = grupos[m.tarefas[t].grupo] || []).push(t); });
      const mudou = Object.keys(m.tarefas).some((t) => (R[t] || m.tarefas[t].padrao) !== ((m.config.tarefas || {})[t] || m.tarefas[t].padrao));
      const cfg = m.config || {};
      return `<div class="iu-col" id="iu-modelos"><h4>🧠 Modelo por tarefa</h4>
        <p class="iu-nota" style="margin-top:0">O crédito pré-pago é um só e vale para os três modelos; cada chamada desconta pelo preço do modelo usado (o Haiku é cerca de 40× mais barato que o Opus; o Sonnet custa a metade). Nos dois assistentes, cada mensagem começa no modelo escolhido abaixo e, se ele não tiver certeza, passa sozinha ao próximo (Haiku → Sonnet → Opus), com as mesmas diretrizes e sem a pessoa perceber. Só o Opus pode dizer que não sabe.</p>
        ${tabGasto}
        ${Object.keys(grupos).map((g) => `<h5>${esc(g)}</h5><div class="table-responsive"><table class="cc-table"><colgroup><col style="width:60%"><col style="width:40%"></colgroup><thead><tr><th>Tarefa</th><th>${/^Assistente/.test(g) ? "Começa em" : "Modelo"}</th></tr></thead><tbody>${grupos[g].map((t) => `<tr><td style="white-space:normal">${esc(m.tarefas[t].nome)}</td><td><select class="form-control" data-iumod="${t}"${m.podeEditar ? "" : " disabled"}>${op(t)}</select></td></tr>`).join("")}</tbody></table></div>`).join("")}
        <div class="iu-mod-barra">${m.podeEditar
          ? `<button type="button" class="btn btn-success" id="iu-mod-salvar"${mudou ? "" : " disabled"}>Salvar modelos</button><button type="button" class="btn btn-outline" id="iu-mod-padrao">Voltar ao padrão</button>`
          : `<span class="iu-nota">Só o ADMINISTRADOR PRINCIPAL muda o modelo de cada tarefa.</span>`}
          ${this.modMsg ? `<span class="iu-nota">${esc(this.modMsg)}</span>` : (cfg.em ? `<span class="iu-nota">Última alteração: ${esc(dataBr(String(cfg.em).slice(0, 10)))}${cfg.por ? " por " + esc(cfg.por) : ""}.</span>` : "")}</div>
      </div>`;
    },
    async ligarModelos(c) {
      if (!this.mod) {
        try {
          const r = await fetch("/api/pergunte", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "modelos-ler" }) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(j.erro || "Falha " + r.status);
          this.mod = j; this.modRasc = Object.assign({}, (j.config && j.config.tarefas) || {});
        } catch (e) { const b = c.querySelector("#iu-modelos .ml-load"); if (b) b.outerHTML = `<div class="acfg-aviso">${esc(e.message)}</div>`; return; }
        return this.repintarModelos();
      }
      const box = c.querySelector("#iu-modelos"); if (!box) return;
      box.querySelectorAll("[data-iumod]").forEach((s) => { s.onchange = () => { this.modRasc[s.getAttribute("data-iumod")] = s.value; this.modMsg = ""; this.repintarModelos(); }; });
      const pd = box.querySelector("#iu-mod-padrao"); if (pd) pd.onclick = () => { this.modRasc = {}; this.modMsg = ""; this.repintarModelos(); };
      const sv = box.querySelector("#iu-mod-salvar");
      if (sv) sv.onclick = async () => {
        sv.disabled = true; sv.textContent = "Salvando…";
        try {
          const r = await fetch("/api/pergunte", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao: "modelos-salvar", config: this.modRasc }) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(j.erro || "Falha " + r.status);
          this.mod.config = j.config; this.modRasc = Object.assign({}, j.config.tarefas || {}); this.modMsg = "Salvo. Vale para as próximas chamadas em até 5 minutos.";
        } catch (e) { this.modMsg = "Não salvou: " + e.message; }
        this.repintarModelos();
      };
    },
    repintarModelos() {
      const c = this.el && this.el.querySelector("#iu-corpo"); const box = c && c.querySelector("#iu-modelos"); if (!box) return;
      box.outerHTML = this.blocoModelos((this.dados && this.dados.modelos) || []);
      this.ligarModelos(c);
    }
  };
  const dataBr = (iso) => { const p = String(iso || "").slice(0, 10).split("-"); return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : ""; };

  document.addEventListener("tabChanged", (e) => {
    if (e.detail === "app-cli-voz" && typeof window.switchTab === "function") return window.switchTab("app-cli-assistente");
    if (ABAS[e.detail]) abrir(e.detail);
    else if (e.detail === "app-cli-base-conhecimento") pintarBarraBase();
  });
  window.AppClienteConfig = { abrir, _recarregar: () => { dados = null; } };
})();
