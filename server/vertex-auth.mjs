import {GoogleAuth,Impersonated,ExternalAccountClient} from 'google-auth-library';
import {getVercelOidcToken} from '@vercel/oidc';
import {isVercel,assertProductionRuntime} from './runtime-policy.mjs';
const SCOPE='https://www.googleapis.com/auth/cloud-platform';
export function validateVertexTarget(env){const target=env.VERTEX_SERVICE_ACCOUNT;if(!target)return null;const project=env.GOOGLE_CLOUD_PROJECT;if(typeof project!=='string'||!/^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(project)||typeof target!=='string'||!target.endsWith(`@${project}.iam.gserviceaccount.com`)||!/^[-a-z0-9]{6,30}@[-a-z0-9]+\.iam\.gserviceaccount\.com$/.test(target))throw new Error('VERTEX_SERVICE_ACCOUNT must be a service account in GOOGLE_CLOUD_PROJECT.');return target;}
export function workloadIdentity(env){
  assertProductionRuntime(env);
  const target=validateVertexTarget(env);
  if(env.GOOGLE_CLOUD_PROJECT!=='gen-lang-client-0311522474'||target!=='hair-loss-vertex@gen-lang-client-0311522474.iam.gserviceaccount.com')throw new Error('Vercel Vertex identity must use the assigned project and dedicated service account.');
  if(!/^\d{6,20}$/.test(env.GCP_PROJECT_NUMBER||'')||!['GCP_WORKLOAD_IDENTITY_POOL_ID','GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID'].every(k=>/^[a-z][a-z0-9-]{3,31}$/.test(env[k]||'')))throw new Error('Vercel workload identity configuration is missing or invalid.');
  const resource=`iam.googleapis.com/projects/${env.GCP_PROJECT_NUMBER}/locations/global/workloadIdentityPools/${env.GCP_WORKLOAD_IDENTITY_POOL_ID}/providers/${env.GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID}`;
  return {target,resource};
}
export async function vertexAuthOptions(env,{GoogleAuthClass=GoogleAuth,ImpersonatedClass=Impersonated,ExternalAccountClientClass=ExternalAccountClient,tokenSupplier=getVercelOidcToken}={}){
  if(isVercel(env)){
    const {target,resource}=workloadIdentity(env);
    const authClient=ExternalAccountClientClass.fromJSON({type:'external_account',audience:`//${resource}`,subject_token_type:'urn:ietf:params:oauth:token-type:jwt',token_url:'https://sts.googleapis.com/v1/token',service_account_impersonation_url:`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${target}:generateAccessToken`,subject_token_supplier:{getSubjectToken:()=>tokenSupplier({audience:`https://${resource}`})},scopes:[SCOPE]});
    if(!authClient)throw new Error('Vercel workload identity client could not be created.');
    return {authClient,projectId:env.GOOGLE_CLOUD_PROJECT};
  }
  const target=validateVertexTarget(env);if(!target)return {};
  const sourceClient=await new GoogleAuthClass({scopes:[SCOPE]}).getClient();
  return {authClient:new ImpersonatedClass({sourceClient,targetPrincipal:target,targetScopes:[SCOPE],lifetime:1800})};
}
