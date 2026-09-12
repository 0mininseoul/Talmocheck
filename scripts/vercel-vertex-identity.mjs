// Repository-scoped Vercel federation. Plan-only by default; never creates private keys.
import {execFileSync} from 'node:child_process';
import {VERCEL_TARGET} from './vercel-account.mjs';
const project='gen-lang-client-0311522474', projectNumber='919163272964';
const developer='ascentumf4@gmail.com';
const serviceAccount=`hair-loss-vertex@${project}.iam.gserviceaccount.com`;
const pool='hair-loss-vercel',provider='vercel-production';
const team=VERCEL_TARGET.scope,teamId=VERCEL_TARGET.teamId;
const vercelProject=VERCEL_TARGET.project,vercelProjectId=VERCEL_TARGET.projectId;
const issuer=`https://oidc.vercel.com/${team}`;
const subject=`owner:${team}:project:${vercelProject}:environment:production`;
const audience=`https://iam.googleapis.com/projects/${projectNumber}/locations/global/workloadIdentityPools/${pool}/providers/${provider}`;
const condition=`assertion.sub == '${subject}' && assertion.owner_id == '${teamId}' && assertion.project_id == '${vercelProjectId}' && assertion.environment == 'production'`;
const principal=`principal://iam.googleapis.com/projects/${projectNumber}/locations/global/workloadIdentityPools/${pool}/subject/${subject}`;
const plan={project,projectNumber,serviceAccount,pool,provider,issuer,audience,condition,principal,role:'roles/iam.workloadIdentityUser',jsonKeys:false,otherProjectAccess:false};
const args=process.argv.slice(2);
if(!args.includes(`--project=${project}`)||args.some(a=>![`--project=${project}`,'--apply'].includes(a)))throw new Error('Explicit repository project required; unsupported argument.');
if(!args.includes('--apply')){console.log(JSON.stringify({mode:'plan-only',...plan},null,2));process.exit(0);}
function gc(command,{optional=false}={}){
 try{return execFileSync('gcloud',[...command,`--project=${project}`,`--account=${developer}`,'--quiet'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();}
 catch(e){if(optional&&/NOT_FOUND|not found|does not exist/i.test(String(e.stderr)))return null;throw new Error(`Scoped Google operation failed: ${command.slice(0,4).join(' ')}`);}
}
const actualProject=JSON.parse(gc(['projects','describe',project,'--format=json']));
if(actualProject.projectNumber!==projectNumber)throw new Error('Project number mismatch.');
const sa=JSON.parse(gc(['iam','service-accounts','describe',serviceAccount,'--format=json']));
if(sa.disabled||sa.displayName!=='Hair loss diagnostic Vertex runtime')throw new Error('Dedicated service account mismatch.');
const poolArgs=['iam','workload-identity-pools'];
const existingPool=gc([...poolArgs,'describe',pool,'--location=global','--format=json'],{optional:true});
if(existingPool){const p=JSON.parse(existingPool);if(p.state!=='ACTIVE'||p.disabled||p.displayName!=='Hair loss Vercel production')throw new Error('Existing pool differs; explicit review required.');}
else gc([...poolArgs,'create',pool,'--location=global','--display-name=Hair loss Vercel production','--description=Only this repository Vercel production runtime','--format=none']);
const providerArgs=[...poolArgs,'providers'];
const existingProvider=gc([...providerArgs,'describe',provider,'--workload-identity-pool='+pool,'--location=global','--format=json'],{optional:true});
if(existingProvider){const p=JSON.parse(existingProvider);if(p.state!=='ACTIVE'||p.disabled||p.oidc?.issuerUri!==issuer||JSON.stringify(p.oidc?.allowedAudiences||[])!==JSON.stringify([audience])||p.attributeCondition!==condition||p.attributeMapping?.['google.subject']!=='assertion.sub')throw new Error('Existing provider differs; explicit review required.');}
else gc([...providerArgs,'create-oidc',provider,'--workload-identity-pool='+pool,'--location=global','--issuer-uri='+issuer,'--allowed-audiences='+audience,'--attribute-mapping=google.subject=assertion.sub','--attribute-condition='+condition,'--display-name=Vercel production only','--format=none']);
gc(['iam','service-accounts','add-iam-policy-binding',serviceAccount,'--member='+principal,'--role=roles/iam.workloadIdentityUser','--condition=None','--format=none']);
const check=JSON.parse(gc(['iam','service-accounts','get-iam-policy',serviceAccount,'--format=json']));
if(!check.bindings?.some(b=>b.role==='roles/iam.workloadIdentityUser'&&b.members?.includes(principal)))throw new Error('Expected binding not found.');
console.log(JSON.stringify({mode:'applied',...plan,runtimeTokenExchange:'pending deployed verification'},null,2));
