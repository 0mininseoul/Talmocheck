import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import sharp from 'sharp';import {MemoryStore,SupabaseStore,DAY} from '../../server/store.mjs';import {operations} from '../../server/operations.mjs';
import {emitEvent} from '../../server/telemetry.mjs';import {createDispatcher} from '../../server/dispatch.mjs';
const initial=now=>({id:'lease-test',generation:1,answerVersion:1,characterAttempt:0,revision:0,createdAt:new Date(now).toISOString(),expiresAt:new Date(now+30*DAY).toISOString(),deletedAt:null,photos:[],report:{character:{status:'pending'}},status:'analyzing'});
test('concurrent claim is exclusive, expired observation lease can retry once, stale completion loses',async()=>{let now=Date.now();const store=new MemoryStore({clock:()=>now});await store.insert(initial(now));await store.modify('lease-test',(_a,j)=>j.push({kind:'analysis',version:'1'}));const claims=await Promise.all([store.claim(),store.claim()]);assert.equal(claims.filter(Boolean).length,1);const first=claims.find(Boolean);now+=240001;const second=await store.claim();assert.equal(second.attempts,2);assert.notEqual(second.lease,first.lease);assert.equal(await store.finish(first,a=>a.status='ready'),false);assert.equal(await store.finish(second,a=>a.status='ready'),true);assert.equal((await store.get('lease-test')).status,'ready');});
test('abandoned character never requeues a paid call, expiry blocks and deletes files',async()=>{let now=Date.now();const store=new MemoryStore({clock:()=>now});await store.insert(initial(now));await store.modify('lease-test',(_a,j)=>j.push({kind:'character',version:'1.1.0'}));const job=await store.claim();now+=240001;assert.equal(await store.claim(),null);assert.equal((await store.get('lease-test')).report.character.status,'failed');assert.equal(await store.finish(job,a=>a.report.character.status='ready'),false);await store.putObject('lease-test','lease-test/image',Buffer.from('x'),new Date(now+DAY).toISOString());now+=31*DAY;await store.cleanup();assert.equal(await store.get('lease-test'),null);assert.equal(store.objects.size,0);});

const member='11111111-1111-4111-8111-111111111111';
const otherMember='22222222-2222-4222-8222-222222222222';
const completedProfile={nickname:'모발왕',email:'member@example.com',name:'홍길동',gender:'male',birthyear:'1990',phoneNumber:'+821012345678',profileImageSource:'kakao',termsAccepted:true,privacyAccepted:true,termsVersion:'2026-09-12',privacyVersion:'2026-09-12'};

test('member profiles create, read and update as isolated copies with a first-completion timestamp',async()=>{
 let now=Date.parse('2026-09-12T05:00:00.000Z');const store=new MemoryStore({clock:()=>now});
 await store.saveProfile(member,{nickname:'모발왕',ignored:{secret:'discard'}});
 const incomplete=await store.getProfile(member);
 assert.deepEqual(incomplete.document,{nickname:'모발왕'});assert.equal(incomplete.completedAt,null);
 incomplete.document.nickname='mutated';assert.equal((await store.getProfile(member)).document.nickname,'모발왕');
 now+=1000;await store.saveProfile(member,{...completedProfile,ignored:'discard'});
 const completed=await store.getProfile(member);
 assert.deepEqual(completed.document,completedProfile);assert.equal(completed.completedAt,new Date(now).toISOString());
 now+=1000;await store.saveProfile(member,{...completedProfile,nickname:'새별명'});
 const updated=await store.getProfile(member);
 assert.equal(updated.document.nickname,'새별명');assert.equal(updated.completedAt,completed.completedAt);assert.equal(updated.updatedAt,new Date(now).toISOString());
 assert.equal(await store.getProfile(otherMember),null);
});

