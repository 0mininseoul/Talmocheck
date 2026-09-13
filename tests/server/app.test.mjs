import test from 'node:test';import assert from 'node:assert/strict';import sharp from 'sharp';
import {createApp} from '../../server/app.mjs';import {loadConfig,safeNext} from '../../server/config.mjs';import {MemoryStore,DAY} from '../../server/store.mjs';import {createProviders} from '../../server/providers.mjs';import {runOnce} from '../../server/worker.mjs';
const answers={age:24,change:'hairline',symptoms:'none',father:'yes',fatherAge:'30s',maternal:'none',relatives:'unknown',care:'none'};
async function setup(t,options={}) {let time=Date.now();const config=loadConfig({DEMO_MODE:'true',APP_URL:'http://localhost:3000',DAILY_ANALYSIS_LIMIT:'100',DAILY_IP_ANALYSIS_LIMIT:'100',...options.env});const store=new MemoryStore({clock:()=>time});const providers=options.providers||createProviders(config);const app=createApp({config,store,providers});const server=app.listen(0);await new Promise(resolve=>server.once('listening',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));const base=`http://127.0.0.1:${server.address().port}`;const clients=[];
 const client=()=>{const cookies=new Map();const call=async(url,{body,method='GET',form,origin=true}={})=>{const headers={Cookie:[...cookies].map(([k,v])=>`${k}=${v}`).join(';')};if(origin)headers.Origin=config.appUrl;if(body!==undefined)headers['Content-Type']='application/json';const r=await fetch(base+url,{method,headers,body:form|| (body!==undefined?JSON.stringify(body):undefined),redirect:'manual'});for(const c of r.headers.getSetCookie()){const [kv]=c.split(';'),i=kv.indexOf('=');cookies.set(kv.slice(0,i),kv.slice(i+1));}return r;};clients.push(call);return call;};
 return {store,config,providers,client,advance:ms=>time+=ms,async cycle(){return runOnce({store,config,providers});}};
}
const create=async c=>(await (await c('/api/analyses',{method:'POST',body:{consents:{adult:true,terms:true,roast:true}}})).json()).id;
async function photo(c,id,part='hairline',color='teal'){const form=new FormData();form.set('part',part);form.set('file',new Blob([await sharp({create:{width:200,height:300,channels:3,background:color}}).jpeg().toBuffer()],{type:'image/jpeg'}),'photo.jpg');const r=await c(`/api/analyses/${id}/photos`,{method:'POST',form});assert.equal(r.status,201,await r.text());}
const seal=(c,id,includeCrown=false)=>c(`/api/analyses/${id}/seal`,{method:'POST',body:{includeCrown}});
const answer=(c,id,a=answers)=>c(`/api/analyses/${id}/answers`,{method:'PUT',body:{answers:a}});
const get=async(c,id)=>(await c(`/api/analyses/${id}`)).json();
async function onboard(c,next='/'){const response=await c(`/api/profile/onboarding?next=${encodeURIComponent(next)}`,{method:'POST',body:{name:'홍길동',gender:'male',birthyear:'1995',phoneNumber:'+821012345678',termsAccepted:true,privacyAccepted:true}});assert.equal(response.status,200,await response.text());}
test('answers then photos and photos then answers both finalize; duplicate seals do not add jobs',async t=>{for(const firstAnswers of [true,false]){const s=await setup(t),c=s.client(),id=await create(c);if(firstAnswers)await answer(c,id);await photo(c,id);await seal(c,id);await seal(c,id);assert.equal(s.store.jobs.size,1);await s.cycle();if(!firstAnswers){assert.equal((await get(c,id)).status,'awaiting_answers');await answer(c,id);}assert.equal((await get(c,id)).status,'ready');assert.equal(s.store.jobs.size,2);await s.cycle();assert.equal((await s.store.get(id)).report.character.status,'ready');}});
test('guest DTO/share never include numbers/details/character; ownership/login/records and private media',async t=>{const s=await setup(t),c=s.client(),stranger=s.client(),id=await create(c);await photo(c,id);await answer(c,id);await seal(c,id);await s.cycle();await s.cycle();const guest=await get(c,id);assert.equal(guest.report,undefined);for(const field of ['score','expectedAge','hairlineScore','crownScore','character','answers','sections'])assert.equal(guest.teaser[field],undefined);assert.equal((await stranger(`/api/analyses/${id}`)).status,404);const share=await (await c(`/api/analyses/${id}/share`,{method:'POST',body:{}})).json();assert.equal(share.title,'탈모 판독기');assert.doesNotMatch(share.description,/40%|32세/);const landing=await (await c(new URL(share.url).pathname)).text();assert.doesNotMatch(landing,/character|photo|40%|32세/);const media=guest.teaser.photos[0].url;assert.equal((await c(media)).status,200);assert.equal((await stranger(media)).status,404);await c(`/auth/kakao?next=/result/${id}`);await onboard(c,`/result/${id}`);const full=await get(c,id);assert.equal(full.report.score,40);assert.equal(full.report.expectedAge,32);assert.equal((await c(full.report.character.url)).status,200);assert.equal((await (await c('/api/records')).json()).records.length,1);assert.equal((await c(`/api/analyses/${id}/answers`)).status,200);assert.equal((await c(`/api/analyses/${id}/export`)).status,200);assert.equal((await c(`/api/analyses/${id}/note`,{method:'PATCH',body:{note:'haircut'}})).status,204);await c(`/api/analyses/${id}/share`,{method:'DELETE'});assert.equal((await c(new URL(share.url).pathname)).status,410);s.advance(61000);assert.equal((await c(media)).status,404);});
test('delete blocks previously signed URLs immediately and late analysis cannot resurrect',async t=>{let resolve;const s=await setup(t,{providers:{model:'fixture',observe:()=>new Promise(r=>resolve=r)}}),c=s.client(),id=await create(c);await photo(c,id);await answer(c,id);await seal(c,id);const media=(await get(c,id)).teaser.photos[0].url;const cycle=s.cycle();await new Promise(r=>setImmediate(r));await c(`/api/analyses/${id}`,{method:'DELETE'});assert.equal((await c(media)).status,404);resolve({hairline:{valid:true,R:2,F:1},crown:null,atypical:false});await cycle;assert.equal((await s.store.get(id)).report,null);assert.equal((await c(`/api/analyses/${id}`)).status,404);await s.store.cleanup();assert.equal(s.store.objects.size,0);});
test('late character after answer edit cannot overwrite fresh report',async t=>{let resolve;const config=loadConfig({DEMO_MODE:'true'});const providers=createProviders(config);const actual=providers.character;providers.character=()=>new Promise(r=>resolve=r);const s=await setup(t,{providers}),c=s.client(),id=await create(c);await photo(c,id);await seal(c,id);await answer(c,id);await s.cycle();const pending=s.cycle();await new Promise(r=>setImmediate(r));await answer(c,id,{...answers,age:35});resolve(await actual());await pending;const a=await s.store.get(id);assert.equal(a.report.age,35);assert.equal(a.report.character.status,'pending');assert.equal([...s.store.objects.keys()].some(p=>p.includes('character')),false);});
test('analysis retry max one; character failures no auto retry; global cap and origin guarded',async t=>{let calls=0;const s=await setup(t,{providers:{model:'bad',async observe(){calls++;throw new Error('secret');}}}),c=s.client(),id=await create(c);await photo(c,id);await seal(c,id);await s.cycle();await s.cycle();assert.equal(await s.cycle(),false);assert.equal(calls,2);assert.equal((await get(c,id)).status,'failed');assert.equal((await c('/api/analyses',{method:'POST',body:{},origin:false})).status,403);const limited=await setup(t,{env:{MAX_DAILY_AI_JOBS:'1'}}),d=limited.client(),other=await create(d);await photo(d,other);await seal(d,other);await answer(d,other);await limited.cycle();await limited.cycle();assert.equal((await limited.store.get(other)).report.character.status,'failed');});
test('expired reports blocked; quotas persist across fresh guest cookies using IP key; account purge',async t=>{const s=await setup(t,{env:{DAILY_IP_ANALYSIS_LIMIT:'2'}}),c=s.client();const id=await create(c);await create(s.client());assert.equal((await s.client()('/api/analyses',{method:'POST',body:{consents:{adult:true,terms:true,roast:true}}})).status,429);await photo(c,id);await c('/auth/kakao');await onboard(c);await c('/api/account',{method:'DELETE'});assert.equal((await c(`/api/analyses/${id}`)).status,404);await s.store.cleanup();assert.equal(s.store.objects.size,0);});
test('invalid crown can be explicitly excluded, cache reuses same owner/model/hash without extending expiry',async t=>{let calls=0;const s=await setup(t,{providers:{model:'fixed',async observe(){calls++;return {hairline:{valid:true,R:2,F:1},crown:{valid:false},atypical:false};}}}),c=s.client(),id=await create(c);await photo(c,id);await photo(c,id,'crown');await seal(c,id,true);await answer(c,id);await s.cycle();assert.equal((await get(c,id)).status,'retake');await seal(c,id,false);assert.equal((await get(c,id)).status,'ready');assert.equal((await s.store.get(id)).report.crownScore,null);const s2=await setup(t),d=s2.client(),one=await create(d);await photo(d,one);await seal(d,one);await s2.cycle();const exp=(await s2.store.get(one)).expiresAt;s2.advance(DAY);const two=await create(d);await photo(d,two);await seal(d,two);assert.equal((await s2.store.get(two)).expiresAt,exp);assert.equal((await s2.store.get(two)).observation.hairline.R,2);assert.equal(s2.store.jobs.size,1);});
test('configuration and safe redirect guards',()=>{assert.throws(()=>loadConfig({}),/setup required/);assert.throws(()=>loadConfig({DEMO_MODE:'true',NODE_ENV:'production'}),/forbidden/);for(const unsafe of ['//evil.test','/\\evil.test','/%2e%2e//evil.example','/safe/%2e%2e//evil.example','/%5cevil.example','/%0aevil.example','https://evil.example'])assert.equal(safeNext(unsafe),'/',unsafe);assert.equal(safeNext('/result/x?ok=1'),'/result/x?ok=1');});
test('Kakao OAuth scopes default empty and accept only a unique reviewed subset',()=>{
  assert.deepEqual(loadConfig({DEMO_MODE:'true'}).kakaoOauthScopes,[]);
  assert.equal(loadConfig({DEMO_MODE:'true',KAKAO_ADMIN_KEY:'a'.repeat(32)}).kakaoAdminKey,'a'.repeat(32));
  assert.throws(()=>loadConfig({DEMO_MODE:'true',KAKAO_ADMIN_KEY:'not-a-key'}),/KAKAO_ADMIN_KEY/);
  assert.deepEqual(loadConfig({DEMO_MODE:'true',KAKAO_OAUTH_SCOPES:'profile_nickname, account_email'}).kakaoOauthScopes,['profile_nickname','account_email']);
  assert.throws(()=>loadConfig({DEMO_MODE:'true',KAKAO_OAUTH_SCOPES:'profile_nickname,profile_nickname'}),/KAKAO_OAUTH_SCOPES/);
  assert.throws(()=>loadConfig({DEMO_MODE:'true',KAKAO_OAUTH_SCOPES:'profile_nickname,friends'}),/KAKAO_OAUTH_SCOPES/);
});
test('valid two-photo observation survives exclude then reinclude without truncated self-cache',async t=>{const s=await setup(t),c=s.client(),id=await create(c);await photo(c,id);await photo(c,id,'crown');await answer(c,id);await seal(c,id,true);await s.cycle();const initial=await s.store.get(id);assert.equal(initial.report.crownScore,25);await seal(c,id,false);const excluded=await s.store.get(id);assert.equal(excluded.report.crownScore,null);assert.equal(excluded.cachedObservation.crown.C,1);assert.equal(excluded.cacheKey,initial.cacheKey);await seal(c,id,true);const included=await s.store.get(id);assert.equal(included.status,'ready');assert.equal(included.report.crownScore,25);assert.equal(included.cachedExpiresAt,initial.cachedExpiresAt);});
test('editing answers after exhausted provider retries preserves failed terminal state',async t=>{let calls=0;const s=await setup(t,{providers:{model:'bad',async observe(){calls++;throw new Error('fail');}}}),c=s.client(),id=await create(c);await photo(c,id);await seal(c,id);await s.cycle();await s.cycle();await answer(c,id);assert.equal((await get(c,id)).status,'failed');assert.equal(await s.cycle(),false);assert.equal(calls,2);});
test('thumbnail upload failure cleans the already uploaded photo',async t=>{const s=await setup(t),c=s.client(),id=await create(c);const original=s.store.putObject.bind(s.store);s.store.putObject=async(...args)=>{if(args[1].includes('-thumb'))throw new Error('thumbnail upload failed');return original(...args);};const form=new FormData();form.set('part','hairline');form.set('file',new Blob([await sharp({create:{width:200,height:300,channels:3,background:'teal'}}).jpeg().toBuffer()],{type:'image/jpeg'}),'photo.jpg');assert.equal((await c(`/api/analyses/${id}/photos`,{method:'POST',form})).status,500);assert.equal(s.store.objects.size,0);assert.equal((await s.store.get(id)).photos.length,0);});
test('unchanged share prefetch reuses bounded snapshots; brand OG is PNG',async t=>{const s=await setup(t),c=s.client(),id=await create(c);await photo(c,id);await answer(c,id);await seal(c,id);await s.cycle();const share=()=>c(`/api/analyses/${id}/share`,{method:'POST',body:{}}).then(r=>r.json());const guests=await Promise.all(Array.from({length:12},share));assert.equal(new Set(guests.map(s=>s.url)).size,1);assert.equal(s.store.shares.size,1);await c('/auth/kakao');await onboard(c);const full=await Promise.all(Array.from({length:12},share));assert.equal(new Set(full.map(s=>s.url)).size,1);assert.equal(s.store.shares.size,2);assert.notEqual(guests[0].url,full[0].url);const image=await c('/og-brand.png');assert.equal(image.headers.get('content-type'),'image/png');const meta=await sharp(Buffer.from(await image.arrayBuffer())).metadata();assert.equal(meta.width,1200);assert.equal(meta.height,630);});
test('replacement seal cannot bind an older observation to the new photo cache key',async t=>{let calls=0;const s=await setup(t,{providers:{model:'cache-regression',async observe(){calls++;return {hairline:{valid:true,R:calls===1?1:4,F:calls===1?1:4},crown:null,atypical:false};}}}),c=s.client(),first=await create(c);await photo(c,first,'hairline','teal');await seal(c,first);await s.cycle();const before=await s.store.get(first);assert.equal(before.observation.hairline.R,1);await photo(c,first,'hairline','red');await seal(c,first);const replacement=await s.store.get(first);assert.notEqual(replacement.cacheKey,replacement.cachedObservationKey);const second=await create(c);await photo(c,second,'hairline','red');await seal(c,second);const waiting=await s.store.get(second);assert.equal(waiting.status,'analyzing');assert.equal(waiting.observation,null,'red photo must not get the previous teal observation');assert.equal(calls,1);await s.cycle();await s.cycle();assert.equal(calls,3);assert.equal((await s.store.get(second)).observation.hairline.R,4);});

