// Local-only integration check. Uses isolated local DB/Storage/Auth and injected local AI fixtures.
// Never sends email or calls paid AI providers. Removes only the test's own rows/users/files.
import assert from 'node:assert/strict';
import {randomUUID, randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createClient} from '@supabase/supabase-js';
import {createServerClient} from '@supabase/ssr';
import {createApp} from '../../server/app.mjs';
import {loadConfig} from '../../server/config.mjs';
import {assertLocalFixtureTarget,verifyLocalFixtureDatabase,LocalFixtureStore,cleanupFixture} from './local-boundary.mjs';
import {createProviders} from '../../server/providers.mjs';
import {runOnce} from '../../server/worker.mjs';

assertLocalFixtureTarget(process.env,process.argv.slice(2));
const config = loadConfig({...process.env, APP_URL:'http://localhost:3000', DEMO_MODE:'false',
  GOOGLE_CLOUD_PROJECT:'integration-injected-provider', GOOGLE_CLOUD_LOCATION:'global',
  VERTEX_MODEL:'integration-fixture', OPENAI_API_KEY:'integration-injected-provider',
  AMPLITUDE_API_KEY:'', AMPLITUDE_SECRET_KEY:''});
const users=[], ids=[], paths=[], unrelatedIds=[];
const store = new LocalFixtureStore(config,ids);
await verifyLocalFixtureDatabase(store);
const providers = createProviders(loadConfig({DEMO_MODE:'true'}));
const app = createApp({config,store,providers});
const server = app.listen(0);
await new Promise(resolve=>server.once('listening',resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const check = (result, label) => {
  if(result.error) throw new Error(`${label} failed (${result.error.code||result.error.status||'provider error'}).`);
  return result.data;
};
function client() {
  const cookies = new Map();
  return {cookies, async call(url,{method='GET',body,form}={}) {
    const headers={Origin:config.appUrl,Cookie:[...cookies].map(([k,v])=>`${k}=${v}`).join(';')};
    if(body!==undefined) headers['Content-Type']='application/json';
    const response=await fetch(base+url,{method,headers,body:form??(body!==undefined?JSON.stringify(body):undefined),redirect:'manual'});
    for(const value of response.headers.getSetCookie()) {
      const pair=value.split(';')[0], separator=pair.indexOf('=');
      cookies.set(pair.slice(0,separator),pair.slice(separator+1));
    }
    return response;
  }};
}
async function signIn(c) {
  const email=`hair-integration-${randomUUID()}@example.test`,password=randomBytes(24).toString('base64url');
  const {user}=check(await store.client.auth.admin.createUser({email,password,email_confirm:true}), 'test Auth user');
  users.push(user.id);
  const auth=createServerClient(config.env.SUPABASE_URL,config.env.SUPABASE_PUBLISHABLE_KEY,{
    cookies:{getAll:()=>[...c.cookies].map(([name,value])=>({name,value})),setAll:items=>items.forEach(({name,value})=>c.cookies.set(name,value))}
  });
  check(await auth.auth.signInWithPassword({email,password}), 'test Auth sign-in');
  assert.equal((await (await c.call('/api/session')).json()).authenticated,true);
  return user.id;
}
try {
  const guest=client(), other=client();
  // This run owns cleanup, but its worker is deliberately not allowed to claim this older job.
  const olderId=randomUUID();unrelatedIds.push(olderId);
  await store.insert({id:olderId,createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+86400000).toISOString(),generation:1,photos:[],deletedAt:null,status:'analyzing'});
  await store.modify(olderId,(_a,jobs)=>jobs.push({kind:'analysis',version:'1'}));
  const olderBefore=await store.get(olderId);
  const normalClaim=await store.client.rpc('claim_job',{});
  assert.ok(normalClaim.error,'Normal workers must fail closed in the isolated runtime.');
  const bucket=check(await store.client.storage.getBucket(store.bucket), 'private bucket');
  assert.equal(bucket.public,false);
  const anon=createClient(config.env.SUPABASE_URL,config.env.SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:false}});
  assert.ok((await anon.from('analyses').select('id').limit(1)).error,'Anonymous table reads must be denied.');
  const start=await guest.call('/api/analyses',{method:'POST',body:{consents:{adult:true,terms:true,roast:true}}});
  assert.equal(start.status,201);
  const {id}=await start.json(); ids.push(id);
  for(const part of ['hairline','crown']) {
    const form=new FormData();form.set('part',part);
    form.set('file',new Blob([await readFile(new URL(`./fixtures/${part}.png`,import.meta.url))],{type:'image/png'}),`${part}.png`);
    assert.equal((await guest.call(`/api/analyses/${id}/photos`,{method:'POST',form})).status,201);
  }
  const uploaded=await store.get(id);paths.push(...uploaded.photos.flatMap(p=>[p.path,p.thumbnailPath]));
  assert.equal((await guest.call(`/api/analyses/${id}/seal`,{method:'POST',body:{includeCrown:true}})).status,200);
  assert.equal(await runOnce({store,config,providers}),true);
  assert.equal((await store.get(id)).status,'awaiting_answers','Photo job must complete before answers.');
  const answers={age:24,change:'hairline',symptoms:'none',father:'yes',fatherAge:'30s',maternal:'none',relatives:'unknown',care:'none'};
  assert.equal((await guest.call(`/api/analyses/${id}/answers`,{method:'PUT',body:{answers}})).status,200);
  assert.equal(await runOnce({store,config,providers}),true);
  assert.deepEqual(await store.get(olderId),olderBefore,'Older unrelated analysis must stay untouched.');
  const olderJob=check(await store.client.from('jobs').select('status,attempts').eq('analysis_id',olderId).single(),'older job guard');
  assert.equal(olderJob.status,'pending');assert.equal(olderJob.attempts,0);
  const ready=await store.get(id);paths.push(ready.report.character.path);
  const teaser=await (await guest.call(`/api/analyses/${id}`)).json();
  assert.equal(teaser.status,'ready');assert.equal(teaser.report,undefined);
  for(const field of ['score','expectedAge','character','answers','sections']) assert.equal(teaser.teaser[field],undefined);
  assert.equal((await guest.call(teaser.teaser.photos[0].url)).status,200);
  assert.equal((await other.call(`/api/analyses/${id}`)).status,404);
  assert.equal((await other.call(teaser.teaser.photos[0].url)).status,404);
  const owner=await signIn(guest);await signIn(other);
  // Exercise the same claim RPC used after OAuth. OAuth redirect itself requires Kakao setup.
  await store.claimGuest(ready.guestHash,owner);
  const full=await (await guest.call(`/api/analyses/${id}`)).json();
  assert.equal(full.report.score,40);assert.equal(full.report.expectedAge,32);
  assert.equal((await guest.call(full.report.character.url)).status,200);
  assert.equal((await other.call(`/api/analyses/${id}`)).status,404);
  assert.equal((await other.call(full.report.character.url)).status,404);
  assert.equal((await (await guest.call('/api/records')).json()).records.length,1);
  const shared=await guest.call(`/api/analyses/${id}/share`,{method:'POST',body:{}});
  const share=await shared.json();assert.equal(shared.status,200);assert.match(share.title,/32/);
  assert.equal((await other.call(new URL(share.url).pathname)).status,200);
  assert.equal((await guest.call(`/api/analyses/${id}/share`,{method:'DELETE'})).status,204);
  assert.equal((await other.call(new URL(share.url).pathname)).status,410);
  assert.equal((await guest.call(`/api/analyses/${id}`,{method:'DELETE'})).status,204);
  assert.equal((await guest.call(full.report.photos[0].url)).status,404);
  await cleanupFixture(store,id);
  assert.equal(await store.get(id),null);
  for(const objectPath of paths) assert.ok((await store.client.storage.from(store.bucket).download(objectPath)).error,'Storage bytes must be removed.');
  assert.equal(check(await store.client.from('storage_transfers').select('path').eq('analysis_id',id),'upload ledger cleanup').length,0);
  console.log('PASS: real Supabase DB/Storage/Auth session, guest lock, cross-account denial, pre-answer job, claim RPC, sharing revoke, and physical file cleanup. AI fixtures injected; Kakao OAuth/send and paid AI not tested.');
} finally {
  // Cleanup deliberately targets only the identifiers this run created.
  for(const id of [...ids,...unrelatedIds]) {
    await cleanupFixture(store,id);
  }
  for(const id of users) check(await store.client.auth.admin.deleteUser(id),'test user cleanup');
  await new Promise(resolve=>server.close(resolve));
}
