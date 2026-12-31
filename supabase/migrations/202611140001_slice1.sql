-- InventoryFNB Slice 1; apply only through scripts/cloud.mjs after target verification.
create schema if not exists piko_private;
revoke all on schema piko_private from public, anon, authenticated;

create table piko_private.app_users (
 user_id uuid primary key references auth.users(id),
 role text not null check(role in ('management','barista','purchaser')),
 display_name text not null,
 is_active boolean not null default false,
 provisioning_state text not null default 'pending' check(provisioning_state in ('pending','ready','review-required'))
);
create table piko_private.provisioning_attempts (
 id uuid primary key, email text not null unique, role text not null check(role in ('management','barista','purchaser')),
 auth_user_id uuid references auth.users(id), state text not null default 'pending', created_at timestamptz not null default now()
);
create table piko_private.categories (
 id uuid primary key default gen_random_uuid(), name text not null check(length(trim(name)) between 1 and 100), is_active boolean not null default true
);
create unique index categories_name_unique on piko_private.categories(lower(trim(name)));
create table piko_private.items (
 id uuid primary key default gen_random_uuid(), category_id uuid not null references piko_private.categories(id),
 sku text not null check(length(trim(sku)) between 1 and 64), name text not null check(length(trim(name)) between 1 and 160),
 base_unit text not null check(base_unit in ('pcs','g','ml')), minimum_qty numeric(18,6) not null check(minimum_qty>=0), is_active boolean not null default true
);
create unique index items_sku_unique on piko_private.items(lower(trim(sku)));
create table piko_private.posting_operations (
 id uuid primary key default gen_random_uuid(), kind text not null check(kind='opening'), idempotency_key uuid not null,
 actor_id uuid not null references piko_private.app_users(user_id), payload_hash text not null, result jsonb,
 committed_at timestamptz not null default now(), unique(kind,idempotency_key)
);
create table piko_private.inventory_movements (
 id uuid primary key default gen_random_uuid(), operation_id uuid not null unique references piko_private.posting_operations(id),
 item_id uuid not null unique references piko_private.items(id), movement_type text not null check(movement_type='OPENING_BALANCE'),
 delta_base_qty numeric(18,6) not null check(delta_base_qty>=0), unit_cost numeric check(unit_cost is null),
 posted_by uuid not null references piko_private.app_users(user_id), posted_at timestamptz not null default now()
);
create table piko_private.stock_balances (
 item_id uuid primary key references piko_private.items(id), qty_base numeric(18,6) not null check(qty_base>=0),
 revision bigint not null default 1, avg_cost numeric check(avg_cost is null), inventory_value numeric check(inventory_value is null),
 cost_is_complete boolean not null default false check(not cost_is_complete)
);
create table piko_private.audit_events (
 id uuid primary key default gen_random_uuid(), actor_id uuid references piko_private.app_users(user_id), action text not null,
 entity_id uuid not null, operation_id uuid references piko_private.posting_operations(id), occurred_at timestamptz not null default now(), metadata jsonb not null default '{}'
);
alter table piko_private.app_users enable row level security;
alter table piko_private.provisioning_attempts enable row level security;
alter table piko_private.categories enable row level security;
alter table piko_private.items enable row level security;
alter table piko_private.posting_operations enable row level security;
alter table piko_private.inventory_movements enable row level security;
alter table piko_private.stock_balances enable row level security;
alter table piko_private.audit_events enable row level security;
revoke all on all tables in schema piko_private from public, anon, authenticated;

create function piko_private.actor(management_only boolean default false) returns piko_private.app_users
language plpgsql security definer set search_path='' as $$
declare u piko_private.app_users;
begin
 select * into u from piko_private.app_users where user_id=auth.uid() and is_active and provisioning_state='ready';
 if not found or (management_only and u.role<>'management') then raise exception using errcode='42501',message='FORBIDDEN'; end if;
 return u;
