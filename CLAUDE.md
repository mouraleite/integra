# CLAUDE.md — passagem de bastão (branch Marcelo)

Escrito em 08/12/2026 ao final da sessão do Claude com o Marcelo (Controladoria, Moura Leite). Vale para quem continuar o trabalho na branch **Marcelo** (aba Code). O Israel administra o Integra e publica em produção.

## Como trabalhar com o Marcelo

- Responder sempre em **português**, curto e direto. O Marcelo é de finanças, não é de TI: explique em linguagem de negócio (o que muda na tela, de onde vem o número), sem jargão técnico.
- **Seguir sozinho até o fim** e só chamar o Marcelo quando precisar de uma **decisão dele** (regra de negócio, número de referência, algo que não dá para desfazer). Não pedir licença para cada passo.
- **Não inventar nenhum número.** Todo número vem de uma tela/fonte do Integra (Sienge, CV, Supabase, arquivos M_ da Modelagem). Se a fonte não tem o dado, aparece "–" e se avisa o que falta.
- Quando houver diferença entre o Integra e um material antigo (ex.: book de setembro), mostrar a diferença e a causa; a decisão dele hoje é **seguir o Integra**.

## Regras de git (obrigatórias)

- Trabalhar **sempre na branch Marcelo**. Nunca em main/develop. Push: `git push origin HEAD:Marcelo`.
- Antes de mexer: `git fetch origin` e **merge da main** com a mensagem `Traz as novidades da main para a branch Marcelo`.
- Conflito no merge: **pare e mostre ao Marcelo**, exceto:
  - `index.html` só com `?v=` diferente: fique com as linhas da branch (HEAD), **mantenha as linhas novas que só a main tem** (ex.: script novo) e refaça o `?v=` dos arquivos que a main mudou. Nunca commitar com `<<<<<<<`/`>>>>>>>` (conferir com `grep -c '<<<<<<<\|>>>>>>>' index.html` = 0).
  - `css/style.css` com blocos novos dos dois lados: manter os dois.
  - Lista de rotas do gateway (`api/gateway.js`): manter as duas.
