import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHmac} from 'node:crypto';
import {createApp} from '../../server/app.mjs';
import {loadConfig} from '../../server/config.mjs';
import {MemoryStore,DAY} from '../../server/store.mjs';
import {operations,windowFor} from '../../server/operations.mjs';
import {isAdmin,isGoogleOAuthAdmin} from '../../server/admin.mjs';
const admin=randomUUID(),member=randomUUID(),emptyMember=randomUUID();
async function setup(t){let now=Date.parse('2026-09-12T00:05:00+09:00');const config=loadConfig({APP_URL:'http://localhost:3000',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'public',SUPABASE_SECRET_KEY:'fixture',GOOGLE_CLOUD_PROJECT:'test-project',GOOGLE_CLOUD_LOCATION:'global',VERTEX_MODEL:'gemini-3.5-flash',OPENAI_API_KEY:'fixture',IP_HASH_SECRET:'fixture-hash',ADMIN_USER_IDS:admin});const store=new MemoryStore({clock:()=>now});const ops=operations(store);await ops.addDemoUser(admin);await ops.addDemoUser(member);await ops.addDemoUser(emptyMember);const authClientFactory=(_url,_key,options)=>({auth:{getUser:async()=>{const token=options.cookies.getAll().find(c=>c.name==='auth')?.value;return {data:{user:token==='admin'?{id:admin}:token==='member'?{id:member,user_metadata:{admin:true}}:null},error:null};}}});const app=createApp({config,store,providers:{},authClientFactory});store.client={from:()=>({select:()=>({eq:(_k,id)=>({maybeSingle:async()=>({data:ops.revoked.has(id)?{user_id:id}:null,error:null})})})})};const server=app.listen(0);await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>server.close(r)));const call=(path,{who='admin',method='GET',body,headers={}}={})=>fetch(`http://127.0.0.1:${server.address().port}`+path,{method,headers:{Cookie:`auth=${who}; hair_guest=${'g'.repeat(43)}`,Origin:config.appUrl,...headers,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,redirect:'manual'});return {store,ops,config,call,advance:ms=>now+=ms};}
async function analysis(s,{userId=member,createdAt,status='ready'}={}){const id=randomUUID(),a={id,userId,guestHash:'NEVER_RETURN',createdAt:createdAt||new Date(s.store.clock()).toISOString(),expiresAt:new Date(s.store.clock()+DAY).toISOString(),status,photos:[{part:'hairline',path:`${id}/photo.webp`,thumbnailPath:`${id}/thumb.webp`,hash:'NEVER_RETURN'}],answers:{age:24,change:'hairline',trigger:'illness',careSince:'over6',secret:'NEVER_RETURN'},note:'haircut',report:{score:40,roast:'stored text',sections:[],character:{status:'ready',copy:'stored copy',path:`${id}/char.webp`,model:'internal model'},internal:'NEVER_RETURN'},generation:1,deletedAt:null};await s.store.insert(a);for(const p of ['photo','thumb','char'])await s.store.putObject(id,`${id}/${p}.webp`,Buffer.from('fixture-image'),a.expiresAt);return a;}
test('admin config normalizes Google emails and rejects malformed allowlist entries',()=>{
  const config=loadConfig({DEMO_MODE:'true',ADMIN_GOOGLE_EMAILS:' Admin@Example.COM, second@example.com '});
  assert.deepEqual([...config.adminGoogleEmails],['admin@example.com','second@example.com']);
  assert.throws(()=>loadConfig({DEMO_MODE:'true',ADMIN_GOOGLE_EMAILS:'admin@example.com,broken'}),/ADMIN_GOOGLE_EMAILS/);
  assert.throws(()=>loadConfig({DEMO_MODE:'true',ADMIN_GOOGLE_EMAILS:'admin@example.com,'}),/ADMIN_GOOGLE_EMAILS/);
});
test('allowlist accepts UUID or a verified exact Google identity and ignores user metadata',()=>{
  const config=loadConfig({DEMO_MODE:'true',ADMIN_USER_IDS:admin,ADMIN_GOOGLE_EMAILS:' Admin@Example.COM '});config.demo=false;
  assert.equal(isAdmin({userId:admin},config),true);
  assert.equal(isGoogleOAuthAdmin({userId:admin},config),false);
  assert.equal(isGoogleOAuthAdmin({userId:member,email:'admin@example.com',emailVerified:true,providers:['google']},config),true);
  assert.equal(isGoogleOAuthAdmin({userId:admin,email:'wrong@example.com',emailVerified:true,providers:['google']},config),false);
  assert.equal(isAdmin({userId:member,email:'admin@example.com',emailVerified:true,providers:['google']},config),true);
  assert.equal(isAdmin({userId:member,email:' ADMIN@EXAMPLE.COM ',emailVerified:true,providers:['google']},config),true);
  assert.equal(isAdmin({userId:member,email:'admin@example.com',emailVerified:false,providers:['google']},config),false);
  assert.equal(isAdmin({userId:member,email:'admin@example.com',emailVerified:true,providers:['kakao']},config),false);
  assert.equal(isAdmin({userId:member,email:'admin@example.com.evil',emailVerified:true,providers:['google']},config),false);
  assert.equal(isAdmin({userId:member,user_metadata:{email:'admin@example.com',email_verified:true,providers:['google'],admin:true}},config),false);
  assert.equal(isAdmin({userId:'forged',email:'admin@example.com',emailVerified:true,providers:['google']},config),false);
  assert.equal(isAdmin({userId:member,email:'admin@example.com',emailVerified:true,providers:['google']},{demo:false,env:{},adminGoogleEmails:'prefix-admin@example.com-suffix'}),false);
});
test('demo admin remains unavailable in production',()=>{
  assert.equal(isAdmin({userId:admin},{demo:true,env:{NODE_ENV:'production',DEMO_ADMIN_ENABLED:'true'}}),false);
  assert.equal(isAdmin({userId:admin},{demo:true,env:{NODE_ENV:'development',DEMO_ADMIN_ENABLED:'true'}}),true);
});
test('production middleware authorizes only a confirmed allowlisted Google Auth identity',async t=>{
  const allowed=randomUUID();
  const config=loadConfig({APP_URL:'http://localhost:3000',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'public',SUPABASE_SECRET_KEY:'fixture',GOOGLE_CLOUD_PROJECT:'test-project',GOOGLE_CLOUD_LOCATION:'global',VERTEX_MODEL:'gemini-3.5-flash',OPENAI_API_KEY:'fixture',IP_HASH_SECRET:'fixture-hash',ADMIN_GOOGLE_EMAILS:'admin@example.com'});
  const store=new MemoryStore();let revocationReads=0;
  const base={id:allowed,email:'admin@example.com',email_confirmed_at:'2026-09-12T01:02:03.000Z'};
  const users={
    valid:{...base,app_metadata:{providers:['google']}},
    kakao:{...base,app_metadata:{providers:['kakao']}},
    unverified:{...base,email_confirmed_at:null,app_metadata:{providers:['google']}},
    spoof:{id:allowed,app_metadata:{providers:['kakao']},user_metadata:{email:'admin@example.com',email_confirmed_at:'2026-09-12T01:02:03.000Z',providers:['google']}},
    padded:{...base,app_metadata:{providers:[' google']}},
    mixed:{...base,app_metadata:{providers:['google',42]}},
    malformed:{...base,id:'not-a-uuid',app_metadata:{providers:['google']}},
  };
  const authClientFactory=(_url,_key,options)=>({auth:{getUser:async()=>({data:{user:users[options.cookies.getAll().find(cookie=>cookie.name==='auth')?.value]||null},error:null})}});
  store.client={from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>{revocationReads++;return {data:null,error:null};}})})})};
  const app=createApp({config,store,providers:{},authClientFactory});
  const server=app.listen(0);await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const session=async who=>(await (await fetch(`http://127.0.0.1:${server.address().port}/api/admin/session`,{headers:{Cookie:`auth=${who}; hair_guest=${'g'.repeat(43)}`}})).json());
  assert.deepEqual(await session('valid'),{authenticated:true,admin:true,demo:false});
  for(const who of ['kakao','unverified','spoof','padded','mixed'])assert.deepEqual(await session(who),{authenticated:true,admin:false,demo:false});
  assert.deepEqual(await session('malformed'),{authenticated:false,admin:false,demo:false});
  assert.equal(revocationReads,6,'malformed UUID must fail before the revocation query');
});
test('admin endpoints deny guest/member/forged UUID and cross-site reads; session is minimal',async t=>{const s=await setup(t);assert.equal((await s.call('/api/admin/overview',{who:'guest'})).status,401);assert.equal((await s.call('/api/admin/overview',{who:'member'})).status,403);assert.equal((await s.call('/api/admin/overview',{who:admin})).status,401);assert.equal((await s.call('/api/admin/overview',{headers:{Origin:'https://evil.invalid'}})).status,403);assert.equal((await s.call('/api/admin/overview',{headers:{'Sec-Fetch-Site':'same-site'}})).status,403);assert.deepEqual(await (await s.call('/api/admin/session')).json(),{authenticated:true,admin:true,demo:false});assert.match((await s.call('/api/admin/overview')).headers.get('cache-control'),/private.*no-store/);const requestId=randomUUID();await s.ops.beginRequest({id:requestId,startedAt:new Date(s.store.clock()).toISOString(),status:'ambiguous',estimatedUsd:null});const ledger=await s.call('/api/admin/ai-requests?status=ambiguous');assert.equal(ledger.status,200);const row=(await ledger.json()).items[0];assert.equal(row.id,requestId);assert.equal(row.status,'ambiguous');assert.equal(row.estimatedUsd,null);});
test('users include actual simulated member with no analysis; pagination deterministic and capped',async t=>{const s=await setup(t);await analysis(s);const users=await (await s.call('/api/admin/users?limit=2')).json();assert.equal(users.total,3);assert.equal(users.items.length,2);assert.equal(users.hasMore,true);const detail=await (await s.call('/api/admin/users/'+emptyMember)).json();assert.equal(detail.user.id,emptyMember);assert.equal(detail.analyses.total,0);assert.ok(detail.auditId);assert.equal((await s.call('/api/admin/users?limit=51')).status,400);assert.equal((await s.call('/api/admin/users?search=a@example.com')).status,400);assert.equal((await s.call('/api/admin/analyses?analysisId=bad')).status,400);assert.equal((await s.call('/api/admin/jobs?status=secret')).status,400);});
test('private stored detail strips aggregate internals, audits before disclosure, and media is admin-bound',async t=>{const s=await setup(t),a=await analysis(s);const detail=await (await s.call('/api/admin/analyses/'+a.id)).json();assert.equal(detail.analysis.report.score,40);assert.equal(detail.analysis.answers.age,24);assert.equal(detail.analysis.answers.trigger,'illness');assert.equal(detail.analysis.answers.careSince,'over6');assert.doesNotMatch(JSON.stringify(detail),/NEVER_RETURN|internal model/);assert.equal(s.ops.audits.at(-1).action,'analysis_detail');const url=detail.analysis.photos[0].url;assert.equal((await s.call(url)).status,200);assert.equal((await s.call(url,{who:'member'})).status,403);assert.equal((await s.call(url.replace('/api/admin/media','/api/media'))).status,404);assert.equal((await s.call(url.replace('photo.webp','thumb.webp'))).status,404);s.advance(60001);assert.equal((await s.call(url)).status,404);const audit=s.ops.audit.bind(s.ops);s.ops.audit=async()=>{throw new Error('audit unavailable');};assert.equal((await s.call('/api/admin/analyses/'+a.id)).status,500);s.ops.audit=audit;});
test('delete and share revoke respect domain tombstones, revoke old media and audit outcome',async t=>{const s=await setup(t),a=await analysis(s);await s.store.addShare({token:'test-token',analysisId:a.id,audience:'full',expiresAt:a.expiresAt});const detail=await (await s.call('/api/admin/analyses/'+a.id)).json();assert.equal((await s.call(`/api/admin/analyses/${a.id}/share`,{method:'DELETE'})).status,200);assert.equal(await s.store.getShare('test-token'),null);const response=await s.call('/api/admin/analyses/'+a.id,{method:'DELETE'});assert.equal(response.status,202);assert.equal((await response.json()).status,'deletion_pending');assert.equal((await s.call(detail.analysis.photos[0].url)).status,404);assert.equal((await s.store.get(a.id)).generation,2);assert.equal((await s.call('/api/admin/analyses/'+a.id)).status,404);assert.equal((await s.call('/api/admin/analyses/'+a.id,{method:'DELETE'})).status,404);assert.equal(s.ops.audits.at(-1).outcome,'failed');});
test('revoked/deleted account cannot expose private analyses or media',async t=>{const s=await setup(t),a=await analysis(s);const d=await (await s.call('/api/admin/analyses/'+a.id)).json();s.ops.revoked.add(member);assert.equal((await s.call(d.analysis.photos[0].url)).status,404);assert.equal((await s.call('/api/admin/analyses/'+a.id)).status,404);assert.equal((await (await s.call('/api/admin/analyses')).json()).total,0);s.ops.revoked.add(admin);assert.equal((await s.call('/api/admin/overview')).status,401);});
test('KST boundary and actual object bytes differ correctly from photo metadata',async t=>{const s=await setup(t);await analysis(s,{createdAt:'2026-09-11T14:59:59.000Z'});await analysis(s,{createdAt:'2026-09-11T15:00:00.000Z',status:'failed'});const d=await (await s.call('/api/admin/overview?days=1')).json();assert.equal(d.window.from,'2026-09-11T15:00:00.000Z');assert.equal(d.window.timezone,'Asia/Seoul');assert.equal(d.analyses,1);assert.equal(d.failed,1);assert.equal(d.storage.objectCount,6);assert.equal(d.storage.bytes,78);assert.equal(d.lastProcessingAt,null);assert.throws(()=>windowFor('2'),/기간/);});

