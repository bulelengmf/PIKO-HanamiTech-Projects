-- Draft capture is stock-neutral. Later transitions must post through a separately audited operation.
create table piko_private.stock_counts (
 id uuid primary key default gen_random_uuid(),
 creation_key uuid not null unique, payload_hash text not null,
 created_by uuid not null references piko_private.app_users(user_id),
 status text not null default 'draft' check(status in ('draft','submitted','approved','posted')),
 revision bigint not null default 1 check(revision>0),
 created_at timestamptz not null default now(), submitted_at timestamptz,
 submitted_hash text, approved_by uuid references piko_private.app_users(user_id),
 approved_at timestamptz, approved_hash text, posted_at timestamptz,
 posting_operation_id uuid unique references piko_private.posting_operations(id)
);
create table piko_private.stock_count_lines (
 id uuid primary key default gen_random_uuid(),
 count_id uuid not null references piko_private.stock_counts(id),
 item_id uuid not null references piko_private.items(id),
 system_qty_snapshot numeric(18,6) not null check(system_qty_snapshot>=0),
 stock_revision_snapshot bigint not null check(stock_revision_snapshot>0),
 base_unit text not null check(base_unit in ('pcs','g','ml')),
 physical_qty numeric(18,6) check(physical_qty>=0 and physical_qty<1000000000000),
 positive_unit_cost numeric(28,12) check(positive_unit_cost>=0),
 adjustment_movement_id uuid unique references piko_private.inventory_movements(id),
 unique(count_id,item_id),
 check(base_unit<>'pcs' or physical_qty is null or physical_qty=trunc(physical_qty))
);
create index stock_counts_status_created on piko_private.stock_counts(status,created_at desc,id desc);
create index stock_count_lines_item on piko_private.stock_count_lines(item_id,count_id);
alter table piko_private.stock_counts enable row level security;
alter table piko_private.stock_count_lines enable row level security;
revoke all on piko_private.stock_counts,piko_private.stock_count_lines from public,anon,authenticated;

create function public.piko_count_create(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare actor piko_private.app_users; ids uuid[]; item uuid; balance piko_private.stock_balances;
 product piko_private.items; canonical jsonb; fingerprint text; count_id uuid; prior piko_private.stock_counts;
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
  values(p_key,fingerprint,actor.user_id) on conflict(creation_key) do nothing returning id into count_id;
 if count_id is null then
  select * into prior from piko_private.stock_counts where creation_key=p_key;
  if prior.created_by<>actor.user_id then raise exception using errcode='42501',message='FORBIDDEN'; end if;
  if prior.payload_hash<>fingerprint then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
  count_id:=prior.id;
 else
  foreach item in array ids loop
   select * into product from piko_private.items where id=item for update;
   if not found or not product.is_active then raise exception 'INACTIVE_OR_MISSING_ITEM'; end if;
   select * into balance from piko_private.stock_balances where item_id=item for update;
   if not found then raise exception 'OPENING_REQUIRED'; end if;
   insert into piko_private.stock_count_lines(count_id,item_id,system_qty_snapshot,stock_revision_snapshot,base_unit)
    values(count_id,item,balance.qty_base,balance.revision,product.base_unit);
  end loop;
  insert into piko_private.audit_events(actor_id,action,entity_id,metadata)
   values(actor.user_id,'COUNT_DRAFT_CREATED',count_id,jsonb_build_object('item_count',cardinality(ids)));
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('item_id',l.item_id,'system_qty_snapshot',trim_scale(l.system_qty_snapshot)::text,
  'stock_revision_snapshot',l.stock_revision_snapshot,'base_unit',l.base_unit,'physical_qty',null) order by l.item_id),'[]'::jsonb)
  into lines from piko_private.stock_count_lines l where l.count_id=count_id;
 return jsonb_build_object('id',count_id,'status',(select status from piko_private.stock_counts where id=count_id),'lines',lines);
end $$;
revoke all on function public.piko_count_create(uuid,jsonb) from public,anon;
grant execute on function public.piko_count_create(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
