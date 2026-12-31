import{test}from'node:test';
import assert from'node:assert/strict';
import{ClientError}from'../../src/lib/client-api.ts';
import{isRejectedPurchaseAttempt}from'../../src/features/operations/purchase-recovery.ts';
test('only a first definite purchasing rejection releases its journal',()=>{
 for(const[status,code]of[[422,'INVALID_INPUT'],[422,'INVALID_ID'],[409,'OVER_RECEIVING_APPROVAL_REQUIRED'],[409,'OVER_RECEIVING_REASON_REQUIRED'],[409,'REVISION_CONFLICT'],[409,'UNIT_CONFLICT'],[409,'PURCHASE_LINE_ALREADY_ORDERED'],[409,'PURCHASE_REMAINDER_CLOSED'],[409,'UNNECESSARY_APPROVAL_REASON'],[409,'VALUATION_REVISION_CONFLICT']]){
  const failure=new ClientError(code,status,'Rejected');assert.equal(isRejectedPurchaseAttempt(failure,true),true);assert.equal(isRejectedPurchaseAttempt(failure,false),false);
 }
 for(const[status,code]of[[401,'UNAUTHENTICATED'],[403,'FORBIDDEN'],[409,'IDEMPOTENCY_CONFLICT'],[409,'CONFLICT'],[503,'STATUS_UNKNOWN'],[422,'STATUS_UNKNOWN']])assert.equal(isRejectedPurchaseAttempt(new ClientError(code,status,'Uncertain'),true),false);
 assert.equal(isRejectedPurchaseAttempt(new Error('Network'),true),false);
});
