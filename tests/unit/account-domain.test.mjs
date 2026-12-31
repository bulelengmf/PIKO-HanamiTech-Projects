import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateUserUpdate} from '../../src/features/accounts/account-domain.ts';
const user_id='AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA';
const input={user_id,role:'barista',is_active:false,revision:1,reason:'  Perubahan tugas  '};
test('account updates canonicalize identity and reason without coercing privileges',()=>{
 assert.deepEqual(validateUserUpdate(input),{...input,user_id:user_id.toLowerCase(),reason:'Perubahan tugas'});
 for(const role of ['barista','purchaser','management'])assert.equal(validateUserUpdate({...input,role}).role,role);
 for(const change of [{role:'admin'},{role:null},{is_active:'false'},{is_active:1},{revision:0},{revision:'1'},{revision:1.5},{revision:Number.MAX_SAFE_INTEGER+1},{reason:'  '},{reason:'x'.repeat(2001)},{user_id:'bad'},{password:'secret'},{provisioning_state:'ready'}])assert.throws(()=>validateUserUpdate({...input,...change}));
});