test('demo OAuth creates an incomplete session and onboarding completes it once',async t=>{
  const s=await setup(t),c=s.client(),id=await create(c);
  const response=await c(`/auth/kakao?next=${encodeURIComponent(`/result/${id}?from=teaser`)}`);
  assert.equal(response.status,302);
  assert.equal(response.headers.get('location'),`/signup?next=${encodeURIComponent(`/result/${id}?from=teaser`)}`);
  assert.match(response.headers.getSetCookie().join('\n'),/hair_auth_intent=;[^\n]*Max-Age=0/);
  assert.deepEqual(await (await c('/api/session')).json(),{authenticated:true,onboardingComplete:false,admin:false});
  await onboard(c,`/result/${id}?from=teaser`);
  assert.deepEqual(await (await c('/api/session')).json(),{authenticated:true,onboardingComplete:true,admin:false,loginCompleted:true});
  assert.deepEqual(await (await c('/api/session')).json(),{authenticated:true,onboardingComplete:true,admin:false});
});

test('OAuth callback sanitizes provider cancellation and consumes the saved return path',async t=>{
  const module=await import('../../server/app.mjs');
  assert.equal(typeof module.authReturnPath,'function');
  assert.equal(module.authReturnPath('/result/123?from=teaser','cancelled'),'/result/123?from=teaser&auth=cancelled');
  assert.equal(module.authReturnPath('//evil.test','failed'),'/?auth=failed');
  assert.equal(module.authReturnPath('/result/123','provider secret'),'/result/123?auth=failed');
});

