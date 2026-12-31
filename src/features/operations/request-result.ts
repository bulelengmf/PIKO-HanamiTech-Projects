export type RequestResult={requestId:string;revision:number;committedAt:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function readRequestResult(value:unknown):RequestResult{
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Respons permintaan belum terkonfirmasi. Periksa status operasi.');
  const row=value as Record<string,unknown>;
  if(typeof row.requestId!=='string'||!uuid.test(row.requestId)||row.revision!==1||typeof row.committedAt!=='string'||!Number.isFinite(Date.parse(row.committedAt)))throw new Error('Respons permintaan belum terkonfirmasi. Periksa status operasi.');
  return{requestId:row.requestId,revision:1,committedAt:row.committedAt};
}