- `?v=` de cada arquivo no `index.html` = primeiros 10 caracteres do SHA-1 do conteúdo do arquivo. Sempre que mudar um .js/.css carregado pelo index, atualizar o `?v=` dele no mesmo commit.
- Nunca: `git restore`/`reset`/`checkout -- arquivo`, `push --force`, apagar arquivo sem perguntar, mexer em `deploy.bat` ou `_version_bump.ps1`.
- **Um commit por alteração**, mensagem em português: título, linha em branco e os itens
  `- O que muda na tela:` · `- Onde fica:` · `- Permissão nova:` · `- Grava dados?`
  e no fim:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` e a linha `Claude-Session:` da sessão.
  Commit com `git -c user.name=Claude -c user.email=noreply@anthropic.com commit`.
- Push depois de cada commit. Teste em https://integra-git-marcelo-mouraleite1.vercel.app (esperar o deploy da Vercel ficar "success"). Produção quem publica é o Israel.
- Mudança que o Israel precisa aprovar sozinha (ex.: código dele) → avisar no próprio texto do commit ("Israel: …").

## Segurança e dados

- Repositório é **público**: nunca colocar usuário, senha, token ou chave no código; nunca commitar `.env`, planilhas com dados reais ou dumps do banco. Modelos de apresentação com números reais **não** vão para o repositório: o Marcelo sobe pela tela.
- O banco (Supabase, mesmo para teste e produção) tem **dados reais de produção**: nunca apagar nem sobrescrever coleções/documentos existentes; só acrescentar campos ou documentos novos.
- Nunca imprimir segredos de `.env`. Senhas, chaves e pagamentos: quem digita é o usuário.
- Não guardar CPF, nome ou e-mail de cliente.
- O arquivo "Instruções para atualização.txt" tem uma senha em texto e `api/_lib/cvcrm-proxy.js` tem um token fixo: **não repetir esses valores** em lugar nenhum (pendência do Israel, abaixo).
- Valores em centavos inteiros quando gravados; funções da Vercel têm limite de 60 s.

## O que foi feito (fase 1 e fase 2 do Book)

### Órion › Book de resultados (permissão `sub_orion_geral_book_resultados_acessar`)
Arquivos: `js/orcamento/orion-book.js` (abas e cálculos), `orion-book-modelos.js` (modelos de apresentação e gerador), `orion-book-slides.js` (números dos slides detalhados), `orion-book-previa.js` (prévia), `orion-book-extras.js` (aba 05), `api/_lib/book-pdf.js` (PDF).
- Períodos: mês, trimestre, semestre, ano; colunas período, anterior, mesmo período do ano anterior, acumulado e acumulado anterior.
- Abas: Painel · 01 Dados operacionais · 02 Resultado caixa · 03 Resultado contábil · 04 Anexos · 05 Mais análises · Fechamento e o que mudou · Modelos de apresentação.
- Fechamento: "fechar o book" guarda uma foto (coleção `book_resultados`) e mostra "o que mudou desde o último book". Textos do período (manchete, leitura, comentários, escolhas da prévia) ficam no `rascunho` do mesmo documento.
- **Modelos de apresentação**: PowerPoint com marcadores `{{...}}`, `{{bloco:...}}` (gráfico) e `{{tabela:...}}` (tabela), mesma linha dos templates da Central de e-mail do Israel (sem misturar os cadastros). Cadastro em `orion_config/book_modelos`, arquivo em `book_modelos_arquivos` (em partes). Modelo novo/trocado fica **pendente até um administrador aprovar**. Botão "Trocar o arquivo". O modelo sempre carrega **todos** os slides; o que entra se escolhe na prévia (Conselho começa com a seleção antiga dele como sugestão).
- Três modelos aprovados: **Diretoria, Conselho, Gerencial** (todos com o desenho do book de setembro; os 35 slides ligados ao Book).
- **Prévia** slide a slide antes de gerar: escolhe o visual de cada gráfico (original, colunas, barras, linhas, tabela, cartões), edita os comentários (o Integra escreve automaticamente só com os números; o editado vale no lugar) e tira slides. **Os números não se alteram na montagem.** Caixa de progresso fixa no canto da tela enquanto carrega.
- Arquivo gerado: compactado, **sem a planilha interna dos gráficos** e marcado como versão final.
- **Prévia em PDF** (igual ao PowerPoint) pelo Microsoft 365 da empresa: rota `/api/book-pdf` pronta, **esperando a permissão do Israel** (abaixo).
- Aba 05 Mais análises: carteira e cobrança (Modelagem), banco de terrenos, resultado por empreendimento (viabilidades aprovadas × vendas/entradas), caixa projetado (Modelagem), canal/corretor (reservas do CV) e marketing por venda.
- Permissão do Book dada aos perfis **DIRETOR FINANCEIRO E ADM** (só o Book dentro do Órion) e **GERENTE FP&A**; administradores já têm.

### Outras entregas desta sessão
- Modelagem Financeira: cenários de lançamento e balancete; caixa mínimo e dividendos por empresa (`js/financeiro/caixa-minimo.js`, botão na Parametrização de parceiro); carteira do parceiro com rateio da parceria; percentuais dos empreendimentos amarrados ao Integra (versão automática a partir do mês da mudança).
- Viabilidades: campos **etapa da negociação** e **temperatura**.
- Resultado de caixa (Caixa ML): o orçado deixou de contar em dobro o total do grupo quando o arquivo do orçamento traz o total (ex.: set/26).
- Dashboard Comercial: cores na paleta do Integra e no padrão do BI (vendas azul-marinho, distratos vermelho, variação verde, relação cinza; perfil do distrato e iniciativa/causa na paleta do Integra).
- Encaminhar para produção: agrupado por assunto e com as alterações substituídas recolhidas (commits 4cb43e08 e 74e1927c, independentes, para o Israel aprovar antes do resto).

## Decisões do Marcelo (não rediscutir)

- Seguir o **Integra** quando divergir do book de setembro (saldo de caixa de set/26 = R$ 10,6 M; distratos jan–set/25 = 131; % MLDU do cadastro de empresas; % do Gastão do cadastro).
- Permuta nos distratos: a restituição vai inteira para a coluna Permuta. Saldo retido = recebido − devolvido + permuta.
- Ticket: ficam fora do ticket médio os contratos acima de 4× a mediana do próprio produto (ex.: 2 contratos de área comercial do Mirante dos Ramos); continuam nas vendas e no VGV. Interno × externo = regra do Dashboard Comercial (lista de lotes de venda externa).
- Data de lançamento orçada: 1º mês com venda orçada (não vem das viabilidades). Combinado = o mesmo do book.
- VGV orçado da Moura Leite inclui produtos ainda sem venda (empresa pelo cadastro do centro de custo).
- Cobertura do caixa = saldo de dezembro ÷ média mensal de impostos + custos e despesas do ano (real + forecast). A Moura Leite não tem caixa mínimo cadastrado.
- Metas: fora do Book. CAC completo: fora (comissões não aparecem separadas); mostra só marketing por venda.
- Novos negócios e temperatura do pipeline: se estiverem vazios, deixar esses slides de fora na montagem.
- Não precisa fechar o book de set/26; a primeira foto será a do primeiro book apresentado pelo Integra.
- Visual sempre escolhido no Integra (o arquivo traz o original); o "Original do modelo" é sempre uma opção.

## Pendências

### Com o Israel
1. **Prévia em PDF**: dar ao app do Graph do e-mail a permissão `Sites.Selected` num site do SharePoint (ex.: "Integra – Book") com papel de escrita e criar a variável `BOOK_PDF_SITE_ID` (Production e Preview). Texto completo já entregue ao Marcelo. Depois: testar o botão "Ver em PDF".
2. Publicar em produção o trabalho da branch Marcelo (primeiro o bloco do Encaminhar para produção).
3. Variável `GITHUB_LEITURA_TOKEN` (fine-grained, Contents read-only) para o Encaminhar para produção não esbarrar no limite do GitHub.
4. Tirar do código o token fixo de `api/_lib/cvcrm-proxy.js` e a senha do arquivo "Instruções para atualização.txt" (passar para variáveis do Vercel).

### Com o Marcelo / outras pessoas
- Percentuais: trava do Ramos; Gastão e Terras de Itu I (pendentes no cadastro de percentuais).
- Gerente: modelar a carteira do centro de custo do parceiro e afins na Modelagem.
- Etapa da negociação e temperatura: preencher nas viabilidades.

### Limitações conhecidas (sem decisão pendente)
- Inadimplência de 12 meses atrás sai "–" até jul/27 (fotos da Cobrança começam em jul/26).
- Resultado por empreendimento: entradas só para os produtos que o Resultado de caixa separa.
- Prévia do Conselho ainda não conferida na tela.

## Apresentação "Cenários de lançamento 2028–2035" (feito em 08/12/2026)

- **Modelagem › Cenários de lançamento** (`js/orcamento/orion-modelagem-cenarios-salvos.js`):
  - cenários gravados com nome em `orion_config/modelagem_cenarios`, por código do vínculo, com quem gravou e quando; arquivar não apaga;
  - fixos: Atual (0+12) e Cenário 1 – sem Zarif;
  - gravado: **Cenário 3 – menor exposição**, pelo "Sugerir datas" (só adia; nada em dez/jan/fev; até 1 lançamento por mês; ano com 2 ou mais não fica com menos de 2). O botão adia, um a um, o lançamento que mais melhora o menor caixa da Moura Leite. Leva cerca de 10 s.
  - comparativo só da Moura Leite, **até dez/2035**: sem o Zarif, o caixa cai depois de 2035 (−172 mi em 2055).
- **Book › Modelos de apresentação**:
  - tipo de modelo "cenarios" (`js/orcamento/orion-book-cenarios.js`), com até 4 posições (`cen1_…`, posição 1 = referência);
  - marcadores `cenN_*`, blocos `cen_caixa_mes` e `cenN_caixa`, tabelas `cen_lanc_ano`, `cen_indicadores` e `cenN_adiados`; textos `texto_cen_*`;
  - a escolha dos cenários fica no rascunho do período (`__cen_slots`).
- **Fora, por decisão do Marcelo** (podem voltar depois): Cenário 2 (datas da diretoria), lucro líquido, VPL, juros e captação com juros. Captação = máxima **sem juros**.
- **Modelo marcado**: `ERP ML\Claude outputs\Modelo Cenários de lançamento.pptx` (não vai para o repositório). Gerado da v2 do gerente; o card e a série do Cenário 2 saem, e as linhas de lucro/VPL viram caixa em dez/2035 e captação sem juros. **Falta o Marcelo subir pela tela (tipo "Cenários de lançamento") e um administrador aprovar.**
- Correção no gerador: tirava todos os objetos embutidos e corrompia modelos com think-cell; agora tira só as planilhas dos gráficos.
- Números no Integra hoje (versão 0+12 – 07/12/2026), menor caixa até dez/2035:
  - Atual −36,4 mi (jan/31);
  - Cenário 1 −29,6 mi (dez/30);
  - Cenário 3 −6,4 mi (ago/28).

  A v2 do gerente dá −60,8, −53,0 e −1,0. A diferença vem da correção da carteira dos centros de custo de parceiros e do Cenário 3 do Integra ter outras datas.
- Os commits b68f209b/265e05d1 ficaram com as mensagens trocadas: parte do Book entrou no commit da Modelagem. O conteúdo final está correto.

## Balanço Patrimonial gerencial (09/12/2026)

O painel do Power BI da Controladoria ("BALANÇO PATRIMONIAL.pbix") passou para **Órion › Balanço Patrimonial** (permissão `sub_orion_geral_balanco_patrimonial_acessar`). Arquivos: `js/orcamento/orion-bp.js` (abas), `orion-bp-carga.js` (carga do histórico), `orion-bp-calc.js` (cálculo e fechamento do mês).

- **Histórico jan/2017–nov/2026**: carga única dos números do Power BI (jan–mai/2017 são zero no próprio Power BI). Decisão do Marcelo: nada fica ligado ao SharePoint.
  - Arquivo gerado fora do repositório: `ERP ML\Claude outputs\BP histórico.xlsx`. Script no rascunho da sessão (`ferr/gerar_bp_historico.py` + `ferr/dax.ps1`, lendo o modelo aberto no Power BI Desktop por DAX).
  - Carga pela aba "Fechamentos e carga" (só administrador). Cada carga vira versão nova (`orion_config/bp_cargas` + `bp_cargas_dados/<id>_<parte>`); dá para voltar a uma versão anterior. O Marcelo pediu para poder recarregar porque o Power BI ainda vai ser ajustado.
  - Conferido: totais de todos os meses, valorização anual 2018–2025 e lotes por empreendimento iguais ao Power BI. Duas linhas não se dividem sem sobra no próprio Power BI (obras por obra em 39 meses, áreas do passivo em 7): a tela mostra "Ajuste do Power BI".
- **De dez/2026 em diante: fechamento linha por linha** (pedido do Marcelo: cada linha fica pronta num dia diferente). A aba "Fechamentos e carga" tem um quadro com 10 linhas: Disponibilidade, Carteira a performar, Atrasados a receber, Estoque, Áreas para lotear, Participações, Benfeitorias, Obras a realizar, Contas a pagar e Distribuições. Cada uma tem Calcular, Fechar e Reabrir, só para administrador.
  - Gravação: `bp_meses_linhas/<mês>_<linha>_<hora>` e o índice `orion_config/bp_meses` (`{meses: {mês: {linhas: {linha: {id, em, por}}, historico, completo}}}`). Reabrir guarda a foto anterior no histórico; nada é apagado.
  - O mês **só aparece nas abas com as 10 linhas fechadas** (`completo`), montado por `OrionBPCalc.montarMes`. Reabrir uma linha de mês completo tira esse mês e os seguintes das abas.
  - Áreas, participações, benfeitorias e obras sem RAO vêm com o mês anterior e são **editáveis na prévia**, antes de fechar. Contas a pagar só fecha com a Disponibilidade fechada (usa o caixa das SPEs). Obras: calcular depois da Disponibilidade.
  - Teste de nov/26 só em prévia (sem gravar): a soma das 10 linhas deu o mesmo total do cálculo anterior; editar uma linha muda só ela.
  - Regras conferidas contra nov/26: caixa = todas as contas do Sienge no fim do mês menos a "1-1" (bateu); carteira = saldo devedor do Sienge (`customer-debt-balance`, valor presente), dividida entre os centros do empreendimento pela proporção do mês anterior (bateu, ~1% de diferença por ser a posição do dia); estoque = lotes não vendidos × área × média do R$/m² vendido nos últimos 3 meses com venda (bateu); obras a realizar = RAO da Engenharia (decisão do Marcelo, **trocada em 11/12/2026**: ver "Obra a pagar sem o RAO" abaixo; a troca no Balanço é a etapa 3, da sessão do Balanço); contas a pagar = títulos em aberto de distratos, obras e aquisição de áreas; SPEs com sócios: caixa como distribuição a pagar.
  - Vêm do mês anterior: obras sem RAO (16600, 17700) e lotes de empreendimento fora do estoque comercial (14899).
  - A carteira e o estoque saem na posição do dia do cálculo: fechar o mês logo no início do mês seguinte.
- Decisão do Marcelo (09/12/2026, **substituída em 11/12/2026**: os nossos materiais não leem mais o RAO): nas obras quase prontas (13900, 14000, 14800, 16100), ficava o RAO da Engenharia, mesmo com diferença para o relatório 642.
- Pendências: obra a realizar do Balanço pela `OrionObrasApp.obraARealizar()` no lugar do RAO (etapa 3); RAO para 16600 e 17700 (deixa de ser preciso com a etapa 3); cadastro de notas explicativas novas pela tela; Distribuições do mês seguem os sócios do histórico (conferir no primeiro fechamento).

## Fase das obras no Acompanhamento de empreendimentos (09/12/2026)

- Decisão do Marcelo: a fase (Em Andamento / Encerrado) das obras em Órion › Acompanhamento de empreendimentos vem da Engenharia, não é mais escolhida à mão (`OrionObrasApp.faseDaObra` em `js/orcamento/orion-obras.js`).
  - Obra no Acompanhamento de obra sem o botão **TVO ENTREGUE** (Custo da obra, `js/engenharia/tvo-entregue.js`) = Em Andamento; TVO entregue até hoje ou obra fora do Acompanhamento de obra = Encerrado. Vale para todos os centros da obra (inclusive os de parceria).
  - O campo `fase` gravado em `acompanhamento_obras` ficou no banco e só é usado se a leitura da Engenharia falhar.

## Obra a pagar sem o RAO (11/12/2026)

- Decisão do Marcelo: o RAO da Engenharia pode deixar de existir, então **os nossos materiais não leem o RAO** (tabela `engenharia_rao`). A tela de RAO da Engenharia continua igual. Só o Balanço (`orion-bp-calc.js`, até a etapa 3) e o mapa de obras do app do cliente (`api/_lib/cliente.js`, código do Israel) ainda leem.
- Acompanhamento e DFC de empreendimentos: obra a pagar = títulos de obra em aberto no Sienge + saldo do orçamento da obra no Sienge ainda não pago nem comprometido (`cronogramaLinhas`/`saldoCronograma` em `js/orcamento/orion-obras.js`).
  - O saldo é separado por natureza (`alocarCronogramaPorNatureza`, `NATUREZA_CRON` em `orion-acompanhamento-calc.js`): obra (04.03 e 05.11) com obra, projetos com projetos etc.; cada um nos meses do próprio cronograma, do mês que vem em diante; natureza sem mês futuro: tudo no mês que vem. Obra com gasto maior que o orçamento fica sem saldo.
  - Leitura incompleta do orçamento no Sienge (uma consulta que falha) não é guardada: fica a última leitura completa e a tela avisa.
- **Para o Balanço e outras telas**: `OrionObrasApp.obraARealizar()` devolve, por obra, `{ obra, total, meses: { "AAAA-MM": R$ }, aviso, ... }`, só o saldo de obra não comprometido (sem os títulos em aberto, que já são contas a pagar).
- Conferência de 11/12/2026 (5 obras com RAO de nov/26), obra a pagar Sienge × RAO: 13900 0,93 × 0,35 mi; 14000 2,28 × 1,95; 14800 1,77 × 1,74; 15300 56,23 × 57,88; 16100 1,84 × 1,78. A diferença no 13900 e no 14000 é a economia que o RAO prevê e o orçamento do Sienge não mostra: só uma versão nova do orçamento no Sienge resolve.
- No cartão do Acompanhamento, os títulos em aberto que vencem no ano corrente aparecem em "Obra paga" (o fluxo por ano trata o ano corrente como realizado); a soma dos dois cartões continua certa.


## Dashboard Comercial numa tela, com janela de detalhe (09/12/2026)

Pedido do Marcelo: abas menos carregadas, que respondam sem rolar a tela, com filtros alinhados, detalhe em níveis até o cliente e prontas para o celular.
- **Barra de filtros única** (`index.html` › `.com-barra`, `js/comercial/comercial.js`): Ano, Período (botão com atalhos e meses), Cidade, Empresa e Origem (`MlSelectUnico`), Atualizar e uma engrenagem com os cadastros (Lotes de venda externa, Contratos MEGA). Filtros ativos aparecem em etiquetas com × e "Limpar filtros".
- **Formato das abas**: faixa de cartões clicáveis + 3 colunas (gráfico · ranking curto · composição com seletor). As listas longas foram para a janela de detalhe: VGV líquido por mês, contratos distratados, cancelamentos potenciais, as 18 colunas do estoque, o analítico de reservas e Perfil × distrato.
- **Janela de detalhe** (`js/nucleo/ml-detalhe.js`, `MlDetalhe`): painel lateral com trilha de níveis, Voltar e Excel; pode ser usada por outras telas. Os níveis do Comercial ficam em `js/comercial/comercial-detalhe.js`.
  - O último nível é a lista de contratos, com contrato, título e cliente. O nome do cliente só aparece na tela e não é gravado. Pedido do Marcelo (09/12/2026): clicar abre o **título**, não a Ficha do cliente. Venda = título a receber (parcelas do extrato do cliente no Sienge, a mesma fonte da Ficha: valor, recebido, saldo e situação de cada parcela); distrato = título a pagar da devolução (`cancellationPayableBillId`, `/bills/{id}` e parcelas, como Contas a Pagar › Consultar título, com botão para abrir lá para quem tem a permissão). Atualizado no mesmo dia: a venda abre uma tela própria com o cadastro do título a receber como no Sienge (empresa, cliente, documento, emissão, observação, valor total, parcelas, aviso de distratado) e a apropriação de receitas por centro de custo, que o Sienge não envia pela API e por isso vem do cadastro de centros de custo do Integra (`perc_ml` do centro; o resto no centro seguinte, da parceria). O distrato sempre abre: título a receber do contrato + título RD (cadastro, credor só com o nome, apropriação de despesas por `/bills/{id}/budget-categories` e parcelas); sem RD, mostra a restituição zero (todos os 344 distratos sem RD têm restituição zero). O dashboard ocupa a largura toda da tela (sem o limite de 1480px).
  - Título e cliente dos distratos vêm do Sienge (`/sales-contracts/{id}`), até 250 contratos por lista.
- **Celular** (menos de 768px): filtros no botão "Filtros", cartões 2 por linha, visuais 1 por linha.
- Conferido na Vercel: os números de cada nível batem com os cartões (vendas, distratos, estoque, reservas, perfil). Cabe sem rolar em 1920×1080. Em 1366×768, Vendas e Estoque cabem; Resumo, Distratos e Perfil passam um pouco da dobra.
- **Velocidade**: o seletor de empreendimento fica na barra única, no lugar do período e dos filtros (que não se aplicam: a aba usa toda a história do empreendimento). O Atualizar relê o empreendimento no Sienge. Clicar no ano abre os meses e, no mês, os contratos, que abrem o título.
- **Visão geral × Análise** (09/12/2026): Vendas, Distratos e Estoque e VSO abrem numa Visão geral (3 cartões com o número do período e, embaixo, o acumulado e a variação; 1 gráfico do ano contra o ano anterior; Top 5). O botão na linha das abas ("Planos e preço", "Motivos e restituição", "Lotes e divergências") mostra a tela completa. Na Vendas completa, os planos ficam em 3 grupos (até 12x, 13 a 60x, acima de 60x).
- **Botão "mês | Acumulado"** (09/12/2026, pedido do Marcelo: cartões mais limpos): um só para o dashboard (`state.acum`, `acumSeg`/`setAcum` em `comercial.js`). Os cartões de duas colunas mostram só a escolhida (CSS `.com-dash.is-acum`); a tabela Por produto do Resumo, a de Distratos, a de Reservas e a do VSO seguem o botão. Os botões da aba ficam na linha das abas (`#com-aba-botoes`, `moverBotoes`) e descem de linha quando não cabem.
- **Estoque e VSO viraram duas abas** (`htmlAbaEstoque`, `htmlAbaVso`, mesmas contas de `htmlEstoque`/`this._est`). A tela "Lotes e divergências" saiu; as 18 colunas continuam em "Tabela completa".
- Distratos (Motivos e restituição) e Reservas: gráfico só dos 12 meses do ano com o total em cima (`graficoBarras` com `totalTopo`), até 6 barras/linhas, "Distratos por" em lista; o cadastro de motivos foi para a engrenagem. Na Visão geral, as barras do ano anterior mostram o número em cinza.
- Resumo: ao passar o mouse no gráfico aparece só uma linha (mês, vendas, distratos e saldo); o clique abre o mês.
- Velocidade: 3 cartões (total, vendidos, estoque); adimplentes, quitados e inadimplentes numa linha em Vendas por ano. Vendas por ano, Quantas vezes o lote foi vendido e Planos contratados ficam como estavam, na mesma linha (pedido do Marcelo).
- O texto "Título … | unidade" ao lado do nome do dashboard era a barra da Ficha do cliente; o dashboard agora a esconde.
- Em 1366×768, sem a faixa do ambiente de teste, a Visão geral fica entre 785 e 815 px de altura: passa um pouco da dobra (a Velocidade, cerca de 795 px).
- Falta: o download do Excel do detalhe não foi testado na tela.

