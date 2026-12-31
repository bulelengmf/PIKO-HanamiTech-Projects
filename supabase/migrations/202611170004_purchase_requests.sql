-- Multi-item requests and per-line purchasing decisions; no stock is posted here.
create function public.piko_submit_request(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare actor piko_private.app_users; field text; raw_line jsonb; line_item uuid; line_unit text; line_qty numeric;
 item_row piko_private.items; seen uuid[]:='{}'; canonical_lines jsonb; canonical jsonb; claim jsonb;
 operation uuid; request_id uuid; line_id uuid; output jsonb; note_text text;
 trim_chars constant text:=E' \t\n\r\f'||chr(11)||U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
begin
 actor:=piko_private._s2_actor(array['barista','management']);
 if p_key is null or jsonb_typeof(p_payload) is distinct from 'object'
   or exists(select 1 from jsonb_object_keys(p_payload) f(name) where name not in ('lines','notes'))
   or jsonb_typeof(p_payload->'lines') is distinct from 'array'
   or jsonb_array_length(p_payload->'lines') not between 1 and 100 then raise exception 'INVALID_REQUEST'; end if;
 if p_payload ? 'notes' and jsonb_typeof(p_payload->'notes') not in ('string','null') then raise exception 'INVALID_REQUEST'; end if;
 note_text:=nullif(btrim(p_payload->>'notes',trim_chars),'');
 if length(note_text)>2000 or octet_length(p_payload::text)>65536 then raise exception 'INVALID_REQUEST'; end if;
 -- Sort by item before validation and row locks; the same line set hashes identically on retry.
 for raw_line in select value from jsonb_array_elements(p_payload->'lines') order by value->>'item_id' loop
   if jsonb_typeof(raw_line) is distinct from 'object'
     or exists(select 1 from jsonb_object_keys(raw_line) f(name) where name not in ('item_id','quantity','expected_unit'))
     or jsonb_typeof(raw_line->'item_id') is distinct from 'string'
     or jsonb_typeof(raw_line->'quantity') is distinct from 'string'
     or jsonb_typeof(raw_line->'expected_unit') is distinct from 'string' then raise exception 'INVALID_REQUEST_LINE'; end if;
   if btrim(raw_line->>'item_id',trim_chars) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then raise exception 'INVALID_ID'; end if;
   line_item:=(raw_line->>'item_id')::uuid;
   if line_item=any(seen) then raise exception 'DUPLICATE_REQUEST_ITEM'; end if;
   seen:=array_append(seen,line_item);
   line_unit:=raw_line->>'expected_unit';
   line_qty:=piko_private.qty(btrim(raw_line->>'quantity',trim_chars),line_unit);
   select * into item_row from piko_private.items where id=line_item and is_active for share;
   if not found then raise exception 'ITEM_NOT_AVAILABLE'; end if;
   if item_row.base_unit<>line_unit then raise exception 'UNIT_CONFLICT'; end if;
 end loop;
 select jsonb_agg(jsonb_build_object('item_id',x.item_id,'quantity',x.quantity,'expected_unit',x.expected_unit) order by x.item_id)
   into canonical_lines from (
     select (v->>'item_id')::uuid item_id,trim_scale(piko_private.qty(btrim(v->>'quantity',trim_chars),v->>'expected_unit'))::text quantity,v->>'expected_unit' expected_unit
     from jsonb_array_elements(p_payload->'lines') v
   ) x;
 canonical:=jsonb_build_object('lines',canonical_lines,'notes',note_text);
 claim:=piko_private._s2_claim('request',p_key,canonical);
 if (claim->>'replay')::boolean then return claim->'result'; end if;
 operation:=(claim->>'id')::uuid;
 insert into piko_private.purchase_requests(operation_id,requested_by,notes) values(operation,actor.user_id,note_text) returning id into request_id;
 for raw_line in select value from jsonb_array_elements(canonical_lines) loop
   insert into piko_private.purchase_request_lines(request_id,item_id,requested_qty,base_unit)
    values(request_id,(raw_line->>'item_id')::uuid,(raw_line->>'quantity')::numeric,raw_line->>'expected_unit') returning id into line_id;
 end loop;
 insert into piko_private.audit_events(actor_id,action,entity_id,operation_id,metadata)
   values(actor.user_id,'PURCHASE_REQUESTED',request_id,operation,jsonb_build_object('lineCount',jsonb_array_length(canonical_lines),'lines',canonical_lines));
 output:=jsonb_build_object('requestId',request_id,'revision',1,'committedAt',now());
 return piko_private._s2_complete(operation,output);
end $$;

create function public.piko_decide_request_line(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare actor piko_private.app_users; line_id uuid; expected_revision bigint; decision_text text; reason_text text;
 request_id uuid; line_row piko_private.purchase_request_lines; request_revision bigint; canonical jsonb; claim jsonb;
 operation uuid; next_revision bigint; output jsonb;
 trim_chars constant text:=E' \t\n\r\f'||chr(11)||U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
begin
 actor:=piko_private._s2_actor(array['purchaser','management']);
 if p_key is null or jsonb_typeof(p_payload) is distinct from 'object'
   or exists(select 1 from jsonb_object_keys(p_payload) f(name) where name not in ('line_id','revision','decision','reason'))
   or jsonb_typeof(p_payload->'line_id') is distinct from 'string'
   or jsonb_typeof(p_payload->'revision') is distinct from 'number'
   or jsonb_typeof(p_payload->'decision') is distinct from 'string'
   or (p_payload ? 'reason' and jsonb_typeof(p_payload->'reason') not in ('string','null')) then raise exception 'INVALID_DECISION'; end if;
 if p_payload->>'line_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
   or p_payload->>'revision' !~ '^[1-9][0-9]{0,15}$' then raise exception 'INVALID_DECISION'; end if;
 line_id:=(p_payload->>'line_id')::uuid; expected_revision:=(p_payload->>'revision')::bigint;
 decision_text:=p_payload->>'decision';
 if decision_text not in ('buy','not_bought') then raise exception 'INVALID_DECISION'; end if;
 reason_text:=nullif(btrim(p_payload->>'reason',trim_chars),'');
 if length(reason_text)>2000 or (decision_text='not_bought' and reason_text is null) then raise exception 'DECISION_REASON_REQUIRED'; end if;
 canonical:=jsonb_build_object('line_id',line_id,'revision',expected_revision,'decision',decision_text,'reason',reason_text);
 claim:=piko_private._s2_claim('decision',p_key,canonical);
 if (claim->>'replay')::boolean then return claim->'result'; end if;
 operation:=(claim->>'id')::uuid;
 select l.request_id into request_id from piko_private.purchase_request_lines l where l.id=line_id;
 if not found then raise exception 'REQUEST_LINE_NOT_FOUND'; end if;
 select r.revision into request_revision from piko_private.purchase_requests r where r.id=request_id for update;
 select * into line_row from piko_private.purchase_request_lines l where l.id=line_id and l.request_id=request_id for update;
 if not found then raise exception 'REQUEST_LINE_NOT_FOUND'; end if;
 if line_row.revision<>expected_revision then raise exception 'REVISION_CONFLICT'; end if;
 if line_row.decision<>'pending' then raise exception 'LINE_ALREADY_DECIDED'; end if;
 update piko_private.purchase_request_lines set decision=decision_text,decision_reason=reason_text,
   decided_by=actor.user_id,decided_at=now(),revision=revision+1 where id=line_id returning revision into next_revision;
 update piko_private.purchase_requests set revision=revision+1 where id=request_id;
 insert into piko_private.audit_events(actor_id,action,entity_id,operation_id,metadata)
   values(actor.user_id,'PURCHASE_LINE_DECIDED',line_id,operation,jsonb_build_object('requestId',request_id,'decision',decision_text,'reason',reason_text,'revision',next_revision));
 output:=jsonb_build_object('requestId',request_id,'lineId',line_id,'revision',next_revision,'committedAt',now());
 return piko_private._s2_complete(operation,output);
end $$;

create function public.piko_requests(p_id uuid default null,p_offset integer default 0,p_limit integer default 25) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor piko_private.app_users; result_rows jsonb; total integer;
begin
 actor:=piko_private._s2_actor(array['barista','purchaser','management']);
 if p_offset is null or p_limit is null or p_offset<0 or p_offset>100000 or p_limit<1 or p_limit>100 then raise exception 'INVALID_PAGINATION'; end if;
 select count(*)::integer into total from piko_private.purchase_requests r where p_id is null or r.id=p_id;
 select coalesce(jsonb_agg(q.entry order by q.requested_at desc,q.id desc),'[]'::jsonb) into result_rows from (
   select r.id,r.requested_at,jsonb_build_object('id',r.id,'notes',r.notes,'requested_by',requester.display_name,'requested_at',r.requested_at,
    'revision',r.revision,'status',case when bool_and(l.decision='not_bought') then 'not_bought' when bool_or(l.decision='pending') then 'pending' else 'processing' end,
    'lines',jsonb_agg(jsonb_build_object('id',l.id,'item_id',l.item_id,'sku',i.sku,'name',i.name,'base_unit',l.base_unit,
      'quantity',trim_scale(l.requested_qty)::text,'decision',l.decision,'reason',l.decision_reason,'revision',l.revision,
      'decided_by',decider.display_name,'decided_at',l.decided_at) order by i.name,l.id)) entry
   from piko_private.purchase_requests r join piko_private.app_users requester on requester.user_id=r.requested_by
    join piko_private.purchase_request_lines l on l.request_id=r.id join piko_private.items i on i.id=l.item_id
    left join piko_private.app_users decider on decider.user_id=l.decided_by
   where p_id is null or r.id=p_id group by r.id,requester.display_name
   order by r.requested_at desc,r.id desc limit p_limit offset p_offset
 ) q;
 return jsonb_build_object('rows',result_rows,'total',total);
end $$;

create function public.piko_request_operation(p_key uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor piko_private.app_users; operation piko_private.posting_operations;
begin
 actor:=piko_private._s2_actor(array['barista','purchaser','management']);
 if p_key is null then raise exception 'INVALID_ID'; end if;
 select * into operation from piko_private.posting_operations where kind in ('request','decision') and idempotency_key=p_key;
 if not found then return jsonb_build_object('status','unknown'); end if;
 if operation.actor_id<>actor.user_id then raise exception using errcode='42501',message='FORBIDDEN'; end if;
 if operation.result is null then return jsonb_build_object('status','unknown'); end if;
 return jsonb_build_object('status','committed','result',operation.result);
end $$;

revoke all on function public.piko_submit_request(uuid,jsonb),public.piko_decide_request_line(uuid,jsonb),public.piko_requests(uuid,integer,integer),public.piko_request_operation(uuid) from public,anon;
grant execute on function public.piko_submit_request(uuid,jsonb),public.piko_decide_request_line(uuid,jsonb),public.piko_requests(uuid,integer,integer),public.piko_request_operation(uuid) to authenticated;
notify pgrst,'reload schema';
