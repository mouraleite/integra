-- Monitor do Conecta: sentimento, situação do atendimento, auditoria, categoria e trecho de prova
-- (referências do projeto Sentinela). Só colunas novas, opcionais; nada é apagado.
alter table public.conecta_monitor
  add column if not exists sentimento       text check (sentimento in ('contente','neutro','insatisfeito','irritado')),
  add column if not exists atendimento      text check (atendimento in ('sem_atendimento','sem_resposta','aguardando_cliente','em_dia','encerrado')),
  add column if not exists auditoria        text check (auditoria in ('saudavel','atencao','critico')),
  add column if not exists auditoria_motivo text,
  add column if not exists categoria        text,
  add column if not exists prova            text;
