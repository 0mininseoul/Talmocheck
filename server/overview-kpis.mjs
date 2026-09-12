import {createHash} from 'node:crypto';
import {windowFor} from './operations.mjs';
export function overviewWindow(days,now=Date.now()) {
  if(days==='all')return {days:'all',timezone:'Asia/Seoul',from:'1970-01-01T00:00:00.000Z',to:new Date(now).toISOString()};
  return windowFor(days,now);
}
const day=at=>new Date(Date.parse(at)+9*3600000).toISOString().slice(0,10);
const digest=value=>createHash('sha256').update(String(value)).digest('hex');
const ledger=store=>store.overviewLedger??={daily:new Map(),visitors:new Map(),receipts:new Set(),coverageFrom:new Date(store.clock()).toISOString()};
// Memory adapter mirrors DB triggers; no person/analysis associations survive.
export function captureOverviewKpi(store,{metric,id,at,environment='',browserHash}) {
  if(!Number.isFinite(Date.parse(at)))return;
  const state=ledger(store),date=day(at);if(at<state.coverageFrom)state.coverageFrom=at;
  if(metric==='visitor'){
    if(!browserHash)return;
    const key=`${environment}:${date}`,set=state.visitors.get(key)||new Set();set.add(browserHash);state.visitors.set(key,set);return;
  }
  const receipt=`${metric}:${digest(id)}`;if(state.receipts.has(receipt))return;state.receipts.add(receipt);
  const key=`${environment}:${date}:${metric}`;state.daily.set(key,(state.daily.get(key)||0)+1);
}
export function captureOverviewEvent(store,event,at=new Date(store.clock()).toISOString()) {
  const metric=event.event_type==='landing_view'?'visitor':event.event_type==='share_attempted'?'share':null;
  if(metric)captureOverviewKpi(store,{metric,id:event.insert_id,at,environment:event.event_properties?.environment||'unknown',browserHash:event.device_id});
}
export async function overviewKpis(ops,window,{environment='production'}={}) {
  if(!ops.memory)return ops.store.rpc('admin_overview_kpis',{p_from:window.from,p_to:window.to,p_environment:environment});
  // Backfill existing fixture rows once/uniquely; capture hooks preserve totals
  // when the normal 30-day data cleanup removes the underlying rows.
  for(const [id,row] of ops.store.analyses)captureOverviewKpi(ops.store,{metric:'analysis',id,at:row.createdAt});
  for(const [id,row] of ops.store.profiles)if(row.completedAt)captureOverviewKpi(ops.store,{metric:'signup',id,at:row.completedAt});
  for(const row of ops.outbox.values())captureOverviewEvent(ops.store,row.payload,row.createdAt);
  const state=ledger(ops.store),from=day(window.from),to=day(window.to),inside=date=>date>=from&&date<=to;
  const total=metric=>[...state.daily].reduce((sum,[key,value])=>{const [env,date,type]=key.split(':');return sum+(type===metric&&inside(date)&&(metric!=='share'||env===environment)?value:0);},0);
  const visitors=new Set();for(const [key,hashes] of state.visitors){const [env,date]=key.split(':');if(env===environment&&inside(date))for(const hash of hashes)visitors.add(hash);}
  return {visitors:visitors.size,signups:total('signup'),analysisCount:total('analysis'),shares:total('share'),scope:{visitor:'unique-browser',shares:'share_attempted',cumulative:'since-coverage-start',coverageFrom:state.coverageFrom,environment}};
}
