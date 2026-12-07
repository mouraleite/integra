-- RAO (Relatório de Acompanhamento de Obra), Engenharia › RAO da obra (07/12/2026).
-- Um registro por obra e mês do RAO (a aba mais recente do arquivo): id = "<obra>|<AAAA-MM>".
-- dados = { meses: ["AAAA-MM"...], anterior: {...}, economico: {lb0,sienge,realizado,projetado,total},
--           financeiro: {...}, fisico: {...} }. O arquivo original fica no bucket arquivos (arquivo_path).
create table public.engenharia_rao (
  id            text primary key,
  obra_cc       text not null,
  obra_nome     text,
  empresa_id    text,
  ref_mes       text not null,
  aba           text,
  arquivo_nome  text,
  arquivo_path  text,
  dados         jsonb not null default '{}'::jsonb,
  enviado_por   text,
  extra         jsonb not null default '{}'::jsonb,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index engenharia_rao_obra_idx on public.engenharia_rao (obra_cc, ref_mes desc);
create index engenharia_rao_empresa_idx on public.engenharia_rao (empresa_id);
create trigger engenharia_rao_atualizado_em before update on public.engenharia_rao
  for each row execute function privado.tocar_atualizado_em();
alter table public.engenharia_rao enable row level security;
create policy "engenharia_rao: ativos leem" on public.engenharia_rao
  for select to authenticated using ((select privado.usuario_ativo()));
create policy "engenharia_rao: editar grava" on public.engenharia_rao
  for all to authenticated
  using ((select privado.tem_permissao('sub_eng_geral_rao_editar')))
  with check ((select privado.tem_permissao('sub_eng_geral_rao_editar')));
revoke all on public.engenharia_rao from anon;
