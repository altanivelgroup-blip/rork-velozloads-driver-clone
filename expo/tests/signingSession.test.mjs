import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestedSigner, confirmedSigner, signaturePadHeight, signatureWideLayout, canSubmitSignature } from '../utils/signingSession.ts';
test('pickup and delivery suggestions come only from their respective stops',()=>{
  const s={pickup:{contact:'Ana García'},delivery:{contact:'Robert Smith'}};
  assert.equal(suggestedSigner(s,'pickup'),'Ana García');
  assert.equal(suggestedSigner(s,'delivery'),'Robert Smith');
  assert.equal(suggestedSigner({pickup:s.pickup},'delivery'),'');
  assert.equal(suggestedSigner({delivery:s.delivery},'pickup'),'');
});
test('explicit contact names and nested contact objects are recognized',()=>{
  assert.equal(suggestedSigner({delivery:{contactName:'Jo Lee',contact:'7025550100'}},'delivery'),'Jo Lee');
  assert.equal(suggestedSigner({pickup:{contact:{fullName:'Sam O’Neil',phone:'7025550100'}}},'pickup'),'Sam O’Neil');
  assert.equal(suggestedSigner({pickupContactName:'Lee Park'},'pickup'),'Lee Park');
});
test('legacy origin/destination and nested freight contacts are supported',()=>{
  assert.equal(suggestedSigner({origin:{contactName:'Ana García'}},'pickup'),'Ana García');
  assert.equal(suggestedSigner({destination:{contact:'Bob Lee'}},'delivery'),'Bob Lee');
  assert.equal(suggestedSigner({freight:{delivery:{contact:{name:'Jo Lee'}}}},'delivery'),'Jo Lee');
});
test('never suggest companies, phone numbers, emails, placeholders or generic roles',()=>{
  for(const contact of ['  ','7025550101','John 7025550101','user@example.com','N/A','unknown','TBD','dispatch','receiver','-','https://website.com']) {
    assert.equal(suggestedSigner({pickup:{contact,dealer:'Example Motors'}},'pickup'),'');
  }
  assert.equal(suggestedSigner({delivery:{dealer:'Example Motors'},shipperName:'Example Motors',driverName:'Sam Lee'},'delivery'),'');
});
test('suggested and manual names both require explicit confirmation',()=>{
  assert.equal(confirmedSigner('Ana García',false),null);
  assert.equal(confirmedSigner(' Ana García ',true),'Ana García');
  assert.equal(confirmedSigner('   ',true),null);
  assert.equal(confirmedSigner('A',true),null);
  assert.equal(confirmedSigner(null,true),null);
});
test('landscape phone and tablet reserve clear control without overshooting available height',()=>{
  for(const h of [180,240,360,600]) {
    assert.ok(signaturePadHeight(h)>=90);
    assert.equal(signaturePadHeight(h)+42,h);
  }
});
test('insufficient or invalid signing space never mounts a clipped pad',()=>{
  for(const h of [0,90,131,NaN,Infinity,-1])assert.equal(signaturePadHeight(h),0);
  assert.equal(signaturePadHeight(132),90);
});
test('only wide landscape layout uses a side rail; narrow and split-view use bottom controls',()=>{
  assert.equal(signatureWideLayout(844,390),true);
  assert.equal(signatureWideLayout(1024,768),true);
  assert.equal(signatureWideLayout(390,844),false);
  assert.equal(signatureWideLayout(500,320),false);
  assert.equal(signatureWideLayout(600,600),false);
});

test('save requires a confirmed actual signer, completed stroke, stable positive dimensions and no active upload',()=>{
  const valid={name:'Alex Lee',confirmed:true,paths:['M1 2 L3 4'],width:600,height:180,active:false,ready:true,saving:false};
  assert.equal(canSubmitSignature(valid),true);
  for (const bad of [{confirmed:false},{name:''},{paths:[]},{paths:['']},{width:0},{height:NaN},{active:true},{ready:false},{saving:true}])
    assert.equal(canSubmitSignature({...valid,...bad}),false);
});
