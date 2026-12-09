-- Portal do parceiro › Biblioteca (09/12/2026). Uso interno nesta etapa: o login externo do parceiro vem depois.
-- Cada parceria/sociedade (public.parcerias) tem as mesmas 7 pastas. Documento nunca é apagado nem substituído:
-- correção sai como nova versão (mesma chave_doc, versao + 1). O PDF fica no bucket privado "arquivos",
-- em portal-parceiro/<parceria_id>/<pasta>/<arquivo_nome>.
-- Quem publica: a área dona da pasta, pela chave sub_parc_portal_pub_<area>_editar.
create table public.portal_documentos (
  id            text primary key,
  parceria_id   text not null,
  pasta         text not null,
  area          text not null,
  documento     text not null,
  competencia   text,
  versao        integer not null default 1,
  chave_doc     text not null,
  visibilidade  text not null default 'comum',
  socio_id      text,
  socio_nome    text,
  arquivo_nome  text not null,
  arquivo_path  text not null,
  tamanho       bigint,
  publicado_por text,
  publicado_em  timestamptz not null default now(),
  observacao    text,
  extra         jsonb not null default '{}'::jsonb,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint portal_documentos_pasta_area check (
    (pasta = '01' and area = 'novos_negocios') or (pasta = '02' and area = 'projetos')
    or (pasta in ('03', '04') and area = 'comercial') or (pasta = '05' and area = 'financeiro')
    or (pasta = '06' and area = 'engenharia') or (pasta = '07' and area = 'gerente')
  ),
  constraint portal_documentos_visibilidade check (
    visibilidade = 'comum' or (visibilidade = 'individual' and coalesce(socio_id, '') <> '')
  ),
  constraint portal_documentos_competencia check (competencia is null or competencia ~ '^[0-9]{4}-[0-9]{2}$'),
  constraint portal_documentos_versao unique (chave_doc, versao)
);
create index portal_documentos_parceria_idx on public.portal_documentos (parceria_id, pasta);
create index portal_documentos_chave_idx on public.portal_documentos (chave_doc, versao desc);
create trigger portal_documentos_atualizado_em before update on public.portal_documentos
  for each row execute function privado.tocar_atualizado_em();
alter table public.portal_documentos enable row level security;
create policy "portal_documentos: ler" on public.portal_documentos
  for select to authenticated using (
    (select privado.fin_pode_ver('sub_parc_portal_biblioteca'))
    or (select privado.tem_permissao('sub_parc_portal_pub_' || area || '_editar'))
  );
create policy "portal_documentos: publicar" on public.portal_documentos
  for insert to authenticated
  with check ((select privado.tem_permissao('sub_parc_portal_pub_' || area || '_editar')));
revoke all on public.portal_documentos from anon;
