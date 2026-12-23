-- 10/12/2026: Base de conhecimento do assistente (avaliações por estrelas), oportunidades para o SDR
-- (eventos do batimento do estoque, só pop-up para o ADM) e Monitor do Conecta (conversas do dia analisadas pelo Claude).

-- Avaliações das respostas do assistente da Área do cliente (1 a 3 = detrator).
create table public.cliente_ia_avaliacoes (
  id            uuid primary key default gen_random_uuid(),
  ref           text,
  cpf           text not null,
  nota          smallint not null check (nota between 1 and 5),
  comentario    text,
  pergunta      text,
  resposta      text,
  ferramentas   jsonb not null default '[]'::jsonb,
  tratado       boolean not null default false,
  tratado_por   text,
  tratado_em    timestamptz,
  nota_equipe   text,
  criado_em     timestamptz not null default now()
);
create index cliente_ia_avaliacoes_criado_idx on public.cliente_ia_avaliacoes (criado_em desc);
create index cliente_ia_avaliacoes_nota_idx on public.cliente_ia_avaliacoes (nota, tratado);
alter table public.cliente_ia_avaliacoes enable row level security;
alter table public.cliente_ia_avaliacoes force row level security;
create policy "cliente_ia_avaliacoes: ativos leem" on public.cliente_ia_avaliacoes
  for select to authenticated using ((select privado.usuario_ativo()));
create policy "cliente_ia_avaliacoes: ativos tratam" on public.cliente_ia_avaliacoes
  for update to authenticated using ((select privado.usuario_ativo())) with check ((select privado.usuario_ativo()));
revoke all on public.cliente_ia_avaliacoes from anon;
revoke insert, delete, update on public.cliente_ia_avaliacoes from authenticated;
grant select on public.cliente_ia_avaliacoes to authenticated;
grant update (tratado, tratado_por, tratado_em, nota_equipe) on public.cliente_ia_avaliacoes to authenticated;

-- Eventos do batimento do estoque para o SDR (por enquanto só o administrador vê, em pop-up).
create table public.sdr_oportunidades (
  id             uuid primary key default gen_random_uuid(),
  data           date not null,
  unidade        text not null,
  empreendimento text,
  cliente_id     text,
  cliente_nome   text,
  evento         text not null check (evento in ('quitacao', 'nova_compra', 'saiu_atraso', 'entrou_atraso')),
  detalhe        jsonb not null default '{}'::jsonb,
  status         text not null default 'pendente' check (status in ('pendente', 'ok', 'descartado')),
  visto_por      text,
  visto_em       timestamptz,
  criado_em      timestamptz not null default now(),
  unique (data, unidade, evento)
);
create index sdr_oportunidades_status_idx on public.sdr_oportunidades (status, data desc);
alter table public.sdr_oportunidades enable row level security;
alter table public.sdr_oportunidades force row level security;
create policy "sdr_oportunidades: admin le" on public.sdr_oportunidades
  for select to authenticated using ((select privado.eh_admin()));
create policy "sdr_oportunidades: admin altera" on public.sdr_oportunidades
  for update to authenticated using ((select privado.eh_admin())) with check ((select privado.eh_admin()));
revoke all on public.sdr_oportunidades from anon;
revoke insert, delete on public.sdr_oportunidades from authenticated;

-- Monitor do Conecta: uma linha por atendimento do Dommus analisado.
create table public.conecta_monitor (
  id                   uuid primary key default gen_random_uuid(),
  atendimento_id       text not null unique,
  data                 date not null,
  contato              text,
  telefone             text,
  canal                text,
  situacao             text,
  responsavel          text,
  ultima_msg_em        timestamptz,
  ultima_direcao       text,
  minutos_sem_resposta integer,
  sem_resposta         boolean not null default false,
  irritacao            smallint not null default 0 check (irritacao between 0 and 3),
  motivo               text,
  resumo               text,
  sugestao             text,
  hash                 text,
  analisado_em         timestamptz,
  tratado              boolean not null default false,
  tratado_por          text,
  tratado_em           timestamptz,
  criado_em            timestamptz not null default now()
);
create index conecta_monitor_data_idx on public.conecta_monitor (data desc, irritacao desc);
alter table public.conecta_monitor enable row level security;
alter table public.conecta_monitor force row level security;
create policy "conecta_monitor: admin le" on public.conecta_monitor
  for select to authenticated using ((select privado.eh_admin()));
create policy "conecta_monitor: admin altera" on public.conecta_monitor
  for update to authenticated using ((select privado.eh_admin())) with check ((select privado.eh_admin()));
revoke all on public.conecta_monitor from anon;
revoke insert, delete on public.conecta_monitor from authenticated;
