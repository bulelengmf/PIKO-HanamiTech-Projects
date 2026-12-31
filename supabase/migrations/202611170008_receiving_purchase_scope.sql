-- Disambiguate the target purchase from purchase_lines.purchase_id in the receiving lock.
create or replace function public.piko_post_receiving(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare actor piko_private.app_users; v_purchase_id uuid; raw_line jsonb; canonical_lines jsonb; canonical jsonb; claim jsonb;
 operation uuid; receiving_id uuid; approval_id uuid; line_id uuid; expected_revision bigint; line_qty numeric; unit text;
 line_row piko_private.purchase_lines; movement jsonb; output_lines jsonb:='[]'::jsonb; over_limit boolean:=false;
 reason text; target_revisions jsonb; output jsonb;
 trim_chars constant text:=E' \t\n\r\f'||chr(11)||U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
begin
 actor:=piko_private._s2_actor(array['purchaser','management']);
 if p_key is null or jsonb_typeof(p_payload) is distinct from 'object'
  or exists(select 1 from jsonb_object_keys(p_payload) f(name) where name not in ('purchase_id','lines','over_receive_reason'))
  or jsonb_typeof(p_payload->'purchase_id') is distinct from 'string'
  or jsonb_typeof(p_payload->'lines') is distinct from 'array'
  or jsonb_array_length(p_payload->'lines') not between 1 and 100
  or (p_payload ? 'over_receive_reason' and jsonb_typeof(p_payload->'over_receive_reason') not in ('string','null')) then raise exception 'INVALID_RECEIVING'; end if;
 if p_payload->>'purchase_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}' then raise exception 'INVALID_ID'; end if;
 v_purchase_id:=(p_payload->>'purchase_id')::uuid; reason:=nullif(btrim(p_payload->>'over_receive_reason',trim_chars),'');
 select jsonb_agg(jsonb_build_object('purchase_line_id',x.id,'revision',x.revision,'quantity',x.quantity,'expected_unit',x.unit) order by x.id)
  into canonical_lines from (
   select (v->>'purchase_line_id')::uuid id,(v->>'revision')::bigint revision,
    trim_scale(piko_private.qty(btrim(v->>'quantity',trim_chars),v->>'expected_unit'))::text quantity,v->>'expected_unit' unit
   from jsonb_array_elements(p_payload->'lines') v
   where jsonb_typeof(v)='object' and not exists(select 1 from jsonb_object_keys(v) f(name) where name not in ('purchase_line_id','revision','quantity','expected_unit'))
    and jsonb_typeof(v->'purchase_line_id')='string' and jsonb_typeof(v->'revision')='number'
    and jsonb_typeof(v->'quantity')='string' and jsonb_typeof(v->'expected_unit')='string'
    and v->>'purchase_line_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    and v->>'revision' ~ '^[1-9][0-9]{0,15}$' and piko_private.qty(btrim(v->>'quantity',trim_chars),v->>'expected_unit')>0
  ) x;
 if canonical_lines is null or jsonb_array_length(canonical_lines)<>jsonb_array_length(p_payload->'lines') then raise exception 'INVALID_RECEIVING_LINE'; end if;
 if (select count(*) from jsonb_array_elements(canonical_lines))<>(select count(distinct value->>'purchase_line_id') from jsonb_array_elements(canonical_lines)) then raise exception 'DUPLICATE_RECEIVING_LINE'; end if;
 if length(reason)>2000 or octet_length(p_payload::text)>65536 then raise exception 'INVALID_RECEIVING_TEXT'; end if;
 canonical:=jsonb_build_object('purchase_id',v_purchase_id,'lines',canonical_lines,'over_receive_reason',reason);
 claim:=piko_private._s2_claim('receiving',p_key,canonical); if (claim->>'replay')::boolean then return claim->'result'; end if;
 operation:=(claim->>'id')::uuid;
 perform 1 from piko_private.purchases p where p.id=v_purchase_id for update;
 if not found then raise exception 'PURCHASE_NOT_FOUND'; end if;
 for raw_line in select value from jsonb_array_elements(canonical_lines) order by value->>'purchase_line_id' loop
  line_id:=(raw_line->>'purchase_line_id')::uuid; expected_revision:=(raw_line->>'revision')::bigint;
  line_qty:=(raw_line->>'quantity')::numeric; unit:=raw_line->>'expected_unit';
  select * into line_row from piko_private.purchase_lines pl where pl.id=line_id and pl.purchase_id=v_purchase_id for update;
  if not found then raise exception 'PURCHASE_LINE_NOT_FOUND'; end if;
  if line_row.revision<>expected_revision then raise exception 'REVISION_CONFLICT'; end if;
  if line_row.remaining_closed then raise exception 'PURCHASE_REMAINDER_CLOSED'; end if;
  if line_row.base_unit<>unit then raise exception 'UNIT_CONFLICT'; end if;
  if line_qty>line_row.ordered_qty-line_row.received_qty then over_limit:=true; end if;
 end loop;
 if over_limit then
  if actor.role<>'management' then raise exception 'OVER_RECEIVING_APPROVAL_REQUIRED'; end if;
  if reason is null then raise exception 'OVER_RECEIVING_REASON_REQUIRED'; end if;
 elsif reason is not null then raise exception 'UNNECESSARY_APPROVAL_REASON'; end if;
 if over_limit then
  select jsonb_object_agg(v->>'purchase_line_id',v->'revision') into target_revisions from jsonb_array_elements(canonical_lines) v;
  insert into piko_private.approvals(operation_id,kind,payload,payload_hash,target_revisions,reason,approved_by)
   values(operation,'OVER_RECEIVING',canonical,encode(sha256(convert_to(canonical::text,'UTF8')),'hex'),target_revisions,reason,actor.user_id)
   returning id into approval_id;
  insert into piko_private.audit_events(actor_id,action,entity_id,operation_id,metadata)
values(actor.user_id,'OVER_RECEIVING_APPROVED',v_purchase_id,operation,jsonb_build_object('approvalId',approval_id,'reason',reason,'targetRevisions',target_revisions,'lines',canonical_lines));
 end if;
 insert into piko_private.receivings(operation_id,purchase_id,received_by,approval_id)
  values(operation,v_purchase_id,actor.user_id,approval_id) returning id into receiving_id;
 for raw_line in select value from jsonb_array_elements(canonical_lines) order by value->>'purchase_line_id' loop
  line_id:=(raw_line->>'purchase_line_id')::uuid; line_qty:=(raw_line->>'quantity')::numeric; unit:=raw_line->>'expected_unit';
  select * into line_row from piko_private.purchase_lines pl where pl.id=line_id;
  movement:=piko_private._s2_post_movement(operation,line_row.item_id,'RECEIVING',trim_scale(line_qty)::text,unit,
    case when line_row.unit_price is null then null else trim_scale(line_row.unit_price)::text end);
  insert into piko_private.receiving_lines(receiving_id,purchase_line_id,item_id,qty,base_unit,unit_price,movement_id)
   values(receiving_id,line_id,line_row.item_id,line_qty,unit,line_row.unit_price,(movement->>'movementId')::uuid);
  update piko_private.purchase_lines set received_qty=received_qty+line_qty,revision=revision+1 where id=line_id;
  output_lines:=output_lines||jsonb_build_array(jsonb_build_object('purchaseLineId',line_id,'movementId',movement->'movementId',
   'quantity',movement->'quantity','revision',(movement->>'revision')::bigint,'receivedQuantity',trim_scale(line_row.received_qty+line_qty)::text));
 end loop;
 insert into piko_private.audit_events(actor_id,action,entity_id,operation_id,metadata)
  values(actor.user_id,'RECEIVING_POSTED',receiving_id,operation,jsonb_build_object('purchaseId',v_purchase_id,'approvalId',approval_id,'lines',output_lines));
 output:=jsonb_build_object('receivingId',receiving_id,'purchaseId',v_purchase_id,'lines',output_lines,'committedAt',now());
 return piko_private._s2_complete(operation,output);
end $$;
notify pgrst,'reload schema';