test('profile photo replacement normalizes bytes and a failed commit preserves the previous avatar',async()=>{
 class FailureStore extends MemoryStore {async commitProfilePhoto(path,bytes){if(this.failCommit)throw new Error('simulated upload failure');return super.commitProfilePhoto(path,bytes);}}
 const store=new FailureStore();await store.saveProfile(member,completedProfile);
 const firstSource=await sharp({create:{width:900,height:700,channels:3,background:'teal'}}).jpeg().toBuffer();
 const first=await store.replaceProfilePhoto(member,firstSource);
 assert.equal(first.path,`profiles/${member}/avatar.webp`);assert.equal(first.mime,'image/webp');assert.ok(first.width<=512&&first.height<=512&&first.bytes<=512*1024);
 const before=await store.readProfilePhoto(member,first.path);assert.equal((await sharp(before).metadata()).format,'webp');
 await assert.rejects(()=>store.readProfilePhoto(otherMember,first.path),error=>error.code==='NOT_FOUND');
 store.failCommit=true;
 const replacement=await sharp({create:{width:700,height:900,channels:3,background:'red'}}).png().toBuffer();
 await assert.rejects(()=>store.replaceProfilePhoto(member,replacement),/simulated upload failure/);
 assert.deepEqual(await store.readProfilePhoto(member,first.path),before);
 assert.deepEqual((await store.getProfile(member)).photo,first);
});

test('account deletion removes profile rows and avatar objects while cleanup removes profile orphans',async()=>{
 const store=new MemoryStore();await store.saveProfile(member,completedProfile);
 const source=await sharp({create:{width:256,height:256,channels:3,background:'navy'}}).png().toBuffer();
 const photo=await store.replaceProfilePhoto(member,source);
 await store.insert({...initial(Date.now()),id:'member-analysis',userId:member});
 await store.deleteAccount(member);
 assert.equal(await store.getProfile(member),null);await assert.rejects(()=>store.readProfilePhoto(member,photo.path),error=>error.code==='NOT_FOUND');
 assert.ok((await store.get('member-analysis')).deletedAt);
 store.profileObjects.set(`profiles/${otherMember}/avatar.webp`,{bytes:Buffer.from('orphan'),createdAt:0});
 await store.cleanup();assert.equal(store.profileObjects.size,0);
});