end $$;
create function piko_private.qty(raw text, unit text) returns numeric
language plpgsql immutable set search_path='' as $$
declare q numeric;
begin
 if unit is null or unit not in ('pcs','g','ml') or raw is null or length(raw)>64 or raw !~ '^[0-9]+([.][0-9]{1,6})?$' then raise exception 'INVALID_QUANTITY'; end if;
 q:=raw::numeric;
 if q>=1000000000000 or (unit='pcs' and q<>trunc(q)) then raise exception 'INVALID_QUANTITY'; end if;
 return q;
end $$;
create function piko_private.immutable_posted() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'POSTED_IMMUTABLE'; end $$;
create trigger movements_immutable before update or delete on piko_private.inventory_movements for each row execute function piko_private.immutable_posted();
create trigger audit_immutable before update or delete on piko_private.audit_events for each row execute function piko_private.immutable_posted();

create function public.piko_profile() returns jsonb language plpgsql security definer set search_path='' as $$
declare u piko_private.app_users;
begin u:=piko_private.actor(false); return jsonb_build_object('role',u.role,'display_name',u.display_name,'is_active',u.is_active,'provisioning_state',u.provisioning_state); end $$;

create function public.piko_categories() returns jsonb language plpgsql security definer set search_path='' as $$
begin perform piko_private.actor(false); return coalesce((select jsonb_agg(to_jsonb(c) order by c.name) from piko_private.categories c),'[]'); end $$;

create function public.piko_save_category(p_id uuid,p_name text,p_active boolean) returns uuid language plpgsql security definer set search_path='' as $$
declare u piko_private.app_users; target uuid; previous piko_private.categories;
begin
 u:=piko_private.actor(true);
 if p_id is null then insert into piko_private.categories(name,is_active) values(trim(p_name),p_active) returning id into target;
 else select * into previous from piko_private.categories where id=p_id for update;
 update piko_private.categories set name=trim(p_name),is_active=p_active where id=p_id returning id into target; if not found then raise exception 'NOT_FOUND'; end if; end if;
 insert into piko_private.audit_events(actor_id,action,entity_id,metadata) values(u.user_id,'CATEGORY_SAVED',target,jsonb_build_object('before',to_jsonb(previous),'after',(select to_jsonb(c) from piko_private.categories c where c.id=target)));return target;
end $$;

create function public.piko_save_item(p_id uuid,p_category uuid,p_sku text,p_name text,p_unit text,p_minimum text,p_active boolean) returns uuid language plpgsql security definer set search_path='' as $$
declare u piko_private.app_users; previous piko_private.items; target uuid; minimum numeric;
begin
 u:=piko_private.actor(true);minimum:=piko_private.qty(p_minimum,p_unit);
 if p_active and not exists(select 1 from piko_private.categories where id=p_category and is_active) then raise exception 'INACTIVE_CATEGORY'; end if;
 if p_id is null then
 insert into piko_private.items(category_id,sku,name,base_unit,minimum_qty,is_active) values(p_category,trim(p_sku),trim(p_name),p_unit,minimum,p_active) returning id into target;
 else
 select * into previous from piko_private.items where id=p_id for update;
 if not found then raise exception 'NOT_FOUND'; end if;
 if previous.base_unit<>p_unit and exists(select 1 from piko_private.inventory_movements where item_id=p_id) then raise exception 'UNIT_IMMUTABLE'; end if;
 update piko_private.items set category_id=p_category,sku=trim(p_sku),name=trim(p_name),base_unit=p_unit,minimum_qty=minimum,is_active=p_active where id=p_id returning id into target;
 end if;
 insert into piko_private.audit_events(actor_id,action,entity_id,metadata) values(u.user_id,'ITEM_SAVED',target,jsonb_build_object('before',to_jsonb(previous),'after',(select to_jsonb(i) from piko_private.items i where i.id=target)));return target;
end $$;

create function public.piko_stock() returns jsonb language plpgsql security definer set search_path='' as $$
declare u piko_private.app_users;
begin
 u:=piko_private.actor(false);
 return coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'category_id',i.category_id,'category',c.name,'name',i.name,'sku',i.sku,'base_unit',i.base_unit,'minimum_qty',i.minimum_qty::text,'is_active',i.is_active,'quantity',b.qty_base::text,'revision',b.revision) || case when u.role='management' then jsonb_build_object('cost_is_complete',b.cost_is_complete) else '{}'::jsonb end order by i.name,i.id)
 from piko_private.items i join piko_private.categories c on c.id=i.category_id left join piko_private.stock_balances b on b.item_id=i.id where i.is_active or u.role='management'),'[]');