## Departamento no orçado e no forecast de 2026 (10/12/2026)

- O orçado 2026 e os forecasts de 2026 estão num documento só, no departamento **Corporativo (residual)**, como no Órion (Carga inicial e Carga SharePoint). No Órion, um departamento sozinho (ex.: Controladoria) também dava zero em 2026.
- Decisão do Marcelo: em Orçamento › Acompanhamento por área, com departamento ou diretoria escolhidos e ano 2026, cada linha do Corporativo vai para um departamento só (`REGRA_2026` e `regra2026()` em `js/orcamento/orion-analise.js`):
  1. exceções por conta: Contratos PJ → Pessoas; Conselho → Conselho; softwares, consultorias, viagens, refeição, veículos, combustíveis, cobrança e afins (contas comuns) → **rateadas pelo realizado**: cada departamento fica com a parte do que pagou da conta no Sienge de jan até o corte (`pesos` em `calcular`); conta sem realizado → Controladoria;
  2. grupo da Visão DFC: 04.01 Repasses, 04.05 Aquisição de novas áreas, 05.06 Não operacionais, 11.01 Dividendos e 11.03 Aportes → Tesouraria; 01.04 Cancelamentos de vendas → Gestão de Contratos; 05.11 Manutenção → Engenharia Obras; 04.03 Obras → Engenharia Obras; 04.02 Projetos → Projetos planejamento; 05.01 Comerciais → Vendas; 05.02 Marketing → Marketing; 05.03 Administrativas → Serviços; 05.04 Pessoal → Pessoas;
  3. conta liberada na matriz de Departamentos para um departamento só (Controladoria, Financeiro e Tesouraria não contam: têm quase todas as contas);
  4. o resto → Controladoria.
