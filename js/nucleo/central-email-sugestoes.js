/* Central de e-mail: biblioteca de sugestões de texto, sem IA e sem custo.
   Cada sugestão é montada com partes por tom (abertura, pedido, fechamento, assinatura) e partes pela situação
   da tag (o racional da tag na Fila). As combinações passam de centenas por tag e tom; "Outra sugestão" nunca
   repete uma já mostrada na janela. Os textos usam só as variáveis do template; {R} vira a data de retorno.
   Trechos entre **asteriscos** saem em negrito no e-mail. */
(function () {
  "use strict";

  // Tons pedidos em 27/11/2026: cobrança com boas-vindas, lembrete, atraso contumaz e jurídico de fácil entendimento.
  const TONS = [
    { id: "boasvindas", nome: "Cobrança com boas-vindas" },
    { id: "lembrete", nome: "Lembrete" },
    { id: "contumaz", nome: "Atraso contumaz" },
    { id: "juridico", nome: "Jurídico" },
    // 03/12/2026: dez tons jurídicos (e-mails de NEX pela WeSend e réguas de pré-jurídico). Linguagem formal,
    // sempre com a ressalva de "se já pagou, desconsidere" e sem prometer medida que a empresa não adota.
    { id: "jur_notificacao", nome: "Notificação formal", grupo: "juridico", dica: "Comunica formalmente a pendência e anexa a notificação" },
    { id: "jur_mora", nome: "Constituição em mora", grupo: "juridico", dica: "Lei 6.766/79, art. 32: prazo de 30 dias para purgar a mora" },
    { id: "jur_ultimo", nome: "Último aviso", grupo: "juridico", dica: "Última oportunidade antes do encaminhamento ao jurídico" },
    { id: "jur_prazo", nome: "Prazo para regularizar", grupo: "juridico", dica: "Dá um prazo claro para a regularização" },
    { id: "jur_acordo", nome: "Proposta de acordo", grupo: "juridico", dica: "Convida a negociar antes de qualquer medida" },
    { id: "jur_entrada", nome: "Entrada em aberto", grupo: "juridico", dica: "Entrada ou sinal não pago" },
    { id: "jur_reincidente", nome: "Reincidência", grupo: "juridico", dica: "Atrasos repetidos ou acordo descumprido" },
    { id: "jur_rescisao", nome: "Risco de rescisão", grupo: "juridico", dica: "Informa a possibilidade de rescisão prevista no contrato" },
    { id: "jur_compradores", nome: "Aos compradores", grupo: "juridico", dica: "Dirigido a todos os compradores do contrato" },
    { id: "jur_cordial", nome: "Firme e cordial", grupo: "juridico", dica: "Formal, mas com tom de conciliação" }
  ];

  // Partes de cada tom. {R} = "até {{retorno:N}}" (ou "nos próximos dias" sem data de retorno).
  const TOM = {
    // Reaproximação (27/11/2026): sem entusiasmo; pergunta se o boleto está chegando, se há dificuldade, e oferece ajuda.
    boasvindas: {
      abertura: [
        "{{saudacao}}, {{primeiro_nome}}. Tudo bem?",
        "{{saudacao}}, {{primeiro_nome}}. Estamos passando para saber como você está.",
        "Olá, {{primeiro_nome}}. {{saudacao}}! Queremos saber se está tudo certo com os pagamentos do seu lote {{unidade}}.",
        "{{saudacao}}, {{primeiro_nome}}. Gostaríamos de retomar o contato sobre o seu lote no {{empreendimento}}.",
        "{{saudacao}}, {{primeiro_nome}}. Somos da equipe Moura Leite e queremos ajudar com os pagamentos do seu lote."
      ],
      pedido: [
        "Os boletos estão chegando no seu e-mail? Se não estiverem, responda {R} que enviamos de novo.",
        "Se estiver com alguma dificuldade com os boletos ou com o pagamento, responda {R} e buscamos juntos uma solução.",
        "Pode ser que o boleto não tenha chegado. Responda {R} e conferimos o seu e-mail de cadastro e enviamos a 2ª via.",
        "Se o pagamento já foi feito, pode desconsiderar. Se não, responda {R} que ajudamos com o boleto.",
        "Queremos entender o que aconteceu. Responda {R} e conversamos sobre a melhor forma de pagamento para você.",
        "Se preferir, responda {R} com o melhor telefone e horário para falarmos com você."
      ],
      fechamento: ["Conte com a gente,", "Um abraço,", "Estamos à disposição,", "Atenciosamente,"],
      assinatura: ["Equipe Moura Leite", "Equipe de Relacionamento Moura Leite"]
    },
    lembrete: {
      abertura: [
        "{{saudacao}}, {{primeiro_nome}}. Passando para um lembrete rápido.",
        "{{saudacao}}, {{primeiro_nome}}! Só um lembrete amigável.",
        "Olá, {{primeiro_nome}}. {{saudacao}}! Um lembrete sobre o seu lote {{unidade}}.",
        "{{saudacao}}, {{primeiro_nome}}. Tudo bem? Um aviso breve.",
        "Oi, {{primeiro_nome}}, {{saudacao}}! Talvez tenha passado despercebido."
      ],
      pedido: [
        "Se já pagou, pode desconsiderar. Se não, responda {R} e enviamos a 2ª via.",
        "Para receber o boleto atualizado, é só responder este e-mail {R}.",
        "Qualquer dúvida, responda por aqui {R}.",
        "Assim que puder, regularize ou responda {R} para combinarmos.",
        "Responda esta mensagem {R} e ajudamos com o pagamento.",
        "Fica o lembrete: responda {R} e resolvemos de forma simples."
      ],
      fechamento: ["Obrigado!", "Um abraço,", "Até breve,", "Atenciosamente,"],
      assinatura: ["Equipe de Cobrança Moura Leite", "Equipe Moura Leite"]
    },
    // Firme, sem ser agressivo (27/11/2026): diz com clareza que o atraso se repete e pede retorno com data,
    // sem cobrança insistente ("sem falta", "não deixe para depois") e sem citar tentativas anteriores.
    contumaz: {
      abertura: [
        "{{saudacao}}, {{primeiro_nome}}.",
        "{{saudacao}}, {{primeiro_nome}}. Escrevemos sobre o seu contrato.",
        "{{saudacao}}, {{primeiro_nome}}. Precisamos tratar da situação do seu contrato.",
        "{{saudacao}}, {{nome}}. Voltamos a falar sobre o seu contrato."
      ],
      reforco: [
        "Os atrasos têm se repetido e precisamos combinar uma solução definitiva.",
        "Para o contrato ficar em dia, precisamos definir com você como regularizar."
      ],
      pedido: [
        "Pedimos o seu retorno **{R}** para regularizar.",
        "Contamos com a regularização ou com uma proposta sua **{R}**.",
        "Responda este e-mail **{R}** para combinarmos como o contrato fica em dia.",
        "Regularize ou responda **{R}**; estamos à disposição para combinar a melhor forma.",
        "Seu retorno **{R}** é importante para mantermos o contrato regular."
      ],
      fechamento: ["Atenciosamente,", "Aguardamos seu retorno.", "Contamos com você."],
      assinatura: ["Departamento de Cobrança · Moura Leite", "Equipe de Cobrança Moura Leite"]
    },
    // Linguagem jurídica, mas fácil de entender: cita o contrato e as consequências em palavras simples.
    juridico: {
      abertura: [
        "Prezado(a) {{nome}},",
        "{{saudacao}}, Sr(a). {{nome}}.",
        "Prezado(a) {{primeiro_nome}}, {{saudacao}}.",
        "Prezado(a) cliente {{nome}},"
      ],
      reforco: [
        "Pelo contrato assinado, o atraso gera multa e juros e permite à empresa adotar as medidas previstas nele.",
        "Em palavras simples: enquanto houver valor em aberto, o contrato não está sendo cumprido."
      ],
      pedido: [
        "Para evitar as medidas previstas em contrato, solicitamos a regularização ou o contato por este e-mail **{R}**.",
        "Solicitamos seu retorno **{R}**. Caso o pagamento já tenha sido feito, desconsidere esta mensagem.",
        "Pedimos que responda **{R}** para tratarmos da regularização de forma amigável.",
        "Ainda é possível resolver de forma amigável: responda este e-mail **{R}**."
      ],
      fechamento: ["Atenciosamente,", "Respeitosamente,", "Cordialmente,"],
      assinatura: ["Departamento de Cobrança · Moura Leite", "Moura Leite · Cobrança"]
    },

    /* ---------- 10 tons jurídicos (03/12/2026) ----------
       ressalva: frase fixa antes do fechamento (sempre "se já pagou, desconsidere"). */
    jur_notificacao: {
      abertura: [
        "Prezado(a) Sr(a). {{nome}},",
        "Ao(À) Sr(a). {{nome}},",
        "Prezado(a) Sr(a). {{nome}}, {{saudacao}}.",
        "Ilmo(a). Sr(a). {{nome}},"
      ],
      reforco: [
        "Por meio desta, notificamos formalmente V.Sa. sobre a pendência acima, referente ao contrato {{titulo}}.",
        "Esta comunicação tem caráter de notificação formal, nos termos do contrato firmado entre as partes.",
        "Encaminhamos, em anexo, a notificação extrajudicial referente a esta pendência."
      ],
      pedido: [
        "Solicitamos a regularização ou o contato por este e-mail **{R}**.",
        "Pedimos que V.Sa. regularize a situação ou entre em contato **{R}**, para tratarmos da melhor forma de pagamento.",
        "Requeremos a regularização do débito **{R}**. Estamos à disposição para esclarecimentos.",
        "Para tratar do assunto, responda este e-mail **{R}**."
      ],
      ressalva: [
        "Caso o pagamento já tenha sido efetuado, pedimos que desconsidere esta notificação.",
        "Se o débito já foi quitado, por favor desconsidere esta comunicação e, se possível, envie o comprovante em resposta."
      ],
      fechamento: ["Atenciosamente,", "Respeitosamente,"],
      assinatura: ["Moura Leite · Departamento Jurídico-Financeiro", "Moura Leite · Cobrança"]
    },
    jur_mora: {
      abertura: [
        "Prezado(a) Sr(a). {{nome}},",
        "Ao(À) Sr(a). {{nome}}, adquirente do lote {{unidade}},",
        "Ilmo(a). Sr(a). {{nome}},"
      ],
      reforco: [
        "Nos termos do art. 32 da Lei nº 6.766/79, fica V.Sa. constituído(a) em mora, com o prazo de 30 (trinta) dias, a contar do recebimento desta, para purgá-la.",
        "Conforme o art. 32 da Lei nº 6.766/79, esta notificação constitui V.Sa. em mora, abrindo o prazo legal de 30 (trinta) dias para o pagamento das prestações vencidas e dos encargos.",
        "Em atenção à Lei nº 6.766/79 (art. 32), V.Sa. dispõe de 30 (trinta) dias, contados do recebimento desta notificação, para regularizar o débito."
      ],
      pedido: [
        "Para a purgação da mora ou para negociar o débito, entre em contato por este e-mail **{R}**.",
        "Solicitamos o pagamento ou o contato para negociação dentro do prazo legal. Primeiro retorno esperado **{R}**.",
        "Recomendamos o contato **{R}** para recebermos o pagamento ou formalizarmos um acordo dentro do prazo."
      ],
      ressalva: [
        "Caso o pagamento já tenha sido efetuado, pedimos que desconsidere esta notificação.",
        "Se já houve o pagamento, desconsidere esta comunicação e, se possível, envie o comprovante em resposta."
      ],
      fechamento: ["Atenciosamente,", "Respeitosamente,"],
      assinatura: ["Moura Leite · Departamento Jurídico-Financeiro", "Moura Leite Empreendimentos"]
    },
    jur_ultimo: {
      abertura: [
        "Prezado(a) Sr(a). {{nome}},",
        "Sr(a). {{nome}}, {{saudacao}}.",
        "Prezado(a) {{nome}},"
      ],
      reforco: [
        "Esta é a última oportunidade de regularização diretamente com a nossa equipe de cobrança, antes do encaminhamento do caso ao jurídico.",
        "Não havendo regularização, o contrato será encaminhado ao departamento jurídico para as providências previstas em contrato.",
        "Esgotadas as tentativas de solução amigável, o caso seguirá para análise jurídica."
      ],
      pedido: [
        "Pedimos o seu retorno **{R}**, para resolvermos de forma amigável.",
        "Ainda é possível negociar: responda este e-mail **{R}**.",
        "Regularize ou entre em contato **{R}**, para evitar o encaminhamento ao jurídico."
      ],
      ressalva: [
        "Se o pagamento já foi feito, desconsidere este aviso.",
        "Caso já tenha regularizado, pedimos que desconsidere esta mensagem."
      ],
      fechamento: ["Atenciosamente,", "Respeitosamente,"],
      assinatura: ["Departamento de Cobrança · Moura Leite", "Moura Leite · Cobrança"]
    },
    jur_prazo: {
      abertura: [
        "Prezado(a) Sr(a). {{nome}},",
        "{{saudacao}}, Sr(a). {{nome}}.",
        "Prezado(a) {{primeiro_nome}},"
      ],
      reforco: [
        "Para que o contrato volte à normalidade, é necessária a regularização dentro do prazo indicado abaixo.",
        "Concedemos prazo para a regularização, conforme as condições do contrato."
      ],
      pedido: [
        "O prazo para regularizar ou entrar em contato é **{R}**.",
        "Pedimos a regularização **{R}**. Após essa data, o caso seguirá os procedimentos previstos em contrato.",
        "Solicitamos o pagamento ou uma proposta de acordo **{R}**.",
        "Aguardamos o seu contato **{R}** para combinarmos a regularização."
      ],
      ressalva: [
        "Caso o pagamento já tenha sido efetuado, desconsidere esta mensagem.",
        "Se já regularizou, por favor desconsidere este e-mail."
      ],
      fechamento: ["Atenciosamente,", "Cordialmente,"],
      assinatura: ["Departamento de Cobrança · Moura Leite", "Equipe de Cobrança Moura Leite"]
    },
    jur_acordo: {
      abertura: [
        "Prezado(a) Sr(a). {{nome}},",
        "{{saudacao}}, Sr(a). {{nome}}.",
        "Prezado(a) {{primeiro_nome}}, {{saudacao}}."
      ],
      reforco: [
        "Antes de qualquer medida prevista em contrato, queremos oferecer a possibilidade de um acordo.",
        "A Moura Leite tem interesse em resolver a pendência de forma amigável, com condições de pagamento adequadas."
      ],
      pedido: [
        "Responda este e-mail **{R}** para recebermos a sua proposta de acordo.",
        "Entre em contato **{R}** e apresentamos as condições disponíveis para regularização.",
        "Para formalizar um acordo, pedimos o seu retorno **{R}**."
      ],
      ressalva: [
        "Caso o pagamento já tenha sido efetuado, desconsidere esta mensagem.",
        "Se já houve o pagamento, pedimos que desconsidere este e-mail."
      ],
      fechamento: ["Atenciosamente,", "Cordialmente,", "Aguardamos o seu contato."],
      assinatura: ["Departamento de Cobrança · Moura Leite", "Moura Leite · Negociação"]
    },
    jur_entrada: {
      abertura: [
        "Prezado(a) Sr(a). {{nome}},",
        "{{saudacao}}, Sr(a). {{nome}}.",
        "Prezado(a) {{primeiro_nome}},"
      ],
      reforco: [
        "Nos termos do contrato, o pagamento da entrada é condição para a continuidade do negócio.",
        "Sem a quitação da entrada, o contrato não produz todos os seus efeitos e pode ser desfeito, conforme as condições assinadas."
      ],
      pedido: [
        "Solicitamos a quitação da entrada ou o contato **{R}**.",
        "Pedimos que regularize a entrada **{R}**, para darmos sequência ao contrato.",
        "Se houver dificuldade, responda **{R}** e verificamos as alternativas."
      ],
      ressalva: [
        "Caso o pagamento já tenha sido efetuado, desconsidere esta mensagem.",
        "Se a entrada já foi paga, pedimos que desconsidere este e-mail e, se possível, envie o comprovante."
      ],
      fechamento: ["Atenciosamente,", "Cordialmente,"],
      assinatura: ["Departamento de Cobrança · Moura Leite", "Moura Leite · Cobrança"]
    },
    jur_reincidente: {
      abertura: [
        "Prezado(a) Sr(a). {{nome}},",
        "Sr(a). {{nome}}, {{saudacao}}.",
        "Prezado(a) {{nome}},"
      ],
      reforco: [
        "Registramos que o atraso no pagamento tem se repetido, em desacordo com o que foi contratado.",
        "O histórico do contrato mostra atrasos recorrentes, o que exige uma solução definitiva.",
        "O descumprimento reiterado das obrigações contratuais pode levar às medidas previstas no contrato."
      ],
      pedido: [
        "Pedimos a regularização e o seu contato **{R}**, para definirmos como manter o contrato em dia.",
        "Solicitamos o pagamento ou uma proposta formal **{R}**.",
        "Responda este e-mail **{R}** para tratarmos da regularização."
      ],
      ressalva: [
        "Caso o pagamento já tenha sido efetuado, desconsidere esta mensagem.",
        "Se já regularizou, por favor desconsidere este e-mail."
      ],
      fechamento: ["Atenciosamente,", "Respeitosamente,"],
      assinatura: ["Departamento de Cobrança · Moura Leite", "Moura Leite · Cobrança"]
    },
    jur_rescisao: {
      abertura: [
        "Prezado(a) Sr(a). {{nome}},",
        "Ao(À) Sr(a). {{nome}},",
        "Ilmo(a). Sr(a). {{nome}},"
      ],
      reforco: [
        "O contrato prevê que o inadimplemento pode levar à sua rescisão, nas condições ali estabelecidas.",
        "Persistindo o atraso, a empresa poderá adotar as providências para a rescisão do contrato, conforme as cláusulas contratuais e a legislação aplicável.",
        "Informamos que a manutenção do débito pode resultar na rescisão do contrato, nos termos pactuados."
      ],
      pedido: [
        "Para evitar essa medida, solicitamos a regularização ou o contato **{R}**.",
        "Ainda é possível manter o contrato: responda este e-mail **{R}**.",
        "Pedimos o seu retorno **{R}** para tratarmos da regularização."
      ],
      ressalva: [
        "Caso o pagamento já tenha sido efetuado, desconsidere esta comunicação.",
        "Se o débito já foi quitado, pedimos que desconsidere este e-mail e, se possível, envie o comprovante."
      ],
      fechamento: ["Atenciosamente,", "Respeitosamente,"],
      assinatura: ["Moura Leite · Departamento Jurídico-Financeiro", "Moura Leite Empreendimentos"]
    },
    jur_compradores: {
      abertura: [
        "Prezados(as) compradores(as) do lote {{unidade}},",
        "Prezado(a) Sr(a). {{nome}} e demais compradores do contrato {{titulo}},",
        "Aos compradores do lote {{unidade}}, no {{empreendimento}},"
      ],
      reforco: [
        "Esta comunicação é dirigida a todos os compradores que constam no contrato, pois a responsabilidade pelos pagamentos é de todos.",
        "Pedimos que esta mensagem seja compartilhada com os demais compradores do contrato."
      ],
      pedido: [
        "Solicitamos a regularização ou o contato de um dos compradores **{R}**.",
        "Pedimos que um dos compradores responda este e-mail **{R}** para tratarmos da regularização.",
        "Aguardamos o retorno **{R}**."
      ],
      ressalva: [
        "Caso o pagamento já tenha sido efetuado, desconsiderem esta mensagem.",
        "Se o débito já foi quitado, pedimos que desconsiderem este e-mail."
      ],
      fechamento: ["Atenciosamente,", "Respeitosamente,"],
      assinatura: ["Departamento de Cobrança · Moura Leite", "Moura Leite · Cobrança"]
    },
    jur_cordial: {
      abertura: [
        "Prezado(a) Sr(a). {{nome}}, {{saudacao}}.",
        "{{saudacao}}, {{primeiro_nome}}.",
        "Prezado(a) {{primeiro_nome}},"
      ],
      reforco: [
        "Sabemos que imprevistos acontecem, mas precisamos regularizar o contrato para evitar as medidas previstas nele.",
        "Nosso objetivo é resolver de forma amigável, mas o contrato precisa voltar a ficar em dia."
      ],
      pedido: [
        "Conte com a gente: responda **{R}** e encontramos juntos a melhor forma de regularizar.",
        "Pedimos o seu retorno **{R}**; estamos à disposição para ajudar.",
        "Regularize ou fale com a gente **{R}**."
      ],
      ressalva: [
        "Se o pagamento já foi feito, desconsidere esta mensagem.",
        "Caso já tenha pago, pode desconsiderar este e-mail."
      ],
      fechamento: ["Atenciosamente,", "Cordialmente,", "Conte com a gente,"],
      assinatura: ["Equipe de Cobrança Moura Leite", "Moura Leite · Relacionamento"]
    }
  };

  // Situação de cada tag (o racional dela). "geral" vale para qualquer tom; "firme" entra nos tons
  // Atraso contumaz e Jurídico. semPressao: tags sub judice, sem reforço nem menção a medidas.
  const SIT_PADRAO = {
    geral: [
      "Há {{texto_abertas}} no contrato do lote {{unidade}}, no {{empreendimento}}, com atraso desde {{vencimento}}.",
      "Identificamos {{texto_abertas}} referente ao lote {{unidade}} do {{empreendimento}}.",
      "O contrato {{titulo}}, do lote {{unidade}} no {{empreendimento}}, está com {{texto_abertas}}.",
      "Em nosso sistema há {{texto_abertas}} do seu lote {{unidade}} ({{empreendimento}}), com atraso desde {{vencimento}}.",
      "Seu lote {{unidade}}, no {{empreendimento}}, tem {{texto_abertas}}."
    ],
    firme: [
      "Manter o contrato em atraso gera juros e multa e pode levar às medidas previstas em contrato.",
      "O atraso aumenta o valor devido com juros e multa."
    ]
  };

  const SITUACAO = {
    "1": { // 0% pago
      geral: [
        "Ainda não identificamos o primeiro pagamento do seu lote {{unidade}}, no {{empreendimento}}.",
        "O contrato do lote {{unidade}} ({{empreendimento}}) ainda está sem nenhuma parcela paga.",
        "Notamos que a primeira parcela do seu lote {{unidade}} no {{empreendimento}} ainda não foi paga.",
        "Para o seu lote {{unidade}}, no {{empreendimento}}, ainda não consta pagamento desde {{vencimento}}."
      ],
      firme: [
        "Sem o primeiro pagamento, o contrato pode ser desfeito, conforme as condições assinadas.",
        "O contrato sem pagamento corre o risco de ser cancelado, conforme as cláusulas do contrato."
      ]
    },
    "2": { // entrada Webro
      geral: [
        "A entrada do seu lote {{unidade}}, no {{empreendimento}}, ainda está em aberto.",
        "Ainda não identificamos o pagamento da entrada do lote {{unidade}} ({{empreendimento}}).",
        "Falta a quitação da entrada para seguir com o contrato do lote {{unidade}} no {{empreendimento}}."
      ],
      firme: ["Sem a entrada quitada, o contrato não segue para as próximas etapas."]
    },
    "0": { // acordo interno quebrado
      geral: [
        "O acordo feito para o lote {{unidade}}, no {{empreendimento}}, está com {{texto_abertas}}.",
        "Identificamos parcela do seu acordo em atraso desde {{vencimento}}, referente ao lote {{unidade}}.",
        "O acordo de regularização do lote {{unidade}} ({{empreendimento}}) ficou com parcela em aberto."
      ],
      firme: [
        "Com o acordo em atraso, as condições combinadas podem deixar de valer.",
        "O não pagamento do acordo pode cancelar as condições negociadas."
      ]
    },
    "5": { // acordo judicial quebrado
      geral: [
        "O acordo do lote {{unidade}}, no {{empreendimento}}, está com parcela em atraso desde {{vencimento}}.",
        "Identificamos {{texto_abertas}} no acordo referente ao lote {{unidade}} ({{empreendimento}})."
      ],
      firme: ["O descumprimento do acordo pode levar à retomada das medidas judiciais."]
    },
    "-2": { // proposta aguardando sinal
      geral: [
        "A sua proposta de acordo para o lote {{unidade}} está aprovada e aguarda o pagamento do sinal.",
        "Falta só o sinal para a proposta do lote {{unidade}} ({{empreendimento}}) passar a valer.",
        "O acordo do lote {{unidade}} está pronto: para valer, falta o pagamento do sinal."
      ],
      firme: ["Sem o sinal, a proposta perde a validade."]
    },
    "-3": { // termo de confissão
      geral: [
        "Para concluir o acordo do lote {{unidade}}, falta assinar o termo de confissão de dívida.",
        "O termo do seu acordo do lote {{unidade}} ({{empreendimento}}) está pronto para assinatura."
      ],
      firme: ["Sem a assinatura do termo, o acordo não é concluído."]
    },
    "-1": { // NEX cumprida
      geral: [
        "Conforme a notificação já enviada, o lote {{unidade}} do {{empreendimento}} segue com {{texto_abertas}}.",
        "Mesmo após a notificação, ainda há {{texto_abertas}} no lote {{unidade}} ({{empreendimento}})."
      ],
      firme: ["O prazo da notificação já terminou; as próximas medidas previstas em contrato podem ser adotadas."]
    },
    "9": { // enviar para o jurídico
      geral: [
        "O contrato do lote {{unidade}}, no {{empreendimento}}, está com {{texto_abertas}} desde {{vencimento}}.",
        "O atraso do lote {{unidade}} ({{empreendimento}}) chegou ao ponto em que o caso pode seguir para o jurídico."
      ],
      firme: [
        "Sem regularização, o caso será encaminhado ao jurídico. Esta é a oportunidade de resolver antes disso.",
        "Esta é a última oportunidade de negociar diretamente com a cobrança antes do encaminhamento ao jurídico."
      ]
    },
    "10": { // sem pagamento nos últimos 30 dias
      geral: SIT_PADRAO.geral.concat([
        "Não identificamos pagamentos do lote {{unidade}} ({{empreendimento}}) nos últimos 30 dias."
      ]),
      firme: SIT_PADRAO.firme
    },
    "11": { // com pagamento recente
      geral: [
        "Agradecemos o pagamento recente do lote {{unidade}}! Ainda há {{texto_abertas}}, com atraso desde {{vencimento}}.",
        "Recebemos o seu último pagamento, obrigado. Para deixar o lote {{unidade}} em dia, ainda há {{texto_abertas}}.",
        "Você já está regularizando o lote {{unidade}} e agradecemos por isso. Ainda há {{texto_abertas}}.",
        "Obrigado pelo pagamento de {{ultimo_pagamento}} do lote {{unidade}}. Para deixar o contrato em dia, ainda há {{texto_abertas}}."
      ],
      firme: ["Para evitar novos juros, é importante quitar o que ainda está em aberto."]
    },
    "3": { // sub judice: texto cuidadoso, sem pressão
      semPressao: true,
      geral: [
        "Entramos em contato sobre o contrato do lote {{unidade}}, no {{empreendimento}}.",
        "Gostaríamos de tratar com você do contrato do lote {{unidade}} ({{empreendimento}})."
      ],
      firme: []
    }
  };
  // Tags parecidas usam o mesmo racional.
  ["4", "7", "8", "8.75"].forEach((t) => { SITUACAO[t] = SITUACAO["3"]; });
  SITUACAO["8.5"] = SITUACAO["5"];
  SITUACAO["6"] = SITUACAO["5"];

  // Tom que já vem escolhido ao abrir as sugestões, pelo racional da tag (o operador pode trocar).
  const TOM_DA_TAG = {
    "1": "boasvindas", "2": "boasvindas", "-2": "boasvindas", "-3": "boasvindas",
    "10": "lembrete", "11": "lembrete",
    "0": "contumaz", "-1": "jur_ultimo",
    "9": "jur_ultimo", "5": "jur_reincidente", "6": "jur_reincidente", "8.5": "jur_reincidente",
    "3": "juridico", "4": "juridico", "7": "juridico", "8": "juridico", "8.75": "juridico"
  };

  function tomSugerido(tag) {
    return TOM_DA_TAG[String(tag)] || "lembrete";
  }

  // Complemento opcional: quadro, extrato ou nada (deixa o texto mais curto).
  const COMPLEMENTO = {
    boasvindas: ["", "", "Veja abaixo as parcelas em aberto:\n{{quadro_parcelas}}"],
    lembrete: ["", "", "{{quadro_parcelas}}"],
    contumaz: ["", "{{quadro_parcelas}}", "{{extrato}}"],
    juridico: ["", "Seguem as parcelas em aberto:\n{{quadro_parcelas}}", "{{extrato}}"]
  };
  ["jur_notificacao", "jur_mora", "jur_ultimo", "jur_prazo", "jur_acordo", "jur_entrada", "jur_reincidente", "jur_rescisao", "jur_compradores", "jur_cordial"]
    .forEach((id) => { COMPLEMENTO[id] = ["", "Seguem as parcelas em aberto:\n{{quadro_parcelas}}", "{{extrato}}"]; });

  const ASSUNTO = {
    boasvindas: ["{{primeiro_nome}}, os boletos do lote {{unidade}} estão chegando?", "Podemos ajudar com os pagamentos do lote {{unidade}}?", "Seu lote {{unidade}} no {{empreendimento}}: estamos à disposição"],
    lembrete: ["Lembrete do seu lote {{unidade}} · {{empreendimento}}", "{{primeiro_nome}}, um lembrete sobre o lote {{unidade}}", "Parcela em aberto · lote {{unidade}}"],
    contumaz: ["Lote {{unidade}}: parcelas em atraso", "Aviso de atraso · contrato {{titulo}}", "{{primeiro_nome}}, precisamos do seu retorno sobre o lote {{unidade}}"],
    juridico: ["Comunicado · contrato {{titulo}} · lote {{unidade}}", "Notificação de pendência · {{empreendimento}} · {{unidade}}", "Aviso sobre o contrato {{titulo}} · lote {{unidade}}"],
    jur_notificacao: ["Notificação extrajudicial · contrato {{titulo}} · lote {{unidade}}", "Notificação formal · {{empreendimento}} · lote {{unidade}}", "Notificação · contrato {{titulo}}"],
    jur_mora: ["Notificação de constituição em mora · contrato {{titulo}}", "Constituição em mora · lote {{unidade}} · {{empreendimento}}", "Notificação · Lei 6.766/79 · contrato {{titulo}}"],
    jur_ultimo: ["Último aviso antes do jurídico · contrato {{titulo}}", "Último aviso · lote {{unidade}} · {{empreendimento}}", "Aviso final de cobrança · contrato {{titulo}}"],
    jur_prazo: ["Prazo para regularização · contrato {{titulo}}", "Lote {{unidade}}: prazo para regularizar", "Regularização do contrato {{titulo}} · prazo"],
    jur_acordo: ["Proposta de acordo · contrato {{titulo}}", "Vamos negociar? · lote {{unidade}}", "Regularização amigável · contrato {{titulo}}"],
    jur_entrada: ["Entrada em aberto · contrato {{titulo}}", "Pendência da entrada · lote {{unidade}}", "Notificação · entrada do lote {{unidade}}"],
    jur_reincidente: ["Atrasos recorrentes · contrato {{titulo}}", "Notificação de descumprimento · lote {{unidade}}", "Contrato {{titulo}}: regularização necessária"],
    jur_rescisao: ["Notificação · risco de rescisão · contrato {{titulo}}", "Contrato {{titulo}}: pendência que pode levar à rescisão", "Aviso de rescisão contratual · lote {{unidade}}"],
    jur_compradores: ["Aos compradores do lote {{unidade}} · contrato {{titulo}}", "Notificação aos compradores · {{empreendimento}}", "Contrato {{titulo}}: comunicado aos compradores"],
    jur_cordial: ["{{primeiro_nome}}, precisamos regularizar o lote {{unidade}}", "Contrato {{titulo}}: vamos resolver juntos", "Pendência do lote {{unidade}} · {{empreendimento}}"]
  };

  // Gerador pseudoaleatório estável (mesma tag e tom = mesma ordem de sugestões).
  function rng(semente) {
    let x = 0;
    for (let i = 0; i < semente.length; i++) x = (x * 31 + semente.charCodeAt(i)) >>> 0;
    x = x || 1;
    return () => {
      x ^= x << 13; x >>>= 0;
      x ^= x >> 17;
      x ^= x << 5; x >>>= 0;
      return x / 4294967296;
    };
  }

  function partesDe(tag, tom) {
    const t = TOM[tom] || TOM.lembrete;
    const sit = SITUACAO[String(tag)] || SIT_PADRAO;
    const situacoes = sit.geral && sit.geral.length ? sit.geral : SIT_PADRAO.geral;
    // Reforço: no Jurídico entram as consequências da tag (ex.: "o contrato pode ser desfeito"); no Atraso contumaz,
    // só as frases firmes do próprio tom, sem falar em consequências. Sub judice: sem reforço e sem pedido que fale em medidas.
    // Tons jurídicos novos (jur_*): sempre levam o reforço do próprio tom (é o que os diferencia) e, fora de sub judice,
    // também as consequências da tag. Sub judice: só os reforços sem "medidas"/"rescisão".
    const ehJur = tom.indexOf("jur_") === 0;
    const reforco = ehJur
      ? (sit.semPressao ? (t.reforco || []).filter((r) => !/medidas|rescis|jurídico|mora/i.test(r)).concat("")
        : (t.reforco || []).reduce((l, r) => l.concat([r], (sit.firme || []).map((f) => f + " " + r)), []))
      : sit.semPressao ? [""]
        : (tom === "juridico" ? (sit.firme || []).concat(t.reforco || [], "")
          : (tom === "contumaz" ? (t.reforco || []).concat("") : [""]));
    const pedido = sit.semPressao ? t.pedido.filter((p) => !/medidas/i.test(p)) : t.pedido;
    return { t, pedido: pedido.length ? pedido : t.pedido, situacoes, reforco, comp: COMPLEMENTO[tom] || [""], assuntos: ASSUNTO[tom] || ASSUNTO.lembrete };
  }

  /** Quantas combinações diferentes existem para a tag e o tom. */
  function total(tag, tom) {
    const p = partesDe(tag, tom);
    return p.t.abertura.length * p.situacoes.length * p.reforco.length * p.comp.length * p.pedido.length * p.t.fechamento.length;
  }

  function montar(tag, tom, idx, diasRetorno) {
    const p = partesDe(tag, tom);
    const dims = [p.t.abertura.length, p.situacoes.length, p.reforco.length, p.comp.length, p.pedido.length, p.t.fechamento.length];
    const sel = [];
    let resto = idx;
    dims.forEach((n) => { sel.push(resto % n); resto = Math.floor(resto / n); });
    const ret = Number(diasRetorno) > 0 ? "até {{retorno:" + Math.round(Number(diasRetorno)) + "}}" : "nos próximos dias";
    const situacao = [p.situacoes[sel[1]], p.reforco[sel[2]]].filter(Boolean).join(" ");
    const partes = [
      p.t.abertura[sel[0]],
      situacao,
      p.comp[sel[3]],
      p.pedido[sel[4]].replace("{R}", ret),
      p.t.ressalva ? p.t.ressalva[idx % p.t.ressalva.length] : "",
      p.t.fechamento[sel[5]] + "\n" + p.t.assinatura[idx % p.t.assinatura.length]
    ].filter(Boolean);
    return {
      tom: (TONS.find((x) => x.id === tom) || TONS[1]).nome,
      tomId: tom,
      chave: tag + "|" + tom + "|" + idx,
      assunto: p.assuntos[idx % p.assuntos.length],
      texto: partes.join("\n\n")
    };
  }

  /** Próxima sugestão para a tag e o tom que ainda não foi mostrada (vistos = Set de chaves). */
  function proxima(tag, tom, diasRetorno, vistos) {
    const n = total(tag, tom);
    const sorteio = rng(String(tag) + "|" + tom + "|" + Date.now().toString(36).slice(0, 5));
    for (let i = 0; i < 400; i++) {
      const idx = Math.floor(sorteio() * n);
      const chave = tag + "|" + tom + "|" + idx;
      if (!vistos || !vistos.has(chave)) return montar(tag, tom, idx, diasRetorno);
    }
    return montar(tag, tom, Math.floor(Math.random() * n), diasRetorno);
  }

  const raiz = typeof window !== "undefined" ? window : globalThis;
  raiz.CentralEmailSugestoes = { TONS, proxima, total, montar, tomSugerido };
  if (typeof module !== "undefined" && module.exports) module.exports = raiz.CentralEmailSugestoes;
})();
