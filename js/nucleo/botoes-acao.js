/* Botões de ação de linha padrão do Integra (Visualizar, Editar, Copiar, Excluir…), iguais aos das Tabelas vigentes:
 * só o ícone, 32 px, verde (#105436) e vermelho no Excluir, com fundo claro ao passar o mouse (CSS global .tvig-ico).
 *
 * Uso:
 *   botoesAcaoHtml([
 *     { tipo: "ver",     onclick: "MinhaTela.ver('123')" },
 *     { tipo: "editar",  onclick: "MinhaTela.editar('123')" },
 *     { tipo: "copiar",  onclick: "MinhaTela.copiar('123')" },
 *     { tipo: "excluir", onclick: "MinhaTela.excluir('123')", desabilitado: !podeExcluir, title: "Sem permissão" }
 *   ])
 * Na tabela: <td class="is-right tvig-acoes">${botoesAcaoHtml([...])}</td> e depois lucide.createIcons().
 * Tipos prontos: ver, editar, copiar, excluir, baixar, enviar, historico. Outro ícone: { icone: "nome-lucide", title: "Texto" }.
 */
(function () {
  const TIPOS = {
    ver: { icone: "eye", title: "Visualizar" },
    editar: { icone: "pencil", title: "Editar" },
    copiar: { icone: "copy", title: "Copiar" },
    excluir: { icone: "trash-2", title: "Excluir", perigo: true },
    baixar: { icone: "download", title: "Baixar" },
    enviar: { icone: "send", title: "Enviar" },
    historico: { icone: "history", title: "Histórico" }
  };
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  window.botaoAcaoHtml = function (acao) {
    const a = acao || {};
    const base = TIPOS[a.tipo] || {};
    const icone = a.icone || base.icone || "circle";
    const title = a.title || base.title || "";
    const perigo = a.perigo != null ? !!a.perigo : !!base.perigo;
    const tam = Number(a.tamanho) || 15;
    return `<button type="button" class="tvig-ico${perigo ? " is-danger" : ""}${a.classe ? " " + esc(a.classe) : ""}" title="${esc(title)}" aria-label="${esc(title)}"`
      + `${a.desabilitado ? " disabled" : ""}${a.onclick ? ` onclick="${esc(a.onclick)}"` : ""}${a.id ? ` id="${esc(a.id)}"` : ""}>`
      + `<i data-lucide="${esc(icone)}" style="width:${tam}px;height:${tam}px;"></i></button>`;
  };

  window.botoesAcaoHtml = function (acoes) {
    return (acoes || []).filter(Boolean).map(window.botaoAcaoHtml).join("");
  };
})();
