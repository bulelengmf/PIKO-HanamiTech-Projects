-- Slice 2 foundation; apply only through the verified development migration runner.
-- Receipt products retain 18 decimals; cumulative allocation settles residual at zero stock.
alter table piko_private.posting_operations drop constraint posting_operations_kind_check;
alter table piko_private.posting_operations add constraint posting_operations_kind_check
 check (kind in ('opening','usage','request','decision','purchase','receiving','approval','valuation','cancel'));

alter table piko_private.inventory_movements drop constraint inventory_movements_operation_id_key;
alter table piko_private.inventory_movements drop constraint inventory_movements_item_id_key;
alter table piko_private.inventory_movements drop constraint inventory_movements_movement_type_check;
alter table piko_private.inventory_movements drop constraint inventory_movements_delta_base_qty_check;
alter table piko_private.inventory_movements add constraint inventory_movements_operation_item_unique unique(operation_id,item_id);
alter table piko_private.inventory_movements add constraint inventory_movements_type_quantity_check check (
 (movement_type='OPENING_BALANCE' and delta_base_qty>=0 and delta_base_qty<1000000000000)
 or (movement_type='RECEIVING' and delta_base_qty>0 and delta_base_qty<1000000000000)
 or (movement_type in ('NON_SALE_USAGE','WASTE','SALE_FALLBACK','CSV_SALE') and delta_base_qty<0 and delta_base_qty> -1000000000000)
);
create unique index inventory_one_opening_per_item on piko_private.inventory_movements(item_id) where movement_type='OPENING_BALANCE';

alter table piko_private.stock_balances drop constraint stock_balances_avg_cost_check;
alter table piko_private.stock_balances drop constraint stock_balances_inventory_value_check;
alter table piko_private.stock_balances drop constraint stock_balances_cost_is_complete_check;
alter table piko_private.stock_balances alter column avg_cost type numeric(46,30);
alter table piko_private.stock_balances alter column inventory_value type numeric(46,18);
alter table piko_private.stock_balances add column basis_qty numeric(18,6);
alter table piko_private.stock_balances add column basis_value numeric(46,18);
alter table piko_private.stock_balances add column valuation_generation bigint not null default 1 check(valuation_generation>0);
alter table piko_private.stock_balances add constraint stock_balances_quantity_bound check(qty_base<1000000000000);
alter table piko_private.stock_balances add constraint stock_balances_valuation_consistent check (
 (not cost_is_complete and avg_cost is null and inventory_value is null and basis_qty is null and basis_value is null)
 or (cost_is_complete and inventory_value is not null and basis_qty is not null and basis_value is not null
   and inventory_value>=0 and inventory_value<10000000000000000000000000000
   and basis_value>=0 and basis_value<10000000000000000000000000000
   and basis_qty>=qty_base and basis_qty<1000000000000
   and ((qty_base=0 and inventory_value=0 and avg_cost is null and basis_qty=0 and basis_value=0)
     or (qty_base>0 and avg_cost is not null and avg_cost>=0 and avg_cost<10000000000000000 and basis_qty>0)))
);

