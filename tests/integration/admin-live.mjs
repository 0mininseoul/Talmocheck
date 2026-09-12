// Local-only isolated Supabase admin integration. Fixture photos/providers only.
// No email, paid AI, or Amplitude traffic. Removes only this run's identifiers.
import assert from 'node:assert/strict';
import {randomUUID, randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServerClient} from '@supabase/ssr';
import {createApp} from '../../server/app.mjs';
import {loadConfig} from '../../server/config.mjs';
import {assertLocalFixtureTarget,verifyLocalFixtureDatabase,LocalFixtureStore,cleanupFixture} from './local-boundary.mjs';
import {createProviders} from '../../server/providers.mjs';
import {runOnce} from '../../server/worker.mjs';

assertLocalFixtureTarget(process.env,process.argv.slice(2));
const baseEnv={...process.env,APP_URL:'http://localhost:3031',DEMO_MODE:'false',
  GOOGLE_CLOUD_PROJECT:'integration-injected-provider',GOOGLE_CLOUD_LOCATION:'global',
  VERTEX_SERVICE_ACCOUNT:'',VERTEX_MODEL:'integration-fixture',OPENAI_API_KEY:'integration-injected-provider',
  AMPLITUDE_API_KEY:'',AMPLITUDE_SECRET_KEY:'',ADMIN_USER_IDS:'',DEMO_ADMIN_ENABLED:'false'};
