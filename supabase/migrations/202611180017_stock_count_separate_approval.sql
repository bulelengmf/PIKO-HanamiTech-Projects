-- A count creator cannot approve their own count.
create or replace function public.piko_count_approve(p_key uuid,p_payload jsonb) returns jsonb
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
