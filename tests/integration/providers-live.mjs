// Explicitly guarded, one provider call per invocation. No automatic retry.
// Authored diagram / fictional adult prompt only; no user photos or questionnaire.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,writeFile,mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {loadConfig} from '../../server/config.mjs';
import {SupabaseStore,DAY} from '../../server/store.mjs';
import {createProviders} from '../../server/providers.mjs';
import {requestMeter,safeProviderError} from '../../server/telemetry.mjs';
import {operations} from '../../server/operations.mjs';
import {normalizePhoto,normalizeCharacter} from '../../server/images.mjs';
const project='eupycijlcomdqtnahezl',googleProject='gen-lang-client-0311522474';
const provider=process.argv[3]?.replace('--provider=','');
assert.equal(process.argv[2],`--project=${project}`);
assert.ok(['vertex','openai'].includes(provider),'Select one provider explicitly.');
assert.equal(process.env.SUPABASE_PROJECT_REF,project);
assert.equal(new URL(process.env.SUPABASE_URL).hostname,`${project}.supabase.co`);
assert.equal(process.env.GOOGLE_CLOUD_PROJECT,googleProject);
assert.equal(process.env.VERTEX_SERVICE_ACCOUNT,`hair-loss-vertex@${googleProject}.iam.gserviceaccount.com`);
const config=loadConfig({...process.env,DEMO_MODE:'false',AMPLITUDE_API_KEY:'',AMPLITUDE_SECRET_KEY:'',NODE_ENV:'development'});
const store=new SupabaseStore(config),providers=createProviders(config),now=store.clock();
const analysis={id:randomUUID(),userId:null,guestHash:null,createdAt:new Date(now).toISOString(),expiresAt:new Date(now+DAY).toISOString(),photos:[],answers:null,answerVersion:0,generation:0,characterAttempt:0,sealed:false,includeCrown:false,status:'collecting',observation:null,report:null,deletedAt:null,demo:false,ruleVersion:'integration-provider-check'};
function checked(r,label){if(r.error)throw new Error(`${label} failed (${r.error.code??'database error'}).`);return r.data;}
let inserted=false,requestIds=[],previewPath;
const evidence={provider,checkedAt:new Date().toISOString(),realDatabase:true,realProvider:true,syntheticInput:true,automaticRetry:false};
try {
 await store.insert(analysis);inserted=true;
 const context={request:requestMeter({store,config,analysis})};
 try {
  if(provider==='vertex') {
   const photo=await normalizePhoto(await readFile(new URL('./fixtures/hairline.png',import.meta.url)),'image/png');
   const observation=await providers.observe([{part:'hairline',bytes:photo.bytes}],context);
   evidence.outcome='response-validated';evidence.qualityAccepted=observation.hairline.valid;
   evidence.note='Authored drawing; does not validate clinical or real-photo accuracy.';
  } else {
   const image=await providers.character({score:40,expectedAge:32},context);
   const bytes=await normalizeCharacter(image.png),metadata=await sharp(bytes).metadata();
   const path=`${analysis.id}/provider-test.webp`;
   await store.putObject(analysis.id,path,bytes,analysis.expiresAt);
   assert.deepEqual(await store.readObject(path),bytes);
   const directory=await mkdtemp(join(tmpdir(),'hair-provider-preview-'));
   previewPath=join(directory,'fictional-adult.webp');await writeFile(previewPath,bytes,{mode:0o600});
   Object.assign(evidence,{outcome:'image-generated-and-storage-verified',image:{format:metadata.format,width:metadata.width,height:metadata.height,storedBytes:bytes.length},previewPath});
  }
 } catch(error) {
  evidence.outcome='provider-or-processing-failed';evidence.error=safeProviderError(error);process.exitCode=1;
 }
 const rows=checked(await store.client.from('ai_requests').select('id,document').eq('analysis_id',analysis.id).order('started_at',{ascending:false}).limit(5),'test ledger read');
 assert.equal(rows.length,1,'Expected exactly one durable provider request; do not automatically rerun.');
 requestIds=rows.map(r=>r.id);
 evidence.requests=rows.map(({id,document:r})=>({id,provider:r.provider,model:r.model,status:r.status,error:r.error,usage:r.usage,imagesReturned:r.imagesReturned,estimatedUsd:r.estimatedUsd,startedAt:r.startedAt,endedAt:r.endedAt}));
} finally {
 if(inserted) {
  await store.modify(analysis.id,a=>{a.deletedAt=new Date(store.clock()).toISOString();a.generation++;});
  await operations(store).unlink(analysis.id);
  const transfers=checked(await store.client.from('storage_transfers').select('path').eq('analysis_id',analysis.id),'fixture paths');
  await store.removeObjects(transfers.map(r=>r.path));
  checked(await store.client.from('analyses').delete().eq('id',analysis.id),'fixture cleanup');
  if(requestIds.length){const rows=checked(await store.client.from('ai_requests').select('id,analysis_id,user_id,document').in('id',requestIds),'unlinked ledger check');assert.equal(rows.length,requestIds.length);for(const r of rows){assert.equal(r.analysis_id,null);assert.equal(r.user_id,null);assert.equal(r.document.analysisId,null);assert.equal(r.document.userId,null);}evidence.nonidentifyingLedgerRetained=true;}
 }
 const report=new URL(`../../docs/superpowers/reports/provider-live-${provider}.json`,import.meta.url);
 await writeFile(report,JSON.stringify(evidence,null,2)+'\n');
 console.log(JSON.stringify(evidence));
}