- Documento que já é de um departamento fica inteiro nele. A soma dos departamentos = Todos. O orçado 2027 segue como antes (próxima etapa).
- **Realizado por departamento** (decisão do Marcelo, 10/12/2026): com departamento ou diretoria escolhidos, o realizado é só o dos títulos daquele departamento no Sienge. O movimento bancário já traz `departamentCosts`; vale o de maior rateio (`OrionRealizado.departamentoSienge`), convertido pelo de-para do cadastro de Departamentos (`deptDoRealizado` em `orion-analise.js`). Sem departamento → Controladoria. Com departamento, usa o resumo gravado com o departamento do Sienge de cada título (`OrionRealizado.buscarRapidoDept`, 10/12/2026, pedido do Marcelo: mesmo padrão do `buscarRapido`). Os meses fechados ficam em `orion_realizado_resumo/e<empresa>_<ano>_dep`, e o último mês do ano atual em `_dep_vivo`, por até 3 horas. Grava o id e o nome do departamento do Sienge, sem título nem cliente; o de-para do cadastro vale na hora. Só a 1ª leitura de cada ano vai ao Sienge inteira (de 1,5 a 3 min). O realizado sem orçado aparece (`realSemRef` em `analiseOrcamentoAnual`). Na tela por área entram os grupos 04, 05 e 01.04 Distratos (11.01 Dividendos e 11.03 Aportes saíram da tela, pedido do Marcelo em 10/12/2026); sem orçado, o realizado só entra em conta de despesa (código começa com 2). "Todos" lê as mesmas empresas (as do orçado e as dos centros de todos os departamentos) e também mostra o realizado sem orçado: Todos = soma dos departamentos no orçado, no forecast e no realizado (conferido em 10/12/2026, jan–jul/26). Não aparecem a frase de explicação do topo nem os avisos da regra e de "não há orçamento" (pedido do Marcelo). Conferido em 10/12/2026: a soma dos departamentos = Todos.
- **Acesso por departamento** (decisão do Marcelo, 10/12/2026): na tela por área, cada pessoa vê só os departamentos em que o e-mail dela está na lista `usuarios` do cadastro de Departamentos (`deptsPermitidos`); quem está em todos os departamentos de uma diretoria vê a diretoria (`diretoriasPermitidas`); administrador (`ehAdmin`) vê todos. Com um departamento só, o campo "Ver" fica travado; com vários, aparece "Todos os meus". Sem departamento: aviso e nenhum número. `deptsFiltro` corta tudo pelo acesso (orçado, forecast, realizado, referência e detalhe dos títulos). A trava é na tela, não no servidor. Conferência de 10/12/2026 (antes da trava): soma dos 17 departamentos = Todos no realizado, forecast 2026 e orçado 2027; orçado 2027 × compilação V1: diferenças vêm da V2 (valores) e das regras (Tesouraria recebe repasses e aquisição de áreas; Conselho sem honorários na V2).

## Filtros da tela por área (10/12/2026)

Pedido do Marcelo: a tela vai ser usada no dia a dia por assistentes, analistas e gerentes das áreas, e precisa ser simples. A barra (`htmlFiltrosArea` em `js/orcamento/orion-analise.js`; só na tela por área, o Acompanhamento geral não mudou) é uma frase:
"Ver [departamento] em [anos] meses [meses] em [planos] · [o que ver] · Visão [Individual/Consolidada]", mais o botão Atualizar.
- **Ano com caixas de marcar, sem "comparado com"** (pedido do Marcelo, 10/12/2026; `anos`, `resolverAnos`): o ano visto é o marcado mais perto do ano atual (ano do último mês fechado); o outro ano marcado é a referência: mais novo = orçado dele (2026 e 2027 → REAL 2026 × ORÇ 2027), mais velho = realizado dele (2025 e 2026 → REAL 2026 × REAL 2025). Um ano só = orçado do mesmo ano (com "Orçado" em O que ver, o realizado do ano anterior). Mais de dois: usa o visto e o seguinte (ou o anterior) e avisa "usando A × B". A lista traz os anos com orçado/forecast e o anterior ao mais antigo.
- **Ano e Meses** (pedido do Marcelo, 10/12/2026, no lugar do campo único "jan a mês/ano"): Ano (hoje com caixas de marcar, acima); Meses com várias (`meses`, Marcar todos e Desmarcar todos). Só os meses marcados entram nos totais (`o.meses` em `analiseOrcamentoAnual`; sem a opção, as outras telas seguem com os 12 meses). O corte é sempre o último mês fechado: YTD = marcados até o corte, YTG = marcados depois, "Período" = todos os marcados (com o ano inteiro, continua "FY"). Marcar meses não relê nada.
- **Sem botão Calcular**: qualquer escolha recalcula sozinha (vale o último pedido, `_req`). A tela abre na última escolha (`localStorage` "oan-area-prefs"); se não houver, no departamento do usuário (e-mail na lista `usuarios` do cadastro de Departamentos); senão, em Todos.
- **O que ver** (`ver`): "Realizado + forecast X" (padrão, o cálculo de sempre), "Forecast X" (a versão inteira, como foi gravada) ou "Orçado [ano]". Em forecast e orçado, o realizado não é lido; os meses até o corte vêm da própria linha, e o YTD/YTG continua pelo período.
- **Comparado com** (`base`): Orçado do ano (padrão), **Realizado do ano anterior** (`realizado_ant`), Orçado e Forecast do ano seguinte.
  - O realizado do ano anterior segue a mesma regra do realizado da tela: Sienge, Visão DFC, contas que começam com 2. Com departamento, vale o departamento do título (`buscarRapidoDept`, gravado).
- **Plano financeiro** na frase (`planos`, vários, com busca, Marcar todos e Limpar): filtra na tela, sem recalcular.
- **Mais filtros** numa sanfona: Diretoria (várias, `diretorias`), Empresa, Grupo e Empreendimento, todos no mesmo padrão. Filtros ativos aparecem em etiquetas com × e "Limpar filtros".
- **Visão** (`visao`, no fim da frase, pedido do Marcelo em 10/12/2026): Individual = cheio (100% da empresa); Consolidada = MLDU (% de consolidação do cadastro de Empresas). Muda a tabela e os cartões, sem recalcular. Os botões "SÉRIES" saíram da tela por área (continuam no Acompanhamento geral).
- Campos de 40px alinhados; nomes e rótulos sem cortar.
- **Visual dos cartões e tabelas** (pedido do Marcelo, 10/12/2026; só na tela por área, `cfg.grupoPermitido`): cartões com selo em palavras (regra do `semaforo`), número em R$ mi, referência com "% do orçado" e variação com seta e cor (sem barra, o Marcelo não gostou); uma barra só (Mês a mês | YTD·YTG·FY, chaves "Esconder linhas zeradas" — ligada de início — e "Valores em R$ mil", guardadas nas preferências; legenda das cores e um "i" com referência, forecast e movimentos). Tabelas (`secao` em `htmlTabela`): zero = "–", VAR sem bolinha (número colorido com ▲▼), meses alternados, título que recolhe a tabela, busca por produto/centro/plano (só redesenha), Expandir/Recolher, cabeçalho e coluna do nome presos com fundo sólido e TOTAL preso embaixo. Os números não mudam.
- **Títulos do plano** (pedido do Marcelo, 10/12/2026): com "Realizado + forecast", clicar num plano (Por produto / Por centro de custo) abre `abrirPlano` numa janela no centro (`MlDetalhe.abrir(nivel, { centro: true })`): meses com realizado (mês, títulos, valor; só se houver mais de um) → títulos do mês (pagamento, credor, documento, título/parcela, departamento, valor) → título (`MlTituloPagar.nivel`, `js/nucleo/ml-titulo-pagar.js`: cadastro, apropriação, parcelas e anexos com "Abrir"). Os títulos vêm de `OrionRealizado.buscar` só das empresas daquele centro, na hora (`titulosDoPlano`), com os filtros da célula (meses até o corte e marcados, departamento do título). Quem acessa a tela vê títulos e anexos (decisão do Marcelo); o botão "Ver título completo (Consultar título)" só aparece com a permissão e abre o Consultar título como mais um nível da mesma janela (`MlTituloPagar.consultar`, com `ConsultarTituloApp.buscar`/`corpoHtml`), sem sair da tela.

## Aba Resumo no Acompanhamento por área (11/12/2026)

Pedido do Marcelo: a tela abre num painel executivo que responde sem rolar e sem precisar navegar. O desenho foi aprovado por ele em imagem (tabelas, não cartões com barras).
- **Abas `Resumo | Detalhamento`** (`htmlAbasArea`, `setAba`, estado `aba`): o Detalhamento é a tela de antes. A última aba fica em `oan-area-prefs`. À direita das abas aparecem "Realizado até mês/aa" e a hora do último cálculo (`calcEm`).
- Os filtros e os cartões YTD/YTG/FY são os mesmos nas duas abas, sem calcular de novo. No Resumo os cartões ficam mais baixos (classe `oan-res-on` na raiz).
- **Maiores desvios** (`htmlResumo`): seletor YTD/YTG/FY (`resPer`) e 4 tabelas: Empresas, Produtos, Centros de custo e Plano financeiro. O plano é a soma das folhas `plano` de Por produto + Por centro, pelo código.
  - Quantos itens acima e abaixo da referência (`RES_QTD`, 11/12/2026): Empresas 3, Produtos 7, Centros 7, Plano 10. O bloco "Maiores desvios" não precisa caber junto com os filtros: ele cabe inteiro em 768 px de altura (notebook) quando o usuário rola até ele (~650 px com o plano 10 + 10). Só entram diferenças a partir de R$ 5 mil (`SEMAFORO_IMATERIAL`); a cor vem do `semaforo`, o título da tabela traz a etiqueta "Top N" e cada faixa Acima/Abaixo traz a soma dos seus itens à direita (no lugar do antigo rodapé "Os 3 de cima somam…").
  - Etiqueta **3m** = acima da referência nos 3 últimos meses fechados (só com "Realizado + forecast").
  - Valores em R$ mil, na Visão escolhida (Individual ou MLDU).
