-- Stock count adds guarded transitions and reuses the existing atomic physical/valuation posting helper.
alter table piko_private.posting_operations drop constraint posting_operations_kind_check;
alter table piko_private.posting_operations add constraint posting_operations_kind_check
 check (kind in ('opening','usage','request','decision','purchase','receiving','approval','valuation','cancel','count'));
alter table piko_private.inventory_movements drop constraint inventory_movements_type_quantity_check;
alter table piko_private.inventory_movements add constraint inventory_movements_type_quantity_check check (
 (movement_type='OPENING_BALANCE' and delta_base_qty>=0 and delta_base_qty<1000000000000)
 or (movement_type in ('RECEIVING','COUNT_POSITIVE') and delta_base_qty>0 and delta_base_qty<1000000000000)
 or (movement_type in ('NON_SALE_USAGE','WASTE','SALE_FALLBACK','CSV_SALE','COUNT_NEGATIVE') and delta_base_qty<0 and delta_base_qty> -1000000000000));
create or replace function piko_private._s2_claim(kind text,key uuid,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor piko_private.app_users; fingerprint text; operation uuid; prior piko_private.posting_operations;
begin
 actor:=piko_private.actor(false);
 if kind is null or kind not in ('usage','request','decision','purchase','receiving','approval','valuation','cancel','count')
   or key is null or payload is null or jsonb_typeof(payload)<>'object' then raise exception 'INVALID_OPERATION'; end if;
 fingerprint:=encode(sha256(convert_to(jsonb_build_object('version',1,'kind',kind,'payload',payload)::text,'UTF8')),'hex');
 insert into piko_private.posting_operations(kind,idempotency_key,actor_id,payload_hash)
   values(_s2_claim.kind,_s2_claim.key,actor.user_id,fingerprint)
   on conflict on constraint posting_operations_kind_idempotency_key_key do nothing returning id into operation;
 if operation is not null then return jsonb_build_object('id',operation,'replay',false,'result',null); end if;
 select * into prior from piko_private.posting_operations o where o.kind=_s2_claim.kind and o.idempotency_key=key;
 if prior.actor_id<>actor.user_id then raise exception using errcode='42501',message='FORBIDDEN'; end if;
 if prior.payload_hash<>fingerprint then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
 if prior.result is null then raise exception 'OPERATION_INCOMPLETE'; end if;
 return jsonb_build_object('id',prior.id,'replay',true,'result',prior.result);
end $$;

create function piko_private._count_fingerprint(p_id uuid) returns text
language sql stable set search_path='' as $$
 select encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_object(
  'item_id',l.item_id,'quantity',l.physical_qty,'snapshot_revision',l.stock_revision_snapshot,
  'snapshot_quantity',l.system_qty_snapshot,'positive_unit_cost',l.positive_unit_cost)
  order by l.item_id),'[]'::jsonb)::text,'UTF8')),'hex')
 from piko_private.stock_count_lines l where l.count_id=p_id
