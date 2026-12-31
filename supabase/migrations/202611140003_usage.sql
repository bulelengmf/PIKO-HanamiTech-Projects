-- Slice 2 usage/waste vertical slice; previous migrations remain immutable.
create unique index manual_usages_fallback_identity_unique
 on piko_private.manual_usages(source,reference,item_id) where kind='SALE_FALLBACK';
create index manual_usages_fallback_coverage
 on piko_private.manual_usages(item_id,source,window_start,window_end) where kind='SALE_FALLBACK';
create index inventory_history_item_time on piko_private.inventory_movements(item_id,posted_at desc,id desc);
create index inventory_history_time on piko_private.inventory_movements(posted_at desc,id desc);

create function public.piko_post_usage(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare
 actor piko_private.app_users; field text; optional_value text; item uuid; q numeric;
 unit text; usage_kind text; usage_reason text; usage_note text; sale_source text; sale_reference text;
 start_text text; end_text text; sale_start timestamptz; sale_end timestamptz;
 canonical jsonb; claim jsonb; operation uuid; posted jsonb; usage_id uuid; output jsonb;
 -- Match String.trim for direct RPC callers as well as the HTTP validator.
 trim_chars constant text := E' \t\n\r\f' || chr(11) || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
 time_pattern constant text := '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]([.][0-9]{1,6})?(Z|[+-][0-9]{2}:[0-5][0-9])$';
begin
 actor:=piko_private._s2_actor(array['barista','management']);
 if p_key is null or jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'INVALID_USAGE'; end if;
 if octet_length(p_payload::text)>16384 then raise exception 'USAGE_PAYLOAD_TOO_LARGE'; end if;
 if exists(select 1 from jsonb_object_keys(p_payload) as fields(name)
   where name not in ('item_id','quantity','expected_unit','kind','reason','note','source','reference','window_start','window_end')) then
   raise exception 'INVALID_USAGE_FIELDS';
 end if;
 foreach field in array array['item_id','quantity','expected_unit','kind','reason'] loop
   if jsonb_typeof(p_payload->field) is distinct from 'string' then raise exception 'INVALID_USAGE_FIELD'; end if;
 end loop;
 foreach field in array array['note','source','reference','window_start','window_end'] loop
   if p_payload ? field and jsonb_typeof(p_payload->field) not in ('string','null') then raise exception 'INVALID_USAGE_FIELD'; end if;
 end loop;
 optional_value:=btrim(p_payload->>'item_id',trim_chars);
 if optional_value !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then raise exception 'INVALID_ID'; end if;
 item:=optional_value::uuid;
 unit:=p_payload->>'expected_unit';
 q:=piko_private.qty(btrim(p_payload->>'quantity',trim_chars),unit);
 if q<=0 then raise exception 'INVALID_QUANTITY'; end if;
 usage_kind:=p_payload->>'kind'; usage_reason:=p_payload->>'reason';
 if usage_kind not in ('NON_SALE_USAGE','WASTE','SALE_FALLBACK') then raise exception 'INVALID_USAGE_KIND'; end if;
 if usage_reason not in ('ROUTINE','EXPIRED','DAMAGED','LOST','OTHER')
   or (usage_kind='WASTE' and usage_reason='ROUTINE') then raise exception 'INVALID_USAGE_REASON'; end if;
 usage_note:=nullif(btrim(p_payload->>'note',trim_chars),'');
 sale_source:=nullif(btrim(p_payload->>'source',trim_chars),'');
 sale_reference:=nullif(btrim(p_payload->>'reference',trim_chars),'');
 start_text:=nullif(btrim(p_payload->>'window_start',trim_chars),''); end_text:=nullif(btrim(p_payload->>'window_end',trim_chars),'');
 if length(usage_note)>2000 or length(sale_source)>160 or length(sale_reference)>160
   or length(start_text)>40 or length(end_text)>40 then raise exception 'INVALID_USAGE_TEXT'; end if;
 if usage_reason<>'ROUTINE' and usage_note is null then raise exception 'USAGE_NOTE_REQUIRED'; end if;
 if usage_kind='SALE_FALLBACK' then
   if sale_source is null or sale_reference is null or start_text is null or end_text is null
     or start_text !~ time_pattern or end_text !~ time_pattern then raise exception 'INVALID_SALE_WINDOW'; end if;
   begin
     sale_start:=start_text::timestamptz; sale_end:=end_text::timestamptz;
   exception when invalid_datetime_format or datetime_field_overflow then raise exception 'INVALID_SALE_WINDOW';
   end;
   if not isfinite(sale_start) or not isfinite(sale_end) or sale_end<=sale_start then raise exception 'INVALID_SALE_WINDOW'; end if;
   start_text:=to_char(sale_start at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"');
   end_text:=to_char(sale_end at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"');
 elsif sale_source is not null or sale_reference is not null or start_text is not null or end_text is not null then
   raise exception 'INVALID_SALE_PROVENANCE';
 end if;
 canonical:=jsonb_build_object('item_id',item::text,'quantity',trim_scale(q)::text,'expected_unit',unit,
   'kind',usage_kind,'reason',usage_reason,'note',usage_note,'source',sale_source,'reference',sale_reference,
   'window_start',start_text,'window_end',end_text);
 claim:=piko_private._s2_claim('usage',p_key,canonical);
 if (claim->>'replay')::boolean then return claim->'result'; end if;
 operation:=(claim->>'id')::uuid;
 if usage_kind='SALE_FALLBACK' then
   -- Serialize source coverage checks across different keys and actors before locking stock.
   perform pg_advisory_xact_lock(hashtextextended(jsonb_build_array(item::text,sale_source)::text,0));
   if exists(select 1 from piko_private.manual_usages u where u.item_id=item and u.kind='SALE_FALLBACK' and u.source=sale_source
     and (u.reference=sale_reference or (sale_start<u.window_end and sale_end>u.window_start))) then
     raise exception 'SALE_COVERAGE_CONFLICT';
   end if;
 end if;
 posted:=piko_private._s2_post_movement(operation,item,usage_kind,trim_scale(q)::text,unit);
 insert into piko_private.manual_usages(operation_id,item_id,qty,kind,reason,note,source,reference,window_start,window_end,posted_by,movement_id)
   values(operation,item,q,usage_kind,usage_reason,usage_note,sale_source,sale_reference,sale_start,sale_end,actor.user_id,(posted->>'movementId')::uuid)
   returning id into usage_id;
 insert into piko_private.audit_events(actor_id,action,entity_id,operation_id,metadata)
   values(actor.user_id,'USAGE_POSTED',usage_id,operation,jsonb_build_object('itemId',item,'movementId',posted->'movementId',
     'kind',usage_kind,'reason',usage_reason,'quantity',trim_scale(q)::text,'unit',unit,'source',sale_source,'reference',sale_reference,
     'window_start',start_text,'window_end',end_text));
 output:=jsonb_build_object('usageId',usage_id,'movementId',posted->'movementId','itemId',item,'quantity',posted->'quantity',
   'revision',posted->'revision','committedAt',now());
 return piko_private._s2_complete(operation,output);
end $$;

create function public.piko_movement_history(p_item uuid default null,p_offset integer default 0,p_limit integer default 25) returns jsonb
language plpgsql stable security definer set search_path='' set timezone='UTC' as $$
declare actor piko_private.app_users; history_rows jsonb; total integer;
begin
 actor:=piko_private._s2_actor(array['barista','purchaser','management']);
 if p_offset is null or p_limit is null or p_offset<0 or p_offset>100000 or p_limit<1 or p_limit>100 then raise exception 'INVALID_PAGINATION'; end if;
 select count(*)::integer into total from piko_private.inventory_movements m
   where (p_item is null or m.item_id=p_item) and (actor.role<>'purchaser' or m.movement_type='RECEIVING');
 select coalesce(jsonb_agg(h.entry order by h.posted_at desc,h.id desc),'[]'::jsonb) into history_rows from (
   select m.id,m.posted_at,jsonb_build_object('id',m.id,'item_id',m.item_id,'name',i.name,'sku',i.sku,'base_unit',i.base_unit,
     'movement_type',m.movement_type,'quantity',trim_scale(m.delta_base_qty)::text,'posted_at',m.posted_at,'actor',a.display_name,
     'reason',u.reason,'note',u.note,'source',u.source,'reference',u.reference,'window_start',u.window_start,'window_end',u.window_end) as entry
   from piko_private.inventory_movements m join piko_private.items i on i.id=m.item_id
     join piko_private.app_users a on a.user_id=m.posted_by left join piko_private.manual_usages u on u.movement_id=m.id
   where (p_item is null or m.item_id=p_item) and (actor.role<>'purchaser' or m.movement_type='RECEIVING')
   order by m.posted_at desc,m.id desc limit p_limit offset p_offset
 ) h;
 return jsonb_build_object('rows',history_rows,'total',total);
end $$;

create function public.piko_usage_operation(p_key uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor piko_private.app_users; operation piko_private.posting_operations; output jsonb;
begin
 actor:=piko_private._s2_actor(array['barista','management']);
 if p_key is null then raise exception 'INVALID_ID'; end if;
 select * into operation from piko_private.posting_operations where kind='usage' and idempotency_key=p_key;
 if not found then return jsonb_build_object('status','unknown'); end if;
 if operation.actor_id<>actor.user_id then raise exception using errcode='42501',message='FORBIDDEN'; end if;
 if operation.result is null then return jsonb_build_object('status','unknown'); end if;
 output:=jsonb_build_object('usageId',operation.result->'usageId','movementId',operation.result->'movementId',
   'itemId',operation.result->'itemId','quantity',operation.result->'quantity','revision',operation.result->'revision',
   'committedAt',operation.result->'committedAt');
 return jsonb_build_object('status','committed','result',output);
end $$;

revoke all on function public.piko_post_usage(uuid,jsonb),public.piko_movement_history(uuid,integer,integer),public.piko_usage_operation(uuid) from public,anon;
grant execute on function public.piko_post_usage(uuid,jsonb),public.piko_movement_history(uuid,integer,integer),public.piko_usage_operation(uuid) to authenticated;
notify pgrst,'reload schema';
