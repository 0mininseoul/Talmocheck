import test from 'node:test';
import assert from 'node:assert/strict';
import {SupabaseStore,DAY} from '../../server/store.mjs';
import {maintainRuntime} from '../../server/runtime-maintenance.mjs';
function fixture(){
 const now=Date.now(),tables={analyses:[],photos:[],storage_transfers:[],member_profile_media_transfers:[],revoked_accounts:[]},objects=new Set(),trace=[];
 class Query{
  constructor(table){this.table=table;this.filters=[];this.action='select';this.max=Infinity;}
  select(){return this;}update(row){this.action='update';this.row=row;return this;}delete(){this.action='delete';return this;}
  eq(key,value){this.filters.push(r=>r[key]===value);return this;}in(key,values){this.filters.push(r=>values.includes(r[key]));return this;}
  lte(key,value){this.filters.push(r=>r[key]<=value);return this;}or(){this.filters.push(r=>r.document.deletedAt||Date.parse(r.document.expiresAt)<=now);return this;}
  order(){return this;}limit(n){this.max=n;return this;}maybeSingle(){this.single=true;return this;}
  then(resolve,reject){try{
   const selected=tables[this.table].filter(r=>this.filters.every(f=>f(r))).slice(0,this.max);
   if(this.action==='update'){for(const row of selected)Object.assign(row,this.row);trace.push({table:this.table,action:'update',row:this.row});}
   if(this.action==='delete'){tables[this.table]=tables[this.table].filter(r=>!selected.includes(r));trace.push({table:this.table,action:'delete'});if(this.table==='analyses')tables.photos=tables.photos.filter(p=>!selected.some(a=>a.id===p.analysis_id));}
   return Promise.resolve({data:this.single?selected[0]||null:selected,error:null}).then(resolve,reject);
  }catch(error){return Promise.reject(error).then(resolve,reject);}}
 }
 const client={from:t=>new Query(t),rpc:async name=>({data:name==='runtime_due_transfers'?tables.storage_transfers:[],error:null}),
  storage:{from:()=>({remove:async paths=>{paths.forEach(p=>objects.delete(p));return {data:[],error:null};}})},
  auth:{admin:{async deleteUser(){trace.push({action:'auth'});throw new Error('Auth transport failed');}}}};
 const store=new SupabaseStore({env:{},ipSecret:'local'},{client,clock:()=>now});return {tables,objects,trace,store,now};
}
test('production maintenance retains a full 25-pointer parent, then deletes on a short batch while uncertain recovery survives',async()=>{
 const f=fixture(),expiresAt=new Date(f.now+DAY).toISOString();f.tables.analyses.push({id:'a',document:{id:'a',deletedAt:new Date(f.now).toISOString(),expiresAt,photos:[]}});
 for(let i=0;i<26;i++){const path=`a/${i}`;f.tables.photos.push({path,analysis_id:'a'});f.tables.storage_transfers.push({path,analysis_id:'a',state:i===0?'pending':'settled',cleanup_requested:false,expires_at:expiresAt,created_at:new Date(f.now).toISOString()});f.objects.add(path);}
 await maintainRuntime(f.store);assert.equal(f.tables.analyses.length,1,'full bounded pointer batch must retain parent');
 const pending=f.tables.storage_transfers.find(p=>p.path==='a/0');assert.ok(pending);assert.equal(pending.cleanup_requested,true);
 // An uncertain transfer commits after the first removal; the durable ledger repairs it.
 f.objects.add('a/0');await maintainRuntime(f.store);
 assert.equal(f.tables.analyses.length,0);assert.equal(f.objects.size,0);assert.equal(f.tables.storage_transfers.length,1);assert.equal(f.tables.storage_transfers[0].path,'a/0');
});
test('production maintenance persists account retry deadline before external Auth deletion throws',async()=>{
 const f=fixture();f.tables.revoked_accounts.push({user_id:'u',auth_deleted:false,retry_at:new Date(f.now-1).toISOString()});
 await assert.rejects(maintainRuntime(f.store),/Auth transport failed/);
 assert.equal(f.tables.revoked_accounts[0].retry_at,new Date(f.now+3600000).toISOString());assert.equal(f.tables.revoked_accounts[0].auth_deleted,false);
 assert.deepEqual(f.trace.map(r=>r.action),['update','auth']);
});
test('production maintenance reconciles only due profile-media tombstones',async()=>{
 const f=fixture(),removed=`profiles/11111111-1111-4111-8111-111111111111/avatar.webp`,preserved=`profiles/22222222-2222-4222-8222-222222222222/staging/33333333-3333-4333-8333-333333333333.webp`;
 f.tables.member_profile_media_transfers.push(
  {path:removed,user_id:'11111111-1111-4111-8111-111111111111',stable_path:removed,backup_path:null,state:'deletion',cleanup_requested:true,created_at:new Date(f.now).toISOString()},
  {path:preserved,user_id:'22222222-2222-4222-8222-222222222222',stable_path:'profiles/22222222-2222-4222-8222-222222222222/avatar.webp',backup_path:null,state:'staged',cleanup_requested:false,created_at:new Date(f.now).toISOString()},
 );f.objects.add(removed);f.objects.add(preserved);
 await maintainRuntime(f.store);
 assert.deepEqual([...f.objects],[preserved]);assert.deepEqual(f.tables.member_profile_media_transfers.map(r=>r.path),[removed,preserved]);assert.equal(f.tables.member_profile_media_transfers[0].state,'deleted');assert.equal(f.trace.some(r=>r.action==='auth'),false);
});
