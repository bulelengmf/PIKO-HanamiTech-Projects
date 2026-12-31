import {ClientError} from '../../lib/client-api.ts';
export function isRejectedAccountAttempt(failure:unknown,firstAttempt:boolean):boolean{
 return firstAttempt&&failure instanceof ClientError&&(
  failure.status===422&&['INVALID_INPUT','INVALID_USER_UPDATE','INVALID_ID'].includes(failure.code)||
  failure.status===409&&failure.code==='REVISION_CONFLICT'
 );
}
