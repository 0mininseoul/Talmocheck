import test from 'node:test';import assert from 'node:assert/strict';import sharp from 'sharp';import {MemoryStore,SupabaseStore,DAY} from '../../server/store.mjs';import {operations} from '../../server/operations.mjs';
const initial=now=>({id:'lease-test',generation:1,answerVersion:1,characterAttempt:0,revision:0,createdAt:new Date(now).toISOString(),expiresAt:new Date(now+30*DAY).toISOString(),deletedAt:null,photos:[],report:{character:{status:'pending'}},status:'analyzing'});
test('concurrent claim is exclusive, expired observation lease can retry once, stale completion loses',async()=>{let now=Date.now();const store=new MemoryStore({clock:()=>now});await store.insert(initial(now));await store.modify('lease-test',(_a,j)=>j.push({kind:'analysis',version:'1'}));const claims=await Promise.all([store.claim(),store.claim()]);assert.equal(claims.filter(Boolean).length,1);const first=claims.find(Boolean);now+=240001;const second=await store.claim();assert.equal(second.attempts,2);assert.notEqual(second.lease,first.lease);assert.equal(await store.finish(first,a=>a.status='ready'),false);assert.equal(await store.finish(second,a=>a.status='ready'),true);assert.equal((await store.get('lease-test')).status,'ready');});
test('abandoned character never requeues a paid call, expiry blocks and deletes files',async()=>{let now=Date.now();const store=new MemoryStore({clock:()=>now});await store.insert(initial(now));await store.modify('lease-test',(_a,j)=>j.push({kind:'character',version:'1.1.0'}));const job=await store.claim();now+=240001;assert.equal(await store.claim(),null);assert.equal((await store.get('lease-test')).report.character.status,'failed');assert.equal(await store.finish(job,a=>a.report.character.status='ready'),false);await store.putObject('lease-test','lease-test/image',Buffer.from('x'),new Date(now+DAY).toISOString());now+=31*DAY;await store.cleanup();assert.equal(await store.get('lease-test'),null);assert.equal(store.objects.size,0);});

const member='11111111-1111-4111-8111-111111111111';
const otherMember='22222222-2222-4222-8222-222222222222';
const completedProfile={nickname:'모발왕',email:'member@example.com',name:'홍길동',gender:'male',birthyear:'1990',phoneNumber:'+821012345678',profileImageSource:'kakao',termsAccepted:true,privacyAccepted:true};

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