- **Janela de análise rápida** (11/12/2026, pedido do Marcelo): clicar na faixa "▲ Acima / ▼ Abaixo do orçado" ou numa linha **não sai do Resumo**. Abre a janela de níveis `MlDetalhe` no centro (`abrirRapida`):
  - 1º nível (`nivelRapido`): **só os itens que aparecem no Resumo naquela faixa** (decisão do Marcelo), com nome completo e "Do desvio". A troca Acima/Abaixo fica na própria janela e há um link "Ver no Detalhamento ›".
  - Níveis seguintes (`nivelItemRapido`), só os filhos com valor em Real+FC (os só com orçado ficam de fora e são contados no aviso), ordenados pela diferença: empresa → centros da própria empresa → planos; produto/centro → planos; plano → centros. O plano × centro abre `nivelPlano` (meses → títulos → título), o mesmo da janela do plano (`abrirPlano`), só com "Realizado + forecast".
  - A conta dos itens é uma só (`desviosResumo`), para a tabela do Resumo e a janela sempre baterem.
- "ver todas ›" abre o Detalhamento na tabela certa (`irDetalhe`; o plano busca em Por produto e Por centro).
- Em telas a partir de 1800 px de largura, o nome no Resumo quebra em até 2 linhas em vez de cortar.
- **Distribuição (11/12/2026, mockup aprovado pelo Marcelo):** faixa de cima com os cartões YTD/YTG/FY empilhados à esquerda (`topoResumo`; valor e variação na mesma linha) e o **gráfico de evolução mensal** à direita; embaixo, "Maiores desvios" em 3 colunas: Empresas com Centros de custo embaixo (`oan-res-col`), Produtos e Plano. Abaixo de 1200 px tudo empilha.
  - Gráfico (`seriesMensal`, `desenharGraficoMensal`, Chart.js): colunas por mês, jan a dez **sempre** (o filtro "meses" só clareia os meses fora da seleção). Série = `total[n]` (Realizado até o corte, verde cheio; Forecast depois, verde claro tracejado; ou só Forecast / só Orçado conforme a seleção) × referência `total[ref]` (cinza, "comparar com"), na Visão escolhida, em R$ mil. Colunas largas e encostadas por mês (opção A aprovada pelo Marcelo; sem eixo Y), cada uma com o valor em R$ mil em cima (plugin `oanRotulos`, desenhado no canvas); a dica mostra a diferença do mês. Sem cálculo novo: é a mesma árvore do `montar()`.
  - Abaixo de 1600 px de largura (notebook) as colunas Real+FC e Orç saem das tabelas, para o nome não cortar (ficam na dica da linha). Plano sem nome na folha: o nome vem de `planosDaTela`.
- Ao lado dos botões YTD/YTG/FY de "Maiores desvios" há uma pílula com os meses do período e a nota "ⓘ YTD até o último mês fechado" (o corte vem de Configurações gerais › Fechamento de meses, `corteAtual()`; ninguém escolhe na tela; a dica explica) (`mesesPeriodo(D)`, mesma regra dos cartões e do cabeçalho da janela de análise rápida), com "· realizado", "· forecast" ou "· realizado + forecast" no modo Realizado + forecast.
- Fora do "Realizado + forecast" (Forecast ou Orçado) não há títulos: a janela rápida do Resumo e o clique no plano do Detalhamento descem para os meses do período com os valores da tela (`nivelMesesRapido`); com "Realizado + forecast" seguem para os títulos pagos. Comparando com o ano anterior (Real aa), cada mês abre os títulos pagos daquele mês do ano de referência (`titulosDoPlano(cc, plano, true)`, `nivelPlano(id, nome, { ref, mes })`).
- Outros ajustes só no Resumo:
  - "Mais filtros" fechado vira um botão ao lado de Atualizar (`maisCompacto` em `htmlFiltrosArea`);
  - empresas com nome curto (`curtoEmpresa`, sem SPE/LTDA/"Empreendimentos Imobiliários"…; o nome completo fica na dica da linha).

  Ideias da pesquisa que ficaram de fora: o gráfico ponte orçado → realizado (ocupa espaço).

## Departamento no orçado 2027 (10/12/2026)

- O orçamento 2027 do Integra (V2, Aprovado, 03/12/2026) é a aba "Importação" de "Base para importação - 2027.xlsm" (bate ao centavo), mas foi gravado sem departamento, no "Orçamento do Integra" (fora do cadastro).
- Decisão do Marcelo: **os valores ficam exatamente os da V2**; só entra o departamento de cada linha. O departamento vem da aba oculta "Importação" de "Compilação de orçamentos com Deptos - 2027 - V1.xlsm" (coluna Departamento), por centro de custo × conta. Par com mais de um departamento: divide na proporção da compilação.
  - De-para: Engenharia → Engenharia Obras; Pagadoria → Tesouraria; Relacionamento → Atendimento ao Cliente; Projetos → Projetos planejamento; os outros pelo nome.
  - Ordem (decisões do Marcelo, 10/12/2026): 1) par da compilação com um departamento; 2) centro "TIME | X" → X (`TIMES_2027`: na V2 cada departamento ganhou o seu centro TIME com o que orçou na compilação, onde tudo estava no 70116); 3) par com vários departamentos → proporção da compilação; 4) centro com um só departamento na compilação → ele (conta que mudou); 5) diretores 70104 a 70107 → Controladoria; 6) regra de 2026, sem o rateio pelo realizado (distribuição de lucro, repasses e aportes → Tesouraria; contas comuns → Controladoria).
- Gravado em `orion_config/departamento_orcamento_2027` (`itens: {origem, pares: [{cc, conta, deptos: {id: fração}}]}`, sem valores). Carregado uma vez pela compilação V1. O botão "Departamentos do orçado 2027" saiu da tela (pedido do Marcelo, 10/12/2026); se a compilação mudar, recolocar o botão, que chama `carregarDep2027`/`montarDep2027` em `orion-analise.js`.

## Remodelagem do Acompanhamento por área (12/12/2026, Fase 2)

Imagens aprovadas pelo Marcelo em 12/12/2026; esta seção vale no lugar do que "Filtros da tela por área" e "Aba Resumo" dizem sobre anos, "O que ver", "comparado com", YTD/YTG/FY próprio dos Maiores desvios e "Valores em R$ mil" (tudo isso saiu).
- **Filtros** (`htmlFiltrosArea`), em 2 linhas: "Ver [dep] em [ano único] em [planos] · [Orçado | Forecast N+M]" e "Período [YTD|YTG|FY] [Mês ▾] · Visão · [Mil|Milhões] · [Comparar com ano−1]". Estado: `modoA`, `per`, `meses`, `unid`, `comAnt`. A tela sempre abre no ano atual, Orçado, FY, Mil, sem o ano anterior (só departamento, aba, Visão e "Esconder zeradas" voltam das preferências).
- **Um cálculo só**: `calcular` lê sempre realizado + forecast (versão mais recente, Aprovado ou Importado Sienge) × orçado do ano. Orçado/Forecast é só a forma de mostrar (`modoOrc`, `valPer`, `valMes`):
  - Orçado: realizado e variação só nos meses fechados; mês aberto e YTG = "–"; FY (ou meses) = orçado do período inteiro com a variação dos meses fechados (decisão P2).
  - Forecast: realizado até o corte + forecast depois × orçado. Sem forecast no ano, o botão fica desligado.
  - "novo" quando o orçado é zero e há realizado (regra de antes, P1).
  - **Versão do forecast** (pedido do Marcelo, 14/12/2026, para ver os cenários do ano): no modo Forecast, uma lista ao lado do botão escolhe a versão (`versaoA`, `setVersaoA`; abre sempre na mais recente, "(atual)"). Numa versão anterior (ex.: 3+9), a versão é lida à parte (`dados.fcV`): realizado até o corte dela e, dali em diante, o forecast dela (`montar`, `fcVelha`, `corteFc`); gráfico cheio só até o corte dela e títulos na janela só até lá. O Orçado não muda.