create table piko_private.movement_order (
 movement_id uuid primary key references piko_private.inventory_movements(id),
 item_id uuid not null references piko_private.items(id),
 sequence bigint not null check(sequence>0), unique(item_id,sequence)
);
create table piko_private.valuation_events (
 id uuid primary key default gen_random_uuid(), item_id uuid not null references piko_private.items(id),
 movement_id uuid not null references piko_private.inventory_movements(id),
 operation_id uuid not null references piko_private.posting_operations(id),
 generation bigint not null check(generation>0), sequence bigint not null check(sequence>0),
 delta_value numeric(46,18) check(delta_value> -10000000000000000000000000000 and delta_value<10000000000000000000000000000),
 quantity_after numeric(18,6) not null check(quantity_after>=0 and quantity_after<1000000000000),
 value_after numeric(46,18), avg_after numeric(46,30), cost_is_complete boolean not null,
 posted_by uuid not null references piko_private.app_users(user_id), posted_at timestamptz not null default now(),
 unique(item_id,generation,movement_id), unique(item_id,generation,sequence),
 check((not cost_is_complete and value_after is null and avg_after is null)
   or (cost_is_complete and value_after is not null and value_after>=0 and value_after<10000000000000000000000000000
     and ((quantity_after=0 and value_after=0 and avg_after is null)
       or (quantity_after>0 and avg_after is not null and avg_after>=0 and avg_after<10000000000000000))))
);
create table piko_private.valuation_corrections (
 id uuid primary key default gen_random_uuid(), operation_id uuid not null unique references piko_private.posting_operations(id),
 item_id uuid not null references piko_private.items(id), movement_id uuid not null references piko_private.inventory_movements(id),
 new_unit_cost numeric(28,12) not null check(new_unit_cost>=0 and new_unit_cost<10000000000000000),
 reason text not null check(length(trim(reason)) between 1 and 2000),
 verified_by uuid not null references piko_private.app_users(user_id), verified_at timestamptz not null default now(),
 version bigserial not null unique
);
create index valuation_corrections_source_version on piko_private.valuation_corrections(movement_id,version desc);
create table piko_private.manual_usages (
 id uuid primary key default gen_random_uuid(), operation_id uuid not null unique references piko_private.posting_operations(id),
 item_id uuid not null references piko_private.items(id), qty numeric(18,6) not null check(qty>0 and qty<1000000000000),
 kind text not null check(kind in ('NON_SALE_USAGE','WASTE','SALE_FALLBACK')),
 reason text not null check(length(trim(reason)) between 1 and 64), note text check(length(note)<=2000),
 source text check(length(source)<=160), reference text check(length(reference)<=160),
 window_start timestamptz, window_end timestamptz,
 posted_by uuid not null references piko_private.app_users(user_id), posted_at timestamptz not null default now(),
 movement_id uuid not null unique references piko_private.inventory_movements(id),
 check(reason not in ('EXPIRED','DAMAGED','LOST','OTHER') or (note is not null and length(trim(note))>0)),
 check(kind<>'SALE_FALLBACK' or (source is not null and length(trim(source))>0 and reference is not null
   and length(trim(reference))>0 and window_start is not null and window_end is not null
   and isfinite(window_start) and isfinite(window_end) and window_end>window_start))
);
create index manual_usages_item_time on piko_private.manual_usages(item_id,posted_at desc);
create table piko_private.purchase_requests (
 id uuid primary key default gen_random_uuid(), operation_id uuid not null unique references piko_private.posting_operations(id),
 requested_by uuid not null references piko_private.app_users(user_id), notes text check(length(notes)<=2000),
 requested_at timestamptz not null default now(), revision bigint not null default 1 check(revision>0)
);
create table piko_private.purchase_request_lines (
 id uuid primary key default gen_random_uuid(), request_id uuid not null references piko_private.purchase_requests(id),
 item_id uuid not null references piko_private.items(id), requested_qty numeric(18,6) not null check(requested_qty>0 and requested_qty<1000000000000),
 base_unit text not null check(base_unit in ('pcs','g','ml')), decision text not null default 'pending' check(decision in ('pending','buy','not_bought')),
 decision_reason text check(length(decision_reason)<=2000), decided_by uuid references piko_private.app_users(user_id), decided_at timestamptz,
 revision bigint not null default 1 check(revision>0), unique(request_id,item_id),
 check(base_unit<>'pcs' or requested_qty=trunc(requested_qty)),
 check((decision='pending' and decided_by is null and decided_at is null)
   or (decision<>'pending' and decided_by is not null and decided_at is not null)),
 check(decision<>'not_bought' or (decision_reason is not null and length(trim(decision_reason))>0))
);
create table piko_private.purchases (
 id uuid primary key default gen_random_uuid(), operation_id uuid not null unique references piko_private.posting_operations(id),
 request_id uuid not null references piko_private.purchase_requests(id), supplier text check(length(supplier)<=160),
 reference_no text check(length(reference_no)<=160), notes text check(length(notes)<=2000),
 created_by uuid not null references piko_private.app_users(user_id), created_at timestamptz not null default now(),
 revision bigint not null default 1 check(revision>0)
);
create table piko_private.purchase_lines (
 id uuid primary key default gen_random_uuid(), purchase_id uuid not null references piko_private.purchases(id),
 request_line_id uuid not null unique references piko_private.purchase_request_lines(id), item_id uuid not null references piko_private.items(id),
 ordered_qty numeric(18,6) not null check(ordered_qty>0 and ordered_qty<1000000000000),
 base_unit text not null check(base_unit in ('pcs','g','ml')), unit_price numeric(28,12) check(unit_price>=0 and unit_price<10000000000000000),
 received_qty numeric(18,6) not null default 0 check(received_qty>=0 and received_qty<1000000000000),
 remaining_closed boolean not null default false, closed_by uuid references piko_private.app_users(user_id), closed_reason text check(length(closed_reason)<=2000),
 revision bigint not null default 1 check(revision>0),
 check(base_unit<>'pcs' or (ordered_qty=trunc(ordered_qty) and received_qty=trunc(received_qty))),
 check((not remaining_closed and closed_by is null and closed_reason is null)
   or (remaining_closed and closed_by is not null and closed_reason is not null and length(trim(closed_reason))>0))
);
create table piko_private.approvals (
 id uuid primary key default gen_random_uuid(), operation_id uuid not null unique references piko_private.posting_operations(id),
 kind text not null check(kind in ('OVER_RECEIVING','CANCEL_REMAINDER')),
 payload jsonb not null check(jsonb_typeof(payload)='object'), payload_hash text not null,
 target_revisions jsonb not null check(jsonb_typeof(target_revisions)='object'),
 reason text not null check(length(trim(reason)) between 1 and 2000),
 approved_by uuid not null references piko_private.app_users(user_id), approved_at timestamptz not null default now()
);
-- A cancellation approval covers one purchase line; a receiving approval covers one selected receipt subset.
alter table piko_private.purchase_lines add column closing_approval_id uuid unique references piko_private.approvals(id);
alter table piko_private.purchase_lines add constraint purchase_lines_closing_approval check(remaining_closed=(closing_approval_id is not null));
create table piko_private.receivings (
 id uuid primary key default gen_random_uuid(), operation_id uuid not null unique references piko_private.posting_operations(id),
 purchase_id uuid not null references piko_private.purchases(id), received_by uuid not null references piko_private.app_users(user_id),
 received_at timestamptz not null default now(), approval_id uuid unique references piko_private.approvals(id)
);
create table piko_private.receiving_lines (
 id uuid primary key default gen_random_uuid(), receiving_id uuid not null references piko_private.receivings(id),
 purchase_line_id uuid not null references piko_private.purchase_lines(id), item_id uuid not null references piko_private.items(id),
 qty numeric(18,6) not null check(qty>0 and qty<1000000000000), base_unit text not null check(base_unit in ('pcs','g','ml')),
 unit_price numeric(28,12) check(unit_price>=0 and unit_price<10000000000000000),
 movement_id uuid not null unique references piko_private.inventory_movements(id), unique(receiving_id,purchase_line_id),
 check(base_unit<>'pcs' or qty=trunc(qty))
);

