import test from 'node:test';
import assert from 'node:assert/strict';
import { validateReportQuery, reportDefaults, reportDecimal, reportCurrency } from '../../src/features/reporting/report-domain.ts';

test('report query preserves inclusive Makassar dates and bounded pagination',()=>{
 assert.deepEqual(validateReportQuery(new URLSearchParams('report=stock&start=2026-11-01&end=2026-11-20')),{p_report:'stock',p_start:'2026-11-01',p_end:'2026-11-20',p_offset:0,p_limit:25,p_actor:null,p_action:null});
});
for(const query of ['report=other','start=2026-02-30','start=2026-11-21','end=2028-11-20','limit=101','offset=-1','extra=x','report=stock&actor=11111111-1111-4111-8111-111111111111','report=audit&action=bad','report=audit&actor=bad','report=stock&report=waste']){
 test(`report rejects invalid query ${query}`,()=>{
  const params=new URLSearchParams('report=stock&start=2026-11-01&end=2026-11-20');
  for(const [key,value] of new URLSearchParams(query))params.set(key,value);
  if(query.includes('report=stock&report=waste'))params.append('report','waste');
  assert.throws(()=>validateReportQuery(params));
 });
}
test('audit accepts only bounded safe filters',()=>{
 const result=validateReportQuery(new URLSearchParams('report=audit&start=2026-11-01&end=2026-11-20&actor=11111111-1111-4111-8111-111111111111&action=COUNT_POSTED&limit=100&offset=100'));
 assert.equal(result.p_action,'COUNT_POSTED');assert.equal(result.p_limit,100);
});
test('default month follows Makassar day instead of browser UTC',()=>{
 assert.deepEqual(reportDefaults(new Date('2026-11-19T17:00:00Z')),{start:'2026-11-01',end:'2026-11-20'});
});
test('decimal presentation keeps tiny and large exact values, NULL incomplete',()=>{
 assert.equal(reportDecimal('12345678901234567890123456.000000000000000001'),'12.345.678.901.234.567.890.123.456,000000000000000001');
 assert.equal(reportDecimal('-0.000000000000000001'),'-0,000000000000000001');
 assert.equal(reportDecimal(null),'Data biaya belum lengkap');assert.equal(reportDecimal('0'),'0');
});
test('operational IDR totals round only for display without floating point artifacts',()=>{
 assert.equal(reportCurrency('218500.000000000001'),'218.500');
 assert.equal(reportCurrency('4200.999999999999'),'4.201');
 assert.equal(reportCurrency('0'),'0');
 assert.equal(reportCurrency(null),'Data biaya belum lengkap');
 assert.equal(reportDecimal('1.500000'),'1,5');
});
