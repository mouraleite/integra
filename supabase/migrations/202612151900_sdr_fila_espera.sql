-- 15/12/2026: SDR › Fila de espera. Cliente do Sienge que quer um lote (empreendimentos e/ou raio a partir da cidade dele);
-- quando um lote volta a ficar Disponível, o batimento do estoque grava um aviso em sdr_fila_alertas.
-- Quem vê e mexe: administrador ou quem tem a permissão da tela (sub_sdr_geral_fila_acessar). Nada é apagado.

create table public.sdr_fila_espera (
  id               uuid primary key default gen_random_uuid(),
  cliente_id       text not null,
  cliente_nome     text,
  cliente_doc      text,
  cidade           text,
  uf               text,
  pedido_em        date not null default current_date,
  ate              date,
  empreendimentos  text[] not null default '{}',
  raio_km          integer check (raio_km is null or raio_km between 1 and 500),
  obs              text,
  status           text not null default 'ativo' check (status in ('ativo', 'atendido', 'removido')),
  criado_por       text,
  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz
);
create index sdr_fila_espera_status_idx on public.sdr_fila_espera (status, ate);
create index sdr_fila_espera_cliente_idx on public.sdr_fila_espera (cliente_id);
alter table public.sdr_fila_espera enable row level security;
alter table public.sdr_fila_espera force row level security;
create policy "sdr_fila_espera: sdr le" on public.sdr_fila_espera
  for select to authenticated using ((select privado.tem_permissao('sub_sdr_geral_fila_acessar')));
create policy "sdr_fila_espera: sdr grava" on public.sdr_fila_espera
  for insert to authenticated with check ((select privado.tem_permissao('sub_sdr_geral_fila_acessar')));
create policy "sdr_fila_espera: sdr altera" on public.sdr_fila_espera
  for update to authenticated using ((select privado.tem_permissao('sub_sdr_geral_fila_acessar')))
  with check ((select privado.tem_permissao('sub_sdr_geral_fila_acessar')));
-- O Supabase dá todos os privilégios por padrão (inclusive TRUNCATE, que ignora o RLS): tira tudo e concede só o necessário.
revoke all on public.sdr_fila_espera from anon, authenticated;
grant select, insert, update on public.sdr_fila_espera to authenticated;

create table public.sdr_fila_alertas (
  id             uuid primary key default gen_random_uuid(),
  fila_id        uuid not null references public.sdr_fila_espera (id) on delete cascade,
  unidade        text not null,
  enterprise_id  text,
  empreendimento text,
  lote           text,
  km             numeric,
  status         text not null default 'pendente' check (status in ('pendente', 'visto', 'contatado', 'descartado')),
  visto_por      text,
  visto_em       timestamptz,
  decidido_por   text,
  decidido_em    timestamptz,
  criado_em      timestamptz not null default now(),
  unique (fila_id, unidade)
);
create index sdr_fila_alertas_status_idx on public.sdr_fila_alertas (status, criado_em);
alter table public.sdr_fila_alertas enable row level security;
alter table public.sdr_fila_alertas force row level security;
create policy "sdr_fila_alertas: sdr le" on public.sdr_fila_alertas
  for select to authenticated using ((select privado.tem_permissao('sub_sdr_geral_fila_acessar')));
create policy "sdr_fila_alertas: sdr altera" on public.sdr_fila_alertas
  for update to authenticated using ((select privado.tem_permissao('sub_sdr_geral_fila_acessar')))
  with check ((select privado.tem_permissao('sub_sdr_geral_fila_acessar')));
revoke all on public.sdr_fila_alertas from anon, authenticated;
grant select on public.sdr_fila_alertas to authenticated;
grant update (status, visto_por, visto_em, decidido_por, decidido_em) on public.sdr_fila_alertas to authenticated;
