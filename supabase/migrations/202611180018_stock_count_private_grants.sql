-- Internal helpers are callable only by their owner through guarded public RPCs.
revoke all on function piko_private._count_fingerprint(uuid),
 piko_private._count_fresh(uuid),piko_private._count_result(uuid) from public,anon,authenticated;
