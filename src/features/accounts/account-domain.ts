import type {Role} from '../inventory/domain.ts';
export type Account={user_id:string;display_name:string;email:string|null;role:Role;is_active:boolean;provisioning_state:string;revision:number;identity_ready:boolean};
export type UserUpdate={user_id:string;role:Role;is_active:boolean;revision:number;reason:string};
export function validateUserUpdate(value:unknown):UserUpdate{
 if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Perubahan akun tidak sah.');
 const input=value as Record<string,unknown>;
 if(Object.keys(input).some(key=>!['user_id','role','is_active','revision','reason'].includes(key)))throw new Error('Isian akun tidak diizinkan.');
 if(typeof input.user_id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.user_id))throw new Error('Identitas akun tidak sah.');
 if(typeof input.role!=='string'||!['barista','purchaser','management'].includes(input.role)||typeof input.is_active!=='boolean')throw new Error('Pilih role dan status akun yang sah.');
 if(!Number.isSafeInteger(input.revision)||Number(input.revision)<1)throw new Error('Muat ulang revisi akun.');
 if(typeof input.reason!=='string'||!input.reason.trim()||input.reason.trim().length>2000)throw new Error('Alasan perubahan wajib diisi, maksimal 2000 karakter.');
 return{user_id:input.user_id.toLowerCase(),role:input.role as Role,is_active:input.is_active,revision:input.revision as number,reason:input.reason.trim()};
}
