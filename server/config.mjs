import {AppError} from './domain.mjs';
import {isVercel,assertProductionRuntime,canonicalEnvironment} from './runtime-policy.mjs';
import {workloadIdentity} from './vertex-auth.mjs';
import {KAKAO_SCOPES} from './onboarding.mjs';
const emailPattern=/^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
export const normalizeExactEmail=value=>{if(typeof value!=='string')return null;const email=value.trim().toLowerCase(),local=email.split('@')[0];return email.length<=254&&local.length<=64&&emailPattern.test(email)?email:null;};
export function loadConfig(env=process.env) {
  env=canonicalEnvironment(env);
  if(isVercel(env)){assertProductionRuntime(env);workloadIdentity(env);}
  if(env.SERVICE_ENVIRONMENT&&!['production','integration','development','preview'].includes(env.SERVICE_ENVIRONMENT))throw new Error('Invalid SERVICE_ENVIRONMENT.');
  const demo=env.DEMO_MODE==='true';
  if(demo&&env.NODE_ENV==='production') throw new Error('DEMO_MODE is forbidden in production.');
  const required=['APP_URL','SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_SECRET_KEY','GOOGLE_CLOUD_PROJECT','GOOGLE_CLOUD_LOCATION','VERTEX_MODEL','OPENAI_API_KEY','IP_HASH_SECRET'];
  if(!demo) { const missing=required.filter(k=>!env[k]); if(missing.length) throw new Error(`Server setup required: set ${missing.join(', ')} in .env. Use npm run dev:demo for local fixture data.`); }
  const positive=(key,defaultValue)=>{const n=Number(env[key]??defaultValue); if(!Number.isInteger(n)||n<1) throw new Error(`${key} must be a positive integer.`); return n;};
  if(env.AMPLITUDE_REGION&&!['US','EU'].includes(env.AMPLITUDE_REGION))throw new Error('AMPLITUDE_REGION must be US or EU.');
  if(env.ADMIN_USER_IDS&&(env.ADMIN_USER_IDS.split(',').some(v=>!/^([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.test(v.trim()))))throw new Error('ADMIN_USER_IDS must contain comma-separated UUIDs.');
  const adminGoogleEmails=env.ADMIN_GOOGLE_EMAILS?env.ADMIN_GOOGLE_EMAILS.split(',').map(normalizeExactEmail):[];
  if(adminGoogleEmails.some(email=>!email))throw new Error('ADMIN_GOOGLE_EMAILS must contain comma-separated email addresses.');
  const kakaoOauthScopes=env.KAKAO_OAUTH_SCOPES?env.KAKAO_OAUTH_SCOPES.split(',').map(scope=>scope.trim()):[];
  if(kakaoOauthScopes.some(scope=>!KAKAO_SCOPES.includes(scope))||new Set(kakaoOauthScopes).size!==kakaoOauthScopes.length)throw new Error('KAKAO_OAUTH_SCOPES must contain a unique comma-separated subset of approved Kakao scopes.');
  if(env.KAKAO_ADMIN_KEY&&!/^[0-9a-f]{32}$/i.test(env.KAKAO_ADMIN_KEY))throw new Error('KAKAO_ADMIN_KEY must be a 32-character hexadecimal server secret.');
  const appUrl=env.APP_URL||'http://localhost:3000';
  if(!['http:','https:'].includes(new URL(appUrl).protocol)) throw new Error('APP_URL must be an HTTP(S) URL.');
  if(env.NODE_ENV==='production' && new URL(appUrl).protocol!=='https:') throw new Error('Production APP_URL must use HTTPS.');
  return {demo,appUrl,kakaoAutoOnboarding:env.KAKAO_AUTO_ONBOARDING==='true',port:positive('PORT',3000),dailyLimit:positive('DAILY_ANALYSIS_LIMIT',3),maxJobs:positive('MAX_DAILY_AI_JOBS',100),ipLimit:positive('DAILY_IP_ANALYSIS_LIMIT',12),ipSecret:env.IP_HASH_SECRET||'local-demo-only',vertexModel:env.VERTEX_MODEL||'gemini-3.5-flash',kakaoJavaScriptKey:env.KAKAO_JAVASCRIPT_KEY||'',kakaoOauthScopes,kakaoAdminKey:env.KAKAO_ADMIN_KEY||'',adminGoogleEmails:new Set(adminGoogleEmails),env};
}
export function safeNext(value) { if(typeof value!=='string'||!value.startsWith('/')||value.startsWith('//')||/[\\\r\n]/.test(value)) return '/'; try { const parsed=new URL(value,'https://local.invalid');if(parsed.origin!=='https://local.invalid'||parsed.pathname.startsWith('//'))return '/';let probe=parsed.pathname;for(let depth=0;depth<3;depth++){probe=decodeURIComponent(probe);if(probe.startsWith('//')||/[\\\u0000-\u001f\u007f]/.test(probe))return '/';const normalized=new URL(probe,'https://local.invalid');if(normalized.origin!=='https://local.invalid'||normalized.pathname.startsWith('//'))return '/';probe=normalized.pathname;}return parsed.pathname+parsed.search+parsed.hash; } catch { return '/'; } }
