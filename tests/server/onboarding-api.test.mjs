import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {createApp} from '../../server/app.mjs';
import {loadConfig} from '../../server/config.mjs';
import {MemoryStore,DAY} from '../../server/store.mjs';

const memberId=randomUUID(),adminId=randomUUID(),otherId=randomUUID();
const kakaoUser={id:memberId,email:'member@example.com',email_confirmed_at:'2026-09-12T01:02:03.000Z',app_metadata:{providers:['kakao']},user_metadata:{nickname:' 새로운닉네임 ',name:' 홍길동 ',gender:'male',birthyear:'1995',phone_number:'+821012345678',avatar_url:'https://provider.invalid/private',provider_token:'NEVER_STORE'}};
const googleAdmin={id:adminId,email:'tnsb5373@gmail.com',email_confirmed_at:'2026-09-12T01:02:03.000Z',app_metadata:{providers:['google']},user_metadata:{nickname:'NEVER_STORE',admin:true}};
const validProfile={nickname:'홍길동',email:'member@example.com',name:'홍길동',gender:'male',birthyear:'1995',phoneNumber:'+821012345678',profileImageSource:'kakao',termsAccepted:true,privacyAccepted:true};

function cookiesFrom(response,jar){for(const header of response.headers.getSetCookie()){const [pair]=header.split(';'),at=pair.indexOf('=');jar.set(pair.slice(0,at),pair.slice(at+1));}}
async function setup(t,{scopes='',users={kakao:kakaoUser,google:googleAdmin,other:{...kakaoUser,id:otherId}},adminEmail='tnsb5373@gmail.com'}={}){
 const config=loadConfig({APP_URL:'https://hair.example',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'public',SUPABASE_SECRET_KEY:'secret',GOOGLE_CLOUD_PROJECT:'project',GOOGLE_CLOUD_LOCATION:'global',VERTEX_MODEL:'model',OPENAI_API_KEY:'openai',IP_HASH_SECRET:'cookie-signing-secret',ADMIN_GOOGLE_EMAILS:adminEmail,KAKAO_OAUTH_SCOPES:scopes});
 let now=Date.parse('2026-09-12T00:00:00.000Z');const store=new MemoryStore({clock:()=>now});
 let authDeletes=0,signOuts=0;const serviceClient={from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:null,error:null})})})}),auth:{admin:{deleteUser:async()=>{authDeletes++;return {error:null};}}}};
 let exchangedUser=null;const oauth=[];
 const authClientFactory=(_url,_key,options)=>({auth:{
  getUser:async()=>{const auth=options.cookies.getAll().find(c=>c.name==='auth')?.value;return {data:{user:exchangedUser||users[auth]||null},error:null};},
  signInWithOAuth:async input=>{oauth.push(input);return {data:{url:`https://example.supabase.co/oauth?provider=${input.provider}`},error:null};},
  exchangeCodeForSession:async code=>{exchangedUser=users[code]||null;return exchangedUser?{data:{session:{provider_token:'NEVER_STORE'}},error:null}:{data:null,error:{message:'provider secret'}};},
  signOut:async()=>{signOuts++;return {error:null};},
 }});
 const app=createApp({config,store,providers:{},authClientFactory});store.client=serviceClient;const server=app.listen(0);await new Promise(resolve=>server.once('listening',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));const base=`http://127.0.0.1:${server.address().port}`;
 const client=(initial={})=>{const jar=new Map(Object.entries(initial));const call=async(path,{method='GET',body,form,origin=true}={})=>{const headers={Cookie:[...jar].map(([k,v])=>`${k}=${v}`).join('; ')};if(origin)headers.Origin=config.appUrl;if(body!==undefined)headers['Content-Type']='application/json';const response=await fetch(base+path,{method,headers,body:form||(body!==undefined?JSON.stringify(body):undefined),redirect:'manual'});cookiesFrom(response,jar);return response;};return {jar,call};};
 return {config,store,oauth,client,advance:milliseconds=>now+=milliseconds,authDeletes:()=>authDeletes,signOuts:()=>signOuts};
}
async function uploadPhoto(call,bytes){const form=new FormData();form.set('file',new Blob([bytes],{type:'image/jpeg'}),'avatar.jpg');return call('/api/profile/photo',{method:'POST',form});}
async function jpeg(){return sharp({create:{width:80,height:80,channels:3,background:'teal'}}).jpeg().toBuffer();}
async function addReadyAnalysis(store,{userId=null,guestHash=null}={}){const id=randomUUID(),at=store.clock();await store.insert({id,userId,guestHash,createdAt:new Date(at).toISOString(),expiresAt:new Date(at+DAY).toISOString(),status:'ready',photos:[],answers:{age:24},answerVersion:1,generation:1,characterAttempt:0,sealed:true,includeCrown:false,observation:{},report:{score:40,expectedAge:32,expectedAgeLabel:'32세',roast:'fixture',scope:'hairline',sections:[],character:{status:'failed',copy:'fixture'}},deletedAt:null});return id;}

