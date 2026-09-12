import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {MemoryStore,SupabaseStore,DAY} from '../../server/store.mjs';

const member='77777777-7777-4777-8777-777777777777';
const analysis=(id=randomUUID())=>({id,userId:member,guestHash:null,createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+DAY).toISOString(),status:'collecting',deletedAt:null});
const guestAnalysis=(id=randomUUID(),guestHash='a'.repeat(64))=>({...analysis(id),userId:null,guestHash});

test('memory analysis creation cannot survive account blocking in either order',async()=>{const admitted=new MemoryStore(),first=analysis();await admitted.insert(first);await admitted.deleteAccount(member);assert.ok((await admitted.get(first.id)).deletedAt);const blocked=new MemoryStore();await blocked.deleteAccount(member);await assert.rejects(blocked.insert(analysis()),error=>error.code==='ACCOUNT_REVOKED');assert.equal(blocked.analyses.size,0);});

test('memory guest claim cannot attach an analysis after account blocking',async()=>{const store=new MemoryStore(),guest=guestAnalysis();await store.insert(guest);await store.deleteAccount(member);await assert.rejects(store.claimGuest(guest.guestHash,member),error=>error.code==='ACCOUNT_REVOKED');assert.deepEqual(await store.get(guest.id),{...guest,revision:0});});

test('Supabase analysis creation uses the locked server-only RPC',async()=>{const calls=[],client={rpc:async(name,args)=>{calls.push([name,args]);return {data:null,error:null};}};const store=new SupabaseStore({env:{},ipSecret:'secret'},{client}),value=analysis();await store.insert(value);assert.equal(calls.length,1);assert.equal(calls[0][0],'create_analysis');assert.equal(calls[0][1].p_id,value.id);assert.equal(calls[0][1].p_user,member);assert.deepEqual(calls[0][1].p_document,{...value,revision:0});});

test('forward migration locks authenticated analysis creation against account block',async()=>{const sql=await readFile(new URL('../../supabase/migrations/20260912132728_member_profiles_forward.sql',import.meta.url),'utf8');assert.match(sql,/create function public\.create_analysis\(p_id uuid,p_document jsonb,p_user uuid\)/);assert.match(sql,/create function public\.create_analysis[\s\S]*pg_catalog\.pg_advisory_xact_lock\(pg_catalog\.hashtextextended\(p_user::text,0\)\)[\s\S]*revoked_accounts[\s\S]*insert into public\.analyses/);assert.match(sql,/revoke all on function public\.create_analysis\(uuid,jsonb,uuid\) from public,anon,authenticated/);assert.match(sql,/grant execute on function public\.create_analysis\(uuid,jsonb,uuid\) to service_role/);});

test('forward migration locks guest claiming against account block and preserves service-only execution',async()=>{const sql=await readFile(new URL('../../supabase/migrations/20260912132728_member_profiles_forward.sql',import.meta.url),'utf8');assert.match(sql,/create or replace function public\.claim_guest\(p_hash text,p_user uuid\)/);assert.match(sql,/create or replace function public\.claim_guest[\s\S]*pg_catalog\.pg_advisory_xact_lock\(pg_catalog\.hashtextextended\(p_user::text,0\)\)[\s\S]*revoked_accounts[\s\S]*update public\.analyses/);assert.match(sql,/revoke all on function public\.claim_guest\(text,uuid\) from public,anon,authenticated/);assert.match(sql,/grant execute on function public\.claim_guest\(text,uuid\) to service_role/);});
