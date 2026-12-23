-- 15/12/2026: SDR › Oportunidades de revenda. Situação do contato, próximo contato e notas (cadência por data livre).
-- Quem vê e mexe: administrador ou quem tem a permissão da tela (sub_sdr_geral_revenda_acessar).
alter table public.sdr_oportunidades
  add column if not exists contato text not null default 'sem_contato'
    check (contato in ('sem_contato', 'contatado', 'sem_sucesso', 'interessado', 'sem_interesse', 'vendido')),
  add column if not exists proximo_contato date,
  add column if not exists responsavel text,
  add column if not exists atualizado_em timestamptz;
create index if not exists sdr_oportunidades_proximo_idx on public.sdr_oportunidades (proximo_contato) where status <> 'descartado';

drop policy if exists "sdr_oportunidades: admin le" on public.sdr_oportunidades;
drop policy if exists "sdr_oportunidades: admin altera" on public.sdr_oportunidades;
create policy "sdr_oportunidades: sdr le" on public.sdr_oportunidades
  for select to authenticated using ((select privado.tem_permissao('sub_sdr_geral_revenda_acessar')));
create policy "sdr_oportunidades: sdr altera" on public.sdr_oportunidades
  for update to authenticated using ((select privado.tem_permissao('sub_sdr_geral_revenda_acessar')))
  with check ((select privado.tem_permissao('sub_sdr_geral_revenda_acessar')));

create table public.sdr_notas (
  id               uuid primary key default gen_random_uuid(),
  oportunidade_id  uuid references public.sdr_oportunidades (id) on delete cascade,
  cliente_id       text,
  houve_contato    boolean not null default false,
  canal            text,
  situacao         text,
  texto            text,
  proximo_contato  date,
  autor            text,
  autor_email      text,
  criado_em        timestamptz not null default now()
);
create index sdr_notas_cliente_idx on public.sdr_notas (cliente_id, criado_em desc);
create index sdr_notas_oportunidade_idx on public.sdr_notas (oportunidade_id);
alter table public.sdr_notas enable row level security;
alter table public.sdr_notas force row level security;
create policy "sdr_notas: sdr le" on public.sdr_notas
  for select to authenticated using ((select privado.tem_permissao('sub_sdr_geral_revenda_acessar')));
create policy "sdr_notas: sdr grava" on public.sdr_notas
  for insert to authenticated with check ((select privado.tem_permissao('sub_sdr_geral_revenda_acessar')));
revoke all on public.sdr_notas from anon;
grant select, insert on public.sdr_notas to authenticated;
revoke update, delete on public.sdr_notas from authenticated;
