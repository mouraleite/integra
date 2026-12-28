/* Mapa de processos: base levantada do código em 21/12/2026 (gerado; ajustes feitos na tela ficam em settings/mapa_processos). */
window.MAPA_PROCESSOS_BASE = {
 "versao": "2026-12-21b",
 "modulos": [
  {
   "id": "financeiro-cobranca",
   "nome": "Cobrança (Financeiro)",
   "icone": "💰",
   "resumo": "Cobrança dos clientes inadimplentes: fila do dia, ficha do cliente (ocorrências, boletos, NEX, CEC, distrato, renegociação), notificações, follow-ups, remessa avulsa, honorários e relatórios.",
   "processos": [
    {
     "id": "financeiro-cobranca.montar-fila-do-dia",
     "nome": "Montar a Fila de Cobrança do dia",
     "objetivo": "Deixar pronta, toda manhã, a lista de títulos inadimplentes com operador, tag e valores, para o operador começar o dia sem esperar o Sienge.",
     "gatilho": "rotina",
     "onde": "Financeiro › Contas a Receber › Fila de Cobrança",
     "quem": "Rotina do servidor; Operador de cobrança consulta (permissão Fila de Cobrança › acessar)",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "Às 07h00 a rotina da manhã lê no Sienge os títulos vencidos de cada empresa, em partes, com retomada se cair no meio.",
       "processo": "seguranca.rotina-matinal"
      },
      {
       "tipo": "integracao",
       "texto": "Busca inadimplentes, parcelas e recebimentos no Sienge (API e bulk-data)."
      },
      {
       "tipo": "sistema",
       "texto": "Grava a fila pronta do dia no banco e a posição do dia no histórico do Dashboard."
      },
      {
       "tipo": "operador",
       "texto": "O operador abre a Fila de Cobrança."
      },
      {
       "tipo": "decisao",
       "texto": "Já existe a fila pronta de hoje no banco (ou no navegador)?",
       "sim": "Usa a fila pronta, em segundos.",
       "nao": "Monta a fila na hora, consultando o Sienge (mais lento)."
      },
      {
       "tipo": "sistema",
       "texto": "Carrega as propostas de renegociação e tira da fila quem pagou recentemente ou teve o valor reduzido."
      },
      {
       "tipo": "sistema",
       "texto": "Atribui o operador de cada título pela régua (dias de atraso, cidade, centro de custo, interno, terceirizada ou jurídico)."
      },
      {
       "tipo": "sistema",
       "texto": "Classifica cada cliente em uma tag (0% pago, Entrada Webro, Acordo quebrado, Enviar para Jurídico, NEX cumprida etc.).",
       "processo": "financeiro-cobranca.classificar-tag-da-fila"
      },
      {
       "tipo": "operador",
       "texto": "Filtra por operador, tag, empresa ou aging e abre a ficha do cliente para trabalhar."
      },
      {
       "tipo": "fim",
       "texto": "Fila do dia exibida; a mesma lista alimenta a régua da Central de Comunicados, o Dashboard e os relatórios."
      }
     ],
     "automacoes": [
      "Rotina da manhã (fila da cobrança, batimentos e posição do dia) às 07h00 de Brasília",
      "Retomadas automáticas da rotina enquanto não termina"
     ],
     "documentos": [
      "Exportação da fila em Excel"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Carga presa por mais de 90 segundos é destravada automaticamente",
      "Fila pronta gerada de madrugada ou de outro dia não é usada",
      "Cliente sub judice fica sem operador (NÃO ATRIBUÍDO) e vai para a aba Sub judice",
      "Bloqueio por acordo quebrado: o ADMINISTRADOR PRINCIPAL grava a proposta direto (motivo registrado na proposta); os demais pedem liberação ao gestor"
     ],
     "origem": [
      "js/nucleo/app.js: loadDashboardData",
      "js/nucleo/sienge-api.js: carregarFilaProntaDoDia",
      "api/_lib/morning-warmup.js",
      "js/nucleo/app.js: getFilaQueueGroup",
      "vercel.json: /api/morning-warmup"
     ],
     "ligacoes": [
      {
       "para": "seguranca.rotina-matinal",
       "tipo": "depende",
       "texto": "A fila pronta do dia é gravada pela rotina da manhã das 07h00 (morning-warmup)."
      },
      {
       "para": "financeiro-cobranca.configurar-cobranca",
       "tipo": "depende",
       "texto": "A atribuição de operador e os marcos da régua vêm das Configurações da cobrança."
      },
      {
       "para": "financeiro-cobranca.classificar-tag-da-fila",
       "tipo": "dispara",
       "texto": "Cada montagem da fila aplica as regras de tag em todos os clientes."
      },
      {
       "para": "financeiro-cobranca.renegociar-em-etapas",
       "tipo": "depende",
       "texto": "A fila carrega as propostas de renegociação gravadas para tirar ou marcar os títulos."
      },
      {
       "para": "financeiro-cobranca.dashboard-historico",
       "tipo": "dispara",
       "texto": "A mesma rodada grava a posição do dia que o Dashboard histórico mostra."
      },
      {
       "para": "central-de-comunicados.disparo-regua-do-dia",
       "tipo": "dispara",
       "texto": "A lista do dia é a base dos inadimplentes que recebem a régua da Central."
      },
      {
       "para": "juridico.carteira-sub-judice",
       "tipo": "compartilha",
       "texto": "A carteira sub judice sai da mesma carga da fila das 07h00 (sub judice fica sem operador)."
      },
      {
       "para": "financeiro-cobranca.clientes-zero-pago",
       "tipo": "dispara",
       "texto": "A aba 0% pago é um recorte da fila do dia."
      },
      {
       "para": "financeiro-cobranca.remessa-avulsa-manual",
       "tipo": "compartilha",
       "texto": "O batimento da remessa avulsa roda na mesma rotina das 07h00 que monta a fila."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.classificar-tag-da-fila",
     "nome": "Classificar o cliente na tag da fila",
     "objetivo": "Dizer ao operador qual é a próxima ação de cada título (emitir termo, enviar NEX, mandar ao jurídico etc.), sempre pela mesma ordem de regras.",
     "gatilho": "evento",
     "onde": "Financeiro › Contas a Receber › Fila de Cobrança › coluna Tag/Aging",
     "quem": "Sistema (automático, a cada montagem da fila)",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Para cada cliente da fila, o Integra aplica as regras na ordem abaixo; a primeira que bater define a tag."
      },
      {
       "tipo": "decisao",
       "texto": "Tem proposta de renegociação com sinal pago ou aguardando sinal?",
       "sim": "Tag Emitir termo de confissão de dívida ou Proposta aguardando sinal.",
       "nao": "Segue para a próxima regra.",
       "id": "e2",
       "simPara": "e9"
      },
      {
       "tipo": "decisao",
       "texto": "Está sub judice no Sienge ou marcado sub judice no Integra?",
       "sim": "Tag Sub Judice / Sub judice no Integra (sai da cobrança comum).",
       "nao": "Segue.",
       "id": "e3",
       "simPara": "e9"
      },
      {
       "tipo": "decisao",
       "texto": "Tem NEX com rito cumprido (entregue, AR, 30 dias, sem pagamento)?",
       "sim": "Tag NEX cumprida, com botão para avaliar o cancelamento.",
       "nao": "Segue.",
       "id": "e4",
       "simPara": "e9"
      },
      {
       "tipo": "decisao",
       "texto": "Acordo judicial quebrado?",
       "sim": "Até 30 dias: Acordo Judicial Quebrado; 31+: Reenviar para Jurídico; depois do e-mail: Alterar p/ Sub judice Sienge.",
       "nao": "Segue.",
       "id": "e5",
       "simPara": "e9"
      },
      {
       "tipo": "decisao",
       "texto": "Acordo interno quebrado, 0% pago (sinal ou parcela única em aberto) ou entrada paga na Webro?",
       "sim": "Tag correspondente (Acordo Interno Quebrado, 0% Pago, Pagamento de entrada Webro).",
       "nao": "Segue.",
       "id": "e6",
       "simPara": "e9"
      },
      {
       "tipo": "decisao",
       "texto": "Atraso dentro da janela de Análise Interna Jurídico (padrão a partir de 121 dias) ou acima do corte do jurídico (padrão 151)?",
       "sim": "Tag Análise Interna Jurídico ou Enviar para Jurídico.",
       "nao": "Segue.",
       "id": "e7",
       "simPara": "e9"
      },
      {
       "tipo": "decisao",
       "texto": "Pagou alguma parcela nos últimos 30 dias?",
       "sim": "Tag Com pagamento nos últimos 30 dias.",
       "nao": "Tag Sem pagamento nos últimos 30 dias."
      },
      {
       "tipo": "fim",
       "texto": "Tag exibida na fila; é ela que define quem recebe cada régua da Central de Comunicados."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge"
     ],
     "travas": [
      "Os dias de corte (terceirizada, análise jurídica, jurídico) vêm da Régua de Cobrança em Configurações",
      "Até o histórico de NEX carregar, ninguém entra na tag Enviar Nex"
     ],
     "origem": [
      "js/nucleo/app.js: FILA_QUEUE_GROUPS",
      "js/nucleo/app.js: getFilaQueueGroup",
      "js/nucleo/app.js: getFilaQueueGroupMeta",
      "js/nucleo/app.js: getAnaliseInternaJuridicoThreshold"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.configurar-cobranca",
       "tipo": "depende",
       "texto": "Os dias de corte (terceirizada, análise jurídica, jurídico) vêm da Régua de Cobrança."
      },
      {
       "para": "financeiro-cobranca.renegociar-em-etapas",
       "tipo": "depende",
       "texto": "As tags de termo de confissão e proposta aguardando sinal dependem da etapa da renegociação."
      },
      {
       "para": "financeiro-cobranca.acompanhar-entrega-nex",
       "tipo": "depende",
       "texto": "A tag NEX cumprida só aparece com a entrega e o rito de 30 dias registrados."
      },
      {
       "para": "financeiro-cobranca.recebimentos-webro",
       "tipo": "depende",
       "texto": "A tag de entrada paga na Webro usa o cruzamento do relatório Webro."
      },
      {
       "para": "juridico.registrar-ocorrencia-judicial",
       "tipo": "depende",
       "texto": "As tags de acordo judicial quebrado usam as fases e acordos registrados pelo Jurídico."
      },
      {
       "para": "financeiro-cobranca.cancelar-contrato-nex",
       "tipo": "dispara",
       "texto": "A tag NEX cumprida traz o botão que abre a avaliação de cancelamento."
      },
      {
       "para": "financeiro-cobranca.gerar-nex",
       "tipo": "dispara",
       "texto": "A tag Enviar NEX indica o próximo passo de gerar a notificação."
      },
      {
       "para": "juridico.carteira-sub-judice",
       "tipo": "dispara",
       "texto": "Sub judice sai da cobrança comum e passa para a carteira do Jurídico."
      },
      {
       "para": "central-de-comunicados.disparo-regua-do-dia",
       "tipo": "dispara",
       "texto": "A tag define quem recebe cada régua de comunicados."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.registrar-ocorrencia",
     "nome": "Registrar ocorrência e promessa na ficha do cliente",
     "objetivo": "Guardar todo contato com o cliente (canal, iniciativa, texto, anexo) e agendar o próximo retorno do operador.",
     "gatilho": "manual",
     "onde": "Fila de Cobrança › ficha do cliente › Ocorrências e Promessas",
     "quem": "Operador de cobrança",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Abre a ficha do cliente e clica em nova ocorrência."
      },
      {
       "tipo": "operador",
       "texto": "Escolhe canal, iniciativa (ativo/receptivo), escreve o texto e, se quiser, anexa arquivo."
      },
      {
       "tipo": "decisao",
       "texto": "O canal é Aguardando Baixa Webro?",
       "sim": "Exige data da baixa (pode ser retroativa, nunca futura) e só vale para 0% pago ou sinal/entrada Webro.",
       "nao": "Exige data de retorno (não pode ser no passado) e lembrete."
      },
      {
       "tipo": "sistema",
       "texto": "Valida campos obrigatórios (canal, iniciativa, datas)."
      },
      {
       "tipo": "documento",
       "texto": "Se houver anexo, envia para o armazenamento; se falhar, a ocorrência não é gravada."
      },
      {
       "tipo": "sistema",
       "texto": "Grava a ocorrência no banco e atualiza a agenda do operador com a data de retorno."
      },
      {
       "tipo": "fim",
       "texto": "Ocorrência fica na ficha e o cliente aparece na Agenda do operador no dia do retorno."
      }
     ],
     "automacoes": [
      "Ocorrências automáticas também são criadas por outros processos (boleto gerado, NEX, envio da Central, resposta do cliente)"
     ],
     "documentos": [
      "Anexo da ocorrência (opcional)"
     ],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Desde 11/12/2026 só o boleto do Integra tem status Pendente/Cumprido/Quebrado; ocorrência comum usa a data como retorno"
     ],
     "origem": [
      "js/nucleo/app.js: saveCustomerOccurrence"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.cadastros-cobranca",
       "tipo": "depende",
       "texto": "Os preâmbulos e listas usados nas ocorrências vêm dos cadastros da cobrança."
      },
      {
       "para": "financeiro-cobranca.importar-acionamentos",
       "tipo": "compartilha",
       "texto": "Os acionamentos da terceirizada entram como ocorrências na mesma ficha."
      },
      {
       "para": "financeiro-cobranca.recebimentos-webro",
       "tipo": "compartilha",
       "texto": "O canal Aguardando Baixa Webro é lançado também pelo cruzamento da Webro."
      },
      {
       "para": "central-de-comunicados.respostas-clientes",
       "tipo": "compartilha",
       "texto": "Respostas dos clientes viram ocorrências na mesma ficha."
      },
      {
       "para": "financeiro-cobranca.gerar-boleto-vencidas",
       "tipo": "compartilha",
       "texto": "Boleto gerado cria ocorrência com lembrete Checar pagamento na mesma agenda."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.gerar-boleto-parcela-mes",
     "nome": "Gerar boleto da parcela do mês (a vencer)",
     "objetivo": "Entregar ao cliente o boleto da parcela que vence no mês quando o Sienge ainda não tem 2ª via.",
     "gatilho": "manual",
     "onde": "Ficha do cliente › Simulação de vencidas › Parcela do mês (a vencer) / Ficha do cliente no modelo novo (Detalhes › Modelo novo) › Extrato › Boleto do mês",
     "quem": "Operador de cobrança",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Clica em Boleto da parcela do mês (ou em Boleto na linha da parcela, no extrato da ficha nova).",
       "id": "e1"
      },
      {
       "tipo": "decisao",
       "texto": "Há parcela em aberto vencendo neste mês, de hoje em diante?",
       "sim": "Segue.",
       "nao": "Avisa; parcela já vencida segue pela Simulação de vencidas.",
       "id": "e2",
       "naoPara": "__fim"
      },
      {
       "tipo": "decisao",
       "texto": "Cliente sub judice?",
       "sim": "Bloqueia: a emissão fica com o advogado da Moura Leite.",
       "nao": "Segue.",
       "id": "e3",
       "simPara": "__fim"
      },
      {
       "tipo": "decisao",
       "texto": "O Sienge já tem a 2ª via da parcela?",
       "sim": "Abre o PDF; nada é gerado.",
       "nao": "Segue para gerar.",
       "id": "e4",
       "simPara": "__fim"
      },
      {
       "tipo": "operador",
       "texto": "Confirma a geração (parcela, vencimento original, valor e conta corrente do centro de custo).",
       "id": "e5"
      },
      {
       "tipo": "integracao",
       "texto": "Gera o boleto no Sienge (cobrança de parcelas, vencimento original, valor cheio com correção anual), igual ao boleto avulso do back office.",
       "id": "e6"
      },
      {
       "tipo": "sistema",
       "texto": "Grava na auditoria e busca a 2ª via até 5 vezes; se ainda não veio, avisa e não gera de novo.",
       "id": "e7"
      },
      {
       "tipo": "documento",
       "texto": "Abre o PDF do boleto em nova guia.",
       "id": "e8"
      },
      {
       "tipo": "fim",
       "texto": "Boleto da parcela do mês emitido no Sienge.",
       "id": "e9"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Boleto em PDF (Sienge)"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Só a parcela que vence no mês atual, de hoje em diante",
      "Sub judice não gera boleto",
      "Com 2ª via existente não gera outro",
      "Só com clique e confirmação do operador",
      "Modelo novo da ficha: só ADMINISTRADOR PRINCIPAL, escolhido no botão Detalhes ou na chave no topo da ficha. Modelo novo = Modelo 45 em 3 colunas: dados do cliente à esquerda (sem a faixa de cadastro em cima), resumo/relógio do contrato e extrato no centro, ocorrências e últimos eventos à direita"
     ],
     "origem": [
      "js/cobranca/boleto-mes.js: BoletoMes.gerar",
      "js/nucleo/sienge-api.js: registerPrepaymentSlip",
      "js/cobranca/ficha-nova.js"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.gerar-boleto-vencidas",
       "tipo": "compartilha",
       "texto": "Parcela já vencida segue pelo boleto das vencidas."
      },
      {
       "para": "seguranca.auditoria-sistema",
       "tipo": "compartilha",
       "texto": "A geração do boleto é gravada na auditoria do sistema."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.gerar-boleto-vencidas",
     "nome": "Gerar boleto (2ª via) das parcelas vencidas",
     "objetivo": "Emitir no Sienge um boleto atualizado das parcelas em atraso e registrar a cobrança na ficha.",
     "gatilho": "manual",
     "onde": "Ficha do cliente › Simulação de cobrança / Boletos do contrato / Ocorrências › Gerar boleto",
     "quem": "Operador de cobrança",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Seleciona as parcelas vencidas e clica em Gerar boleto.",
       "id": "e1"
      },
      {
       "tipo": "decisao",
       "texto": "Cliente sub judice?",
       "sim": "Bloqueia: a emissão fica com o advogado da Moura Leite.",
       "nao": "Segue.",
       "id": "e2",
       "simPara": "__fim"
      },
      {
       "tipo": "decisao",
       "texto": "A parcela já tem boleto vencido há menos de 28 dias?",
       "sim": "Bloqueia: baixe o boleto já gerado.",
       "nao": "Segue.",
       "id": "e3",
       "simPara": "__fim"
      },
      {
       "tipo": "integracao",
       "texto": "Lista as contas correntes disponíveis do centro de custo no Sienge.",
       "id": "e4"
      },
      {
       "tipo": "operador",
       "texto": "Escolhe conta corrente, novo vencimento e confere multa, juros e honorários.",
       "id": "e5"
      },
      {
       "tipo": "integracao",
       "texto": "Gera o boleto no Sienge (com nova tentativa automática se o Sienge recusar por excesso de consultas).",
       "id": "e6"
      },
      {
       "tipo": "sistema",
       "texto": "Grava ocorrência com lembrete Checar pagamento, registra o boleto no relatório de honorários e na auditoria.",
       "id": "e7"
      },
      {
       "tipo": "documento",
       "texto": "Abre o PDF do boleto em nova guia (senha: CPF/CNPJ do cliente).",
       "id": "e8"
      },
      {
       "id": "c1",
       "tipo": "cliente",
       "texto": "Cliente paga o boleto; a baixa entra no Sienge e o lembrete Checar pagamento confere"
      },
      {
       "tipo": "fim",
       "texto": "Boleto emitido no Sienge e registrado na ficha, na agenda e nos Relatórios › Honorários.",
       "id": "e9"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Boleto em PDF (Sienge)"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Sub judice não gera boleto",
      "Com desconto de juros e multa o boleto precisa ser gerado direto no Sienge",
      "Parcela com condição que não aceita boleto é recusada"
     ],
     "origem": [
      "js/nucleo/app.js: reprocessBoleto",
      "js/nucleo/app.js: openBoletoPdf",
      "js/cobranca/relatorio-honorarios.js: HonorariosReport.record"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.relatorios-cr",
       "tipo": "dispara",
       "texto": "Cada boleto gerado é registrado no relatório de honorários e comissão."
      },
      {
       "para": "juridico.carteira-sub-judice",
       "tipo": "depende",
       "texto": "Cliente sub judice é bloqueado: a emissão fica com o advogado."
      },
      {
       "para": "seguranca.auditoria-sistema",
       "tipo": "compartilha",
       "texto": "A emissão do boleto é gravada na auditoria do sistema."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.gerar-boleto-quitacao-antecipacao",
     "nome": "Gerar boleto de quitação ou antecipação",
     "objetivo": "Emitir um boleto único no Sienge com as parcelas a vencer escolhidas, com desconto dentro da alçada do usuário.",
     "gatilho": "manual",
     "onde": "Ficha do cliente › Valor Quitação",
     "quem": "Operador de cobrança / relacionamento (desconto limitado pela Alçada para Desconto)",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Monta o extrato da dívida com parcelas vencidas e a vencer, a valor presente."
      },
      {
       "tipo": "decisao",
       "texto": "O cliente tem parcelas vencidas?",
       "sim": "Antecipação bloqueada; oferece gerar o boleto das vencidas pelo fluxo comum.",
       "nao": "Segue.",
       "id": "e2",
       "simPara": "__fim"
      },
      {
       "tipo": "operador",
       "texto": "Marca as parcelas a vencer (sequenciais a partir do início e/ou do fim), conta corrente, vencimento e % de desconto."
      },
      {
       "tipo": "decisao",
       "texto": "Desconto acima da alçada do perfil?",
       "sim": "Limita ao máximo da alçada e avisa.",
       "nao": "Segue."
      },
      {
       "tipo": "integracao",
       "texto": "Simula a antecipação no Sienge e mostra valor original, desconto e valor final."
      },
      {
       "tipo": "operador",
       "texto": "Confere o resumo e confirma."
      },
      {
       "tipo": "integracao",
       "texto": "Gera no Sienge UM boleto com todas as parcelas marcadas e busca a 2ª via (link e linha digitável)."
      },
      {
       "tipo": "sistema",
       "texto": "Grava ocorrência BOLETO DE QUITAÇÃO/ANTECIPAÇÃO com promessa na data do vencimento."
      },
      {
       "tipo": "fim",
       "texto": "Boleto único disponível na ficha (PDF) e cobrança registrada nas ocorrências."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Boleto de quitação/antecipação (Sienge)",
      "Extrato da dívida"
     ],
     "integracoes": [
      "Sienge"
     ],
     "travas": [
      "Vencimento não pode ser no passado nem depois da primeira parcela marcada",
      "Sub judice não gera boleto",
      "Desconto máximo pela Alçada para Desconto (Configurações)"
     ],
     "origem": [
      "js/nucleo/app.js: loadQuitacaoDebtReport",
      "js/nucleo/app.js: quitacaoBuildPrepaymentPayload",
      "js/nucleo/app.js: quitacaoRegisterSelected",
      "js/cobranca/alcada-desconto.js"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.configurar-cobranca",
       "tipo": "depende",
       "texto": "O desconto máximo vem da Alçada para Desconto por perfil."
      },
      {
       "para": "financeiro-cobranca.gerar-boleto-vencidas",
       "tipo": "dispara",
       "texto": "Com parcela vencida, a antecipação é bloqueada e oferece o boleto das vencidas."
      },
      {
       "para": "financeiro-cobranca.registrar-ocorrencia",
       "tipo": "compartilha",
       "texto": "Grava a ocorrência de boleto de quitação com promessa na ficha."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.renegociar-em-etapas",
     "nome": "Renegociar a dívida em 9 etapas",
     "objetivo": "Levar a proposta de acordo da gravação até o reparcelamento no Sienge e o boleto da 1ª parcela, com o termo de confissão assinado.",
     "gatilho": "manual",
     "onde": "Ficha do cliente › Renegociação (e Ocorrências › Status da renegociação)",
     "quem": "Operador de cobrança; gestor imediato libera modalidade fora da regra",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Simula e grava a proposta (etapa 1); a proposta anterior do título vai para o histórico.",
       "id": "e1"
      },
      {
       "tipo": "decisao",
       "texto": "A modalidade escolhida precisa de liberação?",
       "sim": "Pedido de liberação vai por e-mail ao gestor imediato de quem pediu.",
       "nao": "Segue.",
       "id": "e2"
      },
      {
       "tipo": "decisao",
       "texto": "O sinal será pago por PIX ou por boleto?",
       "sim": "Boleto: o sinal são as parcelas vencidas mais antigas, inteiras (30% das parcelas marcadas, arredondado pela regra da matemática, mínimo 1), sem o piso em R$; o Integra gera no Sienge um boleto agrupado dessas parcelas, baixa o PDF e registra a ocorrência.",
       "nao": "PIX: sinal fracionado pela alçada (% ou valor fechado, com o piso em R$) e o operador anexa o PDF da chave PIX.",
       "id": "e2b"
      },
      {
       "tipo": "cliente",
       "texto": "Cliente aceita a proposta com QR Code (etapa 2).",
       "id": "e3"
      },
      {
       "tipo": "automacao",
       "texto": "O Integra confere no Sienge se o sinal foi pago e marca a etapa 3.",
       "id": "e4"
      },
      {
       "tipo": "documento",
       "texto": "Gera o termo de confissão de dívida (TCD) – etapa 4.",
       "id": "e5"
      },
      {
       "tipo": "envio",
       "texto": "Envia o TCD para assinatura na Clicksign (etapa 5).",
       "processo": "relacionamento.enviar-clicksign",
       "id": "e6"
      },
      {
       "id": "c1",
       "tipo": "cliente",
       "texto": "Cliente assina o TCD pelo link da Clicksign"
      },
      {
       "tipo": "automacao",
       "texto": "A cada 10 minutos lê a Clicksign e marca quando todos assinaram (etapa 6).",
       "processo": "relacionamento.acompanhar-assinaturas",
       "id": "e7"
      },
      {
       "tipo": "operador",
       "texto": "Com o TCD assinado, o operador dá o OK para concluir (regra: o lançamento só sai com esse OK).",
       "id": "e8"
      },
      {
       "tipo": "integracao",
       "texto": "Servidor salva o TCD assinado na unidade e lança o reparcelamento no Sienge (etapas 7 e 8).",
       "id": "e9"
      },
      {
       "tipo": "envio",
       "texto": "Gera o boleto da 1ª parcela do acordo e envia ao e-mail do cliente pela recebimentos@ (etapa 9).",
       "id": "e10"
      },
      {
       "tipo": "fim",
       "texto": "Proposta concluída; barra de etapas completa na ficha. Chamar de novo continua de onde parou.",
       "id": "e11"
      }
     ],
     "automacoes": [
      "Leitura da Clicksign a cada 10 minutos (madrugada a cada 30)"
     ],
     "documentos": [
      "Proposta com QR Code",
      "Termo de confissão de dívida (PDF assinado)",
      "Boleto da 1ª parcela do acordo",
      "E-mail ao cliente"
     ],
     "integracoes": [
      "Sienge",
      "Clicksign",
      "Microsoft/Outlook",
      "Supabase"
     ],
     "travas": [
      "Baixa do acordo (22/12/2026): proposta gravada sem sinal pago não se apaga. O operador clica em Pedir baixa do acordo (motivo obrigatório, ocorrência registrada); o ADMINISTRADOR PRINCIPAL recebe o pop-up Pedidos de baixa do acordo e usa Cancelar proposta (motivo já preenchido, status cancelada) ou Recusar. Depois da baixa, o operador grava uma proposta nova. Janela de 24 h (23/12/2026): em até 24 h da gravação, quem gravou cancela sozinho (motivo obrigatório, ocorrência registrada); depois disso, só pelo pedido ao ADMINISTRADOR PRINCIPAL.",
      "Título de teste (sinal simulado) exige confirmação extra e nada vai para o Sienge",
      "Correção até o dia do reparcelamento; o Sienge não aceita a mesma condição com valores diferentes"
     ],
     "origem": [
      "js/nucleo/reneg-etapas.js: renegEtapaAtual",
      "api/_lib/reneg-final.js",
      "lib/reneg-remade-core.js",
      "api/_lib/reneg-liberacao-email.js",
      "js/nucleo/app.js: renegMarcarSinaisPagos",
      "api/_lib/clicksign-rotina.js"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.enviar-clicksign",
       "tipo": "dispara",
       "texto": "O termo de confissão de dívida segue para assinatura na Clicksign."
      },
      {
       "para": "relacionamento.acompanhar-assinaturas",
       "tipo": "depende",
       "texto": "A rotina da Clicksign (a cada 10 min) marca quando todos assinaram."
      },
      {
       "para": "configuracoes-gerais.configurar-documentos-padroes",
       "tipo": "depende",
       "texto": "O TCD sai pelo modelo e pela assinatura configurados em Documentos padrões."
      },
      {
       "para": "financeiro-cobranca.configurar-cobranca",
       "tipo": "depende",
       "texto": "Modalidades e limites vêm das Regras de Negociação."
      },
      {
       "para": "relacionamento.atender-pedidos-app",
       "tipo": "compartilha",
       "texto": "Pedido de renegociação feito no app chega à equipe para virar proposta."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.gerar-nex",
     "nome": "Gerar a NEX (notificação extrajudicial) do cliente",
     "objetivo": "Constituir o cliente em mora com a carta de notificação extrajudicial, que inicia o rito de 30 dias.",
     "gatilho": "manual",
     "onde": "Ficha do cliente › NEX › Gerar NEX (ou Notificações › Elegíveis › gerar em lote)",
     "quem": "Operador de cobrança / back office",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Clica em Gerar NEX na ficha (ou marca vários clientes elegíveis em Notificações e gera em lote)."
      },
      {
       "tipo": "decisao",
       "texto": "Cliente sub judice?",
       "sim": "Bloqueia: sub judice não recebe carta interna do Integra.",
       "nao": "Segue.",
       "id": "e2",
       "simPara": "__fim"
      },
      {
       "tipo": "decisao",
       "texto": "Já existe NEX válida nos últimos 90 dias?",
       "sim": "Bloqueia: nova NEX só depois de 90 dias da NEX válida.",
       "nao": "Segue.",
       "id": "e3",
       "simPara": "__fim"
      },
      {
       "tipo": "documento",
       "texto": "Monta a carta pelo modelo do empreendimento, com os dados do contrato e das parcelas."
      },
      {
       "tipo": "sistema",
       "texto": "Grava a NEX no histórico do cliente e cria a ocorrência do canal NEX."
      },
      {
       "tipo": "decisao",
       "texto": "A assinatura digital está ligada para cartas em Documentos padrões?",
       "sim": "Abre o envio da NEX para a Clicksign.",
       "nao": "A carta segue para impressão (Correios)."
      },
      {
       "tipo": "fim",
       "texto": "NEX registrada sem status; entra no Follow-up de Notificações até ter rastreio e entrega."
      }
     ],
     "automacoes": [
      "A régua da Central de Comunicados também gera e envia a NEX pela WeSend (ver Central de Comunicados)",
      "Alerta Gerar NEX nos dias de vencimento configurados (Notificações › Configurações)"
     ],
     "documentos": [
      "Notificação extrajudicial (PDF/HTML)",
      "Lote de NEX para impressão"
     ],
     "integracoes": [
      "Clicksign (opcional)",
      "Supabase"
     ],
     "travas": [
      "Sub judice nunca recebe NEX",
      "Uma NEX válida a cada 90 dias por título"
     ],
     "origem": [
      "js/nucleo/app.js: gerarDocumentoFisicoNEX",
      "js/nucleo/app.js: gerarDocumentosFisicosNEXEmMassa",
      "js/nucleo/app.js: nexValidInLast90Days",
      "js/nucleo/app.js: nexClienteSubJudice"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.acompanhar-entrega-nex",
       "tipo": "dispara",
       "texto": "A NEX gerada entra no Follow-up de Notificações até ter rastreio e entrega."
      },
      {
       "para": "relacionamento.enviar-clicksign",
       "tipo": "dispara",
       "texto": "Com assinatura digital ligada, a NEX abre o envio para a Clicksign."
      },
      {
       "para": "configuracoes-gerais.configurar-documentos-padroes",
       "tipo": "depende",
       "texto": "O texto da carta e a assinatura digital vêm de Documentos padrões."
      },
      {
       "para": "juridico.carteira-sub-judice",
       "tipo": "depende",
       "texto": "Sub judice nunca recebe NEX."
      },
      {
       "para": "financeiro-cobranca.registrar-ocorrencia",
       "tipo": "compartilha",
       "texto": "Cria a ocorrência do canal NEX na ficha."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.acompanhar-entrega-nex",
     "nome": "Acompanhar a entrega da NEX e o rito de 30 dias",
     "objetivo": "Registrar rastreio, AR Digital e data de entrega da NEX para saber quando o cliente está constituído em mora.",
     "gatilho": "manual",
     "onde": "Financeiro › Contas a Receber › Notificações › Follow-up (e Histórico de NEX na ficha)",
     "quem": "Operador de cobrança / back office",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Lista as NEX dos últimos 10 dias, sem objeto de rastreio ou sem retorno dos Correios há 15 dias (configurável).",
       "id": "e1"
      },
      {
       "id": "c1",
       "tipo": "externo",
       "texto": "Correios entregam a NEX e devolvem o AR Digital"
      },
      {
       "tipo": "operador",
       "texto": "Informa o objeto de rastreio dos Correios e consulta o rastreio.",
       "id": "e2"
      },
      {
       "tipo": "documento",
       "texto": "Anexa o PDF do AR Digital; o Integra lê a data de entrega no próprio PDF.",
       "id": "e3"
      },
      {
       "tipo": "decisao",
       "texto": "A data do AR é anterior à NEX?",
       "sim": "Recusa: o AR é de outra carta.",
       "nao": "Aceita e trava a data da entrega na data do AR.",
       "id": "e4",
       "simPara": "e3"
      },
      {
       "tipo": "operador",
       "texto": "Muda o status para ENTREGUE (só com rastreio e AR anexados).",
       "id": "e5"
      },
      {
       "id": "c2",
       "tipo": "cliente",
       "texto": "Cliente tem 30 dias da entrega para pagar ou se manifestar"
      },
      {
       "tipo": "automacao",
       "texto": "Confere no Sienge se houve pagamento de parcela depois da NEX.",
       "id": "e6"
      },
      {
       "tipo": "decisao",
       "texto": "Pagou depois do envio?",
       "sim": "NEX perde a validade jurídica.",
       "nao": "Conta 30 dias da entrega para a mora.",
       "id": "e7",
       "simPara": "__fim"
      },
      {
       "tipo": "fim",
       "texto": "Com 30 dias sem manifestação, a NEX fica cumprida: cliente vai para a tag NEX cumprida e o botão Gerar CEC libera.",
       "id": "e8"
      }
     ],
     "automacoes": [
      "NEX enviada pela WeSend: entrega, laudo (AR Digital) e upload no Sienge são feitos automaticamente ao abrir o Acompanhamento da Central (no máximo a cada 30 min)"
     ],
     "documentos": [
      "AR Digital (PDF)",
      "Laudo WeSend"
     ],
     "integracoes": [
      "Correios (rastreio)",
      "Sienge",
      "WeSend"
     ],
     "travas": [
      "Status só muda com rastreio e AR Digital",
      "Somente ENTREGUE inicia o prazo de 30 dias",
      "Teste da WeSend não vale como notificação",
      "Data da entrega não pode ser alterada quando veio do AR"
     ],
     "origem": [
      "js/nucleo/app.js: renderNexFollowup",
      "js/nucleo/app.js: uploadNexAr",
      "js/nucleo/app.js: updateNexStatus",
      "js/nucleo/app.js: nexIsLegallyValid",
      "js/nucleo/app.js: nexInFollowup",
      "js/nucleo/app.js: nexSincronizarWesend"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.gerar-cec",
       "tipo": "dispara",
       "texto": "Com 30 dias cumpridos, libera o botão Gerar CEC."
      },
      {
       "para": "financeiro-cobranca.classificar-tag-da-fila",
       "tipo": "dispara",
       "texto": "NEX cumprida leva o cliente para a tag NEX cumprida."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.gerar-cec",
     "nome": "Gerar e enviar a CEC (comunicação de efetivação de cancelamento)",
     "objetivo": "Comunicar ao cliente o cancelamento do contrato depois do rito da NEX cumprido, guardando a carta na unidade e enviando com carimbo do tempo.",
     "gatilho": "manual",
     "onde": "Ficha do cliente › NEX › Gerar CEC",
     "quem": "Operador de cobrança / back office",
     "etapas": [
      {
       "tipo": "decisao",
       "texto": "A NEX está ENTREGUE, com AR, 30 dias cumpridos e sem pagamento depois?",
       "sim": "Botão Gerar CEC libera.",
       "nao": "Botão fica bloqueado com o motivo.",
       "id": "e1",
       "naoPara": "__fim"
      },
      {
       "tipo": "operador",
       "texto": "Clica em Gerar CEC."
      },
      {
       "tipo": "documento",
       "texto": "Gera a CEC pelo modelo e grava no histórico do cliente (substitui CEC anterior do título)."
      },
      {
       "tipo": "documento",
       "texto": "Mostra a carta na tela com o botão Baixar PDF (nome padrão)."
      },
      {
       "tipo": "decisao",
       "texto": "Assinatura digital ligada para a CEC em Documentos padrões?",
       "sim": "Abre o envio para a Clicksign.",
       "nao": "Segue."
      },
      {
       "tipo": "integracao",
       "texto": "Envia o PDF da CEC para a unidade no Sienge com a tag CEC."
      },
      {
       "tipo": "decisao",
       "texto": "Existe template de CEC aprovado e ligado na Central de Comunicados?",
       "sim": "Envia pela WeSend por e-mail (e WhatsApp, se o template tiver) com a CEC anexa.",
       "nao": "Não envia nada; segue a impressão para os Correios.",
       "id": "e7",
       "naoPara": "e10"
      },
      {
       "tipo": "decisao",
       "texto": "Cliente sub judice?",
       "sim": "Não envia pela WeSend e avisa.",
       "nao": "Envio registrado no Acompanhamento.",
       "id": "e8",
       "simPara": "e10"
      },
      {
       "tipo": "automacao",
       "texto": "Quando a WeSend confirma a entrega, o laudo da CEC sobe para a unidade no Sienge.",
       "processo": "central-de-comunicados.acompanhar-envios"
      },
      {
       "tipo": "fim",
       "texto": "CEC no histórico, na unidade do Sienge e (se houver template) entregue com laudo WeSend."
      }
     ],
     "automacoes": [
      "Laudo WeSend da CEC enviado ao Sienge quando entregue (ao abrir o Acompanhamento, no máximo a cada 30 min)"
     ],
     "documentos": [
      "CEC (PDF)",
      "Laudo WeSend da CEC"
     ],
     "integracoes": [
      "Sienge",
      "WeSend",
      "Clicksign (opcional)"
     ],
     "travas": [
      "Só após o rito de 30 dias da NEX",
      "Sub judice não recebe pela WeSend",
      "Sem template de CEC ligado, nada é enviado ao cliente"
     ],
     "origem": [
      "js/nucleo/app.js: gerarDocumentoFisicoCEC",
      "js/nucleo/app.js: syncCecButton",
      "js/nucleo/central-email.js: enviarCec",
      "js/nucleo/central-email.js: laudosSuspensaoParaSienge"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.acompanhar-entrega-nex",
       "tipo": "depende",
       "texto": "Só libera com a NEX entregue, AR, 30 dias e sem pagamento depois."
      },
      {
       "para": "central-de-comunicados.carta-suspensao-cec",
       "tipo": "dispara",
       "texto": "O envio da CEC pela WeSend usa a mesma rotina de cartas da Central (enviarCec)."
      },
      {
       "para": "central-de-comunicados.aprovar-e-ligar",
       "tipo": "depende",
       "texto": "Sem template de CEC aprovado e ligado, nada é enviado ao cliente."
      },
      {
       "para": "relacionamento.enviar-clicksign",
       "tipo": "dispara",
       "texto": "Com assinatura digital ligada, a CEC abre o envio para a Clicksign."
      },
      {
       "para": "configuracoes-gerais.configurar-documentos-padroes",
       "tipo": "depende",
       "texto": "O modelo da CEC e a assinatura vêm de Documentos padrões."
      },
      {
       "para": "central-de-comunicados.acompanhar-envios",
       "tipo": "compartilha",
       "texto": "O laudo WeSend da CEC sobe ao Sienge quando o Acompanhamento é aberto."
      },
      {
       "para": "financeiro-cobranca.cancelar-contrato-nex",
       "tipo": "dispara",
       "texto": "Com a CEC emitida, o contrato segue para a avaliação de cancelamento."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.cancelar-contrato-nex",
     "nome": "Avaliar e cancelar o contrato (NEX cumprida ou distrato)",
     "objetivo": "Cancelar no Sienge o contrato de quem não regularizou, com os documentos obrigatórios na unidade.",
     "gatilho": "manual",
     "onde": "Fila de Cobrança › tag NEX cumprida › Avaliar cancelamento (ou ficha › Cancelar contrato)",
     "quem": "Operador de cobrança / back office",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Clica na tag NEX cumprida; o Integra monta o extrato e avalia o contrato."
      },
      {
       "tipo": "decisao",
       "texto": "Pagou menos de 10% e a restituição é zero?",
       "sim": "Pode seguir direto.",
       "nao": "Não segue pelo cancelamento direto."
      },
      {
       "tipo": "sistema",
       "texto": "Define as exigências: CND da prefeitura (dispensada com obra em andamento), CND da associação (loteamento fechado), print da baixa Webro."
      },
      {
       "tipo": "documento",
       "texto": "Operador anexa CND/certidão, CND da associação, print Webro e, sem NEX cumprida, o distrato assinado (o Integra confere cliente, título e unidade no texto)."
      },
      {
       "tipo": "decisao",
       "texto": "A certidão é positiva (CPD) com NEX cumprida?",
       "sim": "Pede boleto e extrato do IPTU para criar o título a pagar (ver Registro).",
       "nao": "Segue."
      },
      {
       "tipo": "operador",
       "texto": "Informa data, subtipo, iniciativa e motivo do cancelamento."
      },
      {
       "tipo": "integracao",
       "texto": "Envia os documentos para a unidade no Sienge e cancela o contrato de venda."
      },
      {
       "tipo": "sistema",
       "texto": "Registra o distrato no Follow-up CND (prazo de 10 dias para a CND).",
       "processo": "financeiro-cobranca.followup-cnd"
      },
      {
       "tipo": "fim",
       "texto": "Contrato cancelado no Sienge, documentos na unidade e acompanhamento da CND iniciado."
      }
     ],
     "automacoes": [],
     "documentos": [
      "CND/CPD da prefeitura",
      "CND da associação",
      "Print da baixa Webro",
      "Distrato assinado"
     ],
     "integracoes": [
      "Sienge"
     ],
     "travas": [
      "Sem CND (quando exigida) não cancela",
      "Arquivo que não é certidão da prefeitura é recusado",
      "Distrato precisa ser do mesmo cliente, título e unidade"
     ],
     "origem": [
      "js/nucleo/app.js: abrirAvaliacaoCancelamento",
      "js/nucleo/app.js: cancelamentoExigencias",
      "js/nucleo/app.js: cancelamentoGuardarDocsESeguir",
      "js/nucleo/app.js: enviarCancelamentoContrato"
     ],
     "ligacoes": [
      {
       "para": "sdr.avisar-fila-de-espera",
       "tipo": "dispara",
       "texto": "Com o contrato cancelado, o lote volta a Disponível; o batimento do estoque vê e avisa quem está na Fila de espera."
      },
      {
       "para": "sdr.ver-lotes-que-podem-cair",
       "tipo": "compartilha",
       "texto": "Os lotes que podem cair (suspensiva e NEX) são os cancelamentos previstos deste processo."
      },
      {
       "para": "comercial.acompanhar-vendas-e-distratos",
       "tipo": "compartilha",
       "texto": "O cancelamento entra como distrato no Dashboard Comercial, pela data do cancelamento."
      },
      {
       "para": "financeiro-cobranca.acompanhar-entrega-nex",
       "tipo": "depende",
       "texto": "O cancelamento direto exige a NEX com rito cumprido."
      },
      {
       "para": "financeiro-cobranca.gerar-distrato",
       "tipo": "depende",
       "texto": "Sem NEX cumprida, exige o distrato assinado do mesmo cliente, título e unidade."
      },
      {
       "para": "registro.titulo-iptu-cancelamento",
       "tipo": "dispara",
       "texto": "Certidão positiva com NEX cumprida pede boleto do IPTU e cria o título a pagar."
      },
      {
       "para": "financeiro-cobranca.followup-cnd",
       "tipo": "dispara",
       "texto": "O cancelamento registra o item no Follow-up CND com prazo de 10 dias."
      },
      {
       "para": "configuracoes-gerais.cadastros-cobranca",
       "tipo": "depende",
       "texto": "O motivo do cancelamento vem da lista de motivos cadastrada."
      },
      {
       "para": "registro.gerar-cnd-scod",
       "tipo": "compartilha",
       "texto": "A CND do lote exigida pode ser obtida pela SCOD."
      },
      {
       "para": "compromissario.analisar-movimentacoes",
       "tipo": "dispara",
       "texto": "O distrato no Sienge entra nas movimentações do mês para notificar prefeitura e associação."
      },
      {
       "para": "financeiro-cobranca.recebimentos-webro",
       "tipo": "depende",
       "texto": "Exige o print da baixa Webro quando houve pagamento na Webro."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.gerar-distrato",
     "nome": "Simular e gerar o termo de distrato",
     "objetivo": "Calcular a restituição do cliente, gerar o termo de distrato e colher as assinaturas.",
     "gatilho": "manual",
     "onde": "Ficha do cliente › Distrato (simulador)",
     "quem": "Operador de cobrança / relacionamento (restituição limitada pela Alçada para Distrato)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Abre o simulador a partir do contrato, escolhe o tipo (comum ou permuta) e informa despesas."
      },
      {
       "tipo": "sistema",
       "texto": "Calcula o valor pago, a restituição e aplica a alçada do perfil."
      },
      {
       "tipo": "decisao",
       "texto": "Já existe distrato em aberto para o título?",
       "sim": "Bloqueia até a baixa aprovada pelo administrador.",
       "nao": "Segue.",
       "id": "e3",
       "simPara": "__fim"
      },
      {
       "tipo": "decisao",
       "texto": "É permuta?",
       "sim": "Exige escolher as parcelas abatidas nos títulos de destino (ou o lote disponível).",
       "nao": "Pede dados bancários/Pix e o print do cartão do cliente."
      },
      {
       "tipo": "documento",
       "texto": "Exige CND do lote (dispensada com obra em andamento) e anexos de IPTU, água e energia quando pedidos."
      },
      {
       "tipo": "integracao",
       "texto": "Salva os dados bancários no cadastro do cliente no Sienge (tag DADOS BANCARIOS PARA DISTRATO)."
      },
      {
       "tipo": "documento",
       "texto": "Gera o termo pelo modelo de Documentos padrões com o preâmbulo do centro de custo e testemunhas."
      },
      {
       "tipo": "operador",
       "texto": "Confere o PDF e clica em Conferido: grava a ocorrência com o documento."
      },
      {
       "tipo": "decisao",
       "texto": "Assinatura digital ligada no distrato?",
       "sim": "Envia para a Clicksign; a unidade recebe só o PDF assinado por todos.",
       "nao": "O PDF gerado vai direto para a unidade no Sienge."
      },
      {
       "tipo": "fim",
       "texto": "Distrato registrado; o ADMINISTRADOR PRINCIPAL recebe o resumo (permuta) quando for efetivado ou assinado."
      }
     ],
     "automacoes": [
      "Leitura da Clicksign a cada 10 minutos"
     ],
     "documentos": [
      "Termo de distrato (PDF)",
      "Demonstrativo do distrato",
      "Dados bancários do cliente"
     ],
     "integracoes": [
      "Sienge",
      "Clicksign",
      "Supabase"
     ],
     "travas": [
      "Um distrato em aberto por título",
      "Contratos até 31/12/2018 exigem comissão informada",
      "Sem preâmbulo do centro de custo não gera o PDF",
      "Testemunhas não podem ser a mesma pessoa"
     ],
     "origem": [
      "js/nucleo/app.js: calculateDistrato",
      "js/nucleo/app.js: generateDistratoPDF",
      "js/nucleo/app.js: distratoConferido",
      "js/cobranca/alcada-distrato.js"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.gerar-permuta-lote",
       "tipo": "compartilha",
       "texto": "O distrato permuta escolhe um novo lote disponível do empreendimento, como a permuta de lote."
      },
      {
       "para": "financeiro-cobranca.configurar-cobranca",
       "tipo": "depende",
       "texto": "A restituição é limitada pela Alçada para Distrato do perfil."
      },
      {
       "para": "configuracoes-gerais.configurar-documentos-padroes",
       "tipo": "depende",
       "texto": "O termo sai pelo modelo e pela assinatura de Documentos padrões."
      },
      {
       "para": "configuracoes-gerais.cadastros-cobranca",
       "tipo": "depende",
       "texto": "Sem preâmbulo do centro de custo o PDF não é gerado."
      },
      {
       "para": "relacionamento.enviar-clicksign",
       "tipo": "dispara",
       "texto": "Com assinatura digital ligada, o distrato vai para a Clicksign."
      },
      {
       "para": "relacionamento.acompanhar-assinaturas",
       "tipo": "depende",
       "texto": "O PDF assinado por todos só chega à unidade pela rotina da Clicksign."
      },
      {
       "para": "relacionamento.reconhecer-lancamento-sienge",
       "tipo": "dispara",
       "texto": "Distrato assinado é conciliado com o lançamento no Sienge."
      },
      {
       "para": "relacionamento.excluir-baixar-documento",
       "tipo": "compartilha",
       "texto": "Novo distrato só depois da baixa do anterior aprovada pelo administrador."
      },
      {
       "para": "financeiro-cobranca.cancelar-contrato-nex",
       "tipo": "dispara",
       "texto": "O distrato assinado permite cancelar o contrato no Sienge."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.dashboard-historico",
     "nome": "Acompanhar o Dashboard histórico da inadimplência",
     "objetivo": "Ver a evolução diária da carteira em atraso (valor, títulos, aging, operadores) a partir das posições gravadas.",
     "gatilho": "manual",
     "onde": "Financeiro › Contas a Receber › Dashboard (Histórico)",
     "quem": "Gestores e administradores (permissão Dashboard)",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "A rotina das 07h grava a posição do dia (e a carteira ativa do batimento do estoque).",
       "processo": "seguranca.rotina-matinal"
      },
      {
       "tipo": "sistema",
       "texto": "Ao abrir, carrega todas as posições diárias do banco."
      },
      {
       "tipo": "operador",
       "texto": "Filtra por empresa, centro de custo, cidade, operador e faixa de aging."
      },
      {
       "tipo": "sistema",
       "texto": "Monta gráficos de evolução e aging; marca posições parciais suspeitas e usa a média dos vizinhos na linha."
      },
      {
       "tipo": "decisao",
       "texto": "Precisa gravar a posição de hoje manualmente?",
       "sim": "Botão salva a posição atual da fila como a de hoje.",
       "nao": "Usa a posição já gravada."
      },
      {
       "tipo": "fim",
       "texto": "Indicadores exibidos; fechamentos de mês ficam marcados para comparação."
      }
     ],
     "automacoes": [
      "Posição do dia gravada pela rotina das 07h00"
     ],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Carga parcial da fila (empresas que não responderam) não substitui a base já gravada"
     ],
     "origem": [
      "js/cobranca/dashboard-inadimplencia.js: carregarDados",
      "js/cobranca/dashboard-inadimplencia.js: persistSprintBaseline",
      "js/cobranca/dashboard-inadimplencia.js: salvarPosicaoHoje"
     ],
     "ligacoes": [
      {
       "para": "seguranca.rotina-matinal",
       "tipo": "depende",
       "texto": "A posição do dia é gravada pela rotina das 07h00."
      },
      {
       "para": "comercial.fechar-posicao-de-estoque",
       "tipo": "compartilha",
       "texto": "Usa a carteira ativa do batimento do estoque."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.importar-acionamentos",
     "nome": "Importar acionamentos da cobrança terceirizada",
     "objetivo": "Trazer para as ocorrências dos clientes os contatos registrados pela terceirizada na planilha dela.",
     "gatilho": "manual",
     "onde": "Financeiro › Contas a Receber › Importar acionamentos",
     "quem": "Usuário com permissão Importar acionamentos",
     "etapas": [
      {
       "tipo": "documento",
       "texto": "Operador escolhe a planilha Excel da terceirizada."
      },
      {
       "tipo": "sistema",
       "texto": "Lê título(s), cliente, responsável, situação, posição registrada, data/hora, data combinada e valor do acordo."
      },
      {
       "tipo": "sistema",
       "texto": "Casa o responsável da planilha com um usuário do Integra (sem achar, usa a responsável padrão)."
      },
      {
       "tipo": "operador",
       "texto": "Confere a prévia e clica em gravar."
      },
      {
       "tipo": "integracao",
       "texto": "Para cada título acha o cliente na fila ou no Sienge."
      },
      {
       "tipo": "decisao",
       "texto": "A ocorrência já existe no título (mesma data, título e texto)?",
       "sim": "Pula (não duplica).",
       "nao": "Grava como ocorrência importada, com data combinada como retorno."
      },
      {
       "tipo": "fim",
       "texto": "Resumo: ocorrências gravadas, repetidas e títulos não encontrados."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Planilha de acionamentos (Excel)"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Linha sem título ou sem posição registrada é ignorada"
     ],
     "origem": [
      "js/cobranca/importar-acionamentos.js: lerArquivo",
      "js/cobranca/importar-acionamentos.js: gravar",
      "js/cobranca/importar-acionamentos.js: operadorDaPlanilha"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.registrar-ocorrencia",
       "tipo": "dispara",
       "texto": "Cada linha da planilha vira ocorrência importada com data de retorno."
      },
      {
       "para": "configuracoes-gerais.usuarios-perfis",
       "tipo": "depende",
       "texto": "O responsável da planilha é casado com um usuário do Integra."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.clientes-zero-pago",
     "nome": "Trabalhar os clientes 0% pago",
     "objetivo": "Acompanhar quem não pagou sinal/entrada (início de contrato) e o risco de distrato.",
     "gatilho": "manual",
     "onde": "Financeiro › Contas a Receber › Clientes 0% Pago",
     "quem": "Operador de cobrança",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Separa da fila os títulos com sinal ou parcela única em aberto, ou com menos de 1% pago."
      },
      {
       "tipo": "operador",
       "texto": "Aplica filtros avançados e, se quiser, oculta quem já pagou e aguarda repasse Webro."
      },
      {
       "tipo": "decisao",
       "texto": "Precisa atualizar com o Sienge agora?",
       "sim": "Recarrega a fila no Sienge e remonta a lista.",
       "nao": "Usa a fila do dia."
      },
      {
       "tipo": "documento",
       "texto": "Gera o relatório de início de contratos (PDF ou Excel) com parcelas vencidas, corretor e previsão de cancelamento."
      },
      {
       "tipo": "operador",
       "texto": "Abre a ficha para registrar contato, gerar NEX ou boleto."
      },
      {
       "tipo": "fim",
       "texto": "Lista trabalhada; clientes elegíveis também aparecem em Notificações para a NEX."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Relatório de início de contratos (PDF/Excel)",
      "Exportação Excel"
     ],
     "integracoes": [
      "Sienge"
     ],
     "travas": [
      "No Risco de distrato do celular, a entrada Webro só conta como risco com 15 dias ou mais de atraso (a baixa da Webro chega depois do vencimento)."
     ],
     "origem": [
      "js/nucleo/app.js: loadZeroPaidTab",
      "lib/risco-cancelamento-core.js: calcularRisco",
      "js/nucleo/app.js: gerarMapaZeropaidPDF",
      "js/nucleo/app.js: exportZeropaidToExcel"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.recebimentos-webro",
       "tipo": "compartilha",
       "texto": "Oculta quem já pagou na Webro e aguarda repasse."
      },
      {
       "para": "financeiro-cobranca.gerar-nex",
       "tipo": "dispara",
       "texto": "Clientes elegíveis aparecem em Notificações para a NEX."
      },
      {
       "para": "financeiro-cobranca.gerar-distrato",
       "tipo": "compartilha",
       "texto": "O relatório de início de contratos mostra o risco e a previsão de cancelamento."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.followup-cnd",
     "nome": "Acompanhar a CND depois do distrato (Follow-up CND)",
     "objetivo": "Garantir que a certidão negativa de IPTU do lote seja obtida e anexada na unidade depois do distrato sem restituição.",
     "gatilho": "evento",
     "onde": "Financeiro › Contas a Receber › Follow-up CND (e pop-up Providenciar a CND)",
     "quem": "Operador responsável pelo distrato; supervisor acompanha",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "O cancelamento do contrato cria o item com prazo de 10 dias para a CND."
      },
      {
       "tipo": "automacao",
       "texto": "Procura no Contas a pagar do Sienge o título de IPTU da unidade e confere a baixa (uma vez por dia)."
      },
      {
       "tipo": "decisao",
       "texto": "Tem título de IPTU informado?",
       "sim": "A CND só é cobrada após a baixa + 3 dias úteis.",
       "nao": "Vale o prazo de 10 dias."
      },
      {
       "tipo": "integracao",
       "texto": "Com o prazo vencido, consulta a certidão do lote na SCOD (até 5 por rodada)."
      },
      {
       "tipo": "decisao",
       "texto": "A certidão é negativa (CND)?",
       "sim": "Sobe a CND para a unidade no Sienge e encerra o item.",
       "nao": "CPD: adia 3 dias úteis; na 2ª CPD gera alerta.",
       "id": "e5",
       "simPara": "e8"
      },
      {
       "tipo": "envio",
       "texto": "Pop-up Providenciar a CND para o operador com os lotes liberados."
      },
      {
       "tipo": "documento",
       "texto": "Operador anexa a CND em PDF; o Integra confere (OCR se for imagem) se é certidão negativa."
      },
      {
       "tipo": "fim",
       "texto": "CND gravada na unidade do Sienge e item marcado como entregue."
      }
     ],
     "automacoes": [
      "Busca de título de IPTU e consulta SCOD em segundo plano ao abrir o Integra (uma vez por dia por item)"
     ],
     "documentos": [
      "CND / CPD da prefeitura (PDF)"
     ],
     "integracoes": [
      "Sienge",
      "SCOD"
     ],
     "travas": [
      "Certidão positiva não encerra o follow-up",
      "PDF ilegível é recusado"
     ],
     "origem": [
      "js/fiscal/followup-cnd.js: registrarDoDistrato",
      "js/fiscal/followup-cnd.js: consultarScod",
      "js/fiscal/followup-cnd.js: procurarTitulo",
      "js/fiscal/followup-cnd.js: enviarCnd",
      "js/fiscal/followup-cnd.js: avisar"
     ],
     "ligacoes": [
      {
       "para": "registro.gerar-cnd-scod",
       "tipo": "compartilha",
       "texto": "Usa a mesma consulta da SCOD para obter a certidão do lote."
      },
      {
       "para": "registro.titulo-iptu-cancelamento",
       "tipo": "depende",
       "texto": "A CND só é cobrada após a baixa do título de IPTU criado no cancelamento."
      },
      {
       "para": "seguranca.alertas-automaticos",
       "tipo": "compartilha",
       "texto": "O pop-up Providenciar a CND é um dos alertas automáticos."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.followup-gestor",
     "nome": "Pedir e responder o follow-up do gestor",
     "objetivo": "O gestor pede ao operador uma atualização detalhada de um título e acompanha as respostas.",
     "gatilho": "manual",
     "onde": "Ficha do cliente › Follow-up do gestor; Financeiro › Contas a Receber › Follow-up Cobrança",
     "quem": "ADMINISTRADOR pede; operador responsável responde",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "O gestor abre a ficha e clica em pedir atualização."
      },
      {
       "tipo": "sistema",
       "texto": "Monta o resumo do contrato do momento (valores, NEX, último contato)."
      },
      {
       "tipo": "operador",
       "texto": "Escolhe o operador responsável e escreve as considerações."
      },
      {
       "tipo": "sistema",
       "texto": "Grava o pedido (aguardando) e põe a nota Follow up do Gestor nas Ocorrências."
      },
      {
       "tipo": "envio",
       "texto": "O operador recebe pop-up no login/na chegada e vê o título nos Insights da home."
      },
      {
       "tipo": "operador",
       "texto": "O operador responde (ou adia para depois nesta sessão)."
      },
      {
       "tipo": "fim",
       "texto": "Resposta fica pendurada na nota e listada em Follow-up Cobrança por situação e operador."
      }
     ],
     "automacoes": [
      "Escuta em tempo real dos pedidos pendentes"
     ],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Um pedido aberto por cliente/título",
      "A nota do gestor não conta como contato com o cliente"
     ],
     "origem": [
      "js/cobranca/followup-gestor.js: enviarPedido",
      "js/cobranca/followup-gestor.js: responder",
      "js/cobranca/followup-gestor.js: render"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.registrar-ocorrencia",
       "tipo": "compartilha",
       "texto": "O pedido grava a nota Follow up do Gestor nas Ocorrências do título."
      },
      {
       "para": "seguranca.alertas-automaticos",
       "tipo": "compartilha",
       "texto": "O operador recebe o pedido como pop-up no login."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.recebimentos-webro",
     "nome": "Conferir recebimentos Webro e lançar a baixa",
     "objetivo": "Cruzar o relatório da Webro com a fila para tirar da cobrança quem já pagou na Webro e aguarda repasse ou baixa.",
     "gatilho": "manual",
     "onde": "Financeiro › Contas a Receber › Recebimentos Webro",
     "quem": "Back office / financeiro",
     "etapas": [
      {
       "tipo": "documento",
       "texto": "Operador envia o relatório detalhado da Webro (Excel); fica guardado na nuvem."
      },
      {
       "tipo": "sistema",
       "texto": "Guarda só linhas da Moura Leite com comissão e lê a data em que a Webro pagou."
      },
      {
       "tipo": "sistema",
       "texto": "Cruza com a fila pela unidade e nome: tag 0% Pago, Boleto WEBRO ou baixa pendente e parcela vencida de mesmo valor."
      },
      {
       "tipo": "decisao",
       "texto": "Valor confere e ainda não tem a ocorrência Aguardando Baixa Webro?",
       "sim": "Lança a ocorrência com a data paga na Webro.",
       "nao": "Fica para conferência."
      },
      {
       "tipo": "sistema",
       "texto": "Comissão já repassada: conta 1 dia útil para o financeiro baixar no Sienge."
      },
      {
       "tipo": "documento",
       "texto": "Exporta o repasse pendente em Excel."
      },
      {
       "tipo": "fim",
       "texto": "Clientes pagos na Webro saem do Suspender e da cobrança até a baixa no Sienge."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Relatório detalhado da Webro (Excel)",
      "Exportação do repasse pendente"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Não relança o mesmo lote na mesma sessão"
     ],
     "origem": [
      "js/comercial/recebimentos-webro.js: aoArquivoRepasse",
      "js/comercial/recebimentos-webro.js: cruzarRepasse",
      "js/comercial/recebimentos-webro.js: lancarBaixasWebro",
      "js/comercial/recebimentos-webro.js: WebroPagamentos"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.registrar-ocorrencia",
       "tipo": "dispara",
       "texto": "Lança a ocorrência Aguardando Baixa Webro com a data paga na Webro."
      },
      {
       "para": "comercial.conferir-comissao",
       "tipo": "dispara",
       "texto": "O relatório Webro gravado aqui é lido pela conferência de comissão do Comercial."
      },
      {
       "para": "comercial.configurar-condicoes-de-pagamento",
       "tipo": "depende",
       "texto": "Parcela da Webro é identificada pela marca na condição de pagamento."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.remessa-avulsa-manual",
     "nome": "Analisar e enviar a remessa avulsa de boletos",
     "objetivo": "Gerar e mandar por e-mail o boleto do mês das parcelas que ficaram sem boleto na remessa normal.",
     "gatilho": "manual",
     "onde": "Financeiro › Contas a Receber › Remessa avulsa › Parcelas",
     "quem": "Back office financeiro",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "O batimento das 07h monta a lista: parcelas mensais/acordo do mês, sem recebimento, sem boleto e sem financiamento aberto.",
       "processo": "seguranca.rotina-matinal"
      },
      {
       "tipo": "operador",
       "texto": "Abre a tela, filtra por empresa e pode conferir de novo com o Sienge (Analisar)."
      },
      {
       "tipo": "decisao",
       "texto": "Vencimento já passou ou a parcela foi paga?",
       "sim": "Não envia; o operador contata o cliente para outra data.",
       "nao": "Pode marcar para envio."
      },
      {
       "tipo": "operador",
       "texto": "Marca as parcelas (ou contas inteiras) e clica em enviar."
      },
      {
       "tipo": "integracao",
       "texto": "Servidor busca a 2ª via no Sienge; se não existir, gera o boleto pelo conector de recebimentos."
      },
      {
       "tipo": "envio",
       "texto": "Envia o e-mail com o boleto anexo pela caixa configurada (padrão recebimentos@), com confirmação e rastreio de abertura."
      },
      {
       "tipo": "sistema",
       "texto": "Grava o envio por título e parcela (não reenvia a mesma parcela)."
      },
      {
       "tipo": "fim",
       "texto": "Aba Boletos gerados mostra entrega, leitura e abertura de cada e-mail."
      }
     ],
     "automacoes": [
      "Batimento da remessa avulsa na rotina das 07h00"
     ],
     "documentos": [
      "Boleto (PDF)",
      "E-mail ao cliente",
      "Exportação Excel"
     ],
     "integracoes": [
      "Sienge",
      "Microsoft/Outlook"
     ],
     "travas": [
      "Entrada, sinal e parcela única ficam de fora",
      "Mesma parcela não sai duas vezes"
     ],
     "origem": [
      "js/financeiro/remessa-avulsa.js: carregarBatimento",
      "js/financeiro/remessa-avulsa.js: analisar",
      "js/financeiro/remessa-avulsa.js: enviar",
      "api/_lib/remessa-avulsa-email.js: enviarItens",
      "lib/remessa-avulsa-batimento.js"
     ],
     "ligacoes": [
      {
       "para": "seguranca.rotina-matinal",
       "tipo": "depende",
       "texto": "A lista de parcelas é montada pelo batimento das 07h00."
      },
      {
       "para": "financeiro-cobranca.remessa-avulsa-automatica",
       "tipo": "compartilha",
       "texto": "Mesma lista e mesmo registro de envio: a parcela não sai duas vezes."
      },
      {
       "para": "central-de-comunicados.acompanhar-envios",
       "tipo": "compartilha",
       "texto": "Confirmações de entrega e leitura dos e-mails vêm da mesma leitura da Central."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.remessa-avulsa-automatica",
     "nome": "Enviar a remessa avulsa automaticamente",
     "objetivo": "Mandar sozinho o boleto do mês a quem está apto, deixando para o administrador os casos com parcela vencida.",
     "gatilho": "rotina",
     "onde": "Servidor (andamento visível em Remessa avulsa); pop-up de vencidas para o administrador",
     "quem": "Rotina do servidor; ADMINISTRADOR aprova as pendências de vencidas",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "De hora em hora, das 08h55 às 17h55, lê a lista do batimento de hoje."
      },
      {
       "tipo": "decisao",
       "texto": "Batimento de hoje concluído, opção ligada e não é o 1º dia útil do mês?",
       "sim": "Segue.",
       "nao": "Não envia nada hoje.",
       "id": "e2",
       "naoPara": "__fim"
      },
      {
       "tipo": "sistema",
       "texto": "Separa as parcelas aptas: vencimento de hoje em diante e sem envio feito."
      },
      {
       "tipo": "integracao",
       "texto": "Confere no Sienge se o título tem parcela vencida em aberto."
      },
      {
       "tipo": "decisao",
       "texto": "Tem parcela vencida?",
       "sim": "Cria pendência do boleto da vencida para o OK do administrador (pop-up).",
       "nao": "Envia o boleto do mês por e-mail."
      },
      {
       "tipo": "sistema",
       "texto": "Erro passageiro (ex.: limite do Sienge) tenta de novo nas próximas rodadas, até 5 vezes no dia."
      },
      {
       "tipo": "fim",
       "texto": "Andamento gravado (enviados, erros, faltam); continua sozinho em partes até acabar."
      }
     ],
     "automacoes": [
      "Remessa avulsa automática: de hora em hora às :55, das 08h55 às 17h55 de Brasília"
     ],
     "documentos": [
      "Boleto (PDF)",
      "E-mail ao cliente"
     ],
     "integracoes": [
      "Sienge",
      "Microsoft/Outlook"
     ],
     "travas": [
      "Não roda no 1º dia útil do mês (dia da remessa mensal)",
      "Sem conferir as vencidas, não envia",
      "Trava contra duas rodadas ao mesmo tempo"
     ],
     "origem": [
      "api/_lib/morning-warmup.js: remessa-avulsa-auto",
      "api/_lib/remessa-avulsa-email.js: criarPendenciaVencida",
      "js/financeiro/remessa-avulsa.js: avisarVencidas",
      "vercel.json: /api/remessa-avulsa-auto"
     ],
     "ligacoes": [
      {
       "para": "seguranca.rotina-matinal",
       "tipo": "depende",
       "texto": "Só envia com o batimento de hoje concluído."
      },
      {
       "para": "financeiro-cobranca.remessa-avulsa-manual",
       "tipo": "dispara",
       "texto": "Parcela com vencida vira pendência para o OK do administrador na Remessa avulsa."
      },
      {
       "para": "seguranca.saude-rotinas",
       "tipo": "compartilha",
       "texto": "Rotina agendada de hora em hora acompanhada na saúde das rotinas."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.honorarios-externos",
     "nome": "Apurar os honorários externos (R Cordeiro)",
     "objetivo": "Conferir o fechamento mensal da cobrança externa contra o Sienge e mandar o faturamento ao financeiro.",
     "gatilho": "manual",
     "onde": "Financeiro › Contas a Receber › Honorários externos",
     "quem": "Financeiro / controladoria",
     "etapas": [
      {
       "tipo": "documento",
       "texto": "Operador envia o Excel de prestação de contas da R Cordeiro."
      },
      {
       "tipo": "integracao",
       "texto": "Busca no Sienge as parcelas pagas no período (por data de pagamento)."
      },
      {
       "tipo": "sistema",
       "texto": "Cruza por título e parcela e calcula o teto: 10% do valor corrigido, só em parcela paga com 31 dias ou mais de atraso."
      },
      {
       "tipo": "decisao",
       "texto": "O honorário cobrado passa do teto ou a parcela tem menos de 31 dias?",
       "sim": "Marca Cobrou a mais / Não aplica.",
       "nao": "OK ou Desconto dado."
      },
      {
       "tipo": "sistema",
       "texto": "Grava a apuração do mês (histórico por competência)."
      },
      {
       "tipo": "envio",
       "texto": "Envia o e-mail de faturamento (empresa › nota › centro de custo) ao financeiro, saindo da financeiro@."
      },
      {
       "tipo": "fim",
       "texto": "Apuração salva com o envio do e-mail registrado; exportação em Excel disponível."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Fechamento da R Cordeiro (Excel)",
      "E-mail de faturamento",
      "Exportação da apuração"
     ],
     "integracoes": [
      "Sienge",
      "Microsoft/Outlook",
      "Supabase"
     ],
     "travas": [
      "Pode cobrar menos (desconto), nunca mais que o teto",
      "Destinatários e textos vêm só da configuração"
     ],
     "origem": [
      "js/financeiro/honorarios-externos.js: apurar",
      "js/financeiro/honorarios-externos.js: salvar",
      "js/financeiro/honorarios-externos.js: abrirEnvio",
      "api/_lib/honorarios-email.js"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.relatorios-cr",
       "tipo": "compartilha",
       "texto": "Os dois apuram honorários de cobrança sobre parcelas pagas no Sienge (externo x boletos do Integra)."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.relatorios-cr",
     "nome": "Consultar os relatórios de cobrança",
     "objetivo": "Acompanhar honorários dos boletos gerados, descontos de juros, ranking de recebimentos e comissão interna por competência.",
     "gatilho": "manual",
     "onde": "Financeiro › Contas a Receber › Relatórios",
     "quem": "Gestores; perfil terceirizado vê só a aba Honorários e os próprios boletos",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Cada boleto gerado pela ficha fica registrado com multa, juros, honorários e operador."
      },
      {
       "tipo": "operador",
       "texto": "Escolhe a competência e a aba (Honorários, Desconto de juros, Ranking, Comissão interna)."
      },
      {
       "tipo": "integracao",
       "texto": "Consulta no Sienge a situação das parcelas de cada boleto (pagos não são consultados de novo)."
      },
      {
       "tipo": "operador",
       "texto": "Filtra por empresa, cidade, empreendimento e operador."
      },
      {
       "tipo": "sistema",
       "texto": "Agrupa e soma; calcula a comissão interna pelas regras de Honorários internos."
      },
      {
       "tipo": "fim",
       "texto": "Relatório na tela, com exportação."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Relatório de honorários e comissão"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Operador terceirizado só vê os próprios registros"
     ],
     "origem": [
      "js/cobranca/relatorio-honorarios.js: HonorariosReport.load",
      "js/cobranca/relatorio-honorarios.js: record",
      "js/cobranca/relatorio-honorarios.js: comissaoGrupos"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.gerar-boleto-vencidas",
       "tipo": "depende",
       "texto": "O relatório lê os boletos registrados pela ficha do cliente."
      },
      {
       "para": "financeiro-cobranca.configurar-cobranca",
       "tipo": "depende",
       "texto": "A comissão interna usa as regras de Honorários internos."
      }
     ]
    },
    {
     "id": "financeiro-cobranca.configurar-cobranca",
     "nome": "Configurar as regras da cobrança",
     "objetivo": "Definir a régua de dias, a atribuição de operadores, alçadas e demais parâmetros que a fila e a ficha usam.",
     "gatilho": "manual",
     "onde": "Financeiro › Contas a Receber › Configurações",
     "quem": "Administrador / quem tem a ação de regras de cobrança",
     "etapas": [
      {
       "tipo": "decisao",
       "texto": "O usuário tem a ação regras de cobrança?",
       "sim": "Abre na Régua de Cobrança.",
       "nao": "Abre nas Regras de Negociação."
      },
      {
       "tipo": "operador",
       "texto": "Régua de Cobrança: ajusta os marcos (terceirizada, análise jurídica, jurídico)."
      },
      {
       "tipo": "operador",
       "texto": "Atribuição de Operadores: regras por cidade, centro de custo, tipo (interno, terceirizada, advogado)."
      },
      {
       "tipo": "operador",
       "texto": "Fila, Férias e ausências, Envio de relatórios, Regras de Negociação e Cartão de crédito."
      },
      {
       "tipo": "operador",
       "texto": "Alçada para Desconto e Alçada para Distrato por perfil; Honorários internos, Taxa de cessão e Score do cliente."
      },
      {
       "tipo": "sistema",
       "texto": "Grava as configurações; a fila é recalculada na próxima montagem."
      },
      {
       "tipo": "fim",
       "texto": "Regras valem para todos os operadores (os templates de aviso ficam na Central de Comunicados › Réguas)."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Acesso por permissão da tela e da ação regras de cobrança"
     ],
     "origem": [
      "js/nucleo/app.js: switchRegrasTab",
      "js/nucleo/app.js: renderRulesSettingsTable",
      "js/cobranca/alcada-desconto.js",
      "js/cobranca/alcada-distrato.js",
      "index.html: tab-regras-cobranca"
     ],
     "ligacoes": [
      {
       "para": "central-de-comunicados.criar-template",
       "tipo": "compartilha",
       "texto": "Os templates de aviso da régua ficam na Central de Comunicados, não aqui."
      },
      {
       "para": "configuracoes-gerais.usuarios-perfis",
       "tipo": "compartilha",
       "texto": "As alçadas de desconto e distrato são definidas por perfil de usuário."
      }
     ]
    }
   ]
  },
  {
   "id": "central-de-comunicados",
   "nome": "Central de Comunicados",
   "icone": "📣",
   "resumo": "Réguas e templates de e-mail e WhatsApp aos clientes (inadimplentes, adimplentes, quitados e eventos), com envio pelo Outlook ou pela WeSend, aprovação, acompanhamento e respostas.",
   "processos": [
    {
     "id": "central-de-comunicados.criar-template",
     "nome": "Criar ou editar um template de comunicado",
     "objetivo": "Montar o texto, o público, o gatilho e o canal de um aviso ao cliente.",
     "gatilho": "manual",
     "onde": "Financeiro › Contas a Receber › Central de Comunicados › Réguas / Templates › Novo",
     "quem": "Usuário com permissão Central de e-mail › editar",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe público: inadimplentes (por tag da fila), adimplentes, quitados ou ativos, com filtros de empresa, empreendimento e cidade."
      },
      {
       "tipo": "operador",
       "texto": "Escolhe o gatilho: dias de atraso, manual, compra, quitação, suspensão ou CEC."
      },
      {
       "tipo": "operador",
       "texto": "Escreve título e texto com variáveis (nome, parcelas, boleto, extrato, QR Code), por modelo visual, sugestão pronta ou IA."
      },
      {
       "tipo": "operador",
       "texto": "Define destino (e-mails do contrato ou fixo), remetente, janela de envio, frequência e intervalo."
      },
      {
       "tipo": "decisao",
       "texto": "Inadimplentes?",
       "sim": "Pode marcar WeSend, NEX anexa, WhatsApp WeSend, boleto válido ou gerado e Dommus.",
       "nao": "Sai só pelo e-mail comum."
      },
      {
       "tipo": "sistema",
       "texto": "Revisa o português; com erro, não salva até corrigir."
      },
      {
       "tipo": "sistema",
       "texto": "Valida campos (tag, dias, e-mails, template de WhatsApp, vencimento do boleto de 1 a 7 dias úteis)."
      },
      {
       "tipo": "fim",
       "texto": "Template gravado como pendente e desligado; mudar o texto de um aprovado volta para pendente."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Claude (revisão e sugestão por IA)",
      "WeSend",
      "Supabase"
     ],
     "travas": [
      "Evento de compra/quitação e adimplentes não usam WeSend",
      "Carta de suspensão/CEC precisa sair pela WeSend"
     ],
     "origem": [
      "js/nucleo/central-email.js: editar",
      "js/nucleo/central-email.js: salvarAgora",
      "js/nucleo/central-email.js: revisarAntesDeSalvar",
      "js/nucleo/central-email-sugestoes.js",
      "api/_lib/central-email-ia.js"
     ],
     "ligacoes": [
      {
       "para": "central-de-comunicados.aprovar-e-ligar",
       "tipo": "dispara",
       "texto": "Todo template salvo fica pendente e desligado até o administrador aprovar e ligar a régua."
      },
      {
       "para": "financeiro-cobranca.classificar-tag-da-fila",
       "tipo": "depende",
       "texto": "O público de inadimplentes é escolhido pela tag da Fila de Cobrança."
      },
      {
       "para": "configuracoes-gerais.configurar-documentos-padroes",
       "tipo": "compartilha",
       "texto": "A NEX anexa ao template sai do modelo de carta mantido em Documentos padrões."
      }
     ]
    },
    {
     "id": "central-de-comunicados.aprovar-e-ligar",
     "nome": "Aprovar o template e ligar a régua",
     "objetivo": "Garantir que só textos revisados pelo administrador sejam enviados aos clientes.",
     "gatilho": "evento",
     "onde": "Pop-up Aprovar template (ao entrar no Integra) e coluna 2. Régua da Central",
     "quem": "ADMINISTRADOR aprova e liga; criador é avisado",
     "etapas": [
      {
       "tipo": "envio",
       "texto": "Ao entrar no Integra, o administrador recebe o pop-up com os templates pendentes."
      },
      {
       "tipo": "operador",
       "texto": "Abre cada template e vê a prévia com um cliente real da tag (e o extrato)."
      },
      {
       "tipo": "decisao",
       "texto": "O texto está bom?",
       "sim": "Aprova o texto (passo 1 de 2).",
       "nao": "Edita e salva de novo.",
       "id": "e3",
       "naoPara": "__fim"
      },
      {
       "tipo": "operador",
       "texto": "Pode mandar um teste para um cliente só (administrador ou back office)."
      },
      {
       "tipo": "operador",
       "texto": "Liga a régua no interruptor (passo 2), que só libera em template aprovado."
      },
      {
       "tipo": "envio",
       "texto": "Se o template foi aprovado e ficou desligado, o criador recebe aviso no próximo acesso."
      },
      {
       "tipo": "fim",
       "texto": "Template aprovado e ligado entra nos disparos automáticos."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Só o administrador aprova e liga",
      "Teste de back office conta como teste (não é notificação)"
     ],
     "origem": [
      "js/nucleo/central-email.js: avisar",
      "js/nucleo/central-email.js: abrirAprovacao",
      "js/nucleo/central-email.js: aprovar",
      "js/nucleo/central-email.js: forcarEnvio"
     ],
     "ligacoes": [
      {
       "para": "central-de-comunicados.criar-template",
       "tipo": "depende",
       "texto": "Só aprova templates criados ou editados na Central; reprovar devolve para edição."
      },
      {
       "para": "central-de-comunicados.disparo-regua-do-dia",
       "tipo": "dispara",
       "texto": "Template aprovado e ligado passa a entrar nos disparos automáticos do dia."
      },
      {
       "para": "central-de-comunicados.carta-suspensao-cec",
       "tipo": "dispara",
       "texto": "A carta de suspensão e a CEC só saem se houver template do tipo aprovado e ligado."
      },
      {
       "para": "seguranca.alertas-automaticos",
       "tipo": "compartilha",
       "texto": "O pop-up de templates pendentes ao entrar no Integra é um dos alertas automáticos ligáveis pelo administrador."
      }
     ]
    },
    {
     "id": "central-de-comunicados.disparo-regua-do-dia",
     "nome": "Disparar a régua do dia (inadimplentes)",
     "objetivo": "Enviar a cada inadimplente o aviso do template no dia em que o atraso bate com os dias configurados.",
     "gatilho": "rotina",
     "onde": "Automático; acompanhado em Central de Comunicados › Fila do dia",
     "quem": "Sistema (no navegador de produção com a fila carregada)",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "A cada 2 minutos, com a fila do dia carregada, o Integra verifica se pode disparar (no máximo a cada 30 min)."
      },
      {
       "tipo": "decisao",
       "texto": "A fila em memória é de hoje e está na janela do template (padrão dias úteis, 8h às 18h)?",
       "sim": "Segue.",
       "nao": "Espera.",
       "id": "e2",
       "naoPara": "__fim"
      },
      {
       "tipo": "sistema",
       "texto": "Para cada template aprovado e ligado, pega os clientes da tag com o atraso do dia (prazo em fim de semana/feriado vai no próximo dia útil)."
      },
      {
       "tipo": "sistema",
       "texto": "Tira quem já recebeu hoje, a terceirizada (se marcado) e quem pagou há menos dias que o exigido."
      },
      {
       "tipo": "documento",
       "texto": "Template com NEX anexa: gera o PDF da NEX de cada cliente (bloqueia sub judice e NEX válida nos 90 dias)."
      },
      {
       "tipo": "integracao",
       "texto": "O servidor confere aprovação, janela, cota e e-mail do cliente no Sienge; anexa extrato/boleto do Sienge."
      },
      {
       "tipo": "decisao",
       "texto": "Template pela WeSend?",
       "sim": "Envia pela WeSend (e WhatsApp com a NEX, se marcado).",
       "nao": "Envia pelo Microsoft 365 com confirmação de entrega/leitura e rastreio."
      },
      {
       "tipo": "sistema",
       "texto": "Grava o envio, a ocorrência na ficha com data de retorno para o operador e, se houve NEX, o histórico da NEX."
      },
      {
       "tipo": "fim",
       "texto": "Um envio por template, cliente e título por dia; tag Reenviar Jurídico passa a Alterar p/ Sub judice Sienge."
      }
     ],
     "automacoes": [
      "Verificação a cada 2 minutos no navegador de produção",
      "Eventos de compra e quitação no mesmo ciclo"
     ],
     "documentos": [
      "E-mail",
      "NEX (PDF)",
      "Extrato (PDF)",
      "Boleto (PDF)"
     ],
     "integracoes": [
      "Sienge",
      "WeSend",
      "Microsoft/Outlook",
      "Dommus (hoje desligado)",
      "Supabase"
     ],
     "travas": [
      "Template pendente ou desligado não sai",
      "Não repete o mesmo template para o mesmo título no dia seguinte",
      "Cota WeSend esgotada não envia e tenta no próximo dia"
     ],
     "origem": [
      "js/nucleo/central-email.js: dispararDoDia",
      "js/nucleo/central-email.js: clientesDoTemplate",
      "js/nucleo/central-email.js: itensComNex",
      "js/nucleo/central-email-janela.js",
      "api/_lib/central-email-enviar.js"
     ],
     "ligacoes": [
      {
       "para": "central-de-comunicados.aprovar-e-ligar",
       "tipo": "depende",
       "texto": "Só dispara templates aprovados e ligados."
      },
      {
       "para": "financeiro-cobranca.montar-fila-do-dia",
       "tipo": "depende",
       "texto": "Só roda com a fila do dia carregada; os clientes e o atraso vêm dela."
      },
      {
       "para": "financeiro-cobranca.classificar-tag-da-fila",
       "tipo": "depende",
       "texto": "Pega os clientes pela tag da fila; no fim muda a tag Reenviar Jurídico para Alterar p/ Sub judice Sienge."
      },
      {
       "para": "financeiro-cobranca.gerar-nex",
       "tipo": "compartilha",
       "texto": "Gera a NEX do cliente e grava no mesmo histórico de NEX, com o mesmo bloqueio de sub judice e de NEX válida em 90 dias."
      },
      {
       "para": "financeiro-cobranca.acompanhar-entrega-nex",
       "tipo": "dispara",
       "texto": "A NEX enviada pela régua entra no rito de 30 dias e no acompanhamento de entrega."
      },
      {
       "para": "financeiro-cobranca.registrar-ocorrencia",
       "tipo": "compartilha",
       "texto": "Cada envio grava ocorrência na ficha com data de retorno para o operador."
      },
      {
       "para": "central-de-comunicados.cota-wesend",
       "tipo": "depende",
       "texto": "Antes de enviar pela WeSend o servidor reserva vaga na cota do mês."
      },
      {
       "para": "central-de-comunicados.acompanhar-envios",
       "tipo": "dispara",
       "texto": "Os envios gravados passam a ser acompanhados (entrega, leitura e laudo)."
      },
      {
       "para": "central-de-comunicados.respostas-clientes",
       "tipo": "dispara",
       "texto": "As respostas dos clientes aos e-mails da régua viram ocorrência Receptivo."
      },
      {
       "para": "central-de-comunicados.disparar-agora",
       "tipo": "compartilha",
       "texto": "Forçar envio usa o mesmo template e a mesma regra de um envio por cliente e título."
      }
     ]
    },
    {
     "id": "central-de-comunicados.disparar-agora",
     "nome": "Disparar agora ou forçar envio de um template",
     "objetivo": "Mandar um comunicado manual (adimplentes, quitados, ativos, campanhas) ou adiantar uma régua de inadimplentes.",
     "gatilho": "manual",
     "onde": "Central de Comunicados › Réguas/Templates › Disparar agora / Forçar envio",
     "quem": "ADMINISTRADOR",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Clica em Disparar agora (manual) ou Forçar envio (régua de inadimplentes)."
      },
      {
       "tipo": "decisao",
       "texto": "Público é adimplentes, quitados ou ativos?",
       "sim": "Lê a lista na Posição de Estoque do servidor.",
       "nao": "Usa a fila: todos da tag com atraso igual ou maior que o do template."
      },
      {
       "tipo": "decisao",
       "texto": "O batimento de hoje da Posição de Estoque fechou?",
       "sim": "Segue.",
       "nao": "Pede confirmação; o envio fica marcado como sem batimento fechado."
      },
      {
       "tipo": "operador",
       "texto": "Confere o resumo (quantidade, público, destino, remetente, repetição) e confirma."
      },
      {
       "tipo": "integracao",
       "texto": "Envia em lotes de 8 e mostra o progresso."
      },
      {
       "tipo": "sistema",
       "texto": "Quem já recebeu este template não recebe de novo (disparo único) ou respeita o intervalo (recorrente)."
      },
      {
       "tipo": "fim",
       "texto": "Resumo de enviados, já recebidos e erros; detalhe no Acompanhamento."
      }
     ],
     "automacoes": [],
     "documentos": [
      "E-mail"
     ],
     "integracoes": [
      "Microsoft/Outlook",
      "WeSend",
      "Supabase"
     ],
     "travas": [
      "Só administrador; o servidor confere o perfil",
      "Adimplentes e quitados nunca pela WeSend"
     ],
     "origem": [
      "js/nucleo/central-email.js: dispararEstoque",
      "js/nucleo/central-email.js: forcarEnvio",
      "api/_lib/central-email-publico.js",
      "api/_lib/central-email-enviar.js"
     ],
     "ligacoes": [
      {
       "para": "central-de-comunicados.criar-template",
       "tipo": "depende",
       "texto": "Dispara um template já criado na Central."
      },
      {
       "para": "comercial.fechar-posicao-de-estoque",
       "tipo": "depende",
       "texto": "Adimplentes, quitados e ativos vêm da Posição de Estoque; sem o batimento de hoje fechado pede confirmação."
      },
      {
       "para": "financeiro-cobranca.montar-fila-do-dia",
       "tipo": "depende",
       "texto": "Forçar envio de inadimplentes usa a fila do dia (todos da tag com atraso igual ou maior)."
      },
      {
       "para": "central-de-comunicados.acompanhar-envios",
       "tipo": "dispara",
       "texto": "O detalhe de cada envio fica no Acompanhamento."
      },
      {
       "para": "central-de-comunicados.cota-wesend",
       "tipo": "compartilha",
       "texto": "Envios pela WeSend consomem a mesma cota mensal."
      }
     ]
    },
    {
     "id": "central-de-comunicados.carta-suspensao-cec",
     "nome": "Enviar carta de suspensão ou CEC pela WeSend",
     "objetivo": "Mandar ao cliente, com carimbo do tempo, a carta gerada num ato do contrato.",
     "gatilho": "evento",
     "onde": "Disparado pela ficha: Suspender contrato ou Gerar CEC",
     "quem": "Usuário que efetiva a suspensão ou gera a CEC",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Efetiva a suspensão do contrato ou gera a CEC na ficha."
      },
      {
       "tipo": "decisao",
       "texto": "Há template do tipo (suspensão/CEC) aprovado e ligado?",
       "sim": "Usa o mais recente aprovado.",
       "nao": "Não envia; devolve sem-template.",
       "id": "e2",
       "naoPara": "__fim"
      },
      {
       "tipo": "decisao",
       "texto": "CEC para cliente sub judice?",
       "sim": "Não envia.",
       "nao": "Segue.",
       "id": "e3",
       "simPara": "__fim"
      },
      {
       "tipo": "documento",
       "texto": "Anexa o PDF da carta como documento principal."
      },
      {
       "tipo": "envio",
       "texto": "Servidor envia pela WeSend (e WhatsApp na CEC, se o template tiver)."
      },
      {
       "tipo": "sistema",
       "texto": "Grava o envio e a ocorrência na ficha (suspensão sem data de retorno)."
      },
      {
       "tipo": "automacao",
       "texto": "Quando entregue, o laudo da WeSend sobe para a unidade no Sienge."
      },
      {
       "tipo": "fim",
       "texto": "Carta entregue com laudo; envio visível no Acompanhamento e na aba WeSend."
      }
     ],
     "automacoes": [
      "Laudos de suspensão/CEC enviados ao Sienge (no máximo a cada 30 min por navegador)"
     ],
     "documentos": [
      "Carta de suspensão (PDF)",
      "CEC (PDF)",
      "Laudo WeSend"
     ],
     "integracoes": [
      "WeSend",
      "Sienge"
     ],
     "travas": [
      "Template de carta só sai pelo ato do contrato, nunca pela régua",
      "PDF da carta é obrigatório"
     ],
     "origem": [
      "js/nucleo/central-email.js: enviarSuspensao",
      "js/nucleo/central-email.js: enviarCec",
      "js/nucleo/central-email.js: laudosSuspensaoParaSienge",
      "api/_lib/central-email-enviar.js"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.gerar-cec",
       "tipo": "depende",
       "texto": "A CEC gerada na ficha chama este envio pela WeSend."
      },
      {
       "para": "financeiro-cobranca.clientes-zero-pago",
       "tipo": "depende",
       "texto": "A suspensão do contrato 0% pago (cláusula suspensiva) gera a carta enviada aqui."
      },
      {
       "para": "financeiro-cobranca.cancelar-contrato-nex",
       "tipo": "compartilha",
       "texto": "Suspender o contrato também cancela o título no Sienge e grava CND e documentos na unidade."
      },
      {
       "para": "central-de-comunicados.aprovar-e-ligar",
       "tipo": "depende",
       "texto": "Só envia com template de suspensão ou CEC aprovado e ligado."
      },
      {
       "para": "central-de-comunicados.cota-wesend",
       "tipo": "depende",
       "texto": "Cada carta pela WeSend reserva vaga na cota mensal."
      },
      {
       "para": "central-de-comunicados.acompanhar-envios",
       "tipo": "dispara",
       "texto": "O envio e o laudo ficam visíveis no Acompanhamento e na aba WeSend."
      },
      {
       "para": "financeiro-cobranca.registrar-ocorrencia",
       "tipo": "compartilha",
       "texto": "Grava a ocorrência do envio na ficha do cliente."
      }
     ]
    },
    {
     "id": "central-de-comunicados.acompanhar-envios",
     "nome": "Acompanhar envios, confirmações e laudos",
     "objetivo": "Ver se cada comunicado foi entregue, lido ou aberto e manter a NEX/cartas atualizadas com a entrega.",
     "gatilho": "manual",
     "onde": "Central de Comunicados › Acompanhamento / WeSend",
     "quem": "Operadores e administrador (excluir envio só administrador)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe o período (padrão 7 dias) e filtra por título, cliente, template ou situação."
      },
      {
       "tipo": "integracao",
       "texto": "Lê as confirmações de entrega e leitura na caixa de envio (ao abrir, no máximo a cada 10 min, ou no botão)."
      },
      {
       "tipo": "integracao",
       "texto": "Para os envios WeSend, consulta entrega, abertura e o laudo com carimbo do tempo."
      },
      {
       "tipo": "automacao",
       "texto": "NEX entregue pela WeSend: marca ENTREGUE, o laudo vira o AR Digital e sobe para o Sienge."
      },
      {
       "tipo": "decisao",
       "texto": "NEX com 30 dias e validade jurídica?",
       "sim": "Laudo vai para os Anexos Jurídico do cliente.",
       "nao": "Pagamento posterior: anota que a NEX ficou sem validade."
      },
      {
       "tipo": "documento",
       "texto": "Baixa PDF do envio, NEX anexa, laudos em lote e carimbos do WhatsApp."
      },
      {
       "tipo": "fim",
       "texto": "Situação de cada envio atualizada; exportação da aba WeSend em Excel."
      }
     ],
     "automacoes": [
      "Sincronização de laudos WeSend no máximo a cada 30 min por navegador"
     ],
     "documentos": [
      "PDF do e-mail enviado",
      "Laudo WeSend",
      "Exportação Excel"
     ],
     "integracoes": [
      "Microsoft/Outlook",
      "WeSend",
      "Sienge"
     ],
     "travas": [
      "Excluir envio só o administrador (apaga também a ocorrência ligada)"
     ],
     "origem": [
      "js/nucleo/central-email.js: carregarAcompanhamento",
      "js/nucleo/central-email.js: atualizarConfirmacoes",
      "js/nucleo/central-email.js: nexWesendEntregues",
      "js/nucleo/app.js: nexWesendJuridico",
      "api/_lib/central-email-confirmacoes.js"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.acompanhar-entrega-nex",
       "tipo": "compartilha",
       "texto": "NEX entregue pela WeSend é marcada ENTREGUE e o laudo vira o AR Digital do rito de 30 dias."
      },
      {
       "para": "financeiro-cobranca.gerar-cec",
       "tipo": "dispara",
       "texto": "A NEX entregue com 30 dias e validade jurídica libera a CEC."
      },
      {
       "para": "central-de-comunicados.cota-wesend",
       "tipo": "compartilha",
       "texto": "Lê os mesmos envios WeSend que contam na cota do mês."
      },
      {
       "para": "juridico.carteira-sub-judice",
       "tipo": "compartilha",
       "texto": "NEX com validade jurídica manda o laudo para os anexos jurídicos do cliente."
      }
     ]
    },
    {
     "id": "central-de-comunicados.cota-wesend",
     "nome": "Controlar a cota mensal da WeSend",
     "objetivo": "Evitar estourar o contrato da WeSend (e-mail e WhatsApp) e avisar antes do limite.",
     "gatilho": "evento",
     "onde": "Central de Comunicados › WeSend (barra da cota)",
     "quem": "ADMINISTRADOR configura; servidor controla",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Define limite mensal e % de alerta de cada canal (padrão 400 e 80%) e e-mails de alerta."
      },
      {
       "tipo": "sistema",
       "texto": "A cada envio WeSend, o servidor reserva uma vaga contando os envios do mês."
      },
      {
       "tipo": "decisao",
       "texto": "Cota esgotada?",
       "sim": "Não envia e não grava o dia; tenta de novo depois.",
       "nao": "Envia.",
       "id": "e3",
       "simPara": "__fim"
      },
      {
       "tipo": "envio",
       "texto": "Ao cruzar o % de alerta ou esgotar, envia aviso por e-mail."
      },
      {
       "tipo": "sistema",
       "texto": "Se o envio falhar, devolve a vaga reservada."
      },
      {
       "tipo": "fim",
       "texto": "Uso do mês visível na barra da cota."
      }
     ],
     "automacoes": [],
     "documentos": [
      "E-mail de alerta da cota"
     ],
     "integracoes": [
      "WeSend",
      "Supabase"
     ],
     "travas": [
      "Contador é a própria tabela de envios do mês"
     ],
     "origem": [
      "lib/wesend-cota.js",
      "js/nucleo/central-email.js: gravarCota",
      "api/_lib/central-email-enviar.js"
     ],
     "ligacoes": [
      {
       "para": "central-de-comunicados.disparo-regua-do-dia",
       "tipo": "compartilha",
       "texto": "Cada envio WeSend da régua reserva e, se falhar, devolve a vaga da cota."
      }
     ]
    },
    {
     "id": "central-de-comunicados.respostas-clientes",
     "nome": "Tratar as respostas dos clientes (caixa recebimentos@)",
     "objetivo": "Transformar respostas e e-mails dos clientes em ocorrências e pendências para o operador da carteira.",
     "gatilho": "rotina",
     "onde": "Automático; aviso na Agenda do operador",
     "quem": "Rotina do servidor; operador da carteira responde; administrador vê os não identificados",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "A cada 30 minutos o servidor lê as respostas aos e-mails da Central (Re: assunto)."
      },
      {
       "tipo": "sistema",
       "texto": "Guarda o texto da resposta no envio e grava ocorrência Receptivo com retorno no dia para o operador."
      },
      {
       "tipo": "automacao",
       "texto": "Às :07 e :37 de cada hora lê toda a caixa recebimentos@."
      },
      {
       "tipo": "decisao",
       "texto": "O e-mail é de um único cliente do cadastro?",
       "sim": "Vira ocorrência Receptivo e pendência do operador.",
       "nao": "Vários clientes: o operador identifica; bancos e sistemas: só o administrador vê."
      },
      {
       "tipo": "operador",
       "texto": "Responde pelo Integra ou marca como resolvida."
      },
      {
       "tipo": "fim",
       "texto": "Mensagem respondida (pelo Integra ou Outlook) ou resolvida; sai do aviso da Agenda."
      }
     ],
     "automacoes": [
      "Respostas da Central a cada 30 minutos",
      "Leitura da caixa recebimentos@ às :07 e :37 de cada hora"
     ],
     "documentos": [
      "E-mails recebidos"
     ],
     "integracoes": [
      "Microsoft/Outlook",
      "Supabase"
     ],
     "travas": [
      "Confirmações automáticas (entregue, lida, ausente) não contam como mensagem"
     ],
     "origem": [
      "api/_lib/central-email-confirmacoes.js",
      "api/_lib/caixa-recebimentos.js",
      "js/nucleo/caixa-respostas.js",
      "vercel.json: /api/central-email-respostas, /api/caixa-recebimentos-rotina"
     ],
     "ligacoes": [
      {
       "para": "central-de-comunicados.disparo-regua-do-dia",
       "tipo": "depende",
       "texto": "Lê as respostas dos clientes aos e-mails enviados pela Central."
      },
      {
       "para": "financeiro-cobranca.registrar-ocorrencia",
       "tipo": "dispara",
       "texto": "Cada resposta vira ocorrência Receptivo com retorno no dia para o operador da carteira."
      },
      {
       "para": "app-do-cliente.abrir-atendimento",
       "tipo": "compartilha",
       "texto": "Pedidos do cliente chegam também pelo app; os dois caem para a equipe tratar."
      }
     ]
    }
   ]
  },
  {
   "id": "juridico",
   "nome": "Jurídico",
   "icone": "⚖️",
   "resumo": "Carteira sub judice, fases processuais, processos da empresa (autora ou ré), custas e reembolsos, circularização para auditoria e reintegração de posse.",
   "processos": [
    {
     "id": "juridico.carteira-sub-judice",
     "nome": "Acompanhar a cobrança sub judice",
     "objetivo": "Ver os clientes em processo judicial com fase, data da fase, aging e valor atualizado.",
     "gatilho": "manual",
     "onde": "Jurídico › Cobrança Sub judice",
     "quem": "Jurídico e apoio jurídico (permissão Sub judice)",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Separa da fila os títulos sub judice no Sienge e os marcados sub judice no Integra."
      },
      {
       "tipo": "operador",
       "texto": "Filtra por operador/advogado e por filtros avançados; ordena por atraso, valor ou atualização."
      },
      {
       "tipo": "decisao",
       "texto": "Precisa marcar um título como sub judice só no Integra?",
       "sim": "Back office marca na ficha; o título sai da cobrança comum.",
       "nao": "Segue."
      },
      {
       "tipo": "operador",
       "texto": "Abre a ficha para registrar a ocorrência judicial ou abre o Mapa Jurídico.",
       "processo": "juridico.registrar-ocorrencia-judicial"
      },
      {
       "tipo": "documento",
       "texto": "Exporta a lista em Excel."
      },
      {
       "tipo": "fim",
       "texto": "Carteira sub judice acompanhada por fase."
      }
     ],
     "automacoes": [
      "Mesma carga da fila das 07h00"
     ],
     "documentos": [
      "Exportação Excel"
     ],
     "integracoes": [
      "Sienge"
     ],
     "travas": [
      "Sub judice não recebe NEX, CEC nem boleto pelo Integra",
      "Marcar sub judice no Integra só perfil back office"
     ],
     "origem": [
      "js/nucleo/app.js: switchTab (subjudice)",
      "js/nucleo/app.js: clientIsSubjudiceIntegra",
      "js/nucleo/app.js: userCanMarkSubjudiceIntegra",
      "js/nucleo/app.js: exportSubjudiceToExcel"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.montar-fila-do-dia",
       "tipo": "depende",
       "texto": "A lista sub judice é separada da fila de cobrança do dia."
      },
      {
       "para": "financeiro-cobranca.classificar-tag-da-fila",
       "tipo": "compartilha",
       "texto": "Marcar sub judice no Integra tira o título da cobrança comum e das tags da fila."
      },
      {
       "para": "juridico.registrar-ocorrencia-judicial",
       "tipo": "dispara",
       "texto": "Da lista o operador abre a ficha para registrar a fase processual."
      },
      {
       "para": "juridico.mapa-juridico",
       "tipo": "dispara",
       "texto": "A mesma carteira sub judice alimenta o Mapa Jurídico."
      },
      {
       "para": "app-do-cliente.boleto-vencidas",
       "tipo": "compartilha",
       "texto": "Cliente sub judice tem o boleto de vencidas tratado de forma diferente no app."
      },
      {
       "para": "sdr.listar-venda-nao-recomendada",
       "tipo": "compartilha",
       "texto": "Cliente sub judice entra na lista de venda não recomendada."
      },
      {
       "para": "financeiro-cobranca.gerar-nex",
       "tipo": "compartilha",
       "texto": "A NEX confere se o cliente já está sub judice antes de ser gerada."
      }
     ]
    },
    {
     "id": "juridico.registrar-ocorrencia-judicial",
     "nome": "Registrar a ocorrência judicial (fase processual)",
     "objetivo": "Registrar o andamento do processo do cliente e guardar acordos judiciais na unidade.",
     "gatilho": "manual",
     "onde": "Ficha do cliente › Cobrança judicial (também por Fila › Enviar/Reenviar Jurídico)",
     "quem": "Jurídico / apoio jurídico",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Da fila (tag Enviar/Reenviar Jurídico), abre a ficha; a aba judicial aparece com o aviso para registrar a ocorrência."
      },
      {
       "tipo": "decisao",
       "texto": "O cliente ainda está sub judice?",
       "sim": "Segue.",
       "nao": "Bloqueia: registre em Ocorrências e Promessas."
      },
      {
       "tipo": "operador",
       "texto": "Escolhe a fase processual, descreve os detalhes e informa o prazo quando pedido."
      },
      {
       "tipo": "decisao",
       "texto": "É acordo judicial?",
       "sim": "Exige PDF do acordo, data e tag do anexo.",
       "nao": "Segue.",
       "id": "e4",
       "naoPara": "e6"
      },
      {
       "tipo": "integracao",
       "texto": "Envia o acordo para a unidade no Sienge; se falhar, a ocorrência não é gravada."
      },
      {
       "tipo": "sistema",
       "texto": "Grava a ocorrência judicial; a fase alimenta Mapa Jurídico, Reintegração e Circularização."
      },
      {
       "tipo": "fim",
       "texto": "Fase atualizada na ficha e na lista Sub judice."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Acordo judicial (PDF)"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Ficha de cliente sub judice esconde Ocorrências, Boletos, Vizinhos e Comportamento; Outros Contratos aparece para todos, menos o ADVOGADO COBRANÇA",
      "Acordo judicial só em PDF"
     ],
     "origem": [
      "js/nucleo/app.js: enviarParaJuridico",
      "js/nucleo/app.js: saveJudicialOccurrence"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.classificar-tag-da-fila",
       "tipo": "depende",
       "texto": "Chega pela tag Enviar/Reenviar Jurídico da fila."
      },
      {
       "para": "financeiro-cobranca.registrar-ocorrencia",
       "tipo": "compartilha",
       "texto": "Cliente que não está mais sub judice volta a ser registrado em Ocorrências e Promessas."
      },
      {
       "para": "juridico.mapa-juridico",
       "tipo": "dispara",
       "texto": "A fase gravada atualiza o Mapa Jurídico."
      },
      {
       "para": "juridico.reintegracao-posse",
       "tipo": "dispara",
       "texto": "Fase de reintegração na ocorrência põe o cliente no painel de reintegração."
      },
      {
       "para": "juridico.circularizacao",
       "tipo": "dispara",
       "texto": "A última ocorrência define se o processo está ativo ou encerrado na circularização."
      },
      {
       "para": "configuracoes-gerais.tags-tipos-documento",
       "tipo": "depende",
       "texto": "O acordo judicial vai para a unidade no Sienge com uma tag de anexo."
      }
     ]
    },
    {
     "id": "juridico.mapa-juridico",
     "nome": "Consultar o Mapa Jurídico",
     "objetivo": "Ver indicadores da carteira sub judice, a distribuição por fases e o histórico da posição.",
     "gatilho": "manual",
     "onde": "Jurídico › Mapa Jurídico",
     "quem": "Jurídico e gestores",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Usa a lista sub judice da fila (carrega a fila se ainda não estiver na memória)."
      },
      {
       "tipo": "sistema",
       "texto": "Calcula a posição do dia (valor, títulos, clientes, atraso médio, por empreendimento) e grava no histórico."
      },
      {
       "tipo": "operador",
       "texto": "Filtra por empresa, empreendimento, fase ou cliente."
      },
      {
       "tipo": "integracao",
       "texto": "Ao abrir um cliente, lê no Sienge o extrato do título e os recebimentos do período."
      },
      {
       "tipo": "operador",
       "texto": "Navega pelas fases processuais e abre a ficha do cliente."
      },
      {
       "tipo": "fim",
       "texto": "Mapa montado; filtros mantidos ao voltar para a tela."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "js/nucleo/app.js: openMapaJuridico",
      "js/nucleo/app.js: mapaJuridicoPosicaoViva",
      "js/nucleo/app.js: mapaJuridicoPersistirPosicao",
      "js/nucleo/app.js: mapaJuridicoRenderStages"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.montar-fila-do-dia",
       "tipo": "depende",
       "texto": "Usa a lista sub judice da fila do dia (carrega a fila se preciso)."
      }
     ]
    },
    {
     "id": "juridico.abrir-processo",
     "nome": "Abrir um processo (empresa autora ou ré)",
     "objetivo": "Cadastrar um processo em que a empresa do grupo processa ou é processada, ligado ao cliente/título quando houver.",
     "gatilho": "manual",
     "onde": "Jurídico › Processos › + Novo processo",
     "quem": "Usuário com permissão de editar Processos",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe quem processa: empresa autora ou cliente/terceiro autor."
      },
      {
       "tipo": "operador",
       "texto": "Pesquisa a outra parte: cliente (por título, CPF, nome), credor do Sienge, prefeitura ou terceiro."
      },
      {
       "tipo": "operador",
       "texto": "Informa número CNJ, valor da causa, motivo (fluxo) e anexa o PDF do processo."
      },
      {
       "tipo": "decisao",
       "texto": "Número com 20 dígitos, valor > 0, motivo escolhido e PDF anexo?",
       "sim": "Grava.",
       "nao": "Bloqueia com o aviso do campo."
      },
      {
       "tipo": "sistema",
       "texto": "Grava o processo e os anexos; liga ao título a receber do cliente quando aberto pelo título."
      },
      {
       "tipo": "fim",
       "texto": "Processo entra na esteira, na primeira etapa do fluxo do motivo."
      }
     ],
     "automacoes": [
      "Importação em lote por planilha (colunas pelo cabeçalho, com conferência no Sienge)"
     ],
     "documentos": [
      "PDF do processo",
      "Planilha de importação"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "PDF do processo é obrigatório",
      "Número no padrão CNJ"
     ],
     "origem": [
      "js/juridico/processo-contra.js: abrir",
      "js/juridico/processo-contra.js: pesquisar",
      "js/juridico/processo-contra.js: importarGravar"
     ],
     "ligacoes": [
      {
       "para": "juridico.configurar-fluxos",
       "tipo": "depende",
       "texto": "O motivo escolhido define o fluxo e a primeira etapa do processo."
      },
      {
       "para": "juridico.andar-processo-esteira",
       "tipo": "dispara",
       "texto": "Processo gravado entra na esteira de etapas."
      },
      {
       "para": "juridico.circularizacao",
       "tipo": "dispara",
       "texto": "Os processos cadastrados entram na planilha de circularização."
      },
      {
       "para": "juridico.incluir-custas",
       "tipo": "compartilha",
       "texto": "As custas são lançadas buscando o processo cadastrado."
      }
     ]
    },
    {
     "id": "juridico.andar-processo-esteira",
     "nome": "Andar o processo na esteira de etapas",
     "objetivo": "Acompanhar cada processo pelas etapas do fluxo, com prazos, notas e anexos.",
     "gatilho": "manual",
     "onde": "Jurídico › Processos › lista (clicar na linha abre a ficha do processo)",
     "quem": "Jurídico (permissão de editar)",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Lista em andamento primeiro, com prazos vencidos no topo (início da etapa + dias do fluxo)."
      },
      {
       "tipo": "operador",
       "texto": "Abre a ficha do processo, registra notas internas e anexos por etapa e marca sub-etapas."
      },
      {
       "tipo": "operador",
       "texto": "Consulta as custas judiciais ligadas ao processo."
      },
      {
       "tipo": "decisao",
       "texto": "Avançar ou voltar etapa?",
       "sim": "Avançar marca a etapa como concluída e inicia a próxima.",
       "nao": "Voltar desfaz a etapa anterior e registra no histórico."
      },
      {
       "tipo": "decisao",
       "texto": "Era a última etapa?",
       "sim": "Pede confirmação e encerra o processo.",
       "nao": "Segue na próxima etapa.",
       "id": "e5",
       "naoPara": "e2"
      },
      {
       "tipo": "fim",
       "texto": "Linha do tempo do processo atualizada; encerrado sai de Processos em andamento."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Anexos das notas e do processo"
     ],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Só quem pode editar move etapas"
     ],
     "origem": [
      "js/juridico/processo-contra.js: etapaInfo",
      "js/juridico/processo-contra.js: moverEtapa",
      "js/juridico/processo-contra.js: encerrarProcesso",
      "js/juridico/processo-contra.js: adicionarNota"
     ],
     "ligacoes": [
      {
       "para": "juridico.configurar-fluxos",
       "tipo": "depende",
       "texto": "Etapas, sub-etapas e prazos vêm do fluxo configurado."
      },
      {
       "para": "juridico.incluir-custas",
       "tipo": "compartilha",
       "texto": "A ficha do processo mostra as custas judiciais lançadas para ele."
      }
     ]
    },
    {
     "id": "juridico.incluir-custas",
     "nome": "Incluir custas judiciais a reembolsar",
     "objetivo": "Registrar guias e comprovantes de custas pagas no processo, para reembolso posterior.",
     "gatilho": "manual",
     "onde": "Financeiro › Pagar reembolso › Incluir (a ficha do cliente só consulta)",
     "quem": "Jurídico / quem pode incluir reembolso",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Busca o cliente ou o processo."
      },
      {
       "tipo": "sistema",
       "texto": "Completa nome, CPF, processo e títulos do cliente."
      },
      {
       "tipo": "operador",
       "texto": "Informa tipo(s) de custa, valor e data, e anexa guias, comprovantes e outros arquivos."
      },
      {
       "tipo": "documento",
       "texto": "Envia os arquivos para o armazenamento."
      },
      {
       "tipo": "sistema",
       "texto": "Grava a custa como pendente de liberação."
      },
      {
       "tipo": "fim",
       "texto": "Custa aparece na aba Liberar do Pagar reembolso e na ficha do cliente (consulta)."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Guia de custas",
      "Comprovante de pagamento"
     ],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Só para título sub judice no Sienge ou marcado no Integra"
     ],
     "origem": [
      "js/financeiro/pagar-reembolso.js: abrirIncluir",
      "js/financeiro/pagar-reembolso.js: escolherAlvo",
      "js/juridico/custas-judiciais.js: salvar"
     ],
     "ligacoes": [
      {
       "para": "juridico.pagar-reembolso",
       "tipo": "dispara",
       "texto": "Custa gravada fica pendente na aba Liberar do Pagar reembolso."
      }
     ]
    },
    {
     "id": "juridico.pagar-reembolso",
     "nome": "Liberar o reembolso de custas e gerar o título a pagar",
     "objetivo": "Transformar as custas pendentes em título a pagar REEM no Sienge, já com pagamento e anexos.",
     "gatilho": "manual",
     "onde": "Jurídico › Pagar reembolso › Liberar",
     "quem": "Quem pode editar o Pagar reembolso (quem só consulta abre nos programados)",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Lista as custas pendentes e completa empresa, centro de custo e unidade pelo título no Sienge."
      },
      {
       "tipo": "operador",
       "texto": "Marca as custas e clica em Liberar; confere o resumo por título."
      },
      {
       "tipo": "integracao",
       "texto": "Cria no Sienge o título a pagar (credor fixo, documento REEM, vencimento em 10 dias) com rateio da parametrização de parceiros."
      },
      {
       "tipo": "decisao",
       "texto": "O Sienge recusou o rateio?",
       "sim": "Tenta 100% no centro de custo do título e avisa qual rateio foi recusado.",
       "nao": "Segue."
      },
      {
       "tipo": "integracao",
       "texto": "Informa o pagamento por depósito Itaú (ou Pix) e anexa guias e comprovantes."
      },
      {
       "tipo": "sistema",
       "texto": "Marca as custas como liberadas com o número do título."
      },
      {
       "tipo": "automacao",
       "texto": "O batimento das 07h e a tela conferem no Sienge quando o título foi pago.",
       "processo": "seguranca.rotina-matinal"
      },
      {
       "tipo": "fim",
       "texto": "Custas em Programados até o pagamento; depois em Pagos."
      }
     ],
     "automacoes": [
      "Conferência de pagamento dos títulos REEM na rotina das 07h00"
     ],
     "documentos": [
      "Título a pagar REEM",
      "Guias e comprovantes anexados"
     ],
     "integracoes": [
      "Sienge",
      "Itaú"
     ],
     "travas": [
      "Nº do documento no Sienge com no máximo 20 caracteres",
      "Unidade do título precisa existir no centro de custo"
     ],
     "origem": [
      "js/financeiro/pagar-reembolso.js: liberar",
      "js/financeiro/pagar-reembolso.js: gerarGrupo",
      "js/financeiro/pagar-reembolso.js: rateio",
      "lib/reembolso-batimento.js"
     ],
     "ligacoes": [
      {
       "para": "juridico.incluir-custas",
       "tipo": "depende",
       "texto": "Só libera custas já incluídas e pendentes."
      },
      {
       "para": "parceiros-e-socios.configurar-parceria",
       "tipo": "depende",
       "texto": "O rateio do título REEM sai da Parametrização de Parceiro."
      },
      {
       "para": "contas-a-pagar.consultar-conferir-titulos",
       "tipo": "dispara",
       "texto": "O título REEM criado no Sienge entra na conferência do Gerar Pagamento para ser pago."
      },
      {
       "para": "seguranca.auditoria-sistema",
       "tipo": "compartilha",
       "texto": "A geração do título de reembolso é registrada na auditoria."
      },
      {
       "para": "seguranca.rotina-matinal",
       "tipo": "depende",
       "texto": "O batimento das 7h confere no Sienge se o reembolso foi pago."
      }
     ]
    },
    {
     "id": "juridico.circularizacao",
     "nome": "Gerar a planilha de circularização para a auditoria",
     "objetivo": "Montar a lista de processos contingentes para o advogado classificar a probabilidade de perda.",
     "gatilho": "manual",
     "onde": "Jurídico › Circularização auditoria",
     "quem": "Jurídico / controladoria",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe a data de referência (padrão: último dia do ano)."
      },
      {
       "tipo": "sistema",
       "texto": "Junta os sub judice da cobrança (Sienge e Integra) e os processos da tela Processos."
      },
      {
       "tipo": "integracao",
       "texto": "Completa empreendimento e unidade pelo estoque e pelo contrato no Sienge; lê UF e natureza pelo número CNJ."
      },
      {
       "tipo": "sistema",
       "texto": "Define a situação na data: fora, ativo ou encerrado, pela última ocorrência judicial."
      },
      {
       "tipo": "operador",
       "texto": "Tira ou devolve processos da circularização (fica gravado para todos)."
      },
      {
       "tipo": "documento",
       "texto": "Gera o Excel Planilha dos processos contingentes."
      },
      {
       "tipo": "fim",
       "texto": "Planilha pronta para o advogado preencher probabilidade (CPC 25), valor, depósito e success fee."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Planilha dos processos contingentes (Excel)"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "js/juridico/circularizacao.js"
     ],
     "ligacoes": [
      {
       "para": "juridico.carteira-sub-judice",
       "tipo": "depende",
       "texto": "Junta os sub judice da cobrança (Sienge e Integra)."
      },
      {
       "para": "comercial.fechar-posicao-de-estoque",
       "tipo": "compartilha",
       "texto": "Empreendimento e unidade são completados pelo estoque."
      }
     ]
    },
    {
     "id": "juridico.reintegracao-posse",
     "nome": "Acompanhar a reintegração de posse",
     "objetivo": "Listar os clientes nas fases de reintegração e as pendências práticas de cada um.",
     "gatilho": "manual",
     "onde": "Jurídico › Reintegração de posse",
     "quem": "Jurídico / engenharia (editar conforme permissão)",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Pega os clientes cuja última ocorrência judicial está numa fase de reintegração."
      },
      {
       "tipo": "sistema",
       "texto": "Agrupa por fase: mandado, oficial de justiça, realizar, avaliação, vistoria, prefeitura."
      },
      {
       "tipo": "operador",
       "texto": "Responde no painel: tem morador, precisa caminhão, chaveiro, local dos móveis."
      },
      {
       "tipo": "decisao",
       "texto": "Já passou da avaliação da engenharia?",
       "sim": "Pede valor comercial e se precisa demolir/limpar o terreno.",
       "nao": "Segue nas pendências da fase."
      },
      {
       "tipo": "sistema",
       "texto": "Grava as respostas e recalcula o que falta."
      },
      {
       "tipo": "fim",
       "texto": "Lista de pendências por cliente atualizada."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "js/juridico/reintegracao-posse.js: universo",
      "js/juridico/reintegracao-posse.js: pendencias",
      "js/juridico/reintegracao-posse.js: responder"
     ]
    },
    {
     "id": "juridico.configurar-fluxos",
     "nome": "Configurar os fluxos de processo do Jurídico",
     "objetivo": "Definir as etapas, sub-etapas e prazos usados na esteira de cada motivo de processo.",
     "gatilho": "manual",
     "onde": "Jurídico › Configurações",
     "quem": "Permissão Configurações do Jurídico; responsável pelo fluxo e seu gestor editam",
     "etapas": [
      {
       "tipo": "decisao",
       "texto": "O usuário tem acesso às Configurações do Jurídico?",
       "sim": "Abre a lista de fluxos.",
       "nao": "Bloqueia com aviso.",
       "id": "e1",
       "naoPara": "__fim"
      },
      {
       "tipo": "operador",
       "texto": "Filtra por responsável ou nome e abre, cria ou copia um fluxo."
      },
      {
       "tipo": "operador",
       "texto": "Monta as etapas (com filhas e netas) e os dias de cada uma."
      },
      {
       "tipo": "decisao",
       "texto": "O fluxo já está em uso por processo?",
       "sim": "Não pode ser apagado; fica com a responsável do Jurídico.",
       "nao": "Pode apagar."
      },
      {
       "tipo": "sistema",
       "texto": "Grava na nuvem; renomear propaga o nome para os processos."
      },
      {
       "tipo": "fim",
       "texto": "Fluxos prontos para os motivos de Processos."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Quem cria é o responsável; o gestor imediato também edita e troca o responsável"
     ],
     "origem": [
      "js/juridico/fluxos-processo.js",
      "js/nucleo/app.js: switchTab (juridico-config)"
     ]
    }
   ]
  },
  {
   "id": "registro",
   "nome": "Registro",
   "icone": "🏠",
   "resumo": "Controle do IPTU dos lotes pela SCOD (situação, débitos e CND) e título a pagar de IPTU no cancelamento com certidão positiva.",
   "processos": [
    {
     "id": "registro.consultar-iptu-scod",
     "nome": "Consultar a situação de IPTU dos lotes na SCOD",
     "objetivo": "Ver débitos de IPTU por imóvel e conferir se o proprietário na prefeitura é o titular do contrato.",
     "gatilho": "manual",
     "onde": "Registro › Scod – Controle de IPTU",
     "quem": "Usuário com permissão Scod",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Clica em consultar."
      },
      {
       "tipo": "integracao",
       "texto": "Lê na SCOD todos os imóveis em páginas, com situação (débito no ano, anos anteriores, a vencer, quitado)."
      },
      {
       "tipo": "integracao",
       "texto": "Lê o status de cada lote na Posição de Estoque (quitado, adimplente, inadimplente, distratado, estoque)."
      },
      {
       "tipo": "sistema",
       "texto": "Cruza pelo código Sienge no nome ou pela unidade do empreendimento."
      },
      {
       "tipo": "decisao",
       "texto": "O proprietário na prefeitura é o titular no Sienge?",
       "sim": "Confere.",
       "nao": "Nome diverge (só compromissário igual = escritura não transferida)."
      },
      {
       "tipo": "operador",
       "texto": "Filtra por situação, empreendimento e abre as parcelas de cada imóvel."
      },
      {
       "tipo": "fim",
       "texto": "Lista de imóveis com débitos e divergências; exportação em Excel."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Exportação Excel"
     ],
     "integracoes": [
      "SCOD",
      "Supabase"
     ],
     "travas": [
      "A última consulta fica guardada só no navegador do usuário logado (apagada ao sair) e abre na hora; a SCOD é relida em segundo plano, 3 páginas por vez; se ela falhar, ficam os dados guardados com aviso",
      "Página menor automática quando a SCOD devolve erro"
     ],
     "origem": [
      "js/cobranca/scod.js: consultar",
      "js/cobranca/scod.js: classificar",
      "js/cobranca/scod.js: aplicarLote",
      "api/_lib/scod-proxy.js"
     ],
     "ligacoes": [
      {
       "para": "comercial.fechar-posicao-de-estoque",
       "tipo": "depende",
       "texto": "Usa a situação de cada lote (quitado, adimplente, inadimplente, distratado, estoque) gravada na posição de estoque."
      },
      {
       "para": "registro.gerar-cnd-scod",
       "tipo": "compartilha",
       "texto": "Mesma tela e mesma consulta à SCOD; a CND é pedida a partir do imóvel listado aqui."
      },
      {
       "para": "compromissario.notificar-prefeitura",
       "tipo": "compartilha",
       "texto": "Nome divergente na prefeitura indica troca de compromissário não comunicada, que é tratada na notificação à prefeitura."
      }
     ]
    },
    {
     "id": "registro.gerar-cnd-scod",
     "nome": "Gerar a CND do lote pela SCOD",
     "objetivo": "Obter a certidão de IPTU de um imóvel direto da SCOD.",
     "gatilho": "manual",
     "onde": "Registro › Scod › imóvel › CND",
     "quem": "Usuário com permissão Scod",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Clica no botão CND do imóvel."
      },
      {
       "tipo": "integracao",
       "texto": "Pede a certidão na SCOD."
      },
      {
       "tipo": "decisao",
       "texto": "A SCOD devolveu o documento?",
       "sim": "Abre o PDF em nova guia (ou baixa).",
       "nao": "Mostra o motivo do erro.",
       "id": "e3",
       "naoPara": "__fim"
      },
      {
       "tipo": "documento",
       "texto": "Certidão em PDF disponível para o usuário."
      },
      {
       "tipo": "fim",
       "texto": "CND obtida (o Follow-up CND usa a mesma consulta automaticamente)."
      }
     ],
     "automacoes": [
      "Follow-up CND consulta a SCOD sozinho para os distratos com prazo vencido"
     ],
     "documentos": [
      "CND/CPD (PDF)"
     ],
     "integracoes": [
      "SCOD"
     ],
     "travas": [],
     "origem": [
      "js/cobranca/scod.js: baixarCnd",
      "js/fiscal/followup-cnd.js: consultarScod"
     ]
    },
    {
     "id": "registro.titulo-iptu-cancelamento",
     "nome": "Criar o título a pagar de IPTU no cancelamento com CPD",
     "objetivo": "Quando o contrato é cancelado pela NEX, sem restituição e com certidão positiva, a empresa assume o IPTU e paga à prefeitura.",
     "gatilho": "manual",
     "onde": "Avaliar cancelamento › Cancelar contrato (bloco IPTU)",
     "quem": "Operador que cancela o contrato",
     "etapas": [
      {
       "tipo": "decisao",
       "texto": "NEX cumprida e a certidão é positiva (CPD)?",
       "sim": "Abre o bloco do IPTU.",
       "nao": "Cancelamento segue sem título de IPTU.",
       "id": "e1",
       "naoPara": "__fim"
      },
      {
       "tipo": "documento",
       "texto": "Operador anexa boleto e extrato do IPTU; o Integra lê valor e vencimento do boleto."
      },
      {
       "tipo": "operador",
       "texto": "Confirma a prefeitura (credor) e o plano financeiro de IPTU."
      },
      {
       "tipo": "integracao",
       "texto": "Cria no Sienge o título a pagar IPTU com descrição IPTU - centro - unidade, rateio da parametrização e departamento Tesouraria."
      },
      {
       "tipo": "integracao",
       "texto": "Anexa CPD, boleto, extrato, cálculo da restituição com IPTU, NEX e AR/laudo no título."
      },
      {
       "tipo": "integracao",
       "texto": "Sobe boleto, extrato e cálculo também na unidade."
      },
      {
       "tipo": "decisao",
       "texto": "Faltou algum anexo?",
       "sim": "Botão para tentar de novo só os anexos.",
       "nao": "Conclui.",
       "id": "e7",
       "simPara": "e5"
      },
      {
       "tipo": "fim",
       "texto": "Título de IPTU no Sienge e acompanhado no Follow-up CND (baixa = IPTU pago)."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Boleto e extrato do IPTU",
      "CPD",
      "Cálculo da restituição com IPTU (PDF)",
      "NEX e AR"
     ],
     "integracoes": [
      "Sienge"
     ],
     "travas": [
      "Nada roda sozinho: só no botão de cancelar",
      "Valor, vencimento, credor e plano obrigatórios"
     ],
     "origem": [
      "js/cobranca/iptu-cancelamento.js: executar",
      "js/nucleo/app.js: cancelamentoIptuPede",
      "js/nucleo/app.js: cancelamentoIptuExecutar"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.cancelar-contrato-nex",
       "tipo": "depende",
       "texto": "É um bloco do cancelamento do contrato: só abre quando o contrato é cancelado pela NEX."
      },
      {
       "para": "financeiro-cobranca.acompanhar-entrega-nex",
       "tipo": "depende",
       "texto": "Precisa da NEX entregue e do AR/laudo, que são anexados ao título."
      },
      {
       "para": "registro.gerar-cnd-scod",
       "tipo": "depende",
       "texto": "Precisa da certidão positiva (CPD) do lote obtida na SCOD."
      },
      {
       "para": "financeiro-cobranca.followup-cnd",
       "tipo": "dispara",
       "texto": "O título de IPTU criado passa a ser acompanhado no Follow-up CND até a baixa."
      },
      {
       "para": "contas-a-pagar.consultar-conferir-titulos",
       "tipo": "dispara",
       "texto": "O título a pagar de IPTU entra no contas a pagar para ser conferido e pago à prefeitura."
      }
     ]
    }
   ]
  },
  {
   "id": "compromissario",
   "nome": "Compromissário (Prefeituras e Associações)",
   "icone": "🏛️",
   "resumo": "Notificação mensal às prefeituras e associações de loteamento das trocas de compromissário (vendas, distratos e cessões).",
   "processos": [
    {
     "id": "compromissario.configurar-prefeituras",
     "nome": "Configurar empreendimentos e prefeituras",
     "objetivo": "Dizer quais empreendimentos notificam e como cada prefeitura recebe (e-mail, portal, modelo).",
     "gatilho": "manual",
     "onde": "Compromissário › Prefeituras › Parâmetros / Configurações",
     "quem": "Usuário com permissão Compromissário (Prefeituras)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Liga ou desliga a notificação por empreendimento."
      },
      {
       "tipo": "sistema",
       "texto": "Lê no Acompanhamento de obra a data de entrega do TVO de cada empreendimento."
      },
      {
       "tipo": "operador",
       "texto": "Por cidade: e-mail da prefeitura ou portal, login, requerimento especial, agrupar envios e modelo de texto."
      },
      {
       "tipo": "sistema",
       "texto": "Grava local e na nuvem, sem deixar registro vazio apagar e-mail/portal já configurado."
      },
      {
       "tipo": "fim",
       "texto": "Cidades configuradas ficam prontas para notificar."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Incorporação só notifica os lotes de exceção",
      "Empreendimento sem TVO entregue ainda não notifica"
     ],
     "origem": [
      "js/cobranca/compromissario.js: renderParametrosTab",
      "js/cobranca/compromissario.js: openConfigModal",
      "js/cobranca/compromissario.js: saveConfigModal",
      "js/cobranca/compromissario.js: prefeituraStatus"
     ],
     "ligacoes": [
      {
       "para": "engenharia.atualizar-previsoes-de-obra",
       "tipo": "depende",
       "texto": "A data do TVO vem da Previsão TVO Cliente do Acompanhamento de obra."
      },
      {
       "para": "engenharia.analisar-custo-da-obra",
       "tipo": "depende",
       "texto": "O TVO entregue é confirmado pelo botão TVO ENTREGUE no Custo da obra."
      },
      {
       "para": "compromissario.notificar-prefeitura",
       "tipo": "dispara",
       "texto": "Cidades configuradas ficam prontas para notificar (e-mail, portal, modelo)."
      }
     ]
    },
    {
     "id": "compromissario.declarar-cessoes",
     "nome": "Declarar as cessões do mês",
     "objetivo": "Registrar, por empresa, o relatório de cessões de direitos (ou a ausência delas) na competência.",
     "gatilho": "manual",
     "onde": "Compromissário › Prefeituras › Parâmetros (competência) › Cessões",
     "quem": "Usuário do Compromissário",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Informa a competência e clica em buscar lançamentos."
      },
      {
       "tipo": "integracao",
       "texto": "Em segundo plano, busca no Sienge os contratos de venda e os distratos do mês."
      },
      {
       "tipo": "documento",
       "texto": "Para cada empresa da carteira, envia o relatório de cessão (Excel/CSV) ou declara que não houve."
      },
      {
       "tipo": "sistema",
       "texto": "Lê as cessões (data, título, contrato, cliente) e localiza a unidade de cada uma."
      },
      {
       "tipo": "decisao",
       "texto": "Todas as empresas declaradas?",
       "sim": "Libera analisar e notificar.",
       "nao": "Bloqueia a aba Notificar.",
       "id": "e5",
       "naoPara": "__fim"
      },
      {
       "tipo": "fim",
       "texto": "Cessões da competência gravadas."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Relatório de cessões (Excel/CSV)"
     ],
     "integracoes": [
      "Sienge"
     ],
     "travas": [
      "Sem competência não lança cessões",
      "Notificar só com todas as empresas declaradas"
     ],
     "origem": [
      "js/cobranca/compromissario.js: avancarBuscarLancamentos",
      "js/cobranca/compromissario.js: onCessaoFile",
      "js/cobranca/compromissario.js: parseCessaoReportFile",
      "js/cobranca/compromissario.js: isCessaoGateReady"
     ],
     "ligacoes": [
      {
       "para": "compromissario.analisar-movimentacoes",
       "tipo": "dispara",
       "texto": "Com todas as empresas declaradas, libera a análise das movimentações."
      },
      {
       "para": "relacionamento.gerar-cessao-direitos",
       "tipo": "compartilha",
       "texto": "As cessões declaradas são as mesmas transferências feitas no Relacionamento."
      }
     ]
    },
    {
     "id": "compromissario.analisar-movimentacoes",
     "nome": "Analisar as movimentações do mês",
     "objetivo": "Saber quais unidades mudaram de compromissário e precisam ser comunicadas.",
     "gatilho": "manual",
     "onde": "Compromissário › Prefeituras › Analisar movimentações › Notificar",
     "quem": "Usuário do Compromissário",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Junta vendas, distratos e cessões do mês, por unidade."
      },
      {
       "tipo": "sistema",
       "texto": "Descarta distrato e revenda no mesmo mês e empreendimentos que não notificam."
      },
      {
       "tipo": "decisao",
       "texto": "É a virada do TVO (mês seguinte à entrega)?",
       "sim": "Entram todas as unidades vendidas até o TVO; só o último cliente vai.",
       "nao": "Só as movimentações da competência."
      },
      {
       "tipo": "decisao",
       "texto": "Cessão sem mudança de titular?",
       "sim": "Não precisa notificar.",
       "nao": "Entra na lista."
      },
      {
       "tipo": "integracao",
       "texto": "Busca nos Anexos os contratos/termos de cada movimentação."
      },
      {
       "tipo": "fim",
       "texto": "Lista por cidade com documentos e situação (notificado ou não)."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Contrato de venda",
      "Distrato",
      "Cessão de direitos"
     ],
     "integracoes": [
      "Sienge"
     ],
     "travas": [],
     "origem": [
      "js/cobranca/compromissario.js: concluirMovimentos",
      "js/cobranca/compromissario.js: buildMovements",
      "js/cobranca/compromissario.js: viradaTvoDoMes",
      "js/cobranca/compromissario.js: movementNeedsPrefectureNotify"
     ],
     "ligacoes": [
      {
       "para": "compromissario.declarar-cessoes",
       "tipo": "depende",
       "texto": "Usa as cessões declaradas da competência."
      },
      {
       "para": "compromissario.configurar-prefeituras",
       "tipo": "depende",
       "texto": "Descarta empreendimentos que não notificam e usa a data do TVO."
      },
      {
       "para": "compromissario.notificar-prefeitura",
       "tipo": "dispara",
       "texto": "A lista por cidade segue para a notificação da prefeitura."
      },
      {
       "para": "compromissario.notificar-associacao",
       "tipo": "dispara",
       "texto": "As mesmas movimentações seguem para as associações de loteamento fechado."
      },
      {
       "para": "comercial.enviar-anexos-ao-sienge",
       "tipo": "compartilha",
       "texto": "Busca nos Anexos da unidade os contratos e termos enviados ao Sienge."
      }
     ]
    },
    {
     "id": "compromissario.notificar-prefeitura",
     "nome": "Notificar a prefeitura da troca de compromissário",
     "objetivo": "Comunicar à prefeitura cada movimentação com os documentos, por e-mail registrado ou portal com protocolo.",
     "gatilho": "manual",
     "onde": "Compromissário › Prefeituras › Notificar",
     "quem": "Usuário do Compromissário",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Anexa os PDFs da movimentação (cessão exige o PDF da cessão de direitos).",
       "id": "e1"
      },
      {
       "tipo": "decisao",
       "texto": "TVO entregue e contrato ainda não notificado?",
       "sim": "Segue.",
       "nao": "Bloqueia ou pede confirmação para notificar de novo.",
       "id": "e2"
      },
      {
       "tipo": "decisao",
       "texto": "A prefeitura usa portal?",
       "sim": "Gera o requerimento (se especial), operador protocola no portal e informa o nº de protocolo.",
       "nao": "Monta o e-mail pelo modelo da cidade (individual ou agrupado).",
       "id": "e3"
      },
      {
       "tipo": "documento",
       "texto": "Sobe os anexos para o armazenamento.",
       "id": "e4"
      },
      {
       "tipo": "envio",
       "texto": "Envia pela recebimentos@ com anexos, confirmação de entrega/leitura e rastreio de abertura.",
       "id": "e5"
      },
      {
       "id": "c1",
       "tipo": "externo",
       "texto": "Prefeitura recebe e lê a notificação (leitura acompanhada no Follow-up)"
      },
      {
       "tipo": "sistema",
       "texto": "Grava o envio e o Follow-up da competência.",
       "id": "e6"
      },
      {
       "tipo": "fim",
       "texto": "Movimentação marcada como notificada; status do e-mail no Follow-up.",
       "id": "e7"
      }
     ],
     "automacoes": [
      "Confirmações de entrega/leitura lidas junto com as da Central"
     ],
     "documentos": [
      "E-mail à prefeitura",
      "Requerimento especial",
      "PDFs da movimentação"
     ],
     "integracoes": [
      "Microsoft/Outlook",
      "Supabase"
     ],
     "travas": [
      "Se a recebimentos@ não estiver liberada, sai pela caixa padrão com a recebimentos@ em cópia"
     ],
     "origem": [
      "js/cobranca/compromissario.js: sendEmail",
      "js/cobranca/compromissario.js: sendGroupedEmail",
      "js/cobranca/compromissario.js: enviarEmailPrefeitura",
      "api/_lib/compromissario-prefeitura-email.js"
     ],
     "ligacoes": [
      {
       "para": "compromissario.followup-notificacoes",
       "tipo": "dispara",
       "texto": "O envio é gravado no Follow-up da competência."
      },
      {
       "para": "central-de-comunicados.acompanhar-envios",
       "tipo": "compartilha",
       "texto": "Confirmações de entrega e leitura são lidas junto com as da Central."
      }
     ]
    },
    {
     "id": "compromissario.followup-notificacoes",
     "nome": "Acompanhar e registrar notificações (Follow-up)",
     "objetivo": "Controlar o que já foi comunicado, inclusive o feito fora do Integra.",
     "gatilho": "manual",
     "onde": "Compromissário › Prefeituras/Associações › Follow-up",
     "quem": "Usuário do Compromissário",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Lista os envios por competência, cidade e período, com entrega, leitura e abertura."
      },
      {
       "tipo": "operador",
       "texto": "Abre o e-mail enviado para conferir o texto e os anexos."
      },
      {
       "tipo": "decisao",
       "texto": "A notificação foi feita fora do Integra?",
       "sim": "Registra a notificação manual com a data (sem e-mail).",
       "nao": "Segue."
      },
      {
       "tipo": "operador",
       "texto": "Informa protocolo do portal ou marca como concluída."
      },
      {
       "tipo": "documento",
       "texto": "Exporta o follow-up em Excel."
      },
      {
       "tipo": "fim",
       "texto": "Histórico de notificações da competência completo."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Exportação do Follow-up (Excel)"
     ],
     "integracoes": [
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "js/cobranca/compromissario.js: renderFollowupTab",
      "js/cobranca/compromissario.js: registrarNotificacaoManual",
      "js/cobranca/compromissario.js: setMovementProtocol",
      "js/cobranca/compromissario.js: exportFollowupExcel"
     ]
    },
    {
     "id": "compromissario.notificar-associacao",
     "nome": "Notificar a associação do loteamento fechado",
     "objetivo": "Comunicar à associação as movimentações das unidades de loteamento fechado, com o termo de adesão.",
     "gatilho": "manual",
     "onde": "Compromissário › Associações",
     "quem": "Usuário com permissão Compromissário (Associações)",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Considera só unidades de loteamento fechado e o status da obra do empreendimento."
      },
      {
       "tipo": "sistema",
       "texto": "Usa as mesmas cessões e movimentações da competência."
      },
      {
       "tipo": "decisao",
       "texto": "Venda, troca ou cessão fora de Boituva?",
       "sim": "Exige também o termo de adesão à associação.",
       "nao": "Distrato ou Boituva: só os documentos da movimentação."
      },
      {
       "tipo": "documento",
       "texto": "Operador anexa todos os documentos obrigatórios."
      },
      {
       "tipo": "envio",
       "texto": "Envia o e-mail à associação (com cópias) pelo Integra."
      },
      {
       "tipo": "fim",
       "texto": "Notificação registrada no Follow-up das associações."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Termo de adesão",
      "Contrato/distrato/cessão",
      "E-mail à associação"
     ],
     "integracoes": [
      "Microsoft/Outlook",
      "Supabase"
     ],
     "travas": [
      "Sem os anexos obrigatórios não notifica",
      "Associações não usam portal nem requerimento"
     ],
     "origem": [
      "js/cobranca/compromissario.js: CompromissarioAssocApp",
      "js/cobranca/compromissario.js: exigeTermoAdesao",
      "js/cobranca/compromissario.js: docsFaltando"
     ],
     "ligacoes": [
      {
       "para": "compromissario.notificar-prefeitura",
       "tipo": "compartilha",
       "texto": "Usa a mesma tela e a mesma rota de envio de e-mail da notificação da prefeitura."
      },
      {
       "para": "compromissario.followup-notificacoes",
       "tipo": "dispara",
       "texto": "A notificação é registrada no Follow-up das associações."
      },
      {
       "para": "configuracoes-gerais.configurar-centros-custo",
       "tipo": "depende",
       "texto": "Loteamento fechado e associação vêm do cadastro do centro de custo."
      }
     ]
    }
   ]
  },
  {
   "id": "relacionamento",
   "nome": "Relacionamento",
   "icone": "🤝",
   "resumo": "Atendimento pós-venda: busca do cliente, geração de documentos do contrato, assinaturas na Clicksign, registro, pedidos do app, obras, Conecta e satélite.",
   "processos": [
    {
     "id": "relacionamento.buscar-cliente",
     "nome": "Buscar cliente e abrir a gestão de documentos",
     "objetivo": "Localizar o contrato do cliente e escolher qual documento gerar, respeitando a situação do lote (quitado, ativo, inadimplente).",
     "gatilho": "manual",
     "onde": "Relacionamento > Buscar Cliente > Gestão",
     "quem": "Perfis com acesso ao Relacionamento (Buscar Cliente)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Operador digita CPF/CNPJ, título, contrato, empreendimento/unidade, nome, telefone ou e-mail e pesquisa"
      },
      {
       "tipo": "sistema",
       "texto": "Sistema mostra uma linha por contrato com os botões Gestão, Extrato e Detalhes"
      },
      {
       "tipo": "operador",
       "texto": "Operador clica em Gestão no contrato desejado"
      },
      {
       "tipo": "integracao",
       "texto": "Sistema consulta o Sienge para saber se o contrato está quitado e se há parcelas vencidas",
       "detalhe": "Quitado: situação do contrato, data de quitação, saldo zero, 100% pago ou todas as parcelas baixadas."
      },
      {
       "tipo": "sistema",
       "texto": "Mostra a lista 'O que deseja gerenciar?' com 8 documentos, bloqueando os que não se aplicam"
      },
      {
       "tipo": "decisao",
       "texto": "O documento escolhido está liberado para a situação do contrato?",
       "sim": "Abre a tela do documento",
       "nao": "Mostra o motivo do bloqueio (ex.: só para quitados, cliente inadimplente)",
       "id": "e6",
       "naoPara": "__fim"
      },
      {
       "tipo": "fim",
       "texto": "Tela do documento aberta para preenchimento"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Permuta: lote ativo (não quitado/distratado) e cliente adimplente",
      "Cessão: cliente adimplente",
      "Aditamento e alteração de vencimento: contrato não quitado nem distratado",
      "Termo de quitação, averbação e autorização de escritura: só contrato quitado"
     ],
     "origem": [
      "js/nucleo/app.js: searchRelacionamento",
      "js/nucleo/app.js: openGestaoDocumentoMenu",
      "js/nucleo/app.js: _gestaoDocBloqueio",
      "js/nucleo/app.js: escolherGestaoDocumento",
      "js/cobranca/relacionamento.js: _avaliarContratoQuitado",
      "js/cobranca/relacionamento.js: _avaliarAdimplencia"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.gerar-aditamento",
       "tipo": "dispara",
       "texto": "O botão Gestão abre o documento Aditamento quando a situação do contrato permite."
      },
      {
       "para": "relacionamento.gerar-alteracao-vencimento",
       "tipo": "dispara",
       "texto": "O botão Gestão abre o documento Alteração de vencimento quando a situação do contrato permite."
      },
      {
       "para": "relacionamento.gerar-autorizacao-escritura",
       "tipo": "dispara",
       "texto": "O botão Gestão abre o documento Autorização de escritura quando a situação do contrato permite."
      },
      {
       "para": "relacionamento.gerar-autorizacao-terceiros",
       "tipo": "dispara",
       "texto": "O botão Gestão abre o documento Autorização de terceiros quando a situação do contrato permite."
      },
      {
       "para": "relacionamento.gerar-cessao-direitos",
       "tipo": "dispara",
       "texto": "O botão Gestão abre o documento Cessão de direitos quando a situação do contrato permite."
      },
      {
       "para": "relacionamento.gerar-permuta-lote",
       "tipo": "dispara",
       "texto": "O botão Gestão abre o documento Permuta de lote quando a situação do contrato permite."
      },
      {
       "para": "relacionamento.gerar-termo-quitacao",
       "tipo": "dispara",
       "texto": "O botão Gestão abre o documento Termo de quitação quando a situação do contrato permite."
      },
      {
       "para": "relacionamento.gerar-averbacao-quitacao",
       "tipo": "dispara",
       "texto": "O botão Gestão abre o documento Averbação de quitação quando a situação do contrato permite."
      }
     ]
    },
    {
     "id": "relacionamento.gerar-aditamento",
     "nome": "Gerar aditamento de contrato",
     "objetivo": "Alterar as condições de pagamento do contrato (periodicidade, índice, dia de vencimento) com termo para assinatura.",
     "gatilho": "manual",
     "onde": "Relacionamento > Buscar Cliente > Gestão > Aditamento",
     "quem": "Operador do Relacionamento; aprovação do ADMINISTRADOR PRINCIPAL quando só muda o vencimento",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Operador escolhe Aditamento na gestão do contrato"
      },
      {
       "tipo": "integracao",
       "texto": "Sistema traz do Sienge o contrato atual e as parcelas em aberto"
      },
      {
       "tipo": "operador",
       "texto": "Operador edita as condições: periodicidade, índice (IGP-M, IPCA, INCC...), dia 10/15/20 e tipos de parcela"
      },
      {
       "tipo": "decisao",
       "texto": "A mudança é só de data de vencimento?",
       "sim": "Exige cliente adimplente e o OK do ADMINISTRADOR PRINCIPAL",
       "nao": "Segue para gerar o termo",
       "id": "e4",
       "naoPara": "e6"
      },
      {
       "tipo": "operador",
       "texto": "Operador que não é o principal clica em pedir OK; o pedido fica guardado e substitui outro pendente do mesmo título"
      },
      {
       "tipo": "documento",
       "texto": "Com assinatura ligada no modelo, o termo já é gerado e os assinantes seguem junto com o pedido"
      },
      {
       "tipo": "operador",
       "texto": "ADMINISTRADOR PRINCIPAL abre o aviso na barra superior e vê o deslocamento das parcelas",
       "detalhe": "Alerta quando o deslocamento passa de 60 dias."
      },
      {
       "tipo": "decisao",
       "texto": "O principal aprova?",
       "sim": "Envia o termo guardado para a Clicksign",
       "nao": "Recusa com motivo; o documento é baixado"
      },
      {
       "tipo": "envio",
       "texto": "Solicitante é avisado do resultado"
      },
      {
       "tipo": "fim",
       "texto": "Termo enviado para assinatura ou pedido recusado"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Termo de aditamento (PDF)"
     ],
     "integracoes": [
      "Sienge",
      "Clicksign",
      "Supabase"
     ],
     "travas": [
      "Bloqueado para contrato quitado ou distratado",
      "Só data de vencimento: cliente adimplente e OK do ADMINISTRADOR PRINCIPAL",
      "Recusa exige motivo",
      "Um pedido aguardando por título (o novo substitui)"
     ],
     "origem": [
      "js/cobranca/aditamento.js: _adiRegraVenc",
      "js/cobranca/aditamento.js: adiPedirOk",
      "js/cobranca/aditamento.js: AditamentoAprovacao",
      "js/nucleo/doc-assinatura-envio.js: enviarGuardado"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.buscar-cliente",
       "tipo": "depende",
       "texto": "Aberto pelo botão Gestão do contrato."
      },
      {
       "para": "relacionamento.enviar-clicksign",
       "tipo": "dispara",
       "texto": "Com assinatura ligada no modelo, o termo segue para o envio na Clicksign."
      },
      {
       "para": "configuracoes-gerais.configurar-documentos-padroes",
       "tipo": "depende",
       "texto": "O texto do modelo e se há assinatura digital vêm de Documentos padrões."
      },
      {
       "para": "relacionamento.gerar-alteracao-vencimento",
       "tipo": "compartilha",
       "texto": "Aditamento só de data de vencimento mexe no mesmo dia de vencimento do termo de alteração."
      },
      {
       "para": "relacionamento.reconhecer-lancamento-sienge",
       "tipo": "dispara",
       "texto": "Depois de assinado, o aditamento só é dado como lançado quando o reparcelamento aparece no Sienge."
      }
     ]
    },
    {
     "id": "relacionamento.gerar-alteracao-vencimento",
     "nome": "Gerar alteração de vencimento",
     "objetivo": "Emitir o termo de troca do dia de vencimento das parcelas e mandar para assinatura.",
     "gatilho": "manual",
     "onde": "Relacionamento > Buscar Cliente > Gestão > Alteração de vencimento",
     "quem": "Operador do Relacionamento",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Operador escolhe Alteração de vencimento na gestão do contrato"
      },
      {
       "tipo": "decisao",
       "texto": "Contrato ativo e sem parcelas vencidas?",
       "sim": "Continua",
       "nao": "Bloqueia e informa o motivo",
       "id": "e2",
       "naoPara": "__fim"
      },
      {
       "tipo": "operador",
       "texto": "Operador escolhe o novo dia: 10, 15 ou 20, diferente do atual"
      },
      {
       "tipo": "sistema",
       "texto": "Confere se a parcela original está na janela do mês seguinte"
      },
      {
       "tipo": "documento",
       "texto": "Gera o PDF do termo de alteração de vencimento"
      },
      {
       "tipo": "sistema",
       "texto": "Registra o documento em Documentos para assinar como aguardando"
      },
      {
       "tipo": "envio",
       "texto": "Se a assinatura estiver ligada no modelo, abre o envio para a Clicksign",
       "processo": "relacionamento.enviar-clicksign"
      },
      {
       "tipo": "fim",
       "texto": "Termo registrado e, quando for o caso, enviado para assinatura"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Termo de alteração de vencimento (PDF)"
     ],
     "integracoes": [
      "Sienge",
      "Clicksign",
      "Supabase"
     ],
     "travas": [
      "Contrato não quitado/distratado",
      "Sem parcelas vencidas",
      "Novo dia só 10, 15 ou 20 e diferente do original"
     ],
     "origem": [
      "js/cobranca/relacionamento.js: gerar vencimento",
      "js/cobranca/doc-assinatura.js: registrar"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.buscar-cliente",
       "tipo": "depende",
       "texto": "Aberto pelo botão Gestão do contrato."
      },
      {
       "para": "relacionamento.enviar-clicksign",
       "tipo": "dispara",
       "texto": "Com assinatura ligada no modelo, o termo segue para o envio na Clicksign."
      },
      {
       "para": "configuracoes-gerais.configurar-documentos-padroes",
       "tipo": "depende",
       "texto": "O texto do modelo e se há assinatura digital vêm de Documentos padrões."
      },
      {
       "para": "relacionamento.conduzir-troca-vencimento-app",
       "tipo": "compartilha",
       "texto": "O mesmo termo de alteração de vencimento é usado no pedido feito pelo app do cliente."
      }
     ]
    },
    {
     "id": "relacionamento.gerar-autorizacao-escritura",
     "nome": "Gerar autorização de escritura",
     "objetivo": "Autorizar o cartório a lavrar a escritura de um lote quitado, com o extrato do título anexado.",
     "gatilho": "manual",
     "onde": "Relacionamento > Buscar Cliente > Gestão > Autorização de escritura",
     "quem": "Operador do Relacionamento",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Operador escolhe Autorização de escritura e seleciona o cartório"
      },
      {
       "tipo": "decisao",
       "texto": "Contrato quitado?",
       "sim": "Continua",
       "nao": "Bloqueia",
       "id": "e2",
       "naoPara": "__fim"
      },
      {
       "tipo": "integracao",
       "texto": "Busca no Sienge a matrícula, o valor pago, compradores com percentuais e as contas onde as parcelas foram pagas"
      },
      {
       "tipo": "decisao",
       "texto": "Faltam contas bancárias de pagamento?",
       "sim": "Pede confirmação para seguir",
       "nao": "Segue"
      },
      {
       "tipo": "documento",
       "texto": "Gera o PDF de 1 página com quadro para o tabelião"
      },
      {
       "tipo": "integracao",
       "texto": "Junta o PDF do extrato do título vindo do Sienge",
       "detalhe": "Se o extrato falhar, avisa e baixa só a autorização."
      },
      {
       "tipo": "envio",
       "texto": "Se a assinatura estiver ligada no modelo de escritura, abre o envio para a Clicksign"
      },
      {
       "tipo": "fim",
       "texto": "Autorização baixada e, quando for o caso, enviada para assinatura"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Autorização de escritura + extrato do título (PDF)"
     ],
     "integracoes": [
      "Sienge",
      "Clicksign"
     ],
     "travas": [
      "Só contrato quitado",
      "Cartório obrigatório",
      "Precisa da matrícula no Sienge"
     ],
     "origem": [
      "js/cobranca/relacionamento.js: gerarEscrituraPdf",
      "js/cobranca/relacionamento.js: _garantirMatricula"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.buscar-cliente",
       "tipo": "depende",
       "texto": "Só liberado para contrato quitado na Gestão."
      },
      {
       "para": "relacionamento.enviar-clicksign",
       "tipo": "dispara",
       "texto": "Com assinatura ligada no modelo, o termo segue para o envio na Clicksign."
      },
      {
       "para": "configuracoes-gerais.configurar-documentos-padroes",
       "tipo": "depende",
       "texto": "O texto do modelo e se há assinatura digital vêm de Documentos padrões."
      },
      {
       "para": "relacionamento.conferir-registro",
       "tipo": "compartilha",
       "texto": "A escritura do lote quitado é o que depois aparece como registrado no relatório de registro."
      }
     ]
    },
    {
     "id": "relacionamento.gerar-autorizacao-terceiros",
     "nome": "Gerar autorização de terceiros",
     "objetivo": "Autorizar uma terceira pessoa a tratar do contrato em nome do cliente.",
     "gatilho": "manual",
     "onde": "Relacionamento > Buscar Cliente > Gestão > Autorização de terceiros",
     "quem": "Operador do Relacionamento",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Operador escolhe Autorização de terceiros"
      },
      {
       "tipo": "operador",
       "texto": "Informa nome, RG, CPF/CNPJ e telefone do terceiro"
      },
      {
       "tipo": "sistema",
       "texto": "Se o nome já existe na base de clientes, sugere e preenche RG, CPF e telefone travados"
      },
      {
       "tipo": "documento",
       "texto": "Gera o PDF da autorização"
      },
      {
       "tipo": "sistema",
       "texto": "Registra em Documentos para assinar"
      },
      {
       "tipo": "envio",
       "texto": "Se a assinatura estiver ligada no modelo, abre o envio para a Clicksign",
       "processo": "relacionamento.enviar-clicksign"
      },
      {
       "tipo": "fim",
       "texto": "Autorização registrada"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Autorização de terceiros (PDF)"
     ],
     "integracoes": [
      "Clicksign",
      "Supabase"
     ],
     "travas": [
      "Nome, RG, CPF/CNPJ e telefone do terceiro obrigatórios"
     ],
     "origem": [
      "js/cobranca/relacionamento.js: autorização de terceiros",
      "js/cobranca/doc-assinatura.js: registrar"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.buscar-cliente",
       "tipo": "depende",
       "texto": "Aberto pelo botão Gestão do contrato."
      },
      {
       "para": "relacionamento.enviar-clicksign",
       "tipo": "dispara",
       "texto": "Com assinatura ligada no modelo, o termo segue para o envio na Clicksign."
      },
      {
       "para": "configuracoes-gerais.configurar-documentos-padroes",
       "tipo": "depende",
       "texto": "O texto do modelo e se há assinatura digital vêm de Documentos padrões."
      }
     ]
    },
    {
     "id": "relacionamento.gerar-cessao-direitos",
     "nome": "Gerar cessão de direitos",
     "objetivo": "Transferir o contrato do cedente para o cessionário com instrumento assinado por todas as partes.",
     "gatilho": "manual",
     "onde": "Relacionamento > Buscar Cliente > Gestão > Cessão de direitos",
     "quem": "Operador do Relacionamento",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Operador escolhe Cessão de direitos"
      },
      {
       "tipo": "decisao",
       "texto": "Há parcelas vencidas no Sienge?",
       "sim": "Bloqueia a cessão",
       "nao": "Abre a tela em abas",
       "id": "e2",
       "simPara": "__fim"
      },
      {
       "tipo": "decisao",
       "texto": "Já existe cessão aberta para o título?",
       "sim": "Até 24h o criador pode excluir; depois só pedindo baixa",
       "nao": "Continua"
      },
      {
       "tipo": "operador",
       "texto": "Preenche cedentes e condições (inclui o valor líquido recebido)"
      },
      {
       "tipo": "operador",
       "texto": "Cadastra cessionários com e-mail e percentual adquirido"
      },
      {
       "tipo": "operador",
       "texto": "Escolhe 2 testemunhas diferentes"
      },
      {
       "tipo": "documento",
       "texto": "Gera o PDF da cessão, baixa e registra em Documentos para assinar"
      },
      {
       "tipo": "decisao",
       "texto": "Assinatura ligada no modelo?",
       "sim": "Envia à Clicksign com cedentes, cônjuges, cessionários, representante, anuentes e testemunhas",
       "nao": "Cria só um rascunho de teste na Clicksign, sem e-mails"
      },
      {
       "tipo": "fim",
       "texto": "Cessão registrada e em assinatura"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Instrumento de cessão de direitos (PDF)"
     ],
     "integracoes": [
      "Sienge",
      "Clicksign",
      "Supabase"
     ],
     "travas": [
      "Cliente adimplente",
      "Percentual adquirido igual ao cedido",
      "Cessionário com e-mail",
      "2 testemunhas diferentes",
      "Uma cessão aberta por título"
     ],
     "origem": [
      "js/cobranca/cessao-direitos.js: CessaoPopup",
      "js/cobranca/cessao-direitos.js: gerarPdf",
      "js/cobranca/cessao-direitos.js: enviarClickSign",
      "js/cobranca/cessao-direitos.js: cessaoRepetida"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.buscar-cliente",
       "tipo": "depende",
       "texto": "Aberto pelo botão Gestão do contrato."
      },
      {
       "para": "relacionamento.enviar-clicksign",
       "tipo": "dispara",
       "texto": "Com assinatura ligada no modelo, o termo segue para o envio na Clicksign."
      },
      {
       "para": "configuracoes-gerais.configurar-documentos-padroes",
       "tipo": "depende",
       "texto": "O texto do modelo e se há assinatura digital vêm de Documentos padrões."
      },
      {
       "para": "relacionamento.excluir-baixar-documento",
       "tipo": "compartilha",
       "texto": "Cessão repetida do mesmo título segue a regra de exclusão em 24h ou pedido de baixa."
      },
      {
       "para": "relacionamento.reconhecer-lancamento-sienge",
       "tipo": "dispara",
       "texto": "Depois de assinada, a cessão só é dada como lançada quando o titular troca no Sienge."
      },
      {
       "para": "compromissario.analisar-movimentacoes",
       "tipo": "dispara",
       "texto": "A cessão lançada no Sienge é uma movimentação de compromissário a comunicar à prefeitura."
      }
     ]
    },
    {
     "id": "relacionamento.gerar-permuta-lote",
     "nome": "Gerar permuta de lote",
     "objetivo": "Trocar o lote do cliente por outro disponível no mesmo empreendimento, com novas condições de pagamento.",
     "gatilho": "manual",
     "onde": "Relacionamento > Buscar Cliente > Gestão > Permuta de lote",
     "quem": "Operador do Relacionamento",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Operador escolhe Permuta de lote"
      },
      {
       "tipo": "decisao",
       "texto": "Lote ativo e cliente adimplente?",
       "sim": "Abre a tela",
       "nao": "Bloqueia",
       "id": "e2",
       "naoPara": "__fim"
      },
      {
       "tipo": "operador",
       "texto": "Preenche as condições da permuta"
      },
      {
       "tipo": "integracao",
       "texto": "Escolhe o novo lote entre as unidades disponíveis do mesmo empreendimento"
      },
      {
       "tipo": "operador",
       "texto": "Informa valor do lote, indexador e condições de pagamento que geram boleto no Sienge"
      },
      {
       "tipo": "operador",
       "texto": "Escolhe 2 testemunhas diferentes"
      },
      {
       "tipo": "documento",
       "texto": "Gera o PDF 'Instrumento particular de permuta'"
      },
      {
       "tipo": "envio",
       "texto": "Se a assinatura estiver ligada, envia à Clicksign (permutantes, representante e testemunhas por último)",
       "processo": "relacionamento.enviar-clicksign"
      },
      {
       "tipo": "fim",
       "texto": "Instrumento gerado e em assinatura"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Instrumento particular de permuta (PDF)"
     ],
     "integracoes": [
      "Sienge",
      "Clicksign"
     ],
     "travas": [
      "Lote ativo (não quitado/distratado)",
      "Cliente adimplente",
      "Novo lote no mesmo empreendimento",
      "2 testemunhas diferentes"
     ],
     "origem": [
      "js/cobranca/permuta-lote.js: PermutaApp.abrir"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.buscar-cliente",
       "tipo": "depende",
       "texto": "Só liberado para lote ativo e cliente adimplente."
      },
      {
       "para": "relacionamento.enviar-clicksign",
       "tipo": "dispara",
       "texto": "Com assinatura ligada no modelo, o termo segue para o envio na Clicksign."
      },
      {
       "para": "comercial.fechar-posicao-de-estoque",
       "tipo": "compartilha",
       "texto": "O novo lote sai das unidades disponíveis do empreendimento, as mesmas da posição de estoque."
      }
     ]
    },
    {
     "id": "relacionamento.gerar-termo-quitacao",
     "nome": "Gerar termo de quitação",
     "objetivo": "Emitir o termo de quitação de um contrato totalmente pago.",
     "gatilho": "manual",
     "onde": "Relacionamento > Buscar Cliente > Gestão > Termo de quitação",
     "quem": "Operador do Relacionamento",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Operador escolhe Termo de quitação"
      },
      {
       "tipo": "decisao",
       "texto": "Com rubrica digital?",
       "sim": "Termo com rubrica e canais de atendimento",
       "nao": "Termo formal para o sócio assinar"
      },
      {
       "tipo": "sistema",
       "texto": "Carrega o modelo em Documentos padrões e o preâmbulo do centro de custo"
      },
      {
       "tipo": "integracao",
       "texto": "Busca no Sienge a matrícula e o valor pago"
      },
      {
       "tipo": "documento",
       "texto": "Monta o PDF de 2 páginas (cláusulas 1 a 3; cláusula 4 e assinatura)"
      },
      {
       "tipo": "fim",
       "texto": "PDF baixado no computador do operador (sem Clicksign e sem registro)"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Termo de quitação (PDF)"
     ],
     "integracoes": [
      "Sienge"
     ],
     "travas": [
      "Só contrato quitado",
      "Precisa do modelo, da matrícula e do preâmbulo do centro de custo"
     ],
     "origem": [
      "js/cobranca/relacionamento.js: gerarQuitacaoDireto",
      "js/cobranca/relacionamento.js: _emitirQuitacao",
      "js/cobranca/relacionamento.js: _garantirMatricula"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.buscar-cliente",
       "tipo": "depende",
       "texto": "Aberto pelo botão Gestão para contrato quitado."
      },
      {
       "para": "configuracoes-gerais.configurar-documentos-padroes",
       "tipo": "depende",
       "texto": "O texto do modelo e se há assinatura digital vêm de Documentos padrões."
      },
      {
       "para": "relacionamento.gerar-averbacao-quitacao",
       "tipo": "compartilha",
       "texto": "A averbação no cartório usa o mesmo preâmbulo e representante do termo de quitação."
      }
     ]
    },
    {
     "id": "relacionamento.gerar-averbacao-quitacao",
     "nome": "Gerar averbação de quitação",
     "objetivo": "Emitir o requerimento de averbação da quitação para o cartório de registro.",
     "gatilho": "manual",
     "onde": "Relacionamento > Buscar Cliente > Gestão > Averbação de quitação",
     "quem": "Operador do Relacionamento",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Operador escolhe Averbação de quitação"
      },
      {
       "tipo": "decisao",
       "texto": "Contrato quitado?",
       "sim": "Abre o formulário",
       "nao": "Bloqueia",
       "id": "e2",
       "naoPara": "__fim"
      },
      {
       "tipo": "operador",
       "texto": "Escolhe o cartório e marca se houve cessão"
      },
      {
       "tipo": "operador",
       "texto": "Confirma o representante legal (vem do preâmbulo ou é digitado e fica lembrado no navegador)"
      },
      {
       "tipo": "documento",
       "texto": "Gera o PDF de 2 páginas"
      },
      {
       "tipo": "fim",
       "texto": "PDF baixado (sem Clicksign e sem registro)"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Requerimento de averbação de quitação (PDF)"
     ],
     "integracoes": [
      "Sienge"
     ],
     "travas": [
      "Só contrato quitado",
      "Cartório obrigatório"
     ],
     "origem": [
      "js/cobranca/relacionamento.js: abrirAverbacaoDireto"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.buscar-cliente",
       "tipo": "depende",
       "texto": "Só liberado para contrato quitado na Gestão."
      },
      {
       "para": "relacionamento.conferir-registro",
       "tipo": "compartilha",
       "texto": "A averbação no cartório é o que depois aparece no relatório de registro dos lotes quitados."
      }
     ]
    },
    {
     "id": "relacionamento.enviar-clicksign",
     "nome": "Enviar documento para assinatura na Clicksign",
     "objetivo": "Mandar o documento gerado para assinatura digital, na ordem de assinantes definida no modelo.",
     "gatilho": "manual",
     "onde": "Tela do documento gerado > Enviar para assinatura",
     "quem": "Operador que gerou o documento",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Monta o plano de assinantes pelo modelo: assinam primeiro, depois e por último"
      },
      {
       "tipo": "sistema",
       "texto": "Testemunhas escolhidas na geração entram como última etapa"
      },
      {
       "tipo": "operador",
       "texto": "Operador revisa nomes e e-mails, que podem ser editados"
      },
      {
       "tipo": "operador",
       "texto": "Marca 'Conferi os e-mails', o que libera o botão de envio"
      },
      {
       "tipo": "decisao",
       "texto": "Todos têm nome e e-mail, sem e-mail repetido?",
       "sim": "Envia",
       "nao": "Aponta o erro e não envia",
       "id": "e5",
       "naoPara": "__fim"
      },
      {
       "tipo": "integracao",
       "texto": "Cria o envelope na Clicksign com etapas, prazo (padrão 15 dias) e lembrete automático"
      },
      {
       "tipo": "sistema",
       "texto": "Grava o acompanhamento no documento, com quem conferiu os e-mails e quando"
      },
      {
       "tipo": "fim",
       "texto": "Documento em assinatura e visível em Documentos para assinar"
      }
     ],
     "automacoes": [
      "Lembrete automático da Clicksign a cada 1, 2, 3, 7 ou 14 dias, conforme o envio"
     ],
     "documentos": [
      "Envelope Clicksign com o PDF do documento"
     ],
     "integracoes": [
      "Clicksign",
      "Supabase"
     ],
     "travas": [
      "De 1 a 20 assinantes",
      "Prazo de 1 a 89 dias",
      "Exige marcar 'Conferi os e-mails'",
      "Em título de teste, usa apelidos do e-mail do próprio usuário"
     ],
     "origem": [
      "js/nucleo/doc-assinatura-envio.js: abrir",
      "js/nucleo/doc-assinatura-envio.js: registrar",
      "api/_lib/clicksign.js: enviarEnvelope"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.acompanhar-assinaturas",
       "tipo": "dispara",
       "texto": "O envelope criado passa a ser acompanhado pela rotina e pelo webhook da Clicksign."
      },
      {
       "para": "relacionamento.gerir-documentos-assinar",
       "tipo": "dispara",
       "texto": "O documento enviado aparece em Documentos para assinar."
      },
      {
       "para": "configuracoes-gerais.configurar-documentos-padroes",
       "tipo": "depende",
       "texto": "A ordem de assinantes vem do modelo definido em Documentos padrões."
      },
      {
       "para": "financeiro-cobranca.gerar-distrato",
       "tipo": "compartilha",
       "texto": "O distrato usa o mesmo envio para assinatura."
      },
      {
       "para": "financeiro-cobranca.renegociar-em-etapas",
       "tipo": "compartilha",
       "texto": "O termo de confissão de dívida usa o mesmo envio para assinatura."
      }
     ]
    },
    {
     "id": "relacionamento.acompanhar-assinaturas",
     "nome": "Acompanhar assinaturas automaticamente",
     "objetivo": "Atualizar sozinho a situação dos envelopes, avisar as pessoas e guardar o documento assinado no Sienge.",
     "gatilho": "rotina",
     "onde": "Relacionamento > Documentos para assinar",
     "quem": "Sistema (rotina); acompanhamento por quem criou o documento",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "Rotina lê até 40 envelopes abertos; a Clicksign também avisa por webhook e dispara a releitura",
       "id": "e1"
      },
      {
       "tipo": "sistema",
       "texto": "Calcula a situação de cada pessoa, a etapa atual, o prazo em dias úteis e quem está atrasado",
       "id": "e2"
      },
      {
       "id": "c1",
       "tipo": "cliente",
       "texto": "Cliente e demais assinantes assinam pelo link da Clicksign (e-mail ou WhatsApp)",
       "detalhe": "Cada um assina na sua vez; sem assinatura no prazo, o atraso aparece no acompanhamento."
      },
      {
       "tipo": "envio",
       "texto": "A cada assinatura, push para quem criou o documento",
       "id": "e3"
      },
      {
       "tipo": "envio",
       "texto": "Quando chega a vez das testemunhas, push para elas",
       "id": "e4"
      },
      {
       "tipo": "decisao",
       "texto": "Todos assinaram?",
       "sim": "Conclui o documento",
       "nao": "Continua acompanhando",
       "id": "e5"
      },
      {
       "tipo": "integracao",
       "texto": "Salva o PDF assinado nos anexos da unidade no Sienge com a etiqueta 'ASSINADO (CLICKSIGN)'",
       "id": "e6"
      },
      {
       "tipo": "envio",
       "texto": "Envia e-mail a quem enviou, com o PDF assinado anexo, e push de conclusão",
       "id": "e7"
      },
      {
       "tipo": "sistema",
       "texto": "Na tela, avisa 'Documento assinado por todos' com opção de baixar",
       "id": "e8"
      },
      {
       "tipo": "fim",
       "texto": "Documento concluído, recusado ou cancelado registrado",
       "id": "e9"
      }
     ],
     "automacoes": [
      "A cada 10 min das 07:00 às 22:50 e a cada 30 min das 23:00 às 06:30 (Brasília)",
      "Webhook da Clicksign dispara releitura",
      "Tela de Documentos para assinar recarrega a cada 5 min enquanto aberta"
     ],
     "documentos": [
      "PDF assinado anexado à unidade no Sienge"
     ],
     "integracoes": [
      "Clicksign",
      "Sienge",
      "Microsoft/Outlook",
      "Supabase"
     ],
     "travas": [
      "Webhook só aceito com assinatura válida (HMAC)"
     ],
     "origem": [
      "api/_lib/clicksign-rotina.js: atualizarAbertos",
      "lib/clicksign-acompanha.js: estado",
      "lib/clicksign-acompanha.js: atualizar",
      "api/_lib/clicksign-webhook.js"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.enviar-clicksign",
       "tipo": "depende",
       "texto": "Acompanha os envelopes criados no envio para a Clicksign."
      },
      {
       "para": "relacionamento.reconhecer-lancamento-sienge",
       "tipo": "dispara",
       "texto": "Documento concluído passa a aguardar o lançamento no Sienge."
      },
      {
       "para": "relacionamento.conduzir-troca-vencimento-app",
       "tipo": "compartilha",
       "texto": "A rotina do pedido de troca de vencimento lê a mesma situação da assinatura."
      },
      {
       "para": "seguranca.rotina-matinal",
       "tipo": "compartilha",
       "texto": "O batimento da manhã também atualiza os envelopes abertos."
      }
     ]
    },
    {
     "id": "relacionamento.gerir-documentos-assinar",
     "nome": "Consultar e cobrar documentos em assinatura",
     "objetivo": "Ver o andamento de cada documento, reenviar lembretes e baixar o original ou o assinado.",
     "gatilho": "manual",
     "onde": "Relacionamento > Documentos para assinar",
     "quem": "Perfis com acesso a Documentos para assinar",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Operador abre Documentos para assinar"
      },
      {
       "tipo": "sistema",
       "texto": "Lista distratos, cessões, aditamentos, vencimentos, autorizações de terceiros e confissões de dívida"
      },
      {
       "tipo": "sistema",
       "texto": "Cada linha mostra progresso, etapas, quem assinou, visualizou ou está atrasado"
      },
      {
       "tipo": "operador",
       "texto": "Operador pode ver o documento enviado ou assinado e clicar em Atualizar situação"
      },
      {
       "tipo": "envio",
       "texto": "Reenviar lembrete manda nova notificação da Clicksign aos pendentes"
      },
      {
       "tipo": "sistema",
       "texto": "Alerta diário de documentos parados há mais de 7 dias (distrato e confissão de dívida)"
      },
      {
       "tipo": "fim",
       "texto": "Operador ciente da situação de cada assinatura"
      }
     ],
     "automacoes": [
      "Recarga da tela a cada 5 min",
      "Alerta diário de documentos parados há mais de 7 dias"
     ],
     "documentos": [
      "PDF original e PDF assinado (download)"
     ],
     "integracoes": [
      "Clicksign",
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "js/cobranca/doc-assinatura.js: DocAssinaturaApp",
      "api/_lib/clicksign.js: lembrar",
      "api/_lib/clicksign.js: arquivo"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.acompanhar-assinaturas",
       "tipo": "compartilha",
       "texto": "Mostra e permite atualizar a mesma situação que a rotina grava."
      },
      {
       "para": "relacionamento.cancelar-reenviar",
       "tipo": "dispara",
       "texto": "O botão Cancelar e reenviar fica na própria lista."
      },
      {
       "para": "relacionamento.excluir-baixar-documento",
       "tipo": "dispara",
       "texto": "A exclusão e o pedido de baixa partem dos documentos listados."
      },
      {
       "para": "financeiro-cobranca.gerar-distrato",
       "tipo": "compartilha",
       "texto": "Lista e alerta os distratos parados em assinatura."
      },
      {
       "para": "financeiro-cobranca.renegociar-em-etapas",
       "tipo": "compartilha",
       "texto": "Lista e alerta as confissões de dívida paradas em assinatura."
      }
     ]
    },
    {
     "id": "relacionamento.cancelar-reenviar",
     "nome": "Cancelar e reenviar documento na Clicksign",
     "objetivo": "Corrigir um envio errado cancelando o envelope e reenviando com os dados atuais do cliente.",
     "gatilho": "manual",
     "onde": "Relacionamento > Documentos para assinar > Cancelar e reenviar",
     "quem": "Quem trabalha com o documento, se ninguém assinou; com assinatura, só o ADMINISTRADOR PRINCIPAL (o operador pede pelo pop-up)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Clica em Cancelar e reenviar e informa o motivo (o servidor lê na hora quem já assinou)"
      },
      {
       "tipo": "decisao",
       "texto": "Alguém já assinou?",
       "sim": "Operador: Pedir cancelamento ao ADM (motivo) → pop-up do ADMINISTRADOR PRINCIPAL, que cancela (confirmação extra) ou recusa",
       "nao": "Qualquer um cancela"
      },
      {
       "tipo": "integracao",
       "texto": "Cancela o envelope na Clicksign",
       "detalhe": "Recusa se o envelope já estiver fechado ou cancelado."
      },
      {
       "tipo": "integracao",
       "texto": "Relê no Sienge o e-mail atual do cliente e do cônjuge"
      },
      {
       "tipo": "operador",
       "texto": "Revisa os assinantes e confirma 'Conferi os e-mails'"
      },
      {
       "tipo": "envio",
       "texto": "Envia novo envelope; o anterior fica guardado no histórico",
       "processo": "relacionamento.acompanhar-assinaturas"
      },
      {
       "tipo": "fim",
       "texto": "Documento reenviado para assinatura"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Novo envelope Clicksign"
     ],
     "integracoes": [
      "Clicksign",
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Só ADMINISTRADOR PRINCIPAL (conferido no servidor)",
      "Motivo obrigatório",
      "Confirmação se alguém já assinou"
     ],
     "origem": [
      "api/_lib/clicksign.js: cancelar",
      "js/cobranca/doc-assinatura.js: cancelar e reenviar",
      "js/nucleo/doc-assinatura-envio.js: assinantesProntos"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.enviar-clicksign",
       "tipo": "depende",
       "texto": "Só cancela envelope criado no envio para a Clicksign e reenvia pela mesma conferência de e-mails."
      },
      {
       "para": "relacionamento.gerir-documentos-assinar",
       "tipo": "depende",
       "texto": "Aberto pela lista de Documentos para assinar."
      }
     ]
    },
    {
     "id": "relacionamento.excluir-baixar-documento",
     "nome": "Excluir ou pedir baixa de documento",
     "objetivo": "Retirar um documento aberto por engano, com controle do administrador depois de 24h.",
     "gatilho": "manual",
     "onde": "Relacionamento > Documentos para assinar",
     "quem": "Criador do documento ou administrador; baixa aprovada pelo administrador",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Operador tenta gerar um novo documento do mesmo tipo para o mesmo título ou pede a exclusão"
      },
      {
       "tipo": "decisao",
       "texto": "Faz menos de 24h que foi criado?",
       "sim": "Criador ou administrador exclui direto",
       "nao": "Precisa pedir baixa com motivo",
       "id": "e2",
       "simPara": "e5"
      },
      {
       "tipo": "operador",
       "texto": "Operador registra o pedido de baixa com o motivo"
      },
      {
       "tipo": "operador",
       "texto": "Administrador vê o aviso e aprova ou recusa a baixa"
      },
      {
       "tipo": "fim",
       "texto": "Documento baixado ou mantido"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Um documento aberto por título e tipo",
      "Após 24h só com baixa aprovada pelo administrador"
     ],
     "origem": [
      "js/cobranca/doc-assinatura.js: registrar",
      "js/cobranca/doc-assinatura.js: pedido de baixa"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.gerir-documentos-assinar",
       "tipo": "compartilha",
       "texto": "Retira documentos da mesma lista de Documentos para assinar."
      }
     ]
    },
    {
     "id": "relacionamento.reconhecer-lancamento-sienge",
     "nome": "Reconhecer lançamento no Sienge",
     "objetivo": "Marcar como lançado o documento assinado cuja alteração já aparece no Sienge.",
     "gatilho": "evento",
     "onde": "Relacionamento > Documentos para assinar (ao abrir a tela)",
     "quem": "Sistema",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Ao carregar a tela, o sistema revisa os documentos ainda não lançados"
      },
      {
       "tipo": "integracao",
       "texto": "Consulta o título no Sienge"
      },
      {
       "tipo": "decisao",
       "texto": "O Sienge já mostra a alteração?",
       "detalhe": "Distrato baixado; cessão com titular trocado; aditamento com reparcelamento ou plano alterado.",
       "sim": "Marca como lançado",
       "nao": "Mantém pendente",
       "id": "e3",
       "naoPara": "__fim"
      },
      {
       "tipo": "envio",
       "texto": "Confissão de dívida concluída avisa o criador para lançar no Sienge"
      },
      {
       "tipo": "fim",
       "texto": "Situação do documento conciliada com o Sienge"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "js/cobranca/doc-assinatura.js: reconciliarDistratos",
      "lib/clicksign-acompanha.js: atualizar"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.acompanhar-assinaturas",
       "tipo": "depende",
       "texto": "Revisa documentos já assinados por todos."
      },
      {
       "para": "financeiro-cobranca.gerar-distrato",
       "tipo": "compartilha",
       "texto": "Distrato só é dado como lançado quando aparece baixado no Sienge."
      },
      {
       "para": "financeiro-cobranca.renegociar-em-etapas",
       "tipo": "compartilha",
       "texto": "Confissão de dívida concluída avisa o criador para lançar o reparcelamento no Sienge."
      },
      {
       "para": "relacionamento.conduzir-troca-vencimento-app",
       "tipo": "compartilha",
       "texto": "A troca de vencimento do app também confere no Sienge se o novo vencimento foi lançado."
      }
     ]
    },
    {
     "id": "relacionamento.conferir-registro",
     "nome": "Conferir registro dos lotes quitados",
     "objetivo": "Saber quais lotes quitados já foram registrados ou financiados no cartório.",
     "gatilho": "manual",
     "onde": "Relacionamento > Registro",
     "quem": "Perfis com acesso ao Registro",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Operador exporta do Sienge o relatório 'Unidades por Empreendimento (Dados Cadastrais)'"
      },
      {
       "tipo": "operador",
       "texto": "Faz upload do Excel na tela Registro"
      },
      {
       "tipo": "sistema",
       "texto": "Lê a coluna Número do registro: letra F = financiado, M = registrado"
      },
      {
       "tipo": "sistema",
       "texto": "Grava o cadastro e as linhas, mantendo histórico"
      },
      {
       "tipo": "sistema",
       "texto": "Cruza com os lotes quitados da Posição de estoque e define a origem (financiamento, confirmado, próprio)"
      },
      {
       "tipo": "sistema",
       "texto": "Agrupa por empresa e empreendimento"
      },
      {
       "tipo": "operador",
       "texto": "Exporta para Excel quando precisar"
      },
      {
       "tipo": "fim",
       "texto": "Panorama de registro dos lotes quitados"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Relatório Excel do Sienge (entrada)",
      "Excel exportado"
     ],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Arquivo precisa ser o relatório de dados cadastrais do Sienge"
     ],
     "origem": [
      "js/cobranca/registro.js"
     ],
     "ligacoes": [
      {
       "para": "comercial.fechar-posicao-de-estoque",
       "tipo": "depende",
       "texto": "Cruza o relatório com os lotes quitados da Posição de estoque."
      },
      {
       "para": "financiamento.avancar-etapas",
       "tipo": "compartilha",
       "texto": "Lote com registro F indica financiamento, o mesmo fim da esteira de financiamento."
      }
     ]
    },
    {
     "id": "relacionamento.atender-pedidos-app",
     "nome": "Atender pedidos do app do cliente",
     "objetivo": "Tratar os pedidos que os clientes fazem pelo app (matrícula, atendimento, cessão, antecipação, documentos, cadastro).",
     "gatilho": "evento",
     "onde": "Relacionamento > Pedidos do app",
     "quem": "Equipe do Relacionamento",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Pedido do cliente chega como novo na lista"
      },
      {
       "tipo": "operador",
       "texto": "Operador marca Em atendimento"
      },
      {
       "tipo": "decisao",
       "texto": "O pedido está completo?",
       "sim": "Segue",
       "nao": "Pedir de novo com motivo; o cliente refaz",
       "id": "e3",
       "naoPara": "__fim"
      },
      {
       "tipo": "operador",
       "texto": "Matrícula: Confirmar registro, e o app passa a mostrar 'Registro ok'"
      },
      {
       "tipo": "documento",
       "texto": "Documento: Liberar documento; no modo assinatura vai para a Clicksign pelo servidor"
      },
      {
       "tipo": "integracao",
       "texto": "Troca de endereço, telefone ou e-mail: botão Gravar no Sienge"
      },
      {
       "tipo": "operador",
       "texto": "Concluir com resposta ao cliente ou recusar"
      },
      {
       "tipo": "fim",
       "texto": "Pedido concluído, recusado ou devolvido para refazer"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Documento liberado ao cliente",
      "Termo de cadastro assinado"
     ],
     "integracoes": [
      "Sienge",
      "Clicksign",
      "Supabase"
     ],
     "travas": [
      "Pedir de novo e concluir exigem texto de no mínimo 5 caracteres",
      "Documento com campos faltando volta para a equipe"
     ],
     "origem": [
      "js/relacionamento/pedidos-app.js"
     ],
     "ligacoes": [
      {
       "para": "app-do-cliente.enviar-documentos",
       "tipo": "depende",
       "texto": "A matrícula e os documentos da cessão chegam do app como pedidos."
      },
      {
       "para": "app-do-cliente.pedir-antecipacao",
       "tipo": "depende",
       "texto": "Pedidos de antecipação ou renegociação do app caem nesta lista."
      },
      {
       "para": "app-do-cliente.trocar-cadastro",
       "tipo": "depende",
       "texto": "A troca de endereço, telefone ou e-mail pedida no app é gravada no Sienge por aqui."
      },
      {
       "para": "app-do-cliente.pedir-documento",
       "tipo": "depende",
       "texto": "Documentos pedidos pelo assistente são liberados por aqui."
      },
      {
       "para": "app-do-cliente.abrir-atendimento",
       "tipo": "depende",
       "texto": "Atendimentos abertos pelo app ou pelo assistente chegam como pedidos."
      },
      {
       "para": "relacionamento.acompanhar-assinaturas",
       "tipo": "dispara",
       "texto": "Documento liberado no modo assinatura vai para a Clicksign e passa a ser acompanhado."
      }
     ]
    },
    {
     "id": "relacionamento.conduzir-troca-vencimento-app",
     "nome": "Conduzir troca de vencimento pedida no app",
     "objetivo": "Levar o pedido de troca de vencimento do cliente da assinatura até a gravação no Sienge.",
     "gatilho": "evento",
     "onde": "Relacionamento > Pedidos do app > Troca de vencimento",
     "quem": "Equipe do Relacionamento",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Pedido entra no quadro na coluna Assinatura",
       "id": "e1"
      },
      {
       "id": "c1",
       "tipo": "cliente",
       "texto": "Cliente assina o termo de troca de vencimento pelo link da Clicksign"
      },
      {
       "tipo": "automacao",
       "texto": "Rotina atualiza a assinatura, os prazos e detecta a mudança no Sienge",
       "id": "e2"
      },
      {
       "tipo": "operador",
       "texto": "Equipe confere a assinatura (ou marca termo assinado fora da Clicksign)",
       "id": "e3"
      },
      {
       "tipo": "operador",
       "texto": "Valida o pedido",
       "id": "e4"
      },
      {
       "tipo": "integracao",
       "texto": "Confere no Sienge se o novo vencimento foi lançado",
       "id": "e5"
      },
      {
       "tipo": "decisao",
       "texto": "Tudo certo?",
       "sim": "Finalizar",
       "nao": "Recusar com motivo",
       "id": "e6",
       "naoPara": "__fim"
      },
      {
       "tipo": "integracao",
       "texto": "Ao finalizar, salva o termo assinado nos anexos da unidade no Sienge",
       "id": "e7"
      },
      {
       "tipo": "envio",
       "texto": "Avisa o cliente por e-mail e push",
       "id": "e8"
      },
      {
       "tipo": "fim",
       "texto": "Pedido concluído",
       "id": "e9"
      }
     ],
     "automacoes": [
      "De hora em hora, aos 17 min, das 08:17 às 20:17 (Brasília); até 60 pedidos por vez"
     ],
     "documentos": [
      "Termo de alteração de vencimento assinado"
     ],
     "integracoes": [
      "Clicksign",
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Prazo de 2 dias úteis para assinar e 3 para resolver (ajustável em Documentos padrões)",
      "Recusa exige motivo de 5 caracteres ou mais"
     ],
     "origem": [
      "js/relacionamento/pedidos-app.js: kanban vencimento",
      "api/_lib/solicitacoes-app.js: rotina",
      "lib/vencimento-fluxo-core.js"
     ],
     "ligacoes": [
      {
       "para": "app-do-cliente.pedir-troca-vencimento",
       "tipo": "depende",
       "texto": "O pedido e a assinatura do termo começam no app do cliente."
      },
      {
       "para": "relacionamento.acompanhar-assinaturas",
       "tipo": "depende",
       "texto": "A situação da assinatura vem do acompanhamento da Clicksign."
      }
     ]
    },
    {
     "id": "relacionamento.consultar-previsao-obras",
     "nome": "Consultar previsão de obras",
     "objetivo": "Dar ao Relacionamento as datas de entrega das obras para responder clientes.",
     "gatilho": "manual",
     "onde": "Relacionamento > Previsão de obras",
     "quem": "Perfis com acesso à Previsão de obras",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Operador abre Previsão de obras"
      },
      {
       "tipo": "sistema",
       "texto": "Lê o acompanhamento da Engenharia (somente leitura)"
      },
      {
       "tipo": "sistema",
       "texto": "Mostra os marcos: término de obra/Sabesp, TVO, LO e prazo contratual do TVO"
      },
      {
       "tipo": "sistema",
       "texto": "Avisa quando alguma data mudou"
      },
      {
       "tipo": "operador",
       "texto": "Clica no olho para ver o detalhe do empreendimento"
      },
      {
       "tipo": "fim",
       "texto": "Previsão consultada"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Tela só de leitura; dados mantidos pela Engenharia"
     ],
     "origem": [
      "js/relacionamento/previsao-obras.js"
     ],
     "ligacoes": [
      {
       "para": "engenharia.atualizar-previsoes-de-obra",
       "tipo": "depende",
       "texto": "Lê, só para consulta, as datas mantidas pela Engenharia."
      }
     ]
    },
    {
     "id": "relacionamento.monitorar-conecta",
     "nome": "Monitorar conversas do Conecta",
     "objetivo": "Achar conversas de WhatsApp sem resposta ou com cliente irritado e responder com apoio da IA.",
     "gatilho": "rotina",
     "onde": "Relacionamento > Análise Conecta",
     "quem": "Administrador vê tudo; supervisores veem a própria área",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "Rotina lê as conversas do dia no Dommus Conecta"
      },
      {
       "tipo": "sistema",
       "texto": "Marca como sem resposta a conversa parada há mais de 30 min"
      },
      {
       "tipo": "integracao",
       "texto": "Claude classifica irritação, sentimento, auditoria e nota, por área (cobrança/relacionamento)"
      },
      {
       "tipo": "operador",
       "texto": "Supervisor abre a conversa e marca como tratada ou pede rascunho"
      },
      {
       "tipo": "integracao",
       "texto": "Claude escreve o rascunho com marcas [CONFERIR] nos pontos a checar"
      },
      {
       "tipo": "decisao",
       "texto": "Ainda tem [CONFERIR] ou passou de 24h da última mensagem do cliente?",
       "sim": "Bloqueia o envio (depois de 24h precisa de template)",
       "nao": "Libera o envio",
       "id": "e6",
       "simPara": "__fim"
      },
      {
       "tipo": "envio",
       "texto": "Envia a resposta pelo WhatsApp do Conecta"
      },
      {
       "tipo": "operador",
       "texto": "Administrador pode vincular atendente a usuário e rodar a análise na hora"
      },
      {
       "tipo": "fim",
       "texto": "Conversa tratada ou respondida"
      }
     ],
     "automacoes": [
      "08:05, 10:05, 12:05, 14:05, 16:05 e 18:05 (Brasília), de segunda a sábado"
     ],
     "documentos": [],
     "integracoes": [
      "Dommus",
      "Claude",
      "Supabase"
     ],
     "travas": [
      "Não envia com [CONFERIR] no texto",
      "Fora da janela de 24h do WhatsApp precisa de template",
      "Vincular e rodar: só administrador"
     ],
     "origem": [
      "api/_lib/conecta-monitor.js",
      "js/relacionamento/base-conhecimento.js: modo monitor"
     ],
     "ligacoes": [
      {
       "para": "app-do-cliente.manter-base-conhecimento",
       "tipo": "compartilha",
       "texto": "O monitor fica na mesma tela da base de conhecimento do assistente."
      },
      {
       "para": "central-de-comunicados.disparo-regua-do-dia",
       "tipo": "compartilha",
       "texto": "Os dois usam o WhatsApp oficial do Conecta Dommus."
      }
     ]
    },
    {
     "id": "relacionamento.ver-imagem-satelite",
     "nome": "Ver imagem de satélite do empreendimento",
     "objetivo": "Ver no mapa a situação de cada lote (quitado, adimplente, inadimplente, sem contrato).",
     "gatilho": "manual",
     "onde": "Relacionamento > Imagem de Satélite",
     "quem": "Perfis com acesso à Imagem de Satélite",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Operador abre Imagem de Satélite"
      },
      {
       "tipo": "sistema",
       "texto": "Lista os empreendimentos com KMZ cadastrado: centro de custo, lotes e polígonos"
      },
      {
       "tipo": "operador",
       "texto": "Clica no olho do empreendimento"
      },
      {
       "tipo": "sistema",
       "texto": "Abre o mapa sobre imagem de satélite com os lotes desenhados"
      },
      {
       "tipo": "sistema",
       "texto": "Pinta os lotes: cinza quitado, verde adimplente, vermelho inadimplente, branco sem contrato"
      },
      {
       "tipo": "fim",
       "texto": "Mapa consultado"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase",
      "Google Maps"
     ],
     "travas": [
      "Só empreendimentos com KMZ cadastrado"
     ],
     "origem": [
      "js/nucleo/app.js: loadKMZList",
      "js/nucleo/app.js: abrirMapaKmz"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.mapas-kmz",
       "tipo": "depende",
       "texto": "Só mostra empreendimentos com KMZ e polígonos dos lotes cadastrados."
      }
     ]
    }
   ]
  },
  {
   "id": "financiamento",
   "nome": "Financiamento",
   "icone": "🏦",
   "resumo": "Esteira de quitação por financiamento bancário, busca de clientes com potencial de financiar e configurações de etapas e bancos.",
   "processos": [
    {
     "id": "financiamento.iniciar-processo",
     "nome": "Iniciar processo de financiamento",
     "objetivo": "Abrir a esteira de um cliente que vai quitar o lote com financiamento bancário.",
     "gatilho": "manual",
     "onde": "Financiamento > Financiamento > Busca",
     "quem": "Perfis com acesso ao Financiamento",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Operador busca o cliente na aba de busca"
      },
      {
       "tipo": "operador",
       "texto": "Clica para iniciar o financiamento"
      },
      {
       "tipo": "sistema",
       "texto": "Cria o processo e abre a etapa 1 (termo de simulação do saldo devedor)",
       "processo": "financiamento.gerar-termo-simulacao"
      },
      {
       "tipo": "sistema",
       "texto": "Calcula o prazo de cada etapa conforme a configuração"
      },
      {
       "tipo": "fim",
       "texto": "Cliente aparece na esteira"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase",
      "Sienge"
     ],
     "travas": [],
     "origem": [
      "js/cobranca/financiamento.js: iniciar"
     ],
     "ligacoes": [
      {
       "para": "financiamento.configurar-etapas",
       "tipo": "depende",
       "texto": "Os prazos de cada etapa vêm da configuração."
      },
      {
       "para": "financiamento.avancar-etapas",
       "tipo": "dispara",
       "texto": "O processo criado entra na esteira na etapa 1."
      },
      {
       "para": "financiamento.gerar-termo-simulacao",
       "tipo": "dispara",
       "texto": "A etapa 1 aberta é a do termo de simulação."
      }
     ]
    },
    {
     "id": "financiamento.avancar-etapas",
     "nome": "Avançar etapas da esteira de financiamento",
     "objetivo": "Conduzir o processo pelas 10 etapas, do termo de simulação até o termo de quitação por financiamento.",
     "gatilho": "manual",
     "onde": "Financiamento > Financiamento > Esteira",
     "quem": "Perfis com acesso ao Financiamento",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Esteira mostra os clientes por etapa, com o prazo de cada uma",
       "id": "e1"
      },
      {
       "tipo": "operador",
       "texto": "Operador abre o processo na etapa atual",
       "id": "e2"
      },
      {
       "tipo": "decisao",
       "texto": "A etapa tem documento obrigatório?",
       "detalhe": "1: termo de simulação; 3: projeto aprovado; 4: declaração; 6: contrato + Carta SIOPI; 7: contrato assinado; 10: termo de quitação.",
       "sim": "Exige o anexo ou o documento gerado",
       "nao": "Exige uma anotação ou anexo",
       "id": "e3"
      },
      {
       "tipo": "integracao",
       "texto": "Anexos pendentes são enviados aos anexos da unidade no Sienge",
       "id": "e4"
      },
      {
       "id": "c1",
       "tipo": "externo",
       "texto": "Banco analisa o crédito, aprova e emite o contrato; o cliente assina com o banco"
      },
      {
       "tipo": "sistema",
       "texto": "Na etapa 7, confere o contrato assinado: PDF, nome/CPF do cliente, assinatura e que não é a minuta",
       "id": "e5"
      },
      {
       "tipo": "integracao",
       "texto": "Nas etapas 8 e 9, o sistema confere no Sienge se o título foi quitado (baixa feita), ao abrir a esteira ou um processo, no máximo a cada 15 minutos",
       "id": "e9"
      },
      {
       "tipo": "decisao",
       "texto": "Título quitado no Sienge?",
       "sim": "Conclui as etapas 8 e 9 com nota automática do sistema e para na etapa 10 (termo de quitação)",
       "nao": "Continua na etapa até a baixa",
       "id": "e10"
      },
      {
       "tipo": "operador",
       "texto": "Operador conclui a etapa; o avanço fica registrado",
       "id": "e6"
      },
      {
       "tipo": "decisao",
       "texto": "Precisa desfazer?",
       "sim": "Só no mesmo dia e pelo mesmo operador",
       "nao": "Segue para a próxima etapa",
       "id": "e7"
      },
      {
       "tipo": "fim",
       "texto": "Após a etapa 10 o processo vai para Concluídos",
       "id": "e8"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Projeto aprovado",
      "Contrato de financiamento",
      "Carta SIOPI",
      "Contrato assinado"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Não conclui etapa sem o requisito",
      "Anexos pendentes precisam ir à unidade no Sienge",
      "Todo arquivo do Financiamento (no Sienge ou só no Integra) tem o nome do padrão do Assistente de Anexos, sem o nome do cliente",
      "Desfazer só no mesmo dia e pelo mesmo operador"
     ],
     "origem": [
      "js/cobranca/financiamento.js: regrasEtapa",
      "js/cobranca/financiamento.js: concluirEtapa",
      "js/cobranca/financiamento.js: conferirContratoAssinado",
      "js/cobranca/financiamento.js: verificarQuitacoesAutomaticas",
      "js/nucleo/app.js: ETAPAS_FINANCIAMENTO_PADRAO"
     ],
     "ligacoes": [
      {
       "para": "financiamento.configurar-etapas",
       "tipo": "depende",
       "texto": "A esteira usa as etapas e prazos configurados."
      },
      {
       "para": "financiamento.gerar-termo-simulacao",
       "tipo": "dispara",
       "texto": "Etapa 1 exige o termo de simulação."
      },
      {
       "para": "financiamento.gerar-declaracao-saldo",
       "tipo": "dispara",
       "texto": "Etapa 4 exige a declaração de saldo devedor."
      },
      {
       "para": "financiamento.gerar-termo-quitacao-financiamento",
       "tipo": "dispara",
       "texto": "Etapa 10 fecha com o termo de quitação por financiamento."
      },
      {
       "para": "financiamento.alerta-diario",
       "tipo": "dispara",
       "texto": "Etapas com prazo vencido geram o aviso diário."
      },
      {
       "para": "configuracoes-gerais.tags-tipos-documento",
       "tipo": "depende",
       "texto": "Os anexos de cada etapa vão para a unidade no Sienge com tag."
      }
     ]
    },
    {
     "id": "financiamento.gerar-termo-simulacao",
     "nome": "Gerar termo de simulação do saldo devedor",
     "objetivo": "Entregar ao cliente a simulação do saldo devedor para levar ao banco.",
     "gatilho": "manual",
     "onde": "Financiamento > Esteira > Etapa 1",
     "quem": "Perfis com acesso ao Financiamento",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Operador clica para gerar o termo na etapa 1"
      },
      {
       "tipo": "integracao",
       "texto": "Busca no Sienge o saldo devedor do contrato"
      },
      {
       "tipo": "decisao",
       "texto": "Há preâmbulo do centro de custo?",
       "sim": "Gera",
       "nao": "Bloqueia"
      },
      {
       "tipo": "documento",
       "texto": "Gera o PDF e guarda na etapa"
      },
      {
       "tipo": "integracao",
       "texto": "Envia à unidade no Sienge com a etiqueta 'TERMO DE SIMULAÇÃO DO SALDO DEVEDOR (IQ)'",
       "detalhe": "Não envia no ambiente de teste."
      },
      {
       "tipo": "envio",
       "texto": "Se a assinatura estiver ligada no modelo, abre o envio para a Clicksign",
       "processo": "relacionamento.enviar-clicksign"
      },
      {
       "tipo": "fim",
       "texto": "Termo pronto; etapa pode ser concluída"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Termo de simulação do saldo devedor (IQ)"
     ],
     "integracoes": [
      "Sienge",
      "Clicksign"
     ],
     "travas": [
      "Preâmbulo do centro de custo obrigatório"
     ],
     "origem": [
      "js/cobranca/financiamento-docs.js"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.configurar-documentos-padroes",
       "tipo": "depende",
       "texto": "O texto do modelo e a assinatura digital ligada vêm dos Documentos padrões."
      },
      {
       "para": "relacionamento.enviar-clicksign",
       "tipo": "dispara",
       "texto": "Com assinatura ligada no modelo, o documento segue para a Clicksign."
      },
      {
       "para": "configuracoes-gerais.tags-tipos-documento",
       "tipo": "depende",
       "texto": "O PDF vai para a unidade no Sienge com a tag do termo de simulação."
      },
      {
       "para": "configuracoes-gerais.cadastros-cobranca",
       "tipo": "depende",
       "texto": "Sem o preâmbulo do centro de custo o termo não é gerado."
      }
     ]
    },
    {
     "id": "financiamento.gerar-declaracao-saldo",
     "nome": "Gerar declaração de saldo devedor",
     "objetivo": "Emitir a declaração exigida pelo banco com as parcelas e o valor comercial do lote.",
     "gatilho": "manual",
     "onde": "Financiamento > Esteira > Etapa 4",
     "quem": "Perfis com acesso ao Financiamento",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Operador abre a geração da declaração"
      },
      {
       "tipo": "operador",
       "texto": "Escolhe as parcelas que entram na declaração"
      },
      {
       "tipo": "sistema",
       "texto": "Calcula o valor comercial: metragem × valor do m²"
      },
      {
       "tipo": "documento",
       "texto": "Gera o PDF e guarda na etapa"
      },
      {
       "tipo": "integracao",
       "texto": "Envia à unidade no Sienge com a etiqueta 'DECLARAÇÃO DE SALDO DEVEDOR (IQ)'"
      },
      {
       "tipo": "envio",
       "texto": "Se a assinatura estiver ligada no modelo, abre o envio para a Clicksign",
       "processo": "relacionamento.enviar-clicksign"
      },
      {
       "tipo": "fim",
       "texto": "Declaração pronta"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Declaração de saldo devedor (IQ)"
     ],
     "integracoes": [
      "Sienge",
      "Clicksign"
     ],
     "travas": [
      "Preâmbulo do centro de custo obrigatório"
     ],
     "origem": [
      "js/cobranca/financiamento-docs.js"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.configurar-documentos-padroes",
       "tipo": "depende",
       "texto": "O texto do modelo e a assinatura digital ligada vêm dos Documentos padrões."
      },
      {
       "para": "relacionamento.enviar-clicksign",
       "tipo": "dispara",
       "texto": "Com assinatura ligada no modelo, o documento segue para a Clicksign."
      },
      {
       "para": "configuracoes-gerais.tags-tipos-documento",
       "tipo": "depende",
       "texto": "O PDF vai para a unidade no Sienge com a tag da declaração de saldo."
      },
      {
       "para": "comercial.cadastrar-tabela-vigente",
       "tipo": "depende",
       "texto": "O valor comercial usa o valor padrão do m² cadastrado nas tabelas vigentes."
      }
     ]
    },
    {
     "id": "financiamento.gerar-termo-quitacao-financiamento",
     "nome": "Gerar termo de quitação por financiamento",
     "objetivo": "Fechar o processo emitindo o termo de quitação após o crédito do banco.",
     "gatilho": "manual",
     "onde": "Financiamento > Esteira > Etapa 10",
     "quem": "Perfis com acesso ao Financiamento",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Após realizar a quitação do contrato (etapa 9), operador gera o termo na etapa 10"
      },
      {
       "tipo": "documento",
       "texto": "Gera o PDF do termo de quitação por financiamento bancário"
      },
      {
       "tipo": "integracao",
       "texto": "Envia à unidade no Sienge com a etiqueta 'TERMO DE QUITAÇÃO POR FINANCIAMENTO'"
      },
      {
       "tipo": "envio",
       "texto": "Se a assinatura estiver ligada no modelo, abre o envio para a Clicksign",
       "processo": "relacionamento.enviar-clicksign"
      },
      {
       "tipo": "operador",
       "texto": "Operador conclui a etapa"
      },
      {
       "tipo": "fim",
       "texto": "Processo concluído"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Termo de quitação por financiamento bancário"
     ],
     "integracoes": [
      "Sienge",
      "Clicksign"
     ],
     "travas": [
      "Preâmbulo do centro de custo obrigatório"
     ],
     "origem": [
      "js/cobranca/financiamento-docs.js",
      "js/cobranca/financiamento.js: regrasEtapa"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.configurar-documentos-padroes",
       "tipo": "depende",
       "texto": "O texto do modelo e a assinatura digital ligada vêm dos Documentos padrões."
      },
      {
       "para": "relacionamento.enviar-clicksign",
       "tipo": "dispara",
       "texto": "Com assinatura ligada no modelo, o documento segue para a Clicksign."
      },
      {
       "para": "configuracoes-gerais.tags-tipos-documento",
       "tipo": "depende",
       "texto": "O PDF vai para a unidade no Sienge com a tag do termo de quitação por financiamento."
      },
      {
       "para": "relacionamento.gerar-termo-quitacao",
       "tipo": "compartilha",
       "texto": "Os dois emitem termo de quitação do mesmo contrato; vigiar para não emitir os dois."
      }
     ]
    },
    {
     "id": "financiamento.alerta-diario",
     "nome": "Avisar atrasos da esteira",
     "objetivo": "Lembrar o responsável das etapas atrasadas e das parcelas a vencer dos clientes em financiamento.",
     "gatilho": "evento",
     "onde": "Ao abrir o Integra (aviso em popup)",
     "quem": "ADMINISTRADOR PRINCIPAL e back office de cobrança",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Depois das 08:00, ao abrir o sistema, verifica os processos de financiamento"
      },
      {
       "tipo": "sistema",
       "texto": "Junta etapas atrasadas e parcelas vencidas, do mês e do mês seguinte"
      },
      {
       "tipo": "sistema",
       "texto": "Mostra o popup com a lista"
      },
      {
       "tipo": "operador",
       "texto": "Usuário clica em Ciente"
      },
      {
       "tipo": "fim",
       "texto": "Aviso some até o dia seguinte"
      }
     ],
     "automacoes": [
      "Uma vez por dia, a partir das 08:00 (Brasília), ao abrir o sistema"
     ],
     "documentos": [],
     "integracoes": [
      "Supabase",
      "Sienge"
     ],
     "travas": [],
     "origem": [
      "js/cobranca/financiamento.js: alerta diário"
     ],
     "ligacoes": [
      {
       "para": "seguranca.alertas-automaticos",
       "tipo": "compartilha",
       "texto": "O pop-up da esteira pode ser ligado ou desligado nos Alertas automáticos."
      }
     ]
    },
    {
     "id": "financiamento.analisar-potencial",
     "nome": "Analisar financiamentos em potencial",
     "objetivo": "Achar clientes com lote sem construção que podem quitar com financiamento, usando imagem de satélite.",
     "gatilho": "manual",
     "onde": "Financiamento > Financiamentos em potencial",
     "quem": "Perfis com acesso ao Financiamentos em potencial; editar para marcar e rodar",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Lista clientes ativos em lotes sem obra, em empreendimentos que permitem construir e com KMZ"
      },
      {
       "tipo": "operador",
       "texto": "Operador clica em Analisar lotes"
      },
      {
       "tipo": "integracao",
       "texto": "Busca a imagem Esri do lote (24×24 m) e o Claude classifica num raio de 5 m"
      },
      {
       "tipo": "sistema",
       "texto": "Agrupa em quente/terraplanagem, sem construção, confirmar, pendente e construção"
      },
      {
       "tipo": "operador",
       "texto": "Operador marca ou valida o lote informando o motivo"
      },
      {
       "tipo": "integracao",
       "texto": "Atualizar valores busca no Sienge o valor presente de quitação (vale 30 dias)"
      },
      {
       "tipo": "operador",
       "texto": "Exporta a lista em CSV"
      },
      {
       "tipo": "fim",
       "texto": "Lista de clientes com potencial pronta para contato"
      }
     ],
     "automacoes": [],
     "documentos": [
      "CSV exportado"
     ],
     "integracoes": [
      "Claude",
      "Sienge",
      "Esri",
      "Supabase"
     ],
     "travas": [
      "Análise vale 180 dias",
      "Foto de satélite com até 12 meses",
      "Marcar e rodar exigem permissão de edição",
      "Marcação exige motivo"
     ],
     "origem": [
      "js/cobranca/financiamento-potencial.js",
      "api/_lib/financiamento-potencial.js"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.mapas-kmz",
       "tipo": "depende",
       "texto": "Só entram empreendimentos com KMZ dos lotes."
      },
      {
       "para": "vistoria.fazer-vistoria",
       "tipo": "depende",
       "texto": "A vistoria de campo vale antes da marcação manual e do satélite."
      },
      {
       "para": "relacionamento.ver-imagem-satelite",
       "tipo": "compartilha",
       "texto": "Usam a mesma base de lotes e imagem de satélite."
      },
      {
       "para": "financiamento.iniciar-processo",
       "tipo": "dispara",
       "texto": "Cliente com potencial que aceita é iniciado na esteira (hoje o operador busca o cliente; não há botão direto)."
      }
     ],
     "pendencia": "Lista de potencial termina sem botão para iniciar o financiamento; a passagem para a esteira é manual."
    },
    {
     "id": "financiamento.rotina-satelite",
     "nome": "Reanalisar lotes por satélite",
     "objetivo": "Manter a análise dos lotes atualizada sempre que surgir foto nova de satélite.",
     "gatilho": "rotina",
     "onde": "Financiamento > Financiamentos em potencial (resultado)",
     "quem": "Sistema; validação pelo ADMINISTRADOR PRINCIPAL",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "Rotina verifica no arquivo histórico da Esri se há foto nova dos lotes"
      },
      {
       "tipo": "integracao",
       "texto": "Reanalisa com o Claude até 60 lotes por dia"
      },
      {
       "tipo": "sistema",
       "texto": "Marca como 'revisar' os lotes cuja situação mudou e grava um resumo"
      },
      {
       "tipo": "envio",
       "texto": "Envia push ao ADMINISTRADOR PRINCIPAL"
      },
      {
       "tipo": "sistema",
       "texto": "Ao abrir o sistema, mostra uma vez por dia o popup de lotes a validar"
      },
      {
       "tipo": "fim",
       "texto": "Lotes prontos para validação"
      }
     ],
     "automacoes": [
      "06:26, 07:26 e 08:26 (Brasília), todos os dias"
     ],
     "documentos": [],
     "integracoes": [
      "Esri",
      "Claude",
      "Supabase"
     ],
     "travas": [
      "Máximo de 60 lotes por dia"
     ],
     "origem": [
      "api/_lib/financiamento-potencial.js: rotina",
      "js/cobranca/alerta-satelite.js"
     ],
     "ligacoes": [
      {
       "para": "financiamento.analisar-potencial",
       "tipo": "dispara",
       "texto": "Lotes marcados como revisar voltam para validação na tela de potencial."
      },
      {
       "para": "seguranca.saude-rotinas",
       "tipo": "compartilha",
       "texto": "A rotina é monitorada na Saúde das rotinas."
      },
      {
       "para": "seguranca.alertas-automaticos",
       "tipo": "compartilha",
       "texto": "O pop-up de lotes a validar pode ser desligado nos Alertas automáticos."
      }
     ]
    },
    {
     "id": "financiamento.configurar-etapas",
     "nome": "Configurar etapas do financiamento",
     "objetivo": "Definir as etapas da esteira e o prazo de cada uma.",
     "gatilho": "manual",
     "onde": "Financiamento > Configurações > Etapas",
     "quem": "Perfis com permissão de configuração do Financiamento",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Abre a aba Etapas"
      },
      {
       "tipo": "sistema",
       "texto": "Mostra as 10 etapas padrão com prazo em dias"
      },
      {
       "tipo": "operador",
       "texto": "Edita nome e prazo ou adiciona etapa"
      },
      {
       "tipo": "sistema",
       "texto": "Grava na configuração geral"
      },
      {
       "tipo": "fim",
       "texto": "Esteira passa a usar as novas etapas"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Exige permissão de configuração do Financiamento"
     ],
     "origem": [
      "js/nucleo/app.js: renderEtapasFinanciamento",
      "js/nucleo/app.js: adicionarEtapaFinanciamento",
      "js/nucleo/app.js: persistEtapasFinanciamento"
     ]
    },
    {
     "id": "financiamento.configurar-bancos",
     "nome": "Configurar bancos por centro de custo",
     "objetivo": "Definir a conta bancária de cada centro de custo usada nos documentos do financiamento.",
     "gatilho": "manual",
     "onde": "Financiamento > Configurações > Bancos",
     "quem": "Perfis com permissão de configuração do Financiamento",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Abre a aba Bancos"
      },
      {
       "tipo": "sistema",
       "texto": "Lista os centros de custo"
      },
      {
       "tipo": "operador",
       "texto": "Informa a conta bancária de cada centro de custo"
      },
      {
       "tipo": "sistema",
       "texto": "Grava a configuração"
      },
      {
       "tipo": "fim",
       "texto": "Contas disponíveis para os documentos"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Exige permissão de configuração do Financiamento"
     ],
     "origem": [
      "js/cobranca/financiamento-bancos.js"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.configurar-centros-custo",
       "tipo": "depende",
       "texto": "A conta é cadastrada por centro de custo do Sienge."
      }
     ],
     "pendencia": "As contas bancárias são gravadas, mas nenhum documento do financiamento lê essa configuração ainda."
    }
   ]
  },
  {
   "id": "vistoria",
   "nome": "Vistoria",
   "icone": "📸",
   "resumo": "Vistoria dos lotes de clientes inadimplentes para saber se há construção, por link de WhatsApp ou pelo app do vistoriador.",
   "processos": [
    {
     "id": "vistoria.solicitar-link",
     "nome": "Solicitar vistoria por link (WhatsApp)",
     "objetivo": "Pedir ao responsável da cidade que fotografe os lotes de clientes inadimplentes.",
     "gatilho": "manual",
     "onde": "Vistoria > Vistoria (link) > Solicitar Vistoria (WhatsApp)",
     "quem": "Perfis com acesso à Vistoria",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Lista clientes com atraso acima do gatilho (padrão 91 dias) e última vistoria há mais de 90 dias"
      },
      {
       "tipo": "sistema",
       "texto": "Inclui também as vistorias pedidas pela ficha do cliente"
      },
      {
       "tipo": "operador",
       "texto": "Operador seleciona os lotes e clica em Solicitar Vistoria (WhatsApp)"
      },
      {
       "tipo": "sistema",
       "texto": "Cria ou atualiza as vistorias como aguardando fotos"
      },
      {
       "tipo": "sistema",
       "texto": "Agrupa por cidade e acha o responsável (usuário com a cidade e telefone)"
      },
      {
       "tipo": "envio",
       "texto": "Abre o WhatsApp com o link da página de vistoria"
      },
      {
       "tipo": "fim",
       "texto": "Responsável recebe o link para fazer as vistorias"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase",
      "WhatsApp"
     ],
     "travas": [
      "Gatilho de atraso e recorrência seguem a régua"
     ],
     "origem": [
      "js/engenharia/verificar-construcao.js: VerificarConstrucaoApp"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.montar-fila-do-dia",
       "tipo": "depende",
       "texto": "Os lotes a vistoriar são os clientes inadimplentes acima do gatilho de atraso."
      },
      {
       "para": "vistoria.fazer-vistoria",
       "tipo": "dispara",
       "texto": "O responsável abre o link e faz a vistoria no lote."
      },
      {
       "para": "vistoria.enviar-app",
       "tipo": "compartilha",
       "texto": "As duas formas partem da mesma lista de lotes a vistoriar."
      }
     ]
    },
    {
     "id": "vistoria.enviar-app",
     "nome": "Enviar vistorias para o app do vistoriador",
     "objetivo": "Distribuir as vistorias a um vistoriador com prazo e aviso no celular.",
     "gatilho": "manual",
     "onde": "Vistoria > Vistoria (app)",
     "quem": "Perfis com acesso à Vistoria",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Mostra a mesma lista de lotes a vistoriar"
      },
      {
       "tipo": "operador",
       "texto": "Operador seleciona os lotes e escolhe o vistoriador"
      },
      {
       "tipo": "decisao",
       "texto": "Regra do app de vistoria ligada?",
       "sim": "Define prazo em dias úteis e envia push",
       "nao": "Só atribui ao vistoriador"
      },
      {
       "tipo": "envio",
       "texto": "Opcionalmente avisa também pelo WhatsApp"
      },
      {
       "tipo": "fim",
       "texto": "Vistorias aparecem em Novas no app do vistoriador"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase",
      "Web Push"
     ],
     "travas": [],
     "origem": [
      "js/engenharia/verificar-construcao.js: enviarParaApp"
     ],
     "ligacoes": [
      {
       "para": "vistoria.configurar-regra",
       "tipo": "depende",
       "texto": "Com a regra ligada define prazo e envia push; sem ela só atribui."
      },
      {
       "para": "vistoria.usar-app-vistoriador",
       "tipo": "dispara",
       "texto": "As vistorias aparecem em Novas no app do vistoriador."
      }
     ]
    },
    {
     "id": "vistoria.fazer-vistoria",
     "nome": "Fazer vistoria no lote",
     "objetivo": "Registrar no local fotos e respostas sobre o lote, com prova de que o vistoriador esteve lá.",
     "gatilho": "manual",
     "onde": "App do vistoriador > Novas > Fazer vistoria (ou link do WhatsApp)",
     "quem": "Vistoriador / responsável da cidade",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Vistoriador abre a vistoria pelo app ou pelo link"
      },
      {
       "tipo": "decisao",
       "texto": "Está a até 25 m do lote (GPS)?",
       "sim": "Libera o formulário",
       "nao": "Bloqueia",
       "id": "e2",
       "naoPara": "__fim"
      },
      {
       "tipo": "operador",
       "texto": "Tira a foto da frente (obrigatória) e até 2 fotos extras"
      },
      {
       "tipo": "operador",
       "texto": "Responde água, energia, entulho, acesso, estágio da obra e observações"
      },
      {
       "tipo": "sistema",
       "texto": "Grava a vistoria como aguardando validação"
      },
      {
       "tipo": "decisao",
       "texto": "Regra do app ligada?",
       "sim": "Conclui sozinha",
       "nao": "Vai para validação do back office",
       "id": "e6",
       "naoPara": "__fim"
      },
      {
       "tipo": "integracao",
       "texto": "Na conclusão, envia as fotos aos anexos da unidade no Sienge"
      },
      {
       "tipo": "envio",
       "texto": "Avisa quem pediu a vistoria"
      },
      {
       "tipo": "fim",
       "texto": "Vistoria concluída ou aguardando validação"
      }
     ],
     "automacoes": [
      "Conclusão automática quando a regra do app está ligada"
     ],
     "documentos": [
      "Fotos do lote"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "GPS a até 25 m do ponto do lote",
      "Foto da frente obrigatória",
      "Fotos de até 15 MB"
     ],
     "origem": [
      "js/engenharia/vistoria.js",
      "api/_lib/vistoria-publica.js",
      "VS.concluirVistoria"
     ],
     "ligacoes": [
      {
       "para": "vistoria.validar-vistoria",
       "tipo": "dispara",
       "texto": "Com a regra desligada, a vistoria vai para validação do back office."
      },
      {
       "para": "vistoria.configurar-regra",
       "tipo": "depende",
       "texto": "A regra ligada faz a vistoria concluir sozinha."
      }
     ]
    },
    {
     "id": "vistoria.validar-vistoria",
     "nome": "Validar vistoria",
     "objetivo": "Conferir as fotos enviadas antes de dar a vistoria como concluída.",
     "gatilho": "manual",
     "onde": "Vistoria > lista de vistorias aguardando validação",
     "quem": "Back office da Vistoria",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Back office abre a vistoria aguardando validação"
      },
      {
       "tipo": "operador",
       "texto": "Confere fotos e respostas"
      },
      {
       "tipo": "decisao",
       "texto": "Vistoria está boa?",
       "sim": "Aprova",
       "nao": "Rejeita",
       "id": "e3",
       "naoPara": "__fim"
      },
      {
       "tipo": "integracao",
       "texto": "Ao aprovar, envia as fotos aos anexos da unidade no Sienge"
      },
      {
       "tipo": "fim",
       "texto": "Vistoria concluída ou rejeitada"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Fotos do lote"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "js/engenharia/verificar-construcao.js: validarVistoria",
      "js/engenharia/verificar-construcao.js: aprovarVistoriaModal"
     ],
     "ligacoes": [
      {
       "para": "vistoria.fazer-vistoria",
       "tipo": "depende",
       "texto": "Valida as vistorias gravadas como aguardando validação."
      }
     ]
    },
    {
     "id": "vistoria.rotina-ciclo",
     "nome": "Rodar o ciclo automático de vistorias",
     "objetivo": "Distribuir, lembrar e encerrar vistorias sem trabalho manual quando a regra está ligada.",
     "gatilho": "rotina",
     "onde": "Rotina do servidor (sem tela)",
     "quem": "Sistema",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "Rotina começa e verifica se a regra do app está ligada"
      },
      {
       "tipo": "decisao",
       "texto": "Existe a conferência do dia (batimento)?",
       "sim": "Segue",
       "nao": "Não distribui",
       "id": "e2",
       "naoPara": "__fim"
      },
      {
       "tipo": "sistema",
       "texto": "Dispensa vistorias automáticas de clientes que ficaram em dia"
      },
      {
       "tipo": "sistema",
       "texto": "Tira do ciclo lotes com construção (marcada à mão ou vista no satélite)"
      },
      {
       "tipo": "integracao",
       "texto": "Refaz envios ao Sienge que ficaram pendentes"
      },
      {
       "tipo": "envio",
       "texto": "Distribui ao vistoriador da cidade em lote agrupado e envia push"
      },
      {
       "tipo": "envio",
       "texto": "Envia lembretes quando faltam 3 e 2 dias para o prazo"
      },
      {
       "tipo": "fim",
       "texto": "Ciclo do dia concluído"
      }
     ],
     "automacoes": [
      "09:40 e 13:40 (Brasília), de segunda a sexta"
     ],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase",
      "Web Push"
     ],
     "travas": [
      "Só funciona com a regra ligada pelo administrador",
      "Envio agrupado respeita lote mínimo, janela de dias e valor mínimo"
     ],
     "origem": [
      "api/_lib/vistoria-ciclo.js",
      "lib/vistoria-regra.js"
     ],
     "ligacoes": [
      {
       "para": "vistoria.configurar-regra",
       "tipo": "depende",
       "texto": "Só roda com a regra do app ligada."
      },
      {
       "para": "seguranca.rotina-matinal",
       "tipo": "depende",
       "texto": "Precisa do batimento de vistoria do dia gravado pela rotina da manhã."
      },
      {
       "para": "financiamento.rotina-satelite",
       "tipo": "depende",
       "texto": "Tira do ciclo os lotes com construção vista no satélite."
      },
      {
       "para": "vistoria.usar-app-vistoriador",
       "tipo": "dispara",
       "texto": "Distribui as vistorias ao vistoriador da cidade com push e lembretes."
      },
      {
       "para": "comercial.vistoriar-lotes-do-estoque",
       "tipo": "compartilha",
       "texto": "A mesma rotina gera as vistorias de rotina dos lotes do estoque."
      }
     ]
    },
    {
     "id": "vistoria.configurar-regra",
     "nome": "Configurar regra do app de vistoria",
     "objetivo": "Ligar e ajustar a automação das vistorias (prazo, lembretes e agrupamento).",
     "gatilho": "manual",
     "onde": "Vistoria > Vistoria (app) > Regra",
     "quem": "Administrador",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Administrador abre a regra do app de vistoria (vem desligada)"
      },
      {
       "tipo": "operador",
       "texto": "Define prazo (padrão 7 dias úteis) e lembretes (3 e 2 dias antes)"
      },
      {
       "tipo": "operador",
       "texto": "Ajusta o agrupamento: lote mínimo, janela de dias e valor mínimo"
      },
      {
       "tipo": "sistema",
       "texto": "Grava a regra na configuração da Engenharia"
      },
      {
       "tipo": "fim",
       "texto": "Rotina e conclusão automática passam a seguir a regra"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Desligada até o administrador ligar"
     ],
     "origem": [
      "lib/vistoria-regra.js"
     ]
    },
    {
     "id": "vistoria.usar-app-vistoriador",
     "nome": "Usar o app do vistoriador",
     "objetivo": "Dar ao vistoriador a lista das vistorias dele no celular.",
     "gatilho": "manual",
     "onde": "App do vistoriador (/gestao)",
     "quem": "Usuário cadastrado no Integra como vistoriador",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Vistoriador entra com a conta Microsoft"
      },
      {
       "tipo": "decisao",
       "texto": "Tem cadastro no Integra?",
       "sim": "Entra",
       "nao": "Acesso negado",
       "id": "e2",
       "naoPara": "__fim"
      },
      {
       "tipo": "operador",
       "texto": "Autoriza as notificações (push)"
      },
      {
       "tipo": "sistema",
       "texto": "Mostra as abas Novas, Feitas e Dispensadas"
      },
      {
       "tipo": "operador",
       "texto": "Toca em Fazer vistoria para abrir o formulário",
       "processo": "vistoria.fazer-vistoria"
      },
      {
       "tipo": "fim",
       "texto": "Vistoria aberta no celular"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Microsoft/Outlook",
      "Supabase",
      "Web Push"
     ],
     "travas": [
      "Login Microsoft e cadastro no Integra"
     ],
     "origem": [
      "vistoria-app/app.js"
     ],
     "ligacoes": [
      {
       "para": "vistoria.fazer-vistoria",
       "tipo": "dispara",
       "texto": "O botão Fazer vistoria abre o formulário no lote."
      },
      {
       "para": "configuracoes-gerais.usuarios-perfis",
       "tipo": "depende",
       "texto": "Só entra quem tem cadastro de usuário no Integra."
      }
     ]
    }
   ]
  },
  {
   "id": "app-do-cliente",
   "nome": "App do cliente e assistentes",
   "icone": "📱",
   "resumo": "App do cliente com boletos, pedidos, assistente de IA e voz, mais as configurações, a base de conhecimento e o Pergunte ao Integra.",
   "processos": [
    {
     "id": "app-do-cliente.entrar",
     "nome": "Entrar no app do cliente",
     "objetivo": "Dar acesso seguro ao cliente usando CPF e código por e-mail.",
     "gatilho": "manual",
     "onde": "App do cliente > Entrar",
     "quem": "Cliente",
     "etapas": [
      {
       "tipo": "cliente",
       "texto": "Cliente informa o CPF"
      },
      {
       "tipo": "envio",
       "texto": "Sistema envia um código de 6 dígitos ao e-mail cadastrado"
      },
      {
       "tipo": "cliente",
       "texto": "Cliente digita o código"
      },
      {
       "tipo": "decisao",
       "texto": "Código certo e dentro da validade?",
       "sim": "Abre a sessão",
       "nao": "Recusa (até 5 tentativas)",
       "id": "e4",
       "naoPara": "e3"
      },
      {
       "tipo": "decisao",
       "texto": "Selfie com documento exigida?",
       "sim": "Cliente envia e a equipe aprova",
       "nao": "Segue"
      },
      {
       "tipo": "cliente",
       "texto": "Pode cadastrar digital ou rosto para as próximas entradas"
      },
      {
       "tipo": "fim",
       "texto": "Cliente dentro do app; sessão expira por tempo ou inatividade"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase",
      "Microsoft/Outlook"
     ],
     "travas": [
      "Máx. 3 códigos em 15 min e 8 por dia",
      "5 tentativas por código",
      "Validade do código e da sessão definidas nas configurações",
      "'Ver como cliente' da equipe é só prévia, sem ações"
     ],
     "origem": [
      "api/_lib/cliente.js: login"
     ],
     "ligacoes": [
      {
       "para": "app-do-cliente.configurar-app",
       "tipo": "depende",
       "texto": "Código, tempo de sessão, selfie e digital seguem a Segurança e acesso das Configurações gerais do app, onde a equipe também aprova a selfie."
      }
     ]
    },
    {
     "id": "app-do-cliente.boleto-vencidas",
     "nome": "Gerar boleto de parcela vencida",
     "objetivo": "Permitir que o cliente regularize parcelas vencidas pelo app.",
     "gatilho": "manual",
     "onde": "App do cliente > Boletos",
     "quem": "Cliente",
     "etapas": [
      {
       "tipo": "cliente",
       "texto": "Cliente pede o boleto de parcela vencida"
      },
      {
       "tipo": "decisao",
       "texto": "Cliente está no jurídico?",
       "sim": "Bloqueia",
       "nao": "Segue",
       "id": "e2",
       "simPara": "__fim"
      },
      {
       "tipo": "decisao",
       "texto": "Já há boleto de vencida em aberto ou estourou o limite do dia?",
       "sim": "Bloqueia",
       "nao": "Segue",
       "id": "e3",
       "simPara": "__fim"
      },
      {
       "tipo": "sistema",
       "texto": "Escolhe as parcelas em sequência, da mais antiga"
      },
      {
       "tipo": "integracao",
       "texto": "Gera no Sienge um boleto com vencimento em dias úteis conforme a regra"
      },
      {
       "tipo": "fim",
       "texto": "Boleto disponível para o cliente"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Boleto"
     ],
     "integracoes": [
      "Sienge"
     ],
     "travas": [
      "Fora do jurídico",
      "Um boleto de vencidas aberto por vez",
      "Limite diário",
      "Sempre a partir da parcela mais antiga"
     ],
     "origem": [
      "api/_lib/cliente.js: boleto vencidas",
      "api/_lib/cliente.js: emJuridico"
     ],
     "ligacoes": [
      {
       "para": "juridico.carteira-sub-judice",
       "tipo": "depende",
       "texto": "Bloqueia o boleto de quem está na carteira sub judice do Jurídico."
      },
      {
       "para": "financeiro-cobranca.gerar-boleto-vencidas",
       "tipo": "compartilha",
       "texto": "Gera no Sienge o mesmo tipo de boleto de vencidas que o operador da cobrança emite; pode haver dois boletos para as mesmas parcelas."
      },
      {
       "para": "app-do-cliente.configurar-app",
       "tipo": "depende",
       "texto": "Limites do dia, bloqueio do jurídico e regra de vencimento vêm das Configurações gerais do app."
      }
     ]
    },
    {
     "id": "app-do-cliente.boleto-a-vencer",
     "nome": "Gerar boleto de parcela a vencer",
     "objetivo": "Entregar o boleto da próxima parcela quando o cliente está em dia.",
     "gatilho": "manual",
     "onde": "App do cliente > Boletos",
     "quem": "Cliente",
     "etapas": [
      {
       "tipo": "cliente",
       "texto": "Cliente pede o boleto da próxima parcela"
      },
      {
       "tipo": "decisao",
       "texto": "Geração de boletos a vencer está ligada?",
       "sim": "Segue",
       "nao": "Mostra o canal de atendimento",
       "id": "e2",
       "naoPara": "__fim"
      },
      {
       "tipo": "decisao",
       "texto": "Faltam até 28 dias e não há parcelas vencidas?",
       "sim": "Gera",
       "nao": "Bloqueia",
       "id": "e3",
       "naoPara": "__fim"
      },
      {
       "tipo": "integracao",
       "texto": "Gera ou busca o boleto no Sienge"
      },
      {
       "tipo": "fim",
       "texto": "Boleto disponível"
      }
     ],
     "automacoes": [
      "Monitor de alertas gera boletos perto do vencimento"
     ],
     "documentos": [
      "Boleto"
     ],
     "integracoes": [
      "Sienge"
     ],
     "travas": [
      "Até 28 dias antes do vencimento",
      "Sem parcelas vencidas"
     ],
     "origem": [
      "api/_lib/cliente.js: boletoAVencer"
     ],
     "ligacoes": [
      {
       "para": "app-do-cliente.configurar-app",
       "tipo": "depende",
       "texto": "A geração de boleto a vencer só funciona se estiver ligada nas Configurações gerais do app."
      },
      {
       "para": "app-do-cliente.boleto-vencidas",
       "tipo": "depende",
       "texto": "Com parcela vencida o app não gera a vencer; o cliente precisa antes regularizar as vencidas."
      }
     ]
    },
    {
     "id": "app-do-cliente.pedir-antecipacao",
     "nome": "Simular e pedir antecipação ou renegociação",
     "objetivo": "Deixar o cliente simular e pedir antecipação/quitação ou renegociação para a equipe.",
     "gatilho": "manual",
     "onde": "App do cliente > Antecipação / Renegociação",
     "quem": "Cliente; atendimento pela equipe em Pedidos do app",
     "etapas": [
      {
       "tipo": "cliente",
       "texto": "Cliente abre a simulação"
      },
      {
       "tipo": "decisao",
       "texto": "Está na janela permitida?",
       "detalhe": "Não no 1º dia útil (contratos atualizando) nem no último (valor vale até o penúltimo).",
       "sim": "Segue",
       "nao": "Informa a partir de quando pode",
       "id": "e2",
       "naoPara": "__fim"
      },
      {
       "tipo": "decisao",
       "texto": "Há parcela vencida?",
       "sim": "Antecipação não é gerada; primeiro paga as vencidas",
       "nao": "Simula",
       "id": "e3",
       "simPara": "__fim"
      },
      {
       "tipo": "cliente",
       "texto": "Cliente confirma o pedido"
      },
      {
       "tipo": "sistema",
       "texto": "Grava o pedido para a equipe em Pedidos do app",
       "processo": "relacionamento.atender-pedidos-app"
      },
      {
       "tipo": "fim",
       "texto": "Pedido aguardando a equipe"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Janela do 1º e do último dia útil (configurável)",
      "Sem parcela vencida",
      "Mínimo de parcelas e prazo das configurações"
     ],
     "origem": [
      "api/_lib/cliente.js: janelaAntecipacao",
      "api/_lib/cliente.js: pedido"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.atender-pedidos-app",
       "tipo": "dispara",
       "texto": "O pedido de antecipação ou renegociação vai para a equipe em Pedidos do app."
      },
      {
       "para": "financeiro-cobranca.gerar-boleto-quitacao-antecipacao",
       "tipo": "compartilha",
       "texto": "A equipe atende o pedido emitindo o mesmo boleto de quitação/antecipação da cobrança."
      },
      {
       "para": "financeiro-cobranca.renegociar-em-etapas",
       "tipo": "compartilha",
       "texto": "Pedido de renegociação feito no app é conduzido pela renegociação em etapas da cobrança."
      }
     ]
    },
    {
     "id": "app-do-cliente.conversar-assistente",
     "nome": "Conversar com o assistente do cliente",
     "objetivo": "Resolver dúvidas e pedidos do cliente por chat ou voz, com ações confirmadas por ele.",
     "gatilho": "manual",
     "onde": "App do cliente > Assistente",
     "quem": "Cliente",
     "etapas": [
      {
       "tipo": "cliente",
       "texto": "Cliente escreve ou fala com o assistente"
      },
      {
       "tipo": "integracao",
       "texto": "Voz é convertida pelo serviço da Azure"
      },
      {
       "tipo": "integracao",
       "texto": "Claude responde começando pelo modelo mais simples e sobe de nível se precisar"
      },
      {
       "tipo": "sistema",
       "texto": "Usa ferramentas: contratos, boletos, quitação, extrato, reajuste, cadastro, informe de rendimentos"
      },
      {
       "tipo": "decisao",
       "texto": "O cliente tem mais de um contrato e não disse qual?",
       "sim": "Pergunta qual; o cliente pode responder com o título, o lote (ex.: 05-16) ou o loteamento",
       "nao": "Segue com o contrato dele"
      },
      {
       "tipo": "decisao",
       "texto": "A resposta pede uma ação?",
       "sim": "Cliente precisa confirmar antes",
       "nao": "Só responde"
      },
      {
       "tipo": "decisao",
       "texto": "Passou do limite diário de mensagens?",
       "sim": "Encaminha a um atendente",
       "nao": "Continua"
      },
      {
       "tipo": "sistema",
       "texto": "Registra a conversa com o custo"
      },
      {
       "tipo": "fim",
       "texto": "Dúvida resolvida ou encaminhada"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Claude",
      "Azure",
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Ações só com confirmação do cliente",
      "Limite diário de mensagens"
     ],
     "origem": [
      "api/_lib/cliente-ia.js",
      "api/_lib/cliente-voz.js"
     ],
     "ligacoes": [
      {
       "para": "app-do-cliente.manter-base-conhecimento",
       "tipo": "depende",
       "texto": "O assistente responde com as diretrizes, assuntos e processos da base de conhecimento."
      },
      {
       "para": "app-do-cliente.abrir-atendimento",
       "tipo": "dispara",
       "texto": "Quando não resolve ou passa do limite diário, o assistente abre o atendimento para a central."
      },
      {
       "para": "app-do-cliente.configurar-app",
       "tipo": "depende",
       "texto": "Limite de mensagens, voz e modelos de IA vêm das Configurações gerais do app."
      }
     ]
    },
    {
     "id": "app-do-cliente.trocar-cadastro",
     "nome": "Trocar endereço, telefone ou e-mail",
     "objetivo": "Atualizar o cadastro do cliente com prova e termo assinado.",
     "gatilho": "manual",
     "onde": "App do cliente > Assistente > Meus dados",
     "quem": "Cliente; gravação no Sienge pela equipe",
     "etapas": [
      {
       "tipo": "cliente",
       "texto": "Cliente pede para trocar endereço, telefone ou e-mail"
      },
      {
       "tipo": "integracao",
       "texto": "Endereço: Claude lê o comprovante e confere data e titular"
      },
      {
       "tipo": "envio",
       "texto": "Telefone: código por e-mail; e-mail: código de teste no novo e autorização no atual"
      },
      {
       "tipo": "envio",
       "texto": "Gera o termo e envia à Clicksign (prazo de 48h)",
       "processo": "relacionamento.acompanhar-assinaturas"
      },
      {
       "tipo": "sistema",
       "texto": "Após assinado, guarda o termo nos anexos"
      },
      {
       "tipo": "decisao",
       "texto": "Gravação automática no Sienge ligada?",
       "sim": "Grava no Sienge",
       "nao": "Equipe clica em Gravar no Sienge em Pedidos do app"
      },
      {
       "tipo": "fim",
       "texto": "Cadastro atualizado"
      }
     ],
     "automacoes": [
      "Acompanhamento das assinaturas e vencimento das trocas pela rotina da Clicksign"
     ],
     "documentos": [
      "Comprovante de endereço",
      "Termo de alteração cadastral"
     ],
     "integracoes": [
      "Claude",
      "Clicksign",
      "Sienge"
     ],
     "travas": [
      "CPF de teste (23/12/2026): códigos, autorização, termo da Clicksign e avisos vão para o E-mail de teste das Configurações do app; nada é gravado nem anexado no Sienge e o pedido conclui sozinho após a assinatura. Sem e-mail de teste, o CPF de teste não troca cadastro.",
      "Termo precisa ser assinado em 48h"
     ],
     "origem": [
      "api/_lib/cliente-cadastro-bot.js",
      "lib/cadastro-fluxo-core.js"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.acompanhar-assinaturas",
       "tipo": "dispara",
       "texto": "O termo de alteração cadastral vai para a Clicksign e o acompanhamento automático guarda o termo assinado."
      },
      {
       "para": "relacionamento.atender-pedidos-app",
       "tipo": "dispara",
       "texto": "Sem a gravação automática, a equipe grava no Sienge pelo botão em Pedidos do app."
      },
      {
       "para": "app-do-cliente.configurar-app",
       "tipo": "compartilha",
       "texto": "Regras de Dados cadastrais (comprovante, códigos) ficam nas Configurações gerais do app."
      }
     ],
     "pendencia": "Gravação automática no Sienge desligada por padrão (chave de ambiente); aguarda a liberação da escrita de clientes para o usuário da API. Até lá a equipe grava manualmente."
    },
    {
     "id": "app-do-cliente.pedir-documento",
     "nome": "Pedir documento pelo assistente",
     "objetivo": "Entregar termo de quitação ou autorização de terceiros pedidos pelo cliente.",
     "gatilho": "manual",
     "onde": "App do cliente > Assistente",
     "quem": "Cliente; equipe confere quando configurado",
     "etapas": [
      {
       "tipo": "cliente",
       "texto": "Cliente pede termo de quitação ou autorização de terceiros"
      },
      {
       "tipo": "decisao",
       "texto": "Atende as regras?",
       "detalhe": "Quitação: contrato quitado e fora do jurídico. Terceiros: contrato ativo e dados do terceiro.",
       "sim": "Segue",
       "nao": "Explica o motivo",
       "id": "e2",
       "naoPara": "__fim"
      },
      {
       "tipo": "sistema",
       "texto": "Registra como pedido de documento"
      },
      {
       "tipo": "decisao",
       "texto": "Modo do documento?",
       "sim": "Entrega direto ou envia para assinatura",
       "nao": "Não oferece / vai para a equipe conferir"
      },
      {
       "tipo": "fim",
       "texto": "Documento entregue ou em conferência"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Termo de quitação",
      "Autorização de terceiros"
     ],
     "integracoes": [
      "Sienge",
      "Clicksign"
     ],
     "travas": [
      "Máximo 3 por dia",
      "Modo definido em Documentos padrões (não, entrega, assinatura, conferir)"
     ],
     "origem": [
      "api/_lib/cliente-docpadrao.js"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.configurar-documentos-padroes",
       "tipo": "depende",
       "texto": "O modo de cada documento no app (não oferece, entrega direta ou assinatura) é definido nos Documentos padrões."
      },
      {
       "para": "relacionamento.atender-pedidos-app",
       "tipo": "dispara",
       "texto": "O pedido de documento fica registrado para a equipe conferir em Pedidos do app."
      },
      {
       "para": "relacionamento.enviar-clicksign",
       "tipo": "compartilha",
       "texto": "No modo assinatura o documento é enviado à Clicksign e entra em Documentos para assinar."
      },
      {
       "para": "relacionamento.gerar-termo-quitacao",
       "tipo": "compartilha",
       "texto": "Emite o mesmo termo de quitação que o Relacionamento gera pela tela."
      },
      {
       "para": "relacionamento.gerar-autorizacao-terceiros",
       "tipo": "compartilha",
       "texto": "Emite a mesma autorização de terceiros que o Relacionamento gera pela tela."
      }
     ]
    },
    {
     "id": "app-do-cliente.pedir-troca-vencimento",
     "nome": "Pedir troca de vencimento pelo app",
     "objetivo": "Permitir que o cliente peça e assine a troca do dia de vencimento.",
     "gatilho": "manual",
     "onde": "App do cliente > Assistente / Vencimento",
     "quem": "Cliente",
     "etapas": [
      {
       "tipo": "cliente",
       "texto": "Cliente pede a troca do dia de vencimento"
      },
      {
       "tipo": "documento",
       "texto": "Sistema gera o termo"
      },
      {
       "tipo": "envio",
       "texto": "Envia à Clicksign (ou à equipe, conforme a configuração)",
       "processo": "relacionamento.acompanhar-assinaturas"
      },
      {
       "tipo": "sistema",
       "texto": "Registra em Documentos para assinar"
      },
      {
       "tipo": "envio",
       "texto": "Avisa por e-mail o relacionamento@"
      },
      {
       "tipo": "fim",
       "texto": "Pedido segue no quadro de troca de vencimento"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Termo de alteração de vencimento"
     ],
     "integracoes": [
      "Clicksign",
      "Microsoft/Outlook",
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "api/_lib/cliente.js: vencimento-pedir"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.conduzir-troca-vencimento-app",
       "tipo": "dispara",
       "texto": "O pedido segue no quadro de troca de vencimento até a gravação no Sienge."
      },
      {
       "para": "relacionamento.acompanhar-assinaturas",
       "tipo": "dispara",
       "texto": "O termo enviado à Clicksign é acompanhado automaticamente até a assinatura."
      },
      {
       "para": "relacionamento.gerar-alteracao-vencimento",
       "tipo": "compartilha",
       "texto": "Gera o mesmo termo de alteração de vencimento que o Relacionamento emite pela tela."
      }
     ]
    },
    {
     "id": "app-do-cliente.enviar-documentos",
     "nome": "Enviar matrícula e documentos de cessão",
     "objetivo": "Receber do cliente a matrícula registrada e documentos da cessão.",
     "gatilho": "manual",
     "onde": "App do cliente > Documentos",
     "quem": "Cliente",
     "etapas": [
      {
       "tipo": "cliente",
       "texto": "Cliente envia a matrícula ou os documentos da cessão"
      },
      {
       "tipo": "sistema",
       "texto": "Guarda os arquivos e cria o pedido"
      },
      {
       "tipo": "operador",
       "texto": "Equipe confere em Pedidos do app",
       "processo": "relacionamento.atender-pedidos-app"
      },
      {
       "tipo": "sistema",
       "texto": "Matrícula confirmada aparece como 'Registro ok' no app"
      },
      {
       "tipo": "fim",
       "texto": "Documento recebido"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Matrícula",
      "Documentos da cessão"
     ],
     "integracoes": [
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "api/_lib/cliente-documentos.js"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.atender-pedidos-app",
       "tipo": "dispara",
       "texto": "Matrícula e documentos da cessão viram pedido para a equipe conferir."
      },
      {
       "para": "relacionamento.conferir-registro",
       "tipo": "compartilha",
       "texto": "A matrícula confirmada grava o lote como registrado na mesma base da conferência de registro."
      },
      {
       "para": "relacionamento.gerar-cessao-direitos",
       "tipo": "compartilha",
       "texto": "Os documentos da cessão enviados pelo cliente alimentam a cessão de direitos."
      }
     ]
    },
    {
     "id": "app-do-cliente.agendar-envios",
     "nome": "Agendar envios e lembretes",
     "objetivo": "Mandar boleto, extrato e lembretes automaticamente nas datas que o cliente escolheu.",
     "gatilho": "rotina",
     "onde": "App do cliente > Assistente (agendar) / rotina diária",
     "quem": "Cliente agenda; sistema envia",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Após 3 pedidos em 60 dias, o assistente oferece o envio automático"
      },
      {
       "tipo": "cliente",
       "texto": "Cliente agenda o envio (até 5 ativos)"
      },
      {
       "tipo": "automacao",
       "texto": "Rotina diária confere os agendamentos do dia"
      },
      {
       "tipo": "decisao",
       "texto": "Hoje é o 1º dia útil ou antes?",
       "sim": "Adia o envio de boleto",
       "nao": "Envia"
      },
      {
       "tipo": "envio",
       "texto": "Envia e-mail pelo recebimentos@ e push"
      },
      {
       "tipo": "envio",
       "texto": "A mesma rotina envia o acompanhamento do SDR",
       "processo": "sdr.enviar-follow-up-vencido"
      },
      {
       "tipo": "fim",
       "texto": "Envios do dia feitos"
      }
     ],
     "automacoes": [
      "07:12 (Brasília), todos os dias"
     ],
     "documentos": [
      "Boleto",
      "Extrato"
     ],
     "integracoes": [
      "Microsoft/Outlook",
      "Sienge",
      "Web Push"
     ],
     "travas": [
      "Máximo 5 agendamentos ativos",
      "Boleto nunca enviado até o 1º dia útil"
     ],
     "origem": [
      "api/_lib/cliente-agenda.js"
     ],
     "ligacoes": [
      {
       "para": "sdr.enviar-follow-up-vencido",
       "tipo": "dispara",
       "texto": "A mesma rotina diária da agenda do cliente dispara o e-mail de follow-ups vencidos do SDR."
      },
      {
       "para": "app-do-cliente.boleto-a-vencer",
       "tipo": "compartilha",
       "texto": "O envio agendado de boleto usa a mesma geração de boleto do app."
      }
     ]
    },
    {
     "id": "app-do-cliente.abrir-atendimento",
     "nome": "Abrir atendimento",
     "objetivo": "Levar à equipe o que o app ou o assistente não resolveu.",
     "gatilho": "manual",
     "onde": "App do cliente > Atendimento",
     "quem": "Cliente",
     "etapas": [
      {
       "tipo": "cliente",
       "texto": "Cliente descreve o que precisa"
      },
      {
       "tipo": "decisao",
       "texto": "Passou de 3 atendimentos no dia?",
       "sim": "Bloqueia",
       "nao": "Registra",
       "id": "e2",
       "simPara": "__fim"
      },
      {
       "tipo": "sistema",
       "texto": "Cria o pedido em Pedidos do app",
       "processo": "relacionamento.atender-pedidos-app"
      },
      {
       "tipo": "envio",
       "texto": "Envia e-mail ao relacionamento@"
      },
      {
       "tipo": "fim",
       "texto": "Atendimento aguardando a equipe"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Microsoft/Outlook",
      "Supabase"
     ],
     "travas": [
      "Máximo 3 por dia"
     ],
     "origem": [
      "api/_lib/cliente.js: atendimento"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.atender-pedidos-app",
       "tipo": "dispara",
       "texto": "O atendimento vira pedido em Pedidos do app para a equipe do Relacionamento."
      }
     ]
    },
    {
     "id": "app-do-cliente.configurar-app",
     "nome": "Configurar o app do cliente",
     "objetivo": "Definir segurança, regras de boletos, limites, assistente e notificações do app.",
     "gatilho": "manual",
     "onde": "Configurações gerais do app",
     "quem": "Administrador ou perfil com permissão de configuração do app",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Abre Configurações gerais do app"
      },
      {
       "tipo": "operador",
       "texto": "Ajusta Segurança e acesso (código, sessão, selfie)"
      },
      {
       "tipo": "operador",
       "texto": "Ajusta Boletos e antecipação e Limites por dia"
      },
      {
       "tipo": "operador",
       "texto": "Ajusta Assistente e voz, Assistente interno, Tempos e notificações e Dados cadastrais"
      },
      {
       "tipo": "operador",
       "texto": "Usa Simular para ver o app como cliente, funcionário ou parceiro"
      },
      {
       "tipo": "decisao",
       "texto": "Vai trocar o modelo de IA de uma tarefa (Uso e custos)?",
       "sim": "Só o ADMINISTRADOR PRINCIPAL",
       "nao": "Salva"
      },
      {
       "tipo": "fim",
       "texto": "App passa a seguir as novas regras"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Acesso conferido no servidor",
      "Modelo por tarefa: só ADMINISTRADOR PRINCIPAL"
     ],
     "origem": [
      "js/configuracoes/app-cliente.js"
     ],
     "ligacoes": [
      {
       "para": "app-do-cliente.manter-base-conhecimento",
       "tipo": "compartilha",
       "texto": "A base de conhecimento fica dentro das Configurações gerais do app."
      },
      {
       "para": "configuracoes-gerais.usuarios-perfis",
       "tipo": "depende",
       "texto": "Trocar o modelo de IA é restrito ao ADMINISTRADOR PRINCIPAL definido nos perfis."
      }
     ]
    },
    {
     "id": "app-do-cliente.manter-base-conhecimento",
     "nome": "Manter a base de conhecimento do assistente",
     "objetivo": "Ensinar o assistente com diretrizes, assuntos e processos e revisar o que ele aprendeu.",
     "gatilho": "manual",
     "onde": "Configurações gerais do app > Base de conhecimento",
     "quem": "Administrador ou perfil com permissão de configuração do app",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Edita as diretrizes e as orientações da equipe"
      },
      {
       "tipo": "operador",
       "texto": "Cadastra assuntos e processos em passos (início, campo, decisão, documento, fim)"
      },
      {
       "tipo": "operador",
       "texto": "Testa o assunto no simulador do app"
      },
      {
       "tipo": "operador",
       "texto": "Revisa as avaliações dos clientes"
      },
      {
       "tipo": "operador",
       "texto": "Revisa o que o assistente aprendeu"
      },
      {
       "tipo": "fim",
       "texto": "Assistente passa a usar o conhecimento salvo"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase",
      "Claude"
     ],
     "travas": [
      "Pelo assistente só saem termo de quitação e autorização de terceiros"
     ],
     "origem": [
      "js/relacionamento/base-conhecimento.js: modo base"
     ],
     "ligacoes": [
      {
       "para": "suporte.responder-lacunas",
       "tipo": "compartilha",
       "texto": "As respostas das lacunas também ensinam os assistentes; os dois mantêm o conhecimento usado nas respostas."
      }
     ]
    },
    {
     "id": "app-do-cliente.pergunte-integra",
     "nome": "Perguntar ao Integra",
     "objetivo": "Responder dúvidas dos usuários internos sobre telas e números, respeitando as permissões de cada um.",
     "gatilho": "manual",
     "onde": "Botão ✨ Pergunte ao Integra (todas as telas)",
     "quem": "Usuários do Integra",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Usuário escreve a pergunta"
      },
      {
       "tipo": "integracao",
       "texto": "Claude procura nas telas, na base de conhecimento e nos números das áreas liberadas ao perfil"
      },
      {
       "tipo": "sistema",
       "texto": "Só devolve números agregados e de áreas permitidas"
      },
      {
       "tipo": "documento",
       "texto": "Quando faz sentido, monta relatório com tabelas que vira PDF"
      },
      {
       "tipo": "decisao",
       "texto": "Conseguiu responder?",
       "sim": "Mostra a resposta",
       "nao": "Guarda a pergunta como lacuna para o responsável"
      },
      {
       "tipo": "fim",
       "texto": "Pergunta respondida ou na fila de lacunas"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Relatório em PDF (opcional)"
     ],
     "integracoes": [
      "Claude",
      "Supabase"
     ],
     "travas": [
      "40 perguntas por dia",
      "Números só das áreas que o perfil libera (conferido no servidor)"
     ],
     "origem": [
      "api/_lib/pergunte.js",
      "vistoria-app/pergunte.js",
      "api/_lib/pergunte-lacunas.js"
     ],
     "ligacoes": [
      {
       "para": "app-do-cliente.manter-base-conhecimento",
       "tipo": "depende",
       "texto": "Procura a resposta na base de conhecimento mantida pela equipe."
      },
      {
       "para": "suporte.responder-lacunas",
       "tipo": "dispara",
       "texto": "Pergunta sem resposta vira lacuna para o responsável responder."
      },
      {
       "para": "configuracoes-gerais.usuarios-perfis",
       "tipo": "depende",
       "texto": "Só devolve números das áreas liberadas ao perfil do usuário."
      }
     ]
    }
   ]
  },
  {
   "id": "suporte",
   "nome": "Suporte",
   "icone": "🛟",
   "resumo": "Chamados internos dos usuários e fila de perguntas sem resposta e melhorias do sistema.",
   "processos": [
    {
     "id": "suporte.abrir-chamado",
     "nome": "Abrir chamado de suporte",
     "objetivo": "Registrar um problema ou pedido de melhoria com o contexto da tela.",
     "gatilho": "manual",
     "onde": "Botão flutuante Suporte",
     "quem": "Qualquer usuário do Integra",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Usuário clica no botão Suporte"
      },
      {
       "tipo": "operador",
       "texto": "Escolhe o tipo: problema, melhoria ou interno"
      },
      {
       "tipo": "operador",
       "texto": "Informa módulo, subitem, aba e descrição"
      },
      {
       "tipo": "operador",
       "texto": "Anexa pelo menos 1 print"
      },
      {
       "tipo": "sistema",
       "texto": "Grava o chamado como pendente"
      },
      {
       "tipo": "decisao",
       "texto": "Gravou?",
       "sim": "Chamado aberto",
       "nao": "Abre o e-mail como alternativa",
       "id": "e6",
       "naoPara": "__fim"
      },
      {
       "tipo": "fim",
       "texto": "Chamado na fila do suporte"
      }
     ],
     "automacoes": [],
     "documentos": [
      "Prints anexados"
     ],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Pelo menos 1 print",
      "Até 8 anexos de 6 MB"
     ],
     "origem": [
      "js/nucleo/suporte.js"
     ],
     "ligacoes": [
      {
       "para": "suporte.atender-chamado",
       "tipo": "dispara",
       "texto": "O chamado gravado entra na fila do Suporte interno para atendimento."
      },
      {
       "para": "suporte.gerir-melhorias",
       "tipo": "compartilha",
       "texto": "Chamado do tipo melhoria e a fila de melhorias são filas separadas para o mesmo tipo de pedido; vigiar duplicidade."
      }
     ]
    },
    {
     "id": "suporte.atender-chamado",
     "nome": "Atender chamado",
     "objetivo": "Responder e resolver os chamados dos usuários.",
     "gatilho": "manual",
     "onde": "Suporte > Suporte interno",
     "quem": "Administradores do suporte (módulo Suporte ou permissão de chamados)",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Mostra os chamados com selo de não lidos no menu e no botão"
      },
      {
       "tipo": "operador",
       "texto": "Atendente assume o chamado (pode liberar depois)"
      },
      {
       "tipo": "operador",
       "texto": "Responde e o chamado fica em atendimento"
      },
      {
       "tipo": "decisao",
       "texto": "Precisa de mais informação?",
       "sim": "Pede ao usuário; fica aguardando o usuário",
       "nao": "Segue",
       "id": "e4",
       "naoPara": "e6"
      },
      {
       "tipo": "operador",
       "texto": "Usuário responde pelo próprio chamado"
      },
      {
       "tipo": "operador",
       "texto": "Atendente conclui"
      },
      {
       "tipo": "fim",
       "texto": "Chamado atendido"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Atender só com módulo Suporte, permissão de chamados ou super administrador"
     ],
     "origem": [
      "js/nucleo/suporte.js"
     ]
    },
    {
     "id": "suporte.responder-lacunas",
     "nome": "Responder perguntas sem resposta",
     "objetivo": "Ensinar o Pergunte ao Integra com as respostas que ele não soube dar.",
     "gatilho": "evento",
     "onde": "Suporte > Suporte agente",
     "quem": "Administrador, permissão do Roadmap ou responsáveis pelas lacunas",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Lista as perguntas que o Pergunte ao Integra não respondeu"
      },
      {
       "tipo": "operador",
       "texto": "Responsável abre a pergunta"
      },
      {
       "tipo": "decisao",
       "texto": "Vale responder?",
       "sim": "Responde com texto, print, material ou áudio",
       "nao": "Descarta ou manda para a fila de melhorias"
      },
      {
       "tipo": "integracao",
       "texto": "Claude transforma a resposta em receita para as próximas perguntas"
      },
      {
       "tipo": "fim",
       "texto": "Lacuna resolvida"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Claude",
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "js/nucleo/roadmap.js",
      "api/_lib/roadmap.js",
      "api/_lib/pergunte-lacunas.js"
     ],
     "ligacoes": [
      {
       "para": "suporte.gerir-melhorias",
       "tipo": "dispara",
       "texto": "Lacuna que pede mudança no sistema é mandada para a fila de melhorias."
      }
     ]
    },
    {
     "id": "suporte.gerir-melhorias",
     "nome": "Gerir fila de melhorias",
     "objetivo": "Priorizar e acompanhar as melhorias pedidas para o sistema.",
     "gatilho": "manual",
     "onde": "Suporte > Suporte agente > Melhorias",
     "quem": "Administrador ou permissão do Roadmap",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Lista as melhorias pedidas"
      },
      {
       "tipo": "operador",
       "texto": "Define a prioridade: urgente, importante ou irrelevante"
      },
      {
       "tipo": "operador",
       "texto": "Muda a situação: novo, em andamento, feito ou descartado"
      },
      {
       "tipo": "decisao",
       "texto": "Marcou como feito?",
       "sim": "Avisa por push quem pediu",
       "nao": "Mantém na fila"
      },
      {
       "tipo": "fim",
       "texto": "Fila atualizada"
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase",
      "Web Push"
     ],
     "travas": [],
     "origem": [
      "js/nucleo/roadmap.js",
      "api/_lib/roadmap.js"
     ]
    }
   ]
  },
  {
   "id": "comercial",
   "nome": "Comercial",
   "icone": "📈",
   "resumo": "Acompanha vendas, distratos, estoque de lotes, tabelas de preço, comissões e budget comercial a partir do Sienge e do CV.",
   "processos": [
    {
     "id": "comercial.acompanhar-vendas-e-distratos",
     "nome": "Acompanhar vendas, distratos e velocidade de vendas",
     "objetivo": "Mostrar vendas e distratos por mês, produto, cidade, empresa e origem, e a velocidade de vendas e o CAC de cada empreendimento.",
     "gatilho": "manual",
     "onde": "Comercial > Dashboard Comercial > abas Resumo, Vendas, Distratos, Estoque, VSO, Reservas e Velocidade",
     "quem": "Quem tem a permissão do Dashboard Comercial (sub_com_geral_dashboard_acessar)",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "A rotina de batimento comercial grava, mês a mês, as vendas e os distratos do Sienge no banco do Integra.",
       "detalhe": "Começa às 7h com a rotina da manhã e roda a cada 30 min; um mês que falha não é gravado zerado e é tentado de novo no fim da volta."
      },
      {
       "tipo": "operador",
       "texto": "O usuário abre o Dashboard Comercial e escolhe o ano, os meses e os filtros (cidade, empresa, origem, produto)."
      },
      {
       "tipo": "sistema",
       "texto": "O Integra lê o batimento gravado e, para o dia de hoje, busca no Sienge os contratos emitidos e cancelados no dia."
      },
      {
       "tipo": "sistema",
       "texto": "Junta os dois, conta venda pela data do contrato e distrato pela data do cancelamento e monta gráficos e tabela por produto."
      },
      {
       "tipo": "decisao",
       "texto": "O usuário abriu a aba Velocidade?",
       "sim": "Escolhe um empreendimento e o Integra lê unidades e contratos dele no Sienge.",
       "nao": "Continua nas abas de período (Resumo, Vendas, Distratos, Estoque, VSO, Reservas)."
      },
      {
       "tipo": "integracao",
       "texto": "Na Velocidade, o Integra lê no Sienge as unidades, os contratos e as despesas de marketing e comercial do empreendimento.",
       "detalhe": "Despesas de comissão e corretagem ficam fora do CAC."
      },
      {
       "tipo": "sistema",
       "texto": "Calcula a velocidade de vendas, o atraso da carteira e o custo de aquisição por venda (CAC) em toda a história da obra."
      },
      {
       "tipo": "fim",
       "texto": "Painel só de leitura: nada é gravado pela tela; os números vêm do batimento e do Sienge."
      }
     ],
     "automacoes": [
      "Batimento comercial (vendas e distratos): a cada 30 min das 07:05 às 20:35 e disparado pela rotina das 07:00"
     ],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Período e filtros não se aplicam à aba Velocidade (usa toda a história do empreendimento)",
      "A rotina não grava mês com falha do Sienge, para não zerar o histórico"
     ],
     "origem": [
      "js/comercial/comercial.js: ComercialApp.init, buscarDia, lerBatimento, carregarVelocidade, ladoCac",
      "js/comercial/comercial-abas.js: ABAS_EXTRA",
      "api/_lib/morning-warmup.js: comercialBatimentoHandler",
      "vercel.json: crons /api/comercial-batimento"
     ],
     "ligacoes": [
      {
       "para": "seguranca.rotina-matinal",
       "tipo": "depende",
       "texto": "O batimento comercial começa junto com a rotina da manhã das 7h."
      },
      {
       "para": "comercial.conferir-sienge-x-cv",
       "tipo": "depende",
       "texto": "As abas Estoque e Reservas mostram as divergências e reservas gravadas pela leitura do CV."
      },
      {
       "para": "marketing.acompanhar-budget",
       "tipo": "compartilha",
       "texto": "O CAC usa as mesmas despesas de marketing e comercial lidas no Sienge pelo budget."
      }
     ]
    },
    {
     "id": "comercial.enviar-anexos-ao-sienge",
     "nome": "Enviar documentos do cliente e da unidade ao Sienge",
     "objetivo": "Classificar os documentos do contrato (com leitura por IA) e enviá-los aos anexos da unidade ou do cliente no Sienge, sem duplicar.",
     "gatilho": "manual",
     "onde": "Comercial > Assistente de Anexos",
     "quem": "Quem tem a permissão do Assistente de Anexos (sub_com_geral_assistente_anexos_acessar)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe o empreendimento (centro de custo) e a unidade no mapa de lotes, ou busca o cliente por CPF/CNPJ, nome, telefone ou e-mail."
      },
      {
       "tipo": "integracao",
       "texto": "O Integra busca no Sienge o contrato ativo da unidade, as pessoas do contrato e os anexos que já existem."
      },
      {
       "tipo": "operador",
       "texto": "Arrasta os arquivos (PDF ou imagem) e informa a data do documento."
      },
      {
       "tipo": "integracao",
       "texto": "A 1ª página de cada arquivo é lida pelo Claude, que sugere a TAG, os titulares do documento e a data.",
       "detalhe": "Só aceita uma TAG da lista de TAGs ativas; na dúvida deixa vazio."
      },
      {
       "tipo": "decisao",
       "texto": "A TAG automática está correta?",
       "sim": "O operador confirma a TAG.",
       "nao": "O operador troca ou inclui a TAG certa (ou pede uma TAG nova)."
      },
      {
       "tipo": "sistema",
       "texto": "Confere duplicidades, termos de cessão e TCD repetidos antes de liberar o botão Enviar."
      },
      {
       "tipo": "sistema",
       "texto": "Confere se o documento já foi enviado antes: pelo envio anterior da mesma TAG no contrato e pelos anexos que ainda estão no Sienge, comparando o arquivo, a leitura do texto e a assinatura.",
       "detalhe": "Arquivo igual ou mesmo texto conta como o mesmo documento; a versão assinada de um documento sem assinatura é só informada. Só lê o Sienge."
      },
      {
       "tipo": "decisao",
       "texto": "Quem envia é do TIME ou SUPERVISOR RELACIONAMENTO?",
       "sim": "Só alerta: identifiquei um documento enviado antes; confira se o anterior foi excluído no Sienge para não ficar duplicado (o Enviar pede a confirmação).",
       "nao": "O mesmo documento que ainda está no Sienge bloqueia o envio; o resto vira o mesmo alerta."
      },
      {
       "tipo": "decisao",
       "texto": "A TAG repetida para o mesmo cliente é de comprovante de endereço/residência?",
       "sim": "Libera o envio: o novo comprovante entra como atualização de endereço (o anterior continua no Sienge).",
       "nao": "Bloqueia: a mesma TAG não pode repetir para a mesma pessoa ou unidade."
      },
      {
       "tipo": "operador",
       "texto": "Confirma o envio; o destino (Unidade ou Cliente) segue a TAG de cada arquivo."
      },
      {
       "tipo": "integracao",
       "texto": "Cada arquivo sobe para o Storage e o servidor leva ao Sienge, nos anexos da unidade ou do cliente."
      },
      {
       "tipo": "fim",
       "texto": "Arquivos ficam nos anexos do Sienge e o envio por contrato e TAG fica marcado no mapa de lotes."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Documentos do cliente (PDF/imagem) enviados como anexos no Sienge"
     ],
     "integracoes": [
      "Sienge",
      "Claude",
      "Supabase"
     ],
     "travas": [
      "Documento enviado antes (23/12/2026): reconhecido pelo arquivo, pelo texto e pela assinatura, não só pela TAG; relacionamento é só alertado para conferir a exclusão do anterior no Sienge. Unidade sem anexos no Sienge envia normalmente.",
      "Não envia sem confirmar as TAGs sugeridas automaticamente",
      "Bloqueia envio de arquivo duplicado ou cessão/TCD repetidos (exceto comprovante de endereço/residência, que pode repetir por atualização de endereço)",
      "Só lotes com contrato ativo são clicáveis no mapa"
     ],
     "origem": [
      "js/cobranca/anexos.js: AnexosApp.runOcrOnFileObj, checkCanSend, confirmarEnvio, iniciarUploadSequencial, anexosEnviarPeloStorage",
      "api/_lib/anexos-classificar.js: handler"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.tags-tipos-documento",
       "tipo": "depende",
       "texto": "Só aceita TAGs ativas e o pedido de TAG nova é aprovado em Tags de anexos."
      }
     ]
    },
    {
     "id": "comercial.configurar-condicoes-de-pagamento",
     "nome": "Configurar condições de pagamento",
     "objetivo": "Marcar, para cada tipo de condição de pagamento do Sienge, se gera boleto, se é parcela da Webro ou se é repasse ao advogado.",
     "gatilho": "manual",
     "onde": "Comercial > Condições de Pagamento",
     "quem": "Quem tem a permissão de Condições de Pagamento (sub_com_geral_condicoes_pagamento_acessar)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Abre a tela de Condições de Pagamento."
      },
      {
       "tipo": "integracao",
       "texto": "O Integra lista todos os tipos de condição de pagamento cadastrados no Sienge."
      },
      {
       "tipo": "sistema",
       "texto": "Carrega as marcações já gravadas no banco e junta com as deste navegador."
      },
      {
       "tipo": "operador",
       "texto": "Liga o interruptor da condição: gera boleto, parcela Webro ou repasse advogado."
      },
      {
       "tipo": "sistema",
       "texto": "Garante no máximo um interruptor ligado por condição e grava no banco automaticamente."
      },
      {
       "tipo": "fim",
       "texto": "As marcações passam a valer para boletos, cobrança e repasses que consultam a condição."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "No máximo um interruptor ligado por condição"
     ],
     "origem": [
      "js/nucleo/condicoes-pagamento.js: CondicoesPagamentoApp.fetchAllTypes, setFlag, persistFlags"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.recebimentos-webro",
       "tipo": "dispara",
       "texto": "A marcação parcela Webro define quais parcelas entram no cruzamento dos recebimentos Webro."
      },
      {
       "para": "financeiro-cobranca.clientes-zero-pago",
       "tipo": "dispara",
       "texto": "A rotina de risco de cancelamento usa a marcação parcela Webro para sinal e entrada."
      },
      {
       "para": "relacionamento.gerar-aditamento",
       "tipo": "compartilha",
       "texto": "O aditamento consulta as marcações da condição de pagamento."
      },
      {
       "para": "relacionamento.gerar-permuta-lote",
       "tipo": "compartilha",
       "texto": "A permuta consulta as marcações da condição de pagamento."
      }
     ]
    },
    {
     "id": "comercial.conferir-comissao",
     "nome": "Conferir a comissão da Moura Leite (CV × Webro)",
     "objetivo": "Saber, contrato a contrato, se a comissão da Moura Leite já foi recebida, está disponível na Webro, ainda a receber, não é devida ou tem divergência.",
     "gatilho": "manual",
     "onde": "Comercial > Controle de comissão",
     "quem": "Quem tem a permissão do Controle de comissão (sub_com_geral_controle_comissao_acessar)",
     "etapas": [
      {
       "tipo": "documento",
       "texto": "A cobrança sobe o relatório diário detalhado da Webro em Contas a receber > Recebimentos Webro.",
       "processo": "financeiro-cobranca.recebimentos-webro"
      },
      {
       "tipo": "operador",
       "texto": "O usuário abre o Controle de comissão (ou toca em Atualizar do CV)."
      },
      {
       "tipo": "integracao",
       "texto": "O servidor lê no CV as comissões da Moura Leite por contrato e cruza com as linhas Moura Leite do relatório da Webro."
      },
      {
       "tipo": "sistema",
       "texto": "Classifica cada contrato: recebida, disponível na Webro, a receber, não devida (cancelado no CV) ou divergência."
      },
      {
       "tipo": "decisao",
       "texto": "O relatório da Webro tem mais de 1 dia útil ou não existe?",
       "sim": "A tela mostra aviso para subir o relatório de hoje.",
       "nao": "Mostra os cartões e a tabela por situação."
      },
      {
       "tipo": "operador",
       "texto": "Filtra por empreendimento, busca cliente ou contrato e confere as linhas da Webro sem contrato no CV."
      },
      {
       "tipo": "documento",
       "texto": "Exporta para Excel a lista da situação escolhida."
      },
      {
       "tipo": "fim",
       "texto": "Conferência só de leitura; o resultado fica na tela e no Excel exportado."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Relatório detalhado da Webro (recebido)",
      "Excel Comissões-<situação>-<data>.xlsx"
     ],
     "integracoes": [
      "CV CRM",
      "Webro",
      "Supabase"
     ],
     "travas": [
      "Valor da Webro casa com a comissão do CV com tolerância de R$ 0,05",
      "Leitura parcial do CV é avisada e pede nova atualização"
     ],
     "origem": [
      "js/comercial/controle-comissao.js: ControleComissaoApp.carregarSituacao, render, exportarSit",
      "lib/comissao-webro-core.js",
      "api/_lib/controle-comissao.js: handler (visao=situacao)"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.recebimentos-webro",
       "tipo": "depende",
       "texto": "Precisa do relatório diário da Webro que a cobrança sobe em Recebimentos Webro."
      }
     ]
    },
    {
     "id": "comercial.fechar-posicao-de-estoque",
     "nome": "Fechar a posição de estoque do dia",
     "objetivo": "Manter a posição de cada lote (situação comercial e financeira: disponível, vendido, quitado, em dia, em atraso) conferida com o Sienge.",
     "gatilho": "rotina",
     "onde": "Comercial > Posição de estoque (botão Forçar o que falta)",
     "quem": "Rotina do servidor; usuário com sub_com_geral_estoque_acessar consulta e pode forçar",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "Às 07:30 a rotina começa o batimento do estoque; antes das 7h ele não começa (só com Forçar)."
      },
      {
       "tipo": "integracao",
       "texto": "Relê no Sienge, por empreendimento, a situação comercial das unidades e troca só a situação das que já estão no banco."
      },
      {
       "tipo": "integracao",
       "texto": "Confere o financeiro: clientes com pagamento recente, títulos, extratos e o relatório de Contas a Receber por obra."
      },
      {
       "tipo": "sistema",
       "texto": "Classifica cada lote (quitado, em dia, inadimplente) com base na fila de cobrança do dia e grava no banco por empreendimento."
      },
      {
       "tipo": "envio",
       "texto": "Compara com a foto de antes e gera eventos para o SDR (quitação, nova compra, entrou/saiu de atraso, lote voltou a ficar disponível)."
      },
      {
       "tipo": "decisao",
       "texto": "Ficou alguma pendência ou obra com falha na conferência?",
       "sim": "A pendência é tentada de novo pela retomada a cada 30 min; o dia não fecha.",
       "nao": "Grava o dia como concluído."
      },
      {
       "tipo": "operador",
       "texto": "Na tela, o usuário vê a posição gravada, filtra por empreendimento e situação e abre o extrato do cliente."
      },
      {
       "tipo": "decisao",
       "texto": "A posição do dia ainda não fechou?",
       "sim": "O usuário toca em Forçar o que falta e o servidor continua de onde parou.",
       "nao": "A tela mostra a posição do dia completa."
      },
      {
       "tipo": "fim",
       "texto": "Posição gravada no banco do Integra (estoque_comercial), usada por SDR, Black list, Central de e-mail e dashboards."
      }
     ],
     "automacoes": [
      "Batimento do estoque às 07:30",
      "Retomada do batimento a cada 30 min das 07:15 às 20:45"
     ],
     "documentos": [
      "Extrato do cliente (PDF) aberto pela tela"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Batimento automático só começa às 7h (Brasília)",
      "Não cria nem apaga unidade ao reler a situação comercial",
      "O dia só fecha sem pendências; cliente que falha 3 vezes fica nas pendências"
     ],
     "origem": [
      "api/_lib/estoque-batimento.js: handler, gravarEventosSdr",
      "lib/estoque-batimento-core.js",
      "js/comercial/estoque-comercial.js: EstoqueComercialApp.init, pedirBatimentoDiario, forcarOQueFalta, abrirExtrato",
      "js/nucleo/app.js: switchTab (permissão sub_com_geral_estoque_acessar)"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.montar-fila-do-dia",
       "tipo": "depende",
       "texto": "Classifica cada lote em dia ou inadimplente com base na fila de cobrança do dia."
      },
      {
       "para": "sdr.trabalhar-oportunidades-de-revenda",
       "tipo": "dispara",
       "texto": "Quitação de lote gera oportunidade de revenda para o SDR."
      },
      {
       "para": "sdr.avisar-fila-de-espera",
       "tipo": "dispara",
       "texto": "Lote que volta a ficar Disponível dispara o aviso à fila de espera."
      },
      {
       "para": "seguranca.saude-rotinas",
       "tipo": "compartilha",
       "texto": "A rotina do batimento do estoque é monitorada na saúde das rotinas."
      },
      {
       "para": "central-de-comunicados.disparar-agora",
       "tipo": "compartilha",
       "texto": "O envio de comunicados lê a posição de estoque para montar o público (adimplentes, quitados)."
      },
      {
       "para": "financiamento.analisar-potencial",
       "tipo": "compartilha",
       "texto": "A análise de financiamento em potencial lê os lotes da posição de estoque."
      },
      {
       "para": "gerencial.calcular-carteira-recebiveis",
       "tipo": "compartilha",
       "texto": "A rotina da carteira de recebíveis lê os empreendimentos da posição de estoque."
      }
     ]
    },
    {
     "id": "comercial.conferir-sienge-x-cv",
     "nome": "Conferir o estoque do Sienge com o CV e ler as reservas",
     "objetivo": "Achar lotes vendidos num sistema e disponíveis no outro, guardar as unidades à venda no CV e as reservas em andamento.",
     "gatilho": "rotina",
     "onde": "Comercial > Dashboard Comercial > abas Estoque e Reservas (resultado); rotina do servidor",
     "quem": "Rotina do servidor; ADMINISTRADOR PRINCIPAL recebe o aviso",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "A rotina roda a cada 30 min e lê o CV em partes de até 45 s, continuando na execução seguinte."
      },
      {
       "tipo": "integracao",
       "texto": "Uma vez por dia lê todas as unidades do CV."
      },
      {
       "tipo": "sistema",
       "texto": "Compara com a posição de estoque do Integra e grava as divergências e as unidades à venda no CV."
      },
      {
       "tipo": "decisao",
       "texto": "Apareceu divergência nova de venda (vendida só no CV ou só no Sienge)?",
       "sim": "Envia aviso no celular aos administradores.",
       "nao": "Só grava o resultado."
      },
      {
       "tipo": "envio",
       "texto": "Push para o ADMINISTRADOR PRINCIPAL (sem ele, todos os administradores) com as divergências novas."
      },
      {
       "tipo": "integracao",
       "texto": "A cada 2 horas lê as reservas do CV em andamento (sem dados do cliente) e as vendas do SDR."
      },
      {
       "tipo": "fim",
       "texto": "Divergências, disponíveis e reservas ficam gravadas para o Dashboard Comercial e o SDR."
      }
     ],
     "automacoes": [
      "Leitura do CV a cada 30 min, das 07:12 às 20:42 (dias úteis e sábado, segundo o código)"
     ],
     "documentos": [],
     "integracoes": [
      "CV CRM",
      "Supabase",
      "Push do app"
     ],
     "travas": [
      "O CV limita consultas por minuto: leitura em partes",
      "Atualizar reservas pela tela tem freio de 5 min e trava contra leitura dupla"
     ],
     "origem": [
      "api/_lib/cv-estoque.js: rodar, admins",
      "lib/cv-sienge-core.js: comparar",
      "js/comercial/comercial-abas.js (divergências)"
     ],
     "ligacoes": [
      {
       "para": "comercial.fechar-posicao-de-estoque",
       "tipo": "depende",
       "texto": "Compara o CV com a posição de estoque gravada pelo batimento."
      }
     ]
    },
    {
     "id": "comercial.vistoriar-lotes-do-estoque",
     "nome": "Agendar vistorias de rotina dos lotes do estoque",
     "objetivo": "Fazer os lotes disponíveis e de reserva técnica receberem vistoria periódica (mato, lixo, marcos, erosão, invasão).",
     "gatilho": "rotina",
     "onde": "Rotina do servidor (configuração pelo administrador no check list de estoque)",
     "quem": "Rotina do servidor; responsável da vistoria (padrão ADM) envia as fotos",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "Nos dias úteis às 08:25 a rotina roda, só se o check list estiver ligado."
      },
      {
       "tipo": "sistema",
       "texto": "Fecha a vistoria aberta de lote que saiu do estoque (vendido)."
      },
      {
       "tipo": "integracao",
       "texto": "Tenta de novo enviar ao Sienge as vistorias concluídas que ficaram pendentes."
      },
      {
       "tipo": "sistema",
       "texto": "Cria as vistorias dos lotes devidos (padrão a cada 90 dias), até o máximo por dia."
      },
      {
       "tipo": "envio",
       "texto": "Avisa o responsável no celular sobre os lotes novos para vistoriar."
      },
      {
       "tipo": "operador",
       "texto": "O responsável responde as perguntas e envia as fotos pela página de vistoria."
      },
      {
       "tipo": "decisao",
       "texto": "Alguma resposta indica problema no lote?",
       "sim": "Envia push de problema no lote.",
       "nao": "Segue para concluir."
      },
      {
       "tipo": "fim",
       "texto": "As fotos vão aos anexos da unidade no Sienge como VISTORIA DE ROTINA ESTOQUE."
      }
     ],
     "automacoes": [
      "Check list de estoque: seg a sex às 08:25"
     ],
     "documentos": [
      "Fotos da vistoria enviadas aos anexos da unidade no Sienge"
     ],
     "integracoes": [
      "Sienge",
      "Supabase",
      "Push do app"
     ],
     "travas": [
      "Só roda com o check list ligado",
      "Entram lotes D e R de empreendimentos sem obra em andamento; obra entregue só após N dias",
      "Recorrência entre 15 e 365 dias; máximo por dia configurável"
     ],
     "origem": [
      "api/_lib/checklist-estoque.js",
      "lib/checklist-estoque-core.js: lerConfig, PERGUNTAS"
     ],
     "ligacoes": [
      {
       "para": "comercial.fechar-posicao-de-estoque",
       "tipo": "depende",
       "texto": "Escolhe os lotes disponíveis e fecha a vistoria de lote vendido a partir da posição de estoque."
      },
      {
       "para": "vistoria.fazer-vistoria",
       "tipo": "compartilha",
       "texto": "Usa a mesma tabela de vistorias e a mesma página de fotos da Vistoria."
      },
      {
       "para": "vistoria.validar-vistoria",
       "tipo": "compartilha",
       "texto": "Vistorias aguardando validação e envio ao Sienge são retomadas pela rotina; mesma fila da validação."
      },
      {
       "para": "engenharia.analisar-custo-da-obra",
       "tipo": "depende",
       "texto": "Usa o físico real do último RAO para decidir os lotes devidos."
      },
      {
       "para": "engenharia.atualizar-previsoes-de-obra",
       "tipo": "depende",
       "texto": "Usa a data de entrega ao cliente das previsões de obra."
      }
     ]
    },
    {
     "id": "comercial.cadastrar-tabela-vigente",
     "nome": "Cadastrar a tabela vigente e o valor padrão do m²",
     "objetivo": "Registrar, por competência, cidade e empreendimento, os planos de pagamento (entrada, juros, reajuste, desconto) e manter o valor padrão do m².",
     "gatilho": "manual",
     "onde": "Comercial > Tabelas vigentes > abas Tabelas vigentes e Valor padrão m²",
     "quem": "Quem tem a permissão de Tabelas vigentes (sub_com_geral_tabelas_vigentes_acessar)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe competência, cidades e empreendimentos e consulta as tabelas cadastradas."
      },
      {
       "tipo": "operador",
       "texto": "Cria uma tabela nova ou copia uma existente para outro mês."
      },
      {
       "tipo": "operador",
       "texto": "Preenche a grade de planos (boleto único, 12 a 180x) como planilha, com colar, desfazer e refazer."
      },
      {
       "tipo": "decisao",
       "texto": "Já existe tabela para a mesma competência, cidade e empreendimento?",
       "sim": "Bloqueia e pede para trocar a chave.",
       "nao": "Permite salvar."
      },
      {
       "tipo": "sistema",
       "texto": "Valida competência, cidade, empreendimento e parcelas, formata os percentuais e grava no banco com o autor."
      },
      {
       "tipo": "operador",
       "texto": "Na aba Valor padrão m², a partir de 2027 aplica o percentual de correção anual sobre o ano anterior."
      },
      {
       "tipo": "fim",
       "texto": "Tabela gravada no banco (usada também pelo Painel do SDR); o m² fica salvo neste navegador."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Uma tabela por competência + cidade + empreendimento",
      "Cópia exige outra competência",
      "Correção do m² só a partir de 2027"
     ],
     "origem": [
      "js/comercial/tabelas-vigentes.js: TabelasVigentesApp.consultar, saveEditor, isDuplicate, editorKeyError, aplicarCorrecaoM2, saveM2"
     ],
     "ligacoes": [
      {
       "para": "orcamento-e-orion.novo-orcamento-empreendimento",
       "tipo": "dispara",
       "texto": "O orçamento de receitas projeta vendas a partir das tabelas vigentes."
      }
     ],
     "pendencia": "O valor padrão do m² fica salvo só no navegador de quem editou; não vai para o banco nem é compartilhado."
    },
    {
     "id": "comercial.acompanhar-budget-comercial",
     "nome": "Acompanhar o budget comercial",
     "objetivo": "Comparar a verba comercial (VGV da obra × % comercial do centro de custo) com o gasto realizado, comprometido e previsto.",
     "gatilho": "manual",
     "onde": "Comercial > Budget comercial > abas Budget, Contratos e Perfil da venda",
     "quem": "Quem tem a permissão do Budget comercial (sub_com_geral_budget_acessar)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe o empreendimento e o período e toca em Consultar."
      },
      {
       "tipo": "sistema",
       "texto": "Lê o VGV da obra, o % comercial do centro de custo e os centros que compõem o empreendimento."
      },
      {
       "tipo": "integracao",
       "texto": "Busca no Sienge os títulos e baixas dos centros nas contas de despesas comerciais e pessoal."
      },
      {
       "tipo": "sistema",
       "texto": "Separa realizado (baixas de pagamento e adiantamento), comprometido (em aberto) e previsão; tira pedido que já virou nota."
      },
      {
       "tipo": "integracao",
       "texto": "Busca as vendas do empreendimento e a adimplência dos contratos."
      },
      {
       "tipo": "operador",
       "texto": "Confere gastos, contratos em risco (nada pago, entrada em aberto) e perfil dos clientes."
      },
      {
       "tipo": "documento",
       "texto": "Pode exportar os gastos em Excel, a apresentação em PPT e baixar os anexos das despesas em ZIP."
      },
      {
       "tipo": "fim",
       "texto": "Consulta de leitura; os números do celular vêm da rotina diária do budget."
      }
     ],
     "automacoes": [
      "Budget comercial do celular recalculado de hora em hora (08:25 às 20:25), logo após o de marketing"
     ],
     "documentos": [
      "Excel de gastos",
      "Apresentação PPT",
      "ZIP com anexos das despesas"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Exige empreendimento e período válidos",
      "Consulta igual feita há menos de 5 min é reaproveitada"
     ],
     "origem": [
      "js/marketing/marketing-budget.js: ComercialBudgetApp (MarketingBudgetApp.consultar, exportarGastos, exportarPpt, baixarAnexosZip)",
      "api/_lib/morning-warmup.js: runMarketingBudget (tipo comercial)"
     ],
     "ligacoes": [
      {
       "para": "comercial.configurar-budget-comercial",
       "tipo": "depende",
       "texto": "Os centros de custo que compõem os gastos vêm da configuração do budget comercial."
      },
      {
       "para": "marketing.acompanhar-budget",
       "tipo": "compartilha",
       "texto": "Mesma tela e mesmo cálculo do budget de marketing, só muda o tipo comercial."
      },
      {
       "para": "marketing.calcular-budget-do-celular",
       "tipo": "depende",
       "texto": "Os números do celular vêm da rotina diária do budget (tipo comercial)."
      },
      {
       "para": "configuracoes-gerais.configurar-centros-custo",
       "tipo": "depende",
       "texto": "A verba usa o VGV e o % comercial cadastrados no centro de custo."
      }
     ]
    },
    {
     "id": "comercial.configurar-budget-comercial",
     "nome": "Configurar o budget comercial",
     "objetivo": "Definir quais centros de custo compõem os gastos comerciais de cada empreendimento.",
     "gatilho": "manual",
     "onde": "Comercial > Configurações do budget",
     "quem": "Quem tem a permissão de Configurações do budget (sub_com_geral_budget_config_acessar)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe o empreendimento (obra com unidades)."
      },
      {
       "tipo": "sistema",
       "texto": "Mostra a verba (VGV × % comercial do centro de custo) e os centros já configurados."
      },
      {
       "tipo": "decisao",
       "texto": "O empreendimento tem composição própria no comercial?",
       "sim": "Mostra os centros próprios.",
       "nao": "Usa os centros do budget de marketing."
      },
      {
       "tipo": "operador",
       "texto": "Marca os centros de custo que entram nos gastos e salva."
      },
      {
       "tipo": "sistema",
       "texto": "Grava a composição no banco; se falhar, guarda só neste computador e avisa."
      },
      {
       "tipo": "fim",
       "texto": "A próxima consulta do Budget comercial e a rotina do celular usam os centros novos."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Exige ao menos um centro de custo marcado",
      "O % comercial é editado em Financeiro > Centros de custo, não aqui"
     ],
     "origem": [
      "js/marketing/marketing-budget.js: ComercialConfigApp (MarketingConfigApp.salvar), tabelaComercial"
     ],
     "ligacoes": [
      {
       "para": "marketing.configurar-budget",
       "tipo": "compartilha",
       "texto": "Sem composição própria, usa os centros do budget de marketing; mesma rotina de gravação."
      },
      {
       "para": "marketing.calcular-budget-do-celular",
       "tipo": "dispara",
       "texto": "A rotina do celular passa a usar os centros novos."
      }
     ]
    }
   ]
  },
  {
   "id": "sdr",
   "nome": "SDR",
   "icone": "🎯",
   "resumo": "Gera e acompanha oportunidades de venda: lotes disponíveis, reativação de clientes, revenda, fila de espera e veredito de risco do cliente.",
   "processos": [
    {
     "id": "sdr.consultar-painel",
     "nome": "Consultar lotes disponíveis e o cliente no Painel do SDR",
     "objetivo": "Ver os empreendimentos com lote disponível hoje, o preço de tabela e se o produto faz sentido para o cliente.",
     "gatilho": "manual",
     "onde": "SDR > Painel do SDR",
     "quem": "Quem tem sub_sdr_geral_painel_acessar",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Lista os empreendimentos com lote disponível (situação D, sem contrato, fora das áreas brutas) da posição de estoque."
      },
      {
       "tipo": "integracao",
       "texto": "Busca as unidades à venda e as reservas do CV gravadas pela rotina."
      },
      {
       "tipo": "operador",
       "texto": "Toca no empreendimento para ver os lotes disponíveis com o preço de tabela do CV."
      },
      {
       "tipo": "decisao",
       "texto": "O CV respondeu a tabela de preço do lote?",
       "sim": "Mostra a tabela e os planos do CV.",
       "nao": "Mostra as séries do CV e a tabela vigente cadastrada no Integra para a competência."
      },
      {
       "tipo": "operador",
       "texto": "Busca o cliente por CPF/CNPJ ou nome."
      },
      {
       "tipo": "sistema",
       "texto": "Calcula score, veredito e histórico (mesma conta da Black list) e indica se o produto faz sentido para ele."
      },
      {
       "tipo": "fim",
       "texto": "Consulta de apoio à venda; nada é gravado."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "CV CRM",
      "Supabase"
     ],
     "travas": [
      "Estoque do CV lido ao vivo (cadastros/empreendimentos, 60 s de cache, relê a cada 2 min com a tela aberta); enquanto lê, mostra a última foto; empreendimento que o CV não respondeu fica com o Sienge",
      "Estoque do CV: a situação da unidade vem como código (1 disponível, 3 vendida, 4 bloqueada, 5 reservada); leitura do CV sem nenhum lote à venda é ignorada e fica o Sienge",
      "Lote com 20.000 m² ou mais (área bruta) não entra como disponível"
     ],
     "origem": [
      "js/sdr/painel-sdr.js",
      "api/_lib/cv-estoque.js: acao disponiveis/reservas"
     ],
     "ligacoes": [
      {
       "para": "comercial.fechar-posicao-de-estoque",
       "tipo": "depende",
       "texto": "Lista os lotes disponíveis da posição de estoque."
      },
      {
       "para": "comercial.conferir-sienge-x-cv",
       "tipo": "depende",
       "texto": "Usa as unidades à venda e as reservas do CV gravadas pela rotina."
      },
      {
       "para": "comercial.cadastrar-tabela-vigente",
       "tipo": "depende",
       "texto": "Sem resposta do CV, mostra a tabela vigente cadastrada no Integra."
      },
      {
       "para": "sdr.diagnosticar-cliente-black-list",
       "tipo": "compartilha",
       "texto": "Score e veredito do cliente usam a mesma conta da Black list."
      }
     ]
    },
    {
     "id": "sdr.reativar-carteira",
     "nome": "Buscar clientes para reativação de carteira",
     "objetivo": "Listar clientes que já compraram e moram perto de um empreendimento com lotes disponíveis, filtrando os que não devem receber oferta.",
     "gatilho": "manual",
     "onde": "SDR > Reativação de carteira",
     "quem": "Quem tem sub_sdr_geral_reativacao_acessar",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe um empreendimento com lotes disponíveis, o raio em km e a faixa de score."
      },
      {
       "tipo": "sistema",
       "texto": "Acha as cidades dentro do raio pela distância em linha reta entre os centros das cidades."
      },
      {
       "tipo": "sistema",
       "texto": "Traz os clientes do Sienge (base do Integra) que moram nessas cidades."
      },
      {
       "tipo": "integracao",
       "texto": "Calcula score e veredito de cada um; quem já foi consultado vem do cache de 7 dias, o resto é consultado no Sienge."
      },
      {
       "tipo": "decisao",
       "texto": "Cliente está na black list, sub judice, em atraso hoje ou com score abaixo de 450?",
       "sim": "Fica fora da lista.",
       "nao": "Entra como cliente em potencial.",
       "id": "e5",
       "simPara": "e6"
      },
      {
       "tipo": "fim",
       "texto": "Lista de potenciais compradores na tela; a última busca fica guardada no navegador."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Nunca entra cliente com veredito Não vender"
     ],
     "origem": [
      "js/sdr/reativacao-carteira.js",
      "js/comercial/black-list.js: diagnosticoRapido"
     ],
     "ligacoes": [
      {
       "para": "sdr.diagnosticar-cliente-black-list",
       "tipo": "depende",
       "texto": "Tira da lista quem está na black list e usa o mesmo diagnóstico de score."
      },
      {
       "para": "comercial.fechar-posicao-de-estoque",
       "tipo": "depende",
       "texto": "Parte dos empreendimentos com lotes disponíveis na posição de estoque."
      },
      {
       "para": "juridico.carteira-sub-judice",
       "tipo": "depende",
       "texto": "Cliente sub judice fica fora da lista de oferta."
      }
     ]
    },
    {
     "id": "sdr.trabalhar-oportunidades-de-revenda",
     "nome": "Trabalhar as oportunidades de revenda",
     "objetivo": "Contatar clientes que quitaram o lote para oferecer nova compra, com cadência de follow-up.",
     "gatilho": "evento",
     "onde": "SDR > Oportunidades de revenda",
     "quem": "Quem tem sub_sdr_geral_revenda_acessar",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "O batimento do estoque grava uma oportunidade quando um cliente quita o lote."
      },
      {
       "tipo": "sistema",
       "texto": "A tela mostra um cliente por linha, com todos os lotes quitados, passando pela regra da Black list."
      },
      {
       "tipo": "operador",
       "texto": "Registra o contato: houve contato, canal, situação, o que foi falado e a data do próximo contato."
      },
      {
       "tipo": "sistema",
       "texto": "Grava a nota e atualiza a situação e o próximo contato da oportunidade."
      },
      {
       "tipo": "decisao",
       "texto": "A oportunidade não serve?",
       "sim": "O operador descarta e ela sai da lista.",
       "nao": "Segue na cadência pelo próximo contato."
      },
      {
       "tipo": "fim",
       "texto": "Histórico de contatos fica registrado; vencidos entram no e-mail diário de follow-up."
      }
     ],
     "automacoes": [
      "Eventos gerados pelo batimento do estoque (07:30 e retomadas)"
     ],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Mesma regra da Black list (score, sub judice, atraso, black list)"
     ],
     "origem": [
      "js/sdr/oportunidades-revenda.js",
      "lib/sdr-eventos.js: eventosSdr",
      "api/_lib/estoque-batimento.js: gravarEventosSdr"
     ],
     "ligacoes": [
      {
       "para": "sdr.diagnosticar-cliente-black-list",
       "tipo": "depende",
       "texto": "Cada cliente passa pela regra da Black list antes da oferta."
      }
     ]
    },
    {
     "id": "sdr.enviar-follow-up-vencido",
     "nome": "Enviar o e-mail diário de follow-ups vencidos",
     "objetivo": "Lembrar a equipe dos clientes de revenda com próximo contato vencido.",
     "gatilho": "rotina",
     "onde": "Rotina do servidor (configuração em SDR > Oportunidades de revenda)",
     "quem": "Rotina do servidor; destinatários definidos na configuração",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "Roda junto com a rotina diária da agenda do cliente, às 07:12."
      },
      {
       "tipo": "decisao",
       "texto": "O envio está ligado e ainda não saiu hoje?",
       "sim": "Segue para montar o e-mail.",
       "nao": "Não envia.",
       "id": "e2",
       "naoPara": "__fim"
      },
      {
       "tipo": "sistema",
       "texto": "Junta os clientes com oportunidade em aberto e próximo contato até hoje, com o último contato registrado."
      },
      {
       "tipo": "envio",
       "texto": "Envia um e-mail aos endereços configurados, sem CPF."
      },
      {
       "tipo": "fim",
       "texto": "Marca o envio do dia para não repetir."
      }
     ],
     "automacoes": [
      "Agenda do cliente às 07:12 (inclui o follow-up do SDR)"
     ],
     "documentos": [
      "E-mail de follow-ups vencidos"
     ],
     "integracoes": [
      "Microsoft/Outlook",
      "Supabase"
     ],
     "travas": [
      "Um e-mail por dia",
      "Fica de fora situação sem interesse ou vendido"
     ],
     "origem": [
      "api/_lib/sdr-followup.js: rodar, montar",
      "api/_lib/cliente-agenda.js"
     ],
     "ligacoes": [
      {
       "para": "sdr.trabalhar-oportunidades-de-revenda",
       "tipo": "depende",
       "texto": "Lê as oportunidades em aberto e o próximo contato registrados na revenda."
      }
     ]
    },
    {
     "id": "sdr.acompanhar-vendas-sdr",
     "nome": "Acompanhar as vendas do SDR",
     "objetivo": "Ver as vendas e reservas de origem SDR no CV, por corretor e empreendimento.",
     "gatilho": "manual",
     "onde": "SDR > Vendas SDR",
     "quem": "ADMINISTRADOR ou quem tem sub_sdr_geral_vendas_acessar",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Abre a tela Vendas SDR."
      },
      {
       "tipo": "integracao",
       "texto": "Lê as reservas em andamento e as vendas SDR dos últimos 24 meses gravadas pela leitura do CV."
      },
      {
       "tipo": "sistema",
       "texto": "Reconhece como SDR o tipo de venda do CV que contém SDR e monta indicadores e gráficos."
      },
      {
       "tipo": "decisao",
       "texto": "O usuário quer dados mais novos?",
       "sim": "Toca em Atualizar e o servidor lê as reservas do CV na hora.",
       "nao": "Usa a última leitura."
      },
      {
       "tipo": "fim",
       "texto": "Consulta sem dados do cliente."
      }
     ],
     "automacoes": [
      "Reservas lidas do CV a cada 2 horas pela rotina do CV"
     ],
     "documentos": [],
     "integracoes": [
      "CV CRM"
     ],
     "travas": [
      "Atualizar tem freio de 5 min",
      "Sem dados pessoais do cliente"
     ],
     "origem": [
      "js/sdr/vendas-sdr.js",
      "api/_lib/cv-estoque.js: acao reservas/atualizar"
     ],
     "ligacoes": [
      {
       "para": "comercial.conferir-sienge-x-cv",
       "tipo": "depende",
       "texto": "Usa as reservas e vendas SDR gravadas pela leitura do CV."
      }
     ]
    },
    {
     "id": "sdr.ver-lotes-que-podem-cair",
     "nome": "Ver lotes que podem cair nos próximos 30 dias",
     "objetivo": "Mostrar à SDR, por empreendimento, os lotes que podem voltar ao estoque em até 30 dias, para organizar clientes e corretores interessados com antecedência.",
     "gatilho": "manual",
     "onde": "SDR > Painel do SDR",
     "quem": "Quem tem o menu SDR",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Abre o Painel do SDR."
      },
      {
       "tipo": "sistema",
       "texto": "Lê a fila de cobrança do dia e as NEX gravadas."
      },
      {
       "tipo": "decisao",
       "texto": "O contrato pode cair em até 30 dias?",
       "sim": "Entra na lista: cláusula suspensiva (0% pago, atraso chegando ao limite da cláusula) ou início de contrato (até 10% pago) com NEX entregue e válida cujo prazo de 30 dias termina na janela.",
       "nao": "Fica de fora (também sub judice, acordo, pago na Webro e suspensão prorrogada)."
      },
      {
       "tipo": "fim",
       "texto": "Cartões por empreendimento com a unidade, o motivo, a data em que pode cair e quantos estão na fila de espera."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Reserva de lote (22/12/2026, só no Integra, nada vai para o CV): clicar no lote coloca um interessado (cliente do Sienge ou lead do CV) na fila de espera daquele lote; no lote disponível, Separar para um interessado guarda o lote por 3 dias (um só por lote, conferido no CV ao vivo). Quando o lote da fila volta ao estoque (rotina do CV a cada 30 min e batimento do Sienge), quem reservou recebe pop-up e e-mail; sem decisão em 2 dias, o pop-up vai para todo o SDR. Prazos vencidos encerram sozinhos.",
      "Cada cartão leva o nome do empreendimento (centro de custo) da base de estoque",
      "Mostra só a unidade, sem nome nem CPF do comprador"
     ],
     "origem": [
      "js/sdr/lotes-cair.js",
      "js/sdr/painel-sdr.js"
     ],
     "ligacoes": [
      {
       "para": "sdr.cadastrar-fila-de-espera",
       "tipo": "compartilha",
       "texto": "A SDR prepara a fila de espera dos empreendimentos com lotes para cair."
      }
     ]
    },
    {
     "id": "sdr.cadastrar-fila-de-espera",
     "nome": "Cadastrar cliente na fila de espera",
     "objetivo": "Registrar o interesse do cliente por empreendimentos ou por um raio a partir da cidade dele, para ser avisado quando surgir lote.",
     "gatilho": "manual",
     "onde": "SDR > Fila de espera",
     "quem": "ADMINISTRADOR ou quem tem sub_sdr_geral_fila_acessar",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Busca a pessoa pelo nome, CPF/CNPJ, código do Sienge ou número do lead do CV (#24837)."
      },
      {
       "tipo": "integracao",
       "texto": "O Integra procura ao mesmo tempo na base do Sienge e nos leads do CV (quem ainda não é cliente só está no CV). No CV a busca é pelo número do lead, e-mail ou telefone: o CV não busca por nome."
      },
      {
       "tipo": "decisao",
       "texto": "A pessoa é cliente do Sienge?",
       "sim": "Traz a cidade e o estado do endereço do cliente no Sienge.",
       "nao": "Entra como lead do CV (código CV-<número do lead>), com cidade/UF e contato do CV na observação."
      },
      {
       "tipo": "operador",
       "texto": "Informa a data do pedido, até quando quer ficar na fila (opcional), os empreendimentos e/ou o raio em km."
      },
      {
       "tipo": "sistema",
       "texto": "Grava o cliente como ativo na fila, com quem cadastrou."
      },
      {
       "tipo": "fim",
       "texto": "Cliente ativo na fila de espera até a data limite."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase",
      "CV CRM"
     ],
     "travas": [
      "Todo cliente aparece com o código e o sistema de origem: ID Sienge ou ID CV (lead); lead do CV se busca pelo número, e-mail ou telefone (o CV não busca por nome)",
      "Acesso controlado também no banco (RLS)",
      "Busca de lead no CV só para quem tem o menu SDR"
     ],
     "origem": [
      "js/sdr/fila-espera.js",
      "api/_lib/sdr-cliente.js"
     ],
     "ligacoes": [
      {
       "para": "sdr.avisar-fila-de-espera",
       "tipo": "dispara",
       "texto": "Cliente ativo na fila é avisado quando um lote volta a ficar disponível."
      }
     ]
    },
    {
     "id": "sdr.avisar-fila-de-espera",
     "nome": "Avisar a fila de espera quando um lote volta a ficar disponível",
     "objetivo": "Fazer o SDR ligar para quem esperava quando um lote volta para Disponível.",
     "gatilho": "evento",
     "onde": "Pop-up no Integra (origem: batimento do estoque)",
     "quem": "Quem cadastrou o cliente; depois de 7 dias, todos do SDR",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "O batimento do estoque detecta lotes que voltaram a ficar Disponíveis (reserva técnica não conta)."
      },
      {
       "tipo": "sistema",
       "texto": "Tira da fila quem passou da data limite."
      },
      {
       "tipo": "decisao",
       "texto": "O lote é de empreendimento da lista do cliente ou fica dentro do raio pedido?",
       "sim": "Grava um aviso por cliente e unidade.",
       "nao": "Nada acontece.",
       "id": "e3",
       "naoPara": "__fim"
      },
      {
       "tipo": "envio",
       "texto": "O pop-up abre para quem cadastrou; se não viu em 7 dias, aparece para todos do SDR."
      },
      {
       "tipo": "operador",
       "texto": "Decide: Contatado, Não serve ou Decidir depois."
      },
      {
       "tipo": "fim",
       "texto": "Decisão registrada com quem decidiu e quando."
      }
     ],
     "automacoes": [
      "Batimento do estoque (07:30 e retomadas a cada 30 min)"
     ],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Um aviso por cliente e unidade",
      "Decidir depois fecha só até a próxima entrada"
     ],
     "origem": [
      "api/_lib/sdr-fila.js: casar, cruzar",
      "lib/sdr-eventos.js: voltaramDisponivel",
      "js/sdr/fila-espera.js"
     ],
     "ligacoes": [
      {
       "para": "seguranca.alertas-automaticos",
       "tipo": "compartilha",
       "texto": "O pop-up da fila de espera está na lista de alertas automáticos e pode ser desligado lá."
      }
     ]
    },
    {
     "id": "sdr.diagnosticar-cliente-black-list",
     "nome": "Diagnosticar o cliente e manter a black list",
     "objetivo": "Responder se vale a pena vender ao cliente (score, contratos, pagamento, jurídico) e incluir ou retirar da black list.",
     "gatilho": "manual",
     "onde": "SDR > Black list > aba Cliente",
     "quem": "Quem tem sub_com_geral_black_list_acessar; incluir/retirar exige sub_com_geral_black_list_editar",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Busca o cliente pelo CPF/CNPJ ou nome."
      },
      {
       "tipo": "sistema",
       "texto": "Lê contratos da posição de estoque e dados do cliente na base do Integra."
      },
      {
       "tipo": "integracao",
       "texto": "Consulta o Sienge para pagamentos, distratos e jurídico e calcula o score de 0 a 1000."
      },
      {
       "tipo": "sistema",
       "texto": "Mostra o veredito: vender, cautela, não vender ou cliente novo."
      },
      {
       "tipo": "documento",
       "texto": "Pode baixar o extrato dos lotes do cliente num PDF."
      },
      {
       "tipo": "decisao",
       "texto": "O usuário pode editar e quer incluir na black list?",
       "sim": "Informa o motivo (mín. 5 letras) e grava.",
       "nao": "Só consulta."
      },
      {
       "tipo": "fim",
       "texto": "Black list gravada com quem e quando; cliente na lista = venda não recomendada."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Extrato do cliente em PDF"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Motivo obrigatório para incluir",
      "Retirar pede confirmação"
     ],
     "origem": [
      "js/comercial/black-list.js: buscar, diagnosticar, baixarExtratos, incluir, retirar, gravar"
     ],
     "ligacoes": [
      {
       "para": "comercial.fechar-posicao-de-estoque",
       "tipo": "depende",
       "texto": "Lê os contratos do cliente na posição de estoque."
      },
      {
       "para": "sdr.listar-venda-nao-recomendada",
       "tipo": "compartilha",
       "texto": "Os dois gravam na mesma black list; cliente na lista = venda não recomendada."
      }
     ]
    },
    {
     "id": "sdr.listar-venda-nao-recomendada",
     "nome": "Listar clientes com venda não recomendada",
     "objetivo": "Ter a lista de clientes que não devem comprar (black list, sub judice, atraso hoje, score baixo), geral ou por cidade.",
     "gatilho": "manual",
     "onde": "SDR > Black list > aba Venda não recomendada / relatório por cidade",
     "quem": "Quem tem sub_com_geral_black_list_acessar; gravar em lote exige editar",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Abre a aba Venda não recomendada ou escolhe uma cidade."
      },
      {
       "tipo": "sistema",
       "texto": "Faz um prévio pela posição de estoque: black list, sub judice ou parcela vencida hoje já dão Não vender."
      },
      {
       "tipo": "integracao",
       "texto": "Confere os demais no Sienge, cinco por vez, começando por quem tem contrato em dia."
      },
      {
       "tipo": "sistema",
       "texto": "Guarda o resultado da cidade por 7 dias, sem nome nem CPF."
      },
      {
       "tipo": "operador",
       "texto": "Marca clientes do relatório e grava todos na black list de uma vez, com motivo."
      },
      {
       "tipo": "fim",
       "texto": "Lista na tela e clientes marcados gravados na black list."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Score abaixo de 450 = Não vender",
      "Motivo obrigatório para gravar em lote"
     ],
     "origem": [
      "js/comercial/black-list.js: carregarNR, gerarCidade, gravarSelecionados, salvarCacheCidade"
     ],
     "ligacoes": [
      {
       "para": "comercial.fechar-posicao-de-estoque",
       "tipo": "depende",
       "texto": "O prévio usa black list, sub judice e parcela vencida da posição de estoque."
      }
     ]
    }
   ]
  },
  {
   "id": "marketing",
   "nome": "Marketing",
   "icone": "📢",
   "resumo": "Controla a verba de marketing por empreendimento (VGV × %) contra o gasto realizado no Sienge.",
   "processos": [
    {
     "id": "marketing.acompanhar-budget",
     "nome": "Acompanhar o budget de marketing",
     "objetivo": "Comparar a verba de marketing com o gasto realizado, comprometido e previsto, e ver contratos em risco e perfil da venda.",
     "gatilho": "manual",
     "onde": "Marketing > Budget > abas Budget, Contratos e Perfil da venda",
     "quem": "Quem tem sub_mkt_geral_budget_acessar",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe o empreendimento (centro de custo) e o período e toca em Consultar."
      },
      {
       "tipo": "sistema",
       "texto": "Lê o VGV da obra, o % de marketing, os centros configurados, as categorias e os eventos de marketing."
      },
      {
       "tipo": "integracao",
       "texto": "Busca no Sienge títulos e baixas: centro com MARKETING no nome entra 100%; os outros só nas contas 2.03.05."
      },
      {
       "tipo": "sistema",
       "texto": "Realizado = baixas de pagamento e adiantamento com retenções; tira pedido de compra que já virou nota."
      },
      {
       "tipo": "integracao",
       "texto": "Busca as vendas do empreendimento, a adimplência e o perfil (sexo, idade) dos clientes."
      },
      {
       "tipo": "operador",
       "texto": "Confere as abas: gastos por categoria, contratos (em dia, nada pago, entrada em aberto) e perfil."
      },
      {
       "tipo": "documento",
       "texto": "Exporta gastos em Excel, apresentação em PPT ou os anexos das despesas em ZIP."
      },
      {
       "tipo": "fim",
       "texto": "Consulta de leitura; a última consulta fica reaproveitável por 5 min."
      }
     ],
     "automacoes": [
      "Budget do celular recalculado de hora em hora (08:25 às 20:25)"
     ],
     "documentos": [
      "Excel de gastos",
      "Apresentação PPT",
      "ZIP com anexos"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Só baixas tipo pagamento (1) e adiantamento (10) entram no realizado",
      "Previsão paga, cancelada ou zerada sai da previsão"
     ],
     "origem": [
      "js/marketing/marketing-budget.js: MarketingBudgetApp.consultar, montarGastos, tirarPpcQueVirouNota, buscarVendas, exportarGastos, exportarPpt, baixarAnexosZip"
     ],
     "ligacoes": [
      {
       "para": "marketing.configurar-budget",
       "tipo": "depende",
       "texto": "Usa os centros de custo marcados na configuração."
      },
      {
       "para": "configuracoes-gerais.configurar-centros-custo",
       "tipo": "depende",
       "texto": "A verba sai do VGV e do % de marketing do centro de custo."
      },
      {
       "para": "marketing.calcular-budget-do-celular",
       "tipo": "compartilha",
       "texto": "O mesmo budget é calculado pela rotina para o app."
      }
     ]
    },
    {
     "id": "marketing.calcular-budget-do-celular",
     "nome": "Calcular o budget de marketing e comercial para o celular",
     "objetivo": "Deixar pronto, para o app, o resumo do budget de cada empreendimento sem esperar o Sienge.",
     "gatilho": "rotina",
     "onde": "Rotina do servidor (resultado no app de gestão)",
     "quem": "Rotina do servidor",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "A rotina roda de hora em hora e retoma o dia: o que já foi calculado hoje fica."
      },
      {
       "tipo": "sistema",
       "texto": "Lê configurações, VGV das obras e o % de cada centro; entram só empreendimentos com % maior que zero."
      },
      {
       "tipo": "integracao",
       "texto": "Para cada empreendimento pendente, lê no Sienge pagamentos e títulos do ano e confere notas dos pedidos."
      },
      {
       "tipo": "decisao",
       "texto": "O Sienge falhou para o empreendimento?",
       "sim": "Mantém o último resultado bom e anota o erro para a próxima hora.",
       "nao": "Grava o resultado novo."
      },
      {
       "tipo": "sistema",
       "texto": "Com tudo calculado, soma as vendas líquidas desde o início do marketing (custo por venda)."
      },
      {
       "tipo": "automacao",
       "texto": "Faltando empreendimentos, chama a próxima parte; terminado o marketing, encadeia o budget comercial."
      },
      {
       "tipo": "fim",
       "texto": "Documento do budget do dia gravado no banco para o app."
      }
     ],
     "automacoes": [
      "Budget do celular: de hora em hora das 08:25 às 20:25",
      "Encadeamento automático até 40 partes"
     ],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Cada parte respeita o limite de 60 s da Vercel",
      "Erro do Sienge não apaga o último resultado"
     ],
     "origem": [
      "api/_lib/morning-warmup.js: runMarketingBudget, marketingBudgetHandler, dispararMarketing",
      "lib/marketing-budget-core.js"
     ],
     "ligacoes": [
      {
       "para": "marketing.configurar-budget",
       "tipo": "depende",
       "texto": "Lê os centros configurados e o % de cada empreendimento."
      },
      {
       "para": "comercial.acompanhar-budget-comercial",
       "tipo": "dispara",
       "texto": "Terminado o marketing, encadeia o budget comercial."
      },
      {
       "para": "seguranca.saude-rotinas",
       "tipo": "compartilha",
       "texto": "A rotina é monitorada na Saúde das rotinas."
      }
     ]
    },
    {
     "id": "marketing.configurar-budget",
     "nome": "Configurar os centros de custo do budget de marketing",
     "objetivo": "Definir quais centros de custo compõem os gastos de marketing de cada empreendimento.",
     "gatilho": "manual",
     "onde": "Marketing > Configurações",
     "quem": "Quem tem sub_mkt_geral_config_acessar",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe o empreendimento (obra com unidades)."
      },
      {
       "tipo": "sistema",
       "texto": "Mostra a verba (VGV × % de marketing do centro de custo) e os centros já salvos."
      },
      {
       "tipo": "operador",
       "texto": "Marca os centros de custo que entram e salva."
      },
      {
       "tipo": "sistema",
       "texto": "Grava no banco com quem alterou; se falhar, guarda só neste computador e avisa."
      },
      {
       "tipo": "fim",
       "texto": "Budget de marketing e budget comercial (quando não tem composição própria) passam a usar os centros."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Exige ao menos um centro marcado",
      "O % de marketing fica no cadastro do centro de custo"
     ],
     "origem": [
      "js/marketing/marketing-budget.js: MarketingConfigApp.selecionar, salvar"
     ]
    }
   ]
  },
  {
   "id": "compras",
   "nome": "Compras",
   "icone": "🛒",
   "resumo": "Acompanha prazos das notas e pagamentos, previsões a pagar e aprova pedidos, medições e contratos do Sienge.",
   "processos": [
    {
     "id": "compras.acompanhar-prazos-das-notas",
     "nome": "Acompanhar os prazos das notas e pagamentos",
     "objetivo": "Medir, por departamento e mês de pagamento, o prazo médio de pagamento (PMP), o atraso de lançamento e as notas pagas antes do mínimo.",
     "gatilho": "manual",
     "onde": "Compras > Dashboard",
     "quem": "Quem tem sub_compras_geral_dashboard_acessar; diretoria vê todos os departamentos",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "A rotina das 07:03 grava o histórico de notas e as parcelas pagas por mês.",
       "processo": "compras.gravar-historico-de-notas"
      },
      {
       "tipo": "operador",
       "texto": "Abre o Dashboard e escolhe mês, departamento, grupo (NFE, NFS, NFJ) e credor."
      },
      {
       "tipo": "sistema",
       "texto": "Lê o histórico gravado e busca no Sienge só o que falta."
      },
      {
       "tipo": "sistema",
       "texto": "Calcula PMP ponderado pelo valor, atraso de lançamento e pagos antes do mínimo do calendário."
      },
      {
       "tipo": "decisao",
       "texto": "O perfil do usuário vê todos os departamentos?",
       "sim": "Mostra todos.",
       "nao": "Mostra só os departamentos liberados para ele."
      },
      {
       "tipo": "fim",
       "texto": "Indicadores na tela e no app de gestão (mesmo cálculo)."
      }
     ],
     "automacoes": [
      "Histórico do dashboard de compras às 07:03, com retomadas às 07:28, 07:48, 08:00 e 08:30"
     ],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Prazo recomendado da política: NFE 30 dias, NFS e NFJ 15 (editável)"
     ],
     "origem": [
      "js/compras/compras-dashboard.js: ComprasDashboardApp.load, carregarPagas",
      "js/compras/compras-indicadores.js"
     ],
     "ligacoes": [
      {
       "para": "compras.gravar-historico-de-notas",
       "tipo": "depende",
       "texto": "O Dashboard lê o histórico gravado pela rotina das 07:03."
      },
      {
       "para": "compras.configurar-calendario-e-politica",
       "tipo": "depende",
       "texto": "Prazos recomendados e pagos antes do mínimo vêm do calendário e da política."
      }
     ]
    },
    {
     "id": "compras.gravar-historico-de-notas",
     "nome": "Gravar o histórico de notas e pagamentos (rotina)",
     "objetivo": "Deixar o dashboard e o painel semanal abrirem rápido, com as notas e pagamentos já lidos do Sienge.",
     "gatilho": "rotina",
     "onde": "Rotina do servidor",
     "quem": "Rotina do servidor; ADMINISTRADOR PRINCIPAL recebe aviso de falha",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "Às 07:03 a rotina começa e se encadeia em partes de ~35 s."
      },
      {
       "tipo": "integracao",
       "texto": "Busca no Sienge, em fatias de 90 dias, os meses ainda não cobertos e os últimos 90 dias de notas."
      },
      {
       "tipo": "sistema",
       "texto": "Guarda as linhas novas numa área temporária e só troca os meses no fim."
      },
      {
       "tipo": "decisao",
       "texto": "Uma fatia falhou 3 vezes?",
       "sim": "Para a rotina e avisa o ADMINISTRADOR PRINCIPAL.",
       "nao": "Continua.",
       "id": "e4",
       "simPara": "__fim"
      },
      {
       "tipo": "integracao",
       "texto": "Grava os pagamentos por data de pagamento: mês atual e anterior todo dia, os outros 7 meses só quando faltam."
      },
      {
       "tipo": "fim",
       "texto": "Histórico gravado por mês; com o dia concluído, as retomadas saem na hora."
      }
     ],
     "automacoes": [
      "07:03 início; retomadas 07:28, 07:48, 08:00 e 08:30"
     ],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Rotina pela metade nunca deixa mês faltando linha"
     ],
     "origem": [
      "api/_lib/compras-dashboard-rotina.js"
     ],
     "ligacoes": [
      {
       "para": "compras.enviar-painel-semanal",
       "tipo": "dispara",
       "texto": "O painel semanal monta os números a partir do histórico gravado."
      }
     ]
    },
    {
     "id": "compras.acompanhar-controle-financeiro",
     "nome": "Acompanhar o controle financeiro de compras",
     "objetivo": "Ver, no período, tudo o que foi pago, está programado ou é previsão, por empresa, credor, departamento e centro de custo.",
     "gatilho": "manual",
     "onde": "Compras > Controle financeiro",
     "quem": "Quem tem sub_compras_geral_controle_financeiro_acessar; departamento limitado pelo perfil",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Informa o período e os filtros (empresa, credor, departamento, centro de custo) e consulta."
      },
      {
       "tipo": "integracao",
       "texto": "Busca no Sienge as contas a pagar do período."
      },
      {
       "tipo": "sistema",
       "texto": "Classifica cada parcela como paga, programada (título real em aberto) ou previsão."
      },
      {
       "tipo": "operador",
       "texto": "Abre o título para ver parcelas, pedido, notas, medições e anexos."
      },
      {
       "tipo": "documento",
       "texto": "Pode baixar os anexos do título e exportar para Excel."
      },
      {
       "tipo": "fim",
       "texto": "Consulta de leitura."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Excel da lista",
      "Anexos do título baixados do Sienge"
     ],
     "integracoes": [
      "Sienge"
     ],
     "travas": [
      "Data inicial não pode ser maior que a final"
     ],
     "origem": [
      "js/compras/compras-controle-financeiro.js: ComprasControleApp",
      "js/compras/compras-previsoes.js: consultar, transform"
     ],
     "ligacoes": [
      {
       "para": "compras.fazer-follow-up-de-previsoes",
       "tipo": "compartilha",
       "texto": "Usa a mesma consulta de previsões e títulos do Sienge."
      }
     ]
    },
    {
     "id": "compras.fazer-follow-up-de-previsoes",
     "nome": "Fazer o follow-up das previsões a pagar",
     "objetivo": "Cobrar quem lançou previsões (PPC/PCT) em aberto e ver se já viraram nota.",
     "gatilho": "manual",
     "onde": "Compras > Follow-up de previsões",
     "quem": "Quem tem sub_compras_geral_previsoes_acessar",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Informa o período e filtros e toca em Consultar."
      },
      {
       "tipo": "integracao",
       "texto": "Busca no Sienge as previsões a pagar e os pedidos e contratos ligados."
      },
      {
       "tipo": "sistema",
       "texto": "Agrupa como na fila de cobrança e mostra o prazo mínimo para lançar o documento."
      },
      {
       "tipo": "integracao",
       "texto": "Ao abrir uma previsão, procura as notas do pedido ou do contrato e as baixas já feitas."
      },
      {
       "tipo": "decisao",
       "texto": "A previsão já tem nota ou foi substituída por título real?",
       "sim": "Mostra a nota/título substituto.",
       "nao": "Fica em aberto para cobrança."
      },
      {
       "tipo": "documento",
       "texto": "Exporta o follow-up para Excel."
      },
      {
       "tipo": "fim",
       "texto": "Lista de cobrança na tela e no Excel."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Excel follow-up-previsoes-<data>.xlsx"
     ],
     "integracoes": [
      "Sienge"
     ],
     "travas": [
      "Vencimento respeita o calendário de dias mínimos e a janela do mês sem pagamento"
     ],
     "origem": [
      "js/compras/compras-previsoes.js: consultar, buscarNotasPedido, buscarNotasContrato, exportExcel"
     ],
     "ligacoes": [
      {
       "para": "compras.configurar-calendario-e-politica",
       "tipo": "depende",
       "texto": "O prazo mínimo para lançar o documento vem do calendário."
      },
      {
       "para": "fiscal.enviar-nota-ao-fiscal",
       "tipo": "dispara",
       "texto": "A previsão em aberto é cobrada até a nota ser enviada e lançada no Sienge."
      }
     ]
    },
    {
     "id": "compras.aprovar-pedidos-e-medicoes",
     "nome": "Aprovar pedidos de compra, medições e contratos",
     "objetivo": "Autorizar ou reprovar no Sienge, pelo Integra ou pelo app, o que aguarda aprovação nas obras liberadas para o gestor.",
     "gatilho": "manual",
     "onde": "Compras > Aprovações (abas Pedidos, Medições, Contratos) ou app de gestão",
     "quem": "ADMINISTRADOR (tudo) ou aprovador cadastrado em Quem aprova, só nas obras liberadas",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Abre Aprovações e escolhe a aba (pedido, medição ou contrato)."
      },
      {
       "tipo": "integracao",
       "texto": "O servidor busca no Sienge os itens pendentes e filtra pelas obras liberadas ao usuário."
      },
      {
       "tipo": "operador",
       "texto": "Abre o item para ver detalhes e anexos, ou seleciona vários."
      },
      {
       "tipo": "decisao",
       "texto": "Aprovar?",
       "sim": "Confirma a aprovação (em lote mostra quantidade e total).",
       "nao": "Reprova informando o motivo."
      },
      {
       "tipo": "sistema",
       "texto": "O servidor confere de novo se a pessoa aprova aquele tipo e aquela obra e se o item já não foi autorizado."
      },
      {
       "tipo": "integracao",
       "texto": "Autoriza ou reprova no Sienge com a observação Aprovado/Reprovado no Integra por <nome>."
      },
      {
       "tipo": "fim",
       "texto": "Decisão registrada no log mensal de aprovações com quem, quando, valor e motivo."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Anexos do pedido/medição abertos do Sienge"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Reprovar exige motivo (mín. 3 letras)",
      "Obra não liberada = bloqueado",
      "Item já autorizado = bloqueado",
      "Não passa pelo proxy do Sienge, para a regra valer sempre"
     ],
     "origem": [
      "js/compras/compras-aprovacoes.js: carregar, aprovarLote, abrir",
      "api/_lib/aprovacoes.js: quem, decidir, registrar"
     ],
     "ligacoes": [
      {
       "para": "compras.definir-aprovadores",
       "tipo": "depende",
       "texto": "Só aprova quem está no mapa de aprovadores, nas obras liberadas."
      }
     ]
    },
    {
     "id": "compras.definir-aprovadores",
     "nome": "Configurar quem aprova",
     "objetivo": "Definir os aprovadores, o que cada um aprova (pedidos, medições, contratos) e de quais obras.",
     "gatilho": "manual",
     "onde": "Compras > Aprovações > aba Quem aprova",
     "quem": "Só ADMINISTRADOR",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "O administrador abre a aba Quem aprova."
      },
      {
       "tipo": "sistema",
       "texto": "Lista os usuários ativos e o mapa de aprovadores atual."
      },
      {
       "tipo": "operador",
       "texto": "Marca para cada pessoa os tipos e as obras (ou todas)."
      },
      {
       "tipo": "sistema",
       "texto": "O servidor confere que é administrador e grava o mapa."
      },
      {
       "tipo": "fim",
       "texto": "Aprovadores salvos; valem no Integra e no app."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Só administrador grava"
     ],
     "origem": [
      "js/compras/compras-aprovacoes.js: abrirCfg, pintarCfg",
      "api/_lib/aprovacoes.js: acao aprovadores"
     ]
    },
    {
     "id": "compras.configurar-calendario-e-politica",
     "nome": "Configurar o calendário de vencimento e a política de documentos",
     "objetivo": "Definir os dias mínimos para lançar o documento a pagar, a janela do mês sem pagamento e os prazos por tipo de documento.",
     "gatilho": "manual",
     "onde": "Compras > Configurações",
     "quem": "Quem tem sub_compras_geral_config_acessar",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Ajusta o mínimo de dias por dia da semana e a janela do mês sem pagamento e salva."
      },
      {
       "tipo": "sistema",
       "texto": "Grava o calendário (vale o mais recente entre este navegador e a nuvem)."
      },
      {
       "tipo": "integracao",
       "texto": "Na política, lista os tipos de documento (configurados, vistos no dashboard e do Sienge)."
      },
      {
       "tipo": "operador",
       "texto": "Define prazo recomendado por grupo, se o tipo entra no dashboard e os perfis que veem todos os departamentos."
      },
      {
       "tipo": "fim",
       "texto": "Política gravada; usada no Dashboard, no app e no Follow-up."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Padrão: NFE 30, NFS 15, NFJ 15 dias"
     ],
     "origem": [
      "js/compras/compras-previsoes.js: renderConfig, savePrazoConfig",
      "js/compras/compras-politica.js"
     ],
     "ligacoes": [
      {
       "para": "engenharia.liberar-caucoes",
       "tipo": "compartilha",
       "texto": "A liberação de cauções também usa o calendário de dias mínimos de compras."
      }
     ]
    },
    {
     "id": "compras.enviar-painel-semanal",
     "nome": "Enviar o painel semanal de pagamentos por área",
     "objetivo": "Mandar aos gerentes e diretores, às terças, o painel de notas, PMP e previsões em aberto de cada área.",
     "gatilho": "rotina",
     "onde": "Compras > Configurações > Painel semanal de pagamentos",
     "quem": "ADMINISTRADOR configura; gerentes e diretores recebem",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "O administrador escolhe quem recebe e de quais departamentos, e liga o envio oficial."
      },
      {
       "tipo": "decisao",
       "texto": "Quer testar antes?",
       "sim": "Toca em Enviar teste agora para mim.",
       "nao": "Aguarda a rotina."
      },
      {
       "tipo": "automacao",
       "texto": "A rotina diária das 08:14 envia o oficial às terças (só se ligado) e, no dia do piloto, todas as áreas ao e-mail do piloto."
      },
      {
       "tipo": "sistema",
       "texto": "Monta, por área, notas, PMP e pagos antes do mínimo a partir do histórico do dashboard."
      },
      {
       "tipo": "integracao",
       "texto": "Lê no Sienge as previsões PPC/PCT em aberto, com quem lançou."
      },
      {
       "tipo": "documento",
       "texto": "Gera a planilha Excel de follow-up das previsões em anexo."
      },
      {
       "tipo": "envio",
       "texto": "Envia o e-mail a cada destinatário."
      },
      {
       "tipo": "fim",
       "texto": "Envio registrado; o Integra só avisa, não cancela nada no Sienge."
      }
     ],
     "automacoes": [
      "Painel semanal: rotina diária às 08:14, envio oficial às terças"
     ],
     "documentos": [
      "E-mail do painel semanal",
      "Excel de previsões em aberto (anexo)"
     ],
     "integracoes": [
      "Microsoft/Outlook",
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Envio oficial desligado até o OK (ativo)",
      "Só administrador configura"
     ],
     "origem": [
      "js/compras/painel-semanal-config.js",
      "api/_lib/painel-pagamentos.js",
      "lib/painel-pagamentos-core.js"
     ],
     "ligacoes": [
      {
       "para": "contas-a-pagar.painel-semanal-pagamentos",
       "tipo": "compartilha",
       "texto": "É o mesmo painel semanal (mesmo código e rotina das 08:14) mapeado em dois módulos."
      },
      {
       "para": "compras.configurar-calendario-e-politica",
       "tipo": "depende",
       "texto": "Pagos antes do mínimo usa o calendário de compras."
      }
     ],
     "pendencia": "Envio oficial das terças fica desligado até o administrador dar o OK (ativo); hoje só sai piloto ou teste."
    }
   ]
  },
  {
   "id": "fiscal",
   "nome": "Fiscal",
   "icone": "🧾",
   "resumo": "Calcula impostos do lucro presumido e controla a fila de notas de compra, do envio pelo operador ao lançamento no Sienge.",
   "processos": [
    {
     "id": "fiscal.calcular-impostos",
     "nome": "Calcular impostos do lucro presumido",
     "objetivo": "Apurar PIS, COFINS, IRPJ e CSLL por empresa a partir do caixa do DFC, com memória de cálculo.",
     "gatilho": "manual",
     "onde": "Fiscal > Calcular impostos > abas PIS, COFINS, IRPJ, CSLL",
     "quem": "Quem tem sub_fiscal_geral_fiscal_acessar",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe a competência (mês e ano) e a aba do imposto."
      },
      {
       "tipo": "integracao",
       "texto": "Lê o caixa do DFC das empresas geridas no Sienge."
      },
      {
       "tipo": "sistema",
       "texto": "Monta a base com as contas marcadas (vendas de lote, serviços, aplicações) e tira as redutoras."
      },
      {
       "tipo": "sistema",
       "texto": "Aplica as alíquotas e presunções; IRPJ e CSLL por trimestre, com adicional acima do limite."
      },
      {
       "tipo": "operador",
       "texto": "Confere o racional por empresa e abre as contas de cada base."
      },
      {
       "tipo": "documento",
       "texto": "Exporta Excel ou gera o PDF da memória de cálculo."
      },
      {
       "tipo": "decisao",
       "texto": "Tenta enviar o título do imposto ao Sienge?",
       "sim": "O Integra avisa que a geração de títulos está pausada e não envia.",
       "nao": "Fica só o cálculo."
      },
      {
       "tipo": "fim",
       "texto": "Cálculo na tela, Excel e PDF; nenhum título é gerado hoje."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Excel do cálculo",
      "PDF da memória de cálculo"
     ],
     "integracoes": [
      "Sienge"
     ],
     "travas": [
      "Geração de títulos no Sienge pausada no código",
      "Exige recibo anexado para enviar título (quando liberado)"
     ],
     "origem": [
      "js/fiscal/fiscal.js: FiscalApp.loadData, pacote, fechar, exportarExcel, gerarPdf, sendToSienge"
     ],
     "ligacoes": [
      {
       "para": "fiscal.configurar-bases-e-aliquotas",
       "tipo": "depende",
       "texto": "Usa as contas das bases e as alíquotas configuradas."
      },
      {
       "para": "configuracoes-gerais.configurar-empresas",
       "tipo": "depende",
       "texto": "Só calcula para as empresas marcadas como geridas."
      }
     ],
     "pendencia": "Geração do título do imposto no Sienge pausada no código; o botão só avisa. Aguarda decisão para religar."
    },
    {
     "id": "fiscal.configurar-bases-e-aliquotas",
     "nome": "Configurar as bases e alíquotas do lucro presumido",
     "objetivo": "Definir as contas que formam cada base e as alíquotas e presunções usadas no cálculo.",
     "gatilho": "manual",
     "onde": "Fiscal > Calcular impostos > botões Bases e Alíquotas",
     "quem": "Quem tem sub_fiscal_geral_fiscal_acessar",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Abre a janela de Bases."
      },
      {
       "tipo": "sistema",
       "texto": "Carrega as contas analíticas do DFC para busca."
      },
      {
       "tipo": "operador",
       "texto": "Inclui ou retira contas de cada base."
      },
      {
       "tipo": "sistema",
       "texto": "Grava a marcação no plano (visão DFC)."
      },
      {
       "tipo": "operador",
       "texto": "Abre Alíquotas, ajusta PIS, COFINS, IRPJ, adicional, CSLL e presunções e salva (ou restaura o padrão)."
      },
      {
       "tipo": "fim",
       "texto": "Configuração usada no cálculo do Fiscal e no Acompanhamento de empreendimentos."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Padrão: PIS 0,65%, COFINS 3%, IRPJ 15% + 10% adicional acima de R$ 20 mil/mês, CSLL 9%"
     ],
     "origem": [
      "js/fiscal/fiscal.js: abrirBases, incluirContaBase, removerContaBase, gravarBase, abrirAliquotas, salvarAliquotas"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.configurar-plano-financeiro",
       "tipo": "compartilha",
       "texto": "Grava a marcação das bases no plano financeiro (visão DFC)."
      }
     ]
    },
    {
     "id": "fiscal.enviar-nota-ao-fiscal",
     "nome": "Enviar a nota de compra ao fiscal",
     "objetivo": "O operador informa o pedido, sobe a nota e anexos e define data e forma de pagamento para a fila do fiscal.",
     "gatilho": "manual",
     "onde": "Fiscal > Enviar nota",
     "quem": "Quem tem sub_fiscal_geral_enviar_nota_acessar (operador do departamento)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Busca o pedido de compra pelo número ou pelo credor."
      },
      {
       "tipo": "integracao",
       "texto": "O Integra lê no Sienge o pedido, o credor, os dados bancários e a previsão financeira."
      },
      {
       "tipo": "operador",
       "texto": "Anexa a nota (PDF, XML ou imagem), boleto e outros anexos."
      },
      {
       "tipo": "sistema",
       "texto": "Lê a nota (XML, texto do PDF ou OCR) e faz a análise fiscal contra o pedido e a empresa."
      },
      {
       "tipo": "operador",
       "texto": "Confirma número, valor, data e forma de pagamento (boleto, PIX, TED...)."
      },
      {
       "tipo": "decisao",
       "texto": "A conferência achou erro (pedido cancelado, totalmente atendido, sem nota, duplicada)?",
       "sim": "Bloqueia o envio e mostra o erro.",
       "nao": "Pede confirmação.",
       "id": "e6",
       "simPara": "__fim"
      },
      {
       "tipo": "documento",
       "texto": "Sobe os anexos para o Storage."
      },
      {
       "tipo": "fim",
       "texto": "Envio entra na fila do fiscal como Aguardando fiscal e aparece em Minhas notas enviadas."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Nota fiscal, boleto e anexos enviados"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Pedido amarrado a nota devolvida para cancelamento exige nota nova e nota cancelada",
      "Pedido não autorizado gera aviso"
     ],
     "origem": [
      "js/fiscal/fiscal-enviar-nota.js: buscarPedido, lerNota, analisarFiscal, conferir, enviar",
      "window.FilaNotasFiscais"
     ],
     "ligacoes": [
      {
       "para": "compras.aprovar-pedidos-e-medicoes",
       "tipo": "depende",
       "texto": "A nota precisa de um pedido de compra válido (não cancelado nem totalmente atendido) no Sienge."
      },
      {
       "para": "fiscal.validar-e-lancar-nota",
       "tipo": "dispara",
       "texto": "O envio entra na fila do fiscal como Aguardando fiscal."
      }
     ]
    },
    {
     "id": "fiscal.validar-e-lancar-nota",
     "nome": "Validar e lançar a nota no Sienge",
     "objetivo": "O fiscal confere a nota da fila e cadastra a nota de compra no Sienge, gerando o título a pagar com anexo e forma de pagamento.",
     "gatilho": "manual",
     "onde": "Fiscal > Validar nota > abas Fila e Lançar",
     "quem": "Quem tem sub_fiscal_geral_inserir_nota_acessar (operador fiscal)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe um envio da fila e assume (status Em lançamento)."
      },
      {
       "tipo": "integracao",
       "texto": "Busca o pedido no Sienge e baixa a nota enviada pelo operador."
      },
      {
       "tipo": "sistema",
       "texto": "Lê a nota, distribui as quantidades nas entregas e verifica nota duplicada."
      },
      {
       "tipo": "operador",
       "texto": "Confere e toca em Validar."
      },
      {
       "tipo": "integracao",
       "texto": "Cria a nota no Sienge (cabeçalho) e inclui os itens das entregas do pedido."
      },
      {
       "tipo": "integracao",
       "texto": "Localiza o título no contas a pagar, anexa a nota e informa a forma de pagamento."
      },
      {
       "tipo": "decisao",
       "texto": "Deu erro depois de criar a nota?",
       "sim": "Registra a falha na auditoria e permite continuar do sequencial criado.",
       "nao": "Marca o envio como lançado."
      },
      {
       "tipo": "fim",
       "texto": "Envio Lançado no Sienge com sequencial, título e quem lançou; registro na auditoria."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Nota e anexos enviados ao título no Sienge"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Impostos e consistência da nota continuam sendo feitos no Sienge",
      "Aviso se outra pessoa já assumiu a nota"
     ],
     "origem": [
      "js/fiscal/fiscal-inserir-nota.js: lancarDaFila, validar, inserir, completarTitulo, informarPagamento, auditar"
     ],
     "ligacoes": [
      {
       "para": "contas-a-pagar.consultar-conferir-titulos",
       "tipo": "dispara",
       "texto": "O título a pagar com nota e forma de pagamento segue para conferência e pagamento."
      },
      {
       "para": "compras.acompanhar-prazos-das-notas",
       "tipo": "compartilha",
       "texto": "A data de lançamento da nota no Sienge entra no prazo e no atraso de lançamento medidos em Compras."
      },
      {
       "para": "seguranca.auditoria-sistema",
       "tipo": "compartilha",
       "texto": "Cada lançamento e falha é registrado na auditoria do sistema."
      }
     ]
    },
    {
     "id": "fiscal.devolver-nota",
     "nome": "Devolver a nota ao operador",
     "objetivo": "Pedir cancelamento da nota ou carta de correção quando a nota enviada tem problema.",
     "gatilho": "manual",
     "onde": "Fiscal > Validar nota > Fila > Devolver",
     "quem": "Operador fiscal",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Na fila, toca em Devolver no envio."
      },
      {
       "tipo": "decisao",
       "texto": "Cancelamento ou carta de correção?",
       "sim": "Cancelamento: marca os motivos.",
       "nao": "Carta: preenche o que foi informado e o que deveria ser."
      },
      {
       "tipo": "documento",
       "texto": "Gera o documento da devolução e anexa ao envio."
      },
      {
       "tipo": "sistema",
       "texto": "Muda o status para Devolvida com o motivo e registra na auditoria."
      },
      {
       "tipo": "operador",
       "texto": "O operador corrige o envio e reenvia no mesmo pedido.",
       "processo": "fiscal.enviar-nota-ao-fiscal"
      },
      {
       "tipo": "fim",
       "texto": "Envio volta para a fila como reenviado."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Documento da devolução (carta de correção/cancelamento)"
     ],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Cancelamento exige ao menos um motivo",
      "Sem a nota cancelada anexada o pedido continua amarrado"
     ],
     "origem": [
      "js/fiscal/fiscal-inserir-nota.js: devolver, confirmarDevolver, documentoDevolucao",
      "js/fiscal/fiscal-enviar-nota.js: corrigir"
     ],
     "ligacoes": [
      {
       "para": "fiscal.validar-e-lancar-nota",
       "tipo": "compartilha",
       "texto": "Age sobre o mesmo envio da fila do fiscal."
      },
      {
       "para": "fiscal.enviar-nota-ao-fiscal",
       "tipo": "dispara",
       "texto": "O operador corrige e reenvia a nota no mesmo pedido."
      }
     ]
    },
    {
     "id": "fiscal.rastrear-pedido",
     "nome": "Rastrear o pedido de compra pela nota",
     "objetivo": "Achar no Sienge o pedido de compra que corresponde a uma nota recebida sem número de pedido.",
     "gatilho": "manual",
     "onde": "Fiscal > Rastrear pedido",
     "quem": "Quem tem sub_fiscal_geral_rastrear_pedido_acessar",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Sobe a nota (XML, PDF ou imagem)."
      },
      {
       "tipo": "sistema",
       "texto": "Lê emitente, valor, data e tomador (XML, texto ou OCR)."
      },
      {
       "tipo": "integracao",
       "texto": "Acha o credor no Sienge e lista os pedidos dele com saldo em aberto."
      },
      {
       "tipo": "sistema",
       "texto": "Pontua cada pedido por valor, saldo, data, empresa e itens."
      },
      {
       "tipo": "operador",
       "texto": "Escolhe o pedido e segue para Enviar nota já com o número.",
       "processo": "fiscal.enviar-nota-ao-fiscal"
      },
      {
       "tipo": "fim",
       "texto": "Pedido identificado; nada é gravado."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Nota fiscal (lida, não gravada)"
     ],
     "integracoes": [
      "Sienge"
     ],
     "travas": [],
     "origem": [
      "js/fiscal/fiscal-rastrear-pedido.js: ler, buscar, pontuar, abrirEnvio"
     ],
     "ligacoes": [
      {
       "para": "fiscal.enviar-nota-ao-fiscal",
       "tipo": "dispara",
       "texto": "Com o pedido achado, segue para Enviar nota já com o número."
      }
     ]
    }
   ]
  },
  {
   "id": "engenharia",
   "nome": "Engenharia",
   "icone": "🏗️",
   "resumo": "Gerencia cauções de fornecedores, custo e acompanhamento das obras.",
   "processos": [
    {
     "id": "engenharia.liberar-caucoes",
     "nome": "Liberar cauções para pagamento",
     "objetivo": "A engenharia libera as cauções (documento CAU) para a tesouraria pagar, prorrogando as que vencem dentro do prazo mínimo.",
     "gatilho": "manual",
     "onde": "Engenharia > Gestão de caução",
     "quem": "Quem tem sub_eng_geral_caucao_acessar",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Informa período e filtros (empresa, credor, centro, situação) e consulta."
      },
      {
       "tipo": "sistema",
       "texto": "Lê a base do dia gravada pela rotina; meses atuais vêm do Sienge."
      },
      {
       "tipo": "operador",
       "texto": "Seleciona as cauções em aberto, agrupadas por credor."
      },
      {
       "tipo": "decisao",
       "texto": "A caução vence dentro do prazo mínimo (padrão 10 dias)?",
       "sim": "É prorrogada no Sienge (padrão +30 dias) e liberada.",
       "nao": "É liberada mantendo o vencimento."
      },
      {
       "tipo": "integracao",
       "texto": "Altera o vencimento das parcelas no Sienge quando há prorrogação."
      },
      {
       "tipo": "sistema",
       "texto": "Marca a liberação com quem e quando e registra na auditoria."
      },
      {
       "tipo": "envio",
       "texto": "Coloca na fila os avisos de prorrogação e de pagamento próximo (3 dias) à engenharia e gestores."
      },
      {
       "tipo": "documento",
       "texto": "Pode exportar a lista para Excel."
      },
      {
       "tipo": "fim",
       "texto": "Cauções liberadas para a tesouraria; dá para retirar a liberação (vencimento no Sienge fica)."
      }
     ],
     "automacoes": [
      "Base da caução gerada pela rotina da manhã (07:00, seg a sex)"
     ],
     "documentos": [
      "Excel da caução"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Não libera título com emissão posterior ao vencimento",
      "Nova data não pode ser antes da emissão"
     ],
     "origem": [
      "js/engenharia/engenharia-caucao.js: consultar, liberarSelecionadas, applyDueDate, retirarLiberacao, enqueueAviso, flushAvisos, exportExcel"
     ],
     "ligacoes": [
      {
       "para": "engenharia.prorrogar-caucoes-automaticamente",
       "tipo": "depende",
       "texto": "A tela lê a base do dia gravada pela rotina."
      },
      {
       "para": "engenharia.configurar-prorrogacao-da-caucao",
       "tipo": "depende",
       "texto": "O prazo mínimo e os dias de prorrogação vêm da configuração."
      },
      {
       "para": "contas-a-pagar.consultar-conferir-titulos",
       "tipo": "dispara",
       "texto": "A caução liberada segue para a tesouraria pagar no fluxo de pagamentos."
      },
      {
       "para": "seguranca.auditoria-sistema",
       "tipo": "compartilha",
       "texto": "Cada liberação fica registrada na auditoria do sistema."
      }
     ]
    },
    {
     "id": "engenharia.prorrogar-caucoes-automaticamente",
     "nome": "Prorrogar cauções e gravar a base do dia (rotina)",
     "objetivo": "Prorrogar no Sienge as cauções retidas que venceriam dentro do prazo e deixar a tela abrir sem ir ao Sienge.",
     "gatilho": "rotina",
     "onde": "Rotina do servidor",
     "quem": "Rotina do servidor",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "A rotina da manhã (07:00) dispara o batimento da caução de segunda a sexta."
      },
      {
       "tipo": "integracao",
       "texto": "Lê no Sienge as cauções CAU por vencimento."
      },
      {
       "tipo": "decisao",
       "texto": "Caução retida (não liberada) vence dentro do prazo mínimo?",
       "sim": "Prorroga no Sienge pelos dias configurados.",
       "nao": "Mantém."
      },
      {
       "tipo": "sistema",
       "texto": "Grava a base do dia no banco."
      },
      {
       "tipo": "fim",
       "texto": "Base do dia pronta para a Gestão de caução."
      }
     ],
     "automacoes": [
      "Rotina da manhã às 07:00 (o comentário do código fala em 06:30)"
     ],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "No máximo 80 parcelas prorrogadas por execução",
      "Trava contra execução dupla (4 min)",
      "Modo simular não grava no Sienge"
     ],
     "origem": [
      "lib/caucao-batimento.js",
      "js/engenharia/caucao-core.js: planoProrrogacao",
      "api/_lib/morning-warmup.js: dispararCaucao"
     ],
     "ligacoes": [
      {
       "para": "seguranca.rotina-matinal",
       "tipo": "depende",
       "texto": "É disparada pelo batimento da manhã às 7h."
      },
      {
       "para": "engenharia.configurar-prorrogacao-da-caucao",
       "tipo": "depende",
       "texto": "Usa os dias configurados para prorrogar."
      },
      {
       "para": "engenharia.liberar-caucoes",
       "tipo": "compartilha",
       "texto": "Os dois prorrogam o vencimento das mesmas cauções no Sienge."
      }
     ]
    },
    {
     "id": "engenharia.configurar-prorrogacao-da-caucao",
     "nome": "Configurar a prorrogação da caução",
     "objetivo": "Definir quantos dias antes do vencimento a caução é prorrogada e por quantos dias.",
     "gatilho": "manual",
     "onde": "Engenharia > Configurações",
     "quem": "Quem tem sub_eng_geral_config_acessar",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Abre Configurações da Engenharia."
      },
      {
       "tipo": "operador",
       "texto": "Informa os dias antes do vencimento e os dias de prorrogação."
      },
      {
       "tipo": "decisao",
       "texto": "Salvar ou restaurar o padrão?",
       "sim": "Salva os valores.",
       "nao": "Volta para 10 dias antes e 30 dias de prorrogação."
      },
      {
       "tipo": "sistema",
       "texto": "Grava a configuração (vale a mais recente entre navegador e nuvem)."
      },
      {
       "tipo": "fim",
       "texto": "A tela e a rotina usam a nova regra."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Valores entre 0 e 365 (antes) e 1 e 365 (dias)"
     ],
     "origem": [
      "js/engenharia/engenharia-caucao.js: renderConfig, saveProrrogaConfig, restoreProrrogaDefault"
     ]
    },
    {
     "id": "engenharia.analisar-custo-da-obra",
     "nome": "Subir o RAO e analisar o custo da obra",
     "objetivo": "Comparar previsto, realizado e projetado de cada obra (econômico e financeiro) a partir do RAO e de relatórios do Sienge.",
     "gatilho": "manual",
     "onde": "Engenharia > Custo da obra > Obras / Obra (abas Resumo, Mês a mês, Desembolso, Caução)",
     "quem": "Quem tem sub_eng_geral_custo_obra_acessar; subir arquivo exige poder editar",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Sobe o RAO (Excel) da obra e, se tiver, relatórios do Sienge (IDD, IDT, caução)."
      },
      {
       "tipo": "sistema",
       "texto": "Lê a aba do mês mais recente e acha os blocos econômico, financeiro e avanço físico pelos rótulos."
      },
      {
       "tipo": "decisao",
       "texto": "Falta o código da obra ou há dois arquivos da mesma obra e mês?",
       "sim": "Bloqueia e pede correção.",
       "nao": "Grava a prévia.",
       "id": "e3",
       "simPara": "__fim"
      },
      {
       "tipo": "documento",
       "texto": "Guarda o arquivo original no Storage e os números no banco."
      },
      {
       "tipo": "operador",
       "texto": "Abre a obra e navega pelas abas filtrando empresa, mês e visão."
      },
      {
       "tipo": "documento",
       "texto": "Pode exportar e baixar o arquivo original."
      },
      {
       "tipo": "fim",
       "texto": "RAO gravado por obra e mês."
      }
     ],
     "automacoes": [],
     "documentos": [
      "RAO (Excel) recebido",
      "Relatórios IDD/IDT/caução do Sienge (recebidos)",
      "Exportação Excel"
     ],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Leitura automática dos relatórios do Sienge ainda não existe; só a obra 13900 tem dados lidos à mão"
     ],
     "origem": [
      "js/engenharia/engenharia-custo-obra.js: CustoObraApp",
      "js/engenharia/engenharia-rao.js: RaoObraApp.aoArquivo, gravarPrevia, exportar"
     ],
     "ligacoes": [
      {
       "para": "parceiros-e-socios.publicar-portal",
       "tipo": "compartilha",
       "texto": "O último RAO de cada obra mostra o avanço físico no portal do parceiro."
      },
      {
       "para": "comercial.vistoriar-lotes-do-estoque",
       "tipo": "compartilha",
       "texto": "O avanço do RAO indica se a obra ainda está em andamento para as vistorias do estoque."
      }
     ]
    },
    {
     "id": "engenharia.atualizar-previsoes-de-obra",
     "nome": "Atualizar as previsões de término das obras",
     "objetivo": "Manter, por empreendimento, as datas previstas de infraestrutura, lazer, cliente, TVO e LO numa linha do tempo.",
     "gatilho": "manual",
     "onde": "Engenharia > Acompanhamento de obra",
     "quem": "Quem tem sub_eng_geral_acompanhamento_acessar",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Carrega as datas salvas; sem nada salvo, usa a carga inicial da planilha de previsões."
      },
      {
       "tipo": "operador",
       "texto": "Inclui um empreendimento ou edita as datas previstas."
      },
      {
       "tipo": "sistema",
       "texto": "Grava no banco, uma linha por empreendimento."
      },
      {
       "tipo": "decisao",
       "texto": "Quer excluir um empreendimento?",
       "sim": "Confirma e remove.",
       "nao": "Mantém."
      },
      {
       "tipo": "fim",
       "texto": "Linha do tempo das obras atualizada."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Exclusão pede confirmação"
     ],
     "origem": [
      "js/engenharia/engenharia-acompanhamento.js: AcompanhamentoObraApp.carregarNuvem, salvarNuvem, excluir"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.consultar-previsao-obras",
       "tipo": "dispara",
       "texto": "O Relacionamento consulta estas datas para responder clientes."
      },
      {
       "para": "financeiro-cobranca.cancelar-contrato-nex",
       "tipo": "compartilha",
       "texto": "Obra em andamento, pelas previsões, dispensa a CND no cancelamento e na suspensão."
      },
      {
       "para": "comercial.vistoriar-lotes-do-estoque",
       "tipo": "compartilha",
       "texto": "A data de entrega ao cliente define quando começa a vistoria de rotina do estoque."
      },
      {
       "para": "parceiros-e-socios.publicar-portal",
       "tipo": "compartilha",
       "texto": "Os marcos da obra aparecem no portal do parceiro."
      }
     ]
    }
   ]
  },
  {
   "id": "projetos",
   "nome": "Projetos",
   "icone": "🗺️",
   "resumo": "Cadastro e avaliação de terrenos (Land Bank); a tela própria ainda está em preparação.",
   "processos": [
    {
     "id": "projetos.configurar-calendario",
     "nome": "Cadastrar recessos, feriados e eleições municipais",
     "objetivo": "Guardar os períodos em que os órgãos param, os feriados por município e as eleições municipais, para o planejamento e os replanejamentos da aprovação.",
     "gatilho": "manual",
     "onde": "Projetos > Configurações (abas Recessos, Feriados e Eleições municipais)",
     "quem": "Quem tem o módulo Projetos (mod_projetos)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Abre Projetos > Configurações e escolhe a aba (Recessos, Feriados ou Eleições municipais)."
      },
      {
       "tipo": "sistema",
       "texto": "Lê os itens gravados e a lista de municípios da Tabela de Projetos; mostra a tabela com filtro de município e ano."
      },
      {
       "tipo": "decisao",
       "texto": "Incluir automático (feriados nacionais do ano ou eleição municipal)?",
       "sim": "Calcula as datas (feriados pela Páscoa; eleição no 1º e no último domingo de outubro, posse em 1º de janeiro) para todos os municípios.",
       "nao": "Preenche o formulário à mão.",
       "id": "e3",
       "simPara": "e5",
       "naoPara": "e4"
      },
      {
       "tipo": "operador",
       "texto": "Preenche município (ou todos), datas, órgão/nome/tipo e observação; o sistema confere datas obrigatórias e a ordem delas.",
       "id": "e4"
      },
      {
       "tipo": "sistema",
       "texto": "Grava um documento por item em projetos_calendario; editar guarda o antes em historico; excluir só marca excluido; o automático não repete o que já existe.",
       "id": "e5"
      },
      {
       "tipo": "sistema",
       "texto": "Recalcula na tela os dias corridos e úteis de cada recesso (sem fins de semana, feriados e pontos facultativos do município) e marca a eleição cujo período de atenção está em curso."
      },
      {
       "tipo": "fim",
       "texto": "Itens disponíveis para as outras telas por window.ProjetosCalendario (verificarPeriodo, diasUteis)."
      }
     ],
     "automacoes": [
      "Feriados nacionais do ano calculados pela data da Páscoa",
      "Eleição municipal calculada pela regra da Constituição (art. 29)"
     ],
     "documentos": [],
     "integracoes": [],
     "travas": [
      "Fim do recesso não pode ser antes do início",
      "Posse e 2º turno precisam ser depois do 1º turno"
     ],
     "origem": [
      "js/projetos/projetos-configuracoes.js",
      "index.html: tab-projetos-config"
     ],
     "ligacoes": [],
     "pendencia": "Ainda não é usado no Planejamento: falta decidir como os recessos, feriados e a troca de governo aparecem nos prazos da aprovação (alerta, dias a mais ou replanejamento)."
    },
    {
     "id": "projetos.abrir-landbank",
     "nome": "Abrir o Landbank",
     "objetivo": "Ponto de entrada do cadastro de terrenos; hoje a tela só informa que está em preparação.",
     "gatilho": "manual",
     "onde": "Projetos > Landbank",
     "quem": "Quem tem o módulo Projetos (mod_projetos)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Clica em Projetos > Landbank."
      },
      {
       "tipo": "decisao",
       "texto": "O perfil tem o módulo Projetos?",
       "sim": "O item aparece no menu.",
       "nao": "O item não aparece.",
       "id": "e2",
       "naoPara": "__fim"
      },
      {
       "tipo": "sistema",
       "texto": "Mostra a mensagem Cadastro de terrenos em preparação."
      },
      {
       "tipo": "sistema",
       "texto": "Nenhum dado é lido nem gravado."
      },
      {
       "tipo": "fim",
       "texto": "Sem processo ativo; a avaliação de terrenos hoje fica na Viabilidade."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [],
     "travas": [
      "Tela em preparação"
     ],
     "origem": [
      "index.html: tab-projetos-landbank"
     ],
     "ligacoes": [
      {
       "para": "projetos.avaliar-terreno-landbank",
       "tipo": "compartilha",
       "texto": "Enquanto a tela não existe, a avaliação de terrenos fica na Viabilidade."
      }
     ],
     "pendencia": "Tela do Landbank é só o aviso Cadastro de terrenos em preparação; aguarda construção do cadastro."
    },
    {
     "id": "projetos.avaliar-terreno-landbank",
     "nome": "Avaliar terreno do Land Bank pelos critérios",
     "objetivo": "Dar a ficha e a avaliação (pontos e alertas) de cada viabilidade aprovada sem obra, com TIR, lucro/VGV, exposição e payback.",
     "gatilho": "manual",
     "onde": "Viabilidade > Acompanhamento de empreendimentos > Visão Geral (viabilidades do Land Bank)",
     "quem": "Quem tem sub_orion_geral_acompanhamento_acessar",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Pega, de cada família de viabilidade, o cenário aprovado (sem aprovado, a original fora de Em Andamento e Em Aprovação)."
      },
      {
       "tipo": "sistema",
       "texto": "Tira as viabilidades ligadas a uma obra acompanhada (essas aparecem na obra)."
      },
      {
       "tipo": "sistema",
       "texto": "Calcula a ficha com o motor da viabilidade (empreendimento 100% e visão dos sócios)."
      },
      {
       "tipo": "decisao",
       "texto": "O rateio dos parceiros está configurado na aba Permutas?",
       "sim": "Mostra DRE, TIR, VPL e payback dos sócios.",
       "nao": "Mostra rateio não configurado."
      },
      {
       "tipo": "sistema",
       "texto": "Avalia pelos critérios cadastrados (verde, amarelo, vermelho) e lista os alertas."
      },
      {
       "tipo": "fim",
       "texto": "Ficha na tela; nada é estimado nem gravado."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Critérios editáveis em Viabilidade > Configurações > Premissas > Critérios de avaliação"
     ],
     "origem": [
      "js/orcamento/orion-landbank-calc.js: ficha, avaliar, criterios",
      "js/orcamento/orion-obras-tela.js: fichaViabVisao",
      "js/orcamento/orion-obras.js: carregarBase"
     ],
     "ligacoes": [
      {
       "para": "viabilidade.aprovar-viabilidade",
       "tipo": "depende",
       "texto": "Usa o cenário aprovado de cada viabilidade."
      },
      {
       "para": "viabilidade.configurar-premissas-e-obras",
       "tipo": "depende",
       "texto": "Avalia pelos critérios cadastrados nas premissas da Viabilidade."
      },
      {
       "para": "viabilidade.acompanhar-empreendimentos",
       "tipo": "compartilha",
       "texto": "Viabilidade ligada a obra acompanhada sai daqui e aparece na obra."
      },
      {
       "para": "viabilidade.criar-e-editar-viabilidade",
       "tipo": "depende",
       "texto": "O rateio dos parceiros vem da aba Permutas da viabilidade."
      }
     ]
    },
    {
     "id": "projetos.registrar-negociacao-do-terreno",
     "nome": "Registrar a negociação do terreno",
     "objetivo": "Acompanhar a etapa da negociação e a temperatura de cada terreno para o pipeline do Book de resultados.",
     "gatilho": "manual",
     "onde": "Viabilidade > Viabilidades > cabeçalho do projeto",
     "quem": "Quem pode editar viabilidades (sub_orion_geral_viabilidades_editar)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Abre a viabilidade do terreno."
      },
      {
       "tipo": "operador",
       "texto": "Escolhe a etapa (Prospecção, Comitê, Proposta, Contraproposta, Contrato, PUP, Descartada)."
      },
      {
       "tipo": "operador",
       "texto": "Escolhe a temperatura (Quente, Morno, Frio) e o status do empreendimento."
      },
      {
       "tipo": "sistema",
       "texto": "Grava na hora, com histórico de quem mudou e quando."
      },
      {
       "tipo": "fim",
       "texto": "Pipeline de terrenos atualizado; não muda a aprovação nem os cálculos."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Somente leitura para quem não edita viabilidades"
     ],
     "origem": [
      "js/orcamento/orion-viabilidade-tela.js: mudarNegociacao, mudarStatusEmpreendimento"
     ],
     "ligacoes": [
      {
       "para": "viabilidade.criar-e-editar-viabilidade",
       "tipo": "compartilha",
       "texto": "Etapa e temperatura ficam no cabeçalho da própria viabilidade."
      },
      {
       "para": "orcamento-e-orion.book-resultados",
       "tipo": "dispara",
       "texto": "A etapa da negociação alimenta o pipeline de terrenos do Book de resultados."
      }
     ]
    }
   ]
  },
  {
   "id": "viabilidade",
   "nome": "Viabilidade",
   "icone": "🧮",
   "resumo": "Cria e aprova viabilidades de empreendimentos e acompanha as obras contra o realizado no Sienge (vindo do ML Órion).",
   "processos": [
    {
     "id": "viabilidade.acompanhar-empreendimentos",
     "nome": "Acompanhar os empreendimentos",
     "objetivo": "Ver indicadores, DRE, planos, velocidade de vendas e fluxo de caixa de cada obra, com o realizado e o a realizar do Sienge.",
     "gatilho": "manual",
     "onde": "Viabilidade > Acompanhamento de empreendimentos > Visão Geral / Empreendimentos",
     "quem": "Quem tem sub_orion_geral_acompanhamento_acessar",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Carrega as obras acompanhadas e inclui sozinho loteamentos novos (Aberto/Fechado) dos centros de custo."
      },
      {
       "tipo": "sistema",
       "texto": "Lê a última leitura guardada de cada obra para a lista abrir rápido."
      },
      {
       "tipo": "operador",
       "texto": "Filtra por empreendimento, categoria e status e escolhe a visão de parceria (empreendedor, parceiro ou MLDU)."
      },
      {
       "tipo": "decisao",
       "texto": "Quer números novos?",
       "sim": "Toca em Atualizar com o Sienge.",
       "nao": "Usa a leitura guardada."
      },
      {
       "tipo": "integracao",
       "texto": "Lê no Sienge vendas e distratos, caixa realizado e contas a receber e a pagar em aberto do centro."
      },
      {
       "tipo": "sistema",
       "texto": "Aplica a visão: parte do parceiro pela Parametrização ou pela viabilidade; MLDU = empreendedor × % da Moura Leite. O VGV bruto fica em 100%."
      },
      {
       "tipo": "sistema",
       "texto": "Calcula indicadores, DRE e fluxo com cronograma de obra, terreno, projeção do estoque e impostos."
      },
      {
       "tipo": "documento",
       "texto": "Pode exportar os números."
      },
      {
       "tipo": "fim",
       "texto": "Leitura guardada por obra para as próximas aberturas."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Exportação do empreendimento"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Visão parceiro sem rateio configurado fica sem números",
      "Visão MLDU sem % da Moura Leite cadastrado mostra traço e o motivo"
     ],
     "origem": [
      "js/orcamento/orion-obras.js: carregarBase, incluirLoteamentosNovos, atualizar, lerCentro",
      "js/orcamento/orion-obras-tela.js"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.configurar-empresas",
       "tipo": "depende",
       "texto": "A visão MLDU usa o % da Moura Leite do cadastro de Empresas (obras e produtos em SPE)."
      },
      {
       "para": "configuracoes-gerais.configurar-indices-premissas",
       "tipo": "depende",
       "texto": "A visão MLDU do Land Bank usa a Moura Leite em Percentuais dos empreendimentos."
      },
      {
       "para": "viabilidade.configurar-premissas-e-obras",
       "tipo": "depende",
       "texto": "Usa as obras acompanhadas, participação e terreno configurados."
      },
      {
       "para": "configuracoes-gerais.configurar-centros-custo",
       "tipo": "depende",
       "texto": "Inclui sozinho os loteamentos novos dos centros de custo."
      },
      {
       "para": "fiscal.configurar-bases-e-aliquotas",
       "tipo": "depende",
       "texto": "Os impostos usam as alíquotas do Fiscal."
      }
     ]
    },
    {
     "id": "viabilidade.comparar-viabilidade-x-realizado",
     "nome": "Comparar a viabilidade com o realizado",
     "objetivo": "Comparar, por categoria e por ano, a viabilidade aprovada com o caixa do Acompanhamento da obra.",
     "gatilho": "manual",
     "onde": "Viabilidade > Acompanhamento de empreendimentos > aba Viabilidade × realizado",
     "quem": "Quem acessa o Acompanhamento; vincular exige sub_orion_geral_viabilidades_editar",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe o empreendimento e a visão de parceria (empreendedor, parceiro ou MLDU)."
      },
      {
       "tipo": "decisao",
       "texto": "A obra tem viabilidade aprovada vinculada?",
       "sim": "Monta a comparação.",
       "nao": "O usuário escolhe uma viabilidade aprovada na lista e vincula."
      },
      {
       "tipo": "sistema",
       "texto": "Grava só o vínculo (centro de custo) na viabilidade."
      },
      {
       "tipo": "sistema",
       "texto": "Compara receita, impostos, terreno, obras, despesas, funding e lucro com diferença, % e semáforo."
      },
      {
       "tipo": "sistema",
       "texto": "Compara o fluxo por ano e o caixa acumulado, sem os repasses ao parceiro."
      },
      {
       "tipo": "fim",
       "texto": "Comparação de leitura; dá para desvincular com confirmação."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Vincular/desvincular pede permissão de editar e confirmação"
     ],
     "origem": [
      "js/orcamento/orion-obras-viabilidade.js: vvVincular, vvDesvincular"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.configurar-empresas",
       "tipo": "depende",
       "texto": "A visão MLDU usa o % da Moura Leite do cadastro de Empresas (obras e produtos em SPE)."
      },
      {
       "para": "viabilidade.aprovar-viabilidade",
       "tipo": "depende",
       "texto": "Só compara com viabilidade aprovada."
      },
      {
       "para": "viabilidade.acompanhar-empreendimentos",
       "tipo": "depende",
       "texto": "O realizado vem do caixa do Acompanhamento da obra."
      }
     ]
    },
    {
     "id": "viabilidade.consultar-dfc-de-empreendimentos",
     "nome": "Consultar a DFC do empreendimento",
     "objetivo": "Ver a DFC da vida da obra, por ano ou mês, na visão DFC do Integra, e conferir o lucro com o Acompanhamento.",
     "gatilho": "manual",
     "onde": "Viabilidade > DFC de empreendimentos",
     "quem": "Quem tem sub_orion_geral_acompanhamento_acessar",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Carrega a base do Acompanhamento e as taxas de funding."
      },
      {
       "tipo": "operador",
       "texto": "Escolhe o empreendimento, a visão de parceria (empreendedor, parceiro ou MLDU) e o período (ano ou mês)."
      },
      {
       "tipo": "sistema",
       "texto": "Monta os grupos da DFC que abrem nos planos e a conferência do lucro."
      },
      {
       "tipo": "decisao",
       "texto": "Quer reler o Sienge?",
       "sim": "Toca em Atualizar com o Sienge.",
       "nao": "Usa a leitura guardada."
      },
      {
       "tipo": "documento",
       "texto": "Exporta a DFC em Excel."
      },
      {
       "tipo": "fim",
       "texto": "Consulta só de leitura."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Excel dfc_<obra>_<período>.xlsx"
     ],
     "integracoes": [
      "Sienge"
     ],
     "travas": [],
     "origem": [
      "js/orcamento/orion-obras-dfc.js: init, montar, atualizar, exportar"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.configurar-empresas",
       "tipo": "depende",
       "texto": "A visão MLDU usa o % da Moura Leite do cadastro de Empresas (obras e produtos em SPE)."
      },
      {
       "para": "viabilidade.acompanhar-empreendimentos",
       "tipo": "depende",
       "texto": "Carrega a base e a leitura guardada do Acompanhamento."
      },
      {
       "para": "configuracoes-gerais.configurar-plano-financeiro",
       "tipo": "depende",
       "texto": "Monta os grupos pela visão DFC do plano financeiro."
      },
      {
       "para": "configuracoes-gerais.configurar-indices-premissas",
       "tipo": "depende",
       "texto": "Usa as taxas de funding das premissas compartilhadas."
      }
     ]
    },
    {
     "id": "viabilidade.criar-e-editar-viabilidade",
     "nome": "Criar e editar uma viabilidade",
     "objetivo": "Montar o estudo do empreendimento (dados físicos, datas, permutas, receitas, obras, despesas, curvas, impostos, funding) e seus cenários.",
     "gatilho": "manual",
     "onde": "Viabilidade > Viabilidades > Nova viabilidade / abrir projeto",
     "quem": "Quem tem sub_orion_geral_viabilidades_editar (os demais só leem)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Cria um projeto novo pelo nome ou abre um existente."
      },
      {
       "tipo": "sistema",
       "texto": "Cria o documento com fase única e valores padrão (status Rascunho)."
      },
      {
       "tipo": "operador",
       "texto": "Preenche cada aba e salva aba por aba."
      },
      {
       "tipo": "integracao",
       "texto": "Busca índices de mercado (IPCA, INCC, Focus) no Banco Central."
      },
      {
       "tipo": "sistema",
       "texto": "Calcula indicadores, DRE e fluxo mês a mês com o motor da viabilidade."
      },
      {
       "tipo": "decisao",
       "texto": "Outra pessoa alterou depois que você abriu?",
       "sim": "Recusa a gravação e pede para atualizar.",
       "nao": "Grava a nova versão.",
       "id": "e6",
       "simPara": "__fim"
      },
      {
       "tipo": "operador",
       "texto": "Pode gerar novo cenário, duplicar, adicionar fases ou anexar documentos e fotos."
      },
      {
       "tipo": "fim",
       "texto": "Viabilidade gravada com versão e autor."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Documentos e fotos anexados à viabilidade"
     ],
     "integracoes": [
      "Supabase",
      "Banco Central"
     ],
     "travas": [
      "Aviso de alterações não salvas ao sair da aba",
      "Excluir viabilidade/cenário pede confirmação"
     ],
     "origem": [
      "js/orcamento/orion-viabilidade-tela.js: novaViabilidadeOrion, salvarPartes, gravarDoc, gerarNovoCenario, carregarMercado",
      "js/orcamento/orion-viabilidade-tela2.js",
      "js/orcamento/orion-viabilidade-documentos.js"
     ],
     "ligacoes": [
      {
       "para": "viabilidade.configurar-premissas-e-obras",
       "tipo": "depende",
       "texto": "Usa cenários, curvas e regimes das premissas."
      },
      {
       "para": "configuracoes-gerais.configurar-indices-premissas",
       "tipo": "compartilha",
       "texto": "Os índices de mercado (IPCA, INCC, Focus) são os mesmos mantidos nos indexadores."
      },
      {
       "para": "viabilidade.aprovar-viabilidade",
       "tipo": "dispara",
       "texto": "A viabilidade pronta segue para Em Aprovação e Aprovado."
      },
      {
       "para": "viabilidade.gerar-parecer-e-relatorio",
       "tipo": "dispara",
       "texto": "Os cenários gravados são a base do parecer e do relatório."
      }
     ]
    },
    {
     "id": "viabilidade.aprovar-viabilidade",
     "nome": "Aprovar a viabilidade",
     "objetivo": "Levar a viabilidade de Em Andamento para Em Aprovação e Aprovado, registrando quem mudou.",
     "gatilho": "manual",
     "onde": "Viabilidade > Viabilidades > detalhe > status",
     "quem": "Quem tem sub_orion_geral_viabilidades_editar ou super administrador",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Abre a viabilidade e escolhe o novo status."
      },
      {
       "tipo": "sistema",
       "texto": "Confere a permissão e se a versão no banco é a mesma que foi aberta."
      },
      {
       "tipo": "decisao",
       "texto": "Alguém alterou antes?",
       "sim": "Mostra quem alterou e pede para atualizar.",
       "nao": "Grava o novo status.",
       "id": "e3",
       "simPara": "__fim"
      },
      {
       "tipo": "sistema",
       "texto": "Registra no histórico de status: de, para, quem e quando."
      },
      {
       "tipo": "fim",
       "texto": "Viabilidade aprovada passa a aparecer no Acompanhamento e no Land Bank."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Só quem edita viabilidades muda o status"
     ],
     "origem": [
      "js/orcamento/orion-viabilidades.js: mudarStatus",
      "js/orcamento/orion-viabilidade-tela.js: mudarStatusOrion"
     ],
     "ligacoes": [
      {
       "para": "projetos.avaliar-terreno-landbank",
       "tipo": "dispara",
       "texto": "Viabilidade aprovada sem obra aparece no Land Bank para avaliação."
      }
     ]
    },
    {
     "id": "viabilidade.gerar-parecer-e-relatorio",
     "nome": "Gerar o parecer executivo e o relatório da viabilidade",
     "objetivo": "Escrever com IA a análise crítica da viabilidade e emitir o relatório completo para impressão ou PDF.",
     "gatilho": "manual",
     "onde": "Viabilidade > Viabilidades > abas Parecer Executivo e Resumo > Gerar Relatório",
     "quem": "Quem edita viabilidades",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Na aba Parecer Executivo, toca para gerar o parecer."
      },
      {
       "tipo": "integracao",
       "texto": "O assistente (Claude) recebe os números de todos os cenários e escreve o parecer."
      },
      {
       "tipo": "operador",
       "texto": "Revisa ou edita o texto e salva na viabilidade."
      },
      {
       "tipo": "operador",
       "texto": "No Resumo, abre Gerar Relatório e escolhe visões, seções, granularidade do fluxo e orientação."
      },
      {
       "tipo": "documento",
       "texto": "O Integra monta a prévia folha a folha e permite Imprimir / Salvar PDF."
      },
      {
       "tipo": "fim",
       "texto": "Parecer gravado na viabilidade e relatório em PDF."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Parecer executivo (texto)",
      "Relatório da viabilidade (PDF)"
     ],
     "integracoes": [
      "Claude",
      "Supabase"
     ],
     "travas": [
      "Mesmo limite diário de perguntas do assistente",
      "O servidor não grava; quem salva é a tela"
     ],
     "origem": [
      "js/orcamento/orion-viabilidade-tela2.js: gerarParecerIA, salvarParecer, gerarComparativoIA",
      "api/_lib/pergunte-viabilidade.js",
      "js/orcamento/orion-viabilidade-relatorio.js"
     ]
    },
    {
     "id": "viabilidade.importar-viabilidades-do-orion",
     "nome": "Importar viabilidades do Órion",
     "objetivo": "Trazer para o Integra as viabilidades exportadas do ML Órion.",
     "gatilho": "manual",
     "onde": "Viabilidade > Viabilidades > carga inicial",
     "quem": "Só administrador",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe os arquivos JSON da carga do Órion."
      },
      {
       "tipo": "sistema",
       "texto": "Prepara as viabilidades e calcula uma prévia dos indicadores de cada uma."
      },
      {
       "tipo": "decisao",
       "texto": "A viabilidade já existe no Integra?",
       "sim": "Só substitui se marcado Substituir.",
       "nao": "Grava como nova."
      },
      {
       "tipo": "sistema",
       "texto": "Grava cada viabilidade com quem importou e quando."
      },
      {
       "tipo": "fim",
       "texto": "Viabilidades disponíveis na lista."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Arquivos JSON da carga do Órion (recebidos)"
     ],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Só administrador",
      "Arquivo que não é JSON válido é recusado"
     ],
     "origem": [
      "js/orcamento/orion-viabilidades.js: lerArquivos, confirmarCarga"
     ],
     "ligacoes": [
      {
       "para": "viabilidade.criar-e-editar-viabilidade",
       "tipo": "compartilha",
       "texto": "Grava nas mesmas viabilidades editadas na tela; Substituir apaga a versão editada."
      }
     ]
    },
    {
     "id": "viabilidade.configurar-premissas-e-obras",
     "nome": "Configurar premissas e obras acompanhadas",
     "objetivo": "Manter cenários, curvas, regimes tributários, critérios de avaliação e as obras do Acompanhamento (participação e terreno).",
     "gatilho": "manual",
     "onde": "Viabilidade > Configurações > abas Premissas, Obras acompanhadas e Compartilhadas",
     "quem": "Quem tem sub_viab_geral_config_acessar; obras acompanhadas só o super administrador grava",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Na aba Premissas, edita cenários, curvas padrão, regimes e critérios de avaliação."
      },
      {
       "tipo": "sistema",
       "texto": "Grava as premissas usadas pela viabilidade."
      },
      {
       "tipo": "operador",
       "texto": "Em Obras acompanhadas, inclui centros, participação, rateio e terreno (com curva de terreno)."
      },
      {
       "tipo": "decisao",
       "texto": "O usuário é super administrador?",
       "sim": "Salva o editor de obras.",
       "nao": "Só visualiza.",
       "id": "e4",
       "naoPara": "__fim"
      },
      {
       "tipo": "operador",
       "texto": "Em Compartilhadas, usa o atalho para editar no módulo dono (planos, índices, funding, indexadores...).",
       "processo": "configuracoes-gerais.configurar-indices-premissas"
      },
      {
       "tipo": "fim",
       "texto": "Premissas e obras atualizadas para Viabilidades e Acompanhamento."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Premissas compartilhadas só se editam no lugar de origem",
      "Gravação com controle de versão (outra pessoa gravou antes = recusa)"
     ],
     "origem": [
      "js/orcamento/viabilidade-config.js: ViabilidadeConfigApp",
      "js/orcamento/orion-obras.js: edSalvar",
      "js/orcamento/orion-premissas.js"
     ]
    }
   ]
  },
  {
   "id": "contas-a-pagar",
   "nome": "Contas a Pagar",
   "icone": "💸",
   "resumo": "Lança títulos a pagar no Sienge em lote, monta e autoriza os lotes de pagamento e concilia as faturas dos cartões corporativos.",
   "processos": [
    {
     "id": "contas-a-pagar.importar-titulos-planilha",
     "nome": "Lançar títulos a pagar no Sienge por planilha",
     "objetivo": "Criar vários títulos a pagar no Sienge de uma vez, a partir de uma planilha padrão, já com rateio, forma de pagamento e anexos.",
     "gatilho": "manual",
     "onde": "Financeiro > Contas a Pagar > Assistente de Contas a Pagar",
     "quem": "Perfil com acesso ao Assistente de Contas a Pagar (financeiro/pagadoria)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Baixa o modelo de planilha com as colunas obrigatórias (empresa, credor, documento, datas, valor, centro de custo, plano) e opcionais."
      },
      {
       "tipo": "operador",
       "texto": "Envia a planilha preenchida e os arquivos dos anexos (notas, boletos) na etapa Upload."
      },
      {
       "tipo": "sistema",
       "texto": "Lê a planilha, confere se as colunas obrigatórias existem e agrupa as linhas pelo número do documento (um título por documento)."
      },
      {
       "tipo": "integracao",
       "texto": "Consulta no Sienge cada credor, os planos financeiros e os departamentos para validar os códigos informados."
      },
      {
       "tipo": "decisao",
       "texto": "Todos os títulos passaram na validação?",
       "sim": "Libera o botão para continuar.",
       "nao": "Mostra os erros por título (ex.: credor inexistente ou não numérico) para corrigir a planilha.",
       "id": "e5",
       "naoPara": "e2"
      },
      {
       "tipo": "operador",
       "texto": "Na etapa Vínculos, liga cada anexo a um ou mais títulos e confere os dados bancários do credor."
      },
      {
       "tipo": "integracao",
       "texto": "Cria cada título no Sienge com centros de custo, planos, departamentos, obra, unidade e impostos informados."
      },
      {
       "tipo": "integracao",
       "texto": "Lê as parcelas do título criado e grava a forma de pagamento (transferência, PIX, boleto ou concessionária)."
      },
      {
       "tipo": "integracao",
       "texto": "Envia os anexos para o título no Sienge, com nova tentativa quando o Sienge limita as consultas.",
       "detalhe": "Espera cerca de 1,2 s entre títulos para respeitar o limite do Sienge."
      },
      {
       "tipo": "sistema",
       "texto": "Registra cada título criado, alterado ou com erro na Auditoria do Sistema (módulo Contas a Pagar)."
      },
      {
       "tipo": "documento",
       "texto": "Gera o PDF 'Relatório de Importação - Contas a Pagar' com os títulos processados."
      },
      {
       "tipo": "fim",
       "texto": "Títulos criados no Sienge com anexos; resultado no log da tela, no relatório PDF e na auditoria."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Modelo de planilha (Excel) de títulos a pagar",
      "Anexos dos títulos (notas, boletos)",
      "PDF Relatório de Importação - Contas a Pagar"
     ],
     "integracoes": [
      "Sienge"
     ],
     "travas": [
      "Planilha sem colunas obrigatórias ou vazia é recusada.",
      "Credor precisa existir no Sienge e ser numérico.",
      "Forma de pagamento só é gravada quando o título foi criado de verdade (não simulado)."
     ],
     "origem": [
      "js/financeiro/contas-pagar.js: downloadTemplate",
      "js/financeiro/contas-pagar.js: executarValidacaoPlanilha",
      "js/financeiro/contas-pagar.js: startProcessing",
      "js/financeiro/contas-pagar.js: generateReportPDF",
      "js/financeiro/contas-pagar.js: auditarTitulo"
     ],
     "ligacoes": [
      {
       "para": "contas-a-pagar.consultar-conferir-titulos",
       "tipo": "dispara",
       "texto": "Os títulos criados no Sienge entram na conferência do Gerar Pagamento."
      },
      {
       "para": "seguranca.auditoria-sistema",
       "tipo": "compartilha",
       "texto": "Cada título criado, alterado ou com erro é registrado na auditoria."
      }
     ]
    },
    {
     "id": "contas-a-pagar.preconferir-pagamentos-7h",
     "nome": "Pré-conferir os pagamentos do dia (rotina das 7h)",
     "objetivo": "Adiantar a conferência de boletos, PIX e notas fiscais dos títulos a pagar antes de o operador abrir o Gerar Pagamento.",
     "gatilho": "rotina",
     "onde": "Automático no servidor; o resultado é usado em Financeiro > Contas a Pagar > Gerar Pagamento",
     "quem": "Sistema (rotina agendada); administrador pode rodar na hora",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "Em dia útil, às 7h09, o servidor abre a tela Gerar Pagamento com o período padrão (dia útil seguinte ou janela de fechamento)."
      },
      {
       "tipo": "integracao",
       "texto": "Consulta no Sienge os títulos a pagar do período (somente leitura) e as autorizações das parcelas."
      },
      {
       "tipo": "sistema",
       "texto": "Confere cada título autorizado: código de barras e beneficiário do boleto, titular da chave PIX e a nota fiscal, inclusive o PDF."
      },
      {
       "tipo": "decisao",
       "texto": "A conferência do título terminou sem falha?",
       "sim": "Guarda o resultado com a assinatura do título (valor, vencimento, credor, documento e forma de pagamento).",
       "nao": "O título fica para ser conferido na hora, quando o operador consultar."
      },
      {
       "tipo": "sistema",
       "texto": "Grava a pré-conferência no banco do Integra para a busca do operador reaproveitar."
      },
      {
       "tipo": "sistema",
       "texto": "Registra início, fim e situação da rotina na Saúde das rotinas."
      },
      {
       "tipo": "fim",
       "texto": "Pré-conferência pronta; não monta lote, não grava lote e não mexe no Sienge."
      }
     ],
     "automacoes": [
      "/api/rotinas-telas?rotina=pagamento: dias úteis às 7h09 (Brasília)"
     ],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "O servidor só lê o Sienge (GET).",
      "Título alterado depois das 7h é conferido de novo na tela."
     ],
     "origem": [
      "api/rotinas-telas.js: rotina=pagamento",
      "js/financeiro/gerar-pagamento.js: validarPagamentos",
      "js/financeiro/gerar-pagamento.js: montarPreconferencia"
     ],
     "ligacoes": [
      {
       "para": "contas-a-pagar.consultar-conferir-titulos",
       "tipo": "dispara",
       "texto": "A busca do operador reaproveita a pré-conferência dos títulos sem alteração."
      },
      {
       "para": "seguranca.saude-rotinas",
       "tipo": "compartilha",
       "texto": "Início, fim e situação ficam na Saúde das rotinas."
      }
     ]
    },
    {
     "id": "contas-a-pagar.consultar-conferir-titulos",
     "nome": "Consultar e conferir os títulos a pagar do período",
     "objetivo": "Trazer do Sienge os títulos do período e mostrar, título a título, o que impede ou libera o pagamento.",
     "gatilho": "manual",
     "onde": "Financeiro > Contas a Pagar > Gerar Pagamento > Consultar",
     "quem": "Analistas de Tesouraria/Pagadoria (permissão Gerar Pagamento)",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Sugere o período: dia útil seguinte; na sexta, até segunda; a partir do antepenúltimo dia útil, até o último dia do mês."
      },
      {
       "tipo": "operador",
       "texto": "Ajusta o período e clica em Consultar."
      },
      {
       "tipo": "integracao",
       "texto": "Busca no Sienge os títulos a pagar (sem previsões), as parcelas, as baixas e as autorizações da alçada."
      },
      {
       "tipo": "sistema",
       "texto": "Separa o que já foi pago, abatido ou cancelado e marca os títulos que já estão em lote no Integra ou no Sienge."
      },
      {
       "tipo": "sistema",
       "texto": "Reaproveita a pré-conferência das 7h para títulos sem alteração; os demais são conferidos agora."
      },
      {
       "tipo": "sistema",
       "texto": "Confere boleto (data e beneficiário), PIX (titular do cadastro do credor) e nota fiscal; junta guias de CSLL/IRPJ unificadas."
      },
      {
       "tipo": "sistema",
       "texto": "Confere o rateio de parceria pela Parametrização de Parceiro e pela visão DFC do Plano Financeiro."
      },
      {
       "tipo": "decisao",
       "texto": "O título tem autorização, rateio e forma de pagamento corretos?",
       "sim": "Entra marcado para o lote do dia.",
       "nao": "Fica bloqueado com o motivo (sem autorização, rateio fora do padrão, boleto divergente)."
      },
      {
       "tipo": "operador",
       "texto": "Pode liberar o aviso de data do boleto ou de beneficiário depois de conferir, e abrir o resumo do título com anexos."
      },
      {
       "tipo": "sistema",
       "texto": "Define a conta de saída de cada título: conta do centro de custo, conta de parceria ou conta do parceiro em distrato."
      },
      {
       "tipo": "fim",
       "texto": "Títulos agrupados por dia de baixa e conta, prontos para gerar lote."
      }
     ],
     "automacoes": [
      "Usa a pré-conferência gravada pela rotina das 7h09"
     ],
     "documentos": [
      "Boleto e nota fiscal anexados no título (lidos para conferência)"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Título sem autorização no Sienge não entra em lote.",
      "Rateio de parceria fora do padrão bloqueia o título.",
      "Conferência fiscal não bloqueia: quem libera é o fiscal pela autorização no Sienge.",
      "Análise do Claude está desligada desde 14/12/2026."
     ],
     "origem": [
      "js/financeiro/gerar-pagamento.js: periodoPadrao",
      "js/financeiro/gerar-pagamento.js: consultarTitulos",
      "js/financeiro/gerar-pagamento.js: validarPagamentos",
      "js/financeiro/gerar-pagamento.js: conferirRateio",
      "js/financeiro/gerar-pagamento.js: bloqueioLote",
      "js/financeiro/gerar-pagamento.js: destinoDocumento"
     ],
     "ligacoes": [
      {
       "para": "parceiros-e-socios.configurar-parceria",
       "tipo": "depende",
       "texto": "O rateio de parceria é conferido pela Parametrização de Parceiro."
      },
      {
       "para": "configuracoes-gerais.configurar-plano-financeiro",
       "tipo": "depende",
       "texto": "A conferência do rateio usa a visão DFC do Plano Financeiro."
      },
      {
       "para": "configuracoes-gerais.configurar-centros-custo",
       "tipo": "depende",
       "texto": "A conta de saída sai do centro de custo ou da conta de parceria."
      },
      {
       "para": "contas-a-pagar.gerar-autorizar-lote",
       "tipo": "dispara",
       "texto": "Títulos liberados seguem para gerar o lote."
      },
      {
       "para": "fiscal.validar-e-lancar-nota",
       "tipo": "compartilha",
       "texto": "Os títulos lançados pelo fiscal são os que chegam aqui para pagamento."
      }
     ],
     "pendencia": "Análise por IA dos títulos com erro desligada a pedido; aguarda decisão para religar."
    },
    {
     "id": "contas-a-pagar.gerar-autorizar-lote",
     "nome": "Gerar e autorizar o lote de pagamento no Sienge",
     "objetivo": "Transformar os títulos conferidos em lote de pagamento no Sienge, pela conta certa, e gerar o arquivo de contas a pagar.",
     "gatilho": "manual",
     "onde": "Financeiro > Contas a Pagar > Gerar Pagamento > Lotes (A gerar / Gerados)",
     "quem": "Analistas de Tesouraria/Pagadoria; autorizar exige Gerar Pagamento · editar",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Confere os lotes por empresa e dia, informa a data da baixa e marca os títulos."
      },
      {
       "tipo": "decisao",
       "texto": "A data da baixa é dia útil?",
       "sim": "Segue para gerar.",
       "nao": "Bloqueia: sábado e domingo entram no lote da segunda."
      },
      {
       "tipo": "sistema",
       "texto": "Relê os lotes gravados (outro usuário pode ter usado os títulos) e grava o lote no Integra com os itens."
      },
      {
       "tipo": "operador",
       "texto": "Liga o robô do Sienge no computador (instalador baixado na primeira vez) e pede Gerar no Sienge."
      },
      {
       "tipo": "decisao",
       "texto": "Algum título do lote já está em outro lote no Sienge?",
       "sim": "Bloqueia o envio e pede para excluir e gerar de novo.",
       "nao": "O robô cria o lote na Programação de Pagamento do Sienge."
      },
      {
       "tipo": "integracao",
       "texto": "O robô devolve o número do lote no Sienge; o Integra grava a situação 'gerado' e registra na auditoria."
      },
      {
       "tipo": "operador",
       "texto": "Clica em Autorizar lote e confirma título(s), total e conta."
      },
      {
       "tipo": "integracao",
       "texto": "O robô autoriza o lote no Sienge em nome do usuário e gera o arquivo de contas a pagar."
      },
      {
       "tipo": "documento",
       "texto": "Permite baixar o Excel do lote (títulos, planos, rateio, boleto/PIX e descontos)."
      },
      {
       "tipo": "sistema",
       "texto": "Lote excluído direto no Sienge é detectado; os títulos voltam para a busca."
      },
      {
       "tipo": "fim",
       "texto": "Lote aprovado no Sienge, com arquivo do banco; histórico do lote na auditoria."
      }
     ],
     "automacoes": [
      "Pop-up 'Situação dos lotes' às 15h30 para atualizar o que o banco não processou"
     ],
     "documentos": [
      "Excel do lote",
      "Arquivo de contas a pagar gerado na autorização"
     ],
     "integracoes": [
      "Sienge (robô local)",
      "Supabase"
     ],
     "travas": [
      "Precisa de login Microsoft da empresa: o robô usa o mesmo usuário no Sienge.",
      "Robô só pareia com o endereço oficial do Integra.",
      "Robô só gera; a autorização é sempre do operador."
     ],
     "origem": [
      "js/financeiro/gerar-pagamento.js: gerarLote",
      "js/financeiro/gerar-pagamento.js: salvarLote",
      "js/financeiro/gerar-pagamento.js: enviarAoSienge",
      "js/financeiro/gerar-pagamento.js: aprovarNoSienge",
      "js/financeiro/gerar-pagamento.js: baixarLoteExcel",
      "js/financeiro/gerar-pagamento.js: conferirLotesExcluidosNoSienge"
     ],
     "ligacoes": [
      {
       "para": "contas-a-pagar.acompanhar-lotes-fechamento",
       "tipo": "dispara",
       "texto": "Lotes autorizados passam a ser acompanhados no pop-up de situação dos lotes."
      },
      {
       "para": "seguranca.auditoria-sistema",
       "tipo": "compartilha",
       "texto": "Geração e autorização do lote ficam na auditoria."
      }
     ]
    },
    {
     "id": "contas-a-pagar.acompanhar-lotes-fechamento",
     "nome": "Acompanhar a situação dos lotes e o fechamento do mês",
     "objetivo": "Lembrar a equipe de checar pagamentos não processados pelo banco e de montar os lotes do fechamento do mês.",
     "gatilho": "evento",
     "onde": "Pop-ups no login do Integra (Gerar Pagamento)",
     "quem": "Situação dos lotes: ADMINISTRADOR PRINCIPAL e Analistas de Tesouraria I e II; Fechamento: Analistas de Pagadoria I e II",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "Às 15h30 (ou no login, se depois) abre uma vez no dia o pop-up 'Situação dos lotes'."
      },
      {
       "tipo": "operador",
       "texto": "Clica em Buscar atualizações."
      },
      {
       "tipo": "integracao",
       "texto": "Relê no Sienge as parcelas dos lotes autorizados dos últimos 60 dias."
      },
      {
       "tipo": "sistema",
       "texto": "Separa títulos do dia ou vencidos ainda sem processamento e títulos a vencer que saíram do lote por recusa do banco."
      },
      {
       "tipo": "automacao",
       "texto": "No antepenúltimo dia útil, abre o pop-up do fechamento com o período do penúltimo dia útil até o último dia corrido."
      },
      {
       "tipo": "operador",
       "texto": "Marca Ciente; o aviso não volta naquele dia."
      },
      {
       "tipo": "fim",
       "texto": "Pendências do banco visíveis e lotes do fechamento programados para o último dia útil."
      }
     ],
     "automacoes": [
      "Pop-up às 15h30 (lotes)",
      "Pop-up no antepenúltimo dia útil (fechamento-pagadoria)"
     ],
     "documentos": [],
     "integracoes": [
      "Sienge"
     ],
     "travas": [
      "Os pop-ups podem ser desligados em Segurança > Alertas automáticos."
     ],
     "origem": [
      "js/financeiro/gerar-pagamento.js: agendarConferenciaLotes",
      "js/financeiro/gerar-pagamento.js: buscarAtualizacaoLotes",
      "js/financeiro/gerar-pagamento.js: avisoFechamento",
      "js/financeiro/gerar-pagamento.js: janelaFechamento"
     ],
     "ligacoes": [
      {
       "para": "contas-a-pagar.consultar-conferir-titulos",
       "tipo": "dispara",
       "texto": "Título recusado pelo banco sai do lote e volta para a busca."
      },
      {
       "para": "seguranca.alertas-automaticos",
       "tipo": "compartilha",
       "texto": "Os pop-ups de lotes e fechamento podem ser desligados nos Alertas automáticos."
      }
     ]
    },
    {
     "id": "contas-a-pagar.painel-semanal-pagamentos",
     "nome": "Enviar o painel semanal de pagamentos por área",
     "objetivo": "Mandar aos gerentes e diretores, toda terça, o resumo dos pagamentos das suas áreas e as previsões em aberto.",
     "gatilho": "rotina",
     "onde": "Compras > Configurações > Painel semanal de pagamentos (configuração); envio automático",
     "quem": "Sistema; ADMINISTRADOR configura destinatários e faz o teste",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "O administrador escolhe quem recebe e de quais departamentos do Sienge, e liga o envio oficial."
      },
      {
       "tipo": "automacao",
       "texto": "Todo dia às 8h14 a rotina confere se é terça (envio oficial) ou o dia do piloto."
      },
      {
       "tipo": "sistema",
       "texto": "Lê o histórico de notas, PMP e 'pago antes do mínimo' gravado pelo Dashboard de compras."
      },
      {
       "tipo": "integracao",
       "texto": "Lê no Sienge as previsões PPC/PCT em aberto e quem as lançou."
      },
      {
       "tipo": "sistema",
       "texto": "Monta um bloco por área e marca as previsões já cobradas na semana anterior."
      },
      {
       "tipo": "documento",
       "texto": "Gera o anexo com o follow-up das previsões em aberto."
      },
      {
       "tipo": "envio",
       "texto": "Envia o e-mail a cada destinatário só com as áreas dele (piloto: todas as áreas para o e-mail de piloto)."
      },
      {
       "tipo": "fim",
       "texto": "E-mails enviados e foto da semana gravada; o Integra só avisa, não cancela nada no Sienge."
      }
     ],
     "automacoes": [
      "/api/painel-pagamentos-rotina: todo dia às 8h14; envia só na terça (com ativo) ou no dia do piloto"
     ],
     "documentos": [
      "E-mail semanal por área",
      "Anexo de follow-up das previsões PPC/PCT"
     ],
     "integracoes": [
      "Sienge",
      "Microsoft/Outlook",
      "Supabase"
     ],
     "travas": [
      "Envio oficial só com 'ativo' ligado.",
      "Configuração só por ADMINISTRADOR (conferido no servidor)."
     ],
     "origem": [
      "api/_lib/painel-pagamentos.js: rotina",
      "api/_lib/painel-pagamentos.js: montarEEnviar",
      "js/compras/painel-semanal-config.js"
     ],
     "ligacoes": [
      {
       "para": "compras.gravar-historico-de-notas",
       "tipo": "depende",
       "texto": "Lê o histórico de notas e PMP gravado pela rotina de Compras."
      },
      {
       "para": "compras.fazer-follow-up-de-previsoes",
       "tipo": "compartilha",
       "texto": "As previsões PPC/PCT em aberto são as mesmas do follow-up de Compras."
      },
      {
       "para": "seguranca.saude-rotinas",
       "tipo": "compartilha",
       "texto": "A rotina é monitorada na Saúde das rotinas."
      }
     ],
     "pendencia": "Envio oficial às terças fica desligado até o OK do administrador; enquanto isso sai só o piloto."
    },
    {
     "id": "contas-a-pagar.auditar-cartao-clara",
     "nome": "Auditar as despesas do cartão Clara",
     "objetivo": "Conferir as compras do cartão corporativo Clara, com estornos, IOF e falta de comprovante destacados.",
     "gatilho": "manual",
     "onde": "Financeiro > Contas a Pagar > Cartão de crédito (modo Auditoria)",
     "quem": "Perfil com acesso a Cartão de crédito",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Envia o arquivo JSON exportado da Clara."
      },
      {
       "tipo": "sistema",
       "texto": "Normaliza as transações e soma os valores em centavos."
      },
      {
       "tipo": "sistema",
       "texto": "Classifica: estorno subtrai do bruto, R$ 0,00 é validação de cartão, compra internacional e IOF ficam destacados."
      },
      {
       "tipo": "sistema",
       "texto": "Marca compra sem nota nem recibo como pendência de comprovante."
      },
      {
       "tipo": "operador",
       "texto": "Filtra e navega pelas abas Auditoria, Agrupamentos, Cartões e Fechamento."
      },
      {
       "tipo": "documento",
       "texto": "Exporta em Markdown, CSV ou Excel."
      },
      {
       "tipo": "sistema",
       "texto": "Grava a base no banco do Integra para a equipe."
      },
      {
       "tipo": "fim",
       "texto": "Auditoria da fatura salva e exportável."
      }
     ],
     "automacoes": [],
     "documentos": [
      "JSON exportado da Clara",
      "Relatório em Markdown, CSV ou Excel"
     ],
     "integracoes": [
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "js/financeiro/cartao-clara.js: aoArquivo",
      "js/financeiro/cartao-clara.js: classificar",
      "js/financeiro/cartao-clara.js: auditar",
      "js/financeiro/cartao-clara.js: exportarExcel"
     ],
     "ligacoes": [
      {
       "para": "contas-a-pagar.conciliar-fatura-cartao",
       "tipo": "compartilha",
       "texto": "Mesma tela de cartão de crédito e mesmas compras da Clara."
      }
     ],
     "pendencia": "Aba de auditoria pelo JSON da Clara desligada: depende da API da Clara, que o plano atual não cobre."
    },
    {
     "id": "contas-a-pagar.conciliar-fatura-cartao",
     "nome": "Conciliar a fatura do cartão com os títulos do Sienge",
     "objetivo": "Achar no Sienge o título de cada compra da fatura (Clara, Itaú Moura Leite e Itaú Terras de Itu) e acertar boleto e vencimento.",
     "gatilho": "manual",
     "onde": "Financeiro > Contas a Pagar > Cartão de crédito (conciliação por cartão)",
     "quem": "Perfil com acesso a Cartão de crédito (financeiro)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe o cartão e envia a fatura (Excel ou CSV); o sistema sugere o vencimento."
      },
      {
       "tipo": "integracao",
       "texto": "Busca no Sienge os títulos com forma 'Cartão de crédito' e as previsões das empresas do cartão no vencimento e no mês."
      },
      {
       "tipo": "sistema",
       "texto": "Cruza na ordem: vínculo manual, valor igual, valor próximo com nome parecido e soma de vários títulos.",
       "detalhe": "Compra também precisa bater com o departamento do colaborador cadastrado."
      },
      {
       "tipo": "sistema",
       "texto": "Alerta título que pode ser de outro cartão da mesma empresa e soma o reembolso de viagem contra o título REEM."
      },
      {
       "tipo": "decisao",
       "texto": "A compra foi conciliada com segurança?",
       "sim": "Fica como Conciliada; o operador pode confirmar os certos em lote.",
       "nao": "Fica para conferência, vínculo manual ou 'sem título'."
      },
      {
       "tipo": "decisao",
       "texto": "Vencimento do título diferente da fatura?",
       "sim": "Pergunta e altera o vencimento no Sienge.",
       "nao": "Confirma o vínculo como está."
      },
      {
       "tipo": "documento",
       "texto": "No Clara, lê o PDF do boleto: código de barras, CNPJ do beneficiário e credor."
      },
      {
       "tipo": "integracao",
       "texto": "Grava a linha digitável nos títulos e anexa o boleto no Sienge, um título por vez."
      },
      {
       "tipo": "sistema",
       "texto": "Mostra o quadro de abatimento de adiantamento por centro de custo dos cartões de anúncio."
      },
      {
       "tipo": "sistema",
       "texto": "Grava as compras sem título para o lembrete semanal dos colaboradores."
      },
      {
       "tipo": "operador",
       "texto": "Fecha a fatura (foto com conferências) e exporta Excel."
      },
      {
       "tipo": "fim",
       "texto": "Fatura conciliada e fechada; pendências gravadas para o lembrete."
      }
     ],
     "automacoes": [
      "Lembrete semanal de despesas sem título (disparado pela rotina das 7h)"
     ],
     "documentos": [
      "Fatura do cartão (Excel/CSV)",
      "Boleto da fatura (PDF)",
      "Excel da conciliação"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Títulos de outros dias do mês nunca saem como Conciliada sem conferência.",
      "Pendências só são gravadas com a busca feita para o vencimento da fatura."
     ],
     "origem": [
      "js/financeiro/cartao-conciliacao.js: buscarSienge",
      "js/financeiro/cartao-conciliacao.js: conciliar",
      "js/financeiro/cartao-conciliacao.js: ajustarVencimento",
      "js/financeiro/cartao-conciliacao.js: gravarCodigoBarras",
      "js/financeiro/cartao-conciliacao.js: anexarNoTitulo",
      "js/financeiro/cartao-conciliacao.js: gravarPendencias",
      "js/financeiro/cartao-conciliacao.js: fecharFatura"
     ],
     "ligacoes": [
      {
       "para": "contas-a-pagar.configurar-cartoes",
       "tipo": "depende",
       "texto": "Empresas, centros de custo e departamentos de cada cartão vêm da configuração."
      },
      {
       "para": "contas-a-pagar.lembrete-cartao-sem-titulo",
       "tipo": "dispara",
       "texto": "Compras sem título gravadas viram o lembrete semanal aos colaboradores."
      }
     ]
    },
    {
     "id": "contas-a-pagar.lembrete-cartao-sem-titulo",
     "nome": "Lembrar colaboradores das compras do cartão sem título",
     "objetivo": "Cobrar de cada colaborador, no dia escolhido da semana, as compras dele que ainda não têm título no Sienge.",
     "gatilho": "rotina",
     "onde": "Automático (rotina das 7h); dia e e-mails em Cartão de crédito > Configurações",
     "quem": "Sistema; envio pela caixa financeiro@",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "A rotina das 7h (morning-warmup) dispara o lembrete semanal do cartão."
      },
      {
       "tipo": "decisao",
       "texto": "Hoje é o dia da semana configurado?",
       "sim": "Segue para montar os lembretes.",
       "nao": "Não envia.",
       "id": "e2",
       "naoPara": "__fim"
      },
      {
       "tipo": "sistema",
       "texto": "Lê a última conferência de cada cartão marcado com as compras 'Sem título'."
      },
      {
       "tipo": "sistema",
       "texto": "Agrupa por colaborador (mesma pessoa no Clara e no Itaú) e pega o e-mail das Configurações."
      },
      {
       "tipo": "envio",
       "texto": "Envia a lista pela financeiro@; colaborador sem e-mail fica de fora."
      },
      {
       "tipo": "fim",
       "texto": "Colaboradores avisados das compras sem título."
      }
     ],
     "automacoes": [
      "/api/cartao-lembrete-semanal: chamado pela rotina /api/morning-warmup às 7h00"
     ],
     "documentos": [
      "E-mail com a lista de compras sem título"
     ],
     "integracoes": [
      "Microsoft/Outlook",
      "Supabase"
     ],
     "travas": [
      "Sem a financeiro@ liberada, sai pela caixa padrão com a financeiro@ em cópia."
     ],
     "origem": [
      "api/_lib/cartao-lembrete.js",
      "api/_lib/morning-warmup.js: dispararCartaoLembrete"
     ],
     "ligacoes": [
      {
       "para": "contas-a-pagar.configurar-cartoes",
       "tipo": "depende",
       "texto": "Dia da semana e e-mails dos colaboradores vêm da configuração."
      }
     ]
    },
    {
     "id": "contas-a-pagar.configurar-cartoes",
     "nome": "Configurar os cartões de crédito",
     "objetivo": "Definir empresas, nomes, centros de custo de cada cartão e os departamentos e e-mails de cada colaborador.",
     "gatilho": "manual",
     "onde": "Financeiro > Contas a Pagar > Cartão de crédito > Configurações",
     "quem": "Perfil com acesso a Cartão de crédito",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Lista os colaboradores com cartão a partir das faturas importadas e do cadastro já feito."
      },
      {
       "tipo": "operador",
       "texto": "Escolhe as empresas que podem ter títulos em cada cartão."
      },
      {
       "tipo": "operador",
       "texto": "Dá nome ao cartão (final + nome) e liga os centros de custo usados no abatimento de adiantamento."
      },
      {
       "tipo": "operador",
       "texto": "Escolhe os departamentos do Sienge de cada colaborador e o e-mail para o lembrete."
      },
      {
       "tipo": "operador",
       "texto": "Define o dia da semana do lembrete de compras sem título."
      },
      {
       "tipo": "sistema",
       "texto": "Grava a configuração no mesmo documento que a conciliação lê."
      },
      {
       "tipo": "fim",
       "texto": "Conciliação e lembrete passam a usar as novas regras."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge (lista de departamentos)",
      "Supabase"
     ],
     "travas": [
      "A compra só casa com título de um dos departamentos do colaborador."
     ],
     "origem": [
      "js/financeiro/cartao-config.js",
      "js/financeiro/cartao-conciliacao.js: gravarConfig"
     ]
    }
   ]
  },
  {
   "id": "caixa-e-banco",
   "nome": "Caixa e Banco",
   "icone": "🏧",
   "resumo": "Mostra e projeta o caixa das empresas, acompanha aplicações, monta o DFC realizado e faz os acertos de mútuo entre empresas.",
   "processos": [
    {
     "id": "caixa-e-banco.acompanhar-investimentos",
     "nome": "Acompanhar aplicações e investimentos",
     "objetivo": "Ver saldo, aplicações, resgates, rendimento e imposto das contas de aplicação de cada empresa, comparados ao CDI.",
     "gatilho": "manual",
     "onde": "Financeiro > Caixa e Banco > Aplicações e Investimentos",
     "quem": "Perfil com acesso a Aplicações e Investimentos",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe período, empresas (padrão: geridas pelo grupo) e contas."
      },
      {
       "tipo": "integracao",
       "texto": "Busca no Sienge as contas de aplicação, os saldos e os movimentos de caixa e banco do período."
      },
      {
       "tipo": "sistema",
       "texto": "Escolhe o saldo de abertura e classifica cada movimento (aplicação, resgate, rendimento, imposto)."
      },
      {
       "tipo": "integracao",
       "texto": "Busca a série do CDI no Banco Central para comparar o rendimento."
      },
      {
       "tipo": "sistema",
       "texto": "Monta cartões e tabela por mês, por conta e por empresa, com o detalhe dos movimentos."
      },
      {
       "tipo": "documento",
       "texto": "Exporta o Excel (kardex por conta) com o logo da empresa."
      },
      {
       "tipo": "fim",
       "texto": "Posição das aplicações consultada; nada é gravado no Sienge."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Excel kardex de investimentos"
     ],
     "integracoes": [
      "Sienge",
      "Banco Central (CDI)"
     ],
     "travas": [
      "Só contas do tipo aplicação/investimento entram."
     ],
     "origem": [
      "js/financeiro/investimento.js: load",
      "js/financeiro/investimento.js: fetchCdiSeries",
      "js/financeiro/investimento.js: exportExcel"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.configurar-empresas",
       "tipo": "depende",
       "texto": "O padrão são as empresas marcadas como geridas pelo grupo."
      }
     ]
    },
    {
     "id": "caixa-e-banco.montar-dfc-realizado",
     "nome": "Montar o Fluxo de caixa (DFC) realizado",
     "objetivo": "Mostrar o caixa realizado por grupo da visão DFC padrão, por empresa e período, com % de consolidação.",
     "gatilho": "manual",
     "onde": "Financeiro > Caixa e Banco > Fluxo de caixa (DFC)",
     "quem": "Perfil com acesso ao Fluxo de caixa (DFC)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe empresas, centros de custo, período e agrupamento (mês, trimestre, ano)."
      },
      {
       "tipo": "integracao",
       "texto": "Busca no Sienge os movimentos de caixa e banco pela data do movimento."
      },
      {
       "tipo": "sistema",
       "texto": "Aloca cada movimento nos planos e grupos da visão DFC padrão, com rateio de centro de custo e % de consolidação."
      },
      {
       "tipo": "sistema",
       "texto": "Trata adiantamentos e abatimentos, estornos, dividendos e contas redutoras."
      },
      {
       "tipo": "operador",
       "texto": "Abre o detalhe de uma linha para ver os movimentos e o título de origem."
      },
      {
       "tipo": "decisao",
       "texto": "Quer comparar com outro período?",
       "sim": "Monta a comparação com variação %.",
       "nao": "Mostra só o período escolhido."
      },
      {
       "tipo": "sistema",
       "texto": "Gera insights (maiores variações) e o CDI do período para aplicações."
      },
      {
       "tipo": "documento",
       "texto": "Exporta a grade e o detalhe em Excel e os insights em PDF."
      },
      {
       "tipo": "fim",
       "texto": "DFC realizado consultado; só leitura."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Excel do DFC",
      "Excel do detalhe",
      "PDF de insights"
     ],
     "integracoes": [
      "Sienge",
      "Banco Central (CDI)"
     ],
     "travas": [
      "Sempre pela data do movimento (o Sienge recusa vencimento nesta consulta)."
     ],
     "origem": [
      "js/financeiro/fluxo-caixa.js: load",
      "js/financeiro/fluxo-caixa.js: build",
      "js/financeiro/fluxo-caixa.js: openDrill",
      "js/financeiro/fluxo-caixa.js: gerarInsights",
      "js/financeiro/fluxo-caixa.js: exportGridExcel"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.configurar-plano-financeiro",
       "tipo": "depende",
       "texto": "Aloca os movimentos na visão DFC padrão e nas contas redutoras."
      },
      {
       "para": "configuracoes-gerais.configurar-empresas",
       "tipo": "depende",
       "texto": "O % de consolidação vem do cadastro de empresas."
      },
      {
       "para": "fiscal.calcular-impostos",
       "tipo": "compartilha",
       "texto": "O cálculo do lucro presumido parte do mesmo caixa da visão DFC."
      }
     ]
    },
    {
     "id": "caixa-e-banco.estimar-repasse-parceiros",
     "nome": "Estimar o repasse e a distribuição aos parceiros",
     "objetivo": "Calcular todo dia quanto cada parceria/sociedade deve repassar ou distribuir no mês, para o caixa prever a saída.",
     "gatilho": "rotina",
     "onde": "Automático; consultado no Fluxo de caixa diário (estimativa) — administrador pode rodar na hora",
     "quem": "Sistema; ADMINISTRADOR roda manualmente",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "Às 6h15 (e 6h45 para continuar) a rotina percorre as empresas com parceria ou sociedade cadastrada."
      },
      {
       "tipo": "integracao",
       "texto": "Lê no Sienge movimentos de caixa do mês e do trimestre (IRPJ/CSLL), contas a receber e contas a pagar até o mês seguinte."
      },
      {
       "tipo": "sistema",
       "texto": "Calcula realizado, previsto, retenção de despesas, impostos e o valor de cada sócio ou terrenista."
      },
      {
       "tipo": "decisao",
       "texto": "A competência anterior ainda não foi repassada?",
       "sim": "Inclui também a competência anterior até a data do repasse.",
       "nao": "Calcula só o mês atual."
      },
      {
       "tipo": "sistema",
       "texto": "Grava a estimativa do mês no banco do Integra, em partes com retomada e trava."
      },
      {
       "tipo": "operador",
       "texto": "No caixa diário, abre a estimativa para ver a conta e pode recalcular (administrador)."
      },
      {
       "tipo": "fim",
       "texto": "Estimativa de repasse do mês disponível para o caixa."
      }
     ],
     "automacoes": [
      "/api/repasse-estimativa-rotina: todo dia às 6h15 e 6h45"
     ],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Rodar na hora só para ADMINISTRADOR.",
      "Para de incluir a competência quando o título de distribuição já foi gerado na Prestação de contas."
     ],
     "origem": [
      "api/_lib/repasse-estimativa.js",
      "lib/repasse-estimativa-core.js",
      "js/financeiro/caixa-diario.js: recalcularEstimativa"
     ],
     "ligacoes": [
      {
       "para": "parceiros-e-socios.configurar-parceria",
       "tipo": "depende",
       "texto": "Percorre as parcerias e sociedades cadastradas."
      },
      {
       "para": "configuracoes-gerais.configurar-centros-custo",
       "tipo": "depende",
       "texto": "Usa os percentuais e a conta de parceria do centro de custo."
      },
      {
       "para": "caixa-e-banco.projetar-caixa-diario",
       "tipo": "dispara",
       "texto": "A estimativa entra como saída prevista no caixa diário."
      },
      {
       "para": "parceiros-e-socios.montar-prestacao",
       "tipo": "compartilha",
       "texto": "A estimativa antecipa o valor que a prestação apura para distribuir."
      },
      {
       "para": "seguranca.saude-rotinas",
       "tipo": "compartilha",
       "texto": "A rotina é monitorada na Saúde das rotinas."
      }
     ]
    },
    {
     "id": "caixa-e-banco.projetar-caixa-diario",
     "nome": "Projetar o fluxo de caixa diário",
     "objetivo": "Ver o saldo de cada dia das empresas geridas: realizado pelo extrato até ontem e previsões de hoje em diante.",
     "gatilho": "manual",
     "onde": "Financeiro > Caixa e Banco > Fluxo de caixa diário (aba Fluxo de caixa diário)",
     "quem": "Perfil com acesso ao Fluxo de caixa diário",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe a empresa (só as marcadas como geridas pelo grupo) e o período."
      },
      {
       "tipo": "integracao",
       "texto": "Busca no Sienge saldos das contas, extrato realizado, contas a pagar, contas a receber e previsões."
      },
      {
       "tipo": "sistema",
       "texto": "Desloca recebimentos pelo PMP de 3 meses e pagamentos para o dia útil (folha e tributos no dia útil anterior)."
      },
      {
       "tipo": "sistema",
       "texto": "Inclui estimativas de repasse e outras entradas; previsão substituída por título real não soma."
      },
      {
       "tipo": "operador",
       "texto": "Liga/desliga contas do disponível e grava o padrão para todos, define prazo e piso da compromissada."
      },
      {
       "tipo": "sistema",
       "texto": "Calcula saldo por dia, aplicações sugeridas e próximos resgates quando a conta corrente ficaria negativa."
      },
      {
       "tipo": "operador",
       "texto": "Abre o dia para ver títulos, anexos, recebimentos e lançamentos sem conciliação."
      },
      {
       "tipo": "fim",
       "texto": "Projeção do caixa consultada; padrões do disponível e da compromissada gravados para a equipe."
      }
     ],
     "automacoes": [
      "Fotos automáticas do caixa às 7h06, 11h06 e 15h06 (rotina caixa)"
     ],
     "documentos": [
      "Anexos dos títulos (baixar)"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Só empresas com 'Gerida pelo grupo' ligada no cadastro de Empresas."
     ],
     "origem": [
      "js/financeiro/caixa-diario.js: load",
      "js/financeiro/caixa-diario.js: rebuild",
      "js/financeiro/caixa-diario.js: gravarDisponivel",
      "js/financeiro/caixa-diario.js: planoResgates",
      "js/financeiro/caixa-diario.js: salvarComp"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.configurar-empresas",
       "tipo": "depende",
       "texto": "Só aparecem empresas marcadas como geridas pelo grupo."
      },
      {
       "para": "caixa-e-banco.publicar-foto-caixa",
       "tipo": "dispara",
       "texto": "O botão Publicar no app grava a foto do caixa a partir desta projeção."
      },
      {
       "para": "caixa-e-banco.valor-a-receber",
       "tipo": "compartilha",
       "texto": "Mesma tela, aba Valor a Receber."
      },
      {
       "para": "caixa-e-banco.transferencia-avare-mldu",
       "tipo": "compartilha",
       "texto": "Mesma tela, aba Transferência Avaré x MLDU."
      }
     ]
    },
    {
     "id": "caixa-e-banco.publicar-foto-caixa",
     "nome": "Publicar a foto do caixa no app e avisar falta ou sobra",
     "objetivo": "Gravar a posição de caixa de cada empresa para o app de gestão e avisar, na entrada, falta de caixa ou sobra para aplicar.",
     "gatilho": "rotina",
     "onde": "Automático às 7h, 11h e 15h; botão Publicar no app no Fluxo de caixa diário",
     "quem": "Sistema; usuário do caixa (Publicar no app); administrador pode rodar a rotina",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "Às 7h06, 11h06 e 15h06 o servidor roda a tela do caixa diário para cada empresa gerida."
      },
      {
       "tipo": "integracao",
       "texto": "Lê o Sienge só com consultas (nunca grava no Sienge)."
      },
      {
       "tipo": "sistema",
       "texto": "Grava a foto da posição de caixa de cada empresa com 'por: Rotina automática'."
      },
      {
       "tipo": "decisao",
       "texto": "O tempo acabou antes da última empresa?",
       "sim": "A rotina chama a si mesma para continuar (até 3 vezes por turno).",
       "nao": "Encerra o turno e grava o andamento."
      },
      {
       "tipo": "operador",
       "texto": "Na tela, 'Publicar no app' refaz a projeção de todas as empresas e grava a foto na hora."
      },
      {
       "tipo": "envio",
       "texto": "Ao entrar na tela, avisa falta de caixa ou sobra para aplicar nos próximos 30 dias, usando fotos com menos de 4 h."
      },
      {
       "tipo": "fim",
       "texto": "App de gestão (Saldo caixa) mostra a posição atual de cada empresa."
      }
     ],
     "automacoes": [
      "/api/rotinas-telas?rotina=caixa: todo dia às 7h06, 11h06 e 15h06"
     ],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Rodar na hora pela rota só para ADMINISTRADOR ou ADMINISTRADOR PRINCIPAL ativo."
     ],
     "origem": [
      "api/rotinas-telas.js: rodarCaixa",
      "js/financeiro/caixa-diario.js: publicarFoto",
      "js/financeiro/caixa-diario.js: publicarNoApp",
      "js/financeiro/caixa-diario.js: avisarCaixa"
     ],
     "ligacoes": [
      {
       "para": "caixa-e-banco.projetar-caixa-diario",
       "tipo": "depende",
       "texto": "A rotina roda a mesma projeção do caixa diário para cada empresa."
      },
      {
       "para": "seguranca.saude-rotinas",
       "tipo": "compartilha",
       "texto": "A rotina é monitorada na Saúde das rotinas."
      }
     ]
    },
    {
     "id": "caixa-e-banco.valor-a-receber",
     "nome": "Atualizar o valor a receber das empresas",
     "objetivo": "Mostrar o que cada empresa gerida tem a receber no mês corrente e nos três seguintes.",
     "gatilho": "manual",
     "onde": "Financeiro > Caixa e Banco > Fluxo de caixa diário > aba Valor a Receber",
     "quem": "Perfil com acesso ao Fluxo de caixa diário",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Lê o que o batimento das 7h (ou a última atualização) gravou por empresa."
      },
      {
       "tipo": "operador",
       "texto": "Clica em Atualizar para buscar de novo."
      },
      {
       "tipo": "integracao",
       "texto": "Busca no Sienge os títulos a receber das empresas da tela."
      },
      {
       "tipo": "sistema",
       "texto": "Agrupa por mês e grupo de recebimento e grava para todos numa transação."
      },
      {
       "tipo": "fim",
       "texto": "Valor a receber atualizado e compartilhado com a equipe."
      }
     ],
     "automacoes": [
      "Valor a receber atualizado pela rotina das 7h (/api/morning-warmup dispara valor-receber)"
     ],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "js/financeiro/caixa-diario.js: carregarVr",
      "js/financeiro/caixa-diario.js: atualizarVr",
      "api/_lib/morning-warmup.js: dispararValorReceber"
     ]
    },
    {
     "id": "caixa-e-banco.transferencia-avare-mldu",
     "nome": "Controlar a transferência Avaré x MLDU",
     "objetivo": "Garantir que cada pagamento da parceria de Avaré feito pela conta corporativa tenha a transferência de acerto da conta da fase.",
     "gatilho": "evento",
     "onde": "Financeiro > Caixa e Banco > Fluxo de caixa diário > aba Transferência Avaré x MLDU; pop-up no login",
     "quem": "Analista de Pagadoria I (pop-up); perfil do caixa diário (tela)",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "A rotina de 10 em 10 min prepara no servidor os movimentos da empresa 1 pedidos pela tela."
      },
      {
       "tipo": "integracao",
       "texto": "Lê no Sienge os movimentos de caixa e banco da empresa 1 do mês anterior em diante."
      },
      {
       "tipo": "sistema",
       "texto": "Separa títulos com o centro do parceiro pagos pela conta corporativa, por fase (Fase 1 e Fase 2)."
      },
      {
       "tipo": "sistema",
       "texto": "Procura transferência de mesmo valor (até R$ 1,00 de diferença) da conta da fase, cobrindo 1 ou até 4 títulos."
      },
      {
       "tipo": "decisao",
       "texto": "Passaram 2 dias úteis sem acerto (ou é o último dia útil do mês)?",
       "sim": "Abre o pop-up para a Analista de Pagadoria I.",
       "nao": "Fica só na tela de controle.",
       "id": "e5",
       "naoPara": "e7"
      },
      {
       "tipo": "operador",
       "texto": "Marca Ciente ou abre o controle para fazer a transferência."
      },
      {
       "tipo": "fim",
       "texto": "Pagamentos de Avaré acertados entre as contas até o fim do mês."
      }
     ],
     "automacoes": [
      "/api/aviso-pdf-rotina: a cada 10 min prepara os dados da Transferência Avaré"
     ],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "No último dia útil tudo deve fechar.",
      "Pop-up pode ser desligado em Alertas automáticos."
     ],
     "origem": [
      "js/financeiro/transf-avare.js",
      "api/_lib/aviso-pdf.js: PEDIDO_AVARE"
     ],
     "ligacoes": [
      {
       "para": "seguranca.alertas-automaticos",
       "tipo": "compartilha",
       "texto": "O pop-up de transferência pode ser desligado nos Alertas automáticos."
      }
     ]
    },
    {
     "id": "caixa-e-banco.acerto-mutuo",
     "nome": "Fazer o acerto de despesas e o mútuo entre empresas",
     "objetivo": "Apurar o que a Moura Leite pagou em nome das SPEs, emitir as Notas de Débito e, no acerto de despesa, criar o título a pagar no Sienge.",
     "gatilho": "manual",
     "onde": "Financeiro > Caixa e Banco > Mútuo",
     "quem": "Perfil com Caixa e Banco > Mútuo > Editar",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "A partir de 3 dias úteis antes do dia 29, o pop-up de acerto do mútuo avisa quem pode editar o Mútuo."
      },
      {
       "tipo": "operador",
       "texto": "Escolhe a operação (Acerto de despesa ou Mútuo entre empresas), a competência e consulta."
      },
      {
       "tipo": "integracao",
       "texto": "Lê no Sienge o que foi pago pela conta corporativa e identifica a empresa de cada despesa pelo centro de custo."
      },
      {
       "tipo": "sistema",
       "texto": "Apura por empresa e numera as Notas de Débito a partir da última emitida (Integra ou Sienge)."
      },
      {
       "tipo": "documento",
       "texto": "Gera a ND no Excel do modelo oficial e em PDF e mostra a prévia."
      },
      {
       "tipo": "operador",
       "texto": "Executa; escolhe a pasta das NDs no computador para salvar os arquivos."
      },
      {
       "tipo": "decisao",
       "texto": "É Acerto de despesa?",
       "sim": "Cria no Sienge o título a pagar (credor Moura Leite) com plano pela regra do credor, rateio e forma de pagamento.",
       "nao": "Mútuo: só a ND, sem título no Sienge.",
       "id": "e7",
       "naoPara": "e9"
      },
      {
       "tipo": "integracao",
       "texto": "Anexa o PDF da ND no título criado."
      },
      {
       "tipo": "sistema",
       "texto": "Grava o histórico das NDs com os arquivos; título que falhou é refeito com o mesmo número."
      },
      {
       "tipo": "fim",
       "texto": "NDs emitidas e, no acerto, títulos criados; o pop-up some quando as duas operações do mês têm ND."
      }
     ],
     "automacoes": [
      "Pop-up 'mutuo-acerto' no login a partir de 3 dias úteis antes do dia do acerto"
     ],
     "documentos": [
      "Nota de Débito (Excel do modelo oficial)",
      "Nota de Débito (PDF)"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Só executa com a permissão de editar o Mútuo e depois de consultar.",
      "Sem ler as Configurações (plano por credor), não cria títulos."
     ],
     "origem": [
      "js/financeiro/mutuo.js: consultar",
      "js/financeiro/mutuo.js: proximaNd",
      "js/financeiro/mutuo.js: montarXlsx",
      "js/financeiro/mutuo.js: montarPdf",
      "js/financeiro/mutuo.js: executar",
      "js/financeiro/mutuo.js: criarTitulo",
      "js/financeiro/mutuo-aviso.js"
     ],
     "ligacoes": [
      {
       "para": "caixa-e-banco.configurar-mutuo",
       "tipo": "depende",
       "texto": "Plano por credor e estrutura de empresas vêm da configuração do Mútuo."
      },
      {
       "para": "contas-a-pagar.consultar-conferir-titulos",
       "tipo": "dispara",
       "texto": "O título do acerto de despesa criado no Sienge entra para pagamento."
      },
      {
       "para": "seguranca.alertas-automaticos",
       "tipo": "compartilha",
       "texto": "O pop-up do acerto do mútuo pode ser desligado nos Alertas automáticos."
      }
     ]
    },
    {
     "id": "caixa-e-banco.configurar-mutuo",
     "nome": "Configurar o Mútuo",
     "objetivo": "Definir o plano financeiro do título por credor da despesa e a estrutura de empresas e centros de custo do acerto.",
     "gatilho": "manual",
     "onde": "Financeiro > Caixa e Banco > Mútuo > Configurações",
     "quem": "Perfil com Caixa e Banco > Mútuo > Editar",
     "etapas": [
      {
       "tipo": "integracao",
       "texto": "Carrega do Sienge os planos financeiros e os credores."
      },
      {
       "tipo": "operador",
       "texto": "Cria, altera ou exclui regras: credor da despesa → plano financeiro do título."
      },
      {
       "tipo": "operador",
       "texto": "Na estrutura, cadastra empresas e centros de custo que entram no acerto."
      },
      {
       "tipo": "sistema",
       "texto": "Grava regras e estrutura no banco do Integra."
      },
      {
       "tipo": "fim",
       "texto": "Próximo acerto usa as regras gravadas."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "js/financeiro/mutuo.js: initConfig",
      "js/financeiro/mutuo.js: salvarRegra",
      "js/financeiro/mutuo.js: salvarEstrutura"
     ]
    }
   ]
  },
  {
   "id": "parceiros-e-socios",
   "nome": "Parceiros e sócios",
   "icone": "👥",
   "resumo": "Monta a prestação de contas das parcerias e sociedades, gera os títulos de distribuição e publica no portal do parceiro.",
   "processos": [
    {
     "id": "parceiros-e-socios.montar-prestacao",
     "nome": "Montar a prestação de contas da parceria",
     "objetivo": "Apurar, por obra e conta do DFC, a parte do parceiro no caixa do mês e o valor a distribuir.",
     "gatilho": "manual",
     "onde": "Parceiros e sócios > Gestão interna > Nova prestação",
     "quem": "Perfil com acesso a Nova prestação",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe a parceria (empresa), os centros de custo e a competência."
      },
      {
       "tipo": "integracao",
       "texto": "Busca no Sienge os movimentos de caixa e banco do período e os planos financeiros."
      },
      {
       "tipo": "sistema",
       "texto": "Aplica a visão DFC padrão e a Parametrização de Parceiro: % do parceiro por obra e conta, contas fora da parceria."
      },
      {
       "tipo": "integracao",
       "texto": "Rastreia guias de impostos, emissões de distrato e retenções (mista e de saldo) no Sienge."
      },
      {
       "tipo": "integracao",
       "texto": "Lê o saldo das contas da parceria e a data de repasse gravada."
      },
      {
       "tipo": "sistema",
       "texto": "Monta as abas Obras, Repasse, Saldo, Retenção e a conferência por grupo e conta."
      },
      {
       "tipo": "integracao",
       "texto": "Carrega os painéis de Vendas, Estoque, Carteira e Inadimplência da parceria."
      },
      {
       "tipo": "operador",
       "texto": "Confere, marca retenções e define a data do repasse."
      },
      {
       "tipo": "fim",
       "texto": "Prestação apurada na tela, pronta para PDF, títulos e portal."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Usuário só vê as parcerias/empresas permitidas para ele."
     ],
     "origem": [
      "js/financeiro/prestacao-contas.js: load",
      "js/financeiro/prestacao-contas.js: montarConferencia",
      "js/financeiro/prestacao-contas.js: rastrearGuias",
      "js/financeiro/prestacao-contas.js: carregarSaldoParceria",
      "js/financeiro/prestacao-contas.js: carregarPaineis"
     ],
     "ligacoes": [
      {
       "para": "parceiros-e-socios.configurar-parceria",
       "tipo": "depende",
       "texto": "Aplica % por obra, contas da parceria e sócios da Parametrização de Parceiro."
      },
      {
       "para": "configuracoes-gerais.configurar-plano-financeiro",
       "tipo": "depende",
       "texto": "Usa a visão DFC padrão do plano financeiro."
      },
      {
       "para": "caixa-e-banco.montar-dfc-realizado",
       "tipo": "compartilha",
       "texto": "Parte do mesmo caixa realizado por grupo da visão DFC."
      },
      {
       "para": "parceiros-e-socios.gerar-relatorio-prestacao",
       "tipo": "dispara",
       "texto": "A prestação apurada é a base do PDF e da planilha."
      },
      {
       "para": "parceiros-e-socios.gerar-titulos-distribuicao",
       "tipo": "dispara",
       "texto": "O valor a distribuir vira os títulos de distribuição."
      },
      {
       "para": "parceiros-e-socios.publicar-portal",
       "tipo": "dispara",
       "texto": "A prestação apurada é publicada no portal do parceiro."
      }
     ]
    },
    {
     "id": "parceiros-e-socios.gerar-relatorio-prestacao",
     "nome": "Gerar o relatório da prestação de contas",
     "objetivo": "Produzir o PDF (e o Excel) da prestação para o parceiro, com capa, resumo, vendas, estoque e carteira.",
     "gatilho": "manual",
     "onde": "Parceiros e sócios > Gestão interna > Nova prestação > Baixar PDF / Exportar",
     "quem": "Perfil com acesso a Nova prestação",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Com a prestação apurada, clica em Baixar PDF ou Exportar."
      },
      {
       "tipo": "sistema",
       "texto": "Coleta os dados apurados e os painéis de vendas, estoque e carteira da parceria."
      },
      {
       "tipo": "documento",
       "texto": "Desenha o PDF: capa, resumo por período, sócios, gráfico mensal, aging, situação da carteira e estoque."
      },
      {
       "tipo": "documento",
       "texto": "Exporta a prestação em planilha (folhas Resumo, Vendas, Estoque, Carteira)."
      },
      {
       "tipo": "fim",
       "texto": "PDF e planilha da prestação baixados no computador."
      }
     ],
     "automacoes": [],
     "documentos": [
      "PDF da prestação de contas",
      "Planilha da prestação"
     ],
     "integracoes": [],
     "travas": [],
     "origem": [
      "js/financeiro/prestacao-contas.js: baixarPdf",
      "js/financeiro/prestacao-contas.js: baixarPrestacao",
      "js/financeiro/prestacao-contas.js: exportar"
     ],
     "ligacoes": [
      {
       "para": "parceiros-e-socios.montar-prestacao",
       "tipo": "depende",
       "texto": "Só gera com a prestação apurada na tela."
      }
     ]
    },
    {
     "id": "parceiros-e-socios.gerar-titulos-distribuicao",
     "nome": "Gerar os títulos de distribuição no Sienge",
     "objetivo": "Criar um título a pagar por sócio ou parceiro com o valor a distribuir, vencimento na data do repasse.",
     "gatilho": "manual",
     "onde": "Parceiros e sócios > Gestão interna > Nova prestação > Títulos",
     "quem": "Permissão de gerar títulos da prestação (Nova prestação · títulos · editar)",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Monta um título por sócio/parceiro com credor, centro de custo, plano, documento e conta da Parametrização."
      },
      {
       "tipo": "integracao",
       "texto": "Confere no Sienge e no registro do Integra se o título do mês já existe."
      },
      {
       "tipo": "decisao",
       "texto": "O título já foi criado?",
       "sim": "Mostra como criado e pede confirmação para liberar e refazer.",
       "nao": "Segue para criar."
      },
      {
       "tipo": "operador",
       "texto": "Confirma a criação dos títulos com o vencimento."
      },
      {
       "tipo": "documento",
       "texto": "Gera o PDF da prestação para anexar."
      },
      {
       "tipo": "integracao",
       "texto": "Cria o título a pagar no Sienge (departamento Tesouraria), grava forma de pagamento e anexa o PDF."
      },
      {
       "tipo": "sistema",
       "texto": "Registra no Integra cada título criado (número, valor, quem, quando)."
      },
      {
       "tipo": "fim",
       "texto": "Títulos de distribuição no Sienge, sem duplicar."
      }
     ],
     "automacoes": [],
     "documentos": [
      "PDF da prestação anexado ao título"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Só com a permissão de gerar títulos.",
      "O registro do Integra evita criar o mesmo título duas vezes."
     ],
     "origem": [
      "js/financeiro/prestacao-contas.js: montarTitulos",
      "js/financeiro/prestacao-contas.js: executarTitulos",
      "js/financeiro/prestacao-contas.js: criarTituloDistribuicao",
      "js/financeiro/prestacao-contas.js: anexarPdfTitulo",
      "js/financeiro/prestacao-contas.js: gravarRegistroTitulos"
     ],
     "ligacoes": [
      {
       "para": "parceiros-e-socios.configurar-parceria",
       "tipo": "depende",
       "texto": "Credor, centro de custo, plano e documento vêm da Parametrização."
      },
      {
       "para": "caixa-e-banco.estimar-repasse-parceiros",
       "tipo": "compartilha",
       "texto": "A estimativa do caixa lê o registro dos títulos de distribuição criados."
      },
      {
       "para": "contas-a-pagar.consultar-conferir-titulos",
       "tipo": "dispara",
       "texto": "O título criado entra no Gerar Pagamento para ser pago na data do repasse."
      }
     ]
    },
    {
     "id": "parceiros-e-socios.publicar-portal",
     "nome": "Publicar a prestação no portal do parceiro",
     "objetivo": "Disponibilizar o PDF da prestação e o DFC no app do parceiro.",
     "gatilho": "manual",
     "onde": "Parceiros e sócios > Gestão interna > Nova prestação > Publicar no portal",
     "quem": "Perfil com permissão de publicar na pasta 05 do portal",
     "etapas": [
      {
       "tipo": "decisao",
       "texto": "Uma empresa e ao menos um centro de custo escolhidos, e empresa cadastrada em parcerias?",
       "sim": "Segue para publicar.",
       "nao": "Avisa o que falta.",
       "id": "e1",
       "naoPara": "__fim"
      },
      {
       "tipo": "documento",
       "texto": "Gera o PDF com os painéis completos."
      },
      {
       "tipo": "sistema",
       "texto": "Grava o PDF na pasta 05 do portal da parceria."
      },
      {
       "tipo": "sistema",
       "texto": "Grava o DFC do mês para o app do parceiro."
      },
      {
       "tipo": "fim",
       "texto": "Prestação visível no portal e no app do parceiro."
      }
     ],
     "automacoes": [],
     "documentos": [
      "PDF da prestação (pasta 05 do portal)"
     ],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "O banco recusa quem não tem permissão de publicar na pasta 05."
     ],
     "origem": [
      "js/financeiro/prestacao-contas.js: publicarNoPortal",
      "js/financeiro/prestacao-contas.js: publicarDfcApp"
     ],
     "ligacoes": [
      {
       "para": "parceiros-e-socios.configurar-parceria",
       "tipo": "depende",
       "texto": "Só publica para empresa cadastrada em parcerias, com acesso ao portal liberado."
      },
      {
       "para": "parceiros-e-socios.relatorios-parceiro-agendados",
       "tipo": "compartilha",
       "texto": "O portal/app do parceiro é o mesmo de onde saem os relatórios agendados."
      }
     ]
    },
    {
     "id": "parceiros-e-socios.configurar-parceria",
     "nome": "Configurar a parceria (Parametrização de Parceiro)",
     "objetivo": "Cadastrar quem é o parceiro, o tipo (parceria, sociedade, mista), obras, rateio por conta do DFC, quem recebe e em que dia.",
     "gatilho": "manual",
     "onde": "Parceiros e sócios > Gestão interna > Configurações",
     "quem": "Perfil com acesso às Configurações da prestação; acessos do portal só ADMINISTRADOR grava",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Cria a parceria: parceiro, empresa e tipo da prestação."
      },
      {
       "tipo": "operador",
       "texto": "Inclui obras e centros de custo (Moura Leite e parceiro) e o % terrenista de cada obra."
      },
      {
       "tipo": "operador",
       "texto": "Na matriz DFC, liga ou desliga grupos e contas que entram na parceria (pode copiar de outra obra)."
      },
      {
       "tipo": "operador",
       "texto": "Cadastra sócios/credores, % de cada um, holdings, planos e documento do título."
      },
      {
       "tipo": "integracao",
       "texto": "Busca no Sienge o credor e as contas bancárias de cada sócio."
      },
      {
       "tipo": "operador",
       "texto": "Define o dia do pagamento (dia fixo ou dias úteis após o fechamento)."
      },
      {
       "tipo": "operador",
       "texto": "No passo Portal do parceiro, libera e-mails e o que a parceria vê no app."
      },
      {
       "tipo": "sistema",
       "texto": "Mostra as pendências de cada passo e grava a lista de parcerias no banco."
      },
      {
       "tipo": "fim",
       "texto": "Parceria parametrizada; usada na prestação, no Gerar Pagamento e no caixa."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Trocar o tipo pede confirmação quando já há pessoas ou obras.",
      "Liberar acesso ao portal: só ADMINISTRADOR, com auditoria."
     ],
     "origem": [
      "js/financeiro/parametrizacao-parceiro.js: init",
      "js/financeiro/parametrizacao-parceiro.js: toggleNA",
      "js/financeiro/parametrizacao-parceiro.js: fetchCreditorBanks",
      "js/financeiro/parametrizacao-parceiro.js: persist",
      "js/financeiro/portal-acessos-config.js"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.configurar-centros-custo",
       "tipo": "compartilha",
       "texto": "% de parceria e conta de parceria também ficam no cadastro do centro de custo."
      },
      {
       "para": "caixa-e-banco.estimar-repasse-parceiros",
       "tipo": "compartilha",
       "texto": "A estimativa diária de repasse usa % por obra, contas e dia de pagamento da parceria."
      }
     ]
    },
    {
     "id": "parceiros-e-socios.relatorios-parceiro-agendados",
     "nome": "Enviar os relatórios agendados do parceiro",
     "objetivo": "Enviar por e-mail, no dia do mês escolhido, os relatórios do portal (unidades, a receber por mês, despesas) da parceria.",
     "gatilho": "rotina",
     "onde": "Integra no celular > Parceiros > Relatórios (agendar); envio automático",
     "quem": "Parceiro ou usuário interno com acesso à parceria agenda; sistema envia",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "No app, escolhe o relatório, formato, visão, dia (1 a 28) e até 5 e-mails, e agenda."
      },
      {
       "tipo": "sistema",
       "texto": "Grava o agendamento (até 20 por parceria)."
      },
      {
       "tipo": "automacao",
       "texto": "Todo dia às 7h33 a rotina lê os agendamentos do dia que ainda não saíram no mês."
      },
      {
       "tipo": "integracao",
       "texto": "Lê no banco e no Sienge os dados da parceria (só agregados; cliente e CPF mascarados)."
      },
      {
       "tipo": "documento",
       "texto": "Gera o relatório em planilha ou PDF, respeitando o que o parceiro não pode ver."
      },
      {
       "tipo": "envio",
       "texto": "Envia o e-mail com o anexo e marca o mês como enviado."
      },
      {
       "tipo": "fim",
       "texto": "Relatório entregue; falhas ficam registradas no agendamento."
      }
     ],
     "automacoes": [
      "/api/parceiro?acao=rel-rotina: todo dia às 7h33"
     ],
     "documentos": [
      "Relatório de unidades (planilha)",
      "A receber por mês (planilha ou PDF)",
      "Despesas pagas (planilha ou PDF)"
     ],
     "integracoes": [
      "Sienge",
      "Supabase",
      "Microsoft/Outlook"
     ],
     "travas": [
      "Só a parceria liberada para o usuário.",
      "Relatórios ocultos para a parceria não saem.",
      "Só quem agendou ou o administrador exclui."
     ],
     "origem": [
      "api/_lib/parceiro.js: rotinaRelatorios",
      "api/_lib/parceiro.js: rel-agendar",
      "lib/parceiro-relatorios.js",
      "vistoria-app/parceiros.js"
     ],
     "ligacoes": [
      {
       "para": "parceiros-e-socios.configurar-parceria",
       "tipo": "depende",
       "texto": "Só envia o que a parceria liberou para o portal."
      }
     ]
    }
   ]
  },
  {
   "id": "gerencial",
   "nome": "Gerencial",
   "icone": "📊",
   "resumo": "Visões gerenciais da carteira de recebíveis e da prestação de contas das SPEs da Ellenco.",
   "processos": [
    {
     "id": "gerencial.calcular-carteira-recebiveis",
     "nome": "Calcular a carteira de recebíveis (rotina diária)",
     "objetivo": "Gravar todo dia a posição da carteira de contratos por centro de custo, sem apagar a anterior se a rodada falhar.",
     "gatilho": "rotina",
     "onde": "Automático; ADMINISTRADOR PRINCIPAL pode refazer em Carteira de recebíveis > Recalcular",
     "quem": "Sistema; ADMINISTRADOR PRINCIPAL refaz",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "Às 9h10 começa a rodada; 9h40 e 10h10 retomam de onde parou."
      },
      {
       "tipo": "integracao",
       "texto": "Para cada centro de custo com lotes no estoque, lê no Sienge o saldo devedor dos clientes a valor presente."
      },
      {
       "tipo": "sistema",
       "texto": "Calcula só agregados (principal e juros de curto e longo prazo, vencido, contratos) por centro."
      },
      {
       "tipo": "decisao",
       "texto": "Um centro falhou 3 vezes?",
       "sim": "Pula o centro e registra.",
       "nao": "Segue para o próximo."
      },
      {
       "tipo": "sistema",
       "texto": "Ao fim, troca a posição gravada e o resumo geral de uma vez."
      },
      {
       "tipo": "fim",
       "texto": "Carteira do dia disponível para as telas e o Mapa societário."
      }
     ],
     "automacoes": [
      "/api/carteira-rotina: 9h10 e 9h40",
      "/api/carteira-rotina?seg=1: 10h10"
     ],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Rodada pela metade nunca apaga a posição anterior.",
      "Trava contra duas rodadas ao mesmo tempo."
     ],
     "origem": [
      "api/_lib/carteira-rotina.js",
      "lib/carteira-core.js"
     ],
     "ligacoes": [
      {
       "para": "comercial.fechar-posicao-de-estoque",
       "tipo": "depende",
       "texto": "Só calcula centros de custo com lotes na posição de estoque."
      },
      {
       "para": "gerencial.consultar-carteira-recebiveis",
       "tipo": "dispara",
       "texto": "A posição gravada é a que a tela de carteira mostra."
      },
      {
       "para": "contabil.mapa-societario-carteira",
       "tipo": "dispara",
       "texto": "O mapa societário lê a carteira do dia gravada pela rotina."
      },
      {
       "para": "seguranca.saude-rotinas",
       "tipo": "compartilha",
       "texto": "A rodada é acompanhada no monitor de saúde das rotinas."
      }
     ]
    },
    {
     "id": "gerencial.consultar-carteira-recebiveis",
     "nome": "Consultar a carteira de recebíveis",
     "objetivo": "Ver o total a receber, vencido, inadimplência e recebido por mês, por empresa e centro de custo.",
     "gatilho": "manual",
     "onde": "Gerencial > Carteira de recebíveis",
     "quem": "Perfil com acesso a Carteira de recebíveis",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Lê os agregados gravados pela rotina (resumo e por centro de custo)."
      },
      {
       "tipo": "operador",
       "texto": "Escolhe a métrica (valor futuro ou presente) e a visão por empresa."
      },
      {
       "tipo": "sistema",
       "texto": "Mostra cartões, a receber por ano, por empresa, vencido por atraso (interno e jurídico), recebido e distratos por mês."
      },
      {
       "tipo": "documento",
       "texto": "Exporta o Excel mês a mês."
      },
      {
       "tipo": "decisao",
       "texto": "É ADMINISTRADOR PRINCIPAL e quer refazer o dia?",
       "sim": "Recalcula agora em partes de cerca de 40 s.",
       "nao": "Fica com a posição da rotina."
      },
      {
       "tipo": "fim",
       "texto": "Carteira consultada."
      }
     ],
     "automacoes": [
      "Dados da rotina /api/carteira-rotina (9h10 a 10h10)"
     ],
     "documentos": [
      "Excel da carteira mês a mês"
     ],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Sem posição calculada, a tela avisa para aguardar a rotina."
     ],
     "origem": [
      "js/financeiro/carteira-recebiveis.js: Recebiveis.render",
      "js/financeiro/carteira-recebiveis.js: Recebiveis.recalcular"
     ],
     "ligacoes": [
      {
       "para": "gerencial.calcular-carteira-recebiveis",
       "tipo": "depende",
       "texto": "Lê os agregados gravados pela rotina diária."
      }
     ]
    },
    {
     "id": "gerencial.prestacao-ellenco-importar",
     "nome": "Importar as despesas pagas das SPEs da Ellenco",
     "objetivo": "Ler os PDFs de despesas pagas de cada empresa com Gestão Ellenco e montar a matriz de credores por mês.",
     "gatilho": "manual",
     "onde": "Gerencial > Prestação contas Ellenco",
     "quem": "Perfil com acesso a Prestação contas Ellenco",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe as empresas (só as com Gestão Ellenco no cadastro de Empresas)."
      },
      {
       "tipo": "operador",
       "texto": "Envia os PDFs do período (ou usa os da pasta do servidor)."
      },
      {
       "tipo": "sistema",
       "texto": "Extrai o texto do PDF, o período, o saldo total e as linhas de despesa; limpa ruídos e duplicados."
      },
      {
       "tipo": "decisao",
       "texto": "As despesas lidas batem com o saldo do PDF?",
       "sim": "Aceita o período.",
       "nao": "Marca o arquivo como suspeito para conferência."
      },
      {
       "tipo": "sistema",
       "texto": "Grava o PDF no armazenamento e o período com as despesas no banco."
      },
      {
       "tipo": "sistema",
       "texto": "Classifica credores em categorias (parte relacionada, prefeitura, bancário, jurídico, obra…)."
      },
      {
       "tipo": "sistema",
       "texto": "Gera alertas: parte relacionada, lançamento repetido e valor acima da mediana do credor."
      },
      {
       "tipo": "fim",
       "texto": "Matriz credor × mês pronta para avaliação."
      }
     ],
     "automacoes": [],
     "documentos": [
      "PDF de despesas pagas por empresa/período"
     ],
     "integracoes": [
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "js/financeiro/participacoes.js: onUpload",
      "js/financeiro/participacoes.js: parseExpenseLines",
      "js/financeiro/participacoes.js: savePeriodToFirebase",
      "js/financeiro/participacoes.js: alerts"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.configurar-empresas",
       "tipo": "depende",
       "texto": "Só lista empresas marcadas como Gestão Ellenco."
      },
      {
       "para": "gerencial.prestacao-ellenco-avaliar",
       "tipo": "dispara",
       "texto": "A matriz credor × mês fica pronta para a avaliação."
      }
     ]
    },
    {
     "id": "gerencial.prestacao-ellenco-avaliar",
     "nome": "Avaliar e apresentar a prestação da Ellenco",
     "objetivo": "Marcar dúvidas por credor, classificar na categoria Moura Leite e gerar Excel e apresentação.",
     "gatilho": "manual",
     "onde": "Gerencial > Prestação contas Ellenco > Matriz / Categorias / Painel",
     "quem": "Perfil com acesso a Prestação contas Ellenco",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Abre o detalhe de um credor na matriz e marca avaliação ou dúvida."
      },
      {
       "tipo": "operador",
       "texto": "Escolhe a categoria Moura Leite do credor (plano financeiro)."
      },
      {
       "tipo": "operador",
       "texto": "Marca credores para o painel do sócio e tira meses do Excel."
      },
      {
       "tipo": "sistema",
       "texto": "Grava categorias e painel no banco do Integra."
      },
      {
       "tipo": "documento",
       "texto": "Gera o Excel (participações e lançamentos)."
      },
      {
       "tipo": "documento",
       "texto": "Gera a apresentação PowerPoint com os slides de avaliação."
      },
      {
       "tipo": "fim",
       "texto": "Prestação da Ellenco avaliada e exportada."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Excel da prestação Ellenco",
      "Apresentação PowerPoint"
     ],
     "integracoes": [
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "js/financeiro/participacoes.js: setAvaliar",
      "js/financeiro/participacoes.js: gravarCatMl",
      "js/financeiro/participacoes.js: gravarPainel",
      "js/financeiro/participacoes.js: exportExcel",
      "js/financeiro/participacoes.js: exportPpt"
     ],
     "ligacoes": [
      {
       "para": "gerencial.prestacao-ellenco-importar",
       "tipo": "depende",
       "texto": "Avalia a matriz montada na importação dos PDFs."
      },
      {
       "para": "configuracoes-gerais.configurar-plano-financeiro",
       "tipo": "depende",
       "texto": "A categoria Moura Leite do credor é um plano financeiro."
      }
     ]
    }
   ]
  },
  {
   "id": "contabil",
   "nome": "Contábil",
   "icone": "📒",
   "resumo": "Monta DRE e Balanço pelo balancete do Sienge, mantém o organograma societário e lança a equivalência patrimonial.",
   "processos": [
    {
     "id": "contabil.dre-balanco",
     "nome": "Montar o DRE e o Balanço das empresas",
     "objetivo": "Ver o resultado e o balanço de cada empresa gerida, mês a mês ou acumulado, a partir do balancete do Sienge.",
     "gatilho": "manual",
     "onde": "Contábil > DRE e Balanço",
     "quem": "Perfil com acesso a DRE e Balanço",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe as empresas (geridas pelo grupo), o mês e a visão (DRE ou Balanço, mês ou acumulado)."
      },
      {
       "tipo": "integracao",
       "texto": "Busca no Sienge o balancete de verificação de cada empresa por período."
      },
      {
       "tipo": "sistema",
       "texto": "Monta a árvore de contas, classifica por grupo do DRE e soma subtotais."
      },
      {
       "tipo": "sistema",
       "texto": "Calcula a equivalência patrimonial de cada empresa pelo % de participação."
      },
      {
       "tipo": "operador",
       "texto": "Abre contas, liga 'só o período' e a escala em milhar."
      },
      {
       "tipo": "documento",
       "texto": "Exporta o DRE em Excel, uma aba por empresa."
      },
      {
       "tipo": "fim",
       "texto": "DRE e Balanço consultados; só leitura."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Excel do DRE (uma aba por empresa)"
     ],
     "integracoes": [
      "Sienge"
     ],
     "travas": [
      "Só empresas marcadas como geridas pelo grupo."
     ],
     "origem": [
      "js/contabil/contabil.js: buscar",
      "js/contabil/contabil.js: montarDre",
      "js/contabil/contabil.js: exportarExcel"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.configurar-empresas",
       "tipo": "depende",
       "texto": "Só entram empresas geridas pelo grupo."
      },
      {
       "para": "contabil.organograma-societario",
       "tipo": "depende",
       "texto": "A equivalência mostrada usa o % de participação do organograma."
      },
      {
       "para": "contabil.lancar-equivalencia",
       "tipo": "compartilha",
       "texto": "Os dois calculam equivalência pelo balancete das participadas."
      }
     ]
    },
    {
     "id": "contabil.organograma-societario",
     "nome": "Manter o organograma societário",
     "objetivo": "Desenhar sócios, holdings e SPEs com os percentuais de participação e guardar a foto de cada mês.",
     "gatilho": "manual",
     "onde": "Contábil > Organograma Societário",
     "quem": "Perfil com acesso ao Organograma Societário",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Carrega o organograma gravado e sincroniza as caixas com o cadastro de Empresas."
      },
      {
       "tipo": "operador",
       "texto": "Cria caixas, liga controladora a participada e informa o %."
      },
      {
       "tipo": "operador",
       "texto": "Usa 'Vincular parametrização' para trazer as ligações da Parametrização de Parceiro e das contas de equivalência."
      },
      {
       "tipo": "sistema",
       "texto": "Junta caixas repetidas da mesma empresa e organiza o desenho."
      },
      {
       "tipo": "sistema",
       "texto": "Grava o organograma e regrava a posição do mês corrente."
      },
      {
       "tipo": "decisao",
       "texto": "Virou o mês?",
       "sim": "A posição do mês anterior fica congelada.",
       "nao": "Continua regravando o mês corrente."
      },
      {
       "tipo": "operador",
       "texto": "Pode abrir uma posição antiga só para leitura, com as caixas que entraram naquele mês."
      },
      {
       "tipo": "fim",
       "texto": "Organograma atualizado e histórico mensal guardado."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Posição antiga é só leitura."
     ],
     "origem": [
      "js/contabil/societario.js: load",
      "js/contabil/societario.js: aplicarVinculosConfig",
      "js/contabil/societario.js: persist",
      "js/contabil/societario.js: gravarPosicaoMes"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.configurar-empresas",
       "tipo": "depende",
       "texto": "As caixas são sincronizadas com o cadastro de Empresas."
      },
      {
       "para": "parceiros-e-socios.configurar-parceria",
       "tipo": "depende",
       "texto": "Vincular parametrização traz as ligações da Parametrização de Parceiro."
      },
      {
       "para": "contabil.lancar-equivalencia",
       "tipo": "compartilha",
       "texto": "Os vínculos das contas de equivalência são espelhados no organograma."
      }
     ]
    },
    {
     "id": "contabil.mapa-societario-carteira",
     "nome": "Consultar o mapa societário da carteira",
     "objetivo": "Ver a carteira de recebíveis por centro de custo dividida em principal e juros de curto e longo prazo.",
     "gatilho": "manual",
     "onde": "Contábil > Mapa societário (carteira)",
     "quem": "Perfil com acesso ao Mapa societário (carteira)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Abre o Mapa societário (carteira)."
      },
      {
       "tipo": "sistema",
       "texto": "Lê os agregados gravados pela rotina da carteira."
      },
      {
       "tipo": "decisao",
       "texto": "A carteira já foi calculada?",
       "sim": "Mostra por centro de custo: principal CP/LP, juros CP/LP, vencido, contratos e total.",
       "nao": "Avisa que a rotina roda às 9h10.",
       "id": "e3",
       "naoPara": "__fim"
      },
      {
       "tipo": "documento",
       "texto": "Exporta a tabela em Excel."
      },
      {
       "tipo": "fim",
       "texto": "Mapa consultado; só leitura."
      }
     ],
     "automacoes": [
      "Dados da rotina /api/carteira-rotina (9h10 a 10h10)"
     ],
     "documentos": [
      "Excel do mapa societário"
     ],
     "integracoes": [
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "js/financeiro/carteira-recebiveis.js: Societaria.init"
     ],
     "ligacoes": [
      {
       "para": "gerencial.calcular-carteira-recebiveis",
       "tipo": "depende",
       "texto": "Lê os agregados gravados pela rotina da carteira."
      },
      {
       "para": "gerencial.consultar-carteira-recebiveis",
       "tipo": "compartilha",
       "texto": "Mesma base e mesma tela da carteira de recebíveis."
      }
     ]
    },
    {
     "id": "contabil.lancar-equivalencia",
     "nome": "Lançar a equivalência patrimonial no Sienge",
     "objetivo": "Calcular o resultado de equivalência de cada participação e lançar na contabilidade do Sienge, sem duplicar.",
     "gatilho": "manual",
     "onde": "Contábil > Configurações > Equivalência patrimonial",
     "quem": "Perfil com permissão de lançar equivalência",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe a empresa e confere ou gera as contas de equivalência no plano contábil."
      },
      {
       "tipo": "operador",
       "texto": "Liga cada conta à participada (vínculos espelhados no organograma)."
      },
      {
       "tipo": "integracao",
       "texto": "Lê no Sienge o balancete das participadas e calcula o valor pelo % de participação, mês a mês, na ordem da cadeia."
      },
      {
       "tipo": "integracao",
       "texto": "Confere no Sienge os lançamentos já existentes e o balanço do período."
      },
      {
       "tipo": "decisao",
       "texto": "O lançamento do mês já existe?",
       "sim": "Não lança de novo e mostra como feito.",
       "nao": "Inclui no lote a lançar."
      },
      {
       "tipo": "integracao",
       "texto": "Envia o lote contábil (ou lançamento a lançamento) ao Sienge."
      },
      {
       "tipo": "sistema",
       "texto": "Grava o que foi lançado e registra na auditoria."
      },
      {
       "tipo": "fim",
       "texto": "Equivalência lançada no Sienge e marcada no Integra."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Só quem tem a permissão de lançar.",
      "Conferência de conflito evita lançamento duplicado."
     ],
     "origem": [
      "js/contabil/contabil-equiv.js: gerarContas",
      "js/contabil/contabil-equiv.js: montarPlano",
      "js/contabil/contabil-equiv.js: enviar",
      "js/contabil/contabil-equiv.js: auditar"
     ],
     "ligacoes": [
      {
       "para": "contabil.organograma-societario",
       "tipo": "depende",
       "texto": "O percentual de cada participação sai do organograma."
      },
      {
       "para": "seguranca.auditoria-sistema",
       "tipo": "compartilha",
       "texto": "O lançamento enviado ao Sienge é registrado na auditoria."
      }
     ]
    },
    {
     "id": "contabil.configurar-depara",
     "nome": "Configurar o de-para do plano financeiro para o contábil",
     "objetivo": "Ligar cada plano financeiro à conta contábil, por empresa, parceiro e centro de custo.",
     "gatilho": "manual",
     "onde": "Contábil > Configurações > Parametrização de parceiros",
     "quem": "Perfil com permissão de editar Contábil > Configurações",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe a empresa, o parceiro e o centro de custo."
      },
      {
       "tipo": "integracao",
       "texto": "Carrega do Sienge o plano contábil e os planos financeiros de resultado da empresa."
      },
      {
       "tipo": "operador",
       "texto": "Digita a conta (código, reduzida ou nome) para cada plano; o sistema sugere."
      },
      {
       "tipo": "sistema",
       "texto": "Grava cada linha automaticamente."
      },
      {
       "tipo": "fim",
       "texto": "De-para salvo por empresa e parceiro."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Só quem pode editar."
     ],
     "origem": [
      "js/contabil/contabil-depara.js: carregarContas",
      "js/contabil/contabil-depara.js: salvar"
     ],
     "ligacoes": [
      {
       "para": "parceiros-e-socios.configurar-parceria",
       "tipo": "depende",
       "texto": "O de-para é feito por empresa e parceiro cadastrados."
      }
     ],
     "pendencia": "O de-para é gravado, mas nenhuma outra rotina do sistema o lê ainda; aguarda definição de uso."
    }
   ]
  },
  {
   "id": "orcamento-e-orion",
   "nome": "Orçamento e Órion",
   "icone": "📐",
   "resumo": "Monta orçamento e forecast, acompanha orçado × realizado e reúne as telas vindas do ML Órion (dashboards, DFC, balanço, book e o novo ciclo de orçamento).",
   "processos": [
    {
     "id": "orcamento-e-orion.novo-orcamento-empreendimento",
     "nome": "Montar o orçamento de receitas do empreendimento",
     "objetivo": "Projetar vendas, distratos e recebimentos de um empreendimento por ano, a partir do estoque e das tabelas vigentes.",
     "gatilho": "manual",
     "onde": "Orçamento > Novo orçamento",
     "quem": "Perfil com acesso a Novo orçamento",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Na lista, adiciona um orçamento: empresa, centro de custo e anos (padrão: próximos 4)."
      },
      {
       "tipo": "integracao",
       "texto": "Lê o estoque de lotes, os contratos de venda do Sienge e as tabelas vigentes do empreendimento."
      },
      {
       "tipo": "operador",
       "texto": "Na aba Kardex, distribui as vendas por mês (pode colar do Excel ou aplicar a grade)."
      },
      {
       "tipo": "operador",
       "texto": "Informa distratos e as condições de venda (ticket médio, comissão)."
      },
      {
       "tipo": "operador",
       "texto": "Escolhe os planos de pagamento e a distribuição entre eles."
      },
      {
       "tipo": "integracao",
       "texto": "Busca os índices (IPCA, IGP-M, INCC) no Banco Central para corrigir as parcelas."
      },
      {
       "tipo": "sistema",
       "texto": "Calcula o resultado: recebimentos por ano, saldo de estoque e vendas no caixa."
      },
      {
       "tipo": "sistema",
       "texto": "Grava o orçamento do empreendimento e das receitas no banco."
      },
      {
       "tipo": "fim",
       "texto": "Orçamento do empreendimento salvo e listado."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Banco Central",
      "Supabase"
     ],
     "travas": [
      "Venda limitada ao saldo do estoque."
     ],
     "origem": [
      "js/orcamento/orcamento-modulo.js: adicionar",
      "js/orcamento/orcamento-modulo.js: buscarTabelas",
      "js/orcamento/orcamento-modulo.js: lerRealizado",
      "js/orcamento/orcamento-modulo.js: salvarPlano"
     ],
     "ligacoes": [
      {
       "para": "comercial.cadastrar-tabela-vigente",
       "tipo": "depende",
       "texto": "Usa as tabelas vigentes do empreendimento para projetar recebimentos."
      },
      {
       "para": "comercial.fechar-posicao-de-estoque",
       "tipo": "depende",
       "texto": "Parte do estoque de lotes do empreendimento."
      },
      {
       "para": "configuracoes-gerais.configurar-indices-premissas",
       "tipo": "compartilha",
       "texto": "Usa os mesmos índices do Banco Central para corrigir as parcelas."
      },
      {
       "para": "orcamento-e-orion.carga-orion",
       "tipo": "compartilha",
       "texto": "A carga do Órion também importa orçamentos para as mesmas telas."
      }
     ]
    },
    {
     "id": "orcamento-e-orion.novo-forecast",
     "nome": "Ajustar o forecast do orçamento",
     "objetivo": "Revisar os meses que ainda não aconteceram; o forecast substitui esses meses do orçamento.",
     "gatilho": "manual",
     "onde": "Orçamento > Novo forecast",
     "quem": "Perfil com acesso a Novo forecast",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Carrega a base: V1 é a importação do DFC do orçamento (só leitura)."
      },
      {
       "tipo": "operador",
       "texto": "Escolhe a empresa e o período e cria uma nova versão (V2 em diante)."
      },
      {
       "tipo": "operador",
       "texto": "Edita os valores dos meses abertos por grupo e conta."
      },
      {
       "tipo": "sistema",
       "texto": "Recalcula impostos e a distribuição por centro de custo."
      },
      {
       "tipo": "sistema",
       "texto": "Grava a versão no navegador e no banco."
      },
      {
       "tipo": "fim",
       "texto": "Forecast salvo; versões podem ser excluídas."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "V1 não é editável.",
      "A distribuição gerada não soma a já lançada."
     ],
     "origem": [
      "js/orcamento/orcamento-forecast.js: novaVersao",
      "js/orcamento/orcamento-forecast.js: gravarMes",
      "js/orcamento/orcamento-forecast.js: salvarNuvem"
     ],
     "ligacoes": [
      {
       "para": "orcamento-e-orion.carga-orion",
       "tipo": "depende",
       "texto": "A versão V1 é a importação do DFC do orçamento."
      },
      {
       "para": "orcamento-e-orion.consultar-telas-gerenciais",
       "tipo": "dispara",
       "texto": "As versões de forecast são comparadas com o realizado nas telas gerenciais."
      }
     ]
    },
    {
     "id": "orcamento-e-orion.acompanhar-receitas",
     "nome": "Acompanhar receitas orçadas × recebidas",
     "objetivo": "Comparar o orçado de receitas com o recebido e a carteira do Sienge, por centro de custo e plano.",
     "gatilho": "manual",
     "onde": "Orçamento > Acompanhamento",
     "quem": "Perfil com acesso a Acompanhamento do orçamento",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Carrega o orçado (V2 do DFC 2027 ou a base antiga) e a classificação das receitas."
      },
      {
       "tipo": "operador",
       "texto": "Escolhe empresas e planos."
      },
      {
       "tipo": "integracao",
       "texto": "Lê no Sienge a carteira e o recebido de cada empresa."
      },
      {
       "tipo": "sistema",
       "texto": "Monta a árvore centro de custo › plano com orçado, forecast, recebido e % de participação."
      },
      {
       "tipo": "documento",
       "texto": "Exporta para Excel."
      },
      {
       "tipo": "fim",
       "texto": "Acompanhamento consultado; só leitura."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Excel do acompanhamento de receitas"
     ],
     "integracoes": [
      "Sienge"
     ],
     "travas": [],
     "origem": [
      "js/orcamento/orcamento.js: render",
      "js/orcamento/orcamento.js: fetchCarteiraCompany",
      "js/orcamento/orcamento.js: exportExcel"
     ],
     "ligacoes": [
      {
       "para": "orcamento-e-orion.carga-orion",
       "tipo": "depende",
       "texto": "O orçado é a V2 do DFC carregada (ou a base antiga)."
      },
      {
       "para": "gerencial.consultar-carteira-recebiveis",
       "tipo": "compartilha",
       "texto": "Os dois mostram a carteira a receber do Sienge por empresa."
      }
     ]
    },
    {
     "id": "orcamento-e-orion.acompanhamento-por-area",
     "nome": "Acompanhar o orçamento por área",
     "objetivo": "Mostrar orçado × realizado das despesas e receitas de cada área (grupos 04 e 05 da visão DFC) e analisar com IA.",
     "gatilho": "manual",
     "onde": "Orçamento > Acompanhamento por área",
     "quem": "Perfil com acesso ao Acompanhamento por área (vê só os departamentos permitidos)",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Lê orçamentos e forecasts do Órion, fechamento de meses e departamentos do orçamento."
      },
      {
       "tipo": "integracao",
       "texto": "Lê o realizado pela visão DFC (caixa e bancos do Sienge)."
      },
      {
       "tipo": "operador",
       "texto": "Filtra Orçado ou Forecast, período (YTD/YTG/FY), unidade e área."
      },
      {
       "tipo": "operador",
       "texto": "Abre o assistente e faz uma pergunta sobre o que está na tela."
      },
      {
       "tipo": "integracao",
       "texto": "O Claude analisa só os agregados da tela (começa no Haiku e sobe para Sonnet e Opus)."
      },
      {
       "tipo": "documento",
       "texto": "Quando pedido, gera o relatório da diretoria em PDF no navegador."
      },
      {
       "tipo": "fim",
       "texto": "Desvios por área analisados; nada é gravado."
      }
     ],
     "automacoes": [],
     "documentos": [
      "PDF do relatório para a diretoria"
     ],
     "integracoes": [
      "Sienge",
      "Claude",
      "Supabase"
     ],
     "travas": [
      "Assistente usa só números agregados, sem títulos, credores ou pessoas.",
      "Limite diário igual ao do Pergunte."
     ],
     "origem": [
      "js/orcamento/orcamento-area.js",
      "js/orcamento/orion-analise.js",
      "js/orcamento/orion-analise-ia.js",
      "api/_lib/pergunte-orcamento.js"
     ],
     "ligacoes": [
      {
       "para": "orcamento-e-orion.carga-orion",
       "tipo": "depende",
       "texto": "Lê orçamentos e forecasts importados do Órion."
      },
      {
       "para": "configuracoes-gerais.fechamento-departamentos-orcamento",
       "tipo": "depende",
       "texto": "Usa o fechamento de meses e os departamentos do orçamento."
      },
      {
       "para": "caixa-e-banco.montar-dfc-realizado",
       "tipo": "compartilha",
       "texto": "O realizado vem da mesma visão DFC de caixa e bancos."
      },
      {
       "para": "orcamento-e-orion.ciclos-e-controladoria",
       "tipo": "compartilha",
       "texto": "O PDF do relatório para a diretoria é guardado por área e mês no Painel da Controladoria."
      }
     ]
    },
    {
     "id": "orcamento-e-orion.carga-orion",
     "nome": "Carregar os dados do ML Órion",
     "objetivo": "Importar de uma vez premissas, departamentos, orçamentos, forecasts, viabilidades e obras do Órion, e os forecasts do SharePoint.",
     "gatilho": "manual",
     "onde": "Órion (transição) > Carga do Órion / Carga SharePoint",
     "quem": "Só ADMINISTRADOR",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe os arquivos .json da pasta de carga do Órion."
      },
      {
       "tipo": "sistema",
       "texto": "Mostra a prévia de cada tela (premissas, fechamento, departamentos, orçamentos, viabilidades, obras)."
      },
      {
       "tipo": "decisao",
       "texto": "Marcou 'substituir'?",
       "sim": "Troca o que já existe no Integra.",
       "nao": "Só inclui o que ainda não existe."
      },
      {
       "tipo": "sistema",
       "texto": "Importa tudo com as rotinas de cada tela (Importar tudo)."
      },
      {
       "tipo": "operador",
       "texto": "Na Carga SharePoint, escolhe a pasta do ano com as planilhas do relatório de forecast."
      },
      {
       "tipo": "sistema",
       "texto": "Lê as planilhas, mostra pendências de de-para e grava forecast de despesas e receitas (versão anterior fica 'Substituído')."
      },
      {
       "tipo": "fim",
       "texto": "Dados do Órion disponíveis nas telas do Integra."
      }
     ],
     "automacoes": [],
     "documentos": [
      ".json da carga do Órion",
      "Planilhas de forecast do SharePoint"
     ],
     "integracoes": [
      "Supabase",
      "SharePoint (pasta sincronizada)"
     ],
     "travas": [
      "Só administrador grava.",
      "Nada é apagado na recarga do SharePoint."
     ],
     "origem": [
      "js/orcamento/orion-carga.js: importarTudo",
      "js/orcamento/orion-carga-sharepoint.js"
     ],
     "ligacoes": [
      {
       "para": "viabilidade.importar-viabilidades-do-orion",
       "tipo": "compartilha",
       "texto": "A carga traz também as viabilidades do Órion pela mesma rotina de importação."
      },
      {
       "para": "configuracoes-gerais.fechamento-departamentos-orcamento",
       "tipo": "compartilha",
       "texto": "Importa o fechamento de meses e os departamentos."
      },
      {
       "para": "viabilidade.configurar-premissas-e-obras",
       "tipo": "compartilha",
       "texto": "Importa as obras acompanhadas."
      }
     ]
    },
    {
     "id": "orcamento-e-orion.consultar-telas-gerenciais",
     "nome": "Consultar orçamentos, dashboards, DFC, modelagem e balanço do Órion",
     "objetivo": "Ver versões, desvios do orçado/forecast contra o realizado, o DFC, a modelagem projetada e o balanço gerencial dentro do Integra.",
     "gatilho": "manual",
     "onde": "Órion (transição) > Orçamentos e forecasts / Dashboard / Orçado × Realizado / Análise / DFC / DFC gerencial / Modelagem / Balanço",
     "quem": "Perfis com acesso a cada tela do Órion; carga da modelagem só administrador",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Em Orçamentos e forecasts, consulta versões, status, histórico de aprovação e diferença para a versão anterior."
      },
      {
       "tipo": "sistema",
       "texto": "No Dashboard, mostra as 9 visões (resumo, analíticos, geração de caixa, indicadores, recebimento por grupo, receita de lotes)."
      },
      {
       "tipo": "integracao",
       "texto": "Calcula o realizado de despesas e receitas pela regra do Integra (caixa e bancos do Sienge)."
      },
      {
       "tipo": "integracao",
       "texto": "No Orçado × Realizado, lê vendas e distratos dos contratos do Sienge."
      },
      {
       "tipo": "operador",
       "texto": "Filtra diretoria, departamento, empresa, meses e compara com orçado ou forecast (com versão)."
      },
      {
       "tipo": "sistema",
       "texto": "Mostra semáforo, maiores desvios, comparativo de versões e detalhe por centro de custo › plano."
      },
      {
       "tipo": "sistema",
       "texto": "No DFC e DFC gerencial, monta entradas, saídas, líquido e geração de caixa (realizado até o mês fechado + orçado), cheio e MLDU."
      },
      {
       "tipo": "sistema",
       "texto": "Na Modelagem, calcula caixa, DFC, DRE e Balanço de cada empresa com o Sienge, o DFC gerencial, a carteira e as viabilidades."
      },
      {
       "tipo": "sistema",
       "texto": "No Balanço, junta a carga histórica do Power BI com o cálculo do Integra dos meses seguintes."
      },
      {
       "tipo": "documento",
       "texto": "Exporta as tabelas em Excel."
      },
      {
       "tipo": "fim",
       "texto": "Consulta feita."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Excel do Orçado × Realizado, comparativo de versões e DFC gerencial"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Edição dos orçamentos continua no Órion até a parte 2.",
      "Modelagem: DFC, DRE, Balanço e caixa são calculados pelo Integra na hora, sem gravar; os números dos arquivos ficam no botão da foto."
     ],
     "origem": [
      "js/orcamento/orion-orcamentos.js",
      "js/orcamento/orion-dashboard-orcamento.js",
      "js/orcamento/orion-resumo.js",
      "js/orcamento/orion-orcado-realizado.js",
      "js/orcamento/orion-realizado.js",
      "js/orcamento/orion-dfc-visao.js",
      "js/orcamento/orion-dfc.js",
      "js/orcamento/orion-modelagem.js",
      "js/orcamento/orion-modelagem-contabil.js",
      "js/orcamento/orion-bp.js"
     ],
     "ligacoes": [
      {
       "para": "orcamento-e-orion.carga-orion",
       "tipo": "depende",
       "texto": "Mostra as versões de orçamento e forecast importadas."
      },
      {
       "para": "configuracoes-gerais.fechamento-departamentos-orcamento",
       "tipo": "depende",
       "texto": "O realizado vai até o mês fechado."
      },
      {
       "para": "caixa-e-banco.montar-dfc-realizado",
       "tipo": "compartilha",
       "texto": "O realizado usa a mesma regra de caixa e bancos da visão DFC."
      },
      {
       "para": "contabil.dre-balanco",
       "tipo": "compartilha",
       "texto": "O balanço gerencial complementa o balanço contábil das empresas."
      }
     ]
    },
    {
     "id": "orcamento-e-orion.fechar-balanco-patrimonial",
     "nome": "Fechar o mês do Balanço Patrimonial",
     "objetivo": "Calcular, conferir com os relatórios do Sienge e fechar o balanço gerencial do mês, na mesma ordem em que os relatórios são tirados.",
     "gatilho": "manual",
     "onde": "Órion (transição) > Balanço Patrimonial > Fechamentos e carga",
     "quem": "Administrador; os demais só consultam",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe o mês e tira no Sienge o relatório do passo (13 passos: carteira, atrasados, distratos, obras, áreas, obras a realizar, disponibilidade, participações, distribuições, estoque, repasse, áreas para lotear e benfeitorias)."
      },
      {
       "tipo": "integracao",
       "texto": "Calcular lê o Sienge (contratos, títulos, saldos, vendas e unidades) e o Integra (estoque comercial e saldo das obras) e monta a prévia do passo."
      },
      {
       "tipo": "decisao",
       "texto": "O passo tem valor que não está no Sienge?",
       "sim": "Digita os valores",
       "nao": "Segue para a conferência",
       "simPara": "e4",
       "naoPara": "e5"
      },
      {
       "tipo": "operador",
       "texto": "Digita os valores que vêm de fora (empresas da Ellenco, áreas, benfeitorias e obras sem orçamento)."
      },
      {
       "tipo": "operador",
       "texto": "Conferir: escolhe o Excel do Sienge do passo; o arquivo é lido no navegador e não é enviado."
      },
      {
       "tipo": "sistema",
       "texto": "Recusa arquivo de outro relatório ou de outro mês e mostra Integra, arquivo e diferença por centro, conta ou obra."
      },
      {
       "tipo": "decisao",
       "texto": "Bate com o arquivo?",
       "sim": "Fecha o passo",
       "nao": "Recalcula ou fecha com observação",
       "simPara": "e8",
       "naoPara": "e8"
      },
      {
       "tipo": "operador",
       "texto": "Fecha o passo (com observação, se houver diferença); reabrir guarda a foto anterior."
      },
      {
       "tipo": "sistema",
       "texto": "Guarda a foto do passo e os totais da conferência, sem nomes de clientes ou credores."
      },
      {
       "tipo": "sistema",
       "texto": "Com os 13 passos fechados, o mês entra em todas as abas do Balanço Patrimonial."
      },
      {
       "tipo": "fim",
       "texto": "Mês fechado."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Só administrador calcula, fecha e reabre.",
      "Mês em andamento e mês da carga do Power BI: calcula e confere, não fecha.",
      "O passo não fecha com valor digitado faltando.",
      "O mês só aparece nas abas com todos os passos fechados."
     ],
     "origem": [
      "js/orcamento/orion-bp-calc.js",
      "js/orcamento/orion-bp-conferir.js",
      "js/orcamento/orion-bp-carga.js"
     ],
     "ligacoes": [
      {
       "para": "orcamento-e-orion.consultar-telas-gerenciais",
       "tipo": "dispara",
       "texto": "O mês fechado aparece nas abas do Balanço Patrimonial."
      },
      {
       "para": "comercial.fechar-posicao-de-estoque",
       "tipo": "compartilha",
       "texto": "O estoque do balanço usa os lotes e as áreas do estoque comercial."
      },
      {
       "para": "caixa-e-banco.estimar-repasse-parceiros",
       "tipo": "compartilha",
       "texto": "Os títulos de repasse do mês seguinte entram em Contas a pagar."
      },
      {
       "para": "viabilidade.configurar-premissas-e-obras",
       "tipo": "compartilha",
       "texto": "Obras a realizar usa o saldo do orçamento das obras acompanhadas."
      }
     ]
    },
    {
     "id": "orcamento-e-orion.book-resultados",
     "nome": "Gerar o Book de resultados",
     "objetivo": "Montar o livro gerencial para os sócios por mês, trimestre, semestre ou ano, e gerar a apresentação em PowerPoint e PDF.",
     "gatilho": "manual",
     "onde": "Órion (transição) > Book de resultados",
     "quem": "Perfil com acesso ao Book de resultados",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Escolhe o tipo e o período."
      },
      {
       "tipo": "sistema",
       "texto": "Lê dados comerciais (vendas e distratos), estoque, caixa, cobrança e viabilidades com as regras das telas de origem."
      },
      {
       "tipo": "integracao",
       "texto": "Lê o balancete do Sienge para DRE e balanço do período."
      },
      {
       "tipo": "sistema",
       "texto": "Monta período, anterior, mesmo período do ano anterior e acumulados; marca 'pode mudar' se a contabilidade não fechou."
      },
      {
       "tipo": "operador",
       "texto": "Na prévia, escolhe slides, visual dos gráficos e escreve os comentários (rascunho guardado)."
      },
      {
       "tipo": "documento",
       "texto": "Gera o PowerPoint pelo modelo."
      },
      {
       "tipo": "integracao",
       "texto": "Converte o PowerPoint em PDF pelo Microsoft 365 da empresa (arquivo temporário apagado)."
      },
      {
       "tipo": "fim",
       "texto": "Book em PowerPoint e PDF baixados."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Apresentação PowerPoint do Book",
      "PDF do Book"
     ],
     "integracoes": [
      "Sienge",
      "Microsoft/SharePoint",
      "Supabase"
     ],
     "travas": [
      "Precisa do login do Integra para a conversão em PDF."
     ],
     "origem": [
      "js/orcamento/orion-book.js",
      "js/orcamento/orion-book-previa.js",
      "js/orcamento/orion-book-slides.js",
      "api/_lib/book-pdf.js"
     ],
     "ligacoes": [
      {
       "para": "comercial.acompanhar-vendas-e-distratos",
       "tipo": "depende",
       "texto": "Usa vendas e distratos com a regra da tela comercial."
      },
      {
       "para": "comercial.fechar-posicao-de-estoque",
       "tipo": "depende",
       "texto": "Usa a posição de estoque."
      },
      {
       "para": "financeiro-cobranca.dashboard-historico",
       "tipo": "depende",
       "texto": "Usa a posição histórica da inadimplência."
      },
      {
       "para": "contabil.dre-balanco",
       "tipo": "depende",
       "texto": "DRE e balanço do período vêm do balancete do Sienge."
      },
      {
       "para": "projetos.registrar-negociacao-do-terreno",
       "tipo": "depende",
       "texto": "O pipeline de terrenos do Book vem da negociação registrada."
      },
      {
       "para": "caixa-e-banco.montar-dfc-realizado",
       "tipo": "depende",
       "texto": "Os números de caixa vêm do DFC realizado."
      }
     ]
    },
    {
     "id": "orcamento-e-orion.ciclos-e-controladoria",
     "nome": "Cadastrar os ciclos e controlar pelo Painel da Controladoria",
     "objetivo": "Definir cada ciclo de orçamento/forecast com etapas e prazos e acompanhar envio, aprovação, alertas e reclassificações das áreas.",
     "gatilho": "manual",
     "onde": "Órion > Orçamento e Forecast > Calendário e ciclos / Painel da Controladoria",
     "quem": "Ciclos: permissão Ciclos (ver) e Editar ciclos; Painel: permissão Painel da Controladoria; ADMINISTRADOR faz tudo",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Cria o ciclo: tipo, ano, versão (ex.: 3+9), nome e os departamentos (padrão: todos os ativos)."
      },
      {
       "tipo": "operador",
       "texto": "Informa início e fim das 6 etapas (abertura, premissas, lançamento, aprovação, consolidação, versão oficial)."
      },
      {
       "tipo": "sistema",
       "texto": "Grava o ciclo com histórico de alterações (quem, quando, antes e depois)."
      },
      {
       "tipo": "sistema",
       "texto": "No Painel, mostra cada departamento do ciclo com situação, totais, envio, aprovação e atraso."
      },
      {
       "tipo": "sistema",
       "texto": "Calcula alertas: prazo vencido, aprovação atrasada, forecast igual ao anterior, despesa negativa, autoaprovação."
      },
      {
       "tipo": "operador",
       "texto": "Registra reclassificações; a área responde 'Está certo' ou 'Reclassificar'."
      },
      {
       "tipo": "documento",
       "texto": "Guarda o PDF do relatório para a diretoria por área e mês, com versão."
      },
      {
       "tipo": "operador",
       "texto": "Define como vigente a versão de um lançamento aprovado, com motivo."
      },
      {
       "tipo": "operador",
       "texto": "Na releitura do realizado, compara antes × depois e grava (com cópia do resumo anterior)."
      },
      {
       "tipo": "decisao",
       "texto": "Vai fechar o ciclo?",
       "sim": "O ciclo fica só leitura; reabrir pede motivo.",
       "nao": "Continua aberto para lançamentos."
      },
      {
       "tipo": "fim",
       "texto": "Ciclo controlado; lançamentos, aprovações e realizado conferidos."
      }
     ],
     "automacoes": [],
     "documentos": [
      "PDF do relatório para a diretoria (guardado por área e mês)"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Excluir só administrador e só marca como excluído.",
      "Gravação confere a versão lida.",
      "Excluir só marca como excluído.",
      "Releitura não regrava resumo sem diferença."
     ],
     "origem": [
      "js/orcamento/orion-novo/orion-novo-ciclos.js",
      "js/orcamento/orion-novo/orion-novo-central.js",
      "js/orcamento/orion-novo/orion-novo-releitura.js"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.fechamento-departamentos-orcamento",
       "tipo": "depende",
       "texto": "Os departamentos do ciclo vêm do cadastro de departamentos do orçamento."
      },
      {
       "para": "orcamento-e-orion.lancar-aprovar-orcamento-area",
       "tipo": "dispara",
       "texto": "As áreas lançam e aprovam dentro do ciclo e das etapas cadastradas."
      },
      {
       "para": "orcamento-e-orion.receitas-resultado",
       "tipo": "dispara",
       "texto": "A versão vigente definida aqui é a que entra no cálculo de receitas e resultado."
      }
     ]
    },
    {
     "id": "orcamento-e-orion.lancar-aprovar-orcamento-area",
     "nome": "Lançar e aprovar o orçamento da área",
     "objetivo": "A área lança despesas e receitas do ciclo; diretor ou gerente aprova, devolve ou reabre.",
     "gatilho": "manual",
     "onde": "Órion > Orçamento e Forecast > Painel da área / Lançamento / Aprovações",
     "quem": "Área (e-mail na lista do departamento) lança; diretor/gerente com permissão Aprovar aprova; ADMINISTRADOR aprova todos",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "No Painel da área, vê o ciclo, a etapa de hoje, prazos e o que falta."
      },
      {
       "tipo": "operador",
       "texto": "Cria o lançamento: ciclo, departamento e tipo; ponto de partida em branco ou cópia."
      },
      {
       "tipo": "operador",
       "texto": "Preenche a grade centro × plano por mês (colar do Excel; meses fechados travados)."
      },
      {
       "tipo": "operador",
       "texto": "Escreve justificativas de desvio, se quiser (pode ver desvios sugeridos)."
      },
      {
       "tipo": "operador",
       "texto": "Envia para aprovação (Rascunho → Em aprovação)."
      },
      {
       "tipo": "decisao",
       "texto": "O aprovador aprova?",
       "sim": "Fica Aprovado.",
       "nao": "Volta para Rascunho com motivo obrigatório.",
       "id": "e6",
       "naoPara": "e3"
      },
      {
       "tipo": "operador",
       "texto": "Depois de aprovado, a área pode pedir reabertura com motivo; o aprovador aceita ou recusa."
      },
      {
       "tipo": "sistema",
       "texto": "Cada gravação confere a revisão lida e grava o histórico."
      },
      {
       "tipo": "fim",
       "texto": "Lançamento aprovado do ciclo (na fase de teste, separado dos documentos atuais do Órion)."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge (realizado do departamento, sob pedido)",
      "Supabase"
     ],
     "travas": [
      "Diretor e gerente não aprovam o próprio envio (administrador pode, fica marcado).",
      "Ciclo Fechado não muda nada.",
      "Só centro × plano permitido ao departamento."
     ],
     "origem": [
      "js/orcamento/orion-novo/orion-novo-minha-area.js",
      "js/orcamento/orion-novo/orion-novo-lancamento.js",
      "js/orcamento/orion-novo/orion-novo-aprovar.js",
      "js/orcamento/orion-novo/orion-novo-justificativas.js"
     ],
     "ligacoes": [
      {
       "para": "orcamento-e-orion.ciclos-e-controladoria",
       "tipo": "depende",
       "texto": "Só lança dentro de um ciclo aberto, com etapas e prazos."
      },
      {
       "para": "orcamento-e-orion.acompanhamento-por-area",
       "tipo": "compartilha",
       "texto": "Na fase de teste o lançamento novo não muda o Acompanhamento por área."
      }
     ],
     "pendencia": "Fase de teste: lançamentos gravam separados dos documentos atuais do Órion; aguarda decisão para passar a valer."
    },
    {
     "id": "orcamento-e-orion.receitas-resultado",
     "nome": "Calcular receitas e resultado do ciclo",
     "objetivo": "Projetar carteira, vendas novas, impostos, repasse aos parceiros e distribuição de lucro das empresas, sem planilha.",
     "gatilho": "manual",
     "onde": "Órion > Orçamento e Forecast > Receitas e resultado",
     "quem": "Permissão Receitas e resultado (Controladoria); ADMINISTRADOR",
     "etapas": [
      {
       "tipo": "integracao",
       "texto": "Lê no Sienge as parcelas em aberto de cada empresa e corrige pelo índice do contrato."
      },
      {
       "tipo": "sistema",
       "texto": "Soma as vendas novas da versão vigente de cada documento de vendas do ciclo."
      },
      {
       "tipo": "sistema",
       "texto": "Calcula impostos do Lucro Presumido por empresa só dos centros que entram na base."
      },
      {
       "tipo": "sistema",
       "texto": "Calcula o repasse ao parceiro sobre o resultado da obra, pago no mês seguinte."
      },
      {
       "tipo": "integracao",
       "texto": "Lê o saldo bancário de hoje para o saldo inicial (a Controladoria pode trocar na tela)."
      },
      {
       "tipo": "sistema",
       "texto": "Aplica caixa mínimo: abaixo, aporte; acima do mínimo e da reserva, distribui por sócio."
      },
      {
       "tipo": "fim",
       "texto": "Prévia de receitas e resultado na tela; ainda não grava no orçamento."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge"
     ],
     "travas": [
      "Etapas 1 a 4 são prévia: nada é gravado."
     ],
     "origem": [
      "js/orcamento/orion-novo/orion-novo-resultado.js",
      "js/orcamento/orion-novo/orion-novo-resultado-calc.js"
     ],
     "ligacoes": [
      {
       "para": "orcamento-e-orion.ciclos-e-controladoria",
       "tipo": "depende",
       "texto": "Soma as vendas novas da versão vigente de cada documento do ciclo."
      },
      {
       "para": "fiscal.configurar-bases-e-aliquotas",
       "tipo": "depende",
       "texto": "Usa as alíquotas do Lucro Presumido da tela Fiscal."
      },
      {
       "para": "parceiros-e-socios.configurar-parceria",
       "tipo": "depende",
       "texto": "Repasse e divisão por sócio vêm da Parametrização de parceiro."
      },
      {
       "para": "caixa-e-banco.estimar-repasse-parceiros",
       "tipo": "compartilha",
       "texto": "Usa a mesma regra de repasse da aba Repasses."
      },
      {
       "para": "fiscal.calcular-impostos",
       "tipo": "compartilha",
       "texto": "Mesma regra de imposto do Lucro Presumido."
      }
     ],
     "pendencia": "Só prévia na tela: o botão Lançar no orçamento (etapa 5) ainda não existe no código."
    }
   ]
  },
  {
   "id": "seguranca",
   "nome": "Segurança",
   "icone": "🛡️",
   "resumo": "Registra e mostra o que cada usuário fez, o uso do Sienge, quem está online, os pop-ups automáticos e a saúde das rotinas agendadas.",
   "processos": [
    {
     "id": "seguranca.auditoria-sistema",
     "nome": "Registrar e consultar a auditoria do sistema",
     "objetivo": "Guardar cada ação importante (gerar título, lote, envio, alteração) e permitir filtrar e exportar o histórico.",
     "gatilho": "evento",
     "onde": "Segurança > Auditoria do Sistema",
     "quem": "Registro: todo usuário ao agir; consulta: perfil com acesso à Auditoria do Sistema",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "Cada tela registra o evento: módulo, ação, situação, resumo, usuário, cliente, empresa, título e endpoint."
      },
      {
       "tipo": "sistema",
       "texto": "Guarda uma cópia no navegador e inclui no banco (o registro só aceita inclusão, nunca alteração)."
      },
      {
       "tipo": "operador",
       "texto": "Abre a tela de auditoria."
      },
      {
       "tipo": "sistema",
       "texto": "Junta os registros do banco, do navegador, das notas e dos anexos de mapa, sem duplicar, do mais novo ao mais antigo."
      },
      {
       "tipo": "operador",
       "texto": "Filtra por ação, usuário, centro de custo e período."
      },
      {
       "tipo": "documento",
       "texto": "Exporta o resultado em Excel."
      },
      {
       "tipo": "fim",
       "texto": "Histórico de ações consultado e exportado."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Excel da auditoria do sistema"
     ],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "O registro no banco não pode ser alterado depois de gravado."
     ],
     "origem": [
      "js/nucleo/sienge-api.js: AuditService",
      "js/nucleo/app.js: renderAuditLogs",
      "js/nucleo/app.js: exportAuditExcel"
     ],
     "ligacoes": [
      {
       "para": "fiscal.calcular-impostos",
       "tipo": "compartilha",
       "texto": "Este processo grava seus eventos na Auditoria do Sistema."
      },
      {
       "para": "fiscal.enviar-nota-ao-fiscal",
       "tipo": "compartilha",
       "texto": "Este processo grava seus eventos na Auditoria do Sistema."
      },
      {
       "para": "comercial.enviar-anexos-ao-sienge",
       "tipo": "compartilha",
       "texto": "Este processo grava seus eventos na Auditoria do Sistema."
      },
      {
       "para": "financeiro-cobranca.followup-cnd",
       "tipo": "compartilha",
       "texto": "Este processo grava seus eventos na Auditoria do Sistema."
      },
      {
       "para": "financeiro-cobranca.relatorios-cr",
       "tipo": "compartilha",
       "texto": "Este processo grava seus eventos na Auditoria do Sistema."
      },
      {
       "para": "parceiros-e-socios.gerar-titulos-distribuicao",
       "tipo": "compartilha",
       "texto": "Este processo grava seus eventos na Auditoria do Sistema."
      }
     ]
    },
    {
     "id": "seguranca.auditoria-login-sienge",
     "nome": "Analisar a auditoria do login do Sienge",
     "objetivo": "Ver quem segura licença do Sienge parada (sessão expirada após 10 minutos sem uso).",
     "gatilho": "manual",
     "onde": "Segurança > Auditoria do Login Sienge",
     "quem": "Perfil com acesso à Auditoria do Login Sienge",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Exporta do Sienge o relatório 'Auditoria do Login' (Excel) e envia na tela."
      },
      {
       "tipo": "sistema",
       "texto": "Lê a planilha e grava uma linha por acesso no banco."
      },
      {
       "tipo": "sistema",
       "texto": "Liga cada login à pessoa e ao departamento do cadastro."
      },
      {
       "tipo": "sistema",
       "texto": "Analisa sessões: duração, expiradas, dentro e fora do expediente, no escritório."
      },
      {
       "tipo": "operador",
       "texto": "Filtra por departamento e ordena; pode excluir um relatório enviado."
      },
      {
       "tipo": "fim",
       "texto": "Uso das licenças do Sienge analisado."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Relatório Auditoria do Login (Excel do Sienge)"
     ],
     "integracoes": [
      "Sienge (relatório exportado)",
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "js/nucleo/auditoria-login.js: lerPlanilha",
      "js/nucleo/auditoria-login.js: enviar",
      "js/nucleo/auditoria-login.js: analisar"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.usuarios-perfis",
       "tipo": "depende",
       "texto": "Liga cada login à pessoa e ao departamento do cadastro de usuários."
      },
      {
       "para": "seguranca.consumo-api",
       "tipo": "compartilha",
       "texto": "Os dois medem o uso do Sienge pelos usuários."
      }
     ]
    },
    {
     "id": "seguranca.consumo-api",
     "nome": "Acompanhar o consumo da API do Sienge",
     "objetivo": "Ver quantas chamadas ao Sienge cada usuário e o sistema fazem, por API e tipo (REST ou Bulk).",
     "gatilho": "evento",
     "onde": "Segurança > Consumo de API",
     "quem": "Perfil com acesso a Consumo de API",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "Cada chamada ao Sienge pelo Integra é contada no navegador."
      },
      {
       "tipo": "sistema",
       "texto": "Soma os números no banco por dia, usuário e API (sem conteúdo nem senha)."
      },
      {
       "tipo": "operador",
       "texto": "Abre a tela e escolhe o dia."
      },
      {
       "tipo": "sistema",
       "texto": "Mostra a tabela por API, semana e tipo, com busca e detalhe."
      },
      {
       "tipo": "fim",
       "texto": "Consumo do Sienge consultado."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Só dados agregados."
     ],
     "origem": [
      "js/nucleo/sienge-api.js: api_consumo",
      "js/nucleo/consumo-api.js"
     ]
    },
    {
     "id": "seguranca.usuarios-online",
     "nome": "Ver os usuários online",
     "objetivo": "Saber quem está usando o Integra agora, em qual tela, e o histórico de acessos das últimas 24 h.",
     "gatilho": "evento",
     "onde": "Segurança > Usuários online",
     "quem": "Perfil com acesso a Usuários online",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "Cada navegador logado grava um sinal por minuto com a tela aberta."
      },
      {
       "tipo": "sistema",
       "texto": "Considera online quem deu sinal nos últimos 3 minutos e ocioso após 5 minutos sem uso."
      },
      {
       "tipo": "operador",
       "texto": "Abre as abas Agora e Acessos e filtra."
      },
      {
       "tipo": "sistema",
       "texto": "Mostra sessões por pessoa e perfil, com duração."
      },
      {
       "tipo": "fim",
       "texto": "Presença dos usuários consultada."
      }
     ],
     "automacoes": [
      "Sinal de presença a cada minuto"
     ],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "js/nucleo/usuarios-online.js: beat",
      "js/nucleo/usuarios-online.js: renderAgora",
      "js/nucleo/usuarios-online.js: renderAcessos"
     ],
     "ligacoes": [
      {
       "para": "configuracoes-gerais.usuarios-perfis",
       "tipo": "depende",
       "texto": "Mostra as sessões por pessoa e perfil do cadastro."
      }
     ]
    },
    {
     "id": "seguranca.alertas-automaticos",
     "nome": "Ligar e desligar os alertas automáticos",
     "objetivo": "Ver a lista de pop-ups que o sistema abre sozinho, com regra e público, e ligar ou desligar para todos.",
     "gatilho": "manual",
     "onde": "Segurança > Alertas automáticos",
     "quem": "Perfil com acesso a Alertas automáticos",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Lista cada pop-up com quando abre, lógica e quem recebe."
      },
      {
       "tipo": "operador",
       "texto": "Clica em Visualizar para ver o aviso com dados de exemplo, sem gravar nem disparar a regra."
      },
      {
       "tipo": "operador",
       "texto": "Liga ou desliga o pop-up na coluna Situação."
      },
      {
       "tipo": "sistema",
       "texto": "Grava a lista de pop-ups desligados no banco."
      },
      {
       "tipo": "decisao",
       "texto": "A gravação no banco funcionou?",
       "sim": "Vale para todos os usuários.",
       "nao": "Vale só neste navegador e avisa."
      },
      {
       "tipo": "fim",
       "texto": "Pop-ups que consultam a chave passam a respeitar a escolha."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Pop-ups que ainda não consultam a chave aparecem como 'Sempre ligado'."
     ],
     "origem": [
      "js/nucleo/alertas-popup.js: ativo",
      "js/nucleo/alertas-popup.js: render",
      "window.PopupAtivo"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.remessa-avulsa-automatica",
       "tipo": "compartilha",
       "texto": "O pop-up deste processo respeita o liga/desliga dos Alertas automáticos."
      },
      {
       "para": "financeiro-cobranca.recebimentos-webro",
       "tipo": "compartilha",
       "texto": "O pop-up deste processo respeita o liga/desliga dos Alertas automáticos."
      },
      {
       "para": "relacionamento.gerir-documentos-assinar",
       "tipo": "compartilha",
       "texto": "O pop-up deste processo respeita o liga/desliga dos Alertas automáticos."
      },
      {
       "para": "relacionamento.gerar-aditamento",
       "tipo": "compartilha",
       "texto": "O pop-up deste processo respeita o liga/desliga dos Alertas automáticos."
      },
      {
       "para": "vistoria.validar-vistoria",
       "tipo": "compartilha",
       "texto": "O pop-up deste processo respeita o liga/desliga dos Alertas automáticos."
      }
     ]
    },
    {
     "id": "seguranca.saude-rotinas",
     "nome": "Monitorar a saúde das rotinas agendadas",
     "objetivo": "Saber se cada rotina automática rodou no horário, quanto durou e se deu erro, com aviso ao ADMINISTRADOR PRINCIPAL.",
     "gatilho": "rotina",
     "onde": "Segurança > Saúde das rotinas",
     "quem": "Só administrador consulta; ADMINISTRADOR PRINCIPAL recebe o push",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "Cada rotina agendada grava o início antes de rodar e o fim ao responder (duração, situação, erro)."
      },
      {
       "tipo": "sistema",
       "texto": "Início sem fim depois de 70 s é marcado como estouro de tempo."
      },
      {
       "tipo": "sistema",
       "texto": "Cruza com os horários agendados: sem execução desde o último horário (+15 min) é atrasada."
      },
      {
       "tipo": "automacao",
       "texto": "A cada 10 min, a rotina de avisos confere o que passou a dar problema."
      },
      {
       "tipo": "envio",
       "texto": "Manda push ao ADMINISTRADOR PRINCIPAL, uma vez por rotina e situação por dia."
      },
      {
       "tipo": "operador",
       "texto": "Abre a tela para ver última execução, duração e situação de cada rotina."
      },
      {
       "tipo": "fim",
       "texto": "Rotinas com problema identificadas."
      }
     ],
     "automacoes": [
      "Registro em todas as rotinas agendadas",
      "/api/aviso-pdf-rotina: a cada 10 min (alerta de rotinas)"
     ],
     "documentos": [],
     "integracoes": [
      "Supabase",
      "Push no celular"
     ],
     "travas": [
      "Consulta só para administrador."
     ],
     "origem": [
      "lib/rotinas-saude.js: rodarComRegistro",
      "lib/rotinas-saude.js: avaliar",
      "lib/rotinas-saude.js: alertar",
      "api/_lib/rotinas-saude.js",
      "js/nucleo/saude-rotinas.js"
     ],
     "ligacoes": [
      {
       "para": "compras.gravar-historico-de-notas",
       "tipo": "compartilha",
       "texto": "A rotina deste processo é monitorada na Saúde das rotinas."
      },
      {
       "para": "relacionamento.acompanhar-assinaturas",
       "tipo": "compartilha",
       "texto": "A rotina deste processo é monitorada na Saúde das rotinas."
      },
      {
       "para": "vistoria.rotina-ciclo",
       "tipo": "compartilha",
       "texto": "A rotina deste processo é monitorada na Saúde das rotinas."
      },
      {
       "para": "comercial.acompanhar-vendas-e-distratos",
       "tipo": "compartilha",
       "texto": "A rotina deste processo é monitorada na Saúde das rotinas."
      },
      {
       "para": "comercial.conferir-sienge-x-cv",
       "tipo": "compartilha",
       "texto": "A rotina deste processo é monitorada na Saúde das rotinas."
      },
      {
       "para": "comercial.vistoriar-lotes-do-estoque",
       "tipo": "compartilha",
       "texto": "A rotina deste processo é monitorada na Saúde das rotinas."
      },
      {
       "para": "central-de-comunicados.respostas-clientes",
       "tipo": "compartilha",
       "texto": "A rotina deste processo é monitorada na Saúde das rotinas."
      },
      {
       "para": "parceiros-e-socios.relatorios-parceiro-agendados",
       "tipo": "compartilha",
       "texto": "A rotina deste processo é monitorada na Saúde das rotinas."
      },
      {
       "para": "app-do-cliente.agendar-envios",
       "tipo": "compartilha",
       "texto": "A rotina deste processo é monitorada na Saúde das rotinas."
      },
      {
       "para": "relacionamento.conduzir-troca-vencimento-app",
       "tipo": "compartilha",
       "texto": "A rotina deste processo é monitorada na Saúde das rotinas."
      },
      {
       "para": "relacionamento.monitorar-conecta",
       "tipo": "compartilha",
       "texto": "A rotina deste processo é monitorada na Saúde das rotinas."
      }
     ]
    },
    {
     "id": "seguranca.rotina-matinal",
     "nome": "Executar o batimento da manhã (morning-warmup)",
     "objetivo": "Preparar os dados do dia: clientes, inadimplentes, recebimentos e os disparos de várias rotinas das 7h.",
     "gatilho": "rotina",
     "onde": "Automático no servidor (acompanhado em Saúde das rotinas)",
     "quem": "Sistema",
     "etapas": [
      {
       "tipo": "automacao",
       "texto": "Às 7h00 a rotina dispara juntas as rotinas do dia (caução, comercial, distrato, credores, valor a receber, remessa avulsa etc.).",
       "detalhe": "Também: títulos incompletos, reembolso, antecipações, relatório semanal e lembrete do cartão."
      },
      {
       "tipo": "sistema",
       "texto": "Apaga as fotos de verificação de identidade da Área do cliente com mais de 90 dias."
      },
      {
       "tipo": "integracao",
       "texto": "Sincroniza os clientes do Sienge."
      },
      {
       "tipo": "integracao",
       "texto": "Percorre as empresas internas lendo os inadimplentes e os recebimentos no Sienge."
      },
      {
       "tipo": "decisao",
       "texto": "O tempo da chamada está acabando?",
       "sim": "Grava o estado e chama a si mesma para continuar.",
       "nao": "Segue para a próxima etapa."
      },
      {
       "tipo": "automacao",
       "texto": "Às 8h40, a etapa de contas pagas grava os pagamentos de 01/01/2026 até 60 dias atrás no banco."
      },
      {
       "tipo": "fim",
       "texto": "Fila e caches do dia prontos para as telas."
      }
     ],
     "automacoes": [
      "/api/morning-warmup: todo dia às 7h00",
      "/api/morning-warmup?etapa=cfin: todo dia às 8h40"
     ],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "Protegida por segredo de rotina.",
      "Mês já fechado das contas pagas não volta ao Sienge."
     ],
     "origem": [
      "api/_lib/morning-warmup.js: handler",
      "api/_lib/morning-warmup.js: advanceControleFinanceiro"
     ],
     "ligacoes": [
      {
       "para": "financeiro-cobranca.montar-fila-do-dia",
       "tipo": "dispara",
       "texto": "Prepara inadimplentes e recebimentos que formam a fila do dia."
      },
      {
       "para": "financeiro-cobranca.dashboard-historico",
       "tipo": "dispara",
       "texto": "No fim grava a posição do dia usada no dashboard histórico."
      },
      {
       "para": "engenharia.prorrogar-caucoes-automaticamente",
       "tipo": "dispara",
       "texto": "Dispara o batimento da caução às 7h."
      },
      {
       "para": "comercial.acompanhar-vendas-e-distratos",
       "tipo": "dispara",
       "texto": "Dispara o batimento de vendas e distratos."
      },
      {
       "para": "comercial.fechar-posicao-de-estoque",
       "tipo": "dispara",
       "texto": "Depois da fila, dispara o fechamento da posição de estoque."
      },
      {
       "para": "marketing.calcular-budget-do-celular",
       "tipo": "dispara",
       "texto": "Depois da fila, dispara o cálculo do budget de marketing."
      },
      {
       "para": "caixa-e-banco.valor-a-receber",
       "tipo": "dispara",
       "texto": "Grava o valor a receber das empresas lido na tela."
      },
      {
       "para": "juridico.pagar-reembolso",
       "tipo": "dispara",
       "texto": "Confere no Sienge os reembolsos de custas já pagos."
      },
      {
       "para": "financeiro-cobranca.remessa-avulsa-automatica",
       "tipo": "dispara",
       "texto": "Dispara a remessa avulsa automática."
      },
      {
       "para": "contas-a-pagar.lembrete-cartao-sem-titulo",
       "tipo": "dispara",
       "texto": "Dispara o lembrete semanal das compras do cartão sem título."
      },
      {
       "para": "compras.acompanhar-controle-financeiro",
       "tipo": "dispara",
       "texto": "Às 8h40 grava a base de contas pagas do controle financeiro."
      },
      {
       "para": "seguranca.saude-rotinas",
       "tipo": "compartilha",
       "texto": "A rotina é monitorada na Saúde das rotinas."
      },
      {
       "para": "app-do-cliente.entrar",
       "tipo": "compartilha",
       "texto": "Apaga as fotos de verificação de identidade do app com mais de 90 dias."
      }
     ]
    }
   ]
  },
  {
   "id": "configuracoes-gerais",
   "nome": "Configurações gerais",
   "icone": "⚙️",
   "resumo": "Cadastros de apoio usados pelo Integra inteiro: empresas, centros de custo, plano financeiro, documentos, mapas, índices, premissas e usuários.",
   "processos": [
    {
     "id": "configuracoes-gerais.configurar-empresas",
     "nome": "Configurar as empresas",
     "objetivo": "Marcar, para cada empresa do Sienge, nome usual, percentuais e se é gerida pelo grupo, cobrança interna, SPE de sócios, holding ou Gestão Ellenco.",
     "gatilho": "manual",
     "onde": "Configurações gerais > Empresas",
     "quem": "Perfil com acesso a Empresas",
     "etapas": [
      {
       "tipo": "integracao",
       "texto": "Lista as empresas do Sienge (atualizadas também todo dia às 8h com a tela aberta)."
      },
      {
       "tipo": "operador",
       "texto": "Edita nome usual, % MLDU, % líquido MLDU e consolidação padrão."
      },
      {
       "tipo": "operador",
       "texto": "Liga as marcas: gerida pelo grupo, cobrança interna, holding interna, SPE de sócios, Gestão Ellenco."
      },
      {
       "tipo": "decisao",
       "texto": "Empresa nova sem resposta de cobrança interna?",
       "sim": "Pergunta se é cobrança interna.",
       "nao": "Mantém a marca."
      },
      {
       "tipo": "sistema",
       "texto": "Grava no banco; SPE de sócios trava nome e percentuais (exceto com Gestão Ellenco)."
      },
      {
       "tipo": "fim",
       "texto": "Caixa, DFC, cobrança e prestações passam a usar o cadastro."
      }
     ],
     "automacoes": [
      "Atualização da lista de empresas do Sienge às 8h (com o Integra aberto)"
     ],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [
      "SPE de sócios trava nome usual e percentuais."
     ],
     "origem": [
      "js/nucleo/empresas.js: loadData",
      "js/nucleo/empresas.js: saveInline",
      "js/nucleo/empresas.js: syncCompaniesDaily"
     ]
    },
    {
     "id": "configuracoes-gerais.configurar-centros-custo",
     "nome": "Configurar os centros de custo",
     "objetivo": "Completar cada centro do Sienge com tipo, percentuais de parceria, indexador, VGV, imposto e dados de escritura.",
     "gatilho": "manual",
     "onde": "Configurações gerais > Centro de Custo",
     "quem": "Perfil com acesso a Centro de Custo",
     "etapas": [
      {
       "tipo": "integracao",
       "texto": "Lista os centros de custo e as empresas do Sienge."
      },
      {
       "tipo": "operador",
       "texto": "Abre o centro e escolhe o tipo (loteamento aberto/fechado, incorporação, frota, corporativo...)."
      },
      {
       "tipo": "operador",
       "texto": "Informa % Moura Leite e % terrenista (o par da obra completa o rateio) e o indexador padrão."
      },
      {
       "tipo": "operador",
       "texto": "Informa VGV, budget de marketing e comercial, imposto pago pela empresa e dias pós-vencimento."
      },
      {
       "tipo": "operador",
       "texto": "Define conta de parceria, associação, registro do imóvel e lotes fora da incorporação."
      },
      {
       "tipo": "sistema",
       "texto": "Grava e propaga indexador, loteamento fechado e associação para os centros da mesma obra."
      },
      {
       "tipo": "documento",
       "texto": "Exporta a lista em Excel."
      },
      {
       "tipo": "fim",
       "texto": "Centros de custo completos para pagamento, caixa, cobrança e orçamento."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Excel dos centros de custo"
     ],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "js/financeiro/centros-custo.js: loadData",
      "js/financeiro/centros-custo.js: openEditModal",
      "js/financeiro/centros-custo.js: saveCustom",
      "js/financeiro/centros-custo.js: exportExcel"
     ],
     "ligacoes": [
      {
       "para": "marketing.acompanhar-budget",
       "tipo": "compartilha",
       "texto": "O % de marketing do budget é informado no centro de custo."
      },
      {
       "para": "comercial.acompanhar-budget-comercial",
       "tipo": "compartilha",
       "texto": "O % comercial do budget é informado no centro de custo."
      },
      {
       "para": "configuracoes-gerais.configurar-indices-premissas",
       "tipo": "dispara",
       "texto": "Os percentuais do par de centros da obra vão travados para os Percentuais dos empreendimentos."
      }
     ]
    },
    {
     "id": "configuracoes-gerais.configurar-plano-financeiro",
     "nome": "Configurar o plano financeiro e as visões DFC",
     "objetivo": "Organizar os planos do Sienge em visões (como o DFC padrão), marcar contas redutoras, reembolsáveis e impostos.",
     "gatilho": "manual",
     "onde": "Configurações gerais > Plano Financeiro e Visões",
     "quem": "Perfil com acesso a Plano Financeiro e Visões",
     "etapas": [
      {
       "tipo": "integracao",
       "texto": "Carrega os planos financeiros do Sienge."
      },
      {
       "tipo": "operador",
       "texto": "Escolhe ou cria uma visão (novo, duplicar, renomear, excluir)."
      },
      {
       "tipo": "operador",
       "texto": "Monta os grupos da visão e arrasta as contas; o sistema sugere grupo pelo código."
      },
      {
       "tipo": "operador",
       "texto": "Marca contas redutoras, reembolsáveis e a configuração de imposto."
      },
      {
       "tipo": "sistema",
       "texto": "Grava as visões no banco para todos."
      },
      {
       "tipo": "fim",
       "texto": "DFC, prestação, pagamento e orçamento usam a visão atualizada."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "js/financeiro/plano-financeiro.js: loadCategories",
      "js/financeiro/plano-financeiro.js: novaVisao",
      "js/financeiro/plano-financeiro.js: pushVisoesToCloud"
     ],
     "ligacoes": [
      {
       "para": "caixa-e-banco.montar-dfc-realizado",
       "tipo": "dispara",
       "texto": "O DFC realizado usa a visão DFC padrão montada aqui."
      },
      {
       "para": "contabil.configurar-depara",
       "tipo": "compartilha",
       "texto": "O de-para contábil liga cada plano financeiro a uma conta contábil."
      }
     ]
    },
    {
     "id": "configuracoes-gerais.configurar-documentos-padroes",
     "nome": "Configurar os documentos padrões e a assinatura digital",
     "objetivo": "Editar os textos dos modelos (renegociação, carta, CEC, distrato, quitação...) e definir quem assina pela Clicksign.",
     "gatilho": "manual",
     "onde": "Configurações gerais > Documentos Padrões",
     "quem": "Perfil com acesso a Documentos Padrões",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Carrega os modelos gravados por tipo de documento."
      },
      {
       "tipo": "operador",
       "texto": "Escolhe o modelo no menu por assunto e edita título, corpo e cláusulas."
      },
      {
       "tipo": "operador",
       "texto": "Liga a assinatura digital (Clicksign) e define assinantes em ordem, prazo de cada etapa e tag do Sienge."
      },
      {
       "tipo": "sistema",
       "texto": "Grava o modelo e a configuração de assinatura."
      },
      {
       "tipo": "fim",
       "texto": "Telas que geram o documento usam o texto e mostram o botão da Clicksign quando ligado."
      }
     ],
     "automacoes": [],
     "documentos": [
      "Modelos de documentos (textos)"
     ],
     "integracoes": [
      "Clicksign",
      "Supabase"
     ],
     "travas": [
      "Testemunhas são escolhidas na hora de gerar, não no modelo."
     ],
     "origem": [
      "js/nucleo/app.js: loadDocPadraoTemplates",
      "js/nucleo/doc-padrao-assinatura.js"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.enviar-clicksign",
       "tipo": "dispara",
       "texto": "Define assinantes, ordem e prazos que o envio à Clicksign usa."
      }
     ]
    },
    {
     "id": "configuracoes-gerais.configurar-indices-premissas",
     "nome": "Configurar indexadores e premissas compartilhadas",
     "objetivo": "Manter índices do Banco Central e Focus, premissas do orçamento (planos de pagamento, índices projetados, funding) e percentuais dos empreendimentos.",
     "gatilho": "manual",
     "onde": "Configurações gerais > Indexadores / Premissas compartilhadas / Percentuais dos empreendimentos",
     "quem": "Indexadores: perfil com acesso; Premissas: permissão de editar premissas (administrador sempre)",
     "etapas": [
      {
       "tipo": "integracao",
       "texto": "Indexadores: lê os indexadores do Sienge e as séries do Banco Central e do Focus."
      },
      {
       "tipo": "operador",
       "texto": "Escolhe quais indexadores aparecem e consulta o histórico acumulado."
      },
      {
       "tipo": "operador",
       "texto": "Premissas: edita planos de pagamento, índices projetados e taxas de funding; pode importar do Órion."
      },
      {
       "tipo": "operador",
       "texto": "Percentuais: grava nova versão com % empreendedor, proprietário, investidor e sócios a partir de um mês."
      },
      {
       "tipo": "sistema",
       "texto": "Percentuais do par de centros da obra vêm do cadastro de centros de custo e ficam travados."
      },
      {
       "tipo": "fim",
       "texto": "Orçamento, viabilidade, modelagem e book leem os valores vigentes."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Banco Central",
      "Supabase"
     ],
     "travas": [
      "Gravar percentual nunca apaga a versão anterior."
     ],
     "origem": [
      "js/nucleo/indexadores.js",
      "js/orcamento/orion-premissas.js",
      "js/orcamento/orion-percentuais.js"
     ],
     "ligacoes": [
      {
       "para": "viabilidade.configurar-premissas-e-obras",
       "tipo": "compartilha",
       "texto": "As premissas compartilhadas são as mesmas usadas pela Viabilidade."
      },
      {
       "para": "orcamento-e-orion.carga-orion",
       "tipo": "compartilha",
       "texto": "As premissas podem ser importadas da carga do Órion."
      }
     ]
    },
    {
     "id": "configuracoes-gerais.fechamento-departamentos-orcamento",
     "nome": "Fechar meses e configurar departamentos do orçamento",
     "objetivo": "Marcar meses com realizado oficial e definir, por departamento, diretoria, centros, planos e usuários que orçam.",
     "gatilho": "manual",
     "onde": "Configurações gerais > Fechamento de meses / Departamentos do orçamento",
     "quem": "Permissão de editar Fechamento de meses / Departamentos do orçamento (administrador sempre)",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Fechamento: escolhe o próximo mês a fechar e confirma."
      },
      {
       "tipo": "decisao",
       "texto": "Vai reabrir um mês fechado?",
       "sim": "Exige motivo e grava no histórico.",
       "nao": "Grava o fechamento com quem e quando."
      },
      {
       "tipo": "operador",
       "texto": "Departamentos: escolhe diretoria, centros de custo, planos e pessoas pelo nome."
      },
      {
       "tipo": "operador",
       "texto": "Liga os departamentos do Sienge (de-para)."
      },
      {
       "tipo": "sistema",
       "texto": "Grava; avisa alteração não salva antes de sair."
      },
      {
       "tipo": "fim",
       "texto": "Lançamentos e acompanhamento respeitam meses fechados e permissões por departamento."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Mês fechado trava o lançamento do orçamento.",
      "Departamento só lança nos centros × planos permitidos."
     ],
     "origem": [
      "js/orcamento/orion-fechamento.js",
      "js/orcamento/orion-departamentos.js",
      "js/orcamento/orion-departamentos-ui.js"
     ],
     "ligacoes": [
      {
       "para": "orcamento-e-orion.lancar-aprovar-orcamento-area",
       "tipo": "dispara",
       "texto": "Mês fechado trava o lançamento e o departamento só lança nos centros e planos permitidos."
      }
     ]
    },
    {
     "id": "configuracoes-gerais.cadastros-cobranca",
     "nome": "Cadastrar motivos de cancelamento e preâmbulos",
     "objetivo": "Manter a lista de motivos usados no cancelamento direto no Sienge e os preâmbulos das ocorrências.",
     "gatilho": "manual",
     "onde": "Configurações gerais > Motivos de cancelamento / Preâmbulos",
     "quem": "Perfil com acesso a cada tela",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Carrega os motivos gravados e junta com os padrões."
      },
      {
       "tipo": "operador",
       "texto": "Inclui, edita ou exclui motivo (código e nome)."
      },
      {
       "tipo": "sistema",
       "texto": "Grava a lista no banco, resolvendo conflito pela data mais nova."
      },
      {
       "tipo": "operador",
       "texto": "Preâmbulos: cadastra o texto padrão e os responsáveis."
      },
      {
       "tipo": "fim",
       "texto": "Cancelamento e ocorrências usam as listas atualizadas."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [],
     "origem": [
      "js/nucleo/app.js: renderMotivosCancelamento",
      "js/nucleo/app.js: cancelMotivosGravar",
      "js/nucleo/app.js: loadPreamblesConfigTab"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.gerar-autorizacao-escritura",
       "tipo": "compartilha",
       "texto": "Os preâmbulos das empresas também entram nos documentos do Relacionamento."
      }
     ]
    },
    {
     "id": "configuracoes-gerais.mapas-kmz",
     "nome": "Enviar mapas urbanísticos e KMZ dos lotes",
     "objetivo": "Guardar a planta (PDF) de cada empreendimento e as coordenadas dos lotes a partir do KMZ do Google Earth.",
     "gatilho": "manual",
     "onde": "Configurações gerais > Projeto Urbanístico / Upload de KMZ",
     "quem": "Perfil com acesso a cada tela",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Projeto Urbanístico: escolhe o empreendimento e envia o PDF da planta (ou substitui/exclui)."
      },
      {
       "tipo": "sistema",
       "texto": "Guarda o PDF no armazenamento do empreendimento."
      },
      {
       "tipo": "operador",
       "texto": "Upload de KMZ: envia o arquivo do Google Earth."
      },
      {
       "tipo": "sistema",
       "texto": "Procura os lotes pelo código no nome (vale mais que a pasta) e limpa caracteres invisíveis."
      },
      {
       "tipo": "sistema",
       "texto": "Registra as coordenadas e polígonos de lotes e quadras no banco."
      },
      {
       "tipo": "fim",
       "texto": "Ficha do cliente mostra os mapas do lote e do empreendimento."
      }
     ],
     "automacoes": [],
     "documentos": [
      "PDF da planta urbanística",
      "KMZ do Google Earth"
     ],
     "integracoes": [
      "Supabase",
      "Armazenamento de arquivos"
     ],
     "travas": [],
     "origem": [
      "js/nucleo/app.js: mapaPlantaAbrir",
      "js/nucleo/app.js: uploadKMZ",
      "js/nucleo/app.js: loadKMZList"
     ],
     "ligacoes": [
      {
       "para": "relacionamento.ver-imagem-satelite",
       "tipo": "dispara",
       "texto": "As coordenadas dos lotes do KMZ alimentam o mapa de situação dos lotes."
      }
     ]
    },
    {
     "id": "configuracoes-gerais.tags-tipos-documento",
     "nome": "Gerenciar tags de anexos e tipos de documento",
     "objetivo": "Manter as tags de anexos (com pedido e aprovação de tag nova) e ver quais documentos do Sienge exigem ciência.",
     "gatilho": "manual",
     "onde": "Configurações gerais > Tags de Anexos / Tipos de Documento",
     "quem": "Tags: perfil com acesso; aprovar tag: administrador",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Cria, edita ou exclui tags de anexos."
      },
      {
       "tipo": "operador",
       "texto": "Um usuário pede tag nova; o sistema mostra tags parecidas."
      },
      {
       "tipo": "automacao",
       "texto": "O pop-up das solicitações abre para o ADMINISTRADOR PRINCIPAL e o back office."
      },
      {
       "tipo": "decisao",
       "texto": "O administrador aprova?",
       "sim": "Cria a tag (ou usa uma existente).",
       "nao": "Recusa com motivo."
      },
      {
       "tipo": "envio",
       "texto": "Avisa quem pediu (aviso no Integra e e-mail quando aprovada)."
      },
      {
       "tipo": "integracao",
       "texto": "Tipos de Documento: lista do Sienge com quais exigem ciência antes da autorização."
      },
      {
       "tipo": "fim",
       "texto": "Tags e tipos de documento atualizados."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Sienge",
      "Microsoft/Outlook",
      "Supabase"
     ],
     "travas": [
      "Aprovar tag só administrador."
     ],
     "origem": [
      "js/nucleo/config-tags.js: saveTag",
      "js/nucleo/config-tags.js: aprovar",
      "js/nucleo/config-tags.js: recusar",
      "api/_lib/tag-aprovada-email.js",
      "js/nucleo/documentos-sienge.js"
     ],
     "ligacoes": [
      {
       "para": "comercial.enviar-anexos-ao-sienge",
       "tipo": "compartilha",
       "texto": "As tags de anexos são as usadas ao enviar documentos para a unidade no Sienge."
      },
      {
       "para": "contas-a-pagar.consultar-conferir-titulos",
       "tipo": "compartilha",
       "texto": "Tipos de documento que exigem ciência bloqueiam a autorização no pagamento."
      },
      {
       "para": "seguranca.alertas-automaticos",
       "tipo": "compartilha",
       "texto": "O pedido de tag nova abre pop-up para o administrador."
      }
     ]
    },
    {
     "id": "configuracoes-gerais.usuarios-perfis",
     "nome": "Gerenciar usuários, perfis e permissões",
     "objetivo": "Cadastrar usuários, definir o perfil de cada um e as permissões por módulo, tela e ação.",
     "gatilho": "manual",
     "onde": "Configurações gerais > Usuários e Perfis",
     "quem": "Perfil com acesso a Usuários e Perfis; ADMINISTRADOR e ADMINISTRADOR PRINCIPAL têm tudo",
     "etapas": [
      {
       "tipo": "sistema",
       "texto": "Carrega usuários e perfis (mostra o que está no navegador enquanto a nuvem responde)."
      },
      {
       "tipo": "operador",
       "texto": "Cria ou edita usuário: nome (sempre em maiúsculas), e-mail, perfil, empresas, cidades, departamentos e gestor."
      },
      {
       "tipo": "decisao",
       "texto": "O e-mail já pertence a outro usuário?",
       "sim": "Bloqueia: o e-mail é a chave do cadastro.",
       "nao": "Salva o usuário."
      },
      {
       "tipo": "operador",
       "texto": "Ativa ou inativa o usuário."
      },
      {
       "tipo": "operador",
       "texto": "Cria, duplica, renomeia ou exclui perfis."
      },
      {
       "tipo": "operador",
       "texto": "Marca permissões por módulo, tela (acessar/editar) e ação, na ordem do menu."
      },
      {
       "tipo": "sistema",
       "texto": "Ligar uma ação liga a tela e o módulo; desligar o módulo desliga tudo abaixo."
      },
      {
       "tipo": "sistema",
       "texto": "Grava as permissões no banco para todos."
      },
      {
       "tipo": "fim",
       "texto": "Menu e telas passam a respeitar o novo acesso."
      }
     ],
     "automacoes": [],
     "documentos": [],
     "integracoes": [
      "Supabase"
     ],
     "travas": [
      "Administrador sempre tem todas as permissões.",
      "ADMINISTRADOR PRINCIPAL tem os mesmos acessos e é o único que recebe os pop-ups de alerta do administrador."
     ],
     "origem": [
      "js/nucleo/config-users.js: loadUsers",
      "js/nucleo/config-users.js: saveUserModal",
      "js/nucleo/config-users.js: addProfile",
      "js/nucleo/config-users.js: savePermissions",
      "js/nucleo/config-users.js: ensureAlcadaProfiles"
     ],
     "ligacoes": [
      {
       "para": "seguranca.alertas-automaticos",
       "tipo": "compartilha",
       "texto": "Só o ADMINISTRADOR PRINCIPAL recebe os pop-ups de alerta do administrador."
      }
     ]
    },
    {
     "id": "configuracoes-gerais.gamificacao-app",
     "nome": "Gamificação no app (Sou colaborador)",
     "objetivo": "Colaborador ver ML Coins, nível e ranking, concluir missões, resgatar prêmios e acompanhar o mural pelo app, com o mesmo login.",
     "gatilho": "manual",
     "onde": "Integra no celular > Gamificação",
     "quem": "Todo colaborador com conta Microsoft @mouraleite",
     "etapas": [
      {
       "tipo": "operador",
       "texto": "Abre Gamificação no app (primeiro acesso: completa departamento e diretoria)"
      },
      {
       "tipo": "sistema",
       "texto": "Servidor confere o login Microsoft e acessa o banco da gamificação como a própria pessoa"
      },
      {
       "tipo": "operador",
       "texto": "Conclui uma missão: botão, foto pela câmera, link ou elogio a um colega"
      },
      {
       "tipo": "decisao",
       "texto": "Missão já feita no período, prazo encerrado ou foto repetida?",
       "sim": "Mostra a mensagem do banco e não pontua",
       "nao": "Credita os ML Coins"
      },
      {
       "tipo": "operador",
       "texto": "Resgata prêmio ou ativa o boost 2× (com confirmação)"
      },
      {
       "tipo": "fim",
       "texto": "Saldo, extrato e ranking atualizados, iguais aos do portal"
      }
     ],
     "automacoes": [
      "A cada 10 min, missão nova ou surpresa vira push para quem tem os avisos do app ligados"
     ],
     "documentos": [],
     "integracoes": [
      "Supabase da gamificação",
      "Microsoft Entra ID"
     ],
     "travas": [
      "Só @mouraleite com login confirmado no servidor",
      "Regras de pontos, cooldown, estoque e nível ficam no banco da gamificação",
      "Chaves só na Vercel",
      "Administração de missões e prêmios continua no portal"
     ],
     "origem": [
      "vistoria-app/gamificacao.js",
      "api/_lib/gamificacao.js",
      "lib/gamificacao-core.js"
     ],
     "ligacoes": []
    }
   ]
  }
 ],
 "rotinas": [
  {
   "caminho": "/api/rotinas-telas?rotina=caixa",
   "cron": "6 10,14,18 * * *",
   "horario": "todo dia às 7h06, 11h06 e 15h06",
   "nome": "Foto do caixa diário",
   "oQueFaz": "Roda no servidor o mesmo cálculo da tela Fluxo de caixa diário para cada empresa gerida e grava a posição de caixa usada pelo app de gestão e pelo aviso de caixa. Se o tempo acaba, chama a si mesma para continuar (até 3 vezes por turno).",
   "modulo": "Caixa e Banco",
   "grava": "Banco do Integra (foto da posição de caixa por empresa e andamento); Sienge só leitura"
  },
  {
   "caminho": "/api/rotinas-telas?rotina=pagamento",
   "cron": "9 10 * * 1-5",
   "horario": "segunda a sexta às 7h09",
   "nome": "Gerar pagamento pré-conferido",
   "oQueFaz": "Roda a tela Gerar Pagamento com o período padrão, confere boletos, PIX e notas (inclusive o PDF) e guarda o que foi conferido sem falha para a busca do operador reaproveitar.",
   "modulo": "Contas a Pagar",
   "grava": "Banco do Integra (pré-conferência); não monta nem altera lote; Sienge só leitura"
  },
  {
   "caminho": "/api/financiamento-potencial-rotina",
   "cron": "26 9,10,11 * * *",
   "horario": "todo dia às 6h26, 7h26 e 8h26",
   "nome": "Satélite dos financiamentos em potencial",
   "oQueFaz": "Confere se a Esri publicou imagem de satélite nova, reanalisa até 60 lotes por dia com foto mais nova e grava o resumo; o que muda de grupo volta para 'a validar'.",
   "modulo": "Cobrança (Financiamento em potencial)",
   "grava": "Banco do Integra (resumo e lotes reanalisados); push ao ADMINISTRADOR PRINCIPAL"
  },
  {
   "caminho": "/api/morning-warmup",
   "cron": "0 10 * * *",
   "horario": "todo dia às 7h00",
   "nome": "Batimento da manhã",
   "oQueFaz": "Dispara as rotinas do início do dia (caução, comercial, distrato, credores, valor a receber, títulos incompletos, reembolso, antecipações, remessa avulsa, relatório semanal, lembrete do cartão), sincroniza clientes e monta a fila de inadimplentes e recebimentos das empresas internas.",
   "modulo": "Cobrança / Segurança (Saúde das rotinas)",
   "grava": "Banco do Integra (caches do dia, fila de cobrança, estado da rotina); apaga fotos de verificação de identidade com mais de 90 dias"
  },
  {
   "caminho": "/api/morning-warmup?etapa=cfin",
   "cron": "40 11 * * *",
   "horario": "todo dia às 8h40",
   "nome": "Contas pagas (controle financeiro)",
   "oQueFaz": "Grava as contas pagas do Sienge de 01/01/2026 até o dia que saiu dos últimos 60 dias, regravando o mês do corte, sem esperar a fila da cobrança.",
   "modulo": "Compras / Controle financeiro",
   "grava": "Banco do Integra (histórico de contas pagas)"
  },
  {
   "caminho": "/api/estoque-batimento",
   "cron": "30 10 * * *",
   "horario": "todo dia às 7h30",
   "nome": "Batimento do estoque",
   "oQueFaz": "Lê no Sienge as unidades, contratos e saldos de cada empreendimento e atualiza o estoque comercial, guardando pendências para tentar de novo.",
   "modulo": "Comercial (Estoque)",
   "grava": "Banco do Integra (estoque comercial e controle do batimento)"
  },
  {
   "caminho": "/api/comercial-batimento",
   "cron": "5,35 10-23 * * *",
   "horario": "a cada 30 min (minutos 05 e 35) das 7h05 às 20h35",
   "nome": "Batimento de vendas e distratos",
   "oQueFaz": "Grava o batimento de vendas e distratos mês a mês, para trás, 2 meses por vez, continuando sozinho até fechar o dia.",
   "modulo": "Comercial",
   "grava": "Banco do Integra (uma linha por mês do batimento comercial)"
  },
  {
   "caminho": "/api/marketing-budget-celular",
   "cron": "25 11-23 * * *",
   "horario": "de hora em hora das 8h25 às 20h25",
   "nome": "Budget de marketing para o celular",
   "oQueFaz": "Calcula no servidor a verba de marketing (VGV × %), o realizado, comprometido e previsto por centro de custo, com a mesma regra da tela Marketing › Budget.",
   "modulo": "Marketing (app de gestão)",
   "grava": "Banco do Integra (budget de marketing para o app)"
  },
  {
   "caminho": "/api/estoque-batimento?retomar=1",
   "cron": "15,45 10-23 * * *",
   "horario": "a cada 30 min (minutos 15 e 45) das 7h15 às 20h45",
   "nome": "Retomada do batimento do estoque",
   "oQueFaz": "Continua o batimento do estoque de onde parou e tenta de novo as pendências (empreendimento, cliente, saldo, contratos) com espera crescente.",
   "modulo": "Comercial (Estoque)",
   "grava": "Banco do Integra (estoque comercial e pendências)"
  },
  {
   "caminho": "/api/central-email-respostas",
   "cron": "*/30 * * * *",
   "horario": "a cada 30 min, o dia todo",
   "nome": "Respostas e confirmações dos e-mails da Central",
   "oQueFaz": "Lê as caixas de envio, casa confirmações de entrega e leitura com cada envio e captura a resposta do cliente, gerando ocorrência Receptivo na ficha.",
   "modulo": "Cobrança (Central de e-mail)",
   "grava": "Banco do Integra (registro dos envios e ocorrências Receptivo)"
  },
  {
   "caminho": "/api/cliente-agenda-rotina",
   "cron": "12 10 * * *",
   "horario": "todo dia às 7h12",
   "nome": "Envios e lembretes da Área do cliente",
   "oQueFaz": "Envia os boletos, extratos e lembretes que o próprio cliente agendou na Área do cliente.",
   "modulo": "Relacionamento (Área do cliente)",
   "grava": "E-mail pela caixa recebimentos@ e push no celular do cliente; registro no banco"
  },
  {
   "caminho": "/api/caixa-recebimentos-rotina",
   "cron": "7,37 * * * *",
   "horario": "a cada 30 min (minutos 07 e 37), o dia todo",
   "nome": "Leitura da caixa recebimentos@",
   "oQueFaz": "Lê a caixa de e-mail recebimentos@, identifica o cliente pelo e-mail do cadastro e guarda cada mensagem (cliente, a identificar ou outros) para a home do operador.",
   "modulo": "Cobrança (Central de e-mail)",
   "grava": "Banco do Integra (mensagens da caixa e ocorrência Receptivo)"
  },
  {
   "caminho": "/api/dommus-rotina",
   "cron": "23,53 * * * *",
   "horario": "a cada 30 min (minutos 23 e 53), o dia todo",
   "nome": "Respostas do WhatsApp (Dommus Conecta)",
   "oQueFaz": "Olha os atendimentos do WhatsApp abertos pelo Integra nos últimos 15 dias: mensagem do cliente vira ocorrência Receptivo e anexo pendente é reenviado.",
   "modulo": "Cobrança (Central / Agenda)",
   "grava": "Banco do Integra (ocorrências); Dommus Conecta (reenvio de anexo)"
  },
  {
   "caminho": "/api/conecta-monitor-rotina",
   "cron": "5 11,13,15,17,19,21 * * 1-6",
   "horario": "segunda a sábado às 8h05, 10h05, 12h05, 14h05, 16h05 e 18h05",
   "nome": "Monitor do Conecta",
   "oQueFaz": "Lê as conversas do dia no Dommus Conecta, aponta quem ficou sem resposta (mais de 30 min) e, com o Claude, avalia irritação, sentimento e sugere resposta.",
   "modulo": "Relacionamento (Base de conhecimento › Monitor)",
   "grava": "Banco do Integra (tabela do monitor do Conecta)"
  },
  {
   "caminho": "/api/remessa-avulsa-auto",
   "cron": "55 11-20 * * *",
   "horario": "de hora em hora das 8h55 às 17h55",
   "nome": "Envio automático da remessa avulsa",
   "oQueFaz": "Manda o boleto por e-mail a quem está apto no batimento do dia (vencimento de hoje em diante, sem envio feito), em lotes de 3. Não roda no primeiro dia útil do mês nem com a opção desligada.",
   "modulo": "Financeiro (Remessa avulsa)",
   "grava": "E-mail com boleto ao cliente; andamento no banco do Integra"
  },
  {
   "caminho": "/api/vistoria-ciclo",
   "cron": "40 12,16 * * 1-5",
   "horario": "segunda a sexta às 9h40 e 13h40",
   "nome": "Ciclo do app de vistoria",
   "oQueFaz": "Com a regra ligada: dispensa vistorias de clientes que ficaram em dia, reenvia ao Sienge as concluídas pendentes, dispara vistorias agrupadas por cidade e manda lembretes de prazo.",
   "modulo": "Engenharia (Vistoria)",
   "grava": "Banco do Integra (vistorias); Sienge (anexos); push ao vistoriador"
  },
  {
   "caminho": "/api/checklist-estoque-rotina",
   "cron": "25 11 * * 1-5",
   "horario": "segunda a sexta às 8h25",
   "nome": "Check list de lotes do estoque",
   "oQueFaz": "Com o check list ligado: fecha vistoria de lote vendido, reenvia ao Sienge as concluídas pendentes e cria as vistorias de rotina dos lotes devidos.",
   "modulo": "Engenharia (Check list do estoque)",
   "grava": "Banco do Integra (vistorias); Sienge (fotos nos anexos da unidade); push ao responsável"
  },
  {
   "caminho": "/api/cv-estoque-rotina",
   "cron": "12,42 10-23 * * *",
   "horario": "a cada 30 min (minutos 12 e 42) das 7h12 às 20h42",
   "nome": "Sienge × CV e reservas",
   "oQueFaz": "Lê em partes as unidades do CV (1x por dia) e compara com o estoque do Sienge, e as reservas em andamento (a cada 2 h), sem dados do cliente.",
   "modulo": "Comercial (Reservas CV)",
   "grava": "Banco do Integra (divergências e reservas); aviso aos administradores em divergência nova"
  },
  {
   "caminho": "/api/parceiro?acao=rel-rotina",
   "cron": "33 10 * * *",
   "horario": "todo dia às 7h33",
   "nome": "Relatórios agendados do parceiro",
   "oQueFaz": "Envia por e-mail os relatórios do portal do parceiro agendados para o dia do mês que ainda não saíram no mês.",
   "modulo": "Parceiros e sócios",
   "grava": "E-mail com relatório anexo; marca do envio no agendamento (banco do Integra)"
  },
  {
   "caminho": "/api/diagnostico-semanal",
   "cron": "18 10 * * 1",
   "horario": "segunda às 7h18",
   "nome": "Diagnóstico semanal da cobrança",
   "oQueFaz": "Envia a cada operador de cobrança interna o resumo da semana e o PDF de 4 páginas do diagnóstico, com cópia ao supervisor.",
   "modulo": "Cobrança",
   "grava": "E-mail com PDF; último envio registrado no banco do Integra"
  },
  {
   "caminho": "/api/clicksign-rotina",
   "cron": "*/10 10-23 * * *",
   "horario": "a cada 10 min das 7h00 às 20h50",
   "nome": "Leitura da Clicksign (dia)",
   "oQueFaz": "Atualiza a situação dos envelopes abertos na Clicksign (até 40 por vez) para quem assinou aparecer no Integra e gerar aviso; expira trocas de cadastro com prazo vencido.",
   "modulo": "Documentos / Relacionamento (assinaturas)",
   "grava": "Banco do Integra (situação dos envelopes e avisos)"
  },
  {
   "caminho": "/api/clicksign-rotina",
   "cron": "*/10 0-1 * * *",
   "horario": "a cada 10 min das 21h00 às 22h50",
   "nome": "Leitura da Clicksign (noite)",
   "oQueFaz": "Mesma leitura dos envelopes abertos da Clicksign, no começo da noite.",
   "modulo": "Documentos / Relacionamento (assinaturas)",
   "grava": "Banco do Integra (situação dos envelopes e avisos)"
  },
  {
   "caminho": "/api/clicksign-rotina",
   "cron": "*/30 2-9 * * *",
   "horario": "a cada 30 min das 23h00 às 6h30",
   "nome": "Leitura da Clicksign (madrugada)",
   "oQueFaz": "Mesma leitura dos envelopes abertos da Clicksign, com intervalo maior de madrugada.",
   "modulo": "Documentos / Relacionamento (assinaturas)",
   "grava": "Banco do Integra (situação dos envelopes e avisos)"
  },
  {
   "caminho": "/api/painel-pagamentos-rotina",
   "cron": "14 11 * * *",
   "horario": "todo dia às 8h14 (envia só na terça ou no dia do piloto)",
   "nome": "Painel semanal de pagamentos",
   "oQueFaz": "Na terça (com o envio ligado) manda a cada gerente e diretor o resumo dos pagamentos das áreas dele e as previsões PPC/PCT em aberto; no dia do piloto manda todas as áreas ao e-mail do piloto.",
   "modulo": "Contas a Pagar / Compras",
   "grava": "E-mail com anexo; foto da semana no banco do Integra"
  },
  {
   "caminho": "/api/repasse-estimativa-rotina",
   "cron": "15,45 9 * * *",
   "horario": "todo dia às 6h15 e 6h45",
   "nome": "Estimativa de repasse aos parceiros",
   "oQueFaz": "Para cada parceria/sociedade, lê caixa, contas a receber e a pagar no Sienge e estima o repasse ou a distribuição do mês (e da competência anterior ainda não repassada).",
   "modulo": "Caixa e Banco",
   "grava": "Banco do Integra (estimativa de repasse do mês)"
  },
  {
   "caminho": "/api/carteira-rotina",
   "cron": "10,40 12 * * *",
   "horario": "todo dia às 9h10 e 9h40",
   "nome": "Carteira de recebíveis",
   "oQueFaz": "Para cada centro de custo com lotes, lê o saldo devedor dos clientes a valor presente no Sienge e grava só os agregados, trocando a posição no fim da rodada.",
   "modulo": "Gerencial / Contábil",
   "grava": "Banco do Integra (carteira por centro e resumo)"
  },
  {
   "caminho": "/api/carteira-rotina?seg=1",
   "cron": "10 13 * * *",
   "horario": "todo dia às 10h10",
   "nome": "Carteira de recebíveis (retomada)",
   "oQueFaz": "Rede de segurança que retoma a rodada da carteira de onde parou.",
   "modulo": "Gerencial / Contábil",
   "grava": "Banco do Integra (carteira por centro e resumo)"
  },
  {
   "caminho": "/api/compras-dashboard-rotina",
   "cron": "3 10 * * *",
   "horario": "todo dia às 7h03",
   "nome": "Batimento das notas de compras",
   "oQueFaz": "Busca no Sienge as notas dos meses não cobertos e dos últimos 90 dias e grava o histórico do Dashboard de compras; depois grava os meses por data de pagamento (PMP).",
   "modulo": "Compras (Dashboard)",
   "grava": "Banco do Integra (histórico mensal de notas e pagas); aviso ao ADMINISTRADOR PRINCIPAL se falhar 3 vezes"
  },
  {
   "caminho": "/api/compras-dashboard-rotina?seg=1",
   "cron": "28,48 10 * * *",
   "horario": "todo dia às 7h28 e 7h48",
   "nome": "Batimento das notas de compras (retomada 1)",
   "oQueFaz": "Retoma o batimento do Dashboard de compras de onde parou; com o dia concluído, sai na hora.",
   "modulo": "Compras (Dashboard)",
   "grava": "Banco do Integra (histórico mensal de notas)"
  },
  {
   "caminho": "/api/compras-dashboard-rotina?seg=2",
   "cron": "0,30 11 * * *",
   "horario": "todo dia às 8h00 e 8h30",
   "nome": "Batimento das notas de compras (retomada 2)",
   "oQueFaz": "Segunda rede de segurança do batimento do Dashboard de compras.",
   "modulo": "Compras (Dashboard)",
   "grava": "Banco do Integra (histórico mensal de notas)"
  },
  {
   "caminho": "/api/solicitacoes-app-rotina",
   "cron": "17 11-23 * * *",
   "horario": "de hora em hora das 8h17 às 20h17",
   "nome": "Solicitações pelo app",
   "oQueFaz": "Confere as assinaturas das trocas de vencimento pedidas pela Área do cliente, marca as expiradas e confere a troca no Sienge.",
   "modulo": "Relacionamento (Pedidos do app)",
   "grava": "Banco do Integra (etapas das solicitações)"
  },
  {
   "caminho": "/api/aviso-pdf-rotina",
   "cron": "*/10 * * * *",
   "horario": "a cada 10 min, o dia todo",
   "nome": "Avisos com PDF e alertas",
   "oQueFaz": "Manda o push 'concluído' dos relatórios em PDF pedidos no app, prepara os dados da Transferência Avaré x MLDU, refaz o risco de distrato se a rotina das 7h falhou e alerta rotinas com problema.",
   "modulo": "Segurança / Caixa e Banco / app de gestão",
   "grava": "Push no celular; banco do Integra (avisos, dados da transferência Avaré, risco de distrato)"
  }
 ]
};
