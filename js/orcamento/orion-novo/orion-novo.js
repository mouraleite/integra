/* Órion › Orçamento e Forecast — seção própria da proposta aprovada pelo Marcelo em 16/12/2026.
 *
 * Fase 0, 1ª entrega: só o menu e as telas vazias ("em construção"). Nenhuma regra de cálculo e nada gravado.
 * As próximas entregas (Ciclos, Painel da área, Lançamento, Aprovar, Central) ocupam estes itens, cada uma no seu arquivo
 * dentro desta pasta (js/orcamento/orion-novo/), sem mexer nos arquivos atuais do Órion.
 *
 * Permissões (Configurar usuários › Órion (transição) › Orçamento e Forecast):
 *   sub_orion_novo_secao_acessar (a seção no menu) + uma por item: sub_orion_novo_<item>_acessar.
 *   Até a validação só administradores veem (nenhum perfil recebeu as permissões).
 *
 * Dados: tudo o que esta seção gravar usa chaves/coleções com o prefixo "orion_novo_" (ex.: orion_novo_ciclos),
 * e em orion_config só documentos "orion_novo_*". Nunca grava nas chaves atuais do Órion nem do Orçamento.
 */
(function () {
  'use strict';

  const PREFIXO_DADOS = 'orion_novo_';

  const TELAS = {
    'orion-novo-minha-area': { titulo: 'Painel da área', frase: 'O orçamento e o forecast do seu departamento, do lançamento à aprovação.', pronta: true }, // orion-novo-minha-area.js (16/12/2026)
    // Ciclos já tem tela própria (orion-novo-ciclos.js, 16/12/2026): pronta = true, este arquivo não desenha mais.
    'orion-novo-ciclos': { titulo: 'Calendário e ciclos', frase: 'Cadastro dos ciclos de orçamento e de forecast: período, prazos e situação.', pronta: true },
    'orion-novo-lancamento': { titulo: 'Elaborar orçamento e forecast', frase: 'Lançamento das premissas e dos valores do ciclo aberto, começando pela folha.', pronta: true }, // orion-novo-lancamento.js (16/12/2026)
    'orion-novo-aprovar': { titulo: 'Aprovações', frase: 'Aprovação pelo diretor ou gerente do departamento; administradores aprovam todos.', pronta: true }, // orion-novo-aprovar.js (16/12/2026)
    'orion-novo-central': { titulo: 'Painel da Controladoria', frase: 'Acompanhamento de todos os departamentos no ciclo: quem enviou, quem aprovou e o que falta.', pronta: true } // orion-novo-central.js (16/12/2026)
  };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const App = {
    PREFIXO_DADOS,
    TELAS,
    render(tab) {
      const t = TELAS[tab];
      const root = document.getElementById(tab + '-root');
      if (!t || !root) return;
      root.innerHTML = `
        <div class="orion-novo-tela">
          <div style="font-size:0.78rem;color:#64748b;margin-bottom:4px;">Órion › Orçamento e Forecast</div>
          <h2 style="margin:0 0 12px;color:#105436;">${esc(t.titulo)}</h2>
          <div style="border:1px dashed #cbd5e1;border-radius:8px;padding:24px;background:#f8fafc;color:#334155;">
            <strong>Em construção.</strong> ${esc(t.frase)}
          </div>
        </div>`;
    }
  };

  window.OrionNovoApp = App;
  document.addEventListener('tabChanged', (e) => { if (TELAS[e.detail] && !TELAS[e.detail].pronta) App.render(e.detail); });
})();
