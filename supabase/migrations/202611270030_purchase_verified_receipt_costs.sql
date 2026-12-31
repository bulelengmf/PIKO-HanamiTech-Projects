-- Procurement roles see actual costs by receipt without exposing inventory WAC.
create index receiving_lines_purchase_line_id_idx on piko_private.receiving_lines(purchase_line_id);

create or replace function public.piko_purchases(p_id uuid default null,p_offset integer default 0,p_limit integer default 25) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor piko_private.app_users; result_rows jsonb; total integer;
begin
 actor:=piko_private._s2_actor(array['purchaser','management']);
 if p_offset is null or p_limit is null or p_offset<0 or p_offset>100000 or p_limit<1 or p_limit>100 then raise exception 'INVALID_PAGINATION';end if;
 select count(*)::integer into total from piko_private.purchases p where p_id is null or p.id=p_id;
 select coalesce(jsonb_agg(q.entry order by q.created_at desc,q.id desc),'[]'::jsonb) into result_rows from(
  select p.id,p.created_at,jsonb_build_object('id',p.id,'request_id',p.request_id,'supplier',p.supplier,'reference_no',p.reference_no,
   'notes',p.notes,'created_by',u.display_name,'created_at',p.created_at,'revision',p.revision,
   'status',case when bool_and(pl.received_qty>=pl.ordered_qty or pl.remaining_closed) then 'received'
    when bool_or(pl.received_qty>0) then 'partially_received' else 'processing' end,
   'lines',jsonb_agg(jsonb_build_object('id',pl.id,'request_line_id',pl.request_line_id,'item_id',pl.item_id,'sku',i.sku,'name',i.name,
    'base_unit',pl.base_unit,'ordered_qty',trim_scale(pl.ordered_qty)::text,'received_qty',trim_scale(pl.received_qty)::text,
    'remaining_qty',trim_scale(case when pl.remaining_closed then 0 else greatest(pl.ordered_qty-pl.received_qty,0) end)::text,
    'unit_price',case when pl.unit_price is null then null else trim_scale(pl.unit_price)::text end,
    'received_costs',coalesce((select jsonb_agg(jsonb_build_object('quantity',trim_scale(rl.qty)::text,
      'unit_cost',case when coalesce(vc.new_unit_cost,rl.unit_price) is null then null else trim_scale(coalesce(vc.new_unit_cost,rl.unit_price))::text end,
      'received_at',r.received_at) order by r.received_at,rl.id)
     from piko_private.receiving_lines rl join piko_private.receivings r on r.id=rl.receiving_id
     left join lateral(select c.new_unit_cost from piko_private.valuation_corrections c where c.movement_id=rl.movement_id order by c.version desc limit 1) vc on true
     where rl.purchase_line_id=pl.id),'[]'::jsonb),
    'remaining_closed',pl.remaining_closed,'revision',pl.revision,'closed_reason',pl.closed_reason) order by i.name,pl.id)) entry
  from piko_private.purchases p join piko_private.app_users u on u.user_id=p.created_by
   join piko_private.purchase_lines pl on pl.purchase_id=p.id join piko_private.items i on i.id=pl.item_id
  where p_id is null or p.id=p_id group by p.id,u.display_name order by p.created_at desc,p.id desc limit p_limit offset p_offset)q;
 return jsonb_build_object('rows',result_rows,'total',total);
end $$;
revoke all on function public.piko_purchases(uuid,integer,integer) from public,anon;
grant execute on function public.piko_purchases(uuid,integer,integer) to authenticated;
notify pgrst,'reload schema';
