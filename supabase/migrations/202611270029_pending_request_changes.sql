-- Request owners may correct or cancel only lines that are still pending.
alter table piko_private.purchase_request_lines drop constraint purchase_request_lines_decision_check;
alter table piko_private.purchase_request_lines add constraint purchase_request_lines_decision_check
  check (decision in ('pending','buy','not_bought','cancelled'));
alter table piko_private.purchase_request_lines add constraint purchase_request_lines_cancel_reason_check
  check (decision<>'cancelled' or (decision_reason is not null and length(trim(decision_reason))>0)) not valid;

create function public.piko_edit_request_line(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare actor piko_private.app_users; line_id uuid; expected_revision bigint; line_qty numeric; line_unit text;
 v_request_id uuid; owner_id uuid; line_row piko_private.purchase_request_lines; canonical jsonb; claim jsonb;
 operation uuid; next_revision bigint; output jsonb;
 trim_chars constant text:=E' \t\n\r\f'||chr(11)||U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
begin
 actor:=piko_private._s2_actor(array['barista','management']);
 if p_key is null or jsonb_typeof(p_payload) is distinct from 'object'
  or exists(select 1 from jsonb_object_keys(p_payload) f(name) where name not in ('line_id','revision','quantity','expected_unit'))
  or jsonb_typeof(p_payload->'line_id') is distinct from 'string'
  or jsonb_typeof(p_payload->'revision') is distinct from 'number'
  or jsonb_typeof(p_payload->'quantity') is distinct from 'string'
  or jsonb_typeof(p_payload->'expected_unit') is distinct from 'string'
  or p_payload->>'line_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  or p_payload->>'revision' !~ '^[1-9][0-9]{0,15}$' then raise exception 'INVALID_REQUEST_CHANGE'; end if;
 line_id:=(p_payload->>'line_id')::uuid;expected_revision:=(p_payload->>'revision')::bigint;line_unit:=p_payload->>'expected_unit';
 line_qty:=piko_private.qty(btrim(p_payload->>'quantity',trim_chars),line_unit);
 canonical:=jsonb_build_object('action','edit','line_id',line_id,'revision',expected_revision,'quantity',trim_scale(line_qty)::text,'expected_unit',line_unit);
 claim:=piko_private._s2_claim('decision',p_key,canonical);if(claim->>'replay'='true')then return claim->'result';end if;operation:=(claim->>'id')::uuid;
 select l.request_id into v_request_id from piko_private.purchase_request_lines l where l.id=line_id;if not found then raise exception 'REQUEST_LINE_NOT_FOUND';end if;
 select r.requested_by into owner_id from piko_private.purchase_requests r where r.id=v_request_id for update;
 if owner_id<>actor.user_id and actor.role<>'management' then raise exception using errcode='42501',message='FORBIDDEN';end if;
 select l.* into line_row from piko_private.purchase_request_lines l where l.id=line_id and l.request_id=v_request_id for update;
 if line_row.revision<>expected_revision then raise exception 'REVISION_CONFLICT';end if;
 if line_row.decision<>'pending' then raise exception 'REQUEST_LINE_NOT_PENDING';end if;
 if line_row.base_unit<>line_unit then raise exception 'UNIT_CONFLICT';end if;
 update piko_private.purchase_request_lines set requested_qty=line_qty,revision=revision+1 where id=line_id returning revision into next_revision;
 update piko_private.purchase_requests set revision=revision+1 where id=v_request_id;
 insert into piko_private.audit_events(actor_id,action,entity_id,operation_id,metadata) values(actor.user_id,'PURCHASE_REQUEST_LINE_EDITED',line_id,operation,
  jsonb_build_object('requestId',v_request_id,'previousQuantity',trim_scale(line_row.requested_qty)::text,'quantity',trim_scale(line_qty)::text,'revision',next_revision));
 output:=jsonb_build_object('requestId',v_request_id,'lineId',line_id,'revision',next_revision,'quantity',trim_scale(line_qty)::text,'committedAt',now());
 return piko_private._s2_complete(operation,output);
end $$;

create function public.piko_cancel_request_line(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare actor piko_private.app_users; line_id uuid; expected_revision bigint; reason_text text;
 v_request_id uuid; owner_id uuid; line_row piko_private.purchase_request_lines; canonical jsonb; claim jsonb;
 operation uuid; next_revision bigint; output jsonb;
 trim_chars constant text:=E' \t\n\r\f'||chr(11)||U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
begin
 actor:=piko_private._s2_actor(array['barista','management']);
 if p_key is null or jsonb_typeof(p_payload) is distinct from 'object'
  or exists(select 1 from jsonb_object_keys(p_payload) f(name) where name not in ('line_id','revision','reason'))
  or jsonb_typeof(p_payload->'line_id') is distinct from 'string' or jsonb_typeof(p_payload->'revision') is distinct from 'number'
  or jsonb_typeof(p_payload->'reason') is distinct from 'string'
  or p_payload->>'line_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  or p_payload->>'revision' !~ '^[1-9][0-9]{0,15}$' then raise exception 'INVALID_REQUEST_CHANGE';end if;
 line_id:=(p_payload->>'line_id')::uuid;expected_revision:=(p_payload->>'revision')::bigint;reason_text:=nullif(btrim(p_payload->>'reason',trim_chars),'');
 if reason_text is null or length(reason_text)>2000 then raise exception 'CANCEL_REASON_REQUIRED';end if;
 canonical:=jsonb_build_object('action','cancel_line','line_id',line_id,'revision',expected_revision,'reason',reason_text);
 claim:=piko_private._s2_claim('decision',p_key,canonical);if(claim->>'replay'='true')then return claim->'result';end if;operation:=(claim->>'id')::uuid;
 select l.request_id into v_request_id from piko_private.purchase_request_lines l where l.id=line_id;if not found then raise exception 'REQUEST_LINE_NOT_FOUND';end if;
 select r.requested_by into owner_id from piko_private.purchase_requests r where r.id=v_request_id for update;
 if owner_id<>actor.user_id and actor.role<>'management' then raise exception using errcode='42501',message='FORBIDDEN';end if;
 select l.* into line_row from piko_private.purchase_request_lines l where l.id=line_id and l.request_id=v_request_id for update;
 if line_row.revision<>expected_revision then raise exception 'REVISION_CONFLICT';end if;
 if line_row.decision<>'pending' then raise exception 'REQUEST_LINE_NOT_PENDING';end if;
 update piko_private.purchase_request_lines set decision='cancelled',decision_reason=reason_text,decided_by=actor.user_id,decided_at=now(),revision=revision+1 where id=line_id returning revision into next_revision;
 update piko_private.purchase_requests set revision=revision+1 where id=v_request_id;
 insert into piko_private.audit_events(actor_id,action,entity_id,operation_id,metadata) values(actor.user_id,'PURCHASE_REQUEST_LINE_CANCELLED',line_id,operation,
  jsonb_build_object('requestId',v_request_id,'reason',reason_text,'revision',next_revision));
 output:=jsonb_build_object('requestId',v_request_id,'lineId',line_id,'revision',next_revision,'cancelled',true,'committedAt',now());
 return piko_private._s2_complete(operation,output);
end $$;

create function public.piko_cancel_request(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare actor piko_private.app_users; v_request_id uuid; expected_revision bigint; reason_text text;
 request_row piko_private.purchase_requests; canonical jsonb; claim jsonb; operation uuid; next_revision bigint; line_count integer; output jsonb;
 trim_chars constant text:=E' \t\n\r\f'||chr(11)||U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
begin
 actor:=piko_private._s2_actor(array['barista','management']);
 if p_key is null or jsonb_typeof(p_payload) is distinct from 'object'
  or exists(select 1 from jsonb_object_keys(p_payload) f(name) where name not in ('request_id','revision','reason'))
  or jsonb_typeof(p_payload->'request_id') is distinct from 'string' or jsonb_typeof(p_payload->'revision') is distinct from 'number'
  or jsonb_typeof(p_payload->'reason') is distinct from 'string'
  or p_payload->>'request_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  or p_payload->>'revision' !~ '^[1-9][0-9]{0,15}$' then raise exception 'INVALID_REQUEST_CHANGE';end if;
 v_request_id:=(p_payload->>'request_id')::uuid;expected_revision:=(p_payload->>'revision')::bigint;reason_text:=nullif(btrim(p_payload->>'reason',trim_chars),'');
 if reason_text is null or length(reason_text)>2000 then raise exception 'CANCEL_REASON_REQUIRED';end if;
 canonical:=jsonb_build_object('action','cancel_request','request_id',v_request_id,'revision',expected_revision,'reason',reason_text);
 claim:=piko_private._s2_claim('decision',p_key,canonical);if(claim->>'replay'='true')then return claim->'result';end if;operation:=(claim->>'id')::uuid;
 select r.* into request_row from piko_private.purchase_requests r where r.id=v_request_id for update;if not found then raise exception 'REQUEST_NOT_FOUND';end if;
 if request_row.requested_by<>actor.user_id then raise exception using errcode='42501',message='FORBIDDEN';end if;
 if request_row.revision<>expected_revision then raise exception 'REVISION_CONFLICT';end if;
 perform 1 from piko_private.purchase_request_lines l where l.request_id=v_request_id order by l.id for update;
 if exists(select 1 from piko_private.purchase_request_lines l where l.request_id=v_request_id and l.decision<>'pending') then raise exception 'REQUEST_NOT_FULLY_PENDING';end if;
 update piko_private.purchase_request_lines set decision='cancelled',decision_reason=reason_text,decided_by=actor.user_id,decided_at=now(),revision=revision+1 where request_id=v_request_id;
 get diagnostics line_count=row_count;
 update piko_private.purchase_requests set revision=revision+1 where id=v_request_id returning revision into next_revision;
 insert into piko_private.audit_events(actor_id,action,entity_id,operation_id,metadata) values(actor.user_id,'PURCHASE_REQUEST_CANCELLED',v_request_id,operation,
  jsonb_build_object('reason',reason_text,'lineCount',line_count,'revision',next_revision));
 output:=jsonb_build_object('requestId',v_request_id,'revision',next_revision,'cancelled',true,'committedAt',now());
 return piko_private._s2_complete(operation,output);
end $$;

create or replace function public.piko_requests(p_id uuid default null,p_offset integer default 0,p_limit integer default 25) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor piko_private.app_users; result_rows jsonb; total integer;
begin
 actor:=piko_private._s2_actor(array['barista','purchaser','management']);
 if p_offset is null or p_limit is null or p_offset<0 or p_offset>100000 or p_limit<1 or p_limit>100 then raise exception 'INVALID_PAGINATION';end if;
 select count(*)::integer into total from piko_private.purchase_requests r where p_id is null or r.id=p_id;
 select coalesce(jsonb_agg(q.entry order by q.requested_at desc,q.id desc),'[]'::jsonb) into result_rows from(
  select r.id,r.requested_at,jsonb_build_object('id',r.id,'notes',r.notes,'requested_by',requester.display_name,'requested_at',r.requested_at,
   'revision',r.revision,'can_modify',(r.requested_by=actor.user_id or actor.role='management') and bool_or(l.decision='pending'),'status',case
    when bool_and(l.decision='cancelled') then 'cancelled'
    when bool_and(l.decision in('not_bought','cancelled')) then 'not_bought'
    when bool_or(l.decision='pending') then 'pending'
    when bool_or(l.decision='buy') and bool_and(l.decision<>'buy' or(pl.id is not null and pl.ordered_qty>=l.requested_qty and(pl.remaining_closed or pl.received_qty>=pl.ordered_qty))) then 'completed'
    else 'processing' end,
   'lines',jsonb_agg(jsonb_build_object('id',l.id,'item_id',l.item_id,'sku',i.sku,'name',i.name,'base_unit',l.base_unit,
    'quantity',trim_scale(l.requested_qty)::text,'decision',l.decision,'reason',l.decision_reason,'revision',l.revision,
    'decided_by',decider.display_name,'decided_at',l.decided_at) order by i.name,l.id)) entry
  from piko_private.purchase_requests r join piko_private.app_users requester on requester.user_id=r.requested_by
   join piko_private.purchase_request_lines l on l.request_id=r.id join piko_private.items i on i.id=l.item_id
   left join piko_private.app_users decider on decider.user_id=l.decided_by left join piko_private.purchase_lines pl on pl.request_line_id=l.id
  where p_id is null or r.id=p_id group by r.id,requester.display_name,actor.user_id
  order by r.requested_at desc,r.id desc limit p_limit offset p_offset)q;
 return jsonb_build_object('rows',result_rows,'total',total);
end $$;

revoke all on function public.piko_edit_request_line(uuid,jsonb),public.piko_cancel_request_line(uuid,jsonb),public.piko_cancel_request(uuid,jsonb) from public,anon;
grant execute on function public.piko_edit_request_line(uuid,jsonb),public.piko_cancel_request_line(uuid,jsonb),public.piko_cancel_request(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
