(() => {
  // Seletor de projeto dos painéis Gerenciamento de Projetos no padrão do Integra (MlSelectUnico: busca,
  // código em destaque e nome completo), pedido da Isabella (28/12/2026: "deixe no padrão dos outros painéis").
  // A lista nativa continua na página, escondida: as abas seguem lendo o valor dela e ouvindo o "change".
  // Este arquivo só desenha o seletor por cima e repassa a escolha.
  const SELETORES = ['projetos-planejamento-obra', 'projetos-doacao-planejamento-obra'];
  const TODOS = '__todos';

  function itens(select) {
    return [...select.options].filter(o => o.value).map(o => {
      // Texto da opção: "APROVAÇÃO | 15000 - BOTUCATU - PARQUE CIDADE II" → nome sem o código.
      const nome = o.textContent.replace(new RegExp('(^|\\|\\s*)' + o.value + '\\s*-\\s*'), '$1').trim();
      return { id: o.value, label: nome };
    });
  }

  function desenhar(select, caixa) {
    if (!window.MlSelectUnico) return;
    const id = select.id + '-ml';
    const rotulo = document.querySelector('label[for="' + select.id + '"]')?.textContent.trim() || 'Projeto';
    const todos = [...select.options].find(o => !o.value);
    caixa.innerHTML = window.MlSelectUnico.html({
      id,
      label: rotulo,
      items: itens(select),
      selectedId: select.value || TODOS,
      todos: todos ? { id: TODOS, label: todos.textContent.trim() || 'Todos' } : null,
      largura: '100%'
    });
    caixa.classList.toggle('is-desligado', select.disabled);
    // Ícones do seletor (seta) desenhados pelo lucide, como no resto do Integra.
    try { window.lucide?.createIcons?.(); } catch (e) { /* sem ícone, o seletor funciona igual */ }
    window.MlSelectUnico.bind(id, {
      onSelect: valor => {
        const novo = valor === TODOS ? '' : String(valor);
        if (select.value === novo) return;
        select.value = novo;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
  }

  function ligar(select) {
    if (select.dataset.mlLigado) return;
    select.dataset.mlLigado = '1';
    const grupo = select.closest('.form-group') || select.parentElement;
    const caixa = document.createElement('div');
    caixa.className = 'proj-seletor';
    grupo.after(caixa);
    grupo.classList.add('proj-seletor-nativo');
    let agendado = false;
    const refazer = () => {
      if (agendado) return;
      agendado = true;
      requestAnimationFrame(() => { agendado = false; desenhar(select, caixa); });
    };
    new MutationObserver(refazer).observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    select.addEventListener('change', refazer);
    refazer();
  }

  function iniciar() {
    for (const id of SELETORES) {
      const s = document.getElementById(id);
      if (s) ligar(s);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
