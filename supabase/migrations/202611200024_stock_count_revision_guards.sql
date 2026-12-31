-- Require explicit count fields before claiming an operation; NULL must never bypass revision checks.
create or replace function public.piko_count_update(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_actor piko_private.app_users; v_count piko_private.stock_counts; v_line piko_private.stock_count_lines;
 v_claim jsonb; v_operation uuid; v_quantity numeric; v_result jsonb;
begin
 v_actor:=piko_private._s2_actor(array['barista','management']);
 if jsonb_typeof(p_payload) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_payload))<>4
  or not (p_payload ?& array['count_id','revision','item_id','physical_qty'])
  or jsonb_typeof(p_payload->'count_id') is distinct from 'string'
  or (jsonb_typeof(p_payload->'revision') is distinct from 'number' and jsonb_typeof(p_payload->'revision') is distinct from 'string')
  or jsonb_typeof(p_payload->'item_id') is distinct from 'string'
  or p_payload->>'count_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  or p_payload->>'item_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  or p_payload->>'revision' !~ '^[1-9][0-9]{0,15}$'
  or jsonb_typeof(p_payload->'physical_qty') is distinct from 'string' then raise exception 'INVALID_COUNT'; end if;
 if (p_payload->>'revision')::numeric>9007199254740991 then raise exception 'INVALID_COUNT_REVISION'; end if;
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

create or replace function public.piko_count_submit(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_actor piko_private.app_users; v_count piko_private.stock_counts; v_claim jsonb; v_operation uuid; v_result jsonb;
begin
 v_actor:=piko_private._s2_actor(array['barista','management']);
 if jsonb_typeof(p_payload) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_payload))<>2
  or not (p_payload ?& array['count_id','revision'])
  or jsonb_typeof(p_payload->'count_id') is distinct from 'string'
  or (jsonb_typeof(p_payload->'revision') is distinct from 'number' and jsonb_typeof(p_payload->'revision') is distinct from 'string')
  or p_payload->>'count_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  or p_payload->>'revision' !~ '^[1-9][0-9]{0,15}$' then raise exception 'INVALID_COUNT'; end if;
 if (p_payload->>'revision')::numeric>9007199254740991 then raise exception 'INVALID_COUNT_REVISION'; end if;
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

create or replace function public.piko_count_approve(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_actor piko_private.app_users; v_count piko_private.stock_counts; v_line piko_private.stock_count_lines;
 v_claim jsonb; v_operation uuid; v_result jsonb; v_cost jsonb; v_price numeric;
begin
 v_actor:=piko_private._s2_actor(array['management']);
 if jsonb_typeof(p_payload) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_payload))<>3
  or not (p_payload ?& array['count_id','revision','costs'])
  or jsonb_typeof(p_payload->'count_id') is distinct from 'string'
  or (jsonb_typeof(p_payload->'revision') is distinct from 'number' and jsonb_typeof(p_payload->'revision') is distinct from 'string')
  or p_payload->>'count_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  or p_payload->>'revision' !~ '^[1-9][0-9]{0,15}$'
  or jsonb_typeof(p_payload->'costs') is distinct from 'array' or jsonb_array_length(p_payload->'costs')>100 then raise exception 'INVALID_COUNT_APPROVAL'; end if;
 if (p_payload->>'revision')::numeric>9007199254740991 then raise exception 'INVALID_COUNT_REVISION'; end if;
 v_claim:=piko_private._s2_claim('count',p_key,p_payload);if (v_claim->>'replay')::boolean then return v_claim->'result'; end if;
 v_operation:=(v_claim->>'id')::uuid;
 select * into v_count from piko_private.stock_counts c where c.id=(p_payload->>'count_id')::uuid for update;
 if not found then raise exception 'NOT_FOUND'; end if;
 if v_count.created_by=v_actor.user_id then raise exception using errcode='42501',message='FORBIDDEN'; end if;
 if v_count.status<>'submitted' then raise exception 'COUNT_NOT_SUBMITTED'; end if;
 if v_count.revision<>(p_payload->>'revision')::bigint then raise exception 'REVISION_CONFLICT'; end if;
 perform piko_private._count_fresh(v_count.id);
 if v_count.submitted_hash is distinct from piko_private._count_fingerprint(v_count.id) then raise exception 'COUNT_CHANGED'; end if;
 if jsonb_array_length(p_payload->'costs')<>(select count(*) from piko_private.stock_count_lines l where l.count_id=v_count.id and l.physical_qty>l.system_qty_snapshot) then raise exception 'COUNT_COST_REQUIRED'; end if;
 for v_line in select * from piko_private.stock_count_lines l where l.count_id=v_count.id and l.physical_qty>l.system_qty_snapshot order by l.item_id loop
  if (select count(*) from jsonb_array_elements(p_payload->'costs') e(value) where e.value->>'item_id'=v_line.item_id::text)<>1 then raise exception 'COUNT_COST_REQUIRED'; end if;
  select e.value into v_cost from jsonb_array_elements(p_payload->'costs') e(value) where e.value->>'item_id'=v_line.item_id::text;
  if jsonb_typeof(v_cost) is distinct from 'object' or (select count(*) from jsonb_object_keys(v_cost))<>2
   or not (v_cost ?& array['item_id','unit_cost']) or jsonb_typeof(v_cost->'item_id') is distinct from 'string'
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

create or replace function public.piko_count_post(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_actor piko_private.app_users; v_count piko_private.stock_counts; v_line piko_private.stock_count_lines;
 v_claim jsonb; v_operation uuid; v_result jsonb; v_movement jsonb;
begin
 v_actor:=piko_private._s2_actor(array['management']);
 if jsonb_typeof(p_payload) is distinct from 'object' or (select count(*) from jsonb_object_keys(p_payload))<>2
  or not (p_payload ?& array['count_id','revision'])
  or jsonb_typeof(p_payload->'count_id') is distinct from 'string'
  or (jsonb_typeof(p_payload->'revision') is distinct from 'number' and jsonb_typeof(p_payload->'revision') is distinct from 'string')
  or p_payload->>'count_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  or p_payload->>'revision' !~ '^[1-9][0-9]{0,15}$' then raise exception 'INVALID_COUNT_POST'; end if;
 if (p_payload->>'revision')::numeric>9007199254740991 then raise exception 'INVALID_COUNT_REVISION'; end if;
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
notify pgrst,'reload schema';
