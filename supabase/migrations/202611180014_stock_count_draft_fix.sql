-- Fix PL/pgSQL count_id ambiguity; preserves the applied migration.
create or replace function public.piko_count_create(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare actor piko_private.app_users; ids uuid[]; item uuid; balance piko_private.stock_balances;
 product piko_private.items; canonical jsonb; fingerprint text; v_count_id uuid; prior piko_private.stock_counts;
 lines jsonb;
begin
 actor:=piko_private._s2_actor(array['barista','management']);
 if p_key is null or jsonb_typeof(p_payload) is distinct from 'object'
   or (select count(*) from jsonb_object_keys(p_payload))<>1 or not (p_payload ? 'item_ids')
   or jsonb_typeof(p_payload->'item_ids') is distinct from 'array'
   or jsonb_array_length(p_payload->'item_ids') not between 1 and 100
   or octet_length(p_payload::text)>8192 then raise exception 'INVALID_COUNT_DRAFT'; end if;
 if exists(select 1 from jsonb_array_elements(p_payload->'item_ids') entry(value)
   where jsonb_typeof(entry.value)<>'string' or entry.value#>>'{}' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$') then raise exception 'INVALID_COUNT_ITEM'; end if;
 select array_agg(raw.id order by raw.id) into ids from (
   select (entry.value#>>'{}')::uuid id from jsonb_array_elements(p_payload->'item_ids') entry(value)
 ) raw;
 if cardinality(ids)<>(select count(distinct value) from unnest(ids) value) then raise exception 'DUPLICATE_COUNT_ITEM'; end if;
 canonical:=jsonb_build_object('item_ids',to_jsonb(ids));
 fingerprint:=encode(sha256(convert_to(canonical::text,'UTF8')),'hex');
 insert into piko_private.stock_counts(creation_key,payload_hash,created_by)
  values(p_key,fingerprint,actor.user_id) on conflict(creation_key) do nothing returning id into v_count_id;
 if v_count_id is null then
  select * into prior from piko_private.stock_counts where creation_key=p_key;
  if prior.created_by<>actor.user_id then raise exception using errcode='42501',message='FORBIDDEN'; end if;
  if prior.payload_hash<>fingerprint then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
  v_count_id:=prior.id;
 else
  foreach item in array ids loop
   select * into product from piko_private.items where id=item for update;
   if not found or not product.is_active then raise exception 'INACTIVE_OR_MISSING_ITEM'; end if;
   select * into balance from piko_private.stock_balances where item_id=item for update;
   if not found then raise exception 'OPENING_REQUIRED'; end if;
   insert into piko_private.stock_count_lines(count_id,item_id,system_qty_snapshot,stock_revision_snapshot,base_unit)
    values(v_count_id,item,balance.qty_base,balance.revision,product.base_unit);
  end loop;
  insert into piko_private.audit_events(actor_id,action,entity_id,metadata)
   values(actor.user_id,'COUNT_DRAFT_CREATED',v_count_id,jsonb_build_object('item_count',cardinality(ids)));
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('item_id',l.item_id,'system_qty_snapshot',trim_scale(l.system_qty_snapshot)::text,
  'stock_revision_snapshot',l.stock_revision_snapshot,'base_unit',l.base_unit,'physical_qty',null) order by l.item_id),'[]'::jsonb)
  into lines from piko_private.stock_count_lines l where l.count_id=v_count_id;
 return jsonb_build_object('id',v_count_id,'status',(select status from piko_private.stock_counts where id=v_count_id),'lines',lines);
end $$;
revoke all on function public.piko_count_create(uuid,jsonb) from public,anon;
grant execute on function public.piko_count_create(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
