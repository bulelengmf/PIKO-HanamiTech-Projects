do $$
declare definition text;
begin
  select pg_get_functiondef('public.piko_cancel_request(uuid,jsonb)'::regprocedure)
    into definition;
  definition := replace(
    definition,
    'if request_row.requested_by<>actor.user_id then raise exception using errcode=''42501'',message=''FORBIDDEN'';end if;',
    'if request_row.requested_by<>actor.user_id and actor.role<>''management'' then raise exception using errcode=''42501'',message=''FORBIDDEN'';end if;'
  );
  if definition not like '%request_row.requested_by<>actor.user_id and actor.role<>''management''%' then
    raise exception 'Expected request cancellation authorization clause not found';
  end if;
  execute definition;
end $$;
