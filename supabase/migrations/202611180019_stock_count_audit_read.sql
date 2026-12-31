-- Count-specific audit read; exact stored events, no arbitrary metadata or secrets.
create function public.piko_count_audit(p_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_count piko_private.stock_counts;
begin
 perform piko_private._s2_actor(array['management']);
 select * into v_count from piko_private.stock_counts c where c.id=p_id;
 if not found then raise exception 'NOT_FOUND'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'actor',u.display_name,'action',a.action,
  'entity_id',a.entity_id,'operation_id',a.operation_id,'occurred_at',a.occurred_at,
  'item_id',a.metadata->>'itemId','quantity',a.metadata->>'quantity')
  order by a.occurred_at,case when a.action='STOCK_POSTED' then 0 else 1 end,a.id)
  from piko_private.audit_events a left join piko_private.app_users u on u.user_id=a.actor_id
  where a.entity_id=p_id or (v_count.posting_operation_id is not null and a.operation_id=v_count.posting_operation_id)),'[]'::jsonb);
end $$;
revoke all on function public.piko_count_audit(uuid) from public,anon;
grant execute on function public.piko_count_audit(uuid) to authenticated;
notify pgrst,'reload schema';