const users=[],analyses=[];
const store=new LocalFixtureStore(loadConfig(baseEnv),analyses);
await verifyLocalFixtureDatabase(store);
const providers=createProviders(loadConfig({DEMO_MODE:'true'}));
let server,base,config;
function checked(result,label) {
  if(result.error) throw new Error(`${label} failed (${result.error.code||result.error.status||'provider error'}).`);
  return result.data;
}
async function createUser(label) {
  const email=`hair-admin-integration-${randomUUID()}@example.test`,password=randomBytes(24).toString('base64url');
  const {user}=checked(await store.client.auth.admin.createUser({email,password,email_confirm:true}),label);
  users.push(user.id);return {id:user.id,email,password};
}
function client() {
  const cookies=new Map();
  return {cookies,async call(path,{method='GET',body,form,origin=config.appUrl}={}) {
    const headers={Origin:origin,Cookie:[...cookies].map(([k,v])=>`${k}=${v}`).join(';')};
    if(body!==undefined) headers['Content-Type']='application/json';
    const r=await fetch(base+path,{method,headers,body:form??(body!==undefined?JSON.stringify(body):undefined),redirect:'manual'});
    for(const cookie of r.headers.getSetCookie()) {
      const pair=cookie.split(';')[0],i=pair.indexOf('=');cookies.set(pair.slice(0,i),pair.slice(i+1));
    }
    return r;
  }};
}
async function login(c,user) {
  const auth=createServerClient(config.env.SUPABASE_URL,config.env.SUPABASE_PUBLISHABLE_KEY,{cookies:{
    getAll:()=>[...c.cookies].map(([name,value])=>({name,value})),
    setAll:items=>items.forEach(({name,value})=>c.cookies.set(name,value))}});
  checked(await auth.auth.signInWithPassword({email:user.email,password:user.password}),'fixture sign-in');
}
async function json(c,path,options) {
  const r=await c.call(path,options);assert.equal(r.status,200,`Unexpected status for ${path.split('?')[0]}`);
  assert.match(r.headers.get('cache-control')||'',/no-store/);return r.json();
}
try {
  const adminUser=await createUser('admin fixture'),ownerUser=await createUser('owner fixture'),emptyUser=await createUser('empty member fixture');
  config=loadConfig({...baseEnv,ADMIN_USER_IDS:adminUser.id});
  const app=createApp({config,store,providers});server=app.listen(0);
  await new Promise(resolve=>server.once('listening',resolve));base=`http://127.0.0.1:${server.address().port}`;
  const admin=client(),owner=client(),guest=client();await login(admin,adminUser);await login(owner,ownerUser);
  assert.equal((await guest.call('/api/admin/overview')).status,401);
  assert.equal((await owner.call('/api/admin/overview')).status,403);
  assert.equal((await json(admin,'/api/admin/session')).admin,true);
  assert.equal((await admin.call('/api/admin/overview',{origin:'https://unrelated.example'})).status,403);
  const lookup=await json(admin,`/api/admin/users?userId=${emptyUser.id}&limit=2&page=1`);
  assert.equal(lookup.items.length,1);assert.equal(lookup.items[0].id,emptyUser.id);
  const emptyDetail=await json(admin,`/api/admin/users/${emptyUser.id}`);
  assert.equal(emptyDetail.analyses.items.length,0);assert.ok(emptyDetail.auditId);

  const start=await owner.call('/api/analyses',{method:'POST',body:{consents:{adult:true,terms:true,roast:true}}});
  assert.equal(start.status,201);const {id}=await start.json();analyses.push(id);
  const form=new FormData();form.set('part','hairline');
  form.set('file',new Blob([await readFile(new URL('./fixtures/hairline.png',import.meta.url))],{type:'image/png'}),'hairline.png');
  assert.equal((await owner.call(`/api/analyses/${id}/photos`,{method:'POST',form})).status,201);
  assert.equal((await owner.call(`/api/analyses/${id}/seal`,{method:'POST',body:{includeCrown:false}})).status,200);
  await runOnce({store,config,providers});
  assert.equal((await owner.call(`/api/analyses/${id}/answers`,{method:'PUT',body:{answers:{age:24,change:'hairline',symptoms:'none',father:'yes',fatherAge:'30s',maternal:'none',relatives:'unknown',care:'none'}}})).status,200);
  await runOnce({store,config,providers});
  const detail=await json(admin,`/api/admin/analyses/${id}`);
  assert.ok(detail.auditId);assert.equal(detail.analysis.id,id);assert.equal(detail.analysis.userId,ownerUser.id);
  assert.equal(detail.analysis.report.score,40);assert.equal(detail.analysis.answers.age,24);
  for(const field of ['guestHash','ipHash','cachedObservationKey']) assert.equal(detail.analysis[field],undefined);
  const photoUrl=detail.analysis.photos[0].url;
  assert.match(photoUrl,/^\/api\/admin\/media\?/);
  assert.equal((await admin.call(photoUrl)).status,200);
  assert.equal((await owner.call(photoUrl)).status,403);
  assert.equal((await guest.call(photoUrl)).status,401);
  const tampered=new URL(photoUrl,base);tampered.searchParams.set('path','unrelated/private.webp');
  assert.ok([403,404].includes((await admin.call(tampered.pathname+tampered.search)).status));
  const member=await json(admin,`/api/admin/users/${ownerUser.id}?page=1&limit=1`);
  assert.equal(member.analyses.items[0].id,id);
  const listed=await json(admin,`/api/admin/analyses?analysisId=${id}&page=1&limit=1`);
  assert.equal(listed.items[0].id,id);assert.equal(listed.limit,1);
  assert.equal((await admin.call('/api/admin/analyses?limit=999')).status,400);
  // Direct Auth deletion also hides stored private data, even outside app account deletion.
  const disappearing=client();await login(disappearing,emptyUser);
  const extraStart=await disappearing.call('/api/analyses',{method:'POST',body:{consents:{adult:true,terms:true,roast:true}}});
  assert.equal(extraStart.status,201);const {id:extraId}=await extraStart.json();analyses.push(extraId);
  const extraForm=new FormData();extraForm.set('part','hairline');
  extraForm.set('file',new Blob([await readFile(new URL('./fixtures/hairline.png',import.meta.url))],{type:'image/png'}),'hairline.png');
  assert.equal((await disappearing.call(`/api/analyses/${extraId}/photos`,{method:'POST',form:extraForm})).status,201);
  const beforeAuthDelete=await json(admin,`/api/admin/analyses/${extraId}`);
  checked(await store.client.auth.admin.deleteUser(emptyUser.id),'direct Auth fixture deletion');
  users.splice(users.indexOf(emptyUser.id),1);
  assert.equal((await admin.call(`/api/admin/analyses/${extraId}`)).status,404);
  assert.equal((await admin.call(beforeAuthDelete.analysis.photos[0].url)).status,404);
  assert.equal((await json(admin,`/api/admin/analyses?analysisId=${extraId}`)).items.length,0);
  const usage=await json(admin,'/api/admin/ai-usage?days=1');
  assert.equal(usage.currency,'USD');assert.equal(usage.estimated,true);assert.equal(usage.invoiceConnected,false);
  assert.equal((await admin.call('/api/admin/ai-usage?days=999')).status,400);
  await json(admin,'/api/admin/overview?days=1');
  await json(admin,'/api/admin/ai-requests?days=1&page=1&limit=2');
  await json(admin,'/api/admin/jobs?page=1&limit=2');
  const share=await json(owner,`/api/analyses/${id}/share`,{method:'POST',body:{}});
  const revoked=await json(admin,`/api/admin/analyses/${id}/share`,{method:'DELETE'});
  assert.equal(revoked.status,'revoked');assert.ok(revoked.auditId);
  assert.equal((await guest.call(new URL(share.url).pathname)).status,410);
  const deletion=await admin.call(`/api/admin/analyses/${id}`,{method:'DELETE'});
  assert.equal(deletion.status,202);assert.equal((await deletion.json()).accessBlocked,true);
  assert.equal((await owner.call(`/api/analyses/${id}`)).status,404);
  assert.equal((await admin.call(photoUrl)).status,404);
  assert.equal((await admin.call(`/api/admin/analyses/${id}`)).status,404);
  console.log('PASS: real Supabase verified admin allowlist, member registry including empty accounts, stored user result/media, cross-role/Origin denial, pagination, usage DTO, audited share revocation and immediate deletion access block. Fixture AI only.');
} finally {
  for(const id of analyses) {
    await cleanupFixture(store,id);
  }
  for(const id of users) checked(await store.client.auth.admin.deleteUser(id),'test Auth cleanup');
  if(server)await new Promise(resolve=>server.close(resolve));
}
