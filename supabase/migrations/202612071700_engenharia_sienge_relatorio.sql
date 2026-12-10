-- Engenharia › Custo da obra (07/12/2026): relatórios do Sienge enviados por obra e mês.
-- tipo: idd (desembolso), idt (tendência), titulos (títulos a pagar / caução). id = "<obra>|<AAAA-MM>|<tipo>".
-- O arquivo original fica no bucket arquivos (arquivo_path). dados fica nulo até o leitor de cada relatório existir.
create table public.engenharia_sienge_relatorio (
  id            text primary key,
  obra_cc       text not null,
  obra_nome     text,
  empresa_id    text,
  ref_mes       text not null,
  tipo          text not null check (tipo in ('idd', 'idt', 'titulos')),
  arquivo_nome  text,
  arquivo_path  text,
  dados         jsonb,
  enviado_por   text,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index engenharia_sienge_relatorio_obra_idx on public.engenharia_sienge_relatorio (obra_cc, ref_mes desc);
create trigger engenharia_sienge_relatorio_atualizado_em before update on public.engenharia_sienge_relatorio
  for each row execute function privado.tocar_atualizado_em();
alter table public.engenharia_sienge_relatorio enable row level security;
create policy "engenharia_sienge_relatorio: ativos leem" on public.engenharia_sienge_relatorio
  for select to authenticated using ((select privado.usuario_ativo()));
create policy "engenharia_sienge_relatorio: editar grava" on public.engenharia_sienge_relatorio
  for all to authenticated
  using ((select privado.tem_permissao('sub_eng_geral_rao_editar')) or (select privado.tem_permissao('sub_eng_geral_custo_obra_editar')))
  with check ((select privado.tem_permissao('sub_eng_geral_rao_editar')) or (select privado.tem_permissao('sub_eng_geral_custo_obra_editar')));
revoke all on public.engenharia_sienge_relatorio from anon;

-- O RAO agora também é enviado por quem edita o Custo da obra.
drop policy "engenharia_rao: editar grava" on public.engenharia_rao;
create policy "engenharia_rao: editar grava" on public.engenharia_rao
  for all to authenticated
  using ((select privado.tem_permissao('sub_eng_geral_rao_editar')) or (select privado.tem_permissao('sub_eng_geral_custo_obra_editar')))
  with check ((select privado.tem_permissao('sub_eng_geral_rao_editar')) or (select privado.tem_permissao('sub_eng_geral_custo_obra_editar')));