alter table piko_private.movement_order enable row level security;
alter table piko_private.valuation_events enable row level security;
alter table piko_private.valuation_corrections enable row level security;
alter table piko_private.manual_usages enable row level security;
alter table piko_private.purchase_requests enable row level security;
alter table piko_private.purchase_request_lines enable row level security;
alter table piko_private.purchases enable row level security;
alter table piko_private.purchase_lines enable row level security;
alter table piko_private.approvals enable row level security;
alter table piko_private.receivings enable row level security;
alter table piko_private.receiving_lines enable row level security;
revoke all on all tables in schema piko_private from public,anon,authenticated;
revoke all on all sequences in schema piko_private from public,anon,authenticated;

create trigger movement_order_immutable before update or delete on piko_private.movement_order for each row execute function piko_private.immutable_posted();
create trigger valuation_events_immutable before update or delete on piko_private.valuation_events for each row execute function piko_private.immutable_posted();
create trigger valuation_corrections_immutable before update or delete on piko_private.valuation_corrections for each row execute function piko_private.immutable_posted();
create trigger manual_usages_immutable before update or delete on piko_private.manual_usages for each row execute function piko_private.immutable_posted();
create trigger approvals_immutable before update or delete on piko_private.approvals for each row execute function piko_private.immutable_posted();
create trigger receivings_immutable before update or delete on piko_private.receivings for each row execute function piko_private.immutable_posted();
create trigger receiving_lines_immutable before update or delete on piko_private.receiving_lines for each row execute function piko_private.immutable_posted();

