---
name: botoes-acao-padrao
description: Padrão dos botões de ação de linha do Integra (Visualizar, Editar, Copiar, Excluir e afins), iguais aos da tela Tabelas vigentes — só o ícone, verde, Excluir em vermelho, fundo claro ao passar o mouse. Use sempre que uma tabela, lista ou cartão tiver ações por linha (ver, editar, duplicar/copiar, excluir, baixar, enviar, histórico), inclusive quando o pedido for "coloque os botões de editar/excluir" ou "deixe as ações no padrão".
---

# Botões de ação de linha (padrão Tabelas vigentes)

As ações de uma linha são **botões só com ícone** (Lucide), 32 × 32 px, cor `#105436`, Excluir em vermelho `#b91c1c`, fundo `#ecfdf3` (ou `#fef2f2` no Excluir) ao passar o mouse. O CSS é global em `css/style.css` (classe `.tvig-ico` e `.tvig-ico.is-danger`). **Não crie outro estilo de botão de ação, não use emoji (⧉ 🗑 ✏️) nem texto ("Editar", "Excluir") nas linhas.**

## Como gerar (helper global)

`js/nucleo/botoes-acao.js` (carregado em todas as telas) expõe:

```js
botoesAcaoHtml([
  { tipo: "ver",     onclick: "MinhaTela.ver('123')" },
  { tipo: "editar",  onclick: "MinhaTela.editar('123')" },
  { tipo: "copiar",  onclick: "MinhaTela.copiar('123')" },
  { tipo: "excluir", onclick: "MinhaTela.excluir('123')" }
])
```

- Tipos prontos (ícone + título): `ver` (eye · Visualizar), `editar` (pencil · Editar), `copiar` (copy · Copiar), `excluir` (trash-2 · Excluir, vermelho), `baixar` (download), `enviar` (send), `historico` (history).
- Outro ícone: `{ icone: "nome-do-lucide", title: "Texto do tooltip", onclick: "…" }`.
- Opções: `title` (sobrescreve o tooltip), `desabilitado: true` (fica apagado e sem clique — explique o porquê no `title`), `perigo: true`, `id`, `classe`, `tamanho` (ícone, padrão 15).
- Um botão só: `botaoAcaoHtml({ tipo: "editar", onclick: "…" })`.
- Depois de pôr o HTML na tela, chame `lucide.createIcons()` (o ícone é `<i data-lucide>`).

## Onde colocar

- Na tabela padrão (skill `tabela-padrao`): última coluna **Ações**, alinhada à direita.
  `<th class="is-right">Ações</th>` e `<td class="is-right tvig-acoes">${botoesAcaoHtml([...])}</td>`.
  Largura da coluna: ~36 px por botão + 8 px (4 botões ≈ 148 px).
- Ordem fixa: **Visualizar → Editar → Copiar → (outros) → Excluir** (Excluir sempre por último).
- Linha clicável (abre ao clicar): envolva os botões em `<span onclick="event.stopPropagation()">…</span>` para o clique no ícone não abrir a linha.
- Excluir sempre pede confirmação (`mouraConfirm`) antes de apagar.
- Sem permissão: não esconda o botão se o usuário precisa saber que a ação existe — use `desabilitado: true` com `title` explicando; se a ação não faz sentido para o perfil, não mostre.

## Referência

Tela modelo: `js/comercial/tabelas-vigentes.js` (`renderList`, coluna Ações).
