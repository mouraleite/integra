-- 24/12/2026: uma regra permissiva por ação (aviso "multiple permissive policies" do Supabase). O acesso não muda:
--  * tabelas com "grava" (ALL) + "lê" (SELECT): a leitura passa a ser "lê OU grava"; "grava" vira inclui/altera/exclui
--    com as mesmas condições (inclui usa o WITH CHECK, ou o USING quando não há WITH CHECK, como no ALL).
--  * reneg_liberacao: as duas regras de UPDATE (admin, para authenticated; gestor, para public) viram uma só, para
--    public, com USING e WITH CHECK combinados com OU. Para anon nada muda: eh_admin() e usuario_ativo() são falsos.
-- Cópia anterior: configuracoes 'claude/backup_rls_duplicadas/2026-12-24'.
do $$
declare g record; l record; r text; a record; b record;
begin
  for g in select p.* from pg_policies p
           where p.schemaname='public' and p.permissive='PERMISSIVE' and p.cmd='ALL'
             and exists (select 1 from pg_policies q where q.schemaname='public' and q.tablename=p.tablename and q.permissive='PERMISSIVE' and q.cmd='SELECT' and q.roles=p.roles)
  loop
    select * into l from pg_policies q where q.schemaname='public' and q.tablename=g.tablename and q.permissive='PERMISSIVE' and q.cmd='SELECT' and q.roles=g.roles;
    if g.qual is null or l.qual is null then raise exception 'regra sem USING em %', g.tablename; end if;
    r := array_to_string(array(select quote_ident(x) from unnest(g.roles) x), ', ');
    execute format('alter policy %I on public.%I using ((%s) or (%s))', l.policyname, l.tablename, l.qual, g.qual);
    execute format('drop policy %I on public.%I', g.policyname, g.tablename);
    execute format('create policy %I on public.%I as permissive for insert to %s with check (%s)', g.policyname || ' (inclui)', g.tablename, r, coalesce(g.with_check, g.qual));
    execute format('create policy %I on public.%I as permissive for update to %s using (%s)%s', g.policyname || ' (altera)', g.tablename, r, g.qual,
                   case when g.with_check is null then '' else ' with check (' || g.with_check || ')' end);
    execute format('create policy %I on public.%I as permissive for delete to %s using (%s)', g.policyname || ' (exclui)', g.tablename, r, g.qual);
  end loop;
  select * into a from pg_policies where schemaname='public' and tablename='reneg_liberacao' and policyname='reneg_liberacao: admin decide' and cmd='UPDATE' and permissive='PERMISSIVE';
  select * into b from pg_policies where schemaname='public' and tablename='reneg_liberacao' and policyname='reneg_liberacao: gestor do pedido decide' and cmd='UPDATE' and permissive='PERMISSIVE';
  if a.policyname is not null and b.policyname is not null then
    execute 'drop policy "reneg_liberacao: admin decide" on public.reneg_liberacao';
    execute 'drop policy "reneg_liberacao: gestor do pedido decide" on public.reneg_liberacao';
    execute format('create policy %I on public.reneg_liberacao as permissive for update to public using ((%s) or (%s)) with check ((%s) or (%s))',
                   'reneg_liberacao: admin ou gestor do pedido decide', a.qual, b.qual, coalesce(a.with_check, a.qual), coalesce(b.with_check, b.qual));
  end if;
end $$;
