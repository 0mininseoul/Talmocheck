// Local, disposable admin UI fixtures. Never connects to external providers.
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createApp} from '../../server/app.mjs';
import {loadConfig} from '../../server/config.mjs';
import {MemoryStore,DAY} from '../../server/store.mjs';
import {operations} from '../../server/operations.mjs';
import {createProviders} from '../../server/providers.mjs';
import {composeReport} from '../../server/domain.mjs';
import {normalizePhoto} from '../../server/images.mjs';
if(process.argv[2]!=='--demo'||process.env.NODE_ENV==='production')throw new Error('Explicit nonproduction --demo required.');
const config=loadConfig({DEMO_MODE:'true',DEMO_ADMIN_ENABLED:'true',APP_URL:'http://localhost:3032',PORT:'3032'});
const store=new MemoryStore(),ops=operations(store),providers=createProviders(config),now=Date.now();
const member=randomUUID(),emptyMember=randomUUID();await ops.addDemoUser(member);await ops.addDemoUser(emptyMember);
const fixtures={};for(const part of ['hairline','crown'])fixtures[part]=await normalizePhoto(await readFile(new URL(`./fixtures/${part}.png`,import.meta.url)),'image/png');
for(const [offset,status] of [[0,'ready'],[3,'ready'],[5,'failed']]) {
 const id=randomUUID(),createdAt=new Date(now-offset*DAY).toISOString(),expiresAt=new Date(now+(30-offset)*DAY).toISOString();
 const a={id,userId:member,guestHash:null,createdAt,expiresAt,photos:[],answers:{age:24,change:'hairline',symptoms:'none',father:'yes',fatherAge:'30s',maternal:'none',relatives:'unknown',care:'none'},answerVersion:1,generation:1,characterAttempt:0,sealed:true,includeCrown:offset===0,status,observation:{hairline:{valid:true,R:2,F:1},crown:offset===0?{valid:true,C:1,E:1}:null,atypical:false},deletedAt:null,demo:true,ruleVersion:'visual-v1.0',note:offset===0?'haircut':null};
 for(const part of a.includeCrown?['hairline','crown']:['hairline']){const f=fixtures[part],path=`${id}/${part}.webp`,thumbnailPath=`${id}/${part}-thumb.webp`;await store.putObject(id,path,f.bytes,expiresAt);await store.putObject(id,thumbnailPath,f.thumbnail,expiresAt);a.photos.push({part,path,thumbnailPath,hash:f.hash,width:f.width,height:f.height,bytes:f.bytes.length,uploadedAt:createdAt,expiresAt});}
 a.report=status==='ready'?composeReport(a):null;
 if(a.report){a.report.roast='[데모 예시] '+a.report.roast;a.report.character={status:'failed',copy:'관리자 화면 확인용 예시입니다.'};}
 await store.insert(a);
 const jobId=`${id}:analysis:1`;store.jobs.set(jobId,{id:jobId,analysisId:id,kind:'analysis',version:'1',status:'done',attempts:status==='failed'?2:1,createdAt,lastProcessedAt:createdAt,safeError:status==='failed'?'timeout':null,lease:null,leaseUntil:0});
}
const app=createApp({config,store,providers});const server=app.listen(config.port,()=>console.log('Admin DEMO fixture preview: http://localhost:3032/admin (explicit demo login required).'));
const cleanup=setInterval(()=>store.cleanup().catch(()=>{}),5000);
const close=()=>{clearInterval(cleanup);server.close();};process.on('SIGTERM',close);process.on('SIGINT',close);
