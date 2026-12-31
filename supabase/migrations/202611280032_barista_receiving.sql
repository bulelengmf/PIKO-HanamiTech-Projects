-- Move the existing atomic receiving operation to Barista; preserve Management oversight.
do $$
declare definition text; old_guard constant text:='actor:=piko_private._s2_actor(array[''purchaser'',''management'']);';
begin
 definition:=pg_get_functiondef('public.piko_post_receiving(uuid,jsonb)'::regprocedure);
 if length(definition)-length(replace(definition,old_guard,''))<>length(old_guard) then
  raise exception 'Expected one purchaser receiving guard in piko_post_receiving';
 end if;
 execute replace(definition,old_guard,'actor:=piko_private._s2_actor(array[''barista'',''management'']);');
end $$;

-- Barista gets operational quantities and receiving history, never procurement costs.
create or replace function public.piko_receivables(p_id uuid default null,p_offset integer default 0,p_limit integer default 25) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor piko_private.app_users; result_rows jsonb; total integer;
begin
 actor:=piko_private._s2_actor(array['barista']);
 if p_offset is null or p_limit is null or p_offset<0 or p_offset>100000 or p_limit<1 or p_limit>100 then raise exception 'INVALID_PAGINATION';end if;
 select count(*)::integer into total from piko_private.purchases p where p_id is null or p.id=p_id;
 select coalesce(jsonb_agg(q.entry order by q.created_at desc,q.id desc),'[]'::jsonb) into result_rows from(
  select p.id,p.created_at,jsonb_build_object('id',p.id,'supplier',p.supplier,'reference_no',p.reference_no,
   'created_by',u.display_name,'created_at',p.created_at,'revision',p.revision,
   'status',case when bool_and(pl.received_qty>=pl.ordered_qty or pl.remaining_closed) then 'received'
    when bool_or(pl.received_qty>0) then 'partially_received' else 'processing' end,
   'lines',jsonb_agg(jsonb_build_object('id',pl.id,'request_line_id',pl.request_line_id,'item_id',pl.item_id,'sku',i.sku,'name',i.name,
    'base_unit',pl.base_unit,'ordered_qty',trim_scale(pl.ordered_qty)::text,'received_qty',trim_scale(pl.received_qty)::text,
    'remaining_qty',trim_scale(case when pl.remaining_closed then 0 else greatest(pl.ordered_qty-pl.received_qty,0) end)::text,
    'receipts',coalesce((select jsonb_agg(jsonb_build_object('quantity',trim_scale(rl.qty)::text,'received_at',r.received_at,
      'received_by',receiver.display_name) order by r.received_at,rl.id)
     from piko_private.receiving_lines rl join piko_private.receivings r on r.id=rl.receiving_id
     join piko_private.app_users receiver on receiver.user_id=r.received_by where rl.purchase_line_id=pl.id),'[]'::jsonb),
    'remaining_closed',pl.remaining_closed,'revision',pl.revision) order by i.name,pl.id)) entry
  from piko_private.purchases p join piko_private.app_users u on u.user_id=p.created_by
   join piko_private.purchase_lines pl on pl.purchase_id=p.id join piko_private.items i on i.id=pl.item_id
  where p_id is null or p.id=p_id group by p.id,u.display_name order by p.created_at desc,p.id desc limit p_limit offset p_offset)q;
 return jsonb_build_object('rows',result_rows,'total',total);
end $$;
revoke all on function public.piko_receivables(uuid,integer,integer) from public,anon;
grant execute on function public.piko_receivables(uuid,integer,integer) to authenticated;
notify pgrst,'reload schema';