test('OAuth callback redirects a provider cancellation without exposing provider text',async t=>{
  const config=loadConfig({APP_URL:'http://localhost:3000',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'publishable',SUPABASE_SECRET_KEY:'secret',GOOGLE_CLOUD_PROJECT:'project',GOOGLE_CLOUD_LOCATION:'global',VERTEX_MODEL:'model',OPENAI_API_KEY:'openai',IP_HASH_SECRET:'hash-secret'});
  const store=new MemoryStore();
  const auth={auth:{getUser:async()=>({data:{user:null},error:null}),signInWithOAuth:async()=>({data:{url:'https://provider.invalid/start'},error:null})}};
  const app=createApp({config,store,providers:createProviders(config),authClientFactory:()=>auth});
  const server=app.listen(0);await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base=`http://127.0.0.1:${server.address().port}`;
  const start=await fetch(`${base}/auth/kakao?next=${encodeURIComponent('/result/123?from=teaser')}`,{headers:{Cookie:`hair_guest=${'g'.repeat(43)}`},redirect:'manual'});
  const response=await fetch(`${base}/auth/callback?error=access_denied&error_description=${encodeURIComponent('<provider secret>')}`,{headers:{Cookie:`hair_guest=${'g'.repeat(43)}; ${intentCookies(start)}`},redirect:'manual'});
  assert.equal(response.status,302);
  assert.equal(response.headers.get('location'),'/result/123?from=teaser&auth=cancelled');
  assert.doesNotMatch(response.headers.get('location'),/provider|secret|access_denied/);
  assert.match(response.headers.getSetCookie().join('\n'),/hair_auth_intent=;[^\n]*Max-Age=0/);
  assert.doesNotMatch(response.headers.getSetCookie().join('\n'),/hair_guest=;/);
});

