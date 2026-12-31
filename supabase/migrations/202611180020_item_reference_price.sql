-- Reference prices guide Management; they never enter physical or valuation ledgers.
alter table piko_private.items
  add column reference_price_idr numeric(28,12)
  check (reference_price_idr >= 0 and reference_price_idr < 10000000000000000);

create function public.piko_save_item(
  p_id uuid,p_category uuid,p_sku text,p_name text,p_unit text,
  p_minimum text,p_active boolean,p_reference_price text
) returns uuid language plpgsql security definer set search_path='' as $$
declare target uuid; previous numeric; price numeric; actor piko_private.app_users;
begin
  actor:=piko_private.actor(true);
  price:=piko_private._s2_cost(p_reference_price);
  if p_reference_price is not null and price is null then raise exception 'INVALID_REFERENCE_PRICE'; end if;
  target:=public.piko_save_item(p_id,p_category,p_sku,p_name,p_unit,p_minimum,p_active);
  select reference_price_idr into previous from piko_private.items where id=target for update;
  if previous is distinct from price then
    update piko_private.items set reference_price_idr=price where id=target;
    insert into piko_private.audit_events(actor_id,action,entity_id,metadata)
      values(actor.user_id,'ITEM_REFERENCE_PRICE_CHANGED',target,
        jsonb_build_object('before',case when previous is null then null else trim_scale(previous)::text end,
                           'after',case when price is null then null else trim_scale(price)::text end));
  end if;
  return target;
end $$;

create or replace function public.piko_stock() returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor piko_private.app_users;
begin
  actor:=piko_private.actor(false);
  return coalesce((
    select jsonb_agg(
      jsonb_build_object('id',i.id,'category_id',i.category_id,'category',c.name,
        'name',i.name,'sku',i.sku,'base_unit',i.base_unit,
        'minimum_qty',i.minimum_qty::text,'is_active',i.is_active,
        'quantity',b.qty_base::text,'revision',b.revision)
      || case when actor.role='management' then
          jsonb_build_object('cost_is_complete',b.cost_is_complete,
            'reference_price_idr',case when i.reference_price_idr is null then null else trim_scale(i.reference_price_idr)::text end)
         else '{}'::jsonb end order by i.name,i.id)
    from piko_private.items i join piko_private.categories c on c.id=i.category_id
    left join piko_private.stock_balances b on b.item_id=i.id
    where i.is_active or actor.role='management'), '[]'::jsonb);
end $$;

revoke all on function public.piko_save_item(uuid,uuid,text,text,text,text,boolean,text) from public,anon;
grant execute on function public.piko_save_item(uuid,uuid,text,text,text,text,boolean,text) to authenticated;
notify pgrst,'reload schema';
