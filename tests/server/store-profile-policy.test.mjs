import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {MemoryStore,SupabaseStore} from '../../server/store.mjs';

const complete={nickname:'홍길동',email:'member@example.com',name:'홍길동',gender:'male',birthyear:'1995',phoneNumber:'+821012345678',profileImageSource:'kakao',termsAccepted:true,privacyAccepted:true,termsVersion:'2026-09-12',privacyVersion:'2026-09-12'};

test('memory profile persists policy versions and completed profiles cannot replace them',async()=>{const store=new MemoryStore(),id=randomUUID();let profile=await store.saveProfile(id,complete);assert.equal(profile.document.termsVersion,'2026-09-12');assert.ok(profile.completedAt);profile=await store.saveProfile(id,{...complete,nickname:'수정',termsVersion:'2099-01-01',privacyVersion:'2099-01-01'});assert.equal(profile.document.nickname,'수정');assert.equal(profile.document.termsVersion,'2026-09-12');assert.equal(profile.document.privacyVersion,'2026-09-12');});

test('Supabase profile validates and passes policy versions to the save RPC',async()=>{let args;const store=new SupabaseStore({env:{SUPABASE_URL:'https://example.supabase.co',SUPABASE_SECRET_KEY:'secret'},ipSecret:'secret'},{client:{rpc:async(_name,value)=>{args=value;return {data:{document:value.p_document,completedAt:value.p_completed_at},error:null};}},clock:()=>Date.parse('2026-09-12T01:00:00.000Z')});const profile=await store.saveProfile(randomUUID(),complete);assert.equal(args.p_document.termsVersion,'2026-09-12');assert.equal(profile.completedAt,'2026-09-12T01:00:00.000Z');});

test('profile documents ignore unknown client completion overrides',async()=>{const store=new MemoryStore(),id=randomUUID();const profile=await store.saveProfile(id,{...complete,completedAt:'2099-01-01T00:00:00.000Z'});assert.equal(profile.document.completedAt,undefined);assert.notEqual(profile.completedAt,'2099-01-01T00:00:00.000Z');});

test('migration constrains the two policy version keys and preserves them after completion',async()=>{const sql=await (await import('node:fs/promises')).readFile(new URL('../../supabase/migrations/20260912132728_member_profiles_forward.sql',import.meta.url),'utf8');assert.match(sql,/termsVersion/);assert.match(sql,/privacyVersion/);assert.match(sql,/completed_at is not null[\s\S]*termsVersion/);assert.match(sql,/completed_at is not null[\s\S]*privacyVersion/);});
