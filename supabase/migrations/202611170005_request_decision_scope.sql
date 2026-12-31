-- Qualify the request foreign key comparison to avoid PL/pgSQL name ambiguity.
create or replace function public.piko_decide_request_line(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare actor piko_private.app_users; line_id uuid; expected_revision bigint; decision_text text; reason_text text;
 v_request_id uuid; line_row piko_private.purchase_request_lines; request_revision bigint; canonical jsonb; claim jsonb;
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
 select l.request_id into v_request_id from piko_private.purchase_request_lines l where l.id=line_id;
 if not found then raise exception 'REQUEST_LINE_NOT_FOUND'; end if;
 select r.revision into request_revision from piko_private.purchase_requests r where r.id=v_request_id for update;
 select l.* into line_row from piko_private.purchase_request_lines l where l.id=line_id and l.request_id=v_request_id for update;
 if not found then raise exception 'REQUEST_LINE_NOT_FOUND'; end if;
 if line_row.revision<>expected_revision then raise exception 'REVISION_CONFLICT'; end if;
 if line_row.decision<>'pending' then raise exception 'LINE_ALREADY_DECIDED'; end if;
 update piko_private.purchase_request_lines set decision=decision_text,decision_reason=reason_text,
   decided_by=actor.user_id,decided_at=now(),revision=revision+1 where id=line_id returning revision into next_revision;
 update piko_private.purchase_requests set revision=revision+1 where id=v_request_id;
 insert into piko_private.audit_events(actor_id,action,entity_id,operation_id,metadata)
   values(actor.user_id,'PURCHASE_LINE_DECIDED',line_id,operation,jsonb_build_object('requestId',v_request_id,'decision',decision_text,'reason',reason_text,'revision',next_revision));
 output:=jsonb_build_object('requestId',v_request_id,'lineId',line_id,'revision',next_revision,'committedAt',now());
 return piko_private._s2_complete(operation,output);
end $$;
notify pgrst,'reload schema';
