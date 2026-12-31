import{quantity,type BaseUnit,type Role}from'../inventory/domain.ts';
export function purchasingCapabilities(role:Role){return{procure:role==='purchaser'||role==='management',receive:role==='barista'||role==='management',viewCosts:role==='purchaser'||role==='management',verifyCosts:role==='management',closeRemainder:role==='management'};}
export function qtyMicros(value:string,unit:BaseUnit):bigint{
 const [whole,fraction='']=quantity(value,unit).split('.');
 return BigInt(whole)*1_000_000n+BigInt(fraction.padEnd(6,'0'));
}
export type PurchaseLineInput={request_line_id:string;quantity:string;expected_unit:BaseUnit;unit_price:string|null};
export type PurchasePayload={request_id:string;supplier:string|null;reference_no:string|null;notes:string|null;lines:PurchaseLineInput[]};
export type ReceivingLineInput={purchase_line_id:string;revision:number;quantity:string;expected_unit:BaseUnit};
export type ReceivingPayload={purchase_id:string;lines:ReceivingLineInput[];over_receive_reason:string|null};
export type ValuationCorrectionPayload={movement_id:string;revision:number;new_unit_cost:string;reason:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function object(value:unknown,keys:string[]):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!keys.includes(key)))throw new Error('Isian operasi pembelian tidak sah.');return value as Record<string,unknown>;}
function id(value:unknown){if(typeof value!=='string'||!uuid.test(value))throw new Error('Identitas barang tidak sah.');return value.toLowerCase();}
function note(value:unknown,max=2000):string|null{if(value===undefined||value===null)return null;if(typeof value!=='string'||value.trim().length>max)throw new Error('Periksa catatan dan batas panjangnya.');return value.trim()||null;}
function price(value:unknown):string|null{if(value===undefined||value===null)return null;if(typeof value!=='string'||value.length>64||!/^[0-9]+(?:[.,][0-9]{1,12})?$/.test(value))throw new Error('Harga IDR harus berupa angka desimal maksimal 12 pecahan.');const [whole,fraction='']=value.replace(',','.').split('.');const normalized=whole.replace(/^0+(?=\d)/,'');if(normalized.length>16)throw new Error('Harga IDR melebihi batas presisi.');const decimals=fraction.replace(/0+$/,'');return normalized+(decimals?'.'+decimals:'');}
function lines<T>(value:unknown,parse:(line:unknown)=>T):T[]{if(!Array.isArray(value)||value.length<1||value.length>100)throw new Error('Pilih 1–100 line untuk diproses.');return value.map(parse);}
export function validatePurchase(value:unknown):PurchasePayload{
 const input=object(value,['request_id','supplier','reference_no','notes','lines']),seen=new Set<string>();
 const parsed=lines(input.lines,value=>{const line=object(value,['request_line_id','quantity','expected_unit','unit_price']),request_line_id=id(line.request_line_id);if(seen.has(request_line_id))throw new Error('Line yang sama hanya boleh satu kali.');seen.add(request_line_id);const expected_unit=line.expected_unit as BaseUnit,q=quantity(line.quantity,expected_unit);if(q==='0')throw new Error('Jumlah pembelian harus lebih dari nol.');return{request_line_id,quantity:q,expected_unit,unit_price:price(line.unit_price)};}).sort((a,b)=>a.request_line_id.localeCompare(b.request_line_id));
 return{request_id:id(input.request_id),supplier:note(input.supplier,160),reference_no:note(input.reference_no,160),notes:note(input.notes),lines:parsed};
}
export function validateReceiving(value:unknown):ReceivingPayload{
 const input=object(value,['purchase_id','lines','over_receive_reason']),seen=new Set<string>();
 const parsed=lines(input.lines,value=>{const line=object(value,['purchase_line_id','revision','quantity','expected_unit']),purchase_line_id=id(line.purchase_line_id);if(seen.has(purchase_line_id))throw new Error('Line yang sama hanya boleh satu kali per penerimaan.');seen.add(purchase_line_id);if(!Number.isSafeInteger(line.revision)||Number(line.revision)<1)throw new Error('Muat ulang revisi line sebelum menerima.');const expected_unit=line.expected_unit as BaseUnit,q=quantity(line.quantity,expected_unit);if(q==='0')throw new Error('Jumlah penerimaan harus lebih dari nol.');return{purchase_line_id,revision:line.revision as number,quantity:q,expected_unit};}).sort((a,b)=>a.purchase_line_id.localeCompare(b.purchase_line_id));
 return{purchase_id:id(input.purchase_id),lines:parsed,over_receive_reason:note(input.over_receive_reason)};
}
export function validateCloseRemainder(value:unknown){const input=object(value,['purchase_line_id','revision','reason']);if(!Number.isSafeInteger(input.revision)||Number(input.revision)<1)throw new Error('Muat ulang revisi line sebelum membatalkan sisa.');const reason=note(input.reason);if(!reason)throw new Error('Alasan wajib untuk menutup sisa penerimaan.');return{purchase_line_id:id(input.purchase_line_id),revision:input.revision as number,reason};}
export function validateValuationCorrection(value:unknown):ValuationCorrectionPayload{const input=object(value,['movement_id','revision','new_unit_cost','reason']);if(!Number.isSafeInteger(input.revision)||Number(input.revision)<1)throw new Error('Muat ulang revisi valuasi sebelum memverifikasi biaya.');const new_unit_cost=price(input.new_unit_cost);const reason=note(input.reason);if(new_unit_cost===null)throw new Error('Biaya IDR hasil verifikasi wajib diisi.');if(!reason)throw new Error('Alasan verifikasi biaya wajib diisi.');return{movement_id:id(input.movement_id),revision:input.revision as number,new_unit_cost,reason};}
