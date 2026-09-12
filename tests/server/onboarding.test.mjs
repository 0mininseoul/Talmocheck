import test from 'node:test';
import assert from 'node:assert/strict';
import {AppError} from '../../server/domain.mjs';
import {KAKAO_SCOPES,validateOnboarding,verifiedIdentity,verifiedKakaoProviderId,unlinkKakaoAccount} from '../../server/onboarding.mjs';

const now=Date.parse('2026-09-12T12:00:00+09:00');
const valid={
  nickname:'  탈모체크  ',
  email:'  MEMBER@Example.COM ',
  name:'  박 영문  ',
  gender:'male',
  birthyear:'2000',
  phoneNumber:'010-1234-5678',
  profileImageSource:'kakao',
  termsAccepted:true,
  privacyAccepted:true,
};

const invalid=(input,code='INVALID_ONBOARDING')=>assert.throws(
  ()=>validateOnboarding(input,{now}),
  error=>error instanceof AppError&&error.code===code&&error.status===400,
);

test('Kakao scopes are frozen and retain the approved consent order',()=>{
  assert.deepEqual(KAKAO_SCOPES,[
    'profile_nickname','profile_image','account_email','name','gender','birthyear','phone_number',
  ]);
  assert.equal(Object.isFrozen(KAKAO_SCOPES),true);
});

test('onboarding returns only normalized member fields',()=>{
  assert.deepEqual(validateOnboarding({...valid,ignored:'discard me'},{now}),{
    nickname:valid.nickname.trim().normalize('NFC'),
    email:'member@example.com',
    name:valid.name.trim().normalize('NFC'),
    gender:'male',
    birthyear:'2000',
    phoneNumber:'+821012345678',
    profileImageSource:'kakao',
    termsAccepted:true,
    privacyAccepted:true,
  });
});

test('every member and consent field is required',()=>{
  for(const key of Object.keys(valid)){
    const input={...valid};delete input[key];
    invalid(input,key==='termsAccepted'||key==='privacyAccepted'?'CONSENT_REQUIRED':'INVALID_ONBOARDING');
  }
});

test('onboarding validates bounded names, exact email, adult birth year, Korean phone, and source',()=>{
  for(const input of [
    {...valid,nickname:'a'},
    {...valid,nickname:'a'.repeat(21)},
    {...valid,name:'a'},
    {...valid,name:'a'.repeat(51)},
    {...valid,email:'member@example.com evil'},
    {...valid,email:'member @example.com'},
    {...valid,email:`${'a'.repeat(65)}@example.com`},
    {...valid,email:`a@${'b'.repeat(250)}.com`},
    {...valid,birthyear:'1899'},
    {...valid,birthyear:'2008'},
    {...valid,birthyear:'2027'},
    {...valid,birthyear:'20O0'},
    {...valid,phoneNumber:'+82101234567'},
    {...valid,phoneNumber:'+8210123456789'},
    {...valid,phoneNumber:'+12025550123'},
    {...valid,phoneNumber:'010-1234-567x'},
    {...valid,phoneNumber:'010-1234 5678'},
    {...valid,phoneNumber:'+82 10-1234 5678'},
    {...valid,phoneNumber:'0 1 0 1 2 3 4 5 6 7 8'},
    {...valid,phoneNumber:'(0)1(0)--1234  5678'},
    {...valid,profileImageSource:'https://evil.example/avatar.png'},
    {...valid,gender:'other'},
  ])invalid(input);
  invalid({...valid,termsAccepted:false},'CONSENT_REQUIRED');
  invalid({...valid,privacyAccepted:false},'CONSENT_REQUIRED');
});

test('birth year is an annual Asia/Seoul eligibility attestation, not proof of a birthday',()=>{
  const candidate={...valid,birthyear:'2008'};
  invalid(candidate,'INVALID_ONBOARDING');
  assert.equal(validateOnboarding(candidate,{now:Date.parse('2026-12-31T15:00:00.000Z')}).birthyear,'2008');
});

test('names reject unpaired surrogates and JavaScript line separators',()=>{
  for(const nickname of ['safe\uD800name','safe\u2028name','safe\u2029name'])invalid({...valid,nickname});
  for(const name of ['safe\uDFFFname','safe\u2028name','safe\u2029name'])invalid({...valid,name});
});

test('verified identity reads only trusted Supabase Auth fields',()=>{
  const identity=verifiedIdentity({
    id:'4d725a9f-8f33-4d16-88af-0e9fe1179ba8',
    email:'  ADMIN@Example.COM ',
    email_confirmed_at:'2026-09-12T01:02:03.000Z',
    app_metadata:{providers:['google','kakao','google']},
    user_metadata:{email:'attacker@example.com',email_verified:false,providers:['evil'],admin:true},
  });
  assert.deepEqual(identity,{
    userId:'4d725a9f-8f33-4d16-88af-0e9fe1179ba8',
    email:'admin@example.com',
    emailVerified:true,
    providers:['google','kakao'],
  });
});

