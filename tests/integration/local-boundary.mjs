import {SupabaseStore} from '../../server/store.mjs';
export const LOCAL_FIXTURE_URL='http://127.0.0.1:55431';
export const LOCAL_FIXTURE_ID='hair-loss-fixture-isolated';
export function assertLocalFixtureTarget(env,args){
 if(args.length!==1||args[0]!=='--local-fixtures'||env.SUPABASE_URL!==LOCAL_FIXTURE_URL||
  env.SUPABASE_PROJECT_REF!==LOCAL_FIXTURE_ID||env.VERCEL||env.NODE_ENV==='production')
  throw new Error('Fixture suites require the isolated local runtime on 127.0.0.1:55431; cloud and production targets are forbidden.');
}
export async function verifyLocalFixtureDatabase(store){
 const identity=await store.rpc('fixture_runtime_identity',{});
 if(identity!==LOCAL_FIXTURE_ID)throw new Error('Isolated local fixture database marker is missing.');
}
export class LocalFixtureStore extends SupabaseStore {
 constructor(config,ownedIds,options){
  assertLocalFixtureTarget(config.env,['--local-fixtures']);
  super(config,options);this.ownedIds=ownedIds;
 }
 async claim(){
  const row=await this.rpc('claim_fixture_job',{p_ids:[...this.ownedIds]});
  if(!row)return null;
  return {id:row.id,analysisId:row.analysis_id,kind:row.kind,version:row.version,attempts:row.attempts,lease:row.lease_token};
 }
 // Never expose global cleanup through the fixture runner.
 async cleanup(){throw new Error('Use tracked-ID fixture cleanup only.');}
}
export async function cleanupFixture(store,id){
 const current=await store.get(id);if(!current)return;
 await store.modify(id,a=>{a.deletedAt=new Date(store.clock()).toISOString();});
 const result=await store.client.from('storage_transfers').select('path').eq('analysis_id',id);
 if(result.error)throw new Error('Fixture ledger cleanup failed.');
 await store.removeObjects(result.data.map(row=>row.path));
 const deletion=await store.client.from('analyses').delete().eq('id',id);
 if(deletion.error)throw new Error('Fixture parent cleanup failed.');
}