test('OAuth starts bind signed one-use provider and next cookies and omit unreviewed Kakao scopes',async t=>{
 const s=await setup(t),c=s.client();const kakao=await c.call('/auth/kakao?next=%2Fresult%2Fabc');assert.equal(kakao.status,302);assert.equal(s.oauth[0].provider,'kakao');assert.equal(Object.hasOwn(s.oauth[0].options,'scopes'),false);const set=kakao.headers.getSetCookie().join('\n');for(const name of ['hair_auth_provider','hair_auth_next'])assert.match(set,new RegExp(`${name}=.+HttpOnly.+Secure.+SameSite=Lax`));
 const google=await c.call('/auth/google?next=https://evil.invalid');assert.equal(google.status,302);assert.deepEqual(s.oauth[1],{provider:'google',options:{redirectTo:'https://hair.example/auth/callback',skipBrowserRedirect:true,queryParams:{login_hint:'tnsb5373@gmail.com'}}});
});

test('configured Kakao scopes are passed as one space-separated string',async t=>{const s=await setup(t,{scopes:'profile_nickname,account_email'}),c=s.client();await c.call('/auth/kakao');assert.equal(s.oauth[0].options.scopes,'profile_nickname account_email');});

test('callback consumes intact intent, denies tampering, and fixes cancellation or failure output',async t=>{
 const s=await setup(t),c=s.client();await c.call('/auth/kakao?next=%2Fresult%2Fabc');c.jar.set('hair_auth_next',encodeURIComponent('//evil.invalid'));let response=await c.call('/auth/callback?code=kakao');assert.equal(response.headers.get('location'),'/?auth=failed');assert.match(response.headers.getSetCookie().join('\n'),/hair_auth_provider=;.*Max-Age=0/);assert.match(response.headers.getSetCookie().join('\n'),/hair_auth_next=;.*Max-Age=0/);
 const mixed=s.client(),other=s.client();await mixed.call('/auth/kakao?next=%2Fone');await other.call('/auth/kakao?next=%2Ftwo');mixed.jar.set('hair_auth_next',other.jar.get('hair_auth_next'));response=await mixed.call('/auth/callback?code=kakao');assert.equal(response.headers.get('location'),'/?auth=failed');
 const stale=s.client();await stale.call('/auth/kakao?next=%2Fresult%2Fabc');s.advance(600001);response=await stale.call('/auth/callback?code=kakao');assert.equal(response.headers.get('location'),'/?auth=failed');
 const cancelled=s.client();await cancelled.call('/auth/kakao?next=%2Fresult%2Fabc');response=await cancelled.call('/auth/callback?error=access_denied&error_description=provider-secret');assert.equal(response.headers.get('location'),'/result/abc?auth=cancelled');assert.doesNotMatch(response.headers.get('location'),/provider|secret|access_denied/);
 const missing=s.client();response=await missing.call('/auth/callback?code=kakao');assert.equal(response.headers.get('location'),'/?auth=failed');
});

test('Google callback authorizes exact verified Google admin without claiming or writing a member profile',async t=>{
 const s=await setup(t),c=s.client();let claims=0,writes=0;s.store.claimGuest=async()=>claims++;const save=s.store.saveProfile.bind(s.store);s.store.saveProfile=async(...args)=>{writes++;return save(...args);};await c.call('/auth/google?next=/admin');const response=await c.call('/auth/callback?code=google');assert.equal(response.headers.get('location'),'/admin?auth=success');assert.equal(claims,0);assert.equal(writes,0);assert.doesNotMatch(JSON.stringify([...s.store.profiles.values()]),/NEVER_STORE/);
});

test('Google callback gives the same fixed denial to wrong email, provider, or unverified identity',async t=>{
 const denied={wrong:{...googleAdmin,id:otherId,email:'other@example.com'},provider:{...googleAdmin,id:otherId,app_metadata:{providers:['kakao']}},unverified:{...googleAdmin,id:otherId,email_confirmed_at:null}};
 for(const code of Object.keys(denied)){const s=await setup(t,{users:denied,adminEmail:'tnsb5373@gmail.com'}),c=s.client();let claims=0,writes=0;s.store.claimGuest=async()=>claims++;s.store.saveProfile=async()=>writes++;await c.call('/auth/google?next=/admin');const response=await c.call(`/auth/callback?code=${code}`);assert.equal(response.headers.get('location'),'/admin?auth=denied');assert.equal(claims,0);assert.equal(writes,0);assert.doesNotMatch(response.headers.get('location'),/google|kakao|email|verified/);}
});