end $$;

create function public.piko_opening(p_key uuid,p_item uuid,p_quantity text,p_unit text) returns jsonb language plpgsql security definer set search_path='' as $$
declare u piko_private.app_users; item piko_private.items; q numeric; fingerprint text; op uuid; prior piko_private.posting_operations; movement uuid; output jsonb;
begin
 u:=piko_private.actor(true);
 select * into item from piko_private.items where id=p_item;
 if not found then raise exception 'NOT_FOUND'; end if;
 q:=piko_private.qty(p_quantity,p_unit);
 fingerprint:=encode(sha256(convert_to(jsonb_build_object('version',1,'item',p_item,'quantity',trim_scale(q)::text,'unit',p_unit)::text,'UTF8')),'hex');
 insert into piko_private.posting_operations(kind,idempotency_key,actor_id,payload_hash) values('opening',p_key,u.user_id,fingerprint) on conflict(kind,idempotency_key) do nothing returning id into op;
 if op is null then
 select * into prior from piko_private.posting_operations where kind='opening' and idempotency_key=p_key;
 if prior.actor_id<>u.user_id then raise exception using errcode='42501',message='FORBIDDEN';end if;
 if prior.payload_hash<>fingerprint then raise exception 'IDEMPOTENCY_CONFLICT';end if;
 return prior.result;
 end if;
 select * into item from piko_private.items where id=p_item for update;
 if not item.is_active then raise exception 'INACTIVE_ITEM';end if;
 -- Never reinterpret a reviewed quantity under a concurrently changed unit.
 if item.base_unit<>p_unit then raise exception 'UNIT_CONFLICT';end if;
 perform piko_private.qty(p_quantity,item.base_unit);
 if exists(select 1 from piko_private.inventory_movements where item_id=p_item) then raise exception 'ALREADY_OPENED';end if;
 insert into piko_private.inventory_movements(operation_id,item_id,movement_type,delta_base_qty,posted_by) values(op,p_item,'OPENING_BALANCE',q,u.user_id) returning id into movement;
 insert into piko_private.stock_balances(item_id,qty_base) values(p_item,q);
 insert into piko_private.audit_events(actor_id,action,entity_id,operation_id,metadata) values(u.user_id,'OPENING_POSTED',p_item,op,jsonb_build_object('quantity',trim_scale(q)::text,'unit',item.base_unit));
 output:=jsonb_build_object('operationId',op,'movementId',movement,'itemId',p_item,'quantity',trim_scale(q)::text,'unit',item.base_unit,'revision',1,'committedAt',now());
 update piko_private.posting_operations set result=output where id=op;
 return output;
end $$;

create function public.piko_operation(p_key uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare u piko_private.app_users; op piko_private.posting_operations;
begin u:=piko_private.actor(true);select * into op from piko_private.posting_operations where kind='opening' and idempotency_key=p_key;
 if not found then return jsonb_build_object('status','unknown');end if;
 if op.actor_id<>u.user_id then raise exception using errcode='42501',message='FORBIDDEN';end if;
 return jsonb_build_object('status','committed','result',op.result);
end $$;
revoke all on all functions in schema piko_private from public,anon,authenticated;
revoke all on function public.piko_profile(),public.piko_categories(),public.piko_save_category(uuid,text,boolean),public.piko_save_item(uuid,uuid,text,text,text,text,boolean),public.piko_stock(),public.piko_opening(uuid,uuid,text,text),public.piko_operation(uuid) from public,anon;
grant execute on function public.piko_profile(),public.piko_categories(),public.piko_save_category(uuid,text,boolean),public.piko_save_item(uuid,uuid,text,text,text,text,boolean),public.piko_stock(),public.piko_opening(uuid,uuid,text,text),public.piko_operation(uuid) to authenticated;