- **Corte da tela pelo calendário** (decisão do Marcelo, 14/12/2026, depois da análise do assistente; vale no lugar da "decisão P2" e do item abaixo): no modo Orçado, `corteTela()` = último mês completo do calendário (ano atual: mês anterior ao de hoje; ano passado: 12; futuro: 0), nunca antes do último mês fechado. `aplicarCorteTela` (fim do `montar`) põe o pago (`pago`, de `lerRealizadoAno`, departamento do título, como o realizado) nos meses entre o fechamento e o corte da tela e soma de novo YTD/YTG/FY. YTD = jan até o corte da tela; YTG = o que falta (só orçado); FY = orçado do ano com a variação até o corte da tela e "Fechamento estimado" (realizado + orçado do que falta) no cartão Realizado e na leitura. Meses pagos e não fechados: amarelo-claro "não fechado" (`oan-nf`, `mesesNaoFechados`); mês atual "em andamento" (`mesAndamento`). Usado em `valPer`, `valMes`, cartões, cabeçalho das abas, pílula, gráfico, 3m, Detalhamento, Resumo, títulos e no contexto do assistente. O modo Forecast continua pelo `dados.corte`/`corteFc`. O rateio das contas comuns não mudou: ele só divide o orçado/forecast dessas contas (pesos do realizado até o fechamento); estender os pesos mudaria o orçado de cada departamento. `fyPago()` devolve sempre false (o código antigo ficou em `fyPagoAntigo`).
- (Substituído pelo item acima) **FY do Orçado = tudo o que já foi pago** (decisão do Marcelo, 14/12/2026; `fyPago`, `dados.pagoL`): no modo Orçado, com FY (ou meses escolhidos com meses fechados e abertos), o realizado é tudo o que já foi pago no período, inclusive meses ainda não fechados (`lerRealizadoAno` do próprio ano, a mesma leitura do Real aa), e a variação é sobre o orçado do período inteiro. YTD, YTG, os meses e o modo Forecast não mudam (continuam só com meses fechados). `montar` liga esse realizado como `pago` em cada nó, junto com o `ant`.
- **Orçado × Real aa sem mês fechado** (pedido do Marcelo, 14/12/2026; `orcXant`): no modo Orçado, com "Comparar com ano−1" ligado e nenhum mês fechado no período (ano futuro ou YTG), Var = Orçado − Real aa, % sobre o Real aa, mesmo semáforo (o orçado no lugar do realizado, campo `c` de `valPer`/`valMes`); cartão, Detalhamento, Maiores desvios ("acima/abaixo do realizado aaaa") e janela. Fora disso nada muda.
- **Ano anterior** (`comAnt`): só valor, sem variação. `lerRealizadoAno` (mesma regra do realizado; com departamento, pelo departamento do título); `montar` roda `analiseOrcamentoAnual` de novo com o realizado do ano anterior no lugar do orçado e põe `ant`/`ant_mldu` em cada nó. Aparece nos cartões, no gráfico (cinza), nas tabelas do Resumo (a coluna sai abaixo de 1600 px), no Detalhamento ("Real aa" depois da Var) e na janela.
- **Unidade** (`fmU`, `uTxt`): Mil = 0 casas; Milhões = 3 casas (gráfico, 2). Abaixo de R$ 500 = "–".
- **Gráfico** (`seriesMensal`, `criarGrafico`): sempre jan a dez; meses fora do período ficam claros; rótulo em pé quando não cabe; no Forecast, linha no corte. Botão ⤢ abre o gráfico ampliado (`ampliarGrafico`; fecha no X, Esc ou clique fora).
- **Maiores desvios**: período da tela (`perK`); no Orçado sem mês fechado (YTG, ano futuro), caixa explicando e sugerindo o Forecast.
- Conferido na Vercel em 12/12/2026: cartões, Detalhamento e gráfico batem com os valores de antes da mudança; cabe em 1366×768 sem aumentar o topo.
- **Janelas (Fase 4, imagens aprovadas em 14/12/2026)**: com o ano anterior ligado, coluna "Real aa" em todos os níveis (`celsRapida`/`colunasRapida` com `D.comA`); itens só com orçado no fim, em cinza, numa faixa própria (`nivelItemRapido`, antes só contados no texto); meses do plano × centro no formato dos outros níveis (`mesesPlanoArea`: Real · Orç · Real aa · Var · % · Títulos, período da tela; clicar no Real aa abre os títulos pagos daquele mês do ano anterior, `titulosDoPlano(cc, plano, true)` = ano − 1 na tela por área); cabeçalho em duas linhas (`avisoJanela`); "0%" no lugar de "−0%"; Var da linha Total em branco. Os títulos e o título não mudaram.
- Fase 5 (14/12/2026): testes nas duas abas, departamentos, anos futuro e passado e janelas; valores de antes × depois iguais (Todos, Engenharia Obras, Marketing); Análise de orçamento (tela geral) sem mudança. Decisão do Marcelo (14/12/2026): ao comparar com o ano corrente (ex.: 2027 × 2026), o realizado do ano anterior entra com tudo o que já foi pago, inclusive meses ainda não fechados; fica assim.

## Assistente no Acompanhamento por área (14/12/2026)

Pedido do Marcelo: o assistente interno (nome em Configurações gerais do app › Assistente interno) dentro da tela, analisando orçado × realizado do que está na tela e gerando PDF. Fase de teste: ver se a análise faz sentido.
- **Botão** "✦ <nome do assistente>" ao lado de Atualizar (`htmlFiltrosArea` chama `OrionAnaliseIA.botao()`); painel lateral com sugestões, conversa e "Baixar PDF" (`js/orcamento/orion-analise-ia.js`).
- **Contexto** (`OrionAnaliseIA.contexto()`): só o que a pessoa vê, em R$ mil, com filtros, modo, período, Visão e acesso por departamento já aplicados (sai do mesmo `montar()`/`desviosResumo`, com mais itens: empresas 10, produtos 20, centros 20, planos 25 de cada lado); cartões; evolução mensal; centro × plano dos 10 centros de maior desvio; 15 maiores orçados por plano. Sem títulos, credores ou pessoas. Nada é lido de novo.
- **Servidor**: `/api/pergunte` com `acao: "analise-orcamento"` → `api/_lib/pergunte-orcamento.js` (`analisar`). Confere `sub_orc_geral_acompanhamento_area_acessar`; mesmo limite de 40 perguntas por dia e mesma contagem de uso/custo do Pergunte; mesmo formato de relatório (`SAIDA`/`limparSaida` do `pergunte.js`).
- **Escada**: tarefa `analise_orcamento` em `lib/claude-modelos.js` (padrão **Sonnet**, decisão do Marcelo em 14/12/2026 depois do teste abaixo; muda em Uso e custos). Sobe para Sonnet/Opus quando o degrau não tem certeza, responde vazio/"não sei" ou não entrega o relatório que a pessoa pediu (PDF, diretoria, conselho, apresentação); só sobe nos primeiros 25 s (rota de 60 s). Administrador escolhe o degrau no painel (Automático / só Haiku / só Sonnet / só Opus) e vê modelo, tempo e custo de cada resposta; os outros não veem.
- **PDF** no navegador (jsPDF + autotable): faixa verde com título e filtros, indicadores, gráficos desenhados no PDF (barras, linha, barras horizontais com acima em vermelho e abaixo em verde), tabelas e rodapé "análise feita por IA com os números da tela".
- **Teste de 14/12/2026** (Pessoas, 2026, FY, Orçado, com 2025; contexto conferido contra a tela): Haiku 8–22 s e US$ 0,001–0,004 por pergunta, boa análise mas com deslizes sem perceber ("cinco maiores" somando três, timing em mês fechado, soma de ago–dez errada, "Férias acima há 3 meses" sem a etiqueta, centro × plano trocados); Sonnet 13–27 s e US$ 0,04–0,05, o mais preciso; Opus parecido com o Sonnet e mais caro, 2 respostas vazias (agora repete uma vez). Correções: totais prontos no contexto (orçado dos meses abertos, realizado do ano anterior nos meses fechados), regra contra timing em mês fechado e de conferir as contas, fonte do indicador do PDF que diminui. Ponto em aberto: a coluna "Orç" das tabelas do PDF é o orçado do período inteiro (igual à tela), com a variação sobre os meses fechados.

## Acompanhamento por área: respostas na tela sem perguntar (14/12/2026)
Pedido do Marcelo depois do teste do assistente: o que o assistente precisava calcular passa a estar na tela, com contas fixas (sem IA). Tudo em `js/orcamento/orion-analise.js`.
- **Resumo**: `leituraResumo` (faixa "Leitura do período": resultado, 2 planos que mais explicam a variação, quantos 3m e sem orçado, orçado que falta nos meses abertos e onde o período fecha); orçado comparável na coluna de orçado (`orcComp`: só quando a variação é dos meses fechados e o orçado do período é outro; no FY com o pago lido, `fyPago`, não aparece porque a base já é o orçado do ano); barrinha cinza de peso na Var; `pctVar` mostra "novo" quando a base tem menos de R$ 500; planos que mais pesam embaixo de cada centro (`x.pl`); `htmlAtencao` (Pede atenção e O que ainda vem; linhas `tr.r2`, porque `tr.r` tem as colunas 2 e 3 escondidas abaixo de 1600 px).
- **Detalhamento** (`htmlTabela`): no período da tela, colunas "Orç fech." e "Peso"; etiquetas 3m e novo no nome; meses abertos do Orçado em cinza ("só orçado"); atalhos `soAcima`, `so3m`, `soNovo`, `ordVar` (não ficam salvos). Linha que só aparece porque tem filhos que passam no filtro fica apagada (`oan-fora`).
- `desviosResumo` devolve `todos` (todos os itens de cada dimensão), `tot` e `LIM`; a soma dos planos inclui `pago` (antes o FY mostrava pago zero na tabela Plano financeiro).

## Padrões de tela
- Botão de fechar de janela: sempre `btn btn-fechar` laranja com o texto "Fechar", no cabeçalho, uma vez só por janela; Cancelar e outros botões que fecham ficam `btn-outline`. Regra completa em `.cursor/rules/botao-fechar.mdc`.

