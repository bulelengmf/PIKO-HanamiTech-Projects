type Unit = 'pcs'|'g'|'ml';
export function validateCountRevision(raw: unknown): number {
  if ((typeof raw !== 'number' && typeof raw !== 'string') || !/^[1-9][0-9]{0,15}$/.test(String(raw)) || !Number.isSafeInteger(Number(raw)))
    throw new Error('Revision opname wajib berupa bilangan bulat positif yang sah. Muat ulang data.');
  return Number(raw);
}
type CountInput={system_qty:string;physical_qty:string;unit:Unit};
function scaled(value:string,unit:Unit){
  if(typeof value!=='string'||!/^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/.test(value)||value.length>32)throw new Error('Kuantitas harus non-negative (nol atau positif) dan berupa desimal.');
  const [whole,fraction='']=value.split('.');
  if(unit==='pcs'&&fraction)throw new Error('Kuantitas pcs harus integer.');
  const result=BigInt(whole)*1000000n+BigInt((fraction+'000000').slice(0,6));
  if(result>=1000000000000n*1000000n)throw new Error('Kuantitas melampaui batas.');
  return result;
}
function decimal(value:bigint){const amount=value<0n?-value:value,whole=amount/1000000n,part=(amount%1000000n).toString().padStart(6,'0').replace(/0+$/,'');return `${value<0n?'-':''}${whole}${part?`.${part}`:''}`;}
export function validateCountLine(input:CountInput){
  if(!input||!['pcs','g','ml'].includes(input.unit))throw new Error('Satuan dasar tidak valid.');
  const system=scaled(input.system_qty,input.unit),physical=scaled(input.physical_qty,input.unit);
  return {variance:decimal(physical-system)};
}
