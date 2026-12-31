import{ClientError}from'../../lib/client-api.ts';
export function isRejectedPurchaseAttempt(failure:unknown,firstAttempt:boolean):boolean{
 return firstAttempt&&failure instanceof ClientError&&(
  failure.status===422&&['INVALID_INPUT','INVALID_ID'].includes(failure.code)||
  failure.status===409&&['OVER_RECEIVING_APPROVAL_REQUIRED','OVER_RECEIVING_REASON_REQUIRED','REVISION_CONFLICT','UNIT_CONFLICT','PURCHASE_LINE_ALREADY_ORDERED','PURCHASE_REMAINDER_CLOSED','UNNECESSARY_APPROVAL_REASON','VALUATION_REVISION_CONFLICT'].includes(failure.code)
 );
}
