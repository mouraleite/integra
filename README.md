# Integra · Moura Leite

Sistema de gestão da Moura Leite: cobrança, jurídico, comercial, SDR, financeiro, orçamento, compras, fiscal, contábil,
engenharia, marketing, parceiros e relacionamento, mais o app de gestão no celular, a Área do cliente e o portal do parceiro.

- **Produção:** https://integra-mouraleite.vercel.app (app: `/vistoria-app/`). Cada push na `main` é publicado pela Vercel.
- **Versão:** `versao.json` e o selo do `index.html`. Sobe com o `deploy.bat` ou o workflow **Publicar versão** (ver `docs/README_DEPLOY.md`).
- **Banco:** Supabase (`supabase/migrations`). Dados do ERP: Sienge, pela API (proxy no servidor).
- O repositório é **público**: nada de senha, token, chave, planilha com dado real ou dado de cliente no código.

## Pastas

| Pasta | O que tem |
|---|---|
| `index.html` | O Integra (todas as telas). Carrega `css/style.css` e os scripts de `js/`. |
| `vistoria.html` | Página avulsa da vistoria de construção. |
| `vistoria-app/` | O app do celular: app de gestão (`index.html`, `app.js` e um arquivo por módulo: `vendas.js`, `cobranca.js`, `compras.js`, `obras.js`…), Área do cliente (`cliente.html`, `cliente.js`) e portal do parceiro (`parceiros.js`). `sw.js` guarda a versão do cache. |
| `js/nucleo/` | Base do Integra: `app.js` (navegação e telas que carregam sob demanda), login, usuários e permissões (`config-users.js`), Supabase, Sienge, home, Central de e-mail, avisos. |
| `js/cobranca/` | Ficha do cliente, repactuações, inadimplência, alçadas, anexos, documentos e permuta de lote. |
| `js/juridico/` | Processos, reintegração de posse, custas judiciais e fluxos do jurídico. |
| `js/comercial/` | Estoque comercial, tabelas vigentes, comissões, budget comercial e Webro. |
| `js/sdr/` | Painel do SDR e reativação de carteira. |
| `js/relacionamento/` | Base de conhecimento do assistente, Pedidos do app, MonitoriA, previsão de obras e simulador do app. |
| `js/financeiro/` | Contas a pagar, caixa, fluxo de caixa, centros de custo, reembolsos, mútuo, parametrização de parceiro, prestação de contas e carteira de recebíveis. |
| `js/orcamento/` | Orçamento, DFC, forecast, estimativas e Órion (book de resultados, viabilidades). |
| `js/compras/` | Dashboard, previsões, controle financeiro, política de prazos, aprovações (pedidos, medições e contratos) e painel semanal de pagamentos. |
| `js/fiscal/` | Notas fiscais, rastreio de pedido e CND. |
| `js/contabil/` | Contábil, equivalências, de-para e societário. |
| `js/marketing/` | Eventos e budget de marketing. |
| `js/engenharia/` | Construção, vistoria, caução, custo e acompanhamento de obra. |
| `js/parceiros/` | Portal do parceiro no Integra (painel e relatórios). |
| `js/configuracoes/` | Configurações gerais do app (Área do cliente). |
| `css/` | `style.css`: estilo de todas as telas do Integra. |
| `assets/` | Imagens e arquivos estáticos: marca, fontes, selos, modelos e termos. |
| `api/` | Servidor na Vercel. `gateway.js` recebe todas as rotas (`/api/<rota>`) e chama o arquivo certo de `api/_lib/`. |
| `api/_lib/` | Uma rota por arquivo, agrupadas pelo nome: `cliente-*` (Área do cliente), `central-email-*`, `clicksign*`, `sienge-*`, `pergunte*`, `parceiro`, `aprovacoes`, e as rotinas diárias (`*-rotina`, `*-batimento`, `morning-warmup`), cujos horários ficam em `vercel.json` (`crons`). |
| `lib/` | Código usado pelo servidor: regras puras e testáveis (`*-core.js`), batimentos (`*-batimento.js`) e utilitários (`graph-mail`, `xlsx-simples`, `pdf-simples`, `push`, `supabase-admin`…). `integra-telas.json` é a lista de telas usada pelo Pergunte (gerada por `ferramentas/scripts/gerar-telas-integra.py`). |
| `supabase/migrations/` | Tabelas, funções e permissões do banco, em ordem de data. |
| `tests/` | Testes automáticos (`node --test tests/`). |
| `docs/` | Publicação (`README_DEPLOY.md`), migração para o Supabase e mapa das tabelas por área. |
| `ferramentas/` | Script de versão (`_version_bump.ps1`), robô do Sienge (`robo-pacote/`), servidor local, migração e scripts avulsos. |
| `arquivo/` | Imagens de referência antigas. Não é publicado. |

O que não vai para o site está em `.vercelignore` (docs, ferramentas locais, `supabase/`, `.bat`, `.md`, `arquivo/`).

## Como as telas carregam

- Os scripts do núcleo e das telas mais usadas carregam na abertura (`<script defer>` no `index.html`).
- Telas grandes ou de uso restrito só baixam o código quando abertas: aparecem no `index.html` como
  `<script type="text/x-sob-demanda" data-grupo="...">`, e o mapa tela → grupo fica em `js/nucleo/app.js`, antes de `switchTab`.
- Cada arquivo tem `?v=` com os 10 primeiros caracteres do SHA-1 do conteúdo. Arquivo que não mudou não é baixado de novo.

## Arquivo novo

- **Tela do Integra:** arquivo em `js/<área>/`, `<script defer src="js/<área>/arquivo.js?v=...">` no `index.html`,
  item no menu (`data-module` com a permissão) e a permissão em `js/nucleo/config-users.js`.
- **Rota do servidor:** arquivo em `api/_lib/` e uma linha no mapa de rotas de `api/gateway.js`
  (e em `ROTAS_COM_LOGIN` se exigir login). Rotina diária: horário em `vercel.json` (`crons`).
- **Regra de negócio usada pelo servidor:** função pura em `lib/<assunto>-core.js`, com teste.
- **Módulo do app:** arquivo em `vistoria-app/`, `<script>` em `vistoria-app/index.html` e nova versão do cache em `vistoria-app/sw.js`.
