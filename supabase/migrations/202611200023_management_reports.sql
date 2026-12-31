-- Read-only reporting. Corrections replay a new valuation generation; select only the current one.
create function public.piko_management_reports(
 p_report text,p_start date,p_end date,p_offset integer default 0,p_limit integer default 25,
 p_actor uuid default null,p_action text default null
) returns jsonb
language plpgsql stable security definer set search_path='' set timezone='UTC' as $$
declare from_time timestamptz; until_time timestamptz; output jsonb;
begin
 perform piko_private._s2_actor(array['management']);
 if p_report is null or p_report not in ('stock','purchases','consumption','waste','variance','audit')
  or p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end)
  or p_start<date '2000-01-01' or p_end>date '2100-12-31' or p_end<p_start or p_end-p_start>365
  or p_offset is null or p_offset<0 or p_offset>100000 or p_limit is null or p_limit<1 or p_limit>100
  or (p_report<>'audit' and (p_actor is not null or p_action is not null))
  or (p_action is not null and p_action!~'^[A-Z][A-Z0-9_]{0,79}$') then raise exception 'INVALID_REPORT'; end if;
 from_time:=p_start::timestamp at time zone 'Asia/Makassar';
 until_time:=(p_end+1)::timestamp at time zone 'Asia/Makassar';

 if p_report='audit' then
  with entries as materialized (
   select a.id,a.actor_id,u.display_name actor,a.action kind,a.occurred_at,a.entity_id source_id,
    -- Only reasons are exposed; generic metadata can contain employee identity or other private fields.
    coalesce(a.metadata->>'reason',a.metadata->>'note') reason
   from piko_private.audit_events a left join piko_private.app_users u on u.user_id=a.actor_id
   where a.occurred_at>=from_time and a.occurred_at<until_time
    and (p_actor is null or a.actor_id=p_actor) and (p_action is null or a.action=p_action)
  ), page as (
   select * from entries order by occurred_at desc,id desc offset p_offset limit p_limit
  ) select jsonb_build_object('report',p_report,'start',p_start,'end',p_end,'updated_at',statement_timestamp(),
   'total',(select count(*) from entries),
   'summary',jsonb_build_object('known_value','0','missing_cost_count',0,'ordered_known_value','0','received_known_value','0'),
   'rows',coalesce((select jsonb_agg(jsonb_build_object('id',id,'item_id',null,'name',kind,'base_unit',null,
    'quantity',null,'value',null,'kind',kind,'occurred_at',occurred_at,'actor',actor,'actor_id',actor_id,'source_id',source_id,'reason',reason)
    order by occurred_at desc,id desc) from page),'[]'::jsonb)) into output;
  return output;
 end if;

 with current_values as materialized (
  select e.* from piko_private.valuation_events e
  join piko_private.stock_balances b on b.item_id=e.item_id and b.valuation_generation=e.generation
 ), stock_at_end as (
  select distinct on(e.item_id) e.* from current_values e
  where e.posted_at<until_time order by e.item_id,e.sequence desc
 ), entries as materialized (
  select i.id,i.id item_id,i.name,i.base_unit,e.quantity_after quantity,e.value_after value,
   'STOCK'::text kind,e.posted_at occurred_at,null::text actor,null::uuid actor_id,i.id source_id,null::text reason
  from stock_at_end e join piko_private.items i on i.id=e.item_id where p_report='stock'
  union all
  select l.id,l.item_id,i.name,l.base_unit,l.ordered_qty,l.ordered_qty*l.unit_price,
   'ORDERED',p.created_at,u.display_name,p.created_by,p.id,null::text
  from piko_private.purchase_lines l join piko_private.purchases p on p.id=l.purchase_id
  join piko_private.items i on i.id=l.item_id left join piko_private.app_users u on u.user_id=p.created_by
  join piko_private.posting_operations o on o.id=p.operation_id and o.result is not null
  where p_report='purchases' and p.created_at>=from_time and p.created_at<until_time
  union all
  select l.id,l.item_id,i.name,l.base_unit,l.qty,
   l.qty*coalesce((select c.new_unit_cost from piko_private.valuation_corrections c where c.movement_id=l.movement_id order by c.version desc limit 1),l.unit_price),
   'RECEIVED',r.received_at,u.display_name,r.received_by,r.purchase_id,null::text
  from piko_private.receiving_lines l join piko_private.receivings r on r.id=l.receiving_id
  join piko_private.items i on i.id=l.item_id left join piko_private.app_users u on u.user_id=r.received_by
  join piko_private.posting_operations o on o.id=r.operation_id and o.result is not null
  where p_report='purchases' and r.received_at>=from_time and r.received_at<until_time
  union all
  select m.id,m.item_id,i.name,i.base_unit,-m.delta_base_qty,-e.delta_value,
   m.movement_type,m.posted_at,u.display_name,m.posted_by,m.id,concat_ws(' · ',usage.reason,usage.note)
  from piko_private.inventory_movements m join piko_private.items i on i.id=m.item_id
  left join current_values e on e.movement_id=m.id left join piko_private.manual_usages usage on usage.movement_id=m.id
  left join piko_private.app_users u on u.user_id=m.posted_by
  join piko_private.posting_operations o on o.id=m.operation_id and o.result is not null
  where m.posted_at>=from_time and m.posted_at<until_time
   and ((p_report='consumption' and m.movement_type in ('NON_SALE_USAGE','SALE_FALLBACK','CSV_SALE'))
     or (p_report='waste' and m.movement_type='WASTE'))
  union all
  select l.id,l.item_id,i.name,l.base_unit,l.physical_qty-l.system_qty_snapshot,
   case when l.physical_qty=l.system_qty_snapshot then 0 else e.delta_value end,
   'COUNT_VARIANCE',c.posted_at,u.display_name,o.actor_id,c.id,null::text
  from piko_private.stock_count_lines l join piko_private.stock_counts c on c.id=l.count_id
  join piko_private.items i on i.id=l.item_id left join current_values e on e.movement_id=l.adjustment_movement_id
  join piko_private.posting_operations o on o.id=c.posting_operation_id and o.result is not null
  left join piko_private.app_users u on u.user_id=o.actor_id
  where p_report='variance' and c.status='posted' and c.posted_at>=from_time and c.posted_at<until_time
 ), page as (
  select * from entries order by occurred_at desc,id desc offset p_offset limit p_limit
 ) select jsonb_build_object('report',p_report,'start',p_start,'end',p_end,'updated_at',statement_timestamp(),
  'total',(select count(*) from entries),
  'summary',(select jsonb_build_object(
   'known_value',case when p_report='purchases' then null else trim_scale(coalesce(sum(value),0))::text end,
   'missing_cost_count',count(*) filter(where value is null),
   'ordered_known_value',trim_scale(coalesce(sum(value) filter(where kind='ORDERED'),0))::text,
   'received_known_value',trim_scale(coalesce(sum(value) filter(where kind='RECEIVED'),0))::text) from entries),
  'item_totals',case when p_report in ('consumption','waste','variance') then coalesce((select jsonb_agg(jsonb_build_object(
   'item_id',g.item_id,'name',g.name,'base_unit',g.base_unit,'quantity',trim_scale(g.quantity)::text,
   'known_value',trim_scale(g.known_value)::text,'missing_cost_count',g.missing_cost_count) order by g.name,g.item_id)
   from (select e.item_id,e.name,e.base_unit,sum(e.quantity) quantity,coalesce(sum(e.value),0) known_value,
    count(*) filter(where e.value is null) missing_cost_count from entries e
    where e.item_id in(select p.item_id from page p) group by e.item_id,e.name,e.base_unit) g),'[]'::jsonb) else '[]'::jsonb end,
  'rows',coalesce((select jsonb_agg(jsonb_build_object('id',id,'item_id',item_id,'name',name,'base_unit',base_unit,
   'quantity',case when quantity is null then null else trim_scale(quantity)::text end,
   'value',case when value is null then null else trim_scale(value)::text end,
   'kind',kind,'occurred_at',occurred_at,'actor',actor,'actor_id',actor_id,'source_id',source_id,'reason',reason)
   order by occurred_at desc,id desc) from page),'[]'::jsonb)) into output;
 return output;
end $$;
revoke all on function public.piko_management_reports(text,date,date,integer,integer,uuid,text) from public,anon;
grant execute on function public.piko_management_reports(text,date,date,integer,integer,uuid,text) to authenticated;
notify pgrst,'reload schema';
