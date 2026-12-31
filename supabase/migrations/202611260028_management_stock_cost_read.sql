-- Management sees the same current projection used by the stock ledger; other roles receive no cost keys.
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
            'average_unit_cost',case when b.avg_cost is null then null else trim_scale(b.avg_cost)::text end,
            'inventory_value',case when b.inventory_value is null then null else trim_scale(b.inventory_value)::text end,
            'reference_price_idr',case when i.reference_price_idr is null then null else trim_scale(i.reference_price_idr)::text end)
         else '{}'::jsonb end order by i.name,i.id)
    from piko_private.items i join piko_private.categories c on c.id=i.category_id
    left join piko_private.stock_balances b on b.item_id=i.id
    where i.is_active or actor.role='management'), '[]'::jsonb);
end $$;

revoke all on function public.piko_stock() from public,anon;
grant execute on function public.piko_stock() to authenticated;
notify pgrst,'reload schema';
