-- Verified missing receipt costs are append-only; physical movements are never rewritten.
alter table piko_private.stock_balances add column valuation_revision bigint not null default 1 check(valuation_revision>0);

create function public.piko_valuation_recoveries(p_offset integer default 0,p_limit integer default 50) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor piko_private.app_users; result_rows jsonb; total integer;
begin
 actor:=piko_private._s2_actor(array['management']);
 if p_offset is null or p_limit is null or p_offset<0 or p_offset>100000 or p_limit<1 or p_limit>100 then raise exception 'INVALID_PAGINATION'; end if;
 select count(*)::integer into total from piko_private.inventory_movements m
  join piko_private.movement_order mo on mo.movement_id=m.id
  join piko_private.items i on i.id=m.item_id
  join piko_private.stock_balances b on b.item_id=m.item_id
  where m.movement_type='RECEIVING'
   and coalesce((select c.new_unit_cost from piko_private.valuation_corrections c where c.movement_id=m.id order by c.version desc limit 1),
    (select rl.unit_price from piko_private.receiving_lines rl where rl.movement_id=m.id)) is null;
 select coalesce(jsonb_agg(q.entry order by q.posted_at,q.movement_id),'[]'::jsonb) into result_rows from(
   select m.id movement_id,m.posted_at,jsonb_build_object('movement_id',m.id,'item_id',i.id,'sku',i.sku,'name',i.name,
    'base_unit',i.base_unit,'quantity',trim_scale(m.delta_base_qty)::text,'posted_at',m.posted_at,
    'valuation_revision',b.valuation_revision,'cost_is_complete',b.cost_is_complete,
    'supplier',p.supplier,'purchase_id',p.id) entry
   from piko_private.inventory_movements m join piko_private.movement_order mo on mo.movement_id=m.id
   join piko_private.items i on i.id=m.item_id join piko_private.stock_balances b on b.item_id=m.item_id
   left join piko_private.receiving_lines rl on rl.movement_id=m.id
   left join piko_private.receivings r on r.id=rl.receiving_id
   left join piko_private.purchases p on p.id=r.purchase_id
   where m.movement_type='RECEIVING'
    and coalesce((select c.new_unit_cost from piko_private.valuation_corrections c where c.movement_id=m.id order by c.version desc limit 1),rl.unit_price) is null
   order by m.posted_at,m.id limit p_limit offset p_offset
 ) q;
 return jsonb_build_object('rows',result_rows,'total',total);
end $$;

