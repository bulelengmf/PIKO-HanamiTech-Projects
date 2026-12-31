-- Keep the ledger boundary aligned with the receiving RPC's Barista capability.
do $$
declare
 definition text;
 old_guard constant text:='actor:=piko_private._s2_actor(case when movement_type=''RECEIVING'' then array[''purchaser'',''management''] else array[''management''] end);';
begin
 definition:=pg_get_functiondef('piko_private._s2_post_movement(uuid,uuid,text,text,text,text)'::regprocedure);
 if length(definition)-length(replace(definition,old_guard,''))<>length(old_guard) then
  raise exception 'Expected one purchaser receiving guard in piko_private._s2_post_movement';
 end if;
 execute replace(definition,old_guard,'actor:=piko_private._s2_actor(case when movement_type=''RECEIVING'' then array[''barista'',''management''] else array[''management''] end);');
end $$;
