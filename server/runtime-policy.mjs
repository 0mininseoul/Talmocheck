import {isIP} from 'node:net';
export const QUEUE_REGION='icn1';
export function isVercel(env){return env.VERCEL==='1'||Boolean(env.VERCEL_ENV);}
export function assertProductionRuntime(env){if(!isVercel(env)||env.VERCEL_ENV!=='production'||env.DEMO_MODE==='true')throw new Error('Private Vercel runtime requires the production deployment.');}
export function canonicalEnvironment(env){
  if(!env.APP_URL&&isVercel(env)&&env.VERCEL_ENV==='production'){
    const host=env.VERCEL_PROJECT_PRODUCTION_URL;
    if(typeof host==='string'&&/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host))return {...env,APP_URL:`https://${host}`};
  }
  return env;
}

// Vercel overwrites this header at its edge. Local servers never trust it.
export function clientAddress(req,env){
  if(isVercel(env)){
    const ip=req.headers['x-vercel-forwarded-for'];
    return typeof ip==='string'&&isIP(ip)?ip:'unknown';
  }
  return req.ip||'unknown';
}
