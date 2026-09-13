// Public target identifiers only. Private CLI auth never leaves .vercel/account.
import {readFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
export const VERCEL_TARGET=Object.freeze({
 email:'ym5373@gachon.ac.kr',userId:'seJt7FFls0sDspdYfcS1kxEQ',username:'0mininseoul',
 scope:'0minseouls-projects',teamId:'team_USVQhzAzs57gIGsmuHIRKv3f',
 project:'hair-loss-diagnostic',projectId:'prj_p18qAtA4P5N0iGsJkGE28ldt3VW7',
 origin:'https://talmocheck.vercel.app',
 repository:'https://github.com/0mininseoul/Talmocheck',
});
const repository=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export function createVercelBoundary({cwd=repository,exec=execFileSync,env=process.env,
 readLink=()=>JSON.parse(readFileSync(resolve(cwd,'.vercel/project.json'),'utf8')),
 hasAuth=()=>existsSync(resolve(cwd,'.vercel/account/auth.json'))}={}) {
 const authDirectory=resolve(cwd,'.vercel/account');
 // Ignore inherited CLI identity/routing controls, including caller tokens.
 const cliEnv=Object.fromEntries(Object.entries(env).filter(([key])=>!key.startsWith('VERCEL_')));
 function invoke(args,input){
  try{return exec('vercel',[...args,'--global-config',authDirectory,'--scope',VERCEL_TARGET.scope],{
   cwd,env:cliEnv,input,encoding:'utf8',stdio:['pipe','pipe','pipe'],maxBuffer:4*1024*1024,
  });}catch{throw new Error('Repository Vercel operation failed; CLI output withheld.');}
 }
 function verify(){
  if(!hasAuth())throw new Error('Repository Vercel authentication is missing.');
  const link=readLink();
  if(link.projectId!==VERCEL_TARGET.projectId||link.orgId!==VERCEL_TARGET.teamId)throw new Error('Repository Vercel link mismatch.');
  let user,team,project;
  try{
   user=JSON.parse(invoke(['api','/v2/user'])).user;
   team=JSON.parse(invoke(['api',`/v2/teams/${VERCEL_TARGET.teamId}`]));
   project=JSON.parse(invoke(['api',`/v9/projects/${VERCEL_TARGET.projectId}`]));
  }catch{throw new Error('Repository Vercel identity readback failed.');}
  if(user?.id!==VERCEL_TARGET.userId||user.email!==VERCEL_TARGET.email||user.username!==VERCEL_TARGET.username||
   team?.id!==VERCEL_TARGET.teamId||team.slug!==VERCEL_TARGET.scope||project?.id!==VERCEL_TARGET.projectId||
   project.name!==VERCEL_TARGET.project||project.accountId!==VERCEL_TARGET.teamId)throw new Error('Repository Vercel account/team/project mismatch.');
 }
 function run(args,{input}={}){
  // A terminator would turn our appended identity flags into positional values.
  if(!Array.isArray(args)||!['deploy','inspect','ls','list','env','build','pull','git','logs'].includes(args[0])||
   args.some(a=>typeof a!=='string'||a==='--'||/^(?:--(?:token|scope|team|project|name|global-config|local-config|cwd|debug)(?:=|$)|-[tSAQd](?:$|[^-]))/.test(a)))throw new Error('Unsupported Vercel command or identity override.');
  if(args[0]==='env'&&!['add','ls','list','pull','rm','remove','update'].includes(args[1]))throw new Error('Unsupported Vercel environment operation.');
  if(args[0]==='git'&&(args.length!==3||args[1]!=='connect'||args[2]!==VERCEL_TARGET.repository))throw new Error('Only the verified GitHub repository may be connected.');
  if(args[0]==='deploy'&&args.slice(1).some(a=>!['--prod','--yes','--force','--prebuilt','--archive=tgz'].includes(a)))throw new Error('Only deployment of the verified repository link is allowed.');
  verify();return invoke(args,input);
 }
 return Object.freeze({verify,run});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{createVercelBoundary().run(process.argv.slice(2));console.log('Repository Vercel command completed.');}
 catch(error){console.error(error.message);process.exitCode=1;}
}
