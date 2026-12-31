-- Derive request completion from authoritative receiving and close-remainder state.
create or replace function public.piko_requests(p_id uuid default null,p_offset integer default 0,p_limit integer default 25) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor piko_private.app_users; result_rows jsonb; total integer;
begin
 actor:=piko_private._s2_actor(array['barista','purchaser','management']);
 if p_offset is null or p_limit is null or p_offset<0 or p_offset>100000 or p_limit<1 or p_limit>100 then raise exception 'INVALID_PAGINATION'; end if;
 select count(*)::integer into total from piko_private.purchase_requests r where p_id is null or r.id=p_id;
 select coalesce(jsonb_agg(q.entry order by q.requested_at desc,q.id desc),'[]'::jsonb) into result_rows from (
   select r.id,r.requested_at,jsonb_build_object('id',r.id,'notes',r.notes,'requested_by',requester.display_name,'requested_at',r.requested_at,
    'revision',r.revision,'status',case
      when bool_and(l.decision='not_bought') then 'not_bought'
      when bool_or(l.decision='pending') then 'pending'
      when bool_or(l.decision='buy') and bool_and(l.decision<>'buy' or
        (pl.id is not null and pl.ordered_qty>=l.requested_qty and
          (pl.remaining_closed or pl.received_qty>=pl.ordered_qty))) then 'completed'
      else 'processing' end,
    'lines',jsonb_agg(jsonb_build_object('id',l.id,'item_id',l.item_id,'sku',i.sku,'name',i.name,'base_unit',l.base_unit,
      'quantity',trim_scale(l.requested_qty)::text,'decision',l.decision,'reason',l.decision_reason,'revision',l.revision,
      'decided_by',decider.display_name,'decided_at',l.decided_at) order by i.name,l.id)) entry
   from piko_private.purchase_requests r join piko_private.app_users requester on requester.user_id=r.requested_by
    join piko_private.purchase_request_lines l on l.request_id=r.id join piko_private.items i on i.id=l.item_id
    left join piko_private.app_users decider on decider.user_id=l.decided_by
    left join piko_private.purchase_lines pl on pl.request_line_id=l.id
   where p_id is null or r.id=p_id group by r.id,requester.display_name
   order by r.requested_at desc,r.id desc limit p_limit offset p_offset
 ) q;
 return jsonb_build_object('rows',result_rows,'total',total);
end $$;

revoke all on function public.piko_requests(uuid,integer,integer) from public,anon;
grant execute on function public.piko_requests(uuid,integer,integer) to authenticated;
notify pgrst,'reload schema';