test('profile PII never enters analysis, event or AI request records',async()=>{
 const store=new MemoryStore();await store.saveProfile(member,completedProfile);
 await store.insert({...initial(Date.now()),id:'pii-boundary',userId:member});
 await store.event({eventId:'event-id',name:'landing_view',email:completedProfile.email});
 await operations(store).beginRequest({id:'request-id',analysisId:'pii-boundary',userId:member,jobId:null,status:'pending',startedAt:new Date().toISOString()});
 const operational=JSON.stringify({analyses:[...store.analyses.values()],events:[...store.events],requests:[...operations(store).requests.values()]});
 assert.doesNotMatch(operational,/member@example\.com|홍길동|\+821012345678|모발왕/);
 assert.match(JSON.stringify(await store.getProfile(member)),/member@example\.com/);
});
test('profile PII stays out of Amplitude documents, admin aggregates and runtime logs',async()=>{
 const now=Date.parse('2026-09-12T05:00:00.000Z'),store=new MemoryStore({clock:()=>now}),ops=operations(store),config={demo:false,ipSecret:'fixture-secret',env:{VERCEL:'1',VERCEL_ENV:'production',NODE_ENV:'production',AMPLITUDE_API_KEY:'fixture'}};
 await store.saveProfile(member,completedProfile);await ops.addDemoUser(member);await store.insert({...initial(now),id:'admin-boundary',userId:member,createdAt:new Date(now).toISOString(),expiresAt:new Date(now+DAY).toISOString()});
 await emitEvent({store,config,identity:{guestHash:'guest-boundary',userId:member}},{name:'landing_view',properties:{...completedProfile,utm_source:'profile-test'}});
 const admin={overview:await ops.overview({from:new Date(now-DAY).toISOString(),to:new Date(now+DAY).toISOString()}),analyses:await ops.list('analyses',{page:1,limit:20,offset:0}),users:await ops.listUsers({page:1,limit:20,offset:0})};
 const logs=[],dispatcher=createDispatcher({config,store,send:async()=>{throw new Error('offline');},logger:(...values)=>logs.push(values)});assert.equal(await dispatcher.recoverCommitted(),false);assert.deepEqual(logs,[[]]);
 const forbidden=/member@example\.com|홍길동|\+821012345678|모발왕/;
 assert.doesNotMatch(JSON.stringify([...ops.outbox.values()]),forbidden);assert.doesNotMatch(JSON.stringify({overview:admin.overview,analyses:admin.analyses}),forbidden);assert.equal(admin.users.items[0].name,'홍길동');assert.doesNotMatch(JSON.stringify(admin.users),/profiles\/|avatar\.webp/);assert.doesNotMatch(JSON.stringify(logs),forbidden);
 const sources=(await Promise.all(['store.mjs','operations.mjs','telemetry.mjs','dispatch.mjs'].map(file=>readFile(new URL(`../../server/${file}`,import.meta.url),'utf8')))).join('\n');assert.doesNotMatch(sources,/console\.(?:log|error)\([^\n]*(?:profile|document|p_document|previous_document|next_document)/i);
 assert.equal([...ops.outbox.values()][0].payload.event_properties.utm_source,'profile-test');
});

test('Supabase profile methods use server-only atomic RPCs with narrowed copied documents',async()=>{
 const calls=[],rows=new Map(),now=Date.parse('2026-09-12T05:00:00.000Z');
 const client={rpc:async(name,args)=>{calls.push(name);if(name==='save_member_profile'){const old=rows.get(args.p_user),at=new Date(now).toISOString(),row={document:structuredClone(args.p_document),completedAt:old?.completedAt||args.p_completed_at,createdAt:old?.createdAt||at,updatedAt:at,photo:null};rows.set(args.p_user,row);return {data:structuredClone(row),error:null};}if(name==='get_member_profile')return {data:structuredClone(rows.get(args.p_user)||null),error:null};if(name==='delete_member_profile'){rows.delete(args.p_user);return {data:[],error:null};}if(name==='block_account'){rows.delete(args.p_user);return {data:null,error:null};}throw new Error(name);}};
 const store=new SupabaseStore({env:{},ipSecret:'fixture'},{client,clock:()=>now});
 const saved=await store.saveProfile(member,{...completedProfile,ignored:'discard'});assert.deepEqual(saved.document,completedProfile);
 saved.document.name='mutated';assert.equal((await store.getProfile(member)).document.name,'홍길동');
 await store.deleteProfile(member);assert.equal(await store.getProfile(member),null);
 await store.saveProfile(member,completedProfile);await store.deleteAccount(member);assert.equal(await store.getProfile(member),null);
 assert.deepEqual(calls,['save_member_profile','get_member_profile','delete_member_profile','get_member_profile','save_member_profile','block_account','get_member_profile']);
});

function supabaseProfileFixture(){
 const tables={profiles:new Map(),media:new Map(),transfers:[]},objects=new Map(),control={failCommit:false,failRestore:false,failStageUpload:false,failBackupUpload:false,pauseStageUpload:false,stageStarted:null,resumeStage:null,restoring:false};let now=Date.parse('2026-09-12T05:00:00.000Z');
 const selected=query=>tables.transfers.filter(row=>query.filters.every(filter=>filter(row))).slice(0,query.max);
 class Query{
  constructor(table){this.table=table;this.filters=[];this.max=Infinity;this.action='select';}
  select(){return this;}insert(row){this.action='insert';this.row=structuredClone(row);return this;}update(row){this.action='update';this.row=structuredClone(row);return this;}delete(){this.action='delete';return this;}
  eq(key,value){this.filters.push(row=>row[key]===value);return this;}order(){return this;}limit(value){this.max=value;return this;}maybeSingle(){this.single=true;return this;}
  then(resolve,reject){try{if(this.table!=='member_profile_media_transfers')throw new Error(`unexpected table ${this.table}`);let data;
   if(this.action==='insert'){if(tables.transfers.some(row=>row.path===this.row.path||row.user_id===this.row.user_id))return Promise.resolve({data:null,error:{message:'conflict'}}).then(resolve,reject);tables.transfers.push({...this.row,created_at:new Date(now).toISOString(),checked_at:null,cleanup_requested:false});data=null;}
   else {const rows=selected(this);if(this.action==='update')for(const row of rows)Object.assign(row,this.row);if(this.action==='delete')tables.transfers=tables.transfers.filter(row=>!rows.includes(row));data=this.single?rows[0]||null:rows;}
   return Promise.resolve({data,error:null}).then(resolve,reject);
  }catch(error){return Promise.reject(error).then(resolve,reject);}}
 }
 const result=()=>({document:structuredClone(completedProfile),completedAt:new Date(now).toISOString(),createdAt:new Date(now).toISOString(),updatedAt:new Date(now).toISOString(),photo:null});
 const client={
  from:table=>new Query(table),
  rpc:async(name,args)=>{if(name==='save_member_profile'){const row=result();row.document=structuredClone(args.p_document);tables.profiles.set(args.p_user,row);return {data:structuredClone(row),error:null};}if(name==='get_member_profile'){const row=tables.profiles.get(args.p_user);if(!row)return {data:null,error:null};return {data:{...structuredClone(row),photo:structuredClone(tables.media.get(args.p_user)||null)},error:null};}if(name==='delete_member_profile'){const transfer=tables.transfers.find(row=>row.user_id===args.p_user);if(transfer)Object.assign(transfer,{state:'deletion',cleanup_requested:true,checked_at:new Date(now).toISOString()});const photo=tables.media.get(args.p_user);tables.media.delete(args.p_user);tables.profiles.delete(args.p_user);return {data:photo?[photo.path]:[],error:null};}if(name==='commit_member_profile_photo'){const transfer=tables.transfers.find(row=>row.path===args.p_path);if(control.failCommit){control.restoring=true;return {data:null,error:{message:'simulated DB failure'}};}tables.media.set(transfer.user_id,structuredClone(transfer.next_document));transfer.state='committed';return {data:structuredClone(transfer.next_document),error:null};}throw new Error(name);},
  storage:{from:()=>({
   upload:async(path,bytes)=>{if(control.failStageUpload&&path.includes('/staging/'))return {data:null,error:{message:'simulated staging uncertainty'}};if(control.pauseStageUpload&&path.includes('/staging/')){control.stageStarted?.();await new Promise(resolve=>control.resumeStage=resolve);}if(control.failBackupUpload&&path.includes('/backup/'))return {data:null,error:{message:'simulated backup uncertainty'}};if(control.restoring&&control.failRestore&&path.endsWith('/avatar.webp'))return {data:null,error:{message:'simulated restoration failure'}};objects.set(path,Buffer.from(bytes));return {data:{path},error:null};},
   download:async path=>objects.has(path)?{data:new Blob([objects.get(path)]),error:null}:{data:null,error:{status:404}},
   remove:async paths=>{for(const path of paths)objects.delete(path);return {data:paths,error:null};},
  })},
 };
 const store=new SupabaseStore({env:{},ipSecret:'fixture'},{client,clock:()=>now});return {store,tables,objects,control,get now(){return now;},advance:value=>now+=value};
}

test('Supabase replacement commits metadata last and removes durable staging and backup objects',async()=>{
 const f=supabaseProfileFixture();await f.store.saveProfile(member,completedProfile);
 const first=await sharp({create:{width:320,height:300,channels:3,background:'teal'}}).png().toBuffer(),second=await sharp({create:{width:300,height:320,channels:3,background:'red'}}).png().toBuffer();
 await f.store.replaceProfilePhoto(member,first);const committed=Buffer.from(f.objects.get(`profiles/${member}/avatar.webp`));
 const photo=await f.store.replaceProfilePhoto(member,second);assert.equal(photo.path,`profiles/${member}/avatar.webp`);assert.notDeepEqual(f.objects.get(photo.path),committed);
 assert.equal(f.tables.transfers.length,0);assert.deepEqual([...f.objects.keys()],[photo.path]);assert.deepEqual((await f.store.getProfile(member)).photo,photo);
});

test('Supabase replacement restores committed bytes after DB failure and keeps restoration failure retryable',async()=>{
 const f=supabaseProfileFixture();await f.store.saveProfile(member,completedProfile);
 const first=await sharp({create:{width:320,height:300,channels:3,background:'teal'}}).png().toBuffer(),second=await sharp({create:{width:300,height:320,channels:3,background:'red'}}).png().toBuffer();
 const photo=await f.store.replaceProfilePhoto(member,first),committed=await f.store.readProfilePhoto(member,photo.path);f.control.failCommit=true;
 await assert.rejects(()=>f.store.replaceProfilePhoto(member,second),error=>error.code==='STORE_UNAVAILABLE');assert.deepEqual(await f.store.readProfilePhoto(member,photo.path),committed);assert.equal(f.tables.transfers[0].state,'restored');
 f.advance(3600000);await f.store.cleanupProfileMedia();assert.equal(f.tables.transfers.length,0);
 f.control.restoring=false;f.control.failRestore=true;await assert.rejects(()=>f.store.replaceProfilePhoto(member,second),error=>error.code==='PROFILE_RESTORE_PENDING');assert.equal(f.tables.transfers[0].state,'restore_pending');
 assert.deepEqual(await f.store.readProfilePhoto(member,photo.path),committed,'reads must use the durable backup while stable restoration is pending');
});

test('Supabase maintenance reconciles an interrupted overwrite from durable transfer state',async()=>{
 const f=supabaseProfileFixture();await f.store.saveProfile(member,completedProfile);
 const first=await sharp({create:{width:320,height:300,channels:3,background:'teal'}}).png().toBuffer(),second=await sharp({create:{width:300,height:320,channels:3,background:'red'}}).png().toBuffer();
 const photo=await f.store.replaceProfilePhoto(member,first),committed=await f.store.readProfilePhoto(member,photo.path),stage=`profiles/${member}/staging/33333333-3333-4333-8333-333333333333.webp`,backup=`profiles/${member}/backup/33333333-3333-4333-8333-333333333333.webp`;
 const nextBytes=(await f.store.replaceProfilePhoto(member,second),Buffer.from(f.objects.get(photo.path)));f.tables.media.set(member,photo);f.objects.set(photo.path,nextBytes);f.objects.set(backup,committed);f.objects.set(stage,nextBytes);f.tables.transfers.push({path:stage,user_id:member,stable_path:photo.path,backup_path:backup,state:'overwritten',previous_document:photo,next_document:{...photo,bytes:nextBytes.length},cleanup_requested:false,created_at:new Date(f.now-6*60*1000).toISOString(),checked_at:null});
 assert.deepEqual(await f.store.readProfilePhoto(member,photo.path),committed,'uncommitted stable bytes must remain hidden behind the durable backup');await f.store.cleanupProfileMedia();assert.deepEqual(f.objects.get(photo.path),committed);assert.equal(f.tables.transfers[0].state,'restored');
 f.objects.set(photo.path,nextBytes);assert.deepEqual(await f.store.readProfilePhoto(member,photo.path),committed,'a late overwrite stays hidden until delayed verification');f.advance(3600000);await f.store.cleanupProfileMedia();assert.deepEqual(f.objects.get(photo.path),committed);assert.equal(f.tables.transfers.length,0);assert.deepEqual([...f.objects.keys()],[photo.path]);
});

test('Supabase staging upload uncertainty retains a tombstone that removes a late commit',async()=>{
 const f=supabaseProfileFixture();await f.store.saveProfile(member,completedProfile);
 const first=await sharp({create:{width:320,height:300,channels:3,background:'teal'}}).png().toBuffer(),second=await sharp({create:{width:300,height:320,channels:3,background:'red'}}).png().toBuffer(),photo=await f.store.replaceProfilePhoto(member,first),committed=Buffer.from(f.objects.get(photo.path));
 f.control.failStageUpload=true;await assert.rejects(()=>f.store.replaceProfilePhoto(member,second),error=>error.code==='STORE_UNAVAILABLE');const transfer=f.tables.transfers[0];assert.equal(transfer.state,'discarded');assert.deepEqual([...f.objects.keys()],[photo.path]);
 f.objects.set(transfer.path,Buffer.from('late stage'));assert.equal(f.tables.transfers.length,1,'the first cleanup pass must retain the durable tombstone');f.advance(3600000);await f.store.cleanupProfileMedia();assert.deepEqual([...f.objects.keys()],[photo.path]);assert.deepEqual(f.objects.get(photo.path),committed);assert.equal(f.tables.transfers.length,0);
});

test('Supabase backup upload uncertainty retains a tombstone that removes a late commit',async()=>{
 const f=supabaseProfileFixture();await f.store.saveProfile(member,completedProfile);
 const first=await sharp({create:{width:320,height:300,channels:3,background:'teal'}}).png().toBuffer(),second=await sharp({create:{width:300,height:320,channels:3,background:'red'}}).png().toBuffer(),photo=await f.store.replaceProfilePhoto(member,first),committed=Buffer.from(f.objects.get(photo.path));
 f.control.failBackupUpload=true;await assert.rejects(()=>f.store.replaceProfilePhoto(member,second),error=>error.code==='STORE_UNAVAILABLE');const transfer=f.tables.transfers[0];assert.equal(transfer.state,'discarded');assert.deepEqual([...f.objects.keys()],[photo.path]);
 f.objects.set(transfer.backup_path,Buffer.from(committed));assert.equal(f.tables.transfers.length,1,'the first cleanup pass must retain the durable tombstone');f.advance(3600000);await f.store.cleanupProfileMedia();assert.deepEqual([...f.objects.keys()],[photo.path]);assert.deepEqual(f.objects.get(photo.path),committed);assert.equal(f.tables.transfers.length,0);
});

test('Supabase account deletion wins while staging upload awaits and delayed cleanup removes the late object',async()=>{
 const f=supabaseProfileFixture();await f.store.saveProfile(member,completedProfile);const first=await sharp({create:{width:320,height:300,channels:3,background:'teal'}}).png().toBuffer(),second=await sharp({create:{width:300,height:320,channels:3,background:'red'}}).png().toBuffer();await f.store.replaceProfilePhoto(member,first);
 const stageStarted=new Promise(resolve=>f.control.stageStarted=resolve);f.control.pauseStageUpload=true;const replacement=f.store.replaceProfilePhoto(member,second);await stageStarted;await f.store.deleteProfile(member);
 assert.equal(await f.store.getProfile(member),null);assert.equal(f.tables.transfers[0].state,'deleted');assert.equal(f.tables.transfers.length,1);assert.equal(f.objects.size,0);
 f.control.resumeStage();await assert.rejects(replacement,error=>error.code==='NOT_FOUND');assert.equal(f.tables.transfers[0].state,'deleted');assert.equal(f.tables.transfers.length,1);assert.equal(f.objects.size,1,'the late staging commit remains covered by the deletion tombstone');
 f.advance(3600000);await f.store.cleanupProfileMedia();assert.equal(f.tables.transfers.length,0);assert.equal(f.objects.size,0);
});
