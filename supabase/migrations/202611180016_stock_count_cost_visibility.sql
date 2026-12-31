-- Barista receives quantity and variance only; approved unit cost stays Management-only at the RPC boundary.
create or replace function piko_private._count_result(p_id uuid) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('id',c.id,'status',c.status,'revision',c.revision,'created_by',c.created_by,
 'created_at',c.created_at,'submitted_at',c.submitted_at,'approved_at',c.approved_at,'posted_at',c.posted_at,
 'approved_by',c.approved_by,'posting_operation_id',c.posting_operation_id,
 'lines',coalesce((select jsonb_agg(jsonb_build_object('item_id',l.item_id,'sku',i.sku,'name',i.name,
  'base_unit',l.base_unit,'system_qty_snapshot',trim_scale(l.system_qty_snapshot)::text,
  'stock_revision_snapshot',l.stock_revision_snapshot,'physical_qty',case when l.physical_qty is null then null else trim_scale(l.physical_qty)::text end,
  'variance',case when l.physical_qty is null then null else trim_scale(l.physical_qty-l.system_qty_snapshot)::text end,
  'adjustment_movement_id',l.adjustment_movement_id)
  || case when (piko_private.actor(false)).role='management' then jsonb_build_object('positive_unit_cost',case when l.positive_unit_cost is null then null else trim_scale(l.positive_unit_cost)::text end) else '{}'::jsonb end
  order by i.name)
  from piko_private.stock_count_lines l join piko_private.items i on i.id=l.item_id where l.count_id=c.id),'[]'::jsonb))
 from piko_private.stock_counts c where c.id=p_id
$$;
