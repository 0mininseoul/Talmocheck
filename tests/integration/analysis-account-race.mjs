// Two independent PostgreSQL sessions verify the per-user transaction lock.
// This targets only the isolated local fixture database and removes its own rows.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';

if(process.argv.slice(2).join(' ')!=='--local-fixtures')throw new Error('Use only the isolated local fixture database.');
const exec=promisify(execFile),database='postgresql://postgres:postgres@127.0.0.1:55432/postgres';
const run=async sql=>(await exec('psql',[database,'-X','-qAt','-v','ON_ERROR_STOP=1','-c',sql],{timeout:10000})).stdout.trim();
if(await run("select public.fixture_runtime_identity()")!=='hair-loss-fixture-isolated')throw new Error('Isolated local fixture database marker is missing.');

function session(){const child=spawn('psql',[database,'-X','-qAt','-v','ON_ERROR_STOP=1'],{stdio:['pipe','pipe','pipe']}),waiters=[];let output='',error='';child.stdout.on('data',chunk=>{output+=chunk;for(const waiter of [...waiters])if(output.includes(waiter.marker)){waiters.splice(waiters.indexOf(waiter),1);waiter.resolve();}});child.stderr.on('data',chunk=>error+=chunk);const done=new Promise((resolve,reject)=>child.on('close',code=>code===0?resolve():reject(new Error(error||`psql exited ${code}`))));return {send:sql=>child.stdin.write(sql+'\n'),wait(marker){if(output.includes(marker))return Promise.resolve();return new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error(`Timed out waiting for ${marker}: ${output} ${error}`)),5000);waiters.push({marker,resolve:()=>{clearTimeout(timer);resolve();}});});},end(){child.stdin.end();return done;}};}
const document=(id,user)=>JSON.stringify({id,userId:user,guestHash:null,revision:0,createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+86400000).toISOString(),status:'collecting',deletedAt:null});
const pause=()=>new Promise(resolve=>setTimeout(resolve,150));
const firstUser=randomUUID(),firstId=randomUUID(),secondUser=randomUUID(),secondId=randomUUID();
try{
 await run(`delete from public.analyses where id in ('${firstId}','${secondId}');delete from public.revoked_accounts where user_id in ('${firstUser}','${secondUser}')`);

 const creator=session();creator.send(`begin;select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('${firstUser}',0));select 'CREATOR_LOCKED';`);await creator.wait('CREATOR_LOCKED');creator.send(`select public.create_analysis('${firstId}','${document(firstId,firstUser)}'::jsonb,'${firstUser}');select 'INSERTED';`);await creator.wait('INSERTED');
 const blockFirst=run(`select public.block_account('${firstUser}');select 'BLOCKED'`);await pause();assert.equal(await run(`select count(*) from public.analyses where id='${firstId}'`),'0','uncommitted insert leaked');creator.send(`commit;select 'CREATOR_COMMITTED';`);await creator.wait('CREATOR_COMMITTED');creator.send('\\q');await creator.end();assert.match(await blockFirst,/BLOCKED/);assert.equal(await run(`select (document->>'deletedAt') is not null from public.analyses where id='${firstId}'`),'t','block did not tombstone admitted insert');

 const blocker=session();blocker.send(`begin;select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('${secondUser}',0));select public.block_account('${secondUser}');select 'BLOCK_PENDING';`);await blocker.wait('BLOCK_PENDING');const createAfterBlock=run(`select public.create_analysis('${secondId}','${document(secondId,secondUser)}'::jsonb,'${secondUser}')`);await pause();blocker.send(`commit;select 'BLOCK_COMMITTED';`);await blocker.wait('BLOCK_COMMITTED');blocker.send('\\q');await blocker.end();await assert.rejects(createAfterBlock,/account revoked/);assert.equal(await run(`select count(*) from public.analyses where id='${secondId}'`),'0','revoked user analysis survived');
 console.log('PASS: two PostgreSQL sessions serialize authenticated analysis insert and account block in both orders.');
}finally{await run(`delete from public.analyses where id in ('${firstId}','${secondId}');delete from public.revoked_accounts where user_id in ('${firstUser}','${secondUser}')`);}