test('OAuth callback redirects exchange failure with a fixed public result',async t=>{
  const config=loadConfig({APP_URL:'http://localhost:3000',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'publishable',SUPABASE_SECRET_KEY:'secret',GOOGLE_CLOUD_PROJECT:'project',GOOGLE_CLOUD_LOCATION:'global',VERTEX_MODEL:'model',OPENAI_API_KEY:'openai',IP_HASH_SECRET:'hash-secret'});
  const store=new MemoryStore();
  const auth={auth:{getUser:async()=>({data:{user:null},error:null}),signInWithOAuth:async()=>({data:{url:'https://provider.invalid/start'},error:null}),exchangeCodeForSession:async()=>({data:{user:null},error:{message:'provider secret'}})}};
  const app=createApp({config,store,providers:createProviders(config),authClientFactory:()=>auth});
  const server=app.listen(0);await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base=`http://127.0.0.1:${server.address().port}`;
  const start=await fetch(`${base}/auth/kakao?next=${encodeURIComponent('/result/123')}`,{headers:{Cookie:`hair_guest=${'g'.repeat(43)}`},redirect:'manual'});
  const response=await fetch(`${base}/auth/callback?code=valid-code`,{headers:{Cookie:`hair_guest=${'g'.repeat(43)}; ${intentCookies(start)}`},redirect:'manual'});
  assert.equal(response.status,302);
  assert.equal(response.headers.get('location'),'/result/123?auth=failed');
  assert.doesNotMatch(response.headers.get('location'),/provider|secret|valid-code/);
  assert.match(response.headers.getSetCookie().join('\n'),/hair_auth_intent=;[^\n]*Max-Age=0/);
});