create function public.piko_correct_valuation(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
#variable_conflict use_variable
declare actor piko_private.app_users; movement_id uuid; item_id uuid; expected_revision bigint; unit_cost numeric; reason text;
 canonical jsonb; claim jsonb; operation uuid; balance piko_private.stock_balances; gen bigint;
 rec record; current_qty numeric:=0; next_qty numeric; current_value numeric; next_value numeric;
 basis_qty numeric; basis_value numeric; avg_cost numeric; complete boolean:=false; delta_value numeric;
 price numeric; cumulative_before numeric; cumulative_after numeric; output jsonb; sequence_no bigint;
 trim_chars constant text:=E' \t\n\r\f'||chr(11)||U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
begin
 actor:=piko_private._s2_actor(array['management']);
 if p_key is null or jsonb_typeof(p_payload) is distinct from 'object'
  or exists(select 1 from jsonb_object_keys(p_payload) f(name) where name not in ('movement_id','revision','new_unit_cost','reason'))
  or jsonb_typeof(p_payload->'movement_id') is distinct from 'string'
  or jsonb_typeof(p_payload->'revision') is distinct from 'number'
  or jsonb_typeof(p_payload->'new_unit_cost') is distinct from 'string'
  or jsonb_typeof(p_payload->'reason') is distinct from 'string'
  or p_payload->>'movement_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  or p_payload->>'revision' !~ '^[1-9][0-9]{0,15}$' then raise exception 'INVALID_VALUATION_CORRECTION'; end if;
 movement_id:=(p_payload->>'movement_id')::uuid; expected_revision:=(p_payload->>'revision')::bigint;
 unit_cost:=piko_private._s2_cost(btrim(p_payload->>'new_unit_cost',trim_chars));
 reason:=nullif(btrim(p_payload->>'reason',trim_chars),'');
 if unit_cost is null or reason is null or length(reason)>2000 or octet_length(p_payload::text)>65536 then raise exception 'VALUATION_REASON_AND_COST_REQUIRED'; end if;
 canonical:=jsonb_build_object('movement_id',movement_id,'revision',expected_revision,'new_unit_cost',trim_scale(unit_cost)::text,'reason',reason);
 claim:=piko_private._s2_claim('valuation',p_key,canonical); if (claim->>'replay')::boolean then return claim->'result'; end if;
 operation:=(claim->>'id')::uuid;
 select m.item_id into item_id from piko_private.inventory_movements m where m.id=movement_id and m.movement_type='RECEIVING';
 if not found then raise exception 'RECEIVING_MOVEMENT_REQUIRED'; end if;
 perform 1 from piko_private.items i where i.id=item_id for update;
 select * into balance from piko_private.stock_balances b where b.item_id=item_id for update;
 if not found then raise exception 'OPENING_REQUIRED'; end if;
 if balance.valuation_revision<>expected_revision then raise exception 'VALUATION_REVISION_CONFLICT'; end if;
 insert into piko_private.valuation_corrections(operation_id,item_id,movement_id,new_unit_cost,reason,verified_by)
  values(operation,item_id,movement_id,unit_cost,reason,actor.user_id);
 gen:=balance.valuation_generation+1;
 for rec in
  select m.id,m.operation_id,m.movement_type,m.delta_base_qty,m.posted_by,m.posted_at,mo.sequence,
   coalesce((select c.new_unit_cost from piko_private.valuation_corrections c where c.movement_id=m.id order by c.version desc limit 1),rl.unit_price) unit_price
  from piko_private.inventory_movements m join piko_private.movement_order mo on mo.movement_id=m.id
  left join piko_private.receiving_lines rl on rl.movement_id=m.id
  where m.item_id=item_id order by mo.sequence
 loop
  sequence_no:=rec.sequence; delta_value:=null; next_value:=null; avg_cost:=null; price:=rec.unit_price;
  if rec.movement_type='OPENING_BALANCE' then
   next_qty:=rec.delta_base_qty; complete:=false; basis_qty:=null; basis_value:=null;
  elsif rec.movement_type='RECEIVING' then
   next_qty:=current_qty+rec.delta_base_qty;
   if price is not null and (complete or current_qty=0) then
    complete:=true; delta_value:=rec.delta_base_qty*price;
    next_value:=case when current_qty=0 then 0 else current_value end+delta_value;
    basis_qty:=next_qty; basis_value:=next_value; avg_cost:=piko_private._s2_wac(basis_value,basis_qty);
   else
    complete:=false; basis_qty:=null; basis_value:=null; next_value:=null; avg_cost:=null; delta_value:=null;
   end if;
  else
   next_qty:=current_qty+rec.delta_base_qty;
   if next_qty<0 then raise exception 'VALUATION_REPLAY_NEGATIVE_STOCK'; end if;
   if complete then
    cumulative_before:=piko_private._s2_allocate_cost(basis_value,basis_qty,basis_qty-current_qty);
    cumulative_after:=piko_private._s2_allocate_cost(basis_value,basis_qty,basis_qty-next_qty);
    delta_value:=cumulative_before-cumulative_after;
    next_value:=basis_value-cumulative_after;
    if next_qty=0 then next_value:=0; avg_cost:=null; basis_qty:=0; basis_value:=0;
    else avg_cost:=piko_private._s2_wac(basis_value,basis_qty); end if;
   end if;
  end if;
  insert into piko_private.valuation_events(item_id,movement_id,operation_id,generation,sequence,delta_value,quantity_after,value_after,avg_after,cost_is_complete,posted_by,posted_at)
   values(item_id,rec.id,rec.operation_id,gen,sequence_no,delta_value,next_qty,next_value,avg_cost,complete,rec.posted_by,rec.posted_at);
  current_qty:=next_qty; current_value:=next_value;
 end loop;
 if current_qty<>balance.qty_base then raise exception 'VALUATION_REPLAY_BALANCE_MISMATCH'; end if;
 update piko_private.stock_balances b set valuation_generation=gen,valuation_revision=b.valuation_revision+1,
  inventory_value=current_value,avg_cost=avg_cost,cost_is_complete=complete,basis_qty=basis_qty,basis_value=basis_value
  where b.item_id=item_id;
 insert into piko_private.audit_events(actor_id,action,entity_id,operation_id,metadata)
  values(actor.user_id,'VALUATION_COST_VERIFIED',movement_id,operation,jsonb_build_object('itemId',item_id,'movementId',movement_id,
   'newUnitCost',trim_scale(unit_cost)::text,'reason',reason,'generation',gen,'valuationRevision',balance.valuation_revision+1));
 output:=jsonb_build_object('movementId',movement_id,'itemId',item_id,'generation',gen,'valuationRevision',balance.valuation_revision+1,
  'costIsComplete',complete,'inventoryValue',current_value,'averageCost',avg_cost,'committedAt',now());
 return piko_private._s2_complete(operation,output);
end $$;

revoke all on function public.piko_valuation_recoveries(integer,integer),public.piko_correct_valuation(uuid,jsonb) from public,anon;
grant execute on function public.piko_valuation_recoveries(integer,integer),public.piko_correct_valuation(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