## Acompanhamento por área: abas com menos filtros (15/12/2026)
- Pedido do Marcelo (plano e imagens aprovados em 14/12/2026): menos filtros para o usuário não errar a combinação, no modelo do Custo da obra. Arquivo `js/orcamento/orion-analise-abas.js` (estende `OrionAnaliseAreaApp`; gancho no começo do `render()` de `orion-analise.js`: `renderAbas(root)` desenha e devolve true; a aba **Análise livre** devolve false e a tela de antes desenha, com a barra das abas em cima via `htmlAbasArea`).
- Em cima só **ano** e **área** (some quando a pessoa tem uma área só). Abas: Resumo, Por área, Empresas e obras, Centros e planos, Mês a mês, Forecast e Análise livre (só administrador, quem não tem restrição de departamento ou quem é do departamento Controladoria: `podeLivre()`).
- Fora da Análise livre vale sempre: FY, Visão Individual, R$ mil, sem ano anterior, sem filtros, corte da tela pelo calendário (`fixarPadrao()`, chamado ao voltar da Análise livre). Orçado e forecast lado a lado: `baseAbas()` monta as duas árvores (`comModo`) uma vez por leitura; `nums(xo, xf)` = orçado do ano, orçado e pago até o corte, var., fechamento estimado (pago + orçado do que falta), forecast e saldo do ano (orçado do ano − pago).
- **Por área**: `carregarAreas()` em segundo plano depois do cálculo: uma leitura de `buscarRapidoDept` + o pago por departamento (`dados.pagoPorDept`, a mesma leitura do pago da tela), e para cada departamento o orçado/forecast pelas `regrasDivisao` (`filtra(..., [id])` sobre `dados.brutos`). A tabela confere Todos = soma das áreas e avisa se não bater.
- Desde 15/12/2026 o pago dos meses não fechados é lido sempre pelo departamento de cada título, também em Todos (com todos os departamentos do cadastro): antes, em Todos, vinha R$ 42 mil diferente em out e nov/26.
- **Forecast**: `carregarVersoes()` ao abrir a aba lê cada versão (`versoesForecast`, 11+1 … 2+10) no recorte da tela; o realizado de cada versão vai até o primeiro número do rótulo (limitado ao fechamento). Comparar com o orçado ou com a versão anterior; revisões por plano (`planosVersao`) e por área (`versaoPorArea`). As versões 7+5 e 8+4 têm o mesmo total gravado (possível cópia; avisado ao Marcelo).
- O assistente recebe `por_area` e `forecast_versoes` (`extrasAbas` em `orion-analise-ia.js`) quando a tela já leu.
- Responsável por empresa/obra: fica fora (decisão do Marcelo, 14/12/2026).

## Acompanhamento por área: aba Relatório para a diretoria (15/12/2026)
- Pedido do Marcelo (plano e imagens aprovados em 15/12/2026): documento de 2 páginas (no máximo 3 com o que o usuário acrescentar) para a diretoria, com PDF e edição. Aba `relatorio` em `js/orcamento/orion-analise-abas.js` (`abaRelatorio`, `gerarRelatorio`, `montarRelatorio`, `paginarRel`, `ligarRel`, `pdfRelatorio`).
- O texto vem do **mesmo IntegrA da tela** (`/api/pergunte`, acao `relatorio-diretoria` → `relatorioDiretoria` em `api/_lib/pergunte-orcamento.js`): mesmo acesso, limite diário, escada de modelos (`analise_orcamento`) e contexto (`OrionAnaliseIA.contexto()`), com saída em campos fixos (resumo, area_frase, desvios[{plano,causa}], forecast_frase, riscos, proximos). Teste de 15/12/2026: pedir o documento inteiro como pergunta livre subia até o Opus e voltava vazio (a palavra "diretoria" liga `pediuPdf`); em campos fixos sai em ~10 s por ~US$ 0,06.
- **Números nunca vêm da IA**: tabelas, números grandes e gráficos são montados na tela; a tela manda `contexto.numeros_do_documento` (inteiros em R$ mil, como na tabela) e a regra é repetir esses valores sem fazer contas (no teste, somando de cabeça, errou o fechamento por R$ 0,1 mi). Pago × orçado sempre até o corte, nunca contra o orçado do ano. Com uma área só, a tabela da seção 2 é por empresa (`tabela_da_secao_2`).
- Edição: só os trechos `.rd-ed` são editáveis (B/I, × tira trecho ou seção, + parágrafo); Desfazer e Voltar ao texto gerado. As páginas são medidas no jeito do PDF (sem os botões da edição). Rascunho só em `localStorage["orc-relatorio|ano|dept"]` (nada no banco); aviso quando o corte da tela mudou.
- PDF: html2canvas (escala 2) de cada `.rd-pg` → jsPDF A4, arquivo `Orcamento-<ano>-<area>-<data>.pdf`.
- Janela rápida nas abas (15/12/2026): Por área (área e plano da área), Centros e planos (centro e plano no centro) e Forecast (plano e área, no forecast escolhido) abrem a mesma janela de `abrirRapida`. Para o recorte de uma área/versão, `abrirEscopo` troca `dados`/`modoA`/`dept` enquanto a janela está aberta e volta no `MlDetalhe` `aoFechar`; nesse meio tempo a tela não redesenha e as leituras em segundo plano comparam com `dadosOrig()`. A seta ▸ continua abrindo os planos na própria tabela. O documento do Relatório segue o padrão dos PDFs do Integra (faixa verde, cartões com barra, rodapé "Integra · …").

## Viabilidade: relatório do Órion e assistente (15/12/2026)
- **Gerar Relatório** (Resumo): janela "Configurar relatório de viabilidade" (visões Global, Empreendedor e cada parceiro; fluxo de caixa e comparativo de cenários opcionais; mensal/trimestral/semestral/anual; retrato/paisagem) → prévia em tela cheia (zoom, "Imprimir / Salvar PDF") → documento no padrão do Órion por visão (capa com `assets/viabilidade/fundo-capa.jpg`, parecer, ficha técnica, parceria, premissas, DRE, resumo financeiro, comparativo e fluxo detalhado com gráfico). Arquivo `js/orcamento/orion-viabilidade-relatorio.js` (substitui `relatorio()`); não grava nada.
  - Colunas = cenário aberto (CENÁRIO I) + cenários da família e fotos marcados no Resumo ("Selecionar cenários"). Números do motor do Integra na visão escolhida (fluxo e indicadores do empreendedor/parceiro). Fotos só têm os números do Resumo: aparecem só na DRE e no comparativo; nas outras tabelas, "–".
- **Parecer Executivo** e **Comparativo**: escritos pelo assistente do Responde Integra (`/api/pergunte`, acao `parecer-viabilidade`; `tipo: "comparativo"` para a aba Comparativo; `api/_lib/pergunte-viabilidade.js`; tarefa `parecer_viabilidade`, padrão Sonnet). Gravam na viabilidade aberta `parecer_executivo`/`parecer_original_ia`/`parecer_ia_em` e `comparativo_ia`/`comparativo_ia_em`/`comparativo_ia_cenarios` (avisa quando os cenários mudaram). Conferido: comparativo em ~9 s, ~US$ 0,03, números iguais aos da tela. A rota antiga `/api/orion-parecer` (Gemini) ficou no código sem uso.
- **Acompanhamento de empreendimentos**: botões "Etapa da negociação" e "Temperatura" (sem anexo, gravam na hora em todos os cenários da família, com `historico_negociacao`), em `orion-urbanistico.js` (`negAbrir`/`negSalvar`).
- **Versões de 15/12/2026** (planilhas atualizadas de `9-MODELAGEM/2027/0+12/T_Viabildiades`): "15/12/2026 - Madureira" (cenário Otimista: preço 840, custo de obra 25,86 mi, vendas em 24 meses) e "15/12/2026 - Reserva Itapetininga (Shigueno)" (custo de obra 28,66 mi, obras desde jan/27). Regras da importação: G&A = 3% do recebido calculado pelo Integra (curva pelo recebido); A VISTA com entrada 0; sem aquisição = curva vazia. A Modelagem (`modelagem_viabilidades`) foi trocada para as duas versões novas; o Book usa sozinho a mais recente de cada obra.
- **Curvas por empreendimento** (15/12/2026, pedido do Marcelo): as curvas gravadas nas viabilidades não tinham vínculo com o cadastro (`curve_id`), então o seletor ficava vazio e a aba Curvas não mostrava nada. Foram criadas 280 curvas em Premissas › Curvas ("<Empreendimento> - <Linha>", com a data da versão quando a curva muda entre versões; `orion_id` a partir de 1000, `empreendimento`, `viab_raiz` = família; vendas em % dos lotes) e o vínculo foi gravado em 53 viabilidades (meses e mês de início iguais; indicadores conferidos iguais). Cópia de antes: `orion_viabilidades_copias/<id>__antes_curvas_20261215`. O seletor mostra só as curvas gerais e as da família (`curvaDaFamilia` em `orion-viabilidade-tela.js`). A "VIABILIDADE STRESS TEST" ficou de fora.
- **Impostos das importadas** (15/12/2026, pedido do Marcelo): as 53 viabilidades vindas das planilhas tinham "Personalizado" com o IR da planilha (3,39%, que junta IRPJ e CSLL) inteiro no IRPJ. Passaram para "Lucro Presumido" do cadastro (PIS 0,65, COFINS 3, IRPJ 2,2, CSLL 1,19 = 7,04%), sem `composicao_propria`; incidência mantida. Todas batiam; indicadores conferidos iguais. Cópia de antes: `orion_viabilidades_copias/<id>__antes_impostos_20261215`.

