import{test}from'node:test';
import assert from'node:assert/strict';
import{qtyMicros,validatePurchase,validateReceiving,validateCloseRemainder,validateValuationCorrection,purchasingCapabilities}from'../../src/features/operations/purchase-domain.ts';
test('purchasing capabilities separate procurement, receiving and cost access by role',()=>{
 assert.deepEqual(purchasingCapabilities('barista'),{procure:false,receive:true,viewCosts:false,verifyCosts:false,closeRemainder:false});
 assert.deepEqual(purchasingCapabilities('purchaser'),{procure:true,receive:false,viewCosts:true,verifyCosts:false,closeRemainder:false});
 assert.deepEqual(purchasingCapabilities('management'),{procure:true,receive:true,viewCosts:true,verifyCosts:true,closeRemainder:true});
 assert.deepEqual(purchasingCapabilities('unknown'),{procure:false,receive:false,viewCosts:false,verifyCosts:false,closeRemainder:false});
});
const a='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',b='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',c='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
test('receiving comparisons preserve whole digits and all six decimal places',()=>{
 for(const [value,unit,expected] of [['0','pcs',0n],['9','pcs',9000000n],['10','pcs',10000000n],['100','ml',100000000n],['0.000001','g',1n],['10,25','ml',10250000n],['999999999999.999999','g',999999999999999999n]])assert.equal(qtyMicros(value,unit),expected);
 assert.throws(()=>qtyMicros('1.5','pcs'));
 assert.throws(()=>qtyMicros('abc','g'));
});
test('purchase validation keeps IDR decimal strings and unique positive line quantities',()=>{
 const line={request_line_id:a,quantity:'02,500000',expected_unit:'g',unit_price:'12000,250000000001'};
 assert.deepEqual(validatePurchase({request_id:c,supplier:'  Koperasi  ',reference_no:'INV-1',notes:null,lines:[line]}),{request_id:c,supplier:'Koperasi',reference_no:'INV-1',notes:null,lines:[{...line,quantity:'2.5',unit_price:'12000.250000000001'}]});
 for(const value of [{lines:[]},{request_id:c,lines:[line,{...line}]},{request_id:c,lines:[{...line,quantity:'0'}]},{request_id:c,lines:[{...line,quantity:2}]},{request_id:c,lines:[{...line,unit_price:'1.0000000000001'}]},{request_id:c,lines:[{...line,unit_price:'-1'}]},{request_id:c,status:'posted',lines:[line]}])assert.throws(()=>validatePurchase(value));
});
test('receiving validation binds line revision, unit, unique subset and approval reason',()=>{
 const line={purchase_line_id:a,revision:2,quantity:'1,250000',expected_unit:'g'};
 assert.deepEqual(validateReceiving({purchase_id:c,lines:[line]}),{purchase_id:c,lines:[{...line,quantity:'1.25'}],over_receive_reason:null});
 assert.equal(validateReceiving({purchase_id:c,lines:[line],over_receive_reason:'Disetujui supervisor'}).over_receive_reason,'Disetujui supervisor');
 assert.equal(validateReceiving({purchase_id:c,lines:[line],over_receive_reason:' '}).over_receive_reason,null);
 for(const value of [{purchase_id:c,lines:[]},{purchase_id:c,lines:[line,{...line}]},{purchase_id:c,lines:[{...line,revision:0}]},{purchase_id:c,lines:[{...line,quantity:'1.25',expected_unit:'pcs'}]},{purchase_id:c,lines:[line],unit_cost:'10'}])assert.throws(()=>validateReceiving(value));
});
test('closing an order remainder needs an audited reason and expected revision',()=>{
 assert.deepEqual(validateCloseRemainder({purchase_line_id:b,revision:3,reason:'Sisa dibatalkan oleh supplier'}),{purchase_line_id:b,revision:3,reason:'Sisa dibatalkan oleh supplier'});
 for(const value of [{purchase_line_id:b,revision:3},{purchase_line_id:b,revision:0,reason:'Sah'},{purchase_line_id:b,revision:3,reason:' '},{purchase_line_id:b,revision:'3',reason:'Sah'},{purchase_line_id:b,revision:3,reason:'x'.repeat(2001)}])assert.throws(()=>validateCloseRemainder(value));
});
test('valuation recovery binds an exact movement revision, decimal IDR cost and reason',()=>{
 assert.deepEqual(validateValuationCorrection({movement_id:a,revision:4,new_unit_cost:'1000,125',reason:'Faktur pemasok diverifikasi'}),{movement_id:a,revision:4,new_unit_cost:'1000.125',reason:'Faktur pemasok diverifikasi'});
 for(const value of [{movement_id:a,revision:0,new_unit_cost:'2',reason:'Valid'},{movement_id:a,revision:4,new_unit_cost:2,reason:'Valid'},{movement_id:a,revision:4,new_unit_cost:'-2',reason:'Valid'},{movement_id:a,revision:4,new_unit_cost:'2',reason:' '},{movement_id:a,revision:4,new_unit_cost:'2',reason:'x'.repeat(2001)}])assert.throws(()=>validateValuationCorrection(value));
});
