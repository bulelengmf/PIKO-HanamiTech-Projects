-- Resolve request_id against the function-local value explicitly for the purchase line lock.
create or replace function public.piko_create_purchase(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare actor piko_private.app_users; v_request_id uuid; raw_line jsonb; line_id uuid; line_qty numeric; line_unit text;
 item_id uuid; canonical_lines jsonb; canonical jsonb; claim jsonb; operation uuid; purchase_id uuid;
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
 v_request_id:=(p_payload->>'request_id')::uuid;
 if (p_payload ? 'supplier' and jsonb_typeof(p_payload->'supplier') not in ('string','null'))
  or (p_payload ? 'reference_no' and jsonb_typeof(p_payload->'reference_no') not in ('string','null'))
  or (p_payload ? 'notes' and jsonb_typeof(p_payload->'notes') not in ('string','null')) then raise exception 'INVALID_PURCHASE'; end if;
 if octet_length(p_payload::text)>65536 then raise exception 'PURCHASE_PAYLOAD_TOO_LARGE'; end if;
 select jsonb_agg(jsonb_build_object('request_line_id',x.id,'quantity',x.quantity,'expected_unit',x.unit,'unit_price',x.price) order by x.id)
  into canonical_lines from (
   select (v->>'request_line_id')::uuid id,trim_scale(piko_private.qty(btrim(v->>'quantity',trim_chars),v->>'expected_unit'))::text quantity,
    v->>'expected_unit' unit,case when v->'unit_price' is null or v->'unit_price'='null'::jsonb then null else trim_scale(piko_private._s2_cost(v->>'unit_price'))::text end price
   from jsonb_array_elements(p_payload->'lines') v
   where jsonb_typeof(v)='object' and not exists(select 1 from jsonb_object_keys(v) f(name) where name not in ('request_line_id','quantity','expected_unit','unit_price'))
    and jsonb_typeof(v->'request_line_id')='string' and jsonb_typeof(v->'quantity')='string' and jsonb_typeof(v->'expected_unit')='string'
    and (not(v ? 'unit_price') or jsonb_typeof(v->'unit_price') in ('string','null'))
    and v->>'request_line_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    and piko_private.qty(btrim(v->>'quantity',trim_chars),v->>'expected_unit')>0
  ) x;
 if canonical_lines is null or jsonb_array_length(canonical_lines)<>jsonb_array_length(p_payload->'lines') then raise exception 'INVALID_PURCHASE_LINE'; end if;
 if (select count(*) from jsonb_array_elements(canonical_lines))<>(select count(distinct value->>'request_line_id') from jsonb_array_elements(canonical_lines)) then raise exception 'DUPLICATE_PURCHASE_LINE'; end if;
 canonical:=jsonb_build_object('request_id',v_request_id,'supplier',nullif(btrim(p_payload->>'supplier',trim_chars),''),'reference_no',nullif(btrim(p_payload->>'reference_no',trim_chars),''),'notes',nullif(btrim(p_payload->>'notes',trim_chars),''),'lines',canonical_lines);
 if length(canonical->>'supplier')>160 or length(canonical->>'reference_no')>160 or length(canonical->>'notes')>2000 then raise exception 'INVALID_PURCHASE_TEXT'; end if;
 claim:=piko_private._s2_claim('purchase',p_key,canonical);if(claim->>'replay')::boolean then return claim->'result';end if;
 operation:=(claim->>'id')::uuid;
 perform 1 from piko_private.purchase_requests r where r.id=v_request_id for update;
 if not found then raise exception 'REQUEST_NOT_FOUND';end if;
 for raw_line in select value from jsonb_array_elements(canonical_lines) order by value->>'request_line_id' loop
  line_id:=(raw_line->>'request_line_id')::uuid;line_unit:=raw_line->>'expected_unit';line_qty:=(raw_line->>'quantity')::numeric;
  select * into line_row from piko_private.purchase_request_lines l where l.id=line_id and l.request_id=v_request_id for update;
  if not found or line_row.decision<>'buy' or line_row.base_unit<>line_unit then raise exception 'REQUEST_LINE_NOT_BUYABLE';end if;
  if exists(select 1 from piko_private.purchase_lines pl where pl.request_line_id=line_id) then raise exception 'REQUEST_LINE_ALREADY_ORDERED';end if;
 end loop;
 insert into piko_private.purchases(operation_id,request_id,supplier,reference_no,notes,created_by) values(operation,v_request_id,canonical->>'supplier',canonical->>'reference_no',canonical->>'notes',actor.user_id) returning id into purchase_id;
 for raw_line in select value from jsonb_array_elements(canonical_lines) loop
  line_id:=(raw_line->>'request_line_id')::uuid;select l.item_id into item_id from piko_private.purchase_request_lines l where l.id=line_id;
  insert into piko_private.purchase_lines(purchase_id,request_line_id,item_id,ordered_qty,base_unit,unit_price)
   values(purchase_id,line_id,item_id,(raw_line->>'quantity')::numeric,raw_line->>'expected_unit',piko_private._s2_cost(raw_line->>'unit_price')) returning id into purchase_line_id;
 end loop;
 insert into piko_private.audit_events(actor_id,action,entity_id,operation_id,metadata)
  values(actor.user_id,'PURCHASE_CREATED',purchase_id,operation,jsonb_build_object('requestId',v_request_id,'lineCount',jsonb_array_length(canonical_lines),'lines',canonical_lines));
 output:=jsonb_build_object('purchaseId',purchase_id,'revision',1,'committedAt',now());return piko_private._s2_complete(operation,output);
end $$;
notify pgrst,'reload schema';
