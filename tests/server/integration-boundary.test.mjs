import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {assertLocalFixtureTarget,verifyLocalFixtureDatabase,LocalFixtureStore,LOCAL_FIXTURE_URL,LOCAL_FIXTURE_ID} from '../integration/local-boundary.mjs';
const env={SUPABASE_URL:LOCAL_FIXTURE_URL,SUPABASE_PROJECT_REF:LOCAL_FIXTURE_ID};
test('fixture target fails before client creation for cloud, default local and production runtimes',()=>{
 for(const changes of [{SUPABASE_URL:'https://eupycijlcomdqtnahezl.supabase.co'},{SUPABASE_URL:'http://127.0.0.1:56321'},{SUPABASE_URL:'http://localhost:55431'},{SUPABASE_PROJECT_REF:'eupycijlcomdqtnahezl'},{VERCEL:'1'},{NODE_ENV:'production'}])assert.throws(()=>assertLocalFixtureTarget({...env,...changes},['--local-fixtures']));
 assert.throws(()=>assertLocalFixtureTarget(env,['--project=eupycijlcomdqtnahezl']));assert.doesNotThrow(()=>assertLocalFixtureTarget(env,['--local-fixtures']));
});
test('local fixture claim passes tracked IDs atomically and never touches older unrelated pending job',async()=>{
 const jobs=[{id:'older',analysis_id:'unrelated',status:'pending',attempts:0},{id:'fixture',analysis_id:'owned',status:'pending',attempts:0}];
 const client={async rpc(name,args){assert.equal(name,'claim_fixture_job');const job=jobs.find(j=>args.p_ids.includes(j.analysis_id));if(job){job.status='running';job.attempts++;}return {data:job,error:null};}};
 const store=new LocalFixtureStore({env,ipSecret:'local'},['owned'],{client});assert.equal((await store.claim()).analysisId,'owned');assert.deepEqual(jobs[0],{id:'older',analysis_id:'unrelated',status:'pending',attempts:0});await assert.rejects(store.cleanup(),/tracked-ID/);
});
test('local marker is mandatory and SQL denies normal workers, with run-owned selection before row locks',async()=>{
 await assert.rejects(verifyLocalFixtureDatabase({rpc:async()=>null}),/marker/);await verifyLocalFixtureDatabase({rpc:async()=>LOCAL_FIXTURE_ID});
 const sql=await readFile(new URL('../integration/local-only.sql',import.meta.url),'utf8');
 assert.match(sql,/public\.claim_job\(\)[\s\S]*raise exception 'Normal workers are forbidden/);
 assert.match(sql,/for candidate in select id,analysis_id from public.jobs where analysis_id=any\(p_ids\) and status in/);
 assert.match(sql,/for update skip locked/);
});