test('Kakao callback saves only sanitized provider draft, redirects incomplete users to signup, and never claims early',async t=>{
 const s=await setup(t),c=s.client();let claims=0;s.store.claimGuest=async()=>claims++;await c.call('/auth/kakao?next=%2Frecords');const response=await c.call('/auth/callback?code=kakao');assert.equal(response.headers.get('location'),'/signup?next=%2Frecords');assert.equal(claims,0);const profile=await s.store.getProfile(memberId);assert.deepEqual(profile.document,{nickname:'새로운닉네임',email:'member@example.com',name:'홍길동',gender:'male',birthyear:'1995',phoneNumber:'+821012345678',profileImageSource:'kakao'});assert.doesNotMatch(JSON.stringify(profile),/NEVER_STORE|provider.invalid/);
});

test('completed Kakao callback claims once and returns to the validated original path',async t=>{
 const s=await setup(t),c=s.client();await s.store.saveProfile(memberId,{...validProfile,termsVersion:'2026-09-12',privacyVersion:'2026-09-12'});await s.store.replaceProfilePhoto(memberId,await jpeg());let claims=0;s.store.claimGuest=async()=>claims++;await c.call('/auth/kakao?next=%2Frecords');const response=await c.call('/auth/callback?code=kakao');assert.equal(response.headers.get('location'),'/records?auth=success');assert.equal(claims,1);assert.match(response.headers.getSetCookie().join('\n'),/hair_auth_completed=1/);
});

test('onboarding endpoints require Kakao, expose only the own draft, and stream committed photo bytes',async t=>{
 const s=await setup(t);await s.store.saveProfile(memberId,{nickname:'홍길동',email:'member@example.com'});const kakao=s.client({auth:'kakao'}),google=s.client({auth:'google'}),guest=s.client();assert.equal((await google.call('/api/profile/onboarding')).status,403);assert.equal((await guest.call('/api/profile/onboarding')).status,401);let response=await kakao.call('/api/profile/onboarding?next=https://evil.invalid');assert.deepEqual(await response.json(),{draft:{nickname:'홍길동',email:'member@example.com'},complete:false,photoAvailable:false,next:'/'});assert.equal((await kakao.call('/api/profile/photo')).status,404);const source=await jpeg();response=await uploadPhoto(kakao.call,source);assert.equal(response.status,201);assert.deepEqual(await response.json(),{photoAvailable:true});response=await kakao.call('/api/profile/photo');assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/webp');assert.ok((await response.arrayBuffer()).byteLength>0);
});

test('photo upload rejects malformed, oversized, and extra-file inputs without replacing the committed photo',async t=>{
 const s=await setup(t),c=s.client({auth:'kakao'});await s.store.saveProfile(memberId,{nickname:'홍길동'});assert.equal((await uploadPhoto(c.call,Buffer.from('bad'))).status,400);assert.equal((await uploadPhoto(c.call,Buffer.alloc(10*1024*1024+1))).status,413);const form=new FormData();const bytes=await jpeg();form.append('file',new Blob([bytes]),'one.jpg');form.append('file',new Blob([bytes]),'two.jpg');assert.equal((await c.call('/api/profile/photo',{method:'POST',form})).status,413);assert.equal((await c.call('/api/profile/photo')).status,404);
});

test('valid onboarding completion requires photo, claims this guest once, persists fixed policy versions, and is idempotent',async t=>{
 const s=await setup(t),guest='g'.repeat(43),c=s.client({auth:'kakao',hair_guest:guest});await s.store.saveProfile(memberId,{nickname:'홍길동'});const id=await addReadyAnalysis(s.store,{guestHash:(await import('node:crypto')).createHash('sha256').update(guest).digest('hex')});let claims=0;const claim=s.store.claimGuest.bind(s.store);s.store.claimGuest=async(...args)=>{claims++;return claim(...args);};let response=await c.call('/api/profile/onboarding?next=%2Fresult%2F'+id,{method:'POST',body:{...validProfile,termsVersion:'attacker',privacyVersion:'attacker'}});assert.equal(response.status,400);response=await c.call('/api/profile/onboarding?next=%2Fresult%2F'+id,{method:'POST',body:validProfile});assert.equal(response.status,409);await uploadPhoto(c.call,await jpeg());response=await c.call('/api/profile/onboarding?next=%2Fresult%2F'+id,{method:'POST',body:validProfile});assert.deepEqual(await response.json(),{complete:true,next:`/result/${id}`});assert.equal(claims,1);const profile=await s.store.getProfile(memberId);assert.equal(profile.document.termsVersion,'2026-09-12');assert.equal(profile.document.privacyVersion,'2026-09-12');assert.ok(profile.completedAt);assert.equal((await s.store.get(id)).userId,memberId);response=await c.call('/api/profile/onboarding?next=%2Frecords',{method:'POST',body:validProfile});assert.deepEqual(await response.json(),{complete:true,next:'/records'});assert.equal(claims,1);
});

