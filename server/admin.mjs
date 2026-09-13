import {createHmac,timingSafeEqual} from 'node:crypto';
import {AppError} from './domain.mjs';
import {isUuid,operations,pagination,windowFor} from './operations.mjs';
import {createAnalytics} from './amplitude.mjs';
import {overviewKpis,overviewWindow} from './overview-kpis.mjs';
const missing=()=>new AppError('NOT_FOUND','결과를 찾을 수 없거나 보관기간이 끝났어요.',404);
export function isAdmin(identity,config){
  if(!isUuid(identity?.userId))return false;
  if(config.demo)return config.env.NODE_ENV!=='production'&&config.env.DEMO_ADMIN_ENABLED==='true';
  const userId=identity.userId.toLowerCase();
  const uuidAllowed=(config.env.ADMIN_USER_IDS||'').split(',').map(s=>s.trim().toLowerCase()).filter(isUuid).includes(userId);
  if(uuidAllowed)return true;
  return isGoogleOAuthAdmin(identity,config);
}
export function isGoogleOAuthAdmin(identity,config){
  if(!isUuid(identity?.userId)||config.demo)return false;
  const email=typeof identity.email==='string'?identity.email.trim().toLowerCase():'';
  const emailAllowed=config.adminGoogleEmails instanceof Set&&config.adminGoogleEmails.has(email);
  return identity.emailVerified===true&&Array.isArray(identity.providers)&&identity.providers.includes('google')&&emailAllowed;
}
const pick=(object,keys)=>Object.fromEntries(keys.filter(k=>object?.[k]!==undefined).map(k=>[k,object[k]]));
export const analysisSummary=a=>({...pick(a,['id','userId','createdAt','expiresAt','status','note','demo']),hasReport:!!a.report,photoCount:a.photos?.length||0,error:a.status==='failed'?'analysis_failed':null});
const requestDto=r=>pick(r,['id','provider','model','kind','analysisId','userId','startedAt','endedAt','status','error','latencyMs','imagesReturned','usage','estimatedUsd','pricing','demo']);
const jobDto=j=>({...pick(j,['id','analysisId','kind','version','status','attempts','createdAt','lastProcessedAt']),error:j.error||(j.status==='failed'?'job_failed':null)});
export function installAdmin(app,{store,config,analytics=createAnalytics(config,{clock:store.clock})}){const ops=operations(store),origin=new URL(config.appUrl).origin;
  app.use('/api/admin',(req,res,next)=>{res.set('Cache-Control','private, no-store');if(req.headers.origin&&req.headers.origin!==origin||['cross-site','same-site'].includes(req.headers['sec-fetch-site']))return next(new AppError('ORIGIN_REJECTED','요청 출처를 확인하지 못했어요.',403));next();});
  app.get('/api/admin/session',(req,res)=>res.json({authenticated:!!req.identity.userId,admin:isAdmin(req.identity,config),demo:config.demo}));
  app.use('/api/admin',(req,_res,next)=>{if(!req.identity.userId)return next(new AppError('LOGIN_REQUIRED','로그인 후 확인해주세요.',401));if(!isAdmin(req.identity,config))return next(new AppError('ADMIN_REQUIRED','관리자 권한이 필요해요.',403));next();});
  const active=async id=>{if(!isUuid(id))throw missing();const a=await store.get(id);if(!a||a.deletedAt||Date.parse(a.expiresAt)<=store.clock()||a.userId&&!await ops.userAllowed(a.userId))throw missing();return a;};
  const mediaUrl=(req,a,path)=>{const expires=Math.min(store.clock()+60000,Date.parse(a.expiresAt)),signature=createHmac('sha256',store.signingKey).update(`admin:${req.identity.userId}:${path}:${expires}`).digest('hex');return `/api/admin/media?analysisId=${a.id}&file=${encodeURIComponent(path)}&expires=${expires}&signature=${signature}`;};
  app.get('/api/admin/overview',async(req,res)=>{const window=overviewWindow(req.query.days,store.clock());res.json({window,...await ops.overview(window),kpis:await overviewKpis(ops,window,{environment:config.demo?'demo':config.env.SERVICE_ENVIRONMENT||(config.env.NODE_ENV==='production'?'production':'development')}),dailyJobCap:config.maxJobs,dailyJobCapTimezone:'UTC',providers:{vertex:{configured:!!config.env.GOOGLE_CLOUD_PROJECT&&!!config.env.VERTEX_MODEL,model:config.vertexModel},openai:{configured:!!config.env.OPENAI_API_KEY,model:config.env.OPENAI_IMAGE_MODEL||'gpt-image-2.5-flare'}},demo:config.demo});});
  for(const kind of ['jobs','analyses'])app.get(`/api/admin/${kind}`,async(req,res)=>{const p=pagination(req.query),filters={};if(req.query.status){const statuses=kind==='jobs'?['pending','running','done','failed','cancelled']:['collecting','analyzing','awaiting_answers','ready','retake','failed'];if(!statuses.includes(req.query.status))throw new AppError('INVALID_FILTER','상태 필터를 확인해주세요.');filters.status=req.query.status;}if(req.query.analysisId){if(!isUuid(req.query.analysisId))throw new AppError('INVALID_FILTER','분석 ID를 확인해주세요.');filters.analysisId=req.query.analysisId;}const result=await ops.list(kind,p,filters);res.json({...result,items:result.items.map(kind==='jobs'?jobDto:analysisSummary)});});
  app.get('/api/admin/users',async(req,res)=>{const p=pagination(req.query);if(req.query.userId&&!isUuid(req.query.userId))throw new AppError('INVALID_FILTER','회원 ID를 확인해주세요.');if(req.query.search||req.query.email)throw new AppError('INVALID_FILTER','회원 UUID로 조회해주세요.');res.json(await ops.listUsers(p,req.query.userId,config.ipSecret));});
  app.get('/api/admin/users/:id',async(req,res)=>{if(!isUuid(req.params.id))throw missing();const p=pagination(req.query),users=await ops.listUsers({...p,page:1,offset:0},req.params.id,config.ipSecret);if(!users.items.length)throw missing();const analyses=await ops.list('analyses',p,{userId:req.params.id});const auditId=await ops.audit(req.identity.userId,'user_detail',req.params.id,'success');const profile=await store.getProfile(req.params.id);if(!await ops.userAllowed(req.params.id))throw missing();const expires=store.clock()+60000,signature=createHmac('sha256',store.signingKey).update(`admin-profile:${req.identity.userId}:${req.params.id}:${profile?.photo?.updatedAt}:${expires}`).digest('hex');res.json({user:{...users.items[0],profileImageUrl:profile?.photo?`/api/admin/users/${req.params.id}/photo?expires=${expires}&signature=${signature}`:null},analyses:{...analyses,items:analyses.items.map(analysisSummary)},auditId});});
  app.get('/api/admin/users/:id/photo',async(req,res)=>{
    const id=req.params.id,{expires,signature}=req.query;
    if(!isUuid(id)||!await ops.userAllowed(id))throw missing();
    const profile=await store.getProfile(id),photo=profile?.photo;
    if(!photo||typeof signature!=='string'||!Number.isSafeInteger(Number(expires))||Number(expires)<=store.clock()||Number(expires)>store.clock()+60000)throw missing();
    const expected=createHmac('sha256',store.signingKey).update(`admin-profile:${req.identity.userId}:${id}:${photo.updatedAt}:${expires}`).digest('hex');
    if(!/^[0-9a-f]{64}$/.test(signature)||!timingSafeEqual(Buffer.from(expected),Buffer.from(signature)))throw missing();
    const bytes=await store.readProfilePhoto(id,photo.path);
    await ops.audit(req.identity.userId,'user_profile_media',id,'success');
    const current=await store.getProfile(id);
    if(!await ops.userAllowed(id)||current?.photo?.path!==photo.path||current?.photo?.updatedAt!==photo.updatedAt)throw missing();
    res.type('image/webp').send(bytes);
  });
  app.get('/api/admin/analyses/:id',async(req,res)=>{const a=await active(req.params.id);const photos=(a.photos||[]).map(p=>({part:p.part,url:mediaUrl(req,a,p.path),thumbnailUrl:mediaUrl(req,a,p.thumbnailPath)}));const report=a.report?{photos:photos.filter(p=>p.part==='hairline'||a.includeCrown),...pick(a.report,['id','createdAt','expiresAt','scope','roast','score','hairlineScore','crownScore','expectedAge','expectedAgeLabel','age','sections','ruleVersion']),character:{...pick(a.report.character,['status','copy']),...(a.report.character?.status==='ready'&&a.report.character?.path?{url:mediaUrl(req,a,a.report.character.path)}:{})}}:null;const auditId=await ops.audit(req.identity.userId,'analysis_detail',a.id,'success');await active(a.id);res.json({analysis:{...analysisSummary(a),answers:a.answers?pick(a.answers,['age','change','symptoms','trigger','father','fatherAge','maternal','relatives','care','careSince']):null,report,photos},auditId});});
  app.get('/api/admin/media',async(req,res)=>{
    const a=await active(req.query.analysisId);
    const {file,expires,signature}=req.query;const path=file??req.query.path;
    const allowedPaths=[a.report?.character?.path,...(a.photos||[]).flatMap(p=>[p.path,p.thumbnailPath])];
    if(typeof path!=='string'||typeof signature!=='string'||!Number.isSafeInteger(Number(expires))||
      Number(expires)<=store.clock()||Number(expires)>store.clock()+60000||!allowedPaths.includes(path))throw missing();
    const expected=createHmac('sha256',store.signingKey)
      .update(`admin:${req.identity.userId}:${path}:${expires}`).digest('hex');
    if(!/^[0-9a-f]{64}$/.test(signature)||!timingSafeEqual(Buffer.from(expected),Buffer.from(signature)))throw missing();
    const bytes=await store.readObject(path);
    await ops.audit(req.identity.userId,'analysis_media',a.id,'success');
    // Deletion or photo replacement during the fetch must revoke these bytes.
    const current=await active(a.id);
    const currentPaths=[current.report?.character?.path,...(current.photos||[]).flatMap(p=>[p.path,p.thumbnailPath])];
    if(!currentPaths.includes(path))throw missing();
    res.type('image/webp').send(bytes);
  });
  for(const action of ['delete','revoke_share'])app.delete(`/api/admin/analyses/:id${action==='revoke_share'?'/share':''}`,async(req,res)=>{const id=req.params.id;if(!isUuid(id))throw missing();await ops.audit(req.identity.userId,action,id,'started');try{await active(id);if(action==='delete'){await store.modify(id,a=>{if(a.deletedAt)return;a.deletedAt=new Date(store.clock()).toISOString();a.generation++;});await ops.unlink(id);await store.revokeShares(id);}else await store.revokeShares(id);const auditId=await ops.audit(req.identity.userId,action,id,'success');res.status(action==='delete'?202:200).json({status:action==='delete'?'deletion_pending':'revoked',accessBlocked:action==='delete',auditId});}catch(error){await ops.audit(req.identity.userId,action,id,'failed');throw error;}});
  app.get('/api/admin/ai-usage',async(req,res)=>{const window=windowFor(req.query.days,store.clock());res.json({window,...await ops.usage(window),currency:'USD',estimated:true,invoiceConnected:false,demoExcluded:true});});
  app.get('/api/admin/ai-requests',async(req,res)=>{const p=pagination(req.query),window=windowFor(req.query.days,store.clock()),filters={from:window.from,to:window.to};if(req.query.analysisId){if(!isUuid(req.query.analysisId))throw new AppError('INVALID_FILTER','분석 ID를 확인해주세요.');filters.analysisId=req.query.analysisId;}if(req.query.status){if(!['pending','response_received','succeeded','failed','ambiguous'].includes(req.query.status))throw new AppError('INVALID_FILTER','상태 필터를 확인해주세요.');filters.status=req.query.status;}const result=await ops.list('requests',p,filters);res.json({...result,items:result.items.map(requestDto),window});});
  app.get('/api/admin/analytics',async(req,res)=>{const {days}=windowFor(req.query.days,store.clock());const state=await ops.eventStatus();res.json({...await analytics(days),ingestion:{configured:!!config.env.AMPLITUDE_API_KEY&&!config.demo,queryConfigured:!!config.env.AMPLITUDE_API_KEY&&!!config.env.AMPLITUDE_SECRET_KEY&&!config.demo,schemaVersion:'1',...state,oldestPendingAgeSeconds:state.oldestPendingAt?Math.max(0,Math.floor((store.clock()-Date.parse(state.oldestPendingAt))/1000)):null}});});
}
