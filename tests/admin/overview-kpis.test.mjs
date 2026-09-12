import test from 'node:test';
import assert from 'node:assert/strict';
import {MemoryStore} from '../../server/store.mjs';
import {operations} from '../../server/operations.mjs';
import {overviewKpis,overviewWindow,captureOverviewKpi,captureOverviewEvent} from '../../server/overview-kpis.mjs';
const now=Date.parse('2026-09-13T12:00:00+09:00');
test('overview window accepts cumulative without weakening other window validation',()=>{
 assert.equal(overviewWindow('all',now).from,'1970-01-01T00:00:00.000Z');
 assert.equal(overviewWindow('1',now).from,'2026-09-12T15:00:00.000Z');
 assert.throws(()=>overviewWindow(['all'],now));
 assert.throws(()=>overviewWindow('2',now));
});
test('overview deduplicates visitor browsers, counts completed signup and share attempts only',async()=>{
 const ops=operations(new MemoryStore({clock:()=>now})),at=new Date(now).toISOString();
 const push=(id,name,device='same',environment='production',createdAt=at)=>ops.outbox.set(id,{createdAt,payload:{insert_id:id,event_type:name,device_id:device,event_properties:{environment}}});
 push('a','landing_view');push('b','landing_view');push('c','landing_view','second');push('d','landing_view','demo','demo');push('e','share_created');push('f','share_attempted');push('g','landing_view','previous','production','2026-09-10T00:00:00.000Z');
 ops.store.profiles.set('member',{completedAt:at});ops.store.profiles.set('incomplete',{completedAt:null});
 ops.store.analyses.set('analysis',{createdAt:at});
 const result=await overviewKpis(ops,overviewWindow(1,now));
 assert.equal(result.visitors,2);assert.equal(result.signups,1);assert.equal(result.analysisCount,1);assert.equal(result.shares,1);
 assert.equal((await overviewKpis(ops,overviewWindow('all',now))).visitors,3);
 assert.equal(result.scope.cumulative,'since-coverage-start');
});
test('cloud aggregate forwards range/environment to server-only RPC',async()=>{
 let call;const result=await overviewKpis({memory:false,store:{rpc:async(...args)=>{call=args;return {visitors:12};}}},overviewWindow('all',now),{environment:'integration'});
 assert.equal(result.visitors,12);assert.equal(call[0],'admin_overview_kpis');assert.equal(call[1].p_environment,'integration');
});

test('durable memory counters survive source expiry and deduplicate replayed events',async()=>{
 const store=new MemoryStore({clock:()=>now}),ops=operations(store),at=new Date(now).toISOString();
 captureOverviewKpi(store,{metric:'analysis',id:'a',at});captureOverviewKpi(store,{metric:'signup',id:'u',at});
 const event={insert_id:'event',event_type:'share_attempted',event_properties:{environment:'production'}};
 captureOverviewEvent(store,event,at);captureOverviewEvent(store,event,at);
 captureOverviewEvent(store,{insert_id:'v',event_type:'landing_view',device_id:'one',event_properties:{environment:'production'}},at);
 store.analyses.clear();store.profiles.clear();ops.outbox.clear();
 const result=await overviewKpis(ops,overviewWindow('all',now));
 assert.deepEqual([result.visitors,result.signups,result.analysisCount,result.shares],[1,1,1,1]);
});
test('real memory store and outbox hooks retain all four KPIs after 31-day cleanup without prior overview',async()=>{
 let clock=now;const store=new MemoryStore({clock:()=>clock}),ops=operations(store),at=new Date(clock).toISOString();
 const id='12345678-1234-4234-8234-123456789012';
 await store.insert({id,createdAt:at,expiresAt:new Date(clock+30*86400000).toISOString(),photos:[]});
 await store.saveProfile(id,{nickname:'fixture',email:'test@example.com',name:'홍길동',gender:'male',birthyear:'2000',phoneNumber:'01012345678',profileImageSource:'kakao',termsAccepted:true,privacyAccepted:true,termsVersion:'2026-09-13',privacyVersion:'2026-09-13'});
 for(const [insert_id,event_type] of [['visit','landing_view'],['share','share_attempted']])await ops.enqueue({insert_id,event_type,device_id:'a'.repeat(64),event_properties:{environment:'production'}},'session',{},'local');
 clock+=31*86400000;await store.cleanup();await ops.prune();await store.deleteProfile(id);
 assert.equal(store.analyses.size,0);assert.equal(ops.outbox.size,0);
 const result=await overviewKpis(ops,overviewWindow('all',clock));
 assert.deepEqual([result.visitors,result.signups,result.analysisCount,result.shares],[1,1,1,1]);
 const recent=await overviewKpis(ops,overviewWindow(30,clock));assert.deepEqual([recent.visitors,recent.signups,recent.analysisCount,recent.shares],[0,0,0,0]);
});
