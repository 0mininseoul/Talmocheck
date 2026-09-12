import {randomUUID} from 'node:crypto';
import {QueueClient} from '@vercel/queue';
import {assertProductionRuntime,QUEUE_REGION} from './runtime-policy.mjs';
import {operations} from './operations.mjs';
import {runOnce} from './worker.mjs';
import {drainEvents} from './amplitude.mjs';
import {maintainRuntime} from './runtime-maintenance.mjs';
export const QUEUE_TOPIC='hair-runtime-v1';
export const RECOVERY_SECONDS=330;
export const queueClient=new QueueClient({region:QUEUE_REGION});
export async function nextWork(store,{analytics=true}={}){
  if(store.client)return store.rpc('runtime_next_work',{p_analytics:analytics});
  const now=store.clock(),jobs=[...store.jobs.values()].filter(j=>['pending','running'].includes(j.status));
  const times=jobs.map(j=>j.status==='running'?j.leaseUntil:now);
  if(analytics)for(const e of operations(store).outbox.values())if(['pending','sending'].includes(e.status))times.push(e.status==='sending'?Math.max(e.nextAt,e.leaseUntil):e.nextAt);
  if([...store.analyses.values()].some(a=>a.deletedAt||Date.parse(a.expiresAt)<=now))times.push(now);
  return {delaySeconds:times.length?Math.max(0,Math.ceil((Math.min(...times)-now)/1000)):null,paid:jobs.length>0};
}
export function createDispatcher({config,store,send=queueClient.send,sendTimeoutMs=4000,logger=()=>console.error('Runtime wake deferred; durable work will be reconciled.')}={}){
  const eligible=()=>assertProductionRuntime(config.env);
  async function wake({delaySeconds=0,type='work',idempotencyKey=randomUUID()}={}){
    eligible();
    let timer;
    try{return await Promise.race([send(QUEUE_TOPIC,{version:1,type},{region:QUEUE_REGION,delaySeconds:Math.min(86400,Math.max(0,Math.ceil(delaySeconds))),retentionSeconds:604800,idempotencyKey}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Queue wake timed out.')),sendTimeoutMs);})]);}finally{clearTimeout(timer);}
  }
  const schedule=(delaySeconds,type='work')=>wake({delaySeconds,type,idempotencyKey:delaySeconds<30?randomUUID():`${type}-${Math.ceil((store.clock()+delaySeconds*1000)/30000)}`});
  async function recoverCommitted(){
    eligible();
    const key=randomUUID();
    for(const delaySeconds of [0,30])try{await wake({delaySeconds,idempotencyKey:key});return true;}catch{}
    logger();return false;
  }
  async function lease(){
    const token=randomUUID();
    if(store.client)return await store.rpc('runtime_acquire',{p_token:token})?token:null;
    if(store.runtimeLease&&store.runtimeLease.until>store.clock())return null;
    store.runtimeLease={token,until:store.clock()+310000};return token;
  }
  async function release(token){
    if(store.client)await store.rpc('runtime_release',{p_token:token});
    else if(store.runtimeLease?.token===token)store.runtimeLease=null;
  }
  async function callback(message,{providers,drain=drainEvents,maintain=maintainRuntime,work=runOnce}={}){
    eligible();
    if(message?.version!==1||!['work','recovery','maintenance'].includes(message.type))throw new Error('Unsupported runtime wake.');
    const state=await nextWork(store,{analytics:!!config.env.AMPLITUDE_API_KEY});
    if(state.delaySeconds===null)return;
    if(state.delaySeconds>0){await schedule(state.delaySeconds);return;}
    const token=await lease();
    if(!token){await schedule(RECOVERY_SECONDS,'recovery');return;}
    try{
      // Durable safety wake exists BEFORE any paid call or maintenance. A send
      // failure throws so queue redelivery recovers without making a paid call.
      await schedule(RECOVERY_SECONDS,'recovery');
      const context={store,config,providers};
      await drain(context);
      await work(context); // At most one job; original lease + request ledger own retries.
      await maintain(store);
      const next=await nextWork(store,{analytics:!!config.env.AMPLITUDE_API_KEY});
      if(next.delaySeconds!==null)await schedule(Math.max(1,next.delaySeconds));
    }finally{await release(token);}
  }
  return {wake,recoverCommitted,callback};
}
