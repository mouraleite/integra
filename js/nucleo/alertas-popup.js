/* Relação dos pop-ups que o sistema abre sozinho, a partir de regra já gravada no código. */
const AlertasPopupApp = {
  itens: [
    {
      id: "lembrete-inicio-contratos",
      nome: "Lembrete: Relatório de início de contratos",
      lembrete: true,
      quando: "No login, nos dias da semana parametrizados (padrão: segunda). Uma vez no dia: depois de gerado não volta, nem com Ctrl+F5 ou em outro computador. Lembrar mais tarde esconde até a próxima entrada.",
      logica: "Gerar agora gera o Relatório de início de contratos (PDF) e deixa o resumo copiado para colar no Teams (Ctrl+V). O PDF fica salvo para o envio por e-mail. A marca de gerado fica no banco do Integra.",
      quem: "Operador de cobrança ou back office, conforme a parametrização (engrenagem).",
      titulo: "Relatório de início de contratos",
      corpo: `<p>Hoje é dia de gerar o Relatório de início de contratos.</p>`
    },
    {
      id: "lembrete-sprint-diario",
      nome: "Lembrete: Sprint diário",
      lembrete: true,
      quando: "No login, nos dias da semana parametrizados (padrão: segunda a sexta). Uma vez no dia: depois de gerado não volta, nem com Ctrl+F5 ou em outro computador. Lembrar mais tarde esconde até a próxima entrada.",
      logica: "Gerar agora abre o Sprint diário numa nova aba e deixa o texto copiado para colar no Teams (Ctrl+V). A marca de gerado fica no banco do Integra.",
      quem: "Operador de cobrança ou back office, conforme a parametrização (engrenagem).",
      titulo: "Sprint diário",
      corpo: `<p>Hora do Sprint diário da inadimplência.</p>`
    },
    {
      id: "boletos-whatsapp",
      nome: "Lembrete de boletos no WhatsApp",
      quando: "No login, uma vez por mês, enquanto o mês não for marcado como concluído. Pode ser adiado por 15 min, 30 min, 1 h, 2 h, 3 h ou até amanhã.",
      logica: "A lista sai dos clientes com o alerta de WhatsApp ligado. O pop-up pede o envio manual da remessa do mês e some quando alguém marca o mês como concluído.",
      quem: "Quem tem a flag de reenvio de boleto no cadastro de usuário.",
      titulo: "Lembrete de Envio de Boletos (WhatsApp)",
      corpo: `<p>Os seguintes clientes estão com o alerta ativado para envio manual da remessa mensal via WhatsApp:</p>
        <div class="apa-item"><strong>Maria Aparecida Silva</strong><span>Título 18420 · Unidade 12, Quadra B</span></div>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real também aparecem Lembrar Mais Tarde e Marcar como Concluído neste Mês.</p>`
    },
    {
      id: "aditamento-vencimento",
      nome: "Aditamento só de vencimento (OK do administrador)",
      quando: "No login e, com o Integra aberto, na hora em que chega um pedido novo (confere a cada 45 s), quando há aditamento que muda só as datas de vencimento aguardando OK. Mostra só o pedido mais recente de cada título. Decidir mais tarde esconde os já vistos até a próxima entrada; o aviso fica na barra superior enquanto houver pedido.",
      logica: "Aditamento em que o único item que muda é Vencimentos só é gerado com o cliente adimplente e com o OK do administrador principal (evita carência demais). O operador pede o OK na própria tela do aditamento: o termo já é gerado no nome dele e os assinantes conferidos. O pop-up mostra o resumo da ficha, as parcelas hoje × depois e o deslocamento. Aprovado, o termo vai direto para a Clicksign (acompanhamento no nome do operador) e o operador recebe o aviso; recusado, recebe o motivo.",
      quem: "Administrador principal.",
      titulo: "Aditamento só de vencimento: aguardando seu OK",
      corpo: `<p><b>1 pedido</b> de aditamento que muda só o vencimento.</p>
        <div class="apa-item"><strong>CLIENTE DE EXEMPLO</strong><span>Título 12873 · 1º vencimento 20/12/2026 → 20/03/2027 · 90 dias de carência</span></div>`
    },
    {
      id: "parceiro-respostas",
      nome: "Resposta de parceiro ao e-mail de relatório",
      quando: "No login e, com o Integra aberto, a cada 10 min, quando um parceiro respondeu o e-mail de relatório ([Integra Parceiros #...]). A rotina de respostas lê a caixa a cada 30 min. Ver depois esconde até a próxima entrada.",
      logica: "A resposta fica gravada (sem repetir a mesma mensagem) e o administrador principal recebe um push. No pop-up, Marcar como tratada tira a resposta da lista, com uma observação opcional.",
      quem: "Administrador principal.",
      titulo: "Resposta de parceiro",
      corpo: `<p><b>1 resposta</b> ao relatório Recebimentos · mês anterior.</p>
        <div class="apa-item"><strong>Parceiro de exemplo</strong><span>"Podem me mandar o detalhe da unidade 12?"</span></div>`
    },
    {
      id: "remessa-vencida",
      nome: "Boleto da parcela em aberto (OK do administrador)",
      quando: "No login, quando o envio automático das 7h da Remessa avulsa achou cliente com parcela vencida em aberto. Fechar esconde até a próxima entrada; quem já foi decidido não volta.",
      logica: "O título apto (parcela do mês sem boleto) que tem parcela vencida em aberto não recebe o boleto do mês. Com até 30 dias de atraso, o Integra propõe um boleto só das vencidas, com vencimento em até 7 dias úteis e no máximo no 31º dia de atraso. Aprovar e enviar gera no Sienge e manda o e-mail com o texto da parcela em aberto (aba Configurações).",
      quem: "Administrador principal.",
      titulo: "Boleto da parcela em aberto: aguardando seu OK",
      corpo: `<p>O envio automático das 7h achou <b>1 cliente</b> com parcela vencida em aberto.</p>
        <div class="apa-item"><strong>Cliente de exemplo</strong><span>Título 10426 · parcela 218 venceu 15/11 · boleto proposto vence 17/12</span></div>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real há Não enviar e Aprovar e enviar em cada cliente, e Fechar para decidir depois.</p>`
    },
    {
      id: "vistoria-resultado",
      nome: "Vistoria pedida na ficha foi aceita",
      quando: "Assim que o back office aceita a vistoria. Fica até a pessoa fechar.",
      logica: "O pedido nasce na ficha do cliente, sem link. O back office dispara um único link com os pedidos pendentes. Quando a vistoria é aceita, o aviso volta para quem pediu, com as respostas e as fotos. Quem pediu sendo o próprio back office não recebe esse aviso, porque é essa pessoa que valida as fotos.",
      quem: "Quem clicou em Solicitar Vistoria na ficha do cliente, exceto o operador de cobrança back office.",
      titulo: "Vistoria finalizada",
      corpo: `<p>O back office aceitou a vistoria que você pediu pela ficha do cliente.</p>
        <div class="apa-item"><strong>Cliente exemplo · QD 04 LT 18</strong><span>Água: sim · Energia: sim · Estágio: alvenaria</span></div>`
    },
    {
      id: "followup-gestor",
      nome: "Pedido de atualização do gestor",
      quando: "No login e assim que o administrador envia o pedido. Responder depois esconde até a próxima entrada no Integra. Some quando o operador responde.",
      logica: "O administrador clica em Pedir atualização na ficha do cliente e escreve as considerações. O pedido leva o resumo do contrato daquele momento: valores pagos, vencidos e a vencer, percentual pago, construção (com o lote do KMZ, se houver), Nex, renegociações, PMP e último contato. Nas Ocorrências e Promessas entra a nota Follow up do Gestor, e a resposta do operador fica como resposta dessa nota. Essas notas não contam como contato com o cliente. Os títulos pendentes aparecem nos Insights da home, e Contas a Receber > Follow-up Cobrança lista todos os pedidos.",
      quem: "O operador responsável pelo título, escolhido pelo administrador no pedido (vem preenchido com o operador da fila). Administrador não recebe.",
      titulo: "O gestor gostaria de uma atualização detalhada deste caso",
      corpo: `<p>Pedido de Administrador exemplo · 24/11/2026 08:40</p>
        <div class="apa-item"><strong>Cliente exemplo · Título 13444</strong><span>Pagos 26 parc. R$ 24.914,58 · Vencidos 3 parc. R$ 5.289,12 · 27% pago</span><span>Nex enviada em 10/10/2026 · 2 renegociações · PMP 33 dias</span></div>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real há Visualizar Extrato, Abrir ficha, o campo da resposta e Enviar resposta.</p>`
    },
    {
      id: "vistoria",
      nome: "Vistoria aguardando validação",
      quando: "No login e de novo quando uma vistoria entra em aguardando validação. Some ao confirmar a lista ou ao adiar.",
      logica: "Entram vistorias com status aguardando validação cuja obra não está ligada no painel de obras. As já confirmadas neste aviso não voltam.",
      quem: "Operador de cobrança back office. Administrador não recebe.",
      titulo: "Vistorias aguardando validação",
      corpo: `<div class="apa-item"><strong>QD 04 LT 18 · 22190</strong><span>ITU — Terras de Itu</span><span style="color:#7c3aed;font-weight:700;">Aguardando Validação</span></div>`
    },
    {
      id: "nex",
      nome: "Vencimento de NEX",
      quando: "No login, em dia útil, dentro da janela parametrizada de cada vencimento. Pode ser adiado até o limite da regra.",
      logica: "A configuração de NEX define o dia do vencimento, a partir de qual dia útil o aviso abre e até qual dia útil ele pode ser adiado. Sem vencimento nessa janela, o pop-up não abre.",
      quem: "Operador de cobrança back office. Administrador não recebe.",
      titulo: "Gerar NEX",
      corpo: `<p>Hoje é dia útil para gerar as NEX dos vencimentos parametrizados. Confira o prazo e abra Notificações.</p>
        <div class="apa-item"><strong>Vencimento dia 10 · 10/11/2026</strong><span>Pop-up a partir de 05/11/2026</span><span style="color:#105436;font-weight:700;">Adiar no máximo até 12/11/2026</span></div>`
    },
    {
      id: "distrato-mes",
      nome: "Prazo do distrato no mês",
      quando: "No login, no penúltimo e no último dia útil do mês. Uma vez por pessoa e por dia, ao fechar.",
      logica: "No penúltimo dia útil cobra a análise dos distratos do mês. No último dia útil cobra o lançamento. A lista de baixo é o follow-up da própria pessoa: distrato ainda não finalizado no Sienge.",
      quem: "Cobrança, back office de cobrança e relacionamento. Advogado e operador terceirizado não recebem.",
      titulo: "Distratos do mês",
      corpo: `<p>Hoje é o penúltimo dia útil do mês. Falta analisar os distratos que ainda estão em aberto.</p>
        <p style="color:#9a3412;">Você tem 1 distrato no follow-up que ainda não foi finalizado.</p>
        <div class="apa-item"><strong>Cliente exemplo</strong><span>Título 9044</span></div>`
    },
    {
      id: "cnd",
      nome: "Providenciar a CND",
      quando: "No login, quando o prazo da CND já chegou e a certidão ainda não foi enviada. Uma vez por item e por dia, ao fechar.",
      logica: "O prazo é 10 dias corridos depois do distrato. O aviso lista cidade, empreendimento, unidade e matrícula para a pesquisa na prefeitura. A certidão sobe no anexo da unidade.",
      quem: "O responsável gravado naquele item do follow-up de CND.",
      titulo: "Providenciar a CND",
      faixa: true,
      corpo: `<p>Passaram 10 dias corridos do distrato. Providencie a CND do lote.</p>
        <div class="apa-item"><strong>Distrato do lote 08, quadra 2</strong><span>Cidade Itu · Terras de Itu · Unidade QD 02 LT 08 · Matrícula 12345</span></div>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real há o campo para o PDF e o botão Enviar CND.</p>`
    },
    {
      id: "fechamento-pagadoria",
      nome: "Fechamento da pagadoria",
      quando: "No login, no antepenúltimo dia útil do mês. Uma vez por pessoa, ao marcar Ciente.",
      logica: "O período do lote vai do penúltimo dia útil até o último dia corrido do mês, sábado e domingo inclusos, para o pagamento dos parceiros cair no último dia útil.",
      quem: "Analista de Pagadoria I e Analista de Pagadoria II.",
      titulo: "Moura Leite Loteamentos",
      corpo: `<p>Hoje deverão ser feitos os lotes do dia 26/11/2026 ao dia 30/11/2026 para pagar dia 26. Sábado e domingo entram no período, para o fechamento dos parceiros ficar pago até o último dia.</p>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real o botão é Ciente.</p>`
    },
    {
      id: "lotes",
      nome: "Situação dos lotes",
      quando: "Às 15:30. Se a pessoa entra depois disso, abre na hora. Uma vez no dia, ao fechar.",
      logica: "Pede para atualizar os lotes. A busca separa títulos do dia ou vencidos que ainda não foram processados (até 60 dias) e títulos a vencer que saíram do lote porque o banco recusou.",
      quem: "Administrador principal, Analista de Tesouraria I e Analista de Tesouraria II. Supervisor e Analista III não recebem.",
      titulo: "Situação dos lotes",
      corpo: `<p>Atualize a situação dos lotes para checar se algum pagamento do dia ainda não foi processado ou se algum título saiu de lote por recusa do banco.</p>
        <p><button type="button" class="btn btn-primary" disabled>Buscar atualizações</button></p>
        <p style="margin-top:14px;font-weight:700;">Do dia ou vencidos, ainda sem processamento</p>
        <div class="apa-item"><strong>111200 · ITU PLAZA</strong><span>Vencimento hoje · Em aberto</span></div>
        <p style="margin-top:14px;font-weight:700;">A vencer, fora do lote por recusa do banco</p>
        <div class="apa-item"><strong>110880 · Fornecedor exemplo</strong><span>Vence em 12/11/2026 · sem lote atual</span></div>`
    },
    {
      id: "ponto-sexta",
      nome: "Pendências no cartão de ponto",
      quando: "No login, na sexta-feira. Se a sexta for feriado, no dia útil anterior. Só nesse dia. Ciente dispensa o restante do dia, inclusive depois de Ctrl+F5 ou em outro computador.",
      logica: "Pede para checar as pendências no cartão de ponto do time. Não abre nos outros dias da semana. O ciente fica gravado no banco do Integra.",
      quem: "israel@mouraleite.com.br, só na própria conta. Testando como outra conta, não abre.",
      titulo: "Pendências no cartão de ponto",
      corpo: `<p>Cheque as pendências no cartão de ponto do time.</p>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real o botão é Ciente.</p>`
    },
    {
      id: "ponto-fechamento",
      nome: "Validar o ponto do time",
      quando: "No login, no dia 15. Se o dia 15 cair em feriado ou fim de semana, no próximo dia útil. Só nesse dia. Ciente dispensa o restante do dia, inclusive depois de Ctrl+F5 ou em outro computador.",
      logica: "Pede para validar o ponto do time. O período fechado vai do dia 15 do mês anterior até o dia 14 do mês do fechamento. Não fica aberto nos dias seguintes. O ciente fica gravado no banco do Integra.",
      quem: "israel@mouraleite.com.br, só na própria conta. Testando como outra conta, não abre.",
      titulo: "Validar o ponto do time",
      corpo: `<p>Valide o ponto do time. O mês fechou de 15/10/2026 até 14/11/2026.</p>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real o botão é Ciente. Se a sexta cair no mesmo dia, os dois textos vêm no mesmo aviso.</p>`
    },
    {
      id: "titulos-incompletos",
      nome: "Títulos incompletos",
      quando: "No batimento das 7h. Se a pessoa entra depois, abre na hora. Ciente dispensa o restante do dia, inclusive depois de atualizar a página.",
      logica: "A fila sai dos títulos com situação Incompleto ou Em inclusão, emitidos nos últimos 30 dias. Título que continua na fila no dia seguinte mostra há quantos dias está ciente. Título novo não mostra idade.",
      quem: "Analista de Pagadoria I.",
      titulo: "Títulos incompletos",
      corpo: `<p>Batimento das 7h. Estes títulos ainda estão incompletos no Sienge.</p>
        <div class="apa-item"><strong>Título 90441 · NF 1822</strong><span>CONSTRUTORA EXEMPLO · vencimento 20/11/2026</span><span style="color:#9a3412;font-weight:700;">Ciente há 1 dia</span></div>
        <div class="apa-item"><strong>Título 91002 · NF 1900</strong><span>FORNECEDOR NOVO · vencimento 25/11/2026 · Incompleto</span></div>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real o botão é Ciente.</p>`
    },
    {
      id: "adiantamentos",
      nome: "Atualizar o relatório de adiantamentos",
      quando: "No login, toda segunda-feira (se for feriado, no próximo dia útil da semana) e um dia útil antes do vencimento de cada cartão de crédito (Clara e Itaú Terras de Itu dia 9, Itaú Moura Leite dia 17; vencimento em fim de semana ou feriado passa para o próximo dia útil). Some quando o relatório é importado naquele dia. Lembrar mais tarde esconde até a próxima entrada.",
      logica: "O Sienge não tem API para o saldo de adiantamento. Alguém gera no Sienge o relatório Saldo de adiantamento vinculado do credor - Analítico e importa em Contas a Pagar > Adiantamentos, que separa o saldo em aberto por credor e por pedido ou contrato e busca o departamento no título ADTO.",
      quem: "Quem tem acesso a Contas a Pagar > Adiantamentos. Administrador não recebe.",
      titulo: "Atualizar o relatório de adiantamentos",
      corpo: `<p>Hoje é dia de conferência semanal dos adiantamentos e véspera do vencimento do cartão Clara e Itaú Terras de Itu (09/12/2026).</p>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real há Lembrar mais tarde e Abrir Adiantamentos.</p>`
    },
    {
      id: "mutuo-acerto",
      nome: "Acerto do Mútuo do mês",
      quando: "No login, a partir de 3 dias úteis antes do dia do acerto (dia 29; se não for dia útil, o dia útil anterior) até o fim do mês. Some quando as Notas de Débito do mês são geradas no Integra nas duas operações, ou quando alguém clica em Este mês não precisa. Lembrar mais tarde esconde até a próxima entrada.",
      logica: "Confere no Histórico de Notas de Débito do Mútuo se o mês já tem ND gerada no Acerto de despesa entre empresas e no Mútuo entre empresas, e lista as que faltam. Depois do dia do acerto o título fica em vermelho. Este mês não precisa vale para todos até o mês seguinte.",
      quem: "Quem pode editar o Mútuo (Caixa e Banco > Mútuo > Editar). Administrador não recebe.",
      titulo: "Acerto do Mútuo de 12/2026",
      corpo: `<p>O acerto do Mútuo é em <strong>29/12/2026</strong>.</p>
        <p>Ainda sem Nota de Débito gerada neste mês:</p>
        <div class="apa-item"><strong>Acerto de despesa entre empresas</strong></div>
        <div class="apa-item"><strong>Mútuo entre empresas</strong></div>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real há Este mês não precisa, Lembrar mais tarde e Abrir Mútuo.</p>`
    },
    {
      id: "webro-repasse",
      nome: "Repasse Webro pendente",
      quando: "No login, quando há título com a tag Pendente Repasse Webro. Ciente dispensa o restante do dia.",
      logica: "A baixa Webro registrada em Ocorrências e Promessas tem 3 dias úteis para o repasse entrar. Passado o prazo, o título fica com a tag Pendente Repasse Webro. Quem está com a fila de cobrança aberta atualiza a lista a cada 2 minutos; título que sai da tag sai da lista. O botão Checar repasse abre Recebimentos Webro, na aba Repasse pendente.",
      quem: "Analista de Pagadoria I.",
      titulo: "Repasse Webro pendente",
      faixa: true,
      corpo: `<p>Há títulos pendentes de baixa na Webro: a Webro recebeu e o repasse não entrou no prazo de 3 dias úteis. Checar repasse.</p>
        <div class="apa-item"><strong>Título 16752 · Cliente exemplo</strong><span>14704 - P-06 · baixa na Webro em 06/11/2026</span></div>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real os botões são Ciente e Checar repasse.</p>`
    },
    {
      id: "transf-avare",
      nome: "Transferência Avaré pendente",
      quando: "No login, em dia útil, quando há pagamento da parceria de Avaré pela conta final 1-6 sem a transferência de acerto depois de 2 dias úteis. No último dia útil do mês, abre com qualquer título do mês ainda aberto. Ciente dispensa o restante do dia.",
      logica: "Lê os movimentos de caixa e banco da empresa 1 no Sienge. Título com o centro do parceiro (13701/13801 na Fase 1, 13901/14001 na Fase 2) pago pela 1-6 precisa de transferência de mesmo valor (diferença de até R$ 1,00) da conta da fase (final 6-6 ou 6-2) para a 1-6. A transferência pode cobrir um título, vários do mesmo dia ou tudo o que estava aberto. Abrir controle leva ao Fluxo de caixa diário, aba Transferência Avaré x MLDU.",
      quem: "Analista de Pagadoria I.",
      titulo: "Transferência Avaré pendente",
      faixa: true,
      corpo: `<p>Há pagamentos da parceria de Avaré feitos pela conta da MLDU (final 1-6) sem a transferência de acerto depois de 2 dias úteis.</p>
        <div class="apa-item"><strong>Fase 2: a conta 98746-2 (final 6-2) precisa transferir R$ 401,58 para a 1-6</strong></div>
        <div class="apa-item"><strong>Fase 2 · pago em 10/12/2026 · R$ 401,58</strong><span>Título 90441 · FORNECEDOR EXEMPLO · Atrasado</span></div>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real os botões são Ciente e Abrir controle.</p>`
    },
    {
      id: "esteira",
      nome: "Etapas vencidas na esteira",
      quando: "Todo dia às 08:00, enquanto a etapa continuar vencida. Se a pessoa entra depois, abre na hora. Fechar dispensa só aquele dia, inclusive depois de atualizar a página.",
      logica: "Lista financiamento em aberto cuja etapa atual da esteira está com o prazo estourado. No mesmo aviso, mostra cliente de financiamento com parcela vencida, a vencer neste mês ou no mês seguinte. O batimento das 7h grava essas parcelas; se ainda não houver batimento do dia, a consulta é feita na hora.",
      quem: "Administrador principal e operador de cobrança back office.",
      titulo: "Etapas vencidas na esteira",
      corpo: `<p>Estes financiamentos estão com a etapa atual fora do prazo.</p>
        <div class="apa-item"><strong>Bruna Alves · título 6526</strong><span>Validar minuta · atrasada</span></div>
        <p style="margin-top:12px;">Clientes de financiamento com parcela vencida, a vencer neste mês ou no mês seguinte.</p>
        <div class="apa-item"><strong>Erick Henrique · título 9336</strong><span>8 parcelas vencidas · 1 a vencer neste mês · 1 a vencer no mês seguinte</span></div>`
    },
    {
      id: "clicksign-andamento",
      nome: "Andamento da assinatura na Clicksign",
      quando: "Enquanto o Integra está aberto, conferido a cada minuto. O servidor lê a Clicksign de 10 em 10 minutos (7h às 23h).",
      logica: "Cada assinatura nova e a conclusão (assinado por todos) de um documento enviado à Clicksign aparecem uma vez, num aviso no canto da tela, com o botão Abrir.",
      quem: "Quem enviou o documento para a Clicksign.",
      titulo: "✍️ ISRAEL assinou como Representante da empresa",
      corpo: `<p>Confissão de dívida · SONIA MARIA LEITE MACEDO · título 4868</p>`
    },
    {
      id: "documentos",
      nome: "Documento não concluído no Sienge",
      quando: "No login, em dia útil contado depois da emissão. Nos dias úteis 5 e 6, só para quem gerou. A partir do 7º, nos dias 7, 9, 11 e assim por diante, para o perfil de quem gerou. Cada marco é visto uma vez, ao fechar.",
      logica: "Vale para cessão, aditamento, distrato e os demais documentos que ainda não estão lançados. Fim de semana e feriado não contam. Antes de abrir, o sistema confere de novo se o Sienge já concluiu o documento.",
      quem: "Quem gerou o documento, nos dias úteis 5 e 6. Do 7º dia útil em diante, a cada dois dias úteis, todas as pessoas do mesmo perfil de quem gerou, inclusive ela.",
      titulo: "Documento pendente no Sienge",
      corpo: `<p>O documento Cessão de direitos de ELISABETE FALCI, título 6526, foi emitido em 15/10/2026 e não foi concluído no Sienge ainda.</p>`
    },
    {
      id: "incorporacao",
      nome: "Títulos de incorporação: não cobrar",
      quando: "Depois do login, quando a Fila de Cobrança carrega, e de novo a cada 30 minutos. Fechar dispensa no dia; título novo de incorporação abre de novo.",
      logica: "Título de centro de custo do tipo Incorporação (fora dos lotes próprios de exceção do cadastro). Ele continua na Fila de Cobrança com a etiqueta Incorporação · não cobrar, não entra na agenda do dia e a baixa do pagamento acontece normalmente.",
      quem: "O operador da cidade responsável pelo título.",
      titulo: "Títulos de incorporação: não cobrar",
      corpo: `<div class="apa-item"><strong>CLIENTE EXEMPLO</strong><span>Título 18500 · QD 02 LT 10 · BOTUCATU - CVA - MRV</span><span>12 dia(s) de atraso · R$ 1.850,00</span></div>
        <p style="color:#64748b;font-size:0.82rem;">Não cobrar; a baixa acontece normalmente.</p>`
    },
    {
      id: "satelite-validar",
      nome: "Satélite: foto nova e lotes a validar",
      quando: "Na entrada, uma vez por dia (ao fechar), depois da rotina das 6h20 a 8h20 que confere o satélite.",
      logica: "Todo dia a rotina confere se a Esri publicou foto nova, reanalisa os lotes com foto mais recente (até 60 por dia) e conta quantos lotes de Financiamentos em potencial esperam validação humana. Lote validado cuja foto nova mudou a leitura volta para a validar. O mesmo resumo vai por push no celular.",
      quem: "Administrador principal.",
      titulo: "Satélite: conferência do dia",
      corpo: `<p>Esri: versão de 18/11/2026. Foto nova em <strong>42</strong> lotes.</p>
        <div class="apa-item"><strong>451 lotes esperam validação humana</strong><span>1 mudou de classificação com a foto nova</span></div>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real há Validar agora, que abre a tela em Só os não validados.</p>`
    },
    {
      id: "cidade-sem-operador",
      nome: "Cidade com carteira em atraso sem operador",
      quando: "Depois do login, assim que a base de inadimplentes carrega, e de novo a cada 30 minutos. Fechar dispensa no dia; se aparecer outra cidade, abre de novo.",
      logica: "Cruza os títulos em atraso com a Atribuição por Cidades (cidade tirada do centro de custo). Entra a cidade que não tem parametrização de cobrança ou que está sem operador. Esses títulos não caem na fila de nenhum operador.",
      quem: "Administrador principal.",
      titulo: "Cidade com carteira em atraso sem operador",
      corpo: `<div class="apa-item"><strong>ITU</strong><span>Cidade sem operador responsável</span><span>35 título(s) em atraso · R$ 906.382,84</span><span>15300 - ITU - RESERVA ALTAVISTA I</span></div>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real há Abrir Atribuição de Operadores.</p>`
    },
    {
      id: "baixa-documentos",
      nome: "Pedido de baixa de documento",
      quando: "No login e a cada 5 minutos, enquanto houver pedido de baixa aguardando. Fechar esconde os pedidos mostrados até a próxima entrada no Integra; pedido novo abre o aviso de novo.",
      logica: "Em Documentos para assinar, só quem gerou o documento pode pedir a baixa (lixeira), sempre com justificativa. O pedido aguarda o administrador, que aprova ou recusa direto no pop-up (a recusa pede o motivo). Aprovada, o documento fica como Baixado, com quem pediu, quem decidiu e o porquê.",
      quem: "Administrador principal.",
      titulo: "Pedidos de baixa de documento",
      corpo: `<div class="apa-item"><strong>Distrato · GABRIELA FRANCIELE PIRES DA ROCHA · título 17183</strong><span>Pedido por LETICIA PEREIRA DE OLIVEIRA em 01/12/2026 09:10</span><span>Justificativa: cliente desistiu do distrato</span></div>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real cada pedido tem Aprovar baixa e Recusar.</p>`
    },
    {
      id: "sdr-fila",
      nome: "SDR: lote disponível para cliente da fila de espera",
      quando: "No login e a cada 15 minutos, enquanto houver aviso sem decisão. Decidir depois esconde até a próxima entrada no Integra.",
      logica: "O batimento do estoque compara o antes e o depois: lote que volta a ficar Disponível (reserva técnica não conta) é cruzado com a Fila de espera do SDR, pelo empreendimento escolhido ou pelo raio em km a partir da cidade do cliente. Cada casamento vira um aviso, marcado como visto quando o pop-up abre. Contatado e Não serve encerram o aviso.",
      quem: "Quem cadastrou o cliente na fila. Se não for visto em 7 dias, todos do SDR (permissão Fila de espera).",
      titulo: "Lote disponível para cliente da fila de espera",
      corpo: `<div class="apa-item"><strong>CLIENTE EXEMPLO · AVARÉ</strong><span>13200 - CERQUEIRA CÉSAR - NOVO HORIZONTE · lote N-355 · 12,4 km</span></div>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real há Contatado, Não serve, Ver diagnóstico e Decidir depois.</p>`
    },
    {
      id: "clicksign-cancelamento",
      nome: "Pedido de cancelamento na Clicksign",
      quando: "No login e a cada 15 minutos, enquanto houver pedido sem decisão. Decidir depois esconde até a próxima entrada no Integra.",
      logica: "Documento na Clicksign sem nenhuma assinatura: quem trabalha com ele cancela e reenvia sozinho. Se alguém já assinou, só o ADMINISTRADOR PRINCIPAL cancela: o operador clica em Pedir cancelamento ao ADM (motivo obrigatório) e o pedido aparece aqui. O administrador abre o documento e usa Cancelar e reenviar (motivo já preenchido) ou Recusar.",
      quem: "Só o ADMINISTRADOR PRINCIPAL.",
      titulo: "Pedidos de cancelamento na Clicksign",
      corpo: `<div class="apa-item"><strong>Distrato · CLIENTE EXEMPLO · título 9044</strong><span>Pedido por OPERADOR EXEMPLO em 23/12/2026 · 1 já assinou · motivo: e-mail do cônjuge errado</span></div>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real cada pedido tem Abrir o documento e Recusar.</p>`
    },
    {
      id: "reneg-baixa-acordo",
      nome: "Pedido de baixa do acordo",
      quando: "No login e a cada 15 minutos, enquanto houver pedido sem decisão. Decidir depois esconde até a próxima entrada no Integra.",
      logica: "O operador pede a baixa de uma proposta de acordo gravada (sem sinal pago) para recomeçar a simulação. Nada é apagado: Cancelar a proposta muda o status para cancelada e registra a ocorrência; Recusar limpa o pedido e avisa nas ocorrências.",
      quem: "Só o ADMINISTRADOR PRINCIPAL.",
      titulo: "Pedidos de baixa do acordo",
      corpo: `<div class="apa-item"><strong>CLIENTE EXEMPLO · título 9044</strong><span>Pedido por OPERADOR EXEMPLO em 22/12/2026 10:00</span><span>Motivo: refazer a simulação com o sinal por boleto</span></div>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real cada pedido tem Abrir a ficha, Cancelar a proposta e Recusar.</p>`
    },
    {
      id: "reneg-resposta-operador",
      nome: "Resposta do gestor ao pedido de liberação",
      quando: "Assim que o gestor escreve ao operador ou decide (libera ou recusa) um pedido de liberação de acordo dele. Abre uma vez por resposta.",
      logica: "O pedido de liberação de acordo fica em reneg_liberacao. Quando o gestor manda uma mensagem (o pedido passa a aguardar o operador) ou decide, o operador que pediu recebe o pop-up com a conversa, a decisão e o botão Abrir ficha. Mensagem aguardando resposta tem o campo para responder ao gestor ali mesmo.",
      quem: "Operador que fez o pedido.",
      titulo: "Respostas do gestor sobre seus pedidos de liberação",
      corpo: `<div class="apa-item"><strong>CLIENTE EXEMPLO · título 7889</strong><span>Gestor: valor muito baixo do sinal; vamos pedir no mínimo R$ 750,00.</span></div>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real há Responder ao gestor e Abrir ficha.</p>`
    },
    {
      id: "permuta-transferencia",
      nome: "Distrato permuta: transferência de valores",
      quando: "No login e a cada 5 minutos, quando um distrato permuta foi efetivado no Sienge ou os clientes e cônjuges já assinaram na Clicksign, e a transferência ainda não foi marcada como feita. Lembrar depois esconde até a próxima entrada.",
      logica: "O distrato permuta guarda, assim que é gerado, as parcelas do outro contrato que a restituição vai quitar. Quando o distrato é efetivado no Sienge ou o grupo 1 (clientes e cônjuges) assina, o pop-up mostra as parcelas e os valores. Se o resumo não foi gravado, o pop-up pede o título destino e as parcelas e monta o resumo lendo o Sienge. O administrador lança a restituição na conta de adiantamento a cliente, baixa as parcelas no Sienge e clica em Baixas feitas: o Integra grava a ocorrência e manda o e-mail ao cliente pela caixa recebimentos@ (cópia para quem gerou o distrato) com os extratos. O arquivamento do documento continua esperando todos assinarem.",
      quem: "Administrador principal.",
      titulo: "Distrato permuta: pode lançar a transferência",
      corpo: `<div class="apa-item"><strong>Distrato · CLIENTE EXEMPLO · título 17183</strong><span>Clientes e cônjuges assinaram em 15/12/2026</span><span>Baixar: título 18200 parcelas 5 a 8 · R$ 4.120,00</span></div>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real há a tabela das parcelas e o botão Baixas feitas.</p>`
    },
    {
      id: "permuta-concluida",
      nome: "Distrato permuta: baixas concluídas (quem gerou)",
      quando: "No login e a cada 5 minutos, quando as baixas de um distrato permuta que a pessoa gerou foram concluídas (Baixas feitas pelo administrador ou conferência automática no Sienge) e ela ainda não marcou Cliente avisado. Fechar esconde até a próxima entrada.",
      logica: "O Integra confere no Sienge (só leitura), na rotina das 7h e quando os pop-ups de permuta abrem, se o título distratado foi baixado e as parcelas do outro título ficaram zeradas (ou com o resíduo da parcial). Confirmado, manda o e-mail ao cliente pela caixa recebimentos@ com os extratos e cópia para quem gerou o distrato, e grava a ocorrência. Quem gerou recebe o pop-up com as parcelas baixadas, o botão Baixar extratos e o botão Cliente avisado, que grava outra ocorrência.",
      quem: "Quem gerou o distrato permuta.",
      titulo: "Baixas concluídas: avise o cliente",
      corpo: `<div class="apa-item"><strong>Distrato permuta · CLIENTE EXEMPLO · título 17183</strong><span>Baixado: título 18200 parcelas 5 e 6</span><span>E-mail enviado ao cliente com cópia para você</span></div>
        <p style="color:#64748b;font-size:0.82rem;">Na tela real há Baixar extratos e Cliente avisado.</p>`
    },
    {
      id: "titulos-monitorados",
      nome: "Título acompanhado vencido",
      quando: "No login, depois que a fila do dia carrega, enquanto o título tiver parcela vencida. Uma vez por pessoa e por dia, ao fechar.",
      logica: "A lista de títulos acompanhados fica no código (hoje só o 16955, Casa SPA). Eles continuam na inadimplência; o aviso abre quando algum deles tem parcela vencida na fila do dia.",
      quem: "Operador de cobrança back office.",
      titulo: "Título acompanhado está vencido",
      corpo: `<p>Este título está na inadimplência e precisa de contato do back office.</p>
        <p style="margin:0 0 4px 0;"><strong>Título 16955</strong> · Cliente exemplo · CASA SPA</p>
        <div class="apa-item"><strong>Parcela 6 · venceu em 16/11/2026</strong><span>9 dia(s) em atraso</span><span style="color:#b91c1c;font-weight:700;">R$ 6.000,00</span></div>`
    },
    {
      id: "mudanca-endereco",
      nome: "Mudança de endereço do Integra",
      quando: "Ao abrir o Integra no endereço antigo (crm-gestao.vercel.app), uma vez por dia em cada navegador, até a virada. No dia da virada passa a bloquear o endereço antigo e levar para o novo.",
      logica: "Só age no endereço antigo de produção; bolhas de teste e o endereço novo não mostram. A chave BLOQUEAR em js/nucleo/aviso-endereco.js é ligada depois da carga final dos dados.",
      quem: "Todos os usuários.",
      titulo: "O Integra vai mudar de endereço",
      corpo: `<p>A partir de <strong>segunda-feira, 30/11/2026</strong>, o Integra passa a funcionar neste endereço:</p>
        <div class="apa-item"><strong>integra-mouraleite.vercel.app</strong></div>
        <p><strong>Até lá, continue usando este endereço normalmente.</strong> Salve o endereço novo nos favoritos.</p>`
    },
    {
      id: "repactuacao",
      nome: "Repactuação no virar do mês",
      quando: "No login, no primeiro e no último dia útil do mês. Uma vez por pessoa e por dia, ao fechar.",
      logica: "No último dia útil pede o cadastro dos indexadores no Sienge e o upload da prévia da competência seguinte. No primeiro dia útil pede para aplicar a repactuação antes de gerar a remessa.",
      quem: "Operador de cobrança back office.",
      titulo: "Último dia útil do mês",
      corpo: `<p>Hoje é o último dia útil para cadastrar os indexadores no Sienge e fazer a prévia da repactuação no IntegrA.</p>
        <p>A competência que será reajustada é <strong>dezembro de 2026</strong>. Tire no Sienge o relatório desse mês e faça o upload em Repactuação.</p>`
    }
  ],

  esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  },

  /* ---------- Liga/desliga ----------
     A lista dos pop-ups desligados fica em config/popups_desligados ({ ids: [...] }) e numa cópia no navegador,
     para o aviso já saber na entrada. Cada pop-up que respeita a chave chama window.PopupAtivo(id) antes de abrir
     sozinho (a prévia desta tela continua abrindo). Sem nada gravado, vale DESLIGADOS_PADRAO. */
  DESLIGADOS_PADRAO: ["lotes"],
  // Pop-ups que já consultam a chave. Os demais aparecem como "Sempre ligado".
  COM_CHAVE: ["clicksign-cancelamento", "aditamento-vencimento", "lembrete-inicio-contratos", "lembrete-sprint-diario", "lotes", "fechamento-pagadoria", "remessa-vencida", "titulos-incompletos", "adiantamentos", "webro-repasse", "transf-avare", "documentos", "clicksign-andamento", "esteira", "ponto-sexta", "ponto-fechamento", "satelite-validar", "sdr-fila", "reneg-baixa-acordo"],
  CACHE: "crm_popups_desligados_v1",
  _desligados: null,
  _carregando: null,

  desligados() {
    if (!this._desligados) {
      let ids = null;
      try { ids = JSON.parse(localStorage.getItem(this.CACHE) || "null"); } catch (e) {}
      this._desligados = new Set(Array.isArray(ids) ? ids : this.DESLIGADOS_PADRAO);
    }
    return this._desligados;
  },

  ativo(id) {
    return !this.desligados().has(String(id));
  },

  guardarCache() {
    try { localStorage.setItem(this.CACHE, JSON.stringify([...this.desligados()])); } catch (e) {}
  },

  async esperarBanco() {
    for (let i = 0; i < 40; i++) {
      if (window.DadosNucleo && typeof window.DadosNucleo.lerConfig === "function") return "sb";
      const fc = window.firebaseCollections;
      if (window.firebaseDb && fc && fc.getDoc && fc.doc) return "fb";
      await new Promise((r) => setTimeout(r, 250));
    }
    return "";
  },

  async carregar() {
    if (this._carregando) return this._carregando;
    this._carregando = (async () => {
      try {
        const banco = await this.esperarBanco();
        let snap = null;
        if (banco === "sb") snap = await window.DadosNucleo.lerConfig("popups_desligados");
        else if (banco === "fb") snap = await window.firebaseCollections.getDoc(window.firebaseCollections.doc(window.firebaseDb, "config", "popups_desligados"));
        else return;
        const existe = snap && (typeof snap.exists === "function" ? snap.exists() : snap.exists);
        const ids = existe ? ((snap.data() || {}).ids) : null;
        this._desligados = new Set(Array.isArray(ids) ? ids.map(String) : this.DESLIGADOS_PADRAO);
        this.guardarCache();
      } catch (e) {
        // Antes do login a leitura pode ser recusada: tenta de novo mais tarde (vale a cópia do navegador).
        console.warn("[Alertas pop-up] leitura do liga/desliga", e);
        this._carregando = null;
        this._tentativas = (this._tentativas || 0) + 1;
        if (this._tentativas < 6) setTimeout(() => this.carregar(), 15000);
      }
    })();
    return this._carregando;
  },

  async alternar(id, ligar) {
    const set = this.desligados();
    if (ligar) set.delete(String(id)); else set.add(String(id));
    this.guardarCache();
    this.abrir();
    try {
      const banco = await this.esperarBanco();
      const dados = { ids: [...set], atualizadoEm: new Date().toISOString(), por: (window.currentUser && (window.currentUser.email || window.currentUser.name)) || "" };
      if (banco === "sb") await window.DadosNucleo.gravarConfig("popups_desligados", dados);
      else if (banco === "fb") await window.firebaseCollections.setDoc(window.firebaseCollections.doc(window.firebaseDb, "config", "popups_desligados"), dados);
      else throw new Error("banco indisponível");
    } catch (e) {
      alert("Não consegui gravar no banco do Integra. A mudança vale só neste navegador por enquanto.");
    }
  },

  abrir() {
    const root = document.getElementById("alertas-popup-root");
    if (!root) return;
    const linhas = this.itens.map((item) => {
      const temChave = this.COM_CHAVE.indexOf(item.id) >= 0;
      const ligado = !temChave || this.ativo(item.id);
      const chave = temChave
        ? `<label class="apa-chave" title="${ligado ? "Ligado: abre sozinho pela regra" : "Desligado: não abre sozinho"}">
            <input type="checkbox" ${ligado ? "checked" : ""} onchange="AlertasPopupApp.alternar('${item.id}', this.checked)">
            <span class="apa-chave-trilho"></span><span class="apa-chave-txt">${ligado ? "Ligado" : "Desligado"}</span></label>`
        : `<span class="apa-chave-fixo">Sempre ligado</span>`;
      // Lembretes de relatório: mostram a parametrização atual e têm a engrenagem para mudar quem recebe e os dias.
      const L = item.lembrete && window.LembretesRelatorios ? window.LembretesRelatorios : null;
      const res = L && L._cfg ? L.resumo(item.id) : null;
      const quem = res ? res.quem + " (parametrizável)" : item.quem;
      const quando = res ? "Dias: " + res.dias + ". " + item.quando : item.quando;
      return `<tr class="${ligado ? "" : "is-desligado"}">
      <td class="apa-nome">${this.esc(item.nome)}</td>
      <td>${this.esc(quando)}</td>
      <td>${this.esc(item.logica)}</td>
      <td>${this.esc(quem)}</td>
      <td class="apa-situacao">${chave}</td>
      <td class="apa-acoes">
        <button type="button" class="tvig-ico" title="Visualizar" onclick="AlertasPopupApp.visualizar('${item.id}')">
          <i data-lucide="eye" style="width:15px;height:15px;"></i>
        </button>
        ${L ? `<button type="button" class="tvig-ico" title="Parametrizar: quem recebe e dias da semana" onclick="LembretesRelatorios.configurar('${item.id}')">
          <i data-lucide="settings" style="width:15px;height:15px;"></i>
        </button>` : ""}
      </td>
    </tr>`;
    }).join("");
    if (!this._lidoNaTela) {
      this._lidoNaTela = true;
      const L = window.LembretesRelatorios;
      Promise.all([this.carregar(), L ? L.esperarBanco().then((ok) => ok ? (L._cfg = null, L.config()) : null).catch(() => null) : null])
        .then(() => { if (document.getElementById("alertas-popup-root")) this.abrir(); });
    }
    root.innerHTML = `<p class="apa-lead">Cada linha é um pop-up que abre sozinho quando a regra abaixo se cumpre. Visualizar mostra o aviso como a pessoa recebe, sem gravar ciente e sem disparar a regra. A coluna Situação liga ou desliga o pop-up para todos os usuários.</p>
      <div style="overflow:auto;">
        <table class="apa-tabela">
          <thead>
            <tr>
              <th>Alerta</th>
              <th>Quando abre</th>
              <th>Lógica</th>
              <th>Quem recebe</th>
              <th class="apa-situacao">Situação</th>
              <th class="apa-acoes">Ações</th>
            </tr>
          </thead>
          <tbody>${linhas}</tbody>
        </table>
      </div>`;
    if (window.lucide && lucide.createIcons) lucide.createIcons();
  },

  /** Faixa no topo da tela enquanto a prévia real está aberta: diz para quem é e que nada é gravado. */
  faixaPrevia(item) {
    const antiga = document.getElementById("apa-previa-faixa");
    if (antiga) antiga.remove();
    const faixa = document.createElement("div");
    faixa.id = "apa-previa-faixa";
    faixa.className = "apa-previa-faixa";
    faixa.textContent = "Prévia (nada é gravado) · Para: " + item.quem;
    document.body.appendChild(faixa);
    setTimeout(() => { if (faixa.parentNode) faixa.remove(); }, 8000);
  },

  async visualizar(id) {
    const item = this.itens.find((row) => row.id === id);
    if (!item) return;
    // Prévia real: o próprio módulo do pop-up registra em window.PopupPrevias a função que abre o aviso
    // de verdade, com dados de exemplo e sem gravar. Módulo sob demanda é carregado antes.
    if (item.grupo && typeof window.crmCarregarGrupoSobDemanda === "function") {
      try { await window.crmCarregarGrupoSobDemanda(item.grupo); } catch (e) {}
    }
    const previa = window.PopupPrevias && window.PopupPrevias[id];
    if (typeof previa === "function") {
      try {
        await previa();
        this.faixaPrevia(item);
        return;
      } catch (e) {
        console.warn("[Alertas pop-up] prévia real falhou, mostrando o resumo:", e);
      }
    }
    const antigo = document.getElementById("apa-preview");
    if (antigo) antigo.remove();
    const pop = document.createElement("div");
    pop.id = "apa-preview";
    pop.className = "apa-overlay";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-labelledby", "apa-preview-titulo");
    pop.innerHTML = `<div class="apa-preview-wrap">
      <p class="apa-preview-nota">Prévia para: ${this.esc(item.quem)}</p>
      <div class="apa-card">
        <div class="apa-card-head${item.faixa ? " is-faixa" : ""}">
          <h3 id="apa-preview-titulo">${this.esc(item.titulo)}</h3>
          <button type="button" class="btn btn-fechar" id="apa-preview-fechar">Fechar</button>
        </div>
        <div class="apa-card-corpo">${item.corpo}</div>
      </div>
    </div>`;
    document.body.appendChild(pop);
    pop.querySelector("#apa-preview-fechar").addEventListener("click", () => pop.remove());
  }
};

window.AlertasPopupApp = AlertasPopupApp;
/** true = o pop-up pode abrir sozinho. Usado pelos módulos antes de abrir o aviso automático. */
window.PopupAtivo = function (id) { return AlertasPopupApp.ativo(id); };
AlertasPopupApp.carregar();
