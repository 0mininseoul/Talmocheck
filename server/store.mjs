import {randomUUID,randomBytes,createHmac,timingSafeEqual} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {AppError} from './domain.mjs';
export const DAY=86400000,clone=value=>structuredClone(value);
const missing=()=>new AppError('NOT_FOUND','결과를 찾을 수 없거나 보관기간이 끝났어요.',404);
export class MemoryStore {
  constructor({clock=()=>Date.now()}={}) { this.clock=clock;this.analyses=new Map();this.jobs=new Map();this.objects=new Map();this.guests=new Map();this.shares=new Map();this.counters=new Map();this.events=new Set();this.signingKey=randomBytes(32); }
  async guest(hash) { this.guests.set(hash,this.clock()); }
  async get(id) { const a=this.analyses.get(id); return a?clone(a):null; }
  async insert(a) { this.analyses.set(a.id,clone({...a,revision:0})); }
  async modify(id,fn) { const a=await this.get(id); if(!a) throw missing(); const jobs=[];await fn(a,jobs); const current=this.analyses.get(id); if(current.revision!==a.revision) return this.modify(id,fn); a.revision++;this.analyses.set(id,clone(a)); for(const j of jobs) {const key=`${id}:${j.kind}:${j.version}`; if(!this.jobs.has(key))this.jobs.set(key,{...j,id:key,analysisId:id,status:'pending',attempts:0,lease:null,leaseUntil:0,createdAt:new Date(this.clock()).toISOString(),lastProcessedAt:null});} return clone(a); }
  async consume(keys,limit) { const day=new Date(this.clock()).toISOString().slice(0,10);const counters=keys.map(k=>`${day}:${k}`);if(counters.some(k=>(this.counters.get(k)||0)>=limit))return false;for(const k of counters)this.counters.set(k,(this.counters.get(k)||0)+1);return true; }
  async claim() { const now=this.clock(); for(const j of this.jobs.values()) { const a=this.analyses.get(j.analysisId);if(!a||a.deletedAt||Date.parse(a.expiresAt)<=now||j.version!==(j.kind==='analysis'?String(a.generation):`${a.generation}.${a.answerVersion}.${a.characterAttempt||0}`)) {j.status='cancelled';continue;} if(j.status==='running'&&j.leaseUntil<=now&&j.kind==='character'){j.status='failed';j.lastProcessedAt=new Date(now).toISOString();a.report && (a.report.character={...a.report.character,status:'failed'});a.revision++;continue;} if(j.status==='pending'||j.status==='running'&&j.leaseUntil<=now&&j.attempts<2) {j.status='running';j.safeError=null;j.lease=randomUUID();j.leaseUntil=now+240000;j.attempts++;return clone(j);} if(j.status==='running'&&j.leaseUntil<=now){j.status='failed';j.lastProcessedAt=new Date(now).toISOString();a.status='failed';a.revision++;} } return null; }
  async finish(job,fn,{retry=false}={}) { const j=this.jobs.get(job.id);if(!j||j.lease!==job.lease||j.status!=='running'||j.leaseUntil<=this.clock())return false;const a=this.analyses.get(j.analysisId);if(!a||a.deletedAt||Date.parse(a.expiresAt)<=this.clock()||j.version!==(j.kind==='analysis'?String(a.generation):`${a.generation}.${a.answerVersion}.${a.characterAttempt||0}`)){j.status='cancelled';return false;}const copy=clone(a),jobs=[];await fn(copy,jobs);if(this.analyses.get(copy.id).revision!==copy.revision)return this.finish(job,fn,{retry});copy.revision++;this.analyses.set(copy.id,copy);j.status=retry?'pending':'done';j.lastProcessedAt=new Date(this.clock()).toISOString();j.lease=null;for(const next of jobs){const key=`${copy.id}:${next.kind}:${next.version}`;if(!this.jobs.has(key))this.jobs.set(key,{...next,id:key,analysisId:copy.id,status:'pending',attempts:0,lease:null,leaseUntil:0,createdAt:new Date(this.clock()).toISOString(),lastProcessedAt:null});}return true; }
  async putObject(analysisId,path,bytes,expiresAt) { this.objects.set(path,{analysisId,bytes:Buffer.from(bytes),expiresAt,createdAt:this.clock()});return path; }
  async readObject(path) { const obj=this.objects.get(path);if(!obj||Date.parse(obj.expiresAt)<=this.clock())throw missing();return obj.bytes; }
  async removeObjects(paths) { for(const path of paths)this.objects.delete(path); }
  async signedUrl(path,expiresAt) { const expires=Math.min(this.clock()+60000,Date.parse(expiresAt)); const signature=createHmac('sha256',this.signingKey).update(`${path}:${expires}`).digest('hex');return `/api/media?path=${encodeURIComponent(path)}&expires=${expires}&signature=${signature}`; }
  async verifyMedia(path,expires,signature) { if(!Number.isFinite(Number(expires))||Number(expires)<=this.clock()||typeof path!=='string'||typeof signature!=='string')throw missing();const wanted=createHmac('sha256',this.signingKey).update(`${path}:${expires}`).digest('hex');if(signature.length!==wanted.length||!timingSafeEqual(Buffer.from(signature),Buffer.from(wanted)))throw missing();const object=this.objects.get(path);const a=object&&this.analyses.get(object.analysisId);if(!a||a.deletedAt||Date.parse(a.expiresAt)<=this.clock())throw missing();return this.readObject(path); }
  async records(userId) { return [...this.analyses.values()].filter(a=>a.userId===userId&&!a.deletedAt&&a.report&&Date.parse(a.expiresAt)>this.clock()).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).map(clone); }
  async claimGuest(hash,userId) { for(const a of this.analyses.values())if(a.guestHash===hash&&!a.userId&&!a.deletedAt&&Date.parse(a.expiresAt)>this.clock()){a.userId=userId;a.guestHash=null;a.revision++;} }
  async cached(identity,key,model) {return [...this.analyses.values()].filter(a=>!a.deletedAt&&Date.parse(a.expiresAt)>this.clock()&&a.cachedObservationKey===key&&a.modelVersion===model&&a.cachedObservation&&Date.parse(a.cachedExpiresAt)>this.clock()&&(identity.userId?a.userId===identity.userId:a.guestHash===identity.guestHash)).map(a=>({...clone(a),observation:clone(a.cachedObservation),expiresAt:a.cachedExpiresAt}))[0]||null;}
  async revokeShares(id) {for(const [token,s] of this.shares)if(s.analysisId===id)this.shares.delete(token);}
  async addShare(share) {const previous=[...this.shares.values()].find(s=>s.analysisId===share.analysisId&&s.audience===share.audience);if(previous&&['title','description','expiresAt'].every(key=>previous[key]===share[key]))return clone(previous);if(previous)this.shares.delete(previous.token);this.shares.set(share.token,clone(share));return clone(share); }
  async getShare(token) {const s=this.shares.get(token);if(!s||Date.parse(s.expiresAt)<=this.clock())return null;const a=this.analyses.get(s.analysisId);return a&&!a.deletedAt&&Date.parse(a.expiresAt)>this.clock()?clone(s):null;}
  async event(event) { this.events.add(event.eventId); }
  async deleteAccount(userId) { for(const a of this.analyses.values())if(a.userId===userId){a.deletedAt=new Date(this.clock()).toISOString();a.revision++;} }
  async cleanup() {let removed=0;for(const [id,a] of this.analyses)if(a.deletedAt||Date.parse(a.expiresAt)<=this.clock()){await this.removeObjects([...this.objects].filter(([,o])=>o.analysisId===id).map(([p])=>p));this.analyses.delete(id);for(const [key,j] of this.jobs)if(j.analysisId===id)this.jobs.delete(key);for(const [key,s] of this.shares)if(s.analysisId===id)this.shares.delete(key);removed++;}for(const [path,o] of this.objects){const a=this.analyses.get(o.analysisId);const active=[...(a?.photos||[]).flatMap(p=>[p.path,p.thumbnailPath]),a?.report?.character?.path];if(Date.parse(o.expiresAt)<=this.clock()||o.createdAt<this.clock()-DAY&&!active.includes(path))this.objects.delete(path);}for(const [h,t] of this.guests)if(t<this.clock()-30*DAY)this.guests.delete(h);for(const key of this.counters.keys())if(key.slice(0,10)<new Date(this.clock()-2*DAY).toISOString().slice(0,10))this.counters.delete(key);return removed; }
}
function check(result) { if(result.error)throw new AppError('STORE_UNAVAILABLE','저장소 연결을 확인하고 잠시 뒤 다시 시도해주세요.',503);return result.data; }
export class SupabaseStore {
  constructor(config,{client,clock=()=>Date.now()}={}) {this.clock=clock;this.client=client||createClient(config.env.SUPABASE_URL,config.env.SUPABASE_SECRET_KEY,{auth:{persistSession:false,autoRefreshToken:false},...(config.env.VERCEL==='1'?{global:{fetch:(url,options={})=>fetch(url,{...options,signal:options.signal?AbortSignal.any([options.signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000)})}}:{})});this.bucket='analysis-private';this.signingKey=config.ipSecret;}
  async rpc(name,args) {return check(await this.client.rpc(name,args));}
  async guest(hash) {check(await this.client.from('guests').upsert({token_hash:hash,last_seen:new Date().toISOString()}));}
  async get(id) {return check(await this.client.from('analyses').select('document,revision').eq('id',id).maybeSingle())?.document??null;}
  async insert(a) {check(await this.client.from('analyses').insert({id:a.id,document:{...a,revision:0},revision:0}));}
  async modify(id,fn) {for(let attempt=0;attempt<8;attempt++){const a=await this.get(id);if(!a)throw missing();const rev=a.revision,jobs=[];await fn(a,jobs);a.revision=rev+1;if(await this.rpc('save_analysis',{p_id:id,p_revision:rev,p_document:a,p_jobs:jobs,p_job_id:null,p_lease:null,p_retry:false}))return a;}throw new AppError('CONFLICT','변경 중인 결과예요. 다시 시도해주세요.',409);}
  async consume(keys,limit) {return this.rpc('consume_limits',{p_keys:keys,p_limit:limit});}
  async claim() {const row=await this.rpc('claim_job',{});if(!row)return null;return {id:row.id,analysisId:row.analysis_id,kind:row.kind,version:row.version,attempts:row.attempts,lease:row.lease_token};}
  async finish(job,fn,{retry=false}={}) {for(let i=0;i<8;i++){const a=await this.get(job.analysisId);if(!a)return false;const rev=a.revision,jobs=[];await fn(a,jobs);a.revision++;const result=await this.rpc('save_analysis',{p_id:a.id,p_revision:rev,p_document:a,p_jobs:jobs,p_job_id:job.id,p_lease:job.lease,p_retry:retry});if(result)return true;const live=check(await this.client.from('jobs').select('status,lease_token').eq('id',job.id).maybeSingle());if(!live||live.status!=='running'||live.lease_token!==job.lease)return false;}return false;}
  async putObject(analysisId,path,bytes,expiresAt) {
    check(await this.client.from('storage_transfers').insert({path,analysis_id:analysisId,expires_at:expiresAt,state:'pending'}));
    try {
      check(await this.client.storage.from(this.bucket).upload(path,bytes,{contentType:'image/webp',upsert:false,cacheControl:'0'}));
      // Only a known successful response settles the upload. Network errors retain
      // a pending tombstone, because Storage may still commit after that error.
      check(await this.client.from('storage_transfers').update({state:'settled'}).eq('path',path));
      const transfer=check(await this.client.from('storage_transfers').select('cleanup_requested').eq('path',path).maybeSingle());
      const a=await this.get(analysisId);
      if(!transfer||transfer.cleanup_requested||!a||a.deletedAt||Date.parse(a.expiresAt)<=this.clock())throw missing();
      check(await this.client.from('photos').insert({path,analysis_id:analysisId,expires_at:expiresAt}));
      return path;
    } catch(error) {
      // This operation is retryable by cleanup even if immediate removal fails.
      try {await this.removeObjects([path]);}catch{}
      throw error;
    }
  }
  async readObject(path) {const blob=check(await this.client.storage.from(this.bucket).download(path));return Buffer.from(await blob.arrayBuffer());}
  async removeObjects(paths) {
    if(!paths.length)return;
    check(await this.client.from('storage_transfers').update({cleanup_requested:true,checked_at:new Date(this.clock()).toISOString()}).in('path',paths));
    const settled=check(await this.client.from('storage_transfers').select('path').in('path',paths).eq('state','settled')).map(row=>row.path);
    check(await this.client.storage.from(this.bucket).remove(paths));
    check(await this.client.from('photos').delete().in('path',paths));
    // A pending upload can still write bytes after remove returned; never drop
    // its durable tombstone. Subsequent cleanup cycles repeat the removal.
    // Capture BEFORE remove: a pending request may settle while remove awaits.
    // Such a request must retain its tombstone for a later reconciliation pass.
    if(settled.length)check(await this.client.from('storage_transfers').delete().in('path',settled));
  }
  async cleanupUploads() {
    const rows=check(await this.client.from('storage_transfers').select('path,analysis_id,expires_at,cleanup_requested,created_at').order('checked_at',{nullsFirst:true}).limit(100));
    for(const row of rows){
      const a=await this.get(row.analysis_id);
      const paths=[...(a?.photos||[]).flatMap(p=>[p.path,p.thumbnailPath]),a?.report?.character?.path];
      if(row.cleanup_requested||!a||a.deletedAt||Date.parse(row.expires_at)<=this.clock()||Date.parse(row.created_at)<this.clock()-DAY&&!paths.includes(row.path))await this.removeObjects([row.path]);
      else check(await this.client.from('storage_transfers').update({checked_at:new Date(this.clock()).toISOString()}).eq('path',row.path));
    }
  }
  async signedUrl(path,expiresAt) { return MemoryStore.prototype.signedUrl.call(this,path,expiresAt); }
  async verifyMedia(path,expires,signature) { if(!Number.isFinite(Number(expires))||Number(expires)<=this.clock()||typeof path!=='string'||typeof signature!=='string')throw missing();const wanted=createHmac('sha256',this.signingKey).update(`${path}:${expires}`).digest('hex');if(signature.length!==wanted.length||!timingSafeEqual(Buffer.from(signature),Buffer.from(wanted)))throw missing();const object=check(await this.client.from('photos').select('analysis_id,expires_at').eq('path',path).maybeSingle());const a=object&&await this.get(object.analysis_id);if(!a||a.deletedAt||Date.parse(a.expiresAt)<=this.clock()||Date.parse(object.expires_at)<=this.clock())throw missing();return this.readObject(path); }

  async records(userId) {return check(await this.client.from('analyses').select('document').eq('document->>userId',userId).is('document->>deletedAt',null).gt('document->>expiresAt',new Date().toISOString()).order('created_at',{ascending:false})).map(r=>r.document).filter(a=>a.report);}
  async claimGuest(hash,userId) {await this.rpc('claim_guest',{p_hash:hash,p_user:userId});}
  async cached(identity,key,model) {let query=this.client.from('analyses').select('document').eq('document->>cachedObservationKey',key).eq('document->>modelVersion',model).is('document->>deletedAt',null).gt('document->>expiresAt',new Date().toISOString());query=identity.userId?query.eq('document->>userId',identity.userId):query.eq('document->>guestHash',identity.guestHash);const a=check(await query.limit(1))[0]?.document;return a?.cachedObservation&&Date.parse(a.cachedExpiresAt)>this.clock()?{...a,observation:clone(a.cachedObservation),expiresAt:a.cachedExpiresAt}:null;}
  async revokeShares(id) {check(await this.client.from('shares').delete().eq('analysis_id',id));}
  async addShare(s) {return this.rpc('save_share',{p_document:s});}
  async getShare(token) {const row=check(await this.client.from('shares').select('document').eq('token',token).gt('expires_at',new Date().toISOString()).maybeSingle());if(!row)return null;const a=await this.get(row.document.analysisId);return a&&!a.deletedAt&&Date.parse(a.expiresAt)>Date.now()?row.document:null;}
  async event(e) {check(await this.client.from('events').upsert({event_id:e.eventId,name:e.name,analysis_id:e.analysisId||null},{onConflict:'event_id',ignoreDuplicates:true}));}
  async deleteAccount(userId) {await this.rpc('block_account',{p_user:userId});}
  async cleanup() {const rows=check(await this.client.from('analyses').select('id,document').or(`document->>deletedAt.not.is.null,document->>expiresAt.lte.${new Date().toISOString()}`).limit(100));let removed=0;for(const row of rows){const a=row.document;if(!a.deletedAt&&Date.parse(a.expiresAt)>Date.now())continue;const files=check(await this.client.from('photos').select('path').eq('analysis_id',row.id));const transfers=check(await this.client.from('storage_transfers').select('path').eq('analysis_id',row.id));await this.removeObjects([...new Set([...files,...transfers].map(f=>f.path))]);check(await this.client.from('analyses').delete().eq('id',row.id));removed++;}const orphans=check(await this.client.from('photos').select('path,analysis_id,created_at').lt('created_at',new Date(Date.now()-DAY).toISOString()));for(const o of orphans){const a=await this.get(o.analysis_id);const paths=[...(a?.photos||[]).flatMap(p=>[p.path,p.thumbnailPath]),a?.report?.character?.path];if(!paths.includes(o.path))await this.removeObjects([o.path]);}await this.cleanupUploads();const revoked=check(await this.client.from('revoked_accounts').select('user_id').eq('auth_deleted',false));for(const row of revoked){const result=await this.client.auth.admin.deleteUser(row.user_id);if(!result.error)check(await this.client.from('revoked_accounts').update({auth_deleted:true}).eq('user_id',row.user_id));}await this.rpc('prune_metadata',{});return removed;}
}
export function assertOwner(a,identity,now=Date.now()) {if(!a||a.deletedAt||Date.parse(a.expiresAt)<=now||!(identity.userId&&a.userId===identity.userId||!a.userId&&a.guestHash===identity.guestHash))throw missing();return a;}
