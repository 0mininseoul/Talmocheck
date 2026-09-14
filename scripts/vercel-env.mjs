// Explicit production-only upload of runtime configuration. Never uploads management credentials.
import {readFileSync,writeFileSync,chmodSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {createVercelBoundary,VERCEL_TARGET} from './vercel-account.mjs';
import {randomBytes} from 'node:crypto';
const expected=VERCEL_TARGET.projectId;
const boundary=createVercelBoundary();
const args=process.argv.slice(2);
if(!args.includes(`--project=${expected}`)||args.some(a=>![`--project=${expected}`,'--apply','--with-app-url','--integration'].includes(a)))throw new Error('Explicit repository Vercel project required.');
const link=JSON.parse(readFileSync('.vercel/project.json','utf8'));
if(link.projectId!==expected||link.orgId!==VERCEL_TARGET.teamId)throw new Error('Vercel link mismatch.');
let source=readFileSync('.env.local','utf8');const env=parseEnv(source);
const keys=['KAKAO_AUTO_ONBOARDING','QA_TEST_SECRET','SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_SECRET_KEY','GOOGLE_CLOUD_PROJECT','GOOGLE_CLOUD_LOCATION','VERTEX_MODEL','OPENAI_API_KEY','OPENAI_IMAGE_MODEL','KAKAO_JAVASCRIPT_KEY','KAKAO_OAUTH_SCOPES','KAKAO_ADMIN_KEY','IP_HASH_SECRET','VERTEX_SERVICE_ACCOUNT','GCP_PROJECT_NUMBER','GCP_WORKLOAD_IDENTITY_POOL_ID','GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID','AMPLITUDE_API_KEY','AMPLITUDE_SECRET_KEY','AMPLITUDE_REGION','AMPLITUDE_PROJECT_ID','AMPLITUDE_DASHBOARD_URL','AMPLITUDE_FUNNEL_CHART_URL','AMPLITUDE_VISITOR_CHART_URL','AMPLITUDE_SOURCE_CHART_URL','ADMIN_GOOGLE_EMAILS'];
const values=Object.fromEntries(keys.filter(k=>env[k]).map(k=>[k,env[k]]));
Object.assign(values,{NODE_ENV:'production',DEMO_MODE:'false',DEMO_ADMIN_ENABLED:'false',DAILY_ANALYSIS_LIMIT:'3',DAILY_IP_ANALYSIS_LIMIT:'12',MAX_DAILY_AI_JOBS:'100'});
// A server-side metrics label only: this does not relax the production runtime.
values.SERVICE_ENVIRONMENT=args.includes('--integration')?'integration':'production';
if(env.ADMIN_USER_IDS)values.ADMIN_USER_IDS=env.ADMIN_USER_IDS;
if(args.includes('--with-app-url')){
 const url=new URL(env.PRODUCTION_APP_URL||'');if(url.origin!==VERCEL_TARGET.origin||url.pathname!=='/'||url.search||url.hash)throw new Error('Verified PRODUCTION_APP_URL required.');values.APP_URL=url.origin;
}
values.CRON_SECRET=env.CRON_SECRET||'GENERATED_ON_APPLY';
if(!args.includes('--apply')){console.log(JSON.stringify({mode:'plan-only',project:expected,environment:'production',keys:Object.keys(values),secretValuesPrinted:false,excluded:['SUPABASE_ACCESS_TOKEN','SUPABASE_DB_PASSWORD','KAKAO_REST_API_KEY','KAKAO_CLIENT_SECRET','personal ADC']},null,2));process.exit(0);}
boundary.verify();
if(!env.CRON_SECRET){values.CRON_SECRET=randomBytes(32).toString('base64url');source+='\nCRON_SECRET='+values.CRON_SECRET+'\n';writeFileSync('.env.local',source,{mode:0o600});chmodSync('.env.local',0o600);}
for(const [key,value] of Object.entries(values)){
 try{boundary.run(['env','add',key,'production','--sensitive','--force','--yes'],{input:value});console.log(`${key}: stored in production`);}
 catch{throw new Error(`Vercel environment update failed for ${key}; value not printed.`);}
}