## DFC de empreendimentos com o Land Bank (15/12/2026)
- Pedido do Marcelo: a DFC de empreendimentos (`js/orcamento/orion-obras-dfc.js`) lista também os produtos do Land Bank do Acompanhamento (`OrionObrasApp.viabs`) e ganhou o filtro **Categoria** (Em Andamento, Encerrado, Land Bank; `cat`, `todos()`, `lista()`).
- Land Bank (`montarViab`): fluxo mês a mês da última viabilidade aprovada da família (a mesma do Acompanhamento), todas as fases, na visão de parceria (`OrionObrasApp.vvFluxos`, separado do `vvPrevisto` sem mudar o cálculo); mês 1 = `vvInicio(doc)`. Cada campo vai para um grupo da visão DFC (`MAPA_VIAB`: receitas 01.01, PIS/COFINS 02.01, IRPJ/CSLL 02.02, terreno e aquisição 04.05, projetos 04.02, obras 04.03, adm. de obras 04.04, comercial 05.01, marketing 05.02, G&A e extras 05.03, captação 09.04, amortização 09.05, juros do funding 09.02) e entra no mesmo `dfcVida` das obras. Conferência: variação de caixa (linha 12) = soma do Fluxo_de_Caixa da viabilidade; lucro da DFC = lucro da viabilidade. "Atualizar com o Sienge" fica desligado para esses produtos.
- Conferido na Vercel: Bacia da Cascata, Madureira e Zarif Fase I batem nas três visões (empreendedor + parceiro = consolidada); Reserva do Araçari igual a antes. Exportar Excel de um produto do Land Bank não foi testado na tela.
- "Comparar com o ano anterior" nas abas (15/12/2026): só no ano sem mês pago (`podeCmp`). Base decidida pelo Marcelo: ano anterior = **pago até o corte daquele ano + último forecast** nos meses seguintes (`carregarAntFech` → `d.antFech`, entra como `antL`, então `orcXant`/`valPer` dão orçado − ano anterior). Áreas pela comparação em `areasN()` (inclui as que só existiram no ano anterior). Atualizar/trocar de ano desliga o botão (embrulho de `calcular`). Conferido em 15/12/2026: 2026 real+FC = 68.859 (pago jan–nov 62.680 + forecast 11+1 dez 6.179), igual à tela de 2026; a primeira leitura leva alguns minutos (pago por departamento + pesos do rateio).
- Comparar com o ano anterior, leitura (15/12/2026): faixa embaixo das abas com passo 1-3, barra e tempo (`faixaAnt`, `relogioAnt`). Reaproveita o ano anterior já aberto na sessão (`_anosLidos`, guardado no embrulho de `calcular`; chave ano + departamentos + tipo): pago (`pagoL.porDept`), forecast (`brutos.fc`, se for a mesma versão) e rateio (`areasRG`). A comparação pronta fica em `_antCache`. "Atualizar" chama `atualizarTudo()` e lê tudo de novo. Teste: 2026 aberto → 2027 comparado em ~2,5 s, os mesmos 68.859.
- Ajustes de 15/12/2026 nas abas: item fora das listas Top (ex.: subproduto PARCERIA, que mostra o nome completo) abre só ele na janela rápida (`abrirItem` → `nivelItemRapido`); Análise livre só com a sub-aba Detalhamento; botão Mil | Milhões no topo das abas (`this.unid`, não volta a Mil ao trocar de aba); abreviação de forecast nos textos = FCST (ex.: "2026 real+FCST").

## Obras (Sienge) × viabilidades: imposto, terreno e ficha (16/12/2026)
- Conferido: payback, exposição, TIR/MTIR e payback após o lançamento seguem a mesma regra nas obras e nas viabilidades (`indicadores()` × `orion-viabilidade-calc.js`). O que mudava eram os valores do fluxo.
- **Imposto pago pela empresa rateado** (decisão do Marcelo): PIS, COFINS, IRPJ e CSLL são pagos no Sienge no centro da empresa (70100 na empresa 1, 71300 na 13), não nos centros das obras. Antes, nas obras só havia retenções de fornecedores (INSS/ISS).
  - `garantirImpostosEmpresa` (em `orion-obras.js`) lê, em segundo plano ao abrir a tela, o resumo do realizado de cada empresa desde o 1º ano com caixa nas obras dela. Espera o plano de contas do realizado; ~45 s com os anos já gravados.
  - `impostosRealizados(c, ent)` põe linhas realizadas no mês do pagamento: "Impostos pagos pela empresa: … (rateio pela receita)".
  - Parte do centro = receita de vendas (01.01, com estornos) do centro na competência ÷ receita da empresa dos centros que entram na base (`entraNoImposto`).
  - Competência: PIS/COFINS = mês anterior; IRPJ/CSLL = último trimestre fechado.
  - Conferido: em nenhum mês o rateado passa do pago; empresa 13 = 100% (961 mil em 2025). Na empresa 1 fica uma parte com a receita de fora das obras (2025: 2,18 de 3,15 mi).
  - Imposto/receita das obras passou para 4,4% a 7,4% (viabilidade 7,0%).
- **Terreno informado entra uma vez** (`calcularCentro`): pela curva/início; sem os dois, à vista no 1º mês do caixa. Antes entrava à vista e de novo pela curva: Parque Cidade dava 4,0 mi, agora 2,0.
- Obras sem terreno no caixa (área própria ou permuta: CVA-MRV, Reserva dos Ipês, Morada dos Ipês II) têm payback de 1 a 6 meses após o lançamento e TIR acima de 200%. A ficha mostra a linha "Terreno no caixa da obra" com aviso. **Falta o Marcelo informar o terreno delas em Configurar obras** (os valores são dele).
- Visão Geral do Acompanhamento: só Empreendedor e Parceiro, abre em Empreendedor (sem parceria = 100% no empreendedor); a seção "Empreendimento 100%" saiu da ficha (pedido do gerente).
- Observação sem decisão: Reserva do Araçari na visão Empreendedor dá lucro negativo e payback "—". O empreendedor fica com 56% das receitas, 84% do terreno (repasses) e 100% das obras. Conferir a Parametrização de Parceiro.
- Configurar obras (16/12/2026, pedidos do Marcelo):
  - a curva do terreno só oferece "À vista" e a **Curva terreno** (`CURVA_TERRENO_ID = 10` em `orion-obras.js`; a curva que a obra já tiver gravada continua aparecendo);
  - a antiga "Padrão Aquisição" do Órion foi renomeada "Curva terreno" no cadastro (`orion_config/curvas`, versão 4; ninguém usava o nome antigo);
  - botão "‹ Voltar" (não aparece em Viabilidade › Configurações, onde o editor é a própria tela).
- Visão Geral do Acompanhamento: saíram os cartões "Em atenção" e "Ruins"; ficam 6 cartões (`oac-kpis6`). A avaliação continua na ficha.
- Detalhe do empreendimento (16/12/2026, pedidos do Marcelo):
  - Velocidade de vendas: o mês abre as vendas por plano (faixas de parcelas do gráfico; obra = nº de parcelas do contrato, "Sem plano" sem o dado; Land Bank = unidades do mês × % das condições do plano da viabilidade). `planosDoMes` em `orion-acompanhamento-calc.js`.
  - Fluxo de caixa: "Exportar Excel" (`exportarFluxo` em `orion-obras-tela.js`): Por ano, Por mês, Lançamentos (`lanc_fluxo` do `calcularCentro`: centro, mês, real/previsto, coluna, grupo, plano; inclui imposto rateado, terreno informado e projeções) e Conferência (diferença 0 conferida em Central Parque e Jardim dos Ipês III). Land Bank: Por ano e Por mês.
  - Visão de parceria só Empreendedor e Parceiro (abre em Empreendedor) no detalhe e na Viabilidade × realizado; Land Bank sem seletor.
  - Botão e seletor da Viabilidade × realizado só com viabilidade aprovada ligada (`vvObrasLigadas`; hoje Reserva Altavista I e Jardim dos Ipês III). A ligação é na capa da viabilidade ("Obra vinculada").
- Ficha da Visão Geral: obra com viabilidade ligada mostra os números da **viabilidade** (`fichaDe` → `fichaViabVisao`), não o Sienge; por isso "Terreno no caixa da obra" sai "—" nela. Viabilidade sem "data base do fluxo" usa `vvInicio` para a data do payback (Jardim dos Ipês III: 05/2032, 69 meses).
- "Terreno no caixa da obra" (obras sem viabilidade ligada) = saídas dos centros da obra no grupo AQUISIÇÃO DE NOVAS ÁREAS (Aquisição de Terrenos; "Distribuição Lucro - Aquisição", plano 20703, também fica nesse grupo) e grupo/plano com "terreno", na visão escolhida, + terreno informado em Configurar obras.
- **Repasses ao parceiro** (decisão do Marcelo, 16/12/2026): REPASSES TERRENISTAS (Repasses, Adiantamento a Parceiros) não é aquisição de terreno; é a parte do parceiro, dono do terreno. Nas visões Empreendedor e Parceiro ficam fora (pagos e projetados; `actsDe` força `semRepasse`), porque a parte dele já sai pelo % da Parametrização de Parceiro (antes saía duas vezes: Araçari empreendedor −1,7 mi → 15,8 mi). Empreendedor + Parceiro = Consolidada sem repasses (conferido no Altavista). A Consolidada (caixa da SPE, DFC de empreendimentos) continua com eles, ainda classificados em Terreno no `classificarSaida`. Ficha: obra com parceria e sem terreno mostra "Terreno do parceiro: entra pela divisão da parceria". DFC de empreendimentos visão Empreendedor: conferência ok (Araçari, Central Parque).
