import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createVercelBoundary,VERCEL_TARGET} from '../../scripts/vercel-account.mjs';

test('repository boundary exposes the canonical talmocheck origin',()=>{
 assert.equal(VERCEL_TARGET.origin,'https://talmocheck.vercel.app');
 assert.equal(VERCEL_TARGET.repository,'https://github.com/0mininseoul/Talmocheck');
 assert.doesNotMatch(VERCEL_TARGET.origin,/hair-loss-diagnostic\.vercel\.app/);
});
test('repository CLI connects only the verified GitHub repository',()=>{
 const {boundary,calls}=fixture();boundary.run(['git','connect',VERCEL_TARGET.repository]);
 assert.equal(calls.length,4);assert.deepEqual(calls[3].args.slice(0,3),['git','connect',VERCEL_TARGET.repository]);
 for(const args of [['git'],['git','disconnect'],['git','connect','https://github.com/other/repo'],['git','connect',VERCEL_TARGET.repository,'--yes']]){
  const check=fixture();assert.throws(()=>check.boundary.run(args));assert.equal(check.calls.length,0);
 }
});

test('production environment sync includes the server-only Kakao unlink key',()=>{
 const source=readFileSync(new URL('../../scripts/vercel-env.mjs',import.meta.url),'utf8');
 assert.match(source,/const keys=\[[^\n]*'KAKAO_ADMIN_KEY'/);
 assert.match(source,/const keys=\[[^\n]*'KAKAO_OAUTH_SCOPES'/);
 assert.match(source,/const keys=\[[^\n]*'ADMIN_GOOGLE_EMAILS'/);
 assert.doesNotMatch(source,/excluded:\[[^\n]*'KAKAO_ADMIN_KEY'/);
});
test('Vercel routes standalone signup and policy pages through the server app',()=>{
 const config=JSON.parse(readFileSync(new URL('../../vercel.json',import.meta.url),'utf8'));
 const rewrites=new Map(config.rewrites.map(({source,destination})=>[source,destination]));
 for(const source of ['/signup','/terms','/privacy'])assert.equal(rewrites.get(source),'/api/app');
});

function fixture(overrides={}){
 const calls=[];const responses={
  '/v2/user':{user:{id:VERCEL_TARGET.userId,email:VERCEL_TARGET.email,username:VERCEL_TARGET.username}},
  [`/v2/teams/${VERCEL_TARGET.teamId}`]:{id:VERCEL_TARGET.teamId,slug:VERCEL_TARGET.scope},
  [`/v9/projects/${VERCEL_TARGET.projectId}`]:{id:VERCEL_TARGET.projectId,name:VERCEL_TARGET.project,accountId:VERCEL_TARGET.teamId},...overrides};
 const boundary=createVercelBoundary({cwd:'/fixture',readLink:()=>({projectId:VERCEL_TARGET.projectId,orgId:VERCEL_TARGET.teamId}),hasAuth:()=>true,env:{PATH:'/bin',VERCEL_TOKEN:'inherited-secret'},exec(_bin,args,options){calls.push({args,options});return JSON.stringify(responses[args[1]]);}});
 return {boundary,calls};
}
test('repository CLI verifies exact account/team/project using exclusive auth before mutation',()=>{
 const {boundary,calls}=fixture();boundary.run(['deploy','--prod','--yes']);
 assert.equal(calls.length,4);for(const call of calls){assert.ok(call.args.includes('/fixture/.vercel/account'));assert.ok(call.args.includes('0minseouls-projects'));assert.equal(call.options.env.VERCEL_TOKEN,undefined);}
 assert.equal(calls[3].args[0],'deploy');
});
test('mismatched account team project link or missing private auth fails closed',()=>{
 for(const changes of [{'/v2/user':{user:{id:'wrong'}}},{[`/v2/teams/${VERCEL_TARGET.teamId}`]:{id:'wrong'}},{[`/v9/projects/${VERCEL_TARGET.projectId}`]:{id:'wrong'}}]){
  const {boundary,calls}=fixture(changes);assert.throws(()=>boundary.run(['deploy','--prod']));assert.ok(calls.every(c=>c.args[0]==='api'));
 }
 for(const changes of [{readLink:()=>({projectId:'wrong'})},{hasAuth:()=>false}]){
  let calls=0;const b=createVercelBoundary({readLink:()=>({projectId:VERCEL_TARGET.projectId,orgId:VERCEL_TARGET.teamId}),hasAuth:()=>true,exec:()=>calls++,...changes});assert.throws(()=>b.run(['deploy']));assert.equal(calls,0);
 }
});
test('caller auth scope cwd overrides, debug and login are denied before CLI execution',()=>{
 for(const args of [['login'],['logout'],['deploy','--token=x'],['deploy','-t','x'],['deploy','--scope','other'],['deploy','--global-config=/tmp'],['deploy','--cwd=/tmp'],['deploy','--debug'],['deploy','--project=other'],['deploy','--project','other'],['deploy','/other/path'],['build','--project=other'],['env','add','KEY','--project=other'],['api','/v2/user']]){
  const {boundary,calls}=fixture();assert.throws(()=>boundary.run(args));assert.equal(calls.length,0);
 }
});

test('bare argument terminator is denied for every allowed command before any CLI access',()=>{
 for(const command of [['env','ls'],['build'],['inspect'],['ls'],['list'],['pull'],['deploy'],['git','connect',VERCEL_TARGET.repository]]){
  for(const args of [[...command,'--'],[...command,'--','--scope','unrelated']]){
   const {boundary,calls}=fixture();
   assert.throws(()=>boundary.run(args),/Unsupported Vercel command or identity override/);
   assert.equal(calls.length,0,'even identity readback must not execute with a terminator');
  }
 }
});
