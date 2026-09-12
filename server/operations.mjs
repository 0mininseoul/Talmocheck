import {captureOverviewEvent} from './overview-kpis.mjs';
import {randomUUID,createHmac} from 'node:crypto';
import {AppError} from './domain.mjs';
import {DAY,clone} from './store.mjs';
export const isUuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
export const checked=result=>{if(result.error)throw new AppError('OPERATIONS_UNAVAILABLE','운영 데이터를 불러오지 못했어요.',503);return result.data;};
export function windowFor(days,now=Date.now()) {const value=days===undefined?7:Number(days);if(![1,7,30].includes(value)||Array.isArray(days))throw new AppError('INVALID_WINDOW','기간은 1, 7, 30일 중 선택해주세요.');const today=new Date(now+9*3600000).toISOString().slice(0,10);return {days:value,timezone:'Asia/Seoul',from:new Date(Date.parse(today+'T00:00:00+09:00')-(value-1)*DAY).toISOString(),to:new Date(now).toISOString()};}
export function pagination(query={}) {const page=Number(query.page??1),limit=Number(query.limit??20);if(!Number.isSafeInteger(page)||page<1||page>100000||!Number.isInteger(limit)||limit<1||limit>50)throw new AppError('INVALID_PAGE','페이지와 개수를 확인해주세요.');return {page,limit,offset:(page-1)*limit};}
const newest=(a,b)=>String(b.createdAt||b.startedAt).localeCompare(String(a.createdAt||a.startedAt))||String(b.id).localeCompare(String(a.id));
const slice=(rows,p)=>({items:rows.slice(p.offset,p.offset+p.limit),page:p.page,limit:p.limit,total:rows.length,hasMore:p.offset+p.limit<rows.length});
export function operations(store) {return store.operations??=new Operations(store);}
export class Operations {
  constructor(store){this.store=store;this.memory=!store.client;this.requests=new Map();this.audits=[];this.outbox=new Map();this.sessions=new Map();this.users=new Map();this.revoked=new Set();}
  async userAllowed(id){if(!id)return true;if(this.memory)return !this.revoked.has(id)&&this.users.has(id);const revoked=checked(await this.store.client.from('revoked_accounts').select('user_id').eq('user_id',id).maybeSingle());if(revoked)return false;const {data,error}=await this.store.client.auth.admin.getUserById(id);if(error?.status===404)return false;if(error)throw new AppError('AUTH_UNAVAILABLE','회원 상태를 확인하지 못했어요.',503);return !!data?.user;}
  async addDemoUser(id){if(!this.memory)return;const at=new Date(this.store.clock()).toISOString();const old=this.users.get(id);this.users.set(id,{id,email:null,createdAt:old?.createdAt||at,lastSignIn:at,provider:'demo'});}
  async memberDetails(user,secret) {
    const profile=await this.store.getProfile(user.id),document=profile?.document||{};
    let event=null;
    if(secret){
      const hash=createHmac('sha256',secret).update(`user:${user.id}`).digest('hex');
      const cutoff=new Date(this.store.clock()-30*DAY).toISOString();
      if(this.memory)event=[...this.outbox.values()].filter(r=>r.payload.user_id===hash&&r.createdAt>=cutoff).sort((a,b)=>a.createdAt.localeCompare(b.createdAt))[0];
      else event=checked(await this.store.client.from('analytics_outbox').select('payload,created_at').eq('payload->>user_id',hash).gte('created_at',cutoff).order('created_at',{ascending:true}).limit(1))[0];
    }
    const props=event?.payload?.event_properties||{};
    const token=value=>typeof value==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(value)?value:null;
    const referrer=typeof props.referrer_host==='string'&&props.referrer_host.length<=253&&/^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/.test(props.referrer_host)?props.referrer_host:null;
    return {...user,...Object.fromEntries(['name','phoneNumber','birthyear','gender','nickname'].map(key=>[key,document[key]||null])),email:document.email||user.email||null,profileCompletedAt:profile?.completedAt||null,
      acquisition:event?{source:token(props.utm_source),medium:token(props.utm_medium),campaign:token(props.utm_campaign),referrer,observedAt:event.createdAt||event.created_at}:null};
  }
  async listUsers(p,id,secret) {
    if(this.memory) {
      const rows=[...this.users.values()].filter(u=>!this.revoked.has(u.id)&&(!id||u.id===id)).sort(newest);
      const page=slice(rows,p);return {...page,items:await Promise.all(page.items.map(u=>this.memberDetails(u,secret))),source:'demo'};
    }
    let data;
    if(id) {
      if(!await this.userAllowed(id))return {...slice([],p),source:'supabase-auth'};
      const response=await this.store.client.auth.admin.getUserById(id);
      data={users:[checked(response).user],total:1};
    } else {
      data=checked(await this.store.client.auth.admin.listUsers({page:p.page,perPage:p.limit}));
    }
    const ids=data.users.map(u=>u.id);
    const revoked=ids.length?checked(await this.store.client.from('revoked_accounts').select('user_id').in('user_id',ids)):[];
    const blocked=new Set(revoked.map(u=>u.user_id));
    return {
      items:await Promise.all(data.users.filter(u=>!blocked.has(u.id)).map(u=>this.memberDetails({
        id:u.id,email:u.email||null,createdAt:u.created_at,
        lastSignIn:u.last_sign_in_at||null,provider:u.app_metadata?.provider||null,
      },secret))),
      page:p.page,limit:p.limit,total:data.total??null,hasMore:data.nextPage!=null,source:'supabase-auth',
    };
  }
  async list(kind,p,filters={}) {
    if(this.memory) {
      let rows=kind==='analyses'?[...this.store.analyses.values()]:kind==='jobs'?
        [...this.store.jobs.values()].map(j=>({
          ...j,status:j.status==='done'&&j.safeError?'failed':j.status,
          error:j.safeError||null,createdAt:j.createdAt||this.store.analyses.get(j.analysisId)?.createdAt,
        })): [...this.requests.values()];
      rows=rows.filter(r=>(!filters.status||r.status===filters.status)&&
        (!filters.analysisId||(kind==='analyses'?r.id:r.analysisId)===filters.analysisId)&&
        (!filters.userId||r.userId===filters.userId)&&(!filters.from||r.startedAt>=filters.from)&&
        (!filters.to||r.startedAt<=filters.to));
      if(kind==='analyses')rows=rows.filter(a=>!a.deletedAt&&Date.parse(a.expiresAt)>this.store.clock()&&
        (!a.userId||!this.revoked.has(a.userId)&&this.users.has(a.userId)));
      return clone(slice(rows.sort(newest),p));
    }
    const result=await this.store.rpc('admin_list',{p_kind:kind,p_page:p.page,p_limit:p.limit,p_filters:filters});
    if(kind==='analyses') {
      // Auth deletion can happen outside the app; recheck every distinct owner.
      const ids=[...new Set(result.items.map(a=>a.userId).filter(Boolean))];
      const allowed=new Map();
      for(const id of ids)allowed.set(id,await this.userAllowed(id));
      result.items=result.items.filter(a=>!a.userId||allowed.get(a.userId));
      result.totalScope='active-records-before-auth-check';
    }
    return result;
  }
  async overview(window){if(!this.memory)return this.store.rpc('admin_overview',{p_from:window.from,p_to:window.to});const now=this.store.clock(),all=[...this.store.analyses.values()],active=all.filter(a=>!a.deletedAt&&Date.parse(a.expiresAt)>now),rows=all.filter(a=>a.createdAt>=window.from&&a.createdAt<=window.to),objects=[...this.store.objects.values()];return {analyses:rows.length,ready:rows.filter(a=>a.status==='ready').length,failed:rows.filter(a=>a.status==='failed').length,records:active.filter(a=>a.userId&&a.report).length,currentJobs:{pending:[...this.store.jobs.values()].filter(j=>j.status==='pending').length,running:[...this.store.jobs.values()].filter(j=>j.status==='running').length},storage:{objectCount:objects.length,bytes:objects.reduce((n,o)=>n+o.bytes.length,0),expiredObjects:objects.filter(o=>Date.parse(o.expiresAt)<=now).length},expiry:{expiredAnalyses:all.filter(a=>Date.parse(a.expiresAt)<=now).length,deletionPending:all.filter(a=>a.deletedAt).length},lastProcessingAt:[...[...this.requests.values()].map(r=>r.endedAt||r.startedAt),...[...this.store.jobs.values()].map(j=>j.lastProcessedAt)].filter(Boolean).sort().at(-1)||null,dailyJobsUsed:this.store.counters.get(new Date(now).toISOString().slice(0,10)+':global-ai')||0};}
  async beginRequest(row){if(this.memory){const a=row.analysisId&&await this.store.get(row.analysisId);if(row.analysisId&&(!a||a.deletedAt||Date.parse(a.expiresAt)<=this.store.clock())){row.analysisId=null;row.userId=null;row.jobId=null;}this.requests.set(row.id,clone(row));return;}checked(await this.store.client.from('ai_requests').insert({id:row.id,analysis_id:row.analysisId,user_id:row.userId,started_at:row.startedAt,document:row}));}
  async settleRequest(row){if(this.memory){const existing=this.requests.get(row.id);if(!existing)throw new Error('request missing');this.requests.set(row.id,clone({...row,analysisId:existing.analysisId,userId:existing.userId,jobId:existing.jobId}));return;}await this.store.rpc('settle_ai_request',{p_id:row.id,p_document:row});}
  async jobError(job,error){if(this.memory){const current=this.store.jobs.get(job.id);if(current?.attempts===job.attempts&&current.status!=='running')current.safeError=error;return;}checked(await this.store.client.from('jobs').update({safe_error:error}).eq('id',job.id).eq('attempts',job.attempts).neq('status','running'));}
  async ambiguousRequest(job){const rows=this.memory?[...this.requests.values()].filter(r=>r.jobId===job.id):checked(await this.store.client.from('ai_requests').select('document').eq('document->>jobId',job.id).order('started_at',{ascending:false}).limit(5)).map(r=>r.document);return rows.some(r=>r.status!=='failed'||r.retrySafe!==true||r.responseReceived===true);}
  async usage(window){if(!this.memory)return this.store.rpc('admin_ai_usage',{p_from:window.from,p_to:window.to});const rows=[...this.requests.values()].filter(r=>!r.demo&&r.startedAt>=window.from&&r.startedAt<=window.to);const groups=new Map();for(const r of rows){const day=new Date(Date.parse(r.startedAt)+9*3600000).toISOString().slice(0,10),key=[day,r.model,r.kind].join(':');const g=groups.get(key)||{day,model:r.model,kind:r.kind,requests:0,estimatedUsd:0,unknownRequests:0};g.requests++;if(r.estimatedUsd===null)g.unknownRequests++;else g.estimatedUsd+=r.estimatedUsd;groups.set(key,g);}return {requests:rows.length,estimatedUsd:rows.reduce((n,r)=>n+(r.estimatedUsd??0),0),unknownRequests:rows.filter(r=>r.estimatedUsd===null).length,groups:[...groups.values()].sort((a,b)=>a.day.localeCompare(b.day))};}
  async audit(adminId,action,targetId,outcome){const row={id:randomUUID(),adminId,action,targetId,at:new Date(this.store.clock()).toISOString(),outcome};if(this.memory)this.audits.push(row);else checked(await this.store.client.from('admin_audit').insert({id:row.id,admin_id:adminId,action,target_id:targetId,outcome,created_at:row.at}));return row.id;}
  async unlink(analysisId,userId){if(this.memory){for(const row of this.requests.values()){if(analysisId&&row.analysisId===analysisId||userId&&row.userId===userId){row.analysisId=null;row.userId=null;row.jobId=null;}}if(userId){this.revoked.add(userId);this.users.delete(userId);}return;}await this.store.rpc('unlink_ai_requests',{p_analysis:analysisId||null,p_user:userId||null});}
  async enqueue(event,sessionKey,acquisition,delivery){if(this.memory){let session=this.sessions.get(sessionKey);if(!session){session={properties:acquisition,at:this.store.clock()};this.sessions.set(sessionKey,session);}if(this.outbox.has(event.insert_id))return;event.event_properties={...session.properties,...event.event_properties};this.store.events.add(event.insert_id);this.outbox.set(event.insert_id,{id:event.insert_id,payload:event,status:delivery,attempts:0,createdAt:new Date(this.store.clock()).toISOString(),nextAt:this.store.clock(),lease:null});captureOverviewEvent(this.store,event);return;}await this.store.rpc('enqueue_analytics_event',{p_event:event,p_session:sessionKey,p_acquisition:acquisition,p_delivery:delivery});}
  async claimEvents(){if(!this.memory)return this.store.rpc('claim_analytics_events',{});const rows=[];for(const row of this.outbox.values()){if(row.status==='sending'&&row.leaseUntil<=this.store.clock()&&row.attempts>=5){row.status='failed';row.error='attempts_exhausted';row.lease=null;}if(rows.length>=25)break;if((row.status==='pending'||row.status==='sending'&&row.leaseUntil<=this.store.clock())&&row.nextAt<=this.store.clock()&&row.attempts<5){row.status='sending';row.lease=randomUUID();row.leaseUntil=this.store.clock()+30000;row.attempts++;rows.push(clone(row));}}return rows;}
  async finishEvents(rows,status,error){if(!this.memory)return this.store.rpc('finish_analytics_events',{p_rows:rows.map(r=>({id:r.id,lease:r.lease})),p_status:status,p_error:error});for(const item of rows){const row=this.outbox.get(item.id);if(row?.lease!==item.lease)continue;row.status=status==='pending'&&row.attempts>=5?'failed':status;row.error=error;row.lease=null;row.nextAt=this.store.clock()+Math.min(3600000,1000*2**row.attempts);}}
  async eventStatus(){if(!this.memory)return this.store.rpc('analytics_status',{});const rows=[...this.outbox.values()];return {counts:Object.fromEntries(['local','pending','sending','sent','failed'].map(s=>[s,rows.filter(r=>r.status===s).length])),oldestPendingAt:rows.filter(r=>['pending','sending'].includes(r.status)).map(r=>r.createdAt).sort()[0]||null,lastError:rows.filter(r=>r.error).at(-1)?.error||null};}
  async prune(){if(!this.memory)return this.store.rpc('prune_operations',{});const cutoff=this.store.clock()-30*DAY;this.audits=this.audits.filter(a=>Date.parse(a.at)>=cutoff);for(const [id,r] of this.requests){if(Date.parse(r.startedAt)<cutoff)this.requests.delete(id);else {const a=this.store.analyses.get(r.analysisId);if(r.analysisId&&(!a||a.deletedAt||Date.parse(a.expiresAt)<=this.store.clock())){r.analysisId=null;r.userId=null;r.jobId=null;}}}for(const [id,r] of this.outbox)if(Date.parse(r.createdAt)<cutoff)this.outbox.delete(id);for(const [id,r] of this.sessions)if(r.at<cutoff)this.sessions.delete(id);}
}
