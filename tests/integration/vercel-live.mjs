// Root-owned, explicit real-deployment verification. Never uses user photos.
// --queue-only uses a tracked empty analysis without photos/jobs/providers.
// Public checks are read-only; --analysis makes ONE paid Vertex observation.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {createClient} from '@supabase/supabase-js';
import {stableEventId} from '../../server/telemetry.mjs';
const project='eupycijlcomdqtnahezl';
const args=process.argv.slice(2);
assert.ok(args.includes(`--project=${project}`),'Explicit assigned project required.');
const supplied=args.find(a=>a.startsWith('--url='))?.slice(6);
const base=new URL(supplied||'');
assert.equal(base.protocol,'https:');assert.ok(base.hostname.endsWith('.vercel.app'));
assert.equal(base.origin,new URL(process.env.PRODUCTION_APP_URL||'').origin,'Use only the recorded verified deployment domain.');
assert.equal(new URL(process.env.SUPABASE_URL).hostname,`${project}.supabase.co`);
assert.ok(args.every(a=>a===`--project=${project}`||a===`--url=${supplied}`||a==='--analysis'||a==='--queue-only'));
const paid=args.includes('--analysis'),queueOnly=args.includes('--queue-only');
assert.ok(!(paid&&queueOnly),'Select one explicit verification mode.');
const db=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SECRET_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const evidence={checkedAt:new Date().toISOString(),origin:base.origin,mode:paid?'one-authored-Vertex-observation':queueOnly?'queue-without-provider':'public-and-guest',checks:[],automaticPaidRetry:false};
const checked=(r,label)=>{if(r.error)throw new Error(`${label} failed (${r.error.code||'database error'}).`);return r.data;};
function client(){const cookies=new Map();return {async call(path,{method='GET',body,form,origin=base.origin}={}){
 const headers={Origin:origin,'Sec-Fetch-Site':'same-origin',Cookie:[...cookies].map(([k,v])=>`${k}=${v}`).join(';')};
 if(body!==undefined)headers['Content-Type']='application/json';
 const response=await fetch(new URL(path,base),{method,headers,body:form??(body===undefined?undefined:JSON.stringify(body)),redirect:'manual',signal:AbortSignal.timeout(45000)});
 for(const value of response.headers.getSetCookie()){const pair=value.split(';')[0],sep=pair.indexOf('=');cookies.set(pair.slice(0,sep),pair.slice(sep+1));}
 return response;
}};}
async function expect(response,status,label){assert.equal(response.status,status,label);evidence.checks.push({label,status});return response;}
const guest=client(),other=client();let analysisId,publicIndex;
const analysisRow=async()=>checked(await db.from('analyses').select('document').eq('id',analysisId).maybeSingle(),'fixture analysis')?.document;
async function waitUntil(test,timeout,label){const end=Date.now()+timeout;while(Date.now()<end){const result=await test();if(result)return result;await delay(2500);}throw new Error(`${label} did not complete; do not automatically repeat the paid request.`);}
try{
 for(const path of ['/','/admin','/privacy.html','/terms.html']){
  const r=await expect(await guest.call(path),200,`page ${path}`);const html=await r.text();
  if(path==='/')publicIndex=html;
  if(path.includes('privacy')||path.includes('terms')){assert.ok(html.includes('어센텀'));assert.ok(html.includes('contact@ascentum.co.kr'));}
 }
 const configuration=await (await expect(await guest.call('/api/config'),200,'public config')).json();
 assert.equal(configuration.demo,false);assert.deepEqual(Object.keys(configuration).sort(),['demo','kakaoJavaScriptKey']);
 assert.ok(configuration.kakaoJavaScriptKey&&configuration.kakaoJavaScriptKey===process.env.KAKAO_JAVASCRIPT_KEY,'Published Kakao app key must match this repository.');
 const session=await (await expect(await guest.call('/api/session'),200,'guest session')).json();assert.equal(session.authenticated,false);
 await expect(await guest.call('/api/records'),401,'guest records blocked');
 const adminSession=await (await expect(await guest.call('/api/admin/session'),200,'public admin access classification')).json();assert.equal(adminSession.admin,false);
 await expect(await guest.call('/api/admin/overview'),401,'guest admin data blocked');
 // Vercel may normalize the handler redirect to307; verify its exact destination below.
 const login=await guest.call('/auth/kakao?next=/records');assert.ok([302,307].includes(login.status),'Kakao login redirect status');evidence.checks.push({label:'Kakao login redirect',status:login.status});
 const destination=new URL(login.headers.get('location'));assert.equal(destination.hostname,`${project}.supabase.co`);assert.equal(destination.searchParams.get('provider'),'kakao');assert.equal(destination.searchParams.get('redirect_to'),`${base.origin}/auth/callback`);
 // Static hosting may return the public SPA shell for unknown paths; no source body may be served.
 for(const path of ['/.env.local','/server/config.mjs','/docs/PRD.md']){const r=await guest.call(path),body=await r.text();assert.ok(r.status===404||(r.status===200&&body===publicIndex),'Private path must be absent or exactly the public shell.');evidence.checks.push({label:`private source absent ${path}`,status:r.status,publicShellOnly:r.status===200});}
 await expect(await guest.call('/api/analyses',{method:'POST',origin:'https://unrelated.invalid',body:{}}),403,'cross-origin mutation denied');
 const manifest=JSON.parse(await readFile(new URL('../../vercel.json',import.meta.url)));
 for(const cron of manifest.crons||[])assert.ok([401,403,404,405].includes((await guest.call(cron.path)).status),'Unauthenticated cron denied.');
 for(const [file,settings] of Object.entries(manifest.functions||{}))if(settings.experimentalTriggers?.some(t=>t.type?.startsWith('queue/'))){
  const path='/'+file.replace(/\.(mjs|cjs|js|ts)$/,'');const response=await guest.call(path,{method:'POST',body:{}});
  assert.ok([401,403,404,405].includes(response.status),'Queue callback must be private.');
  evidence.checks.push({label:'public queue invocation denied',status:response.status});
 }
 if(paid||queueOnly){
  const created=await (await expect(await guest.call('/api/analyses',{method:'POST',body:{consents:{adult:true,terms:true,roast:true}}}),201,'create authored fixture')).json();
  analysisId=created.id;evidence.fixtureId=analysisId;
  const eventIds=['consent_completed','analysis_started'].map(name=>stableEventId(name,analysisId));
  const events=checked(await db.from('analytics_outbox').select('id,payload,status').in('id',eventIds),'fixture telemetry');
  assert.equal(events.length,2);
  for(const event of events)assert.equal(event.payload.event_properties.environment,'integration','Smoke events must not enter production charts.');
  if(paid){
  const form=new FormData();form.set('part','hairline');form.set('file',new Blob([await readFile(new URL('./fixtures/hairline.png',import.meta.url))],{type:'image/png'}),'authored-diagram.png');
  await expect(await guest.call(`/api/analyses/${analysisId}/photos`,{method:'POST',form}),201,'upload authored fixture');
  await expect(await other.call(`/api/analyses/${analysisId}`),404,'other guest denied');
  await expect(await guest.call(`/api/analyses/${analysisId}/seal`,{method:'POST',body:{includeCrown:false}}),200,'seal before answers');
  const settled=await waitUntil(async()=>{const a=await analysisRow();return a&&['retake','awaiting_answers','failed'].includes(a.status)&&a;},240000,'Deployed queue analysis');
  assert.notEqual(settled.status,'failed','Actual deployed identity/provider must succeed.');assert.equal(settled.answers,null);
  const ledger=checked(await db.from('ai_requests').select('id,document').eq('analysis_id',analysisId),'fixture usage');
  assert.equal(ledger.length,1,'Exactly one paid observation; do not rerun on failure.');
  assert.equal(ledger[0].document.provider,'vertex');assert.equal(ledger[0].document.status,'succeeded');
  evidence.analysisStatus=settled.status;evidence.request={id:ledger[0].id,status:ledger[0].document.status,model:ledger[0].document.model,usage:ledger[0].document.usage,estimatedUsd:ledger[0].document.estimatedUsd};
  const dto=await (await guest.call(`/api/analyses/${analysisId}`)).json();assert.equal(dto.report,undefined);
  for(const key of ['score','expectedAge','answers','character'])assert.equal(dto.teaser[key],undefined);
  evidence.photosBeforeAnswersVerified=true;evidence.clinicalAccuracyVerified=false;
  }
  await waitUntil(async()=>{const delivered=checked(await db.from('analytics_outbox').select('id,status').in('id',eventIds),'outbox delivery');return delivered.length===2&&delivered.every(event=>event.status==='sent');},45000,'Integration outbox delivery');
  evidence.analyticsOutboxDelivered=true;
  if(queueOnly){
   const a=await analysisRow();assert.equal(a.photos.length,0);assert.equal(a.answers,null);
   const jobs=checked(await db.from('jobs').select('id').eq('analysis_id',analysisId),'tracked analysis jobs');
   const requests=checked(await db.from('ai_requests').select('id').eq('analysis_id',analysisId),'tracked analysis requests');
   assert.equal(jobs.length,0);assert.equal(requests.length,0);
   evidence.providerJobsCreated=0;evidence.paidRequestsCreated=0;
  }
 }
 evidence.status='passed';
}catch(error){evidence.status='failed';evidence.failure=error.message;process.exitCode=1;
}finally{
 if(analysisId){
  try{await expect(await guest.call(`/api/analyses/${analysisId}`,{method:'DELETE'}),204,'delete run-owned fixture');
   await expect(await guest.call(`/api/analyses/${analysisId}`),404,'deleted fixture immediately blocked');
   await waitUntil(async()=>!(await analysisRow()),150000,'Queue physical cleanup');evidence.fixtureCleanedByQueue=true;
  }catch(error){evidence.cleanupFailure=error.message;process.exitCode=1;}
 }
 const target=new URL(`../../docs/superpowers/reports/vercel-live-${paid?'analysis':queueOnly?'queue':'public'}.json`,import.meta.url);
 await writeFile(target,JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
}