-- Existing physical records remain unchanged; Slice 1 has exactly one opening per item.
insert into piko_private.movement_order(movement_id,item_id,sequence)
 select id,item_id,1 from piko_private.inventory_movements;
insert into piko_private.valuation_events(item_id,movement_id,operation_id,generation,sequence,delta_value,quantity_after,value_after,avg_after,cost_is_complete,posted_by,posted_at)
 select item_id,id,operation_id,1,1,null,delta_base_qty,null,null,false,posted_by,posted_at from piko_private.inventory_movements;

create function piko_private._s2_cost(raw text) returns numeric
language plpgsql immutable set search_path='' as $$
declare amount numeric;
begin
 if raw is null then return null; end if;
 if length(raw)>64 or raw !~ '^[0-9]+([.][0-9]{1,12})?$' then raise exception 'INVALID_COST'; end if;
 amount:=raw::numeric;
 if amount>=10000000000000000 then raise exception 'INVALID_COST'; end if;
 return amount;
end $$;

create function piko_private._s2_allocate_cost(basis_value numeric,basis_qty numeric,cumulative_qty numeric) returns numeric
language plpgsql immutable set search_path='' as $$
declare numerator numeric; denominator numeric; allocated numeric;
begin
 if basis_value is null or basis_qty is null or cumulative_qty is null
   or basis_value<0 or basis_value>=10000000000000000000000000000 or scale(basis_value)>18
   or basis_qty<=0 or basis_qty>=1000000000000 or scale(basis_qty)>6
   or cumulative_qty<0 or cumulative_qty>basis_qty or scale(cumulative_qty)>6 then raise exception 'INVALID_VALUATION_BASIS'; end if;
 numerator:=(basis_value*1000000000000000000)*(cumulative_qty*1000000);
 denominator:=basis_qty*1000000;
 allocated:=div(numerator,denominator);
 if mod(numerator,denominator)*2>=denominator then allocated:=allocated+1; end if;
 return allocated*0.000000000000000001;
end $$;

create function piko_private._s2_wac(basis_value numeric,basis_qty numeric) returns numeric
language plpgsql immutable set search_path='' as $$
declare numerator numeric; denominator numeric; average_units numeric; average numeric;
begin
 if basis_value is null or basis_qty is null or basis_value<0 or basis_value>=10000000000000000000000000000
   or scale(basis_value)>18 or basis_qty<=0 or basis_qty>=1000000000000 or scale(basis_qty)>6 then raise exception 'INVALID_VALUATION_BASIS'; end if;
 numerator:=(basis_value*1000000000000000000)*1000000000000000000;
 denominator:=basis_qty*1000000;
 average_units:=div(numerator,denominator);
 if mod(numerator,denominator)*2>=denominator then average_units:=average_units+1; end if;
 average:=average_units*0.000000000000000000000000000001;
 if average>=10000000000000000 then raise exception 'VALUATION_OVERFLOW'; end if;
 return average;
end $$;

create function piko_private._s2_actor(roles text[]) returns piko_private.app_users
language plpgsql security definer set search_path='' as $$
declare actor piko_private.app_users;
begin
 actor:=piko_private.actor(false);
 if roles is null or not(actor.role=any(roles)) then raise exception using errcode='42501',message='FORBIDDEN'; end if;
 return actor;
end $$;

