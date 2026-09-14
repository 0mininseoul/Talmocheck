import express from 'express';
import {readKakaoProfile} from './kakao-profile.mjs';
import {qaToken,qaExpiry} from './qa-access.mjs';
import multer from 'multer';
import {randomBytes,randomUUID,createHash,createHmac} from 'node:crypto';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {createServerClient,parseCookieHeader,serializeCookieHeader} from '@supabase/ssr';
import {AppError,validateAnswers,RULE_VERSION} from './domain.mjs';
import {loadConfig,safeNext} from './config.mjs';
import {validateOnboarding,verifiedIdentity,verifiedKakaoProviderId,unlinkKakaoAccount} from './onboarding.mjs';
import {clientAddress} from './runtime-policy.mjs';
import {MemoryStore,SupabaseStore,DAY,assertOwner} from './store.mjs';
import {normalizePhoto} from './images.mjs';
import {createProviders} from './providers.mjs';
import {finalize,startWorker} from './worker.mjs';
import {installAdmin,isAdmin,isGoogleOAuthAdmin} from './admin.mjs';
import {operations} from './operations.mjs';
import {EVENT_NAMES,SERVER_EVENTS,emitEvent,productEvent,stableEventId} from './telemetry.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const hash=value=>createHash('sha256').update(value).digest('hex');
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function authReturnPath(next,result) {const target=new URL(safeNext(next),'https://local.invalid');target.searchParams.set('auth',['success','cancelled'].includes(result)?result:'failed');return `${target.pathname}${target.search}${target.hash}`;}
export const TERMS_VERSION='2026-09-13',PRIVACY_VERSION='2026-09-13';
const PROFILE_DRAFT_FIELDS=['nickname','email','name','gender','birthyear','phoneNumber','profileImageSource'];
const ONBOARDING_INPUT_FIELDS=new Set(['name','gender','birthyear','phoneNumber','termsAccepted','privacyAccepted']);
export function createApp({config=loadConfig(),store=config.demo?new MemoryStore():new SupabaseStore(config),providers=createProviders(config),authClientFactory=createServerClient,wake=null,fetchImpl=fetch}={}) {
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
  const intentCookie=(res,name,value,options={})=>cookie(res,name,value,{secure:true,maxAge:600,...options});
  const clearIntent=res=>intentCookie(res,'hair_auth_intent','',{maxAge:0});
  app.use((req,res,next)=>{res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','X-Frame-Options':req.path==='/admin-report.html'?'SAMEORIGIN':'DENY','Content-Security-Policy':"default-src 'self'; img-src 'self' data: blob: https://*.supabase.co; style-src 'self' 'unsafe-inline'; script-src 'self' https://t1.kakaocdn.net; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://sharer.kakao.com".replace("frame-ancestors 'none'",req.path==='/admin-report.html'?"frame-ancestors 'self'":"frame-ancestors 'none'")});if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.headers.origin!==new URL(config.appUrl).origin)return next(new AppError('ORIGIN_REJECTED','요청 출처를 확인하지 못했어요.',403));if(req.headers['sec-fetch-site']==='cross-site'&&req.path.startsWith('/api/'))return next(new AppError('ORIGIN_REJECTED','요청 출처를 확인하지 못했어요.',403));next();});
  app.use(express.json({limit:'32kb'}));
  app.use(async(req,res,next)=>{
    if(!req.path.startsWith('/api/')&&!req.path.startsWith('/auth/'))return next();
    const cookies=parseCookieHeader(req.headers.cookie||'');const values=Object.fromEntries(cookies.map(c=>[c.name,c.value]));let guest=values.hair_guest;
    if(!/^[A-Za-z0-9_-]{43}$/.test(guest||'')){guest=randomBytes(32).toString('base64url');cookie(res,'hair_guest',guest);}
    req.identity={guestHash:hash(guest),userId:null};req.cookieValues=values;await store.guest(req.identity.guestHash);
    if(config.demo){const token=values.hair_demo_session,session=token&&demoSessions.get(token);if(session)req.identity={guestHash:req.identity.guestHash,...session};}
    else {
      const authCookies=new Map(),setAuthCookies=(items,headers)=>{for(const item of items){authCookies.set(item.name,item.options||{});cookie(res,item.name,item.value,item.options);}if(headers)res.set(headers);};
      req.clearAuthCookies=()=>setAuthCookies([...authCookies].map(([name,options])=>({name,value:'',options:{...options,maxAge:0}})));
      req.auth=authClientFactory(config.env.SUPABASE_URL,config.env.SUPABASE_PUBLISHABLE_KEY,{cookieOptions, cookies:{getAll:()=>cookies,setAll:setAuthCookies}});
      const {data:{user},error}=await req.auth.auth.getUser();
      const trusted=!error?verifiedIdentity(user):verifiedIdentity(null);if(trusted.providers.includes('kakao'))trusted.kakaoProviderId=verifiedKakaoProviderId(user);
      if(trusted.userId){const result=await store.client.from('revoked_accounts').select('user_id').eq('user_id',trusted.userId).maybeSingle();if(result.error)throw new AppError('AUTH_UNAVAILABLE','로그인 상태를 확인하지 못했어요.',503);if(!result.data)req.identity={guestHash:req.identity.guestHash,...trusted};}
    }
    req.profile=req.identity.userId&&req.identity.providers?.includes('kakao')?await store.getProfile(req.identity.userId):null;
    req.onboardingComplete=!!(req.profile?.completedAt&&req.profile?.photo);
    req.qaAccess=!req.identity.userId&&!!qaExpiry(config.env.QA_TEST_SECRET,values.hair_qa,req.identity.guestHash,store.clock());
    next();
  });
  const demoSessions=new Map();
  const ops=operations(store);
  const track=(req,name,key)=>{req.runtimeWake=true;return productEvent({store,config,identity:req.identity},{name,eventId:stableEventId(name,key)});};
  installAdmin(app,{store,config});
  const own=async req=>{if(!uuid(req.params.id))throw new AppError('NOT_FOUND','결과를 찾을 수 없어요.',404);return assertOwner(await store.get(req.params.id),req.identity,store.clock());};
  const requireUser=req=>{if(!req.identity.userId)throw new AppError('LOGIN_REQUIRED','로그인 후 확인해주세요.',401);return req.identity.userId;};
  const requireKakao=req=>{const userId=requireUser(req);if(!req.identity.providers?.includes('kakao'))throw new AppError('MEMBER_REQUIRED','카카오 회원 로그인이 필요해요.',403);return userId;};
  const requireComplete=req=>{const userId=requireKakao(req);if(!req.onboardingComplete)throw new AppError('ONBOARDING_REQUIRED','회원 정보를 먼저 완성해주세요.',403);return userId;};
  const decorate=async(a,loggedIn)=>{
    const photos=await Promise.all(a.photos.filter(p=>p.part==='hairline'||a.includeCrown).map(async p=>({part:p.part,url:await store.signedUrl(p.path,a.expiresAt)})));
    if(!loggedIn)return {id:a.id,status:a.status,createdAt:a.createdAt,expiresAt:a.expiresAt,scope:a.report?.scope||(a.includeCrown?'hairline-crown':'hairline'),photos,roast:a.report?.roast||'',...(a.message?{message:a.message}:{})};
    if(!a.report)return null;
    const {path:characterPath,model,...character}=a.report.character;
    if(character.status==='ready'&&characterPath)character.url=await store.signedUrl(characterPath,a.expiresAt);
    return {...a.report,photos,character};
  };
  app.post('/api/qa/access',(req,res)=>{
    const expires=qaExpiry(config.env.QA_TEST_SECRET,req.body?.token,'entry',store.clock());
    if(!expires)throw new AppError('QA_EXPIRED','테스트 링크가 만료되었거나 유효하지 않아요.',403);
    cookie(res,'hair_qa',qaToken(config.env.QA_TEST_SECRET,expires,req.identity.guestHash),{maxAge:Math.floor((expires-store.clock())/1000)});
    res.json({enabled:true});
  });
  app.get('/api/config',(req,res)=>res.json({kakaoJavaScriptKey:config.kakaoJavaScriptKey,demo:config.demo}));
  app.get('/api/session',async(req,res)=>{const loginCompleted=!!req.identity.userId&&req.cookieValues.hair_auth_completed==='1';if(req.cookieValues.hair_auth_completed!==undefined)cookie(res,'hair_auth_completed','',{maxAge:0});if(loginCompleted)await track(req,'login_completed',`${req.identity.userId}:${req.identity.guestHash}:${req.cookieValues.hair_auth_completed}`);res.json({authenticated:!!req.identity.userId,onboardingComplete:req.onboardingComplete,admin:isAdmin(req.identity,config),...(req.qaAccess?{qaAccess:true}:{}),...(loginCompleted?{loginCompleted:true}:{})});});
  const onboardingDto=(profile,next)=>({draft:Object.fromEntries(PROFILE_DRAFT_FIELDS.filter(key=>profile?.document?.[key]!==undefined).map(key=>[key,profile.document[key]])),complete:!!(profile?.completedAt&&profile?.photo),photoAvailable:!!profile?.photo,next:safeNext(next)});
  app.get('/api/profile/onboarding',async(req,res)=>{const userId=requireKakao(req),profile=await store.getProfile(userId);res.json(onboardingDto(profile,req.query.next));});
  app.post('/api/profile/onboarding',async(req,res)=>{if(config.kakaoAutoOnboarding)throw new AppError('PROFILE_MANAGED_BY_KAKAO','카카오에 다시 로그인하면 회원 정보가 자동으로 반영돼요.',409);const userId=requireKakao(req),next=safeNext(req.query.next),input=req.body;if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!ONBOARDING_INPUT_FIELDS.has(key)))throw new AppError('INVALID_ONBOARDING','회원 정보를 확인해주세요.');const before=await store.getProfile(userId);if(!before?.photo)throw new AppError('PROFILE_PHOTO_REQUIRED','프로필 사진을 먼저 올려주세요.',409);const document=validateOnboarding({...input,nickname:before.document?.nickname,email:before.document?.email,profileImageSource:before.document?.profileImageSource},{now:store.clock()});const profile=await store.saveProfile(userId,{...document,termsVersion:TERMS_VERSION,privacyVersion:PRIVACY_VERSION});await store.claimGuest(req.identity.guestHash,userId);cookie(res,'hair_auth_completed','1',{maxAge:120});res.json({complete:!!profile.completedAt,next});});
  app.get('/api/profile/photo',async(req,res)=>{const userId=requireKakao(req),profile=await store.getProfile(userId);if(!profile?.photo)throw new AppError('NOT_FOUND','프로필 사진을 찾을 수 없어요.',404);const bytes=await store.readProfilePhoto(userId,profile.photo.path),current=await store.getProfile(userId);if(current?.photo?.path!==profile.photo.path)throw new AppError('NOT_FOUND','프로필 사진을 찾을 수 없어요.',404);res.type('image/webp').send(bytes);});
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
  app.get('/api/analyses/:id',async(req,res)=>{const a=await own(req);res.json({status:a.status,...(req.onboardingComplete?{report:await decorate(a,true)}:{teaser:await decorate(a,false),...(req.qaAccess?{report:await decorate(a,true),qaAccess:true}:{})}),...(a.message?{message:a.message}:{})});});
  app.post('/api/analyses/:id/character/retry',async(req,res)=>{if(!req.qaAccess)requireComplete(req);await own(req);const a=await store.modify(req.params.id,(current,jobs)=>{assertOwner(current,req.identity,store.clock());if(current.report?.character.status!=='failed'||current.report.score===null)throw new AppError('RETRY_UNAVAILABLE','현재 다시 생성할 수 없어요.',409);if((current.characterAttempt||0)>=1)throw new AppError('RETRY_LIMIT','다시 생성은 한 번까지 가능해요.',429);current.characterAttempt++;current.report.character.status='pending';jobs.push({kind:'character',version:`${current.generation}.${current.answerVersion}.${current.characterAttempt}`});});res.status(202).json({status:a.report.character.status});});
  app.delete('/api/analyses/:id',async(req,res)=>{await own(req);await store.modify(req.params.id,a=>{assertOwner(a,req.identity,store.clock());a.deletedAt=new Date(store.clock()).toISOString();a.generation++;});await ops.unlink(req.params.id);await track(req,'analysis_deleted',req.params.id);res.sendStatus(204);});
  app.get('/api/records',async(req,res)=>{const rows=await store.records(requireComplete(req));res.json({records:await Promise.all(rows.map(async a=>({id:a.id,createdAt:a.createdAt,expiresAt:a.expiresAt,scope:a.report.scope,score:a.report.score,hairlineScore:a.report.hairlineScore,crownScore:a.report.crownScore,thumbnailUrl:await store.signedUrl(a.photos.find(p=>p.part==='hairline').thumbnailPath,a.expiresAt),ruleVersion:a.report.ruleVersion,note:a.note||null})))});});
  app.patch('/api/analyses/:id/note',async(req,res)=>{requireComplete(req);await own(req);if(!['start','ongoing','stopped','haircut','other',null].includes(req.body?.note))throw new AppError('INVALID_NOTE','기록 메모를 선택해주세요.');await store.modify(req.params.id,a=>{assertOwner(a,req.identity,store.clock());a.note=req.body.note;});res.sendStatus(204);});
  app.get('/api/analyses/:id/answers',async(req,res)=>{requireComplete(req);const a=await own(req);res.json({answers:a.answers});});
  app.get('/api/analyses/:id/export',async(req,res)=>{requireComplete(req);const a=await own(req);res.set('Content-Disposition',`attachment; filename="hair-report-${a.id}.json"`).json({report:await decorate(a,true),answers:a.answers,note:a.note||null});});
  app.delete('/api/analyses/:id/share',async(req,res)=>{if(req.identity.userId)requireComplete(req);await own(req);await store.revokeShares(req.params.id);res.sendStatus(204);});
  app.get('/api/media',async(req,res)=>{const {file,expires,signature}=req.query;const mediaPath=file??req.query.path;if(typeof mediaPath!=='string')throw new AppError('NOT_FOUND','파일을 찾을 수 없어요.',404);const id=mediaPath.split('/')[0];if(!uuid(id))throw new AppError('NOT_FOUND','파일을 찾을 수 없어요.',404);const a=assertOwner(await store.get(id),req.identity,store.clock());const isPhoto=a.photos.some(p=>[p.path,p.thumbnailPath].includes(mediaPath));const isCharacter=a.report?.character.path===mediaPath;if(!isPhoto&&(!isCharacter||!(req.onboardingComplete||req.qaAccess)))throw new AppError('NOT_FOUND','파일을 찾을 수 없어요.',404);res.type('image/webp').send(await store.verifyMedia(mediaPath,expires,signature));});
  app.post('/api/analyses/:id/share',async(req,res)=>{const a=await own(req);if(!a.report)throw new AppError('NOT_READY','결과가 준비되면 공유할 수 있어요.',409);const full=req.onboardingComplete,token=randomBytes(24).toString('base64url');const title=full&&a.report.expectedAge!==null?`예상 대머리 나이 ${a.report.expectedAgeLabel}`:'탈모 판독기';const description=a.report.roast;const share=await store.addShare({token,analysisId:a.id,audience:full?'full':'guest',expiresAt:a.expiresAt,title,description});await track(req,'share_created',share.token);res.json({url:`${new URL(config.appUrl).origin}/s/${share.token}`,title,description,imageUrl:`${new URL(config.appUrl).origin}/og-brand.png`});});
  app.get('/s/:token',async(req,res)=>{const share=/^[A-Za-z0-9_-]{32}$/.test(req.params.token)?await store.getShare(req.params.token):null;if(!share)return res.status(410).type('html').send('<!doctype html><html lang="ko"><meta charset="utf-8"><title>공유 기간 만료</title><p>보관기간이 끝났거나 삭제된 공유예요.</p><a href="/">내 머리 확인하기</a></html>');res.type('html').send(`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(share.title)}</title><meta property="og:title" content="${escape(share.title)}"><meta property="og:description" content="${escape(share.description)}"><meta property="og:image" content="${escape(new URL(config.appUrl).origin)}/og-brand.png"><body><h1>${escape(share.title)}</h1><p>${escape(share.description)}</p><p>친구가 이 말 듣고 너도 해보래.</p><a href="/">내 머리도 확인하기</a><small>사진 기반 재미용 결과 · 의학적 진단·예측이 아니에요.</small></body></html>`);});
  app.get('/og-brand.png',(_req,res)=>res.type('image/png').sendFile(path.join(root,'server/assets/og-brand.png')));
  app.post('/api/analyses/:id/feedback',async(req,res)=>{await own(req);if(typeof req.body?.helpful!=='boolean')throw new AppError('INVALID_FEEDBACK','도움 여부를 선택해주세요.');await store.modify(req.params.id,a=>{assertOwner(a,req.identity,store.clock());a.feedback=req.body.helpful;});await track(req,'feedback_submitted',`${req.params.id}:${req.body.helpful}`);res.sendStatus(204);});
  app.post('/api/events',async(req,res)=>{const {name,eventId,analysisId,properties}=req.body||{};if(!EVENT_NAMES.has(name)||!uuid(eventId)||analysisId&&!uuid(analysisId))throw new AppError('INVALID_EVENT','이벤트 형식을 확인해주세요.');if(!await store.consume([`events:${req.identity.userId||req.identity.guestHash}`],300))throw new AppError('EVENT_LIMIT','요청이 너무 많아요.',429);if(SERVER_EVENTS.has(name)||name==='login_completed')return res.sendStatus(204);if(analysisId)assertOwner(await store.get(analysisId),req.identity,store.clock());await emitEvent({store,config,identity:req.identity},{name,eventId,properties});res.sendStatus(204);});
  const oauthStart=async(provider,req,res)=>{const next=provider==='google'?'/admin':safeNext(req.query.next);if(req.headers['sec-fetch-site']==='cross-site')throw new AppError('ORIGIN_REJECTED','요청 출처를 확인하지 못했어요.',403);cookie(res,'hair_auth_completed','',{maxAge:0});if(config.demo&&provider==='kakao'){const userId=req.identity.userId||randomUUID(),token=randomBytes(32).toString('base64url'),email='member@example.com',identity={userId,email,emailVerified:true,providers:['kakao']};demoSessions.set(token,identity);await ops.addDemoUser(userId);if(!await store.getProfile(userId))await store.saveProfile(userId,{nickname:'체험회원',email,profileImageSource:'kakao'});if(!(await store.getProfile(userId))?.photo)await store.replaceProfilePhoto(userId,await readFile(path.join(root,'server/assets/og-brand.png')));cookie(res,'hair_demo_session',token);clearIntent(res);return res.redirect(`/signup?next=${encodeURIComponent(next)}`);}if(config.demo){clearIntent(res);return res.redirect('/admin?auth=failed');}const intent=await store.createOAuthIntent({provider,next,guestHash:req.identity.guestHash});intentCookie(res,'hair_auth_intent',intent.id);const options={redirectTo:`${new URL(config.appUrl).origin}/auth/callback`,skipBrowserRedirect:true};if(provider==='kakao'&&config.kakaoOauthScopes.length)options.scopes=config.kakaoOauthScopes.join(' ');if(provider==='google')options.queryParams={login_hint:'tnsb5373@gmail.com'};let response;try{response=await req.auth.auth.signInWithOAuth({provider,options});}catch{}if(response?.error||!response?.data?.url){await store.consumeOAuthIntent(intent.id,req.identity.guestHash);clearIntent(res);return res.redirect(provider==='google'?'/admin?auth=failed':authReturnPath(next,'failed'));}res.redirect(response.data.url);};
  app.get('/auth/kakao',(req,res)=>oauthStart('kakao',req,res));
  app.get('/auth/google',(req,res)=>oauthStart('google',req,res));
  const providerDraft=(identity,user)=>{const metadata=user?.user_metadata&&typeof user.user_metadata==='object'&&!Array.isArray(user.user_metadata)?user.user_metadata:{},values={nickname:metadata.nickname,email:identity.email,name:metadata.name,gender:metadata.gender,birthyear:metadata.birthyear,phoneNumber:metadata.phone_number,profileImageSource:'kakao'},seed={nickname:'홍길동',email:'member@example.com',name:'홍길동',gender:'male',birthyear:'1990',phoneNumber:'+821012345678',profileImageSource:'kakao',termsAccepted:true,privacyAccepted:true},draft={profileImageSource:'kakao'};for(const [key,value] of Object.entries(values)){if(key==='profileImageSource'||value===undefined||value===null)continue;try{draft[key]=validateOnboarding({...seed,[key]:value},{now:store.clock()})[key];}catch{}}return draft;};
  const importKakaoAvatar=async(userId,user)=>{const metadata=user?.user_metadata&&typeof user.user_metadata==='object'&&!Array.isArray(user.user_metadata)?user.user_metadata:{},value=metadata.avatar_url??metadata.picture;if(typeof value!=='string')return;let url;try{url=new URL(value);}catch{return;}if(url.protocol!=='https:'||url.username||url.password||url.port||!(url.hostname==='kakaocdn.net'||url.hostname.endsWith('.kakaocdn.net')))return;try{const response=await fetchImpl(url,{redirect:'manual',signal:AbortSignal.timeout(3000),headers:{Accept:'image/jpeg,image/png,image/webp,image/heif'}});if(response.status!==200)return;const type=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();if(!['image/jpeg','image/png','image/webp','image/heif'].includes(type))return;const length=Number(response.headers.get('content-length'));if(Number.isFinite(length)&&length>2*1024*1024)return;const chunks=[];let total=0;if(response.body?.getReader){const reader=response.body.getReader();for(;;){const {done,value:chunk}=await reader.read();if(done)break;total+=chunk.byteLength;if(total>2*1024*1024){await reader.cancel();return;}chunks.push(Buffer.from(chunk));}}else{const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length>2*1024*1024)return;chunks.push(bytes);}await store.replaceProfilePhoto(userId,Buffer.concat(chunks));}catch{}};
  const rejectExchangedSession=async(req,res,target)=>{try{await req.auth.auth.signOut({scope:'global'});}catch{}finally{req.clearAuthCookies?.();}return res.redirect(target);};
  app.get('/auth/callback',async(req,res)=>{const intent=await store.consumeOAuthIntent(req.cookieValues.hair_auth_intent,req.identity.guestHash),provider=intent?.provider,rawNext=intent?.next,next=rawNext===safeNext(rawNext)?rawNext:null;clearIntent(res);cookie(res,'hair_auth_completed','',{maxAge:0});if(!['google','kakao'].includes(provider)||!next||provider==='google'&&next!=='/admin')return res.redirect('/?auth=failed');const failure=provider==='google'?'/admin?auth=failed':authReturnPath(next,'failed'),cancelled=provider==='google'?'/admin?auth=cancelled':authReturnPath(next,'cancelled'),denied=provider==='google'?'/admin?auth=denied':'/?auth=denied';if(req.query.error||typeof req.query.code!=='string'||req.query.code.length>4096)return res.redirect(req.query.error==='access_denied'?cancelled:failure);if(config.demo)return res.redirect(failure);let exchange;try{exchange=await req.auth.auth.exchangeCodeForSession(req.query.code);}catch{}if(exchange?.error||!exchange?.data)return res.redirect(failure);let verified;try{verified=await req.auth.auth.getUser();}catch{}const user=verified?.data?.user,identity=verifiedIdentity(user);if(identity.providers.includes('kakao'))identity.kakaoProviderId=verifiedKakaoProviderId(user);if(verified?.error||!identity.userId)return rejectExchangedSession(req,res,failure);if(provider==='google'){if(!isGoogleOAuthAdmin(identity,config))return rejectExchangedSession(req,res,denied);return res.redirect('/admin?auth=success');}if(!identity.providers.includes('kakao'))return rejectExchangedSession(req,res,denied);const existing=await store.getProfile(identity.userId);if(config.kakaoAutoOnboarding){
      try{
        const verifiedProfile=await readKakaoProfile({adminKey:config.kakaoAdminKey,providerId:identity.kakaoProviderId,now:store.clock(),fetchImpl});
        let accepted=existing?.document?.termsAccepted===true&&existing?.document?.privacyAccepted===true;
        const resultId=/^\/result\/([0-9a-f-]{36})$/.exec(new URL(next,'https://local.invalid').pathname)?.[1];
        if(!accepted&&resultId){const a=assertOwner(await store.get(resultId),{guestHash:req.identity.guestHash,userId:identity.userId},store.clock());accepted=a.consents?.terms===true&&a.consents?.adult===true;}
        const document={...verifiedProfile.profile,...(accepted?{termsAccepted:true,privacyAccepted:true,termsVersion:existing?.document?.termsVersion||TERMS_VERSION,privacyVersion:existing?.document?.privacyVersion||PRIVACY_VERSION}:{})};
        await store.saveProfile(identity.userId,document);
        const mirror=await store.client.auth.admin.updateUserById(identity.userId,{user_metadata:{nickname:document.nickname,name:document.name,phone_number:document.phoneNumber,gender:document.gender,birthyear:document.birthyear}});
        if(mirror.error)throw new AppError('PROFILE_SYNC_FAILED','회원 정보를 저장하지 못했어요.',503);
        if(!existing?.photo)await importKakaoAvatar(identity.userId,{user_metadata:{avatar_url:verifiedProfile.avatarUrl}});
        const saved=await store.getProfile(identity.userId);
        if(!accepted)return res.redirect('/?auth=consent_required');
        if(!saved?.photo)throw new AppError('KAKAO_PROFILE_UNAVAILABLE','카카오 프로필 사진을 가져오지 못했어요.',503);
        await store.claimGuest(req.identity.guestHash,identity.userId);cookie(res,'hair_auth_completed','1',{maxAge:120});
        return res.redirect(authReturnPath(next,'success'));
      }catch(error){console.warn(JSON.stringify({event:'kakao_profile_sync_failed',code:error instanceof AppError?error.code:'INTERNAL_ERROR'}));return rejectExchangedSession(req,res,failure);}
    }if(existing?.completedAt&&existing?.photo){await store.claimGuest(req.identity.guestHash,identity.userId);cookie(res,'hair_auth_completed','1',{maxAge:120});return res.redirect(authReturnPath(next,'success'));}if(!existing?.completedAt){const existingDraft=Object.fromEntries(PROFILE_DRAFT_FIELDS.filter(key=>existing?.document?.[key]!==undefined).map(key=>[key,existing.document[key]]));await store.saveProfile(identity.userId,{...providerDraft(identity,user),...existingDraft});}if(!existing?.photo)await importKakaoAvatar(identity.userId,user);return res.redirect(`/signup?next=${encodeURIComponent(next)}`);});
  app.post('/auth/logout',async(req,res)=>{if(config.demo){demoSessions.delete(req.cookieValues.hair_demo_session);cookie(res,'hair_demo_session','',{maxAge:0});}else {const {error}=await req.auth.auth.signOut();if(error)throw new AppError('LOGOUT_FAILED','로그아웃을 완료하지 못했어요.',503);}cookie(res,'hair_guest','',{maxAge:0});res.sendStatus(204);});
  const deleteAccount=async(req,res,userId)=>{if(!config.demo)await unlinkKakaoAccount({adminKey:config.kakaoAdminKey,providerId:req.identity.kakaoProviderId,fetchImpl});await store.deleteAccount(userId);await ops.unlink(null,userId);if(config.demo){for(const [token,identity] of demoSessions)if(identity.userId===userId)demoSessions.delete(token);cookie(res,'hair_demo_session','',{maxAge:0});}else{await req.auth.auth.signOut({scope:'global'});const {error}=await store.client.auth.admin.deleteUser(userId);if(error)throw new AppError('ACCOUNT_DELETE_PENDING','접근은 차단했어요. 계정 삭제 처리를 확인해주세요.',503);}cookie(res,'hair_guest','',{maxAge:0});res.sendStatus(204);};
  app.delete('/api/profile/onboarding',async(req,res)=>{const userId=requireKakao(req);if(req.onboardingComplete)throw new AppError('ONBOARDING_COMPLETE','완성된 계정은 계정 삭제에서 탈퇴해주세요.',409);await store.consumeOAuthIntent(req.cookieValues.hair_auth_intent,req.identity.guestHash);clearIntent(res);await deleteAccount(req,res,userId);});
  app.delete('/api/account',async(req,res)=>deleteAccount(req,res,requireComplete(req)));
  app.use('/api',(_req,_res,next)=>next(new AppError('NOT_FOUND','요청을 찾을 수 없어요.',404)));
  app.get(['/signup','/signup.html'],(req,res)=>config.kakaoAutoOnboarding?res.redirect(`/auth/kakao?next=${encodeURIComponent(safeNext(req.query.next))}`):res.sendFile(path.join(root,'public/signup.html')));
  app.use(express.static(path.join(root,'public'),{index:'index.html',maxAge:0}));
  app.get('/admin',(_req,res)=>res.sendFile(path.join(root,'public/admin.html')));
  app.get('/terms',(_req,res)=>res.sendFile(path.join(root,'public/terms.html')));
  app.get('/privacy',(_req,res)=>res.sendFile(path.join(root,'public/privacy.html')));
  app.get(['/', '/capture','/questions','/analyzing','/result/:id','/records'],(_req,res)=>res.sendFile(path.join(root,'public/index.html')));
  app.use((error,req,res,_next)=>{if(res.headersSent)return;const uploadError=error instanceof multer.MulterError;const status=error.status|| (uploadError?413:500);const code=error instanceof AppError?error.code:uploadError?'UPLOAD_LIMIT':status===413?'REQUEST_TOO_LARGE':status===400?'INVALID_REQUEST':'INTERNAL_ERROR';const message=error instanceof AppError?error.message:uploadError?'사진은 한 장당 10MB 이하로 올려주세요.':status===413?'요청 크기가 너무 커요.':status===400?'요청 형식을 확인해주세요.':'요청을 처리하지 못했어요. 잠시 뒤 다시 시도해주세요.';res.status(status>=400&&status<=599?status:500).json({error:{code,message}});});
  return app;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{const config=loadConfig();const app=createApp({config});const server=app.listen(config.port,()=>console.log(`Hair diagnostic ${config.demo?'DEMO fixture':'server'} listening on ${config.appUrl}`));const controller=new AbortController();if(config.demo)startWorker(app.locals.context,{signal:controller.signal,intervalMs:250});const stop=()=>{controller.abort();server.close();};process.on('SIGTERM',stop);process.on('SIGINT',stop);}catch(error){console.error(error.message);process.exitCode=1;}}
