-- 13/12/2026: ADMINISTRADOR PRINCIPAL tem os mesmos acessos do ADMINISTRADOR (regras de acesso das tabelas).
create or replace function privado.eh_admin()
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  select coalesce(privado.perfil_atual() in ('ADMINISTRADOR', 'ADMINISTRADOR PRINCIPAL'), false);
$function$;