create function piko_private._s2_claim(kind text,key uuid,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor piko_private.app_users; fingerprint text; operation uuid; prior piko_private.posting_operations;
begin
 actor:=piko_private.actor(false);
 if kind is null or kind not in ('usage','request','decision','purchase','receiving','approval','valuation','cancel')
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

create function piko_private._s2_complete(operation uuid,result jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor piko_private.app_users;
begin
 actor:=piko_private.actor(false);
 if result is null or jsonb_typeof(result)<>'object' then raise exception 'INVALID_OPERATION_RESULT'; end if;
 update piko_private.posting_operations o set result=_s2_complete.result where o.id=operation
   and o.actor_id=actor.user_id and o.result is null;
 if not found then raise exception 'OPERATION_NOT_PENDING'; end if;
 return result;
end $$;

create function piko_private._s2_require_completed_operation() returns trigger
language plpgsql security definer set search_path='' as $$
declare committed_result jsonb;
begin
 -- Read the final row: the INSERT event's snapshot still has the pending NULL result.
 select result into committed_result from piko_private.posting_operations where id=new.id;
 if not found or committed_result is null then raise exception 'OPERATION_INCOMPLETE'; end if;
 return null;
end $$;
create constraint trigger posting_operation_must_complete
 after insert or update on piko_private.posting_operations
 deferrable initially deferred for each row execute function piko_private._s2_require_completed_operation();

create function piko_private._s2_record_movement_order() returns trigger
language plpgsql security definer set search_path='' as $$
declare next_sequence bigint;
begin
 perform 1 from piko_private.items where id=new.item_id for update;
 select coalesce(max(sequence),0)+1 into next_sequence from piko_private.movement_order where item_id=new.item_id;
 insert into piko_private.movement_order(movement_id,item_id,sequence) values(new.id,new.item_id,next_sequence);
 if new.movement_type='OPENING_BALANCE' then
   insert into piko_private.valuation_events(item_id,movement_id,operation_id,generation,sequence,delta_value,quantity_after,value_after,avg_after,cost_is_complete,posted_by,posted_at)
     values(new.item_id,new.id,new.operation_id,1,next_sequence,null,new.delta_base_qty,null,null,false,new.posted_by,new.posted_at);
 end if;
 return new;
end $$;
create trigger inventory_record_order after insert on piko_private.inventory_movements for each row execute function piko_private._s2_record_movement_order();

create function piko_private._s2_post_movement(operation uuid,item uuid,movement_type text,quantity text,unit text,unit_cost text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor piko_private.app_users; product piko_private.items; balance piko_private.stock_balances;
 op piko_private.posting_operations; q numeric; delta numeric; price numeric; next_qty numeric;
 next_value numeric; next_average numeric; next_basis_qty numeric; next_basis_value numeric; next_complete boolean;
 delta_value numeric; before_allocated numeric; after_allocated numeric; movement uuid; movement_sequence bigint; output jsonb;
begin
 if movement_type='RECEIVING' then actor:=piko_private._s2_actor(array['purchaser','management']);
 elsif movement_type in ('NON_SALE_USAGE','WASTE','SALE_FALLBACK','CSV_SALE') then actor:=piko_private._s2_actor(array['barista','management']);
 else raise exception 'INVALID_MOVEMENT_TYPE'; end if;
 select * into op from piko_private.posting_operations o where o.id=operation and o.actor_id=actor.user_id and o.result is null for update;
 if not found or (movement_type='RECEIVING' and op.kind<>'receiving')
   or (movement_type<>'RECEIVING' and op.kind<>'usage') then raise exception 'OPERATION_NOT_PENDING'; end if;
 select * into product from piko_private.items where id=item for update;
 if not found then raise exception 'NOT_FOUND'; end if;
 if not product.is_active then raise exception 'INACTIVE_ITEM'; end if;
 if product.base_unit<>unit then raise exception 'UNIT_CONFLICT'; end if;
 q:=piko_private.qty(quantity,unit);
 if q<=0 then raise exception 'INVALID_QUANTITY'; end if;
 price:=piko_private._s2_cost(unit_cost);
 if movement_type<>'RECEIVING' and price is not null then raise exception 'INVALID_COST_SOURCE'; end if;
 select * into balance from piko_private.stock_balances where item_id=item for update;
 if not found then raise exception 'OPENING_REQUIRED'; end if;
 delta:=case when movement_type='RECEIVING' then q else -q end;
 next_qty:=balance.qty_base+delta;
 if next_qty<0 then raise exception 'INSUFFICIENT_STOCK'; end if;
 if next_qty>=1000000000000 then raise exception 'INVALID_QUANTITY'; end if;
 next_complete:=balance.cost_is_complete;
 next_value:=balance.inventory_value; next_average:=balance.avg_cost;
 next_basis_qty:=balance.basis_qty; next_basis_value:=balance.basis_value;
 if movement_type='RECEIVING' then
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

revoke all on all functions in schema piko_private from public,anon,authenticated;