$$;
create function piko_private._count_fresh(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare v_line piko_private.stock_count_lines; v_revision bigint;
begin
 for v_line in select * from piko_private.stock_count_lines l where l.count_id=p_id order by l.item_id loop
  perform 1 from piko_private.items i where i.id=v_line.item_id for update;
  select b.revision into v_revision from piko_private.stock_balances b where b.item_id=v_line.item_id for update;
  if v_revision is distinct from v_line.stock_revision_snapshot then raise exception 'STALE_COUNT'; end if;
 end loop;
end $$;
create function piko_private._count_result(p_id uuid) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('id',c.id,'status',c.status,'revision',c.revision,'created_by',c.created_by,
 'created_at',c.created_at,'submitted_at',c.submitted_at,'approved_at',c.approved_at,'posted_at',c.posted_at,
 'approved_by',c.approved_by,'posting_operation_id',c.posting_operation_id,
 'lines',coalesce((select jsonb_agg(jsonb_build_object('item_id',l.item_id,'sku',i.sku,'name',i.name,
  'base_unit',l.base_unit,'system_qty_snapshot',trim_scale(l.system_qty_snapshot)::text,
  'stock_revision_snapshot',l.stock_revision_snapshot,'physical_qty',case when l.physical_qty is null then null else trim_scale(l.physical_qty)::text end,
  'variance',case when l.physical_qty is null then null else trim_scale(l.physical_qty-l.system_qty_snapshot)::text end,
  'positive_unit_cost',case when l.positive_unit_cost is null then null else trim_scale(l.positive_unit_cost)::text end,
  'adjustment_movement_id',l.adjustment_movement_id) order by i.name)
  from piko_private.stock_count_lines l join piko_private.items i on i.id=l.item_id where l.count_id=c.id),'[]'::jsonb))
 from piko_private.stock_counts c where c.id=p_id
$$;
create function public.piko_counts(p_id uuid,p_offset integer,p_limit integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_actor piko_private.app_users;
begin
 v_actor:=piko_private._s2_actor(array['barista','management']);
 if p_offset is null or p_offset<0 or p_offset>100000 or p_limit is null or p_limit<1 or p_limit>100 then raise exception 'INVALID_PAGE'; end if;
 if p_id is not null then
  if not exists(select 1 from piko_private.stock_counts c where c.id=p_id and (v_actor.role='management' or c.created_by=v_actor.user_id)) then raise exception 'NOT_FOUND'; end if;
  return piko_private._count_result(p_id);
 end if;
 return coalesce((select jsonb_agg(piko_private._count_result(c.id) order by c.created_at desc,c.id desc)
  from (select id,created_at from piko_private.stock_counts c where v_actor.role='management' or c.created_by=v_actor.user_id
   order by c.created_at desc,c.id desc offset p_offset limit p_limit) c),'[]'::jsonb);
end $$;
create function public.piko_count_update(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_actor piko_private.app_users; v_count piko_private.stock_counts; v_line piko_private.stock_count_lines;
 v_claim jsonb; v_operation uuid; v_quantity numeric; v_result jsonb;
begin
 v_actor:=piko_private._s2_actor(array['barista','management']);
 if jsonb_typeof(p_payload) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_payload))<>4
  or p_payload->>'count_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  or p_payload->>'item_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  or p_payload->>'revision' !~ '^[1-9][0-9]{0,15}$'
  or jsonb_typeof(p_payload->'physical_qty') is distinct from 'string' then raise exception 'INVALID_COUNT'; end if;
 v_claim:=piko_private._s2_claim('count',p_key,p_payload);if (v_claim->>'replay')::boolean then return v_claim->'result'; end if;
 v_operation:=(v_claim->>'id')::uuid;
 select * into v_count from piko_private.stock_counts c where c.id=(p_payload->>'count_id')::uuid for update;
 if not found then raise exception 'NOT_FOUND'; end if;
 if v_count.created_by<>v_actor.user_id and v_actor.role<>'management' then raise exception using errcode='42501',message='FORBIDDEN'; end if;
 if v_count.status<>'draft' then raise exception 'COUNT_NOT_DRAFT'; end if;
 if v_count.revision<>(p_payload->>'revision')::bigint then raise exception 'REVISION_CONFLICT'; end if;
 perform piko_private._count_fresh(v_count.id);
 select * into v_line from piko_private.stock_count_lines l where l.count_id=v_count.id and l.item_id=(p_payload->>'item_id')::uuid for update;
 if not found then raise exception 'NOT_FOUND'; end if;
 v_quantity:=piko_private.qty(p_payload->>'physical_qty',v_line.base_unit);
 update piko_private.stock_count_lines l set physical_qty=v_quantity,positive_unit_cost=null where l.id=v_line.id;
 update piko_private.stock_counts c set revision=c.revision+1 where c.id=v_count.id;
 insert into piko_private.audit_events(actor_id,action,entity_id,operation_id,metadata)
 values(v_actor.user_id,'COUNT_LINE_UPDATED',v_count.id,v_operation,jsonb_build_object('itemId',v_line.item_id,'quantity',trim_scale(v_quantity)::text));
 v_result:=piko_private._count_result(v_count.id);return piko_private._s2_complete(v_operation,v_result);
end $$;
create function public.piko_count_submit(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_actor piko_private.app_users; v_count piko_private.stock_counts; v_claim jsonb; v_operation uuid; v_result jsonb;
begin
 v_actor:=piko_private._s2_actor(array['barista','management']);
 if jsonb_typeof(p_payload) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_payload))<>2
  or p_payload->>'count_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  or p_payload->>'revision' !~ '^[1-9][0-9]{0,15}$' then raise exception 'INVALID_COUNT'; end if;
 v_claim:=piko_private._s2_claim('count',p_key,p_payload);if (v_claim->>'replay')::boolean then return v_claim->'result'; end if;
 v_operation:=(v_claim->>'id')::uuid;
 select * into v_count from piko_private.stock_counts c where c.id=(p_payload->>'count_id')::uuid for update;
 if not found then raise exception 'NOT_FOUND'; end if;
 if v_count.created_by<>v_actor.user_id and v_actor.role<>'management' then raise exception using errcode='42501',message='FORBIDDEN'; end if;
 if v_count.status<>'draft' then raise exception 'COUNT_NOT_DRAFT'; end if;
 if v_count.revision<>(p_payload->>'revision')::bigint then raise exception 'REVISION_CONFLICT'; end if;
 perform piko_private._count_fresh(v_count.id);
 if exists(select 1 from piko_private.stock_count_lines l where l.count_id=v_count.id and l.physical_qty is null) then raise exception 'COUNT_INCOMPLETE'; end if;
 update piko_private.stock_counts c set status='submitted',revision=c.revision+1,submitted_at=now(),submitted_hash=piko_private._count_fingerprint(c.id)
  where c.id=v_count.id;
 insert into piko_private.audit_events(actor_id,action,entity_id,operation_id)
 values(v_actor.user_id,'COUNT_SUBMITTED',v_count.id,v_operation);
 v_result:=piko_private._count_result(v_count.id);return piko_private._s2_complete(v_operation,v_result);