test('OAuth callback verifies Kakao but defers the guest claim until onboarding',async t=>{
  const config=loadConfig({APP_URL:'http://localhost:3000',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'publishable',SUPABASE_SECRET_KEY:'secret',GOOGLE_CLOUD_PROJECT:'project',GOOGLE_CLOUD_LOCATION:'global',VERTEX_MODEL:'model',OPENAI_API_KEY:'openai',IP_HASH_SECRET:'hash-secret'});
  const store=new MemoryStore();let exchanged=false,claimed=null;const actualClaim=rememberStoreClaim(store);
  store.claimGuest=async(...args)=>{claimed=args;return actualClaim(...args);};
  const user={id:crypto.randomUUID(),email:'member@example.com',email_confirmed_at:'2026-09-12T01:02:03.000Z',app_metadata:{providers:['kakao']},user_metadata:{nickname:'홍길동'}};
  const auth={auth:{getUser:async()=>exchanged?{data:{user},error:null}:{data:{user:null},error:null},signInWithOAuth:async()=>({data:{url:'https://provider.invalid/start'},error:null}),exchangeCodeForSession:async()=>{exchanged=true;return {data:{session:{}},error:null};}}};
  const app=createApp({config,store,providers:createProviders(config),authClientFactory:()=>auth});
  const server=app.listen(0);await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base=`http://127.0.0.1:${server.address().port}`;
  const start=await fetch(`${base}/auth/kakao?next=${encodeURIComponent('/result/123')}`,{headers:{Cookie:`hair_guest=${'g'.repeat(43)}`},redirect:'manual'});
  const response=await fetch(`${base}/auth/callback?code=valid-code`,{headers:{Cookie:`hair_guest=${'g'.repeat(43)}; ${intentCookies(start)}`},redirect:'manual'});
  assert.equal(response.status,302);
  assert.equal(response.headers.get('location'),'/signup?next=%2Fresult%2F123');
  assert.equal(claimed,null);
  assert.match(response.headers.getSetCookie().join('\n'),/hair_auth_intent=;[^\n]*Max-Age=0/);
  assert.doesNotMatch(response.headers.getSetCookie().join('\n'),/hair_auth_completed=1/);
});

