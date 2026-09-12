import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {composeReport,validateObservation} from './domain.mjs';
import {normalizeCharacter} from './images.mjs';
import {loadConfig} from './config.mjs';
import {MemoryStore,SupabaseStore} from './store.mjs';
import {createProviders} from './providers.mjs';
import {requestMeter,safeProviderError} from './telemetry.mjs';
import {operations} from './operations.mjs';
import {drainEvents} from './amplitude.mjs';
export function finalize(a,jobs) {
  if(a.deletedAt)return;
  if(!a.observation)return; // Only an actual enqueued job may enter analyzing.
  if(!a.observation.hairline.valid){a.status='retake';a.message='이마 사진을 읽기 어려워요. 다시 촬영해주세요.';return;}
  if(a.includeCrown&&!a.observation.crown?.valid){a.status='retake';a.message='정수리 사진을 다시 찍거나 이마 사진만으로 계속해주세요.';return;}
  if(!a.answers){a.status='awaiting_answers';return;}
  a.report=composeReport(a);a.status='ready';delete a.message;
  if(a.demo){a.report.roast=`[데모 예시] ${a.report.roast}`;a.report.sections.unshift({key:'demo',title:'데모 결과',body:'업로드 사진을 실제로 분석하지 않은 개발용 예시예요.'});}
  if(a.report.score!==null)jobs.push({kind:'character',version:`${a.generation}.${a.answerVersion}.${a.characterAttempt||0}`});
}
export async function runOnce({store,providers,config}) {
  const job=await store.claim();if(!job)return false;
  const a=await store.get(job.analysisId);if(!a)return true;
  let responseReceived=false;
  const providerContext={request:requestMeter({store,config,analysis:a,job,onResponse:()=>{responseReceived=true;}})};
  const jobError=async category=>{try{await operations(store).jobError(job,category);}catch{}};
  try {
    if(await operations(store).ambiguousRequest(job)){await store.finish(job,current=>{if(job.kind==='character')current.report.character.status='failed';else {current.status='failed';current.message='이전 요청의 처리 상태를 확인하지 못했어요. 잠시 뒤 다시 촬영해주세요.';}});await jobError('request_status_unknown');return true;}
    if(!await store.consume(['global-ai'],config.maxJobs)){await store.finish(job,(current)=>{if(job.kind==='character')current.report.character.status='failed';else {current.status='failed';current.message='오늘 분석 가능 횟수를 모두 사용했어요. 내일 다시 시도해주세요.';}});await jobError('daily_budget');return true;}
    if(job.kind==='analysis') {
      const photos=await Promise.all(a.photos.filter(p=>p.part==='hairline'||a.includeCrown).map(async p=>({...p,bytes:await store.readObject(p.path)})));
      const observation=validateObservation(await providers.observe(photos,providerContext),a.includeCrown);
      await store.finish(job,(current,jobs)=>{current.observation=observation;current.cachedObservation=structuredClone(observation);current.cachedObservationKey=current.cacheKey;current.cachedExpiresAt=current.expiresAt;current.modelVersion=providers.model;finalize(current,jobs);});
    } else {
      const result=await providers.character(a.report,providerContext);const bytes=await normalizeCharacter(result.png);
      const path=`${a.id}/character-${randomUUID()}.webp`;
      await store.putObject(a.id,path,bytes,a.expiresAt);
      const accepted=await store.finish(job,current=>{current.report.character={...current.report.character,status:'ready',path,model:result.model};});
      if(!accepted)await store.removeObjects([path]);
    }
  } catch(error) {
    const retry=job.kind==='analysis'&&job.attempts<2&&!responseReceived&&!error.noPaidRetry;
    const accepted=await store.finish(job,current=>{if(job.kind==='character'){current.report.character={...current.report.character,status:'failed'};}else if(!retry){current.status='failed';current.message='사진을 분석하지 못했어요. 잠시 뒤 다시 촬영해주세요.';}},{retry});
    if(accepted)await jobError(safeProviderError(error));
  }
  return true;
}
export async function startWorker(context,{signal,intervalMs=1000}={}) {let lastCleanup=0;while(!signal?.aborted){try {if(context.store.clock()-lastCleanup>60000){await context.store.cleanup();await operations(context.store).prune();lastCleanup=context.store.clock();}await drainEvents(context);if(await runOnce(context))continue;}catch{console.error('Worker operation failed; retrying after interval.');}await new Promise(resolve=>{const timer=setTimeout(done,intervalMs);function done(){clearTimeout(timer);signal?.removeEventListener('abort',done);resolve();}signal?.addEventListener('abort',done,{once:true});});}}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  if(process.argv.includes('--help'))console.log('Usage: npm run worker -- [--once]\nRequires configured Supabase/Vertex/OpenAI. DEMO_MODE=true uses an empty isolated fixture store; the demo web server runs its worker in-process.');
  else try {const config=loadConfig(),store=config.demo?new MemoryStore():new SupabaseStore(config),providers=createProviders(config);if(process.argv.includes('--once')){await store.cleanup();await operations(store).prune();await drainEvents({store,config});await runOnce({store,providers,config});console.log('Worker cycle complete.');}else{const controller=new AbortController();process.on('SIGTERM',()=>controller.abort());process.on('SIGINT',()=>controller.abort());await startWorker({store,providers,config},{signal:controller.signal});}}catch(error){console.error(error.message);process.exitCode=1;}
}
