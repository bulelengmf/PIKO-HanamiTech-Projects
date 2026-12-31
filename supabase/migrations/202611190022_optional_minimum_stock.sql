-- Unset minimum stock is NULL, never an invented threshold.
alter table piko_private.items alter column minimum_qty drop not null;
create or replace function public.piko_save_item(p_id uuid,p_category uuid,p_sku text,p_name text,p_unit text,p_minimum text,p_active boolean) returns uuid language plpgsql security definer set search_path='' as $$
declare u piko_private.app_users; previous piko_private.items; target uuid; minimum numeric;
begin
 u:=piko_private.actor(true);minimum:=case when p_minimum is null then null else piko_private.qty(p_minimum,p_unit) end;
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
notify pgrst,'reload schema';
