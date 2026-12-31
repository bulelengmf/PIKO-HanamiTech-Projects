-- Local source only: Management account changes do not provision or modify Auth identities.
alter table piko_private.app_users add column revision bigint not null default 1 check(revision>0);
alter table piko_private.posting_operations drop constraint posting_operations_kind_check;
alter table piko_private.posting_operations add constraint posting_operations_kind_check
 check(kind in ('opening','usage','request','decision','purchase','receiving','approval','valuation','cancel','count','user'));

create or replace function piko_private._s2_claim(kind text,key uuid,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor piko_private.app_users; fingerprint text; operation uuid; prior piko_private.posting_operations;
begin
 actor:=piko_private.actor(false);
 if kind is null or kind not in ('usage','request','decision','purchase','receiving','approval','valuation','cancel','count','user')
   or key is null or payload is null or jsonb_typeof(payload)<>'object' then raise exception 'INVALID_OPERATION'; end if;
 fingerprint:=encode(sha256(convert_to(jsonb_build_object('version',1,'kind',kind,'payload',payload)::text,'UTF8')),'hex');
 insert into piko_private.posting_operations(kind,idempotency_key,actor_id,payload_hash)
  values(_s2_claim.kind,_s2_claim.key,actor.user_id,fingerprint)
  on conflict on constraint posting_operations_kind_idempotency_key_key do nothing returning id into operation;
 if operation is not null then return jsonb_build_object('id',operation,'replay',false,'result',null); end if;
 select * into prior from piko_private.posting_operations o where o.kind=_s2_claim.kind and o.idempotency_key=key;
 if prior.actor_id<>actor.user_id then raise exception using errcode='42501',message='FORBIDDEN'; end if;
 if prior.payload_hash<>fingerprint then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
 if prior.result is null then raise exception 'OPERATION_INCOMPLETE'; end if;
 return jsonb_build_object('id',prior.id,'replay',true,'result',prior.result);
end $$;

create function piko_private._account_identity_ready(p_user uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users a where a.id=p_user and a.deleted_at is null
  and nullif(btrim(a.email),'') is not null and (a.banned_until is null or a.banned_until<=now()));
$$;
revoke all on function piko_private._account_identity_ready(uuid) from public,anon,authenticated;

create function public.piko_users() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor piko_private.app_users;
begin
 actor:=piko_private.actor(true);
 if not piko_private._account_identity_ready(actor.user_id) then raise exception using errcode='42501',message='FORBIDDEN'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('user_id',u.user_id,'display_name',u.display_name,'email',a.email,
  'role',u.role,'is_active',u.is_active,'provisioning_state',u.provisioning_state,'revision',u.revision,
  'identity_ready',piko_private._account_identity_ready(u.user_id)) order by u.display_name,u.user_id)
  from piko_private.app_users u left join auth.users a on a.id=u.user_id),'[]'::jsonb);
end $$;

create function public.piko_update_user(p_key uuid,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare actor piko_private.app_users; previous piko_private.app_users; target_id uuid; next_role text; next_active boolean;
 expected_revision bigint; reason_text text; canonical jsonb; claim jsonb; operation uuid; output jsonb;
 trim_chars constant text:=E' \t\n\r\f'||chr(11)||U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
begin
 actor:=piko_private.actor(true);
 -- One lock for every role/status update prevents two managers from removing the last usable manager.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('piko:account-management',0));
 actor:=piko_private.actor(true);
 if not piko_private._account_identity_ready(actor.user_id) then raise exception using errcode='42501',message='FORBIDDEN'; end if;
 if p_key is null or jsonb_typeof(p_payload) is distinct from 'object'
  or exists(select 1 from jsonb_object_keys(p_payload) f(name) where name not in ('user_id','role','is_active','revision','reason'))
  or jsonb_typeof(p_payload->'user_id') is distinct from 'string'
  or jsonb_typeof(p_payload->'role') is distinct from 'string'
  or jsonb_typeof(p_payload->'is_active') is distinct from 'boolean'
  or jsonb_typeof(p_payload->'revision') is distinct from 'number'
  or jsonb_typeof(p_payload->'reason') is distinct from 'string' then raise exception 'INVALID_USER_UPDATE'; end if;
 if p_payload->>'user_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  or p_payload->>'role' not in ('barista','purchaser','management')
  or p_payload->>'revision' !~ '^[1-9][0-9]{0,15}$' then raise exception 'INVALID_USER_UPDATE'; end if;
 target_id:=(p_payload->>'user_id')::uuid;next_role:=p_payload->>'role';next_active:=(p_payload->>'is_active')::boolean;
 expected_revision:=(p_payload->>'revision')::bigint;
 if expected_revision>9007199254740991 then raise exception 'INVALID_USER_UPDATE'; end if;
 reason_text:=btrim(p_payload->>'reason',trim_chars);
 if length(reason_text) not between 1 and 2000 then raise exception 'USER_REASON_REQUIRED'; end if;
 canonical:=jsonb_build_object('user_id',target_id,'role',next_role,'is_active',next_active,'revision',expected_revision,'reason',reason_text);
 claim:=piko_private._s2_claim('user',p_key,canonical);
 if (claim->>'replay')::boolean then return claim->'result'; end if;
 operation:=(claim->>'id')::uuid;
 select u.* into previous from piko_private.app_users u where u.user_id=target_id for update;
 if not found then raise exception 'USER_NOT_FOUND'; end if;
 if previous.revision<>expected_revision then raise exception 'REVISION_CONFLICT'; end if;
 if previous.provisioning_state<>'ready' or not piko_private._account_identity_ready(target_id) then raise exception 'USER_IDENTITY_NOT_READY'; end if;
 if previous.role='management' and previous.is_active and (next_role<>'management' or not next_active)
  and not exists(select 1 from piko_private.app_users u where u.user_id<>target_id and u.role='management'
   and u.is_active and u.provisioning_state='ready' and piko_private._account_identity_ready(u.user_id)) then raise exception 'LAST_MANAGEMENT'; end if;
 update piko_private.app_users set role=next_role,is_active=next_active,revision=revision+1 where user_id=target_id;
 insert into piko_private.audit_events(actor_id,action,entity_id,operation_id,metadata)
  values(actor.user_id,'USER_UPDATED',target_id,operation,jsonb_build_object('reason',reason_text,
   'before',jsonb_build_object('role',previous.role,'is_active',previous.is_active,'revision',previous.revision),
   'after',jsonb_build_object('role',next_role,'is_active',next_active,'revision',previous.revision+1)));
 output:=jsonb_build_object('userId',target_id,'revision',previous.revision+1,'role',next_role,'is_active',next_active,'committedAt',now());
 -- The actor can deactivate their own account; finish with the identity verified before this update.
 update piko_private.posting_operations o set result=output where o.id=operation and o.actor_id=actor.user_id and o.result is null;
 if not found then raise exception 'OPERATION_NOT_PENDING'; end if;
 return output;
end $$;
revoke all on function public.piko_users(),public.piko_update_user(uuid,jsonb) from public,anon;
grant execute on function public.piko_users(),public.piko_update_user(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
