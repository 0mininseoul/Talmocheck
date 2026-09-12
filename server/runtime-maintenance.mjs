import {checked,operations} from './operations.mjs';
import {DAY} from './store.mjs';
// One bounded batch per callback. Durable tombstones survive uncertain uploads.
export async function maintainRuntime(store,{budgetMs=35000}={}){
  if(!store.client){await store.cleanup();await operations(store).prune();return;}
  const deadline=Date.now()+budgetMs,client=store.client,now=new Date(store.clock()).toISOString();
  const rows=checked(await client.from('analyses').select('id,document').or(`document->>deletedAt.not.is.null,document->>expiresAt.lte.${now}`).order('created_at').limit(5));
  for(const row of rows){
    if(Date.now()>=deadline)return;
    const photos=checked(await client.from('photos').select('path').eq('analysis_id',row.id).limit(25));
    const transfers=checked(await client.from('storage_transfers').select('path').eq('analysis_id',row.id).eq('cleanup_requested',false).limit(25));
    await store.removeObjects([...new Set([...photos,...transfers].map(r=>r.path))]);
    // Never cascade away object pointers when the bounded batch was full.
    if(photos.length<25&&transfers.length<25)checked(await client.from('analyses').delete().eq('id',row.id));
  }
  if(Date.now()>=deadline)return;
  const transfers=await store.rpc('runtime_due_transfers',{});
  for(const row of transfers){
    if(Date.now()>=deadline)return;
    const a=await store.get(row.analysis_id),paths=[...(a?.photos||[]).flatMap(p=>[p.path,p.thumbnailPath]),a?.report?.character?.path];
    if(row.cleanup_requested||!a||a.deletedAt||Date.parse(row.expires_at)<=store.clock()||Date.parse(row.created_at)<store.clock()-DAY&&!paths.includes(row.path))await store.removeObjects([row.path]);
    else checked(await client.from('storage_transfers').update({checked_at:now}).eq('path',row.path));
  }
  if(Date.now()>=deadline)return;
  await store.cleanupProfileMedia(undefined,{deadline});
  if(Date.now()>=deadline)return;
  const revoked=checked(await client.from('revoked_accounts').select('user_id').eq('auth_deleted',false).lte('retry_at',now).order('retry_at').limit(5));
  for(const row of revoked){
    if(Date.now()>=deadline)return;
    // Persist retry timing first, including network failure/termination.
    checked(await client.from('revoked_accounts').update({retry_at:new Date(store.clock()+3600000).toISOString()}).eq('user_id',row.user_id));
    const result=await client.auth.admin.deleteUser(row.user_id);
    if(!result.error||result.error.status===404)checked(await client.from('revoked_accounts').update({auth_deleted:true}).eq('user_id',row.user_id));
  }
  if(Date.now()<deadline)await store.rpc('runtime_prune',{});
}