end $$;
create function public.piko_count_approve(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_actor piko_private.app_users; v_count piko_private.stock_counts; v_line piko_private.stock_count_lines;
 v_claim jsonb; v_operation uuid; v_result jsonb; v_cost jsonb; v_price numeric;
begin
 v_actor:=piko_private._s2_actor(array['management']);
 if jsonb_typeof(p_payload) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_payload))<>3
  or p_payload->>'count_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  or p_payload->>'revision' !~ '^[1-9][0-9]{0,15}$'
  or jsonb_typeof(p_payload->'costs') is distinct from 'array' or jsonb_array_length(p_payload->'costs')>100 then raise exception 'INVALID_COUNT_APPROVAL'; end if;
 v_claim:=piko_private._s2_claim('count',p_key,p_payload);if (v_claim->>'replay')::boolean then return v_claim->'result'; end if;
 v_operation:=(v_claim->>'id')::uuid;
 select * into v_count from piko_private.stock_counts c where c.id=(p_payload->>'count_id')::uuid for update;
 if not found then raise exception 'NOT_FOUND'; end if;
 if v_count.status<>'submitted' then raise exception 'COUNT_NOT_SUBMITTED'; end if;
 if v_count.revision<>(p_payload->>'revision')::bigint then raise exception 'REVISION_CONFLICT'; end if;
 perform piko_private._count_fresh(v_count.id);
 if v_count.submitted_hash is distinct from piko_private._count_fingerprint(v_count.id) then raise exception 'COUNT_CHANGED'; end if;
 if jsonb_array_length(p_payload->'costs')<>(select count(*) from piko_private.stock_count_lines l where l.count_id=v_count.id and l.physical_qty>l.system_qty_snapshot) then raise exception 'COUNT_COST_REQUIRED'; end if;
 for v_line in select * from piko_private.stock_count_lines l where l.count_id=v_count.id and l.physical_qty>l.system_qty_snapshot order by l.item_id loop
  if (select count(*) from jsonb_array_elements(p_payload->'costs') e(value) where e.value->>'item_id'=v_line.item_id::text)<>1 then raise exception 'COUNT_COST_REQUIRED'; end if;
  select e.value into v_cost from jsonb_array_elements(p_payload->'costs') e(value) where e.value->>'item_id'=v_line.item_id::text;
  if jsonb_typeof(v_cost) is distinct from 'object' or (select count(*) from jsonb_object_keys(v_cost))<>2
   or jsonb_typeof(v_cost->'unit_cost') is distinct from 'string' then raise exception 'INVALID_COUNT_COST'; end if;
  v_price:=piko_private._s2_cost(v_cost->>'unit_cost');
  if v_price is null then raise exception 'COUNT_COST_REQUIRED'; end if;
  update piko_private.stock_count_lines l set positive_unit_cost=v_price where l.id=v_line.id;
 end loop;
 update piko_private.stock_counts c set status='approved',revision=c.revision+1,approved_by=v_actor.user_id,
  approved_at=now(),approved_hash=piko_private._count_fingerprint(c.id) where c.id=v_count.id;
 insert into piko_private.audit_events(actor_id,action,entity_id,operation_id,metadata)
 values(v_actor.user_id,'COUNT_APPROVED',v_count.id,v_operation,jsonb_build_object('fingerprint',piko_private._count_fingerprint(v_count.id)));
 v_result:=piko_private._count_result(v_count.id);return piko_private._s2_complete(v_operation,v_result);
