import { quantity, type BaseUnit } from '../inventory/domain.ts';

export type RequestLine = {item_id:string;quantity:string;expected_unit:BaseUnit};
export type RequestPayload = {lines:RequestLine[];notes:string|null};
export type DecisionPayload = {line_id:string;revision:number;decision:'buy'|'not_bought';reason:string|null};
export type RequestLineEditPayload = {line_id:string;revision:number;quantity:string;expected_unit:BaseUnit};
export type RequestLineCancelPayload = {line_id:string;revision:number;reason:string};
export type RequestCancelPayload = {request_id:string;revision:number;reason:string};
function object(value:unknown, fields:string[]):Record<string,unknown> {
  if(!value || typeof value!=='object' || Array.isArray(value) || Object.keys(value).some(key=>!fields.includes(key))) throw new Error('Isian permintaan tidak sah.');
  return value as Record<string,unknown>;
}
function id(value:unknown):string {
  if(typeof value!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))throw new Error('Pilih barang atau line yang sah.');
  return value.toLowerCase();
}
function note(value:unknown):string|null {
  if(value===undefined||value===null)return null;
  if(typeof value!=='string'||value.trim().length>2000)throw new Error('Catatan maksimal 2.000 karakter.');
  return value.trim()||null;
}
export function validateRequest(value:unknown):RequestPayload {
  const input=object(value,['lines','notes']);
  if(!Array.isArray(input.lines)||input.lines.length<1||input.lines.length>100)throw new Error('Tambahkan 1–100 barang dalam permintaan.');
  const seen=new Set<string>();
  const lines=input.lines.map(raw=>{
    const line=object(raw,['item_id','quantity','expected_unit']);
    const item_id=id(line.item_id);
    if(seen.has(item_id))throw new Error('Barang yang sama hanya boleh satu kali per permintaan.');
    seen.add(item_id);
    const expected_unit=line.expected_unit as BaseUnit;
    const qty=quantity(line.quantity,expected_unit);
    if(qty==='0')throw new Error('Jumlah permintaan harus lebih dari nol.');
    return {item_id,quantity:qty,expected_unit};
  }).sort((a,b)=>a.item_id.localeCompare(b.item_id));
  return {lines,notes:note(input.notes)};
}
export function validateDecision(value:unknown):DecisionPayload {
  const input=object(value,['line_id','revision','decision','reason']);
  if(!Number.isSafeInteger(input.revision)||(input.revision as number)<1)throw new Error('Perbarui revisi line permintaan.');
  if(input.decision!=='buy'&&input.decision!=='not_bought')throw new Error('Pilih dibeli atau tidak dibeli.');
  const reason=note(input.reason);
  if(input.decision==='not_bought'&&!reason)throw new Error('Alasan wajib untuk barang yang tidak dibeli.');
  return {line_id:id(input.line_id),revision:input.revision as number,decision:input.decision,reason};
}
function revision(value:unknown):number {
 if(!Number.isSafeInteger(value)||(value as number)<1)throw new Error('Perbarui revisi permintaan.');
 return value as number;
}
export function validateRequestLineEdit(value:unknown):RequestLineEditPayload {
 const input=object(value,['line_id','revision','quantity','expected_unit']);
 const expected_unit=input.expected_unit as BaseUnit,qty=quantity(input.quantity,expected_unit);
 if(qty==='0')throw new Error('Jumlah permintaan harus lebih dari nol.');
 return{line_id:id(input.line_id),revision:revision(input.revision),quantity:qty,expected_unit};
}
export function validateRequestLineCancel(value:unknown):RequestLineCancelPayload {
 const input=object(value,['line_id','revision','reason']),reason=note(input.reason);
 if(!reason)throw new Error('Alasan pembatalan line wajib diisi.');
 return{line_id:id(input.line_id),revision:revision(input.revision),reason};
}
export function validateRequestCancel(value:unknown):RequestCancelPayload {
 const input=object(value,['request_id','revision','reason']),reason=note(input.reason);
 if(!reason)throw new Error('Alasan pembatalan permintaan wajib diisi.');
 return{request_id:id(input.request_id),revision:revision(input.revision),reason};
}
