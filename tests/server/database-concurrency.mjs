import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
const container=process.argv[2];
if(!['supabase_db_hair_loss_diagnostic','hair_sql_verify'].includes(container))throw new Error('Pass this repository local database container name. No remote targets allowed.');
function sql(text,onChunk) {
  const child=spawn('docker',['exec','-i',container,'psql','-U','postgres','-d','postgres','-At','-v','ON_ERROR_STOP=1']);let out='',err='';
  const timer=setTimeout(()=>child.kill(),10000);
  const done=new Promise((resolve,reject)=>{child.stdout.on('data',d=>{out+=d;onChunk?.(out);});child.stderr.on('data',d=>err+=d);child.on('error',reject);child.on('close',code=>{clearTimeout(timer);code?reject(new Error(`Local SQL test failed: ${err}`)):resolve(out.trim());});});
  child.stdin.end(text);return done;
}
const id=randomUUID();
try {
  await sql(`insert into public.analyses(id,document,revision) values('${id}',jsonb_build_object('id','${id}','generation',1,'answerVersion',1,'characterAttempt',0,'revision',0,'expiresAt',now()+interval '1 day','deletedAt',null,'status','ready','report',jsonb_build_object('character',jsonb_build_object('status','pending'))),0); insert into public.jobs(analysis_id,kind,version,status,attempts,lease_token,lease_until) values('${id}','character','1.1.0','running',1,gen_random_uuid(),now()-interval '1 second');`);
  let unlockSignal;const locked=new Promise(resolve=>unlockSignal=resolve);
  const editing=sql(`begin; select id from public.analyses where id='${id}' for update;\n\\echo LOCKED\nselect pg_sleep(0.4); update public.analyses set document=jsonb_set(jsonb_set(document,'{note}','"haircut"'),'{revision}',to_jsonb(revision+1)),revision=revision+1 where id='${id}'; commit;`,out=>{if(out.includes('LOCKED'))unlockSignal();});
  await locked;
  // Another worker must skip the aggregate being edited rather than fail only
  // the job and lose the report update, or acquire locks in reverse order.
  await sql('select public.claim_job();');
  await editing;
  await sql('select public.claim_job();');
  const row=await sql(`select jsonb_build_object('note',document->>'note','character',document#>>'{report,character,status}','job',(select status from public.jobs where analysis_id='${id}')) from public.analyses where id='${id}';`);
  assert.deepEqual(JSON.parse(row),{note:'haircut',character:'failed',job:'failed'});
  console.log('SQL concurrency PASS: simultaneous note edit + expired character lease preserves note and commits both failure states.');
} finally {await sql(`delete from public.analyses where id='${id}';`);}
