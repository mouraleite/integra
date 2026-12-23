-- Monitor do Conecta: área da conversa (cobrança × relacionamento, pelo perfil do atendente no cadastro do Integra),
-- nota do atendimento pela IA, nota que o cliente deu na pesquisa e resposta enviada a partir do rascunho da IA.
-- Só colunas novas, opcionais; nada é apagado. A leitura passa a ser pela rota /api/conecta-monitor (service role).
alter table public.conecta_monitor
  add column if not exists area                text check (area in ('cobranca','relacionamento','outros','sem_area')),
  add column if not exists responsavel_email   text,
  add column if not exists nota_atendimento    smallint check (nota_atendimento between 0 and 10),
  add column if not exists nota_cliente        numeric check (nota_cliente between 0 and 10),
  add column if not exists nota_cliente_escala smallint,
  add column if not exists nota_cliente_origem text,
  add column if not exists rascunho_ia         text,
  add column if not exists texto_enviado       text,
  add column if not exists respondido_por      text,
  add column if not exists respondido_em       timestamptz;
create index if not exists conecta_monitor_data_area_idx on public.conecta_monitor (data desc, area);