test('member detail exposes stored profile and retained first acquisition without provider internals',async t=>{
  const s=await setup(t);
  await s.store.saveProfile(member,{nickname:'회원닉',email:'member@example.com',name:'홍길동',gender:'male',birthyear:'1995',phoneNumber:'+821012345678'});
  const hash=createHmac('sha256',s.config.ipSecret).update(`user:${member}`).digest('hex');
  const at=new Date(s.store.clock()).toISOString();
  s.ops.outbox.set('first',{createdAt:at,payload:{user_id:hash,event_properties:{utm_source:'instagram',utm_medium:'social',utm_campaign:'launch',referrer_host:'example.com',secret:'NEVER_RETURN'}}});
  s.ops.outbox.set('other',{createdAt:at,payload:{user_id:'unrelated',event_properties:{utm_source:'other'}}});
  const d=await (await s.call('/api/admin/users/'+member)).json();
  assert.equal(d.user.name,'홍길동');assert.equal(d.user.nickname,'회원닉');assert.equal(d.user.phoneNumber,'+821012345678');assert.equal(d.user.birthyear,'1995');assert.equal(d.user.gender,'male');
  assert.deepEqual(d.user.acquisition,{source:'instagram',medium:'social',campaign:'launch',referrer:'example.com',observedAt:at});
  assert.equal(d.user.profileImageUrl,null);assert.doesNotMatch(JSON.stringify(d),/NEVER_RETURN/);
  const absent=await (await s.call('/api/admin/users/'+emptyMember)).json();assert.equal(absent.user.acquisition,null);
  s.advance(31*DAY);assert.equal((await (await s.call('/api/admin/users/'+member)).json()).user.acquisition,null);
});
test('admin profile image requires admin signature and revokes after replacement, deletion or expiry',async t=>{
  const s=await setup(t),path=`profiles/${member}/profile.webp`,at=new Date(s.store.clock()).toISOString();
  await s.store.saveProfile(member,{nickname:'닉네임'});
  s.store.profileMedia.set(member,{path,updatedAt:at});
  // Isolate authorization and races from image transformation.
  s.store.readProfilePhoto=async()=>Buffer.from('profile-image');
  const detail=async()=> (await (await s.call('/api/admin/users/'+member)).json());
  const url=(await detail()).user.profileImageUrl;
  assert.equal((await s.call(url)).status,200);assert.equal(s.ops.audits.at(-1).action,'user_profile_media');
  assert.equal((await s.call(url,{who:'member'})).status,403);
  assert.equal((await s.call(url.replace(member,emptyMember))).status,404);
  s.advance(60001);assert.equal((await s.call(url)).status,404);
  const next=(await detail()).user.profileImageUrl;
  s.store.profileMedia.get(member).updatedAt='replacement';assert.equal((await s.call(next)).status,404);
  const replaced=(await detail()).user.profileImageUrl;
  s.store.readProfilePhoto=async()=>{s.ops.revoked.add(member);return Buffer.from('private');};
  assert.equal((await s.call(replaced)).status,404);
  assert.equal((await s.call('/api/admin/users/'+member)).status,404);
});
test('admin answers keep uploaded crown but result photos match user selected analysis scope',async t=>{
 const s=await setup(t),a=await analysis(s);
 await s.store.modify(a.id,current=>{current.includeCrown=false;current.photos.push({part:'crown',path:`${a.id}/crown.webp`,thumbnailPath:`${a.id}/crown-thumb.webp`});});
 let d=await(await s.call('/api/admin/analyses/'+a.id)).json();
 assert.deepEqual(d.analysis.photos.map(p=>p.part),['hairline','crown']);assert.deepEqual(d.analysis.report.photos.map(p=>p.part),['hairline']);
 await s.store.modify(a.id,current=>{current.includeCrown=true;});d=await(await s.call('/api/admin/analyses/'+a.id)).json();assert.deepEqual(d.analysis.report.photos.map(p=>p.part),['hairline','crown']);
});

test('admin photos and generated image survive hosting route-query collisions',async t=>{
 const s=await setup(t),a=await analysis(s),d=await(await s.call('/api/admin/analyses/'+a.id)).json();
 for(const url of [d.analysis.photos[0].url,d.analysis.report.character.url]){
  assert.equal((await s.call(url+'&path=admin%2Fmedia')).status,200);
  assert.equal((await s.call(url+'&path=admin%2Fmedia',{who:'member'})).status,403);
 }
});