function rememberStoreClaim(store){return store.claimGuest.bind(store);}
function intentCookies(response){return response.headers.getSetCookie().filter(value=>/^hair_auth_intent=/.test(value)).map(value=>value.split(';')[0]).join('; ');}

test('share_attempted is accepted as a server event',async t=>{
  const s=await setup(t),c=s.client(),id=await create(c);
  const response=await c('/api/events',{method:'POST',body:{name:'share_attempted',eventId:crypto.randomUUID(),analysisId:id}});
  assert.equal(response.status,204,await response.text());
});

test('day-29 last-photo replacement never renews answers or a cache-shortened expiry',async t=>{
  for (const shortened of [false,true]) {
    const s=await setup(t),c=s.client(),id=await create(c);
    await photo(c,id);await answer(c,id);
    if(shortened)await s.store.modify(id,a=>{a.expiresAt=new Date(s.store.clock()+29.5*DAY).toISOString();a.cachedExpiresAt=a.expiresAt;});
    const expiry=(await s.store.get(id)).expiresAt;
    s.advance(29*DAY);await photo(c,id,'hairline','red');
    assert.equal((await s.store.get(id)).expiresAt,expiry);
    assert.deepEqual((await s.store.get(id)).answers,answers);
    s.advance(shortened?DAY/2:DAY);
    assert.equal((await c(`/api/analyses/${id}`)).status,404,'deny at the exact aggregate deadline before cleanup');
    s.advance(DAY);await s.store.cleanup();assert.equal(await s.store.get(id),null);
  }
});

test('temporary QA grants only guest-owned reports without member or admin privileges and expires',async t=>{
  const {qaToken}=await import('../../server/qa-access.mjs');
  const secret='test-only-secret-with-at-least-32-characters',s=await setup(t,{env:{QA_TEST_SECRET:secret}}),c=s.client(),other=s.client();
  const id=await create(c);await photo(c,id);await seal(c,id);await answer(c,id);await s.cycle();await s.cycle();
  assert.equal((await get(c,id)).report,undefined);
  const token=qaToken(secret,s.store.clock()+60000);
  assert.equal((await c('/api/qa/access',{method:'POST',body:{token:token+'x'}})).status,403);
  assert.equal((await c('/api/qa/access',{method:'POST',body:{token},origin:false})).status,403);
  assert.equal((await c('/api/qa/access',{method:'POST',body:{token}})).status,200);
  const session=await (await c('/api/session')).json();assert.equal(session.authenticated,false);assert.equal(session.admin,false);assert.equal(session.onboardingComplete,false);assert.equal(session.qaAccess,true);
  const result=await get(c,id);assert.equal(result.report.score,40);assert.ok(result.teaser);assert.equal((await c(result.report.character.url)).status,200);
  await other('/api/qa/access',{method:'POST',body:{token}});
  assert.equal((await other(`/api/analyses/${id}`)).status,404);assert.equal((await other(result.report.character.url)).status,404);
  for(const url of ['/api/records',`/api/analyses/${id}/export`,`/api/analyses/${id}/answers`])assert.equal((await c(url)).status,401);
  s.advance(60001);assert.equal((await get(c,id)).report,undefined);assert.equal((await c(result.report.character.url)).status,404);
  assert.equal((await c('/api/qa/access',{method:'POST',body:{token}})).status,403);
});

test('media URLs survive a hosting rewrite path parameter without weakening ownership',async t=>{
 const s=await setup(t),c=s.client(),other=s.client(),id=await create(c);await photo(c,id);
 const envelope=await get(c,id),url=envelope.teaser.photos[0].url;
 // Vercel /api/:path* injects its captured route into the query.
 const rewritten=url+'&path=media';
 assert.equal((await c(rewritten)).status,200);
 assert.equal((await other(rewritten)).status,404);
 assert.equal((await c(rewritten.replace(/signature=[^&]+/,'signature=invalid'))).status,404);
});
