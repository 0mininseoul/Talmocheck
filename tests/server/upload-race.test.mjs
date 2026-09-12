import test from 'node:test';
import assert from 'node:assert/strict';
import {SupabaseStore,DAY} from '../../server/store.mjs';

// In-memory HTTP/DB adapter exercising the production store implementation.
// A held upload can commit after the cleanup pass has returned.
function fakeClient(document) {
  const tables=Object.fromEntries(['analyses','photos','storage_transfers','revoked_accounts'].map(t=>[t,[]]));
  tables.analyses.push({id:document.id,document});
  const objects=new Map();let resolveUpload,rejectUpload;
  const uploading=new Promise((resolve,reject)=>{resolveUpload=()=>{objects.set('a/photo.webp',Buffer.from('late bytes'));resolve({data:{path:'a/photo.webp'},error:null});};rejectUpload=()=>reject(new Error('connection lost'));});
  class Query {
    constructor(table){this.table=table;this.filters=[];this.operation='select';this.single=false;}
    select(){return this;} insert(row){this.operation='insert';this.row=row;return this;} update(row){this.operation='update';this.row=row;return this;} delete(){this.operation='delete';return this;}
    eq(key,value){this.filters.push(r=>r[key]===value);return this;} in(key,values){this.filters.push(r=>values.includes(r[key]));return this;} lt(key,value){this.filters.push(r=>r[key]<value);return this;}
    or(){return this;} order(){return this;} limit(){return this;} maybeSingle(){this.single=true;return this;}
    then(resolve,reject){try {let rows=tables[this.table]||[];let selected=rows.filter(r=>this.filters.every(f=>f(r)));
      if(this.operation==='insert'){if(this.table==='photos'&&!tables.analyses.some(a=>a.id===this.row.analysis_id))return Promise.resolve({data:null,error:{message:'FK'}}).then(resolve,reject);const row={created_at:new Date().toISOString(),cleanup_requested:false,...this.row};rows.push(row);selected=[row];}
      if(this.operation==='update')for(const row of selected)Object.assign(row,this.row);
      if(this.operation==='delete'){tables[this.table]=rows.filter(r=>!selected.includes(r));if(this.table==='analyses')tables.photos=tables.photos.filter(p=>!selected.some(a=>a.id===p.analysis_id));}
      return Promise.resolve({data:this.single?selected[0]||null:selected,error:null}).then(resolve,reject);
    }catch(error){return Promise.reject(error).then(resolve,reject);}}
  }
  return {
    tables,objects,resolveUpload,rejectUpload,
    client:{
      from:table=>new Query(table),rpc:async()=>({data:null,error:null}),
      storage:{from:()=>({
        upload:()=>uploading,
        remove:async paths=>{for(const p of paths)objects.delete(p);return {data:[],error:null};}
      })}
    }
  };
}
const doc=()=>({id:'a',photos:[],expiresAt:new Date(Date.now()+DAY).toISOString(),deletedAt:null});
const config={env:{},ipSecret:'testing'};
test('blocked upload survives analysis cleanup in durable ledger, late success is removed',async()=>{
  const a=doc(),fake=fakeClient(a),store=new SupabaseStore(config,{client:fake.client});
  const upload=store.putObject(a.id,'a/photo.webp',Buffer.from('input'),a.expiresAt);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(fake.tables.storage_transfers[0].state,'pending');
  a.deletedAt=new Date().toISOString();
  await store.cleanup();
  assert.equal(fake.tables.analyses.length,0);
  assert.equal(fake.tables.storage_transfers.length,1,'pending tombstone must outlive cascading analysis deletion');
  assert.equal(fake.tables.storage_transfers[0].cleanup_requested,true);
  fake.resolveUpload();
  await assert.rejects(upload);
  assert.equal(fake.objects.size,0);
  assert.equal(fake.tables.photos.length,0);
  assert.equal(fake.tables.storage_transfers.length,0,'known settled upload is safe to finish deleting');
});
test('ambiguous upload failure retains tombstone that removes a later provider commit',async()=>{
  const a=doc(),fake=fakeClient(a),store=new SupabaseStore(config,{client:fake.client});
  const upload=store.putObject(a.id,'a/photo.webp',Buffer.from('input'),a.expiresAt);
  await new Promise(resolve=>setImmediate(resolve));fake.rejectUpload();await assert.rejects(upload);
  assert.equal(fake.tables.storage_transfers[0].state,'pending');
  a.deletedAt=new Date().toISOString();await store.cleanup();
  fake.objects.set('a/photo.webp',Buffer.from('commit after lost response'));
  await store.cleanupUploads();
  assert.equal(fake.objects.size,0);
  assert.equal(fake.tables.storage_transfers.length,1,'uncertain upload never loses reconciliation metadata');
});
test('pending upload settling during Storage removal keeps its tombstone until a later pass',async()=>{
  const a=doc(),fake=fakeClient(a),store=new SupabaseStore(config,{client:fake.client});
  fake.tables.storage_transfers.push({path:'a/photo.webp',analysis_id:'a',expires_at:a.expiresAt,state:'pending',cleanup_requested:false,created_at:new Date().toISOString()});
  let release;const held=new Promise(resolve=>release=resolve);let started;const removing=new Promise(resolve=>started=resolve);
  const normalRemove=fake.client.storage.from().remove;
  fake.client.storage.from=()=>({remove:async paths=>{await normalRemove(paths);started();await held;return {data:[],error:null};}});
  const cleanup=store.removeObjects(['a/photo.webp']);await removing;
  // The upload commits after Storage removal, then its DB state becomes settled.
  // Simulate a crash before the upload caller can issue its own compensating delete.
  fake.objects.set('a/photo.webp',Buffer.from('late commit'));
  fake.tables.storage_transfers[0].state='settled';release();await cleanup;
  assert.equal(fake.tables.storage_transfers.length,1,'settling during remove must not erase the only durable cleanup record');
  assert.equal(fake.objects.size,1);
  await store.cleanupUploads();
  assert.equal(fake.objects.size,0);assert.equal(fake.tables.storage_transfers.length,0);
});
