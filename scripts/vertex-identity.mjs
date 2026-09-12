// Explicit, project-scoped provisioning. Default is plan-only; never creates JSON keys.
import {execFileSync} from 'node:child_process';
const project='gen-lang-client-0311522474';
const accountId='hair-loss-vertex';
const serviceAccount=`${accountId}@${project}.iam.gserviceaccount.com`;
const roleId='hairLossVertexPredictor';
const role=`projects/${project}/roles/${roleId}`;
const permissions=['aiplatform.endpoints.predict','serviceusage.services.use'];
const args=process.argv.slice(2);
if(!args.includes(`--project=${project}`))throw new Error('Explicit repository Google project required.');
const allowed=[`--project=${project}`,'--apply'];
if(args.some(arg=>!allowed.includes(arg)&&!arg.startsWith('--developer-email=')))throw new Error('Unsupported argument.');
const developer=args.find(arg=>arg.startsWith('--developer-email='))?.slice('--developer-email='.length);
if(developer&&!/^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$/.test(developer))throw new Error('Invalid developer email.');
if(!args.includes('--apply')) {
 console.log(JSON.stringify({mode:'plan-only',project,serviceAccount,role,permissions,developerTokenCreator:developer??'must be explicitly specified for apply',jsonKeys:false,globalConfigurationChanges:false},null,2));
 process.exit(0);
}
if(!developer)throw new Error('Explicit developer email required before IAM changes.');
function gcloud(command,{optional=false}={}) {
 try {return execFileSync('gcloud',[...command,`--project=${project}`,`--account=${developer}`,'--quiet'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();}
 catch(error) {
  if(optional&&/NOT_FOUND|not found|does not exist/i.test(String(error.stderr)))return null;
  throw new Error(`Google Cloud operation failed: ${command.slice(0,3).join(' ')}. No credentials were printed.`);
 }
}
// Reuse only the explicitly selected project/account; gcloud add-binding preserves other bindings.
const existingRole=gcloud(['iam','roles','describe',roleId,'--format=json'],{optional:true});
if(existingRole) {
 const data=JSON.parse(existingRole);
 if(data.deleted||JSON.stringify([...(data.includedPermissions??[])].sort())!==JSON.stringify([...permissions].sort()))throw new Error('Existing role differs from the approved minimal permissions.');
} else {
 gcloud(['iam','roles','create',roleId,'--title=Hair loss Vertex inference','--description=Inference-only role for hair_loss_diagnostic','--permissions='+permissions.join(','),'--stage=GA','--format=none']);
}
const existingAccount=gcloud(['iam','service-accounts','describe',serviceAccount,'--format=json'],{optional:true});
if(existingAccount) {
 const data=JSON.parse(existingAccount);
 if(data.disabled||data.displayName!=='Hair loss diagnostic Vertex runtime')throw new Error('Existing service account needs explicit review before reuse.');
} else {
 gcloud(['iam','service-accounts','create',accountId,'--display-name=Hair loss diagnostic Vertex runtime','--description=Dedicated inference identity for hair_loss_diagnostic','--format=none']);
}
gcloud(['projects','add-iam-policy-binding',project,'--member=serviceAccount:'+serviceAccount,'--role='+role,'--condition=None','--format=none']);
gcloud(['services','enable','iamcredentials.googleapis.com','--format=none']);
gcloud(['iam','service-accounts','add-iam-policy-binding',serviceAccount,'--member=user:'+developer,'--role=roles/iam.serviceAccountTokenCreator','--condition=None','--format=none']);
// Captured access token is intentionally discarded without output or persistence.
gcloud(['auth','print-access-token','--impersonate-service-account='+serviceAccount]);
console.log(JSON.stringify({mode:'applied',project,serviceAccount,role,impersonation:'verified for explicit developer account',jsonKeys:false,globalConfigurationChanges:false}));
