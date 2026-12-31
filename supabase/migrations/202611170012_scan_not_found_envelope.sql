create or replace function public.piko_scan_item(p_code text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb; normalized text;
begin
 perform piko_private._s2_actor(array['barista','purchaser','management']);
 if p_code is null or length(p_code)>160 then raise exception 'INVALID_BARCODE'; end if;
 normalized:=btrim(p_code);
 if normalized<>'' then
  select jsonb_build_object('id',i.id,'sku',i.sku,'name',i.name,'category',c.name,'base_unit',i.base_unit,'is_active',i.is_active,
   'label_available',exists(select 1 from piko_private.inventory_movements m where m.item_id=i.id and m.movement_type='RECEIVING'))
   into result from piko_private.items i join piko_private.categories c on c.id=i.category_id
   where i.id::text=normalized or upper(i.sku)=upper(normalized) limit 1;
 end if;
 return jsonb_build_object('item',result);
end $$;
revoke all on function public.piko_scan_item(text) from public,anon;
grant execute on function public.piko_scan_item(text) to authenticated;
notify pgrst,'reload schema';
