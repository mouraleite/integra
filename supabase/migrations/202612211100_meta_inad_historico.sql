-- 21/12/2026: Projeção da Meta de inadimplência 2026 (js/cobranca/meta-projecao.js).
-- Função só de leitura sobre o histórico diário de inadimplentes (sienge_defaulters_history, linhas tipo 'bloco').
-- Devolve, sem nome nem CPF:
--   taxas: por faixa de atraso (e sub judice), a fatia de títulos que ainda estava em atraso de 31+ dias
--          p_janela (±1) dias depois;
--   saidas: por título, os dias de atraso em que cada atraso anterior foi pago (PMP do título).
-- Sem a empresa 3 (Terra do Araçari). Só o servidor (service_role) executa.
create or replace function public.calcular_meta_inad_historico(p_ate date, p_dias integer default 150, p_janela integer default 15)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with it as materialized (
    select h.date d, (x->>'id') bill, (x->>'daysDelay')::int dd, coalesce(x->>'subjudice', 'N') = 'S' sj
    from public.sienge_defaulters_history h, jsonb_array_elements(h.data) x
    where h.tipo = 'bloco' and h.date between p_ate - p_dias and p_ate and (x->>'companyId') <> '3'
  ),
  dias as materialized (select d, lead(d) over (order by d) dn from (select distinct d from it) z),
  par as materialized (
    select a.d d1, min(b.d) d2 from dias a join dias b on b.d between a.d + (p_janela - 1) and a.d + (p_janela + 1) group by a.d
  ),
  res as (
    select i.dd, i.sj, case when coalesce(j.dd, 0) >= 31 then 1 else 0 end fica
    from it i join par p on p.d1 = i.d left join it j on j.d = p.d2 and j.bill = i.bill
    where i.dd >= 16
  ),
  fx as (
    select case when dd <= 20 then 'a16-20' when dd <= 25 then 'a21-25' when dd <= 30 then 'a26-30'
                when dd <= 60 then 'b31-60' when dd <= 90 then 'c61-90' when dd <= 120 then 'd91-120' else 'e120+' end faixa,
           sj, count(*) n, avg(fica) fica
    from res group by 1, 2
  ),
  seq as (
    select i.*, lead(i.d) over (partition by bill order by i.d) nd, lead(i.dd) over (partition by bill order by i.d) ndd from it i
  ),
  saidas as (
    select s.bill, s.dd from seq s join dias g on g.d = s.d
    where g.dn is not null and (s.nd is null or s.nd <> g.dn) and (s.nd is null or s.ndd < s.dd + (s.nd - s.d) - 1)
  )
  select jsonb_build_object(
    'ate', p_ate, 'dias', (select count(*) from dias),
    'taxas', coalesce((select jsonb_object_agg(faixa, round(fica::numeric, 4)) from fx where not sj), '{}'::jsonb),
    'taxasSj', coalesce((select jsonb_object_agg(faixa, round(fica::numeric, 4)) from fx where sj), '{}'::jsonb),
    'amostra', coalesce((select jsonb_object_agg(faixa || case when sj then '_sj' else '' end, n) from fx), '{}'::jsonb),
    'saidas', coalesce((select jsonb_object_agg(bill, l) from (select bill, jsonb_agg(dd) l from saidas group by bill) z), '{}'::jsonb)
  );
$$;

revoke all on function public.calcular_meta_inad_historico(date, integer, integer) from public, anon, authenticated;
grant execute on function public.calcular_meta_inad_historico(date, integer, integer) to service_role;
