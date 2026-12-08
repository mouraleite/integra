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

## Combinado para depois da fase 2: apresentação "Cenários de lançamento 2028–2035"

O gerente montou uma apresentação ligada à Modelagem Financeira (arquivo do Marcelo, não vai para o repositório). Plano aprovado em linhas gerais:
1. **Guardar cenários com nome** na Modelagem › Cenários (Atual 0+12, Cenário 1 sem Zarif, Cenário 2 datas da diretoria, Cenário 3 menor exposição), com quem gravou e quando; depois, opcional, "sugerir datas" pela regra do Cenário 3 (nada antecipado, nada em dez/jan/fev, até 1 lançamento por mês, ao menos 2 por ano).
2. Contas novas: VPL do fluxo de caixa livre da Moura Leite a uma taxa cadastrada (a apresentação usa 15% a.a.) e captação máxima com juros (capta o que falta quando o caixa fica negativo).
3. Preparar o PowerPoint dele com marcadores e ligar como segundo tipo de apresentação na mesma tela (prévia, PDF, aprovação).
- **Esperando o Marcelo**: taxa de captação e como os juros foram calculados; confirmar VPL a 15% a.a.; escolher o "lucro líquido 2028–2035" (só vendas novas ou DRE do 0+12 ajustada pela diferença das vendas novas).
- Avisar que os números do Integra não batem com a v2 dele (ex.: menor caixa Atual −60,8 mi na v2; Integra hoje −36,4 mi em jan/31) por causa da correção da carteira dos centros de custo de parceiros.
