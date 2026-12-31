-- Purchases, partial receiving, WAC posting, and management-bound approvals.
create function public.piko_create_purchase(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare actor piko_private.app_users; request_id uuid; raw_line jsonb; line_id uuid; line_qty numeric; line_unit text;
 item_id uuid; cost numeric; canonical_lines jsonb; canonical jsonb; claim jsonb; operation uuid; purchase_id uuid;
 purchase_line_id uuid; line_row piko_private.purchase_request_lines; output jsonb;
 trim_chars constant text:=E' \t\n\r\f'||chr(11)||U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
begin
 actor:=piko_private._s2_actor(array['purchaser','management']);
 if p_key is null or jsonb_typeof(p_payload) is distinct from 'object'
  or exists(select 1 from jsonb_object_keys(p_payload) f(name) where name not in ('request_id','supplier','reference_no','notes','lines'))
  or jsonb_typeof(p_payload->'request_id') is distinct from 'string'
  or jsonb_typeof(p_payload->'lines') is distinct from 'array'
  or jsonb_array_length(p_payload->'lines') not between 1 and 100 then raise exception 'INVALID_PURCHASE'; end if;
 if p_payload->>'request_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then raise exception 'INVALID_ID'; end if;
 request_id:=(p_payload->>'request_id')::uuid;
 if (p_payload ? 'supplier' and jsonb_typeof(p_payload->'supplier') not in ('string','null'))
  or (p_payload ? 'reference_no' and jsonb_typeof(p_payload->'reference_no') not in ('string','null'))
  or (p_payload ? 'notes' and jsonb_typeof(p_payload->'notes') not in ('string','null')) then raise exception 'INVALID_PURCHASE'; end if;
 if octet_length(p_payload::text)>65536 then raise exception 'PURCHASE_PAYLOAD_TOO_LARGE'; end if;
 select jsonb_agg(jsonb_build_object('request_line_id',x.id,'quantity',x.quantity,'expected_unit',x.unit,'unit_price',x.price) order by x.id)
  into canonical_lines from (
   select (v->>'request_line_id')::uuid id,trim_scale(piko_private.qty(btrim(v->>'quantity',trim_chars),v->>'expected_unit'))::text quantity,
    v->>'expected_unit' unit,case when v->'unit_price' is null or v->'unit_price'='null'::jsonb then null
      else trim_scale(piko_private._s2_cost(v->>'unit_price'))::text end price
   from jsonb_array_elements(p_payload->'lines') v
   where jsonb_typeof(v)='object' and not exists(select 1 from jsonb_object_keys(v) f(name) where name not in ('request_line_id','quantity','expected_unit','unit_price'))
    and jsonb_typeof(v->'request_line_id')='string' and jsonb_typeof(v->'quantity')='string' and jsonb_typeof(v->'expected_unit')='string'
    and (not(v ? 'unit_price') or jsonb_typeof(v->'unit_price') in ('string','null'))
    and v->>'request_line_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    and piko_private.qty(btrim(v->>'quantity',trim_chars),v->>'expected_unit')>0
  ) x;
 if canonical_lines is null or jsonb_array_length(canonical_lines)<>jsonb_array_length(p_payload->'lines') then raise exception 'INVALID_PURCHASE_LINE'; end if;
 if (select count(*) from jsonb_array_elements(canonical_lines))<>(select count(distinct value->>'request_line_id') from jsonb_array_elements(canonical_lines)) then raise exception 'DUPLICATE_PURCHASE_LINE'; end if;
 canonical:=jsonb_build_object('request_id',request_id,'supplier',nullif(btrim(p_payload->>'supplier',trim_chars),''),
  'reference_no',nullif(btrim(p_payload->>'reference_no',trim_chars),''),'notes',nullif(btrim(p_payload->>'notes',trim_chars),''),'lines',canonical_lines);
 if length(canonical->>'supplier')>160 or length(canonical->>'reference_no')>160 or length(canonical->>'notes')>2000 then raise exception 'INVALID_PURCHASE_TEXT'; end if;
 claim:=piko_private._s2_claim('purchase',p_key,canonical); if (claim->>'replay')::boolean then return claim->'result'; end if;
 operation:=(claim->>'id')::uuid;
 perform 1 from piko_private.purchase_requests r where r.id=request_id for update;
 if not found then raise exception 'REQUEST_NOT_FOUND'; end if;
 for raw_line in select value from jsonb_array_elements(canonical_lines) order by value->>'request_line_id' loop
  line_id:=(raw_line->>'request_line_id')::uuid; line_unit:=raw_line->>'expected_unit'; line_qty:=(raw_line->>'quantity')::numeric;
  select * into line_row from piko_private.purchase_request_lines l where l.id=line_id and l.request_id=request_id for update;
  if not found or line_row.decision<>'buy' or line_row.base_unit<>line_unit then raise exception 'REQUEST_LINE_NOT_BUYABLE'; end if;
  if exists(select 1 from piko_private.purchase_lines pl where pl.request_line_id=line_id) then raise exception 'REQUEST_LINE_ALREADY_ORDERED'; end if;
 end loop;
 insert into piko_private.purchases(operation_id,request_id,supplier,reference_no,notes,created_by)
  values(operation,request_id,canonical->>'supplier',canonical->>'reference_no',canonical->>'notes',actor.user_id) returning id into purchase_id;
 for raw_line in select value from jsonb_array_elements(canonical_lines) loop
  line_id:=(raw_line->>'request_line_id')::uuid;
  select l.item_id into item_id from piko_private.purchase_request_lines l where l.id=line_id;
  insert into piko_private.purchase_lines(purchase_id,request_line_id,item_id,ordered_qty,base_unit,unit_price)
   values(purchase_id,line_id,item_id,(raw_line->>'quantity')::numeric,raw_line->>'expected_unit',piko_private._s2_cost(raw_line->>'unit_price')) returning id into purchase_line_id;
 end loop;
 insert into piko_private.audit_events(actor_id,action,entity_id,operation_id,metadata)
  values(actor.user_id,'PURCHASE_CREATED',purchase_id,operation,jsonb_build_object('requestId',request_id,'lineCount',jsonb_array_length(canonical_lines),'lines',canonical_lines));
 output:=jsonb_build_object('purchaseId',purchase_id,'revision',1,'committedAt',now());
 return piko_private._s2_complete(operation,output);
end $$;

create function public.piko_purchases(p_id uuid default null,p_offset integer default 0,p_limit integer default 25) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor piko_private.app_users; result_rows jsonb; total integer;
begin
 actor:=piko_private._s2_actor(array['purchaser','management']);
 if p_offset is null or p_limit is null or p_offset<0 or p_offset>100000 or p_limit<1 or p_limit>100 then raise exception 'INVALID_PAGINATION'; end if;
 select count(*)::integer into total from piko_private.purchases p where p_id is null or p.id=p_id;
 select coalesce(jsonb_agg(q.entry order by q.created_at desc,q.id desc),'[]'::jsonb) into result_rows from(
  select p.id,p.created_at,jsonb_build_object('id',p.id,'request_id',p.request_id,'supplier',p.supplier,'reference_no',p.reference_no,
   'notes',p.notes,'created_by',u.display_name,'created_at',p.created_at,'revision',p.revision,
   'status',case when bool_and(pl.received_qty>=pl.ordered_qty or pl.remaining_closed) then 'received'
    when bool_or(pl.received_qty>0) then 'partially_received' else 'processing' end,
   'lines',jsonb_agg(jsonb_build_object('id',pl.id,'request_line_id',pl.request_line_id,'item_id',pl.item_id,'sku',i.sku,'name',i.name,
    'base_unit',pl.base_unit,'ordered_qty',trim_scale(pl.ordered_qty)::text,'received_qty',trim_scale(pl.received_qty)::text,
    'remaining_qty',trim_scale(case when pl.remaining_closed then 0 else greatest(pl.ordered_qty-pl.received_qty,0) end)::text,
    'unit_price',case when pl.unit_price is null then null else trim_scale(pl.unit_price)::text end,'remaining_closed',pl.remaining_closed,
    'revision',pl.revision,'closed_reason',pl.closed_reason) order by i.name,pl.id)) entry
  from piko_private.purchases p join piko_private.app_users u on u.user_id=p.created_by
   join piko_private.purchase_lines pl on pl.purchase_id=p.id join piko_private.items i on i.id=pl.item_id
  where p_id is null or p.id=p_id group by p.id,u.display_name order by p.created_at desc,p.id desc limit p_limit offset p_offset
 ) q;
 return jsonb_build_object('rows',result_rows,'total',total);
end $$;

create function public.piko_post_receiving(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare actor piko_private.app_users; purchase_id uuid; raw_line jsonb; canonical_lines jsonb; canonical jsonb; claim jsonb;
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
 purchase_id:=(p_payload->>'purchase_id')::uuid; reason:=nullif(btrim(p_payload->>'over_receive_reason',trim_chars),'');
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
 canonical:=jsonb_build_object('purchase_id',purchase_id,'lines',canonical_lines,'over_receive_reason',reason);
 claim:=piko_private._s2_claim('receiving',p_key,canonical); if (claim->>'replay')::boolean then return claim->'result'; end if;
 operation:=(claim->>'id')::uuid;
 perform 1 from piko_private.purchases p where p.id=purchase_id for update;
 if not found then raise exception 'PURCHASE_NOT_FOUND'; end if;
 for raw_line in select value from jsonb_array_elements(canonical_lines) order by value->>'purchase_line_id' loop
  line_id:=(raw_line->>'purchase_line_id')::uuid; expected_revision:=(raw_line->>'revision')::bigint;
  line_qty:=(raw_line->>'quantity')::numeric; unit:=raw_line->>'expected_unit';
  select * into line_row from piko_private.purchase_lines pl where pl.id=line_id and pl.purchase_id=purchase_id for update;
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
   values(actor.user_id,'OVER_RECEIVING_APPROVED',purchase_id,operation,jsonb_build_object('approvalId',approval_id,'reason',reason,'targetRevisions',target_revisions,'lines',canonical_lines));
 end if;
 insert into piko_private.receivings(operation_id,purchase_id,received_by,approval_id)
  values(operation,purchase_id,actor.user_id,approval_id) returning id into receiving_id;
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
  values(actor.user_id,'RECEIVING_POSTED',receiving_id,operation,jsonb_build_object('purchaseId',purchase_id,'approvalId',approval_id,'lines',output_lines));
 output:=jsonb_build_object('receivingId',receiving_id,'purchaseId',purchase_id,'lines',output_lines,'committedAt',now());
 return piko_private._s2_complete(operation,output);
end $$;

create function public.piko_close_purchase_remainder(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare actor piko_private.app_users; line_id uuid; expected_revision bigint; reason text; canonical jsonb; claim jsonb;
 operation uuid; line_row piko_private.purchase_lines; approval_id uuid; next_revision bigint; output jsonb;
 trim_chars constant text:=E' \t\n\r\f'||chr(11)||U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
begin
 actor:=piko_private._s2_actor(array['management']);
 if p_key is null or jsonb_typeof(p_payload) is distinct from 'object'
  or exists(select 1 from jsonb_object_keys(p_payload) f(name) where name not in ('purchase_line_id','revision','reason'))
  or jsonb_typeof(p_payload->'purchase_line_id') is distinct from 'string' or jsonb_typeof(p_payload->'revision') is distinct from 'number'
  or jsonb_typeof(p_payload->'reason') is distinct from 'string'
  or p_payload->>'purchase_line_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  or p_payload->>'revision' !~ '^[1-9][0-9]{0,15}$' then raise exception 'INVALID_REMAINDER_CLOSURE'; end if;
 line_id:=(p_payload->>'purchase_line_id')::uuid; expected_revision:=(p_payload->>'revision')::bigint;
 reason:=nullif(btrim(p_payload->>'reason',trim_chars),'');if reason is null or length(reason)>2000 then raise exception 'CLOSURE_REASON_REQUIRED';end if;
 canonical:=jsonb_build_object('purchase_line_id',line_id,'revision',expected_revision,'reason',reason);
 claim:=piko_private._s2_claim('cancel',p_key,canonical);if(claim->>'replay')::boolean then return claim->'result';end if;
 operation:=(claim->>'id')::uuid;
 select * into line_row from piko_private.purchase_lines pl where pl.id=line_id;
 if not found then raise exception 'PURCHASE_LINE_NOT_FOUND';end if;
 perform 1 from piko_private.purchases p where p.id=line_row.purchase_id for update;
 select * into line_row from piko_private.purchase_lines pl where pl.id=line_id for update;
 if line_row.revision<>expected_revision then raise exception 'REVISION_CONFLICT';end if;
 if line_row.remaining_closed then raise exception 'PURCHASE_REMAINDER_CLOSED';end if;
 if line_row.received_qty>=line_row.ordered_qty then raise exception 'NO_PURCHASE_REMAINDER';end if;
 insert into piko_private.approvals(operation_id,kind,payload,payload_hash,target_revisions,reason,approved_by)
  values(operation,'CANCEL_REMAINDER',canonical,encode(sha256(convert_to(canonical::text,'UTF8')),'hex'),jsonb_build_object(line_id::text,expected_revision),reason,actor.user_id)
  returning id into approval_id;
 update piko_private.purchase_lines set remaining_closed=true,closed_by=actor.user_id,closed_reason=reason,closing_approval_id=approval_id,revision=revision+1
  where id=line_id returning revision into next_revision;
 insert into piko_private.audit_events(actor_id,action,entity_id,operation_id,metadata)
  values(actor.user_id,'PURCHASE_REMAINDER_CLOSED',line_id,operation,jsonb_build_object('approvalId',approval_id,'reason',reason,'revision',next_revision));
 output:=jsonb_build_object('purchaseLineId',line_id,'remainingClosed',true,'revision',next_revision,'committedAt',now());
 return piko_private._s2_complete(operation,output);
end $$;

revoke all on function public.piko_create_purchase(uuid,jsonb),public.piko_purchases(uuid,integer,integer),public.piko_post_receiving(uuid,jsonb),public.piko_close_purchase_remainder(uuid,jsonb) from public,anon;
grant execute on function public.piko_create_purchase(uuid,jsonb),public.piko_purchases(uuid,integer,integer),public.piko_post_receiving(uuid,jsonb),public.piko_close_purchase_remainder(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