test('incomplete Kakao identity receives teaser and is denied every completed-member capability until completion',async t=>{
 const s=await setup(t),c=s.client({auth:'kakao'});await s.store.saveProfile(memberId,{nickname:'홍길동'});const id=await addReadyAnalysis(s.store,{userId:memberId});let response=await c.call(`/api/analyses/${id}`);const teaser=await response.json();assert.equal(teaser.report,undefined);assert.ok(teaser.teaser);const denied=[['/api/records','GET'],[`/api/analyses/${id}/character/retry`,'POST'],[`/api/analyses/${id}/note`,'PATCH'],[`/api/analyses/${id}/answers`,'GET'],[`/api/analyses/${id}/export`,'GET'],[`/api/analyses/${id}/share`,'DELETE']];for(const [path,method] of denied)assert.equal((await c.call(path,{method,body:method==='PATCH'?{note:'other'}:method==='POST'?{}:undefined})).status,403,`${method} ${path}`);const share=await (await c.call(`/api/analyses/${id}/share`,{method:'POST',body:{}})).json();assert.equal((await s.store.getShare(new URL(share.url).pathname.split('/').pop())).audience,'guest');assert.deepEqual(await (await c.call('/api/session')).json(),{authenticated:true,onboardingComplete:false,admin:false});
 await uploadPhoto(c.call,await jpeg());await c.call('/api/profile/onboarding',{method:'POST',body:validProfile});assert.deepEqual(await (await c.call('/api/session')).json(),{authenticated:true,onboardingComplete:true,admin:false,loginCompleted:true});assert.deepEqual(await (await c.call('/api/session')).json(),{authenticated:true,onboardingComplete:true,admin:false});assert.equal((await c.call(`/api/analyses/${id}`)).status,200);for(const [path,method] of denied)assert.notEqual((await c.call(path,{method,body:method==='PATCH'?{note:'other'}:method==='POST'?{}:undefined})).status,403,`${method} ${path}`);
});

test('session stays PII-free and account deletion works for incomplete and complete Kakao members',async t=>{
 for(const complete of [false,true]){const s=await setup(t),c=s.client({auth:'kakao'});await s.store.saveProfile(memberId,complete?{...validProfile,termsVersion:'2026-09-12',privacyVersion:'2026-09-12'}:{nickname:'홍길동'});if(complete)await s.store.replaceProfilePhoto(memberId,await jpeg());const session=await (await c.call('/api/session')).json();assert.deepEqual(Object.keys(session).sort(),['admin','authenticated','onboardingComplete']);assert.doesNotMatch(JSON.stringify(session),/@|kakao|google|nickname/);const deleted=await c.call('/api/account',{method:'DELETE'}),text=await deleted.text();assert.equal(deleted.status,204,`${text} signOuts=${s.signOuts()} authDeletes=${s.authDeletes()}`);assert.equal(await s.store.getProfile(memberId),null);}
});

test('demo Kakao login creates an incomplete member and sends them to signup without claiming guest data',async t=>{
 const config=loadConfig({DEMO_MODE:'true',APP_URL:'https://hair.example'}),store=new MemoryStore();let claims=0;store.claimGuest=async()=>claims++;const app=createApp({config,store,providers:{}}),server=app.listen(0);await new Promise(resolve=>server.once('listening',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));const response=await fetch(`http://127.0.0.1:${server.address().port}/auth/kakao?next=%2Frecords`,{headers:{Cookie:`hair_guest=${'g'.repeat(43)}`},redirect:'manual'});assert.equal(response.headers.get('location'),'/signup?next=%2Frecords');assert.equal(claims,0);const profile=[...store.profiles.values()][0];assert.equal(profile.completedAt,null);assert.deepEqual(profile.document.profileImageSource,'kakao');
});
