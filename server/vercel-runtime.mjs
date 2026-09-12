import {timingSafeEqual,createHash} from 'node:crypto';
import {loadConfig} from './config.mjs';
import {SupabaseStore} from './store.mjs';
import {createProviders} from './providers.mjs';
import {createApp} from './app.mjs';
import {createDispatcher} from './dispatch.mjs';
import {assertProductionRuntime} from './runtime-policy.mjs';
let runtime;
export function getRuntime(){
  assertProductionRuntime(process.env);
  if(!runtime){const config=loadConfig(),store=new SupabaseStore(config),providers=createProviders(config),dispatcher=createDispatcher({config,store});runtime={config,store,providers,dispatcher,app:createApp({config,store,providers,wake:dispatcher.recoverCommitted})};}
  return runtime;
}
export function cronAuthorized(req,env){
  if(req.method!=='GET'||typeof env.CRON_SECRET!=='string'||env.CRON_SECRET.length<32)return false;
  const header=req.headers.authorization;
  if(typeof header!=='string')return false;
  const digest=value=>createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(header),digest(`Bearer ${env.CRON_SECRET}`));
}
export function cronHandler({env=process.env,runtimeFactory=getRuntime}={}){
  return async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    if(req.method!=='GET'){res.setHeader('Allow','GET');res.statusCode=405;return res.end();}
    if(!cronAuthorized(req,env)){res.statusCode=401;return res.end();}
    try{assertProductionRuntime(env);await runtimeFactory().dispatcher.wake({type:'maintenance'});res.statusCode=202;res.end();}catch{res.statusCode=503;res.end();}
  };
}