test('verified identity fails closed for absent or malformed trusted fields and metadata spoofing',()=>{
  assert.deepEqual(verifiedIdentity({
    id:'not-a-uuid',
    user_metadata:{id:'4d725a9f-8f33-4d16-88af-0e9fe1179ba8',email:'admin@example.com',providers:['google']},
  }),{userId:null,email:null,emailVerified:false,providers:[]});
  assert.deepEqual(verifiedIdentity(null),{userId:null,email:null,emailVerified:false,providers:[]});
});

test('verified identity rejects non-exact or structurally invalid provider arrays',()=>{
  const base={id:'4d725a9f-8f33-4d16-88af-0e9fe1179ba8',email:'admin@example.com',email_confirmed_at:'2026-09-12T01:02:03.000Z'};
  for(const providers of [['Google'],[' google'],['google '],['google',42],['google','github'],'google']){
    assert.deepEqual(verifiedIdentity({...base,app_metadata:{providers}}).providers,[]);
  }
  assert.deepEqual(verifiedIdentity({...base,app_metadata:{providers:['google','kakao']}}).providers,['google','kakao']);
});

test('verified identity requires a strict real ISO confirmation timestamp',()=>{
  const base={id:'4d725a9f-8f33-4d16-88af-0e9fe1179ba8',email:'admin@example.com',app_metadata:{providers:['google']}};
  for(const email_confirmed_at of ['0','2026-09-12','2026-09-12 01:02:03Z','2026-02-31T01:02:03.000Z','2026-09-12T25:02:03.000Z']){
    assert.equal(verifiedIdentity({...base,email_confirmed_at}).emailVerified,false);
  }
  assert.equal(verifiedIdentity({...base,email_confirmed_at:'2026-09-12T01:02:03.123456Z'}).emailVerified,true);
});

test('Kakao unlink target comes only from one consistent trusted provider identity',()=>{
  const trusted={
    identities:[{provider:'kakao',id:'123456789',identity_data:{sub:'123456789',provider_id:'123456789'}}],
    user_metadata:{sub:'999999999',provider_id:'999999999'},
  };
  assert.equal(verifiedKakaoProviderId(trusted),'123456789');
  assert.equal(verifiedKakaoProviderId({...trusted,identities:[...trusted.identities,{provider:'kakao',id:'123456789'}]}),null);
  assert.equal(verifiedKakaoProviderId({...trusted,identities:[{provider:'kakao',id:'123456789',identity_data:{sub:'987654321'}}]}),null);
  assert.equal(verifiedKakaoProviderId({identities:[{provider:'kakao',id:'9223372036854775808'}]}),null);
  assert.equal(verifiedKakaoProviderId({identities:[],user_metadata:{sub:'123456789'}}),null);
});

test('Kakao unlink uses the server admin key without leaking provider failures',async()=>{
  const calls=[];
  await unlinkKakaoAccount({adminKey:'a'.repeat(32),providerId:'123456789',fetchImpl:async(url,options)=>{calls.push([url,options]);return new Response('{"id":123456789}',{status:200,headers:{'content-type':'application/json'}});}});
  assert.equal(calls[0][0],'https://kapi.kakao.com/v1/user/unlink');
  assert.equal(calls[0][1].method,'POST');
  assert.equal(calls[0][1].headers.Authorization,`KakaoAK ${'a'.repeat(32)}`);
  assert.equal(String(calls[0][1].body),'target_id_type=user_id&target_id=123456789');
  await unlinkKakaoAccount({adminKey:'a'.repeat(32),providerId:'123456789',fetchImpl:async()=>new Response('{"msg":"not linked","code":-101}',{status:400})});
  await assert.rejects(
    unlinkKakaoAccount({adminKey:'b'.repeat(32),providerId:'123456789',fetchImpl:async()=>new Response('{"msg":"raw provider secret"}',{status:503})}),
    error=>error.code==='ACCOUNT_UNLINK_PENDING'&&!/raw|secret|bbbb/.test(error.message),
  );
  let called=false;
  await assert.rejects(unlinkKakaoAccount({adminKey:'',providerId:'123456789',fetchImpl:async()=>{called=true;}}),error=>error.code==='ACCOUNT_UNLINK_PENDING');
  await assert.rejects(unlinkKakaoAccount({adminKey:'c'.repeat(32),providerId:null,fetchImpl:async()=>{called=true;}}),error=>error.code==='ACCOUNT_UNLINK_PENDING');
  assert.equal(called,false);
});
