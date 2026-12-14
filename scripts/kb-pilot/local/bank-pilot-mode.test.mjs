import assert from 'node:assert/strict';
import test from 'node:test';
import * as pilot from './bank-pilot.mjs';

test('each explicit bank mode pins exactly one source and its parser',()=>{
  assert.equal(typeof pilot.bankPilotMode,'function','the isolated runner must recognize a bank-specific mode');
  for(const [mode,sourceApp,parserVersion,label,prepare,scenario] of [
    ['--prepare-kakao-pilot','com.kakaobank.channel','kakao-v1','KAKAO',true,null],
    ['--prepare-toss-pilot','viva.republica.toss','toss-v1','TOSS',true,null],
    ['--smoke-toss-pilot','viva.republica.toss','toss-v1','TOSS',false,'first-receipt'],
    ['--smoke-toss-pilot-expiry','viva.republica.toss','toss-v1','TOSS',false,'expiry'],
    ['--smoke-toss-pilot-stop','viva.republica.toss','toss-v1','TOSS',false,'stop'],
    ['--prepare-kb-pilot','com.kbstar.kbbank','kb-v1','KB',true,null],
    ['--smoke-kb-pilot','com.kbstar.kbbank','kb-v1','KB',false,'first-receipt'],
    ['--smoke-kb-pilot-expiry','com.kbstar.kbbank','kb-v1','KB',false,'expiry'],
    ['--smoke-kb-pilot-stop','com.kbstar.kbbank','kb-v1','KB',false,'stop'],
  ]) assert.deepEqual(pilot.bankPilotMode(mode),{sourceApp,parserVersion,label,prepare,scenario,deviceCanArm:true});
});

test('bank mode rejects mixed, injected, and unsupported source selectors',()=>{
  assert.equal(typeof pilot.bankPilotMode,'function','the isolated runner must validate its mode');
  for(const mode of ['--prepare-mobile','--prepare-kb,toss-pilot','--prepare-kb-pilot-stop','--prepare-kakao,toss-pilot',
    '--prepare-toss-pilot-expiry','--prepare-toss-pilot\n','--smoke-toss-pilot=other','--smoke-__proto__-pilot']){
    assert.equal(pilot.bankPilotMode(mode),undefined);
  }
});
