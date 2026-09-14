import test from 'node:test';import assert from 'node:assert/strict';
import {readKakaoProfile} from '../../server/kakao-profile.mjs';
const account={profile:{nickname:'카카오닉',profile_image_url:'https://k.kakaocdn.net/avatar.jpg'},email:'member@example.com',is_email_valid:true,is_email_verified:true,name:'홍길동',gender:'male',birthyear:'1995',phone_number:'+82 10-1234-5678'};
test('Kakao direct profile normalizes approved account fields without inventing service consent',async()=>{
 const r=await readKakaoProfile({adminKey:'a'.repeat(32),providerId:'123',fetchImpl:async(url,options)=>{assert.equal(url,'https://kapi.kakao.com/v2/user/me');assert.equal(options.body.get('target_id'),'123');return Response.json({id:123,kakao_account:account});}});
 assert.equal(r.profile.phoneNumber,'+821012345678');assert.equal(r.profile.name,'홍길동');assert.equal(r.profile.birthyear,'1995');assert.equal(r.profile.gender,'male');assert.equal(r.profile.termsAccepted,undefined);
});
test('mismatched account, withheld fields, unverified email and upstream failures fail closed',async()=>{
 for(const payload of [{id:999,kakao_account:account},{id:123,kakao_account:{...account,birthyear:undefined}},{id:123,kakao_account:{...account,is_email_verified:false}}])await assert.rejects(readKakaoProfile({adminKey:'a'.repeat(32),providerId:'123',fetchImpl:async()=>Response.json(payload)}));
 await assert.rejects(readKakaoProfile({adminKey:'a'.repeat(32),providerId:'123',fetchImpl:async()=>{throw Error('private-token');}}),e=>!e.message.includes('private-token'));
});