end $$;
create function public.piko_count_post(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_actor piko_private.app_users; v_count piko_private.stock_counts; v_line piko_private.stock_count_lines;
 v_claim jsonb; v_operation uuid; v_result jsonb; v_movement jsonb;
begin
 v_actor:=piko_private._s2_actor(array['management']);
 if jsonb_typeof(p_payload) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_payload))<>2
  or p_payload->>'count_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  or p_payload->>'revision' !~ '^[1-9][0-9]{0,15}$' then raise exception 'INVALID_COUNT_POST'; end if;
 v_claim:=piko_private._s2_claim('count',p_key,p_payload);if (v_claim->>'replay')::boolean then return v_claim->'result'; end if;
 v_operation:=(v_claim->>'id')::uuid;
 select * into v_count from piko_private.stock_counts c where c.id=(p_payload->>'count_id')::uuid for update;
 if not found then raise exception 'NOT_FOUND'; end if;
 if v_count.status<>'approved' then raise exception 'COUNT_NOT_APPROVED'; end if;
 if v_count.revision<>(p_payload->>'revision')::bigint then raise exception 'REVISION_CONFLICT'; end if;
 perform piko_private._count_fresh(v_count.id);
 if v_count.approved_hash is distinct from piko_private._count_fingerprint(v_count.id) then raise exception 'COUNT_CHANGED'; end if;
 for v_line in select * from piko_private.stock_count_lines l where l.count_id=v_count.id order by l.item_id loop
  if v_line.physical_qty>v_line.system_qty_snapshot then
   v_movement:=piko_private._s2_post_movement(v_operation,v_line.item_id,'COUNT_POSITIVE',
    trim_scale(v_line.physical_qty-v_line.system_qty_snapshot)::text,v_line.base_unit,trim_scale(v_line.positive_unit_cost)::text);
  elsif v_line.physical_qty<v_line.system_qty_snapshot then
   v_movement:=piko_private._s2_post_movement(v_operation,v_line.item_id,'COUNT_NEGATIVE',
    trim_scale(v_line.system_qty_snapshot-v_line.physical_qty)::text,v_line.base_unit,null);
  else continue; end if;
  update piko_private.stock_count_lines l set adjustment_movement_id=(v_movement->>'movementId')::uuid where l.id=v_line.id;
 end loop;
 update piko_private.stock_counts c set status='posted',revision=c.revision+1,posted_at=now(),posting_operation_id=v_operation where c.id=v_count.id;
 insert into piko_private.audit_events(actor_id,action,entity_id,operation_id,metadata)
 values(v_actor.user_id,'COUNT_POSTED',v_count.id,v_operation,jsonb_build_object('approvedBy',v_count.approved_by,'fingerprint',v_count.approved_hash));
 v_result:=piko_private._count_result(v_count.id)||jsonb_build_object('posting_key',p_key);
 return piko_private._s2_complete(v_operation,v_result);
