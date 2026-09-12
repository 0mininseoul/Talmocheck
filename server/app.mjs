import express from 'express';
import multer from 'multer';
import {randomBytes,randomUUID,createHash,createHmac} from 'node:crypto';
import {pathToFileURL,fileURLToPath} from 'node:url';
import path from 'node:path';
import {createServerClient,parseCookieHeader,serializeCookieHeader} from '@supabase/ssr';
import {AppError,validateAnswers,RULE_VERSION} from './domain.mjs';
import {loadConfig,safeNext} from './config.mjs';
import {verifiedIdentity} from './onboarding.mjs';
import {clientAddress} from './runtime-policy.mjs';
import {MemoryStore,SupabaseStore,DAY,assertOwner} from './store.mjs';
import {normalizePhoto} from './images.mjs';
import {createProviders} from './providers.mjs';
import {finalize,startWorker} from './worker.mjs';
import {installAdmin} from './admin.mjs';
import {operations} from './operations.mjs';
import {EVENT_NAMES,SERVER_EVENTS,emitEvent,productEvent,stableEventId} from './telemetry.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const hash=value=>createHash('sha256').update(value).digest('hex');
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function authReturnPath(next,result) {const target=new URL(safeNext(next),'https://local.invalid');target.searchParams.set('auth',['success','cancelled'].includes(result)?result:'failed');return `${target.pathname}${target.search}${target.hash}`;}
export function createApp({config=loadConfig(),store=config.demo?new MemoryStore():new SupabaseStore(config),providers=createProviders(config),authClientFactory=createServerClient,wake=null}={}) {
  const app=express();app.disable('x-powered-by');app.locals.context={store,config,providers};
  // Await wake before ending mutating responses, even partially committed errors.
  // Dispatch failure cannot turn a committed product operation into a retry.
  if(wake)app.use((req,res,next)=>{
    const end=res.end;let ending=false;
    res.end=function(...args){if(ending)return this;ending=true;const notify=req.runtimeWake||(!['GET','HEAD','OPTIONS'].includes(req.method)&&(res.statusCode<400||res.statusCode>=500));
      if(!notify)return end.apply(this,args);
      Promise.resolve().then(()=>wake()).catch(()=>{}).finally(()=>end.apply(this,args));return this;};next();
  });
  const cookieOptions={httpOnly:true,sameSite:'lax',secure:new URL(config.appUrl).protocol==='https:',path:'/',maxAge:30*DAY/1000};
  const cookie=(res,name,value,options={})=>res.append('Set-Cookie',serializeCookieHeader(name,value,{...cookieOptions,...options}));
  app.use((req,res,next)=>{res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'self'; img-src 'self' data: blob: https://*.supabase.co; style-src 'self' 'unsafe-inline'; script-src 'self' https://t1.kakaocdn.net; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://sharer.kakao.com"});if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.headers.origin!==new URL(config.appUrl).origin)return next(new AppError('ORIGIN_REJECTED','요청 출처를 확인하지 못했어요.',403));if(req.headers['sec-fetch-site']==='cross-site'&&req.path.startsWith('/api/'))return next(new AppError('ORIGIN_REJECTED','요청 출처를 확인하지 못했어요.',403));next();});
  app.use(express.json({limit:'32kb'}));
  app.use(async(req,res,next)=>{
    if(!req.path.startsWith('/api/')&&!req.path.startsWith('/auth/'))return next();
    const cookies=parseCookieHeader(req.headers.cookie||'');const values=Object.fromEntries(cookies.map(c=>[c.name,c.value]));let guest=values.hair_guest;
    if(!/^[A-Za-z0-9_-]{43}$/.test(guest||'')){guest=randomBytes(32).toString('base64url');cookie(res,'hair_guest',guest);}
    req.identity={guestHash:hash(guest),userId:null};req.cookieValues=values;await store.guest(req.identity.guestHash);
    if(config.demo){const token=values.hair_demo_session;req.identity.userId=token&&demoSessions.get(token)||null;}
    else {
      req.auth=authClientFactory(config.env.SUPABASE_URL,config.env.SUPABASE_PUBLISHABLE_KEY,{cookieOptions, cookies:{getAll:()=>cookies,setAll:(items,headers)=>{for(const item of items)cookie(res,item.name,item.value,item.options);if(headers)res.set(headers);}}});
      const {data:{user},error}=await req.auth.auth.getUser();
      const trusted=!error?verifiedIdentity(user):verifiedIdentity(null);
      if(trusted.userId){const result=await store.client.from('revoked_accounts').select('user_id').eq('user_id',trusted.userId).maybeSingle();if(result.error)throw new AppError('AUTH_UNAVAILABLE','로그인 상태를 확인하지 못했어요.',503);if(!result.data)req.identity={guestHash:req.identity.guestHash,...trusted};}
    }
    next();
  });
  const demoSessions=new Map();
  const ops=operations(store);
  const track=(req,name,key)=>{req.runtimeWake=true;return productEvent({store,config,identity:req.identity},{name,eventId:stableEventId(name,key)});};
  installAdmin(app,{store,config});
  const own=async req=>{if(!uuid(req.params.id))throw new AppError('NOT_FOUND','결과를 찾을 수 없어요.',404);return assertOwner(await store.get(req.params.id),req.identity,store.clock());};
  const requireUser=req=>{if(!req.identity.userId)throw new AppError('LOGIN_REQUIRED','로그인 후 확인해주세요.',401);return req.identity.userId;};
  const decorate=async(a,loggedIn)=>{
    const photos=await Promise.all(a.photos.filter(p=>p.part==='hairline'||a.includeCrown).map(async p=>({part:p.part,url:await store.signedUrl(p.path,a.expiresAt)})));
    if(!loggedIn)return {id:a.id,status:a.status,createdAt:a.createdAt,expiresAt:a.expiresAt,scope:a.report?.scope||(a.includeCrown?'hairline-crown':'hairline'),photos,roast:a.report?.roast||'',...(a.message?{message:a.message}:{})};
    if(!a.report)return null;
    const {path:characterPath,model,...character}=a.report.character;
    if(character.status==='ready'&&characterPath)character.url=await store.signedUrl(characterPath,a.expiresAt);
    return {...a.report,photos,character};
  };
  app.get('/api/config',(req,res)=>res.json({kakaoJavaScriptKey:config.kakaoJavaScriptKey,demo:config.demo}));
  app.get('/api/session',async(req,res)=>{const loginCompleted=!!req.identity.userId&&req.cookieValues.hair_auth_completed==='1';if(req.cookieValues.hair_auth_completed!==undefined)cookie(res,'hair_auth_completed','',{maxAge:0});if(loginCompleted)await track(req,'login_completed',`${req.identity.userId}:${req.identity.guestHash}:${req.cookieValues.hair_auth_completed}`);res.json({authenticated:!!req.identity.userId,...(loginCompleted?{loginCompleted:true}:{})});});
  app.post('/api/analyses',async(req,res)=>{
    const c=req.body?.consents;if(!c||c.adult!==true||c.terms!==true||c.roast!==true)throw new AppError('CONSENT_REQUIRED','필수 동의를 확인해주세요.');
    const ipKey=createHmac('sha256',config.ipSecret).update(clientAddress(req,config.env)).digest('hex');
    if(!await store.consume([`ip:${ipKey}`],config.ipLimit)||!await store.consume([`owner:${req.identity.userId||req.identity.guestHash}`],config.dailyLimit))throw new AppError('DAILY_LIMIT','오늘은 3회까지 분석할 수 있어요. 내일 다시 만나요.',429);
    const now=store.clock();const a={id:randomUUID(),guestHash:req.identity.userId?null:req.identity.guestHash,userId:req.identity.userId,createdAt:new Date(now).toISOString(),expiresAt:new Date(now+30*DAY).toISOString(),consents:{adult:true,terms:true,roast:true,at:new Date(now).toISOString()},photos:[],answers:null,answerVersion:0,generation:0,characterAttempt:0,sealed:false,includeCrown:false,status:'collecting',observation:null,report:null,deletedAt:null,demo:config.demo,ruleVersion:RULE_VERSION};await store.insert(a);await track(req,'consent_completed',a.id);await track(req,'analysis_started',a.id);res.status(201).json({id:a.id});
  });
  const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:10*1024*1024,files:1,fields:1,parts:3,fieldSize:32}}).single('file');
  app.post('/api/analyses/:id/photos',async(req,res,next)=>{await own(req);next();},upload,async(req,res)=>{
    const initial=await own(req);const part=req.body?.part;if(!['hairline','crown'].includes(part)||!req.file)throw new AppError('PHOTO_REQUIRED','촬영 부위와 사진을 확인해주세요.');
    const image=await normalizePhoto(req.file.buffer,req.file.mimetype);const now=store.clock();const expiresAt=new Date(now+30*DAY).toISOString(),path=`${initial.id}/${part}-${randomUUID()}.webp`,thumbnailPath=path.replace('.webp','-thumb.webp');
    let previous=[];
    try {await store.putObject(initial.id,path,image.bytes,expiresAt);await store.putObject(initial.id,thumbnailPath,image.thumbnail,expiresAt);await store.modify(initial.id,(a)=>{assertOwner(a,req.identity,store.clock());previous=a.photos.filter(p=>p.part===part).flatMap(p=>[p.path,p.thumbnailPath]);a.photos=a.photos.filter(p=>p.part!==part);a.photos.push({part,path,thumbnailPath,hash:image.hash,width:image.width,height:image.height,bytes:image.bytes.length,uploadedAt:new Date(now).toISOString(),expiresAt});a.expiresAt=new Date(Math.min(Date.parse(a.expiresAt),...a.photos.map(p=>Date.parse(p.expiresAt)))).toISOString();a.generation++;a.sealed=false;a.observation=null;a.report=null;a.status='collecting';a.characterAttempt=0;});}catch(e){await store.removeObjects([path,thumbnailPath]);throw e;}
    await store.removeObjects(previous);await track(req,'photo_uploaded',path);res.status(201).json({part});
  });
  app.post('/api/analyses/:id/seal',async(req,res)=>{
    await own(req);if(typeof req.body?.includeCrown!=='boolean')throw new AppError('INVALID_SCOPE','정수리 포함 여부를 확인해주세요.');
    const initial=await own(req);const cacheKey=hash(JSON.stringify(initial.photos.filter(p=>p.part==='hairline'||req.body.includeCrown).map(p=>[p.part,p.hash]).sort())+RULE_VERSION);const cached=await store.cached(req.identity,cacheKey,providers.model);
    const a=await store.modify(req.params.id,(current,jobs)=>{
      assertOwner(current,req.identity,store.clock());const include=req.body.includeCrown;
      if(!current.photos.some(p=>p.part==='hairline')||include&&!current.photos.some(p=>p.part==='crown'))throw new AppError('PHOTO_REQUIRED','필요한 사진을 먼저 올려주세요.');
      if(current.sealed&&current.includeCrown===include)return;
      if(current.sealed&&current.includeCrown&&!include&&current.observation?.hairline.valid){current.generation++;current.includeCrown=false;current.observation.crown=null;current.report=null;finalize(current,jobs);return;}
      current.generation++;current.sealed=true;current.includeCrown=include;current.observation=null;current.report=null;current.status='analyzing';current.cacheKey=hash(JSON.stringify(current.photos.filter(p=>p.part==='hairline'||include).map(p=>[p.part,p.hash]).sort())+RULE_VERSION);if(current.cacheKey===cacheKey&&cached?.observation){current.observation=structuredClone(cached.observation);current.cachedObservation=structuredClone(cached.observation);current.cachedObservationKey=current.cacheKey;current.cachedExpiresAt=cached.expiresAt;current.modelVersion=cached.modelVersion;current.expiresAt=new Date(Math.min(Date.parse(current.expiresAt),Date.parse(cached.expiresAt))).toISOString();finalize(current,jobs);}else jobs.push({kind:'analysis',version:String(current.generation)});
    });await track(req,'analysis_sealed',`${a.id}:${a.generation}`);res.json({id:a.id,status:a.status});
  });
  app.put('/api/analyses/:id/answers',async(req,res)=>{
    await own(req);const answers=validateAnswers(req.body?.answers);
    const a=await store.modify(req.params.id,(current,jobs)=>{assertOwner(current,req.identity,store.clock());if(JSON.stringify(current.answers)===JSON.stringify(answers))return;current.answers=answers;current.answerVersion++;current.characterAttempt=0;current.report=null;finalize(current,jobs);});await track(req,'answers_completed',`${a.id}:${a.answerVersion}`);res.json({id:a.id,status:a.status});
  });
  app.get('/api/analyses/:id',async(req,res)=>{const a=await own(req);res.json({status:a.status,...(req.identity.userId?{report:await decorate(a,true)}:{teaser:await decorate(a,false)}),...(a.message?{message:a.message}:{})});});
  app.post('/api/analyses/:id/character/retry',async(req,res)=>{requireUser(req);await own(req);const a=await store.modify(req.params.id,(current,jobs)=>{assertOwner(current,req.identity,store.clock());if(current.report?.character.status!=='failed'||current.report.score===null)throw new AppError('RETRY_UNAVAILABLE','현재 다시 생성할 수 없어요.',409);if((current.characterAttempt||0)>=1)throw new AppError('RETRY_LIMIT','다시 생성은 한 번까지 가능해요.',429);current.characterAttempt++;current.report.character.status='pending';jobs.push({kind:'character',version:`${current.generation}.${current.answerVersion}.${current.characterAttempt}`});});res.status(202).json({status:a.report.character.status});});
  app.delete('/api/analyses/:id',async(req,res)=>{await own(req);await store.modify(req.params.id,a=>{assertOwner(a,req.identity,store.clock());a.deletedAt=new Date(store.clock()).toISOString();a.generation++;});await ops.unlink(req.params.id);await track(req,'analysis_deleted',req.params.id);res.sendStatus(204);});
  app.get('/api/records',async(req,res)=>{const rows=await store.records(requireUser(req));res.json({records:await Promise.all(rows.map(async a=>({id:a.id,createdAt:a.createdAt,expiresAt:a.expiresAt,scope:a.report.scope,score:a.report.score,hairlineScore:a.report.hairlineScore,crownScore:a.report.crownScore,thumbnailUrl:await store.signedUrl(a.photos.find(p=>p.part==='hairline').thumbnailPath,a.expiresAt),ruleVersion:a.report.ruleVersion,note:a.note||null})))});});
  app.patch('/api/analyses/:id/note',async(req,res)=>{requireUser(req);await own(req);if(!['start','ongoing','stopped','haircut','other',null].includes(req.body?.note))throw new AppError('INVALID_NOTE','기록 메모를 선택해주세요.');await store.modify(req.params.id,a=>{assertOwner(a,req.identity,store.clock());a.note=req.body.note;});res.sendStatus(204);});
  app.get('/api/analyses/:id/answers',async(req,res)=>{requireUser(req);const a=await own(req);res.json({answers:a.answers});});
  app.get('/api/analyses/:id/export',async(req,res)=>{requireUser(req);const a=await own(req);res.set('Content-Disposition',`attachment; filename="hair-report-${a.id}.json"`).json({report:await decorate(a,true),answers:a.answers,note:a.note||null});});
  app.delete('/api/analyses/:id/share',async(req,res)=>{await own(req);await store.revokeShares(req.params.id);res.sendStatus(204);});
  app.get('/api/media',async(req,res)=>{const {path:mediaPath,expires,signature}=req.query;if(typeof mediaPath!=='string')throw new AppError('NOT_FOUND','파일을 찾을 수 없어요.',404);const id=mediaPath.split('/')[0];if(!uuid(id))throw new AppError('NOT_FOUND','파일을 찾을 수 없어요.',404);const a=assertOwner(await store.get(id),req.identity,store.clock());const isPhoto=a.photos.some(p=>[p.path,p.thumbnailPath].includes(mediaPath));const isCharacter=a.report?.character.path===mediaPath;if(!isPhoto&&(!isCharacter||!req.identity.userId))throw new AppError('NOT_FOUND','파일을 찾을 수 없어요.',404);res.type('image/webp').send(await store.verifyMedia(mediaPath,expires,signature));});
  app.post('/api/analyses/:id/share',async(req,res)=>{const a=await own(req);if(!a.report)throw new AppError('NOT_READY','결과가 준비되면 공유할 수 있어요.',409);const token=randomBytes(24).toString('base64url');const title=req.identity.userId&&a.report.expectedAge!==null?`예상 대머리 나이 ${a.report.expectedAgeLabel}`:'탈모 판독기';const description=a.report.roast;const share=await store.addShare({token,analysisId:a.id,audience:req.identity.userId?'full':'guest',expiresAt:a.expiresAt,title,description});await track(req,'share_created',share.token);res.json({url:`${new URL(config.appUrl).origin}/s/${share.token}`,title,description,imageUrl:`${new URL(config.appUrl).origin}/og-brand.png`});});
  app.get('/s/:token',async(req,res)=>{const share=/^[A-Za-z0-9_-]{32}$/.test(req.params.token)?await store.getShare(req.params.token):null;if(!share)return res.status(410).type('html').send('<!doctype html><html lang="ko"><meta charset="utf-8"><title>공유 기간 만료</title><p>보관기간이 끝났거나 삭제된 공유예요.</p><a href="/">내 머리 확인하기</a></html>');res.type('html').send(`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(share.title)}</title><meta property="og:title" content="${escape(share.title)}"><meta property="og:description" content="${escape(share.description)}"><meta property="og:image" content="${escape(new URL(config.appUrl).origin)}/og-brand.png"><body><h1>${escape(share.title)}</h1><p>${escape(share.description)}</p><p>친구가 이 말 듣고 너도 해보래.</p><a href="/">내 머리도 확인하기</a><small>사진 기반 재미용 결과 · 의학적 진단·예측이 아니에요.</small></body></html>`);});
  app.get('/og-brand.png',(_req,res)=>res.type('image/png').sendFile(path.join(root,'server/assets/og-brand.png')));
  app.post('/api/analyses/:id/feedback',async(req,res)=>{await own(req);if(typeof req.body?.helpful!=='boolean')throw new AppError('INVALID_FEEDBACK','도움 여부를 선택해주세요.');await store.modify(req.params.id,a=>{assertOwner(a,req.identity,store.clock());a.feedback=req.body.helpful;});await track(req,'feedback_submitted',`${req.params.id}:${req.body.helpful}`);res.sendStatus(204);});
  app.post('/api/events',async(req,res)=>{const {name,eventId,analysisId,properties}=req.body||{};if(!EVENT_NAMES.has(name)||!uuid(eventId)||analysisId&&!uuid(analysisId))throw new AppError('INVALID_EVENT','이벤트 형식을 확인해주세요.');if(!await store.consume([`events:${req.identity.userId||req.identity.guestHash}`],300))throw new AppError('EVENT_LIMIT','요청이 너무 많아요.',429);if(SERVER_EVENTS.has(name)||name==='login_completed')return res.sendStatus(204);if(analysisId)assertOwner(await store.get(analysisId),req.identity,store.clock());await emitEvent({store,config,identity:req.identity},{name,eventId,properties});res.sendStatus(204);});
  app.get('/auth/kakao',async(req,res)=>{const next=safeNext(req.query.next);if(req.headers['sec-fetch-site']==='cross-site')throw new AppError('ORIGIN_REJECTED','요청 출처를 확인하지 못했어요.',403);cookie(res,'hair_auth_completed','',{maxAge:0});cookie(res,'hair_auth_next',next,{maxAge:600});if(config.demo){const userId=req.identity.userId||randomUUID(),token=randomBytes(32).toString('base64url');demoSessions.set(token,userId);await ops.addDemoUser(userId);await store.claimGuest(req.identity.guestHash,userId);cookie(res,'hair_demo_session',token);cookie(res,'hair_auth_next','',{maxAge:0});cookie(res,'hair_auth_completed','1',{maxAge:120});return res.redirect(authReturnPath(next,'success'));}let response;try{response=await req.auth.auth.signInWithOAuth({provider:'kakao',options:{redirectTo:`${new URL(config.appUrl).origin}/auth/callback`,skipBrowserRedirect:true}});}catch{}if(response?.error||!response?.data?.url){cookie(res,'hair_auth_next','',{maxAge:0});return res.redirect(authReturnPath(next,'failed'));}res.redirect(response.data.url);});
  app.get('/auth/callback',async(req,res)=>{const next=safeNext(req.cookieValues.hair_auth_next);cookie(res,'hair_auth_next','',{maxAge:0});cookie(res,'hair_auth_completed','',{maxAge:0});const cancelled=req.query.error==='access_denied';if(req.query.error||typeof req.query.code!=='string'||req.query.code.length>4096)return res.redirect(authReturnPath(next,cancelled?'cancelled':'failed'));if(config.demo)return res.redirect(authReturnPath(next,'failed'));let exchange;try{exchange=await req.auth.auth.exchangeCodeForSession(req.query.code);}catch{}if(exchange?.error||!exchange?.data?.user)return res.redirect(authReturnPath(next,'failed'));let verified;try{verified=await req.auth.auth.getUser();}catch{}const user=verified?.data?.user;if(verified?.error||!user)return res.redirect(authReturnPath(next,'failed'));await store.claimGuest(req.identity.guestHash,user.id);cookie(res,'hair_auth_completed','1',{maxAge:120});res.redirect(authReturnPath(next,'success'));});
  app.post('/auth/logout',async(req,res)=>{if(config.demo){demoSessions.delete(req.cookieValues.hair_demo_session);cookie(res,'hair_demo_session','',{maxAge:0});}else {const {error}=await req.auth.auth.signOut();if(error)throw new AppError('LOGOUT_FAILED','로그아웃을 완료하지 못했어요.',503);}cookie(res,'hair_guest','',{maxAge:0});res.sendStatus(204);});
  app.delete('/api/account',async(req,res)=>{const userId=requireUser(req);await store.deleteAccount(userId);await ops.unlink(null,userId);if(config.demo){for(const [token,id] of demoSessions)if(id===userId)demoSessions.delete(token);cookie(res,'hair_demo_session','',{maxAge:0});}else{await req.auth.auth.signOut({scope:'global'});const {error}=await store.client.auth.admin.deleteUser(userId);if(error)throw new AppError('ACCOUNT_DELETE_PENDING','접근은 차단했어요. 계정 삭제 처리를 확인해주세요.',503);}cookie(res,'hair_guest','',{maxAge:0});res.sendStatus(204);});
  app.use('/api',(_req,_res,next)=>next(new AppError('NOT_FOUND','요청을 찾을 수 없어요.',404)));
  app.use(express.static(path.join(root,'public'),{index:'index.html',maxAge:0}));
  app.get('/admin',(_req,res)=>res.sendFile(path.join(root,'public/admin.html')));
  app.get(['/', '/capture','/questions','/analyzing','/result/:id','/records'],(_req,res)=>res.sendFile(path.join(root,'public/index.html')));
  app.use((error,req,res,_next)=>{if(res.headersSent)return;const uploadError=error instanceof multer.MulterError;const status=error.status|| (uploadError?413:500);const code=error instanceof AppError?error.code:uploadError?'UPLOAD_LIMIT':status===413?'REQUEST_TOO_LARGE':status===400?'INVALID_REQUEST':'INTERNAL_ERROR';const message=error instanceof AppError?error.message:uploadError?'사진은 한 장당 10MB 이하로 올려주세요.':status===413?'요청 크기가 너무 커요.':status===400?'요청 형식을 확인해주세요.':'요청을 처리하지 못했어요. 잠시 뒤 다시 시도해주세요.';res.status(status>=400&&status<=599?status:500).json({error:{code,message}});});
  return app;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{const config=loadConfig();const app=createApp({config});const server=app.listen(config.port,()=>console.log(`Hair diagnostic ${config.demo?'DEMO fixture':'server'} listening on ${config.appUrl}`));const controller=new AbortController();if(config.demo)startWorker(app.locals.context,{signal:controller.signal,intervalMs:250});const stop=()=>{controller.abort();server.close();};process.on('SIGTERM',stop);process.on('SIGINT',stop);}catch(error){console.error(error.message);process.exitCode=1;}}
