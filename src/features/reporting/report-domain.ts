export const reportNames = {
 stock: 'Posisi/nilai stok', purchases: 'Pengeluaran pembelian', consumption: 'Konsumsi bahan',
 waste: 'Waste', variance: 'Hasil/selisih stock opname', audit: 'Audit aktivitas',
} as const;
export type ReportKind = keyof typeof reportNames;

export function validateReportQuery(params: URLSearchParams) {
 const keys = ['report','start','end','offset','limit','actor','action'];
 if ([...params.keys()].some(key => !keys.includes(key) || params.getAll(key).length !== 1)) throw new Error('Filter laporan tidak sah.');
 const report = params.get('report') ?? 'stock', start = params.get('start') ?? '', end = params.get('end') ?? '';
 const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= '2000-01-01' && value <= '2100-12-31' && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
 if (!Object.hasOwn(reportNames,report) || !validDate(start) || !validDate(end) || end < start || (Date.parse(end)-Date.parse(start))/86400000 > 365) throw new Error('Pilih periode sah maksimal 366 hari, tahun 2000–2100.');
 const offset = params.get('offset') ?? '0', limit = params.get('limit') ?? '25';
 if (!/^\d{1,6}$/.test(offset) || Number(offset)>100000 || !/^\d{1,3}$/.test(limit) || Number(limit)<1 || Number(limit)>100) throw new Error('Halaman laporan tidak sah.');
 const actor = params.get('actor'), action = params.get('action');
 if ((actor !== null || action !== null) && report !== 'audit') throw new Error('Filter aktivitas hanya untuk audit.');
 if (actor !== null && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(actor)) throw new Error('UUID aktor tidak sah.');
 if (action !== null && !/^[A-Z][A-Z0-9_]{0,79}$/.test(action)) throw new Error('Tipe aktivitas tidak sah.');
 return {p_report:report as ReportKind,p_start:start,p_end:end,p_offset:Number(offset),p_limit:Number(limit),p_actor:actor,p_action:action};
}

export function reportDefaults(now = new Date()) {
 const end = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Makassar',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 return {start:end.slice(0,8)+'01',end};
}

export { formatDecimal as reportDecimal, formatCurrency as reportCurrency } from '../../lib/format-amount.ts';

export type ReportRow = {id:string;item_id:string|null;name:string;base_unit:string|null;quantity:string|null;value:string|null;kind:string;occurred_at:string;actor:string|null;actor_id:string|null;source_id:string|null;reason:string|null};
export type ReportResult = {report:ReportKind;start:string;end:string;updated_at:string;total:number;summary:{known_value:string|null;missing_cost_count:number;ordered_known_value:string;received_known_value:string};item_totals?:{item_id:string;name:string;base_unit:string;quantity:string;known_value:string;missing_cost_count:number}[];rows:ReportRow[]};
