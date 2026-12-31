import{test}from'node:test';
import assert from'node:assert/strict';
import{ClientError}from'../../src/lib/client-api.ts';
import{isRejectedAccountAttempt}from'../../src/features/accounts/account-recovery.ts';
test('only a first definite account rejection releases the journal',()=>{
 for(const [status,code]of[[422,'INVALID_INPUT'],[422,'INVALID_USER_UPDATE'],[422,'INVALID_ID'],[409,'REVISION_CONFLICT']]){
  const failure=new ClientError(code,status,'Rejected');assert.equal(isRejectedAccountAttempt(failure,true),true);assert.equal(isRejectedAccountAttempt(failure,false),false);
 }
 for(const [status,code]of[[401,'UNAUTHENTICATED'],[403,'FORBIDDEN'],[409,'IDEMPOTENCY_CONFLICT'],[503,'STATUS_UNKNOWN'],[422,'STATUS_UNKNOWN'],[409,'CONFLICT']])assert.equal(isRejectedAccountAttempt(new ClientError(code,status,'Uncertain'),true),false);
 assert.equal(isRejectedAccountAttempt(new Error('Network'),true),false);
});