end $$;
revoke all on function public.piko_counts(uuid,integer,integer),public.piko_count_update(uuid,jsonb),
 public.piko_count_submit(uuid,jsonb),public.piko_count_approve(uuid,jsonb),public.piko_count_post(uuid,jsonb) from public,anon;
grant execute on function public.piko_counts(uuid,integer,integer),public.piko_count_update(uuid,jsonb),
 public.piko_count_submit(uuid,jsonb),public.piko_count_approve(uuid,jsonb),public.piko_count_post(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
create or replace function piko_private._s2_post_movement(operation uuid,item uuid,movement_type text,quantity text,unit text,unit_cost text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor piko_private.app_users; product piko_private.items; balance piko_private.stock_balances;
 op piko_private.posting_operations; q numeric; delta numeric; price numeric; next_qty numeric;
 next_value numeric; next_average numeric; next_basis_qty numeric; next_basis_value numeric; next_complete boolean;
 delta_value numeric; before_allocated numeric; after_allocated numeric; movement uuid; movement_sequence bigint; output jsonb;
begin
 if movement_type in ('RECEIVING','COUNT_POSITIVE') then actor:=piko_private._s2_actor(case when movement_type='RECEIVING' then array['purchaser','management'] else array['management'] end);
 elsif movement_type='COUNT_NEGATIVE' then actor:=piko_private._s2_actor(array['management']);
 elsif movement_type in ('NON_SALE_USAGE','WASTE','SALE_FALLBACK','CSV_SALE') then actor:=piko_private._s2_actor(array['barista','management']);
 else raise exception 'INVALID_MOVEMENT_TYPE'; end if;
 select * into op from piko_private.posting_operations o where o.id=operation and o.actor_id=actor.user_id and o.result is null for update;
 if not found or (movement_type='RECEIVING' and op.kind<>'receiving')
   or (movement_type in ('COUNT_POSITIVE','COUNT_NEGATIVE') and op.kind<>'count')
   or (movement_type in ('NON_SALE_USAGE','WASTE','SALE_FALLBACK','CSV_SALE') and op.kind<>'usage') then raise exception 'OPERATION_NOT_PENDING'; end if;
 select * into product from piko_private.items where id=item for update;
 if not found then raise exception 'NOT_FOUND'; end if;
 if not product.is_active then raise exception 'INACTIVE_ITEM'; end if;
 if product.base_unit<>unit then raise exception 'UNIT_CONFLICT'; end if;
 q:=piko_private.qty(quantity,unit);
 if q<=0 then raise exception 'INVALID_QUANTITY'; end if;
 price:=piko_private._s2_cost(unit_cost);
 if movement_type not in ('RECEIVING','COUNT_POSITIVE') and price is not null then raise exception 'INVALID_COST_SOURCE'; end if;
 select * into balance from piko_private.stock_balances where item_id=item for update;
 if not found then raise exception 'OPENING_REQUIRED'; end if;
 delta:=case when movement_type in ('RECEIVING','COUNT_POSITIVE') then q else -q end;
 next_qty:=balance.qty_base+delta;
 if next_qty<0 then raise exception 'INSUFFICIENT_STOCK'; end if;
 if next_qty>=1000000000000 then raise exception 'INVALID_QUANTITY'; end if;
 next_complete:=balance.cost_is_complete;
 next_value:=balance.inventory_value; next_average:=balance.avg_cost;
 next_basis_qty:=balance.basis_qty; next_basis_value:=balance.basis_value;
 if movement_type in ('RECEIVING','COUNT_POSITIVE') then
   if movement_type='COUNT_POSITIVE' and price is null then raise exception 'COUNT_COST_REQUIRED'; end if;
   delta_value:=case when price is null then null else q*price end;
   if price is not null and (balance.cost_is_complete or balance.qty_base=0) then
     next_complete:=true;
     next_value:=case when balance.qty_base=0 then 0 else balance.inventory_value end+delta_value;
     next_average:=piko_private._s2_wac(next_value,next_qty);
     next_basis_qty:=next_qty; next_basis_value:=next_value;
   else
     next_complete:=false; next_value:=null; next_average:=null; next_basis_qty:=null; next_basis_value:=null;
   end if;
 elsif balance.cost_is_complete then
   before_allocated:=piko_private._s2_allocate_cost(balance.basis_value,balance.basis_qty,balance.basis_qty-balance.qty_base);
   after_allocated:=piko_private._s2_allocate_cost(balance.basis_value,balance.basis_qty,balance.basis_qty-next_qty);
   delta_value:=before_allocated-after_allocated;
   next_value:=balance.basis_value-after_allocated;
   if next_qty=0 then next_value:=0; next_average:=null; next_basis_qty:=0; next_basis_value:=0; end if;
 else delta_value:=null;
 end if;
 insert into piko_private.inventory_movements(operation_id,item_id,movement_type,delta_base_qty,posted_by)
   values(operation,item,movement_type,delta,actor.user_id) returning id into movement;
 select sequence into movement_sequence from piko_private.movement_order where movement_id=movement;
 update piko_private.stock_balances set qty_base=next_qty,revision=revision+1,avg_cost=next_average,inventory_value=next_value,
   cost_is_complete=next_complete,basis_qty=next_basis_qty,basis_value=next_basis_value where item_id=item;
 insert into piko_private.valuation_events(item_id,movement_id,operation_id,generation,sequence,delta_value,quantity_after,value_after,avg_after,cost_is_complete,posted_by)
   values(item,movement,operation,balance.valuation_generation,movement_sequence,delta_value,next_qty,next_value,next_average,next_complete,actor.user_id);
 insert into piko_private.audit_events(actor_id,action,entity_id,operation_id,metadata)
   values(actor.user_id,'STOCK_POSTED',item,operation,jsonb_build_object('movementId',movement,'kind',movement_type,'quantity',trim_scale(q)::text,'unit',unit));
 output:=jsonb_build_object('movementId',movement,'itemId',item,'quantity',trim_scale(next_qty)::text,'revision',balance.revision+1,'sequence',movement_sequence);
 return output;
end $$;


-- Correction replay treats approved positive counts as valued inbound movements.
create or replace function public.piko_correct_valuation(p_key uuid,p_payload jsonb) returns jsonb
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
   coalesce((select c.new_unit_cost from piko_private.valuation_corrections c where c.movement_id=m.id order by c.version desc limit 1),coalesce(rl.unit_price,cl.positive_unit_cost)) unit_price
  from piko_private.inventory_movements m join piko_private.movement_order mo on mo.movement_id=m.id
  left join piko_private.receiving_lines rl on rl.movement_id=m.id
  left join piko_private.stock_count_lines cl on cl.adjustment_movement_id=m.id
  where m.item_id=item_id order by mo.sequence
 loop
  sequence_no:=rec.sequence; delta_value:=null; next_value:=null; avg_cost:=null; price:=rec.unit_price;
  if rec.movement_type='OPENING_BALANCE' then
   next_qty:=rec.delta_base_qty; complete:=false; basis_qty:=null; basis_value:=null;
  elsif rec.movement_type in ('RECEIVING','COUNT_POSITIVE') then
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
  'costIsComplete',complete,'inventoryValue',case when current_value is null then null else trim_scale(current_value)::text end,'averageCost',case when avg_cost is null then null else trim_scale(avg_cost)::text end,'committedAt',now());
 return piko_private._s2_complete(operation,output);
end $$;
